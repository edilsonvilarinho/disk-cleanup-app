// Busca e exportação sobre o que a varredura já guardou (os maiores arquivos do
// volume, pastas do 1º e 2º nível). Puro: sem I/O e sem relógio.

import type { FileDto, SurveyDto } from './models'

export interface FileFilter {
  /** Trecho do nome ou do caminho (sem diferenciar maiúsculas). */
  query: string
  minBytes: number
  /** Sem modificação há pelo menos N dias; 0 = qualquer idade. */
  minAgeDays: number
}

/** Arquivos que passam no filtro, do maior para o menor. Idade desconhecida
 *  nunca passa num filtro de idade. */
export function searchFiles(files: readonly FileDto[], filter: FileFilter, nowSecs: number): FileDto[] {
  const q = filter.query.trim().toLowerCase()
  const limit = nowSecs - filter.minAgeDays * 86_400
  return files
    .filter(
      (f) =>
        (!q || f.path.toLowerCase().includes(q)) &&
        f.bytes >= filter.minBytes &&
        (filter.minAgeDays === 0 || (f.modified !== null && f.modified <= limit)),
    )
    .sort((a, b) => b.bytes - a.bytes)
}

export type ExportContent = 'level1' | 'level2' | 'files'

export interface ExportRow {
  path: string
  bytes: number
  /** Segundos Unix; só arquivos têm. */
  modified: number | null
}

function joinPath(volumeRoot: string, key: readonly string[]): string {
  const windows = /[\\:]/.test(volumeRoot)
  const root = volumeRoot.replace(/[\\/]+$/, '')
  return windows ? [root, ...key].join('\\') : `/${key.join('/')}`
}

/** Linhas a exportar: pastas por tamanho lógico ou os maiores arquivos. */
export function exportRows(survey: SurveyDto, content: ExportContent, volumeRoot: string): ExportRow[] {
  if (content === 'files') return survey.topFiles.map((f) => ({ path: f.path, bytes: f.bytes, modified: f.modified }))
  const folders = content === 'level1' ? survey.roots : [...survey.roots, ...survey.children]
  return folders.map((e) => ({ path: joinPath(volumeRoot, e.key), bytes: e.logicalBytes, modified: null }))
}

const iso = (secs: number | null) => (secs === null ? null : new Date(secs * 1000).toISOString())

/** CSV para o Excel em pt-BR: `;`, caminho entre aspas, fim de linha CRLF. */
export function toCsv(rows: readonly ExportRow[], header: readonly [string, string, string]): string {
  const quote = (s: string) => `"${s.replace(/"/g, '""')}"`
  return [header.join(';'), ...rows.map((r) => [quote(r.path), r.bytes, iso(r.modified) ?? ''].join(';'))].join('\r\n') + '\r\n'
}

export function toJson(rows: readonly ExportRow[], meta: { volume: string; scannedAt: string }): string {
  return JSON.stringify({ ...meta, items: rows.map((r) => ({ path: r.path, bytes: r.bytes, modified: iso(r.modified) })) }, null, 2)
}
