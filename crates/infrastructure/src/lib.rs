//! Infraestrutura: implementações concretas das portas da aplicação.

mod allocated;
mod catalog;
mod env;
mod exclusions;
mod hasher;
mod inspector;
mod lnk;
mod orphans;
mod plan_json;
mod processes;
mod progress;
mod projects;
mod runner;
mod system_space;
mod tidy;
mod trash_bin;
mod volume;
mod walker;

pub use allocated::allocated_size;
pub use catalog::{catalog_for, TomlCatalogRepository};
pub use env::SnapshotEnvironment;
pub use exclusions::exclusions_for;
pub use hasher::StdContentHasher;
pub use inspector::WalkerPathInspector;
pub use lnk::{lnk_target, LnkTarget};
pub use orphans::RegistryOrphanFinder;
pub use plan_json::SkillPlanJsonCodec;
pub use processes::SysinfoProcessProbe;
pub use progress::SilentProgress;
pub use projects::FsProjectFinder;
pub use runner::{FsActionRunner, Recycler, SystemRecycler};
pub use system_space::{FsSystemSpace, SpaceRoots};
pub use tidy::{target_root_exists, FsTidyFinder};
pub use trash_bin::{trash_entry, trash_physical_path, trash_port_error, SystemTrashBin};
pub use volume::{mounted_volumes, SysinfoVolumeInfo};
pub use walker::JwalkFileWalker;
