//! Objetos de transferência para a interface (JSON camelCase). Só mapeamento:
//! nenhuma regra de negócio e nenhuma frase pronta — textos vão em `{pt, en}`
//! e motivos vão como código + detalhe, traduzidos pela interface.

use std::collections::BTreeMap;

use disk_cleanup_application::{
    ClassificationReport, PlannedStep, SkipReason, SkippedRule, SurveyReport,
};
use disk_cleanup_domain::{
    Action, AggregateEntry, ApprovedPlan, Availability, BlockReason, Candidate, CleanupReport,
    Exclusion, FailCause, ItemResult, ItemStatus, LocalizedText, Plan, Risk, SafetyViolation,
    SkipCause, Tier, TierRun, VolumeHealth, VolumeUsage,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TextDto {
    pub pt: String,
    pub en: String,
}

impl From<&LocalizedText> for TextDto {
    fn from(t: &LocalizedText) -> Self {
        Self {
            pt: t.pt.clone(),
            en: t.en.clone(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfoDto {
    pub os: String,
    pub volume_root: String,
    pub profile: Option<String>,
    pub catalog: String,
    /// Perfis de projeto do catálogo (para ligar/desligar nas Configurações).
    pub project_profiles: Vec<ProfileDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ProfileDto {
    pub id: String,
    pub label: TextDto,
}

/// Regra própria das Configurações: só caminho, tier `A` ou `C`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct UserRuleDto {
    pub label: String,
    pub path: String,
    pub tier: String,
}

/// Personalização da classificação vinda das Configurações.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UserCustomizationDto {
    pub user_rules: Vec<UserRuleDto>,
    pub disabled_profiles: Vec<String>,
    /// Procurar sobras de apps desinstalados (desligado por padrão).
    pub find_orphans: bool,
    /// Oferecer o que está na Lixeira há esta quantidade de dias (desligado = ausente).
    pub trash_min_age_days: Option<u32>,
}

/// O que a execução faria com um item agora, sem fazer:
/// `remove` | `trash` | `run` | `empty_trash` | `skip` (com `cause`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SimulationDto {
    pub id: String,
    pub tier: String,
    pub outcome: &'static str,
    pub estimated_bytes: u64,
    /// Tamanho medido agora (caminho e Lixeira); `null` para comando e pulado.
    pub now_bytes: Option<u64>,
    pub cause: Option<CauseDto>,
}

impl From<&disk_cleanup_application::SimulatedStep> for SimulationDto {
    fn from(s: &disk_cleanup_application::SimulatedStep) -> Self {
        use disk_cleanup_application::SimOutcome;
        let (outcome, now, cause) = match &s.outcome {
            SimOutcome::Remove { now } => ("remove", Some(now.bytes()), None),
            SimOutcome::Trash { now } => ("trash", Some(now.bytes()), None),
            SimOutcome::RunCommand => ("run", None, None),
            SimOutcome::EmptyTrash { now } => ("empty_trash", Some(now.bytes()), None),
            SimOutcome::Skip(cause) => ("skip", None, Some(CauseDto::skipped(cause))),
        };
        Self {
            id: s.id.clone(),
            tier: s.tier.to_string(),
            outcome,
            estimated_bytes: s.estimated.bytes(),
            now_bytes: now,
            cause,
        }
    }
}

/// Resultado da busca de pastas vazias e atalhos quebrados.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TidyDto {
    pub empty_folders: usize,
    pub broken_shortcuts: usize,
}

/// Volume montado; `media`: `ssd` | `hdd` | `unknown`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MountedVolumeDto {
    pub root: String,
    pub file_system: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub removable: bool,
    pub media: &'static str,
}

impl From<&disk_cleanup_application::MountedVolume> for MountedVolumeDto {
    fn from(v: &disk_cleanup_application::MountedVolume) -> Self {
        Self {
            root: v.root.clone(),
            file_system: v.file_system.clone(),
            total_bytes: v.total.bytes(),
            free_bytes: v.free.bytes(),
            removable: v.removable,
            media: v.media,
        }
    }
}

/// Resultado do ponto de restauração: `created` | `cancelled` (UAC recusado) |
/// `failed` (`detail`: código de saída ou erro do sistema) | `unsupported`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RestorePointDto {
    pub status: &'static str,
    pub detail: Option<String>,
}

/// Espaço que o app não limpa (só informa): `kind` é código estável
/// (`hibernation`, `pagefile`, `swapfile`, `wsl_disk`, `docker_disk`, `restore_points`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceItemDto {
    pub kind: &'static str,
    pub path: String,
    /// `null` quando medir exige administrador.
    pub size_bytes: Option<u64>,
}

impl From<&disk_cleanup_application::SpaceItem> for SpaceItemDto {
    fn from(i: &disk_cleanup_application::SpaceItem) -> Self {
        Self {
            kind: i.kind.code(),
            path: i.path.clone(),
            size_bytes: i.size.map(|s| s.bytes()),
        }
    }
}

/// Resultado de devolver um item da Lixeira ao lugar:
/// `restored` | `not_in_trash` | `occupied` | `failed` (`detail` do sistema) | `unknown`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreDto {
    pub id: String,
    pub status: &'static str,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroupDto {
    pub size_bytes: u64,
    /// Cópia que fica (a mais antiga); nunca vira candidato.
    pub keep: String,
    pub copies: Vec<String>,
}

/// Quantos arquivos passaram por cada etapa da comparação.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateStatsDto {
    pub files: u64,
    pub same_size: u64,
    pub same_partial: u64,
    pub same_full: u64,
    pub confirmed: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DuplicatesDto {
    pub groups: Vec<DuplicateGroupDto>,
    pub stats: DuplicateStatsDto,
}

impl From<&disk_cleanup_application::DuplicateReport> for DuplicatesDto {
    fn from(r: &disk_cleanup_application::DuplicateReport) -> Self {
        Self {
            groups: r
                .groups
                .iter()
                .map(|g| DuplicateGroupDto {
                    size_bytes: g.size.bytes(),
                    keep: g.keep.clone(),
                    copies: g.copies.clone(),
                })
                .collect(),
            stats: DuplicateStatsDto {
                files: r.stats.files,
                same_size: r.stats.same_size,
                same_partial: r.stats.same_partial,
                same_full: r.stats.same_full,
                confirmed: r.stats.confirmed,
            },
        }
    }
}

/// Resultado da validação de uma pasta de regra própria.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RuleCheckDto {
    /// `ok` | `empty` | `unresolved_variable` | `excluded` | `protected` | `too_broad`.
    pub code: &'static str,
    /// Caminho expandido (`ok`), variável, exclusão ou pasta protegida.
    pub detail: Option<String>,
    /// Motivo da exclusão, quando `excluded`.
    pub reason: Option<TextDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SurveyRequestDto {
    pub volume_root: String,
    pub profile: Option<String>,
    pub depth: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeDto {
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub used_bytes: u64,
    pub used_percent: f64,
    pub free_percent: f64,
    pub health: &'static str,
}

impl From<&VolumeUsage> for VolumeDto {
    fn from(v: &VolumeUsage) -> Self {
        Self {
            total_bytes: v.total().bytes(),
            free_bytes: v.free().bytes(),
            used_bytes: v.used().bytes(),
            used_percent: v.used_percent(),
            free_percent: v.free_percent(),
            health: match v.health() {
                VolumeHealth::Healthy => "healthy",
                VolumeHealth::Warning => "warning",
                VolumeHealth::Critical => "critical",
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageEntryDto {
    pub key: Vec<String>,
    pub name: String,
    pub logical_bytes: u64,
    pub allocated_bytes: u64,
    pub placeholder_bytes: u64,
    pub files: u64,
    pub is_cloud: bool,
}

impl From<&AggregateEntry> for UsageEntryDto {
    fn from(e: &AggregateEntry) -> Self {
        Self {
            key: e.key.clone(),
            name: e.name().to_string(),
            logical_bytes: e.logical.bytes(),
            allocated_bytes: e.allocated.bytes(),
            placeholder_bytes: e.placeholder().bytes(),
            files: e.files,
            is_cloud: e.is_cloud(),
        }
    }
}

fn entries(list: &[AggregateEntry]) -> Vec<UsageEntryDto> {
    list.iter().map(UsageEntryDto::from).collect()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SurveyDto {
    pub volume: VolumeDto,
    pub roots: Vec<UsageEntryDto>,
    pub children: Vec<UsageEntryDto>,
    pub profile: Vec<UsageEntryDto>,
    pub cloud: Vec<UsageEntryDto>,
    pub files: u64,
    pub unreadable: u64,
    pub unattributed_bytes: u64,
    pub elapsed_ms: u64,
    /// Mapa do volume (treemap); `name` vazio = "outros".
    pub tree: TreeNodeDto,
    /// Espaço por tipo de arquivo, do maior para o menor.
    pub types: Vec<TypeDto>,
    /// Maiores arquivos do volume (busca e exportação).
    pub top_files: Vec<FileDto>,
}

/// Espaço de um tipo de arquivo: `category` é código estável (`video`, `code`...).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeDto {
    pub category: &'static str,
    pub bytes: u64,
    pub files: u64,
    /// Extensão (`.mp4`), pasta de artefato (`node_modules`) ou vazio (sem extensão).
    pub extensions: Vec<ExtensionDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionDto {
    pub name: String,
    pub bytes: u64,
}

/// Arquivo da varredura; `modified` em segundos Unix.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDto {
    pub path: String,
    pub bytes: u64,
    pub modified: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TreeNodeDto {
    pub name: String,
    pub bytes: u64,
    pub children: Vec<TreeNodeDto>,
}

impl From<&disk_cleanup_domain::TreeNode> for TreeNodeDto {
    fn from(n: &disk_cleanup_domain::TreeNode) -> Self {
        Self {
            name: n.name.clone(),
            bytes: n.size.bytes(),
            children: n.children.iter().map(TreeNodeDto::from).collect(),
        }
    }
}

impl SurveyDto {
    pub fn from_report(report: &SurveyReport, elapsed_ms: u64) -> Self {
        Self {
            volume: VolumeDto::from(&report.volume),
            roots: entries(&report.roots),
            children: entries(&report.children),
            profile: entries(&report.profile),
            cloud: entries(&report.cloud),
            types: report
                .types
                .iter()
                .map(|t| TypeDto {
                    category: t.category.code(),
                    bytes: t.bytes.bytes(),
                    files: t.files,
                    extensions: t
                        .extensions
                        .iter()
                        .map(|(name, size)| ExtensionDto {
                            name: name.clone(),
                            bytes: size.bytes(),
                        })
                        .collect(),
                })
                .collect(),
            top_files: report
                .top_files
                .iter()
                .map(|f| FileDto {
                    path: f.path.clone(),
                    bytes: f.size.bytes(),
                    modified: f.modified,
                })
                .collect(),
            files: report.files,
            unreadable: report.unreadable,
            unattributed_bytes: report.unattributed.bytes(),
            elapsed_ms,
            tree: TreeNodeDto::from(&report.tree),
        }
    }
}

/// Por que um candidato está bloqueado: `env_var` (nome), `path_entry` (entrada)
/// ou `in_use` (executável aberto).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BlockDto {
    pub code: &'static str,
    pub value: String,
}

impl From<&BlockReason> for BlockDto {
    fn from(r: &BlockReason) -> Self {
        match r {
            BlockReason::EnvVar { name } => Self {
                code: "env_var",
                value: name.clone(),
            },
            BlockReason::PathEntry { entry } => Self {
                code: "path_entry",
                value: entry.clone(),
            },
            BlockReason::InUse { process } => Self {
                code: "in_use",
                value: process.clone(),
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CandidateDto {
    pub id: String,
    pub label: TextDto,
    pub tier: String,
    pub kind: String,
    /// Caminho, comando ou nome do aplicativo, conforme `kind`.
    pub target: String,
    pub size_bytes: u64,
    pub risk: &'static str,
    pub note: TextDto,
    pub blocked: Option<BlockDto>,
    /// `rule` (catálogo) | `project` (artefato de projeto) | `file` (arquivo grande) |
    /// `duplicate` | `orphan` | `trash` (itens antigos da Lixeira).
    pub origin: &'static str,
    /// Raiz do projeto, quando o candidato é artefato de projeto.
    pub project: Option<String>,
    /// Dias sem atividade no projeto, ou desde a modificação do arquivo grande.
    pub idle_days: Option<u32>,
}

fn risk_name(risk: Risk) -> &'static str {
    match risk {
        Risk::None => "none",
        Risk::Low => "low",
        Risk::Redownload => "redownload",
        Risk::LongRunning => "long-running",
    }
}

fn target_of(action: &Action) -> String {
    match action {
        Action::RemovePath { path } => path.clone(),
        Action::Command { command } => command.clone(),
        Action::Uninstall { display_name, .. } => display_name.clone(),
        Action::EmptyTrash { min_age_days } => min_age_days.to_string(),
    }
}

impl From<&Candidate> for CandidateDto {
    fn from(c: &Candidate) -> Self {
        Self {
            id: c.id.clone(),
            label: TextDto::from(&c.label),
            tier: c.tier.to_string(),
            kind: c.action.kind().to_string(),
            target: target_of(&c.action),
            size_bytes: c.size.bytes(),
            risk: risk_name(c.risk),
            note: TextDto::from(&c.note),
            blocked: match &c.availability {
                Availability::Selectable => None,
                Availability::Blocked { reason } => Some(BlockDto::from(reason)),
            },
            origin: "rule",
            project: None,
            idle_days: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SkippedDto {
    pub id: String,
    /// `not_found` | `empty` | `unresolved_variable` | `excluded` | `unmeasurable`.
    pub code: &'static str,
    /// Caminho, variável ou mensagem do sistema, conforme o código.
    pub detail: Option<String>,
    /// Motivo da exclusão, quando `excluded`.
    pub reason: Option<TextDto>,
}

impl From<&SkippedRule> for SkippedDto {
    fn from(s: &SkippedRule) -> Self {
        let (code, detail, reason) = match &s.reason {
            SkipReason::NotFound(p) => ("not_found", Some(p.clone()), None),
            SkipReason::Empty => ("empty", None, None),
            SkipReason::UnresolvedVariable(v) => ("unresolved_variable", Some(v.clone()), None),
            SkipReason::Excluded(r) => ("excluded", None, Some(TextDto::from(r))),
            SkipReason::Unmeasurable(e) => ("unmeasurable", Some(e.clone()), None),
        };
        Self {
            id: s.id.clone(),
            code,
            detail,
            reason,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ExclusionDto {
    pub pattern: String,
    pub reason: TextDto,
}

impl From<&Exclusion> for ExclusionDto {
    fn from(e: &Exclusion) -> Self {
        Self {
            pattern: e.pattern.clone(),
            reason: TextDto::from(&e.reason),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassificationDto {
    pub candidates: Vec<CandidateDto>,
    pub skipped: Vec<SkippedDto>,
    pub exclusions: Vec<ExclusionDto>,
    pub selectable_bytes: u64,
}

impl From<&ClassificationReport> for ClassificationDto {
    fn from(r: &ClassificationReport) -> Self {
        Self {
            candidates: r
                .candidates
                .iter()
                .map(|c| {
                    let mut dto = CandidateDto::from(c);
                    if let Some(p) = r.projects.iter().find(|p| p.id == c.id) {
                        dto.origin = "project";
                        dto.project = Some(p.project.clone());
                        dto.idle_days = p.idle_days;
                    } else if let Some(f) = r.large_files.iter().find(|f| f.id == c.id) {
                        dto.origin = "file";
                        dto.idle_days = f.age_days;
                    } else if r.duplicates.iter().any(|d| d.id == c.id) {
                        dto.origin = "duplicate";
                    } else if let Some(o) = r.orphans.iter().find(|o| o.id == c.id) {
                        dto.origin = "orphan";
                        dto.idle_days = o.idle_days;
                    } else if r.trash.as_ref().is_some_and(|t| t.id == c.id) {
                        dto.origin = "trash";
                    } else if r.tidy.contains(&c.id) {
                        dto.origin = "tidy";
                    }
                    dto
                })
                .collect(),
            skipped: r.skipped.iter().map(SkippedDto::from).collect(),
            exclusions: r
                .exclusions
                .entries()
                .iter()
                .map(ExclusionDto::from)
                .collect(),
            selectable_bytes: r.selectable_total().bytes(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanTierDto {
    pub tier: String,
    pub item_count: usize,
    pub estimated_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanDto {
    pub item_count: usize,
    pub estimated_bytes: u64,
    pub tiers: Vec<PlanTierDto>,
    /// `plan.json` no formato da skill.
    pub json: String,
}

impl PlanDto {
    pub fn new(plan: &Plan, json: String) -> Self {
        let tiers = plan
            .tiers()
            .into_iter()
            .map(|t: Tier| PlanTierDto {
                tier: t.to_string(),
                item_count: plan.items(t).len(),
                estimated_bytes: plan.estimated_size(t).bytes(),
            })
            .collect();
        Self {
            item_count: plan.item_count(),
            estimated_bytes: plan.estimated_total().bytes(),
            tiers,
            json,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalDto {
    pub tiers: Vec<String>,
    pub item_count: usize,
    pub estimated_bytes: u64,
    /// Destino de cada tier aprovado: `trash` | `permanent`.
    pub disposals: BTreeMap<String, &'static str>,
}

impl From<&ApprovedPlan> for ApprovalDto {
    fn from(a: &ApprovedPlan) -> Self {
        let plan = a.plan();
        Self {
            tiers: plan.tiers().iter().map(Tier::to_string).collect(),
            item_count: plan.item_count(),
            estimated_bytes: plan.estimated_total().bytes(),
            disposals: a
                .disposals()
                .iter()
                .map(|(t, d)| (t.to_string(), d.code()))
                .collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StepDto {
    pub id: String,
    pub label: TextDto,
    pub tier: String,
    pub kind: &'static str,
    pub target: String,
    pub estimated_bytes: u64,
    /// `trash` | `permanent` para caminho; ausente para comando e desinstalação.
    pub disposal: Option<&'static str>,
}

impl From<&PlannedStep> for StepDto {
    fn from(s: &PlannedStep) -> Self {
        Self {
            id: s.id.clone(),
            label: TextDto::from(&s.label),
            tier: s.tier.to_string(),
            kind: s.kind,
            target: s.target.clone(),
            estimated_bytes: s.estimated.bytes(),
            disposal: s.disposal.map(|d| d.code()),
        }
    }
}

/// Causa de um item que não terminou `ok`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CauseDto {
    /// `partial_os` | `partial_locked` | `missing` | `too_broad` | `protected` |
    /// `uninstall_unsupported` | `in_use` | `trash_unsupported` | `io` | `exit`.
    pub code: &'static str,
    pub detail: Option<String>,
    pub exit_code: Option<i32>,
}

/// Código estável e detalhe de um item pulado (execução ou simulação).
fn skip_code(cause: &SkipCause) -> (&'static str, Option<String>) {
    match cause {
        SkipCause::Missing => ("missing", None),
        SkipCause::UninstallUnsupported => ("uninstall_unsupported", None),
        SkipCause::Unsafe(SafetyViolation::TooBroad { target }) => {
            ("too_broad", Some(target.clone()))
        }
        SkipCause::Unsafe(SafetyViolation::Protected { path }) => ("protected", Some(path.clone())),
        SkipCause::InUse { process } => ("in_use", Some(process.clone())),
        SkipCause::TrashUnsupported => ("trash_unsupported", None),
    }
}

impl CauseDto {
    fn skipped(cause: &SkipCause) -> Self {
        let (code, detail) = skip_code(cause);
        Self {
            code,
            detail,
            exit_code: None,
        }
    }

    fn of(status: &ItemStatus) -> Option<Self> {
        let (code, detail, exit_code) = match status {
            ItemStatus::Done => return None,
            ItemStatus::Partial {
                detail: Some(d), ..
            } => ("partial_os", Some(d.clone()), None),
            ItemStatus::Partial { detail: None, .. } => ("partial_locked", None, None),
            ItemStatus::Skipped { cause } => return Some(Self::skipped(cause)),
            ItemStatus::Failed {
                cause: FailCause::Io(m),
            } => ("io", Some(m.clone()), None),
            ItemStatus::Failed {
                cause: FailCause::Exit { code, last_line },
            } => ("exit", Some(last_line.clone()), *code),
        };
        Some(Self {
            code,
            detail,
            exit_code,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemResultDto {
    pub id: String,
    pub label: TextDto,
    pub tier: String,
    pub estimated_bytes: u64,
    /// Espaço livre ganho (negativo se o volume encheu durante o item).
    pub freed_bytes: i64,
    /// `ok` | `partial` | `skipped` | `failed`.
    pub status: &'static str,
    pub cause: Option<CauseDto>,
    /// Movido para a Lixeira: não entra em `freed_bytes` até ser esvaziada.
    pub trashed_bytes: u64,
}

impl From<&ItemResult> for ItemResultDto {
    fn from(r: &ItemResult) -> Self {
        Self {
            id: r.id.clone(),
            label: TextDto::from(&r.label),
            tier: r.tier.to_string(),
            estimated_bytes: r.estimated.bytes(),
            freed_bytes: r.freed(),
            status: r.status.code(),
            cause: CauseDto::of(&r.status),
            trashed_bytes: r.trashed.bytes(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TierRunDto {
    pub tier: String,
    pub free_before_bytes: u64,
    pub free_after_bytes: u64,
    pub freed_bytes: i64,
    pub estimated_bytes: u64,
    pub trashed_bytes: u64,
    pub items: Vec<ItemResultDto>,
}

impl From<&TierRun> for TierRunDto {
    fn from(r: &TierRun) -> Self {
        Self {
            tier: r.tier.to_string(),
            free_before_bytes: r.free_before.bytes(),
            free_after_bytes: r.free_after.bytes(),
            freed_bytes: r.freed(),
            estimated_bytes: r.estimated().bytes(),
            trashed_bytes: r.trashed().bytes(),
            items: r.items.iter().map(ItemResultDto::from).collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionEventDto {
    /// `started` ou `finished`.
    pub kind: &'static str,
    pub id: String,
    pub result: Option<ItemResultDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportDto {
    pub initial: VolumeDto,
    pub last: VolumeDto,
    pub freed_bytes: i64,
    pub estimated_bytes: u64,
    /// Total movido para a Lixeira na sessão.
    pub trashed_bytes: u64,
    pub item_count: usize,
    pub runs: Vec<TierRunDto>,
    pub pending: Vec<ItemResultDto>,
    /// Candidatos bloqueados (PATH/variável): mantidos de propósito.
    pub blocked: Vec<CandidateDto>,
    /// Exclusões: nunca tocadas.
    pub exclusions: Vec<ExclusionDto>,
}

impl ReportDto {
    pub fn new(report: &CleanupReport, classification: Option<&ClassificationReport>) -> Self {
        let blocked = classification
            .map(|c| {
                c.candidates
                    .iter()
                    .filter(|x| !x.availability.is_selectable())
                    .map(CandidateDto::from)
                    .collect()
            })
            .unwrap_or_default();
        let exclusions = classification
            .map(|c| {
                c.exclusions
                    .entries()
                    .iter()
                    .map(ExclusionDto::from)
                    .collect()
            })
            .unwrap_or_default();
        Self {
            initial: VolumeDto::from(report.initial()),
            last: VolumeDto::from(report.last()),
            freed_bytes: report.freed(),
            estimated_bytes: report.estimated().bytes(),
            trashed_bytes: report.trashed().bytes(),
            item_count: report.item_count(),
            runs: report.runs().iter().map(TierRunDto::from).collect(),
            pending: report
                .pending()
                .into_iter()
                .map(ItemResultDto::from)
                .collect(),
            blocked,
            exclusions,
        }
    }
}
