import type { AppEnv } from "../../config/env";

export class RetryableHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs?: number
  ) {
    super(message);
  }
}

export function createSarvamHeaders(env: AppEnv): HeadersInit {
  return {
    "api-subscription-key": env.SARVAM_API_KEY ?? ""
  };
}

export function buildSarvamUrl(env: AppEnv, path: string): string {
  return new URL(path, `${env.SARVAM_BASE_URL.replace(/\/+$/u, "")}/`).toString();
}

export function parseRetryAfterMs(retryAfterHeader: string | null): number | undefined {
  if (!retryAfterHeader) {
    return undefined;
  }

  const seconds = Number(retryAfterHeader);
  if (!Number.isNaN(seconds)) {
    return seconds * 1000;
  }

  const absoluteTime = Date.parse(retryAfterHeader);
  if (Number.isNaN(absoluteTime)) {
    return undefined;
  }

  return Math.max(0, absoluteTime - Date.now());
}

export function sanitizeProviderStatusMessage(
  status: number,
  provider: "Sarvam STT" | "Sarvam translation" | "Sarvam TTS"
): string {
  if (status === 400 || status === 422) {
    return `${provider} request is invalid or unsupported.`;
  }

  if (status === 401 || status === 403) {
    return `${provider} credentials or permissions are invalid.`;
  }

  if (status === 429) {
    return `${provider} is rate limited.`;
  }

  if (status === 500 || status === 503) {
    return `${provider} is temporarily unavailable.`;
  }

  return `${provider} request failed.`;
}

export async function readSafeErrorText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 200).trim();
  } catch {
    return "";
  }
}

export function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 503;
}
