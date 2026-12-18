#!/usr/bin/env node
// A synthetic WebDriver server that needs 600 ms to stop, as tauri-driver does while it closes the app.
// It starts one helper in its process group. The helper also needs 600 ms to stop, as a WebKit helper does.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const marks = process.env.SLOW_DRIVER_MARKS;
const stopSlowly = name => process.on('SIGTERM', () => setTimeout(() => {
  writeFileSync(join(marks, name), 'stopped');
  process.exit(0);
}, 600));

if (process.argv[2] === 'helper') {
  stopSlowly('helper');
  setInterval(() => {}, 1000);
} else {
  stopSlowly('driver');
  spawn(process.execPath, [process.argv[1], 'helper'], { stdio: 'ignore', env: process.env });
  const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
  createServer((request, response) => {
    const value = request.url === '/status' ? { ready: true }
      : request.method === 'POST' && request.url === '/session' ? { sessionId: 'synthetic', capabilities: {} }
      : request.url.endsWith('/execute/sync') ? true : null;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ value }));
  }).listen(port, '127.0.0.1');
}
