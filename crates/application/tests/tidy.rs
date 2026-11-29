use disk_cleanup_application::{Catalog, ClassifyService, TidyItem, TidyKind};
use disk_cleanup_domain::{Action, ByteSize, ExclusionList, LocalizedText, Tier};

mod support;
use support::{FakeCatalog, FakeEnv, FakeInspector};

fn tidy(kind: TidyKind, path: &str) -> TidyItem {
    TidyItem {
        kind,
        path: path.into(),
        size: ByteSize::from_bytes(if path.ends_with(".lnk") { 2_000 } else { 0 }),
    }
}

#[test]
fn vazios_e_atalhos_quebrados_viram_candidatos_do_tier_d_respeitando_exclusoes() {
    let catalog = FakeCatalog(Ok(Catalog::default()));
    let (env, inspector) = (FakeEnv::default(), FakeInspector::default());
    let items = vec![
        tidy(TidyKind::EmptyFolder, r"C:\Users\u\Documents\rascunhos"),
        tidy(
            TidyKind::BrokenShortcut {
                target: r"D:\Games\velho.exe".into(),
            },
            r"C:\Users\u\Desktop\Jogo.lnk",
        ),
        tidy(
            TidyKind::EmptyFolder,
            r"C:\Users\u\Documents\Protegida\vazia",
        ),
    ];
    let exclusions = ExclusionList::default().with(
        r"C:\Users\u\Documents\Protegida",
        LocalizedText::same("minha"),
    );
    let report = ClassifyService::new(&catalog, &env, &inspector)
        .with_tidy(&items)
        .run(exclusions, &[])
        .unwrap();
    assert_eq!(report.candidates.len(), 2);
    let empty = &report.candidates[0];
    assert_eq!(
        (empty.id.as_str(), empty.tier),
        (r"tidy:C:\Users\u\Documents\rascunhos", Tier::D)
    );
    assert_eq!(empty.label.pt, "rascunhos");
    assert_eq!(
        empty.note,
        LocalizedText::new("pasta vazia", "empty folder")
    );
    assert_eq!(
        empty.action,
        Action::RemovePath {
            path: r"C:\Users\u\Documents\rascunhos".into()
        }
    );
    let link = &report.candidates[1];
    assert_eq!(
        link.note.pt,
        r"atalho quebrado: D:\Games\velho.exe não existe"
    );
    assert_eq!(link.size.bytes(), 2_000);
    assert_eq!(report.tidy.len(), 2);
    assert!(report.skipped.iter().any(|s| s.id.contains("Protegida")));
}
