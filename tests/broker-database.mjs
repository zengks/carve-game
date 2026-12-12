// Native broker + sync against a disposable Postgres (CARVE_TEST_DATABASE_URL) with simulated Apple and Google.
// Covers contracts/native-broker-v1.md and its 2026-12-11 amendment: refresh rotation, sync sign-in, delete.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes, createHash, randomUUID} from 'node:crypto';
import pg from 'pg';
import {generateKeyPair, exportJWK, exportPKCS8, createLocalJWKSet, SignJWT} from 'jose';
import {createOidc} from '../server/oidc.mjs';
import {createNativeBrokerHandler} from '../server/native-broker.mjs';
import {createNativeDatabase} from '../server/native-database.mjs';
import {createNativeFetchHandler} from '../server/native-vercel.mjs';
import {createSyncEntry} from '../server/sync.mjs';

const url = process.env.CARVE_TEST_DATABASE_URL;
if (!url) throw Error('Set CARVE_TEST_DATABASE_URL to a disposable test database');
const admin = new pg.Client({connectionString: url});
await admin.connect();
await admin.query(readFileSync(new URL('../server/sync-schema.sql', import.meta.url), 'utf8'));

const secret = () => randomBytes(32).toString('base64url');
const s256 = v => createHash('sha256').update(v).digest('base64url');
const hash = v => createHash('sha256').update(v).digest('hex');
const DAY = 86400000;
let clock = Math.floor(Date.now() / 1000) * 1000, revokeOk = true;
const revocations = [], codes = new Map(), run = randomUUID().slice(0, 8);
const subject = name => `synthetic-${name}-${run}`;
const origin = 'https://broker.carve.example.test', broker_url = origin + '/native/authorize';
const returns = {'test-ios': 'https://carve.example.test/ios/return', 'test-android': 'https://carve.example.test/android/return'};
const rsa = await generateKeyPair('RS256'), jwk = {...await exportJWK(rsa.publicKey), kid: 'k', alg: 'RS256'};
const env = {
  CARVE_APP_ORIGIN: origin, CARVE_SESSION_SECRET: randomBytes(32).toString('hex'), CARVE_SHARED_DATABASE_URL: url,
  CARVE_NATIVE_CLIENTS: JSON.stringify(Object.fromEntries(Object.entries(returns).map(([id, r]) => [id, {redirect_uri: r, broker_url}]))),
  CARVE_GOOGLE_CLIENT_ID: 'google-web', CARVE_GOOGLE_CLIENT_SECRET: secret(),
  CARVE_APPLE_SERVICE_ID: 'apple-service', CARVE_APPLE_TEAM_ID: 'TEAM', CARVE_APPLE_KEY_ID: 'k',
  CARVE_APPLE_PRIVATE_KEY: await exportPKCS8((await generateKeyPair('ES256', {extractable: true})).privateKey),
};
const oidc = createOidc(env, {now: () => clock, keyResolvers: {apple: createLocalJWKSet({keys: [jwk]}), google: createLocalJWKSet({keys: [jwk]})},
  transport: async (endpoint, init) => {
    if (endpoint === 'https://appleid.apple.com/auth/revoke') { revocations.push(init.body.get('token')); return new Response(null, {status: revokeOk ? 200 : 400}); }
    const item = codes.get(init.body.get('code'));
    if (!item || item.used) return new Response('{}', {status: 400});
    item.used = true;
    return Response.json({id_token: item.token, refresh_token: 'provider-refresh-' + item.sub, access_token: 'provider-access'});
  }});
const db = createNativeDatabase(url);
const brokerFetch = createNativeFetchHandler(createNativeBrokerHandler({env, database: db, oidc, now: () => clock}));
const sync = createSyncEntry(env, {now: () => clock});
let checks = 0;
const ok = (condition, message) => { assert(condition, message); checks++; };

const device = (id = 'test-ios') => ({id, binding: secret(), session: null, refresh: null});
async function call(c, action, values = {}, headers = {}) {
  const r = await brokerFetch(new Request(origin + '/api/native-broker/v1', {method: 'POST',
    headers: {'content-type': 'application/json', 'x-carve-native-binding': c.binding, ...(c.session ? {authorization: 'Bearer ' + c.session} : {}), ...headers},
    body: JSON.stringify({contract_version: 1, client_id: c.id, action, ...values})}));
  return {status: r.status, ...await r.json()};
}
async function begin(c, provider, intent) {
  const verifier = secret(), r = await call(c, 'begin', {provider, intent, redirect_uri: returns[c.id], state: secret(), code_challenge: s256(verifier), code_challenge_method: 'S256'});
  assert.equal(r.result, 'pending', JSON.stringify(r));
  return {...r, verifier};
}
const cookiesOf = r => r.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => !c.endsWith('='));
// Plays the system browser: launch, provider consent, callback, and the app-link return.
async function browser(flow, who, provider) {
  const launch = await brokerFetch(new Request(flow.authorize_url.replace(broker_url, origin + '/native/authorize')));
  assert.equal(launch.status, 303);
  const jar = cookiesOf(launch), auth = new URL(launch.headers.get('location'));
  const code = secret(), sub = subject(who);
  codes.set(code, {sub, token: await new SignJWT({iss: provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com', aud: auth.searchParams.get('client_id'),
    sub, nonce: auth.searchParams.get('nonce'), iat: clock / 1000, exp: clock / 1000 + 300}).setProtectedHeader({alg: 'RS256', kid: 'k'}).sign(rsa.privateKey)});
  let done;
  if (provider === 'apple') {
    const posted = await brokerFetch(new Request(origin + '/api/native-broker/callback?provider=apple', {method: 'POST',
      headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({code, state: auth.searchParams.get('state')})}));
    done = await brokerFetch(new Request(origin + '/api/native-broker/callback?provider=apple&finalize=1', {headers: {cookie: [...jar, ...cookiesOf(posted)].join('; ')}}));
  } else {
    done = await brokerFetch(new Request(origin + '/api/native-broker/callback?' + new URLSearchParams({provider, code, state: auth.searchParams.get('state')}), {headers: {cookie: jar.join('; ')}}));
  }
  if (done.status !== 303) return {status: done.status, ...await done.json()};
  return {code: new URL(done.headers.get('location')).searchParams.get('code')};
}
const exchange = (c, flow, code) => call(c, 'exchange', {provider: flow.provider, intent: flow.intent, code, state: flow.state, verifier: flow.verifier});
async function signIn(c, who, provider = 'google') {
  const flow = await begin(c, provider, 'signin'), r = await exchange(c, flow, (await browser(flow, who, provider)).code);
  assert.equal(r.result, 'signed_in', JSON.stringify(r));
  c.session = r.session_token; c.refresh = r.refresh_token;
  return r;
}
async function syncCall(c, body, extra = {}) {
  const r = await sync(new Request('https://api.example.test/api/sync/v1', {method: 'POST',
    headers: {authorization: 'Bearer ' + c.session, 'x-carve-native-binding': c.binding, 'x-carve-native-client': c.id, ...extra}, body: JSON.stringify(body)}));
  return {status: r.status, ...await r.json()};
}
const pull = (c, extra) => syncCall(c, {action: 'pull', course: 8, since: 0}, extra);

try {
  // Sign-in returns a 1 h access token and a refresh token; sync accepts the native session.
  const ios = device(), first = await signIn(ios, 'alpha');
  ok(first.expires_in === 3600 && first.refresh_expires_in === 30 * 86400 && /^[A-Za-z0-9_-]{43}$/.test(first.refresh_token), 'sign-in grants 1 h access and a 30 day refresh');
  const pushed = await syncCall(ios, {action: 'push', course: 8, base: 0, events: [{kind: 'credit', event_id: 'r1:payout:5', amount: 30}]});
  ok(pushed.status === 200 && pushed.snapshot.balance === 30, 'sync push with the native session');
  ok((await pull(ios, {'x-carve-native-client': 'test-android'})).status === 401, 'sync rejects a client alias that is not the session\'s');
  ok((await pull(ios, {cookie: 'a=b'})).status === 401 && (await pull(ios, {origin: 'https://evil.test'})).status === 401, 'sync rejects native credentials sent with Cookie or Origin');
  ok((await pull({...ios, binding: secret()})).status === 401, 'sync rejects another install\'s binding');

  // Rotation, the 60 s lost-response window, and family revocation on later reuse.
  const oldAccess = ios.session, oldRefresh = ios.refresh;
  clock += 1000;
  const rotated = await call({...ios, session: null}, 'refresh', {refresh_token: oldRefresh});
  ok(rotated.result === 'refreshed' && rotated.session_token !== oldAccess && rotated.player_id === first.player_id, 'refresh rotates the pair');
  ok((await pull({...ios, session: oldAccess})).status === 401, 'the old access token stops working');
  clock += 30000;
  const replay = await call({...ios, session: null}, 'refresh', {refresh_token: oldRefresh});
  ok(replay.session_token === rotated.session_token && replay.refresh_token === rotated.refresh_token, 'a retry within 60 s returns the same pair');
  ios.session = rotated.session_token; ios.refresh = rotated.refresh_token;
  ok((await pull(ios)).status === 200, 'the new access token works');
  clock += 31000;
  ok((await call({...ios, session: null}, 'refresh', {refresh_token: oldRefresh})).error === 'sign_in_required', 'reuse after the window is refused');
  ok((await pull(ios)).status === 401 && (await call({...ios, session: null}, 'refresh', {refresh_token: ios.refresh})).status === 401, 'and revokes the whole family');

  // Sliding 30 day idle window with a 365 day cap from the provider sign-in.
  const slide = device('test-android');
  await signIn(slide, 'alpha');
  for (let d = 0; d < 12; d++) {
    clock += 29 * DAY;
    const r = await call({...slide, session: null}, 'refresh', {refresh_token: slide.refresh});
    assert.equal(r.status, 200, `refresh on day ${(d + 1) * 29}`);
    slide.session = r.session_token; slide.refresh = r.refresh_token;
    ok(r.refresh_expires_in <= 30 * 86400, 'refresh window never exceeds 30 days');
  }
  clock += 29 * DAY; // 13 × 29 = 377 days after sign-in
  ok((await call({...slide, session: null}, 'refresh', {refresh_token: slide.refresh})).status === 401, 'the 365 day cap ends the family');
  const idle = device();
  await signIn(idle, 'beta');
  clock += 31 * DAY;
  ok((await call({...idle, session: null}, 'refresh', {refresh_token: idle.refresh})).status === 401, 'an idle refresh token expires after 30 days');

  // Linking Apple, then deletion: Apple required, same player, revoke before delete, nothing on failure.
  const alpha = device(), alphaIn = await signIn(alpha, 'alpha');
  const linkFlow = await begin(alpha, 'apple', 'link'), linked = await exchange(alpha, linkFlow, (await browser(linkFlow, 'alpha-apple', 'apple')).code);
  ok(linked.result === 'link_offer' && (await call(alpha, 'confirm-link', {offer_id: linked.offer_id})).result === 'linked', 'Apple linked to alpha');
  ok(revocations.length === 0, 'sign-in and linking never revoke provider tokens');
  const second = device('test-android');
  await signIn(second, 'alpha-apple', 'apple');
  ok((await pull(second)).status === 200, 'second install signed in with the linked Apple identity');

  const googleDelete = await begin(alpha, 'google', 'delete');
  ok((await exchange(alpha, googleDelete, (await browser(googleDelete, 'alpha', 'google')).code)).error === 'apple_required', 'an Apple-linked account needs an Apple proof to delete');
  const wrong = await begin(alpha, 'apple', 'delete');
  ok((await exchange(alpha, wrong, (await browser(wrong, 'stranger', 'apple')).code)).error === 'account_changed' && revocations.length === 0, 'another account\'s proof deletes nothing and revokes nothing');
  revokeOk = false;
  const failing = await begin(alpha, 'apple', 'delete'), failed = await browser(failing, 'alpha-apple', 'apple');
  ok(failed.status === 503 && failed.error === 'provider_revoke_failed', 'a failed Apple revoke stops the deletion');
  ok((await pull(alpha)).status === 200, 'and the account still works');
  revokeOk = true;
  const del = await begin(alpha, 'apple', 'delete'), deleted = await exchange(alpha, del, (await browser(del, 'alpha-apple', 'apple')).code);
  ok(deleted.result === 'deleted' && revocations.at(-1) === 'provider-refresh-' + subject('alpha-apple'), 'deletion revokes the Apple refresh token from the same exchange');
  ok((await pull(alpha)).status === 401 && (await pull(second)).status === 401, 'every install of the deleted player is signed out of sync');
  ok((await call(second, 'session')).status === 401, 'and out of the broker');
  const left = await admin.query(`select (select count(*) from carve_shared_v1.players where id=$1)::int p, (select count(*) from carve_shared_v1.identities where player_id=$1)::int i,
    (select count(*) from carve_shared_v1.sync_snapshots where player_id=$1)::int s, (select count(*) from carve_shared_v1.sync_events where player_id=$1)::int e`, [alphaIn.player_id]);
  ok(Object.values(left.rows[0]).every(n => n === 0), 'player, identities, snapshots and events are gone');
  const again = device();
  ok((await signIn(again, 'alpha')).player_id !== alphaIn.player_id, 'signing in again starts a new, empty account');
  const fresh = await pull(again);
  ok(fresh.revision === 0 && fresh.unchanged === true, 'with no old progress');

  const raw = (await admin.query('select data::text from carve_shared_v1.native_instances')).rows.map(r => r.data).join('');
  ok(![first.session_token, first.refresh_token, rotated.refresh_token, ios.binding].some(t => raw.includes(t)), 'stored state holds hashes only, never tokens or bindings');
  ok(!raw.includes('provider-refresh'), 'provider tokens are never stored');
  console.log(`PASS broker database: ${checks} checks: sign-in, sync sign-in, refresh rotation and replay, sliding window and cap, Apple-linked deletion and revocation`);
} finally {
  await db.close(); await admin.end();
}
