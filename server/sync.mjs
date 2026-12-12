import pg from 'pg';
import {blank, push, pull, snapshot} from '../shared/account-sync-rules.mjs';
import {parseStrictJSON} from './strict-json.mjs';
import {digest} from './oidc.mjs';
import {createNativeDatabase} from './native-database.mjs';
import {nativeConfiguration} from './native-broker.mjs';
import {createWebAuthenticator} from './web-account.mjs';

// shared/account-sync-v1.json: only Expedition course 8 syncs at launch.
const COURSES = [8];
const MAX_EVENTS = 200, MAX_BYTES = 65536;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function createSyncStore(connectionString) {
  const pool = new pg.Pool({connectionString, max: 3, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, statement_timeout: 5000});
  const transaction = async fn => {
    const c = await pool.connect();
    try { await c.query('BEGIN'); const result = await fn(c); await c.query('COMMIT'); return result; }
    catch (e) { await c.query('ROLLBACK'); throw e; }
    finally { c.release(); }
  };
  const load = async (c, player, course) =>
    (await c.query('select state from carve_shared_v1.sync_snapshots where player_id=$1 and course=$2', [player, course])).rows[0]?.state ?? snapshot(blank());
  return {
    close: () => pool.end(),
    // Local testing only: players normally come from a verified sign-in. A push for a missing player fails.
    ensurePlayer: player => pool.query('insert into carve_shared_v1.players(id) values($1) on conflict do nothing', [player]),
    pull: (player, course, since) => transaction(async c => pull(await load(c, player, course), since)),
    push: (player, course, events) => transaction(async c => {
      // Serializes pushes for one player and course, including the first one, before any row exists.
      await c.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [`sync:${player}:${course}`]);
      const before = await load(c, player, course);
      const seen = (await c.query('select event_id from carve_shared_v1.sync_events where player_id=$1 and course=$2', [player, course])).rows.map(r => r.event_id);
      const {state, rejected} = push({...before, seen}, events);
      if (state.revision !== before.revision) {
        const known = new Set(seen), fresh = state.seen.filter(id => !known.has(id));
        if (fresh.length) await c.query('insert into carve_shared_v1.sync_events(player_id,course,event_id,revision) select $1,$2,unnest($3::text[]),$4', [player, course, fresh, state.revision]);
        await c.query(`insert into carve_shared_v1.sync_snapshots(player_id,course,revision,state) values($1,$2,$3,$4)
          on conflict(player_id,course) do update set revision=excluded.revision,state=excluded.state,updated_at=now()`, [player, course, state.revision, JSON.stringify(snapshot(state))]);
      }
      return {revision: state.revision, snapshot: snapshot(state), rejected};
    }),
  };
}

const json = (status, body) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
const keysAre = (o, keys) => Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
const count = v => Number.isSafeInteger(v) && v >= 0;

// authenticate(request) resolves to a player UUID or null. The store is created lazily so a
// misconfigured deployment answers 503 instead of failing at import.
export function createSyncHandler({store, authenticate}) {
  return async request => {
    if (request.method !== 'POST') return json(405, {error: 'method_not_allowed'});
    let player;
    try { player = await authenticate(request); }
    catch (e) { console.error('sync sign-in check failed', e); return json(503, {error: 'unavailable'}); }
    if (typeof player !== 'string' || !UUID.test(player)) return json(401, {error: 'sign_in_required'});
    const raw = await request.text();
    if (Buffer.byteLength(raw) > MAX_BYTES) return json(413, {error: 'too_large'});
    let body;
    try { body = parseStrictJSON(raw); } catch { return json(400, {error: 'invalid_request'}); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || !COURSES.includes(body.course)) return json(400, {error: 'invalid_request'});
    const s = store();
    try {
      if (body.action === 'pull' && keysAre(body, ['action', 'course', 'since']) && count(body.since)) return json(200, await s.pull(player, body.course, body.since));
      if (body.action === 'push' && keysAre(body, ['action', 'course', 'base', 'events']) && count(body.base) && Array.isArray(body.events) && body.events.length <= MAX_EVENTS)
        return json(200, await s.push(player, body.course, body.events));
    } catch (e) {
      console.error('sync store failed', e);
      return json(503, {error: 'unavailable'});
    }
    return json(400, {error: 'invalid_request'});
  };
}

// The deployed entry. Production stays closed until staging passes (contract "domains.gate").
// The web game signs in with its session cookie from the exact app origin.
// Native apps sign in with the broker session (bearer, install binding, client alias). The test header
// x-carve-dev-player works only with the local opt-in and never on Vercel.
export function createSyncEntry(env, {now = () => Date.now()} = {}) {
  if (env.VERCEL_ENV === 'production' || !env.CARVE_SHARED_DATABASE_URL) return () => json(503, {error: 'accounts_not_enabled'});
  let store = null, native = null;
  const devAuth = env.CARVE_SYNC_DEV_AUTH === '1' && !env.VERCEL, broker = nativeConfiguration(env), web = createWebAuthenticator(env, {now});
  const opaque = v => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
  const getStore = () => store ??= createSyncStore(env.CARVE_SHARED_DATABASE_URL);
  return createSyncHandler({
    store: getStore,
    authenticate: async request => {
      const h = request.headers;
      if (devAuth && h.has('x-carve-dev-player')) {
        const player = h.get('x-carve-dev-player');
        if (UUID.test(player ?? '')) await getStore().ensurePlayer(player);
        return player;
      }
      if (h.has('cookie') && !h.has('authorization')) return web(h);
      const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(h.get('authorization') ?? '')?.[1], binding = h.get('x-carve-native-binding'), client = h.get('x-carve-native-client');
      if (!broker || !token || !opaque(binding) || !Object.hasOwn(broker.registry, client ?? '') || h.has('cookie') || h.has('origin')) return null;
      native ??= createNativeDatabase(env.CARVE_SHARED_DATABASE_URL);
      return native.player(client, digest(binding), digest(token), now());
    },
  });
}
