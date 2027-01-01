use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::app::paths::resolve_file_path;

#[derive(Default)]
pub struct PendingMrpacks(Mutex<Vec<String>>);

pub fn is_mrpack_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("mrpack"))
}

pub fn mrpacks_from_args(args: impl IntoIterator<Item = String>) -> impl Iterator<Item = PathBuf> {
    args.into_iter().filter_map(|arg| {
        let arg = arg.trim();
        let arg = arg
            .strip_prefix('"')
            .and_then(|s| s.strip_suffix('"'))
            .unwrap_or(arg);
        if arg.is_empty() || arg.starts_with('-') {
            return None;
        }
        resolve_file_path(arg)
            .ok()
            .filter(|path| is_mrpack_path(path))
    })
}

pub fn queue_mrpacks(app: &AppHandle, paths: impl IntoIterator<Item = PathBuf>) {
    let pending = app.state::<PendingMrpacks>();
    let mut paths = paths.into_iter().peekable();
    if paths.peek().is_none() {
        return;
    }
    pending
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .extend(paths.map(|path| path.to_string_lossy().into_owned()));
    let _ = app.emit_to("main", "mrpack-open-request", ());
}

#[tauri::command]
pub fn take_pending_mrpacks(pending: State<'_, PendingMrpacks>) -> Vec<String> {
    std::mem::take(&mut *pending.0.lock().unwrap_or_else(|e| e.into_inner()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_all_packs_after_options_and_decodes_file_urls() {
        let first = std::env::temp_dir().join("Мой пак #1.MRPACK");
        let url = url::Url::from_file_path(&first).unwrap();
        let args = [
            "launcher",
            "--option",
            "",
            "readme.txt",
            url.as_str(),
            "\"second.mrpack\"",
        ];
        let paths: Vec<_> = mrpacks_from_args(args.map(str::to_owned)).collect();
        assert_eq!(paths, [first, PathBuf::from("second.mrpack")]);
    }
}
