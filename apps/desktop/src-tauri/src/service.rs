//! Lógica dos comandos, independente do Tauri: recebe as portas por parâmetro
//! e devolve DTOs. Os `#[tauri::command]` em `bootstrap.rs` só fazem a ligação.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Mutex, MutexGuard};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use disk_cleanup_application::{
    effective_exclusions, expand_template, export_plan, protected_paths_guard, ActionRunner,
    CatalogRepository, CatalogRule, ClassificationReport, ClassifyService, ContentHasher,
    DuplicateGroup, DuplicateService, Environment, ExecuteService, ExecutionProgress, FileWalker,
    OrphanFinder, PathInspector, PlanCodec, ProcessProbe, ProjectFinder, RestoreStatus, RuleTarget,
    ScanProgress, SurveyRequest, SurveyService, TrashBin, VolumeInfo,
};
use disk_cleanup_domain::{
    approve, ApprovedPlan, ByteSize, CleanupReport, Disposal, ExclusionList, ItemResult, LargeFile,
    Plan, SafetyGuard, Tier, TierRun, VolumeUsage,
};

use crate::dto::{
    ApprovalDto, ClassificationDto, DuplicatesDto, ExecutionEventDto, ItemResultDto,
    MountedVolumeDto, PlanDto, ProfileDto, ReportDto, RestoreDto, RestorePointDto, RuleCheckDto,
    SimulationDto, SpaceItemDto, StepDto, SurveyDto, SurveyRequestDto, SystemInfoDto, TextDto,
    TidyDto, TierRunDto, UserCustomizationDto, UserRuleDto, VolumeDto,
};
use crate::error::ErrorDto;

#[derive(Debug, Default)]
struct SessionState {
    classification: Option<ClassificationReport>,
    plan: Option<Plan>,
    approved: Option<ApprovedPlan>,
    /// Volume antes do primeiro tier executado.
    initial: Option<VolumeUsage>,
    /// Maiores arquivos do perfil na última varredura (viram candidatos do tier D).
    largest: Vec<LargeFile>,
    /// Grupos da última busca de duplicados (cópias viram candidatos do tier D).
    duplicates: Vec<DuplicateGroup>,
    /// Pastas vazias e atalhos quebrados da última busca (tier D, desmarcados).
    tidy: Vec<disk_cleanup_application::TidyItem>,
    runs: Vec<TierRun>,
}

/// Estado da sessão: classificação, plano, aprovação e execuções.
/// Remontar o plano descarta aprovação e execuções.
#[derive(Debug, Default)]
pub struct Session {
    state: Mutex<SessionState>,
}

impl Session {
    fn lock(&self) -> MutexGuard<'_, SessionState> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }
}

/// Adapta um callback para a porta de progresso da varredura.
pub struct CallbackProgress<F: Fn(u64, u64)> {
    callback: F,
}

impl<F: Fn(u64, u64)> CallbackProgress<F> {
    pub fn new(callback: F) -> Self {
        Self { callback }
    }
}

impl<F: Fn(u64, u64)> std::fmt::Debug for CallbackProgress<F> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("CallbackProgress")
    }
}

impl<F: Fn(u64, u64)> ScanProgress for CallbackProgress<F> {
    fn scanned(&self, files: u64, logical: ByteSize) {
        (self.callback)(files, logical.bytes());
    }
}

/// Adapta um callback para a porta de progresso da execução.
pub struct CallbackExecution<F: Fn(ExecutionEventDto)> {
    callback: F,
}

impl<F: Fn(ExecutionEventDto)> CallbackExecution<F> {
    pub fn new(callback: F) -> Self {
        Self { callback }
    }
}

impl<F: Fn(ExecutionEventDto)> std::fmt::Debug for CallbackExecution<F> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("CallbackExecution")
    }
}

impl<F: Fn(ExecutionEventDto)> ExecutionProgress for CallbackExecution<F> {
    fn item_started(&self, id: &str) {
        (self.callback)(ExecutionEventDto {
            kind: "started",
            id: id.to_string(),
            result: None,
        });
    }

    fn item_finished(&self, result: &ItemResult) {
        (self.callback)(ExecutionEventDto {
            kind: "finished",
            id: result.id.clone(),
            result: Some(ItemResultDto::from(result)),
        });
    }
}

fn parse_tier(value: &str) -> Result<Tier, ErrorDto> {
    value.parse::<Tier>().map_err(ErrorDto::from)
}

/// `os`: valor de `std::env::consts::OS` ("windows", "linux", "macos").
/// `catalog`: de onde vêm os perfis de projeto (catálogo ilegível = sem perfis).
pub fn system_info(
    env: &dyn Environment,
    os: &str,
    catalog: &dyn CatalogRepository,
) -> SystemInfoDto {
    let (volume_root, profile) = if os == "windows" {
        let drive = env.var("SystemDrive").unwrap_or_else(|| "C:".to_string());
        (format!(r"{drive}\"), env.var("USERPROFILE"))
    } else {
        ("/".to_string(), env.var("HOME"))
    };
    SystemInfoDto {
        os: os.to_string(),
        volume_root,
        profile,
        catalog: os.to_string(),
        project_profiles: catalog
            .load()
            .map(|c| {
                c.projects
                    .iter()
                    .map(|p| ProfileDto {
                        id: p.id.clone(),
                        label: TextDto::from(&p.label),
                    })
                    .collect()
            })
            .unwrap_or_default(),
    }
}

/// Espaço do volume, sem varrer: usado pelo monitoramento de pouco espaço.
pub fn volume_usage(volumes: &dyn VolumeInfo, volume_root: &str) -> Result<VolumeDto, ErrorDto> {
    Ok(VolumeDto::from(&volumes.usage(volume_root)?))
}

pub fn run_survey(
    walker: &dyn FileWalker,
    volumes: &dyn VolumeInfo,
    progress: &dyn ScanProgress,
    request: &SurveyRequestDto,
) -> Result<SurveyDto, ErrorDto> {
    run_survey_in(&Session::default(), walker, volumes, progress, request)
}

/// Como `run_survey`, guardando na sessão os arquivos grandes do perfil para a
/// classificação seguinte.
pub fn run_survey_in(
    session: &Session,
    walker: &dyn FileWalker,
    volumes: &dyn VolumeInfo,
    progress: &dyn ScanProgress,
    request: &SurveyRequestDto,
) -> Result<SurveyDto, ErrorDto> {
    let started = Instant::now();
    let report = SurveyService::new(walker, volumes, progress).run(&SurveyRequest {
        volume_root: request.volume_root.clone(),
        profile: request.profile.clone(),
        depth: request.depth,
    })?;
    let elapsed = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    // Só a varredura que inclui o perfil traz os arquivos grandes dele: varrer
    // outro volume depois não pode apagar os candidatos do perfil.
    if request.profile.is_some() {
        session.lock().largest = report.largest.clone();
    }
    Ok(SurveyDto::from_report(&report, elapsed))
}

/// `extra`: pastas protegidas nas Configurações (só somam às obrigatórias).
pub fn classify(
    session: &Session,
    catalog: &dyn CatalogRepository,
    env: &dyn Environment,
    inspector: &dyn PathInspector,
    baseline: ExclusionList,
    extra: &[String],
) -> Result<ClassificationDto, ErrorDto> {
    classify_projects(session, catalog, env, inspector, baseline, extra, None)
}

/// Busca de artefatos de projeto: o finder e as pastas das Configurações.
#[derive(Clone, Copy)]
pub struct ProjectSearch<'a> {
    pub finder: &'a dyn ProjectFinder,
    pub roots: &'a [String],
}

impl std::fmt::Debug for ProjectSearch<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ProjectSearch")
            .field("roots", &self.roots)
            .finish()
    }
}

/// Portas opcionais da classificação; ausente = aquela busca não acontece.
#[derive(Clone, Copy, Default)]
pub struct ClassifyPorts<'a> {
    pub projects: Option<ProjectSearch<'a>>,
    pub orphans: Option<&'a dyn OrphanFinder>,
    /// Sem sonda, nada é bloqueado por estar em uso.
    pub processes: Option<&'a dyn ProcessProbe>,
    /// Itens antigos só com a idade mínima das preferências.
    pub trash: Option<&'a dyn TrashBin>,
}

impl std::fmt::Debug for ClassifyPorts<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ClassifyPorts")
            .field("projects", &self.projects)
            .field("orphans", &self.orphans.is_some())
            .field("processes", &self.processes.is_some())
            .field("trash", &self.trash.is_some())
            .finish()
    }
}

/// Portas opcionais da execução.
#[derive(Clone, Copy, Default)]
pub struct ExecutePorts<'a> {
    /// Pula o item cujo programa abriu depois da classificação.
    pub processes: Option<&'a dyn ProcessProbe>,
    /// Sem Lixeira, "esvaziar a Lixeira" é pulado.
    pub trash: Option<&'a dyn TrashBin>,
}

impl std::fmt::Debug for ExecutePorts<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ExecutePorts")
            .field("processes", &self.processes.is_some())
            .field("trash", &self.trash.is_some())
            .finish()
    }
}

/// Portas opcionais da simulação (as mesmas que a execução usaria).
pub type SimulationPorts<'a> = ExecutePorts<'a>;

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Como `classify`, somando os artefatos de projeto (tier C) quando `projects` vem.
pub fn classify_projects(
    session: &Session,
    catalog: &dyn CatalogRepository,
    env: &dyn Environment,
    inspector: &dyn PathInspector,
    baseline: ExclusionList,
    extra: &[String],
    projects: Option<ProjectSearch<'_>>,
) -> Result<ClassificationDto, ErrorDto> {
    let none = UserCustomizationDto::default();
    classify_custom(
        session,
        catalog,
        env,
        inspector,
        baseline,
        extra,
        ClassifyPorts {
            projects,
            ..ClassifyPorts::default()
        },
        &none,
    )
}

/// Regra própria das Configurações como regra de catálogo: só tier A ou C,
/// sempre caminho; passa pelas mesmas exclusões e guardas.
fn user_rule(dto: &UserRuleDto) -> Result<CatalogRule, ErrorDto> {
    let path = dto.path.trim();
    if path.is_empty() {
        return Err(ErrorDto::new("user_rule_path"));
    }
    let tier = parse_tier(&dto.tier)?;
    let risk = match tier {
        Tier::A => disk_cleanup_domain::Risk::None,
        Tier::C => disk_cleanup_domain::Risk::Redownload,
        other => return Err(ErrorDto::new("user_rule_tier").with("tier", other)),
    };
    let label = if dto.label.trim().is_empty() {
        path
    } else {
        dto.label.trim()
    };
    Ok(CatalogRule {
        id: format!("user:{path}"),
        label: disk_cleanup_domain::LocalizedText::same(label),
        tier,
        risk,
        note: disk_cleanup_domain::LocalizedText::new("regra própria", "own rule"),
        target: RuleTarget::Path {
            path: path.to_string(),
        },
        watch_env: Vec::new(),
        processes: Vec::new(),
    })
}

/// Classificação com regras próprias, perfis desligados e as portas opcionais
/// (projetos, sobras, programas abertos e Lixeira).
#[allow(clippy::too_many_arguments)]
pub fn classify_custom(
    session: &Session,
    catalog: &dyn CatalogRepository,
    env: &dyn Environment,
    inspector: &dyn PathInspector,
    baseline: ExclusionList,
    extra: &[String],
    ports: ClassifyPorts<'_>,
    custom: &UserCustomizationDto,
) -> Result<ClassificationDto, ErrorDto> {
    let rules: Vec<CatalogRule> = custom
        .user_rules
        .iter()
        .map(user_rule)
        .collect::<Result<_, _>>()?;
    let (largest, duplicates, tidy) = {
        let state = session.lock();
        (
            state.largest.clone(),
            state.duplicates.clone(),
            state.tidy.clone(),
        )
    };
    let now = now_secs();
    let mut service = ClassifyService::new(catalog, env, inspector)
        .with_large_files(&largest, now)
        .with_user_rules(&rules, &custom.disabled_profiles)
        .with_duplicates(&duplicates)
        .with_tidy(&tidy);
    if let Some(search) = ports.projects {
        service = service.with_projects(search.finder, search.roots);
    }
    // Sobras de apps: opt-in nas Configurações (heurística com falsos positivos).
    if let (true, Some(finder)) = (custom.find_orphans, ports.orphans) {
        service = service.with_orphans(finder);
    }
    if let Some(probe) = ports.processes {
        service = service.with_processes(probe);
    }
    if let (Some(days), Some(bin)) = (custom.trash_min_age_days, ports.trash) {
        service = service.with_trash(bin, now, days);
    }
    let report = service.run(baseline, extra)?;
    let dto = ClassificationDto::from(&report);
    session.lock().classification = Some(report);
    Ok(dto)
}

/// Valida a pasta de uma regra própria antes de salvar: variável ausente,
/// exclusão (dentro ou contendo), pasta protegida ou alvo amplo demais.
pub fn check_rule(
    catalog: &dyn CatalogRepository,
    env: &dyn Environment,
    baseline: ExclusionList,
    extra: &[String],
    path: &str,
) -> Result<RuleCheckDto, ErrorDto> {
    let result =
        |code: &'static str, detail: Option<String>, reason: Option<TextDto>| RuleCheckDto {
            code,
            detail,
            reason,
        };
    let expanded = match expand_template(path.trim(), env) {
        Ok(p) if p.is_empty() => return Ok(result("empty", None, None)),
        Ok(p) => p,
        Err(var) => return Ok(result("unresolved_variable", Some(var), None)),
    };
    let catalog = catalog.load()?;
    let exclusions = effective_exclusions(&catalog, env, baseline, extra);
    if let Some(ex) = exclusions.conflicting(&expanded) {
        return Ok(result(
            "excluded",
            Some(ex.pattern.clone()),
            Some(TextDto::from(&ex.reason)),
        ));
    }
    Ok(match protected_paths_guard(env).check(&expanded) {
        Ok(()) => result("ok", Some(expanded), None),
        Err(disk_cleanup_domain::SafetyViolation::TooBroad { target }) => {
            result("too_broad", Some(target), None)
        }
        Err(disk_cleanup_domain::SafetyViolation::Protected { path }) => {
            result("protected", Some(path), None)
        }
    })
}

/// Duplicados só a partir de 1 MiB: abaixo disso o ganho não paga a leitura.
const DUPLICATE_MIN: ByteSize = ByteSize::from_bytes(1024 * 1024);

/// Busca duplicados nas pastas dadas (o perfil, na interface) e guarda os
/// grupos para a próxima classificação. Somente leitura.
pub fn find_duplicates(
    session: &Session,
    walker: &dyn FileWalker,
    hasher: &dyn ContentHasher,
    roots: &[String],
) -> Result<DuplicatesDto, ErrorDto> {
    let report = DuplicateService::new(walker, hasher).run(roots, DUPLICATE_MIN)?;
    let dto = DuplicatesDto::from(&report);
    session.lock().duplicates = report.groups;
    Ok(dto)
}

/// Guarda pastas vazias e atalhos quebrados para a próxima classificação.
/// `scratch`: pastas de rascunho (vazias e atalhos); `links`: só atalhos.
pub fn find_tidy(
    session: &Session,
    scratch: &dyn disk_cleanup_application::TidyFinder,
    links: &dyn disk_cleanup_application::TidyFinder,
    scratch_roots: &[String],
    link_roots: &[String],
) -> TidyDto {
    let mut items = scratch.find(scratch_roots);
    items.extend(links.find(link_roots));
    let empty = items
        .iter()
        .filter(|i| matches!(i.kind, disk_cleanup_application::TidyKind::EmptyFolder))
        .count();
    let dto = TidyDto {
        empty_folders: empty,
        broken_shortcuts: items.len() - empty,
    };
    session.lock().tidy = items;
    dto
}

pub fn build_plan(
    session: &Session,
    volume: &str,
    selected: &[String],
    codec: &dyn PlanCodec,
) -> Result<PlanDto, ErrorDto> {
    let mut state = session.lock();
    let report = state
        .classification
        .as_ref()
        .ok_or_else(|| ErrorDto::new("classification_required"))?;
    let ids: Vec<&str> = selected.iter().map(String::as_str).collect();
    let plan = Plan::from_selection(volume, &report.candidates, &ids, &report.exclusions)?;
    let json = export_plan(&plan, codec)?;
    let dto = PlanDto::new(&plan, json);
    state.plan = Some(plan);
    state.approved = None;
    state.initial = None;
    state.runs.clear();
    Ok(dto)
}

/// Aprovação explícita dos tiers e do destino de cada um (`trash` | `permanent`;
/// tier sem destino usa o padrão do domínio). O catálogo ainda não declara decisões.
pub fn approve_plan(
    session: &Session,
    tiers: &[String],
    disposals: &BTreeMap<String, String>,
    acknowledged: bool,
) -> Result<ApprovalDto, ErrorDto> {
    let mut state = session.lock();
    let plan = state
        .plan
        .as_ref()
        .ok_or_else(|| ErrorDto::new("plan_required"))?;
    let tiers: BTreeSet<Tier> = tiers
        .iter()
        .map(|t| parse_tier(t))
        .collect::<Result<_, _>>()?;
    let disposals: BTreeMap<Tier, Disposal> = disposals
        .iter()
        .map(|(t, d)| Ok((parse_tier(t)?, d.parse::<Disposal>()?)))
        .collect::<Result<_, ErrorDto>>()?;
    let approved = approve(plan, &[], &tiers, &disposals, acknowledged)?;
    let dto = ApprovalDto::from(&approved);
    state.approved = Some(approved);
    state.initial = None;
    state.runs.clear();
    Ok(dto)
}

/// Simula o plano montado, antes da aprovação, com o destino escolhido por tier
/// (`trash` | `permanent`; ausente = padrão). Não aprova, não muda a sessão e
/// não toca no disco.
pub fn simulate_plan(
    session: &Session,
    inspector: &dyn PathInspector,
    guard: &SafetyGuard,
    ports: SimulationPorts<'_>,
    disposals: &BTreeMap<String, String>,
) -> Result<Vec<SimulationDto>, ErrorDto> {
    let disposals: BTreeMap<Tier, Disposal> = disposals
        .iter()
        .map(|(t, d)| Ok((parse_tier(t)?, d.parse::<Disposal>()?)))
        .collect::<Result<_, ErrorDto>>()?;
    let state = session.lock();
    let plan = state
        .plan
        .as_ref()
        .ok_or_else(|| ErrorDto::new("plan_required"))?;
    let watched = state
        .classification
        .as_ref()
        .map(|c| c.watched_processes.clone())
        .unwrap_or_default();
    let mut simulation = disk_cleanup_application::Simulation::new(inspector, guard);
    if let Some(probe) = ports.processes {
        simulation = simulation.with_in_use(probe, &watched);
    }
    if let Some(bin) = ports.trash {
        simulation = simulation.with_trash(bin, now_secs());
    }
    Ok(simulation
        .run(plan, &disposals)
        .iter()
        .map(SimulationDto::from)
        .collect())
}

pub fn preview_tier(
    session: &Session,
    runner: &dyn ActionRunner,
    volumes: &dyn VolumeInfo,
    guard: &SafetyGuard,
    tier: &str,
) -> Result<Vec<StepDto>, ErrorDto> {
    let tier = parse_tier(tier)?;
    let state = session.lock();
    let approved = state
        .approved
        .as_ref()
        .ok_or_else(|| ErrorDto::new("not_approved"))?;
    let silent = CallbackExecution::new(|_| {});
    let steps = ExecuteService::new(runner, volumes, guard, &silent).preview(approved, tier)?;
    Ok(steps.iter().map(StepDto::from).collect())
}

/// Executa um tier aprovado, uma única vez por aprovação.
pub fn execute_tier(
    session: &Session,
    runner: &dyn ActionRunner,
    volumes: &dyn VolumeInfo,
    guard: &SafetyGuard,
    progress: &dyn ExecutionProgress,
    tier: &str,
) -> Result<TierRunDto, ErrorDto> {
    execute_tier_with(
        session,
        runner,
        volumes,
        guard,
        progress,
        ExecutePorts::default(),
        tier,
    )
}

/// Como `execute_tier`, com as portas opcionais: `processes` pula o item cujo
/// programa abriu depois da classificação; `trash` permite esvaziar a Lixeira.
pub fn execute_tier_with(
    session: &Session,
    runner: &dyn ActionRunner,
    volumes: &dyn VolumeInfo,
    guard: &SafetyGuard,
    progress: &dyn ExecutionProgress,
    ports: ExecutePorts<'_>,
    tier: &str,
) -> Result<TierRunDto, ErrorDto> {
    let tier = parse_tier(tier)?;
    let mut state = session.lock();
    let approved = state
        .approved
        .as_ref()
        .ok_or_else(|| ErrorDto::new("not_approved"))?;
    if state.runs.iter().any(|r| r.tier == tier) {
        return Err(ErrorDto::new("tier_already_run").with("tier", tier));
    }
    let initial = match state.initial {
        Some(usage) => usage,
        None => volumes.usage(approved.plan().volume())?,
    };
    let watched = state
        .classification
        .as_ref()
        .map(|c| c.watched_processes.clone())
        .unwrap_or_default();
    let mut service = ExecuteService::new(runner, volumes, guard, progress);
    if let Some(probe) = ports.processes {
        service = service.with_in_use(probe, &watched);
    }
    if let Some(bin) = ports.trash {
        service = service.with_trash(bin, now_secs());
    }
    let run = service.execute(approved, tier)?;
    let dto = TierRunDto::from(&run);
    state.initial = Some(initial);
    state.runs.push(run);
    Ok(dto)
}

pub fn report(session: &Session, volumes: &dyn VolumeInfo) -> Result<ReportDto, ErrorDto> {
    let state = session.lock();
    let (Some(initial), Some(approved)) = (state.initial, state.approved.as_ref()) else {
        return Err(ErrorDto::new("no_execution"));
    };
    let last = volumes.usage(approved.plan().volume())?;
    let report = CleanupReport::new(initial, state.runs.clone(), last);
    Ok(ReportDto::new(&report, state.classification.as_ref()))
}

/// Devolve ao lugar o que as execuções desta aprovação mandaram para a
/// Lixeira. A interface só manda `id`s: o caminho vem do plano aprovado, e
/// `id` que não foi para a Lixeira aqui volta como `unknown`.
pub fn restore_from_trash(
    session: &Session,
    bin: &dyn TrashBin,
    ids: &[String],
) -> Result<Vec<RestoreDto>, ErrorDto> {
    let state = session.lock();
    let Some(approved) = state.approved.as_ref().filter(|_| !state.runs.is_empty()) else {
        return Err(ErrorDto::new("no_execution"));
    };
    let path_of = |id: &str| -> Option<String> {
        let trashed = state
            .runs
            .iter()
            .flat_map(|r| &r.items)
            .any(|i| i.id == id && i.trashed > ByteSize::ZERO);
        if !trashed {
            return None;
        }
        approved
            .plan()
            .tiers()
            .into_iter()
            .flat_map(|t| approved.plan().items(t))
            .find(|item| item.id == id)
            .and_then(|item| match &item.action {
                disk_cleanup_domain::Action::RemovePath { path } => Some(path.clone()),
                _ => None,
            })
    };
    let known: Vec<(String, String)> = ids
        .iter()
        .filter_map(|id| path_of(id).map(|p| (id.clone(), p)))
        .collect();
    let paths: Vec<String> = known.iter().map(|(_, p)| p.clone()).collect();
    let restored = disk_cleanup_application::restore_from_trash(bin, &paths)?;
    Ok(ids
        .iter()
        .map(|id| {
            let status = known
                .iter()
                .position(|(k, _)| k == id)
                .map(|i| restored[i].1.clone());
            let (status, detail) = match status {
                None => ("unknown", None),
                Some(RestoreStatus::Restored) => ("restored", None),
                Some(RestoreStatus::NotInTrash) => ("not_in_trash", None),
                Some(RestoreStatus::Occupied) => ("occupied", None),
                Some(RestoreStatus::Failed(m)) => ("failed", Some(m)),
            };
            RestoreDto {
                id: id.clone(),
                status,
                detail,
            }
        })
        .collect())
}

/// Argumentos fixos do PowerShell elevado: só cria o ponto, sem perfil e parando
/// no primeiro erro. Se outro ponto foi criado nas últimas 24 h, o Windows o mantém
/// e não cria outro (sai sem erro).
pub const RESTORE_POINT_ARGS: &str = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"Checkpoint-Computer -Description 'Disk Cleanup' -RestorePointType MODIFY_SETTINGS -ErrorAction Stop\"";

/// Como terminou o processo elevado.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ElevatedOutcome {
    Exited(u32),
    /// O usuário recusou o UAC.
    Cancelled,
    /// Não deu para iniciar (mensagem/código do sistema).
    Failed(String),
    Unsupported,
}

pub fn restore_point_result(outcome: ElevatedOutcome) -> RestorePointDto {
    let (status, detail) = match outcome {
        ElevatedOutcome::Exited(0) => ("created", None),
        ElevatedOutcome::Exited(code) => ("failed", Some(code.to_string())),
        ElevatedOutcome::Cancelled => ("cancelled", None),
        ElevatedOutcome::Failed(m) => ("failed", Some(m)),
        ElevatedOutcome::Unsupported => ("unsupported", None),
    };
    RestorePointDto { status, detail }
}

/// Volumes montados para escolher o que varrer.
pub fn list_volumes(
    volumes: Vec<disk_cleanup_application::MountedVolume>,
) -> Vec<MountedVolumeDto> {
    volumes.iter().map(MountedVolumeDto::from).collect()
}

/// Espaço que o app não limpa (arquivos do sistema e discos virtuais). Só lê tamanhos.
pub fn system_space(space: &dyn disk_cleanup_application::SystemSpace) -> Vec<SpaceItemDto> {
    space.items().iter().map(SpaceItemDto::from).collect()
}

/// Pastas que nunca podem ser o alvo de uma remoção.
pub fn safety_guard(env: &dyn Environment) -> SafetyGuard {
    disk_cleanup_application::protected_paths_guard(env)
}
