import { timingSafeEqual } from "node:crypto";
import * as client from "openid-client";
import type { AppConfig } from "../../config/env.js";
import { resolveAccessTokenExpiry } from "./accessTokenExpiry.js";
import type { OidcConfigProvider } from "./oidc.js";
import type { TransactionStore } from "./transactionStore.js";

export interface LoginStart {
  /** Entra authorization URL to redirect the browser to. */
  authorizationUrl: string;
  /** Opaque id of the stored transaction, to be bound to the browser by a cookie. */
  transactionId: string;
}

/** Safe, short codes that may reach the browser as `/?error=<code>`. */
export type CallbackErrorCode =
  | "login_expired"
  | "state_mismatch"
  | "access_denied"
  | "provider_error"
  | "token_exchange_failed"
  | "session_failed";

export class CallbackError extends Error {
  constructor(
    readonly code: CallbackErrorCode,
    /** Internal-only context for server logs. Never sent to the browser. */
    readonly detail?: string,
  ) {
    super(code);
    this.name = "CallbackError";
  }
}

/** The validated identity from the ID token. Raw tokens are not kept (yet). */
export interface AuthenticatedIdentity {
  subject: string;
  name?: string;
  username?: string;
  objectId?: string;
  tenantId?: string;
}

/** Result of a successful sign-in. The ID token is dropped after validation. */
export interface CompletedLogin {
  identity: AuthenticatedIdentity;
  /** Present only when Entra granted `offline_access`. Sensitive: store encrypted, server-side only. */
  refreshToken?: string;
  /** Sensitive: store encrypted, server-side only. */
  accessToken: string;
  /** Epoch ms after which the access token must be refreshed (ID token `exp`). */
  accessTokenExpiresAt: number;
}

export interface CallbackInput {
  /** Value of the login transaction cookie (undefined if the browser did not send it). */
  transactionId: string | undefined;
  /** Raw query string Microsoft sent to /auth/callback, without the leading "?". */
  rawQuery: string;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export class AuthService {
  constructor(
    private readonly entra: AppConfig["entra"],
    private readonly getOidcConfig: OidcConfigProvider,
    private readonly transactions: TransactionStore,
    /** Non-production only: cap the access token lifetime (seconds) to test refreshes quickly. */
    private readonly devAccessTokenTtlSeconds?: number,
  ) {}

  /**
   * Creates state, nonce and a PKCE S256 pair, stores them server-side, and
   * builds the Entra /authorize URL from discovery metadata.
   */
  async startLogin(): Promise<LoginStart> {
    const oidcConfig = await this.getOidcConfig();

    const state = client.randomState();
    const nonce = client.randomNonce();
    const codeVerifier = client.randomPKCECodeVerifier();
    const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);

    console.log("buildAuthorizationUrl", 
      { redirect_uri: this.entra.redirectUri,
         scope: this.entra.scope, response_type: "code",
          response_mode: "query", state, nonce, 
          code_challenge: codeChallenge, code_challenge_method: "S256" });

    const authorizationUrl = client.buildAuthorizationUrl(oidcConfig, {
      redirect_uri: this.entra.redirectUri,
      scope: this.entra.scope,
      response_type: "code",
      response_mode: "query",
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    const transactionId = await this.transactions.create({ state, nonce, codeVerifier });
    console.log("transactionId", transactionId);
    console.log("authorizationUrl", authorizationUrl.href);
    console.log("authorizationUrl", authorizationUrl.toString());
    return { authorizationUrl: authorizationUrl.href, transactionId };
  }

  /**
   * Handles what Microsoft sent back to /auth/callback.
   * Throws CallbackError (with a browser-safe code) on any failure.
   */
  async completeLogin({ transactionId, rawQuery }: CallbackInput): Promise<CompletedLogin> {
    // The callback URL as Microsoft called it: our registered redirect URI + its query string.
    const callbackUrl = new URL(this.entra.redirectUri);
    callbackUrl.search = rawQuery;
    const params = callbackUrl.searchParams;

    // ── Step 1: Check state ────────────────────────────────────────────────
    // Load the login transaction this browser started (single use) and make
    // sure Microsoft echoed back the same `state` we generated for it.
    const transaction = transactionId ? await this.transactions.consume(transactionId) : undefined;
    if (!transaction) throw new CallbackError("login_expired", "no login transaction for this browser");

    const returnedError = params.get("error");
    if (returnedError) {
      throw new CallbackError(
        returnedError === "access_denied" ? "access_denied" : "provider_error",
        returnedError,
      );
    }

    const returnedState = params.get("state");
    if (!returnedState || !safeEqual(returnedState, transaction.state)) {
      throw new CallbackError("state_mismatch");
    }

    // ── Step 2: Exchange the code for tokens (server -> Microsoft) ─────────
    // openid-client POSTs code + code_verifier + redirect_uri + client secret
    // to the token endpoint.
    //
    // ── Step 3: Validate the ID token ──────────────────────────────────────
    // The same call verifies the ID token's issuer, audience, expiry and
    // nonce, and re-checks `state`. It throws if any of them is wrong.
    const oidcConfig = await this.getOidcConfig();
    let tokens: Awaited<ReturnType<typeof client.authorizationCodeGrant>>;
    try {
      tokens = await client.authorizationCodeGrant(oidcConfig, callbackUrl, {
        pkceCodeVerifier: transaction.codeVerifier,
        expectedState: transaction.state,
        expectedNonce: transaction.nonce,
        idTokenExpected: true,
      });
      console.log("token response fields", Object.keys(tokens)); 
      console.log("token response fields", tokens.access_token); // e.g. access_token, id_token, token_type
      console.log("token response fields", tokens.id_token); // e.g. access_token, id_token, token_type
      console.log("token response fields", tokens.token_type); // e.g. access_token, id_token, token_type
      console.log("token response fields", tokens.expires_in); // e.g. access_token, id_token, token_type
      console.log("token response fields", tokens.scope); // e.g. access_token, id_token, token_type
      console.log("token response fields", tokens.refresh_token); // e.g. access_token, id_token, token_type
      console.log("token response fields", tokens.error); // e.g. access_token, id_token, token_type
      console.log("token response fields", tokens.error_description); // e.g. access_token, id_token, token_type
      console.log("token response fields", tokens.error_uri); // e.g. access_token, id_token, token_type
      console.log("token response fields", tokens.error_codes); // e.g. access_token, id_token, token_type
    } catch (error) {
      // Library errors can carry provider details: keep only the name/code for logs.
      // Microsoft's AADSTS number (for example AADSTS7000215) is a diagnostic code, not a secret.
      const aadsts = /AADSTS\d+/.exec(
        error instanceof client.ResponseBodyError ? String(error.error_description ?? "") : "",
      )?.[0];
      const detail =
        error instanceof client.ResponseBodyError
          ? `${error.name}:${error.error}${aadsts ? `:${aadsts}` : ""}`
          : error instanceof Error
            ? error.name
            : "UnknownError";
      throw new CallbackError("token_exchange_failed", detail);
    }

    const claims = tokens.claims();
    console.log("claims", claims);
    const subject = asString(claims?.sub);
    if (!claims || !subject) throw new CallbackError("token_exchange_failed", "no id_token claims");

    // Only identity claims and the refresh token leave this function; the access
    // token and ID token are dropped here.
    console.log("authenticated identity", {
      subject,
      name: asString(claims.name),
      username: asString(claims.preferred_username),
      objectId: asString(claims.oid),
      tenantId: asString(claims.tid),
    });

    const accessToken = asString(tokens.access_token);
    if (!accessToken) throw new CallbackError("token_exchange_failed", "no access_token");

    // Identity claims, the refresh token and the access token (with its expiry) leave
    // this function; the ID token itself is dropped here.
    return {
      identity: {
        subject,
        name: asString(claims.name),
        username: asString(claims.preferred_username),
        objectId: asString(claims.oid),
        tenantId: asString(claims.tid),
      },
      refreshToken: asString(tokens.refresh_token),
      accessToken,
      accessTokenExpiresAt: resolveAccessTokenExpiry({
        idTokenExp: claims.exp,
        expiresInSeconds: tokens.expires_in,
        devCapSeconds: this.devAccessTokenTtlSeconds,
      }),
    };
  }
}
