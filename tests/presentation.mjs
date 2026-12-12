import assert from 'node:assert/strict';
import {loadGame} from './harness.mjs';
let passed=0;
function test(name,fn){fn();passed++;console.log('PASS presentation: '+name);}
const pulses=[];
Object.defineProperty(globalThis.navigator,'vibrate',{value:ms=>{pulses.push(ms);return true;},configurable:true});
function perfect(g){
 const wall=g.Level.blocks.find(b=>b.id!=='ground'&&b.kind!=='spike'&&!g.Game.rewarded.has(b.id)&&g.Journey.eligible(b.row??0));
 assert(wall,'an unrewarded wall');g.Player.award({n:'perfect',flow:g.T.FLOW_PERFECT,mul:2},wall);
}

test('the sky holds a band colour, blends over the last 60 m, and cycles every five bands',()=>{
 const {Game,LOOK}=loadGame({production:true}),top=LOOK.sky.top;
 assert.equal(Game.skyAt(top,0),top[0]);assert.equal(Game.skyAt(top,439),top[0]);
 assert.notEqual(Game.skyAt(top,470),top[0]);assert.notEqual(Game.skyAt(top,470),top[1]);
 assert.equal(Game.skyAt(top,500),top[1]);assert.equal(Game.skyAt(top,2500),top[0]);
});
test('a rewarded PERFECT flashes and vibrates; Reduce motion skips the flash and Vibration off stops pulses',()=>{
 const g=loadGame({production:true});g.Journey.chooseMode('challenge');g.Game.start();
 pulses.length=0;g.Game.reducedMotion=false;perfect(g);
 assert.notEqual(g.Game.flashAt,null);assert.deepEqual(pulses,[g.LOOK.haptics.perfect]);
 g.Game.flashAt=null;g.Game.reducedMotion=true;pulses.length=0;perfect(g);
 assert.equal(g.Game.flashAt,null,'no flash under Reduce motion');assert.deepEqual(pulses,[g.LOOK.haptics.perfect],'vibration is its own setting');
 document.getElementById('controls-vibration').onclick();assert.equal(g.Haptics.on,false);
 pulses.length=0;perfect(g);g.Sfx.jump();g.Sfx.latch();assert.deepEqual(pulses,[]);
});
console.log(`${passed} presentation checks passed`);
