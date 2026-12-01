import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    CREATE_SESSION_KEYS,
    clearCreateSession,
    createLogin,
    createLogout,
    persistCreateSession,
    restoreCreateSession,
    createRefresh,
    readStoredCreateSession,
} from "../create-auth";

const user = {
    id: 7,
    username: "tester",
    email: "tester@example.com",
    role: "user",
};

function jsonResponse(data: unknown, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

describe("create auth", () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => vi.restoreAllMocks());

    it("logs in, persists the session, and reads it back", async () => {
        const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
            code: 0,
            data: {
                access_token: "access",
                refresh_token: "refresh",
                expires_in: 3600,
                token_type: "Bearer",
                user,
            },
        }));

        const session = await createLogin(" tester@example.com ", "secret");

        expect(fetchMock).toHaveBeenCalledOnce();
        expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/auth/login");
        expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
            email: "tester@example.com",
            password: "secret",
        });
        expect(session.user.id).toBe(7);
        expect((await readStoredCreateSession())?.accessToken).toBe("access");
        expect(localStorage.getItem(CREATE_SESSION_KEYS.refreshToken)).toBe("refresh");
    });

    it("refreshes the stored token pair", async () => {
        const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({
            code: 0,
            data: {
                access_token: "new-access",
                refresh_token: "new-refresh",
                expires_in: 1200,
                token_type: "Bearer",
            },
        }));

        const next = await createRefresh({
            accessToken: "old-access",
            refreshToken: "old-refresh",
            expiresAt: 0,
            user,
        });

        expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/auth/refresh");
        expect(next.accessToken).toBe("new-access");
        expect((await readStoredCreateSession())?.refreshToken).toBe("new-refresh");
    });

    it("keeps the account workspace available when refresh fails offline", async () => {
        await persistCreateSession({
            accessToken: "expired",
            refreshToken: "refresh",
            expiresAt: 0,
            user,
        });
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
        await expect(restoreCreateSession()).resolves.toMatchObject({ user: { id: 7 } });
    });

    it("clears a stored session rejected by the backend", async () => {
        await persistCreateSession({
            accessToken: "invalid",
            refreshToken: "refresh",
            expiresAt: Date.now() + 60_000,
            user,
        });
        vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ code: 401, message: "Invalid token" }, 401));
        await expect(restoreCreateSession()).resolves.toBeNull();
        await expect(readStoredCreateSession()).resolves.toBeNull();
    });

    it("clears all local session keys", async () => {
        localStorage.setItem(CREATE_SESSION_KEYS.accessToken, "access");
        localStorage.setItem(CREATE_SESSION_KEYS.user, JSON.stringify(user));
        clearCreateSession();
        await expect(readStoredCreateSession()).resolves.toBeNull();
    });
});

describe("desktop session encryption", () => {
    const prefix = "safe-storage:v1:";
    const session = { accessToken: "access", refreshToken: "refresh", expiresAt: 0, user };

    function stubDesktop() {
        const sealSecret = vi.fn(async (token: string) => `encrypted-${token}`);
        const openSecret = vi.fn(async (blob: string) => blob.replace(/^encrypted-/, ""));
        vi.stubGlobal("createDesktop", { isDesktop: true, sealSecret, openSecret });
        return { sealSecret, openSecret };
    }

    beforeEach(() => localStorage.clear());
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("persists an encrypted pair at login and after refresh", async () => {
        stubDesktop();
        vi.spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(jsonResponse({ code: 0, data: { access_token: "access", refresh_token: "refresh", user } }))
            .mockResolvedValueOnce(jsonResponse({ code: 0, data: { access_token: "next", refresh_token: "rotated" } }));
        const loggedIn = await createLogin(user.email, "secret");
        expect(localStorage.getItem(CREATE_SESSION_KEYS.accessToken)).toBe(`${prefix}encrypted-access`);
        expect(localStorage.getItem(CREATE_SESSION_KEYS.refreshToken)).toBe(`${prefix}encrypted-refresh`);
        await createRefresh(loggedIn);
        expect(localStorage.getItem(CREATE_SESSION_KEYS.accessToken)).toBe(`${prefix}encrypted-next`);
        expect(localStorage.getItem(CREATE_SESSION_KEYS.refreshToken)).toBe(`${prefix}encrypted-rotated`);
        await expect(readStoredCreateSession()).resolves.toMatchObject({ accessToken: "next", refreshToken: "rotated" });
    });

    it("migrates a complete legacy session before returning its tokens", async () => {
        await persistCreateSession(session);
        const { openSecret } = stubDesktop();
        await expect(readStoredCreateSession()).resolves.toEqual(session);
        expect(openSecret).not.toHaveBeenCalled();
        expect(localStorage.getItem(CREATE_SESSION_KEYS.accessToken)).toBe(`${prefix}encrypted-access`);
        expect(localStorage.getItem(CREATE_SESSION_KEYS.refreshToken)).toBe(`${prefix}encrypted-refresh`);
        await expect(readStoredCreateSession()).resolves.toEqual(session);
        expect(openSecret).toHaveBeenCalledTimes(2);
    });

    it("supports sessions without a refresh token", async () => {
        const { sealSecret } = stubDesktop();
        const accessOnly = { ...session, refreshToken: "" };
        await persistCreateSession(accessOnly);
        expect(sealSecret).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem(CREATE_SESSION_KEYS.refreshToken)).toBe("");
        await expect(readStoredCreateSession()).resolves.toEqual(accessOnly);
    });

    it("does not keep old plaintext if the encryption bridge is missing", async () => {
        await persistCreateSession(session);
        vi.stubGlobal("createDesktop", { isDesktop: true });
        await expect(readStoredCreateSession()).resolves.toBeNull();
        await expect(persistCreateSession(session)).rejects.toThrow("登录令牌未保存");
        expect(localStorage.length).toBe(0);
    });

    it("clears a legacy pair if sealing one token fails", async () => {
        await persistCreateSession(session);
        const { sealSecret } = stubDesktop();
        sealSecret.mockRejectedValueOnce(new Error("OS key unavailable"));
        await expect(readStoredCreateSession()).resolves.toBeNull();
        expect(localStorage.length).toBe(0);
    });

    it("clears an unreadable or mixed pair instead of sending it to the server", async () => {
        const { openSecret } = stubDesktop();
        await persistCreateSession(session);
        openSecret.mockRejectedValueOnce(new Error("Wrong OS user"));
        await expect(readStoredCreateSession()).resolves.toBeNull();
        expect(localStorage.length).toBe(0);
        await persistCreateSession(session);
        localStorage.setItem(CREATE_SESSION_KEYS.refreshToken, "raw-token");
        await expect(readStoredCreateSession()).resolves.toBeNull();
        expect(localStorage.length).toBe(0);
    });

    it("does not write a token pair after local logout", async () => {
        const { sealSecret } = stubDesktop();
        let finishSealing!: (value: string) => void;
        sealSecret.mockReturnValueOnce(new Promise((resolve) => { finishSealing = resolve; }));
        const write = persistCreateSession(session);
        const failure = expect(write).rejects.toThrow("会话已变更");
        await createLogout({ ...session, refreshToken: "" });
        finishSealing("encrypted-after-logout");
        await failure;
        expect(localStorage.length).toBe(0);
    });

    it("shares startup restoration so only one request uses the old refresh token", async () => {
        stubDesktop();
        await persistCreateSession(session);
        const fetchMock = vi.spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(jsonResponse({ code: 0, data: { access_token: "new-access", refresh_token: "new-refresh" } }))
            .mockResolvedValueOnce(jsonResponse({ code: 0, data: user }));
        const first = restoreCreateSession();
        expect(restoreCreateSession()).toBe(first);
        await expect(first).resolves.toMatchObject({ refreshToken: "new-refresh" });
        expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/auth/refresh"))).toHaveLength(1);
    });
});
