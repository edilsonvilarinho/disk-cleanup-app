use std::path::Path;

use disk_cleanup_desktop_lib::{
    read_import_json, suggested_text_name, validate_text, with_text_extension, TextFormat,
    MAX_IMPORT_BYTES, MAX_TEXT_BYTES,
};

#[test]
fn formato_vem_do_nome_e_so_aceita_json_e_csv() {
    assert_eq!("json".parse::<TextFormat>().unwrap(), TextFormat::Json);
    assert_eq!(" CSV ".parse::<TextFormat>().unwrap(), TextFormat::Csv);
    assert_eq!(
        "exe".parse::<TextFormat>().unwrap_err().code,
        "export_format"
    );
    assert_eq!(TextFormat::Json.extension(), "json");
    assert_eq!(TextFormat::Csv.extension(), "csv");
}

#[test]
fn nome_sugerido_sem_caminho_e_com_a_extensao_do_formato() {
    assert_eq!(
        suggested_text_name(Some(r"..\..\Windows\varredura C 2026.csv"), TextFormat::Csv),
        "varreduraC2026.csv"
    );
    assert_eq!(
        suggested_text_name(Some("config"), TextFormat::Json),
        "config.json"
    );
    assert_eq!(
        suggested_text_name(None, TextFormat::Json),
        "disk-cleanup.json"
    );
}

#[test]
fn caminho_escolhido_termina_na_extensao_do_formato() {
    assert_eq!(
        with_text_extension(Path::new(r"C:\x\a.JSON"), TextFormat::Json),
        Path::new(r"C:\x\a.JSON")
    );
    assert_eq!(
        with_text_extension(Path::new("/x/a.txt"), TextFormat::Csv),
        Path::new("/x/a.txt.csv")
    );
}

#[test]
fn so_grava_json_valido_ou_csv_sem_nulo_dentro_do_limite() {
    assert!(validate_text(TextFormat::Json, r#"{"a":1}"#).is_ok());
    assert_eq!(
        validate_text(TextFormat::Json, "{a:").unwrap_err().code,
        "export_invalid"
    );
    assert!(validate_text(TextFormat::Csv, "a;b\n1;2").is_ok());
    assert_eq!(
        validate_text(TextFormat::Csv, "a\0b").unwrap_err().code,
        "export_invalid"
    );
    let big = "x".repeat(MAX_TEXT_BYTES + 1);
    assert_eq!(
        validate_text(TextFormat::Csv, &big).unwrap_err().code,
        "export_too_large"
    );
}

#[test]
fn importar_le_so_json_pequeno_e_valido() {
    let dir = tempfile::tempdir().unwrap();
    let ok = dir.path().join("c.json");
    std::fs::write(&ok, r#"{"app":"disk-cleanup"}"#).unwrap();
    assert_eq!(read_import_json(&ok).unwrap(), r#"{"app":"disk-cleanup"}"#);

    let bad = dir.path().join("b.json");
    std::fs::write(&bad, "não é json").unwrap();
    assert_eq!(read_import_json(&bad).unwrap_err().code, "import_invalid");

    let big = dir.path().join("g.json");
    std::fs::write(&big, vec![b' '; MAX_IMPORT_BYTES as usize + 1]).unwrap();
    assert_eq!(read_import_json(&big).unwrap_err().code, "import_too_large");

    assert_eq!(
        read_import_json(&dir.path().join("sumiu.json"))
            .unwrap_err()
            .code,
        "import_read"
    );
}
