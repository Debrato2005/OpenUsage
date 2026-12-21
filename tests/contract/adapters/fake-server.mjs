// Slice 3b. One fake server for every adapter fixture in this folder ("Left from T0").
//
// The native-test build sends each adapter request to `origin` over plain HTTP on 127.0.0.1.
// The request keeps its declared host in the Host header and its path and query unchanged.
// The server answers from the fixture of the provider that declares that host. It records
// every request, so a test can check hosts, methods, paths, headers and bodies (AT-37, AT-62).
// A request for a host or path that no fixture declares gets 404 and stays in the record.
//
// Fixture contract, one JSON file for each adapter, schema 1:
//   provider, route ("sign_in" | "provider_cli" | "user_key"), sources [{ url, license, use }],
//   requests [{ method, host, path, query?, auth? }] for HTTP adapters,
//   command { name, args } for CLI adapters,
//   scenarios { NAME: { responses: { "METHOD host/path": RESPONSE | [RESPONSE, ...] }
//                       | { stdout, exitCode }, expect, source } }
// RESPONSE is { status, headers?, body }. A list answers in order and repeats its last item.
import { createServer } from 'node:http';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES = dirname(fileURLToPath(import.meta.url));

export async function loadFixtures(dir = FIXTURES) {
  const fixtures = new Map();
  for (const name of (await readdir(dir)).filter(n => n.endsWith('.json')).sort()) {
    const fixture = JSON.parse(await readFile(join(dir, name), 'utf8'));
    if (fixture.schema !== 1 || typeof fixture.provider !== 'string') throw new Error(name + ': schema 1 fixture');
    if (fixtures.has(fixture.provider)) throw new Error(name + ': second fixture for ' + fixture.provider);
    fixtures.set(fixture.provider, { ...fixture, file: name });
  }
  return fixtures;
}

const key = (method, host, path) => `${method.toUpperCase()} ${host.toLowerCase()}${path}`;

export async function startFakeProviders(fixtures) {
  const owner = new Map();
  for (const fixture of fixtures.values()) {
    for (const request of fixture.requests ?? []) owner.set(key(request.method, request.host, request.path), fixture.provider);
  }
  const scenario = new Map();
  const served = new Map();
  const requests = [];
  const server = createServer((request, response) => {
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      const url = new URL(request.url, 'http://fake.invalid');
      const host = String(request.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
      const route = key(request.method, host, url.pathname);
      const provider = owner.get(route) ?? null;
      const record = {
        provider, host, method: request.method, path: url.pathname, query: url.search,
        headers: { ...request.headers }, body: Buffer.concat(chunks).toString('utf8'),
        scenario: provider ? scenario.get(provider) ?? null : null, status: 404,
      };
      requests.push(record);
      // Sign-in routes answer from the fixture's signIn block in every scenario.
      const fixture = provider ? fixtures.get(provider) : null;
      const answers = fixture?.signIn?.responses?.[route]
        ?? (record.scenario ? fixture?.scenarios[record.scenario]?.responses?.[route] : undefined);
      if (!answers) {
        response.writeHead(404, { 'content-type': 'application/json' });
        response.end('{"message":"Not Found"}');
        return;
      }
      const list = Array.isArray(answers) ? answers : [answers];
      const count = served.get(route) ?? 0;
      served.set(route, count + 1);
      const answer = list[Math.min(count, list.length - 1)];
      record.status = answer.status;
      const body = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body ?? null);
      response.writeHead(answer.status, { 'content-type': 'application/json', ...(answer.headers ?? {}) });
      response.end(body);
    });
  });
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', done);
  });
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    requests,
    // Selects the scenario that answers the next requests for one provider.
    use(provider, name) {
      if (!fixtures.get(provider)?.scenarios?.[name]) throw new Error(`${provider}: no scenario ${name}`);
      scenario.set(provider, name);
      for (const route of served.keys()) if (owner.get(route) === provider) served.delete(route);
    },
    close: () => new Promise(done => server.close(done)),
  };
}

// A provider CLI on PATH that prints the selected scenario and writes one trace line for each
// run: the command, its arguments, HOME and the working folder.
export async function installCommand(bin, fixture, state) {
  const { name } = fixture.command;
  const out = join(state, name + '.out');
  const code = join(state, name + '.code');
  const trace = join(state, name + '.trace');
  await writeFile(trace, '', { mode: 0o600 });
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
  await writeFile(join(bin, name), `#!/bin/sh
printf '%s\\t%s\\t%s\\t%s\\n' ${quote(name)} "$*" "$HOME" "$PWD" >> ${quote(trace)}
cat ${quote(out)} 2>/dev/null
exit "$(cat ${quote(code)} 2>/dev/null || echo 1)"
`, { mode: 0o700 });
  return {
    trace,
    async use(scenarioName) {
      const selected = fixture.scenarios[scenarioName];
      if (!selected) throw new Error(`${fixture.provider}: no scenario ${scenarioName}`);
      const stdout = typeof selected.responses.stdout === 'string' ? selected.responses.stdout : JSON.stringify(selected.responses.stdout);
      await writeFile(out, stdout, { mode: 0o600 });
      await writeFile(code, String(selected.responses.exitCode ?? 0), { mode: 0o600 });
    },
    async runs() {
      return (await readFile(trace, 'utf8')).split('\n').filter(Boolean).map(line => {
        const [command, args, home, cwd] = line.split('\t');
        return { command, args, home, cwd };
      });
    },
  };
}
