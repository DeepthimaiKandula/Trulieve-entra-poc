import {
  newTransactionId,
  TRANSACTION_TTL_MS,
  type LoginTransaction,
  type TransactionStore,
} from "./transactionStore.js";

/** The only Redis commands this store needs (a node-redis client satisfies it). */
export interface RedisLike {
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
  getDel(key: string): Promise<string | null>;
}

const KEY_PREFIX = "cs:login-tx:";

/**
 * Login transactions in Redis. Each one expires on its own after the TTL, and
 * consume() uses GETDEL so a transaction can be used exactly once, atomically.
 */
export class RedisTransactionStore implements TransactionStore {
  constructor(
    private readonly redis: RedisLike,
    private readonly ttlMs = TRANSACTION_TTL_MS,
  ) {}

  async create(data: Omit<LoginTransaction, "createdAt">): Promise<string> {
    const id = newTransactionId();
    const record: LoginTransaction = { ...data, createdAt: Date.now() };
    await this.redis.set(`${KEY_PREFIX}${id}`, JSON.stringify(record), {
      EX: Math.ceil(this.ttlMs / 1000),
    });
    return id;
  }

  async consume(id: string): Promise<LoginTransaction | undefined> {
    const raw = await this.redis.getDel(`${KEY_PREFIX}${id}`);
    if (!raw) return undefined;
    try {
      console.log("raw", raw);
      return JSON.parse(raw) as LoginTransaction;
    } catch {
      return undefined;
    }
  }
}
