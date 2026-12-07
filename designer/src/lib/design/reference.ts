import type { MountingType } from "@/lib/lighting";
import type { FixtureType } from "@/lib/project/types";
import type { Layer } from "./types";
import { CATALOGUE_FITTINGS, type CatalogueInfo } from "./catalogue";

/**
 * FITTING LIBRARY used by the engine.
 *
 * Neuhom catalogue products come first (catalogue.ts): the engine sizes plans
 * with their real outputs. Where the catalogue has no product for a job,
 * a generic item is used and labelled as sourced / custom.
 * Linear entries are per metre.
 */
export interface ReferenceFitting {
  id: string;
  type: FixtureType;
  label: string;
  lumens: number;
  watts: number;
  beamAngle: number;
  mounting: MountingType;
  linear?: boolean;
  defaultLayer: Layer;
  ipRating?: string;
  /** present for Neuhom catalogue products */
  catalogue?: CatalogueInfo;
  /** "value": the affordable option (flat panels) — only used when the client wants a budget scheme or asks for panels */
  tier?: "value";
  /** only for these spaces (e.g. 2×2 grid panels are for offices, never homes) */
  onlyFor?: string[];
  /** front-closed: suitable for bathrooms and wet areas */
  wetOk?: boolean;
  /** special-purpose optic, used only for that job (e.g. "wallwash") */
  role?: "wallwash" | "spot";
  /** generic items: why they are not a catalogue product */
  sourcing?: "custom" | "sourced";
}

const r = (f: ReferenceFitting) => f;

/** Jobs the catalogue doesn't cover yet: generic, labelled custom or sourced. */
const GENERIC: ReferenceFitting[] = [
  // recessed linear profiles: Neuhom builds custom linear runs to size
  r({ id: "lp-10", type: "linear_profile", label: "Custom linear profile 10 W/m", lumens: 1030, watts: 10, beamAngle: 110, mounting: "recessed", linear: true, defaultLayer: "ambient", sourcing: "custom" }),
  r({ id: "lp-15", type: "linear_profile", label: "Custom linear profile 15 W/m", lumens: 1500, watts: 15, beamAngle: 110, mounting: "recessed", linear: true, defaultLayer: "ambient", sourcing: "custom" }),
  r({ id: "lp-20", type: "linear_profile", label: "Custom linear profile 20 W/m", lumens: 2050, watts: 20, beamAngle: 110, mounting: "recessed", linear: true, defaultLayer: "ambient", sourcing: "custom" }),
];
const LEGACY_SUSPENDED: ReferenceFitting[] = [
  r({ id: "lps-10", type: "linear_profile", label: "Suspended linear 10 W/m (custom output)", lumens: 1050, watts: 10, beamAngle: 100, mounting: "suspended", linear: true, defaultLayer: "ambient", sourcing: "custom" }),
  r({ id: "lps-15", type: "linear_profile", label: "Suspended linear 15 W/m (custom output)", lumens: 1580, watts: 15, beamAngle: 100, mounting: "suspended", linear: true, defaultLayer: "ambient", sourcing: "custom" }),
  r({ id: "lps-20", type: "linear_profile", label: "Suspended linear 20 W/m (custom output)", lumens: 2100, watts: 20, beamAngle: 100, mounting: "suspended", linear: true, defaultLayer: "ambient", sourcing: "custom" }),
];
const GENERIC_SOURCED: ReferenceFitting[] = [
  // not in the catalogue: sourced on order
  r({ id: "pd-9", type: "pendant", label: "Pendant 9 W", lumens: 850, watts: 9, beamAngle: 90, mounting: "suspended", defaultLayer: "task", sourcing: "sourced" }),
  r({ id: "pd-15", type: "pendant", label: "Pendant 15 W", lumens: 1400, watts: 15, beamAngle: 90, mounting: "suspended", defaultLayer: "task", sourcing: "sourced" }),
  r({ id: "ch-30", type: "chandelier", label: "Chandelier 30 W", lumens: 2700, watts: 30, beamAngle: 140, mounting: "suspended", defaultLayer: "decorative", sourcing: "sourced" }),
  r({ id: "deco-6", type: "decorative", label: "Decorative 6 W", lumens: 480, watts: 6, beamAngle: 140, mounting: "surface", defaultLayer: "decorative", sourcing: "sourced" }),
  r({ id: "wl-6", type: "wall_light", label: "Wall light 6 W", lumens: 540, watts: 6, beamAngle: 60, mounting: "wall", defaultLayer: "task", sourcing: "sourced" }),
  r({ id: "wl-10", type: "wall_light", label: "Mirror / wall light 10 W", lumens: 950, watts: 10, beamAngle: 110, mounting: "wall", defaultLayer: "task", sourcing: "sourced" }),
];

/** Earlier generic items, kept only so saved plans still show their names. */
const LEGACY: ReferenceFitting[] = [
  r({ id: "dl-6", type: "recessed_downlight", label: "Downlight 6 W", lumens: 630, watts: 6, beamAngle: 60, mounting: "recessed", defaultLayer: "ambient" }),
  r({ id: "dl-9", type: "recessed_downlight", label: "Downlight 9 W", lumens: 950, watts: 9, beamAngle: 60, mounting: "recessed", defaultLayer: "ambient" }),
  r({ id: "dl-12", type: "recessed_downlight", label: "Downlight 12 W", lumens: 1260, watts: 12, beamAngle: 60, mounting: "recessed", defaultLayer: "ambient" }),
  r({ id: "dl-15", type: "recessed_downlight", label: "Downlight 15 W", lumens: 1580, watts: 15, beamAngle: 60, mounting: "recessed", defaultLayer: "ambient" }),
  r({ id: "cob-7", type: "cob_spot", label: "COB spot 7 W, 24°", lumens: 630, watts: 7, beamAngle: 24, mounting: "recessed", defaultLayer: "accent" }),
  r({ id: "cob-10", type: "cob_spot", label: "COB spot 10 W, 36°", lumens: 900, watts: 10, beamAngle: 36, mounting: "recessed", defaultLayer: "accent" }),
  r({ id: "cob-15", type: "cob_spot", label: "COB spot 15 W, 36°", lumens: 1350, watts: 15, beamAngle: 36, mounting: "recessed", defaultLayer: "accent" }),
  r({ id: "cove-5", type: "cove", label: "Cove strip 5 W/m", lumens: 500, watts: 5, beamAngle: 120, mounting: "cove", linear: true, defaultLayer: "ambient" }),
  r({ id: "cove-10", type: "cove", label: "Cove strip 10 W/m", lumens: 1000, watts: 10, beamAngle: 120, mounting: "cove", linear: true, defaultLayer: "ambient" }),
  r({ id: "strip-5", type: "led_strip", label: "LED strip 5 W/m", lumens: 500, watts: 5, beamAngle: 120, mounting: "surface", linear: true, defaultLayer: "task" }),
];

export const REFERENCE_FITTINGS: ReferenceFitting[] = [...CATALOGUE_FITTINGS, ...GENERIC, ...GENERIC_SOURCED];

export const fittingsOfType = (type: FixtureType, mounting?: MountingType) =>
  REFERENCE_FITTINGS.filter((f) => f.type === type && (mounting ? f.mounting === mounting : type !== "linear_profile" || f.mounting !== "suspended"));
export const referenceById = (id: string) => REFERENCE_FITTINGS.find((f) => f.id === id) ?? LEGACY.find((f) => f.id === id) ?? LEGACY_SUSPENDED.find((f) => f.id === id);

export const BEAM_OPTIONS = [15, 24, 36, 60, 90, 110, 120] as const;
export const CCT_OPTIONS = [2700, 3000, 4000] as const;
export const CRI_OPTIONS = [80, 90, 95] as const;

export const LINEAR_TYPES: FixtureType[] = ["led_strip", "cove", "linear_profile"];
