import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { Workspace, handle } from '../../../../website/private-sync/src/worker.mjs';
import { sqliteFixture } from '../../../../website/private-sync/test/support/sqlite.mjs';

const [certificate, key] = process.argv.slice(2);
const objects = new Map();
const cleanup = [];
const env = {
  PRIVATE_WORKSPACES: { getByName(id) {
    if (!objects.has(id)) {
      const { state } = sqliteFixture({ after: callback => cleanup.push(callback) });
      objects.set(id, new Workspace(state));
    }
    return objects.get(id);
  } },
  PRIVATE_LINK_LIMIT: { limit: async () => ({ success: true }) },
};
const github = async (_url, request) => request.headers.authorization === 'Bearer gho_synthetic_desktop_oauth_0001'
  ? Response.json({ id: 101, login: 'synthetic-desktop' })
  : new Response(null, { status: 401 });

const server = createServer({ cert: readFileSync(certificate), key: readFileSync(key) }, async (request, response) => {
  const url = new URL(request.url, env.WEB_ORIGIN);
  if (url.pathname === '/fixture/redirect') {
    response.writeHead(302, { location: '/fixture/state' }).end();
    return;
  }
  if (url.pathname === '/fixture/state') {
    response.writeHead(200, { 'content-type': 'application/json' }).end('{"keyEpoch":"1","browsers":[]}');
    return;
  }
  if (url.pathname === '/fixture/oversize') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.write(' ', 'utf8');
    response.end(' '.repeat(4096));
    return;
  }
  const body = await Array.fromAsync(request);
  const input = new Request(url, {
    method: request.method,
    headers: request.headers,
    body: body.length ? Buffer.concat(body) : undefined,
  });
  const result = await handle(input, env, github, 1_795_771_200_000);
  const headers = Object.fromEntries(result.headers);
  if (result.status === 204) response.writeHead(204, headers).end();
  else response.writeHead(result.status, headers).end(Buffer.from(await result.arrayBuffer()));
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  env.WEB_ORIGIN = `https://127.0.0.1:${port}`;
  process.stdout.write(`${port}\n`);
});
process.on('SIGTERM', () => server.close(() => cleanup.forEach(callback => callback())));
