# Export PDF e PNG no tema ativo

**Issue:** #18

## Problema e objetivo

Com o app no tema escuro, o PNG do relatório e o PDF saem claros. Causas confirmadas no código:
- PNG: `apps/desktop/src/domain/reportCard.ts:18-25` usa tokens fixos do tema claro (comentário "Sempre tema claro").
- PDF: `apps/desktop/src/styles/app.css:663-673` (`@media print`) sobrescreve `:root[data-theme="dark"]` com os tokens claros.

Objetivo: PNG e PDF seguem o tema **efetivo** no momento do export (`ThemeController.current`,
`apps/desktop/src/application/theme.ts`; com o modo Sistema, o tema resolvido pelo SO naquele instante).

## Fora de escopo

- Escolha de tema no momento do export. Markdown e JSON (sem cor). Layout do cartão e do PDF.

## Contratos

| Arquivo | Camada | Mudança |
|---|---|---|
| `domain/reportCard.ts` | domínio (puro) | `ReportCardInput` ganha `theme: 'light' \| 'dark'`; paletas `LIGHT` (atual) e `DARK`; `reportCardSvg` escolhe pela entrada. Comentário do topo atualizado |
| `presentation/views/ReportView.vue` | apresentação | `saveImage` passa `theme: inject(THEME_KEY).current.value` (`presentation/theme.ts`, provido em `main.ts:54`) |
| `styles/app.css` | estilo | `@media print`: tokens claros só em `:root:not([data-theme="dark"])`; no escuro mantém os tokens escuros e aplica `print-color-adjust: exact` (e `-webkit-print-color-adjust`) em `html`, `body` e superfícies, para o fundo escuro sair impresso; `body { background: var(--bg) }` |

Paleta `DARK` (de `:root[data-theme="dark"]` em `app.css`; borda opaca equivalente a `rgba(255,255,255,.08)` sobre `#0E0F11`):

| token | LIGHT | DARK |
|---|---|---|
| bg | `#FFFFFF` | `#0E0F11` |
| border | `#E4E4E7` | `#212224` |
| text | `#0A0A0A` | `#F7F8F8` |
| muted | `#5F646D` | `#8A8F98` |
| track | `#ECECEE` | `#1A1B1E` |
| tier A/B/C/D | `#0D9488` `#7C3AED` `#B45309` `#DB2777` | `#14A89A` `#9B7BF0` `#C98008` `#E0559A` |

## Regras

- **EXT-RN01** — `reportCardSvg({..., theme: 'dark'})` usa só a paleta DARK; `'light'` só a LIGHT.
- **EXT-RN02** — O SVG declara o fundo (`<rect>` com `fill` = bg) para o PNG não sair transparente.
- **EXT-RN03** — O tema vem do `ThemeController` no clique (não da preferência salva).
- **EXT-RN04** — Impressão no escuro: fundo e cores escuras preservados; no claro, igual a hoje.

## Casos de borda

- **EXT-CB01** — Modo Sistema com SO escuro: PNG escuro.
- **EXT-CB02** — Trocar o tema e exportar de novo sem recarregar: o novo PNG segue o tema novo.

## Critérios de aceite

- [x] **EXT-CA01** — Dado `theme: 'dark'`, quando o cartão é gerado, então o SVG contém `#0E0F11`, `#F7F8F8` e as cores de tier escuras e não contém `#FFFFFF` nem `#0A0A0A`.
- [x] **EXT-CA02** — Dado `theme: 'light'`, quando o cartão é gerado, então o SVG é o de hoje (cores claras).
- [x] **EXT-CA03** — Dado o app no tema escuro, quando o usuário clica em Salvar PNG, então o exporter recebe o SVG escuro; trocando para claro e salvando de novo, recebe o claro.
- [ ] **EXT-CA04** — Dado o tema escuro, quando o usuário exporta PDF, então o PDF sai com fundo escuro (verificação manual no pacote do CI: `@media print` não é exercitado pelo jsdom).

## Invariantes de segurança tocadas

Nenhuma. CSP sem domínio externo continua; o SVG não recebe texto sem `escapeXml`.

## Rastreabilidade

| Critério | Teste | Commit |
|---|---|---|
| EXT-CA01 | `apps/desktop/src/domain/reportCard.test.ts:59`, `:72` | c5545e7 |
| EXT-CA02 | `apps/desktop/src/domain/reportCard.test.ts:66`, `:72` | c5545e7 |
| EXT-RN02 | `apps/desktop/src/domain/reportCard.test.ts:79` | c5545e7 |
| EXT-CA03 | `apps/desktop/src/presentation/app.test.ts:1516` | f984294 |
| EXT-CB01 | `apps/desktop/src/presentation/app.test.ts:1516` (modo `system` com SO escuro) | f984294 |
| EXT-CB02 | `apps/desktop/src/presentation/app.test.ts:1516` (troca para claro e exporta de novo) | f984294 |
| EXT-CA04 | sem teste automatizado: o jsdom não aplica `@media print`. Regra em `apps/desktop/src/styles/app.css:676`; verificar à mão no pacote do CI (PDF no tema escuro) | f984294 |
