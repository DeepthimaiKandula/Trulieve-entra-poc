import { Controller, Get } from "@nestjs/common";
import type { MeResponse } from "@repo/shared";
import type { AuthUser } from "./auth/auth-user";
import { CurrentUser } from "./auth/decorators";

/**
 * GET /api/me : PROTECTED (any valid access_as_user token).
 * Returns the user as the API sees them, built ONLY from the verified token.
 * The frontend shows this to prove the backend trusted the token.
 */
@Controller("me")
export class MeController {
  @Get()
  me(@CurrentUser() user: AuthUser): MeResponse {
    return { ...user, authMethod: "oidc" };
  }
}
