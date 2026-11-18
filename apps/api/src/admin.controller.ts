import { Controller, Get } from "@nestjs/common";
import type { AdminResponse } from "@repo/shared";
import type { AuthUser } from "./auth/auth-user";
import { CurrentUser, Roles } from "./auth/decorators";

/** GET /api/admin : PROTECTED + needs the "Admin" app role, otherwise 403. */
@Controller("admin")
export class AdminController {
  @Roles("Admin")
  @Get()
  admin(@CurrentUser() user: AuthUser): AdminResponse {
    return { message: `Hello admin, ${user.name ?? user.username ?? user.oid}` };
  }
}
