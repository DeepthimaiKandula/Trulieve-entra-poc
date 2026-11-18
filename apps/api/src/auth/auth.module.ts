import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { PassportModule } from "@nestjs/passport";
import { EntraAuthGuard } from "./entra-auth.guard";
import { EntraJwtStrategy } from "./entra-jwt.strategy";
import { RolesGuard } from "./roles.guard";
import { signingKeyProvider } from "./signing-key.provider";

/**
 * Wires up token verification for the whole app.
 *
 * Guards registered with APP_GUARD apply to EVERY route, in this order:
 *   1. EntraAuthGuard : is there a valid token?        (no -> 401)
 *   2. RolesGuard     : does the user have the role?   (no -> 403)
 */
@Module({
  imports: [PassportModule],
  providers: [
    signingKeyProvider,
    EntraJwtStrategy,
    { provide: APP_GUARD, useClass: EntraAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AuthModule {}
