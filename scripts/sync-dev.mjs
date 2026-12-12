// Local accounts server for client testing: npm run sync:dev. Never deployed (not under api/).
// Needs CARVE_SHARED_DATABASE_URL: a local database with server/sync-schema.sql applied.
//
// POST /api/sync/v1            sync; sign in with the native session headers, or x-carve-dev-player: <uuid>
// POST /api/native-broker/v1   the real native broker, with simulated Apple and Google
// POST /dev/complete           {flow_id, provider, subject, revoke_fails?} plays the browser for a pending
//                              flow and returns the app-link return {return_uri, code, state}
// POST /dev/clock              {advance_ms} moves this server's clock forward; returns {now, offset_ms}
// Native client aliases: carve-dev-ios, carve-dev-android.
import {createServer} from 'node:http';
import {createSyncEntry} from '../server/sync.mjs';
import {createNativeDatabase} from '../server/native-database.mjs';
import {devBrokerEnv, createDevBroker} from './dev-broker.mjs';

const databaseUrl = process.env.CARVE_SHARED_DATABASE_URL;
if (!databaseUrl) throw Error('Set CARVE_SHARED_DATABASE_URL to a local database with server/sync-schema.sql applied');
const port = Number(process.env.PORT || 5180);
let offset = 0;
const now = () => Date.now() + offset;
const env = await devBrokerEnv({databaseUrl, origin: 'https://broker.carve.dev.test',
  clients: {'carve-dev-ios': 'https://carve.dev.test/native/return/ios', 'carve-dev-android': 'https://carve.dev.test/native/return/android'}});
const broker = await createDevBroker({env, database: createNativeDatabase(databaseUrl), now});
const sync = createSyncEntry({...env, CARVE_SYNC_DEV_AUTH: '1', VERCEL: '', VERCEL_ENV: ''}, {now});
const json = (status, body) => Response.json(body, {status, headers: {'cache-control': 'no-store'}});

async function devRoute(path, raw) {
  let body;
  try { body = JSON.parse(raw || '{}'); } catch { return json(400, {error: 'invalid_request'}); }
  if (path === '/dev/clock') {
    if (!Number.isSafeInteger(body.advance_ms) || body.advance_ms < 0) return json(400, {error: 'invalid_request'});
    offset += body.advance_ms;
    return json(200, {now: now(), offset_ms: offset});
  }
  const r = await broker.complete(body.flow_id, body.subject, body.provider, {revokeFails: body.revoke_fails === true});
  return json(r.status ?? 200, r);
}

createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks), path = new URL(req.url, 'http://local').pathname;
    const forward = base => new Request(base + req.url, {method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : raw});
    const response =
      path === '/api/sync/v1' ? await sync(forward('http://127.0.0.1:' + port)) :
      path === '/api/native-broker/v1' ? await broker.brokerFetch(forward(env.CARVE_APP_ORIGIN)) :
      req.method === 'POST' && ['/dev/complete', '/dev/clock'].includes(path) ? await devRoute(path, raw.toString()) :
      new Response('Not found', {status: 404});
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error('sync:dev request failed', e);
    if (!res.headersSent) res.writeHead(500).end('{"error":"dev_server_error"}');
  }
}).listen(port, '127.0.0.1', () => console.log(`CARVE accounts (local): http://127.0.0.1:${port}  clients: carve-dev-ios, carve-dev-android`));
