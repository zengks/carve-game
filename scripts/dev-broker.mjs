// Simulated Apple and Google around the real native broker and web account handler, for tests and scripts/sync-dev.mjs only.
// Never imported by api/ or server/, so it cannot reach a deployment.
import {randomBytes} from 'node:crypto';
import {generateKeyPair, exportJWK, exportPKCS8, createLocalJWKSet, SignJWT} from 'jose';
import {createOidc} from '../server/oidc.mjs';
import {createNativeBrokerHandler} from '../server/native-broker.mjs';
import {createNativeFetchHandler} from '../server/native-vercel.mjs';
import {createWebAccountHandler} from '../server/web-account.mjs';

const secret = () => randomBytes(32).toString('base64url');

// Broker settings with synthetic provider credentials. origin must be https; requests are handed to the
// handler as Requests on that origin, whatever address the local server listens on.
export async function devBrokerEnv({databaseUrl, origin, clients}) {
  return {
    CARVE_APP_ORIGIN: origin, CARVE_SESSION_SECRET: randomBytes(32).toString('hex'), CARVE_SHARED_DATABASE_URL: databaseUrl,
    CARVE_NATIVE_CLIENTS: JSON.stringify(Object.fromEntries(Object.entries(clients).map(([id, redirect_uri]) => [id, {redirect_uri, broker_url: origin + '/native/authorize'}]))),
    CARVE_GOOGLE_CLIENT_ID: 'dev-google-web', CARVE_GOOGLE_CLIENT_SECRET: secret(),
    CARVE_APPLE_SERVICE_ID: 'dev-apple-service', CARVE_APPLE_TEAM_ID: 'DEVTEAM', CARVE_APPLE_KEY_ID: 'dev',
    CARVE_APPLE_PRIVATE_KEY: await exportPKCS8((await generateKeyPair('ES256', {extractable: true})).privateKey),
  };
}

export async function createDevBroker({env, database, webDatabase, now}) {
  const rsa = await generateKeyPair('RS256'), jwk = {...await exportJWK(rsa.publicKey), kid: 'dev', alg: 'RS256'};
  const codes = new Map(), revocations = [];
  let revokeOk = true;
  const oidc = createOidc(env, {now, keyResolvers: {apple: createLocalJWKSet({keys: [jwk]}), google: createLocalJWKSet({keys: [jwk]})},
    transport: async (endpoint, init) => {
      if (endpoint === 'https://appleid.apple.com/auth/revoke') { revocations.push(init.body.get('token')); return new Response(null, {status: revokeOk ? 200 : 400}); }
      const item = codes.get(init.body.get('code'));
      if (!item || item.used) return new Response('{}', {status: 400});
      item.used = true;
      return Response.json({id_token: item.token, refresh_token: 'provider-refresh-' + item.sub, access_token: 'provider-access'});
    }});
  const brokerFetch = createNativeFetchHandler(createNativeBrokerHandler({env, database, oidc, now}));
  const accountFetch = createNativeFetchHandler(createWebAccountHandler({env, database: webDatabase, oidc, now}));
  const origin = env.CARVE_APP_ORIGIN;
  const cookiesOf = r => r.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => !c.endsWith('='));

  // The provider's consent screen: signs an ID token for `subject` and returns the one-use code.
  async function consent(auth, subject, provider) {
    const code = secret(), t = now() / 1000;
    codes.set(code, {sub: subject, token: await new SignJWT({iss: provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com',
      aud: auth.searchParams.get('client_id'), sub: subject, nonce: auth.searchParams.get('nonce'), iat: t, exp: t + 300}).setProtectedHeader({alg: 'RS256', kid: 'dev'}).sign(rsa.privateKey)});
    return code;
  }

  // Plays the browser for a web flow started by POST /api/account: consent as `subject`, then the callback,
  // carrying `cookies` (the browser's jar, as 'name=value' strings). Returns {outcome, cookies} with the updated jar.
  async function completeWeb(authUrl, subject, provider, cookies, {revokeFails = false, cancel = false} = {}) {
    const auth = new URL(authUrl), state = auth.searchParams.get('state');
    const params = cancel ? {error: 'access_denied', state} : {code: await consent(auth, subject, provider), state};
    const merge = (jar, r) => { const next = new Map(jar.map(c => [c.split('=')[0], c]));
      for (const c of r.headers.getSetCookie().map(c => c.split(';')[0])) c.endsWith('=') ? next.delete(c.split('=')[0]) : next.set(c.split('=')[0], c);
      return [...next.values()]; };
    revokeOk = !revokeFails;
    try {
      let jar = cookies, done;
      if (provider === 'apple') {
        const posted = await accountFetch(new Request(origin + '/api/account/callback/apple', {method: 'POST',
          headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(params)}));
        jar = merge(jar, posted);
        done = await accountFetch(new Request(origin + '/api/account/callback/apple?finalize=1', {headers: {cookie: jar.join('; ')}}));
      } else {
        done = await accountFetch(new Request(origin + '/api/account/callback/google?' + new URLSearchParams(params), {headers: {cookie: jar.join('; ')}}));
      }
      return {status: done.status, outcome: new URL(done.headers.get('location') ?? '/', origin).searchParams.get('account'), cookies: merge(jar, done)};
    } finally { revokeOk = true; }
  }

  // Plays the system browser for a pending flow: launch, provider consent as `subject`, callback.
  // Returns the app-link return {return_uri, code, state}, or {status, error} if the broker refused.
  async function complete(flowId, subject, provider, {revokeFails = false} = {}) {
    if (!/^[\x21-\x7e]{1,200}$/.test(subject ?? '') || !['apple', 'google'].includes(provider)) return {status: 400, error: 'invalid_request'};
    const launch = await brokerFetch(new Request(origin + '/native/authorize?' + new URLSearchParams({flow_id: flowId})));
    if (launch.status !== 303) return {status: launch.status, ...await launch.json()};
    const jar = cookiesOf(launch), auth = new URL(launch.headers.get('location')), code = await consent(auth, subject, provider);
    revokeOk = !revokeFails;
    try {
      let done;
      if (provider === 'apple') {
        const posted = await brokerFetch(new Request(origin + '/api/native-broker/callback/apple', {method: 'POST',
          headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({code, state: auth.searchParams.get('state')})}));
        done = await brokerFetch(new Request(origin + '/api/native-broker/callback/apple?finalize=1', {headers: {cookie: [...jar, ...cookiesOf(posted)].join('; ')}}));
      } else {
        done = await brokerFetch(new Request(origin + '/api/native-broker/callback/' + provider + '?' + new URLSearchParams({code, state: auth.searchParams.get('state')}), {headers: {cookie: jar.join('; ')}}));
      }
      if (done.status !== 303) return {status: done.status, ...await done.json()};
      const back = new URL(done.headers.get('location'));
      return {return_uri: back.href, code: back.searchParams.get('code'), state: back.searchParams.get('state')};
    } finally { revokeOk = true; }
  }
  return {brokerFetch, accountFetch, complete, completeWeb, revocations};
}
