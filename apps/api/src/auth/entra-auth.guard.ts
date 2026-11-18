import { Injectable, Logger, UnauthorizedException, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthGuard } from "@nestjs/passport";
import type { Request, Response } from "express";
import { IS_PUBLIC_KEY } from "./decorators";
import { ENTRA_JWT } from "./entra-jwt.strategy";

/**
 * Global authentication guard (registered with APP_GUARD in AuthModule).
 *
 * Every route requires a valid access token unless marked @Public(). Being
 * protected by default means a new controller cannot be exposed by accident.
 *
 * On failure it answers 401 with a short reason, e.g. { "error": "token expired" },
 * plus a standard WWW-Authenticate header the frontend can read. A 401 tells
 * the client: get a fresh token and retry once.
 */
@Injectable()
export class EntraAuthGuard extends AuthGuard(ENTRA_JWT) {
  private readonly logger = new Logger(EntraAuthGuard.name);

  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    return super.canActivate(context);
  }

  /**
   * Called by Passport after verification. `err` is an exception thrown in
   * `validate` (e.g. missing scope); `info` is the JWT library's error
   * (expired, wrong audience, bad signature, no token, ...).
   */
  handleRequest<TUser>(err: unknown, user: TUser | false, info: unknown, context: ExecutionContext): TUser {
    if (!err && user) return user;

    const reason = describeFailure(err, info);
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();

    // Log the reason only, never the token itself.
    this.logger.warn(`401 ${req.method} ${req.path}: ${reason}`);
    res.setHeader("WWW-Authenticate", `Bearer error="invalid_token", error_description="${reason}"`);
    throw new UnauthorizedException({ error: reason });
  }
}

/** Turns Passport/JWT errors into a short, browser-safe reason (no stack traces). */
function describeFailure(err: unknown, info: unknown): string {
  // Thrown by our own validate(), already has a safe message.
  if (err instanceof UnauthorizedException) {
    const body = err.getResponse();
    if (typeof body === "object" && body && "error" in body) return String(body.error);
  }

  const e = (info ?? err) as { name?: string; message?: string } | undefined;
  const name = e?.name ?? "";
  const message = e?.message ?? "";

  if (name === "TokenExpiredError") return "token expired";
  if (name === "NotBeforeError") return "token not yet valid";
  if (name === "SigningKeyNotFoundError") return "signing key not found";
  if (message === "No auth token") return "missing bearer token";
  if (message.startsWith("jwt audience invalid")) return "invalid audience";
  if (message.startsWith("jwt issuer invalid")) return "invalid issuer";
  if (message === "invalid signature") return "invalid signature";
  if (message === "invalid algorithm") return "algorithm not allowed";
  if (message === "jwt malformed" || message === "invalid token") return "malformed token";
  // Anything else (e.g. Microsoft's key endpoint unreachable) is a server-side
  // problem. Keep the browser message generic.
  return "token validation failed";
}
