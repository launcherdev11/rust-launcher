use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Instant,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

use crate::{
    app::paths::launcher_data_dir,
    infra::fs_atomic::{backup_path_for, write_atomic},
    models::events::{PlaytimeUpdatedPayload, EVENT_PLAYTIME_UPDATED},
};

use super::profiles::add_play_time_seconds_to_profile;

static ACTIVE: Mutex<Option<PlaytimeSession>> = Mutex::new(None);
static PENDING: Mutex<()> = Mutex::new(());

struct PlaytimeSession {
    id: Uuid,
    profile_id: Option<String>,
    account_id: Option<Uuid>,
    started: Instant,
    profile_saved: u64,
    account_saved: u64,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct PendingPlaytime {
    session_id: Uuid,
    account_id: Uuid,
    seconds: u64,
}

fn read_pending(path: &Path) -> Result<BTreeMap<Uuid, PendingPlaytime>, String> {
    let read =
        |path: &Path| -> Result<_, io::Error> { Ok(serde_json::from_slice(&fs::read(path)?)?) };
    match read(path) {
        Ok(data) => Ok(data),
        Err(primary) => match read(&backup_path_for(path)) {
            Ok(data) => Ok(data),
            Err(error)
                if primary.kind() == io::ErrorKind::NotFound
                    && error.kind() == io::ErrorKind::NotFound =>
            {
                Ok(BTreeMap::new())
            }
            Err(error) => Err(format!(
                "Не удалось прочитать очередь игрового времени: {primary} ({error})"
            )),
        },
    }
}

fn pending_path() -> Result<PathBuf, String> {
    Ok(launcher_data_dir()?.join("pending_account_playtime.json"))
}

fn save_checkpoint(entry: PendingPlaytime) -> Result<(), String> {
    let _guard = PENDING.lock().map_err(|error| error.to_string())?;
    let path = pending_path()?;
    let mut pending = read_pending(&path)?;
    pending.insert(entry.session_id, entry);
    write_atomic(
        &path,
        serde_json::to_vec(&pending).map_err(|error| error.to_string())?,
    )
}

#[tauri::command]
pub(crate) fn list_pending_account_playtime(
    account_id: Uuid,
) -> Result<Vec<PendingPlaytime>, String> {
    let _guard = PENDING.lock().map_err(|error| error.to_string())?;
    let pending = read_pending(&pending_path()?)?;
    Ok(pending
        .into_values()
        .filter(|entry| entry.account_id == account_id)
        .collect())
}

#[tauri::command]
pub(crate) fn acknowledge_account_playtime(
    account_id: Uuid,
    session_id: Uuid,
    seconds: u64,
) -> Result<(), String> {
    let _guard = PENDING.lock().map_err(|error| error.to_string())?;
    let path = pending_path()?;
    let mut pending = read_pending(&path)?;
    if pending
        .get(&session_id)
        .is_some_and(|entry| entry.account_id == account_id && entry.seconds <= seconds)
    {
        pending.remove(&session_id);
        write_atomic(
            &path,
            serde_json::to_vec(&pending).map_err(|error| error.to_string())?,
        )?;
    }
    Ok(())
}

pub(crate) fn start(profile_id: Option<String>, account_id: Option<Uuid>) -> Uuid {
    let mut active = ACTIVE.lock().unwrap_or_else(|error| error.into_inner());
    let id = Uuid::new_v4();
    *active = Some(PlaytimeSession {
        id,
        profile_id,
        account_id,
        started: Instant::now(),
        profile_saved: 0,
        account_saved: 0,
    });
    id
}

impl PlaytimeSession {
    fn save(&mut self, app: &AppHandle) {
        let seconds = self.started.elapsed().as_secs();
        if let Some(account_id) = self.account_id.filter(|_| seconds > self.account_saved) {
            match save_checkpoint(PendingPlaytime {
                session_id: self.id,
                account_id,
                seconds,
            }) {
                Ok(()) => {
                    self.account_saved = seconds;
                    let _ = app.emit("account-playtime-pending", ());
                }
                Err(error) => eprintln!("[Playtime] account checkpoint failed: {error}"),
            }
        }
        if let Some(profile_id) = self
            .profile_id
            .as_ref()
            .filter(|_| seconds > self.profile_saved)
        {
            let delta_seconds = seconds - self.profile_saved;
            match add_play_time_seconds_to_profile(profile_id, delta_seconds) {
                Ok(total_seconds) => {
                    self.profile_saved = seconds;
                    let _ = app.emit(
                        EVENT_PLAYTIME_UPDATED,
                        PlaytimeUpdatedPayload {
                            profile_id: profile_id.clone(),
                            delta_seconds,
                            total_seconds,
                        },
                    );
                }
                Err(error) => eprintln!("[Playtime] profile checkpoint failed: {error}"),
            }
        }
    }
}

pub(crate) fn checkpoint(app: &AppHandle, id: Uuid) {
    let mut active = ACTIVE.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(session) = active.as_mut().filter(|session| session.id == id) {
        session.save(app);
    }
}

pub(crate) fn finish(app: &AppHandle, id: Option<Uuid>) {
    let mut active = ACTIVE.lock().unwrap_or_else(|error| error.into_inner());
    if active
        .as_ref()
        .is_some_and(|session| id.is_none_or(|id| session.id == id))
    {
        if let Some(mut session) = active.take() {
            session.save(app);
        }
    }
}
