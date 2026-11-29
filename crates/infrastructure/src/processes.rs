use disk_cleanup_application::ProcessProbe;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};

/// Executáveis em execução, via `sysinfo` (Windows, macOS e Linux). Só lê os
/// nomes: nenhum dado de memória, CPU ou linha de comando é coletado.
#[derive(Debug, Clone, Copy, Default)]
pub struct SysinfoProcessProbe;

impl ProcessProbe for SysinfoProcessProbe {
    fn running(&self) -> Vec<String> {
        let mut system = System::new();
        system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );
        system
            .processes()
            .values()
            .map(|p| p.name().to_string_lossy().into_owned())
            .collect()
    }
}
