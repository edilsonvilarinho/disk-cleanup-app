use std::path::Path;

use disk_cleanup_application::{TidyFinder, TidyKind};
use disk_cleanup_infrastructure::{target_root_exists, FsTidyFinder};

const CLSID: [u8; 16] = [
    0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46,
];

/// Atalho mínimo com destino local Unicode.
fn shortcut(target: &str) -> Vec<u8> {
    let mut b = vec![0u8; 0x4C];
    b[0..4].copy_from_slice(&0x4Cu32.to_le_bytes());
    b[4..20].copy_from_slice(&CLSID);
    b[0x14..0x18].copy_from_slice(&0x2u32.to_le_bytes());
    let base: Vec<u8> = target
        .encode_utf16()
        .chain([0])
        .flat_map(u16::to_le_bytes)
        .collect();
    let suffix = [0u8, 0];
    let header = 0x24u32;
    let total = header as usize + base.len() + suffix.len();
    let mut info = vec![0u8; header as usize];
    info[0..4].copy_from_slice(&(total as u32).to_le_bytes());
    info[4..8].copy_from_slice(&header.to_le_bytes());
    info[8..12].copy_from_slice(&1u32.to_le_bytes());
    info[28..32].copy_from_slice(&header.to_le_bytes());
    info[32..36].copy_from_slice(&(header + base.len() as u32).to_le_bytes());
    info.extend(base);
    info.extend(suffix);
    b.extend(info);
    b
}

#[test]
fn acha_pastas_vazias_e_atalhos_quebrados_e_pula_o_que_nao_deve() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("Documents");
    let make = |p: &str| std::fs::create_dir_all(root.join(p)).unwrap();
    make("rascunhos");
    make("cheia");
    std::fs::write(root.join("cheia/a.txt"), b"x").unwrap();
    make(".git/vazia");
    make("node_modules/vazia");
    make("OneDrive - Empresa/vazia");
    make("fundo/mais/vazia");
    let alive = root.join("cheia/a.txt").display().to_string();
    let gone = root.join("sumiu.exe").display().to_string();
    std::fs::write(root.join("ok.lnk"), shortcut(&alive)).unwrap();
    std::fs::write(root.join("quebrado.lnk"), shortcut(&gone)).unwrap();
    std::fs::write(root.join("lixo.lnk"), b"nao e atalho").unwrap();

    // Recém-criada não é "parada": com o padrão (90 dias) nenhuma pasta vazia aparece.
    assert!(FsTidyFinder::default()
        .find(&[root.display().to_string()])
        .iter()
        .all(|i| !matches!(i.kind, TidyKind::EmptyFolder)));
    let items = FsTidyFinder {
        min_idle_days: 0,
        ..FsTidyFinder::default()
    }
    .find(&[
        root.display().to_string(),
        dir.path().join("nao-existe").display().to_string(),
    ]);
    let mut found: Vec<(String, bool)> = items
        .iter()
        .map(|i| {
            let rel = Path::new(&i.path)
                .strip_prefix(&root)
                .unwrap()
                .display()
                .to_string()
                .replace('\\', "/");
            (rel, matches!(i.kind, TidyKind::EmptyFolder))
        })
        .collect();
    found.sort();
    assert_eq!(
        found,
        [
            ("fundo/mais/vazia".to_string(), true),
            ("quebrado.lnk".to_string(), false),
            ("rascunhos".to_string(), true),
        ]
    );
    let broken = items
        .iter()
        .find(|i| i.path.ends_with("quebrado.lnk"))
        .unwrap();
    assert!(matches!(&broken.kind, TidyKind::BrokenShortcut { target } if *target == gone));
    assert!(broken.size.bytes() > 0);
}

#[test]
fn so_atalhos_quando_pastas_vazias_estao_desligadas() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("vazia")).unwrap();
    let gone = dir.path().join("sumiu.exe").display().to_string();
    std::fs::write(dir.path().join("q.lnk"), shortcut(&gone)).unwrap();
    let items = FsTidyFinder {
        min_idle_days: 0,
        empty_folders: false,
        ..FsTidyFinder::default()
    }
    .find(&[dir.path().display().to_string()]);
    assert_eq!(items.len(), 1);
    assert!(matches!(items[0].kind, TidyKind::BrokenShortcut { .. }));
}

#[test]
fn para_no_limite_de_itens_e_de_profundidade() {
    let dir = tempfile::tempdir().unwrap();
    for i in 0..5 {
        std::fs::create_dir_all(dir.path().join(format!("v{i}"))).unwrap();
    }
    std::fs::create_dir_all(dir.path().join("a/b/c/d")).unwrap();
    let limited = FsTidyFinder {
        max_depth: 12,
        max_items: 2,
        min_idle_days: 0,
        empty_folders: true,
    }
    .find(&[dir.path().display().to_string()]);
    assert_eq!(limited.len(), 2);
    let shallow = FsTidyFinder {
        max_depth: 1,
        max_items: 100,
        min_idle_days: 0,
        empty_folders: true,
    }
    .find(&[dir.path().display().to_string()]);
    assert!(shallow.iter().all(|i| !i.path.ends_with('d')));
}

#[test]
fn raiz_do_destino_ausente_nao_conta_como_quebrado() {
    assert!(target_root_exists(&std::env::current_dir().unwrap()));
    assert!(!target_root_exists(Path::new("relativo/sem/raiz")));
    #[cfg(windows)]
    {
        let missing = ('D'..='Z').find(|l| !Path::new(&format!("{l}:\\")).exists());
        if let Some(letter) = missing {
            assert!(!target_root_exists(Path::new(&format!(
                r"{letter}:\Games\x.exe"
            ))));
        }
    }
}

#[cfg(unix)]
#[test]
fn link_simbolico_nao_e_percorrido() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("alvo/vazia")).unwrap();
    std::os::unix::fs::symlink(dir.path().join("alvo"), dir.path().join("Documents")).unwrap();
    let items = FsTidyFinder::default().find(&[dir.path().join("Documents").display().to_string()]);
    // A raiz é o próprio link: read_dir segue a raiz pedida, mas nada abaixo de um link interno.
    assert!(items.iter().all(|i| !i.path.contains("alvo")));
}
