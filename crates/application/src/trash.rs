//! Lixeira do sistema: itens antigos viram candidato do tier C e o que uma
//! execução mandou para a Lixeira pode voltar ao lugar.

use disk_cleanup_domain::path_components;

use crate::{AppError, PortError, TrashBin, TrashEntry};

/// Itens antigos oferecidos na classificação.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrashInfo {
    /// `id` do candidato.
    pub id: String,
    pub count: usize,
    pub min_age_days: u32,
}

/// Entradas na Lixeira há `min_age_days`+ dias. Sem data de exclusão, nunca é
/// antiga: na dúvida, fica.
pub fn old_entries(entries: &[TrashEntry], now_secs: u64, min_age_days: u32) -> Vec<&TrashEntry> {
    let limit = now_secs.saturating_sub(u64::from(min_age_days) * 86_400);
    entries
        .iter()
        .filter(|e| e.deleted_at.is_some_and(|d| d <= limit))
        .collect()
}

/// Resultado de devolver um caminho ao lugar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RestoreStatus {
    Restored,
    /// Já saiu da Lixeira (esvaziada ou restaurada por fora).
    NotInTrash,
    /// Já existe algo no caminho original: nada é sobrescrito.
    Occupied,
    /// O sistema recusou; mensagem do sistema.
    Failed(String),
}

fn same_path(a: &str, b: &str) -> bool {
    let norm = |p: &str| -> Vec<String> {
        path_components(p)
            .iter()
            .map(|c| c.to_lowercase())
            .collect()
    };
    norm(a) == norm(b)
}

/// Devolve cada caminho ao lugar original, usando a entrada mais recente com
/// aquele caminho (a que a execução acabou de criar). Nada é sobrescrito: o
/// sistema recusa quando o caminho original está ocupado.
pub fn restore_from_trash(
    bin: &dyn TrashBin,
    paths: &[String],
) -> Result<Vec<(String, RestoreStatus)>, AppError> {
    let entries = bin.list()?;
    Ok(paths
        .iter()
        .map(|path| {
            let newest = entries
                .iter()
                .filter(|e| same_path(&e.original_path, path))
                .max_by_key(|e| e.deleted_at.unwrap_or(0));
            let status = match newest {
                None => RestoreStatus::NotInTrash,
                Some(e) => match bin.restore(&e.id) {
                    Ok(()) => RestoreStatus::Restored,
                    Err(PortError::NotFound(_)) => RestoreStatus::NotInTrash,
                    // Convenção da porta: `InvalidData` = caminho original ocupado.
                    Err(PortError::InvalidData(_)) => RestoreStatus::Occupied,
                    Err(PortError::Io(m) | PortError::Unsupported(m)) => RestoreStatus::Failed(m),
                },
            };
            (path.clone(), status)
        })
        .collect())
}
