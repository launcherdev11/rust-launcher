use std::sync::OnceLock;

#[cfg(debug_assertions)]
fn load_dotenv_walking_up(start: &std::path::Path) {
    let mut dir = start.to_path_buf();
    for _ in 0..16 {
        let cand = dir.join(".env");
        if cand.is_file() {
            let _ = dotenvy::from_path_override(&cand);
            return;
        }
        if !dir.pop() {
            break;
        }
    }
}

pub fn load_dotenv_files() {
    static LOADED: OnceLock<()> = OnceLock::new();
    LOADED.get_or_init(load_dotenv_files_once);
}

#[cfg(debug_assertions)]
fn load_dotenv_files_once() {
    use std::path::PathBuf;

    if let Ok(cwd) = std::env::current_dir() {
        load_dotenv_walking_up(&cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            load_dotenv_walking_up(dir);
        }
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let fixed = [
        PathBuf::from(".env"),
        PathBuf::from("../.env"),
        PathBuf::from("src-tauri/.env"),
        manifest_dir.join(".env"),
        manifest_dir.join("../.env"),
    ];
    for p in fixed {
        if p.is_file() {
            let _ = dotenvy::from_path_override(&p);
        }
    }
}

#[cfg(not(debug_assertions))]
fn load_dotenv_files_once() {
    if let Ok(data_dir) = crate::app::paths::launcher_data_dir() {
        let env_file = data_dir.join(".env");
        if env_file.is_file() {
            let _ = dotenvy::from_path(&env_file);
        }
    }
}

