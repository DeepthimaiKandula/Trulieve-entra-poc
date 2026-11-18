import { ForbiddenException, Injectable, Logger, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { AuthUser } from "./auth-user";
import { ROLES_KEY } from "./decorators";

/**
 * Global authorization guard. Runs AFTER EntraAuthGuard, so `request.user` is
 * already a verified user.
 *
 * If the route has @Roles(...), the user needs at least one of them, otherwise
 * 403 Forbidden. 403 means "valid token, not allowed": the client must NOT
 * retry, because a new token would carry the same roles.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger(RolesGuard.name);

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const roles = req.user?.roles ?? [];
    if (required.some((role) => roles.includes(role))) return true;

    this.logger.warn(`403 ${req.method} ${req.path}: oid=${req.user?.oid} lacks role ${required.join("|")}`);
    throw new ForbiddenException({ error: `requires role: ${required.join(" or ")}` });
  }
}
