import { randomUUID } from "node:crypto";
import express, { type Express } from "express";
import helmet from "helmet";
import type { AppConfig } from "./config/env.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { AuthService } from "./modules/auth/auth.service.js";
import type { OidcConfigProvider } from "./modules/auth/oidc.js";
import { TokenService } from "./modules/auth/token.service.js";
import { createMondayRouter } from "./modules/monday/monday.routes.js";
import { createSessionRouter } from "./modules/session/session.routes.js";
import type { SessionStore } from "./modules/session/sessionStore.js";
import type { TransactionStore } from "./modules/auth/transactionStore.js";

export interface AppDependencies {
  config: AppConfig;
  getOidcConfig: OidcConfigProvider;
  transactions: TransactionStore;
  sessions: SessionStore;
}

export function createApp({ config, getOidcConfig, transactions, sessions }: AppDependencies): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());

  app.use((req, _res, next) => {
    req.id = randomUUID();
    next();
  });

  // CORS for fetch() calls from the known frontend origin only. Other /auth/* routes are
  // browser navigation; /auth/logout is the one fetch() call (POST) outside /api.
  app.use(["/api", "/auth/logout"], (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", config.webOrigin);
    // Credentials: lets the browser send the HttpOnly session cookie on fetch().
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.status(204).end();
      return;
    }
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api", createSessionRouter({ sessions, isProduction: config.isProduction }));

  const tokenService = new TokenService({
    sessions,
    getOidcConfig,
    scope: config.entra.scope,
    devAccessTokenTtlSeconds: config.devAccessTokenTtlSeconds,
  });
  app.use("/api", createMondayRouter({ sessions, tokens: tokenService, isProduction: config.isProduction }));

  const authService = new AuthService(
    config.entra,
    getOidcConfig,
    transactions,
    config.devAccessTokenTtlSeconds,
  );
  app.use(
    "/auth",
    createAuthRouter({
      authService,
      sessions,
      sessionTtlMs: config.sessionTtlMs,
      isProduction: config.isProduction,
      webOrigin: config.webOrigin,
      logCallbackFull: config.logAuthCallbackFull,
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });

  return app;
}
