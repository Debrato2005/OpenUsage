// The Rank service is plain JavaScript. The Leagues renderer journey drives it in-process.
declare module '*/leaderboard/src/worker.mjs' {
  export function handle(request: Request, env: unknown, deps: { fetchGitHubUser: (token: string) => Promise<{ id: number; login: string } | null> }, now: Date): Promise<Response>;
}
declare module '*/leaderboard/test/d1.mjs' {
  export function d1(): { raw: unknown };
}
