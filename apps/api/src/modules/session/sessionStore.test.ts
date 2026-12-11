import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { fakeRedis } from "../../test/fakeRedis.js";
import { RedisSessionStore } from "./sessionStore.js";
import { createTokenCipher } from "./tokenCipher.js";

const user = { subject: "sub-1", name: "Ada Lovelace", username: "ada@example.com" };

function setup(ttlMs = 8 * 60 * 60 * 1000) {
  const fake = fakeRedis();
  const cipher = createTokenCipher(randomBytes(32));
  return { ...fake, cipher, store: new RedisSessionStore(fake.redis, cipher, ttlMs) };
}

describe("RedisSessionStore", () => {
  it("creates a session with a random id, a TTL, and reads the user back without tokens", async () => {
    const { store, ttlSeconds } = setup(8 * 60 * 60 * 1000);

    const id = await store.create({ user, refreshToken: "refresh-token-value" });

    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect([...ttlSeconds.values()]).toEqual([8 * 60 * 60]);
    const session = await store.get(id);
    expect(session?.user).toEqual(user);
    expect(JSON.stringify(session)).not.toContain("refresh-token-value");
  });

  it("stores the refresh token encrypted, never in plain text", async () => {
    const { store, data, cipher } = setup();

    const id = await store.create({ user, refreshToken: "refresh-token-value" });

    const raw = data.get(`cs:session:${id}`) ?? "";
    expect(raw).not.toContain("refresh-token-value");
    const encrypted = (JSON.parse(raw) as { encryptedRefreshToken: string }).encryptedRefreshToken;
    expect(cipher.decrypt(encrypted, id)).toBe("refresh-token-value");
  });

  it("works without a refresh token", async () => {
    const { store, data } = setup();

    const id = await store.create({ user });

    expect(await store.get(id)).toMatchObject({ user });
    expect(data.get(`cs:session:${id}`)).not.toContain("encryptedRefreshToken");
  });

  it("gives every session a different id", async () => {
    const { store } = setup();

    expect(await store.create({ user })).not.toBe(await store.create({ user }));
  });

  it("returns undefined for unknown, expired or malformed ids without touching Redis keys", async () => {
    const { store, data } = setup();
    await store.create({ user });
    const before = data.size;

    expect(await store.get("a".repeat(43))).toBeUndefined();
    expect(await store.get("../../etc/passwd")).toBeUndefined();
    expect(await store.get("")).toBeUndefined();
    expect(data.size).toBe(before);
  });

  it("destroys a session and treats a second destroy as a no-op", async () => {
    const { store } = setup();
    const id = await store.create({ user });

    await store.destroy(id);
    await store.destroy(id);

    expect(await store.get(id)).toBeUndefined();
  });

  it("stores the access token encrypted with its expiry, and getTokens decrypts both tokens", async () => {
    const { store, data } = setup();
    const expiresAt = Date.now() + 60 * 60 * 1000;

    const id = await store.create({
      user,
      accessToken: "access-token-value",
      accessTokenExpiresAt: expiresAt,
      refreshToken: "refresh-token-value",
    });

    const raw = data.get(`cs:session:${id}`) ?? "";
    expect(raw).not.toContain("access-token-value");
    expect(raw).not.toContain("refresh-token-value");
    expect(JSON.parse(raw)).toMatchObject({ user, accessTokenExpiresAt: expiresAt });
    expect(await store.getTokens(id)).toEqual({
      accessToken: "access-token-value",
      accessTokenExpiresAt: expiresAt,
      refreshToken: "refresh-token-value",
    });
    expect(JSON.stringify(await store.get(id))).not.toContain("token-value");
  });

  it("returns undefined tokens for unknown ids and for tampered records", async () => {
    const { store, data } = setup();
    const id = await store.create({ user, accessToken: "a", accessTokenExpiresAt: 1, refreshToken: "r" });
    const record = JSON.parse(data.get(`cs:session:${id}`)!) as { encryptedAccessToken: string };
    record.encryptedAccessToken = record.encryptedAccessToken.slice(0, -2) + "AA";
    data.set(`cs:session:${id}`, JSON.stringify(record));

    expect(await store.getTokens("a".repeat(43))).toBeUndefined();
    expect(await store.getTokens(id)).toBeUndefined();
  });

  describe("updateTokens", () => {
    it("replaces the tokens, rotates the refresh token and keeps the user", async () => {
      const { store } = setup();
      const id = await store.create({ user, accessToken: "a1", accessTokenExpiresAt: 1, refreshToken: "r1" });

      const saved = await store.updateTokens(id, { accessToken: "a2", accessTokenExpiresAt: 2, refreshToken: "r2" });

      expect(saved).toBe(true);
      expect(await store.getTokens(id)).toEqual({
        accessToken: "a2",
        accessTokenExpiresAt: 2,
        refreshToken: "r2",
      });
      expect((await store.get(id))?.user).toEqual(user);
    });

    it("keeps the stored refresh token when none is given", async () => {
      const { store } = setup();
      const id = await store.create({ user, accessToken: "a1", accessTokenExpiresAt: 1, refreshToken: "r1" });

      await store.updateTokens(id, { accessToken: "a2", accessTokenExpiresAt: 2 });

      expect((await store.getTokens(id))?.refreshToken).toBe("r1");
    });

    it("keeps the original session deadline instead of restarting the full lifetime", async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
        const { store, ttlSeconds } = setup(8 * 60 * 60 * 1000);
        const id = await store.create({ user, accessToken: "a1", accessTokenExpiresAt: 1, refreshToken: "r1" });

        vi.setSystemTime(new Date("2026-01-01T03:00:00Z"));
        await store.updateTokens(id, { accessToken: "a2", accessTokenExpiresAt: 2, refreshToken: "r2" });

        expect(ttlSeconds.get(`cs:session:${id}`)).toBe(5 * 60 * 60);
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not bring back a session that was destroyed, and refuses malformed ids", async () => {
      const { store, data } = setup();
      const id = await store.create({ user, accessToken: "a1", accessTokenExpiresAt: 1, refreshToken: "r1" });
      await store.destroy(id);

      expect(await store.updateTokens(id, { accessToken: "a2", accessTokenExpiresAt: 2 })).toBe(false);
      expect(await store.updateTokens("nope", { accessToken: "a2", accessTokenExpiresAt: 2 })).toBe(false);
      expect(data.size).toBe(0);
    });

    it("does not write when the session lifetime is already over", async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
        const { store } = setup(60 * 60 * 1000);
        const id = await store.create({ user, accessToken: "a1", accessTokenExpiresAt: 1, refreshToken: "r1" });

        vi.setSystemTime(new Date("2026-01-01T02:00:00Z"));

        expect(await store.updateTokens(id, { accessToken: "a2", accessTokenExpiresAt: 2 })).toBe(false);
        expect((await store.getTokens(id))?.accessToken).toBe("a1");
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("treats a corrupted record as no session", async () => {
    const { store, redis } = setup();
    const id = "b".repeat(43);
    await redis.set(`cs:session:${id}`, "{not json", { EX: 10 });

    expect(await store.get(id)).toBeUndefined();
  });
});
