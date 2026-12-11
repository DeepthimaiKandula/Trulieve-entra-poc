import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import * as client from "openid-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app.js";
import type { AppConfig } from "../../config/env.js";
import { fakeRedis } from "../../test/fakeRedis.js";
import { InMemoryTransactionStore } from "../auth/transactionStore.js";
import { SESSION_COOKIE } from "../session/sessionCookie.js";
import { RedisSessionStore } from "../session/sessionStore.js";
import { createTokenCipher } from "../session/tokenCipher.js";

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
    scope: "openid profile offline_access",
  },
};

const tokenEndpoint = `https://login.microsoftonline.com/${config.entra.tenantId}/oauth2/v2.0/token`;
const user = { subject: "subject-123", name: "Ada Lovelace", username: "ada@example.com" };

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function fakeIdToken(exp: number): string {
  const claims = {
    iss: `https://login.microsoftonline.com/${config.entra.tenantId}/v2.0`,
    aud: config.entra.clientId,
    sub: user.subject,
    iat: Math.floor(Date.now() / 1000),
    exp,
  };
  return `${base64url({ alg: "RS256", typ: "JWT" })}.${base64url(claims)}.fake-signature`;
}

type TokenHandler = (body: URLSearchParams) => Response | Promise<Response>;

let server: Server;
let baseUrl: string;
let sessions: RedisSessionStore;
let redisData: Map<string, string>;
let tokenRequests: URLSearchParams[];

async function start(handler: TokenHandler) {
  tokenRequests = [];
  const oidc = new client.Configuration(
    {
      issuer: `https://login.microsoftonline.com/${config.entra.tenantId}/v2.0`,
      token_endpoint: tokenEndpoint,
    },
    config.entra.clientId,
    undefined,
    client.ClientSecretPost(config.entra.clientSecret),
  );
  oidc[client.customFetch] = async (url, init) => {
    expect(String(url)).toBe(tokenEndpoint);
    const body = new URLSearchParams(String(init?.body));
    tokenRequests.push(body);
    return handler(body);
  };

  const fake = fakeRedis();
  redisData = fake.data;
  sessions = new RedisSessionStore(
    fake.redis,
    createTokenCipher(config.sessionEncryptionKey),
    config.sessionTtlMs,
  );
  const app = createApp({
    config,
    getOidcConfig: async () => oidc,
    transactions: new InMemoryTransactionStore(),
    sessions,
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
}

function refreshedTokens(overrides: Record<string, unknown> = {}) {
  return Response.json({
    token_type: "Bearer",
    access_token: "new-access-token",
    expires_in: 3600,
    refresh_token: "new-refresh-token",
    id_token: fakeIdToken(Math.floor(Date.now() / 1000) + 3600),
    ...overrides,
  });
}

function getClients(sessionId?: string) {
  return fetch(`${baseUrl}/api/monday/clients`, {
    headers: {
      origin: config.webOrigin,
      ...(sessionId ? { cookie: `${SESSION_COOKIE}=${sessionId}` } : {}),
    },
  });
}

const HOUR = 60 * 60 * 1000;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  server.close();
  vi.restoreAllMocks();
});

describe("GET /api/monday/clients", () => {
  beforeEach(async () => {
    await start(() => refreshedTokens());
  });

  it("answers 401 reauth_required without a session cookie", async () => {
    const res = await getClients();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "reauth_required" });
    expect(tokenRequests).toHaveLength(0);
  });

  it("answers 401 and clears the cookie for an unknown session", async () => {
    const res = await getClients("z".repeat(43));

    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie") ?? "").toMatch(
      new RegExp(`${SESSION_COOKIE}=;.*Expires=Thu, 01 Jan 1970`, "i"),
    );
  });

  it("returns 5 clients (id, name, task status) with CORS and no caching, without calling Entra when the token is valid", async () => {
    const id = await sessions.create({
      user,
      accessToken: "current-access-token",
      accessTokenExpiresAt: Date.now() + HOUR,
      refreshToken: "current-refresh-token",
    });

    const res = await getClients(id);

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBe(config.webOrigin);
    expect(res.headers.get("access-control-allow-credentials")).toBe("true");
    const body = (await res.json()) as { clients: Record<string, unknown>[] };
    expect(body.clients).toHaveLength(5);
    for (const row of body.clients) {
      expect(Object.keys(row).sort()).toEqual(["id", "name", "taskStatus"]);
    }
    expect(JSON.stringify(body)).not.toMatch(/token/i);
    expect(tokenRequests).toHaveLength(0);
  });

  it("refreshes an expired access token once, stores the new tokens and returns the clients", async () => {
    const id = await sessions.create({
      user,
      accessToken: "old-access-token",
      accessTokenExpiresAt: Date.now() - 1000,
      refreshToken: "old-refresh-token",
    });

    const first = await getClients(id);
    const second = await getClients(id);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    // The second call finds the freshly stored token: still exactly one refresh.
    expect(tokenRequests).toHaveLength(1);
    const request = tokenRequests[0]!;
    expect(request.get("grant_type")).toBe("refresh_token");
    expect(request.get("refresh_token")).toBe("old-refresh-token");
    expect(request.get("client_secret")).toBe(config.entra.clientSecret);

    const stored = await sessions.getTokens(id);
    expect(stored?.accessToken).toBe("new-access-token");
    // Entra rotates refresh tokens: the new one replaces the old one.
    expect(stored?.refreshToken).toBe("new-refresh-token");
    // New expiry is the refreshed ID token's exp (about one hour from now).
    expect(stored?.accessTokenExpiresAt).toBeGreaterThan(Date.now() + 59 * 60 * 1000);
    expect(stored?.accessTokenExpiresAt).toBeLessThanOrEqual(Date.now() + HOUR);

    const raw = redisData.get(`cs:session:${id}`) ?? "";
    expect(raw).not.toContain("new-access-token");
    expect(raw).not.toContain("new-refresh-token");
  });

  it("refreshes a token that expires within the 60 second safety margin", async () => {
    const id = await sessions.create({
      user,
      accessToken: "old-access-token",
      accessTokenExpiresAt: Date.now() + 30_000,
      refreshToken: "old-refresh-token",
    });

    const res = await getClients(id);

    expect(res.status).toBe(200);
    expect(tokenRequests).toHaveLength(1);
  });

  it("keeps the old refresh token when Entra does not send a new one", async () => {
    await start(() => refreshedTokens({ refresh_token: undefined }));
    const id = await sessions.create({
      user,
      accessToken: "old-access-token",
      accessTokenExpiresAt: Date.now() - 1000,
      refreshToken: "old-refresh-token",
    });

    await getClients(id);

    expect((await sessions.getTokens(id))?.refreshToken).toBe("old-refresh-token");
  });

  it("makes a single refresh call for parallel requests with an expired token", async () => {
    await start(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return refreshedTokens();
    });
    const id = await sessions.create({
      user,
      accessToken: "old-access-token",
      accessTokenExpiresAt: Date.now() - 1000,
      refreshToken: "old-refresh-token",
    });

    const responses = await Promise.all([getClients(id), getClients(id), getClients(id)]);

    expect(responses.map((res) => res.status)).toEqual([200, 200, 200]);
    expect(tokenRequests).toHaveLength(1);
  });

  it("answers 401, ends the session and clears the cookie when Entra rejects the refresh token (invalid_grant)", async () => {
    await start(() =>
      Response.json(
        { error: "invalid_grant", error_description: "AADSTS700082: refresh token expired" },
        { status: 400 },
      ),
    );
    const id = await sessions.create({
      user,
      accessToken: "old-access-token",
      accessTokenExpiresAt: Date.now() - 1000,
      refreshToken: "old-refresh-token",
    });

    const res = await getClients(id);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "reauth_required" });
    expect(res.headers.get("set-cookie") ?? "").toMatch(
      new RegExp(`${SESSION_COOKIE}=;.*Expires=Thu, 01 Jan 1970`, "i"),
    );
    expect(await sessions.get(id)).toBeUndefined();
  });

  it("answers 401 and ends the session when the token is expired and there is no refresh token", async () => {
    const id = await sessions.create({
      user,
      accessToken: "old-access-token",
      accessTokenExpiresAt: Date.now() - 1000,
    });

    const res = await getClients(id);

    expect(res.status).toBe(401);
    expect(tokenRequests).toHaveLength(0);
    expect(await sessions.get(id)).toBeUndefined();
  });

  it("answers 401 for a session without any stored access token (created before this feature)", async () => {
    const id = await sessions.create({ user });

    const res = await getClients(id);

    expect(res.status).toBe(401);
    expect(await sessions.get(id)).toBeUndefined();
  });

  it("answers 503 and keeps the session when Entra is temporarily unavailable", async () => {
    await start(() =>
      Response.json({ error: "temporarily_unavailable" }, { status: 503 }),
    );
    const id = await sessions.create({
      user,
      accessToken: "old-access-token",
      accessTokenExpiresAt: Date.now() - 1000,
      refreshToken: "old-refresh-token",
    });

    const res = await getClients(id);

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "service_unavailable" });
    expect(await sessions.get(id)).toBeDefined();
    expect((await sessions.getTokens(id))?.refreshToken).toBe("old-refresh-token");
  });

  it("never logs tokens", async () => {
    const logs = vi.spyOn(console, "log");
    const id = await sessions.create({
      user,
      accessToken: "old-access-token",
      accessTokenExpiresAt: Date.now() - 1000,
      refreshToken: "old-refresh-token",
    });

    await getClients(id);

    const logged = logs.mock.calls.map((call) => String(call[0])).join("\n");
    expect(logged).toContain("token.refreshed");
    for (const secret of ["old-access-token", "old-refresh-token", "new-access-token", "new-refresh-token"]) {
      expect(logged).not.toContain(secret);
    }
  });
});
