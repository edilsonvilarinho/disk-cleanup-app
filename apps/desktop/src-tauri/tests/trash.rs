use std::cell::RefCell;
use std::collections::BTreeMap;

use disk_cleanup_application::{
    ActionRunner, Catalog, CatalogRepository, CatalogRule, CommandOutcome, PathInspector,
    PortError, RemovalOutcome, RuleTarget, TrashBin, TrashEntry, VolumeInfo,
};
use disk_cleanup_desktop_lib::{
    approve_plan, build_plan, classify_custom, execute_tier_with, restore_from_trash,
    CallbackExecution, ClassifyPorts, ExecutePorts, Session, UserCustomizationDto,
};
use disk_cleanup_domain::{
    ByteSize, ExclusionList, LocalizedText, Risk, SafetyGuard, Tier, VolumeUsage,
};
use disk_cleanup_infrastructure::{SkillPlanJsonCodec, SnapshotEnvironment};

const DAY: u64 = 86_400;

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
}

/// Lixeira em memória; `trash_path` do runner abaixo coloca itens nela.
#[derive(Default)]
struct Bin {
    entries: RefCell<Vec<TrashEntry>>,
    purged: RefCell<Vec<String>>,
}

impl TrashBin for Bin {
    fn list(&self) -> Result<Vec<TrashEntry>, PortError> {
        Ok(self.entries.borrow().clone())
    }
    fn purge(&self, ids: &[String]) -> Result<(), PortError> {
        self.entries.borrow_mut().retain(|e| !ids.contains(&e.id));
        self.purged.borrow_mut().extend(ids.iter().cloned());
        Ok(())
    }
    fn restore(&self, id: &str) -> Result<(), PortError> {
        if id.ends_with("ocupado") {
            return Err(PortError::InvalidData(id.into()));
        }
        self.entries.borrow_mut().retain(|e| e.id != id);
        Ok(())
    }
}

struct Runner<'a>(&'a Bin);
impl ActionRunner for Runner<'_> {
    fn remove_path(&self, p: &str) -> Result<RemovalOutcome, PortError> {
        Err(PortError::Io(p.into()))
    }
    fn trash_path(&self, path: &str) -> Result<RemovalOutcome, PortError> {
        self.0.entries.borrow_mut().push(TrashEntry {
            id: format!("bin:{path}"),
            original_path: path.into(),
            deleted_at: Some(now()),
            size: ByteSize::from_bytes(400),
        });
        Ok(RemovalOutcome {
            removed: ByteSize::from_bytes(400),
            remaining: ByteSize::ZERO,
            errors: vec![],
        })
    }
    fn run_command(&self, c: &str) -> Result<CommandOutcome, PortError> {
        Err(PortError::Io(c.into()))
    }
}

struct Volume;
impl VolumeInfo for Volume {
    fn usage(&self, _: &str) -> Result<VolumeUsage, PortError> {
        Ok(VolumeUsage::new(ByteSize::from_bytes(10_000), ByteSize::from_bytes(1_000)).unwrap())
    }
}

struct Inspector;
impl PathInspector for Inspector {
    fn exists(&self, _: &str) -> bool {
        true
    }
    fn size_of(&self, _: &str) -> Result<ByteSize, PortError> {
        Ok(ByteSize::from_bytes(400))
    }
}

struct Catalogue;
impl CatalogRepository for Catalogue {
    fn load(&self) -> Result<Catalog, PortError> {
        let rule = |id: &str, path: &str| CatalogRule {
            id: id.into(),
            label: LocalizedText::same(id),
            tier: Tier::C,
            risk: Risk::Redownload,
            note: LocalizedText::default(),
            target: RuleTarget::Path { path: path.into() },
            watch_env: vec![],
            processes: vec![],
        };
        Ok(Catalog {
            rules: vec![
                rule("gradle", r"C:\Users\u\.gradle\caches"),
                rule("ocupado", r"C:\Users\u\ocupado"),
            ],
            ..Catalog::default()
        })
    }
}

fn custom(days: Option<u32>) -> UserCustomizationDto {
    UserCustomizationDto {
        trash_min_age_days: days,
        ..UserCustomizationDto::default()
    }
}

fn classify(
    session: &Session,
    bin: &Bin,
    days: Option<u32>,
) -> disk_cleanup_desktop_lib::ClassificationDto {
    classify_custom(
        session,
        &Catalogue,
        &SnapshotEnvironment::from_pairs(vec![]),
        &Inspector,
        ExclusionList::default(),
        &[],
        ClassifyPorts {
            trash: Some(bin),
            ..ClassifyPorts::default()
        },
        &custom(days),
    )
    .unwrap()
}

fn old_bin() -> Bin {
    let bin = Bin::default();
    bin.entries.borrow_mut().push(TrashEntry {
        id: "velho".into(),
        original_path: r"C:\Users\u\x.iso".into(),
        deleted_at: Some(now() - 90 * DAY),
        size: ByteSize::from_bytes(7_000),
    });
    bin
}

#[test]
fn lixeira_so_entra_na_classificacao_quando_a_idade_vem_das_preferencias() {
    let bin = old_bin();
    let off = classify(&Session::default(), &bin, None);
    assert!(off.candidates.iter().all(|c| c.kind != "trash"));

    let on = classify(&Session::default(), &bin, Some(30));
    let c = on.candidates.iter().find(|c| c.kind == "trash").unwrap();
    assert_eq!(
        (c.id.as_str(), c.tier.as_str(), c.size_bytes),
        ("trash-old", "C", 7_000)
    );
    assert_eq!((c.target.as_str(), c.origin), ("30", "trash"));
}

#[test]
fn esvaziar_a_lixeira_aprovado_apaga_os_itens_antigos() {
    let (session, bin) = (Session::default(), old_bin());
    classify(&session, &bin, Some(30));
    build_plan(&session, "C:", &["trash-old".into()], &SkillPlanJsonCodec).unwrap();
    approve_plan(&session, &["C".into()], &BTreeMap::new(), true).unwrap();
    let run = execute_tier_with(
        &session,
        &Runner(&bin),
        &Volume,
        &SafetyGuard::default(),
        &CallbackExecution::new(|_| {}),
        ExecutePorts {
            trash: Some(&bin),
            ..ExecutePorts::default()
        },
        "C",
    )
    .unwrap();
    assert_eq!(run.items[0].status, "ok");
    assert_eq!(*bin.purged.borrow(), ["velho"]);
}

#[test]
fn restaura_so_o_que_esta_execucao_mandou_para_a_lixeira() {
    let (session, bin) = (Session::default(), Bin::default());
    assert_eq!(
        restore_from_trash(&session, &bin, &["gradle".into()])
            .unwrap_err()
            .code,
        "no_execution"
    );
    classify(&session, &bin, None);
    build_plan(
        &session,
        "C:",
        &["gradle".into(), "ocupado".into()],
        &SkillPlanJsonCodec,
    )
    .unwrap();
    let to_trash = BTreeMap::from([("C".to_string(), "trash".to_string())]);
    approve_plan(&session, &["C".into()], &to_trash, true).unwrap();
    execute_tier_with(
        &session,
        &Runner(&bin),
        &Volume,
        &SafetyGuard::default(),
        &CallbackExecution::new(|_| {}),
        ExecutePorts::default(),
        "C",
    )
    .unwrap();
    assert_eq!(bin.entries.borrow().len(), 2);

    let result = restore_from_trash(
        &session,
        &bin,
        &["gradle".into(), "ocupado".into(), "desconhecido".into()],
    )
    .unwrap();
    let status: Vec<(&str, &str)> = result.iter().map(|r| (r.id.as_str(), r.status)).collect();
    assert_eq!(
        status,
        [
            ("gradle", "restored"),
            ("ocupado", "occupied"),
            ("desconhecido", "unknown")
        ]
    );
    // Restaurar de novo: já saiu da Lixeira.
    let again = restore_from_trash(&session, &bin, &["gradle".into()]).unwrap();
    assert_eq!(again[0].status, "not_in_trash");
}
