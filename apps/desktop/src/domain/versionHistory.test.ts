import { describe, expect, it } from 'vitest'
import type { ReleaseNotes } from './releaseNotes'
import { settingsTab, SETTINGS_TABS } from './settingsTabs'
import { versionKinds, versionSeries } from './versionHistory'

const text = (s: string) => ({ pt: s, en: s })
function notes(version: string, date: string, kinds: ('new' | 'fixed' | 'known')[] = ['new']): ReleaseNotes {
  return {
    version,
    date,
    headline: text(version),
    summary: text(version),
    items: kinds.map((kind, i) => ({ id: `${version}-${i}`, kind, area: text('a'), title: text('t'), body: text('b') })),
  }
}

// Fora de ordem de propósito: o agrupamento ordena pela precedência SemVer.
const CATALOG = [
  notes('0.1.0-beta.7', '2026-11-27', ['new', 'fixed', 'known']),
  notes('0.2.0', '2027-01-10', ['new', 'new']),
  notes('0.1.0-beta.6', '2026-11-26'),
  notes('0.2.0-beta.1', '2026-12-20', ['fixed']),
  notes('0.1.0-beta.8', '2026-11-27', ['known']),
  notes('0.2.0-beta.2', '2027-01-02'),
  notes('0.1.0', '2026-12-01'),
]

describe('versionSeries', () => {
  it('agrupa por série X.Y.Z, mais nova primeiro; a estável fica à parte e as betas em ordem decrescente', () => {
    const series = versionSeries(CATALOG, '0.2.0-beta.2', 'all')
    expect(series.map((s) => s.base)).toEqual(['0.2.0', '0.1.0'])
    const [s2, s1] = series
    expect(s2!.stable?.notes.version).toBe('0.2.0')
    expect(s2!.betas.map((b) => b.notes.version)).toEqual(['0.2.0-beta.2', '0.2.0-beta.1'])
    expect(s1!.betas.map((b) => b.notes.version)).toEqual(['0.1.0-beta.8', '0.1.0-beta.7', '0.1.0-beta.6'])
    expect(s2!.count).toBe(3)
    expect(s1!.count).toBe(4)
  })

  it('marca a série e a versão instaladas, com período e contagem por tipo', () => {
    const [s2, s1] = versionSeries(CATALOG, '0.2.0-beta.2', 'all')
    expect(s2!.installed).toBe(true)
    expect(s1!.installed).toBe(false)
    expect(s2!.betas[0]!.installed).toBe(true)
    expect(s2!.stable!.installed).toBe(false)
    expect(s2!.from).toBe('2026-12-20')
    expect(s2!.to).toBe('2027-01-10')
    expect(s1!.betas[1]!.counts).toEqual({ new: 1, fixed: 1, known: 1 })
    expect(s1!.betas[1]!.stable).toBe(false)
    expect(s2!.stable!.stable).toBe(true)
  })

  it('série só com betas não tem estável', () => {
    const [only] = versionSeries([notes('0.3.0-beta.1', '2027-02-01')], null, 'all')
    expect(only!.stable).toBeNull()
    expect(only!.installed).toBe(false)
    expect(only!.from).toBe(only!.to)
  })

  it('filtra estáveis ou betas e some com a série que fica vazia', () => {
    const stable = versionSeries(CATALOG, null, 'stable')
    expect(stable.map((s) => s.base)).toEqual(['0.2.0', '0.1.0'])
    expect(stable.every((s) => s.betas.length === 0)).toBe(true)
    expect(versionSeries([notes('0.3.0-beta.1', '2027-02-01'), notes('0.2.0', '2027-01-10')], null, 'stable').map((s) => s.base)).toEqual(['0.2.0'])
    const beta = versionSeries(CATALOG, null, 'beta')
    expect(beta.every((s) => s.stable === null)).toBe(true)
    expect(beta[0]!.count).toBe(2)
  })

  it('ignora versão fora do SemVer', () => {
    expect(versionSeries([notes('dev', '2026-01-01'), notes('0.1.0', '2026-12-01')], null, 'all').map((s) => s.base)).toEqual(['0.1.0'])
  })
})

describe('versionKinds', () => {
  it('conta estáveis e betas', () => {
    expect(versionKinds(CATALOG)).toEqual({ stable: 2, beta: 5 })
    expect(versionKinds([])).toEqual({ stable: 0, beta: 0 })
  })
})

describe('settingsTab', () => {
  it('aceita só as abas conhecidas; o resto cai em Geral', () => {
    expect(SETTINGS_TABS).toEqual(['geral', 'projetos', 'regras', 'monitoramento', 'atualizacoes'])
    expect(settingsTab('regras')).toBe('regras')
    expect(settingsTab('x')).toBe('geral')
    expect(settingsTab(undefined)).toBe('geral')
    expect(settingsTab(['regras'])).toBe('geral')
  })
})
