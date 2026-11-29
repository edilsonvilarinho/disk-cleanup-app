import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from './settings'
import { backupChanges, makeBackup, mergeBackup, parseBackup } from './settingsBackup'

const current: Settings = {
  ...DEFAULT_SETTINGS,
  extraExclusions: ['D:\\fotos'],
  projectRoots: ['D:\\dev'],
  userRules: [{ label: 'Render', path: 'D:\\render\\cache', tier: 'C' }],
  selectionPresets: [{ name: 'Notebook', ids: ['npm'] }],
  seenVersion: '0.1.0-beta.8',
}

describe('backup das configurações', () => {
  it('gera um JSON versionado sem o que é deste computador (versão vista)', () => {
    const text = makeBackup(current, '0.1.0-beta.9', new Date('2026-11-28T12:00:00Z'))
    const data = JSON.parse(text)
    expect(data).toMatchObject({ app: 'disk-cleanup', kind: 'settings', version: 1, appVersion: '0.1.0-beta.9', exportedAt: '2026-11-28T12:00:00.000Z' })
    expect(data.settings.userRules).toEqual(current.userRules)
    expect(data.settings.seenVersion).toBeUndefined()
  })

  it('lê só backup deste app; campo inválido volta ao padrão', () => {
    expect(parseBackup('{')).toEqual({ error: 'invalid' })
    expect(parseBackup('{"app":"outro","kind":"settings","version":1,"settings":{}}')).toEqual({ error: 'not_backup' })
    expect(parseBackup('{"app":"disk-cleanup","kind":"settings","version":9,"settings":{}}')).toEqual({ error: 'newer' })
    const ok = parseBackup(JSON.stringify({ app: 'disk-cleanup', kind: 'settings', version: 1, appVersion: 'x', exportedAt: 'y', settings: { theme: 'roxo', minIdleDays: 180 } }))
    expect(ok).toMatchObject({ backup: { appVersion: 'x', exportedAt: 'y' } })
    if (!('backup' in ok)) throw new Error('esperava backup')
    expect(ok.backup.settings.theme).toBe('system')
    expect(ok.backup.settings.minIdleDays).toBe(180)
  })

  it('soma listas sem perder proteções e troca as preferências simples', () => {
    const incoming: Settings = {
      ...DEFAULT_SETTINGS,
      language: 'en',
      extraExclusions: ['D:\\fotos', 'E:\\docs'],
      projectRoots: ['E:\\trabalho'],
      userRules: [
        { label: 'Render', path: 'd:\\render\\cache', tier: 'A' },
        { label: 'Whisper', path: '%USERPROFILE%\\.cache\\whisper', tier: 'C' },
      ],
      selectionPresets: [{ name: 'notebook', ids: ['pip'] }, { name: 'Dev', ids: [] }],
      seenVersion: null,
    }
    const merged = mergeBackup(current, incoming)
    expect(merged.language).toBe('en')
    expect(merged.extraExclusions).toEqual(['D:\\fotos', 'E:\\docs'])
    expect(merged.projectRoots).toEqual(['D:\\dev', 'E:\\trabalho'])
    expect(merged.userRules.map((r) => r.path)).toEqual(['D:\\render\\cache', '%USERPROFILE%\\.cache\\whisper'])
    expect(merged.selectionPresets).toEqual([{ name: 'notebook', ids: ['pip'] }, { name: 'Dev', ids: [] }])
    // O que é deste computador não vem do arquivo.
    expect(merged.seenVersion).toBe('0.1.0-beta.8')

    const changes = backupChanges(current, incoming)
    expect(changes).toEqual([
      { kind: 'add', area: 'exclusion', value: 'E:\\docs' },
      { kind: 'add', area: 'root', value: 'E:\\trabalho' },
      { kind: 'add', area: 'rule', value: '%USERPROFILE%\\.cache\\whisper' },
      { kind: 'change', area: 'preset', value: 'notebook' },
      { kind: 'add', area: 'preset', value: 'Dev' },
      { kind: 'change', area: 'pref', value: 'language' },
    ])
  })

  it('arquivo igual às configurações atuais não muda nada', () => {
    expect(backupChanges(current, current)).toEqual([])
  })
})
