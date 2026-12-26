use serde::Serialize;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Serialize)]
struct AppInfo {
    version: &'static str,
    platform: &'static str,
}

#[derive(Serialize)]
struct DiagnosticsState {
    app_data_path: String,
    content_files: usize,
    content_bytes: u64,
}

#[tauri::command]
fn get_app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        platform: if cfg!(target_os = "android") {
            "android"
        } else if cfg!(target_os = "windows") {
            "windows"
        } else if cfg!(target_os = "linux") {
            "linux"
        } else {
            "other"
        },
    }
}

fn safe_relative_path(relative: &str) -> Result<PathBuf, String> {
    let clean = relative.trim().replace('\\', "/");
    if clean.is_empty() || clean.contains('\0') {
        return Err("Ruta vacía o inválida".to_string());
    }
    let mut path = PathBuf::new();
    for segment in clean.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." {
            if segment == ".." {
                return Err("Ruta fuera del directorio permitido".to_string());
            }
            continue;
        }
        path.push(segment);
    }
    Ok(path)
}

fn app_data_file(app: &AppHandle, folder: &str, relative: &str) -> Result<PathBuf, String> {
    let relative = safe_relative_path(relative)?;
    let mut root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    root.push(folder);
    root.push(relative);
    Ok(root)
}

fn sanitize_storage_key(key: &str) -> String {
    key.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

#[tauri::command]
fn storage_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    let file = app_data_file(&app, "storage", &format!("{}.json", sanitize_storage_key(&key)))?;
    match std::fs::read_to_string(file) {
        Ok(value) => Ok(Some(value)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn storage_set(app: AppHandle, key: String, value: String) -> Result<(), String> {
    let file = app_data_file(&app, "storage", &format!("{}.json", sanitize_storage_key(&key)))?;
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    std::fs::write(file, value).map_err(|error| error.to_string())
}

#[tauri::command]
fn storage_remove(app: AppHandle, key: String) -> Result<(), String> {
    let file = app_data_file(&app, "storage", &format!("{}.json", sanitize_storage_key(&key)))?;
    match std::fs::remove_file(file) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn content_read(app: AppHandle, file: String) -> Result<Option<String>, String> {
    let path = app_data_file(&app, "content", &file)?;
    match std::fs::read_to_string(path) {
        Ok(value) => Ok(Some(value)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn content_write(app: AppHandle, file: String, content: String) -> Result<(), String> {
    let path = app_data_file(&app, "content", &file)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let temporary = path.with_extension("tmp");
    std::fs::write(&temporary, content).map_err(|error| error.to_string())?;
    std::fs::rename(temporary, path).map_err(|error| error.to_string())
}

#[tauri::command]
fn content_clear_cache(app: AppHandle) -> Result<(), String> {
    let root = app_data_file(&app, "content", "placeholder")?
        .parent()
        .map(PathBuf::from)
        .ok_or_else(|| "No se pudo resolver la caché".to_string())?;
    match std::fs::remove_dir_all(root) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn content_stats(root: &std::path::Path) -> (usize, u64) {
    let mut files = 0;
    let mut bytes = 0;
    let Ok(entries) = std::fs::read_dir(root) else { return (files, bytes) };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let (nested_files, nested_bytes) = content_stats(&path);
            files += nested_files;
            bytes += nested_bytes;
        } else if let Ok(metadata) = entry.metadata() {
            files += 1;
            bytes += metadata.len();
        }
    }
    (files, bytes)
}

#[tauri::command]
fn diagnostics_state(app: AppHandle) -> Result<DiagnosticsState, String> {
    let app_data = app.path().app_data_dir().map_err(|error| error.to_string())?;
    let content = app_data.join("content");
    let (content_files, content_bytes) = content_stats(&content);
    Ok(DiagnosticsState {
        app_data_path: app_data.to_string_lossy().into_owned(),
        content_files,
        content_bytes,
    })
}

#[tauri::command]
fn backup_export(app: AppHandle, snapshot: String) -> Result<String, String> {
    let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_secs();
    let path = root.join(format!("greatbook-backup-{}.json", timestamp));
    let temporary = path.with_extension("tmp");
    std::fs::write(&temporary, snapshot).map_err(|error| error.to_string())?;
    std::fs::rename(&temporary, &path).map_err(|error| error.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[derive(Clone, Serialize)]
struct DesktopUpdateProgress {
    stage: &'static str,
    percent: u8,
    downloaded: u64,
    total: u64,
    message: String,
}

fn emit_desktop_progress(app: &AppHandle, progress: DesktopUpdateProgress) {
    let _ = app.emit("desktop-update-progress", progress);
}

#[cfg(not(target_os = "android"))]
fn allowed_update_url(url: &str) -> bool {
    url.starts_with("https://github.com/")
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/")
}

#[cfg(not(target_os = "android"))]
fn download_with_progress(
    app: &AppHandle,
    url: &str,
    dest: &std::path::Path,
    total_bytes: u64,
) -> Result<u64, String> {
    let mut cmd = if cfg!(target_os = "windows") {
        let mut c = std::process::Command::new("curl.exe");
        c.args(["-L", "--fail", "--silent", "--show-error", "-o"])
            .arg(dest)
            .arg(url);
        c
    } else {
        let mut c = std::process::Command::new("curl");
        c.args(["-L", "--fail", "--silent", "--show-error", "-o"])
            .arg(dest)
            .arg(url);
        c
    };

    let mut child = match cmd.spawn() {
        Ok(ch) => ch,
        Err(_err) => {
            #[cfg(target_os = "windows")]
            {
                let script = format!(
                    "$ProgressPreference = 'SilentlyContinue'; Invoke-WebRequest -Uri '{}' -OutFile '{}'",
                    url.replace('\'', "''"),
                    dest.to_string_lossy().replace('\'', "''")
                );
                std::process::Command::new("powershell")
                    .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
                    .spawn()
                    .map_err(|e| format!("No se pudo iniciar la descarga: {e}"))?
            }
            #[cfg(not(target_os = "windows"))]
            {
                return Err(format!("No se encontró curl para descargar: {_err}"));
            }
        }
    };

    loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if !status.success() {
                return Err(format!("La descarga falló (código {})", status.code().unwrap_or(-1)));
            }
            break;
        }
        let downloaded = std::fs::metadata(dest).map(|m| m.len()).unwrap_or(0);
        let pct = if total_bytes > 0 {
            ((downloaded.saturating_mul(100)) / total_bytes).min(99) as u8
        } else {
            0
        };
        emit_desktop_progress(
            app,
            DesktopUpdateProgress {
                stage: "downloading",
                percent: pct,
                downloaded,
                total: total_bytes,
                message: "Descargando actualización...".to_string(),
            },
        );
        std::thread::sleep(std::time::Duration::from_millis(220));
    }

    let final_size = std::fs::metadata(dest).map(|m| m.len()).unwrap_or(0);
    if final_size < 512_000 {
        return Err("El archivo descargado está vacío o incompleto.".to_string());
    }
    Ok(final_size)
}

#[tauri::command]
fn install_desktop_update(app: AppHandle, url: String, total_bytes: Option<u64>) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let _ = (app, url, total_bytes);
        Err("En Android usa el instalador nativo.".to_string())
    }

    #[cfg(not(target_os = "android"))]
    {
        if !allowed_update_url(&url) {
            return Err("URL de actualización no permitida.".to_string());
        }

        let expected = total_bytes.unwrap_or(0);
        let app_clone = app.clone();

        std::thread::spawn(move || {
            let result: Result<(), String> = (|| {
                emit_desktop_progress(
                    &app_clone,
                    DesktopUpdateProgress {
                        stage: "downloading",
                        percent: 0,
                        downloaded: 0,
                        total: expected,
                        message: "Conectando con GitHub...".to_string(),
                    },
                );

                #[cfg(target_os = "linux")]
                let target_path = std::env::var_os("APPIMAGE")
                    .map(PathBuf::from)
                    .filter(|p| p.exists())
                    .or_else(|| std::env::current_exe().ok())
                    .ok_or_else(|| "No se pudo localizar el ejecutable actual.".to_string())?;

                #[cfg(not(target_os = "linux"))]
                let target_path = std::env::current_exe()
                    .map_err(|e| format!("No se pudo localizar el ejecutable actual: {e}"))?;

                let parent = target_path
                    .parent()
                    .ok_or_else(|| "Directorio del ejecutable inválido.".to_string())?;
                let temp_path = parent.join(".greatbook-update.tmp");
                let _ = std::fs::remove_file(&temp_path);

                let final_size = download_with_progress(&app_clone, &url, &temp_path, expected)?;

                emit_desktop_progress(
                    &app_clone,
                    DesktopUpdateProgress {
                        stage: "installing",
                        percent: 100,
                        downloaded: final_size,
                        total: final_size,
                        message: "Aplicando actualización y reiniciando...".to_string(),
                    },
                );

                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    std::fs::set_permissions(&temp_path, std::fs::Permissions::from_mode(0o755))
                        .map_err(|e| format!("No se pudieron asignar permisos: {e}"))?;
                    std::fs::rename(&temp_path, &target_path)
                        .map_err(|e| format!("No se pudo reemplazar el ejecutable: {e}"))?;
                    std::process::Command::new(&target_path)
                        .spawn()
                        .map_err(|e| format!("Actualizado, pero no se pudo reiniciar: {e}"))?;
                    app_clone.exit(0);
                }

                #[cfg(target_os = "windows")]
                {
                    let new_exe = parent.join(".greatbook-update.new.exe");
                    let _ = std::fs::remove_file(&new_exe);
                    std::fs::rename(&temp_path, &new_exe)
                        .map_err(|e| format!("No se pudo preparar el ejecutable: {e}"))?;

                    let cmd_script = parent.join(".greatbook-apply-update.cmd");
                    let target_str = target_path.to_string_lossy().replace('"', "");
                    let new_str = new_exe.to_string_lossy().replace('"', "");
                    let bat_str = cmd_script.to_string_lossy().replace('"', "");
                    let script_body = format!(
                        "@echo off\r\nping 127.0.0.1 -n 3 > nul\r\nmove /Y \"{}\" \"{}\"\r\nstart \"\" \"{}\"\r\ndel \"%~f0\"\r\n",
                        new_str, target_str, target_str
                    );
                    std::fs::write(&cmd_script, script_body)
                        .map_err(|e| format!("No se pudo escribir script de actualización: {e}"))?;

                    std::process::Command::new("cmd")
                        .args(["/C", "start", "", "/MIN", &bat_str])
                        .spawn()
                        .map_err(|e| format!("No se pudo lanzar el reemplazo en Windows: {e}"))?;
                    app_clone.exit(0);
                }

                Ok(())
            })();

            if let Err(err) = result {
                emit_desktop_progress(
                    &app_clone,
                    DesktopUpdateProgress {
                        stage: "error",
                        percent: 0,
                        downloaded: 0,
                        total: 0,
                        message: err,
                    },
                );
            }
        });

        Ok(())
    }
}

#[tauri::command]
fn app_quit(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            storage_get,
            storage_set,
            storage_remove,
            content_read,
            content_write,
            content_clear_cache,
            diagnostics_state,
            backup_export,
            install_desktop_update,
            app_quit
        ])
        .run(tauri::generate_context!())
        .expect("error while running GreatBook Library");
}
