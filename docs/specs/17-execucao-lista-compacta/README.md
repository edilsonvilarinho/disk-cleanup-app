# Execução: lista compacta em limpezas grandes

**Issue:** #17

## Problema e objetivo

Na Execução (`apps/desktop/src/presentation/views/ExecuteView.vue`), o tier em andamento lista um item por
linha (`exec-list`, ~:265), o tier concluído lista todos os resultados (`res-list`, ~:276) e o tier da vez
lista todos os passos do dry-run (`grp-items`, ~:285). Com 68 itens a página rola várias telas e o que
importa (o que está rodando agora e o que deu problema) se perde. Objetivo: cada lista mostra um resumo por
status e só as linhas que pedem atenção; o resto fica atrás de "Ver todos", numa caixa de altura limitada.

## Fora de escopo

- Cartão-guia "Passo k de n", ponto de restauração, confirmação e aviso (inalterados).
- Store `execution.ts` e IPC (nenhum contrato muda). Ordem de execução dos itens.

## Contratos

| Arquivo | Camada | Assinatura |
|---|---|---|
| `domain/execList.ts` | domínio (puro) | `type LiveState = 'queued' \| 'running' \| ItemStatus`; `countStates(states: readonly LiveState[]): Record<LiveState, number>`; `compactRunning<T>(rows: readonly { row: T; state: LiveState }[], recentOk: number): T[]`; `splitResults<T extends { status: ItemStatus }>(items: readonly T[]): { attention: T[]; ok: T[] }`; constantes `RECENT_OK = 5`, `PREVIEW_LIMIT = 8` |
| `presentation/views/ExecuteView.vue` | apresentação | resumo por status, listas compactas, botão "Ver todos (n)" / "Mostrar menos" por tier (`showAll: Partial<Record<Tier, boolean>>`), caixa expandida com `max-height` e rolagem interna |
| `styles/app.css` | estilo | `.exec-summary` (contadores) e `.exec-scroll` (altura limitada); só variáveis existentes |
| `i18n/messages.ts` | i18n | `execute.showAll` ("Ver todos ({n})"), `execute.showLess` ("Mostrar menos"), `execute.okHidden` ("{n} itens ok ocultos"), `execute.now` ("Agora: {item}"); resumo usa `execute.liveRunning` ("rodando"), `execute.queued` ("na fila") |

## Regras

- **EXL-RN01** — `countStates` conta cada estado; estados ausentes valem 0.
- **EXL-RN02** — `compactRunning` mantém, na ordem original: todo `running`, todo `partial`/`failed`/`skipped`
  e os **últimos** `recentOk` itens `ok` da lista. `queued` e `ok` mais antigos ficam de fora.
- **EXL-RN03** — `splitResults` separa `ok` dos demais, mantendo a ordem original em cada grupo.
- **EXL-RN04** — Tier em execução: resumo por status + "Agora: <item>" + `compactRunning`. "Ver todos (n)"
  mostra a lista inteira na caixa `.exec-scroll`.
- **EXL-RN05** — Tier concluído: resumo + só `attention`; os `ok` ficam ocultos com "n itens ok ocultos ·
  Ver todos (n)". Sem `attention`, mostra só o resumo e o botão.
- **EXL-RN06** — Tier da vez (antes de executar): os primeiros `PREVIEW_LIMIT` passos + "Ver todos (n)".
  Com até `PREVIEW_LIMIT` passos, sem botão.
- **EXL-RN07** — Lista com até `PREVIEW_LIMIT` linhas no total nunca é compactada (sem botão).

| linhas (estado) | `recentOk` | `compactRunning` |
|---|---|---|
| a ok, b ok, c ok, d running, e queued | 2 | b, c, d |
| a ok, b partial, c ok, d failed, e running, f queued | 1 | b, c, d, e |
| a skipped, b ok, c ok | 5 | a, b, c |
| a queued, b queued | 5 | (vazio) |


| itens (status) | `splitResults` |
|---|---|
| a ok, b partial, c ok, d failed, e skipped | attention: b, d, e · ok: a, c |
| a ok | attention: — · ok: a |

## Casos de borda

- **EXL-CB01** — Tier com 1 item: sem resumo redundante e sem botão.
- **EXL-CB02** — Tier concluído todo `ok`: resumo "68 ok" e "Ver todos (68)"; nenhuma linha visível.
- **EXL-CB03** — "Ver todos" aberto durante a execução continua aberto quando o tier conclui.

## Critérios de aceite

- [x] **EXL-CA01** — Dadas as tabelas de `countStates`, `compactRunning` e `splitResults`, quando aplicadas, então devolvem exatamente as saídas acima.
- [x] **EXL-CA02** — Dado um tier em execução com 20 itens (12 ok, 1 parcial, 1 rodando, 6 na fila), quando a tela renderiza, então mostra o resumo por status, "Agora: <item rodando>", o parcial, os 5 últimos ok e o item rodando; "Ver todos (20)" mostra as 20 linhas.
- [x] **EXL-CA03** — Dado um tier concluído com 68 itens (64 ok, 4 parcial), quando a tela renderiza, então mostra o resumo, as 4 linhas parciais e "64 itens ok ocultos · Ver todos (68)"; o clique mostra as 68 e "Mostrar menos" volta.
- [x] **EXL-CA04** — Dado o tier da vez com 30 passos, quando a tela renderiza, então mostra 8 passos e "Ver todos (30)"; com 8 passos, nenhum botão.
- [ ] **EXL-CA05** — Textos novos existem em pt e en; nenhuma cor literal no `.vue`.

## Invariantes de segurança tocadas

Nenhuma. Só apresentação; item que falha continua status e não aborta o tier.

## Rastreabilidade

| Critério | Teste | Commit |
|---|---|---|
| EXL-CA01 | `apps/desktop/src/domain/execList.test.ts:12`, `:23`, `:36`, `:47`, `:59`, `:68`, `:78`, `:91`, `:100` | 029374d |
| EXL-CA02 | `apps/desktop/src/presentation/app.test.ts:1126` | 0da1708 |
| EXL-CA03 | `apps/desktop/src/presentation/app.test.ts:1160` | 0da1708 |
| EXL-CA04 | `apps/desktop/src/presentation/app.test.ts:1183` | 0da1708 |
| EXL-CA05 | sem teste próprio: paridade pt/en garantida pelo `typecheck` (`en` tipado por `pt`); cor literal barrada pelo `verify-micro` (hardcode ok); textos pt exercitados em `app.test.ts:1126`, `:1160` | 0da1708 |
| EXL-CB01 | `apps/desktop/src/presentation/app.test.ts:1202` | 0da1708 |
| EXL-CB02 | `apps/desktop/src/presentation/app.test.ts:1224` | 0da1708 |
| EXL-CB03 | `apps/desktop/src/presentation/app.test.ts:1240` | 0da1708 |
