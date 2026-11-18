import { createParamDecorator, SetMetadata, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import type { AuthUser } from "./auth-user";

export const IS_PUBLIC_KEY = "isPublic";
export const ROLES_KEY = "roles";

/**
 * Marks a route as public: no token needed (e.g. /api/health).
 * Every other route is protected by default by the global EntraAuthGuard.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Requires at least one of these app roles (token `roles` claim).
 * Example: @Roles("Admin"). Missing role -> 403 Forbidden.
 */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

/** Injects the verified user (set by EntraJwtStrategy.validate) into a handler. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest<Request & { user: AuthUser }>().user,
);
