// Web sign-in + cookie sync against a disposable Postgres (CARVE_TEST_DATABASE_URL) with simulated Apple and Google.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createNativeDatabase} from '../server/native-database.mjs';
import {createWebAccountDatabase} from '../server/web-account.mjs';
import {createSyncEntry} from '../server/sync.mjs';
import {devBrokerEnv, createDevBroker} from '../scripts/dev-broker.mjs';

const url = process.env.CARVE_TEST_DATABASE_URL;
if (!url) throw Error('Set CARVE_TEST_DATABASE_URL to a disposable test database');
const admin = new pg.Client({connectionString: url});
await admin.connect();
await admin.query(readFileSync(new URL('../server/sync-schema.sql', import.meta.url), 'utf8'));

const DAY = 86400000, run = randomUUID().slice(0, 8), subject = n => `synthetic-web-${n}-${run}`;
let clock = Math.floor(Date.now() / 1000) * 1000, checks = 0;
const ok = (c, m) => { assert(c, m); checks++; };
const origin = 'https://carve.example.test';
const env = await devBrokerEnv({databaseUrl: url, origin, clients: {}});
const native = createNativeDatabase(url), web = createWebAccountDatabase(url);
const dev = await createDevBroker({env, database: native, webDatabase: web, now: () => clock});
const sync = createSyncEntry(env, {now: () => clock});

const browser = () => ({jar: []});
const cookie = b => b.jar.join('; ');
const absorb = (b, r) => { for (const c of r.headers.getSetCookie().map(c => c.split(';')[0])) { const n = c.split('=')[0]; b.jar = b.jar.filter(x => x.split('=')[0] !== n); if (!c.endsWith('=')) b.jar.push(c); } };
async function account(b, body, headers = {}) {
  const r = await dev.accountFetch(new Request(origin + '/api/account', body ? {method: 'POST', headers: {'content-type': 'application/json', origin, cookie: cookie(b), ...headers}, body: JSON.stringify(body)} : {headers: {cookie: cookie(b)}}));
  absorb(b, r); return {status: r.status, ...await r.json()};
}
async function signIn(b, provider, who, intent = 'signin', options) {
  const started = await account(b, {action: 'begin', provider, intent});
  if (started.status !== 200) return started;
  const done = await dev.completeWeb(started.url, who, provider, b.jar, options);
  b.jar = done.cookies; return done;
}
async function syncCall(b, body, headers = {origin}) {
  const r = await sync(new Request(origin + '/api/sync/v1', {method: 'POST', headers: {'content-type': 'application/json', cookie: cookie(b), ...headers}, body: JSON.stringify(body)}));
  return {status: r.status, ...await r.json()};
}
const pull = (b, headers) => syncCall(b, {action: 'pull', course: 8, since: 0}, headers);

try {
  const a = browser();
  ok((await account(a)).account === null, 'signed out at first');
  ok((await pull(a)).status === 401, 'no cookie, no sync');
  ok((await account(a, {action: 'begin', provider: 'google', intent: 'signin'}, {origin: 'https://evil.example.test'})).status === 403, 'begin needs the exact origin');
  ok((await account(a, {action: 'begin', provider: 'google', intent: 'delete'})).status === 401, 'delete needs a session');

  ok((await signIn(a, 'google', subject('g'), 'signin', {cancel: true})).outcome === 'cancelled', 'provider cancel lands as cancelled');
  ok((await account(a)).account === null, 'cancel signs nobody in');
  const first = await signIn(a, 'google', subject('g'));
  ok(first.status === 303 && first.outcome === 'signed-in', 'google sign-in');
  const me = (await account(a)).account;
  ok(me && me.linked.join() === 'google', 'status names the player and provider');

  const pushed = await syncCall(a, {action: 'push', course: 8, base: 0, events: [{kind: 'credit', event_id: 'w1:payout:5', amount: 30}]});
  ok(pushed.status === 200 && pushed.snapshot?.balance === 30, 'cookie sync push');
  ok((await pull(a, {})).status === 401, 'cookie sync without Origin is refused');
  ok((await pull(a, {origin: 'https://evil.example.test'})).status === 401, 'cookie sync from another origin is refused');

  // Same Google subject in a second browser reaches the same player and progress.
  const b = browser();
  await signIn(b, 'google', subject('g'));
  ok((await account(b)).account.player_id === me.player_id, 'same identity, same player');
  ok((await pull(b)).snapshot?.balance === 30, 'progress follows the account');

  // Sliding idle window: use within 30 days keeps it alive; 30 idle days end it.
  clock += 29 * DAY; ok((await pull(a)).status === 200, 'used within the idle window');
  clock += 29 * DAY; ok((await pull(a)).status === 200, 'window slid on use');
  clock += 31 * DAY; ok((await pull(a)).status === 401, 'idle 31 days: signed out');
  ok((await account(a)).account === null, 'status agrees and clears the cookie');
  ok(!a.jar.some(c => c.includes('session')), 'session cookie cleared');

  // Sign-out revokes the row, not just the cookie.
  const replay = [...b.jar];
  ok((await account(b, {action: 'signout'})).result === 'signed_out', 'sign out');
  ok((await pull({jar: replay})).status === 401, 'a copied cookie dies with sign-out');

  // Delete: wrong account refused; an Apple-linked account needs Apple; a failed revoke deletes nothing.
  const c = browser();
  ok((await signIn(c, 'apple', subject('a'))).outcome === 'signed-in', 'apple sign-in');
  const applePlayer = (await account(c)).account.player_id;
  await syncCall(c, {action: 'push', course: 8, base: 0, events: [{kind: 'credit', event_id: 'w2:payout:5', amount: 12}]});
  ok((await signIn(c, 'apple', subject('other'), 'delete')).outcome === 'account-changed', 'proof for another account refused');
  ok((await signIn(c, 'google', subject('a-g'), 'delete')).outcome === 'account-changed', 'unknown google identity refused');
  ok((await signIn(c, 'apple', subject('a'), 'delete', {revokeFails: true})).outcome === 'error', 'apple revoke failure');
  ok((await account(c)).account?.player_id === applePlayer, 'nothing deleted when the revoke fails');
  const revoked = dev.revocations.length;
  ok((await signIn(c, 'apple', subject('a'), 'delete')).outcome === 'deleted', 'apple delete');
  ok(dev.revocations.length === revoked + 1, 'apple token revoked');
  ok((await account(c)).account === null, 'signed out after delete');
  ok((await admin.query('select 1 from carve_shared_v1.players where id=$1', [applePlayer])).rowCount === 0, 'player row gone');
  ok((await admin.query('select 1 from carve_shared_v1.sync_snapshots where player_id=$1', [applePlayer])).rowCount === 0, 'synced progress gone');
  ok((await admin.query('select 1 from carve_shared_v1.web_sessions where player_id=$1', [applePlayer])).rowCount === 0, 'sessions gone');
  ok((await signIn(c, 'apple', subject('a'))).outcome === 'signed-in', 'the same Apple ID can start fresh');
  ok((await account(c)).account.player_id !== applePlayer, 'as a new player');
  ok((await pull(c)).revision === 0, 'with no progress');

  // Google-only account deletes with a Google proof.
  const d = browser();
  await signIn(d, 'google', subject('g2'));
  ok((await signIn(d, 'google', subject('g2'), 'delete')).outcome === 'deleted', 'google delete');
  console.log(`PASS web account database: ${checks} checks: sign-in, cookie sync and origin check, idle window, sign-out, deletion and Apple revoke`);
} finally {
  await admin.query("delete from carve_shared_v1.identities where subject like $1", [`synthetic-web-%-${run}`]);
  await Promise.all([admin.end(), native.close(), web.close()]);
}
