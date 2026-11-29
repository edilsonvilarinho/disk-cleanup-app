import { describe, expect, it } from 'vitest'
import { candidate } from '../test/fixtures'
import { matchingPreset, presetSelection, savablePreset } from './presets'

const list = [
  candidate('npm', 'A', 6),
  candidate('chrome', 'A', 1, { blocked: { code: 'in_use', value: 'chrome.exe' } }),
  candidate('gradle', 'C', 9),
  candidate('project:old', 'C', 2, { origin: 'project', project: 'D:\\old', idleDays: 400 }),
  candidate('project:new', 'C', 2, { origin: 'project', project: 'D:\\new', idleDays: 3 }),
  candidate('trash-old', 'C', 6, { origin: 'trash', kind: 'trash' }),
  candidate('file:iso', 'D', 5, { origin: 'file', idleDays: 300 }),
  candidate('app', 'B', 3),
]

describe('perfis de seleção', () => {
  it('rápido = só cache; dev = cache + projetos parados; profundo = A e C sem dado do usuário', () => {
    expect(presetSelection({ kind: 'quick' }, list, 90)).toEqual(['npm'])
    expect(presetSelection({ kind: 'dev' }, list, 90)).toEqual(['npm', 'project:old'])
    expect(presetSelection({ kind: 'deep' }, list, 90)).toEqual(['npm', 'gradle', 'project:old'])
  })

  it('perfil salvo só reaplica ids que ainda existem, estão livres e não são dado do usuário', () => {
    const saved = { kind: 'saved' as const, ids: ['gradle', 'chrome', 'file:iso', 'sumiu'] }
    expect(presetSelection(saved, list, 90)).toEqual(['gradle'])
  })

  it('salvar guarda só o que pode ser reaplicado', () => {
    expect(savablePreset(['npm', 'file:iso', 'trash-old', 'gradle'], list)).toEqual(['npm', 'gradle'])
  })

  it('reconhece o perfil que bate com a seleção atual, senão é personalizada', () => {
    const saved = [{ name: 'Notebook', ids: ['gradle'] }]
    expect(matchingPreset(['npm'], list, 90, saved)).toBe('quick')
    expect(matchingPreset(['project:old', 'npm'], list, 90, saved)).toBe('dev')
    // Dado do usuário marcado à mão não muda o perfil reconhecido.
    expect(matchingPreset(['npm', 'gradle', 'project:old', 'file:iso'], list, 90, saved)).toBe('deep')
    expect(matchingPreset(['gradle'], list, 90, saved)).toBe('saved:0')
    expect(matchingPreset(['gradle', 'npm', 'app'], list, 90, saved)).toBe('custom')
  })
})
