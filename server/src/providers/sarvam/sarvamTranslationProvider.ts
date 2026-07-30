import { createBaseEvent, type TranscriptEvent, type TranslationEvent } from "@vaanibridge/shared";
import type { FastifyBaseLogger } from "fastify";

import type { AppEnv } from "../../config/env";
import type { TranslationProvider } from "../../types/providers";
import { RetryableHttpError, buildSarvamUrl, createSarvamHeaders, isRetryableStatus, parseRetryAfterMs, sanitizeProviderStatusMessage } from "./sarvamShared";
import { SARVAM_TEMPORARY_DELAY_MESSAGE } from "./constants";

interface QueueItem {
  input: TranscriptEvent;
  resolve(v: TranslationEvent): void;
  reject(e: Error): void;
  onDelay?(msg: string): void;
}

interface TranslationResponse {
  translated_text?: string;
}

export class SarvamTranslationProvider implements TranslationProvider {
  private readonly queue: QueueItem[] = [];
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly logger?: Pick<FastifyBaseLogger, "info" | "warn" | "error">;
  private processing = false;
  private disposed = false;

  constructor(
    private readonly env: AppEnv,
    options?: { fetchImpl?: typeof fetch; logger?: Pick<FastifyBaseLogger, "info" | "warn" | "error">; sleep?: (ms: number) => Promise<void> }
  ) {
    this.fetchImpl = options?.fetchImpl ?? fetch;
    this.sleep = options?.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.logger = options?.logger;
  }

  async translateFinalSegment(input: TranscriptEvent, options?: { onDelay?(msg: string): void }): Promise<TranslationEvent> {
    const text = input.text.trim();
    if (!text || this.disposed) throw new Error(SARVAM_TEMPORARY_DELAY_MESSAGE);
    return new Promise<TranslationEvent>((resolve, reject) => {
      this.queue.push({ input: { ...input, text }, resolve, reject, ...(options?.onDelay ? { onDelay: options.onDelay } : {}) });
      void this.processQueue();
    });
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    while (this.queue.length > 0) this.queue.shift()?.reject(new Error(SARVAM_TEMPORARY_DELAY_MESSAGE));
  }

  private async processQueue(): Promise<void> {
    if (this.processing || this.disposed) return;
    this.processing = true;
    try {
      while (this.queue.length > 0 && !this.disposed) {
        const item = this.queue.shift();
        if (!item) continue;
        try { item.resolve(await this.translate(item)); }
        catch (e) { item.reject(e instanceof Error ? e : new Error(SARVAM_TEMPORARY_DELAY_MESSAGE)); }
      }
    } finally { this.processing = false; }
  }

  private async translate(item: QueueItem): Promise<TranslationEvent> {
    for (let attempt = 1; attempt <= this.env.SARVAM_MAX_RETRIES + 1; attempt++) {
      try {
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), this.env.SARVAM_REQUEST_TIMEOUT_MS);
        try {
          const res = await this.fetchImpl(buildSarvamUrl(this.env, "/translate"), {
            method: "POST",
            headers: { ...createSarvamHeaders(this.env), "Content-Type": "application/json" },
            body: JSON.stringify({
              input: item.input.text,
              model: this.env.SARVAM_TRANSLATION_MODEL,
              source_language_code: this.env.SARVAM_TRANSLATION_SOURCE_LANGUAGE,
              target_language_code: this.env.SARVAM_TRANSLATION_TARGET_LANGUAGE,
              mode: this.env.SARVAM_TRANSLATION_MODE,
            }),
            signal: ctrl.signal,
          }).finally(() => clearTimeout(timeout));
          if (!res.ok) {
            if (isRetryableStatus(res.status)) throw new RetryableHttpError(
              sanitizeProviderStatusMessage(res.status, "Sarvam translation"), res.status, parseRetryAfterMs(res.headers.get("retry-after"))
            );
            throw new Error(sanitizeProviderStatusMessage(res.status, "Sarvam translation"));
          }
          const data = await res.json() as TranslationResponse;
          const t = data.translated_text?.trim();
          if (!t) throw new Error("Sarvam translation returned empty.");
          return {
            ...createBaseEvent({
              session_id: item.input.session_id, segment_id: item.input.segment_id, sequence_number: item.input.sequence_number,
              event_type: "translation.final", source_language: "en", target_language: "hi"
            }),
            original_text: item.input.text, translated_text: t, confidence: item.input.confidence, glossary_terms: [],
            ...(item.input.speaker_label ? { speaker_label: item.input.speaker_label } : {}),
          };
        } finally { clearTimeout(timeout); }
      } catch (e) {
        if (!(e instanceof RetryableHttpError) || attempt > this.env.SARVAM_MAX_RETRIES) {
          this.logger?.error({ segmentId: item.input.segment_id, err: e }, "sarvam translation failed");
          throw new Error(SARVAM_TEMPORARY_DELAY_MESSAGE);
        }
        const delay = e.retryAfterMs ?? Math.min(1000 * 2 ** (attempt - 1), 8000);
        item.onDelay?.(SARVAM_TEMPORARY_DELAY_MESSAGE);
        await this.sleep(delay);
      }
    }
    throw new Error(SARVAM_TEMPORARY_DELAY_MESSAGE);
  }
}
