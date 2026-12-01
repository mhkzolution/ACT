import { INestApplication, VersioningType } from "@nestjs/common";
import type { RequestHandler } from "express";
import { parseEnv } from "./config/env.schema";
import { applyTrustedProxy, createSecureTransportMiddleware } from "./auth/auth-transport";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { Logger } from "nestjs-pino";

type HttpServer = {
  set(name: "trust proxy", value: false | number): void;
  use(handler: RequestHandler): void;
};

export function configureApp(app: INestApplication): void {
  const env = parseEnv(process.env);
  const server = app.getHttpAdapter().getInstance() as HttpServer;
  applyTrustedProxy(server, env.trustedProxyHops);
  server.use(createSecureTransportMiddleware(env.runtime));
  app.setGlobalPrefix("api");
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: "1",
  });
  app.enableCors({
    origin: env.WEB_ORIGIN,
    credentials: false,
  });
  let logger: Logger | undefined;
  try {
    logger = app.get(Logger, { strict: false });
  } catch {
    logger = undefined;
  }
  app.useGlobalFilters(
    new AllExceptionsFilter(
      logger ?? ({ error: () => undefined } as unknown as Logger),
    ),
  );
}
