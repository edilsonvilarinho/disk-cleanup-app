// Paginação pura da lista de varreduras do Histórico (sem estado, sem I/O).

/** Varreduras por página no Histórico (PAG-RN01). */
export const HISTORY_PAGE_SIZE = 10

export interface Page<T> {
  items: T[]
  /** Página efetiva, 1-based, limitada a [1, pages]. */
  page: number
  pages: number
  /** Intervalo 1-based inclusivo das linhas da página; lista vazia → 0 e 0. */
  from: number
  to: number
  total: number
}

/** Corta `rows` na página pedida. Não muta a entrada (PAG-CB03: `slice` devolve cópia). */
export function paginate<T>(rows: readonly T[], page: number, size: number): Page<T> {
  const total = rows.length
  const pages = Math.max(1, Math.ceil(total / size))
  const current = Math.min(Math.max(1, page), pages)
  const start = (current - 1) * size
  const items = rows.slice(start, start + size)

  if (total === 0) return { items, page: current, pages, from: 0, to: 0, total }
  return { items, page: current, pages, from: start + 1, to: start + items.length, total }
}
