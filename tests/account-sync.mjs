import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {blank, push, pull, snapshot, refresh} from '../shared/account-sync-rules.mjs';

const fixture = new URL('../shared/fixtures/account-sync-v1-vectors.json', import.meta.url);
const rec = (run_id, height, extra = {}) => ({run_id, mode: 'challenge', outcome: 'banked', height, score: height * 2, seconds: 60, lives: 1, ...extra});
const cases = [], refreshCases = [];
let passed = 0;
function merge(name, pushes, check) {
  let state = blank(); const results = [];
  for (const events of pushes) { const r = push(state, events); state = r.state; results.push({rejected: r.rejected, revision: state.revision}); }
  check(state, results);
  cases.push({name, pushes, results, final: snapshot(state)});
  passed++; console.log('PASS account-sync: ' + name);
}

merge('records union by run_id; a retry is a no-op and a changed payload keeps the server copy', [
  [{kind: 'record', record: rec('web-1', 120)}],
  [{kind: 'record', record: rec('web-1', 120)}, {kind: 'record', record: rec('ios-1', 90)}],
  [{kind: 'record', record: rec('web-1', 999)}],
], (s, r) => {
  assert.deepEqual(s.records.map(x => x.run_id), ['web-1', 'ios-1']);
  assert.equal(s.records[0].height, 120);
  assert.deepEqual(r[2].rejected, [{event: 'web-1', reason: 'conflict'}]);
  assert.equal(r[2].revision, 2, 'a push that changes nothing keeps the revision');
});
merge('active records never sync, and records keep the top 10 per mode', [
  [{kind: 'record', record: rec('a', 5, {outcome: 'active'})}],
  Array.from({length: 12}, (_, i) => ({kind: 'record', record: rec('r' + i, 10 + i)})),
  [{kind: 'record', record: rec('p', 7, {mode: 'practice'})}],
], (s, r) => {
  assert.deepEqual(r[0].rejected, [{event: 'a', reason: 'active'}]);
  assert.equal(s.records.filter(x => x.mode === 'challenge').length, 10);
  assert.equal(s.records[0].run_id, 'r11');
  assert.equal(s.bests.challenge, 21); assert.equal(s.bests.practice, 7);
});
merge('a retried record with its keys in another order is the same record', [
  [{kind: 'record', record: rec('web-9', 50)}],
  [{kind: 'record', record: Object.fromEntries(Object.entries(rec('web-9', 50)).reverse())}],
], (s, r) => { assert.deepEqual(r[1].rejected, []); assert.equal(s.records.length, 1); });
merge('0 m records are refused as unranked and never push a real climb out', [
  [{kind: 'record', record: rec('zero', 0)}, {kind: 'record', record: rec('real', 1)}],
], (s, r) => {
  assert.deepEqual(r[0].rejected, [{event: 'zero', reason: 'unranked'}]);
  assert.deepEqual(s.records.map(x => x.run_id), ['real']);
});
merge('import bests must be an object, not an array', [
  [{kind: 'import', grant_id: 'g5', bounty: 5, records: [], unlocked: [], bests: [300]}],
], (s, r) => { assert.deepEqual(r[0].rejected, [{event: 'g5', reason: 'invalid'}]); assert.equal(s.balance, 0); });
merge('names are limited to 32 code points, not UTF-16 units', [
  [{kind: 'profile', name: '🧗'.repeat(32), at: 1}],
  [{kind: 'profile', name: '🧗'.repeat(33), at: 2}],
], (s, r) => {
  assert.equal([...s.profile.name.value].length, 32);
  assert.deepEqual(r[1].rejected, [{event: 'profile', reason: 'invalid'}]);
});
merge('bests merge by max and only grow', [
  [{kind: 'best', mode: 'challenge', height: 300}], [{kind: 'best', mode: 'challenge', height: 200}],
], s => assert.equal(s.bests.challenge, 300));
merge('the same unlock on two devices is paid once', [
  [{kind: 'credit', event_id: 'web-1:payout:5', amount: 60}],
  [{kind: 'spend', event_id: 'unlock:wing', amount: 25, for: 'skill'}],
  [{kind: 'spend', event_id: 'unlock:wing', amount: 25, for: 'skill'}],
], s => { assert.equal(s.balance, 35); assert.deepEqual(s.unlocked, ['pulse', 'wing']); });
merge('a run\'s credits fund its later spends only in run order; a refused in-run spend is reported and the balance stands', [
  [{kind: 'spend', event_id: 'ios-2:camp:11', amount: 6, for: 'camp'}, {kind: 'credit', event_id: 'ios-2:payout:5', amount: 4}],
  [{kind: 'credit', event_id: 'web-3:payout:5', amount: 10}, {kind: 'spend', event_id: 'web-3:camp:11', amount: 6, for: 'camp'}],
], (s, r) => {
  assert.deepEqual(r[0].rejected, [{event: 'ios-2:camp:11', reason: 'insufficient'}]);
  assert.equal(s.balance, 8);
});
merge('a refused unlock leaves the skill locked and equipping it is refused', [
  [{kind: 'spend', event_id: 'unlock:hook', amount: 50, for: 'skill'}, {kind: 'equip', skill: 'hook', at: 10}],
], (s, r) => {
  assert.deepEqual(r[0].rejected, [{event: 'unlock:hook', reason: 'insufficient'}, {event: 'equip', reason: 'locked'}]);
  assert.deepEqual(s.unlocked, ['pulse']); assert.equal(s.equipped.skill, 'pulse');
});
merge('import grants bounty, records, unlocks and bests once; a retried grant adds nothing', [
  [{kind: 'import', grant_id: 'g1', bounty: 40, records: [rec('guest-1', 150)], unlocked: ['pulse', 'wing'], bests: {challenge: 180, practice: 30}}],
  [{kind: 'import', grant_id: 'g1', bounty: 40, records: [rec('guest-1', 150)], unlocked: ['wing'], bests: {challenge: 180}}],
], s => {
  assert.equal(s.balance, 40); assert.deepEqual(s.unlocked, ['pulse', 'wing']);
  assert.equal(s.records.length, 1); assert.deepEqual(s.bests, {challenge: 180, practice: 30});
});
merge('an imported unlock makes a later paid unlock from another device free', [
  [{kind: 'import', grant_id: 'g2', bounty: 0, records: [], unlocked: ['wing'], bests: {}}],
  [{kind: 'credit', event_id: 'and-1:payout:5', amount: 30}, {kind: 'spend', event_id: 'unlock:wing', amount: 25, for: 'skill'}],
], s => { assert.equal(s.balance, 30); assert.deepEqual(s.unlocked, ['pulse', 'wing']); });
merge('an import after a paid unlock adds nothing for that skill', [
  [{kind: 'credit', event_id: 'web-4:payout:5', amount: 30}, {kind: 'spend', event_id: 'unlock:wing', amount: 25, for: 'skill'}],
  [{kind: 'import', grant_id: 'g3', bounty: 10, records: [], unlocked: ['wing'], bests: {}}],
], s => { assert.equal(s.balance, 15); assert.deepEqual(s.unlocked, ['pulse', 'wing']); });
merge('equipped, avatar and name: last writer wins by client time, ties keep the server value', [
  [{kind: 'import', grant_id: 'g4', bounty: 0, records: [], unlocked: ['wing', 'hook'], bests: {}}],
  [{kind: 'equip', skill: 'hook', at: 200}, {kind: 'equip', skill: 'wing', at: 100}, {kind: 'profile', avatar: 'sprig', name: 'Ada', at: 50}],
  [{kind: 'equip', skill: 'wing', at: 200}, {kind: 'profile', name: 'Bo', at: 50}, {kind: 'profile', avatar: 'aster', at: 60}],
], s => {
  assert.equal(s.equipped.skill, 'hook');
  assert.deepEqual(s.profile, {avatar: {value: 'aster', at: 60}, name: {value: 'Ada', at: 50}});
});
merge('lessons merge as a set', [
  [{kind: 'lesson', id: 'wing'}, {kind: 'lesson', id: 'pulse'}], [{kind: 'lesson', id: 'wing'}],
], s => assert.deepEqual(s.lessons, ['pulse', 'wing']));
merge('Daily: the first accepted result per date wins; older dates are ignored', [
  [{kind: 'daily', result: {date: '2026-12-11', number: 11, height: 400, perfects: 5, lives: 2}}],
  [{kind: 'daily', result: {date: '2026-12-11', number: 11, height: 900, perfects: 9, lives: 3}}],
  [{kind: 'daily', result: {date: '2026-12-10', number: 10, height: 50, perfects: 0, lives: 0}}],
  [{kind: 'daily', result: {date: '2026-12-12', number: 12, height: 70, perfects: 1, lives: 0}}],
], s => assert.equal(s.daily.date, '2026-12-12'));
merge('malformed events are rejected without changing anything', [
  [{kind: 'credit', event_id: 'unlock:wing', amount: 5}, {kind: 'credit', event_id: 'x', amount: -1}, {kind: 'spend', event_id: 'import:g', amount: 0}, {kind: 'nope'}, null],
], (s, r) => { assert.equal(r[0].rejected.length, 5); assert.equal(s.revision, 0); assert.equal(s.balance, 0); });

// Pull returns the whole snapshot, or unchanged when the client is current.
{
  const {state} = push(blank(), [{kind: 'lesson', id: 'pulse'}]);
  assert.deepEqual(pull(state, 1), {revision: 1, unchanged: true});
  assert.equal(pull(state, 0).snapshot.lessons[0], 'pulse');
  assert.equal(pull(state, 0).snapshot.seen, undefined, 'event ids stay on the server');
  passed++; console.log('PASS account-sync: pull returns unchanged at the current revision and never exposes event ids');
}

// Refresh tokens: single use, a 60 s lost-response window, then family revocation.
{
  let f = {prefix: 'fam', counter: 0, current: 'fam:0', previous: null, rotatedAt: 0, revoked: false};
  const steps = [['fam:0', 1000], ['fam:0', 1030], ['fam:1', 1040], ['fam:0', 1200], ['fam:2', 1210]];
  const results = steps.map(([token, now]) => { const r = refresh(f, token, now); f = r.family; return r.result; });
  assert.deepEqual(results, ['fam:1', 'fam:1', 'fam:2', 'revoked', 'revoked']);
  refreshCases.push({start: {prefix: 'fam', counter: 0, current: 'fam:0', previous: null, rotatedAt: 0, revoked: false}, steps, results});
  passed++; console.log('PASS account-sync: refresh is single use with a 60 s retry window, and later reuse revokes the family');
}

const text = JSON.stringify({contract: 'account-sync-v1', merge: cases, refresh: refreshCases}, null, 1) + '\n';
if (process.argv.includes('--write')) writeFileSync(fixture, text);
assert.equal(readFileSync(fixture, 'utf8'), text, 'account sync vectors drifted from shared/account-sync-rules.mjs');
console.log(`${passed} account-sync checks passed`);
