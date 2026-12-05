---
name: disk-cleanup-module
description: Entrega uma issue do Disk Cleanup com custo baixo — spec confirmada em docs/specs/, uma micro-atividade por agente Haiku em TDD com escalada para Sonnet, conferência do auditor-chefe com evidência própria (verify-micro), portão pelo test-runner (cargo e pnpm), rastreabilidade critério → teste e PR. Para no PR; o merge espera o OK do dono. Use quando o dono passar o número de uma issue para implementar (por exemplo "/disk-cleanup-module 17" ou "faça a issue 18").
---

# Disk Cleanup Module

Adaptação da `kilo-phoenix-module` (Kilo Phoenix) para este repositório: Rust (`crates/*`, `apps/desktop/src-tauri`)
e Vue 3/TypeScript (`apps/desktop/src`). O modelo: agentes baratos com tarefa pequena, sessão principal enxuta,
evidência própria antes de aceitar. As regras de engenharia estão no `CLAUDE.md` e em `docs/architecture.md`. A
invocação autoriza commits e push na branch da issue e o PR; o merge espera o OK explícito do dono.

## Quem faz o quê

| Trabalho | Quem |
|---|---|
| Spec, decisões, `tasks.md`, briefings, conferência, devoluções, commits de spec e rastreabilidade, push, PR | auditor-chefe (sessão principal) |
| Uma micro-atividade em TDD, com o commit dela | `dev` (Haiku; Sonnet só por escalada) |
| Busca ampla, leitura de código vizinho, tokens CSS e protótipos, mapa de critérios → testes | `explorer` (Haiku) |
| `cargo test/clippy/fmt/cov`, `pnpm test/typecheck/coverage`, testes dos scripts da skill | `test-runner` (Haiku) |

Agentes em `.claude/agents/`. O auditor-chefe nunca escreve código de produção nem testes, nunca roda a suíte inteira
e nunca lê uma camada inteira: pede ao `explorer` ponteiros `arquivo:linha`. Modelo, esforço e turnos ficam só em
`.claude/agents/`; delegue sem `model` nem `effort`, exceto na escalada.

## Delegar sem inflar contexto

- Uma micro-atividade de `tasks.md` por chamada do `dev`. Paralelo só com caminhos disjuntos e sem suíte em comum
  (`isolation: "worktree"`); no máximo 3 agentes vivos. Sequência com dependência vai para um agente de cada vez.
- Prompt de no máximo 12 linhas, neste formato. Nada de resumo da conversa, retorno de outro agente, conteúdo de
  arquivo que o agente pode ler ou motivo do pedido:

```text
Micro <ID> · <mensagem exata do tasks.md>. Worktree: <caminho>.
Briefing: <scratchpad>/brief-<spec>.md, seção <n>. Critérios: <PFX-CAxx…>.
Edite só: <caminhos>.
Aceite: red-check exit 0; <arquivos de teste> verdes; clippy/fmt (Rust) ou typecheck (Vue) limpos.
Retorno: formato padrão do agente.
```

- O briefing (um arquivo no scratchpad, uma seção por micro-atividade) leva: contratos e assinaturas da spec (tipos
  Rust, DTO camelCase, porta TS), a tabela entrada → saída esperada, os arquivos-modelo e, em tela, as variáveis CSS de
  `apps/desktop/src/styles/app.css` e as chaves de `apps/desktop/src/i18n/messages.ts` que o `explorer` localizou. É o
  único lugar de especificação compartilhada.
- Comando IPC novo é uma micro com todos os pontos do `CLAUDE.md` (`service.rs` + `dto.rs`, `bootstrap.rs`,
  `DiskCleanupGateway`, `TauriGateway`, `DemoGateway`, `fakeGateway.ts`) ou micros encadeadas que, juntas, os cobrem;
  nunca deixe um gateway sem o método.
- Spec de tela precisa fechar antes da delegação: protótipo aprovado, todo valor visual com variável CSS existente,
  textos pt e en definidos. Lacuna aqui vira devolução depois.

## Conferir e devolver

Nenhuma entrega é aceita pelo relato. Cada chamada de ferramenta da sessão principal relê o contexto inteiro: a
conferência de uma micro cabe numa só chamada. A cada notificação do `dev`, no mesmo turno:

1. Uma chamada Bash, na worktree:
   `node .claude/skills/disk-cleanup-module/scripts/verify-micro.mjs --tasks docs/specs/<spec>/tasks.md --allow <caminho> [--allow <caminho>]... --red <log> [--name <regex>]... --log <scratchpad>/devolucoes.md --micro <ID> --model <modelo>`
   (um `--allow` por caminho do prompt; `--no-red` só em commit sem teste novo, como docs, catálogo TOML sem regra
   nova testada ou protótipo; `--name` exclui teste de guarda que passa no vermelho por natureza, citado no retorno
   do `dev`). O script confere: assunto no `tasks.md`, caminhos, árvore limpa, `red-check`, `v-html`, cor literal em
   `.vue` (`<style>` e `style=`), camadas (domínio do front sem `vue`/`pinia`/`@tauri-apps`/camadas externas; domínio
   Rust sem `std::fs|process|net|env`; aplicação sem `disk_cleanup_infrastructure`/`tauri`), e grava o veredito.
2. O que o script não decide é seu: o vermelho de regra de valor caiu por asserção, não só por `todo!()`/`throw`
   (o `red-check` imprime `failed in red: … · <asserção>`); `review screen <arquivo>` é conferido contra o protótipo
   aprovado em `design/prototypes/`; `review deps crates/domain/Cargo.toml` é devolução se entrou dependência além de
   `thiserror`; texto ao usuário formatado no Rust (fora de `LocalizedText`/enum/`ErrorDto`) é devolução.
3. Aprovada: na mesma resposta, lance o `dev` da próxima micro. Não escreva texto ao dono entre micro-atividades;
   o relato é por bloco. Devolvida: a mensagem ao agente (abaixo) sai na mesma resposta.

Só defeito de entrega conta; `BLOCKED` e corte por limite de uso não contam (registre-os à mão, sem `--log`).

Ação por contagem de `devolvida` da mesma micro:
- 1ª e 2ª no Haiku: `SendMessage` ao mesmo agente, primeira linha `<ID> devolvida: <defeito>`, com o critério que
  falhou, a evidência e o esperado. Nunca reenvie o briefing.
- 3ª no Haiku: novo `dev` com `model: "sonnet"` e `effort: "high"`, sem `isolation`, prompt apontando o defeito aberto
  e o caminho onde o Haiku parou.
- 3ª no Sonnet: pare e reporte ao dono o que falhou, o que foi tentado e o estado da branch.

Higiene: `ListAgents` ao fechar cada bloco e antes de esperar o dono, não a cada notificação; agente aprovado ou
parado com shell vivo recebe `TaskStop`. Corte por turnos não é devolução: o agente cortado não é retomado por
`SendMessage`; lance um `dev` novo com `Retomada: red pronto em <log>, não commitado` e só o restante, até 3 itens.
Antes de esperar o dono, nenhum agente vivo.

## 1. Preparação e spec

1. Leia a issue (`gh issue view <n>`). Para o código vizinho, um `explorer` devolve ponteiros; não leia em lote.
2. Crie `docs/specs/<n>-<slug>/` com `README.md` e `tasks.md`, em pt-BR:
   - `README.md`: `**Issue:** #<n>`, problema e objetivo, fora de escopo, contratos por arquivo e assinatura (camada de
     cada um), regras (`<PFX>-RNxx`) com tabela de exemplos, casos de borda (`<PFX>-CBxx`), critérios de aceite
     (`- [ ] **<PFX>-CAxx** — Dado …, quando …, então …`), invariantes de segurança tocadas e a §Rastreabilidade vazia.
   - `tasks.md`: blocos `## Ixx · <nome>` e uma linha por commit, `` - `<tipo>(<escopo>): <assunto pt-BR>` — <PFX>-CAxx… ``.
     Uma micro toca no máximo ~5 arquivos de produção. Ordem: domínio Rust, aplicação (portas e serviços),
     infraestrutura/catálogo, `src-tauri` (service, dto, bootstrap), front (domínio, aplicação/stores, infraestrutura,
     i18n, telas).
3. Perguntas abertas ao dono numa só `AskUserQuestion`. Tela nova ou alterada passa pelo portão do protótipo antes de
   qualquer micro de tela: protótipo em `design/prototypes/<tema>/` com o CSS real `apps/desktop/src/styles/app.css`
   (base 08b), linha nova na tabela de `design/README.md`, e aprovação explícita do dono.
4. Worktree: `git fetch origin` e `git worktree add .claude/worktrees/issue-<n> -b feat/issue-<n>-<slug> origin/main`.
   Na worktree: `pnpm install` em `apps/desktop` e `pnpm exec vite build` uma vez (o `src-tauri` exige `dist/`).
   Commit da spec: `docs(specs): spec da issue #<n>`, identidade
   `git -c user.name=claude -c user.email=claude@anthropic.com commit -F`.
5. Registre a hora de início de cada fase no scratchpad.

## 2. Micro-atividades

Na ordem do `tasks.md`. Cada uma é delegada, conferida (seção anterior) e só então a próxima dependente sai. Ao fechar
cada bloco, um `test-runner` roda a fatia: `cargo test -p <crates do bloco>` e
`cargo clippy -p <crates> --all-targets -- -D warnings`, ou `pnpm exec vitest run <pastas do bloco>` e
`pnpm typecheck`.

## 3. Portão

1. `test-runner` com os comandos do CI: `cargo fmt --all -- --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `cargo cov --summary-only`,
   `pnpm typecheck`, `pnpm coverage`, e `node --test .claude/skills/disk-cleanup-module/scripts/` se a branch tocou
   os scripts. Retorno: veredito, contagens, falhas literais e a cobertura (portões de 95%).
2. `explorer` monta o mapa critério → `arquivo:linha` do teste para todo critério da spec. Você confere por amostra
   que a asserção falharia com o comportamento errado.
3. Você confere a tela: contra o protótipo aprovado, textos pt e en, sem `v-html`, caminhos do usuário como texto,
   tema claro e escuro, pouco scroll e requisito colado na ação que ele libera.
4. Achado vira devolução ao `dev` da micro (seção "Conferir e devolver"); depois, `test-runner` de novo só na fatia
   corrigida e um portão completo final.

## 4. Rastreabilidade e PR

1. Na §Rastreabilidade do `README.md` da spec: uma linha por critério (CA e CB) com o teste (`arquivo:linha`,
   conferido por `grep -n` na branch, nunca copiado do relato de um agente) e o commit curto que o fecha. Marque
   `- [x]` nos critérios cobertos; critério sem teste fica `- [ ]` e vai ao PR com o motivo. Commit
   `docs(specs): rastreabilidade da issue #<n>`.
2. `git push -u origin <branch>`; `gh pr create` em pt-BR com `Closes #<n>`, micro-atividades, decisões, devoluções e
   escaladas (de `devolucoes.md`), verificação com os comandos e números, duração por fase de
   `node .claude/skills/disk-cleanup-module/scripts/measure.mjs origin/main..HEAD`, e o rodapé do lembrete de
   atribuição.
3. Relato ao dono em até 12 linhas. **Pare.**

## 5. Depois do OK do dono

1. Merge pelo `gh pr merge`. Confira `gh issue view <n> --json state --jq .state` (o `Closes` fecha a issue).
2. Comentário de testes na issue (`gh issue comment <n> --body-file <scratchpad>/tests.md`), no máximo 20 linhas,
   primeira linha `🤖 Escrito por Claude Code`: grupos de teste com o comportamento garantido e os critérios cobertos,
   evidência vermelho → verde dos casos-chave, totais da suíte, cobertura e o que ficou sem teste e por quê.
3. Limpeza: saia da worktree em cada ferramenta (PowerShell e Bash, cada um na sua chamada),
   `git -c core.longpaths=true worktree remove .claude/worktrees/issue-<n>`, `git branch -D <branch>`,
   `git fetch --prune`, `git pull --ff-only` no `main`.

Versão e notas de versão não fazem parte desta skill: a entrada em `apps/desktop/src/releaseNotes/catalog.ts` e o tag
são das skills `disk-cleanup-release` e `disk-cleanup-release-beta`.
