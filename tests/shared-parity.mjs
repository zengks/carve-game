// carve-mobile mirrors these files byte-for-byte and copies T by hand. A failure here means a
// cross-platform change: bump the version, keep the old one readable, update the pin and tell mobile.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {loadGame} from './harness.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const pinned = {
  'shared/common-bellkeeper-v1.json': 'bf7cfb18b7d57eca45a2b551a891c2d1f16c4f22ef1c31100f1c3d426c5d6d7f',
  'shared/common-lantern-reach-v1.json': 'fe66ad56a1f1dfba7178c51d877b7d5ecac18fd3043a06172de157b6770417b5',
  'shared/bellkeeper-rules.mjs': '57a5d2af1b6bcfe15977b707462350f2694ef30417c6b9ef18f0f08051ad6264',
  'shared/lantern-coaching.mjs': 'f18710958eacf1ce48ea84c51ab89785266f2f5c6d080dfdaac81b67bf1727c9',
  'shared/lantern-rules.mjs': 'cfc63d7c1fd260ad76be8a87628c30be51971e9cb65a5f6b62d4e3b5a3fcb43c',
  'shared/fixtures/bellkeeper-parity-v1.json': '00497da39e803f65e2ece0ecb51e184c2e031d946f6ad16eb467fb493fd2c8fd',
  'shared/fixtures/expedition-bellkeeper-v1.json': 'dd590bcec18407ac83ee8d0c748e60adec274029455a9101c0bc0f9ebafe3c5c',
  'shared/fixtures/expedition-ui-reference-v1.json': 'ec4d91e76c575590359e39b31f446e675193bea41fa47b00d5aed989a1e4673f',
  'shared/fixtures/lantern-coaching-v1.json': '4faf3a876caecfe0267aeab88e0acabc427c62f4b520d5ed5be9ac10b7a4fc41',
  'shared/fixtures/lantern-parity-v1.json': '92a6d3a021042862e0472d3b761fb2b93864207f050d81116095e6e51bac4347',
};
const T_SHA = '03b4f9aad971a5abaa9d6dd2b5e409abd6b091dd6312568ac3fa7d5bcf2faf6b';

for (const [path, hash] of Object.entries(pinned)) {
  assert.equal(sha(readFileSync(new URL('../' + path, import.meta.url))), hash, `${path} changed; native mirrors it`);
}
assert.equal(sha(JSON.stringify(loadGame({production: true}).T)), T_SHA, 'T changed; native copies it by hand');
console.log(`PASS shared parity: ${Object.keys(pinned).length} mirrored files and T match their pins`);
