/// Primeiro processo vigiado que está rodando, com o nome como o catálogo o
/// escreveu. A comparação ignora maiúsculas: o Windows informa `Chrome.exe` ou
/// `chrome.exe` conforme quem iniciou o processo. Nome vazio nunca casa.
pub fn first_running(watched: &[String], running: &[String]) -> Option<String> {
    watched
        .iter()
        .map(|w| w.trim())
        .filter(|w| !w.is_empty())
        .find(|w| running.iter().any(|r| r.trim().eq_ignore_ascii_case(w)))
        .map(str::to_string)
}
