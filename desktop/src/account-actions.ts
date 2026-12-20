// User intentions are handled by the existing per-account provider controls.
export type AccountAction = { kind: 'add'; provider?: import('./local-tools').ProviderConnection } | { kind: 'signin' | 'refresh' | 'usage' | 'manage'; profileId: string };
export type AccountActionRequest = AccountAction & { sequence: number };
