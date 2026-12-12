import assert from 'node:assert/strict';
import {appleAssociation, androidAssetLinks, returnPage} from '../server/app-links.mjs';

const FP = Array.from({length: 32}, (_, i) => i.toString(16).padStart(2, '0')).join(':');
assert.equal((await appleAssociation({})()).status, 404, 'not served until configured');
assert.equal((await appleAssociation({CARVE_APPLE_APP_IDS: 'bad'})()).status, 404);
const aasa = await appleAssociation({CARVE_APPLE_APP_IDS: 'ABCDE12345.com.zengks.carve'})();
assert.equal(aasa.headers.get('content-type'), 'application/json');
assert.deepEqual(await aasa.json(), {webcredentials: {apps: ['ABCDE12345.com.zengks.carve']}, applinks: {details: [{appIDs: ['ABCDE12345.com.zengks.carve'], components: [{'/': '/native/return/ios'}]}]}});
assert.equal((await androidAssetLinks({CARVE_ANDROID_PACKAGE: 'com.zengks.carve'})()).status, 404);
assert.equal((await androidAssetLinks({CARVE_ANDROID_PACKAGE: 'com.zengks.carve', CARVE_ANDROID_CERT_SHA256: 'AB:CD'})()).status, 404);
const links = await androidAssetLinks({CARVE_ANDROID_PACKAGE: 'com.zengks.carve', CARVE_ANDROID_CERT_SHA256: FP + ', ' + FP.toUpperCase()})();
assert.equal(links.headers.get('content-type'), 'application/json');
assert.deepEqual(await links.json(), [{relation: ['delegate_permission/common.handle_all_urls'], target: {namespace: 'android_app', package_name: 'com.zengks.carve', sha256_cert_fingerprints: [FP.toUpperCase(), FP.toUpperCase()]}}]);
const page = await returnPage()();
assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
assert.ok(!(await page.text()).includes('code'), 'the return page never echoes the sign-in code');
console.log('PASS app links: AASA and assetlinks are served only when configured, in the documented formats; the return page leaks nothing');
