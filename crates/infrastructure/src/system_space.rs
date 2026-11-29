use std::path::{Path, PathBuf};

use disk_cleanup_application::{Environment, SpaceItem, SpaceKind, SystemSpace};
use disk_cleanup_domain::ByteSize;

/// Onde procurar o espaço que o app não limpa. Explícito para os testes.
#[derive(Debug, Clone)]
pub struct SpaceRoots {
    pub windows: bool,
    /// Raiz da unidade do sistema (`C:\`).
    pub system_drive: Option<PathBuf>,
    /// `%LOCALAPPDATA%` (discos do WSL e do Docker Desktop).
    pub local_app_data: Option<PathBuf>,
    /// Linux/macOS: arquivos fixos conhecidos.
    pub unix_roots: Vec<(SpaceKind, PathBuf)>,
}

impl SpaceRoots {
    /// `os`: valor de `std::env::consts::OS`.
    pub fn for_os(os: &str, env: &dyn Environment) -> Self {
        match os {
            "windows" => Self {
                windows: true,
                system_drive: Some(PathBuf::from(format!(
                    "{}\\",
                    env.var("SystemDrive").unwrap_or_else(|| "C:".into())
                ))),
                local_app_data: env.var("LOCALAPPDATA").map(PathBuf::from),
                unix_roots: vec![],
            },
            "macos" => Self {
                windows: false,
                system_drive: None,
                local_app_data: None,
                unix_roots: vec![(
                    SpaceKind::Hibernation,
                    PathBuf::from("/private/var/vm/sleepimage"),
                )],
            },
            _ => Self {
                windows: false,
                system_drive: None,
                local_app_data: None,
                unix_roots: vec![
                    (SpaceKind::SwapFile, PathBuf::from("/swapfile")),
                    (SpaceKind::SwapFile, PathBuf::from("/swap.img")),
                ],
            },
        }
    }
}

/// Lê só tamanhos de arquivo (sem administrador, sem abrir o conteúdo).
#[derive(Debug, Clone)]
pub struct FsSystemSpace {
    roots: SpaceRoots,
}

impl FsSystemSpace {
    pub fn new(roots: SpaceRoots) -> Self {
        Self { roots }
    }
}

fn item(kind: SpaceKind, path: &Path) -> Option<SpaceItem> {
    let meta = std::fs::metadata(path).ok()?;
    meta.is_file().then(|| SpaceItem {
        kind,
        path: path.display().to_string(),
        size: Some(ByteSize::from_bytes(meta.len())),
    })
}

/// `<base>/<qualquer>/<rest>`: um nível de pasta variável (pacote ou GUID da distro).
fn one_level(base: &Path, rest: &str) -> Vec<PathBuf> {
    let Ok(dirs) = std::fs::read_dir(base) else {
        return Vec::new();
    };
    let mut found: Vec<PathBuf> = dirs
        .filter_map(Result::ok)
        .map(|d| d.path().join(rest))
        .filter(|p| p.is_file())
        .collect();
    found.sort();
    found
}

impl SystemSpace for FsSystemSpace {
    fn items(&self) -> Vec<SpaceItem> {
        let r = &self.roots;
        let mut items: Vec<SpaceItem> = Vec::new();
        if r.windows {
            if let Some(drive) = &r.system_drive {
                for (kind, name) in [
                    (SpaceKind::Hibernation, "hiberfil.sys"),
                    (SpaceKind::PageFile, "pagefile.sys"),
                    (SpaceKind::SwapFile, "swapfile.sys"),
                ] {
                    items.extend(item(kind, &drive.join(name)));
                }
            }
            if let Some(local) = &r.local_app_data {
                for rest in ["wsl/disk/docker_data.vhdx", "wsl/data/ext4.vhdx"] {
                    items.extend(item(
                        SpaceKind::DockerDisk,
                        &local.join("Docker").join(rest),
                    ));
                }
                let distros = one_level(&local.join("Packages"), "LocalState/ext4.vhdx")
                    .into_iter()
                    .chain(one_level(&local.join("wsl"), "ext4.vhdx"));
                items.extend(distros.filter_map(|p| item(SpaceKind::WslDisk, &p)));
            }
        } else {
            items.extend(r.unix_roots.iter().filter_map(|(kind, p)| item(*kind, p)));
        }
        items.sort_by_key(|i| std::cmp::Reverse(i.size));
        if r.windows {
            // Medir exige administrador: aparece sem tamanho, com o caminho para ajustar.
            items.push(SpaceItem {
                kind: SpaceKind::RestorePoints,
                path: String::new(),
                size: None,
            });
        }
        items
    }
}
