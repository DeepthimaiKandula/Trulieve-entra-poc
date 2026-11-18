import type { TokenInfo } from "@repo/shared";

/** The delegated scope our API exposes ("Expose an API" in the app registration). */
export const REQUIRED_SCOPE = "access_as_user";

/**
 * The verified user. Built ONLY from claims of a token whose signature,
 * issuer, audience and expiry were already checked. Never trust user IDs or
 * roles sent by the browser in any other way.
 */
export type AuthUser = {
  /** `oid`: stable unique user ID in the tenant. Use this as the user key. */
  oid: string;
  /** `tid`: tenant the user signed in to. */
  tenantId: string;
  name?: string;
  /** `preferred_username`: usually the email. For display only. */
  username?: string;
  /** `roles`: app roles assigned to the user, e.g. "Admin". */
  roles: string[];
  token: TokenInfo;
};

/** The subset of Entra access token claims this API reads. */
export type EntraAccessTokenClaims = {
  oid?: string;
  tid?: string;
  name?: string;
  preferred_username?: string;
  scp?: string;
  roles?: unknown;
  azp?: string;
  iat?: number;
  exp?: number;
};

/** Maps verified token claims to the small user object our controllers need. */
export function toAuthUser(claims: EntraAccessTokenClaims, scopes: string[]): AuthUser {
  return {
    oid: String(claims.oid),
    tenantId: String(claims.tid),
    name: claims.name,
    username: claims.preferred_username,
    // `roles` only appears when the user is assigned an app role.
    roles: Array.isArray(claims.roles) ? claims.roles.filter((r): r is string => typeof r === "string") : [],
    token: {
      issuedAt: Number(claims.iat),
      expiresAt: Number(claims.exp),
      scopes,
      clientAppId: claims.azp,
    },
  };
}
