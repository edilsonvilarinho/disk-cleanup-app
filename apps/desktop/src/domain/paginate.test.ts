import { describe, expect, it } from 'vitest'
import { HISTORY_PAGE_SIZE, paginate, type Page } from './paginate'

/** Linhas de teste: índices 0..total-1, uma por varredura. */
function makeRows(total: number): number[] {
  return Array.from({ length: total }, (_, i) => i)
}

/** Índices inclusivos entre `first` e `last`, escritos explicitamente pela tabela. */
function indexRange(first: number, last: number): number[] {
  const out: number[] = []
  for (let i = first; i <= last; i++) out.push(i)
  return out
}

describe('paginate', () => {
  it('fixa o tamanho da página do histórico em 10 varreduras', () => {
    expect(HISTORY_PAGE_SIZE).toBe(10)
  })

  // Tabela PAG-RN01/PAG-RN02/PAG-CA01 (docs/specs/19-historico-paginacao/README.md §Regras), literal.
  it.each([
    { total: 0, page: 1, items: [], expectedPage: 1, pages: 1, from: 0, to: 0 },
    { total: 7, page: 1, items: indexRange(0, 6), expectedPage: 1, pages: 1, from: 1, to: 7 },
    { total: 25, page: 2, items: indexRange(10, 19), expectedPage: 2, pages: 3, from: 11, to: 20 },
    { total: 25, page: 3, items: indexRange(20, 24), expectedPage: 3, pages: 3, from: 21, to: 25 },
    { total: 25, page: 9, items: indexRange(20, 24), expectedPage: 3, pages: 3, from: 21, to: 25 },
    { total: 25, page: 0, items: indexRange(0, 9), expectedPage: 1, pages: 3, from: 1, to: 10 },
    { total: 20, page: 2, items: indexRange(10, 19), expectedPage: 2, pages: 2, from: 11, to: 20 },
  ])(
    'com $total linhas e página $page devolve itens, página, páginas e intervalo da tabela',
    ({ total, page, items, expectedPage, pages, from, to }) => {
      const result = paginate(makeRows(total), page, HISTORY_PAGE_SIZE)

      expect(result.items).toEqual(items)
      expect(result.page).toBe(expectedPage)
      expect(result.pages).toBe(pages)
      expect(result.from).toBe(from)
      expect(result.to).toBe(to)
      expect(result.total).toBe(total)
    },
  )

  it('não altera a lista de entrada e pagina a lista inteira (PAG-CB03)', () => {
    const rows = Object.freeze(makeRows(25))
    const copy = [...rows]

    let result: Page<number> | undefined
    expect(() => {
      result = paginate(rows, 2, HISTORY_PAGE_SIZE)
    }).not.toThrow()

    expect(rows).toEqual(copy)
    expect(result?.items).toEqual(indexRange(10, 19))
    expect(result?.total).toBe(25)
  })
})
