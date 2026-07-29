import type { FastifyBaseLogger } from "fastify";

import type { AppEnv } from "../config/env";
import { DeepgramSpeechToTextProvider } from "../providers/deepgram/deepgramSpeechToTextProvider";
import { MockSpeechToTextProvider } from "../providers/deepgram/mockSpeechToTextProvider";
import { GeminiTranslationProvider } from "../providers/translation/geminiTranslationProvider";
import { GoogleTranslationProvider } from "../providers/translation/googleTranslationProvider";
import { MockTranslationProvider } from "../providers/translation/mockTranslationProvider";
import { BrowserTextToSpeechProvider } from "../providers/tts/browserTextToSpeechProvider";
import { ElevenLabsTextToSpeechProvider } from "../providers/tts/elevenLabsTextToSpeechProvider";
import { GoogleTextToSpeechProvider } from "../providers/tts/googleTextToSpeechProvider";
import { MockTextToSpeechProvider } from "../providers/tts/mockTextToSpeechProvider";
import type { SpeechToTextProvider, TextToSpeechProvider, TranslationProvider } from "../types/providers";

export function buildSpeechToTextProvider(env: AppEnv): SpeechToTextProvider {
  return env.STT_PROVIDER_MODE === "deepgram"
    ? new DeepgramSpeechToTextProvider(env)
    : new MockSpeechToTextProvider();
}

export function buildTranslationProvider(
  env: AppEnv,
  logger?: Pick<FastifyBaseLogger, "info" | "warn" | "error">
): TranslationProvider {
  if (env.TRANSLATION_PROVIDER_MODE === "google") {
    return new GoogleTranslationProvider(env);
  }

  if (env.TRANSLATION_PROVIDER_MODE === "gemini") {
    return new GeminiTranslationProvider(env, logger ? { logger } : {});
  }

  return new MockTranslationProvider();
}

export function buildTextToSpeechProvider(env: AppEnv): TextToSpeechProvider {
  if (env.TTS_PROVIDER_MODE === "google") {
    return new GoogleTextToSpeechProvider(env);
  }

  if (env.TTS_PROVIDER_MODE === "elevenlabs") {
    return new ElevenLabsTextToSpeechProvider(env);
  }

  if (env.TTS_PROVIDER_MODE === "browser") {
    return new BrowserTextToSpeechProvider();
  }

  return new MockTextToSpeechProvider();
}

export function validateProviderConfiguration(env: AppEnv): void {
  if (env.STT_PROVIDER_MODE === "deepgram" && !env.DEEPGRAM_API_KEY) {
    throw new Error("DEEPGRAM_API_KEY is required when STT_PROVIDER_MODE=deepgram");
  }

  if (env.TRANSLATION_PROVIDER_MODE === "gemini" && !env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is required when TRANSLATION_PROVIDER_MODE=gemini");
  }

  if (env.TRANSLATION_PROVIDER_MODE === "google") {
    const missing = [
      !env.GOOGLE_TRANSLATION_PROJECT_ID && "GOOGLE_TRANSLATION_PROJECT_ID",
      !env.GOOGLE_TRANSLATION_LOCATION && "GOOGLE_TRANSLATION_LOCATION",
      !env.GOOGLE_TRANSLATION_SOURCE_LANGUAGE && "GOOGLE_TRANSLATION_SOURCE_LANGUAGE",
      !env.GOOGLE_TRANSLATION_TARGET_LANGUAGE && "GOOGLE_TRANSLATION_TARGET_LANGUAGE"
    ].filter(Boolean);

    if (missing.length > 0) {
      throw new Error(`Google Translation configuration is incomplete: ${missing.join(", ")}`);
    }
  }

  if (env.TTS_PROVIDER_MODE === "google") {
    const missing = [
      !env.GOOGLE_TTS_LANGUAGE_CODE && "GOOGLE_TTS_LANGUAGE_CODE",
      !env.GOOGLE_TTS_VOICE_NAME && "GOOGLE_TTS_VOICE_NAME"
    ].filter(Boolean);

    if (missing.length > 0) {
      throw new Error(`Google TTS configuration is incomplete: ${missing.join(", ")}`);
    }
  }

  if (env.TTS_PROVIDER_MODE === "elevenlabs") {
    const missing = [
      !env.ELEVENLABS_API_KEY && "ELEVENLABS_API_KEY",
      !env.ELEVENLABS_VOICE_ID && "ELEVENLABS_VOICE_ID"
    ].filter(Boolean);

    if (missing.length > 0) {
      throw new Error(`ElevenLabs configuration is incomplete: ${missing.join(", ")}`);
    }
  }
}

export function logProviderConfiguration(
  env: AppEnv,
  logger: Pick<FastifyBaseLogger, "info">
): void {
  logger.info(
    {
      sttProvider: env.STT_PROVIDER_MODE,
      translationProvider: env.TRANSLATION_PROVIDER_MODE,
      ttsProvider: env.TTS_PROVIDER_MODE,
      browserTtsFallbackEnabled: true
    },
    "provider configuration loaded"
  );
}
