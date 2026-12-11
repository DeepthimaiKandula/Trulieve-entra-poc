import type { SessionRedisLike } from "../modules/session/sessionStore.js";

/** A Map-backed stand-in for the Redis commands the session store uses. */
export function fakeRedis() {
  const data = new Map<string, string>();
  const ttlSeconds = new Map<string, number>();
  const redis: SessionRedisLike = {
    async set(key, value, options) {
      // Like Redis, XX returns null (and writes nothing) when the key does not exist.
      if (options.condition === "XX" && !data.has(key)) return null;
      data.set(key, value);
      ttlSeconds.set(key, options.EX);
      return "OK";
    },
    async get(key) {
      return data.get(key) ?? null;
    },
    async del(key) {
      return data.delete(key) ? 1 : 0;
    },
  };
  return { redis, data, ttlSeconds };
}
