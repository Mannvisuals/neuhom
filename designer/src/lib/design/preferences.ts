import { DEFAULT_CONFIG, type BrightnessPreference, type SpaceType } from "@/lib/lighting";
import type { Activity, FixtureType, Project } from "@/lib/project/types";
import { canCove, canRecess } from "./room";
import type { Concept } from "./types";

export type TaskKind = "counter_strip" | "bedside" | "reading_wall" | "table_pendant" | "mirror";

export interface ResolvedPreferences {
  concept: Concept;
  cct: number;
  cri: number;
  brightness: BrightnessPreference;
  ambientType: FixtureType;
  /** affordable scheme (or panels asked for): flat panels may be used */
  allowValue: boolean;
  /** linear runs hung on cables rather than set into the ceiling */
  ambientSuspended?: boolean;
  cove: boolean;
  accent: boolean;
  accentType: FixtureType;
  decorative: boolean;
  decorativeType: FixtureType;
  taskKinds: TaskKind[];
  /** what accent light should point at (a zone kind or the main wall) */
  accentTarget: string;
  /** add a strip along the front of open shelves */
  shelfStrip: boolean;
  /** headline of the look when a brief is in use */
  lookName?: string;
  /** human labels for task purposes */
  task: string[];
  types: FixtureType[];
}

const COVE_SPACES: SpaceType[] = ["living_room", "bedroom", "dining_room", "hospitality", "custom"];
const ACCENT_SPACES: SpaceType[] = ["living_room", "bedroom", "dining_room", "hospitality", "retail", "custom"];
const DECORATIVE_SPACES: SpaceType[] = ["living_room", "dining_room", "hospitality"];

const AMBIENCE_CCT = { warm_cosy: 2700, calm_minimal: 3000, bright_functional: 4000, dramatic: 3000 } as const;

function clampCct(k: number, space: SpaceType): number {
  const { min, max } = DEFAULT_CONFIG.standards[space].cct;
  return Math.min(max, Math.max(min, k));
}

function taskKindsFor(space: SpaceType, activities: Activity[]): TaskKind[] {
  const k: TaskKind[] = [];
  if (space === "kitchen" || activities.includes("cooking")) k.push("counter_strip");
  if (space === "bedroom" && activities.includes("reading")) k.push("bedside");
  if ((space === "living_room" || space === "hospitality") && activities.includes("reading")) k.push("reading_wall");
  if (space === "dining_room" || (activities.includes("dining") && space !== "kitchen")) k.push("table_pendant");
  if (space === "bathroom" || activities.includes("grooming")) k.push("mirror");
  return [...new Set(k)];
}

const TASK_LABEL: Record<TaskKind, string> = {
  counter_strip: "kitchen counters",
  bedside: "bedside reading",
  reading_wall: "a reading corner",
  table_pendant: "the dining table",
  mirror: "the mirror",
};

export function resolvePreferences(p: Project, concept: Concept): ResolvedPreferences {
  const req = p.requirements;
  const space = p.spaceType;
  const recess = canRecess(p.space.ceilingType);
  const cove = canCove(p.space.ceilingType);
  const selected = new Set(req.fixtures);
  const manual = !req.autoFixtures && selected.size > 0;

  // ── ambient fitting ──
  let ambientType: FixtureType = space === "office" ? "panel" : "recessed_downlight";
  if (manual) {
    const pick = (["panel", "recessed_downlight", "surface_downlight", "cob_spot", "track_spot"] as FixtureType[]).find((t) => selected.has(t));
    if (pick) ambientType = pick === "cob_spot" || pick === "track_spot" ? "recessed_downlight" : pick;
  }
  if (!recess && (ambientType === "recessed_downlight" || ambientType === "panel")) ambientType = "surface_downlight";

  // ── tailored defaults ──
  let cct: number = req.cct === "auto" ? AMBIENCE_CCT[req.ambience] : req.cct;
  if (req.cct === "auto" && space === "bedroom" && cct > 3000) cct = 3000;
  let brightness = req.brightness;
  let wantCove = manual
    ? selected.has("cove") || selected.has("led_strip")
    : req.budget !== "essential" && COVE_SPACES.includes(space) && req.ambience !== "bright_functional";
  let wantAccent = manual
    ? selected.has("cob_spot") || selected.has("track_spot")
    : ACCENT_SPACES.includes(space) &&
      (req.ambience === "warm_cosy" || req.ambience === "dramatic" || req.activities.includes("display") || req.budget === "premium");
  let wantDecorative = manual
    ? selected.has("chandelier") || selected.has("decorative") || (selected.has("pendant") && space !== "dining_room")
    : req.budget === "premium" && DECORATIVE_SPACES.includes(space) && space !== "dining_room";
  let cri = req.budget === "premium" ? 95 : DEFAULT_CONFIG.standards[space].minCri;

  // ── concept overrides ──
  switch (concept) {
    case "warm_cosy":
      cct = 2700;
      brightness = "soft";
      wantCove = COVE_SPACES.includes(space);
      wantAccent = ACCENT_SPACES.includes(space);
      wantDecorative = req.budget !== "essential" && DECORATIVE_SPACES.includes(space) && space !== "dining_room";
      break;
    case "minimal_functional":
      cct = space === "kitchen" || space === "office" ? 4000 : 3000;
      brightness = "balanced";
      wantCove = false;
      wantAccent = false;
      wantDecorative = false;
      break;
    case "premium_architectural":
      cct = 3000;
      brightness = "balanced";
      wantCove = COVE_SPACES.includes(space);
      wantAccent = ACCENT_SPACES.includes(space);
      wantDecorative = DECORATIVE_SPACES.includes(space) && space !== "dining_room";
      cri = 95;
      break;
    case "bright_contemporary":
      cct = 4000;
      brightness = "bright";
      wantCove = false;
      wantAccent = false;
      wantDecorative = false;
      break;
  }

  let taskKinds = taskKindsFor(space, req.activities);
  let accentType: FixtureType = recess ? "cob_spot" : "track_spot";
  let decorativeType: FixtureType = manual && selected.has("pendant") && !selected.has("chandelier") ? "pendant" : "chandelier";
  let accentTarget = "main_wall";
  let shelfStrip = req.activities.includes("display");
  let lookName: string | undefined;

  // ── the look from a design brief ("Made for you") ──
  const b = req.brief;
  if (concept === "tailored" && b) {
    lookName = b.headline;
    cct = Number(b.cct);
    brightness = b.brightness;
    ambientType =
      b.ambient === "linear_profiles" || b.ambient === "suspended_linears"
        ? "linear_profile"
        : b.ambient === "panels"
          ? recess
            ? "panel"
            : "surface_downlight"
          : b.ambient === "surface_downlights" || !recess
            ? "surface_downlight"
            : "recessed_downlight";
    wantCove = b.cove === "yes";
    // Kitchens and bathrooms: downlights + task light. A cove or linear profiles only when
    // the client asks for them by name (the AI sometimes picks them for a "modern" look).
    const asked = (h: string) => !!b.honoured?.includes(h);
    if ((space === "kitchen" || space === "bathroom") && !asked("Cove lighting")) wantCove = false;
    if ((space === "kitchen" || space === "bathroom") && ambientType === "linear_profile" && !asked("Linear profiles") && !asked("Hanging linear lights"))
      ambientType = recess ? "recessed_downlight" : "surface_downlight";
    wantAccent = b.accent !== "none";
    if (b.accent === "track" || !recess) accentType = "track_spot";
    else if (b.accent === "spots") accentType = "cob_spot";
    accentTarget = b.accentTarget;
    wantDecorative = b.decorative !== "none";
    if (b.decorative !== "none") decorativeType = b.decorative;
    const extra: Record<string, TaskKind> = { under_cabinet: "counter_strip", bedside: "bedside", mirror: "mirror", reading: "reading_wall" };
    taskKinds = [...new Set([...taskKinds, ...b.extras.filter((e) => e in extra).map((e) => extra[e]!)])];
    shelfStrip = shelfStrip || b.extras.includes("shelf_strip");
  }
  // Panels are the affordable option: only for a budget scheme or when the client asks for them.
  const allowValue = req.budget === "essential" || (concept !== "premium_architectural" && (req.brief?.budget === "affordable" || !!req.brief?.honoured?.includes("Panel lights")));
  // offices: hanging Linear 50×70 by default (Neuhom); panels only for affordable schemes
  let officeLinear = false;
  if (ambientType === "panel" && !allowValue && space === "office" && !(concept === "tailored" && b)) {
    ambientType = "linear_profile";
    officeLinear = true;
  }
  if (ambientType === "panel" && !allowValue) ambientType = recess ? "recessed_downlight" : "surface_downlight";
  const types = new Set<FixtureType>([ambientType]);
  if (wantCove && cove) types.add("cove");
  if (wantAccent) types.add(accentType);
  if (wantDecorative) types.add(decorativeType);
  for (const t of taskKinds) types.add(t === "counter_strip" ? "led_strip" : t === "table_pendant" ? "pendant" : "wall_light");

  return {
    concept,
    // the client's own choice of light colour wins over the room's usual range
    cct: concept === "tailored" && req.brief?.honoured?.some((h) => h.startsWith("Light colour")) ? cct : clampCct(cct, space),
    cri,
    brightness,
    ambientType,
    ambientSuspended: (concept === "tailored" && req.brief?.ambient === "suspended_linears") || officeLinear,
    allowValue,
    cove: wantCove && cove,
    accent: wantAccent,
    accentType,
    decorative: wantDecorative,
    decorativeType,
    taskKinds,
    accentTarget,
    shelfStrip,
    lookName,
    task: taskKinds.map((k) => TASK_LABEL[k]),
    types: [...types],
  };
}
