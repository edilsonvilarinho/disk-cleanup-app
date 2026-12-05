# Paginação no histórico de varreduras

**Issue:** #19

## Problema e objetivo

A tabela "Varreduras" do Histórico (`apps/desktop/src/presentation/views/HistoryView.vue`, ~:213) renderiza
todas as varreduras guardadas (até `HISTORY_LIMIT = 100`, `domain/history.ts:6`), uma linha de ~68 px cada:
a página rola por telas. Objetivo: 10 varreduras por página, com navegação colada à tabela.

## Fora de escopo

- Limite e persistência do histórico (`dc-history`), gráfico, comparação, detalhe. Ordenação por coluna (#16;
  quando as duas existirem, a página corta a lista já ordenada).

## Contratos

| Arquivo | Camada | Assinatura |
|---|---|---|
| `domain/paginate.ts` | domínio (puro) | `const HISTORY_PAGE_SIZE = 10`; `interface Page<T> { items: T[]; page: number; pages: number; from: number; to: number; total: number }`; `paginate<T>(rows: readonly T[], page: number, size: number): Page<T>` |
| `presentation/views/HistoryView.vue` | apresentação | `page = ref(1)`; a tabela itera `paginate(rows, page, HISTORY_PAGE_SIZE).items`; pager abaixo da tabela, dentro do mesmo `.card` |
| `styles/app.css` | estilo | `.pager` (linha flex: intervalo à esquerda, botões à direita), só variáveis existentes |
| `i18n/messages.ts` | i18n | `history.pageRange` ("{from}–{to} de {total}"; `history.range` já existia nos KPIs), `history.pageOf` ("Página {k} de {n}"), `history.prev` ("Anterior"), `history.next` ("Próxima"), `history.pager` (rótulo do `<nav>`: "Páginas das varreduras") |

## Regras

- **PAG-RN01** — `page` é 1-based e é limitada a `[1, pages]`; `pages = max(1, ceil(total / size))`.
- **PAG-RN02** — `from`/`to` são 1-based e inclusivos; lista vazia → `from = 0`, `to = 0`.
- **PAG-RN03** — Pager só aparece com `pages > 1`. Anterior desabilitado na página 1; Próxima na última.
- **PAG-RN04** — Excluir varreduras que esvaziam a página atual leva à última página existente (clamp).
- **PAG-RN05** — Nova varredura (lista muda de tamanho) não troca a página escolhida, salvo pelo clamp.
- **PAG-RN06** — O pager é `<nav :aria-label="history.pager">`; o texto "Página k de n" é `aria-live="polite"`.

| total | page | size | `paginate` → items (índices), page, pages, from, to |
|---|---|---|---|
| 0 | 1 | 10 | [], 1, 1, 0, 0 |
| 7 | 1 | 10 | 0..6, 1, 1, 1, 7 |
| 25 | 2 | 10 | 10..19, 2, 3, 11, 20 |
| 25 | 3 | 10 | 20..24, 3, 3, 21, 25 |
| 25 | 9 | 10 | 20..24, 3, 3, 21, 25 |
| 25 | 0 | 10 | 0..9, 1, 3, 1, 10 |
| 20 | 2 | 10 | 10..19, 2, 2, 11, 20 |

## Casos de borda

- **PAG-CB01** — Exatamente 10 varreduras: uma página, sem pager.
- **PAG-CB02** — Na página 3 de 3 com 1 linha, excluir essa linha: vai para a página 2.
- **PAG-CB03** — `paginate` não muta a entrada.

## Critérios de aceite

- [x] **PAG-CA01** — Dada a tabela de `paginate`, quando aplicada, então devolve exatamente as saídas acima.
- [x] **PAG-CA02** — Dado o Histórico com 25 varreduras, quando a tela abre, então mostra 10 linhas (as mais recentes), "1–10 de 25" e "Página 1 de 3"; Próxima leva às linhas 11–20; Anterior desabilitado na 1ª e Próxima na 3ª.
- [x] **PAG-CA03** — Dado o Histórico com 10 varreduras, quando a tela abre, então não há pager.
- [x] **PAG-CA04** — Dada a página 3 de 3 com uma linha, quando o usuário exclui essa varredura, então a tela mostra a página 2 de 2.
- [x] **PAG-CA05** — Textos novos existem em pt e en.

## Invariantes de segurança tocadas

Nenhuma. O histórico continua no `localStorage` do WebView.

## Rastreabilidade

| Critério | Teste | Commit |
|---|---|---|
| PAG-CA01 | `apps/desktop/src/domain/paginate.test.ts:22` (tabela literal) | 4077516, 923cfb4 |
| PAG-CB03 | `apps/desktop/src/domain/paginate.test.ts:44` | 4077516 |
| PAG-CA02 | `apps/desktop/src/presentation/app.test.ts:1488` (inclui Anterior, prova por mutação) | 33b5f47, d20bde7 |
| PAG-CA03, PAG-CB01 | `apps/desktop/src/presentation/app.test.ts:1526` | 33b5f47 |
| PAG-CA04, PAG-CB02 | `apps/desktop/src/presentation/app.test.ts:1533` | 33b5f47 |
| PAG-CA05 | `apps/desktop/src/presentation/app.test.ts:1549` | 33b5f47 |
