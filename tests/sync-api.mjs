import assert from 'node:assert/strict';
import {createSyncHandler, createSyncEntry} from '../server/sync.mjs';

const P = '7d3f1c2a-1111-4222-8333-944455556666';
const calls = [];
const store = {pull: async (...a) => (calls.push(['pull', ...a]), {revision: 0, unchanged: true}), push: async (...a) => (calls.push(['push', ...a]), {revision: 1, snapshot: {}, rejected: []})};
const handler = createSyncHandler({store: () => store, authenticate: async r => r.headers.get('x-test-player')});
const post = (body, headers = {'x-test-player': P}, method = 'POST') =>
  handler(new Request('http://local/api/sync/v1', {method, headers, body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body)}));
const status = async (p, code, error) => { const r = await p; assert.equal(r.status, code); if (error) assert.equal((await r.json()).error, error); };

await status(post(null, {'x-test-player': P}, 'GET'), 405, 'method_not_allowed');
await status(post({action: 'pull', course: 8, since: 0}, {}), 401, 'sign_in_required');
await status(post({action: 'pull', course: 8, since: 0}, {'x-test-player': 'not-a-uuid'}), 401, 'sign_in_required');
await status(post('{"action":"pull","course":8,"since":0,"since":1}'), 400, 'invalid_request');
await status(post({action: 'pull', course: 8, since: 0, extra: 1}), 400, 'invalid_request');
await status(post({action: 'pull', course: 7, since: 0}), 400, 'invalid_request');
await status(post({action: 'pull', course: 8, since: -1}), 400, 'invalid_request');
await status(post([1]), 400, 'invalid_request');
await status(post({action: 'push', course: 8, base: 0, events: Array(201).fill({kind: 'lesson', id: 'x'})}), 400, 'invalid_request');
await status(post({action: 'push', course: 8, base: 0, events: [{kind: 'lesson', id: 'x'.repeat(70000)}]}), 413, 'too_large');
assert.equal(calls.length, 0, 'nothing invalid reaches the store');
const pulled = await post({action: 'pull', course: 8, since: 0});
assert.equal(pulled.headers.get('cache-control'), 'no-store');
assert.deepEqual(await pulled.json(), {revision: 0, unchanged: true});
await status(post({action: 'push', course: 8, base: 0, events: []}), 200);
assert.deepEqual(calls, [['pull', P, 8, 0], ['push', P, 8, []]]);
console.log('PASS sync api: validates method, sign-in, strict JSON, keys, course, limits, and passes valid calls to the store');

const failing = createSyncHandler({store: () => ({pull: async () => { throw Error('down'); }}), authenticate: async () => P});
const errors = console.error; console.error = () => {};
const down = await failing(new Request('http://local', {method: 'POST', body: '{"action":"pull","course":8,"since":0}'}));
console.error = errors;
assert.equal(down.status, 503);
console.log('PASS sync api: a store failure answers 503 unavailable');

const req = () => new Request('http://local', {method: 'POST', headers: {'x-carve-dev-player': P}, body: '{"action":"pull","course":8,"since":0}'});
const db = 'postgres://unused@127.0.0.1:1/none';
assert.equal((await createSyncEntry({VERCEL_ENV: 'production', CARVE_SHARED_DATABASE_URL: db, CARVE_SYNC_DEV_AUTH: '1'})(req())).status, 503, 'production stays closed');
assert.equal((await createSyncEntry({})(req())).status, 503, 'no database means not enabled');
assert.equal((await createSyncEntry({VERCEL: '1', VERCEL_ENV: 'preview', CARVE_SHARED_DATABASE_URL: db, CARVE_SYNC_DEV_AUTH: '1'})(req())).status, 401, 'the test header never signs in on Vercel');
assert.equal((await createSyncEntry({CARVE_SHARED_DATABASE_URL: db})(req())).status, 401, 'the test header needs the local opt-in');
console.log('PASS sync api: production is closed and the local test sign-in never works on Vercel');
