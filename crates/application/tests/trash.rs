use std::cell::RefCell;
use std::collections::BTreeSet;

use disk_cleanup_application::{
    restore_from_trash, ActionRunner, Catalog, ClassifyService, CommandOutcome, ExecuteService,
    ExecutionProgress, PortError, RemovalOutcome, RestoreStatus, TrashBin, TrashEntry, VolumeInfo,
};
use disk_cleanup_domain::{
    approve, Action, ByteSize, ExclusionList, ItemResult, ItemStatus, Plan, SafetyGuard, SkipCause,
    Tier, VolumeUsage,
};

mod support;
use support::{FakeCatalog, FakeEnv, FakeInspector};

const DAY: u64 = 86_400;
const NOW: u64 = 1_000 * DAY;

fn entry(id: &str, original: &str, age_days: Option<u64>, size: u64) -> TrashEntry {
    TrashEntry {
        id: id.into(),
        original_path: original.into(),
        deleted_at: age_days.map(|d| NOW - d * DAY),
        size: ByteSize::from_bytes(size),
    }
}

/// Lixeira em memória: purgar e restaurar tiram a entrada da lista.
struct FakeTrash {
    entries: RefCell<Vec<TrashEntry>>,
    purged: RefCell<Vec<String>>,
    restored: RefCell<Vec<String>>,
    fail_restore: Option<String>,
    occupied: Option<String>,
}

impl FakeTrash {
    fn with(entries: Vec<TrashEntry>) -> Self {
        Self {
            entries: RefCell::new(entries),
            purged: RefCell::default(),
            restored: RefCell::default(),
            fail_restore: None,
            occupied: None,
        }
    }
}

impl TrashBin for FakeTrash {
    fn list(&self) -> Result<Vec<TrashEntry>, PortError> {
        Ok(self.entries.borrow().clone())
    }
    fn purge(&self, ids: &[String]) -> Result<(), PortError> {
        self.entries.borrow_mut().retain(|e| !ids.contains(&e.id));
        self.purged.borrow_mut().extend(ids.iter().cloned());
        Ok(())
    }
    fn restore(&self, id: &str) -> Result<(), PortError> {
        if self.fail_restore.as_deref() == Some(id) {
            return Err(PortError::Io("acesso negado".into()));
        }
        if self.occupied.as_deref() == Some(id) {
            return Err(PortError::InvalidData(id.into()));
        }
        if id == "sumiu-agora" {
            return Err(PortError::NotFound(id.into()));
        }
        self.entries.borrow_mut().retain(|e| e.id != id);
        self.restored.borrow_mut().push(id.into());
        Ok(())
    }
}

fn bin() -> FakeTrash {
    FakeTrash::with(vec![
        entry("r1", r"C:\Users\u\Downloads\a.iso", Some(120), 4_000),
        entry("r2", r"C:\Users\u\Downloads\b.zip", Some(45), 2_000),
        entry("r3", r"C:\Users\u\Documents\c.txt", Some(3), 100),
        // Data desconhecida: nunca é "antiga".
        entry("r4", r"C:\Users\u\x.bin", None, 9_000),
    ])
}

fn classify(trash: &FakeTrash, min_age: u32) -> disk_cleanup_application::ClassificationReport {
    let catalog = FakeCatalog(Ok(Catalog::default()));
    let (env, inspector) = (FakeEnv::default(), FakeInspector::default());
    ClassifyService::new(&catalog, &env, &inspector)
        .with_trash(trash, NOW, min_age)
        .run(ExclusionList::default(), &[])
        .unwrap()
}

#[test]
fn itens_antigos_da_lixeira_viram_um_candidato_do_tier_c() {
    let trash = bin();
    let report = classify(&trash, 30);
    let c = &report.candidates[0];
    assert_eq!((c.id.as_str(), c.tier), ("trash-old", Tier::C));
    assert_eq!(c.action, Action::EmptyTrash { min_age_days: 30 });
    assert_eq!(c.size.bytes(), 6_000);
    assert!(c.note.pt.contains("2 itens"), "{}", c.note.pt);
    assert_eq!(report.trash.as_ref().map(|t| t.count), Some(2));

    // Com 7 dias, o de 3 dias ainda fica.
    assert_eq!(classify(&trash, 7).candidates[0].size.bytes(), 6_000);
    assert_eq!(classify(&trash, 2).candidates[0].size.bytes(), 6_100);
}

#[test]
fn lixeira_sem_itens_antigos_nao_vira_candidato() {
    let trash = FakeTrash::with(vec![entry("r3", r"C:\x\c.txt", Some(3), 100)]);
    let report = classify(&trash, 30);
    assert!(report.candidates.is_empty());
    assert!(report.trash.is_none());
}

struct Volume(RefCell<u64>);
impl VolumeInfo for Volume {
    fn usage(&self, _: &str) -> Result<VolumeUsage, PortError> {
        Ok(VolumeUsage::new(
            ByteSize::from_bytes(100_000),
            ByteSize::from_bytes(*self.0.borrow()),
        )
        .unwrap())
    }
}

struct NoRunner;
impl ActionRunner for NoRunner {
    fn remove_path(&self, p: &str) -> Result<RemovalOutcome, PortError> {
        Err(PortError::Io(p.into()))
    }
    fn trash_path(&self, p: &str) -> Result<RemovalOutcome, PortError> {
        Err(PortError::Io(p.into()))
    }
    fn run_command(&self, c: &str) -> Result<CommandOutcome, PortError> {
        Err(PortError::Io(c.into()))
    }
}

struct Silent;
impl ExecutionProgress for Silent {
    fn item_started(&self, _: &str) {}
    fn item_finished(&self, _: &ItemResult) {}
}

fn approved_trash() -> disk_cleanup_domain::ApprovedPlan {
    let trash = bin();
    let report = classify(&trash, 30);
    let plan =
        Plan::from_selection("C:", &report.candidates, &["trash-old"], &report.exclusions).unwrap();
    approve(
        &plan,
        &[],
        &BTreeSet::from([Tier::C]),
        &Default::default(),
        true,
    )
    .unwrap()
}

#[test]
fn execucao_apaga_so_o_que_esta_ha_mais_tempo_que_o_aprovado() {
    let trash = bin();
    let volume = Volume(RefCell::new(1_000));
    let guard = SafetyGuard::default();
    let run = ExecuteService::new(&NoRunner, &volume, &guard, &Silent)
        .with_trash(&trash, NOW)
        .execute(&approved_trash(), Tier::C)
        .unwrap();
    assert_eq!(run.items[0].status, ItemStatus::Done);
    assert_eq!(*trash.purged.borrow(), ["r1", "r2"]);
    // Os recentes e o sem data continuam na Lixeira.
    assert_eq!(trash.entries.borrow().len(), 2);
}

#[test]
fn sem_lixeira_disponivel_o_item_e_pulado() {
    let volume = Volume(RefCell::new(1_000));
    let guard = SafetyGuard::default();
    let run = ExecuteService::new(&NoRunner, &volume, &guard, &Silent)
        .execute(&approved_trash(), Tier::C)
        .unwrap();
    assert_eq!(
        run.items[0].status,
        ItemStatus::Skipped {
            cause: SkipCause::TrashUnsupported
        }
    );
}

#[test]
fn restaura_pelo_caminho_original_o_mais_recente_e_diz_o_que_faltou() {
    let mut trash = FakeTrash::with(vec![
        entry("velho", r"C:\Users\u\Downloads\a.iso", Some(300), 4_000),
        entry("novo", r"C:\Users\u\Downloads\a.iso", Some(1), 4_000),
        entry("doc", r"C:\Users\u\Documents\c.txt", Some(1), 100),
        entry("ocupado", r"C:\Users\u\Documents\d.txt", Some(1), 100),
        entry("sumiu-agora", r"C:\Users\u\Documents\e.txt", Some(1), 100),
    ]);
    trash.fail_restore = Some("doc".into());
    trash.occupied = Some("ocupado".into());
    let paths = [
        // Caixa diferente: no Windows é o mesmo caminho.
        r"c:\users\u\downloads\A.iso".to_string(),
        r"C:\Users\u\Documents\c.txt".to_string(),
        r"C:\Users\u\sumiu.zip".to_string(),
        r"C:\Users\u\Documents\d.txt".to_string(),
        r"C:\Users\u\Documents\e.txt".to_string(),
    ];
    let result = restore_from_trash(&trash, &paths).unwrap();
    assert_eq!(result[0].1, RestoreStatus::Restored);
    assert!(matches!(&result[1].1, RestoreStatus::Failed(m) if m.contains("negado")));
    assert_eq!(result[2].1, RestoreStatus::NotInTrash);
    assert_eq!(result[3].1, RestoreStatus::Occupied);
    assert_eq!(result[4].1, RestoreStatus::NotInTrash);
    assert_eq!(*trash.restored.borrow(), ["novo"]);
}
