import { Controller, Get } from "@nestjs/common";
import { Public } from "./auth/decorators";

/** GET /api/health : PUBLIC, used to check the API is up. */
@Controller("health")
export class HealthController {
  @Public()
  @Get()
  health() {
    return { ok: true };
  }
}
