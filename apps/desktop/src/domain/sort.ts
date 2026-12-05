// Ordenação de tabelas (pura, sem estado). Valores nulos vão sempre para o fim.

export type SortDir = 'asc' | 'desc'

export interface SortState<K extends string> {
  key: K
  dir: SortDir
}

export type SortValue = number | string | null

/** Ciclo do clique: nenhuma → `first` → inverso de `first` → nenhuma. Outra coluna começa em `first`. */
export function nextSort<K extends string>(
  current: SortState<K> | null,
  key: K,
  first: SortDir,
): SortState<K> | null {
  if (current === null || current.key !== key) return { key, dir: first }
  if (current.dir === first) return { key, dir: first === 'asc' ? 'desc' : 'asc' }
  return null
}

/** Devolve uma cópia ordenada; `rows` nunca é mutado. Empates mantêm a ordem de entrada. */
export function sortRows<T, K extends string>(
  rows: readonly T[],
  state: SortState<K> | null,
  value: (row: T, key: K) => SortValue,
  locale: string,
): T[] {
  if (state === null) return [...rows]
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  const sinal = state.dir === 'asc' ? 1 : -1
  const marcadas = rows.map((row, index) => ({ row, index, valor: value(row, state.key) }))
  marcadas.sort((a, b) => {
    if (a.valor === null || b.valor === null) {
      if (a.valor === b.valor) return a.index - b.index
      return a.valor === null ? 1 : -1
    }
    const cmp =
      typeof a.valor === 'number' && typeof b.valor === 'number'
        ? a.valor - b.valor
        : collator.compare(String(a.valor), String(b.valor))
    return cmp !== 0 ? cmp * sinal : a.index - b.index
  })
  return marcadas.map((m) => m.row)
}
