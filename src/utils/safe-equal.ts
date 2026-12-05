import { timingSafeEqual } from "crypto";

/** Constant-time string comparison (compares UTF-8 bytes, never throws). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
