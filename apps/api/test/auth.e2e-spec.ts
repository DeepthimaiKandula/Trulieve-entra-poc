import { generateKeyPairSync } from "node:crypto";
import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { SIGNING_KEY_PROVIDER } from "../src/auth/signing-key.provider";
import { configureApp } from "../src/configure-app";

/**
 * End-to-end tests of the real app (guards, strategy, CORS). The only fake is
 * the signing key: instead of downloading Microsoft's keys we use a local key
 * pair, so we can mint tokens and no network is needed.
 */

// Same values as test/setup-env.ts.
const TENANT = process.env.ENTRA_TENANT_ID!;
const API_CLIENT_ID = process.env.ENTRA_API_CLIENT_ID!;
const WEB_ORIGIN = process.env.WEB_ORIGIN!;

const trusted = generateKeyPairSync("rsa", { modulusLength: 2048 });
const untrusted = generateKeyPairSync("rsa", { modulusLength: 2048 });

/** Mints a token shaped like an Entra v2 access token; override any claim. */
function mintToken(claims: Record<string, unknown> = {}, options: jwt.SignOptions = {}, key = trusted.privateKey) {
  return jwt.sign(
    {
      oid: "user-oid",
      tid: TENANT,
      name: "Test User",
      preferred_username: "test@contoso.com",
      scp: "access_as_user",
      roles: ["Admin"],
      azp: "spa-client-id",
      ...claims,
    },
    key,
    {
      algorithm: "RS256",
      keyid: "test-key",
      issuer: `https://login.microsoftonline.com/${TENANT}/v2.0`,
      audience: API_CLIENT_ID,
      expiresIn: "1h",
      ...options,
    },
  );
}

let app: NestExpressApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SIGNING_KEY_PROVIDER)
    .useValue((_req: unknown, _rawJwt: unknown, done: (err: unknown, key?: string) => void) =>
      done(null, trusted.publicKey.export({ type: "spki", format: "pem" }).toString()),
    )
    .compile();

  app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app);
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

const get = (path: string, token?: string) => {
  const req = request(app.getHttpServer()).get(path).set("Origin", WEB_ORIGIN);
  return token ? req.set("Authorization", `Bearer ${token}`) : req;
};

describe("public routes", () => {
  it("GET /api/health is 200 without a token", async () => {
    await get("/api/health").expect(200, { ok: true });
  });

  it("answers the CORS preflight for the React origin", async () => {
    const res = await request(app.getHttpServer())
      .options("/api/me")
      .set("Origin", WEB_ORIGIN)
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "authorization");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
    expect(res.headers["access-control-allow-headers"]).toContain("Authorization");
  });
});

describe("GET /api/me (token verification)", () => {
  it("401 without a token, with CORS headers", async () => {
    const res = await get("/api/me").expect(401);
    expect(res.body).toEqual({ error: "missing bearer token" });
    expect(res.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
  });

  it("401 for a garbage token", async () => {
    const res = await get("/api/me", "abc").expect(401);
    expect(res.body).toEqual({ error: "malformed token" });
  });

  it("401 'token expired' for an expired token, with WWW-Authenticate", async () => {
    // Expired 10 minutes ago: well outside the 30 second clock tolerance.
    const expired = mintToken({}, { expiresIn: -600 });
    const res = await get("/api/me", expired).expect(401);
    expect(res.body).toEqual({ error: "token expired" });
    expect(res.headers["www-authenticate"]).toContain('error_description="token expired"');
  });

  it("401 for a token issued to another API", async () => {
    const res = await get("/api/me", mintToken({}, { audience: "some-other-api" })).expect(401);
    expect(res.body).toEqual({ error: "invalid audience" });
  });

  it("401 for a token from another tenant", async () => {
    const res = await get("/api/me", mintToken({}, { issuer: "https://login.microsoftonline.com/other/v2.0" })).expect(401);
    expect(res.body).toEqual({ error: "invalid issuer" });
  });

  it("401 for a token signed by an unknown key", async () => {
    const res = await get("/api/me", mintToken({}, {}, untrusted.privateKey)).expect(401);
    expect(res.body).toEqual({ error: "invalid signature" });
  });

  it("401 for a token without the access_as_user scope", async () => {
    const res = await get("/api/me", mintToken({ scp: "User.Read" })).expect(401);
    expect(res.body).toEqual({ error: "missing scope access_as_user" });
  });

  it("200 with the user built from the verified token", async () => {
    const res = await get("/api/me", mintToken()).expect(200);
    expect(res.body).toMatchObject({
      oid: "user-oid",
      tenantId: TENANT,
      name: "Test User",
      username: "test@contoso.com",
      roles: ["Admin"],
      authMethod: "oidc",
      token: { scopes: ["access_as_user"], clientAppId: "spa-client-id" },
    });
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("GET /api/admin (role check)", () => {
  it("403 when the user lacks the Admin role", async () => {
    const res = await get("/api/admin", mintToken({ roles: [] })).expect(403);
    expect(res.body).toEqual({ error: "requires role: Admin" });
    expect(res.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
  });

  it("200 for an Admin", async () => {
    await get("/api/admin", mintToken()).expect(200, { message: "Hello admin, Test User" });
  });
});
