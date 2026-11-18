import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AdminController } from "./admin.controller";
import { AuthModule } from "./auth/auth.module";
import { validateEnv } from "./config/env.validation";
import { HealthController } from "./health.controller";
import { MeController } from "./me.controller";

@Module({
  imports: [
    // Loads apps/api/.env.local (then .env) and validates it at startup.
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [".env.local", ".env"],
      validate: validateEnv,
    }),
    AuthModule,
  ],
  controllers: [HealthController, MeController, AdminController],
})
export class AppModule {}
