use disk_cleanup_domain::{first_running, BlockReason, SkipCause};

fn names(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| (*s).to_string()).collect()
}

#[test]
fn nenhum_processo_vigiado_rodando_nao_bloqueia() {
    let watched = names(&["chrome.exe"]);
    let running = names(&["explorer.exe", "code.exe"]);
    assert_eq!(first_running(&watched, &running), None);
}

#[test]
fn processo_vigiado_rodando_devolve_o_nome_do_catalogo() {
    let watched = names(&["msedge.exe", "chrome.exe"]);
    let running = names(&["explorer.exe", "chrome.exe"]);
    assert_eq!(first_running(&watched, &running), Some("chrome.exe".into()));
}

#[test]
fn comparacao_ignora_maiusculas() {
    // Windows informa "Chrome.exe" ou "chrome.exe" conforme quem iniciou.
    let watched = names(&["chrome.exe"]);
    let running = names(&["Chrome.EXE"]);
    assert_eq!(first_running(&watched, &running), Some("chrome.exe".into()));
}

#[test]
fn nome_vazio_no_catalogo_nunca_casa() {
    let watched = names(&["", "  "]);
    let running = names(&["", "x"]);
    assert_eq!(first_running(&watched, &running), None);
}

#[test]
fn sem_processos_vigiados_nunca_bloqueia() {
    assert_eq!(first_running(&[], &names(&["chrome.exe"])), None);
}

#[test]
fn motivos_carregam_o_processo() {
    let block = BlockReason::InUse {
        process: "chrome.exe".into(),
    };
    let skip = SkipCause::InUse {
        process: "chrome.exe".into(),
    };
    assert!(matches!(block, BlockReason::InUse { process } if process == "chrome.exe"));
    assert!(matches!(skip, SkipCause::InUse { process } if process == "chrome.exe"));
}
