export interface AppConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  webOrigin: string;
  /** Local debugging: log full /auth/callback values. Always false in production. */
  logAuthCallbackFull: boolean;
  /** Redis connection URL (login transactions now, sessions later). */
  redisUrl: string;
  /** 32-byte AES key that encrypts the refresh token stored in Redis. Backend only. */
  sessionEncryptionKey: Buffer;
  /** Absolute session lifetime in milliseconds. */
  sessionTtlMs: number;
  /**
   * Local testing only (never set in production): caps the access token lifetime, in
   * seconds, so the refresh flow can be watched in a minute instead of an hour.
   */
  devAccessTokenTtlSeconds?: number;
  entra: {
    tenantId: string;
    clientId: string;
    /** Client secret of the Web app registration. Backend only; never sent to the browser. */
    clientSecret: string;
    redirectUri: string;
    /** Space-delimited OIDC scopes (see ENTRA_SCOPE). */
    scope: string;
  };
}

/**
 * Sign-in scopes. `offline_access` makes Entra return a refresh token, which is
 * sensitive: it must be stored server-side only (never in the browser or logs).
 */
export const ENTRA_SCOPE = "openid profile offline_access";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Loads apps/api/.env.local if present. Real environment variables win over the file. */
export function loadEnvFile(): void {
  try {
    process.loadEnvFile(new URL("../../.env.local", import.meta.url));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

function nodeEnvIsProduction(env: NodeJS.ProcessEnv): boolean {
  return (env.NODE_ENV ?? "").trim() === "production";
}

/** Validates configuration at startup. Throws one error listing every problem. */
export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const problems: string[] = [];
  const get = (name: string): string => (env[name] ?? "").trim();

  const tenantId = get("ENTRA_TENANT_ID");
  if (!GUID.test(tenantId)) {
    problems.push("ENTRA_TENANT_ID must be the tenant GUID (never 'common').");
  }

  const clientId = get("ENTRA_CLIENT_ID");
  if (!GUID.test(clientId)) {
    problems.push("ENTRA_CLIENT_ID must be the app registration's Application (client) ID GUID.");
  }

  const clientSecret = get("ENTRA_CLIENT_SECRET");
  if (!clientSecret) {
    problems.push("ENTRA_CLIENT_SECRET is required for the token exchange (backend only).");
  }

  const redisUrl = get("REDIS_URL") || "redis://localhost:6379";
  try {
    new URL(redisUrl);
  } catch {
    problems.push("REDIS_URL must be an absolute URL, for example redis://localhost:6379.");
  }

  const sessionEncryptionKey = Buffer.from(get("SESSION_ENCRYPTION_KEY"), "base64");
  if (sessionEncryptionKey.length !== 32) {
    problems.push(
      "SESSION_ENCRYPTION_KEY must be 32 random bytes, base64-encoded. Generate one with: openssl rand -base64 32",
    );
  }

  const sessionTtlHours = Number(get("SESSION_TTL_HOURS") || 8);
  if (!Number.isFinite(sessionTtlHours) || sessionTtlHours <= 0 || sessionTtlHours > 24 * 30) {
    problems.push("SESSION_TTL_HOURS must be a number greater than 0 and at most 720.");
  }

  // Ignored in production: the real token lifetime always applies there.
  const devTtlRaw = get("DEV_ACCESS_TOKEN_TTL_SECONDS");
  let devAccessTokenTtlSeconds: number | undefined;
  if (devTtlRaw && nodeEnvIsProduction(env)) {
    console.warn("DEV_ACCESS_TOKEN_TTL_SECONDS is ignored in production.");
  } else if (devTtlRaw) {
    devAccessTokenTtlSeconds = Number(devTtlRaw);
    if (!Number.isFinite(devAccessTokenTtlSeconds) || devAccessTokenTtlSeconds <= 0) {
      problems.push("DEV_ACCESS_TOKEN_TTL_SECONDS must be a number of seconds greater than 0.");
    }
  }

  const port = Number(get("PORT") || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    problems.push("PORT must be an integer between 1 and 65535.");
  }

  const redirectUri = get("ENTRA_REDIRECT_URI") || `http://localhost:${port}/auth/callback`;
  try {
    new URL(redirectUri);
  } catch {
    problems.push("ENTRA_REDIRECT_URI must be an absolute URL.");
  }

  const nodeEnv = get("NODE_ENV") || "development";
  const isProduction = nodeEnv === "production";
  if (isProduction && !redirectUri.startsWith("https://")) {
    problems.push("ENTRA_REDIRECT_URI must use https in production.");
  }

  const webOrigin = (get("WEB_ORIGIN") || "http://localhost:5173").replace(/\/+$/, "");

  if (problems.length > 0) {
    throw new Error(`Invalid API configuration:\n - ${problems.join("\n - ")}`);
  }

  return {
    nodeEnv,
    isProduction,
    port,
    webOrigin,
    logAuthCallbackFull: !isProduction && get("LOG_AUTH_CALLBACK_FULL") === "true",
    redisUrl,
    sessionEncryptionKey,
    sessionTtlMs: Math.round(sessionTtlHours * 60 * 60 * 1000),
    devAccessTokenTtlSeconds,
    entra: { tenantId, clientId, clientSecret, redirectUri, scope: ENTRA_SCOPE },
  };
}
