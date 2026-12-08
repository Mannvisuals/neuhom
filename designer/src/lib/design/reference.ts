import type { MountingType } from "@/lib/lighting";
import type { FixtureType } from "@/lib/project/types";
import type { Layer } from "./types";
import { CATALOGUE_FITTINGS, OUTDOOR_CATALOGUE, type CatalogueInfo } from "./catalogue";
import type { Application, Distribution, Environment, Glare, ProductStatus } from "./applications";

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
  /** the jobs this product is suitable for (first = its main job) — see applications.ts */
  application?: Application[];
  environment?: Environment;
  distribution?: Distribution;
  glare?: Glare;
  /** directional fittings: maximum tilt of the head from straight down, degrees */
  tiltMaxDeg?: number;
  /** where tiltMaxDeg / environment are not printed in the catalogue */
  assumptionNote?: string;
  /** suitability not established: never chosen automatically; flagged if placed by hand */
  needsReview?: string;
  /**
   * A requirement, not a product: the light's job and type are fixed, but its
   * output and beam are calculated per placement and the product is chosen
   * later. lumens / watts / beamAngle on the library entry are 0.
   */
  pending?: boolean;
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
const GENERIC_SOURCED: ReferenceFitting[] = [];

/**
 * Indoor wall lights are sourced on order (none in the catalogue). They are
 * specified by job, not invented as products: output and beam are calculated
 * for each placement as design requirements, and the product is selected later.
 */
const REQUIREMENTS: ReferenceFitting[] = [
  r({ id: "req-reading", type: "wall_light", label: "Adjustable reading light (indoor)", lumens: 0, watts: 0, beamAngle: 0, mounting: "wall", defaultLayer: "task", sourcing: "sourced", pending: true,
    application: ["reading_light"], environment: "indoor", distribution: "narrow", glare: "low", tiltMaxDeg: 90 }),
  r({ id: "req-sconce", type: "wall_light", label: "Decorative wall sconce (indoor)", lumens: 0, watts: 0, beamAngle: 0, mounting: "wall", defaultLayer: "decorative", sourcing: "sourced", pending: true,
    application: ["decorative_sconce"], environment: "indoor", distribution: "diffuse", glare: "low" }),
  r({ id: "req-updown", type: "wall_light", label: "Interior up/down wall light", lumens: 0, watts: 0, beamAngle: 0, mounting: "wall", defaultLayer: "decorative", sourcing: "sourced", pending: true,
    application: ["updown_wall_interior"], environment: "indoor", distribution: "up_down", glare: "low" }),
  r({ id: "req-picture", type: "wall_light", label: "Picture light (indoor)", lumens: 0, watts: 0, beamAngle: 0, mounting: "wall", defaultLayer: "accent", sourcing: "sourced", pending: true,
    application: ["picture_light"], environment: "indoor", distribution: "asymmetric", glare: "low", tiltMaxDeg: 90 }),
  r({ id: "req-pendant", type: "pendant", label: "Pendant over the table", lumens: 0, watts: 0, beamAngle: 0, mounting: "suspended", defaultLayer: "task", sourcing: "sourced", pending: true,
    application: ["task_pendant"], environment: "indoor", distribution: "medium", glare: "medium" }),
  r({ id: "req-chandelier", type: "chandelier", label: "Chandelier", lumens: 0, watts: 0, beamAngle: 0, mounting: "suspended", defaultLayer: "decorative", sourcing: "sourced", pending: true,
    application: ["chandelier"], environment: "indoor", distribution: "diffuse", glare: "medium" }),
  r({ id: "req-deco-pendant", type: "pendant", label: "Decorative pendant", lumens: 0, watts: 0, beamAngle: 0, mounting: "suspended", defaultLayer: "decorative", sourcing: "sourced", pending: true,
    application: ["decorative_pendant"], environment: "indoor", distribution: "diffuse", glare: "medium" }),
  r({ id: "req-mirror", type: "wall_light", label: "Mirror light (indoor)", lumens: 0, watts: 0, beamAngle: 0, mounting: "wall", defaultLayer: "task", sourcing: "sourced", pending: true,
    application: ["mirror_light"], environment: "indoor", distribution: "diffuse", glare: "low" }),
];

/** Earlier generic items, kept only so saved plans still show their names. */
const LEGACY: ReferenceFitting[] = [
  // generic sourced items with invented outputs (earlier plans); replaced by requirements below
  r({ id: "pd-9", type: "pendant", label: "Pendant 9 W", lumens: 850, watts: 9, beamAngle: 90, mounting: "suspended", defaultLayer: "task", sourcing: "sourced" }),
  r({ id: "pd-15", type: "pendant", label: "Pendant 15 W", lumens: 1400, watts: 15, beamAngle: 90, mounting: "suspended", defaultLayer: "task", sourcing: "sourced" }),
  r({ id: "ch-30", type: "chandelier", label: "Chandelier 30 W", lumens: 2700, watts: 30, beamAngle: 140, mounting: "suspended", defaultLayer: "decorative", sourcing: "sourced" }),
  r({ id: "deco-6", type: "decorative", label: "Decorative 6 W", lumens: 480, watts: 6, beamAngle: 140, mounting: "surface", defaultLayer: "decorative", sourcing: "sourced" }),
  r({ id: "wl-6", type: "wall_light", label: "Wall light 6 W", lumens: 540, watts: 6, beamAngle: 60, mounting: "wall", defaultLayer: "task", sourcing: "sourced", needsReview: "Generic wall light from an earlier plan: its job (reading, decorative, up/down) is not specified" }),
  r({ id: "wl-10", type: "wall_light", label: "Mirror / wall light 10 W", lumens: 950, watts: 10, beamAngle: 110, mounting: "wall", defaultLayer: "task", sourcing: "sourced", application: ["mirror_light"], environment: "indoor" }),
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

type Class = Pick<ReferenceFitting, "application" | "environment" | "distribution" | "glare" | "tiltMaxDeg" | "assumptionNote" | "needsReview">;
const TILT_NOTE = "Tilt range not printed in the catalogue: 30° assumed for recessed adjustable heads";
/**
 * Application classification of the indoor library, by product family.
 * Order matters: the first matching rule wins. Anything unmatched is flagged
 * for review and never chosen automatically.
 */
const CLASSES: [RegExp, Class][] = [
  [/^ce-(hcl|sun)-/, { application: ["general_downlight", "task_downlight"], environment: "indoor", distribution: "medium", glare: "low" }],
  [/^ce-(pnf|dpb)-/, { application: ["general_downlight", "task_downlight"], environment: "indoor", distribution: "medium", glare: "low" }],
  [/^ce-ssl-/, { application: ["general_downlight"], environment: "indoor", distribution: "wide", glare: "low" }],
  [/^ce-slp-\d+r$/, { application: ["general_downlight"], environment: "indoor", distribution: "wide", glare: "medium" }],
  [/^ce-cs-/, { application: ["general_downlight", "task_downlight"], environment: "indoor", distribution: "medium", glare: "medium" }],
  [/^ce-sulp-/, { application: ["general_downlight"], environment: "indoor", distribution: "wide", glare: "medium" }],
  [/^ce-mc-/, { application: ["accent_spot"], environment: "indoor", distribution: "medium", glare: "medium", tiltMaxDeg: 90 }],
  [/^ce-(slp-\d+|cbp-\d+)$/, { application: ["general_panel"], environment: "indoor", distribution: "wide", glare: "medium" }],
  [/^ce-axs-/, { application: ["accent_spot"], environment: "indoor", distribution: "narrow", glare: "low", tiltMaxDeg: 30, assumptionNote: TILT_NOTE }],
  [/^ce-axw-/, { application: ["wall_wash"], environment: "indoor", distribution: "asymmetric", glare: "low" }],
  [/^ce-(axt|rtl)-/, { application: ["track_accent"], environment: "indoor", distribution: "medium", glare: "medium", tiltMaxDeg: 90 }],
  [/^ce-(cob-strip-12|2835-24v-15|2835-12v-8)$/, { application: ["cove_indirect"], environment: "indoor", distribution: "indirect", glare: "low" }],
  [/^ce-(cob-strip-12t|2835-24v-24)$/, { application: ["task_strip", "display_strip"], environment: "indoor", distribution: "linear", glare: "low" }],
  // IP65 strip: indoor wet areas and outdoors
  [/^ce-2835-24v-ip65$/, { application: ["task_strip", "display_strip", "exterior_strip"], environment: "both", distribution: "linear", glare: "low" }],
  [/^ce-lin5070$/, { application: ["general_linear"], environment: "indoor", distribution: "wide", glare: "low" }],
  [/^lps?-/, { application: ["general_linear"], environment: "indoor", distribution: "wide", glare: "low" }],
  [/^pd-/, { application: ["task_pendant", "decorative_pendant"], environment: "indoor", distribution: "medium", glare: "medium" }],
  [/^ch-/, { application: ["chandelier"], environment: "indoor", distribution: "diffuse", glare: "medium" }],
  [/^deco-/, { application: ["decorative"], environment: "indoor", distribution: "diffuse", glare: "low" }],
];
const classify = (f: ReferenceFitting): ReferenceFitting => {
  if (f.application) return f;
  const hit = CLASSES.find(([re]) => re.test(f.id))?.[1];
  return hit ? { ...f, ...hit } : { ...f, needsReview: f.needsReview ?? "Application not classified" };
};

export const REFERENCE_FITTINGS: ReferenceFitting[] = [...CATALOGUE_FITTINGS, ...GENERIC, ...GENERIC_SOURCED, ...REQUIREMENTS].map(classify);
/** Outdoor catalogue products: classified now, used only by the (later) outdoor design mode. */
export const OUTDOOR_FITTINGS: ReferenceFitting[] = OUTDOOR_CATALOGUE.map(classify);
const LEGACY_ALL = [...LEGACY, ...LEGACY_SUSPENDED].map(classify);

/** Fit for automatic use indoors: an indoor (or indoor-and-outdoor) product whose suitability is established. */
export const autoIndoor = (f: ReferenceFitting) => (f.environment === "indoor" || f.environment === "both") && !f.needsReview;

/** Indoor products of a type that the engine may choose automatically. */
export const fittingsOfType = (type: FixtureType, mounting?: MountingType) =>
  REFERENCE_FITTINGS.filter((f) => autoIndoor(f) && f.type === type && (mounting ? f.mounting === mounting : type !== "linear_profile" || f.mounting !== "suspended"));

/**
 * Purpose-first product matching: products whose application matches the job.
 * Outdoor-only products are excluded unless the job itself is outdoor; products
 * flagged for review are never returned.
 */
export function fittingsFor(application: Application, opts: { outdoor?: boolean; space?: string } = {}): ReferenceFitting[] {
  const pool = opts.outdoor ? [...OUTDOOR_FITTINGS, ...REFERENCE_FITTINGS.filter((f) => f.environment === "both")] : REFERENCE_FITTINGS.filter(autoIndoor);
  return pool.filter((f) => !f.needsReview && f.application?.includes(application) && (!f.onlyFor || !opts.space || f.onlyFor.includes(opts.space)));
}

export const referenceById = (id: string) =>
  REFERENCE_FITTINGS.find((f) => f.id === id) ?? OUTDOOR_FITTINGS.find((f) => f.id === id) ?? LEGACY_ALL.find((f) => f.id === id);

/** How the fitting is supplied. */
export function productStatus(ref: ReferenceFitting | undefined): ProductStatus {
  if (ref?.catalogue) return "catalogue";
  return ref?.sourcing === "custom" ? "custom" : "sourced";
}

export const BEAM_OPTIONS = [15, 24, 36, 60, 90, 110, 120] as const;
export const CCT_OPTIONS = [2700, 3000, 4000] as const;
export const CRI_OPTIONS = [80, 90, 95] as const;

export const LINEAR_TYPES: FixtureType[] = ["led_strip", "cove", "linear_profile"];
