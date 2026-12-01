import "reflect-metadata";
import { config } from "dotenv";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import pino from "pino";
import { AppModule } from "./app.module";
import { configureApp } from "./configure-app";
import { parseEnv } from "./config/env.schema";

config({ path: resolve(process.cwd(), "../../.env") });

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
  await app.listen(env.API_PORT);
}

void bootstrap();
