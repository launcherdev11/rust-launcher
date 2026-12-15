import { listen } from "@tauri-apps/api/event";
import { ApiError, apiFetch, getStoredAccessToken } from "./client";
import { ensureValidAccessToken } from "./auth";
import { getPlaytimeAccountId } from "./accountPlaytime";

type Sample = {
  pid: number;
  phase: "start" | "tick" | "finish";
  elapsed: number;
  accountId?: string | null;
  game?: Record<string, number>;
};

export function listenRankedGame() {
  let active: { pid: number; owner: string; run: string } | null = null;
  let sending = Promise.resolve();
  return listen<Sample>("ranked-game", ({ payload }) => {
    const owner = getPlaytimeAccountId();
    if (payload.phase === "start") {
      active = owner && payload.accountId === owner
        ? { owner, pid: payload.pid, run: crypto.randomUUID() }
        : null;
    }
    const session = active;
    if (!session || session.pid !== payload.pid) return;
    if (payload.phase === "finish" || owner !== session.owner) active = null;
    if (owner !== session.owner) return;
    sending = sending.then(async () => {
      let refreshToken = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (getPlaytimeAccountId(getStoredAccessToken()) !== session.owner) return;
        const token = await ensureValidAccessToken({ force: refreshToken });
        if (!token || getPlaytimeAccountId(token) !== session.owner) return;
        try {
          await apiFetch("/stats/ranked-session", {
            method: "POST",
            body: JSON.stringify({ run: session.run, phase: payload.phase, elapsed: payload.elapsed, game: payload.game }),
            signal: AbortSignal.timeout(10_000),
          }, token);
          return;
        } catch (error) {
          refreshToken = error instanceof ApiError && error.status === 401;
          if (attempt || (error instanceof ApiError && error.status < 500 && !refreshToken)) {
            throw error;
          }
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }
    }).catch(error => {
      console.warn(`[Ranked session] Failed to send ${payload.phase}`, error);
    });
  });
}
