import type { SpaceType, WallFinish, FloorFinish, BrightnessPreference } from "@/lib/lighting";
import type { Design } from "@/lib/design/types";
import type { SpaceAnalysis } from "@/lib/design/analysis";
import type { StoredReading } from "@/lib/ai/roomReading";
import type { DesignBrief } from "@/lib/design/brief";

export type DesignStyle = "minimal" | "contemporary" | "luxury" | "modern" | "traditional" | "custom";
export type ProjectKind = "new_construction" | "renovation";
export type Unit = "ft" | "m";
/** Walls as they appear on the plan: top, right, bottom, left. */
export type Wall = "top" | "right" | "bottom" | "left";

/** A run of furniture: "left_to_right" runs parallel to the top wall of the plan. */
export interface FurnitureRow {
  kind: "desks" | "tables" | "shelving" | "counters" | "seating";
  runs: "left_to_right" | "top_to_bottom";
  count: number;
}
export type CeilingType = "false_ceiling" | "flat_slab" | "wood_ceiling" | "exposed_concrete";
export type NaturalLight = "low" | "medium" | "high";

/**
 * "plan" is the homeowner-friendly result page; "design" is the optional
 * detailed editor reached from it. "analysis" is kept only so projects saved
 * by earlier versions still open (it is shown as "plan").
 */
export type StepId = "start" | "project" | "photos" | "space" | "needs" | "analysis" | "plan" | "design";
/** The simple flow most people use: one screen in, the design out. */
export const QUICK_STEPS: { id: StepId; label: string }[] = [
  { id: "start", label: "Your space" },
  { id: "plan", label: "Your design" },
];

/** The detailed flow, reached from "Edit details". */
export const STEPS: { id: StepId; label: string }[] = [
  { id: "project", label: "Project" },
  { id: "photos", label: "Photos" },
  { id: "space", label: "Space" },
  { id: "needs", label: "Needs" },
  { id: "plan", label: "Your plan" },
];

export type AssetKind = "room_photo" | "floor_plan" | "reference";
export interface AssetMeta {
  id: string;
  kind: AssetKind;
  name: string;
  mime: string;
  size: number;
  addedAt: number;
}

/** Stored in metres. `unknown` means the user chose not to guess. */
export interface DimensionValue {
  value: number | null;
  unknown: boolean;
  /** picked from a size preset or typed as a guess — the result is labelled preliminary */
  approx?: boolean;
}

export type ZoneKind =
  | "sofa"
  | "tv"
  | "bed"
  | "wardrobe"
  | "dining_table"
  | "desk"
  | "stove"
  | "sink"
  | "shelves"
  | "vanity"
  | "artwork"
  | "other";

/** A piece of furniture or fixture, placed against a wall of the plan (or in the centre). */
export interface Zone {
  id: string;
  kind: ZoneKind;
  wall: Wall | "centre";
  label: string;
  source: "ai" | "user";
  /** centre of the object along its wall, 0–1, measured left to right as you face the wall from inside the room */
  along?: number;
  /** rough size class read from the photo (artwork, beds, TVs) */
  size?: "small" | "medium" | "large";
  /** user-confirmed position and size, metres (overrides the estimate) */
  widthM?: number;
  bottomM?: number;
  topM?: number;
  confirmed?: boolean;
}

export interface SpaceDetails {
  unit: Unit;
  length: DimensionValue;
  width: DimensionValue;
  ceilingHeight: DimensionValue;
  ceilingType: CeilingType;
  wallFinish: WallFinish;
  floorFinish: FloorFinish;
  windows: Wall[];
  /** wall with the bed / TV / counter / vanity / display, used to place task and accent lights */
  featureWall: Wall;
  /** the plan wall that the camera faces in the first room photo (default "top") */
  photoFacing?: Wall;
  /** kitchens: walls the counters run along (L-shape = two walls) */
  counterWalls?: Wall[];
  /** furniture and fixtures that lights should relate to */
  zones?: Zone[];
  /** a ceiling fan at the centre of the room (common in Indian homes); undefined = assume yes in living rooms, bedrooms and dining rooms */
  ceilingFan?: boolean;
  /** rows of desks, tables, shelving or counters, for lights that follow them (e.g. hanging linears over desk rows) */
  rows?: FurnitureRow[];
  /** fields last filled in from the AI reading, for "from your photo" badges */
  aiFilled?: string[];
  existingLightPoints: number | null;
  naturalLight: NaturalLight;
  furnitureNotes: string;
}

export type Ambience = "warm_cosy" | "calm_minimal" | "bright_functional" | "dramatic";
export type CctPreference = "auto" | 2700 | 3000 | 4000;
export type BudgetRange = "essential" | "balanced" | "premium";
export type Activity = "reading" | "cooking" | "working" | "grooming" | "dining" | "entertaining" | "display";

export type FixtureType =
  | "recessed_downlight"
  | "cob_spot"
  | "surface_downlight"
  | "track_spot"
  | "linear_profile"
  | "led_strip"
  | "cove"
  | "pendant"
  | "chandelier"
  | "wall_light"
  | "decorative"
  | "panel"
  /** outdoor catalogue products (floods, spikes, step lights) — outdoor design mode */
  | "outdoor_light";

export interface Requirements {
  ambience: Ambience;
  cct: CctPreference;
  brightness: BrightnessPreference;
  budget: BudgetRange;
  /** true: Neuhom chooses the fixture mix; false: use `fixtures` */
  autoFixtures: boolean;
  fixtures: FixtureType[];
  activities: Activity[];
  /** the user's own words for the feel they want */
  vibe?: string;
  vibeChips?: string[];
  /** the look: from the AI (photo + vibe) or rules; drives fitting families and mood */
  brief?: DesignBrief | null;
}

export interface DesignVersion {
  id: string;
  label: string;
  createdAt: number;
  design: Design;
}

export interface Project {
  id: string;
  name: string;
  spaceType: SpaceType;
  customSpaceName?: string;
  style: DesignStyle;
  city: string;
  kind: ProjectKind;
  createdAt: number;
  updatedAt: number;
  step: StepId;
  assets: AssetMeta[];
  space: SpaceDetails;
  requirements: Requirements;
  analysis: SpaceAnalysis | null;
  /** relit photos: one per exact design (scene key) */
  renders?: RenderRecord[];
  /** why the last AI reading failed, shown on the plan with a retry */
  aiError?: string | null;
  /** latest AI photo/floor-plan reading, if the user ran one */
  aiReading?: StoredReading | null;
  design: Design | null;
  versions: DesignVersion[];
}

export interface RenderRecord {
  id: string;
  assetId: string;
  /** the photo that was relit */
  sourceAssetId: string;
  /** scene key of the design it shows */
  key: string;
  concept: string;
  createdAt: number;
  model: string;
  /** quality check of this picture against the plan (never changes the plan) */
  check?: import("@/lib/visual/check").PictureCheck;
}

export interface ProjectSummary {
  id: string;
  name: string;
  spaceType: SpaceType;
  city: string;
  updatedAt: number;
  step: StepId;
  hasDesign: boolean;
  fixtureCount: number;
  coverAssetId?: string;
}
