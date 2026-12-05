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
  const sign = state.dir === 'asc' ? 1 : -1
  const indexed = rows.map((row, index) => ({ row, index, value: value(row, state.key) }))
  indexed.sort((a, b) => {
    if (a.value === null || b.value === null) {
      if (a.value === b.value) return a.index - b.index
      return a.value === null ? 1 : -1
    }
    const cmp =
      typeof a.value === 'number' && typeof b.value === 'number'
        ? a.value - b.value
        : collator.compare(String(a.value), String(b.value))
    return cmp !== 0 ? cmp * sign : a.index - b.index
  })
  return indexed.map((entry) => entry.row)
}
