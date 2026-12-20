import { pathToFileURL } from "node:url";
import { HealthResponseSchema } from "@riwayah/contracts";
import Fastify, { type FastifyInstance } from "fastify";

export function buildServer(): FastifyInstance {
  const app = Fastify({ logger: true });

  app.get("/health", async () => {
    return HealthResponseSchema.parse({
      status: "ok",
      service: "riwayah-api",
      timestamp: new Date().toISOString(),
    });
  });

  return app;
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const port = Number(process.env.API_PORT ?? "4000");
  const host = process.env.API_HOST ?? "0.0.0.0";
  const server = buildServer();

  server.listen({ port, host }).catch((err: unknown) => {
    server.log.error(err);
    process.exit(1);
  });
}
