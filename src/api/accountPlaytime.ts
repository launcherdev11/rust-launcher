import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { API_AUTH_CHANGED_EVENT, ensureValidAccessToken } from "./auth";
import { ApiError, apiFetch, getStoredAccessToken } from "./client";
import { STATS_UPDATED_EVENT, type UserStats } from "./stats";

type PendingPlaytime = {
  session_id: string;
  seconds: number;
};

export function getPlaytimeAccountId(token = getStoredAccessToken()): string | null {
  const payload = token?.split(".")[1];
  if (!payload) return null;
  try {
    const { sub } = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return typeof sub === "string" && sub.length > 0 ? sub : null;
  } catch {
    return null;
  }
}

let syncing = false;

async function syncAccountPlaytime() {
  if (syncing) return;
  const accountId = getPlaytimeAccountId();
  if (!accountId) return;

  syncing = true;
  try {
    const pending = await invoke<PendingPlaytime[]>("list_pending_account_playtime", { accountId });
    for (const { session_id, seconds } of pending) {
      if (getPlaytimeAccountId() !== accountId) return;
      const token = await ensureValidAccessToken();
      if (!token || getPlaytimeAccountId(token) !== accountId) return;

      try {
        const { stats } = await apiFetch<{ stats: UserStats }>("/stats/playtime", {
          method: "POST",
          body: JSON.stringify({ session_id, seconds }),
          signal: AbortSignal.timeout(20_000),
        }, token);
        if (stats?.user_id !== accountId) return;
        await invoke("acknowledge_account_playtime", { accountId, sessionId: session_id, seconds });
        if (getPlaytimeAccountId() === accountId) {
          window.dispatchEvent(new CustomEvent(STATS_UPDATED_EVENT, { detail: stats }));
        }
      } catch (error) {
        // A rejected session must not block other sessions in the queue.
        if (error instanceof ApiError && error.status === 400) continue;
        if (error instanceof ApiError && error.status === 401 && getPlaytimeAccountId() === accountId) {
          await ensureValidAccessToken({ force: true });
        }
        return;
      }
    }
  } catch (error) {
    console.warn("[Playtime] Failed to read or sync queued time", error);
  } finally {
    syncing = false;
  }
}

export function startAccountPlaytimeSync() {
  const sync = () => { void syncAccountPlaytime(); };
  const listener = listen("account-playtime-pending", sync);
  void listener.catch(error => console.warn("[Playtime] Failed to subscribe to checkpoints", error));
  const timer = window.setInterval(sync, 30_000);
  window.addEventListener(API_AUTH_CHANGED_EVENT, sync);
  window.addEventListener("online", sync);
  sync();

  return () => {
    window.clearInterval(timer);
    window.removeEventListener(API_AUTH_CHANGED_EVENT, sync);
    window.removeEventListener("online", sync);
    void listener.then(unlisten => unlisten(), () => {});
  };
}
