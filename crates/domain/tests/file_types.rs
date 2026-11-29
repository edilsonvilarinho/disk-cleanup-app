use disk_cleanup_domain::{categorize, ByteSize, FileCategory, TypeBreakdown};

fn parts(path: &str) -> Vec<String> {
    path.split(['\\', '/']).map(String::from).collect()
}

#[test]
fn categoria_pela_extensao_sem_diferenciar_maiusculas() {
    let cases = [
        (r"C:\Users\u\Videos\aula.MP4", FileCategory::Video, ".mp4"),
        (r"C:\Users\u\Pictures\foto.NEF", FileCategory::Image, ".nef"),
        (r"C:\Users\u\Music\a.flac", FileCategory::Audio, ".flac"),
        (r"D:\isos\win.iso", FileCategory::DiskImage, ".iso"),
        (
            r"C:\Users\u\AppData\Local\Docker\wsl\disk\docker_data.vhdx",
            FileCategory::DiskImage,
            ".vhdx",
        ),
        (
            r"C:\Users\u\Downloads\a.tar.gz",
            FileCategory::Archive,
            ".gz",
        ),
        (
            r"C:\Users\u\Downloads\setup.msi",
            FileCategory::Installer,
            ".msi",
        ),
        (
            r"C:\Users\u\Documents\a.pdf",
            FileCategory::Document,
            ".pdf",
        ),
        (
            r"C:\Windows\System32\kernel32.dll",
            FileCategory::System,
            ".dll",
        ),
        ("/home/u/.cache/x.bin", FileCategory::Other, ".bin"),
        ("/home/u/README", FileCategory::Other, ""),
        // Ponto no início é arquivo oculto, não extensão.
        ("/home/u/.bashrc", FileCategory::Other, ""),
    ];
    for (path, category, ext) in cases {
        assert_eq!(
            categorize(&parts(path)),
            (category, ext.to_string()),
            "{path}"
        );
    }
}

#[test]
fn dentro_de_pasta_de_artefato_conta_como_codigo_pelo_nome_da_pasta() {
    assert_eq!(
        categorize(&parts(r"D:\dev\loja\node_modules\react\index.js")),
        (FileCategory::CodeArtifacts, "node_modules".to_string())
    );
    assert_eq!(
        categorize(&parts("/home/u/api/target/debug/app")),
        (FileCategory::CodeArtifacts, "target".to_string())
    );
    // O arquivo chamado "target" não é pasta de artefato.
    assert_eq!(categorize(&parts("/home/u/target")).0, FileCategory::Other);
}

#[test]
fn soma_por_categoria_com_as_extensoes_que_mais_pesam() {
    let mut types = TypeBreakdown::default();
    let add = |t: &mut TypeBreakdown, p: &str, n: u64| t.add(&parts(p), ByteSize::from_bytes(n));
    add(&mut types, r"C:\v\a.mp4", 400);
    add(&mut types, r"C:\v\b.mp4", 100);
    add(&mut types, r"C:\v\c.mkv", 300);
    add(&mut types, r"C:\v\d.mov", 50);
    add(&mut types, r"C:\v\e.avi", 10);
    add(&mut types, r"C:\d\a.pdf", 900);
    add(&mut types, r"C:\x\vazio.bin", 0);
    let entries = types.into_entries(3);
    assert_eq!(entries[0].category, FileCategory::Document);
    assert_eq!(entries[0].bytes.bytes(), 900);
    let video = &entries[1];
    assert_eq!(
        (video.category, video.bytes.bytes(), video.files),
        (FileCategory::Video, 860, 5)
    );
    let exts: Vec<(&str, u64)> = video
        .extensions
        .iter()
        .map(|(e, b)| (e.as_str(), b.bytes()))
        .collect();
    assert_eq!(exts, [(".mp4", 500), (".mkv", 300), (".mov", 50)]);
    // Categoria só com arquivos vazios também aparece (contagem de arquivos).
    assert_eq!(entries[2].files, 1);
    assert_eq!(FileCategory::CodeArtifacts.code(), "code");
}
