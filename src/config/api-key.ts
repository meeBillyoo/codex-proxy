/**
 * Single source of truth for the proxy API key. It is only ever read from the
 * PROXY_API_KEY environment variable (never from YAML), trimmed.
 */

import { safeEqual } from "../utils/safe-equal.js";

/** The configured proxy key, or undefined when PROXY_API_KEY is unset/blank. */
export function getProxyApiKey(): string | undefined {
  return process.env.PROXY_API_KEY?.trim() || undefined;
}

/** Constant-time check of a client-supplied key against PROXY_API_KEY. */
export function matchesProxyApiKey(candidate: string | null | undefined): boolean {
  const configured = getProxyApiKey();
  return Boolean(configured && candidate && safeEqual(candidate, configured));
}

/** Extract the token from an `Authorization: Bearer <token>` header ("" when absent). */
export function bearerToken(authHeader: string | null | undefined): string {
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : "";
}
