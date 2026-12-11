import * as client from "openid-client";
import type { AppConfig } from "../../config/env.js";

export type OidcConfigProvider = () => Promise<client.Configuration>;

/**
 * Lazily runs OIDC discovery against the tenant-specific v2.0 authority and
 * caches the result. A failed discovery is not cached, so the next request retries.
 */
export function createOidcConfigProvider(config: AppConfig["entra"]): OidcConfigProvider {
  const issuer = new URL(`https://login.microsoftonline.com/${config.tenantId}/v2.0`);
  let cached: Promise<client.Configuration> | undefined;

  return () => {
    // The client secret authenticates this backend to the token endpoint (client_secret_post).
    cached ??= client
      .discovery(issuer, config.clientId, undefined, client.ClientSecretPost(config.clientSecret))
      .catch((error: unknown) => {
        cached = undefined;
        throw error;
      });
    console.log("cached oidc config", cached);
    return cached;
  };
}
