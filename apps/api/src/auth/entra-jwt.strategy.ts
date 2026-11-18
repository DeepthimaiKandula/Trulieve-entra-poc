import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy, type SecretOrKeyProvider } from "passport-jwt";
import type { Env } from "../config/env.validation";
import { REQUIRED_SCOPE, toAuthUser, type AuthUser, type EntraAccessTokenClaims } from "./auth-user";
import { SIGNING_KEY_PROVIDER } from "./signing-key.provider";

/** Name used by `AuthGuard("entra-jwt")`. */
export const ENTRA_JWT = "entra-jwt";

/**
 * Verifies Entra ID access tokens sent by the React app.
 *
 * An access token is a signed JWT. Anyone can read it, but only Microsoft can
 * sign it. The API trusts a token only after all of these checks pass:
 *   1. Signature : signed by one of Microsoft's keys for our tenant.
 *   2. iss       : issued by OUR tenant's v2.0 endpoint.
 *   3. aud       : issued FOR this API (not for Graph or another app).
 *   4. exp / nbf : not expired and already valid.
 *   5. scp       : the user delegated the "access_as_user" permission.
 * passport-jwt does 1-4 before calling `validate`. We do 5 in `validate`.
 *
 * Docs: https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens
 */
@Injectable()
export class EntraJwtStrategy extends PassportStrategy(Strategy, ENTRA_JWT) {
  constructor(
    config: ConfigService<Env, true>,
    @Inject(SIGNING_KEY_PROVIDER) signingKey: SecretOrKeyProvider,
  ) {
    const tenantId = config.get("ENTRA_TENANT_ID", { infer: true });
    const apiClientId = config.get("ENTRA_API_CLIENT_ID", { infer: true });

    super({
      // Reads "Authorization: Bearer <token>".
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKeyProvider: signingKey,
      // v2.0 tokens use this issuer. If you get "jwt issuer invalid", set
      // requestedAccessTokenVersion = 2 in the API registration's manifest.
      issuer: `https://login.microsoftonline.com/${tenantId}/v2.0`,
      // v2.0 tokens carry the API's client ID as `aud`. The "api://<id>" form is
      // also accepted because some tenants issue it; both identify this API.
      audience: [apiClientId, `api://${apiClientId}`],
      // Entra signs access tokens with RS256. Pinning it blocks "alg" downgrade tricks.
      algorithms: ["RS256"],
      // Never accept expired tokens. Expiry is what forces the client to refresh.
      ignoreExpiration: false,
      // Small allowance (seconds) for clock differences with Microsoft.
      jsonWebTokenOptions: { clockTolerance: 30 },
    });
  }

  /**
   * Runs only after the signature and standard claims are valid.
   * Whatever we return becomes `request.user` (see @CurrentUser()).
   */
  validate(claims: EntraAccessTokenClaims): AuthUser {
    // `scp` is a space-separated list of delegated scopes, e.g. "access_as_user".
    const scopes = typeof claims.scp === "string" ? claims.scp.split(" ") : [];
    if (!scopes.includes(REQUIRED_SCOPE)) {
      throw new UnauthorizedException({ error: `missing scope ${REQUIRED_SCOPE}` });
    }
    return toAuthUser(claims, scopes);
  }
}
