/**
 * AI ROOM READING — the contract between the vision model and the app.
 *
 * The model returns ONLY this structure (enforced with structured outputs
 * and validated again here). It describes what it can see; it never supplies
 * lux, lumens, fitting counts or photo-estimated dimensions. Dimensions are
 * accepted only when they are written on a floor-plan drawing, and the user
 * must confirm them.
 */
import { z } from "zod";
import { briefSchema, type DesignBriefBody } from "@/lib/design/brief";

const confidence = z.enum(["low", "medium", "high"]);
const wallEnum = z.enum(["top", "right", "bottom", "left"]);

export const roomReadingSchema = z.object({
  roomType: z.object({
    value: z.enum(["living_room", "bedroom", "kitchen", "dining_room", "bathroom", "balcony", "office", "retail", "hospitality", "unsure"]),
    confidence,
  }),
  ceiling: z.object({
    value: z.enum(["false_ceiling", "flat_slab", "wood_ceiling", "exposed_concrete", "unsure"]),
    confidence,
    evidence: z.string(),
  }),
  walls: z.object({
    value: z.enum(["white", "light_pastel", "medium_colour", "dark_colour", "wood_panelling", "exposed_brick", "large_glazing", "unsure"]),
    confidence,
  }),
  floor: z.object({
    value: z.enum(["light_marble_or_tile", "medium_wood_or_tile", "dark_stone_or_wood", "carpet_or_rug", "unsure"]),
    confidence,
  }),
  naturalLight: z.object({ value: z.enum(["low", "medium", "high", "unsure"]), confidence }),
  existingLights: z.object({
    description: z.string(),
    /** visible ceiling light points / fan points; null if not countable */
    ceilingPoints: z.number().int().nullable(),
  }),
  features: z.array(
    z.object({
      kind: z.enum(["tv_wall", "feature_wall", "artwork", "shelving", "bed", "sofa", "dining_table", "kitchen_counter", "vanity_mirror", "desk", "plants", "other"]),
      description: z.string(),
      accentWorthy: z.boolean(),
    }),
  ),
  activities: z.array(z.enum(["reading", "cooking", "working", "grooming", "dining", "entertaining", "display"])),
  observations: z.array(z.object({ text: z.string(), confidence })),
  suggestions: z.array(z.object({ text: z.string(), layer: z.enum(["ambient", "task", "accent", "decorative"]) })),
  /**
   * Layout in plan terms: top / right / bottom / left of the floor-plan
   * drawing, or — with photos only — relative to photo 1 taken from the
   * doorway (far wall = top, left = left, right = right, behind = bottom).
   */
  layout: z.object({
    frame: z.enum(["floor_plan", "photo", "unknown"]),
    /** which way the room is longer, in this frame: "top_to_bottom" = away from the camera in a photo */
    longSide: z.enum(["left_to_right", "top_to_bottom", "about_square", "unsure"]),
    /** is there a ceiling fan (or a fan point) in the room? */
    ceilingFan: z.enum(["yes", "no", "unsure"]),
    /** the wall (in this frame) that the camera faces in room photo 1 */
    photo1Faces: z.enum(["top", "right", "bottom", "left", "unsure"]),
    windows: z.array(wallEnum),
    entrance: z.enum(["top", "right", "bottom", "left", "unsure"]),
    mainWall: z.object({ wall: z.enum(["top", "right", "bottom", "left", "unsure"]), what: z.string() }),
    counterWalls: z.array(wallEnum),
    /** rows of desks / tables / shelving / counters and which way they run */
    rows: z.array(
      z.object({
        kind: z.enum(["desks", "tables", "shelving", "counters", "seating"]),
        runs: z.enum(["left_to_right", "top_to_bottom"]),
        count: z.number().int(),
      }),
    ),
    zones: z.array(
      z.object({
        kind: z.enum(["sofa", "tv", "bed", "wardrobe", "dining_table", "desk", "stove", "sink", "shelves", "vanity", "artwork", "other"]),
        wall: z.enum(["top", "right", "bottom", "left", "centre"]),
        description: z.string(),
        /** where along its wall, as you face that wall from inside the room */
        along: z.enum(["left", "centre_left", "centre", "centre_right", "right", "unsure"]).optional(),
        /** rough size, for artwork, beds and TVs */
        size: z.enum(["small", "medium", "large", "unsure"]).optional(),
      }),
    ),
  }),
  floorPlan: z.object({
    provided: z.boolean(),
    rooms: z.array(
      z.object({
        name: z.string(),
        /** dimension exactly as written on the drawing, e.g. 12'0" x 10'6" */
        writtenAs: z.string(),
        lengthFt: z.number().nullable(),
        widthFt: z.number().nullable(),
        /** true for the room on the plan that best matches the project's space */
        matchesProject: z.boolean(),
      }),
    ),
    notes: z.string(),
  }),
});

export type RoomReading = z.infer<typeof roomReadingSchema>;

/** What the model returns: the room reading plus the look (design brief). */
export const analysisOutputSchema = roomReadingSchema.extend({ brief: briefSchema });

export interface StoredReading {
  reading: RoomReading;
  model: string;
  createdAt: number;
  imageCount: number;
  /** keys of suggestions the user accepted */
  applied: string[];
  dismissed: string[];
}

/** Request body for /api/analyse */
export const analyseRequestSchema = z.object({
  images: z
    .array(
      z.object({
        kind: z.enum(["room_photo", "floor_plan", "reference"]),
        mediaType: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
        /** base64 without data: prefix */
        data: z.string().min(100).max(6_000_000),
      }),
    )
    .max(4),
  context: z.object({
    spaceType: z.string().max(40),
    customSpaceName: z.string().max(80).optional(),
    style: z.string().max(40),
    city: z.string().max(80).optional(),
    vibe: z.string().max(600).optional(),
    vibeChips: z.array(z.string().max(40)).max(10).optional(),
    kind: z.enum(["new_construction", "renovation"]).optional(),
  }),
});

export type AnalyseRequest = z.infer<typeof analyseRequestSchema>;

export type AnalyseResponse =
  | { ok: true; reading: RoomReading; /** null when the look came back unusable: use the rule-based look */ brief: DesignBriefBody | null; model: string; skipped?: string[] }
  | { ok: false; code: "not_configured" | "rate_limited" | "invalid_request" | "refused" | "failed"; message: string };

/**
 * Lenient reading: keep every part of the model's answer that is valid and
 * fill the rest with neutral values ("unsure", empty lists), instead of
 * throwing the whole reading away over one odd field. Returns the paths
 * that had to be filled, so the caller can log them.
 */
export function repairAnalysis(raw: unknown): { data: z.infer<typeof analysisOutputSchema>; filled: string[] } {
  const filled: string[] = [];
  const data = repair(analysisOutputSchema, raw, "", filled) as z.infer<typeof analysisOutputSchema>;
  return { data: analysisOutputSchema.parse(data), filled };
}

function normaliseEnum(v: unknown, options: readonly string[]): string | undefined {
  if (typeof v !== "string") return undefined;
  const k = v.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return options.find((o) => o === k);
}

function repair(schema: z.ZodType, value: unknown, path: string, filled: string[]): unknown {
  if (schema.safeParse(value).success) return value;
  if (schema instanceof z.ZodNullable) {
    const inner = schema.unwrap() as z.ZodType;
    if (value !== undefined && value !== null && inner.safeParse(value).success) return value;
    if (typeof value === "string" && inner instanceof z.ZodNumber && !Number.isNaN(Number(value))) return inner.safeParse(Number(value)).success ? Number(value) : null;
    if (value !== null && value !== undefined) filled.push(path);
    return null;
  }
  if (schema instanceof z.ZodOptional) {
    // an optional detail that can't be read is simply left out
    const inner = schema.unwrap() as z.ZodType;
    return inner instanceof z.ZodEnum ? normaliseEnum(value, inner.options as string[]) : undefined;
  }
  if (schema instanceof z.ZodObject) {
    const src = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const out: Record<string, unknown> = {};
    for (const [key, sub] of Object.entries(schema.shape as Record<string, z.ZodType>)) out[key] = repair(sub, src[key], path ? `${path}.${key}` : key, filled);
    return out;
  }
  if (schema instanceof z.ZodArray) {
    const el = schema.element as z.ZodType;
    if (!Array.isArray(value)) {
      if (value !== undefined) filled.push(path);
      return [];
    }
    const kept = value.map((item) => {
      if (el.safeParse(item).success) return item;
      if (el instanceof z.ZodEnum) return normaliseEnum(item, el.options as string[]);
      if (el instanceof z.ZodObject) {
        // drop list items whose kind/category had to be guessed; a missing description is fine
        const local: string[] = [];
        const fixed = repair(el, item, path, local);
        // only an unreadable kind/wall drops the item; an unreadable position or size just becomes "unsure"
        return el.safeParse(fixed).success && !local.some((l) => l.startsWith("enum:") && !/\.(along|size)$/.test(l)) ? fixed : undefined;
      }
      return undefined;
    });
    if (kept.some((k) => k === undefined)) filled.push(path);
    return kept.filter((k) => k !== undefined);
  }
  if (schema instanceof z.ZodEnum) {
    const options = schema.options as string[];
    const norm = normaliseEnum(value, options);
    if (norm) return norm;
    filled.push(`enum:${path}`);
    return options.includes("unsure") ? "unsure" : options.includes("none") ? "none" : options[0];
  }
  filled.push(path);
  if (schema instanceof z.ZodString) return typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  if (schema instanceof z.ZodBoolean) return value === "true" ? true : false;
  if (schema instanceof z.ZodNumber) return 0;
  return value;
}
