import { INestApplication, VersioningType } from "@nestjs/common";
import { parseEnv } from "./config/env.schema";
import { AllExceptionsFilter } from "./common/all-exceptions.filter";
import { Logger } from "nestjs-pino";

export function configureApp(app: INestApplication): void {
  const env = parseEnv(process.env);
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
