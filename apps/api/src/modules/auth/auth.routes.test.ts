import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import * as client from "openid-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppConfig } from "../../config/env.js";
import { LOGIN_TRANSACTION_COOKIE } from "./auth.routes.js";
import { InMemoryTransactionStore } from "./transactionStore.js";
import { RedisSessionStore } from "../session/sessionStore.js";
import { SESSION_COOKIE } from "../session/sessionCookie.js";
import { createTokenCipher } from "../session/tokenCipher.js";
import { fakeRedis } from "../../test/fakeRedis.js";

const config: AppConfig = {
  nodeEnv: "test",
  isProduction: false,
  port: 0,
  webOrigin: "http://localhost:5173",
  logAuthCallbackFull: false,
  redisUrl: "redis://localhost:6379",
  sessionEncryptionKey: Buffer.alloc(32, 7),
  sessionTtlMs: 8 * 60 * 60 * 1000,
  entra: {
    tenantId: "3c3d4819-ce23-4195-aa46-2e199977680e",
    clientId: "11111111-2222-3333-4444-555555555555",
    clientSecret: "test-client-secret-value",
    redirectUri: "http://localhost:3000/auth/callback",
    scope: "openid profile",
  },
};

const authorizeEndpoint = `https://login.microsoftonline.com/${config.entra.tenantId}/oauth2/v2.0/authorize`;

const tokenEndpoint = `https://login.microsoftonline.com/${config.entra.tenantId}/oauth2/v2.0/token`;

type FakeFetch = (url: string | URL | Request, init?: RequestInit) => Promise<Response>;

function fakeOidcConfig(fakeFetch?: FakeFetch): client.Configuration {
  const oidc = new client.Configuration(
    {
      issuer: `https://login.microsoftonline.com/${config.entra.tenantId}/v2.0`,
      authorization_endpoint: authorizeEndpoint,
      token_endpoint: tokenEndpoint,
    },
    config.entra.clientId,
    undefined,
    client.ClientSecretPost(config.entra.clientSecret),
  );
  if (fakeFetch) oidc[client.customFetch] = fakeFetch;
  return oidc;
}

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/** An ID token as the token endpoint would return it (the signature is not checked in the code flow). */
function fakeIdToken(overrides: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: `https://login.microsoftonline.com/${config.entra.tenantId}/v2.0`,
    aud: config.entra.clientId,
    sub: "subject-123",
    name: "Ada Lovelace",
    preferred_username: "ada@example.com",
    nonce: "nonce-from-login",
    iat: now,
    exp: now + 3600,
    ...overrides,
  };
  return `${base64url({ alg: "RS256", typ: "JWT" })}.${base64url(claims)}.fake-signature`;
}

let server: Server;
let baseUrl: string;
let transactions: InMemoryTransactionStore;
let sessions: RedisSessionStore;
let redisData: Map<string, string>;

async function start(
  getOidcConfig: () => Promise<client.Configuration>,
  appConfig: AppConfig = config,
) {
  transactions = new InMemoryTransactionStore();
  const fake = fakeRedis();
  redisData = fake.data;
  sessions = new RedisSessionStore(
    fake.redis,
    createTokenCipher(appConfig.sessionEncryptionKey),
    appConfig.sessionTtlMs,
  );
  const app = createApp({ config: appConfig, getOidcConfig, transactions, sessions });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
}

afterEach(() => {
  server.close();
  vi.restoreAllMocks();
});

describe("GET /auth/login", () => {
  beforeEach(async () => {
    await start(async () => fakeOidcConfig());
  });

  it("redirects (302) to Entra with PKCE S256, state, nonce and the exact redirect URI", async () => {
    const res = await fetch(`${baseUrl}/auth/login`, { redirect: "manual" });

    expect(res.status).toBe(302);
    const location = new URL(res.headers.get("location") ?? "");
    expect(`${location.origin}${location.pathname}`).toBe(authorizeEndpoint);

    const params = location.searchParams;
    expect(params.get("client_id")).toBe(config.entra.clientId);
    expect(params.get("response_type")).toBe("code");
    expect(params.get("redirect_uri")).toBe(config.entra.redirectUri);
    expect(params.get("scope")).toBe("openid profile");
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(params.get("state")?.length).toBeGreaterThanOrEqual(22);
    expect(params.get("nonce")?.length).toBeGreaterThanOrEqual(22);
    expect(params.has("code_verifier")).toBe(false);
    expect(params.has("client_secret")).toBe(false);
  });

  it("binds the transaction to the browser with an HttpOnly, SameSite=Lax cookie", async () => {
    const res = await fetch(`${baseUrl}/auth/login`, { redirect: "manual" });
    const cookie = res.headers.get("set-cookie") ?? "";

    expect(cookie).toContain(`${LOGIN_TRANSACTION_COOKIE}=`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/auth/i);

    const id = cookie.split(";")[0]?.split("=")[1] ?? "";
    const stored = await transactions.consume(id);
    const location = new URL(res.headers.get("location") ?? "");
    expect(stored?.state).toBe(location.searchParams.get("state"));
    expect(stored?.nonce).toBe(location.searchParams.get("nonce"));
    expect(stored?.codeVerifier.length).toBeGreaterThanOrEqual(43);
  });

  it("generates fresh state, nonce and challenge on every request", async () => {
    const a = new URL((await fetch(`${baseUrl}/auth/login`, { redirect: "manual" })).headers.get("location") ?? "");
    const b = new URL((await fetch(`${baseUrl}/auth/login`, { redirect: "manual" })).headers.get("location") ?? "");

    for (const key of ["state", "nonce", "code_challenge"]) {
      expect(a.searchParams.get(key)).not.toBe(b.searchParams.get(key));
    }
  });
});

describe("GET /auth/login when Entra discovery fails", () => {
  it("redirects to the frontend with a safe error code and leaks nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await start(async () => {
      throw new Error("AADSTS-secret-internal-detail");
    });

    const res = await fetch(`${baseUrl}/auth/login`, { redirect: "manual" });

    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${config.webOrigin}/?error=login_unavailable`);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});

describe("GET /auth/callback", () => {
  const fakeCode = "0.AAAAcodeSECRETVALUE1234567890";
  const fakeState = "stateSECRETVALUE1234567890";

  function captureLog() {
    const spy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    return () => spy.mock.calls.map((call) => String(call[0])).join("\n");
  }

  function silenceWarnings() {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  }

  /** Starts a login transaction the way /auth/login would, and returns its cookie header. */
  async function seedTransaction() {
    const id = await transactions.create({
      state: fakeState,
      nonce: "nonce-from-login",
      codeVerifier: "verifier-from-login-0123456789-0123456789-0123456789",
    });
    return `${LOGIN_TRANSACTION_COOKIE}=${id}`;
  }

  function callback(query: string, cookie?: string) {
    return fetch(`${baseUrl}/auth/callback?${query}`, {
      redirect: "manual",
      headers: cookie ? { cookie } : {},
    });
  }

  describe("with a working token endpoint", () => {
    let tokenRequests: URLSearchParams[];

    beforeEach(async () => {
      tokenRequests = [];
      await start(async () =>
        fakeOidcConfig(async (url, init) => {
          expect(String(url)).toBe(tokenEndpoint);
          tokenRequests.push(new URLSearchParams(String(init?.body)));
          return Response.json({
            token_type: "Bearer",
            access_token: "fake-access-token",
            expires_in: 3600,
            scope: "openid profile offline_access",
            refresh_token: "fake-refresh-token",
            id_token: fakeIdToken(),
          });
        }),
      );
    });

    it("creates a session: sets an HttpOnly cs_session cookie and stores the user and an encrypted refresh token", async () => {
      const cookie = await seedTransaction();

      const res = await callback(`code=${fakeCode}&state=${fakeState}`, cookie);

      expect(res.headers.get("location")).toBe(`${config.webOrigin}/dashboard`);
      const setCookies = res.headers.getSetCookie();
      const sessionCookie = setCookies.find((value) => value.startsWith(`${SESSION_COOKIE}=`)) ?? "";
      expect(sessionCookie).toMatch(/HttpOnly/i);
      expect(sessionCookie).toMatch(/SameSite=Lax/i);
      expect(sessionCookie).toMatch(/Path=\//i);
      expect(sessionCookie).toMatch(/Max-Age=28800/i);

      const sessionId = sessionCookie.split(";")[0]!.split("=")[1]!;
      expect(sessionId).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(sessionCookie).not.toContain("fake-");
      expect((await sessions.get(sessionId))?.user).toMatchObject({
        subject: "subject-123",
        name: "Ada Lovelace",
        username: "ada@example.com",
      });

      const stored = redisData.get(`cs:session:${sessionId}`) ?? "";
      expect(stored).not.toContain("fake-refresh-token");
      expect(stored).not.toContain("fake-access-token");
      expect(stored).toContain("encryptedRefreshToken");
      expect(stored).toContain("encryptedAccessToken");
    });

    it("stores the access token with the ID token exp claim as its expiry", async () => {
      const exp = Math.floor(Date.now() / 1000) + 3600;
      await start(async () =>
        fakeOidcConfig(async () =>
          Response.json({
            token_type: "Bearer",
            access_token: "fake-access-token",
            // Deliberately different from the ID token exp: the ID token wins.
            expires_in: 5400,
            refresh_token: "fake-refresh-token",
            id_token: fakeIdToken({ exp }),
          }),
        ),
      );

      const res = await callback(`code=${fakeCode}&state=${fakeState}`, await seedTransaction());
      const sessionId = res.headers
        .getSetCookie()
        .find((value) => value.startsWith(`${SESSION_COOKIE}=`))!
        .split(";")[0]!
        .split("=")[1]!;

      expect(await sessions.getTokens(sessionId)).toEqual({
        accessToken: "fake-access-token",
        accessTokenExpiresAt: exp * 1000,
        refreshToken: "fake-refresh-token",
      });
    });

    it("issues a new session id on every login and ends a previous session held by the browser", async () => {
      const first = await callback(`code=${fakeCode}&state=${fakeState}`, await seedTransaction());
      const firstCookie = first.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
      const firstId = firstCookie.split(";")[0]!.split("=")[1]!;

      const second = await callback(
        `code=${fakeCode}&state=${fakeState}`,
        `${await seedTransaction()}; ${SESSION_COOKIE}=${firstId}`,
      );
      const secondCookie = second.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
      const secondId = secondCookie.split(";")[0]!.split("=")[1]!;

      expect(secondId).not.toBe(firstId);
      expect(await sessions.get(firstId)).toBeUndefined();
      expect(await sessions.get(secondId)).toBeDefined();
    });

    it("does not create a session when state does not match", async () => {
      silenceWarnings();
      const res = await callback(`code=${fakeCode}&state=wrong`, await seedTransaction());

      expect(res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`))).toBe(false);
      expect([...redisData.keys()]).toHaveLength(0);
    });

    it("signs in end to end: /api/session returns the user, then logout ends the session", async () => {
      const res = await callback(`code=${fakeCode}&state=${fakeState}`, await seedTransaction());
      const sessionCookie = res.headers
        .getSetCookie()
        .find((value) => value.startsWith(`${SESSION_COOKIE}=`))!
        .split(";")[0]!;

      const session = await fetch(`${baseUrl}/api/session`, {
        headers: { cookie: sessionCookie, origin: config.webOrigin },
      });
      const body = (await session.json()) as Record<string, unknown>;
      expect(body).toEqual({
        authenticated: true,
        user: { name: "Ada Lovelace", username: "ada@example.com" },
      });
      expect(JSON.stringify(body)).not.toMatch(/token|subject-123|oid/i);
      expect(session.headers.get("cache-control")).toBe("no-store");

      const logout = await fetch(`${baseUrl}/auth/logout`, {
        method: "POST",
        headers: { cookie: sessionCookie, origin: config.webOrigin },
      });
      expect(logout.status).toBe(204);
      expect(logout.headers.get("access-control-allow-origin")).toBe(config.webOrigin);
      expect(logout.headers.get("access-control-allow-credentials")).toBe("true");
      expect(logout.headers.get("set-cookie") ?? "").toMatch(
        new RegExp(`${SESSION_COOKIE}=;.*Expires=Thu, 01 Jan 1970`, "i"),
      );

      const after = await fetch(`${baseUrl}/api/session`, { headers: { cookie: sessionCookie } });
      expect(await after.json()).toEqual({ authenticated: false });
    });

    it("checks state, exchanges the code with the PKCE verifier, and redirects to /dashboard", async () => {
      const output = captureLog();
      const cookie = await seedTransaction();

      const res = await callback(`code=${fakeCode}&state=${fakeState}`, cookie);

      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`${config.webOrigin}/dashboard`);

      expect(tokenRequests).toHaveLength(1);
      const body = tokenRequests[0]!;
      expect(body.get("grant_type")).toBe("authorization_code");
      expect(body.get("code")).toBe(fakeCode);
      expect(body.get("code_verifier")).toBe("verifier-from-login-0123456789-0123456789-0123456789");
      expect(body.get("redirect_uri")).toBe(config.entra.redirectUri);
      expect(body.get("client_id")).toBe(config.entra.clientId);
      expect(body.get("client_secret")).toBe(config.entra.clientSecret);

      const logged = output();
      expect(logged).toContain("auth.callback.token_exchange_ok");
      expect(logged).not.toContain("fake-access-token");
      expect(logged).not.toContain("fake-signature");
    });

    it("drops the login cookie and uses each transaction only once", async () => {
      const cookie = await seedTransaction();

      const first = await callback(`code=${fakeCode}&state=${fakeState}`, cookie);
      expect(first.headers.get("set-cookie") ?? "").toMatch(
        new RegExp(`${LOGIN_TRANSACTION_COOKIE}=;.*Expires=Thu, 01 Jan 1970`, "i"),
      );

      silenceWarnings();
      const replay = await callback(`code=${fakeCode}&state=${fakeState}`, cookie);
      expect(replay.headers.get("location")).toBe(`${config.webOrigin}/?error=login_expired`);
      expect(tokenRequests).toHaveLength(1);
    });

    it("rejects a mismatched state without calling Microsoft", async () => {
      silenceWarnings();
      const cookie = await seedTransaction();

      const res = await callback(`code=${fakeCode}&state=someOtherState`, cookie);

      expect(res.headers.get("location")).toBe(`${config.webOrigin}/?error=state_mismatch`);
      expect(tokenRequests).toHaveLength(0);
    });

    it("rejects a callback from a browser that never started a login", async () => {
      silenceWarnings();

      const res = await callback(`code=${fakeCode}&state=${fakeState}`);

      expect(res.headers.get("location")).toBe(`${config.webOrigin}/?error=login_expired`);
      expect(tokenRequests).toHaveLength(0);
    });

    it("maps a Microsoft error (user declined) to a safe code and leaks nothing", async () => {
      silenceWarnings();
      const cookie = await seedTransaction();

      const res = await callback(
        `error=access_denied&error_description=${encodeURIComponent("AADSTS65004: user declined")}`,
        cookie,
      );

      const location = res.headers.get("location") ?? "";
      expect(location).toBe(`${config.webOrigin}/?error=access_denied`);
      expect(location).not.toContain("AADSTS");
      expect(tokenRequests).toHaveLength(0);
    });

    it("logs what Microsoft sent, masking the code and state by default", async () => {
      const output = captureLog();
      const cookie = await seedTransaction();

      await callback(`code=${fakeCode}&state=${fakeState}`, cookie);

      const logged = output();
      expect(logged).toContain("auth.callback.received");
      expect(logged).toContain('"loginCookiePresent":true');
      expect(logged).toContain('"code":"0.AA');
      expect(logged).not.toContain(fakeCode);
      expect(logged).not.toContain(fakeState);
    });
  });

  it("rejects an ID token with the wrong nonce", async () => {
    silenceWarnings();
    await start(async () =>
      fakeOidcConfig(async () =>
        Response.json({
          token_type: "Bearer",
          access_token: "fake-access-token",
          expires_in: 3600,
          id_token: fakeIdToken({ nonce: "attacker-nonce" }),
        }),
      ),
    );
    const cookie = await seedTransaction();

    const res = await callback(`code=${fakeCode}&state=${fakeState}`, cookie);

    expect(res.headers.get("location")).toBe(`${config.webOrigin}/?error=token_exchange_failed`);
  });

  it("returns token_exchange_failed when Microsoft rejects the code, without leaking details", async () => {
    silenceWarnings();
    await start(async () =>
      fakeOidcConfig(async () =>
        Response.json(
          { error: "invalid_grant", error_description: "AADSTS70008: code expired" },
          { status: 400 },
        ),
      ),
    );
    const cookie = await seedTransaction();

    const res = await callback(`code=${fakeCode}&state=${fakeState}`, cookie);

    const location = res.headers.get("location") ?? "";
    expect(location).toBe(`${config.webOrigin}/?error=token_exchange_failed`);
    expect(location).not.toContain("AADSTS");
  });

  it("logs full values only when LOG_AUTH_CALLBACK_FULL is on (local debugging)", async () => {
    silenceWarnings();
    await start(async () => fakeOidcConfig(), { ...config, logAuthCallbackFull: true });
    const output = captureLog();

    await callback(`code=${fakeCode}&state=${fakeState}`);

    expect(output()).toContain(fakeCode);
  });
});

describe("GET /api/session", () => {
  beforeEach(async () => {
    await start(async () => fakeOidcConfig());
  });

  it("reports unauthenticated without a session cookie, with CORS for the frontend", async () => {
    const res = await fetch(`${baseUrl}/api/session`, { headers: { origin: config.webOrigin } });

    expect(await res.json()).toEqual({ authenticated: false });
    expect(res.headers.get("access-control-allow-origin")).toBe(config.webOrigin);
    expect(res.headers.get("access-control-allow-credentials")).toBe("true");
  });

  it("reports unauthenticated and clears the cookie when the session is unknown or expired", async () => {
    const res = await fetch(`${baseUrl}/api/session`, {
      headers: { cookie: `${SESSION_COOKIE}=${"z".repeat(43)}` },
    });

    expect(await res.json()).toEqual({ authenticated: false });
    expect(res.headers.get("set-cookie") ?? "").toMatch(
      new RegExp(`${SESSION_COOKIE}=;.*Expires=Thu, 01 Jan 1970`, "i"),
    );
  });

  it("answers 503 (not a stack trace) when the session store is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(sessions, "get").mockRejectedValue(new Error("redis exploded: secret-host:6379"));

    const res = await fetch(`${baseUrl}/api/session`, {
      headers: { cookie: `${SESSION_COOKIE}=${"z".repeat(43)}` },
    });

    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain("secret-host");
  });
});

describe("POST /auth/logout", () => {
  beforeEach(async () => {
    await start(async () => fakeOidcConfig());
  });

  it("rejects requests that do not come from the frontend origin (CSRF guard) and keeps the session", async () => {
    const id = await sessions.create({ user: { subject: "s", name: "Ada" } });

    const noOrigin = await fetch(`${baseUrl}/auth/logout`, {
      method: "POST",
      headers: { cookie: `${SESSION_COOKIE}=${id}` },
    });
    const evilOrigin = await fetch(`${baseUrl}/auth/logout`, {
      method: "POST",
      headers: { cookie: `${SESSION_COOKIE}=${id}`, origin: "https://evil.example" },
    });

    expect(noOrigin.status).toBe(403);
    expect(evilOrigin.status).toBe(403);
    expect(await sessions.get(id)).toBeDefined();
  });

  it("is safe to call without a session", async () => {
    const res = await fetch(`${baseUrl}/auth/logout`, {
      method: "POST",
      headers: { origin: config.webOrigin },
    });

    expect(res.status).toBe(204);
  });

  it("answers CORS preflight for the frontend origin only", async () => {
    const res = await fetch(`${baseUrl}/auth/logout`, {
      method: "OPTIONS",
      headers: { origin: config.webOrigin },
    });

    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(config.webOrigin);
    expect(res.headers.get("access-control-allow-methods")).toContain("POST");
  });
});
