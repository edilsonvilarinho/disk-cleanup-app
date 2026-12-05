//! Raiz de composição: instancia os adaptadores concretos e registra os
//! comandos. Sem regra de negócio — tudo delega para `service`.
//! Excluído da medição de cobertura (exige runtime Tauri/WebView).

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State, Url, Webview};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_updater::{Update, UpdaterExt};

use disk_cleanup_application::Environment;
use disk_cleanup_infrastructure::{
    catalog_for, exclusions_for, FsActionRunner, FsProjectFinder, FsSystemSpace, FsTidyFinder,
    JwalkFileWalker, RegistryOrphanFinder, SkillPlanJsonCodec, SnapshotEnvironment, SpaceRoots,
    StdContentHasher, SysinfoProcessProbe, SysinfoVolumeInfo, SystemTrashBin,
    TomlCatalogRepository, WalkerPathInspector,
};

use crate::dto::{
    ApprovalDto, ClassificationDto, DuplicatesDto, MountedVolumeDto, PlanDto, ReportDto,
    RestoreDto, RestorePointDto, RuleCheckDto, SimulationDto, SpaceItemDto, StepDto, SurveyDto,
    SurveyRequestDto, SystemInfoDto, TidyDto, TierRunDto, UserCustomizationDto, VolumeDto,
};
use crate::error::ErrorDto;
use crate::export;
use crate::service::{self, CallbackExecution, CallbackProgress, Session};
use crate::update::{manifest_url, releases_api_url, DownloadProgress, UpdateInfoDto};

const PROGRESS_EVENT: &str = "survey-progress";
const TRAY_SCAN_EVENT: &str = "tray-scan";
const TRAY_ID: &str = "main-tray";

/// Fechar a janela esconde na bandeja (quando a bandeja está ligada).
#[derive(Debug, Default)]
struct Background {
    to_tray: AtomicBool,
}

/// Textos do menu da bandeja: vêm da interface (o núcleo não formata frase).
#[derive(Debug, Deserialize)]
struct TrayLabels {
    open: String,
    scan: String,
    quit: String,
    tooltip: String,
}
const EXECUTION_EVENT: &str = "execution-progress";
const UPDATE_EVENT: &str = "update-progress";
const OS: &str = std::env::consts::OS;
/// Nome sugerido do PNG, no cabeçalho do invoke (o corpo leva só os bytes).
const FILE_NAME_HEADER: &str = "x-file-name";

/// Atualização encontrada por `check_update` e, depois, os bytes baixados.
#[derive(Default)]
struct UpdateSlot {
    update: Option<Update>,
    bytes: Option<Vec<u8>>,
}

#[derive(Default)]
struct PendingUpdate(Mutex<UpdateSlot>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressPayload {
    files: u64,
    logical_bytes: u64,
}

fn join_error(e: tauri::Error) -> ErrorDto {
    ErrorDto::new("internal").with("detail", e)
}

#[tauri::command]
fn system_info() -> SystemInfoDto {
    let env = SnapshotEnvironment::from_process();
    match catalog_for(OS) {
        Ok(catalog) => service::system_info(&env, OS, &catalog),
        Err(_) => service::system_info(&env, OS, &TomlCatalogRepository::from_text("")),
    }
}

#[tauri::command]
async fn run_survey(app: AppHandle, request: SurveyRequestDto) -> Result<SurveyDto, ErrorDto> {
    tauri::async_runtime::spawn_blocking(move || {
        let progress = CallbackProgress::new(|files, logical_bytes| {
            let _ = app.emit(
                PROGRESS_EVENT,
                ProgressPayload {
                    files,
                    logical_bytes,
                },
            );
        });
        let session = app.state::<Session>();
        service::run_survey_in(
            &session,
            &JwalkFileWalker,
            &SysinfoVolumeInfo,
            &progress,
            &request,
        )
    })
    .await
    .map_err(join_error)?
}

/// Duplicados no perfil do usuário (fora dele, só sistema e programas).
#[tauri::command]
async fn find_duplicates(app: AppHandle) -> Result<DuplicatesDto, ErrorDto> {
    tauri::async_runtime::spawn_blocking(move || {
        let env = SnapshotEnvironment::from_process();
        let profile = env.var(if OS == "windows" {
            "USERPROFILE"
        } else {
            "HOME"
        });
        let roots: Vec<String> = profile.into_iter().collect();
        let session = app.state::<Session>();
        service::find_duplicates(&session, &JwalkFileWalker, &StdContentHasher, &roots)
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
fn volume_usage(volume_root: String) -> Result<VolumeDto, ErrorDto> {
    service::volume_usage(&SysinfoVolumeInfo, &volume_root)
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Liga/desliga a bandeja. "Varrer agora" só emite um evento: quem varre é a
/// interface (somente leitura); nada é executado a partir da bandeja.
#[tauri::command]
fn set_background(
    app: AppHandle,
    state: State<'_, Background>,
    enabled: bool,
    labels: TrayLabels,
) -> Result<(), ErrorDto> {
    state.to_tray.store(enabled, Ordering::Relaxed);
    let _ = app.remove_tray_by_id(TRAY_ID);
    if !enabled {
        return Ok(());
    }
    let fail = |e: tauri::Error| ErrorDto::new("tray").with("detail", e);
    let open = MenuItem::with_id(&app, "open", &labels.open, true, None::<&str>).map_err(fail)?;
    let scan = MenuItem::with_id(&app, "scan", &labels.scan, true, None::<&str>).map_err(fail)?;
    let quit = MenuItem::with_id(&app, "quit", &labels.quit, true, None::<&str>).map_err(fail)?;
    let menu = Menu::with_items(&app, &[&open, &scan, &quit]).map_err(fail)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip(&labels.tooltip)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "scan" => {
                show_main(app);
                let _ = app.emit(TRAY_SCAN_EVENT, ());
            }
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(&app).map_err(fail)?;
    Ok(())
}

/// Pastas vazias (só Área de Trabalho e Downloads) e atalhos quebrados (também
/// Documentos e Menu Iniciar). Somente leitura.
#[tauri::command]
async fn find_tidy(app: AppHandle) -> Result<TidyDto, ErrorDto> {
    tauri::async_runtime::spawn_blocking(move || {
        let env = SnapshotEnvironment::from_process();
        let home = env.var(if OS == "windows" {
            "USERPROFILE"
        } else {
            "HOME"
        });
        let under = |base: &Option<String>, name: &str| {
            base.as_ref()
                .map(|b| std::path::Path::new(b).join(name).display().to_string())
        };
        let scratch: Vec<String> = ["Desktop", "Downloads"]
            .iter()
            .filter_map(|d| under(&home, d))
            .collect();
        let mut links: Vec<String> = under(&home, "Documents").into_iter().collect();
        links.extend(under(
            &env.var("APPDATA"),
            r"Microsoft\Windows\Start Menu\Programs",
        ));
        let session = app.state::<Session>();
        Ok(service::find_tidy(
            &session,
            &FsTidyFinder::default(),
            &FsTidyFinder {
                empty_folders: false,
                ..FsTidyFinder::default()
            },
            &scratch,
            &links,
        ))
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
fn check_rule(extra_exclusions: Vec<String>, path: String) -> Result<RuleCheckDto, ErrorDto> {
    let env = SnapshotEnvironment::from_process();
    service::check_rule(
        &catalog_for(OS)?,
        &env,
        exclusions_for(OS, &env),
        &extra_exclusions,
        &path,
    )
}

#[tauri::command]
async fn classify(
    app: AppHandle,
    extra_exclusions: Vec<String>,
    project_roots: Vec<String>,
    customization: UserCustomizationDto,
) -> Result<ClassificationDto, ErrorDto> {
    tauri::async_runtime::spawn_blocking(move || {
        let env = SnapshotEnvironment::from_process();
        let session = app.state::<Session>();
        let finder = FsProjectFinder::default();
        let trash = trash_bin();
        service::classify_custom(
            &session,
            &catalog_for(OS)?,
            &env,
            &WalkerPathInspector::new(JwalkFileWalker),
            exclusions_for(OS, &env),
            &extra_exclusions,
            service::ClassifyPorts {
                projects: Some(service::ProjectSearch {
                    finder: &finder,
                    roots: &project_roots,
                }),
                orphans: Some(&RegistryOrphanFinder::default()),
                processes: Some(&SysinfoProcessProbe),
                trash: Some(&trash),
            },
            &customization,
        )
    })
    .await
    .map_err(join_error)?
}

fn trash_bin() -> SystemTrashBin<WalkerPathInspector<JwalkFileWalker>> {
    SystemTrashBin::new(WalkerPathInspector::new(JwalkFileWalker))
}

#[tauri::command]
fn build_plan(
    session: State<'_, Session>,
    volume: String,
    selected: Vec<String>,
) -> Result<PlanDto, ErrorDto> {
    service::build_plan(&session, &volume, &selected, &SkillPlanJsonCodec)
}

#[tauri::command]
fn approve_plan(
    session: State<'_, Session>,
    tiers: Vec<String>,
    disposals: BTreeMap<String, String>,
    acknowledged: bool,
) -> Result<ApprovalDto, ErrorDto> {
    service::approve_plan(&session, &tiers, &disposals, acknowledged)
}

#[tauri::command]
async fn simulate_plan(
    app: AppHandle,
    disposals: BTreeMap<String, String>,
) -> Result<Vec<SimulationDto>, ErrorDto> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = service::safety_guard(&SnapshotEnvironment::from_process());
        let trash = trash_bin();
        service::simulate_plan(
            &app.state::<Session>(),
            &WalkerPathInspector::new(JwalkFileWalker),
            &guard,
            service::SimulationPorts {
                processes: Some(&SysinfoProcessProbe),
                trash: Some(&trash),
            },
            &disposals,
        )
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
fn preview_tier(session: State<'_, Session>, tier: String) -> Result<Vec<StepDto>, ErrorDto> {
    let guard = service::safety_guard(&SnapshotEnvironment::from_process());
    service::preview_tier(
        &session,
        &FsActionRunner::default(),
        &SysinfoVolumeInfo,
        &guard,
        &tier,
    )
}

#[tauri::command]
async fn execute_tier(app: AppHandle, tier: String) -> Result<TierRunDto, ErrorDto> {
    tauri::async_runtime::spawn_blocking(move || {
        let guard = service::safety_guard(&SnapshotEnvironment::from_process());
        let progress = CallbackExecution::new(|event| {
            let _ = app.emit(EXECUTION_EVENT, event);
        });
        let session = app.state::<Session>();
        let trash = trash_bin();
        service::execute_tier_with(
            &session,
            &FsActionRunner::default(),
            &SysinfoVolumeInfo,
            &guard,
            &progress,
            service::ExecutePorts {
                processes: Some(&SysinfoProcessProbe),
                trash: Some(&trash),
            },
            &tier,
        )
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
async fn restore_from_trash(app: AppHandle, ids: Vec<String>) -> Result<Vec<RestoreDto>, ErrorDto> {
    tauri::async_runtime::spawn_blocking(move || {
        service::restore_from_trash(&app.state::<Session>(), &trash_bin(), &ids)
    })
    .await
    .map_err(join_error)?
}

/// Única coisa que o app roda elevado: criar um ponto de restauração. UAC sob
/// demanda, sem processo auxiliar e sem nenhum argumento vindo da interface.
#[cfg(windows)]
#[allow(unsafe_code)]
fn run_elevated_restore_point() -> service::ElevatedOutcome {
    use std::os::windows::ffi::OsStrExt;

    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_CANCELLED};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, WaitForSingleObject, INFINITE,
    };
    use windows_sys::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;

    let wide = |s: &str| -> Vec<u16> {
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    };
    let (verb, file, params) = (
        wide("runas"),
        wide("powershell.exe"),
        wide(service::RESTORE_POINT_ARGS),
    );
    // SAFETY: estrutura C de dados simples; zero é um valor válido para todos os campos.
    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    info.cbSize = u32::try_from(std::mem::size_of::<SHELLEXECUTEINFOW>()).unwrap_or(u32::MAX);
    info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
    info.lpVerb = verb.as_ptr();
    info.lpFile = file.as_ptr();
    info.lpParameters = params.as_ptr();
    info.nShow = SW_HIDE;
    // SAFETY: `info` e as strings (terminadas em NUL) vivem até o fim da chamada.
    if unsafe { ShellExecuteExW(&mut info) } == 0 {
        // SAFETY: último erro da thread atual, sem pré-condições.
        let error = unsafe { GetLastError() };
        return if error == ERROR_CANCELLED {
            service::ElevatedOutcome::Cancelled
        } else {
            service::ElevatedOutcome::Failed(format!("{error}"))
        };
    }
    let mut code: u32 = 1;
    // SAFETY: `hProcess` veio do ShellExecuteExW com SEE_MASK_NOCLOSEPROCESS e é
    // fechado uma única vez aqui; `code` é um u32 válido.
    unsafe {
        WaitForSingleObject(info.hProcess, INFINITE);
        GetExitCodeProcess(info.hProcess, &mut code);
        CloseHandle(info.hProcess);
    }
    service::ElevatedOutcome::Exited(code)
}

#[cfg(not(windows))]
fn run_elevated_restore_point() -> service::ElevatedOutcome {
    service::ElevatedOutcome::Unsupported
}

/// Cria um ponto de restauração do Windows (UAC). Fora do Windows: `unsupported`.
#[tauri::command]
async fn create_restore_point() -> Result<RestorePointDto, ErrorDto> {
    tauri::async_runtime::spawn_blocking(|| {
        service::restore_point_result(run_elevated_restore_point())
    })
    .await
    .map_err(join_error)
}

#[tauri::command]
fn list_volumes() -> Vec<MountedVolumeDto> {
    service::list_volumes(disk_cleanup_infrastructure::mounted_volumes())
}

#[tauri::command]
fn system_space() -> Vec<SpaceItemDto> {
    let env = SnapshotEnvironment::from_process();
    service::system_space(&FsSystemSpace::new(SpaceRoots::for_os(OS, &env)))
}

#[tauri::command]
fn report(session: State<'_, Session>) -> Result<ReportDto, ErrorDto> {
    service::report(&session, &SysinfoVolumeInfo)
}

/// Diálogo de impressão nativo (Windows: `window.print`; Linux: GTK; macOS:
/// `NSPrintOperation`). "Salvar como PDF" é uma das saídas do próprio diálogo.
#[tauri::command]
fn print_page(webview: Webview) -> Result<(), ErrorDto> {
    webview
        .print()
        .map_err(|e| ErrorDto::new("export_print").with("detail", e))
}

/// Grava o PNG onde o usuário escolher no "Salvar como". `Ok(None)` = cancelou.
/// A WebView não informa caminho: só bytes (validados como PNG) e nome sugerido.
#[tauri::command]
async fn save_png(app: AppHandle, request: Request<'_>) -> Result<Option<String>, ErrorDto> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(ErrorDto::new("export_not_png"));
    };
    export::validate_png(bytes)?;
    let name = export::suggested_png_name(
        request
            .headers()
            .get(FILE_NAME_HEADER)
            .and_then(|v| v.to_str().ok()),
    );
    let bytes = bytes.clone();
    let write_error = |e: &dyn std::fmt::Display| ErrorDto::new("export_write").with("detail", e);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(chosen) = app
            .dialog()
            .file()
            .set_file_name(&name)
            .add_filter("PNG", &["png"])
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = export::with_png_extension(&chosen.into_path().map_err(|e| write_error(&e))?);
        std::fs::write(&path, &bytes).map_err(|e| write_error(&e))?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(join_error)?
}

/// Grava JSON/CSV onde o usuário escolher no "Salvar como". `Ok(None)` = cancelou.
/// A WebView manda o formato, o nome sugerido e o texto; o caminho vem do diálogo.
#[tauri::command]
async fn save_text(
    app: AppHandle,
    format: String,
    file_name: String,
    content: String,
) -> Result<Option<String>, ErrorDto> {
    let format: export::TextFormat = format.parse()?;
    export::validate_text(format, &content)?;
    let name = export::suggested_text_name(Some(&file_name), format);
    let write_error = |e: &dyn std::fmt::Display| ErrorDto::new("export_write").with("detail", e);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(chosen) = app
            .dialog()
            .file()
            .set_file_name(&name)
            .add_filter(format.extension().to_uppercase(), &[format.extension()])
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path =
            export::with_text_extension(&chosen.into_path().map_err(|e| write_error(&e))?, format);
        std::fs::write(&path, content.as_bytes()).map_err(|e| write_error(&e))?;
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(join_error)?
}

/// Abre um JSON escolhido no diálogo "Abrir" e devolve o texto. `Ok(None)` = cancelou.
#[tauri::command]
async fn open_json(app: AppHandle) -> Result<Option<String>, ErrorDto> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(chosen) = app
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let path = chosen
            .into_path()
            .map_err(|e| ErrorDto::new("import_read").with("detail", e))?;
        export::read_import_json(&path).map(Some)
    })
    .await
    .map_err(join_error)?
}

fn update_error(e: impl ToString) -> ErrorDto {
    ErrorDto::new("update").with("detail", e.to_string())
}

fn slot(state: &PendingUpdate) -> std::sync::MutexGuard<'_, UpdateSlot> {
    state
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

async fn fetch_releases(url: &str) -> Result<String, ErrorDto> {
    let feed = |e: reqwest::Error| ErrorDto::new("update_feed").with("detail", e);
    reqwest::Client::builder()
        .user_agent(concat!("disk-cleanup/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(feed)?
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(feed)?
        .text()
        .await
        .map_err(feed)
}

#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
async fn check_update(
    app: AppHandle,
    state: State<'_, PendingUpdate>,
    beta: bool,
) -> Result<Option<UpdateInfoDto>, ErrorDto> {
    let feed = if beta {
        Some(fetch_releases(&releases_api_url()).await)
    } else {
        None
    };
    let url = manifest_url(beta, |_| feed.unwrap_or_else(|| Ok("[]".into())))?;
    let endpoint = Url::parse(&url).map_err(update_error)?;
    let found = app
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(update_error)?
        .build()
        .map_err(update_error)?
        .check()
        .await
        .map_err(update_error)?;
    let info = found.as_ref().map(|u| UpdateInfoDto {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: u.body.clone(),
        date: u.date.map(|d| d.to_string()),
    });
    *slot(&state) = UpdateSlot {
        update: found,
        bytes: None,
    };
    Ok(info)
}

#[tauri::command]
async fn download_update(app: AppHandle, state: State<'_, PendingUpdate>) -> Result<(), ErrorDto> {
    let update = slot(&state)
        .update
        .clone()
        .ok_or_else(|| ErrorDto::new("update_none"))?;
    let mut progress = DownloadProgress::default();
    let bytes = update
        .download(
            |chunk, total| {
                let _ = app.emit(UPDATE_EVENT, progress.add(chunk, total));
            },
            || {},
        )
        .await
        .map_err(update_error)?;
    slot(&state).bytes = Some(bytes);
    Ok(())
}

/// No Windows o instalador NSIS (modo passivo) encerra o app sozinho; nos
/// demais o processo é reiniciado já na versão nova.
#[tauri::command]
fn install_update(app: AppHandle, state: State<'_, PendingUpdate>) -> Result<(), ErrorDto> {
    let (update, bytes) = {
        let mut guard = slot(&state);
        match (guard.update.clone(), guard.bytes.take()) {
            (Some(u), Some(b)) => (u, b),
            _ => return Err(ErrorDto::new("update_not_downloaded")),
        }
    };
    update.install(bytes).map_err(update_error)?;
    app.restart()
}

pub fn run(context: tauri::Context<tauri::Wry>) {
    tauri::Builder::default()
        // Segunda execução foca a janela existente; o plugin precisa ser o primeiro.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(Session::default())
        .manage(Background::default())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let to_tray = window
                    .app_handle()
                    .state::<Background>()
                    .to_tray
                    .load(Ordering::Relaxed);
                if to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .manage(PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![
            system_info,
            run_survey,
            classify,
            check_rule,
            find_duplicates,
            find_tidy,
            volume_usage,
            set_background,
            build_plan,
            approve_plan,
            preview_tier,
            execute_tier,
            restore_from_trash,
            simulate_plan,
            system_space,
            list_volumes,
            create_restore_point,
            report,
            print_page,
            save_png,
            save_text,
            open_json,
            app_version,
            check_update,
            download_update,
            install_update
        ])
        .run(context)
        .expect("falha ao iniciar o Disk Cleanup");
}
