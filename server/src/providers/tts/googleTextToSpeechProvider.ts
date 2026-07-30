import textToSpeech from "@google-cloud/text-to-speech";
import type { TranslationEvent } from "@vaanibridge/shared";

import type { AppEnv } from "../../config/env";
import type { TextToSpeechProvider } from "../../types/providers";

export class GoogleTextToSpeechProvider implements TextToSpeechProvider {
  private readonly client = new textToSpeech.TextToSpeechClient();

  constructor(private readonly env: AppEnv) {}

  async synthesize(input: TranslationEvent) {
    const responseTuple = await this.client.synthesizeSpeech({
      input: { text: input.translated_text },
      voice: {
        languageCode: this.env.GOOGLE_TTS_LANGUAGE_CODE ?? null,
        name: this.env.GOOGLE_TTS_VOICE_NAME ?? null
      },
      audioConfig: {
        audioEncoding: this.env.GOOGLE_TTS_AUDIO_ENCODING,
        speakingRate: this.env.GOOGLE_TTS_SPEAKING_RATE
      }
    } as never) as unknown as [{
      audioContent?: Uint8Array | string | null;
    }];
    const [response] = responseTuple;

    const audioBuffer = response.audioContent;
    const audioBase64 = Buffer.isBuffer(audioBuffer)
      ? audioBuffer.toString("base64")
      : Buffer.from(audioBuffer ?? "").toString("base64");

    return {
      playbackMode: "audio" as const,
      audioBase64,
      mimeType: "audio/mpeg" as const
    };
  }

  async dispose(): Promise<void> {
    return;
  }
}
