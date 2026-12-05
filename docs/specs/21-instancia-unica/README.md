# Instância única do app

**Issue:** #21

## Problema e objetivo

Abrir o Disk Cleanup com ele já aberto (ou escondido na bandeja) cria outra janela e outro processo: a
barra de tarefas mostra três "Disk Cleanup". Duas instâncias têm `Session` separadas; nada impede que as
duas montem e executem planos sobre o mesmo volume.

Objetivo: só uma instância por usuário. A segunda execução termina sem abrir janela e a janela da
primeira é mostrada, restaurada e focada (inclusive quando estava escondida na bandeja).

## Fora de escopo

- Repassar argumentos da segunda execução (deep link, CLI) para a primeira.
- Mudança no comportamento de fechar para a bandeja.

## Contratos

| Arquivo | Camada | Mudança |
|---|---|---|
| `apps/desktop/src-tauri/Cargo.toml` | composição | dependência `tauri-plugin-single-instance = "=2.5.5"` (publicada em 2026-10-28, mais de 2 semanas; autorizada pelo dono) |
| `apps/desktop/src-tauri/src/bootstrap.rs` | composição | `run`: `.plugin(tauri_plugin_single_instance::init(\|app, _args, _cwd\| show_main(app)))` como **primeiro** plugin do `Builder` (exigência do plugin); reaproveita `show_main` (`bootstrap.rs:137`) |

Sem comando IPC novo, sem permissão nova em `capabilities/` (o plugin não expõe API ao front).

## Regras

- **SI-RN01** — A primeira instância registra o bloqueio; a segunda detecta, entrega o controle à primeira e
  sai antes de criar janela.
- **SI-RN02** — Na primeira instância, o aviso da segunda chama `show_main`: `show`, `unminimize`, `set_focus`.

| Estado da 1ª instância | 2ª execução | Resultado |
|---|---|---|
| janela visível | abrir pelo atalho | nenhuma janela nova; a existente vem para frente |
| minimizada | abrir pelo atalho | restaurada e focada |
| escondida na bandeja | abrir pelo atalho | mostrada e focada |
| não está rodando | abrir | abre normalmente |

## Casos de borda

- **SI-CB01** — Execução em andamento na 1ª instância: a 2ª não interfere; a janela é só focada.
- **SI-CB02** — Atualização (`install_update` → `app.restart()`): o reinício precisa abrir a instância nova
  (o processo antigo libera o bloqueio ao sair).

## Critérios de aceite

- [ ] **SI-CA01** — Dado o app aberto, quando o usuário abre de novo, então não aparece segunda janela nem
  segundo ícone na barra de tarefas.
- [ ] **SI-CA02** — Dado o app escondido na bandeja ou minimizado, quando o usuário abre de novo, então a
  janela existente é mostrada, restaurada e focada.
- [x] **SI-CA03** — Dado o plugin registrado, quando o `Builder` é montado, então ele é o primeiro `.plugin`.

`bootstrap.rs` é excluído da cobertura (exige runtime Tauri/WebView): SI-CA01/02 são verificados à mão no
pacote do CI (beta); SI-CA03 por leitura do diff.

## Invariantes de segurança tocadas

Nenhuma enfraquecida. Reforça: um só `Session` por usuário, logo uma só aprovação viva por vez.

## Rastreabilidade

| Critério | Teste | Commit |
|---|---|---|
| SI-CA01 | sem teste automatizado: `bootstrap.rs` exige runtime Tauri/WebView e é excluído da cobertura. Verificação manual no pacote beta do CI: abrir o app duas vezes | a1a89f3 |
| SI-CA02 | idem; manual: esconder na bandeja/minimizar e abrir de novo | a1a89f3 |
| SI-CA03 | leitura: `apps/desktop/src-tauri/src/bootstrap.rs:652` é o primeiro `.plugin` do `Builder` | a1a89f3 |
| SI-CB01 | manual, junto com SI-CA01 | a1a89f3 |
| SI-CB02 | manual na próxima atualização beta (o processo antigo sai antes do reinício) | a1a89f3 |
