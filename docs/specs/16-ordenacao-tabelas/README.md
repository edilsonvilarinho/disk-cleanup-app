# Ordenação clicável nas tabelas

**Issue:** #16

## Problema e objetivo

Nenhuma tabela do app ordena por coluna. Na Classificação os candidatos aparecem na ordem do backend e não
dá para ver os maiores primeiro (coluna GB). Objetivo: cabeçalho clicável que ordena, com estado visível e
acessível (`aria-sort`), nas quatro tabelas escolhidas pelo dono:

| Tabela | Arquivo | Colunas ordenáveis |
|---|---|---|
| Classificação · candidatos | `presentation/views/ClassifyView.vue` (~:196) | Item (texto), GB (número) |
| Histórico · Varreduras | `presentation/views/HistoryView.vue` (~:215) | Data, Usado, Livre, Δ usado, Arquivos, Duração |
| Varredura · busca de arquivos | `presentation/views/SurveyView.vue` (~:308) | Arquivo (texto), GB, Modificado |
| Varredura · pastas de nuvem | `presentation/views/SurveyView.vue` (~:327) | Pasta (texto), Lógico, Real, Placeholder |

Caminhos relativos a `apps/desktop/src/`.

## Fora de escopo

- Ordenação no Rust/IPC (é só apresentação; nenhum contrato de porta muda).
- Persistir a ordenação entre sessões. Colunas Risco, Observação, Profundidade e ações não ordenam.
- Plano, Execução, Relatório, Duplicados (listas, não tabelas).

## Contratos

| Arquivo | Camada | Assinatura |
|---|---|---|
| `domain/sort.ts` | domínio (puro) | `type SortDir = 'asc' \| 'desc'`; `interface SortState<K extends string> { key: K; dir: SortDir }`; `type SortValue = number \| string \| null`; `nextSort<K>(current: SortState<K> \| null, key: K, first: SortDir): SortState<K> \| null`; `sortRows<T, K>(rows: readonly T[], state: SortState<K> \| null, value: (row: T, key: K) => SortValue, locale: string): T[]` |
| `presentation/components/SortHeader.vue` | apresentação | `<th>` com `aria-sort` e `<button>` interno; props `label: string`, `sortKey: string`, `state: SortState<string> \| null`, `first: SortDir`, `numeric?: boolean`; emite `sort(next: SortState<string> \| null)` |
| `presentation/components/AppIcon.vue` | apresentação | ícones `sortasc`, `sortdesc`, `sortnone` (setas de traço) |
| `i18n/messages.ts` | i18n | `sort.asc`, `sort.desc`, `sort.none` (rótulo do botão para leitor de tela: "Ordenar {col}, crescente" etc.) e `classify.size` ("GB") no lugar do literal |

## Regras

- **ORD-RN01** — Ciclo do clique na mesma coluna: nenhuma → `first` → inverso de `first` → nenhuma
  (ordem original). Clique em outra coluna começa em `first` daquela coluna.
- **ORD-RN02** — `first` é `desc` para colunas numéricas e de data (maiores/mais recentes primeiro) e `asc`
  para texto.
- **ORD-RN03** — Ordenação estável: empates mantêm a ordem original da lista de entrada.
- **ORD-RN04** — `null` (ex.: Δ usado da primeira varredura, Modificado desconhecido) fica sempre por último,
  em qualquer direção.
- **ORD-RN05** — Texto compara com `Intl.Collator(locale, { numeric: true, sensitivity: 'base' })`.
- **ORD-RN06** — `sortRows` não muta a entrada.
- **ORD-RN07** — A ordenação da Classificação vale para todas as abas de tier e sobrevive à troca de aba;
  a seleção (checkbox) não muda ao ordenar.
- **ORD-RN09** — No Histórico paginado (#19), a ordenação vale para a lista inteira e só depois a página é
  cortada; trocar a ordenação volta à página 1.
- **ORD-RN08** — `aria-sort` do `<th>`: `ascending`/`descending` na coluna ativa, `none` nas demais
  ordenáveis; colunas não ordenáveis sem `aria-sort` e sem botão.

| `current` | `key` | `first` | `nextSort` |
|---|---|---|---|
| `null` | `size` | `desc` | `{size, desc}` |
| `{size, desc}` | `size` | `desc` | `{size, asc}` |
| `{size, asc}` | `size` | `desc` | `null` |
| `{size, asc}` | `label` | `asc` | `{label, asc}` |

| linhas (valor) | estado | `sortRows` |
|---|---|---|
| a=2, b=10, c=1 | `{v, desc}` | b, a, c |
| a=2, b=10, c=1 | `{v, asc}` | c, a, b |
| a=2, b=null, c=1 | `{v, desc}` | a, c, b |
| a=2, b=null, c=1 | `{v, asc}` | c, a, b |
| a=1, b=1, c=0 | `{v, desc}` | a, b, c |
| "item10", "Item2", "item1" | `{v, asc}` | item1, Item2, item10 |
| a=2, b=10, c=1 | `null` | a, b, c |

## Casos de borda

- **ORD-CB01** — Lista vazia: `sortRows` devolve `[]`.
- **ORD-CB02** — Histórico com uma varredura: Δ usado `null`; ordenar por Δ não falha.
- **ORD-CB03** — Busca de arquivos com "Mostrar mais": a ordenação vale para a lista inteira antes do corte
  `found.slice(0, shown)`.

## Critérios de aceite

- [x] **ORD-CA01** — Dado `nextSort`, quando aplicado à tabela de ciclo, então devolve exatamente as saídas da tabela.
- [x] **ORD-CA02** — Dado `sortRows`, quando aplicado à tabela de linhas, então devolve a ordem da tabela, estável, nulos por último e sem mutar a entrada.
- [x] **ORD-CA03** — Dado `SortHeader`, quando clicado, então emite o próximo estado e o `<th>` expõe `aria-sort` correto e o rótulo acessível em pt e en.
- [x] **ORD-CA04** — Dada a Classificação com candidatos de tamanhos 0,9 / 8,3 / 1,6 GB, quando o usuário clica em GB, então as linhas ficam 8,3 / 1,6 / 0,9; outro clique inverte; outro volta à ordem original; trocar de aba mantém a ordem e a seleção.
- [x] **ORD-CA05** — Dado o Histórico com 3 varreduras, quando o usuário ordena por Usado, Livre, Δ, Arquivos, Duração e Data, então a tabela segue a coluna escolhida (padrão: mais recente primeiro).
- [x] **ORD-CA06** — Dada a busca de arquivos, quando o usuário ordena por GB, Arquivo ou Modificado, então a ordem vale antes do "Mostrar mais".
- [x] **ORD-CA07** — Dadas as pastas de nuvem, quando o usuário ordena por Pasta, Lógico, Real ou Placeholder, então a tabela segue a coluna.

- [x] **ORD-CA08** — Dado o Histórico com 25 varreduras na página 2, quando o usuário ordena por Usado (desc), então a tela volta à página 1 e mostra as 10 de maior Usado entre as 25 (não só entre as 10 da página).

## Invariantes de segurança tocadas

Nenhuma. Ordenar não altera seleção, plano nem aprovação. Caminhos continuam renderizados como texto.

## Rastreabilidade

| Critério | Teste | Commit |
|---|---|---|
| ORD-CA01 | `apps/desktop/src/domain/sort.test.ts:35` (tabela literal) | 8715578, d48104e |
| ORD-CA02 | `apps/desktop/src/domain/sort.test.ts:47`, `:59`, `:66` | 8715578, d48104e |
| ORD-CB01 | `apps/desktop/src/domain/sort.test.ts:76` | 8715578 |
| ORD-CA03 | `apps/desktop/src/presentation/components/sortHeader.test.ts:21`, `:32`, `:41`, `:50`, `:58` | fc71cdc |
| ORD-CA04 | `apps/desktop/src/presentation/app.test.ts:635` | 5b4b0a4 |
| ORD-CA05 | `apps/desktop/src/presentation/app.test.ts:1985`, `:2022`, `:2033` | 4475193 |
| ORD-CB02 | `apps/desktop/src/presentation/app.test.ts:2044` | 4475193 |
| ORD-CA06 | `apps/desktop/src/presentation/app.test.ts:483`, `:507`, `:518`, `:580` | 01a4774 |
| ORD-CB03 | `apps/desktop/src/presentation/app.test.ts:483` | 01a4774 |
| ORD-CA07 | `apps/desktop/src/presentation/app.test.ts:553`, `:564`, `:580` | 01a4774 |
| ORD-CA08 | `apps/desktop/src/presentation/app.test.ts:1950` (prova por mutação: sem ordenar antes da página / sem voltar à página 1) | 2a5ea9c, ea633ff |
