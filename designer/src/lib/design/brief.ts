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
import type { Design } from "./types";

export const briefSchema = z.object({
  /** a short name for the look, e.g. "Bright steel showroom" */
  headline: z.string(),
  concept: z.enum(["tailored", "warm_cosy", "minimal_functional", "premium_architectural", "bright_contemporary"]),
  cct: z.enum(["2700", "3000", "3500", "4000"]),
  brightness: z.enum(["soft", "balanced", "bright"]),
  /** main ceiling light family */
  ambient: z.enum(["downlights", "surface_downlights", "panels", "linear_profiles", "suspended_linears"]),
  accent: z.enum(["none", "spots", "track"]),
  accentTarget: z.enum(["main_wall", "tv", "artwork", "shelves", "bed", "dining_table", "none"]),
  cove: z.enum(["yes", "no"]),
  decorative: z.enum(["none", "pendant", "chandelier"]),
  extras: z.array(z.enum(["under_cabinet", "shelf_strip", "bedside", "mirror", "reading", "desk"])),
  /** "affordable" only when the client asks for a budget scheme; panels are used only then */
  budget: z.enum(["standard", "affordable", "premium"]),
  /** the ceiling to design for: what exists, or what the user plans */
  ceiling: z.enum(["false_ceiling", "flat_slab", "unsure"]),
  rationale: z.array(z.string()),
});

export type DesignBriefBody = z.infer<typeof briefSchema>;
export interface DesignBrief extends DesignBriefBody {
  source: "ai" | "rules";
  /** fittings the user named in their own words, which the look keeps */
  honoured?: string[];
}

/**
 * Fittings the user asked for by name. These always win over the AI's or the
 * rules' own taste, so "hanging linears over the tables" can't turn into
 * recessed profiles.
 */
export function explicitAsks(text: string): { set: Partial<DesignBriefBody>; asked: string[] } {
  const t = text.toLowerCase();
  const set: Partial<DesignBriefBody> = {};
  const asked: string[] = [];
  const no = (w: string) => new RegExp(`\\b(no|not|without|avoid|don'?t want)\\s+(any\\s+|a\\s+)?${w}`).test(t);
  if (/(hang|hanging|suspend\w*|pendant|drop)\s+(linear|line|profile|batten|tube)/.test(t) || /linears?\s+(pendant|hanging|suspended)/.test(t)) {
    set.ambient = "suspended_linears";
    asked.push("Hanging linear lights");
  } else if (/(linear|profile)\s*(light|profile)?s?\b/.test(t) && !no("linear")) {
    set.ambient = "linear_profiles";
    asked.push("Linear profiles");
  } else if (/\bpanels?\b/.test(t) && !no("panel")) {
    set.ambient = "panels";
    asked.push("Panel lights");
  } else if (/\bdown ?lights?\b/.test(t) && !no("down ?light")) {
    set.ambient = /surface/.test(t) ? "surface_downlights" : "downlights";
    asked.push("Downlights");
  }
  if (/\b(affordable|budget|economical|low[- ]cost|cheap|value for money|inexpensive)\b/.test(t)) {
    set.budget = "affordable";
    asked.push("Budget-friendly fittings");
  }
  if (/\btracks?\b/.test(t) && !no("track")) {
    set.accent = "track";
    asked.push("Track lights");
  } else if (/\bspot ?lights?\b|\bspots\b/.test(t) && !no("spot")) {
    set.accent = "spots";
    asked.push("Spotlights");
  }
  if (no("cove")) set.cove = "no";
  else if (/\bcove|\bhidden (strip|glow)|ceiling glow/.test(t)) {
    set.cove = "yes";
    asked.push("Cove lighting");
  }
  if (/chandelier/.test(t) && !no("chandelier")) {
    set.decorative = "chandelier";
    asked.push("A chandelier");
  } else if (/\bpendants?\b/.test(t) && set.ambient !== "suspended_linears" && !no("pendant")) {
    set.decorative = "pendant";
    asked.push("Pendant lights");
  }
  if (/2700\s*k?|extra warm/.test(t)) set.cct = "2700";
  else if (/3000\s*k?|warm white/.test(t)) set.cct = "3000";
  else if (/4000\s*k?|neutral white|cool white|daylight white/.test(t)) set.cct = "4000";
  if (set.cct) asked.push(`Light colour ${set.cct} K`);
  return { set, asked };
}

/** Apply the user's named fittings on top of a brief. */
export function honourAsks<T extends DesignBriefBody>(brief: T, text: string): T & { honoured?: string[] } {
  const { set, asked } = explicitAsks(text);
  return asked.length || Object.keys(set).length ? { ...brief, ...set, honoured: asked } : brief;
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
  const bright = !softWords && has(text, "bright", "airy", "showroom", "crisp", "white", "office");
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
  const affordable = has(text, "affordable", "budget", "economical", "low cost", "cheap", "value for money");
  // offices by need: cabins / meeting / reception / premium → downlights; open plan → hanging linears; budget → panels
  const officeAmbient: DesignBriefBody["ambient"] = affordable
    ? "panels"
    : has(text, "cabin", "meeting", "conference", "reception", "lobby", "corridor", "director", "md room", "premium", "luxur")
      ? "downlights"
      : "suspended_linears";
  const ambient: DesignBriefBody["ambient"] = space === "office" ? officeAmbient : has(text, "showroom", "linear", "profile") || space === "retail" ? "linear_profiles" : "downlights";
  const accent: DesignBriefBody["accent"] = minimal && !premium ? "none" : space === "retail" || has(text, "showroom", "track") ? "track" : warm || premium || dramatic ? "spots" : "none";

  return honourAsks({
    source: "rules" as const,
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
    budget: affordable ? "affordable" : premium ? "premium" : "standard",
    ceiling: "unsure",
    rationale: ["Chosen from the feel you described."],
  }, raw);
}

/**
 * Is something the user named actually in the plan? Fittings are checked
 * against the fixtures; other asks (budget, light colour) shape the whole
 * plan and count as kept.
 */
export function askKept(ask: string, design: Pick<Design, "fixtures">): boolean {
  const fs = design.fixtures;
  switch (ask) {
    case "Track lights":
      return fs.some((f) => f.type === "track_spot");
    case "Spotlights":
      return fs.some((f) => f.type === "cob_spot" || f.type === "track_spot" || (f.type === "surface_downlight" && f.layer === "accent"));
    case "Linear profiles":
      return fs.some((f) => f.type === "linear_profile");
    case "Hanging linear lights":
      return fs.some((f) => f.type === "linear_profile" && f.mounting === "suspended");
    case "Panel lights":
      return fs.some((f) => f.type === "panel");
    case "Downlights":
      return fs.some((f) => f.type === "recessed_downlight" || f.type === "surface_downlight");
    case "Cove lighting":
      return fs.some((f) => f.type === "cove");
    case "A chandelier":
      return fs.some((f) => f.type === "chandelier");
    case "Pendant lights":
      return fs.some((f) => f.type === "pendant");
    default:
      return true;
  }
}
