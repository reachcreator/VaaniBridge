import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8080),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  APP_BASE_URL: z.string().url(),
  EXTENSION_ORIGIN: z.string().startsWith("chrome-extension://"),
  ALLOWED_ORIGINS: z.string().min(1),
  FIREBASE_PROJECT_ID: z.string().min(1),
  FIREBASE_API_KEY: z.string().min(1),
  FIREBASE_AUTH_DOMAIN: z.string().min(1),
  FIREBASE_APP_ID: z.string().min(1),
  GOOGLE_OAUTH_CLIENT_ID: z.string().min(1),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().optional(),
  GOOGLE_CLOUD_PROJECT: z.string().min(1),
  GOOGLE_CLOUD_LOCATION: z.string().min(1),
  FIRESTORE_DATABASE_ID: z.string().min(1),
  DEEPGRAM_API_KEY: z.string().min(1).optional(),
  DEEPGRAM_MODEL: z.string().min(1).default("nova-3"),
  DEEPGRAM_LANGUAGE: z.string().min(1).default("en"),
  DEEPGRAM_ENDPOINTING_MS: z.coerce.number().int().positive().default(300),
  GOOGLE_TRANSLATION_PROJECT_ID: z.string().min(1),
  GOOGLE_TRANSLATION_LOCATION: z.string().min(1),
  GOOGLE_TRANSLATION_SOURCE_LANGUAGE: z.literal("en"),
  GOOGLE_TRANSLATION_TARGET_LANGUAGE: z.literal("hi"),
  GOOGLE_TTS_LANGUAGE_CODE: z.string().min(1),
  GOOGLE_TTS_VOICE_NAME: z.string().min(1),
  GOOGLE_TTS_AUDIO_ENCODING: z.enum(["MP3"]).default("MP3"),
  GOOGLE_TTS_SPEAKING_RATE: z.coerce.number().positive().default(1),
  WEBSOCKET_PATH: z.string().startsWith("/").default("/v1/realtime"),
  MAX_AUDIO_CHUNK_BYTES: z.coerce.number().int().positive().default(65536),
  MAX_SESSION_MINUTES: z.coerce.number().int().positive().default(60),
  MAX_AUDIO_QUEUE_DELAY_SECONDS: z.coerce.number().int().positive().default(10),
  PROVIDER_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  RECONNECT_GRACE_SECONDS: z.coerce.number().int().positive().default(30),
  DAILY_MINUTES_PER_USER: z.coerce.number().int().positive().default(60),
  MONTHLY_MINUTES_PER_USER: z.coerce.number().int().positive().default(120),
  MAX_CONCURRENT_SESSIONS_PER_USER: z.coerce.number().int().positive().default(1),
  ENABLE_NEW_SESSIONS: z.coerce.boolean().default(true),
  STORE_RAW_AUDIO: z.coerce.boolean().default(false),
  STORE_TRANSCRIPTS_BY_DEFAULT: z.coerce.boolean().default(false),
  TRANSCRIPT_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
  REDACT_TRANSCRIPT_CONTENT_IN_LOGS: z.coerce.boolean().default(true),
  ENABLE_PROVIDER_FALLBACK: z.coerce.boolean().default(false),
  STT_PROVIDER_MODE: z.enum(["mock", "deepgram"]).default("mock"),
  TRANSLATION_PROVIDER_MODE: z.enum(["mock", "google"]).default("mock"),
  TTS_PROVIDER_MODE: z.enum(["mock", "google"]).default("mock")
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | undefined;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }

  return cachedEnv;
}
