import { createBaseEvent, type TranscriptEvent, type TranslationEvent } from "@vaanibridge/shared";
import type { FastifyBaseLogger } from "fastify";

import type { AppEnv } from "../../config/env";
import type { TranslationProvider } from "../../types/providers";
import {
  RetryableHttpError,
  buildSarvamUrl,
  createSarvamHeaders,
  isRetryableStatus,
  parseRetryAfterMs,
  sanitizeProviderStatusMessage
} from "./sarvamShared";
import { SARVAM_TEMPORARY_DELAY_MESSAGE } from "./constants";

interface QueueItem {
  input: TranscriptEvent;
  resolve(value: TranslationEvent): void;
  reject(error: Error): void;
  onDelay?(message: string): void;
}

interface TranslationResponse {
  translated_text?: string;
}

interface SarvamTranslationProviderOptions {
  fetchImpl?: typeof fetch;
  logger?: Pick<FastifyBaseLogger, "info" | "warn" | "error">;
  sleep?: (ms: number) => Promise<void>;
}

export class SarvamTranslationProvider implements TranslationProvider {
  private readonly queue: QueueItem[] = [];
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private processing = false;
  private disposed = false;

  constructor(
    private readonly env: AppEnv,
    private readonly options: SarvamTranslationProviderOptions = {}
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async translateFinalSegment(
    input: TranscriptEvent,
    options?: {
      onDelay?(message: string): void;
    }
  ): Promise<TranslationEvent> {
    const trimmedText = input.text.trim();
    if (!trimmedText || this.disposed) {
      throw new Error(SARVAM_TEMPORARY_DELAY_MESSAGE);
    }
    const onDelay = options?.onDelay ? (message: string) => options.onDelay?.(message) : undefined;

    return new Promise<TranslationEvent>((resolve, reject) => {
      this.queue.push({
        input: { ...input, text: trimmedText },
        resolve: (value) => resolve(value),
        reject: (error) => reject(error),
        ...(onDelay ? { onDelay } : {})
      });
      void this.processQueue();
    });
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    while (this.queue.length > 0) {
      const item = this.queue.shift();
      item?.reject(new Error(SARVAM_TEMPORARY_DELAY_MESSAGE));
    }
  }

  private async processQueue(): Promise<void> {
    if (this.processing || this.disposed) {
      return;
    }

    this.processing = true;

    try {
      while (this.queue.length > 0 && !this.disposed) {
        const item = this.queue.shift();
        if (!item) {
          continue;
        }

        try {
          item.resolve(await this.translateWithRetries(item));
        } catch (error) {
          item.reject(error instanceof Error ? error : new Error(SARVAM_TEMPORARY_DELAY_MESSAGE));
        }
      }
    } finally {
      this.processing = false;
    }
  }

  private async translateWithRetries(item: QueueItem): Promise<TranslationEvent> {
    for (let attempt = 1; attempt <= this.env.SARVAM_MAX_RETRIES + 1; attempt += 1) {
      try {
        return await this.requestTranslation(item.input);
      } catch (error) {
        if (!(error instanceof RetryableHttpError) || attempt > this.env.SARVAM_MAX_RETRIES) {
          this.options.logger?.error(
            {
              segmentId: item.input.segment_id,
              status: error instanceof RetryableHttpError ? error.status : undefined,
              message: error instanceof Error ? error.message : "unknown"
            },
            "sarvam translation failed"
          );
          throw new Error(SARVAM_TEMPORARY_DELAY_MESSAGE);
        }

        const delayMs = error.retryAfterMs ?? Math.min(1000 * 2 ** (attempt - 1), 8000);
        item.onDelay?.(SARVAM_TEMPORARY_DELAY_MESSAGE);
        this.options.logger?.warn(
          { segmentId: item.input.segment_id, attempt, delayMs, status: error.status },
          "sarvam translation retry scheduled"
        );
        await this.sleep(delayMs);
      }
    }

    throw new Error(SARVAM_TEMPORARY_DELAY_MESSAGE);
  }

  private async requestTranslation(input: TranscriptEvent): Promise<TranslationEvent> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.env.SARVAM_REQUEST_TIMEOUT_MS);

    try {
      const response = await this.fetchImpl(buildSarvamUrl(this.env, "/translate"), {
        method: "POST",
        headers: {
          ...createSarvamHeaders(this.env),
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          input: input.text,
          model: this.env.SARVAM_TRANSLATION_MODEL,
          source_language_code: this.env.SARVAM_TRANSLATION_SOURCE_LANGUAGE,
          target_language_code: this.env.SARVAM_TRANSLATION_TARGET_LANGUAGE,
          mode: this.env.SARVAM_TRANSLATION_MODE
        }),
        signal: controller.signal
      }).finally(() => clearTimeout(timeout));

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
        const message = sanitizeProviderStatusMessage(response.status, "Sarvam translation");
        if (isRetryableStatus(response.status)) {
          throw new RetryableHttpError(message, response.status, retryAfterMs);
        }

        throw new Error(message);
      }

      const payload = await response.json() as TranslationResponse;
      const translatedText = payload.translated_text?.trim();
      if (!translatedText) {
        throw new Error("Sarvam translation returned an empty response.");
      }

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
        glossary_terms: []
      };
    } catch (error) {
      if (error instanceof RetryableHttpError) {
        throw error;
      }

      if (error instanceof Error && error.name === "AbortError") {
        throw new RetryableHttpError("Sarvam translation timed out.", 503);
      }

      if (error instanceof Error && /fetch/i.test(error.message)) {
        throw new RetryableHttpError("Sarvam translation connection failed.", 503);
      }

      throw error instanceof Error ? error : new Error(SARVAM_TEMPORARY_DELAY_MESSAGE);
    }
  }
}
