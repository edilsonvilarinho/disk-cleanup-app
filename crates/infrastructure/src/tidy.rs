use std::path::{Component, Path};

use disk_cleanup_application::{TidyFinder, TidyItem, TidyKind};
use disk_cleanup_domain::{is_cloud_folder_name, ByteSize};

use crate::{lnk_target, LnkTarget};

/// Pastas que nunca se percorre: artefatos regeneráveis e controle de versão.
const SKIP_DIRS: [&str; 8] = [
    "node_modules",
    "target",
    "venv",
    "__pycache__",
    "Pods",
    "build",
    "dist",
    "AppData",
];
/// Atalho maior que isso não é atalho comum: não se lê.
const MAX_LNK_BYTES: u64 = 64 * 1024;

/// Pastas vazias e atalhos quebrados. Somente leitura; nunca segue link,
/// junction nem placeholder de nuvem (no Windows, qualquer ponto de reanálise).
#[derive(Debug, Clone, Copy)]
pub struct FsTidyFinder {
    pub max_depth: usize,
    pub max_items: usize,
    /// Pasta vazia só conta parada há tantos dias: app recém-instalado cria
    /// pastas vazias que usa depois (configuração, saída).
    pub min_idle_days: u64,
    /// Procurar pastas vazias (só em pastas de rascunho do usuário, como
    /// Downloads; em Documentos os apps guardam estrutura vazia de propósito).
    pub empty_folders: bool,
}

impl Default for FsTidyFinder {
    fn default() -> Self {
        Self {
            max_depth: 12,
            max_items: 500,
            min_idle_days: 90,
            empty_folders: true,
        }
    }
}

#[cfg(windows)]
fn is_reparse(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_reparse(meta: &std::fs::Metadata) -> bool {
    meta.file_type().is_symlink()
}

/// A raiz do destino (`D:\` ou `/`) existe? Unidade ausente pode voltar:
/// atalho para ela não é "quebrado".
pub fn target_root_exists(target: &Path) -> bool {
    let root: std::path::PathBuf = target
        .components()
        .take_while(|c| matches!(c, Component::Prefix(_) | Component::RootDir))
        .collect();
    !root.as_os_str().is_empty() && root.exists()
}

fn skip_dir(name: &str) -> bool {
    name.starts_with('.')
        || is_cloud_folder_name(name)
        || SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(name))
}

impl FsTidyFinder {
    fn walk(&self, dir: &Path, depth: usize, out: &mut Vec<TidyItem>) {
        if out.len() >= self.max_items {
            return;
        }
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        let entries: Vec<_> = entries.filter_map(Result::ok).collect();
        if entries.is_empty() {
            if self.empty_folders && depth > 0 && self.idle_enough(dir) {
                out.push(TidyItem {
                    kind: TidyKind::EmptyFolder,
                    path: dir.display().to_string(),
                    size: ByteSize::ZERO,
                });
            }
            return;
        }
        for entry in entries {
            let path = entry.path();
            let Ok(meta) = std::fs::symlink_metadata(&path) else {
                continue;
            };
            let name = entry.file_name().to_string_lossy().into_owned();
            if is_reparse(&meta) {
                continue;
            }
            if meta.is_dir() {
                if depth < self.max_depth && !skip_dir(&name) {
                    self.walk(&path, depth + 1, out);
                }
            } else if name.to_ascii_lowercase().ends_with(".lnk") && meta.len() <= MAX_LNK_BYTES {
                self.check_shortcut(&path, meta.len(), out);
            }
            if out.len() >= self.max_items {
                return;
            }
        }
    }

    /// Idade desconhecida não conta: na dúvida, a pasta fica.
    fn idle_enough(&self, dir: &Path) -> bool {
        let modified = std::fs::metadata(dir).and_then(|m| m.modified());
        modified
            .ok()
            .and_then(|m| m.elapsed().ok())
            .is_some_and(|age| age.as_secs() / 86_400 >= self.min_idle_days)
    }

    fn check_shortcut(&self, path: &Path, size: u64, out: &mut Vec<TidyItem>) {
        let Ok(bytes) = std::fs::read(path) else {
            return;
        };
        let LnkTarget::Local(target) = lnk_target(&bytes) else {
            return;
        };
        let target_path = Path::new(&target);
        if target_root_exists(target_path) && !target_path.exists() {
            out.push(TidyItem {
                kind: TidyKind::BrokenShortcut { target },
                path: path.display().to_string(),
                size: ByteSize::from_bytes(size),
            });
        }
    }
}

impl TidyFinder for FsTidyFinder {
    fn find(&self, roots: &[String]) -> Vec<TidyItem> {
        let mut out = Vec::new();
        for root in roots {
            self.walk(Path::new(root), 0, &mut out);
        }
        out
    }
}
