use std::collections::BTreeMap;

use disk_cleanup_application::{
    PortError, ProcessProbe, SimOutcome, Simulation, TrashBin, TrashEntry,
};
use disk_cleanup_domain::{
    Action, Availability, ByteSize, Candidate, Disposal, ExclusionList, LocalizedText, Plan, Risk,
    SafetyGuard, SafetyViolation, SkipCause, Tier,
};

mod support;
use support::FakeInspector;

fn candidate(id: &str, tier: Tier, action: Action) -> Candidate {
    Candidate {
        id: id.into(),
        label: LocalizedText::same(id),
        tier,
        action,
        size: ByteSize::from_bytes(100),
        risk: Risk::None,
        note: LocalizedText::default(),
        availability: Availability::Selectable,
    }
}

fn rm(p: &str) -> Action {
    Action::RemovePath { path: p.into() }
}

fn plan() -> Plan {
    let candidates = vec![
        candidate("npm", Tier::A, rm(r"C:\Users\u\AppData\Local\npm-cache")),
        candidate(
            "chrome",
            Tier::A,
            rm(r"C:\Users\u\AppData\Local\Chrome\Cache"),
        ),
        candidate(
            "pip",
            Tier::A,
            Action::Command {
                command: "pip cache purge".into(),
            },
        ),
        candidate("sumiu", Tier::C, rm(r"C:\Users\u\sumiu")),
        candidate("amplo", Tier::C, rm(r"C:\Users")),
        candidate("gradle", Tier::C, rm(r"C:\Users\u\.gradle\caches")),
        candidate("lixeira", Tier::C, Action::EmptyTrash { min_age_days: 30 }),
        candidate(
            "app",
            Tier::B,
            Action::Uninstall {
                display_name: "App".into(),
                also_remove: vec![],
            },
        ),
    ];
    let ids: Vec<&str> = candidates.iter().map(|c| c.id.as_str()).collect();
    Plan::from_selection("C:", &candidates, &ids, &ExclusionList::default()).unwrap()
}

struct Running;
impl ProcessProbe for Running {
    fn running(&self) -> Vec<String> {
        vec!["chrome.exe".into()]
    }
}

struct Bin;
impl TrashBin for Bin {
    fn list(&self) -> Result<Vec<TrashEntry>, PortError> {
        Ok(vec![TrashEntry {
            id: "r1".into(),
            original_path: r"C:\x".into(),
            deleted_at: Some(0),
            size: ByteSize::from_bytes(7_000),
        }])
    }
    fn purge(&self, _: &[String]) -> Result<(), PortError> {
        panic!("simular nunca apaga")
    }
    fn restore(&self, _: &str) -> Result<(), PortError> {
        panic!("simular nunca restaura")
    }
}

#[test]
fn simula_cada_item_com_as_guardas_da_execucao_sem_tocar_em_nada() {
    let inspector = FakeInspector::with(&[
        (r"C:\Users\u\AppData\Local\npm-cache", 650),
        (r"C:\Users\u\AppData\Local\Chrome\Cache", 90),
        (r"C:\Users", 1),
        (r"C:\Users\u\.gradle\caches", 980),
    ]);
    let guard = SafetyGuard::new(vec![]);
    let watched = BTreeMap::from([("chrome".to_string(), vec!["chrome.exe".to_string()])]);
    let disposals = BTreeMap::from([(Tier::C, Disposal::Trash)]);
    let steps = Simulation::new(&inspector, &guard)
        .with_in_use(&Running, &watched)
        .with_trash(&Bin, 90 * 86_400)
        .run(&plan(), &disposals);

    let by_id: BTreeMap<&str, &SimOutcome> =
        steps.iter().map(|s| (s.id.as_str(), &s.outcome)).collect();
    assert_eq!(
        by_id["npm"],
        &SimOutcome::Remove {
            now: ByteSize::from_bytes(650)
        }
    );
    assert_eq!(
        by_id["chrome"],
        &SimOutcome::Skip(SkipCause::InUse {
            process: "chrome.exe".into()
        })
    );
    assert_eq!(by_id["pip"], &SimOutcome::RunCommand);
    assert_eq!(by_id["sumiu"], &SimOutcome::Skip(SkipCause::Missing));
    assert!(matches!(
        by_id["amplo"],
        SimOutcome::Skip(SkipCause::Unsafe(SafetyViolation::TooBroad { .. }))
    ));
    assert_eq!(
        by_id["gradle"],
        &SimOutcome::Trash {
            now: ByteSize::from_bytes(980)
        }
    );
    assert_eq!(
        by_id["lixeira"],
        &SimOutcome::EmptyTrash {
            now: ByteSize::from_bytes(7_000)
        }
    );
    assert_eq!(
        by_id["app"],
        &SimOutcome::Skip(SkipCause::UninstallUnsupported)
    );
    // Na ordem de execução: A, B, C.
    let tiers: Vec<Tier> = steps.iter().map(|s| s.tier).collect();
    assert!(tiers.windows(2).all(|w| w[0] <= w[1]));
}

#[test]
fn sem_lixeira_e_sem_sonda_a_simulacao_diz_o_que_aconteceria() {
    let inspector = FakeInspector::with(&[(r"C:\Users\u\AppData\Local\Chrome\Cache", 90)]);
    let guard = SafetyGuard::new(vec![]);
    let steps = Simulation::new(&inspector, &guard).run(&plan(), &BTreeMap::new());
    let find = |id: &str| &steps.iter().find(|s| s.id == id).unwrap().outcome;
    assert_eq!(
        find("chrome"),
        &SimOutcome::Remove {
            now: ByteSize::from_bytes(90)
        }
    );
    assert_eq!(
        find("lixeira"),
        &SimOutcome::Skip(SkipCause::TrashUnsupported)
    );
    // Tier C sem destino informado usa o padrão do domínio (Lixeira).
    assert_eq!(find("gradle"), &SimOutcome::Skip(SkipCause::Missing));
}

#[test]
fn caminho_que_nao_se_mede_agora_e_simulado_pelo_estimado() {
    let mut inspector = FakeInspector::with(&[]);
    inspector.sizes.insert(
        r"c:\users\u\appdata\local\npm-cache".into(),
        Err(PortError::Io("negado".into())),
    );
    let guard = SafetyGuard::new(vec![]);
    let steps = Simulation::new(&inspector, &guard).run(&plan(), &BTreeMap::new());
    assert_eq!(
        steps[0].outcome,
        SimOutcome::Remove {
            now: ByteSize::from_bytes(100)
        }
    );
}
