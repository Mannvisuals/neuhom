/**
 * PLAIN-LANGUAGE PLAN
 *
 * Turns a design and its metrics into what a homeowner needs: what the
 * lights do, how the room will feel, and a fitting list (quantities only —
 * prices come with the product catalogue). All facts come from the design
 * and the engine; this module only words them.
 */
import { APPLICATIONS, PRODUCT_STATUS_LABEL, type Application, type ProductStatus } from "./applications";
import { productStatus, referenceById } from "./reference";
import { fixtureLabel, spaceLabel } from "@/lib/project/options";
import type { FixtureType, Project } from "@/lib/project/types";
import type { DesignMetrics } from "./evaluate";
import { fixtureLength, isLinear, type Design, type Layer, type PlacedFixture } from "./types";

export const FEATURE_WALL_NAME: Record<string, string> = {
  living_room: "TV / feature wall",
  bedroom: "wall behind the bed",
  kitchen: "counter wall",
  dining_room: "feature wall",
  bathroom: "mirror wall",
  balcony: "main wall",
  office: "main wall",
  retail: "display wall",
  hospitality: "feature wall",
  custom: "feature wall",
};

/** Short labels for drawings. */
export const FEATURE_WALL_SHORT: Record<string, string> = {
  living_room: "TV / feature wall",
  bedroom: "Bed wall",
  kitchen: "Counter wall",
  dining_room: "Feature wall",
  bathroom: "Mirror wall",
  balcony: "Main wall",
  office: "Main wall",
  retail: "Display wall",
  hospitality: "Feature wall",
  custom: "Feature wall",
};

export function colourWord(k: number): { label: string; note: string } {
  if (k <= 2700) return { label: "Warm white", note: "soft and relaxing, like evening sunlight" };
  if (k <= 3000) return { label: "Soft white", note: "warm but clear" };
  if (k <= 3500) return { label: "Natural white", note: "balanced, neither warm nor cool" };
  return { label: "Neutral white", note: "crisp and clear, good for tasks" };
}

export function brightnessWord(state: DesignMetrics["state"], achieved: number, target: number): { label: string; note: string } {
  if (state === "low") return { label: "A bit dim", note: "add a few lights or choose brighter ones in Customise" };
  if (state === "high") return { label: "Very bright", note: "consider dimmers or fewer lights" };
  if (achieved > target * 1.2) return { label: "Bright", note: "comfortably bright for this room" };
  return { label: "Just right", note: "the recommended level for this room" };
}

/** Friendly product names. */
const NAME: Record<FixtureType, string> = {
  recessed_downlight: "Ceiling downlight (recessed)",
  cob_spot: "Adjustable spotlight (COB)",
  surface_downlight: "Ceiling downlight (surface-mounted)",
  track_spot: "Track spotlight",
  linear_profile: "Linear light profile",
  led_strip: "LED strip light",
  cove: "Cove LED strip",
  pendant: "Pendant light",
  chandelier: "Chandelier",
  wall_light: "Wall light",
  decorative: "Decorative light",
  panel: "LED panel light",
  outdoor_light: "Outdoor light",
};

const TARGET_NAME: Record<string, string> = { shelves: "shelves", artwork: "artwork", tv: "TV wall", bed: "wall behind the bed", dining_table: "dining table" };

/** What accent light points at, in words. */
export function accentTargetName(p: Project): string {
  const t = p.design?.concept === "tailored" ? p.requirements.brief?.accentTarget : undefined;
  return (t && TARGET_NAME[t]) || FEATURE_WALL_NAME[p.spaceType] || "feature wall";
}

function whereFor(f: PlacedFixture, p: Project): string {
  if (f.application === "reading_light") return p.spaceType === "bedroom" ? "Beside the headboard, aimed at the book" : "Beside the reading seat, aimed at the book";
  if (f.application === "picture_light") return `On the wall just above the ${f.aim?.label.toLowerCase() ?? "artwork"}`;
  if (f.application === "decorative_sconce") return "On the wall beside the headboard";
  if (f.application === "mirror_light") return "Either side of the mirror";
  if (f.aim && f.layer === "accent") return `Ceiling, aimed at the ${f.aim.label.toLowerCase()}`;
  const wall = f.layer === "accent" ? accentTargetName(p) : FEATURE_WALL_NAME[p.spaceType] ?? "feature wall";
  switch (f.type) {
    case "cove":
      return "Hidden in the false-ceiling edge";
    case "led_strip":
      return f.layer === "task" ? "Under the wall cabinets" : f.layer === "accent" ? "Along the front of the open shelves" : "Hidden in a recess";
    case "wall_light":
      return p.spaceType === "bathroom" ? "Beside or above the mirror" : p.spaceType === "bedroom" ? "Either side of the bed" : "On the wall beside the seating";
    case "pendant":
      return p.spaceType === "dining_room" ? "Above the dining table" : "Hanging from the ceiling";
    case "chandelier":
      return "Centre of the ceiling";
    case "linear_profile": {
      if (f.mounting !== "suspended") return "Ceiling, in parallel runs";
      const row = p.space.rows?.find((r) => r.kind === "desks" || r.kind === "tables" || r.kind === "counters");
      const drop = f.suspensionLength ? `, hung ${Math.round(f.suspensionLength * 100)} cm below the ceiling` : "";
      return row ? `Over each ${row.kind === "desks" ? "desk row" : row.kind === "tables" ? "table" : "counter"}${drop}` : `Hanging in parallel runs${drop}`;
    }
  }
  if (f.layer === "accent") return `Ceiling, aimed at the ${wall}`;
  if (f.layer === "ambient") return "Ceiling, evenly spaced";
  return "As shown on the plan";
}

export interface PlanLine {
  key: string;
  /** Neuhom catalogue product, sourced on order, or custom build */
  status: ProductStatus;
  /** the job the fitting is specified for */
  application?: Application;
  layer: Layer;
  type: FixtureType;
  name: string;
  where: string;
  spec: string;
  quantity: number;
  unit: "pcs" | "m";
  codes: string[];
  /** length worked out from an estimated room size */
  approx?: boolean;
}

const ORDER: Layer[] = ["ambient", "task", "accent", "decorative"];

export function fittingList(design: Design, p: Project): PlanLine[] {
  const dimsKnown = [p.space.length, p.space.width].every((d) => d.value !== null && !d.unknown && !d.approx);
  const map = new Map<string, PlanLine>();
  for (const f of design.fixtures) {
    const linear = isLinear(f);
    const key = [f.layer, f.type, f.referenceId ?? "", f.application ?? "", f.mounting, f.lumens, f.watts, f.beamAngle, f.cct, f.cri, whereFor(f, p)].join("|");
    const colour = colourWord(f.cct).label.toLowerCase();
    const ref = f.referenceId ? referenceById(f.referenceId) : undefined;
    const status: ProductStatus = f.specSource === "user_input" && !ref ? "custom" : productStatus(ref);
    const rq = f.requirement;
    const spec = rq
      ? `Requirement: ${rq.lumens} lm${rq.beamDeg ? `, ${rq.beamDeg}° beam` : ""} · ≈ ${rq.wattsAllowance} W allowance · ${colour} (${f.cct} K) · CRI ${f.cri}+${f.ipRating ? ` · ${f.ipRating}` : ""} · product to be selected`
      : linear
        ? `${f.watts} W per metre · ${f.lumens} lm/m · ${colour} (${f.cct} K)${f.dim && f.dim < 1 ? ` · dimmable, about ${Math.round(f.dim * 100)}% for the main scene` : ""}`
        : `${f.watts} W · ${f.lumens} lm · ${f.beamAngle}° beam · ${colour} (${f.cct} K) · CRI ${f.cri}+${f.ipRating ? ` · ${f.ipRating}` : ""}`;
    const hanging = f.type === "linear_profile" && f.mounting === "suspended";
    const cat = ref?.catalogue;
    const name = cat ? `Neuhom ${cat.family}` : ref?.pending && f.application ? APPLICATIONS[f.application].label : hanging ? "Suspended linear light (hanging)" : NAME[f.type];
    const extras = [
      cat ? cat.code : PRODUCT_STATUS_LABEL[status],
      cat?.cutoutMm ? `cut-out ${cat.cutoutMm} mm` : undefined,
      cat?.lumensSource === "estimated" ? `lumens estimated (${ref?.linear ? "100" : "120"} lm/W)` : undefined,
      cat?.note?.includes("on order") || cat?.note?.includes("bathrooms") ? cat.note : undefined,
      f.ipRating && cat && !cat.ipRating && !ref?.wetOk ? `${f.ipRating} version: confirm on order` : undefined,
    ].filter(Boolean);
    const line = map.get(key) ?? { key, status, application: f.application, layer: f.layer, type: f.type, name, where: whereFor(f, p), spec: extras.length ? `${extras.join(" · ")} · ${spec}` : spec, quantity: 0, unit: linear ? "m" : "pcs", codes: [] };
    line.quantity += linear ? fixtureLength(f) : 1;
    line.codes.push(f.code);
    map.set(key, line);
  }
  return [...map.values()]
    // estimated room sizes: lengths rounded up to the next half metre and marked "about"
    .map((l) => ({ ...l, approx: l.unit === "m" && !dimsKnown, quantity: l.unit === "m" ? (dimsKnown ? Math.ceil(l.quantity * 10) / 10 : Math.ceil(l.quantity * 2) / 2) : l.quantity }))
    .sort((a, b) => ORDER.indexOf(a.layer) - ORDER.indexOf(b.layer));
}

/** One sentence per group of lights, in the order a person would read the room. */
export function describeLights(design: Design, p: Project): { layer: Layer; text: string }[] {
  const lines = fittingList(design, p);
  const wall = accentTargetName({ ...p, design });
  return lines.map((l) => {
    const n = l.quantity;
    const plural = (s: string) => (n === 1 ? s : `${s}s`);
    switch (l.type) {
      case "cove":
        return { layer: l.layer, text: "A soft, hidden glow around the edge of the ceiling that makes the room feel calm and spacious." };
      case "led_strip":
        return {
          layer: l.layer,
          text:
            l.layer === "task"
              ? "Strip lights under the cabinets so your worktop is bright and shadow-free."
              : l.layer === "accent"
                ? "A slim strip along the front of the open shelves to light what's on display."
                : `${l.quantity} m of hidden strip light for a gentle glow.`,
        };
      case "chandelier":
        return { layer: l.layer, text: "A statement chandelier in the centre as the room's focal point." };
      case "linear_profile":
        return l.name.startsWith("Suspended")
          ? { layer: l.layer, text: `Slim linear lights hanging ${l.where.toLowerCase().startsWith("over") ? l.where.toLowerCase().replace(/,.*/, "") : "in parallel runs"}, bringing the light down to the work surface.` }
          : { layer: l.layer, text: "Slim linear light profiles running the length of the ceiling for even, glare-free light." };
      case "pendant":
        return { layer: l.layer, text: p.spaceType === "dining_room" ? `${n === 1 ? "A pendant" : `${n} pendants`} above the table for a warm, focused pool of light.` : `${n} ${plural("pendant")} for character and a softer mood.` };
      case "wall_light":
        if (l.application === "reading_light")
          return { layer: l.layer, text: p.spaceType === "bedroom" ? `${n === 1 ? "An adjustable reading light" : "Adjustable reading lights either side of the bed"}, aimed at the book so one person can read while the other sleeps.` : "An adjustable reading light beside the seat, aimed at the book." };
        if (l.application === "picture_light") return { layer: l.layer, text: `A picture light just above the ${l.where.replace(/^On the wall just above the /, "")} to light it with no glare to anyone below.` };
        if (l.application === "decorative_sconce") return { layer: l.layer, text: "Soft wall sconces beside the headboard for a warm glow at bedtime." };
        return {
          layer: l.layer,
          text:
            p.spaceType === "bathroom"
              ? "A mirror light at face height for clear, shadow-free grooming."
              : p.spaceType === "bedroom"
                ? "Wall lights either side of the bed for reading without lighting the whole room."
                : `${n === 1 ? "A wall light" : `${n} wall lights`} beside the seating for reading.`,
        };
    }
    if (l.layer === "accent" && l.where.startsWith("Ceiling, aimed at the ") && !/feature wall|wall behind|display wall/.test(l.where))
      return { layer: l.layer, text: `${n} adjustable ${plural("spotlight")} aimed at the ${l.where.replace("Ceiling, aimed at the ", "")}.` };
    if (l.layer === "accent") return { layer: l.layer, text: `${n} adjustable ${plural("spotlight")} washing the ${wall} with light to add depth and drama.` };
    if (l.layer === "ambient") return { layer: l.layer, text: `${n} ceiling ${plural(fixtureLabel(l.type).toLowerCase())} spread evenly for comfortable all-round light.` };
    return { layer: l.layer, text: `${n} × ${fixtureLabel(l.type).toLowerCase()}.` };
  });
}

export function planHeadline(design: Design, p: Project, m: DesignMetrics): string {
  const lines = fittingList(design, p);
  const pcs = lines.filter((l) => l.unit === "pcs").reduce((s, l) => s + l.quantity, 0);
  const profileRuns = design.fixtures.filter((f) => f.type === "linear_profile").length;
  const stripM = Math.round(lines.filter((l) => l.unit === "m" && l.type !== "linear_profile").reduce((s, l) => s + l.quantity, 0) * 10) / 10;
  const parts: string[] = [];
  const hanging = design.fixtures.filter((f) => f.type === "linear_profile" && f.mounting === "suspended").length;
  if (hanging) parts.push(`${hanging} hanging linear ${hanging === 1 ? "light" : "lights"}`);
  if (profileRuns - hanging) parts.push(`${profileRuns - hanging} linear light ${profileRuns - hanging === 1 ? "run" : "runs"}`);
  const allSpots = lines.filter((l) => l.unit === "pcs").every((l) => l.layer === "accent");
  if (pcs) parts.push(`${pcs} ${allSpots ? (pcs === 1 ? "spotlight" : "spotlights") : pcs === 1 ? "light" : "lights"}`);
  if (stripM) parts.push(`${stripM} m of strip lighting`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? "A lighting plan";
  void m;
  return `${list} for your ${spaceLabel(p).toLowerCase()}`;
}

/** WhatsApp message summarising the plan for Neuhom's team. */
export function whatsappMessage(design: Design, p: Project, m: DesignMetrics, unitLabel: (metres: number) => string): string {
  const lines = fittingList(design, p);
  const list = lines.map((l) => `• ${l.name} — ${l.unit === "m" ? `${l.quantity} m` : `${l.quantity} pcs`} (${l.spec.split(" · ").slice(0, 2).join(", ")})`).join("\n");
  return [
    "Hi Neuhom, I designed my lighting with the Neuhom Lighting Designer and would like help with it.",
    "",
    `Project: ${p.name || "Untitled"}${p.city ? ` (${p.city})` : ""}`,
    `Room: ${spaceLabel(p)}, ${unitLabel(m.room.length)} × ${unitLabel(m.room.width)}, ceiling ${unitLabel(m.room.ceilingHeight)}${m.quality.status === "preliminary" ? " (some sizes estimated)" : ""}`,
    `Light colour: ${colourWord(design.cct).label} (${design.cct} K)`,
    "",
    "Fittings:",
    list,
  ].join("\n");
}

export const NEUHOM_WHATSAPP = "919063616060";
