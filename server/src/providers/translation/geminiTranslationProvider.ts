import { GoogleGenAI } from "@google/genai";
import { createBaseEvent, type TranscriptEvent, type TranslationEvent } from "@vaanibridge/shared";
import type { FastifyBaseLogger } from "fastify";

import type { AppEnv } from "../../config/env";
import type { TranslationProvider } from "../../types/providers";

const MAX_BACKOFF_MS = 60000;
const TEMPORARY_DELAY_MESSAGE = "Translation temporarily delayed";

interface GenerateContentClient {
  models: {
    generateContent(params: {
      model: string;
      contents: string;
      config?: {
        responseMimeType?: string;
      };
    }): Promise<{
      text: string | undefined;
    }>;
  };
}

interface QueueItem {
  input: TranscriptEvent;
  resolve(value: TranslationEvent): void;
  reject(error: Error): void;
  onDelay?(message: string): void;
}

interface GeminiTranslationProviderOptions {
  client?: GenerateContentClient;
  logger?: Pick<FastifyBaseLogger, "info" | "warn" | "error">;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class GeminiTranslationProvider implements TranslationProvider {
  private readonly client: GenerateContentClient;
  private readonly logger: Pick<FastifyBaseLogger, "info" | "warn" | "error"> | undefined;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly minRequestIntervalMs: number;

  private readonly queue: QueueItem[] = [];
  private readonly activeSleeps = new Set<ReturnType<typeof setTimeout>>();
  private currentAbortController: AbortController | null = null;
  private processing = false;
  private nextRequestAt = 0;
  private disposed = false;

  constructor(
    private readonly env: AppEnv,
    options: GeminiTranslationProviderOptions = {}
  ) {
    if (!env.GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY is required when TRANSLATION_PROVIDER_MODE=gemini");
    }

    this.client = options.client ?? (new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }) as GenerateContentClient);
    this.logger = options.logger;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => this.defaultSleep(ms));
    this.minRequestIntervalMs = Math.ceil(60000 / Math.max(1, env.GEMINI_MAX_REQUESTS_PER_MINUTE));
  }

  async translateFinalSegment(
    input: TranscriptEvent,
    options?: {
      onDelay?(message: string): void;
    }
  ): Promise<TranslationEvent> {
    if (this.disposed) {
      throw new Error(TEMPORARY_DELAY_MESSAGE);
    }
    const onDelay = options?.onDelay ? (message: string) => options.onDelay?.(message) : undefined;

    return new Promise<TranslationEvent>((resolve, reject) => {
      this.queue.push({
        input,
        resolve: (value) => resolve(value),
        reject: (error) => reject(error),
        ...(onDelay ? { onDelay } : {})
      });
      this.logInfo(
        { queueSize: this.queue.length, segmentId: input.segment_id, sequenceNumber: input.sequence_number },
        "gemini translation enqueued"
      );
      void this.processQueue();
    });
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.currentAbortController?.abort();
    for (const timeout of this.activeSleeps) {
      clearTimeout(timeout);
    }
    this.activeSleeps.clear();

    while (this.queue.length > 0) {
      const item = this.queue.shift();
      item?.reject(new Error(TEMPORARY_DELAY_MESSAGE));
    }
  }

  private async processQueue(): Promise<void> {
    if (this.processing || this.disposed) {
      return;
    }

    this.processing = true;

    try {
      while (this.queue.length > 0 && !this.disposed) {
        const item = this.queue[0];
        if (!item) {
          break;
        }

        await this.waitForRateLimitWindow();
        const success = await this.processItem(item);
        if (success) {
          this.queue.shift();
        }
      }
    } finally {
      this.processing = false;

      if (this.queue.length > 0 && !this.disposed) {
        void this.processQueue();
      }
    }
  }

  private async processItem(item: QueueItem): Promise<boolean> {
    for (let attempt = 1; attempt <= this.env.TRANSLATION_MAX_RETRIES + 1; attempt += 1) {
      try {
        const event = await this.requestTranslation(item.input);
        this.nextRequestAt = this.now() + this.minRequestIntervalMs;
        item.resolve(event);
        return true;
      } catch (error) {
        if (this.disposed) {
          item.reject(this.toUserFacingError(error));
          return true;
        }

        const isRateLimitError = this.isRateLimitError(error);
        if (!isRateLimitError) {
          this.logError(
            {
              segmentId: item.input.segment_id,
              retryAttempt: attempt - 1,
              reason: error instanceof Error ? error.message : "Unknown Gemini error"
            },
            "gemini translation failed"
          );
          item.reject(this.toUserFacingError(error));
          return true;
        }

        if (attempt > this.env.TRANSLATION_MAX_RETRIES) {
          this.logError(
            {
              segmentId: item.input.segment_id,
              retryAttempt: attempt - 1,
              reason: error instanceof Error ? error.message : "Unknown Gemini error"
            },
            "gemini translation failed after retry exhaustion"
          );
          item.reject(new Error(TEMPORARY_DELAY_MESSAGE));
          return true;
        }

        const delayMs = this.getRetryDelayMs(error, attempt);
        item.onDelay?.(TEMPORARY_DELAY_MESSAGE);
        this.logWarn(
          { segmentId: item.input.segment_id, retryAttempt: attempt, retryDelayMs: delayMs },
          "gemini translation rate limited; retrying queued item"
        );
        this.nextRequestAt = Math.max(this.nextRequestAt, this.now() + delayMs);
        await this.sleep(delayMs);
      }
    }

    item.reject(new Error(TEMPORARY_DELAY_MESSAGE));
    return true;
  }

  private async requestTranslation(input: TranscriptEvent): Promise<TranslationEvent> {
    const prompt = [
      "You are a professional English-to-Hindi translator for a live meeting.",
      "Rules:",
      "- ALWAYS respond in Hindi ONLY. Never respond in English.",
      "- Even for single words like 'Yes', 'Okay', 'Hello' → return हाँ, ठीक है, नमस्ते",
      "- Preserve names, numbers, and product terms as-is.",
      "- Keep the same tone and meaning.",
      "- If the English text is unclear, make your best guess in Hindi.",
      "",
      `English: ${input.text}`,
      "Hindi:"
    ].join("\n");

    const controller = new AbortController();
    this.currentAbortController = controller;

    try {
      const response = await this.withTimeout(
        this.client.models.generateContent({
          model: this.env.GEMINI_MODEL,
          contents: prompt,
          config: {
            responseMimeType: "text/plain"
          }
        })
      );

      const translatedText = response.text?.trim();
      if (!translatedText) {
        throw new Error("Gemini returned an empty translation response.");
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
        glossary_terms: [],
        ...(input.speaker_label ? { speaker_label: input.speaker_label } : {})
      };
    } finally {
      controller.abort();
      this.currentAbortController = null;
    }
  }

  private async withTimeout<T>(promise: Promise<T>): Promise<T> {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<T>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error("Gemini translation timed out"));
      }, this.env.PROVIDER_TIMEOUT_MS);
    });

    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  private async waitForRateLimitWindow(): Promise<void> {
    const delay = this.nextRequestAt - this.now();
    if (delay > 0) {
      await this.sleep(delay);
    }
  }

  private toUserFacingError(error: unknown): Error {
    if (!(error instanceof Error)) {
      return new Error(TEMPORARY_DELAY_MESSAGE);
    }

    const extractedMessage = this.extractApiErrorMessage(error.message);
    return new Error(extractedMessage ?? error.message);
  }

  private extractApiErrorMessage(message: string): string | undefined {
    try {
      const parsed = JSON.parse(message) as {
        error?: {
          message?: string;
        };
      };
      return parsed.error?.message;
    } catch {
      return undefined;
    }
  }

  private isRateLimitError(error: unknown): boolean {
    if (!(error instanceof Error)) {
      return false;
    }

    const message = error.message.toUpperCase();
    return message.includes("429") || message.includes("RESOURCE_EXHAUSTED") || message.includes("RATE LIMIT");
  }

  private getRetryDelayMs(error: unknown, attempt: number): number {
    const headerDelayMs = this.readServerRetryDelayMs(error);
    const exponentialDelayMs = Math.min(10000 * 2 ** (attempt - 1), MAX_BACKOFF_MS);
    return Math.min(headerDelayMs ?? exponentialDelayMs, MAX_BACKOFF_MS);
  }

  private readServerRetryDelayMs(error: unknown): number | undefined {
    if (!(error instanceof Error)) {
      return undefined;
    }

    const maybeError = error as Error & {
      sdkHttpResponse?: {
        headers?: Record<string, string>;
      };
      statusDetails?: Array<{
        metadata?: Record<string, string>;
      }>;
    };

    const retryAfterHeader = maybeError.sdkHttpResponse?.headers?.["retry-after"];
    if (retryAfterHeader) {
      const seconds = Number(retryAfterHeader);
      if (!Number.isNaN(seconds)) {
        return seconds * 1000;
      }
    }

    const retryDelayMetadata = maybeError.statusDetails
      ?.flatMap((detail) => Object.values(detail.metadata ?? {}))
      .find((value) => /retry/i.test(value));
    if (retryDelayMetadata) {
      const match = retryDelayMetadata.match(/(\d+(?:\.\d+)?)(ms|s)/i);
      if (match) {
        const amount = Number(match[1]);
        const unit = match[2]?.toLowerCase();
        return unit === "ms" ? amount : amount * 1000;
      }
    }

    const messageMatch = error.message.match(/retry(?:Delay|[- ]after)[^\d]*(\d+(?:\.\d+)?)(ms|s)?/i);
    if (messageMatch) {
      const amount = Number(messageMatch[1]);
      return messageMatch[2]?.toLowerCase() === "ms" ? amount : amount * 1000;
    }

    return undefined;
  }

  private defaultSleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.activeSleeps.delete(timer);
        resolve();
      }, ms);
      this.activeSleeps.add(timer);
    });
  }

  private logInfo(context: Record<string, unknown>, message: string): void {
    if (this.logger) {
      this.logger.info(context, message);
      return;
    }

    console.info(message, context);
  }

  private logWarn(context: Record<string, unknown>, message: string): void {
    if (this.logger) {
      this.logger.warn(context, message);
      return;
    }

    console.warn(message, context);
  }

  private logError(context: Record<string, unknown>, message: string): void {
    if (this.logger) {
      this.logger.error(context, message);
      return;
    }

    console.error(message, context);
  }
}

export { TEMPORARY_DELAY_MESSAGE };
