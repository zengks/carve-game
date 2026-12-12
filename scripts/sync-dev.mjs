// Local sync server for client testing: node scripts/sync-dev.mjs
// Needs CARVE_SHARED_DATABASE_URL (a local database with server/sync-schema.sql applied).
// Sign in by sending x-carve-dev-player: <uuid>. Never deployed.
import {createServer} from 'node:http';
import {createSyncEntry} from '../server/sync.mjs';

const handle = createSyncEntry({...process.env, CARVE_SYNC_DEV_AUTH: '1', VERCEL: '', VERCEL_ENV: ''});
const port = Number(process.env.PORT || 5180);
createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const response = url.pathname === '/api/sync/v1'
    ? await handle(new Request(url, {method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks)}))
    : new Response('Not found', {status: 404});
  res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(`CARVE sync: http://127.0.0.1:${port}/api/sync/v1`));
