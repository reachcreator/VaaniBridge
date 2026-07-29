import cors from "@fastify/cors";
import Fastify from "fastify";

import { buildSpeechToTextProvider, buildTextToSpeechProvider, buildTranslationProvider } from "./adapters/providerFactory";
import { getEnv } from "./config/env";
import { registerHealthRoutes } from "./routes/health";
import { registerRealtimeRoutes } from "./routes/realtime";
import { initializeFirebaseAdmin } from "./services/firebaseAuth";

export async function buildApp() {
  const env = getEnv();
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

  await registerHealthRoutes(app);
  await registerRealtimeRoutes(app, {
    env,
    sttProvider: buildSpeechToTextProvider(env),
    translationProvider: buildTranslationProvider(env),
    ttsProvider: buildTextToSpeechProvider(env)
  });

  return app;
}
