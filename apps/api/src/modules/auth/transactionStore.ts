import { randomBytes } from "node:crypto";

/** Short-lived record of one in-flight login. Never sent to the browser. */
export interface LoginTransaction {
  state: string;
  nonce: string;
  codeVerifier: string;
  createdAt: number;
}

export interface TransactionStore {
  /** Saves a transaction and returns its opaque id (the only value the browser holds). */
  create(data: Omit<LoginTransaction, "createdAt">): Promise<string>;
  /** Returns and deletes the transaction (single use). Undefined if missing or expired. */
  consume(id: string): Promise<LoginTransaction | undefined>;
}

export const TRANSACTION_TTL_MS = 10 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 10_000;

export function newTransactionId(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * In-memory store. Used by tests; the running API uses RedisTransactionStore so
 * transactions survive restarts and work across several API instances.
 */
export class InMemoryTransactionStore implements TransactionStore {
  private readonly entries = new Map<string, LoginTransaction>();

  constructor(
    private readonly ttlMs = TRANSACTION_TTL_MS,
    private readonly maxEntries = DEFAULT_MAX_ENTRIES,
  ) {
    const sweeper = setInterval(() => this.sweep(), 60_000);
    sweeper.unref();
  }

  async create(data: Omit<LoginTransaction, "createdAt">): Promise<string> {
    this.sweep();
    if (this.entries.size >= this.maxEntries) {
      // Map keeps insertion order, so the first key is the oldest.
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    const id = newTransactionId();
    this.entries.set(id, { ...data, createdAt: Date.now() });
    return id;
  }

  async consume(id: string): Promise<LoginTransaction | undefined> {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    this.entries.delete(id);
    return Date.now() - entry.createdAt > this.ttlMs ? undefined : entry;
  }

  private sweep(): void {
    const now = Date.now();
    // forEach (not for...of) so this compiles under any TS target; deleting while iterating a Map is safe.
    this.entries.forEach((entry, id) => {
      if (now - entry.createdAt > this.ttlMs) this.entries.delete(id);
    });
  }
}
