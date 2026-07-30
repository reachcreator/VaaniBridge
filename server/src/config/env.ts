import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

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
  SARVAM_API_KEY: z.string().min(1).optional(),
  SARVAM_BASE_URL: z.string().url().default("https://api.sarvam.ai"),
  SARVAM_STT_MODEL: z.string().min(1).default("saaras:v3"),
  SARVAM_STT_LANGUAGE: z.string().min(1).default("en-IN"),
  SARVAM_STT_MODE: z.enum(["transcribe", "translate", "verbatim", "translit", "codemix"]).default("transcribe"),
  SARVAM_STT_SAMPLE_RATE: z.coerce.number().int().positive().default(16000),
  SARVAM_STT_ENABLE_DIARIZATION: z.coerce.boolean().default(true),
  SARVAM_STT_DIARIZATION_SPEAKERS: z.coerce.number().int().positive().default(2),
  SARVAM_TRANSLATION_MODEL: z.string().min(1).default("sarvam-translate:v1"),
  SARVAM_TRANSLATION_SOURCE_LANGUAGE: z.string().min(1).default("en-IN"),
  SARVAM_TRANSLATION_TARGET_LANGUAGE: z.string().min(1).default("hi-IN"),
  SARVAM_TRANSLATION_MODE: z.enum(["formal", "classic-colloquial", "modern-colloquial", "code-mixed"]).default("modern-colloquial"),
  SARVAM_TTS_MODEL: z.string().min(1).default("bulbul:v3"),
  SARVAM_TTS_SPEAKER: z.string().min(1).default("ishita"),
  SARVAM_TTS_FEMALE_SPEAKER: z.string().min(1).default("ishita"),
  SARVAM_TTS_MALE_SPEAKER: z.string().min(1).default("amartya"),
  SARVAM_TTS_LANGUAGE: z.string().min(1).default("hi-IN"),
  SARVAM_TTS_OUTPUT_CODEC: z.enum(["mp3", "wav"]).default("mp3"),
  SARVAM_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  SARVAM_MAX_RETRIES: z.coerce.number().int().positive().default(3),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default("gemini-2.0-flash"),
  GEMINI_MAX_REQUESTS_PER_MINUTE: z.coerce.number().int().positive().default(60),
  TRANSLATION_BATCH_INTERVAL_MS: z.coerce.number().int().positive().default(400),
  TRANSLATION_MAX_RETRIES: z.coerce.number().int().positive().default(3),
  GOOGLE_TRANSLATION_PROJECT_ID: z.string().min(1).optional(),
  GOOGLE_TRANSLATION_LOCATION: z.string().min(1).optional(),
  GOOGLE_TRANSLATION_SOURCE_LANGUAGE: z.literal("en").optional(),
  GOOGLE_TRANSLATION_TARGET_LANGUAGE: z.literal("hi").optional(),
  GOOGLE_TTS_LANGUAGE_CODE: z.string().min(1).optional(),
  GOOGLE_TTS_VOICE_NAME: z.string().min(1).optional(),
  GOOGLE_TTS_AUDIO_ENCODING: z.enum(["MP3"]).default("MP3"),
  GOOGLE_TTS_SPEAKING_RATE: z.coerce.number().positive().default(1),
  ELEVENLABS_API_KEY: z.string().min(1).optional(),
  ELEVENLABS_VOICE_ID: z.string().min(1).optional(),
  ELEVENLABS_MODEL_ID: z.string().min(1).default("eleven_flash_v2_5"),
  ELEVENLABS_OUTPUT_FORMAT: z.string().min(1).default("mp3_44100_128"),
  ELEVENLABS_LANGUAGE_CODE: z.string().min(1).default("hi"),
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
  ALLOW_UNAUTHENTICATED_DEV: z.coerce.boolean().default(true),
  ENABLE_PROVIDER_FALLBACK: z.coerce.boolean().default(false),
  STT_PROVIDER_MODE: z.enum(["mock", "deepgram", "sarvam"]).default("sarvam"),
  TRANSLATION_PROVIDER_MODE: z.enum(["mock", "google", "gemini", "sarvam"]).default("sarvam"),
  TTS_PROVIDER_MODE: z.enum(["mock", "google", "elevenlabs", "browser", "sarvam"]).default("sarvam")
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | undefined;

function loadEnvFile(filePath: string): void {
  if (!existsSync(filePath)) {
    return;
  }

  const fileContents = readFileSync(filePath, "utf8");
  for (const rawLine of fileContents.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    if (separatorIndex < 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim().replace(/^['"]|['"]$/gu, "");

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function findUpward(startDir: string, fileName: string): string | null {
  let currentDir = startDir;

  while (true) {
    const candidate = resolve(currentDir, fileName);
    if (existsSync(candidate)) {
      return candidate;
    }

    const parentDir = dirname(currentDir);
    if (parentDir === currentDir) {
      return null;
    }

    currentDir = parentDir;
  }
}

function loadLocalEnvFiles(): void {
  const cwd = process.cwd();
  const envPath = findUpward(cwd, ".env");
  const envLocalPath = findUpward(cwd, ".env.local");

  if (envPath) {
    loadEnvFile(envPath);
  }

  if (envLocalPath) {
    loadEnvFile(envLocalPath);
  }
}

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    loadLocalEnvFiles();

    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      const missingKeys = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
      throw new Error(
        `Invalid server environment configuration. Missing or invalid: ${missingKeys}. ` +
        "Create a repo-root .env file from env.example and try again."
      );
    }

    cachedEnv = parsed.data;
  }

  return cachedEnv;
}
