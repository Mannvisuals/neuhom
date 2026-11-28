/**
 * DESIGN BRIEF — the "look" of a design.
 *
 * The brief decides style (which fitting families, light colour, mood,
 * what to highlight). It never decides quantities: the Neuhom standard and
 * the calculation engine do that. A brief comes from the AI (photo + the
 * user's description of the vibe) or, without AI, from simple rules.
 */
import { z } from "zod";
import type { SpaceType } from "@/lib/lighting";
import type { Project } from "@/lib/project/types";

export const briefSchema = z.object({
  /** a short name for the look, e.g. "Bright steel showroom" */
  headline: z.string(),
  concept: z.enum(["tailored", "warm_cosy", "minimal_functional", "premium_architectural", "bright_contemporary"]),
  cct: z.enum(["2700", "3000", "3500", "4000"]),
  brightness: z.enum(["soft", "balanced", "bright"]),
  /** main ceiling light family */
  ambient: z.enum(["downlights", "surface_downlights", "panels", "linear_profiles"]),
  accent: z.enum(["none", "spots", "track"]),
  accentTarget: z.enum(["main_wall", "tv", "artwork", "shelves", "bed", "dining_table", "none"]),
  cove: z.enum(["yes", "no"]),
  decorative: z.enum(["none", "pendant", "chandelier"]),
  extras: z.array(z.enum(["under_cabinet", "shelf_strip", "bedside", "mirror", "reading", "desk"])),
  /** the ceiling to design for: what exists, or what the user plans */
  ceiling: z.enum(["false_ceiling", "flat_slab", "unsure"]),
  rationale: z.array(z.string()),
});

export type DesignBriefBody = z.infer<typeof briefSchema>;
export interface DesignBrief extends DesignBriefBody {
  source: "ai" | "rules";
}

export const VIBE_CHIPS = [
  { id: "warm", label: "Warm & cosy" },
  { id: "bright", label: "Bright & airy" },
  { id: "premium", label: "Premium / luxurious" },
  { id: "minimal", label: "Clean & minimal" },
  { id: "dramatic", label: "Moody & dramatic" },
  { id: "cafe", label: "Café feel" },
  { id: "showroom", label: "Showroom" },
  { id: "calm", label: "Calm & relaxing" },
] as const;

const has = (text: string, ...words: string[]) => words.some((w) => text.includes(w));

/** Rule-based brief from the vibe text and chips — used when AI is unavailable. */
export function ruleBrief(p: Project): DesignBrief {
  const raw = `${p.requirements.vibe ?? ""} ${(p.requirements.vibeChips ?? []).join(" ")}`.toLowerCase();
  // "not so bright", "less bright", "not too white" ask for the opposite: treat them as a wish for softer light
  const NEG = /\b(?:not|less|no|never|without|isn't|dont|don't|avoid)\s+(?:so\s+|too\s+|very\s+|that\s+|overly\s+|a\s+|much\s+)?(bright\w*|white|harsh|airy|crisp|clinical)/g;
  const negated = NEG.test(raw);
  const text = raw.replace(NEG, " soft ");
  const space: SpaceType = p.spaceType;
  const commercial = space === "retail" || space === "office";
  const softWords = negated || has(text, "dim", "soft", "subtle", "low light", "not too much", "cosy", "cozy");
  const warm = softWords || has(text, "warm", "café", "cafe", "relax", "calm", "dramatic", "moody");
  const bright = !softWords && has(text, "bright", "airy", "showroom", "clean", "crisp", "white", "office");
  const premium = has(text, "premium", "luxur", "elegant", "rich", "hotel", "classy");
  const minimal = has(text, "minimal", "simple", "clean");
  const dramatic = has(text, "dramatic", "moody");

  const concept: DesignBriefBody["concept"] = premium
    ? "premium_architectural"
    : warm && !bright
      ? "warm_cosy"
      : bright && !warm
        ? "bright_contemporary"
        : minimal
          ? "minimal_functional"
          : "tailored";
  const cct: DesignBriefBody["cct"] = bright && !warm ? (commercial || space === "kitchen" ? "4000" : "3500") : warm ? "2700" : "3000";
  const brightness: DesignBriefBody["brightness"] = bright ? "bright" : softWords || (warm && !premium) ? "soft" : "balanced";
  const ambient: DesignBriefBody["ambient"] = space === "office" ? "panels" : has(text, "showroom", "linear", "profile") || space === "retail" ? "linear_profiles" : "downlights";
  const accent: DesignBriefBody["accent"] = minimal && !premium ? "none" : space === "retail" || has(text, "showroom", "track") ? "track" : warm || premium || dramatic ? "spots" : "none";

  return {
    source: "rules",
    headline:
      concept === "warm_cosy" ? "Warm & cosy" : concept === "bright_contemporary" ? "Bright & airy" : concept === "premium_architectural" ? "Premium & layered" : concept === "minimal_functional" ? "Clean & minimal" : "Balanced everyday light",
    concept,
    cct,
    brightness,
    ambient,
    accent,
    accentTarget: space === "retail" ? "shelves" : accent === "none" ? "none" : "main_wall",
    cove: (warm || premium || has(text, "cove", "glow")) && !commercial && space !== "kitchen" && space !== "bathroom" ? "yes" : "no",
    decorative: premium && (space === "living_room" || space === "dining_room" || space === "hospitality") ? (space === "dining_room" ? "pendant" : "chandelier") : "none",
    extras: [],
    ceiling: "unsure",
    rationale: ["Chosen from the feel you described."],
  };
}
