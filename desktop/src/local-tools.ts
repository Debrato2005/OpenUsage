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
export const providerNames = {
  ...localLogToolNames,
  fixture_api: 'Fixture API',
  fixture_device: 'Fixture Device',
  'github-copilot': 'GitHub Copilot',
  kiro: 'Kiro',
  openrouter: 'OpenRouter',
  glm: 'GLM',
  deepseek: 'DeepSeek',
  kimi: 'Kimi',
  minimax: 'MiniMax',
  cline: 'Cline',
};
export const providerTints = {
  ...localLogToolTints,
  fixture_api: 4,
  fixture_device: 6,
  'github-copilot': 5,
  kiro: 3,
  openrouter: 0,
  glm: 4,
  deepseek: 6,
  kimi: 8,
  minimax: 7,
  cline: 9,
};
export const orderedTools = (tools: LocalLogTool[]) => allTools.filter(tool => tools.includes(tool));
