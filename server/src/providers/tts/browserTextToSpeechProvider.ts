import type { TranslationEvent } from "@vaanibridge/shared";

import type { TextToSpeechProvider, TextToSpeechResult } from "../../types/providers";

const BROWSER_FALLBACK_MESSAGE = "High-quality voice is unavailable. Using the browser Hindi voice.";

export class BrowserTextToSpeechProvider implements TextToSpeechProvider {
  async synthesize(input: TranslationEvent): Promise<TextToSpeechResult> {
    void input;
    return {
      playbackMode: "browser",
      fallbackMessage: BROWSER_FALLBACK_MESSAGE
    };
  }

  async dispose(): Promise<void> {
    return;
  }
}
