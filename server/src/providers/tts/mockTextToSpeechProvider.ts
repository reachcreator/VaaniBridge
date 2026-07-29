import type { TranslationEvent } from "@vaanibridge/shared";

import type { TextToSpeechProvider } from "../../types/providers";

export class MockTextToSpeechProvider implements TextToSpeechProvider {
  async synthesize(input: TranslationEvent): Promise<{ audioBase64: string; mimeType: "audio/mpeg" }> {
    void input;
    return {
      audioBase64: "",
      mimeType: "audio/mpeg"
    };
  }
}
