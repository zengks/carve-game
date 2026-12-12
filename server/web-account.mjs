import pg from 'pg';
import {resolvePrincipal, deletePlayer} from './native-database.mjs';
import {parseNativeJSON} from './native-broker.mjs';
import {createOidc, equal} from './oidc.mjs';
import {cookieCodec} from './session.mjs';

// Browser sign-in (Apple, Google) with an HttpOnly cookie that holds only a session id; the row holds the
// player, a 30-day sliding idle window and a 365-day cap from provider sign-in (contract "sessions").
// Linking a second provider is native-only for now.
const IDLE = 30 * 86400000, CAP = 365 * 86400000, APPLE = 'https://appleid.apple.com';
const fail = (code, status = 400) => { throw Object.assign(Error(code), {status}); };
const opaque = s => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);

export function webConfiguration(env) {
  try {
    if (env.VERCEL_ENV === 'production' || !env.CARVE_SHARED_DATABASE_URL || !/^[a-f\d]{64}$/i.test(env.CARVE_SESSION_SECRET ?? '')) return null;
    const o = new URL(env.CARVE_APP_ORIGIN);
    if (o.origin !== env.CARVE_APP_ORIGIN || !(o.protocol === 'https:' || (o.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(o.hostname)))) return null;
    return {origin: o.origin, secure: o.protocol === 'https:'};
  } catch { return null; }
}

const at = ms => new Date(ms).toISOString();
export function createWebAccountDatabase(connectionString) {
  const pool = new pg.Pool({connectionString, max: 4, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, statement_timeout: 5000});
  async function tx(fn) {
    const c = await pool.connect();
    try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
    catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
  return {
    close: () => pool.end(),
    // The session's player, sliding its idle window; null when signed out, expired or deleted.
    async player(id, now) {
      const r = await pool.query(`update carve_shared_v1.web_sessions set expires_at=least($2::timestamptz+interval '30 days', auth_at+interval '365 days')
        where id=$1 and not revoked and expires_at>$2::timestamptz returning player_id`, [id, at(now)]);
      return r.rows[0]?.player_id ?? null;
    },
    signIn: (proof, now) => tx(async c => {
      const p = await resolvePrincipal(c, proof);
      const s = await c.query('insert into carve_shared_v1.web_sessions(player_id,auth_at,expires_at) values($1,$2,$3) returning id',
        [p.player_id, at(proof.authenticated_at), at(Math.min(now + IDLE, proof.authenticated_at + CAP))]);
      return s.rows[0].id;
    }),
    revoke: id => pool.query('update carve_shared_v1.web_sessions set revoked=true where id=$1', [id]),
    providers: async player => (await pool.query('select issuer from carve_shared_v1.identities where player_id=$1', [player])).rows.map(r => r.issuer),
    // Deletes the session's player when the fresh proof belongs to it. beforeDelete (the Apple revoke) runs under
    // the session lock; if it throws, nothing is deleted.
    deleteFor: (id, proof, now, beforeDelete) => tx(async c => {
      const s = (await c.query('select player_id from carve_shared_v1.web_sessions where id=$1 and not revoked and expires_at>$2 for update', [id, at(now)])).rows[0];
      if (!s) fail('sign_in_required', 401);
      const owner = (await c.query('select player_id from carve_shared_v1.identities where issuer=$1 and subject=$2', [proof.issuer, proof.subject])).rows[0]?.player_id;
      if (owner !== s.player_id) fail('account_changed', 409);
      const issuers = (await c.query('select issuer from carve_shared_v1.identities where player_id=$1', [s.player_id])).rows.map(r => r.issuer);
      if (issuers.includes(APPLE) && proof.issuer !== APPLE) fail('apple_required', 409);
      await beforeDelete();
      await deletePlayer(c, s.player_id);
    }),
  };
}

async function rawBody(req) {
  const parts = []; let size = 0;
  for await (const p of req) { size += p.length; if (size > 4096) fail('request_too_large', 413); parts.push(Buffer.from(p)); }
  try { return new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(parts)); } catch { fail('invalid_request'); }
}
function callbackValues(params) {
  if ([...params.keys()].some(k => !['code', 'state', 'error', 'error_description', 'user', 'scope', 'authuser', 'prompt', 'hd'].includes(k))) fail('handoff_rejected', 401);
  for (const k of params.keys()) if (params.getAll(k).length !== 1) fail('handoff_rejected', 401);
  const code = params.get('code'), state = params.get('state');
  if (!opaque(state)) fail('handoff_rejected', 401);
  if (params.has('error')) return {state, cancelled: true};
  if (typeof code !== 'string' || !code.length || code.length > 2048) fail('handoff_rejected', 401);
  return {state, code};
}
// Where the browser lands after a provider round trip; the game reads ?account= and clears it.
const OUTCOMES = {account_changed: 'account-changed', apple_required: 'apple-required', sign_in_required: 'signed-out'};

export function createWebAccountHandler({env = process.env, database, oidc = createOidc(env), now = () => Date.now()} = {}) {
  const config = webConfiguration(env), codec = config ? cookieCodec(env.CARVE_SESSION_SECRET, {secure: config.secure, now}) : null;
  let db = database;
  const store = () => db ??= createWebAccountDatabase(env.CARVE_SHARED_DATABASE_URL);
  const json = (res, status, data) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(data)); };
  const back = (res, outcome) => { res.writeHead(303, {Location: '/?account=' + outcome}); res.end(); };

  async function status(req, res) {
    const s = codec.read(req, 'session'), player = s ? await store().player(s.id, now()) : null;
    if (s && !player) codec.write(res, 'session', null);
    const linked = player ? (await store().providers(player)).map(i => i === APPLE ? 'apple' : 'google') : [];
    return json(res, 200, {configured: true, providers: {apple: oidc.ready('apple'), google: oidc.ready('google')}, account: player ? {player_id: player, linked} : null});
  }
  async function action(req, res) {
    // Cookies are SameSite=Lax; the exact Origin check also refuses same-site cross-origin posts.
    if (req.headers.origin !== config.origin) fail('origin_rejected', 403);
    if ((req.headers['content-type'] ?? '').split(';')[0].trim() !== 'application/json') fail('json_required', 415);
    const b = parseNativeJSON(await rawBody(req)), s = codec.read(req, 'session');
    if (b.action === 'signout' && Object.keys(b).length === 1) {
      if (s) await store().revoke(s.id);
      codec.write(res, 'session', null); codec.write(res, 'oauth', null);
      return json(res, 200, {result: 'signed_out'});
    }
    if (b.action !== 'begin' || Object.keys(b).length !== 3 || !['apple', 'google'].includes(b.provider) || !['signin', 'delete'].includes(b.intent)) fail('invalid_request');
    if (!oidc.ready(b.provider)) fail('not_configured', 503);
    if (b.intent === 'delete' && !(s && await store().player(s.id, now()))) fail('sign_in_required', 401);
    const started = oidc.begin(b.provider, config.origin, {redirect: config.origin + '/api/account/callback/' + b.provider});
    codec.write(res, 'oauth', {intent: b.intent, session: b.intent === 'delete' ? s.id : null, oauth: started.flow}, 600000);
    return json(res, 200, {url: started.url});
  }
  async function callback(req, res, url) {
    const provider = /^\/api\/account\/callback\/(apple|google)$/.exec(url.pathname)?.[1];
    if (!provider) fail('invalid_request');
    // Apple posts cross-site, which carries no Lax cookie: stage the reply, then finish on a same-site GET.
    if (provider === 'apple' && req.method === 'POST') {
      if (url.search || (req.headers['content-type'] ?? '').split(';')[0] !== 'application/x-www-form-urlencoded') fail('handoff_rejected', 401);
      codec.write(res, 'callback', callbackValues(new URLSearchParams(await rawBody(req))), 120000);
      res.writeHead(303, {Location: '/api/account/callback/apple?finalize=1'}); return res.end();
    }
    if (req.method !== 'GET') fail('method_not_allowed', 405);
    const flow = codec.read(req, 'oauth'), staged = provider === 'apple' ? codec.read(req, 'callback') : null;
    codec.write(res, 'oauth', null); codec.write(res, 'callback', null);
    try {
      const value = provider === 'apple' ? (url.search === '?finalize=1' ? staged : null) : callbackValues(url.searchParams);
      if (!value || !flow || flow.oauth.provider !== provider || !equal(flow.oauth.id, value.state)) fail('handoff_rejected', 401);
      if (value.cancelled) return back(res, 'cancelled');
      const session = codec.read(req, 'session');
      if (flow.intent === 'delete' && session?.id !== flow.session) fail('account_changed', 409);
      const exchanged = await oidc.exchange(flow.oauth, value.code, {tokens: flow.intent === 'delete' && provider === 'apple'});
      const proof = exchanged.proof ?? exchanged;
      if (!Number.isFinite(proof.authenticated_at) || proof.authenticated_at > now() + 30000) fail('handoff_rejected', 401);
      if (flow.intent === 'signin') {
        if (session) await store().revoke(session.id);
        codec.write(res, 'session', {id: await store().signIn(proof, now())}, CAP);
        return back(res, 'signed-in');
      }
      await store().deleteFor(flow.session, proof, now(), () => provider === 'apple' ? oidc.revokeApple(exchanged.tokens) : undefined);
      codec.write(res, 'session', null);
      return back(res, 'deleted');
    } catch (e) {
      if (!OUTCOMES[e.message] && !['handoff_rejected', 'provider_proof_rejected'].includes(e.message)) console.error('web account callback failed', e);
      return back(res, OUTCOMES[e.message] ?? 'error');
    }
  }
  return async (req, res) => {
    for (const [k, v] of Object.entries({'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow'})) res.setHeader(k, v);
    try {
      const url = new URL(req.url, 'http://local');
      if (!config) {
        // A configured:false answer lets the game hide accounts without a failed request in the console.
        if (url.pathname === '/api/account' && req.method === 'GET') return json(res, 200, {configured: false});
        fail('not_configured', 503);
      }
      if (url.pathname.startsWith('/api/account/callback/')) return await callback(req, res, url);
      if (url.pathname !== '/api/account' || url.search) fail('invalid_request');
      if (req.method === 'GET') return await status(req, res);
      if (req.method === 'POST') return await action(req, res);
      fail('method_not_allowed', 405);
    } catch (e) {
      if (!e.status) console.error('web account request failed', e);
      return json(res, e.status ?? 503, {error: e.status ? e.message : 'unavailable'});
    }
  };
}

// The sync entry's cookie sign-in: an exact-origin request with a live session cookie.
export function createWebAuthenticator(env, {now = () => Date.now()} = {}) {
  const config = webConfiguration(env);
  if (!config) return () => null;
  const codec = cookieCodec(env.CARVE_SESSION_SECRET, {secure: config.secure, now});
  let db = null;
  return headers => {
    if (headers.get('origin') !== config.origin || headers.has('authorization')) return null;
    const s = codec.read({headers: {cookie: headers.get('cookie') ?? ''}}, 'session');
    return s ? (db ??= createWebAccountDatabase(env.CARVE_SHARED_DATABASE_URL)).player(s.id, now()) : null;
  };
}
