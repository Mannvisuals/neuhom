import type { BrightnessPreference, MountingType } from "@/lib/lighting";
import type { FixtureType } from "@/lib/project/types";
import type { Application } from "./applications";

export type Layer = "ambient" | "task" | "accent" | "decorative";
export const LAYERS: { value: Layer; label: string; prefix: string; color: string }[] = [
  { value: "ambient", label: "Ambient", prefix: "A", color: "var(--color-ambient)" },
  { value: "task", label: "Task", prefix: "T", color: "var(--color-task)" },
  { value: "accent", label: "Accent", prefix: "X", color: "var(--color-accent)" },
  { value: "decorative", label: "Decorative", prefix: "D", color: "var(--color-decorative)" },
];

export type Concept = "tailored" | "warm_cosy" | "minimal_functional" | "premium_architectural" | "bright_contemporary";
export const CONCEPTS: { value: Concept; label: string; description: string }[] = [
  { value: "tailored", label: "Tailored", description: "Built from your requirements" },
  { value: "warm_cosy", label: "Warm & cosy", description: "2700 K, soft ambient, cove and accents" },
  { value: "minimal_functional", label: "Minimal & functional", description: "Even downlights, essentials only" },
  { value: "premium_architectural", label: "Premium architectural", description: "Cove, wall washing, statement piece" },
  { value: "bright_contemporary", label: "Bright & contemporary", description: "4000 K, bright and crisp" },
];

/**
 * A fixture placed on the plan. Plan coordinates are metres from the
 * top-left room corner: x along the length (left→right), y along the width
 * (top→bottom). Linear fittings run from (x, y) to (x2, y2).
 */
/**
 * Why a fixture is in the plan. Part of the canonical plan: the editor,
 * narrative, checks, visual and report all read it from here.
 */
export interface FixtureIntent {
  /** what the light is for, in plain words, e.g. "General light for the seating area" */
  purpose: string;
  /** why it sits where it does */
  rationale: string;
  /** what it lights, e.g. "Artwork on the far wall", "Kitchen counter (left)", "Ceiling (indirect)" */
  target: string;
  /** functional zone it belongs to, e.g. "Seating", "Dining", "Kitchen" */
  zone?: string;
  /**
   * How sure the plan is about this fixture's placement:
   * high = based on measured sizes / confirmed objects; medium = estimated sizes or AI-read objects;
   * low = assumed (e.g. a fan assumed at the centre, a default wall).
   */
  confidence: "high" | "medium" | "low";
  /** the inputs and rules that shaped it */
  basis: string[];
  /** where it came from */
  origin: "engine" | "editor" | "earlier_version";
  /** moved or re-specified in the editor after the engine placed it */
  adjusted?: boolean;
  /** the design need this fixture meets (Design.needs) */
  need?: string;
}

/**
 * Where a directional fitting points. Part of the canonical plan: positions in
 * metres (x along the length, y along the width, z above the floor).
 */
export interface Aim {
  x: number;
  y: number;
  z: number;
  /** what it lights, e.g. "Framed print above the bed" */
  label: string;
  /** height of the fitting above the floor */
  mountZ: number;
  /** beam axis from straight down, degrees (0 = straight down, 90 = level) */
  tiltDeg: number;
  /** plan direction of the beam, degrees: 0 = towards the top wall, 90 = towards the right wall */
  bearingDeg: number;
  /** fitting to target, metres */
  distance: number;
  /** beam diameter where it lands, metres */
  spreadM: number;
  /** width of the target, metres */
  targetWidth?: number;
  /** does the beam cover the target? */
  coverage: "covers" | "partial" | "unknown";
  /** the target's position or size is estimated (from a photo or a typical size) — confirm on site */
  estimated: boolean;
}

/**
 * A calculated design requirement for a light whose product is chosen later
 * (sourced on order). Output and beam come from the calculation, not from an
 * invented product; the watts are an allowance for the power budget only.
 */
export interface Requirement {
  lumens: number;
  beamDeg?: number;
  /** power allowance (lumens ÷ assumed efficacy), for the energy estimate */
  wattsAllowance: number;
  basis: string;
}

/** One lighting need of the room and how the plan answers it. */
export interface DesignNeed {
  id: string;
  label: string;
  /** met: fixtures placed; not_needed: considered and left out (reason); needs_info: cannot decide without information */
  status: "met" | "not_needed" | "needs_info";
  reason: string;
  application?: Application;
  /** why this many fittings */
  quantityReason?: string;
}

/** A switching / dimming channel: one per layer per zone (knowledge base §9). */
export interface SwitchGroup {
  id: string;
  label: string;
  layer: Layer;
  zone?: string;
  dimmable: boolean;
}

/** Version of the canonical plan structure (designs saved earlier are normalised on load). */
export const PLAN_VERSION = 3;

export interface PlacedFixture {
  id: string;
  code: string;
  layer: Layer;
  type: FixtureType;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  /** per unit; per metre for linear fittings */
  lumens: number;
  /** per unit; per metre for linear fittings */
  watts: number;
  beamAngle: number;
  cct: number;
  cri: number;
  mounting: MountingType;
  /** pendants: drop below ceiling, metres */
  suspensionLength?: number;
  ipRating?: string;
  specSource: "generic_reference" | "product_datasheet" | "user_input";
  referenceId?: string;
  /** why this fixture is in the plan (filled for every fixture in plans of version ≥ 2) */
  intent?: FixtureIntent;
  /** switching / dimming group id (see Design.groups) */
  group?: string;
  /** the job this fitting is specified for (applications.ts) */
  application?: Application;
  /** directional fittings: what it points at and how */
  aim?: Aim;
  /** sourced items: calculated output and beam, product chosen later */
  requirement?: Requirement;
  /** design dimmer setting for the main scene, 0–1 (coves) */
  dim?: number;
}

export interface Design {
  id: string;
  concept: Concept;
  createdAt: number;
  brightness: BrightnessPreference;
  cct: number;
  fixtures: PlacedFixture[];
  /** plain-language reasons for the main choices */
  rationale: string[];
  edited: boolean;
  /**
   * How general light was sized: "density" = Neuhom standard (lumens per sq ft,
   * homeowner plans); "lux" = lumen method against illuminance targets.
   * Designs saved before this field existed were sized by lux.
   */
  method?: "density" | "lux";
  /** fingerprint of the project inputs the design was generated from */
  inputs?: string;
  /** the relit picture this layout was matched to (plans made before the plan became the single source of truth) */
  matchedRender?: string;
  /** structure version of this plan; missing = saved before version 2 */
  planVersion?: number;
  /** switching / dimming groups the fixtures belong to */
  groups?: SwitchGroup[];
  /** the room's lighting needs, met or not, with reasons (purpose-first design) */
  needs?: DesignNeed[];
}

export const isLinear = (f: Pick<PlacedFixture, "x2" | "y2">) => f.x2 !== undefined && f.y2 !== undefined;

export function fixtureLength(f: PlacedFixture): number {
  if (!isLinear(f)) return 0;
  return Math.hypot(f.x2! - f.x, f.y2! - f.y);
}
