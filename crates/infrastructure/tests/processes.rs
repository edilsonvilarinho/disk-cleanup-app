use disk_cleanup_application::ProcessProbe;
use disk_cleanup_infrastructure::SysinfoProcessProbe;

#[test]
fn sonda_encontra_o_proprio_processo_do_teste() {
    let exe = std::env::current_exe().unwrap();
    let me = exe.file_name().unwrap().to_string_lossy().to_lowercase();
    let running = SysinfoProcessProbe.running();
    assert!(!running.is_empty());
    // No Linux o nome do processo é truncado em 15 caracteres (comm).
    assert!(
        running
            .iter()
            .map(|n| n.to_lowercase())
            .any(|n| !n.is_empty() && me.starts_with(&n)),
        "{me} não está entre {} processos",
        running.len()
    );
}
