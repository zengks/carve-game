import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {loadGame} from './harness.mjs';
const path=new URL('../src/expedition.html',import.meta.url);
const fixture=new URL('../shared/fixtures/expedition-daily-v1-vectors.json',import.meta.url);
const load=options=>loadGame({path,production:true,...options});
let passed=0;
function test(name,fn){fn();passed++;console.log('PASS daily: '+name);}
// Independent FNV-1a so a bug in the game's copy cannot hide itself.
const fnv=text=>{let h=2166136261;for(const b of Buffer.from(text,'ascii')){h^=b;h=Math.imul(h,16777619)>>>0;}return h;};
const dates=['2026-12-01','2026-12-11','2026-12-31','2027-01-01','2027-02-28','2027-03-01','2027-12-31','2028-02-28','2028-02-29','2028-03-01','2030-06-15','2099-12-31'];

test('the seed is FNV-1a of the date, numbers count from 2026-12-01, and the shared vectors match',()=>{
 assert.equal(fnv('a'),0xe40c292c);assert.equal(fnv('foobar'),0xbf9cf968);
 const {Daily}=load();
 const vectors={contract:'expedition-daily-v1',dates:dates.map(date=>({date,fnv:fnv('carve-daily-v1:'+date),seed:Daily.seed(date),number:Daily.number(date)}))};
 assert(vectors.dates.some(v=>v.fnv>=2147483646)&&vectors.dates.some(v=>v.fnv<2147483646),'vectors cover both sides of the modulo');
 for(const v of vectors.dates){assert.equal(v.seed,fnv('carve-daily-v1:'+v.date)%2147483646+1);assert(v.seed>=1&&v.seed<=2147483647);}
 assert.equal(Daily.number('2026-12-01'),1);assert.equal(Daily.number('2026-12-11'),11);assert.equal(Daily.number('2027-01-01'),32);
 const text=JSON.stringify(vectors,null,1)+'\n';
 if(process.argv.includes('--write'))writeFileSync(fixture,text);
 assert.equal(readFileSync(fixture,'utf8'),text,'daily vectors drifted; a new seed rule needs a new contract version');
});
test('only real calendar dates are valid, and today is the local calendar date',()=>{
 const {Daily}=load();const now=new Date();
 assert.equal(Daily.today(),[now.getFullYear(),now.getMonth()+1,now.getDate()].map((n,i)=>String(n).padStart(i?2:4,'0')).join('-'));
 for(const d of ['2028-02-29','2026-12-11'])assert(Daily.valid(d),d);
 for(const d of ['2027-02-29','2026-13-01','2026-12-1','x',null,20261211])assert(!Daily.valid(d),String(d));
});
test('a Daily run uses the date seed with Challenge rules and survives a reload; a tampered seed does not',()=>{
 const session=new Map(),local=new Map();let g=load({session,local});const today=g.Daily.today();
 g.Journey.nextDaily=today;g.Game.start();
 assert.equal(g.Journey.daily,today);assert.equal(g.Journey.seed,g.Daily.seed(today));assert.equal(g.Journey.mode,'challenge');assert.equal(g.Journey.lives,3);
 g.RunSave.write();g=load({session,local});assert.equal(g.Journey.daily,today);assert.equal(g.Journey.seed,g.Daily.seed(today));
 const key=[...session.keys()].find(k=>JSON.parse(session.get(k))?.daily===today);const d=JSON.parse(session.get(key));d.seed=d.seed%2147483646+1;session.set(key,JSON.stringify(d));
 g=load({session,local});assert.notEqual(g.Journey.seed,d.seed,'a Daily save whose seed does not match its date is refused');
 g.Journey.nextDaily=null;g.Game.start();assert.equal(g.Journey.daily,null,'an ordinary run is not a Daily');
});
test('the first finished Daily run is scored; replays keep it and copy the scored result',()=>{
 const local=new Map();const g=load({local});const today=g.Daily.today(),n=g.Daily.number(today);
 g.Journey.nextDaily=today;g.Game.start();g.Game.perfects=5;g.Journey.peak=4184;g.Journey.lives=2;g.Journey.finish('banked');
 assert.deepEqual(g.Profile.daily,{date:today,number:n,height:412,perfects:5,lives:2});
 assert.equal(document.getElementById('challenge-result-title').textContent,`DAILY #${n} · CHALLENGE BANKED`);
 assert.equal(g.Profile.records.find(r=>r.id===g.Journey.id).daily,today);
 document.getElementById('challenge-retry').onclick();assert.equal(g.Journey.daily,today,'Climb again replays today\'s Daily');
 g.Journey.peak=9064;g.Journey.finish('banked');assert.equal(g.Profile.daily.height,412,'a replay does not replace the scored result');
 assert.match(document.getElementById('challenge-result-share-text').textContent,/stays 412 m/);
 document.getElementById('challenge-result-share').onclick();
 assert.equal(document.getElementById('challenge-result-share-text').textContent,`CARVE Daily #${n} · 412 m · 5 PERFECT · 2 lives left (copy this text)`);
 assert.equal(JSON.parse(local.get(g.Profile.key)).daily.height,412,'the scored result is saved');
 assert.equal(g.Daily.share({date:today,height:7,perfects:0,lives:1}),`CARVE Daily #${n} · 7 m · 0 PERFECT · 1 life left`);
});
test('a malformed stored Daily result is ignored',()=>{
 const local=new Map();let g=load({local});g.Profile.save();const d=JSON.parse(local.get(g.Profile.key));
 d.daily={date:'2026-12-11',number:99,height:5,perfects:0,lives:3};local.set(g.Profile.key,JSON.stringify(d));
 g=load({local});g.Profile.load();assert.equal(g.Profile.daily,null);
});
test('the scored Daily run leaves a ghost that replays of that date follow; other runs record and show none',()=>{
 const local=new Map(),session=new Map();let g=load({local,session});const today=g.Daily.today();
 g.Journey.nextDaily=today;g.Game.start();for(let i=0;i<120;i++)g.Game.sim(1/120);
 const rec=g.Ghost.rec.xy;assert(rec.length>=20&&rec.length%2===0,'about ten samples a second');assert(rec.every(Number.isInteger));
 g.Journey.peak=1064;g.Journey.finish('banked');
 const kept=JSON.parse(local.get(g.Ghost.key));assert.equal(kept.date,today);assert.equal(kept.height,100);assert.deepEqual(kept.xy,rec);
 document.getElementById('challenge-retry').onclick();assert(g.Ghost.saved,'a replay loads the ghost');
 assert.deepEqual(g.Ghost.at(0),{x:rec[0],y:rec[1]});
 const mid=g.Ghost.at(0.05);assert.equal(mid.y,(rec[1]+rec[3])/2);assert.deepEqual(g.Ghost.at(1e6),{x:rec.at(-2),y:rec.at(-1)},'holds the last sample');
 for(let i=0;i<24;i++)g.Game.sim(1/120);g.Journey.peak=9064;g.Journey.finish('banked');assert.deepEqual(JSON.parse(local.get(g.Ghost.key)).xy,rec,'a replay never replaces the ghost');
 document.getElementById('challenge-menu').onclick();g.Journey.nextDaily=null;g.Game.start();assert.equal(g.Ghost.rec,null);assert.equal(g.Ghost.saved,null);
 g.Journey.finish('banked');g.Journey.nextDaily=today;g.Game.start();g.RunSave.write();g=load({local,session});
 assert.equal(g.Journey.daily,today);assert.equal(g.Ghost.rec,null,'a resumed Daily records nothing');assert(g.Ghost.saved,'but still shows the ghost');
 local.set(g.Ghost.key,'{"version":1,"date":"'+today+'","xy":[1,2,3]}');assert.equal(g.Ghost.load(today),null,'odd-length ghost refused');
 local.set(g.Ghost.key,'not json');assert.equal(g.Ghost.load(today),null,'corrupt ghost refused');
});
console.log(`${passed} daily checks passed`);
