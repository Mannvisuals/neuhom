/**
 * POST /api/visualise — relight the user's photo with the lighting design.
 *
 * Server only; the Gemini key (GEMINI_API_KEY) never reaches the browser.
 * The request carries the photo and a validated scene description; the
 * prompt is built here, so the endpoint can't be used for arbitrary images.
 */
import { GoogleGenAI, Modality } from "@google/genai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { promptFromScene, sceneSchema } from "@/lib/visual/scene";
import { verifyFixes } from "@/lib/visual/sign";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Higher-quality image model by default; falls back to the fast one if unavailable. */
const MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-3-pro-image";
const FALLBACK_MODEL = process.env.GEMINI_IMAGE_FALLBACK_MODEL || "gemini-3.1-flash-image";
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = Number(process.env.NEUHOM_RENDERS_PER_HOUR || 8);
const hits = new Map<string, number[]>();

const ASPECTS: [string, number][] = [
  ["1:1", 1],
  ["4:3", 4 / 3],
  ["3:4", 3 / 4],
  ["3:2", 3 / 2],
  ["2:3", 2 / 3],
  ["16:9", 16 / 9],
  ["9:16", 9 / 16],
];

const requestSchema = z.object({
  image: z.object({ mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]), data: z.string().min(100).max(3_500_000) }),
  aspect: z.number().positive().max(5),
  scene: sceneSchema,
  /** fixes from /api/check-visual for a second attempt */
  fixes: z.array(z.string().max(200)).max(4).optional(),
  fixesToken: z.string().max(100).optional(),
});

export type VisualiseResponse =
  | { ok: true; image: string; mediaType: string; model: string }
  | { ok: false; code: "not_configured" | "rate_limited" | "invalid_request" | "blocked" | "failed"; message: string };

const reply = (body: VisualiseResponse, status = 200) => NextResponse.json(body, { status });

function limited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  const over = recent.length >= MAX_PER_WINDOW;
  if (!over) recent.push(now);
  hits.set(ip, recent);
  return over;
}

export function GET() {
  return NextResponse.json({ configured: !!process.env.GEMINI_API_KEY });
}

export async function POST(req: Request) {
  if (!process.env.GEMINI_API_KEY) return reply({ ok: false, code: "not_configured", message: "Visualisation is not connected yet." }, 503);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (limited(ip)) return reply({ ok: false, code: "rate_limited", message: "You've made several visuals in the last hour. Please try again later." }, 429);

  let body;
  try {
    body = requestSchema.parse(await req.json());
  } catch {
    return reply({ ok: false, code: "invalid_request", message: "That photo couldn't be read. Try a JPG or PNG." }, 400);
  }
  if (body.fixes?.length && !verifyFixes(body.fixes, body.fixesToken)) {
    return reply({ ok: false, code: "invalid_request", message: "That correction couldn't be verified." }, 400);
  }
  const aspectRatio = ASPECTS.reduce((best, a) => (Math.abs(a[1] - body.aspect) < Math.abs(best[1] - body.aspect) ? a : best))[0];

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const request = (model: string) =>
      ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: body.image.mediaType, data: body.image.data } }, { text: promptFromScene(body.scene, body.fixes ?? []) }] }],
        config: { responseModalities: [Modality.TEXT, Modality.IMAGE], imageConfig: { aspectRatio } },
      });
    let used = MODEL;
    let response;
    try {
      response = await request(MODEL);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      // model name not available on this key/region: use the fast model instead
      if ((status === 404 || status === 400) && FALLBACK_MODEL !== MODEL) {
        console.warn("Visualise: falling back from", MODEL, "status", status);
        used = FALLBACK_MODEL;
        response = await request(FALLBACK_MODEL);
      } else {
        throw err;
      }
    }
    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const img = parts.find((pt) => pt.inlineData?.data);
    if (!img?.inlineData?.data) {
      const reason = response.candidates?.[0]?.finishReason ?? response.promptFeedback?.blockReason;
      console.error("Visualise: no image returned", reason);
      return reply({ ok: false, code: reason && /SAFETY|BLOCK|PROHIBIT/i.test(String(reason)) ? "blocked" : "failed", message: "The visual couldn't be created for this photo. Try another photo of the room." }, 502);
    }
    return reply({ ok: true, image: img.inlineData.data, mediaType: img.inlineData.mimeType || "image/png", model: used });
  } catch (err) {
    const status = (err as { status?: number })?.status;
    console.error("Visualise failed", status, err instanceof Error ? err.message : err);
    if (status === 429) return reply({ ok: false, code: "rate_limited", message: "The visual service is busy. Please try again in a minute." }, 429);
    if (status === 401 || status === 403) return reply({ ok: false, code: "not_configured", message: "Visualisation is not set up correctly." }, 503);
    return reply({ ok: false, code: "failed", message: "Something went wrong creating the visual. Please try again." }, 502);
  }
}
