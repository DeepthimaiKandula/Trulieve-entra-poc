import type { Provider } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { passportJwtSecret } from "jwks-rsa";
import type { SecretOrKeyProvider } from "passport-jwt";
import type { Env } from "../config/env.validation";

/** Injection token for "give me the public key that signed this token". */
export const SIGNING_KEY_PROVIDER = Symbol("SIGNING_KEY_PROVIDER");

/**
 * Supplies Microsoft's public signing keys to passport-jwt.
 *
 * Entra signs tokens with a private key and publishes the matching public keys
 * at the tenant's JWKS URL. Each token header has a `kid` (key id) saying which
 * key signed it. jwks-rsa downloads the key list, picks the key by `kid`, and
 * caches it in memory.
 *
 * Key rotation: Microsoft rotates keys regularly. When a token arrives with a
 * `kid` that is not cached, jwks-rsa downloads the list again, so rotation needs
 * no code change or restart. `rateLimit` stops a flood of fake `kid`s from
 * hammering Microsoft's endpoint.
 *
 * It is a separate provider so tests can swap in a local key.
 */
export const signingKeyProvider: Provider = {
  provide: SIGNING_KEY_PROVIDER,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>): SecretOrKeyProvider =>
    passportJwtSecret({
      jwksUri: `https://login.microsoftonline.com/${config.get("ENTRA_TENANT_ID", { infer: true })}/discovery/v2.0/keys`,
      cache: true,
      rateLimit: true,
      jwksRequestsPerMinute: 10,
    }),
};
