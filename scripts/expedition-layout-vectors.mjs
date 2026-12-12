// Regenerates shared/fixtures/expedition-layout-v2-vectors.json, which carve-mobile mirrors byte-for-byte.
// Usage: node scripts/expedition-layout-vectors.mjs [--write]; without --write it prints the JSON.
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadGame} from '../tests/harness.mjs';

const out = fileURLToPath(new URL('../shared/fixtures/expedition-layout-v2-vectors.json', import.meta.url));
const seeds = [1, 4242, 2147483646, 2147483647];
const segments = [0, 1, 2, 3, 4, 5, 6, 7, 8, 100, 1000];
const ranges = [[24, 40], [150, 160], [2996, 3004], [29996, 30004]];
const blockFields = ['id','x','y','w','h','kind','mechanic','feature','spine','rescue','shortcut','rest','grip','bell'];

function game(seed, layout, session = new Map()) {
  const g = loadGame({production: true, session});
  g.Game.start();
  g.Journey.seed = seed; g.Journey.layout = layout; g.Level.build();
  return g;
}

function rows(g, from, to) {
  const L = g.Level, result = [];
  for (let r = from; r <= to; r++) {
    L.ensure(150 + r * 230);
    const blocks = L.blocks.filter(b => b.row === r).map(b => Object.fromEntries(blockFields.filter(k => b[k] !== undefined && b[k] !== '' && b[k] !== false).map(k => [k, b[k]])));
    const poles = L.poles.filter(p => p.row === r).map(({id, x, y}) => ({id, x, y}));
    const zones = L.zones.filter(z => z.row === r).map(({x, y, w, h, type, direction}) => ({x, y, w, h, type, direction}));
    const rifts = L.portals.filter(p => p.row === r).map(p => ({id: p.id, type: p.type, sequence: Array.from({length: 4}, (_, i) => Math.floor(L.random(p.row, i + 22) * 3))}));
    const landmarks = L.landmarks.filter(l => l.row === r).map(l => l.name);
    result.push({row: r, local: L.local(r), stage: L.stageOf(r), blocks, poles, zones, rifts, landmarks});
  }
  return result;
}

function saveCases() {
  const cases = [['absent', undefined], ['1', 1], ['2', 2], ['3', 3], ['"2"', '2'], ['2.5', 2.5], ['null', null]];
  return cases.map(([name, value]) => {
    const session = new Map(), g = game(4242, 2, session);
    g.RunSave.write();
    const key = g.RunSave.key, save = JSON.parse(session.get(key));
    if (value === undefined) delete save.layout; else save.layout = value;
    session.set(key, JSON.stringify(save));
    const restored = loadGame({production: true, session});
    const accepted = restored.Journey.seed === 4242 && restored.Journey.id === g.Journey.id;
    return {layout: name, accepted, ...(accepted ? {restored_layout: restored.Journey.layout} : {})};
  });
}

const vectors = {
  layout: 2,
  spec: 'shared/expedition-layout-v2.json',
  orders: seeds.map(seed => {
    const g = game(seed, 2);
    return {seed, segments: Object.fromEntries(segments.map(k => [k, g.Level.order(k).join('')]))};
  }),
  layout_1_orders: {seed: 4242, segments: Object.fromEntries(segments.map(k => [k, game(4242, 1).Level.order(k).join('')]))},
  rows: [1, 4242].flatMap(seed => [1, 2].flatMap(layout => ranges.map(([from, to]) => ({seed, layout, from, to, rows: rows(game(seed, layout), from, to)})))),
  save_layout: saveCases(),
};

const json = JSON.stringify(vectors, null, 2) + '\n';
if (process.argv.includes('--write')) writeFileSync(out, json);
else process.stdout.write(json);
