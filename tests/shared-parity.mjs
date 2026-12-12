// carve-mobile mirrors these files byte-for-byte and copies T by hand. A failure here means a
// cross-platform change: bump the version, keep the old one readable, update the pin and tell mobile.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadGame} from './harness.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const pinned = {
  'shared/common-bellkeeper-v1.json': 'bf7cfb18b7d57eca45a2b551a891c2d1f16c4f22ef1c31100f1c3d426c5d6d7f',
  'shared/common-lantern-reach-v1.json': 'fe66ad56a1f1dfba7178c51d877b7d5ecac18fd3043a06172de157b6770417b5',
  'shared/expedition-presentation-v1.json': 'e6be7d562bb438a06f6ea8b98f8d83ef0e62fcfc6949614690b2c096ffc7fb21',
  'shared/expedition-daily-v1.json': 'f3bdf271240059ea6b23948ccff75b912d4eba7697917256bc77c463bdc2109e',
  'shared/fixtures/expedition-daily-v1-vectors.json': '0b3e7f68bcc859600f9ab1dddc5b9e8cb60279e80e7c3f5607de92601d3b413c',
  'shared/expedition-ghost-v1.json': '925bc128b7a21503a598e2e643636545e6046824d957831b6bd338aca2ee1ea0',
  'shared/expedition-stats-v1.json': 'c2d60f5a475c9934ea2005a682dc1e2d9328ae97421a8043c89f6515412c709d',
  'shared/expedition-layout-v2.json': 'ca1ae383d240c7ec0fa040a40911780a75d3e303ed3a5004970c1ad2a8d11b42',
  'shared/account-sync-v1.json': 'bfcb11fe676387c9d3e06f89e45d70c53f92fb19fcd6f0e33543577deab03101',
  'shared/account-sync-rules.mjs': '6beddf8347b3ce9e14c1097bf6b9baea3469f7ddc203dd9a9bf352aaf4fb694a',
  'shared/fixtures/account-sync-v1-vectors.json': '7be0e20f8a582812373eda8702cde00e694033086161b14aa14b4750f06dd439',
  'shared/bellkeeper-rules.mjs': '57a5d2af1b6bcfe15977b707462350f2694ef30417c6b9ef18f0f08051ad6264',
  'shared/lantern-coaching.mjs': 'f18710958eacf1ce48ea84c51ab89785266f2f5c6d080dfdaac81b67bf1727c9',
  'shared/lantern-rules.mjs': 'cfc63d7c1fd260ad76be8a87628c30be51971e9cb65a5f6b62d4e3b5a3fcb43c',
  'shared/fixtures/expedition-reference-v1.json': '34dd40fe1cd559a88fe0811b066319c3f2332d62f72eb8deb8efcdc91aafd680',
  'shared/fixtures/expedition-reference-v2.json': 'dfa1c44d7103af6f951e3d2d61b7b2862bb7964fe5ed1610435f998968529800',
  'shared/fixtures/expedition-layout-v2-vectors.json': 'a2c0a2d3733fa14924573fa07cd7b396df1b54ae373d7157e0792500e5a1e15a',
  'shared/fixtures/bellkeeper-parity-v1.json': '00497da39e803f65e2ece0ecb51e184c2e031d946f6ad16eb467fb493fd2c8fd',
  'shared/fixtures/expedition-bellkeeper-v1.json': 'dd590bcec18407ac83ee8d0c748e60adec274029455a9101c0bc0f9ebafe3c5c',
  'shared/fixtures/expedition-ui-reference-v1.json': 'ec4d91e76c575590359e39b31f446e675193bea41fa47b00d5aed989a1e4673f',
  'shared/fixtures/lantern-coaching-v1.json': '4faf3a876caecfe0267aeab88e0acabc427c62f4b520d5ed5be9ac10b7a4fc41',
  'shared/fixtures/lantern-parity-v1.json': '92a6d3a021042862e0472d3b761fb2b93864207f050d81116095e6e51bac4347',
};
const T_SHA = 'c701c76ad9703e9ac202d5dc8b2c10b641fd3b401d254c9a99b048322272c891';

for (const [path, hash] of Object.entries(pinned)) {
  assert.equal(sha(readFileSync(new URL('../' + path, import.meta.url))), hash, `${path} changed; native mirrors it`);
}
assert.equal(sha(JSON.stringify(loadGame({production: true}).T)), T_SHA, 'T changed; native copies it by hand');
const look = JSON.parse(readFileSync(new URL('../shared/expedition-presentation-v1.json', import.meta.url), 'utf8'));
const {LOOK} = loadGame({production: true});
assert.deepEqual(LOOK.tips, look.death_tips.tips, 'death tips differ from the shared presentation file');
assert.deepEqual({band: LOOK.sky.band, blend: LOOK.sky.blend, top: LOOK.sky.top, middle: LOOK.sky.middle, bottom: LOOK.sky.bottom}, {band: look.sky.band_m, blend: look.sky.blend_m, top: look.sky.top, middle: look.sky.middle, bottom: look.sky.bottom}, 'sky bands differ from the shared presentation file');
const {rule: _rule, ...haptics} = look.haptics_ms;
assert.deepEqual(LOOK.haptics, haptics, 'haptic durations differ from the shared presentation file');
assert.deepEqual(LOOK.flash, {color: look.perfect_flash.color, alpha: look.perfect_flash.alpha, seconds: look.perfect_flash.seconds}, 'perfect flash differs from the shared presentation file');
const vectors = execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/expedition-layout-vectors.mjs', import.meta.url))], {encoding: 'utf8', maxBuffer: 1 << 26});
assert.equal(vectors, readFileSync(new URL('../shared/fixtures/expedition-layout-v2-vectors.json', import.meta.url), 'utf8'), 'layout v2 vectors no longer match the game; regenerate only with a new layout version');
console.log(`PASS shared parity: ${Object.keys(pinned).length} mirrored files, T and the layout v2 vectors match`);
