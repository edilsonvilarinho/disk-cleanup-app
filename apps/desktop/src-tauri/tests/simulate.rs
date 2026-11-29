use std::collections::BTreeMap;

use disk_cleanup_application::{
    Catalog, CatalogRepository, CatalogRule, PathInspector, PortError, ProcessProbe, RuleTarget,
};
use disk_cleanup_desktop_lib::{build_plan, classify, simulate_plan, Session, SimulationPorts};
use disk_cleanup_domain::{ByteSize, ExclusionList, LocalizedText, Risk, SafetyGuard, Tier};
use disk_cleanup_infrastructure::{SkillPlanJsonCodec, SnapshotEnvironment};

/// `gone`: o caminho "sumiu" desaparece depois de o plano ser montado.
#[derive(Default)]
struct Inspector {
    gone: std::cell::Cell<bool>,
}
impl PathInspector for Inspector {
    fn exists(&self, p: &str) -> bool {
        !(self.gone.get() && p.ends_with("sumiu"))
    }
    fn size_of(&self, _: &str) -> Result<ByteSize, PortError> {
        Ok(ByteSize::from_bytes(500))
    }
}

struct Catalogue;
impl CatalogRepository for Catalogue {
    fn load(&self) -> Result<Catalog, PortError> {
        let rule = |id: &str, tier, path: &str, processes: Vec<String>| CatalogRule {
            id: id.into(),
            label: LocalizedText::same(id),
            tier,
            risk: Risk::None,
            note: LocalizedText::default(),
            target: RuleTarget::Path { path: path.into() },
            watch_env: vec![],
            processes,
        };
        Ok(Catalog {
            rules: vec![
                rule("npm", Tier::A, r"C:\Users\u\npm-cache", vec![]),
                rule(
                    "chrome",
                    Tier::A,
                    r"C:\Users\u\Chrome\Cache",
                    vec!["chrome.exe".into()],
                ),
                rule("gradle", Tier::C, r"C:\Users\u\.gradle\caches", vec![]),
                rule("sumiu", Tier::C, r"C:\Users\u\sumiu", vec![]),
            ],
            ..Catalog::default()
        })
    }
}

struct Running;
impl ProcessProbe for Running {
    fn running(&self) -> Vec<String> {
        vec!["chrome.exe".into()]
    }
}

#[test]
fn simula_o_plano_antes_da_aprovacao_com_o_destino_escolhido() {
    let session = Session::default();
    let guard = SafetyGuard::default();
    let inspector = Inspector::default();
    let ports = SimulationPorts {
        processes: Some(&Running),
        trash: None,
    };
    assert_eq!(
        simulate_plan(&session, &inspector, &guard, ports, &BTreeMap::new())
            .unwrap_err()
            .code,
        "plan_required"
    );
    classify(
        &session,
        &Catalogue,
        &SnapshotEnvironment::from_pairs(vec![]),
        &inspector,
        ExclusionList::default(),
        &[],
    )
    .unwrap();
    let ids = ["npm", "chrome", "gradle", "sumiu"].map(String::from);
    build_plan(&session, "C:", &ids, &SkillPlanJsonCodec).unwrap();
    inspector.gone.set(true);

    let disposals = BTreeMap::from([("C".to_string(), "permanent".to_string())]);
    let steps = simulate_plan(&session, &inspector, &guard, ports, &disposals).unwrap();
    let got: Vec<(&str, &str, Option<u64>, Option<&str>)> = steps
        .iter()
        .map(|s| {
            (
                s.id.as_str(),
                s.outcome,
                s.now_bytes,
                s.cause.as_ref().map(|c| c.code),
            )
        })
        .collect();
    assert_eq!(
        got,
        [
            ("npm", "remove", Some(500), None),
            ("chrome", "skip", None, Some("in_use")),
            ("gradle", "remove", Some(500), None),
            ("sumiu", "skip", None, Some("missing")),
        ]
    );

    let bad = BTreeMap::from([("C".to_string(), "lixo".to_string())]);
    assert_eq!(
        simulate_plan(&session, &inspector, &guard, ports, &bad)
            .unwrap_err()
            .code,
        "unknown_disposal"
    );
}
