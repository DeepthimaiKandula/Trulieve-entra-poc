import * as client from "openid-client";
import type { SessionStore } from "../session/sessionStore.js";
import { resolveAccessTokenExpiry } from "./accessTokenExpiry.js";
import type { OidcConfigProvider } from "./oidc.js";

/** Refresh when the token has this long or less left, so it cannot expire mid-request. */
export const EXPIRY_SKEW_MS = 60_000;

/** The user must sign in again: there is no usable session or refresh token left. */
export class ReauthRequiredError extends Error {
  constructor(
    /** Internal-only reason for server logs. Never sent to the browser. */
    readonly reason: string,
  ) {
    super("reauth_required");
    this.name = "ReauthRequiredError";
  }
}

export interface ValidAccessToken {
  accessToken: string;
  /** True when this call had to refresh the token with Entra. */
  refreshed: boolean;
}

/** Entra answers with these when the refresh token can no longer be used. */
const REAUTH_ERRORS = new Set([
  "invalid_grant",
  "interaction_required",
  "consent_required",
  "login_required",
]);

export interface TokenServiceOptions {
  sessions: SessionStore;
  getOidcConfig: OidcConfigProvider;
  scope: string;
  /** Non-production only: cap the access token lifetime (seconds). */
  devAccessTokenTtlSeconds?: number;
  now?: () => number;
}

function logEvent(event: string, fields: Record<string, unknown> = {}): void {
  // Never put tokens in here.
  console.log(JSON.stringify({ level: "info", event, ...fields }));
}

/**
 * Gives backend code an access token that is not expired, refreshing it with the
 * stored refresh token when needed. The browser never takes part in this.
 */
export class TokenService {
  private readonly sessions: SessionStore;
  private readonly getOidcConfig: OidcConfigProvider;
  private readonly scope: string;
  private readonly devAccessTokenTtlSeconds?: number;
  private readonly now: () => number;
  /** One in-flight check/refresh per session: parallel calls share it (single instance only). */
  private readonly inFlight = new Map<string, Promise<ValidAccessToken>>();

  constructor(options: TokenServiceOptions) {
    this.sessions = options.sessions;
    this.getOidcConfig = options.getOidcConfig;
    this.scope = options.scope;
    this.devAccessTokenTtlSeconds = options.devAccessTokenTtlSeconds;
    this.now = options.now ?? Date.now;
  }

  /**
   * Returns the stored access token if it is still valid, otherwise refreshes it first.
   * Throws ReauthRequiredError if the user has to sign in again.
   */
  getValidAccessToken(sessionId: string): Promise<ValidAccessToken> {
    const running = this.inFlight.get(sessionId);
    if (running) return running;

    const operation = this.resolve(sessionId).finally(() => {
      this.inFlight.delete(sessionId);
    });
    this.inFlight.set(sessionId, operation);
    return operation;
  }

  private async resolve(sessionId: string): Promise<ValidAccessToken> {
    const tokens = await this.sessions.getTokens(sessionId);
    if (!tokens) throw new ReauthRequiredError("no session");

    const { accessToken, accessTokenExpiresAt, refreshToken } = tokens;
    if (accessToken && accessTokenExpiresAt !== undefined) {
      const msLeft = accessTokenExpiresAt - this.now();
      if (msLeft > EXPIRY_SKEW_MS) {
        logEvent("token.access_valid", { secondsLeft: Math.floor(msLeft / 1000) });
        return { accessToken, refreshed: false };
      }
    }

    logEvent("token.access_expired", { action: "refreshing" });
    if (!refreshToken) {
      await this.sessions.destroy(sessionId);
      throw new ReauthRequiredError("no refresh token");
    }
    return this.refresh(sessionId, refreshToken);
  }

  private async refresh(sessionId: string, refreshToken: string): Promise<ValidAccessToken> {
    let response: Awaited<ReturnType<typeof client.refreshTokenGrant>>;
    try {
      const oidcConfig = await this.getOidcConfig();
      response = await client.refreshTokenGrant(oidcConfig, refreshToken, { scope: this.scope });
    } catch (error) {
      if (error instanceof client.ResponseBodyError && REAUTH_ERRORS.has(error.error)) {
        await this.sessions.destroy(sessionId);
        throw new ReauthRequiredError(`refresh rejected: ${error.error}`);
      }
      // Network problems or a temporary Entra error: the session is still fine, so keep it.
      throw error;
    }

    const accessToken = response.access_token;
    if (!accessToken) throw new Error("Entra refresh response had no access_token");

    // Entra rotates refresh tokens: the new one must replace the old one.
    // Expiry comes from the refreshed ID token's `exp` (same rule as at login).
    const accessTokenExpiresAt = resolveAccessTokenExpiry({
      idTokenExp: response.claims()?.exp,
      expiresInSeconds: response.expires_in,
      devCapSeconds: this.devAccessTokenTtlSeconds,
      now: this.now(),
    });
    const saved = await this.sessions.updateTokens(sessionId, {
      accessToken,
      accessTokenExpiresAt,
      refreshToken: response.refresh_token,
    });
    if (!saved) throw new ReauthRequiredError("session ended during refresh");

    logEvent("token.refreshed", {
      newSecondsLeft: Math.floor((accessTokenExpiresAt - this.now()) / 1000),
      refreshTokenRotated: response.refresh_token !== undefined,
    });
    return { accessToken, refreshed: true };
  }
}
