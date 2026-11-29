//! Portas: o que a aplicação exige do mundo externo. Implementações vivem na
//! infraestrutura (ou em fakes de teste).

use disk_cleanup_domain::{ByteSize, Plan, VolumeUsage};
use thiserror::Error;

use crate::Catalog;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum PortError {
    #[error("erro de E/S: {0}")]
    Io(String),
    #[error("não encontrado: {0}")]
    NotFound(String),
    #[error("dados inválidos: {0}")]
    InvalidData(String),
    #[error("não suportado nesta plataforma: {0}")]
    Unsupported(String),
}

/// Arquivo visitado na varredura.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileRecord {
    pub components: Vec<String>,
    /// Tamanho lógico (o que o arquivo declara).
    pub logical: ByteSize,
    /// Espaço realmente alocado (≈0 para placeholder de nuvem).
    pub allocated: ByteSize,
    /// Última modificação (segundos Unix), quando o sistema informa.
    pub modified: Option<u64>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct WalkStats {
    pub files: u64,
    /// Entradas que não puderam ser lidas (permissão, arquivo sumiu etc.).
    pub unreadable: u64,
}

/// Percorre todos os arquivos sob `root`, sem seguir links.
pub trait FileWalker {
    fn walk(&self, root: &str, sink: &mut dyn FnMut(FileRecord)) -> Result<WalkStats, PortError>;
}

pub trait VolumeInfo {
    fn usage(&self, volume_root: &str) -> Result<VolumeUsage, PortError>;
}

/// Volume montado, para escolher o que varrer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MountedVolume {
    /// Ponto de montagem (`C:` ou `/media/u/pendrive`).
    pub root: String,
    pub file_system: String,
    pub total: ByteSize,
    pub free: ByteSize,
    pub removable: bool,
    /// `ssd` | `hdd` | `unknown`.
    pub media: &'static str,
}

/// Recebe o progresso da varredura (para a UI).
pub trait ScanProgress {
    fn scanned(&self, files: u64, logical: ByteSize);
}

pub trait Environment {
    fn var(&self, name: &str) -> Option<String>;
    fn vars(&self) -> Vec<(String, String)>;
    fn path_entries(&self) -> Vec<String>;
}

pub trait PathInspector {
    fn exists(&self, path: &str) -> bool;
    /// Tamanho total (recursivo) do caminho.
    fn size_of(&self, path: &str) -> Result<ByteSize, PortError>;
}

pub trait CatalogRepository {
    fn load(&self) -> Result<Catalog, PortError>;
}

/// Serialização do plano no formato `plan.json` da skill.
pub trait PlanCodec {
    fn encode(&self, plan: &Plan) -> Result<String, PortError>;
    fn decode(&self, text: &str) -> Result<Plan, PortError>;
}

/// Resultado de uma remoção best-effort: o que saiu, o que ficou e por quê.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemovalOutcome {
    pub removed: ByteSize,
    pub remaining: ByteSize,
    /// Primeiros erros (arquivo em uso, permissão).
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommandOutcome {
    pub success: bool,
    pub code: Option<i32>,
    pub output: String,
}

/// Artefato regenerável encontrado dentro de um projeto.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FoundArtifact {
    /// `id` do `ProjectProfile` que o reconheceu.
    pub profile: String,
    /// Raiz do projeto (onde está o marcador).
    pub project: String,
    /// Diretório do artefato.
    pub path: String,
    /// Dias desde a atividade mais recente no projeto, fora dos artefatos.
    pub idle_days: Option<u32>,
}

/// Procura projetos nas pastas dadas. Somente leitura; nunca segue link.
pub trait ProjectFinder {
    fn find(&self, roots: &[String], profiles: &[crate::ProjectProfile]) -> Vec<FoundArtifact>;
}

/// Subpasta de uma pasta de dados de apps.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderInfo {
    pub name: String,
    pub path: String,
    /// Dias desde o arquivo mais recente dentro dela.
    pub idle_days: Option<u32>,
}

/// Programas instalados e pastas de dados de apps. `installed` devolve `None`
/// quando a plataforma não tem fonte confiável (aí não se procura sobra).
pub trait OrphanFinder {
    fn installed(&self) -> Option<Vec<disk_cleanup_domain::InstalledApp>>;
    fn folders(&self, root: &str) -> Vec<FolderInfo>;
}

/// Executa as ações de um plano aprovado. `remove_path` e `trash_path` devolvem
/// `PortError::NotFound` se o caminho não existe.
pub trait ActionRunner {
    fn remove_path(&self, path: &str) -> Result<RemovalOutcome, PortError>;
    /// Move para a Lixeira do sistema, best-effort como `remove_path`:
    /// `removed` é o que foi para a Lixeira, `remaining` o que ficou no lugar.
    fn trash_path(&self, path: &str) -> Result<RemovalOutcome, PortError>;
    fn run_command(&self, command: &str) -> Result<CommandOutcome, PortError>;
}

/// Item na Lixeira do sistema.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrashEntry {
    /// Identificador do sistema (no Windows, o caminho físico na Lixeira).
    pub id: String,
    /// Onde estava antes de ir para a Lixeira.
    pub original_path: String,
    /// Quando foi para a Lixeira (segundos Unix), se o sistema informa.
    pub deleted_at: Option<u64>,
    pub size: ByteSize,
}

/// Lixeira do sistema. `list` devolve `PortError::Unsupported` onde não há
/// API confiável (macOS): aí nada é oferecido nem restaurado pelo app.
pub trait TrashBin {
    fn list(&self) -> Result<Vec<TrashEntry>, PortError>;
    /// Apaga de vez as entradas dadas (`id`).
    fn purge(&self, ids: &[String]) -> Result<(), PortError>;
    /// Devolve uma entrada ao caminho original; nunca sobrescreve.
    /// `InvalidData`: caminho original ocupado; `NotFound`: já saiu da Lixeira.
    fn restore(&self, id: &str) -> Result<(), PortError>;
}

/// Espaço que o app não limpa: arquivos do sistema e discos virtuais. Só
/// informa; ajustar é decisão do usuário, fora do app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum SpaceKind {
    /// `hiberfil.sys` / `sleepimage`.
    Hibernation,
    /// `pagefile.sys`.
    PageFile,
    /// `swapfile.sys` / `/swapfile`.
    SwapFile,
    /// `ext4.vhdx` de uma distro do WSL.
    WslDisk,
    /// Disco virtual do Docker Desktop.
    DockerDisk,
    /// Pontos de restauração do Windows (medir exige administrador).
    RestorePoints,
}

impl SpaceKind {
    pub const fn code(self) -> &'static str {
        match self {
            SpaceKind::Hibernation => "hibernation",
            SpaceKind::PageFile => "pagefile",
            SpaceKind::SwapFile => "swapfile",
            SpaceKind::WslDisk => "wsl_disk",
            SpaceKind::DockerDisk => "docker_disk",
            SpaceKind::RestorePoints => "restore_points",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpaceItem {
    pub kind: SpaceKind,
    pub path: String,
    /// `None` quando medir exige o que o app não tem (administrador).
    pub size: Option<ByteSize>,
}

pub trait SystemSpace {
    /// Do maior para o menor; itens sem tamanho por último.
    fn items(&self) -> Vec<SpaceItem>;
}

/// Item de arrumação: libera pouco espaço, mas sobra no perfil.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TidyKind {
    /// Pasta sem nenhuma entrada.
    EmptyFolder,
    /// Atalho cujo destino local não existe mais (lido sem ambiguidade).
    BrokenShortcut { target: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TidyItem {
    pub kind: TidyKind,
    pub path: String,
    pub size: ByteSize,
}

/// Procura pastas vazias e atalhos quebrados nas pastas dadas. Somente
/// leitura; nunca segue link nem junction; na dúvida, não reporta.
pub trait TidyFinder {
    fn find(&self, roots: &[String]) -> Vec<TidyItem>;
}

/// Nomes dos executáveis em execução agora (ex.: `chrome.exe`). Lista vazia
/// quando a plataforma não informa: aí nada é tratado como em uso.
pub trait ProcessProbe {
    fn running(&self) -> Vec<String>;
}

/// Eventos por item, para a UI acompanhar a execução.
pub trait ExecutionProgress {
    fn item_started(&self, id: &str);
    fn item_finished(&self, result: &disk_cleanup_domain::ItemResult);
}
