import "reflect-metadata";
import { config } from "dotenv";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { SwaggerModule } from "@nestjs/swagger";
import pino from "pino";
import { AppModule } from "./app.module";
import { configureApp } from "./configure-app";
import { parseEnv } from "./config/env.schema";
import { buildOpenApiConfig } from "./openapi-config";

config({ path: resolve(process.cwd(), "../../.env") });

if (process.env.MIGRATE_DATABASE_URL || process.env.TEST_DATABASE_URL || process.env.SHADOW_DATABASE_URL) {
  pino({ level: "fatal" }).fatal("the API accepts DATABASE_URL only");
  process.exit(1);
}

async function bootstrap(): Promise<void> {
  let env: ReturnType<typeof parseEnv>;
  try {
    env = parseEnv(process.env);
  } catch {
    pino({ level: "fatal" }).fatal("invalid environment");
    process.exit(1);
  }
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureApp(app);
  const document = SwaggerModule.createDocument(app, buildOpenApiConfig());
  SwaggerModule.setup("api/docs", app, document);
  await app.listen(env.API_PORT);
}

void bootstrap();
