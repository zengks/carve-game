// Files a domain serves so the native apps can receive sign-in returns (contract native_setup).
// Built from env so the Team ID and signing fingerprints are configured per deployment, not committed.
// Apple: https://developer.apple.com/documentation/xcode/supporting-associated-domains (https, no redirects).
// Android: https://developer.android.com/training/app-links/configure-assetlinks (application/json, https, no redirects).
const headers = {'content-type': 'application/json', 'cache-control': 'public, max-age=3600'};
const list = v => (v ?? '').split(',').map(s => s.trim()).filter(Boolean);
const APP_ID = /^[A-Z0-9]{10}\.[A-Za-z0-9.-]+$/, FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/, PACKAGE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const missing = () => new Response('Not found', {status: 404});

export function appleAssociation(env) {
  const apps = list(env.CARVE_APPLE_APP_IDS);
  if (!apps.length || !apps.every(a => APP_ID.test(a))) return missing;
  // Apple's docs do not say which service an HTTPS ASWebAuthenticationSession callback needs, so both are
  // declared; applinks is limited to the iOS return path.
  const body = JSON.stringify({webcredentials: {apps}, applinks: {details: [{appIDs: apps, components: [{'/': '/native/return/ios'}]}]}});
  return () => new Response(body, {headers});
}

export function androidAssetLinks(env) {
  const prints = list(env.CARVE_ANDROID_CERT_SHA256).map(s => s.toUpperCase()), pkg = env.CARVE_ANDROID_PACKAGE;
  if (!PACKAGE.test(pkg ?? '') || !prints.length || !prints.every(p => FINGERPRINT.test(p))) return missing;
  const body = JSON.stringify([{relation: ['delegate_permission/common.handle_all_urls'], target: {namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: prints}}]);
  return () => new Response(body, {headers});
}

// Shown only when the app did not take the return link (not installed, or the link was not verified).
export function returnPage() {
  const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>CARVE</title>' +
    '<body style="font-family:system-ui;background:#04060f;color:#e8f4ff;display:grid;place-items:center;min-height:90vh;text-align:center">' +
    '<main><h1>Return to CARVE</h1><p>Sign-in finished in the browser. Open the CARVE app to continue.</p></main></body>';
  return () => new Response(html, {headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer'}});
}
