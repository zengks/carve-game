// Needs CARVE_TEST_DATABASE_URL pointing at a disposable database; applies server/sync-schema.sql.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createSyncStore} from '../server/sync.mjs';

const url = process.env.CARVE_TEST_DATABASE_URL;
if (!url) throw Error('Set CARVE_TEST_DATABASE_URL to a disposable test database');
const admin = new pg.Client({connectionString: url});
await admin.connect();
await admin.query(readFileSync(new URL('../server/sync-schema.sql', import.meta.url), 'utf8'));
await admin.query(readFileSync(new URL('../server/sync-schema.sql', import.meta.url), 'utf8')); // re-applying is safe

const vectors = JSON.parse(readFileSync(new URL('../shared/fixtures/account-sync-v1-vectors.json', import.meta.url), 'utf8'));
let store = createSyncStore(url);
for (const c of vectors.merge) {
  const player = randomUUID();
  await store.ensurePlayer(player);
  let last;
  for (const [i, events] of c.pushes.entries()) {
    last = await store.push(player, 8, events);
    assert.deepEqual({rejected: last.rejected, revision: last.revision}, c.results[i], `${c.name}, push ${i}`);
  }
  assert.deepEqual(last.snapshot, c.final, c.name);
  assert.deepEqual((await store.pull(player, 8, 0)).snapshot ?? c.final, c.final, `${c.name}, pull`);
}
console.log(`PASS sync database: all ${vectors.merge.length} shared merge cases match through Postgres`);

{
  const player = randomUUID();
  await store.ensurePlayer(player);
  await store.push(player, 8, [{kind: 'credit', event_id: 'r1:payout:5', amount: 30}]);
  await store.close(); store = createSyncStore(url); // state survives a new server instance
  const unlock = {kind: 'spend', event_id: 'unlock:wing', amount: 25, for: 'skill'};
  const results = await Promise.all(Array.from({length: 12}, (_, i) => store.push(player, 8, i % 2 ? [unlock] : [{kind: 'credit', event_id: 'r1:payout:5', amount: 30}, unlock])));
  const final = await store.pull(player, 8, 0);
  assert.equal(final.snapshot.balance, 5, 'one credit and one unlock however many devices race');
  assert.deepEqual(final.snapshot.unlocked, ['pulse', 'wing']);
  assert.equal(final.revision, 2);
  assert.ok(results.every(r => r.rejected.length === 0));
  assert.deepEqual(await store.pull(player, 8, 2), {revision: 2, unchanged: true});
  const rows = await admin.query('select event_id from carve_shared_v1.sync_events where player_id=$1 order by event_id', [player]);
  assert.deepEqual(rows.rows.map(r => r.event_id), ['r1:payout:5', 'unlock:wing']);
  await admin.query('delete from carve_shared_v1.players where id=$1', [player]);
  assert.equal((await admin.query('select count(*)::int n from carve_shared_v1.sync_snapshots where player_id=$1', [player])).rows[0].n, 0, 'deleting a player removes its progress');
  console.log('PASS sync database: concurrent pushes from many devices apply each event once, persist, and cascade on delete');
}
await store.close(); await admin.end();
