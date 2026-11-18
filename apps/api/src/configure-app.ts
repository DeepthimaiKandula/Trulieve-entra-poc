import { ConfigService } from "@nestjs/config";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { Env } from "./config/env.validation";

/**
 * HTTP setup shared by main.ts and the e2e tests, so tests run exactly what
 * production runs.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService<Env, true>);

  // All routes live under /api (e.g. /api/me).
  app.setGlobalPrefix("api");

  // Do not advertise the framework in an "X-Powered-By" header.
  app.disable("x-powered-by");

  /**
   * CORS: the React app (localhost:5173) and the API (localhost:3000) are
   * different origins, so the browser blocks responses unless we allow it.
   *  - Exactly one origin, never "*".
   *  - Allow the Authorization header, or the browser won't send the token.
   *  - This runs before the guards, so 401/403 responses also carry CORS
   *    headers. Otherwise the browser would hide the real status behind a
   *    generic "CORS error".
   */
  app.enableCors({
    origin: config.get("WEB_ORIGIN", { infer: true }),
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Authorization", "Content-Type"],
    // Lets frontend JS read why a 401 happened (e.g. error_description="token expired").
    exposedHeaders: ["WWW-Authenticate"],
    // Browser may cache the preflight answer for 10 minutes.
    maxAge: 600,
  });

  // Per-user API responses must never be stored by browser or proxy caches.
  app.use((_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
}
