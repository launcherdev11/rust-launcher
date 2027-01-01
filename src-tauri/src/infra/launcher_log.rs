use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::{SecondsFormat, Utc};

const MAX_BYTES: u64 = 512 * 1024;
static WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Copy, Clone, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum FailureReason {
    Unknown,
    PermissionDenied,
    WriteDenied,
    FileNotFound,
    DiskFull,
    ReadOnly,
    TimedOut,
    Network,
    RequestRejected,
    InvalidData,
    IncompleteDownload,
    ChecksumMismatch,
    AlreadyRunning,
    IncompatibleVersion,
    SignInRequired,
    ScriptType,
    ScriptReference,
    ScriptSyntax,
    Panic,
    Cancelled,
}

impl FailureReason {
    pub(crate) fn from_io(error: &io::Error) -> Self {
        match error.kind() {
            io::ErrorKind::PermissionDenied => Self::PermissionDenied,
            io::ErrorKind::NotFound => Self::FileNotFound,
            io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => Self::DiskFull,
            io::ErrorKind::ReadOnlyFilesystem => Self::ReadOnly,
            io::ErrorKind::TimedOut => Self::TimedOut,
            io::ErrorKind::InvalidData => Self::InvalidData,
            _ => Self::Unknown,
        }
    }

    pub(crate) fn from_write(error: &io::Error) -> Self {
        if error.kind() == io::ErrorKind::PermissionDenied {
            Self::WriteDenied
        } else {
            Self::from_io(error)
        }
    }

    pub(crate) fn from_request(error: &reqwest::Error) -> Self {
        if error.is_timeout() {
            Self::TimedOut
        } else if error.is_connect() || error.is_body() {
            Self::Network
        } else {
            Self::Unknown
        }
    }

    pub(crate) fn from_status(status: u16) -> Self {
        match status {
            401 => Self::SignInRequired,
            403 => Self::PermissionDenied,
            404 | 410 => Self::FileNotFound,
            408 | 504 => Self::TimedOut,
            _ => Self::RequestRejected,
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Unknown => "cause unknown",
            Self::PermissionDenied => "permission denied",
            Self::WriteDenied => "write permission denied",
            Self::FileNotFound => "file not found",
            Self::DiskFull => "not enough disk space",
            Self::ReadOnly => "read-only filesystem",
            Self::TimedOut => "operation timed out",
            Self::Network => "network connection failed",
            Self::RequestRejected => "request rejected",
            Self::InvalidData => "invalid file or data",
            Self::IncompleteDownload => "incomplete download",
            Self::ChecksumMismatch => "file checksum mismatch",
            Self::AlreadyRunning => "game already running",
            Self::IncompatibleVersion => "incompatible version",
            Self::SignInRequired => "authentication required",
            Self::ScriptType => "script type error",
            Self::ScriptReference => "undefined script reference",
            Self::ScriptSyntax => "script syntax error",
            Self::Panic => "unhandled native panic",
            Self::Cancelled => "operation cancelled",
        }
    }
}

fn log_path() -> io::Result<PathBuf> {
    let exe = std::env::current_exe()?;
    #[cfg(target_os = "linux")]
    let exe = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute() && p.is_file())
        .unwrap_or(exe);
    Ok(exe.with_file_name("launcher.log"))
}

fn append_failure(
    path: &Path,
    component: &'static str,
    step: &'static str,
    reason: FailureReason,
) -> io::Result<()> {
    let time = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let line = format!("{time}  {component}: {step} failed ({})\n", reason.label());
    if let Ok(meta) = path.metadata() {
        if meta.len().saturating_add(line.len() as u64) > MAX_BYTES {
            fs::rename(path, path.with_file_name("launcher.previous.log"))?;
        }
    }
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?
        .write_all(line.as_bytes())
}

pub(crate) fn record(component: &'static str, step: &'static str, reason: FailureReason) {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if let Ok(path) = log_path() {
        let _ = append_failure(&path, component, step, reason);
    }
}

pub(crate) fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Ok(_guard) = WRITE_LOCK.try_lock() {
            if let Ok(path) = log_path() {
                let _ = append_failure(&path, "launcher", "native runtime", FailureReason::Panic);
            }
        }
        previous(info);
    }));
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum UiFailure {
    Render,
    Script,
    Promise,
    UpdateCheck,
    UpdateInstall,
}

#[tauri::command]
pub(crate) fn record_ui_failure(failure: UiFailure, reason: Option<FailureReason>) {
    let (component, step) = match failure {
        UiFailure::Render => ("interface", "rendering a tab"),
        UiFailure::Script => ("interface", "script execution"),
        UiFailure::Promise => ("interface", "asynchronous operation"),
        UiFailure::UpdateCheck => ("updater", "checking for updates"),
        UiFailure::UpdateInstall => ("updater", "applying an update"),
    };
    record(component, step, reason.unwrap_or(FailureReason::Unknown));
}

#[tauri::command]
pub(crate) async fn open_launcher_log() -> Result<(), ()> {
    let path = log_path().map_err(|_| ())?;
    {
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        if !path.is_file() {
            fs::File::create_new(&path).map_err(|_| ())?;
        }
    }
    open::that(path).map_err(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ui_failure_rejects_arbitrary_text() {
        assert!(
            serde_json::from_str::<UiFailure>(r#""https://example.invalid/?token=test""#).is_err()
        );
        assert!(serde_json::from_str::<UiFailure>(r#""update_check""#).is_ok());
        assert!(serde_json::from_str::<FailureReason>(r#""permission_denied""#).is_ok());
        assert!(
            serde_json::from_str::<FailureReason>(r#""write failed: /private/secret""#).is_err()
        );
    }

    #[test]
    fn failures_append_and_rotate_next_to_the_log() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&dir).unwrap();
        let path = dir.join("launcher.log");
        let private_detail =
            "C:\\Users\\private https://example.invalid/?token=secret\ninjected line";
        for (kind, expected) in [
            (io::ErrorKind::PermissionDenied, "write permission denied"),
            (io::ErrorKind::NotFound, "file not found"),
            (io::ErrorKind::Other, "cause unknown"),
        ] {
            let error = io::Error::new(kind, private_detail);
            append_failure(
                &path,
                "settings",
                "saving settings",
                FailureReason::from_write(&error),
            )
            .unwrap();
            let lines = fs::read_to_string(&path).unwrap();
            let last = lines.lines().last().unwrap();
            let (timestamp, event) = last.split_once("  ").unwrap();
            assert!(chrono::DateTime::parse_from_rfc3339(timestamp).is_ok());
            assert_eq!(
                event,
                format!("settings: saving settings failed ({expected})")
            );
        }
        let lines = fs::read_to_string(&path).unwrap();
        assert_eq!(lines.lines().count(), 3);
        let previous = dir.join("launcher.previous.log");
        for _ in 0..2 {
            OpenOptions::new()
                .write(true)
                .open(&path)
                .unwrap()
                .set_len(MAX_BYTES)
                .unwrap();
            append_failure(
                &path,
                "interface",
                "rendering a tab",
                FailureReason::ScriptType,
            )
            .unwrap();
            assert_eq!(previous.metadata().unwrap().len(), MAX_BYTES);
            assert_eq!(fs::read_to_string(&path).unwrap().lines().count(), 1);
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
