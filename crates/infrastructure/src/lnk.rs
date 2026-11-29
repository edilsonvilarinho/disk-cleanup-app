//! Destino de um atalho `.lnk` do Windows (MS-SHLLINK), só o necessário para
//! saber se ele aponta para um caminho local que sumiu. Na dúvida, `Unknown`:
//! um atalho só é "quebrado" quando o destino foi lido sem ambiguidade.

/// Destino lido de um atalho.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LnkTarget {
    /// Caminho local completo.
    Local(String),
    /// Compartilhamento de rede (não se verifica: pode estar só desconectado).
    Network,
    /// Formato inesperado, destino por variável, item do shell ou texto ANSI
    /// com acento (a página de código não é conhecida aqui).
    Unknown,
}

const HEADER_SIZE: usize = 0x4C;
const LINK_CLSID: [u8; 16] = [
    0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46,
];
const HAS_ID_LIST: u32 = 0x1;
const HAS_LINK_INFO: u32 = 0x2;
const VOLUME_ID_AND_LOCAL_BASE_PATH: u32 = 0x1;
const COMMON_NETWORK_RELATIVE_LINK: u32 = 0x2;

fn u16_at(b: &[u8], at: usize) -> Option<usize> {
    Some(usize::from(u16::from_le_bytes(
        b.get(at..at + 2)?.try_into().ok()?,
    )))
}

fn u32_at(b: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(b.get(at..at + 4)?.try_into().ok()?))
}

/// Texto terminado em NUL de 1 byte; `None` se não for ASCII puro.
fn ascii_z(b: &[u8], at: usize) -> Option<String> {
    let rest = b.get(at..)?;
    let end = rest.iter().position(|&c| c == 0)?;
    let text = &rest[..end];
    text.is_ascii()
        .then(|| String::from_utf8_lossy(text).into_owned())
}

/// Texto UTF-16LE terminado em NUL.
fn utf16_z(b: &[u8], at: usize) -> Option<String> {
    let rest = b.get(at..)?;
    let units: Vec<u16> = rest
        .as_chunks::<2>()
        .0
        .iter()
        .map(|c| u16::from_le_bytes(*c))
        .take_while(|&u| u != 0)
        .collect();
    // Sem terminador dentro do bloco: dado truncado.
    if units.len() * 2 >= rest.len() {
        return None;
    }
    String::from_utf16(&units).ok()
}

fn parse(bytes: &[u8]) -> Option<LnkTarget> {
    if bytes.len() < HEADER_SIZE || u32_at(bytes, 0)? != 0x4C || bytes.get(4..20)? != LINK_CLSID {
        return None;
    }
    let flags = u32_at(bytes, 0x14)?;
    let mut pos = HEADER_SIZE;
    if flags & HAS_ID_LIST != 0 {
        pos = pos.checked_add(2 + u16_at(bytes, pos)?)?;
    }
    if flags & HAS_LINK_INFO == 0 {
        return Some(LnkTarget::Unknown);
    }
    let info = bytes.get(pos..)?;
    let info_size = usize::try_from(u32_at(info, 0)?).ok()?;
    let info = info.get(..info_size)?;
    let header_size = u32_at(info, 4)?;
    let info_flags = u32_at(info, 8)?;
    if info_flags & VOLUME_ID_AND_LOCAL_BASE_PATH != 0 {
        let off = |at: usize| u32_at(info, at).and_then(|v| usize::try_from(v).ok());
        let (base, suffix) = if header_size >= 0x24 {
            (utf16_z(info, off(28)?)?, utf16_z(info, off(32)?)?)
        } else {
            (ascii_z(info, off(16)?)?, ascii_z(info, off(24)?)?)
        };
        if base.is_empty() {
            return None;
        }
        return Some(LnkTarget::Local(format!("{base}{suffix}")));
    }
    if info_flags & COMMON_NETWORK_RELATIVE_LINK != 0 {
        return Some(LnkTarget::Network);
    }
    Some(LnkTarget::Unknown)
}

/// Lê o destino de um `.lnk`. Qualquer inconsistência vira `Unknown`.
pub fn lnk_target(bytes: &[u8]) -> LnkTarget {
    parse(bytes).unwrap_or(LnkTarget::Unknown)
}
