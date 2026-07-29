import type { TranslationEvent } from "@vaanibridge/shared";

import type { TextToSpeechProvider } from "../../types/providers";

export class MockTextToSpeechProvider implements TextToSpeechProvider {
  async synthesize(input: TranslationEvent) {
    void input;
    return {
      playbackMode: "audio" as const,
      audioBase64: "",
      mimeType: "audio/mpeg" as const
    };
  }

  async dispose(): Promise<void> {
    return;
  }
}
