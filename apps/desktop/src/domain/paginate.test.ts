import { describe, expect, it } from 'vitest'
import { HISTORY_PAGE_SIZE, paginate, type Page } from './paginate'

/** Linhas de teste: índices 0..total-1, uma por varredura. */
function linhas(total: number): number[] {
  return Array.from({ length: total }, (_, i) => i)
}

/** Índices inclusivos entre `inicio` e `fim`, escritos explicitamente pela tabela. */
function indices(inicio: number, fim: number): number[] {
  const saida: number[] = []
  for (let i = inicio; i <= fim; i++) saida.push(i)
  return saida
}

describe('paginate', () => {
  it('fixa o tamanho da página do histórico em 10 varreduras', () => {
    expect(HISTORY_PAGE_SIZE).toBe(10)
  })

  // Tabela PAG-RN01/PAG-RN02/PAG-CA01 (docs/specs/19-historico-paginacao/README.md §Regras), literal.
  it.each([
    { total: 0, page: 1, items: [], pagina: 1, pages: 1, from: 0, to: 0 },
    { total: 7, page: 1, items: indices(0, 6), pagina: 1, pages: 1, from: 1, to: 7 },
    { total: 25, page: 2, items: indices(10, 19), pagina: 2, pages: 3, from: 11, to: 20 },
    { total: 25, page: 3, items: indices(20, 24), pagina: 3, pages: 3, from: 21, to: 25 },
    { total: 25, page: 9, items: indices(20, 24), pagina: 3, pages: 3, from: 21, to: 25 },
    { total: 25, page: 0, items: indices(0, 9), pagina: 1, pages: 3, from: 1, to: 10 },
    { total: 20, page: 2, items: indices(10, 19), pagina: 2, pages: 2, from: 11, to: 20 },
  ])(
    'com $total linhas e página $page devolve itens, página, páginas e intervalo da tabela',
    ({ total, page, items, pagina, pages, from, to }) => {
      const resultado = paginate(linhas(total), page, HISTORY_PAGE_SIZE)

      expect(resultado.items).toEqual(items)
      expect(resultado.page).toBe(pagina)
      expect(resultado.pages).toBe(pages)
      expect(resultado.from).toBe(from)
      expect(resultado.to).toBe(to)
      expect(resultado.total).toBe(total)
    },
  )

  it('não altera a lista de entrada e pagina a lista inteira (PAG-CB03)', () => {
    const rows = Object.freeze(linhas(25))
    const copia = [...rows]

    let resultado: Page<number> | undefined
    expect(() => {
      resultado = paginate(rows, 2, HISTORY_PAGE_SIZE)
    }).not.toThrow()

    expect(rows).toEqual(copia)
    expect(resultado?.items).toEqual(indices(10, 19))
    expect(resultado?.total).toBe(25)
  })
})
