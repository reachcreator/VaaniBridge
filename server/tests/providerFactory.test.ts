import { describe, expect, it, vi } from "vitest";

import { logProviderConfiguration, validateProviderConfiguration } from "../src/adapters/providerFactory";

const baseEnv = {
  STT_PROVIDER_MODE: "mock",
  TRANSLATION_PROVIDER_MODE: "mock",
  TTS_PROVIDER_MODE: "mock",
  SARVAM_API_KEY: "sarvam-key",
  SARVAM_STT_MODEL: "saaras:v3",
  SARVAM_STT_SAMPLE_RATE: 16000,
  SARVAM_TRANSLATION_MODEL: "sarvam-translate:v1",
  SARVAM_TRANSLATION_MODE: "formal",
  SARVAM_TTS_SPEAKER: "shubh",
  SARVAM_TTS_MODEL: "bulbul:v3",
  SARVAM_TTS_OUTPUT_CODEC: "mp3"
};

describe("providerFactory validation", () => {
  it("rejects unsupported sarvam translate mode combinations", () => {
    expect(() => validateProviderConfiguration({
      ...baseEnv,
      TRANSLATION_PROVIDER_MODE: "sarvam",
      SARVAM_TRANSLATION_MODE: "classic-colloquial"
    } as never)).toThrow("SARVAM_TRANSLATION_MODE must be formal");
  });

  it("rejects invalid sarvam speaker names", () => {
    expect(() => validateProviderConfiguration({
      ...baseEnv,
      TTS_PROVIDER_MODE: "sarvam",
      SARVAM_TTS_SPEAKER: "Ritu"
    } as never)).toThrow("SARVAM_TTS_SPEAKER must be a valid lowercase bulbul:v3 speaker name");
  });

  it("logs safe provider startup lines", () => {
    const info = vi.fn();
    logProviderConfiguration({
      ...baseEnv,
      STT_PROVIDER_MODE: "sarvam",
      TRANSLATION_PROVIDER_MODE: "sarvam",
      TTS_PROVIDER_MODE: "sarvam"
    } as never, { info });

    expect(info).toHaveBeenNthCalledWith(1, "STT provider: sarvam");
    expect(info).toHaveBeenNthCalledWith(2, "Translation provider: sarvam");
    expect(info).toHaveBeenNthCalledWith(3, "TTS provider: sarvam");
    expect(info).toHaveBeenNthCalledWith(4, "TTS fallback: browser");
  });
});
