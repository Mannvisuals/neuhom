/**
 * Server-only signing for picture corrections, so /api/visualise accepts
 * correction text only when /api/check-visual produced it.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const secret = () => `${process.env.NEUHOM_SIGNING_SECRET ?? ""}|${process.env.GEMINI_API_KEY ?? ""}|${process.env.ANTHROPIC_API_KEY ?? ""}`;

export function signFixes(fixes: string[]): string {
  return createHmac("sha256", secret()).update(JSON.stringify(fixes)).digest("hex");
}

export function verifyFixes(fixes: string[], token: string | undefined): boolean {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return false;
  const a = Buffer.from(signFixes(fixes), "hex");
  const b = Buffer.from(token, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
