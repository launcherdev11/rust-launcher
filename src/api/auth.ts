import {
  ApiError,
  apiFetch,
  clearApiSession,
  getStoredAccessToken,
  getStoredRefreshToken,
  persistApiSession,
} from "./client";

export type AuthTokens = {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
};

export type PlatformUser = {
  id: string;
  nickname: string;
  email?: string | null;
  is_sponsor?: boolean;
  skin_provider?: "ely" | "minecraft" | null;
  ely_username?: string | null;
  ely_uuid?: string | null;
  mc_uuid?: string | null;
};

export const API_AUTH_CHANGED_EVENT = "mc16launcher:api-auth-changed";
export const API_NICKNAME_KEY = "mc16launcher:api_nickname_v1";

export async function registerAccount(input: {
  nickname: string;
  email: string;
  password: string;
  verification_code?: string;
}): Promise<AuthTokens> {
  return apiFetch<AuthTokens>(
    "/auth/register",
    { method: "POST", body: JSON.stringify(input) },
    null,
  );
}

export async function fetchEmailVerificationStatus(): Promise<{
  required: boolean;
  ttl_secs: number;
}> {
  return apiFetch("/auth/email/status", { method: "GET" }, null);
}

export async function sendEmailVerificationCode(email: string): Promise<{
  success: boolean;
  ttl_secs: number;
}> {
  return apiFetch(
    "/auth/email/send-code",
    { method: "POST", body: JSON.stringify({ email }) },
    null,
  );
}

export async function requestPasswordReset(email: string): Promise<{
  success: boolean;
  ttl_secs: number;
}> {
  return apiFetch(
    "/auth/password/forgot",
    { method: "POST", body: JSON.stringify({ email }) },
    null,
  );
}

export async function resetPasswordAndPersist(input: {
  email: string;
  code: string;
  new_password: string;
}): Promise<PlatformUser> {
  const tokens = await apiFetch<AuthTokens>(
    "/auth/password/reset",
    { method: "POST", body: JSON.stringify(input) },
    null,
  );
  persistApiSession(tokens.access_token, tokens.refresh_token);
  const me = await fetchMe(tokens.access_token);
  persistNickname(me.nickname);
  return me;
}

export async function changePassword(
  input: { current_password: string; new_password: string },
  accessToken?: string,
): Promise<void> {
  const tokens = await apiFetch<AuthTokens>(
    "/auth/password/change",
    { method: "POST", body: JSON.stringify(input) },
    accessToken,
  );
  persistApiSession(tokens.access_token, tokens.refresh_token);
}

export async function loginAccount(input: {
  login: string;
  password: string;
}): Promise<AuthTokens> {
  return apiFetch<AuthTokens>(
    "/auth/login",
    { method: "POST", body: JSON.stringify(input) },
    null,
  );
}

export async function refreshSession(refreshToken: string): Promise<AuthTokens> {
  return apiFetch<AuthTokens>(
    "/auth/refresh",
    { method: "POST", body: JSON.stringify({ refresh_token: refreshToken }) },
    null,
  );
}

export async function logoutAccount(accessToken?: string): Promise<void> {
  const token = accessToken ?? getStoredAccessToken();
  if (!token) {
    clearApiSession();
    return;
  }
  try {
    await apiFetch("/auth/logout", { method: "POST" }, token);
  } finally {
    clearApiSession();
  }
}

export async function fetchMe(accessToken?: string): Promise<PlatformUser> {
  return apiFetch<PlatformUser>("/me", { method: "GET" }, accessToken);
}

export async function updateNickname(
  nickname: string,
  accessToken?: string,
): Promise<PlatformUser> {
  return apiFetch<PlatformUser>(
    "/me",
    { method: "PATCH", body: JSON.stringify({ nickname }) },
    accessToken,
  );
}

export async function deleteAccount(
  password: string,
  accessToken?: string,
): Promise<void> {
  const token = accessToken ?? getStoredAccessToken();
  await apiFetch(
    "/auth/delete-account",
    { method: "POST", body: JSON.stringify({ password }) },
    token,
  );
  clearApiSession();
}


export async function linkIdentity(input: {
  provider: "ely" | "minecraft";
  provider_uuid: string;
  provider_username?: string | null;
  provider_access_token: string;
}, accessToken: string): Promise<void> {
  await apiFetch("/identities/link", {
    method: "POST",
    body: JSON.stringify(input),
  }, accessToken);
}

function persistNickname(nickname: string) {
  try {
    window.localStorage.setItem(API_NICKNAME_KEY, nickname);
  } catch {
  }
}

export async function loginAndPersist(input: {
  login: string;
  password: string;
}): Promise<PlatformUser> {
  const tokens = await loginAccount(input);
  persistApiSession(tokens.access_token, tokens.refresh_token);
  const me = await fetchMe(tokens.access_token);
  persistNickname(me.nickname);
  return me;
}

export async function registerAndPersist(input: {
  nickname: string;
  email: string;
  password: string;
  verification_code?: string;
}): Promise<PlatformUser> {
  const tokens = await registerAccount(input);
  persistApiSession(tokens.access_token, tokens.refresh_token);
  const me = await fetchMe(tokens.access_token);
  persistNickname(me.nickname);
  return me;
}

export async function fetchDiscordAuthStatus(): Promise<{ enabled: boolean }> {
  return apiFetch("/auth/discord/status", { method: "GET" }, null);
}

export async function startDiscordAuth(): Promise<{
  authorize_url: string;
  session_id: string;
}> {
  return apiFetch("/auth/discord/start", { method: "POST" }, null);
}

type DiscordPollResult =
  | { status: "pending" }
  | {
      status: "ready";
      access_token: string;
      refresh_token: string;
      token_type: string;
      expires_in: number;
      is_new_user?: boolean;
    };

export async function pollDiscordAuth(sessionId: string): Promise<DiscordPollResult> {
  return apiFetch(`/auth/discord/poll/${encodeURIComponent(sessionId)}`, { method: "GET" }, null);
}

export async function loginWithDiscordAndPersist(): Promise<{
  user: PlatformUser;
  isNewUser: boolean;
}> {
  const { authorize_url, session_id } = await startDiscordAuth();
  await openDiscordAuthorizeUrl(authorize_url);

  const started = Date.now();
  const timeoutMs = 5 * 60_000;
  while (Date.now() - started < timeoutMs) {
    await sleep(1200);
    const poll = await pollDiscordAuth(session_id);
    if (poll.status === "pending") continue;
    persistApiSession(poll.access_token, poll.refresh_token);
    const me = await fetchMe(poll.access_token);
    persistNickname(me.nickname);
    return { user: me, isNewUser: Boolean(poll.is_new_user) };
  }
  throw new ApiError(408, "Discord sign-in timed out. Try again.");
}

async function openDiscordAuthorizeUrl(url: string): Promise<void> {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let refreshInFlight: Promise<string | null> | null = null;
let refreshForcePending = false;

export async function ensureValidAccessToken(options?: {
  force?: boolean;
}): Promise<string | null> {
  const accessToken = getStoredAccessToken();
  const refreshToken = getStoredRefreshToken();
  if (!accessToken || !refreshToken) return null;

  if (!options?.force) {
    const expMs = decodeJwtExpMs(accessToken);
    if (expMs && Date.now() + 60_000 < expMs) {
      return accessToken;
    }
  } else {
    refreshForcePending = true;
  }

  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const currentRefresh = getStoredRefreshToken();
      if (!currentRefresh) return null;

      const force = refreshForcePending;
      const currentAccess = getStoredAccessToken();
      if (!force && currentAccess) {
        const expMs = decodeJwtExpMs(currentAccess);
        if (expMs && Date.now() + 60_000 < expMs) {
          return currentAccess;
        }
      }

      try {
        const tokens = await refreshSession(currentRefresh);
        persistApiSession(tokens.access_token, tokens.refresh_token);
        return tokens.access_token;
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 400)) {
          const latestRefresh = getStoredRefreshToken();
          if (latestRefresh && latestRefresh !== currentRefresh) {
            return getStoredAccessToken();
          }
          clearApiSession();
        }
        return null;
      }
    } finally {
      refreshForcePending = false;
    }
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

function decodeJwtExpMs(token: string): number | null {
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(atob(parts[1])) as { exp?: number };
    const exp = Number(payload?.exp);
    if (!Number.isFinite(exp)) return null;
    return exp * 1000;
  } catch {
    return null;
  }
}
export function mapAuthErrorMessage(
  raw: string,
  mode: "login" | "signup",
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  const lower = raw.toLowerCase();
  if (lower.includes("discord auth is not configured")) {
    return t("platform.errors.discordNotConfigured");
  }
  if (
    lower.includes("discord sign-in timed out") ||
    lower.includes("discord token exchange failed") ||
    lower.includes("failed to fetch discord profile")
  ) {
    return t("platform.errors.discordFailed");
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("error sending request") ||
    lower.includes("dns error") ||
    lower.includes("connection refused") ||
    lower.includes("connection reset") ||
    lower.includes("timed out") ||
    lower.includes("timeout")
  ) {
    return t("platform.errors.connectionFailed");
  }
  if (lower.includes("not found")) {
    return t("platform.errors.deleteNotAvailable");
  }
  if (lower.includes("invalid current password")) {
    return t("platform.errors.invalidCurrentPassword");
  }
  if (lower.includes("password not set")) {
    return t("platform.errors.passwordNotSet");
  }
  if (lower.includes("new password must differ")) {
    return t("platform.errors.samePassword");
  }
  if (lower.includes("unauthorized") || lower.includes("invalid login")) {
    return t("platform.errors.invalidCredentials");
  }
  if (lower.includes("invalid password") || lower === "unauthorized") {
    return t("platform.errors.invalidPassword");
  }
  if (lower.includes("email already registered")) {
    return t("platform.errors.emailTaken");
  }
  if (lower.includes("nickname already taken")) {
    return t("platform.errors.nicknameTaken");
  }
  if (lower.includes("verification code required") || lower.includes("invalid verification code")) {
    return t("platform.errors.invalidVerificationCode");
  }
  if (lower.includes("verification code expired")) {
    return t("platform.errors.verificationCodeExpired");
  }
  if (lower.includes("too many verification attempts")) {
    return t("platform.errors.tooManyVerificationAttempts");
  }
  if (lower.includes("rate limit exceeded")) {
    return t("platform.errors.rateLimited");
  }
  if (lower.includes("failed to send verification email") || lower.includes("email verification is not configured")) {
    return t("platform.errors.emailSendFailed");
  }
  if (mode === "signup" && lower.includes("password too short")) {
    return t("platform.errors.passwordTooShort");
  }
  return raw;
}
