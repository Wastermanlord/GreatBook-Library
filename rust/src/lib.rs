use serde::Serialize;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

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
            app_quit
        ])
        .run(tauri::generate_context!())
        .expect("error while running GreatBook Library");
}
