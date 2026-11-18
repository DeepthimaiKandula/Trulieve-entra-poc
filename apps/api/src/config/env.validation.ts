/**
 * Validates the API's environment variables (from apps/api/.env.local).
 *
 * ConfigModule calls `validateEnv` once at startup. If anything is wrong the
 * app refuses to start and prints exactly what to fix. Without this, a missing
 * tenant ID would not crash anything; every request would just fail with a
 * confusing 401.
 */

export type Env = {
  /** Directory (tenant) ID. Used to build the issuer and the signing-keys URL. */
  ENTRA_TENANT_ID: string;
  /** Client ID of the "EntraSample API" registration. Expected `aud` of tokens. */
  ENTRA_API_CLIENT_ID: string;
  /** Exact origin of the React app, e.g. http://localhost:5173. Used for CORS. */
  WEB_ORIGIN: string;
  /** Port to listen on. */
  PORT: number;
};

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateEnv(raw: Record<string, unknown>): Env {
  const read = (name: string) => (typeof raw[name] === "string" ? (raw[name] as string).trim() : "");

  const env: Env = {
    ENTRA_TENANT_ID: read("ENTRA_TENANT_ID"),
    ENTRA_API_CLIENT_ID: read("ENTRA_API_CLIENT_ID"),
    WEB_ORIGIN: read("WEB_ORIGIN"),
    PORT: Number(read("PORT") || 3000),
  };

  const problems: string[] = [];
  for (const name of ["ENTRA_TENANT_ID", "ENTRA_API_CLIENT_ID", "WEB_ORIGIN"] as const) {
    if (!env[name]) problems.push(`${name} is missing`);
  }

  // A single-tenant API must pin one tenant. "common"/"organizations" would make
  // the issuer check meaningless, so we insist on the tenant GUID.
  if (env.ENTRA_TENANT_ID && !GUID.test(env.ENTRA_TENANT_ID)) {
    problems.push("ENTRA_TENANT_ID must be the tenant GUID (not 'common' or a domain name)");
  }
  if (env.ENTRA_API_CLIENT_ID && !GUID.test(env.ENTRA_API_CLIENT_ID)) {
    problems.push("ENTRA_API_CLIENT_ID must be the API app registration's client ID (a GUID)");
  }

  // CORS compares origins as exact strings, so "http://localhost:5173/" (trailing
  // slash) would never match the browser's "http://localhost:5173".
  if (env.WEB_ORIGIN) {
    try {
      if (new URL(env.WEB_ORIGIN).origin !== env.WEB_ORIGIN) {
        problems.push("WEB_ORIGIN must be a bare origin like http://localhost:5173 (no path, no trailing slash)");
      }
    } catch {
      problems.push("WEB_ORIGIN is not a valid URL");
    }
  }

  if (!Number.isInteger(env.PORT) || env.PORT <= 0) {
    problems.push("PORT must be a positive whole number");
  }

  if (problems.length > 0) {
    throw new Error(`Invalid API configuration (apps/api/.env.local):\n  - ${problems.join("\n  - ")}`);
  }
  return env;
}
