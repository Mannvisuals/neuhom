/**
 * PLAN FROM THE PICTURE.
 *
 * After a relit picture is made, the AI reads where each new light sits in
 * it (as positions in the room, not in the image). This module turns that
 * reading into plan fixtures. Layout (where lights go and how many) comes
 * from the picture; light output (lumens, watts) is chosen here by the
 * Neuhom standard, exactly like a generated plan. Nothing numeric beyond
 * positions comes from the AI.
 */
import { z } from "zod";
import { DEFAULT_CONFIG, LUMEN_DENSITY, SQFT_PER_M2, roomAdjustment } from "@/lib/lighting";
import type { FixtureType, Project, Wall } from "@/lib/project/types";
import { assignCodes, newId } from "./generate";
import { designInputs } from "./inputs";
import { fittingsOfType, type ReferenceFitting } from "./reference";
import { resolveProjectRoom } from "./room";
import type { Design, Layer, PlacedFixture } from "./types";

const frac = z.number().transform((v) => Math.min(1, Math.max(0, v)));
const point = z.object({ across: frac, depth: frac });

export const RENDER_KINDS = [
  "recessed_downlight",
  "surface_downlight",
  "panel",
  "cob_spot",
  "track_spot",
  "surface_spot",
  "linear_profile",
  "suspended_linear",
  "pendant",
  "chandelier",
  "wall_light",
  "cove",
  "led_strip",
] as const;

export const renderReadingSchema = z.object({
  fittings: z
    .array(
      z.object({
        kind: z.enum(RENDER_KINDS),
        /** point fittings: one entry per fitting */
        at: z.array(point).max(60).default([]),
        /** linear fittings and tracks: one entry per run */
        runs: z.array(z.object({ from: point, to: point })).max(30).default([]),
        /** what accent light is aimed at */
        aimedAt: z.enum(["none", "wall", "desks", "shelves", "table", "artwork"]).default("none"),
      }),
    )
    .max(20),
});
export type RenderReading = z.infer<typeof renderReadingSchema>;

type Draft = Omit<PlacedFixture, "id" | "code">;

/** Room position (fractions as seen from the camera) → plan metres. */
export function toPlan(pt: { across: number; depth: number }, L: number, W: number, facing: Wall = "top"): { x: number; y: number } {
  const { across: a, depth: d } = pt;
  switch (facing) {
    case "top":
      return { x: a * L, y: d * W };
    case "bottom":
      return { x: (1 - a) * L, y: (1 - d) * W };
    case "left":
      return { x: d * L, y: (1 - a) * W };
    case "right":
      return { x: (1 - d) * L, y: a * W };
  }
}

const TYPE: Record<(typeof RENDER_KINDS)[number], { type: FixtureType; layer: Layer; mounting?: "suspended" }> = {
  recessed_downlight: { type: "recessed_downlight", layer: "ambient" },
  surface_downlight: { type: "surface_downlight", layer: "ambient" },
  panel: { type: "panel", layer: "ambient" },
  linear_profile: { type: "linear_profile", layer: "ambient" },
  suspended_linear: { type: "linear_profile", layer: "ambient", mounting: "suspended" },
  cob_spot: { type: "cob_spot", layer: "accent" },
  track_spot: { type: "track_spot", layer: "accent" },
  surface_spot: { type: "surface_downlight", layer: "accent" },
  pendant: { type: "pendant", layer: "decorative" },
  chandelier: { type: "chandelier", layer: "decorative" },
  wall_light: { type: "wall_light", layer: "task" },
  cove: { type: "cove", layer: "ambient" },
  led_strip: { type: "led_strip", layer: "accent" },
};

const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Build a design whose layout follows the picture. Returns null when the
 * reading has no usable fittings (the current plan is then kept).
 */
export function designFromRender(p: Project, current: Design, reading: RenderReading): Design | null {
  const room = resolveProjectRoom(p);
  const L = room.length;
  const W = room.width;
  const facing = p.space.photoFacing ?? "top";
  const margin = 0.25;
  const clamp = (pt: { x: number; y: number }) => ({ x: round(Math.min(L - margin, Math.max(margin, pt.x))), y: round(Math.min(W - margin, Math.max(margin, pt.y))) });
  const cri = current.fixtures[0]?.cri ?? 90;
  // light colour per layer follows the engine's plan (e.g. neutral downlights, warm strips in a kitchen)
  const cctOf = (layer: Layer) => current.fixtures.find((f) => f.layer === layer)?.cct ?? current.cct;

  const make = (ref: ReferenceFitting, layer: Layer, pos: { x: number; y: number; x2?: number; y2?: number }, extra: Partial<Draft> = {}): Draft => ({
    layer,
    type: ref.type,
    lumens: ref.lumens,
    watts: ref.watts,
    beamAngle: ref.beamAngle,
    cct: cctOf(layer),
    cri,
    mounting: ref.mounting,
    specSource: ref.catalogue ? "product_datasheet" : "generic_reference",
    referenceId: ref.id,
    ipRating: ref.ipRating,
    ...pos,
    ...extra,
  });

  const drafts: Draft[] = [];
  // general light: every ambient group shares the job of meeting the standard
  const range = LUMEN_DENSITY[p.spaceType];
  const target = Math.min(range.max, Math.max(range.min, range.target * DEFAULT_CONFIG.brightnessMultiplier[current.brightness]));
  const areaSqFt = room.area * SQFT_PER_M2;
  const adj = roomAdjustment(room, p.space.wallFinish).total;
  const needed = areaSqFt * target * adj;

  const ambient = reading.fittings.filter((f) => TYPE[f.kind].layer === "ambient" && f.kind !== "cove");
  const share = (f: RenderReading["fittings"][number]) => (f.kind.includes("linear") ? f.runs.length : f.at.length);
  const totalShare = ambient.reduce((t, f) => t + share(f), 0) || 1;

  for (const f of reading.fittings) {
    const t = TYPE[f.kind];
    if (f.kind === "cove") {
      // the cove follows the ceiling edge; keep the current one or draw it around the room
      const existing = current.fixtures.filter((x) => x.type === "cove");
      if (existing.length) drafts.push(...existing.map(({ id: _i, code: _c, ...rest }) => rest));
      else {
        const ref = fittingsOfType("cove")[0]!;
        const i = 0.25;
        for (const seg of [
          { x: i, y: i, x2: L - i, y2: i },
          { x: L - i, y: i, x2: L - i, y2: W - i },
          { x: L - i, y: W - i, x2: i, y2: W - i },
          { x: i, y: W - i, x2: i, y2: i },
        ])
          drafts.push(make(ref, "ambient", seg));
      }
      continue;
    }
    const refs = fittingsOfType(t.type, t.mounting).filter((r) => (f.kind === "surface_spot" ? r.role === "spot" : r.role !== "spot"));
    if (!refs.length) continue;

    if (f.kind.includes("linear") || (f.kind === "led_strip" && f.runs.length)) {
      const segs = f.runs
        .map((r) => {
          const a = clamp(toPlan(r.from, L, W, facing));
          const b = clamp(toPlan(r.to, L, W, facing));
          return { x: a.x, y: a.y, x2: b.x, y2: b.y };
        })
        .filter((s) => Math.hypot(s.x2 - s.x, s.y2 - s.y) >= 0.4);
      if (!segs.length) continue;
      let ref = refs[0]!;
      if (t.layer === "ambient") {
        const length = segs.reduce((s, g) => s + Math.hypot(g.x2 - g.x, g.y2 - g.y), 0);
        const want = (needed * share(f)) / totalShare / length;
        ref = refs.reduce((best, r) => (Math.abs(r.lumens - want) < Math.abs(best.lumens - want) ? r : best));
      }
      const drop = t.mounting === "suspended" ? Math.round(Math.min(2, Math.max(0.3, room.ceilingHeight - 0.75 - 0.85)) * 100) / 100 : undefined;
      for (const s of segs) drafts.push(make(ref, t.layer, s, drop !== undefined ? { suspensionLength: drop } : {}));
      continue;
    }

    // tracks drawn as runs: place spots along them
    const pts = f.at.length
      ? f.at.map((a) => clamp(toPlan(a, L, W, facing)))
      : f.kind === "track_spot"
        ? f.runs.flatMap((r) => {
            const a = toPlan(r.from, L, W, facing);
            const b = toPlan(r.to, L, W, facing);
            const n = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 1.2));
            return Array.from({ length: n }, (_, i) => clamp({ x: a.x + ((b.x - a.x) * (i + 0.5)) / n, y: a.y + ((b.y - a.y) * (i + 0.5)) / n }));
          })
        : [];
    if (!pts.length) continue;
    let ref = refs[Math.floor((refs.length - 1) / 2)]!;
    if (t.layer === "ambient") {
      const want = (needed * share(f)) / totalShare / pts.length;
      ref = refs.reduce((best, r) => (Math.abs(r.lumens - want) < Math.abs(best.lumens - want) ? r : best));
    }
    const drop = t.type === "pendant" || t.type === "chandelier" ? Math.max(0.4, Math.min(0.9, room.ceilingHeight - 2.3)) : undefined;
    for (const pt of pts) drafts.push(make(ref, t.layer, pt, drop !== undefined ? { suspensionLength: Math.round(drop * 100) / 100 } : {}));
  }

  if (!drafts.some((d) => d.layer === "ambient" || d.layer === "accent")) return null;

  const strip = ({ id: _i, code: _c, ...rest }: PlacedFixture): Draft => rest;
  // Task lights the plan needs (under-cabinet, mirror, bedside) always stay: a picture
  // rarely shows them clearly. Strips the picture shows are dropped when the plan has its own.
  const planTask = current.fixtures.filter((f) => f.layer === "task");
  const planStrips = current.fixtures.filter((f) => f.type === "led_strip" && f.layer !== "task");
  let kept = drafts.filter((d) => !(d.type === "led_strip" && (planTask.some((t) => t.type === "led_strip") || planStrips.length)));
  kept = [...kept.filter((d) => d.layer !== "task"), ...planTask.map(strip), ...planStrips.map(strip)];

  // A photo can't see the ceiling above and just in front of the camera. Where the
  // picture shows no general light in that hidden near zone, the plan's own lights
  // for that zone are kept, so the end of the room nearest the camera isn't left dark.
  const depthOf = (pt: { x: number; y: number }) => (facing === "top" ? pt.y / W : facing === "bottom" ? 1 - pt.y / W : facing === "left" ? pt.x / L : 1 - pt.x / L);
  const NEAR = 0.6;
  const pictureAmb = kept.filter((d) => d.layer === "ambient" && d.type !== "cove");
  if (pictureAmb.length && !pictureAmb.some((d) => depthOf(d) > NEAR)) {
    const sameFamily = (f: PlacedFixture) => f.layer === "ambient" && f.type !== "cove" && f.x2 === undefined;
    const nearPlan = current.fixtures.filter((f) => sameFamily(f) && depthOf(f) > NEAR);
    // match the picture's fitting where possible, so one product is used for general light
    const model = pictureAmb.find((d) => d.x2 === undefined);
    kept.push(...nearPlan.map((f) => (model ? { ...strip(f), lumens: model.lumens, watts: model.watts, beamAngle: model.beamAngle, referenceId: model.referenceId, type: model.type, mounting: model.mounting } : strip(f))));
  }

  // General light must still light the whole room to the standard. If the picture's
  // downlights leave part of the room dark, or can't reach the standard, use the plan's.
  const amb = kept.filter((d) => d.layer === "ambient" && d.type !== "cove");
  const pts = amb.flatMap((d) => (d.x2 !== undefined ? [{ x: d.x, y: d.y }, { x: (d.x + d.x2) / 2, y: (d.y + d.y2!) / 2 }, { x: d.x2, y: d.y2! }] : [{ x: d.x, y: d.y }]));
  let darkest = 0;
  for (let x = 0.4; x <= L - 0.4; x += 0.4)
    for (let y = 0.4; y <= W - 0.4; y += 0.4) darkest = Math.max(darkest, pts.length ? Math.min(...pts.map((p2) => Math.hypot(p2.x - x, p2.y - y))) : Infinity);
  const lumensOf = (d: Draft) => d.lumens * (d.x2 !== undefined ? Math.hypot(d.x2 - d.x, d.y2! - d.y) : 1);
  const density = amb.reduce((s, d) => s + lumensOf(d), 0) / areaSqFt / adj;
  // kitchens need even light along every counter: a tighter limit
  const reach = p.spaceType === "kitchen" ? 1.2 : Math.max(1.8, Math.min(2.6, room.ceilingHeight - 0.75));
  if (darkest > reach || density < range.min * 0.9) {
    kept = [...kept.filter((d) => !(d.layer === "ambient" && d.type !== "cove")), ...current.fixtures.filter((f) => f.layer === "ambient" && f.type !== "cove").map(strip)];
  }
  // No general light right next to an accent row (track, spots, wall washers): it would
  // glare and put scallops on the very wall the accents light. Move such lights clear.
  const accentPts = kept.filter((d) => d.layer === "accent").flatMap((d) => (d.x2 !== undefined ? [{ x: d.x, y: d.y }, { x: (d.x + d.x2) / 2, y: (d.y + d.y2!) / 2 }, { x: d.x2, y: d.y2! }] : [{ x: d.x, y: d.y }]));
  const CLEAR = 0.7;
  if (accentPts.length) {
    for (const d of kept) {
      if (d.layer !== "ambient" || d.type === "cove" || d.x2 !== undefined) continue;
      const near = accentPts.reduce((b, a) => (Math.hypot(a.x - d.x, a.y - d.y) < Math.hypot(b.x - d.x, b.y - d.y) ? a : b));
      const dist = Math.hypot(near.x - d.x, near.y - d.y);
      if (dist >= CLEAR) continue;
      // push away from the accent, towards the room centre if they coincide
      const [ux, uy] = dist > 0.01 ? [(d.x - near.x) / dist, (d.y - near.y) / dist] : [(L / 2 - d.x) / (Math.hypot(L / 2 - d.x, W / 2 - d.y) || 1), (W / 2 - d.y) / (Math.hypot(L / 2 - d.x, W / 2 - d.y) || 1)];
      const moved = clamp({ x: near.x + ux * CLEAR, y: near.y + uy * CLEAR });
      d.x = moved.x;
      d.y = moved.y;
    }
  }
  drafts.length = 0;
  drafts.push(...kept);
  const counts = new Map<string, number>();
  for (const d of drafts) counts.set(d.type, (counts.get(d.type) ?? 0) + 1);
  return {
    ...current,
    id: newId("d"),
    createdAt: Date.now(),
    fixtures: assignCodes(drafts.map((d) => (DEFAULT_CONFIG.standards[p.spaceType].minIpRating && !d.ipRating ? { ...d, ipRating: DEFAULT_CONFIG.standards[p.spaceType].minIpRating } : d))),
    rationale: [
      "Layout matched to the picture: lights are where the visual shows them.",
      "Light output of each fitting is set by the Neuhom standard, so the room still gets the right amount of light.",
      ...current.rationale.filter((r) => r.startsWith("The look")),
    ],
    edited: false,
    inputs: designInputs(p),
  };
}

/** Accept near-miss answers: "hanging linear", "Downlights", "45" for 45 %, numbers as text. */
const KIND_ALIASES: Record<string, (typeof RENDER_KINDS)[number]> = {
  hanging_linear: "suspended_linear", movable_cylinder: "surface_spot", cylinder_spot: "surface_spot", surface_spotlight: "surface_spot", spot_cylinder: "surface_spot", suspended_linears: "suspended_linear", pendant_linear: "suspended_linear", linear_pendant: "suspended_linear",
  downlight: "recessed_downlight", downlights: "recessed_downlight", recessed_downlights: "recessed_downlight", spot: "cob_spot", spotlight: "cob_spot", spots: "cob_spot",
  track: "track_spot", track_light: "track_spot", track_lights: "track_spot", track_spots: "track_spot", strip: "led_strip", led_strips: "led_strip",
  linear: "linear_profile", linear_profiles: "linear_profile", panels: "panel", pendants: "pendant", wall_lights: "wall_light", cove_light: "cove", cove_lighting: "cove",
};
export function normaliseGroup(g: unknown): unknown {
  if (!g || typeof g !== "object") return g;
  const o = { ...(g as Record<string, unknown>) };
  if (typeof o.kind === "string") {
    const k = o.kind.trim().toLowerCase().replace(/[\s-]+/g, "_");
    o.kind = (RENDER_KINDS as readonly string[]).includes(k) ? k : KIND_ALIASES[k] ?? k;
  }
  const num = (v: unknown) => {
    const n = typeof v === "string" ? Number(v.replace("%", "")) : typeof v === "number" ? v : NaN;
    return Number.isFinite(n) ? (n > 1 ? n / 100 : n) : 0.5;
  };
  const pt = (v: unknown) => (v && typeof v === "object" ? { across: num((v as Record<string, unknown>).across), depth: num((v as Record<string, unknown>).depth) } : v);
  if (Array.isArray(o.at)) o.at = o.at.map(pt);
  if (Array.isArray(o.runs)) o.runs = o.runs.map((r) => (r && typeof r === "object" ? { from: pt((r as Record<string, unknown>).from), to: pt((r as Record<string, unknown>).to) } : r));
  if (typeof o.aimedAt === "string" && !["none", "wall", "desks", "shelves", "table", "artwork"].includes(o.aimedAt)) o.aimedAt = "none";
  return o;
}
