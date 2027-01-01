use std::fs;
use std::io::{self, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

static WRITE_SEQ: AtomicU64 = AtomicU64::new(0);
static WRITE_LOCK: Mutex<()> = Mutex::new(());

pub fn write_atomic(path: &Path, data: impl AsRef<[u8]>) -> Result<(), String> {
    write_atomic_io(path, data).map_err(|e| e.to_string())
}

pub(crate) fn write_atomic_io(path: &Path, data: impl AsRef<[u8]>) -> io::Result<()> {
    write_atomic_inner(path, data.as_ref(), false)
}

pub fn write_atomic_private(path: &Path, data: impl AsRef<[u8]>) -> Result<(), String> {
    write_atomic_inner(path, data.as_ref(), true).map_err(|e| e.to_string())
}

fn create_file(path: &Path, private: bool) -> std::io::Result<fs::File> {
    #[cfg(unix)]
    if private {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let file = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(path)?;
        file.set_permissions(fs::Permissions::from_mode(0o600))?;
        return Ok(file);
    }
    #[cfg(not(unix))]
    let _ = private;
    fs::File::create(path)
}

fn copy_backup(src: &Path, dst: &Path, private: bool) -> std::io::Result<()> {
    #[cfg(unix)]
    if private {
        let mut reader = fs::File::open(src)?;
        let mut writer = create_file(dst, true)?;
        std::io::copy(&mut reader, &mut writer)?;
        writer.sync_all()?;
        return Ok(());
    }
    #[cfg(not(unix))]
    let _ = private;
    fs::copy(src, dst)?;
    Ok(())
}

fn write_atomic_inner(path: &Path, data: &[u8], private: bool) -> io::Result<()> {
    let parent = path.parent().ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("Некорректный путь для записи: {}", path.display()),
        )
    })?;
    fs::create_dir_all(parent).map_err(|e| {
        io::Error::new(
            e.kind(),
            format!("Не удалось создать папку {}: {e}", parent.display()),
        )
    })?;

    let file_name = path.file_name().ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("Некорректное имя файла: {}", path.display()),
        )
    })?;
    let tmp_name = format!(
        ".{}.tmp-{}-{}",
        file_name.to_string_lossy(),
        std::process::id(),
        WRITE_SEQ.fetch_add(1, Ordering::Relaxed)
    );
    let tmp_path = parent.join(tmp_name);

    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());

    let write_tmp = || -> std::io::Result<()> {
        let mut file = create_file(&tmp_path, private)?;
        file.write_all(data)?;
        file.sync_all()
    };
    if let Err(e) = write_tmp() {
        let _ = fs::remove_file(&tmp_path);
        return Err(io::Error::new(
            e.kind(),
            format!(
                "Не удалось записать временный файл {}: {e}",
                tmp_path.display()
            ),
        ));
    }

    if path.is_file() && has_content(path) {
        let _ = copy_backup(path, &backup_path_for(path), private);
    }

    if let Err(e) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(io::Error::new(
            e.kind(),
            format!("Не удалось заменить {}: {e}", path.display()),
        ));
    }

    Ok(())
}

fn has_content(path: &Path) -> bool {
    fs::metadata(path).map(|m| m.len() > 0).unwrap_or(false)
}

pub fn backup_path_for(path: &Path) -> std::path::PathBuf {
    let mut bak = path.as_os_str().to_owned();
    bak.push(".bak");
    std::path::PathBuf::from(bak)
}

pub fn read_to_string_with_backup(path: &Path) -> Option<String> {
    if let Ok(text) = fs::read_to_string(path) {
        if !text.trim().is_empty() {
            return Some(text);
        }
    }
    let bak = backup_path_for(path);
    fs::read_to_string(bak)
        .ok()
        .filter(|t| !t.trim().is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concurrent_writes_leave_valid_file_and_backup() {
        let dir = std::env::temp_dir().join(format!("fs_atomic_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("config.json");
        write_atomic(&path, "{\"v\":0}").unwrap();

        let handles: Vec<_> = (1..=16)
            .map(|i| {
                let path = path.clone();
                std::thread::spawn(move || write_atomic(&path, format!("{{\"v\":{i}}}")).unwrap())
            })
            .collect();
        for h in handles {
            h.join().unwrap();
        }

        let main = fs::read_to_string(&path).unwrap();
        let bak = fs::read_to_string(backup_path_for(&path)).unwrap();
        assert!(serde_json::from_str::<serde_json::Value>(&main).is_ok());
        assert!(serde_json::from_str::<serde_json::Value>(&bak).is_ok());
        let leftovers = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp-"))
            .count();
        assert_eq!(leftovers, 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn private_write_sets_owner_only_permissions() {
        use std::os::unix::fs::PermissionsExt;

        let dir = std::env::temp_dir().join(format!("fs_atomic_priv_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("secrets.vault");
        write_atomic_private(&path, b"first").unwrap();
        write_atomic_private(&path, b"second").unwrap();

        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        let bak_mode = fs::metadata(backup_path_for(&path))
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600);
        assert_eq!(bak_mode, 0o600);
        let _ = fs::remove_dir_all(&dir);
    }
}
