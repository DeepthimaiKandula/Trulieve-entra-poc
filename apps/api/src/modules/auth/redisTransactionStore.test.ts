import { describe, expect, it } from "vitest";
import { RedisTransactionStore, type RedisLike } from "./redisTransactionStore.js";

function fakeRedis() {
  const data = new Map<string, { value: string; ex: number }>();
  const redis: RedisLike = {
    async set(key, value, options) {
      data.set(key, { value, ex: options.EX });
    },
    async getDel(key) {
      const entry = data.get(key);
      data.delete(key);
      return entry?.value ?? null;
    },
  };
  return { redis, data };
}

describe("RedisTransactionStore", () => {
  const tx = { state: "s", nonce: "n", codeVerifier: "v" };

  it("stores a transaction with an expiry and returns it exactly once", async () => {
    const { redis, data } = fakeRedis();
    const store = new RedisTransactionStore(redis, 600_000);

    const id = await store.create(tx);

    expect([...data.values()][0]?.ex).toBe(600);
    expect(await store.consume(id)).toMatchObject(tx);
    expect(await store.consume(id)).toBeUndefined();
  });

  it("returns undefined for unknown ids and corrupt values", async () => {
    const { redis } = fakeRedis();
    const store = new RedisTransactionStore(redis);
    expect(await store.consume("nope")).toBeUndefined();

    await redis.set("cs:login-tx:bad", "{not json", { EX: 10 });
    expect(await store.consume("bad")).toBeUndefined();
  });
});
