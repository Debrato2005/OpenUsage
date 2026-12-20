import catalog from '../../crates/openusage-locallogs/sources/tools.json' with { type: 'json' };

export type LocalLogTool = keyof typeof catalog;
export type ProviderConnection = 'codex' | 'claude' | 'antigravity' | 'gemini';
export const providerConnectionNames: Record<ProviderConnection, string> = {
  codex: 'OpenAI', claude: 'Anthropic', antigravity: 'Antigravity', gemini: 'Gemini CLI',
};
export function providerConnectionFor(tool: LocalLogTool): ProviderConnection | null {
  const definition = catalog[tool];
  const value = 'providerConnection' in definition ? definition.providerConnection : null;
  return value === 'codex' || value === 'claude' || value === 'antigravity' || value === 'gemini' ? value : null;
}
export const allTools = (Object.keys(catalog) as LocalLogTool[]).sort((a, b) => catalog[a].order - catalog[b].order);
export const localLogToolNames = Object.fromEntries(allTools.map(tool => [tool, catalog[tool].name])) as Record<LocalLogTool, string>;
export const localLogToolTints = Object.fromEntries(allTools.map(tool => [tool, catalog[tool].tint])) as Record<LocalLogTool, number>;
export const providerNames = { ...localLogToolNames, fixture_api: 'Fixture API', fixture_device: 'Fixture Device' };
export const providerTints = { ...localLogToolTints, fixture_api: 4, fixture_device: 6 };
export const orderedTools = (tools: LocalLogTool[]) => allTools.filter(tool => tools.includes(tool));
