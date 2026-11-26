import { DurableObject } from 'cloudflare:workers';
import { handle, Workspace } from './worker.mjs';

export class PrivateWorkspace extends DurableObject {
  #workspace;

  constructor(ctx, env) {
    super(ctx, env);
    this.#workspace = new Workspace(ctx);
  }

  request(operation, inputs) {
    return this.#workspace.request(operation, inputs);
  }
}

export default { fetch: (request, env) => handle(request, env) };
