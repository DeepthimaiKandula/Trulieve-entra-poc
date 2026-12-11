import { randomBytes } from "node:crypto";
import type { AuthenticatedIdentity } from "../auth/auth.service.js";
import type { TokenCipher } from "./tokenCipher.js";

/** What the callback hands to the store after a successful sign-in. */
export interface NewSession {
  user: AuthenticatedIdentity;
  /** Microsoft refresh token (only present when `offline_access` was granted). Encrypted before storage. */
  refreshToken?: string;
  /** Microsoft access token. Encrypted before storage. */
  accessToken?: string;
  /** Epoch ms after which the access token must be refreshed. */
  accessTokenExpiresAt?: number;
}

/** What the rest of the app can read back. Tokens are never returned. */
export interface StoredSession {
  user: AuthenticatedIdentity;
  createdAt: number;
}

/** Decrypted tokens. Backend-internal only: never send these to the browser or logs. */
export interface SessionTokens {
  accessToken?: string;
  accessTokenExpiresAt?: number;
  refreshToken?: string;
}

/** New values after a refresh. A missing refresh token keeps the one already stored. */
export interface TokenUpdate {
  accessToken: string;
  accessTokenExpiresAt: number;
  refreshToken?: string;
}

export interface SessionStore {
  /** Saves a session and returns its random id (the only value the browser holds). */
  create(data: NewSession): Promise<string>;
  /** Undefined if the id is malformed, unknown or expired. */
  get(id: string): Promise<StoredSession | undefined>;
  /** Decrypted tokens for backend use. Undefined if the session is malformed, unknown or expired. */
  getTokens(id: string): Promise<SessionTokens | undefined>;
  /**
   * Replaces the stored tokens (for example after a refresh). The session keeps its
   * original absolute lifetime. Returns false if the session no longer exists.
   */
  updateTokens(id: string, update: TokenUpdate): Promise<boolean>;
  /** Deletes the session. Deleting an unknown id is not an error. */
  destroy(id: string): Promise<void>;
}

/** The Redis commands the session store needs (a node-redis client satisfies it). */
export interface SessionRedisLike {
  /** `condition: "XX"`: only set if the key already exists (never resurrects a destroyed session). */
  set(key: string, value: string, options: { EX: number; condition?: "XX" }): Promise<unknown>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<unknown>;
}

interface PersistedSession {
  user: AuthenticatedIdentity;
  createdAt: number;
  encryptedRefreshToken?: string;
  encryptedAccessToken?: string;
  accessTokenExpiresAt?: number;
}

const KEY_PREFIX = "cs:session:";
const ID_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export const DEFAULT_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export function newSessionId(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Server-side sessions in Redis. Each record expires on its own after the TTL
 * (absolute lifetime). The tokens are encrypted and bound to their session id.
 */
export class RedisSessionStore implements SessionStore {
  constructor(
    private readonly redis: SessionRedisLike,
    private readonly cipher: TokenCipher,
    private readonly ttlMs = DEFAULT_SESSION_TTL_MS,
  ) {}

  async create({
    user,
    refreshToken,
    accessToken,
    accessTokenExpiresAt,
  }: NewSession): Promise<string> {
    const id = newSessionId();
    const record: PersistedSession = {
      user,
      createdAt: Date.now(),
      encryptedRefreshToken: refreshToken ? this.cipher.encrypt(refreshToken, id) : undefined,
      encryptedAccessToken: accessToken ? this.cipher.encrypt(accessToken, id) : undefined,
      accessTokenExpiresAt: accessToken ? accessTokenExpiresAt : undefined,
    };
    await this.redis.set(`${KEY_PREFIX}${id}`, JSON.stringify(record), {
      EX: Math.ceil(this.ttlMs / 1000),
    });
    return id;
  }

  private async load(id: string): Promise<PersistedSession | undefined> {
    // The id comes from a cookie (untrusted): never build a Redis key from a malformed one.
    if (!ID_FORMAT.test(id)) return undefined;
    const raw = await this.redis.get(`${KEY_PREFIX}${id}`);
    if (!raw) return undefined;
    try {
      return JSON.parse(raw) as PersistedSession;
    } catch {
      return undefined;
    }
  }

  async get(id: string): Promise<StoredSession | undefined> {
    const record = await this.load(id);
    return record ? { user: record.user, createdAt: record.createdAt } : undefined;
  }

  async getTokens(id: string): Promise<SessionTokens | undefined> {
    const record = await this.load(id);
    if (!record) return undefined;
    try {
      return {
        accessToken: record.encryptedAccessToken
          ? this.cipher.decrypt(record.encryptedAccessToken, id)
          : undefined,
        accessTokenExpiresAt: record.accessTokenExpiresAt,
        refreshToken: record.encryptedRefreshToken
          ? this.cipher.decrypt(record.encryptedRefreshToken, id)
          : undefined,
      };
    } catch {
      // Tampered or encrypted with another key: treat as no usable tokens.
      return undefined;
    }
  }

  async updateTokens(id: string, update: TokenUpdate): Promise<boolean> {
    const record = await this.load(id);
    if (!record) return false;

    // Refreshing a token must not extend the session: keep the original deadline.
    const remainingSeconds = Math.ceil((record.createdAt + this.ttlMs - Date.now()) / 1000);
    if (remainingSeconds <= 0) return false;

    const next: PersistedSession = {
      ...record,
      encryptedAccessToken: this.cipher.encrypt(update.accessToken, id),
      accessTokenExpiresAt: update.accessTokenExpiresAt,
      encryptedRefreshToken: update.refreshToken
        ? this.cipher.encrypt(update.refreshToken, id)
        : record.encryptedRefreshToken,
    };
    // XX: if the session was destroyed meanwhile (for example by logout), do not bring it back.
    const result = await this.redis.set(`${KEY_PREFIX}${id}`, JSON.stringify(next), {
      EX: remainingSeconds,
      condition: "XX",
    });
    return result !== null;
  }

  async destroy(id: string): Promise<void> {
    if (!ID_FORMAT.test(id)) return;
    await this.redis.del(`${KEY_PREFIX}${id}`);
  }
}
