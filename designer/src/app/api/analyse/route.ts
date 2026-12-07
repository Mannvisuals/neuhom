/**
 * POST /api/analyse — AI room reading (server only).
 *
 * The Anthropic API key lives only in the server environment
 * (ANTHROPIC_API_KEY). Without it the endpoint answers "not_configured" and
 * the app keeps working with manual entry.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ROOM_READING_SYSTEM, roomReadingUserText } from "@/lib/ai/prompt";
import { analyseRequestSchema, analysisOutputSchema, repairAnalysis, type AnalyseResponse } from "@/lib/ai/roomReading";

export const runtime = "nodejs";
export const maxDuration = 60;
// always evaluate at request time so a newly added key is picked up
export const dynamic = "force-dynamic";

const MODEL = process.env.NEUHOM_VISION_MODEL || "claude-opus-5-5";

// Best-effort per-visitor limit (per server instance). Keeps casual abuse from
// running up the API bill; a shared store can replace this when traffic grows.
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = Number(process.env.NEUHOM_ANALYSES_PER_HOUR || 12);
const hits = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

const reply = (body: AnalyseResponse, status = 200) => NextResponse.json(body, { status });

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return reply({ ok: false, code: "not_configured", message: "AI analysis is not connected yet." }, 503);
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited(ip)) {
    return reply({ ok: false, code: "rate_limited", message: "Too many analyses in the last hour. Please try again later." }, 429);
  }

  let body;
  try {
    body = analyseRequestSchema.parse(await req.json());
  } catch {
    return reply({ ok: false, code: "invalid_request", message: "Those files couldn't be read. Try JPG or PNG photos under 4 MB." }, 400);
  }
  if (!body.images.length && !body.context.vibe?.trim() && !body.context.vibeChips?.length) {
    return reply({ ok: false, code: "invalid_request", message: "Add a photo or describe the feel you want." }, 400);
  }

  const counts = {
    photos: body.images.filter((i) => i.kind === "room_photo").length,
    plans: body.images.filter((i) => i.kind === "floor_plan").length,
    references: body.images.filter((i) => i.kind === "reference").length,
  };

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const [i, img] of body.images.entries()) {
    const label = img.kind === "floor_plan" ? "Floor plan" : img.kind === "reference" ? "Inspiration image" : "Room photo";
    content.push({ type: "text", text: `${label} ${i + 1}:` });
    if (img.mediaType === "application/pdf") {
      content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: img.data } });
    } else {
      content.push({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } });
    }
  }
  content.push({ type: "text", text: roomReadingUserText(body.context, counts) });

  const client = new Anthropic({ timeout: 55_000, maxRetries: 0 });
  const started = Date.now();
  const effort = (process.env.NEUHOM_VISION_EFFORT as "low" | "medium") || "low";
  const base = {
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default" as const,
    messages: [{ role: "user" as const, content }],
  };
  try {
    let response: { stop_reason: string | null; model: string; parsed: unknown };
    try {
      const r = await client.beta.messages.parse({
        ...base,
        system: [{ type: "text", text: ROOM_READING_SYSTEM, cache_control: { type: "ephemeral" } }],
        // low effort keeps a full photo reading + look comfortably inside the hosting time limit
        output_config: { effort, format: betaZodOutputFormat(analysisOutputSchema) },
      });
      response = { stop_reason: r.stop_reason, model: r.model, parsed: r.parsed_output };
    } catch (err) {
      if (!(err instanceof Anthropic.BadRequestError)) throw err;
      // The structured-output form was rejected: ask for the same JSON in plain text and validate it here.
      console.error("Analyse: structured request rejected, retrying as plain JSON:", err.message);
      const r = await client.beta.messages.create({
        ...base,
        system: [{ type: "text", text: `${ROOM_READING_SYSTEM}\n\nReply with only one JSON object, no other text, that matches this JSON Schema:\n${JSON.stringify(z.toJSONSchema(analysisOutputSchema))}` }],
        output_config: { effort },
      });
      const text = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(json);
      } catch {
        parsed = null;
      }
      response = { stop_reason: r.stop_reason, model: r.model, parsed };
    }

    if (response.stop_reason === "refusal") {
      return reply({ ok: false, code: "refused", message: "These images couldn't be analysed. Please try different photos." }, 422);
    }
    if (response.parsed === null || typeof response.parsed !== "object") {
      console.error("Analyse: no usable JSON in the answer", { stop: response.stop_reason });
      return reply({ ok: false, code: "failed", message: `The analysis came back empty (${response.stop_reason ?? "no reason given"}). Please try again.` }, 502);
    }
    const { data, filled } = repairAnalysis(response.parsed);
    if (filled.length) console.warn("Analyse: filled fields the model left out or got wrong", filled.slice(0, 20));
    const parsed = { data };
    const { brief: aiBrief, ...reading } = parsed.data;
    // a look with guessed style fields is worse than the rule-based one
    const brief = filled.some((f) => f.startsWith("enum:brief.") && f !== "enum:brief.budget") ? null : aiBrief;
    console.log("Analyse ok", { ms: Date.now() - started, images: body.images.length, model: response.model });
    return reply({ ok: true, reading, brief, model: response.model });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return reply({ ok: false, code: "rate_limited", message: "The AI service is busy. Please try again in a minute." }, 429);
    }
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      console.error("Anthropic auth error", err.status);
      return reply({ ok: false, code: "not_configured", message: "AI analysis is not set up correctly." }, 503);
    }
    if (err instanceof Anthropic.BadRequestError) {
      console.error("Anthropic bad request", err.message);
      const reason = err.message.replace(/^\d+\s*/, "").replace(/\{.*"message":"([^"]+)".*\}/, "$1").slice(0, 160);
      return reply({ ok: false, code: "invalid_request", message: `The AI couldn't read these photos (${reason}).` }, 400);
    }
    console.error("Analyse failed", { ms: Date.now() - started }, err instanceof Anthropic.APIError ? err.status : err);
    if (err instanceof Anthropic.APIConnectionTimeoutError) {
      return reply({ ok: false, code: "failed", message: "Reading the photos took too long. Try again with one or two photos." }, 504);
    }
    return reply({ ok: false, code: "failed", message: "Something went wrong while analysing. Please try again." }, 502);
  }
}

/** GET /api/analyse — whether AI analysis is available (no secrets exposed). */
export function GET() {
  return NextResponse.json({ configured: !!process.env.ANTHROPIC_API_KEY });
}
