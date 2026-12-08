import type { BrightnessPreference, MountingType } from "@/lib/lighting";
import type { FixtureType } from "@/lib/project/types";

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
export const PLAN_VERSION = 2;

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
}

export const isLinear = (f: Pick<PlacedFixture, "x2" | "y2">) => f.x2 !== undefined && f.y2 !== undefined;

export function fixtureLength(f: PlacedFixture): number {
  if (!isLinear(f)) return 0;
  return Math.hypot(f.x2! - f.x, f.y2! - f.y);
}
