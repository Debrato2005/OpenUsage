// A loopback sync service that a test can turn against its own desktop (AT-108). Synthetic keys only.
// The test writes one case name to `case`. The next claim answers it once. Later claims have no request, as in the real service.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { sealRefresh } from '../../../../tests/support/refresh-proof.mjs';

const root = process.argv[2];
const HOUR = 3_600_000;
const file = name => join(root, name);
const text = name => (existsSync(file(name)) ? readFileSync(file(name), 'utf8') : '');
const log = entry => appendFileSync(file('log.jsonl'), JSON.stringify(entry) + '\n');

function proofOf(name) {
  const { desktopId, revoked, current } = JSON.parse(text('keys.json'));
  const revokedKey = Buffer.from(revoked, 'hex');
  const good = { desktopId, epoch: 2, key: Buffer.from(current, 'hex'), atMs: Date.now() };
  switch (name) {
    case 'no proof': return undefined;
    case 'empty proof': return '';
    case 'random bytes': return randomBytes(36).toString('base64url');
    case 'another key': return sealRefresh({ ...good, key: randomBytes(32) });
    case 'revoked browser': return sealRefresh({ ...good, key: revokedKey, epoch: 1 });
    case 'revoked key, current epoch': return sealRefresh({ ...good, key: revokedKey });
    case 'current key, earlier epoch': return sealRefresh({ ...good, epoch: 1 });
    case 'another desktop': return sealRefresh({ ...good, desktopId: '88888888-8888-4888-8888-888888888810' });
    case 'another purpose': return sealRefresh({ ...good, label: 'OUSN' });
    case 'changed time': {
      const bytes = Buffer.from(sealRefresh({ ...good, atMs: good.atMs - HOUR }), 'base64url');
      bytes[17] ^= 0x40;
      return bytes.toString('base64url');
    }
    case 'an hour old': return sealRefresh({ ...good, atMs: good.atMs - HOUR });
    case 'an hour ahead': return sealRefresh({ ...good, atMs: good.atMs + HOUR });
    case 'replay': return text('accepted');
    case 'valid':
    case 'valid after restart': {
      // A phone clock can run a little ahead of the desktop.
      const proof = sealRefresh(name === 'valid' ? good : { ...good, atMs: good.atMs + 60_000 });
      if (name === 'valid') writeFileSync(file('accepted'), proof);
      return proof;
    }
    default: throw new Error(`Unknown case ${name}`);
  }
}

const reply = (response, status, value) => {
  const body = value === undefined ? '' : JSON.stringify(value);
  response.writeHead(status, { ...(body && { 'content-type': 'application/json' }), 'content-length': Buffer.byteLength(body) });
  response.end(body);
};
const server = createServer({ cert: readFileSync(file('board-ca.pem')), key: readFileSync(file('board-key.pem')) }, async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const path = request.url ?? '';
  if (request.method === 'GET' && path.endsWith('/state')) {
    return reply(response, 200, { keyEpoch: '2', browsers: [{ browserId: '88888888-8888-4888-8888-8888888888aa' }], openBrowsers: 1 });
  }
  if (request.method === 'POST' && path.endsWith('/refresh/claim')) {
    const name = text('case');
    if (!name) return reply(response, 200, { requested: false, openBrowsers: 1 });
    const proof = proofOf(name);
    writeFileSync(file('case'), '');
    writeFileSync(file('served'), name);
    log({ claimed: name });
    return reply(response, 200, { requested: true, ...(proof === undefined ? {} : { proof }), openBrowsers: 1 });
  }
  if (request.method === 'POST' && path.endsWith('/refresh/result')) {
    log({ reported: text('served'), ran: JSON.parse(Buffer.concat(chunks).toString()).ran });
    return reply(response, 204);
  }
  return reply(response, 404, { error: 'not_found' });
});
server.listen(0, '127.0.0.1', () => process.stdout.write(`https://127.0.0.1:${server.address().port}/\n`));
