use disk_cleanup_application::{PathInspector, PortError, TrashBin, TrashEntry};
use disk_cleanup_domain::ByteSize;

/// Lixeira do sistema via crate `trash` (Windows e Freedesktop/Linux). No
/// macOS não há API para listar a Lixeira: tudo é `Unsupported` e o app não
/// oferece nem restaura nada de lá.
#[derive(Debug, Default)]
pub struct SystemTrashBin<I: PathInspector> {
    /// Mede o que o sistema informa só como "pasta com N entradas".
    inspector: I,
}

impl<I: PathInspector> SystemTrashBin<I> {
    pub fn new(inspector: I) -> Self {
        Self { inspector }
    }
}

/// Onde o conteúdo de um item está fisicamente. Windows: o `id` já é o caminho
/// em `$Recycle.Bin`. Freedesktop: o `id` é o `.trashinfo`; o conteúdo fica em
/// `<lixeira>/files/<nome>`.
pub fn trash_physical_path(id: &str, windows: bool) -> String {
    if windows {
        return id.to_string();
    }
    let path = std::path::Path::new(id);
    match (path.parent().and_then(|p| p.parent()), path.file_stem()) {
        (Some(trash_dir), Some(stem)) => trash_dir.join("files").join(stem).display().to_string(),
        _ => id.to_string(),
    }
}

/// Entrada da porta a partir do que o sistema informa. `time_deleted` ≤ 0 =
/// data desconhecida. `bytes` ausente (pasta: o sistema só conta entradas) é
/// medido no caminho físico.
pub fn trash_entry(
    id: String,
    original_path: String,
    time_deleted: i64,
    bytes: Option<u64>,
    windows: bool,
    inspector: &dyn PathInspector,
) -> TrashEntry {
    let size = match bytes {
        Some(b) => ByteSize::from_bytes(b),
        None => inspector
            .size_of(&trash_physical_path(&id, windows))
            .unwrap_or(ByteSize::ZERO),
    };
    TrashEntry {
        deleted_at: u64::try_from(time_deleted).ok().filter(|t| *t > 0),
        original_path,
        size,
        id,
    }
}

/// Erro do crate `trash` na convenção da porta: caminho original ocupado vira
/// `InvalidData` (com o caminho); o resto, `Io` com a mensagem do sistema.
pub fn trash_port_error(error: trash::Error) -> PortError {
    match error {
        trash::Error::RestoreCollision { path, .. } => {
            PortError::InvalidData(path.display().to_string())
        }
        other => PortError::Io(other.to_string()),
    }
}

#[cfg(any(windows, all(unix, not(target_os = "macos"))))]
mod imp {
    use super::*;
    use trash::os_limited::{list, metadata, purge_all, restore_all};
    use trash::TrashItem;

    fn listed() -> Result<Vec<TrashItem>, PortError> {
        list().map_err(trash_port_error)
    }

    impl<I: PathInspector> TrashBin for SystemTrashBin<I> {
        fn list(&self) -> Result<Vec<TrashEntry>, PortError> {
            Ok(listed()?
                .iter()
                .map(|item| {
                    trash_entry(
                        item.id.to_string_lossy().into_owned(),
                        item.original_path().display().to_string(),
                        item.time_deleted,
                        metadata(item).ok().and_then(|m| m.size.size()),
                        cfg!(windows),
                        &self.inspector,
                    )
                })
                .collect())
        }

        fn purge(&self, ids: &[String]) -> Result<(), PortError> {
            let items: Vec<TrashItem> = listed()?
                .into_iter()
                .filter(|i| ids.iter().any(|id| *id == i.id.to_string_lossy()))
                .collect();
            if items.is_empty() {
                return Ok(());
            }
            purge_all(items).map_err(trash_port_error)
        }

        fn restore(&self, id: &str) -> Result<(), PortError> {
            let item = listed()?
                .into_iter()
                .find(|i| i.id.to_string_lossy() == id)
                .ok_or_else(|| PortError::NotFound(id.to_string()))?;
            restore_all([item]).map_err(trash_port_error)
        }
    }
}

#[cfg(target_os = "macos")]
impl<I: PathInspector> TrashBin for SystemTrashBin<I> {
    fn list(&self) -> Result<Vec<TrashEntry>, PortError> {
        Err(PortError::Unsupported("Lixeira no macOS".into()))
    }
    fn purge(&self, _: &[String]) -> Result<(), PortError> {
        Err(PortError::Unsupported("Lixeira no macOS".into()))
    }
    fn restore(&self, _: &str) -> Result<(), PortError> {
        Err(PortError::Unsupported("Lixeira no macOS".into()))
    }
}
