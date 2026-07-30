import type { AppEnv } from "../../config/env";

export class RetryableHttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "RetryableHttpError";
  }
}

export function buildSarvamUrl(env: AppEnv, path: string): string {
  const base = env.SARVAM_BASE_URL.replace(/\/+$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function createSarvamHeaders(env: AppEnv): Record<string, string> {
  return {
    "api-subscription-key": env.SARVAM_API_KEY ?? "",
  };
}

export function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

export function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (!Number.isNaN(seconds)) return seconds * 1000;
  const match = header.match(/^.*?(\d+)\s*seconds?.*$/i);
  if (match) return Number(match[1]) * 1000;
  return undefined;
}

export function sanitizeProviderStatusMessage(status: number, provider: string): string {
  if (status === 401) return `${provider} authentication failed. Check your API key.`;
  if (status === 429) return `${provider} rate limit exceeded. Retrying...`;
  if (status >= 500) return `${provider} server error. Retrying...`;
  return `${provider} returned status ${status}.`;
}
