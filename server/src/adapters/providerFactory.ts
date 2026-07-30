import type { FastifyBaseLogger } from "fastify";

import type { AppEnv } from "../config/env";
import { DeepgramSpeechToTextProvider } from "../providers/deepgram/deepgramSpeechToTextProvider";
import { MockSpeechToTextProvider } from "../providers/deepgram/mockSpeechToTextProvider";
import { SARVAM_TTS_BULBUL_V3_SPEAKERS } from "../providers/sarvam/constants";
import { SarvamSpeechToTextProvider } from "../providers/sarvam/sarvamSpeechToTextProvider";
import { SarvamTextToSpeechProvider } from "../providers/sarvam/sarvamTextToSpeechProvider";
import { SarvamTranslationProvider } from "../providers/sarvam/sarvamTranslationProvider";
import { GeminiTranslationProvider } from "../providers/translation/geminiTranslationProvider";
import { GoogleTranslationProvider } from "../providers/translation/googleTranslationProvider";
import { MockTranslationProvider } from "../providers/translation/mockTranslationProvider";
import { BrowserTextToSpeechProvider } from "../providers/tts/browserTextToSpeechProvider";
import { ElevenLabsTextToSpeechProvider } from "../providers/tts/elevenLabsTextToSpeechProvider";
import { GoogleTextToSpeechProvider } from "../providers/tts/googleTextToSpeechProvider";
import { MockTextToSpeechProvider } from "../providers/tts/mockTextToSpeechProvider";
import type { SpeechToTextProvider, TextToSpeechProvider, TranslationProvider } from "../types/providers";

export function buildSpeechToTextProvider(env: AppEnv): SpeechToTextProvider {
  if (env.STT_PROVIDER_MODE === "deepgram") {
    return new DeepgramSpeechToTextProvider(env);
  }

  if (env.STT_PROVIDER_MODE === "sarvam") {
    return new SarvamSpeechToTextProvider(env);
  }

  return new MockSpeechToTextProvider();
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

  if (env.TRANSLATION_PROVIDER_MODE === "sarvam") {
    return new SarvamTranslationProvider(env, logger ? { logger } : {});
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

  if (env.TTS_PROVIDER_MODE === "sarvam") {
    return new SarvamTextToSpeechProvider(env);
  }

  return new MockTextToSpeechProvider();
}

export function validateProviderConfiguration(env: AppEnv): void {
  if (env.STT_PROVIDER_MODE === "deepgram" && !env.DEEPGRAM_API_KEY) {
    throw new Error("DEEPGRAM_API_KEY is required when STT_PROVIDER_MODE=deepgram");
  }

  if (
    (env.STT_PROVIDER_MODE === "sarvam"
      || env.TRANSLATION_PROVIDER_MODE === "sarvam"
      || env.TTS_PROVIDER_MODE === "sarvam")
    && !env.SARVAM_API_KEY
  ) {
    throw new Error("SARVAM_API_KEY is required when any provider mode is set to sarvam");
  }

  if (env.STT_PROVIDER_MODE === "sarvam") {
    if (env.SARVAM_STT_MODEL !== "saaras:v3") {
      throw new Error("SARVAM_STT_MODEL must be set to the supported Sarvam model saaras:v3");
    }

    if (![8000, 16000].includes(env.SARVAM_STT_SAMPLE_RATE)) {
      throw new Error("SARVAM_STT_SAMPLE_RATE must be 8000 or 16000 for the current Sarvam STT APIs");
    }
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

  if (env.TRANSLATION_PROVIDER_MODE === "sarvam") {
    if (env.SARVAM_TRANSLATION_MODEL === "sarvam-translate:v1" && env.SARVAM_TRANSLATION_MODE !== "formal") {
      throw new Error("SARVAM_TRANSLATION_MODE must be formal when SARVAM_TRANSLATION_MODEL=sarvam-translate:v1");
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

  if (env.TTS_PROVIDER_MODE === "sarvam") {
    if (!env.SARVAM_TTS_SPEAKER) {
      throw new Error("SARVAM_TTS_SPEAKER is required when TTS_PROVIDER_MODE=sarvam");
    }

    if (env.SARVAM_TTS_MODEL !== "bulbul:v3") {
      throw new Error("SARVAM_TTS_MODEL must be set to the supported Sarvam model bulbul:v3");
    }

    if (!SARVAM_TTS_BULBUL_V3_SPEAKERS.has(env.SARVAM_TTS_SPEAKER)) {
      throw new Error("SARVAM_TTS_SPEAKER must be a valid lowercase bulbul:v3 speaker name");
    }

    if (env.SARVAM_TTS_OUTPUT_CODEC !== "mp3") {
      throw new Error("SARVAM_TTS_OUTPUT_CODEC must be mp3 to match the current extension audio playback path");
    }
  }
}

export function logProviderConfiguration(
  env: AppEnv,
  logger: Pick<FastifyBaseLogger, "info">
): void {
  logger.info(`STT provider: ${env.STT_PROVIDER_MODE}`);
  logger.info(`Translation provider: ${env.TRANSLATION_PROVIDER_MODE}`);
  logger.info(`TTS provider: ${env.TTS_PROVIDER_MODE}`);
  logger.info("TTS fallback: browser");
}
