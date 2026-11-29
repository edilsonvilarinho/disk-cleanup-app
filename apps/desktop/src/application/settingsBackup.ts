// Backup das configurações: arquivo JSON versionado. Importar nunca aplica
// direto: primeiro mostra o que muda. Listas são somadas (nenhuma exclusão sai),
// preferências simples são trocadas e o que é deste computador fica.

import { sanitizeSettings, type Settings } from './settings'

export const BACKUP_APP = 'disk-cleanup'
export const BACKUP_VERSION = 1

/** Preferências trocadas pelo arquivo (as listas são somadas à parte). */
const PREFS = [
  'language',
  'theme',
  'defaultDepth',
  'autoUpdate',
  'betaUpdates',
  'minIdleDays',
  'findOrphans',
  'trashMinAgeDays',
  'backgroundEnabled',
  'lowSpaceGb',
  'schedule',
  'releaseNotes',
] as const satisfies readonly (keyof Settings)[]

export interface Backup {
  appVersion: string
  exportedAt: string
  settings: Settings
}

export type BackupArea = 'exclusion' | 'root' | 'rule' | 'profile' | 'preset' | 'pref'
export interface BackupChange {
  kind: 'add' | 'change'
  area: BackupArea
  /** Caminho, nome do perfil ou chave da preferência. */
  value: string
}

export function makeBackup(settings: Settings, appVersion: string, at: Date): string {
  const { seenVersion: _local, ...portable } = settings
  return JSON.stringify(
    { app: BACKUP_APP, kind: 'settings', version: BACKUP_VERSION, appVersion, exportedAt: at.toISOString(), settings: portable },
    null,
    2,
  )
}

export function parseBackup(text: string): { backup: Backup } | { error: 'invalid' | 'not_backup' | 'newer' } {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { error: 'invalid' }
  }
  const o = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>
  if (o.app !== BACKUP_APP || o.kind !== 'settings') return { error: 'not_backup' }
  if (typeof o.version !== 'number' || o.version > BACKUP_VERSION) return { error: 'newer' }
  return {
    backup: {
      appVersion: typeof o.appVersion === 'string' ? o.appVersion : '',
      exportedAt: typeof o.exportedAt === 'string' ? o.exportedAt : '',
      settings: sanitizeSettings(o.settings),
    },
  }
}

const key = (p: string) => p.trim().toLowerCase()
const has = (list: readonly string[], p: string) => list.some((x) => key(x) === key(p))
const addPaths = (base: readonly string[], extra: readonly string[]) => [...base, ...extra.filter((p) => !has(base, p))]

/** Resultado de aplicar o arquivo sobre as configurações atuais. */
export function mergeBackup(current: Settings, incoming: Settings): Settings {
  const prefs = Object.fromEntries(PREFS.map((k) => [k, incoming[k]])) as Partial<Settings>
  const presets = [...current.selectionPresets]
  for (const p of incoming.selectionPresets) {
    const i = presets.findIndex((q) => key(q.name) === key(p.name))
    if (i >= 0) presets[i] = { name: p.name, ids: [...p.ids] }
    else presets.push({ name: p.name, ids: [...p.ids] })
  }
  return {
    ...current,
    ...prefs,
    extraExclusions: addPaths(current.extraExclusions, incoming.extraExclusions),
    projectRoots: addPaths(current.projectRoots, incoming.projectRoots),
    userRules: [...current.userRules, ...incoming.userRules.filter((r) => !current.userRules.some((c) => key(c.path) === key(r.path)))],
    disabledProfiles: addPaths(current.disabledProfiles, incoming.disabledProfiles),
    selectionPresets: presets,
  }
}

/** O que o arquivo acrescenta ou troca, na ordem em que aparece na tela. */
export function backupChanges(current: Settings, incoming: Settings): BackupChange[] {
  const added = (area: BackupArea, base: readonly string[], extra: readonly string[]): BackupChange[] =>
    extra.filter((p) => !has(base, p)).map((value) => ({ kind: 'add', area, value }))
  const presets = incoming.selectionPresets.flatMap((p): BackupChange[] => {
    const old = current.selectionPresets.find((q) => key(q.name) === key(p.name))
    if (!old) return [{ kind: 'add', area: 'preset', value: p.name }]
    const same = old.ids.length === p.ids.length && old.ids.every((id) => p.ids.includes(id))
    return same ? [] : [{ kind: 'change', area: 'preset', value: p.name }]
  })
  return [
    ...added('exclusion', current.extraExclusions, incoming.extraExclusions),
    ...added('root', current.projectRoots, incoming.projectRoots),
    ...added('rule', current.userRules.map((r) => r.path), incoming.userRules.map((r) => r.path)),
    ...added('profile', current.disabledProfiles, incoming.disabledProfiles),
    ...presets,
    ...PREFS.filter((k) => current[k] !== incoming[k]).map((value): BackupChange => ({ kind: 'change', area: 'pref', value })),
  ]
}
