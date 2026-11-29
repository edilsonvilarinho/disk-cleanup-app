use disk_cleanup_infrastructure::{lnk_target, LnkTarget};

const CLSID: [u8; 16] = [
    0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46,
];

fn header(flags: u32) -> Vec<u8> {
    let mut b = vec![0u8; 0x4C];
    b[0..4].copy_from_slice(&0x4Cu32.to_le_bytes());
    b[4..20].copy_from_slice(&CLSID);
    b[0x14..0x18].copy_from_slice(&flags.to_le_bytes());
    b
}

fn utf16z(s: &str) -> Vec<u8> {
    s.encode_utf16()
        .chain([0])
        .flat_map(u16::to_le_bytes)
        .collect()
}

/// LinkInfo com caminho local: ANSI (cabeçalho 0x1C) ou Unicode (cabeçalho 0x24).
fn link_info(base: &[u8], suffix: &[u8], unicode: bool) -> Vec<u8> {
    let header = if unicode { 0x24usize } else { 0x1C };
    let mut body = Vec::new();
    let base_at = header;
    body.extend_from_slice(base);
    let suffix_at = base_at + base.len();
    body.extend_from_slice(suffix);
    let total = header + body.len();
    let mut info = vec![0u8; header];
    let put =
        |info: &mut Vec<u8>, at: usize, v: u32| info[at..at + 4].copy_from_slice(&v.to_le_bytes());
    put(&mut info, 0, total as u32);
    put(&mut info, 4, header as u32);
    put(&mut info, 8, 0x1);
    if unicode {
        put(&mut info, 28, base_at as u32);
        put(&mut info, 32, suffix_at as u32);
    } else {
        put(&mut info, 16, base_at as u32);
        put(&mut info, 24, suffix_at as u32);
    }
    info.extend(body);
    info
}

#[test]
fn le_caminho_local_unicode_com_e_sem_lista_de_ids() {
    let mut lnk = header(0x2);
    lnk.extend(link_info(
        &utf16z(r"C:\Usuários\Ana\"),
        &utf16z("app.exe"),
        true,
    ));
    assert_eq!(
        lnk_target(&lnk),
        LnkTarget::Local(r"C:\Usuários\Ana\app.exe".into())
    );

    let mut with_ids = header(0x1 | 0x2);
    with_ids.extend(3u16.to_le_bytes());
    with_ids.extend([9, 9, 9]);
    with_ids.extend(link_info(&utf16z(r"D:\Games\"), &utf16z("x.exe"), true));
    assert_eq!(
        lnk_target(&with_ids),
        LnkTarget::Local(r"D:\Games\x.exe".into())
    );
}

#[test]
fn ansi_so_quando_e_ascii_puro() {
    let mut ascii = header(0x2);
    ascii.extend(link_info(b"C:\\Tools\\\0", b"a.exe\0", false));
    assert_eq!(
        lnk_target(&ascii),
        LnkTarget::Local(r"C:\Tools\a.exe".into())
    );
    // Acento em ANSI: página de código desconhecida, não arrisca.
    let mut accented = header(0x2);
    accented.extend(link_info(b"C:\\Usu\xE1rios\\\0", b"a.exe\0", false));
    assert_eq!(lnk_target(&accented), LnkTarget::Unknown);
}

#[test]
fn rede_sem_linkinfo_e_lixo_nunca_viram_quebrado() {
    let mut network = header(0x2);
    let mut info = vec![0u8; 0x1C];
    info[0..4].copy_from_slice(&0x1Cu32.to_le_bytes());
    info[4..8].copy_from_slice(&0x1Cu32.to_le_bytes());
    info[8..12].copy_from_slice(&0x2u32.to_le_bytes());
    network.extend(info);
    assert_eq!(lnk_target(&network), LnkTarget::Network);

    assert_eq!(lnk_target(&header(0x0)), LnkTarget::Unknown);
    assert_eq!(lnk_target(b"nao e um atalho"), LnkTarget::Unknown);
    let mut wrong_clsid = header(0x2);
    wrong_clsid[4] = 0xFF;
    assert_eq!(lnk_target(&wrong_clsid), LnkTarget::Unknown);
    // LinkInfo declarado maior que o arquivo.
    let mut truncated = header(0x2);
    truncated.extend(999u32.to_le_bytes());
    assert_eq!(lnk_target(&truncated), LnkTarget::Unknown);
    // Texto Unicode sem terminador.
    let mut open = header(0x2);
    let mut info = link_info(&utf16z(r"C:\a"), &utf16z("b"), true);
    let n = info.len();
    info.truncate(n - 2);
    let size = info.len() as u32;
    info[0..4].copy_from_slice(&size.to_le_bytes());
    open.extend(info);
    assert_eq!(lnk_target(&open), LnkTarget::Unknown);
}

/// Atalhos reais do Menu Iniciar desta máquina: quando o destino é local e
/// lido sem ambiguidade, ele existe (atalhos instalados por programas).
#[cfg(windows)]
#[test]
fn atalhos_reais_do_menu_iniciar_sao_lidos_sem_falso_quebrado() {
    let Some(appdata) = std::env::var_os("ProgramData") else {
        return;
    };
    let dir = std::path::Path::new(&appdata).join(r"Microsoft\Windows\Start Menu\Programs");
    let mut checked = 0;
    for entry in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("lnk"))
        {
            if let LnkTarget::Local(target) = lnk_target(&std::fs::read(&path).unwrap()) {
                assert!(
                    std::path::Path::new(&target).exists(),
                    "{} → {target}",
                    path.display()
                );
                checked += 1;
            }
        }
    }
    eprintln!("{checked} atalhos locais conferidos");
}
