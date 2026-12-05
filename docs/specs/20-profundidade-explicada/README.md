# Explicar a profundidade da varredura

**Issue:** #20

## Problema e objetivo

O seletor "Profundidade · 2 níveis / 1 nível" da Varredura (`apps/desktop/src/presentation/views/SurveyView.vue`,
~:156) e o padrão nas Configurações (`presentation/views/settings/SettingsGeneral.vue`, ~:68) não dizem o
que um nível significa. Efeito real, confirmado em `crates/application/src/survey.rs:166-175`
(`focuses`): a varredura percorre o volume inteiro nos dois casos; a profundidade só define até onde o
resultado é detalhado por pasta:

- 1 nível: tamanho de cada pasta direto na raiz do volume (ex.: `C:\Users`, `C:\Windows`);
- 2 níveis: também o tamanho das subpastas de cada uma (ex.: `C:\Users\<usuário>`);
- nos dois casos a pasta do usuário é detalhada um nível.

Objetivo: o rótulo das opções e um texto de ajuda colado no seletor explicam isso, na Varredura e nas
Configurações.

## Fora de escopo

- Mudar o comportamento da profundidade no Rust ou aceitar outros valores.
- Coluna "Profundidade" do Histórico (só usa os rótulos novos curtos).
- Afirmar diferença de tempo entre 1 e 2 níveis (não medida).

## Contratos

| Arquivo | Camada | Mudança |
|---|---|---|
| `i18n/messages.ts` | i18n | `survey.depth1Option` ("1 nível · pastas da raiz"), `survey.depth2Option` ("2 níveis · raiz e subpastas"), `survey.depthHint1`, `survey.depthHint2` (com `{root}`), `survey.depthHintProfile`; en tipado pelo pt |
| `presentation/views/SurveyView.vue` | apresentação | opções com os rótulos novos; `<p id="depth-hint" class="small muted">` com o texto do valor selecionado, logo abaixo do seletor no cabeçalho; `aria-describedby="depth-hint"` no `<select>` |
| `presentation/views/settings/SettingsGeneral.vue` | apresentação | mesmos rótulos; ajuda do valor selecionado na própria `set-row`, `aria-describedby` |

Textos (pt / en):

| chave | pt | en |
|---|---|---|
| `depth1Option` | 1 nível · pastas da raiz | 1 level · root folders |
| `depth2Option` | 2 níveis · raiz e subpastas | 2 levels · root and subfolders |
| `depthHint1` | Mede cada pasta direto {where}. | Measures each folder directly {where}. |
| `depthHint2` | Mede cada pasta {where} e também as subpastas de cada uma. | Measures each folder {where} and also each one's subfolders. |
| `depthWhere` | em {root} | under {root} |
| `depthRootFallback` | na raiz do volume | under the volume root |
| `depthHintProfile` | O disco inteiro é lido nos dois casos; muda só o detalhe. A pasta do usuário é sempre detalhada. | The whole disk is read either way; only the detail changes. Your user folder is always detailed. |

`{where}` = `depthWhere` com `{root}` = a raiz do volume que será varrido (na Varredura) ou do volume do sistema
(`system.info.volumeRoot`) nas Configurações; sem raiz conhecida, `{where}` = `depthRootFallback` (a preposição
fica dentro da chave: "em C:\", "na raiz do volume"; nunca "em a raiz").

## Regras

- **PRF-RN01** — O texto de ajuda acompanha o valor selecionado (1 → `depthHint1`, 2 → `depthHint2`) e sempre
  termina com `depthHintProfile`.
- **PRF-RN02** — `{root}` é renderizado como texto (interpolação), nunca HTML.
- **PRF-RN03** — Os rótulos curtos `survey.depth1`/`depth2` continuam para o Histórico.

## Casos de borda

- **PRF-CB01** — Raiz desconhecida: usa `survey.depthRootFallback`.
- **PRF-CB02** — Trocar o idioma atualiza rótulos e ajuda sem recarregar.

## Critérios de aceite

- [x] **PRF-CA01** — Dada a Varredura em C:\ com 2 níveis, quando a tela renderiza, então as opções dizem "2 níveis · raiz e subpastas" e "1 nível · pastas da raiz" e a ajuda diz "Mede cada pasta em C:\ e também as subpastas de cada uma." seguida do texto do perfil; o `<select>` tem `aria-describedby` apontando para a ajuda.
- [x] **PRF-CA02** — Dado o usuário troca para 1 nível, quando a tela atualiza, então a ajuda passa a "Mede cada pasta direto em C:\.".
- [x] **PRF-CA03** — Dadas as Configurações, quando a aba Geral renderiza, então o padrão de profundidade mostra os mesmos rótulos e a ajuda do valor salvo.
- [x] **PRF-CA04** — Dado o idioma en, quando as telas renderizam, então rótulos e ajuda saem em inglês.
- [x] **PRF-CA05** — Dado o Histórico, quando a tabela renderiza, então a coluna Profundidade continua "2 níveis"/"1 nível".

## Invariantes de segurança tocadas

Nenhuma.

## Rastreabilidade

| Critério | Teste | Commit |
|---|---|---|
| PRF-CA01 | `apps/desktop/src/presentation/app.test.ts:176` | ae43f63, 01884dd |
| PRF-CA02 | `apps/desktop/src/presentation/app.test.ts:187` | ae43f63 |
| PRF-CA03 | `apps/desktop/src/presentation/app.test.ts:1791` | ae43f63 |
| PRF-CA04 | `apps/desktop/src/i18n/i18n.test.ts:75`, `:82`, `:87`, `:92`, `:97`; `apps/desktop/src/presentation/app.test.ts:1833` | abfda9c, 01884dd |
| PRF-CA05 | `apps/desktop/src/presentation/app.test.ts:1360`; `apps/desktop/src/i18n/i18n.test.ts:119` | ae43f63 |
| PRF-CB01 | `apps/desktop/src/presentation/app.test.ts:195`; `apps/desktop/src/i18n/i18n.test.ts:97` | 01884dd |
| PRF-CB02 | `apps/desktop/src/presentation/app.test.ts:1841` | ae43f63 |
