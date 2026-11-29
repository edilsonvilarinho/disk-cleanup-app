use std::collections::{BTreeMap, HashMap};

use crate::ByteSize;

/// Tipo de arquivo para o "espaço por tipo" da varredura. Pela extensão do
/// nome; o que está dentro de pasta de artefato de projeto conta como código.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum FileCategory {
    Video,
    Image,
    Audio,
    DiskImage,
    Archive,
    Installer,
    Document,
    CodeArtifacts,
    System,
    Other,
}

impl FileCategory {
    /// Código estável para a interface traduzir.
    pub const fn code(self) -> &'static str {
        match self {
            FileCategory::Video => "video",
            FileCategory::Image => "image",
            FileCategory::Audio => "audio",
            FileCategory::DiskImage => "disk_image",
            FileCategory::Archive => "archive",
            FileCategory::Installer => "installer",
            FileCategory::Document => "document",
            FileCategory::CodeArtifacts => "code",
            FileCategory::System => "system",
            FileCategory::Other => "other",
        }
    }
}

/// Pastas regeneráveis de projeto (mesmos nomes dos perfis do catálogo).
const ARTIFACT_DIRS: [&str; 10] = [
    "node_modules",
    "target",
    ".venv",
    "venv",
    "__pycache__",
    ".gradle",
    ".dart_tool",
    "pods",
    ".next",
    ".nuxt",
];

fn by_extension(ext: &str) -> FileCategory {
    match ext {
        "mp4" | "mkv" | "mov" | "avi" | "wmv" | "webm" | "m4v" | "flv" | "mpg" | "mpeg" => {
            FileCategory::Video
        }
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "webp" | "heic" | "heif" | "tif" | "tiff"
        | "nef" | "cr2" | "cr3" | "arw" | "dng" | "raw" | "psd" | "svg" => FileCategory::Image,
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "wma" | "opus" => FileCategory::Audio,
        "iso" | "img" | "vhd" | "vhdx" | "vmdk" | "qcow2" | "vdi" | "dmg" => {
            FileCategory::DiskImage
        }
        "zip" | "7z" | "rar" | "tar" | "gz" | "tgz" | "bz2" | "xz" | "zst" | "cab" => {
            FileCategory::Archive
        }
        "msi" | "msix" | "appx" | "appxbundle" | "pkg" | "deb" | "rpm" => FileCategory::Installer,
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp"
        | "txt" | "md" | "rtf" | "csv" | "epub" => FileCategory::Document,
        "dll" | "sys" | "exe" | "so" | "dylib" | "mui" | "drv" => FileCategory::System,
        _ => FileCategory::Other,
    }
}

/// Categoria e rótulo do agrupamento: a extensão (`.mp4`), o nome da pasta de
/// artefato (`node_modules`) ou vazio quando o arquivo não tem extensão.
pub fn categorize(components: &[String]) -> (FileCategory, String) {
    if let Some((_, dirs)) = components.split_last() {
        if let Some(dir) = dirs
            .iter()
            .find(|d| ARTIFACT_DIRS.iter().any(|a| d.eq_ignore_ascii_case(a)))
        {
            return (FileCategory::CodeArtifacts, dir.to_lowercase());
        }
    }
    let name = components.last().map(String::as_str).unwrap_or_default();
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !ext.is_empty() => {
            let ext = ext.to_ascii_lowercase();
            (by_extension(&ext), format!(".{ext}"))
        }
        _ => (FileCategory::Other, String::new()),
    }
}

/// Espaço de uma categoria e as extensões que mais pesam nela.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TypeEntry {
    pub category: FileCategory,
    pub bytes: ByteSize,
    pub files: u64,
    pub extensions: Vec<(String, ByteSize)>,
}

/// Soma por categoria durante a varredura (uma passada, memória proporcional
/// ao número de extensões distintas, não de arquivos).
#[derive(Debug, Clone, Default)]
pub struct TypeBreakdown {
    totals: BTreeMap<FileCategory, (ByteSize, u64)>,
    extensions: HashMap<(FileCategory, String), ByteSize>,
}

impl TypeBreakdown {
    pub fn add(&mut self, components: &[String], size: ByteSize) {
        let (category, label) = categorize(components);
        let total = self.totals.entry(category).or_insert((ByteSize::ZERO, 0));
        total.0 += size;
        total.1 += 1;
        *self
            .extensions
            .entry((category, label))
            .or_insert(ByteSize::ZERO) += size;
    }

    /// Categorias da maior para a menor, cada uma com até `top` extensões.
    pub fn into_entries(self, top: usize) -> Vec<TypeEntry> {
        let mut by_category: BTreeMap<FileCategory, Vec<(String, ByteSize)>> = BTreeMap::new();
        for ((category, label), size) in self.extensions {
            by_category.entry(category).or_default().push((label, size));
        }
        let mut entries: Vec<TypeEntry> = self
            .totals
            .into_iter()
            .map(|(category, (bytes, files))| {
                let mut extensions = by_category.remove(&category).unwrap_or_default();
                extensions.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
                extensions.truncate(top);
                TypeEntry {
                    category,
                    bytes,
                    files,
                    extensions,
                }
            })
            .collect();
        entries.sort_by(|a, b| b.bytes.cmp(&a.bytes).then(a.category.cmp(&b.category)));
        entries
    }
}
