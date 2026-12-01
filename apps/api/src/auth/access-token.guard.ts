import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { AuthenticatedCaller, AuthService } from "./auth.service";

export type AuthenticatedRequest = {
  header(name: string): string | undefined;
  auth?: AuthenticatedCaller;
};

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.header("authorization") ?? "";
    const match = /^Bearer (\S+)$/.exec(header);
    if (!match?.[1]) {
      throw new UnauthorizedException({ statusCode: 401, message: "Unauthorized" });
    }
    request.auth = await this.auth.authenticateAccessToken(match[1]);
    return true;
  }
}
