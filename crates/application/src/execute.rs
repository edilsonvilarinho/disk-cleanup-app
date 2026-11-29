use std::collections::BTreeMap;
use std::fmt;

use disk_cleanup_domain::{
    first_running, Action, ApprovedPlan, ByteSize, Disposal, FailCause, ItemResult, ItemStatus,
    LocalizedText, PlanItem, SafetyGuard, SkipCause, Tier, TierRun,
};

use crate::{
    ActionRunner, AppError, Environment, ExecutionProgress, PortError, ProcessProbe, TrashBin,
    VolumeInfo,
};

/// Guarda com as pastas que nunca podem ser alvo de remoção (perfil, AppData,
/// ProgramData, Program Files, SystemRoot, TEMP...), lidas do ambiente.
/// Usada pelo desktop e pela CLI: a lista mora num lugar só.
pub fn protected_paths_guard(env: &dyn Environment) -> SafetyGuard {
    const PROTECTED_VARS: [&str; 11] = [
        "USERPROFILE",
        "HOME",
        "LOCALAPPDATA",
        "APPDATA",
        "ProgramData",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "SystemRoot",
        "TEMP",
        "TMP",
        "TMPDIR",
    ];
    SafetyGuard::new(PROTECTED_VARS.iter().filter_map(|v| env.var(v)).collect())
}

/// Sonda de processos e, por `id` de item, os executáveis que o usam.
type InUseCheck<'a> = (&'a dyn ProcessProbe, &'a BTreeMap<String, Vec<String>>);

/// O que um item vai fazer (dry-run): nenhuma ação é executada.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlannedStep {
    pub id: String,
    pub label: LocalizedText,
    pub tier: Tier,
    pub kind: &'static str,
    pub target: String,
    pub estimated: ByteSize,
    /// Destino do caminho; `None` para comando e desinstalação.
    pub disposal: Option<Disposal>,
}

/// Executa um tier de um plano **aprovado**, medindo o espaço livre a cada
/// item. Falha de um item vira status dele e nunca aborta o tier.
pub struct ExecuteService<'a> {
    runner: &'a dyn ActionRunner,
    volumes: &'a dyn VolumeInfo,
    guard: &'a SafetyGuard,
    progress: &'a dyn ExecutionProgress,
    in_use: Option<InUseCheck<'a>>,
    trash: Option<(&'a dyn TrashBin, u64)>,
}

impl<'a> ExecuteService<'a> {
    pub fn new(
        runner: &'a dyn ActionRunner,
        volumes: &'a dyn VolumeInfo,
        guard: &'a SafetyGuard,
        progress: &'a dyn ExecutionProgress,
    ) -> Self {
        Self {
            runner,
            volumes,
            guard,
            progress,
            in_use: None,
            trash: None,
        }
    }

    /// Lixeira para `EmptyTrash`; sem ela, o item é pulado. `now_secs`: agora.
    pub fn with_trash(mut self, bin: &'a dyn TrashBin, now_secs: u64) -> Self {
        self.trash = Some((bin, now_secs));
        self
    }

    /// Antes de cada item, pula o que tem programa vigiado aberto agora
    /// (`watched`: `id` do item → executáveis, da classificação).
    pub fn with_in_use(
        mut self,
        probe: &'a dyn ProcessProbe,
        watched: &'a BTreeMap<String, Vec<String>>,
    ) -> Self {
        self.in_use = Some((probe, watched));
        self
    }

    fn running_process(&self, id: &str) -> Option<String> {
        let (probe, watched) = self.in_use?;
        let names = watched.get(id)?;
        first_running(names, &probe.running())
    }

    pub fn preview(
        &self,
        approved: &ApprovedPlan,
        tier: Tier,
    ) -> Result<Vec<PlannedStep>, AppError> {
        let disposal = approved.disposal(tier);
        Ok(Self::items(approved, tier)?
            .iter()
            .map(|item| PlannedStep {
                id: item.id.clone(),
                label: item.label.clone(),
                tier,
                kind: item.action.kind(),
                target: target_of(&item.action),
                estimated: item.estimated,
                disposal: matches!(item.action, Action::RemovePath { .. }).then_some(disposal),
            })
            .collect())
    }

    pub fn execute(&self, approved: &ApprovedPlan, tier: Tier) -> Result<TierRun, AppError> {
        let items = Self::items(approved, tier)?;
        let disposal = approved.disposal(tier);
        let volume = approved.plan().volume();
        let free_before = self.volumes.usage(volume)?.free();
        let mut current = free_before;
        let mut results = Vec::with_capacity(items.len());
        for item in items {
            self.progress.item_started(&item.id);
            let (status, trashed) = match self.running_process(&item.id) {
                Some(process) => (
                    ItemStatus::Skipped {
                        cause: SkipCause::InUse { process },
                    },
                    ByteSize::ZERO,
                ),
                None => self.run(&item.action, disposal),
            };
            let after = self
                .volumes
                .usage(volume)
                .map(|u| u.free())
                .unwrap_or(current);
            let result = ItemResult {
                id: item.id.clone(),
                label: item.label.clone(),
                tier,
                estimated: item.estimated,
                free_before: current,
                free_after: after,
                status,
                trashed,
            };
            self.progress.item_finished(&result);
            current = after;
            results.push(result);
        }
        Ok(TierRun {
            tier,
            free_before,
            free_after: current,
            items: results,
        })
    }

    fn items(approved: &ApprovedPlan, tier: Tier) -> Result<&[PlanItem], AppError> {
        let items = approved.plan().items(tier);
        if items.is_empty() {
            return Err(AppError::TierNotApproved(tier));
        }
        Ok(items)
    }

    /// Status do item e bytes movidos para a Lixeira.
    fn run(&self, action: &Action, disposal: Disposal) -> (ItemStatus, ByteSize) {
        match action {
            Action::RemovePath { path } => self.remove(path, disposal),
            Action::Command { command } => (self.command(command), ByteSize::ZERO),
            Action::Uninstall { .. } => (
                ItemStatus::Skipped {
                    cause: SkipCause::UninstallUnsupported,
                },
                ByteSize::ZERO,
            ),
            Action::EmptyTrash { min_age_days } => {
                (self.empty_trash(*min_age_days), ByteSize::ZERO)
            }
        }
    }

    /// Relista na hora: só sai o que continua velho o bastante agora.
    fn empty_trash(&self, min_age_days: u32) -> ItemStatus {
        let Some((bin, now)) = self.trash else {
            return ItemStatus::Skipped {
                cause: SkipCause::TrashUnsupported,
            };
        };
        let purged = bin.list().and_then(|entries| {
            let ids: Vec<String> = crate::old_entries(&entries, now, min_age_days)
                .iter()
                .map(|e| e.id.clone())
                .collect();
            bin.purge(&ids)
        });
        match purged {
            Ok(()) => ItemStatus::Done,
            Err(PortError::Unsupported(_)) => ItemStatus::Skipped {
                cause: SkipCause::TrashUnsupported,
            },
            Err(e) => ItemStatus::Failed {
                cause: FailCause::Io(port_message(e)),
            },
        }
    }

    fn remove(&self, path: &str, disposal: Disposal) -> (ItemStatus, ByteSize) {
        // A guarda vale para os dois destinos: Lixeira também tira do lugar.
        if let Err(violation) = self.guard.check(path) {
            let status = ItemStatus::Skipped {
                cause: SkipCause::Unsafe(violation),
            };
            return (status, ByteSize::ZERO);
        }
        let outcome = match disposal {
            Disposal::Permanent => self.runner.remove_path(path),
            Disposal::Trash => self.runner.trash_path(path),
        };
        let trashed = match (&outcome, disposal) {
            (Ok(o), Disposal::Trash) => o.removed,
            _ => ByteSize::ZERO,
        };
        let status = match outcome {
            Ok(outcome) if outcome.remaining == ByteSize::ZERO && outcome.errors.is_empty() => {
                ItemStatus::Done
            }
            Ok(outcome) => ItemStatus::Partial {
                remaining: outcome.remaining,
                detail: outcome.errors.into_iter().next(),
            },
            Err(PortError::NotFound(_)) => ItemStatus::Skipped {
                cause: SkipCause::Missing,
            },
            Err(e) => ItemStatus::Failed {
                cause: FailCause::Io(port_message(e)),
            },
        };
        (status, trashed)
    }

    fn command(&self, command: &str) -> ItemStatus {
        match self.runner.run_command(command) {
            Ok(outcome) if outcome.success => ItemStatus::Done,
            Ok(outcome) => {
                let last = outcome
                    .output
                    .lines()
                    .rev()
                    .find(|l| !l.trim().is_empty())
                    .unwrap_or("");
                ItemStatus::Failed {
                    cause: FailCause::Exit {
                        code: outcome.code,
                        last_line: last.trim().to_string(),
                    },
                }
            }
            Err(e) => ItemStatus::Failed {
                cause: FailCause::Io(port_message(e)),
            },
        }
    }
}

/// Mensagem crua do sistema, sem o prefixo em português do `Display`.
fn port_message(error: PortError) -> String {
    match error {
        PortError::Io(m)
        | PortError::NotFound(m)
        | PortError::InvalidData(m)
        | PortError::Unsupported(m) => m,
    }
}

fn target_of(action: &Action) -> String {
    match action {
        Action::RemovePath { path } => path.clone(),
        Action::Command { command } => command.clone(),
        Action::Uninstall { display_name, .. } => display_name.clone(),
        Action::EmptyTrash { min_age_days } => format!("{min_age_days}"),
    }
}

impl fmt::Debug for ExecuteService<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("ExecuteService")
    }
}
