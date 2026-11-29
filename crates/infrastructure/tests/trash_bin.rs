use disk_cleanup_application::{PathInspector, PortError, TrashBin};
use disk_cleanup_domain::ByteSize;
use disk_cleanup_infrastructure::{
    trash_entry, trash_physical_path, trash_port_error, JwalkFileWalker, SystemTrashBin,
    WalkerPathInspector,
};

/// Mede só o caminho esperado; qualquer outro é "não encontrado".
struct Only(&'static str, u64);
impl PathInspector for Only {
    fn exists(&self, p: &str) -> bool {
        p == self.0
    }
    fn size_of(&self, p: &str) -> Result<ByteSize, PortError> {
        if p == self.0 {
            Ok(ByteSize::from_bytes(self.1))
        } else {
            Err(PortError::NotFound(p.into()))
        }
    }
}

#[test]
fn caminho_fisico_no_windows_e_o_id_e_no_freedesktop_fica_em_files() {
    let id = r"C:\$Recycle.Bin\S-1-5-21\$R37LPFI.png";
    assert_eq!(trash_physical_path(id, true), id);
    assert_eq!(
        trash_physical_path("/home/u/.local/share/Trash/info/a.iso.trashinfo", false),
        std::path::Path::new("/home/u/.local/share/Trash")
            .join("files")
            .join("a.iso")
            .display()
            .to_string()
    );
    assert_eq!(trash_physical_path("x", false), "x");
}

#[test]
fn entrada_usa_os_bytes_do_sistema_ou_mede_a_pasta_e_ignora_data_invalida() {
    let file = trash_entry(
        "f".into(),
        r"C:\a.txt".into(),
        1_700_000_000,
        Some(42),
        true,
        &Only("x", 0),
    );
    assert_eq!(
        (
            file.size.bytes(),
            file.deleted_at,
            file.original_path.as_str()
        ),
        (42, Some(1_700_000_000), r"C:\a.txt")
    );
    // Pasta: o sistema só informa entradas; mede o caminho físico.
    let dir = trash_entry(
        r"C:\$R1".into(),
        r"C:\pasta".into(),
        0,
        None,
        true,
        &Only(r"C:\$R1", 900),
    );
    assert_eq!((dir.size.bytes(), dir.deleted_at), (900, None));
    // Sem data (Linux sem chrono informa negativo) e sem medida: zero, nunca chute.
    let unknown = trash_entry("u".into(), "/x".into(), -1, None, false, &Only("y", 1));
    assert_eq!((unknown.size.bytes(), unknown.deleted_at), (0, None));
}

#[test]
fn colisao_ao_restaurar_vira_invalid_data_com_o_caminho() {
    let collision = trash::Error::RestoreCollision {
        path: std::path::PathBuf::from(r"C:\a.txt"),
        remaining_items: vec![],
    };
    assert_eq!(
        trash_port_error(collision),
        PortError::InvalidData(r"C:\a.txt".into())
    );
    let other = trash_port_error(trash::Error::Unknown {
        description: "falhou".into(),
    });
    assert!(matches!(other, PortError::Io(m) if m.contains("falhou")));
}

/// Lixeira real do sistema, só com um arquivo criado pelo teste. Ignorado por
/// padrão para o `cargo test` não mexer na Lixeira de quem roda:
/// `cargo test -p disk-cleanup-infrastructure --test trash_bin -- --ignored`.
#[cfg(any(windows, all(unix, not(target_os = "macos"))))]
#[test]
#[ignore = "usa a Lixeira real do sistema"]
fn lista_restaura_e_apaga_de_vez_um_item_da_lixeira_real() {
    let home: std::path::PathBuf = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(Into::into)
        .unwrap();
    let dir = tempfile::Builder::new()
        .prefix("dc-trash-test-")
        .tempdir_in(home)
        .unwrap();
    let file = dir.path().join("relatorio.txt");
    std::fs::write(&file, vec![b'x'; 4096]).unwrap();
    let original = file.display().to_string();
    let bin = SystemTrashBin::new(WalkerPathInspector::new(JwalkFileWalker));
    let ours = |bin: &SystemTrashBin<_>| {
        bin.list()
            .unwrap()
            .into_iter()
            .filter(|e| e.original_path.eq_ignore_ascii_case(&original))
            .collect::<Vec<_>>()
    };

    trash::delete(&file).unwrap();
    let found = ours(&bin);
    assert_eq!(found.len(), 1, "{original}");
    assert_eq!(found[0].size.bytes(), 4096);
    assert!(found[0].deleted_at.is_some());

    bin.restore(&found[0].id).unwrap();
    assert!(file.exists());
    assert!(ours(&bin).is_empty());

    // Caminho original ocupado: a porta recusa sem sobrescrever.
    trash::delete(&file).unwrap();
    std::fs::write(&file, b"novo").unwrap();
    let id = ours(&bin)[0].id.clone();
    assert!(matches!(bin.restore(&id), Err(PortError::InvalidData(_))));
    assert_eq!(std::fs::read(&file).unwrap(), b"novo");

    bin.purge(std::slice::from_ref(&id)).unwrap();
    assert!(ours(&bin).is_empty());
    assert!(matches!(bin.restore(&id), Err(PortError::NotFound(_))));
    bin.purge(&["nao-existe".to_string()]).unwrap();
}
