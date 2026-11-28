// Abas das Configurações. O id é o segmento da rota (`/configuracoes/<aba>`).

export const SETTINGS_TABS = ['geral', 'projetos', 'regras', 'monitoramento', 'atualizacoes'] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

/** Aba pedida na rota; desconhecida ou ausente cai em Geral. */
export const settingsTab = (value: unknown): SettingsTab =>
  SETTINGS_TABS.includes(value as SettingsTab) ? (value as SettingsTab) : 'geral'
