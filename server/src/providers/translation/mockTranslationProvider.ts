import type { TranslationEvent, TranscriptEvent } from "@vaanibridge/shared";

import { createBaseEvent } from "@vaanibridge/shared";

import type { TranslationProvider } from "../../types/providers";

export class MockTranslationProvider implements TranslationProvider {
  async translateFinalSegment(input: TranscriptEvent): Promise<TranslationEvent> {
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
      translated_text: `हिंदी अनुवाद: ${input.text}`,
      confidence: Math.min(1, input.confidence),
      glossary_terms: [],
      ...(input.speaker_label ? { speaker_label: input.speaker_label } : {})
    };
  }

  async dispose(): Promise<void> {
    return;
  }
}
