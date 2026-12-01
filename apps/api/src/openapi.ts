import "reflect-metadata";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { configureApp } from "./configure-app";
import { buildOpenApiConfig } from "./openapi-config";

config({ path: resolve(process.cwd(), "../../.env") });

async function exportOpenApi(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);
  const document = SwaggerModule.createDocument(app, buildOpenApiConfig());
  const target = resolve(
    process.cwd(),
    "../../packages/api-client/openapi.json",
  );
  writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
  await app.close();
}

void exportOpenApi();
