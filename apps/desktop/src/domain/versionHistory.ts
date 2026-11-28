// Histórico de versões das Configurações: o catálogo de notas agrupado por série. Puro.
import { compareVersions, countKinds, versionCore, type NoteKind, type ReleaseNotes } from './releaseNotes'

export type VersionFilter = 'all' | 'stable' | 'beta'

export interface VersionEntry {
  notes: ReleaseNotes
  stable: boolean
  installed: boolean
  counts: Record<NoteKind, number>
}

/** Uma série X.Y.Z: a estável (se já saiu) e as betas dela, a mais nova primeiro. */
export interface VersionSeries {
  base: string
  stable: VersionEntry | null
  betas: VersionEntry[]
  count: number
  installed: boolean
  /** Período (AAAA-MM-DD) da mais antiga à mais nova da série. */
  from: string
  to: string
}

const isStable = (version: string): boolean => !version.includes('-')

export function versionSeries(catalog: readonly ReleaseNotes[], installed: string | null, filter: VersionFilter): VersionSeries[] {
  const sorted = catalog
    .filter((n) => versionCore(n.version) !== null)
    .filter((n) => filter === 'all' || (filter === 'stable') === isStable(n.version))
    .sort((a, b) => compareVersions(b.version, a.version)!)
  const series: VersionSeries[] = []
  for (const notes of sorted) {
    const base = versionCore(notes.version)!
    let group = series.at(-1)
    if (group?.base !== base) {
      group = { base, stable: null, betas: [], count: 0, installed: false, from: notes.date, to: notes.date }
      series.push(group)
    }
    const entry: VersionEntry = {
      notes,
      stable: isStable(notes.version),
      installed: notes.version === installed,
      counts: countKinds([notes]),
    }
    if (entry.stable) group.stable = entry
    else group.betas.push(entry)
    group.count++
    group.installed ||= entry.installed
    if (notes.date < group.from) group.from = notes.date
    if (notes.date > group.to) group.to = notes.date
  }
  return series
}

export function versionKinds(catalog: readonly ReleaseNotes[]): { stable: number; beta: number } {
  const stable = catalog.filter((n) => isStable(n.version)).length
  return { stable, beta: catalog.length - stable }
}
