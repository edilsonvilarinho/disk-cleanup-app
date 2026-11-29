use disk_cleanup_desktop_lib::{restore_point_result, ElevatedOutcome, RESTORE_POINT_ARGS};

#[test]
fn saida_do_powershell_elevado_vira_status_traduzivel() {
    let r = restore_point_result(ElevatedOutcome::Exited(0));
    assert_eq!((r.status, r.detail), ("created", None));
    let r = restore_point_result(ElevatedOutcome::Exited(1));
    assert_eq!((r.status, r.detail.as_deref()), ("failed", Some("1")));
    let r = restore_point_result(ElevatedOutcome::Cancelled);
    assert_eq!((r.status, r.detail), ("cancelled", None));
    let r = restore_point_result(ElevatedOutcome::Failed("erro 5".into()));
    assert_eq!((r.status, r.detail.as_deref()), ("failed", Some("erro 5")));
    let r = restore_point_result(ElevatedOutcome::Unsupported);
    assert_eq!(r.status, "unsupported");
}

#[test]
fn comando_elevado_e_fixo_e_nao_aceita_nada_de_fora() {
    // Única coisa que roda elevada: criar um ponto de restauração, sem script
    // de perfil e parando no primeiro erro.
    assert!(RESTORE_POINT_ARGS.starts_with("-NoProfile -NonInteractive"));
    assert!(RESTORE_POINT_ARGS.contains("Checkpoint-Computer"));
    assert!(RESTORE_POINT_ARGS.contains("-ErrorAction Stop"));
    assert!(!RESTORE_POINT_ARGS.contains("{}"));
}
