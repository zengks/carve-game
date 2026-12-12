// Regenerates shared/fixtures/expedition-ui-reference-v1.json, which carve-mobile mirrors byte-for-byte; a changed output needs a v2.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {loadGame, STEP} from '../tests/harness.mjs';

const release = 'c4dffb61dd5385f5e3760b5a4e02757100450f0c';
const el = id => document.getElementById(id);
const start = (local = new Map(), session = new Map()) => loadGame({production: true, coarse: true, local, session});
const result = {web_commit: release, records: {}, skills: {}};

{
  const local = new Map(), session = new Map();
  let g = start(local, session);
  g.Game.start();
  const active = g.Journey.id;
  const samples = [
    ['first', 540, 180, 61], ['veteran', 820, 90, 47], ['score', 540, 250, 91],
    ['faster', 540, 250, 87], ['tie-second', 540, 250, 87], ['a', 120, 180, 23],
    ['b', 190, 140, 27], ['c', 17, 15, 16], ['d', 39, 40, 15],
    ['e', 72, 35, 18], ['f', 51, 16, 29], ['g', 260, 163, 35], ['spawn', 0, 0, 1],
  ];
  for (const [id, height, score, time] of samples) {
    Object.assign(g.Journey, {id, peak: 64 + height * 10});
    Object.assign(g.Game, {time, score});
    g.Profile.record('banked');
  }
  const firstRanks = g.Profile.records.map(r => r.id);
  assert.deepEqual(firstRanks, ['veteran','faster','tie-second','score','first','g','b','a','e','f']);
  assert.equal(g.Profile.challengeBest, 820);
  g.Journey.id = active;
  Object.assign(g.Journey, {peak: 64 + 700 * 10, fallAnchor: 64 + 700 * 10, wins: 1});
  Object.assign(g.Game, {time: 51, score: 400});
  g.Journey.openRecords();
  const liveRow = g.Profile.records.find(r => r.id === active);
  assert.equal(liveRow.outcome, 'active');
  const rows = el('record-rows').children.map(row => row.textContent);
  g.RunSave.write();
  g = start(local, session);
  assert.equal(g.Journey.id, active);
  assert.equal(g.Profile.records[1].id, active);
  g.Journey.peak = 64 + 850 * 10;
  g.Game.time = 72;
  assert(g.Journey.finish('banked'));
  const ranked = g.Profile.records.map(({id, height, score, time, outcome}) => ({id: id === active ? 'current' : id, height, score, time, outcome}));
  assert.equal(ranked[0].id, 'current');
  assert.equal(ranked[0].outcome, 'banked');
  assert.equal(ranked.filter(r => r.id === 'current').length, 1);
  assert.equal(g.Profile.challengeBest, 850);
  result.records = {inputs: samples, firstRanks, active: {height: 700, score: 400, time: 51, rank: 2, row: rows[1]},
    banked: ranked, best: g.Profile.challengeBest};
}

for (const id of ['pulse','wing','hook']) {
  const local = new Map(), session = new Map();
  let g = start(local, session);
  g.Game.start();
  for (let i = 0; i < 8; i++) g.Game.sim(STEP);
  g.Profile.unlocked = ['pulse','wing','hook'];
  g.Profile.equipped = id;
  g.Profile.save();
  g.Journey.cooldown = 1;
  el('ability').onclick();
  assert(!el('skill-dialog').open);
  assert.equal(g.Journey.cooldown, 1);
  g.Journey.cooldown = 0;
  const pad = el('one-pad');
  pad.dispatch('pointerdown', {pointerId: 1, clientX: 200});
  el('ability').onclick();
  assert(!el('skill-dialog').open);
  pad.dispatch('pointercancel', {pointerId: 1});
  assert(g.Game.paused);
  g.Game.togglePause();
  const snapshot = () => ({paused: g.Game.paused, x: g.Player.x, y: g.Player.y, vy: g.Player.vy,
    time: g.Game.time, cooldown: g.Journey.cooldown, wingTime: g.Journey.wingTime, lessons: [...g.Profile.lessons]});
  const before = snapshot();
  el('ability').onclick();
  assert(el('skill-dialog').open && g.Game.paused);
  const copy = {title: el('skill-title').textContent, text: el('skill-copy').textContent};
  g.Game.frame(300);
  assert.deepEqual(snapshot(), {...before, paused: true});
  el('skill-cancel').onclick();
  assert.deepEqual(snapshot(), before);
  el('ability').onclick();
  g = start(local, session);
  assert(g.Game.paused && !el('skill-dialog').open);
  assert.deepEqual(g.Profile.lessons, []);
  g.Game.togglePause();
  el('ability').onclick();
  if (id === 'hook') g.Player.x = 10000;
  el('skill-confirm').onclick();
  const firstConfirm = snapshot();
  assert.deepEqual(firstConfirm.lessons, [id]);
  el('skill-confirm').onclick();
  assert.deepEqual(snapshot(), firstConfirm);
  if (id === 'hook') {
    assert.equal(g.Journey.cooldown, 0, 'Out-of-range Skyhook remembers the lesson without spending a charge');
    g.Player.x = before.x;
    el('ability').onclick();
    assert(g.Game.returning && el('return-label').textContent === 'SKYHOOK TRANSFER');
    g.Game.tickReturn(2);
  }
  assert.equal(g.Journey.cooldown, g.Journey.skills[id].cd);
  const actualUse = snapshot();
  g = start(local, session);
  assert.deepEqual(g.Profile.lessons, [id]);
  assert.equal(g.Journey.cooldown, actualUse.cooldown);
  result.skills[id] = {copy, initial: before, firstConfirm, actualUse, coldPause: g.Game.paused};
}

const file = new URL('../shared/fixtures/expedition-ui-reference-v1.json', import.meta.url);
writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
console.log('Verified released top-ten ranking, active/banked recovery, and first-use gates for all three skills.');
