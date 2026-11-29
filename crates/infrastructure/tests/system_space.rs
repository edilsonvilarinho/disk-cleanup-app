use disk_cleanup_application::{SpaceKind, SystemSpace};
use disk_cleanup_infrastructure::{FsSystemSpace, SpaceRoots};

fn touch(path: &std::path::Path, bytes: usize) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, vec![0u8; bytes]).unwrap();
}

#[test]
fn windows_lista_arquivos_do_sistema_e_discos_virtuais_que_existem() {
    let dir = tempfile::tempdir().unwrap();
    let drive = dir.path().join("C");
    let local = dir.path().join("Local");
    touch(&drive.join("pagefile.sys"), 40);
    touch(&drive.join("swapfile.sys"), 4);
    touch(&local.join(r"Docker/wsl/disk/docker_data.vhdx"), 70);
    touch(
        &local.join(r"Packages/CanonicalGroupLimited.Ubuntu_79rhkp1fndgsc/LocalState/ext4.vhdx"),
        90,
    );
    touch(&local.join(r"wsl/{a3f1}/ext4.vhdx"), 30);
    // Pasta sem disco: ignorada.
    std::fs::create_dir_all(local.join("Packages/Outro_x/LocalState")).unwrap();

    let space = FsSystemSpace::new(SpaceRoots {
        windows: true,
        system_drive: Some(drive.clone()),
        local_app_data: Some(local.clone()),
        unix_roots: vec![],
    });
    let items = space.items();
    let got: Vec<(SpaceKind, u64)> = items
        .iter()
        .map(|i| (i.kind, i.size.map_or(0, |s| s.bytes())))
        .collect();
    assert_eq!(
        got,
        [
            (SpaceKind::WslDisk, 90),
            (SpaceKind::DockerDisk, 70),
            (SpaceKind::PageFile, 40),
            (SpaceKind::WslDisk, 30),
            (SpaceKind::SwapFile, 4),
            (SpaceKind::RestorePoints, 0),
        ]
    );
    // Hibernação ausente não aparece; pontos de restauração sempre aparecem,
    // sem tamanho (medir exige administrador).
    assert!(items.iter().all(|i| i.kind != SpaceKind::Hibernation));
    let restore = items
        .iter()
        .find(|i| i.kind == SpaceKind::RestorePoints)
        .unwrap();
    assert!(restore.size.is_none());
    assert!(items[0].path.ends_with("ext4.vhdx"));
}

#[test]
fn unix_lista_swap_e_imagem_de_hibernacao_quando_existem() {
    let dir = tempfile::tempdir().unwrap();
    touch(&dir.path().join("swapfile"), 8);
    let space = FsSystemSpace::new(SpaceRoots {
        windows: false,
        system_drive: None,
        local_app_data: None,
        unix_roots: vec![
            (SpaceKind::SwapFile, dir.path().join("swapfile")),
            (SpaceKind::Hibernation, dir.path().join("sleepimage")),
        ],
    });
    let items = space.items();
    assert_eq!(items.len(), 1);
    assert_eq!(
        (items[0].kind, items[0].size.unwrap().bytes()),
        (SpaceKind::SwapFile, 8)
    );
}

#[test]
fn raizes_do_sistema_vem_do_ambiente_e_do_os() {
    use disk_cleanup_infrastructure::SnapshotEnvironment;
    let env = SnapshotEnvironment::from_pairs(vec![
        ("SystemDrive".into(), "D:".into()),
        ("LOCALAPPDATA".into(), r"D:\Users\u\AppData\Local".into()),
    ]);
    let win = SpaceRoots::for_os("windows", &env);
    assert!(win.windows);
    assert_eq!(win.system_drive.unwrap().display().to_string(), r"D:\");
    assert!(win.local_app_data.is_some());
    let linux = SpaceRoots::for_os("linux", &env);
    assert!(!linux.windows && !linux.unix_roots.is_empty());
    let mac = SpaceRoots::for_os("macos", &env);
    assert!(mac
        .unix_roots
        .iter()
        .any(|(k, _)| *k == SpaceKind::Hibernation));
}
