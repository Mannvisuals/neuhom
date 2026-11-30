/**
 * POST /api/check-visual — does a generated picture show the planned lights?
 *
 * Claude looks at the relit picture and the plan's fitting list (built here
 * from a validated scene) and lists what is missing or wrong, as short fixes
 * the picture model can act on. Server only; uses ANTHROPIC_API_KEY.
 */
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { z } from "zod";
import { fittingLines, sceneSchema } from "@/lib/visual/scene";
import { signFixes } from "@/lib/visual/sign";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const MODEL = process.env.NEUHOM_VISION_MODEL || "claude-opus-5-5";

const requestSchema = z.object({
  image: z.object({ mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]), data: z.string().min(100).max(3_500_000) }),
  scene: sceneSchema,
});

const resultSchema = z.object({ matches: z.boolean(), problems: z.array(z.string()) });
export type CheckVisualResponse = { ok: true; matches: boolean; problems: string[]; token: string } | { ok: false; message: string };

const SYSTEM = `You check whether an edited interior photo shows exactly the lighting a plan asks for.
Look carefully at the picture. For each line of the plan, count the fittings of that type you can see in that part of the room, and check their direction: a linear light must run the same way as the long side of the desk or table under it.
Reply with only a JSON object: {"matches": true|false, "problems": [...]}.
- matches is true only if every planned fitting is present, in the right place and direction, and no extra light fittings were added.
- problems: at most 4 short, concrete fixes the picture editor can act on, each under 25 words, e.g. "Add 2 hanging linear lights over the two small desks in the centre, running front to back, one over each desk." Empty when matches is true.`;

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ ok: false, message: "not configured" } satisfies CheckVisualResponse, { status: 503 });
  let body;
  try {
    body = requestSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ ok: false, message: "invalid request" } satisfies CheckVisualResponse, { status: 400 });
  }
  const client = new Anthropic({ timeout: 50_000, maxRetries: 0 });
  try {
    const r = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "low" },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: body.image.mediaType, data: body.image.data } },
            { type: "text", text: `The plan (the camera looks at the far wall; left and right are as seen in the photo):\n${fittingLines(body.scene).join("\n")}` },
          ],
        },
      ],
    });
    const text = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const parsed = resultSchema.safeParse(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
    if (!parsed.success) return NextResponse.json({ ok: false, message: "unreadable check" } satisfies CheckVisualResponse, { status: 502 });
    const problems = parsed.data.problems.map((p) => p.replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean).slice(0, 4);
    console.log("Check visual", { matches: parsed.data.matches, problems });
    return NextResponse.json({ ok: true, matches: parsed.data.matches && problems.length === 0, problems, token: signFixes(problems) } satisfies CheckVisualResponse);
  } catch (err) {
    console.error("Check visual failed", err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
    return NextResponse.json({ ok: false, message: "check failed" } satisfies CheckVisualResponse, { status: 502 });
  }
}
