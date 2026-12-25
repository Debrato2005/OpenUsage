import { DurableObject } from 'cloudflare:workers';
import { handle, Workspace } from './worker.mjs';

export class PrivateWorkspace extends DurableObject {
  #workspace;

  constructor(ctx, env) {
    super(ctx, env);
    this.#workspace = new Workspace(ctx);
  }

  request(operation, inputs) {
    return this.#workspace.requestDurable(operation, inputs);
  }

  fetch(request) {
    const hash = request.headers.get('x-browser-hash');
    return hash && /^[a-f0-9]{64}$/.test(hash) && new URL(request.url).pathname === '/updates'
      ? this.#workspace.subscribe(hash, () => new WebSocketPair(),
        webSocket => new Response(null, { status: 101, webSocket }))
      : new Response(null, { status: 404 });
  }

  webSocketMessage(socket) {
    socket.close(1008, 'Receive only');
  }

  webSocketClose(socket) {
    socket.close();
  }

  alarm(alarmInfo) {
    return this.#workspace.alarm(alarmInfo);
  }
}

export default { fetch: (request, env, ctx) => handle(request, env, undefined, undefined, ctx) };
