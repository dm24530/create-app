import { CreateApiError, createRequest, type CreateRequestOptions } from "@/services/create-api";

export const CREATE_SESSION_KEYS = {
    accessToken: "create-canvas:access-token",
    refreshToken: "create-canvas:refresh-token",
    expiresAt: "create-canvas:expires-at",
    user: "create-canvas:user",
} as const;

const AUTH_REQUEST_TIMEOUT_MS = 15_000;
const SEALED_VALUE_PREFIX = "safe-storage:v1:";
let sessionRevision = 0;

type DesktopAuthBridge = {
    isDesktop: boolean;
    sealSecret?: (value: string) => Promise<string>;
    openSecret?: (blob: string) => Promise<string>;
};

function desktopAuthBridge(): DesktopAuthBridge | null {
    if (typeof window === "undefined") return null;
    const bridge = (window as Window & { createDesktop?: DesktopAuthBridge }).createDesktop;
    return bridge?.isDesktop ? bridge : null;
}

function assertSessionRevision(revision: number) {
    if (revision !== sessionRevision) throw new Error("登录会话已变更");
}

export type CreateUser = {
    id: number;
    username: string;
    email: string;
    display_name?: string | null;
    avatar_url?: string | null;
    role: "admin" | "user" | string;
    balance?: number;
    status?: string;
    allowed_groups?: number[];
};

export type CreateSession = {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    user: CreateUser;
};

type AuthPayload = {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: string;
    user: CreateUser;
    requires_2fa?: boolean;
};

type RefreshPayload = {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: string;
};

function createSession(payload: AuthPayload): CreateSession {
    if (!payload.access_token || !payload.user?.id) {
        throw new Error("Create login response is missing a valid session");
    }
    return {
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token || "",
        expiresAt: Date.now() + Math.max(0, Number(payload.expires_in) || 0) * 1000,
        user: payload.user,
    };
}

export async function persistCreateSession(session: CreateSession, revision = sessionRevision): Promise<void> {
    assertSessionRevision(revision);
    const bridge = desktopAuthBridge();
    let { accessToken, refreshToken } = session;
    if (bridge) {
        try {
            if (!bridge.sealSecret) throw new Error("Desktop secret storage is unavailable");
            const [sealedAccess, sealedRefresh] = await Promise.all([
                bridge.sealSecret(accessToken),
                refreshToken ? bridge.sealSecret(refreshToken) : "",
            ]);
            if (!sealedAccess || (refreshToken && !sealedRefresh)) throw new Error("Empty sealed desktop token");
            accessToken = `${SEALED_VALUE_PREFIX}${sealedAccess}`;
            refreshToken = sealedRefresh ? `${SEALED_VALUE_PREFIX}${sealedRefresh}` : "";
        } catch {
            if (revision === sessionRevision) clearCreateSession();
            throw new Error("桌面端安全存储不可用，登录令牌未保存");
        }
    }
    // Logout may occur while the OS is sealing the tokens. Do not restore a cleared session.
    assertSessionRevision(revision);
    try {
        localStorage.setItem(CREATE_SESSION_KEYS.accessToken, accessToken);
        localStorage.setItem(CREATE_SESSION_KEYS.refreshToken, refreshToken);
        localStorage.setItem(CREATE_SESSION_KEYS.expiresAt, String(session.expiresAt));
        localStorage.setItem(CREATE_SESSION_KEYS.user, JSON.stringify(session.user));
    } catch (error) {
        clearCreateSession();
        throw error;
    }
}

export function clearCreateSession(): void {
    sessionRevision += 1;
    Object.values(CREATE_SESSION_KEYS).forEach((key) => localStorage.removeItem(key));
}

export async function readStoredCreateSession(): Promise<CreateSession | null> {
    const revision = sessionRevision;
    const accessValue = localStorage.getItem(CREATE_SESSION_KEYS.accessToken) || "";
    const refreshValue = localStorage.getItem(CREATE_SESSION_KEYS.refreshToken) || "";
    const expiresAt = Number(localStorage.getItem(CREATE_SESSION_KEYS.expiresAt) || 0);
    const userText = localStorage.getItem(CREATE_SESSION_KEYS.user) || "";
    const bridge = desktopAuthBridge();
    if (!accessValue || !userText) {
        if (bridge && (accessValue || refreshValue)) clearCreateSession();
        return null;
    }
    try {
        const user = JSON.parse(userText) as CreateUser;
        if (!user?.id) throw new Error("Invalid stored account");
        let accessToken = accessValue;
        let refreshToken = refreshValue;
        if (bridge) {
            if (!bridge.openSecret || !bridge.sealSecret) throw new Error("Desktop secret storage is unavailable");
            const sealed = accessValue.startsWith(SEALED_VALUE_PREFIX);
            if (refreshValue && refreshValue.startsWith(SEALED_VALUE_PREFIX) !== sealed) {
                throw new Error("Stored desktop token pair is inconsistent");
            }
            if (sealed) {
                [accessToken, refreshToken] = await Promise.all([
                    bridge.openSecret(accessValue.slice(SEALED_VALUE_PREFIX.length)),
                    refreshValue ? bridge.openSecret(refreshValue.slice(SEALED_VALUE_PREFIX.length)) : "",
                ]);
                if (!accessToken || (refreshValue && !refreshToken)) throw new Error("Empty restored desktop token");
            } else {
                // One-time migration from desktop builds that stored the raw tokens.
                await persistCreateSession({ accessToken, refreshToken, expiresAt, user }, revision);
            }
        }
        return revision === sessionRevision ? { accessToken, refreshToken, expiresAt, user } : null;
    } catch {
        if (bridge && revision === sessionRevision) clearCreateSession();
        return null;
    }
}

export function isCreateSessionFresh(session: CreateSession, bufferMs = 120_000) {
    return Boolean(session.accessToken && session.expiresAt > Date.now() + bufferMs);
}

export async function createLogin(email: string, password: string): Promise<CreateSession> {
    const revision = sessionRevision;
    const payload = await createRequest<AuthPayload>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
        timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
    });
    if (payload.requires_2fa) {
        throw new Error("该账号需要二次验证，请先在 Web 端完成登录后再使用当前版本");
    }
    const session = createSession(payload);
    await persistCreateSession(session, revision);
    return session;
}

export async function createRefresh(session: CreateSession): Promise<CreateSession> {
    if (!session.refreshToken) throw new Error("登录会话已过期");
    const revision = sessionRevision;
    const payload = await createRequest<RefreshPayload>("/auth/refresh", {
        method: "POST",
        body: JSON.stringify({ refresh_token: session.refreshToken }),
        timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
    });
    const next: CreateSession = {
        ...session,
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token || session.refreshToken,
        expiresAt: Date.now() + Math.max(0, Number(payload.expires_in) || 0) * 1000,
    };
    await persistCreateSession(next, revision);
    return next;
}

export async function createMe(session: CreateSession): Promise<CreateUser> {
    return createRequest<CreateUser>("/auth/me", { accessToken: session.accessToken, timeoutMs: AUTH_REQUEST_TIMEOUT_MS });
}

export async function createLogout(session: CreateSession): Promise<void> {
    clearCreateSession();
    if (session.refreshToken) {
        try {
            await createRequest("/auth/logout", {
                method: "POST",
                accessToken: session.accessToken,
                body: JSON.stringify({ refresh_token: session.refreshToken }),
                timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
            });
        } catch {
            // Local logout must still succeed when the server is unavailable.
        }
    }
}

export function createAuthorizedOptions(session: CreateSession, options: CreateRequestOptions = {}): CreateRequestOptions {
    return { ...options, accessToken: session.accessToken };
}

let restoreInFlight: Promise<CreateSession | null> | null = null;

export function restoreCreateSession(): Promise<CreateSession | null> {
    // React Strict Mode can mount auth twice. Share migration and refresh to avoid racing writes.
    return restoreInFlight ??= restoreStoredSession().finally(() => { restoreInFlight = null; });
}

async function restoreStoredSession(): Promise<CreateSession | null> {
    const revision = sessionRevision;
    let stored = await readStoredCreateSession();
    if (!stored || revision !== sessionRevision) return null;
    if (!isCreateSessionFresh(stored) && stored.refreshToken) {
        try {
            stored = await createRefresh(stored);
        } catch (error) {
            if (revision !== sessionRevision) return null;
            if (error instanceof CreateApiError && error.status >= 400 && error.status < 500) {
                clearCreateSession();
                return null;
            }
            return stored;
        }
    }
    try {
        const user = await createMe(stored);
        stored = { ...stored, user };
        await persistCreateSession(stored, revision);
        return stored;
    } catch (error) {
        if (revision !== sessionRevision) return null;
        if (error instanceof CreateApiError && error.status >= 400 && error.status < 500) {
            clearCreateSession();
            return null;
        }
        // Preserve the last account workspace while the backend is unreachable.
        return stored;
    }
}
