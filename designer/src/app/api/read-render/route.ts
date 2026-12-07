/**
 * POST /api/read-render — where are the new lights in the relit picture?
 *
 * Claude compares the room photo (before) with the relit picture (after)
 * and lists each NEW light fitting with its position in the room, so the
 * plan can follow the picture. Only positions come back; light output is
 * sized by the Neuhom engine. Server only; uses ANTHROPIC_API_KEY.
 */
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { z } from "zod";
import { RENDER_KINDS, normaliseGroup, renderReadingSchema, type RenderReading } from "@/lib/design/fromRender";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const MODEL = process.env.NEUHOM_VISION_MODEL || "claude-opus-5-5";
const img = z.object({ mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]), data: z.string().min(100).max(2_000_000) });
const requestSchema = z.object({
  before: img,
  after: img,
  room: z.object({ spaceType: z.string().max(40), lengthM: z.number().positive().max(200), widthM: z.number().positive().max(200), ceilingM: z.number().positive().max(20) }),
});

export type ReadRenderResponse = { ok: true; reading: RenderReading } | { ok: false; message: string };

const SYSTEM = `You read lighting layouts from interior pictures, like a lighting designer marking up a reflected ceiling plan.
Image 1 is the room as it is now. Image 2 is the same room with a new lighting design added.
List every NEW light fitting in image 2 (ignore fittings that were already in image 1, daylight and screens).
Give positions as fractions of the ROOM's floor plan, not of the image: "across" 0 = the left wall, 1 = the right wall (as the camera sees it); "depth" 0 = the far wall the camera faces, 1 = the wall the camera stands at. Use perspective to judge depth: things near the horizon are near the far wall. Positions should match where the fitting is above the floor plan.
Reply with only one JSON object:
{"fittings": [{"kind": one of ${RENDER_KINDS.map((k) => `"${k}"`).join(", ")}, "at": [{"across": 0-1, "depth": 0-1}, ...one per fitting], "runs": [{"from": {"across","depth"}, "to": {"across","depth"}}, ...one per linear run or track], "aimedAt": "none"|"wall"|"desks"|"shelves"|"table"|"artwork"}]}
- One entry per kind. Point fittings (downlights, spots, pendants, chandeliers, wall lights) go in "at", one item per fitting. Linear lights, suspended linears, LED strips and tracks go in "runs", one item per run, from one end to the other.
- suspended_linear = linear lights hanging on cables; linear_profile = linear lights flush in or on the ceiling; surface_spot = a cylinder spotlight mounted on the ceiling surface and aimed at a wall, picture or object (not recessed, no track); track_spot = spots on a visible track (give the track as a run, and each spot head in "at" if you can count them); cove = hidden glow around the ceiling edge (no positions needed).
- Count carefully. Do not invent fittings that are not visible.`;

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ ok: false, message: "not configured" } satisfies ReadRenderResponse, { status: 503 });
  let body;
  try {
    body = requestSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ ok: false, message: "invalid request" } satisfies ReadRenderResponse, { status: 400 });
  }
  const client = new Anthropic({ timeout: 55_000, maxRetries: 0 });
  const started = Date.now();
  try {
    const r = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "low" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Image 1 (now):" },
            { type: "image", source: { type: "base64", media_type: body.before.mediaType, data: body.before.data } },
            { type: "text", text: "Image 2 (with the new lighting):" },
            { type: "image", source: { type: "base64", media_type: body.after.mediaType, data: body.after.data } },
            { type: "text", text: `Room: ${body.room.spaceType}, about ${body.room.lengthM.toFixed(1)} m across × ${body.room.widthM.toFixed(1)} m deep, ceiling ${body.room.ceilingM.toFixed(1)} m.` },
          ],
        },
      ],
    });
    const text = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let raw: unknown;
    try {
      raw = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    } catch {
      raw = null;
    }
    // keep each fitting group that is valid on its own
    const groups = Array.isArray((raw as { fittings?: unknown })?.fittings) ? ((raw as { fittings: unknown[] }).fittings) : [];
    const fittings = groups.flatMap((g) => {
      const one = renderReadingSchema.shape.fittings.element.safeParse(normaliseGroup(g));
      return one.success ? [one.data] : [];
    });
    console.log("Read render", { ms: Date.now() - started, groups: fittings.map((f) => `${f.kind}:${f.at.length || f.runs.length}`) });
    if (!fittings.length) {
      console.error("Read render: nothing usable", { stop: r.stop_reason, text: text.slice(0, 400) });
      return NextResponse.json({ ok: false, message: raw ? "no new lights could be identified in the picture" : "the reading came back in an unexpected form" } satisfies ReadRenderResponse, { status: 422 });
    }
    return NextResponse.json({ ok: true, reading: { fittings } } satisfies ReadRenderResponse);
  } catch (err) {
    console.error("Read render failed", err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
    const timeout = err instanceof Anthropic.APIConnectionTimeoutError;
    return NextResponse.json({ ok: false, message: timeout ? "reading the picture took too long" : `the AI service returned an error${err instanceof Anthropic.APIError && err.status ? ` (${err.status})` : ""}` } satisfies ReadRenderResponse, { status: 502 });
  }
}

