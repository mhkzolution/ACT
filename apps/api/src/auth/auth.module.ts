import { Module } from "@nestjs/common";
import { AccessTokenGuard } from "./access-token.guard";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { LOGIN_SLEEPER, realLoginSleeper } from "./login-sleeper";

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    AccessTokenGuard,
    { provide: LOGIN_SLEEPER, useValue: realLoginSleeper },
  ],
  exports: [AuthService, AccessTokenGuard],
})
export class AuthModule {}
