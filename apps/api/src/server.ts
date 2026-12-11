import { createClient } from "redis";
import { createApp } from "./app.js";
import { loadEnvFile, readConfig } from "./config/env.js";
import { createOidcConfigProvider } from "./modules/auth/oidc.js";
import { RedisTransactionStore } from "./modules/auth/redisTransactionStore.js";
import { RedisSessionStore } from "./modules/session/sessionStore.js";
import { createTokenCipher } from "./modules/session/tokenCipher.js";

async function main(): Promise<void> {
  loadEnvFile();
  const config = readConfig(); // Fails fast with a clear message if anything is missing.

  const redis = createClient({ url: config.redisUrl });
  // Log only the error name: connection errors can embed the URL.
  redis.on("error", (error: unknown) => {
    console.error(
      JSON.stringify({
        level: "error",
        event: "redis.error",
        errorName: error instanceof Error ? error.name : "UnknownError",
      }),
    );
  });
  await redis.connect();
  console.log(`Redis connected (${new URL(config.redisUrl).host})`);

  const app = createApp({
    config,
    getOidcConfig: createOidcConfigProvider(config.entra),
    transactions: new RedisTransactionStore(redis),
    sessions: new RedisSessionStore(
      redis,
      createTokenCipher(config.sessionEncryptionKey),
      config.sessionTtlMs,
    ),
  });

  app.listen(config.port, () => {
    console.log(`API listening on http://localhost:${config.port}`);
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
