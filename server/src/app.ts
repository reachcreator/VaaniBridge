import cors from "@fastify/cors";
import Fastify from "fastify";

import { logProviderConfiguration, validateProviderConfiguration } from "./adapters/providerFactory";
import { getEnv } from "./config/env";
import { registerHealthRoutes } from "./routes/health";
import { registerRealtimeRoutes } from "./routes/realtime";
import { initializeFirebaseAdmin } from "./services/firebaseAuth";

export async function buildApp() {
  const env = getEnv();
  validateProviderConfiguration(env);
  initializeFirebaseAdmin(env);
  const loggerConfig = env.NODE_ENV === "development"
    ? { level: env.LOG_LEVEL, transport: { target: "pino-pretty" } }
    : { level: env.LOG_LEVEL };

  const app = Fastify({
    logger: loggerConfig
  });

  await app.register(cors, {
    origin: env.ALLOWED_ORIGINS.split(",")
  });

  logProviderConfiguration(env, app.log);

  await registerHealthRoutes(app);
  await registerRealtimeRoutes(app, {
    env
  });

  return app;
}
