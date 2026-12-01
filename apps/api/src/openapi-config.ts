import { DocumentBuilder, OpenAPIObject } from "@nestjs/swagger";

export function buildOpenApiConfig(): Omit<OpenAPIObject, "paths"> {
  return new DocumentBuilder()
    .setTitle("ACT API")
    .setDescription("ACT internal API")
    .setVersion("1.0")
    .addServer("http://localhost:3001")
    .build();
}
