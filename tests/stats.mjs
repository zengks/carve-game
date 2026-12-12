import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadGame} from './harness.mjs';
const path=new URL('../src/expedition.html',import.meta.url);
const load=options=>loadGame({path,production:true,...options});
let passed=0;
function test(name,fn){fn();passed++;console.log('PASS stats: '+name);}
const stored=(local,g)=>JSON.parse(local.get(g.Stats.key));

test('launches, runs, days, lives lost, outcomes, time and best are counted on this device only',()=>{
 const local=new Map();const g=load({local});const today=g.Daily.today();
 assert.equal(stored(local,g).launches,1);assert.equal(stored(local,g).runs,0);
 g.Journey.chooseMode('challenge');g.Game.start();let s=stored(local,g);
 assert.equal(s.runs,1);assert.equal(s.daily,0);assert.deepEqual(s.days,[today]);assert.equal(s.first,today);
 g.Player.y=1564;g.Player.stun=0;g.Player.hit(true);s=stored(local,g);
 const stage=g.Level.encounters.indexOf(g.Level.encounter(1564));assert.equal(s.lost_by_stage[stage],1);assert.equal(s.lost_by_100m[1],1,'150 m is the 100-199 m band');
 g.Game.time=42.4;g.Journey.peak=2064;g.Journey.finish('banked');s=stored(local,g);
 assert.equal(s.banked,1);assert.equal(s.gameover,0);assert.equal(s.seconds,42);assert.equal(s.best,200);
 document.getElementById('challenge-menu').onclick();g.Journey.nextDaily=today;g.Game.start();g.Game.time=10;g.Game.start();s=stored(local,g);
 assert.equal(s.runs,3);assert.equal(s.daily,1);assert.equal(s.seconds,52,'a replaced run adds its time');assert.deepEqual(s.days,[today],'one entry per day');
});
test('resuming a saved run is not a new run, and the high band caps at 3000 m',()=>{
 const local=new Map(),session=new Map();let g=load({local,session});g.Journey.chooseMode('challenge');g.Game.start();g.RunSave.write();
 g=load({local,session});assert(g.Game.paused);assert.equal(stored(local,g).runs,1);assert.equal(stored(local,g).launches,2);
 g.Game.togglePause();g.Player.y=90064;g.Player.stun=0;g.Player.hit(true);assert.equal(stored(local,g).lost_by_100m[30],1);
});
test('invalid stored counters start again from blank, and the export is one line in the shared order',()=>{
 const local=new Map([['carve.stats.v1','{"version":1,"days":["2026-02-30"]}']]);const g=load({local});
 const s=stored(local,g);assert.equal(s.launches,1);assert.deepEqual(s.days,[]);
 const shape=Object.keys(JSON.parse(readFileSync(new URL('../shared/expedition-stats-v1.json',import.meta.url),'utf8')).shape);
 const out=JSON.parse(g.Stats.export());assert.deepEqual(Object.keys(out),['contract','platform',...shape]);assert.equal(out.contract,'expedition-stats-v1');assert.equal(out.platform,'web');
 for(const k of Object.keys(g.Stats.blank()))assert(shape.includes(k),k+' is in the shared shape');
 document.getElementById('controls-stats').onclick();assert.equal(document.getElementById('controls-stats-status').textContent,g.Stats.export(),'no clipboard: the text is shown to copy');
});
console.log(`${passed} stats checks passed`);
