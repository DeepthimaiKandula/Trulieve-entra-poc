/**
 * Types shared by the React app (apps/web) and the NestJS API (apps/api).
 * Keeping them in one place means a change to the API response shape
 * is caught by the TypeScript compiler in both apps.
 * Types only: both apps use `import type`, so nothing here exists at runtime.
 */

/**
 * Facts about the access token, taken from the token AFTER the API verified it.
 * Times are Unix seconds (same unit as the JWT `iat` / `exp` claims).
 */
export type TokenInfo = {
  /** `iat`: when Entra issued the token. */
  issuedAt: number;
  /** `exp`: after this moment the API rejects the token with 401 "token expired". */
  expiresAt: number;
  /** `scp`: delegated scopes the user consented to (must include access_as_user). */
  scopes: string[];
  /** `azp`: client ID of the app that requested the token (our SPA). */
  clientAppId?: string;
};

/** Response of GET /api/me: who the signed-in user is, according to the API. */
export type MeResponse = {
  /** `oid`: the user's stable, unique object ID in the tenant. Use this as the user key. */
  oid: string;
  /** `tid`: the tenant (directory) the user signed in to. */
  tenantId: string;
  /** `name`: display name. Optional because it depends on token configuration. */
  name?: string;
  /** `preferred_username`: usually the email/UPN. For display only, never as a key. */
  username?: string;
  /** `roles`: app roles assigned to the user on the API registration (e.g. "Admin"). */
  roles: string[];
  /** How the user signed in. Track A (MSAL) is "oidc". Track B would be "saml". */
  authMethod: "oidc" | "saml";
  /** Present for OIDC: details of the verified access token. */
  token?: TokenInfo;
};

/** Response of GET /api/admin (only for users with the "Admin" app role). */
export type AdminResponse = {
  message: string;
};

/** Shape of every error body the API returns (401, 403, 500). */
export type ApiErrorBody = {
  error: string;
};
