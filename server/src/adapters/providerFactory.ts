import type { AppEnv } from "../config/env";
import { DeepgramSpeechToTextProvider } from "../providers/deepgram/deepgramSpeechToTextProvider";
import { MockSpeechToTextProvider } from "../providers/deepgram/mockSpeechToTextProvider";
import { GoogleTranslationProvider } from "../providers/translation/googleTranslationProvider";
import { MockTranslationProvider } from "../providers/translation/mockTranslationProvider";
import { GoogleTextToSpeechProvider } from "../providers/tts/googleTextToSpeechProvider";
import { MockTextToSpeechProvider } from "../providers/tts/mockTextToSpeechProvider";
import type { SpeechToTextProvider, TextToSpeechProvider, TranslationProvider } from "../types/providers";

export function buildSpeechToTextProvider(env: AppEnv): SpeechToTextProvider {
  return env.STT_PROVIDER_MODE === "deepgram"
    ? new DeepgramSpeechToTextProvider(env)
    : new MockSpeechToTextProvider();
}

export function buildTranslationProvider(env: AppEnv): TranslationProvider {
  return env.TRANSLATION_PROVIDER_MODE === "google"
    ? new GoogleTranslationProvider(env)
    : new MockTranslationProvider();
}

export function buildTextToSpeechProvider(env: AppEnv): TextToSpeechProvider {
  return env.TTS_PROVIDER_MODE === "google"
    ? new GoogleTextToSpeechProvider(env)
    : new MockTextToSpeechProvider();
}
