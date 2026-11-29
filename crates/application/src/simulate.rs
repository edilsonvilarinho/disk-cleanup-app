//! Simulação de um plano antes da aprovação: roda as mesmas guardas da
//! execução (segurança, programa aberto, caminho que sumiu, Lixeira) e mede o
//! tamanho agora. Nada é removido, movido nem executado.

use std::collections::BTreeMap;
use std::fmt;

use disk_cleanup_domain::{
    first_running, Action, ByteSize, Disposal, Plan, SafetyGuard, SkipCause, Tier,
};

use crate::{old_entries, PathInspector, ProcessProbe, TrashBin};

/// O que a execução faria com o item agora.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SimOutcome {
    /// Removeria de vez; `now`: tamanho medido agora.
    Remove { now: ByteSize },
    /// Moveria para a Lixeira.
    Trash { now: ByteSize },
    /// Rodaria o comando (o efeito só se mede executando).
    RunCommand,
    /// Apagaria de vez os itens antigos da Lixeira.
    EmptyTrash { now: ByteSize },
    /// Pularia, pelo mesmo motivo que a execução daria.
    Skip(SkipCause),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SimulatedStep {
    pub id: String,
    pub tier: Tier,
    pub estimated: ByteSize,
    pub outcome: SimOutcome,
}

/// Sonda de processos e, por `id` de item, os executáveis que o usam.
type InUseCheck<'a> = (&'a dyn ProcessProbe, &'a BTreeMap<String, Vec<String>>);

/// Monta a simulação com as portas que a execução também usaria.
pub struct Simulation<'a> {
    inspector: &'a dyn PathInspector,
    guard: &'a SafetyGuard,
    in_use: Option<InUseCheck<'a>>,
    trash: Option<(&'a dyn TrashBin, u64)>,
}

impl<'a> Simulation<'a> {
    pub fn new(inspector: &'a dyn PathInspector, guard: &'a SafetyGuard) -> Self {
        Self {
            inspector,
            guard,
            in_use: None,
            trash: None,
        }
    }

    pub fn with_in_use(
        mut self,
        probe: &'a dyn ProcessProbe,
        watched: &'a BTreeMap<String, Vec<String>>,
    ) -> Self {
        self.in_use = Some((probe, watched));
        self
    }

    pub fn with_trash(mut self, bin: &'a dyn TrashBin, now_secs: u64) -> Self {
        self.trash = Some((bin, now_secs));
        self
    }

    /// Todos os itens do plano, na ordem de execução (tier a tier).
    /// `disposals`: destino escolhido por tier; ausente = padrão do domínio.
    pub fn run(&self, plan: &Plan, disposals: &BTreeMap<Tier, Disposal>) -> Vec<SimulatedStep> {
        let running = self.in_use.map(|(p, _)| p.running()).unwrap_or_default();
        plan.tiers()
            .into_iter()
            .flat_map(|tier| {
                let disposal = disposals
                    .get(&tier)
                    .copied()
                    .unwrap_or_else(|| Disposal::default_for(tier));
                let running = &running;
                plan.items(tier).iter().map(move |item| {
                    let in_use = self
                        .in_use
                        .and_then(|(_, watched)| watched.get(&item.id))
                        .and_then(|names| first_running(names, running));
                    let outcome = match in_use {
                        Some(process) => SimOutcome::Skip(SkipCause::InUse { process }),
                        None => self.outcome(&item.action, disposal, item.estimated),
                    };
                    SimulatedStep {
                        id: item.id.clone(),
                        tier,
                        estimated: item.estimated,
                        outcome,
                    }
                })
            })
            .collect()
    }

    fn outcome(&self, action: &Action, disposal: Disposal, estimated: ByteSize) -> SimOutcome {
        match action {
            Action::RemovePath { path } => {
                if let Err(violation) = self.guard.check(path) {
                    return SimOutcome::Skip(SkipCause::Unsafe(violation));
                }
                if !self.inspector.exists(path) {
                    return SimOutcome::Skip(SkipCause::Missing);
                }
                // Sem medida agora (permissão, arquivo em uso): fica o estimado.
                let now = self.inspector.size_of(path).unwrap_or(estimated);
                match disposal {
                    Disposal::Permanent => SimOutcome::Remove { now },
                    Disposal::Trash => SimOutcome::Trash { now },
                }
            }
            Action::Command { .. } => SimOutcome::RunCommand,
            Action::Uninstall { .. } => SimOutcome::Skip(SkipCause::UninstallUnsupported),
            Action::EmptyTrash { min_age_days } => {
                let listed = self.trash.and_then(|(bin, now)| {
                    bin.list().ok().map(|entries| {
                        old_entries(&entries, now, *min_age_days)
                            .iter()
                            .map(|e| e.size)
                            .sum::<ByteSize>()
                    })
                });
                match listed {
                    Some(now) => SimOutcome::EmptyTrash { now },
                    None => SimOutcome::Skip(SkipCause::TrashUnsupported),
                }
            }
        }
    }
}

impl fmt::Debug for Simulation<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Simulation")
    }
}
