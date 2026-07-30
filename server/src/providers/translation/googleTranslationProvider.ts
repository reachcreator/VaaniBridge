import { TranslationServiceClient } from "@google-cloud/translate";
import { createBaseEvent, type TranslationEvent, type TranscriptEvent } from "@vaanibridge/shared";

import type { AppEnv } from "../../config/env";
import type { TranslationProvider } from "../../types/providers";

export class GoogleTranslationProvider implements TranslationProvider {
  private readonly client = new TranslationServiceClient();

  constructor(private readonly env: AppEnv) {}

  async translateFinalSegment(input: TranscriptEvent): Promise<TranslationEvent> {
    const parent = `projects/${this.env.GOOGLE_TRANSLATION_PROJECT_ID}/locations/${this.env.GOOGLE_TRANSLATION_LOCATION}`;
    const responseTuple = await this.client.translateText({
      parent,
      contents: [input.text],
      mimeType: "text/plain",
      sourceLanguageCode: this.env.GOOGLE_TRANSLATION_SOURCE_LANGUAGE ?? null,
      targetLanguageCode: this.env.GOOGLE_TRANSLATION_TARGET_LANGUAGE ?? null
    } as never) as unknown as [{
      translations?: Array<{
        translatedText?: string | null;
      }>;
    }];
    const [response] = responseTuple;

    const translatedText = response.translations?.[0]?.translatedText ?? input.text;

    return {
      ...createBaseEvent({
        session_id: input.session_id,
        segment_id: input.segment_id,
        sequence_number: input.sequence_number,
        event_type: "translation.final",
        source_language: "en",
        target_language: "hi"
      }),
      original_text: input.text,
      translated_text: translatedText,
      confidence: input.confidence,
      glossary_terms: [],
      ...(input.speaker_label ? { speaker_label: input.speaker_label } : {})
    };
  }

  async dispose(): Promise<void> {
    return;
  }
}
