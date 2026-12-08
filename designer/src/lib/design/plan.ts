/**
 * THE CANONICAL LIGHTING PLAN.
 *
 * The Design record (types.ts) is the single source of truth: the editor
 * edits it, and the narrative, fitting list / BOQ, design checks, picture
 * prompt and report all read it. Nothing generated from a picture or free
 * AI text changes it.
 *
 * This module keeps every plan in the current structure:
 *   - every fixture has an intent (purpose, rationale, target, zone, confidence)
 *   - every fixture belongs to a switching / dimming group
 *   - every fixture records the job it is specified for (application)
 *   - directional fittings keep their target; moving one in the editor re-aims it
 *   - plans saved by earlier versions are upgraded on load, without changing
 *     any fixture's position or specification
 */
import { z } from "zod";
import { aimFrom } from "./aim";
import { referenceById } from "./reference";
import { PLAN_VERSION, type Design, type FixtureIntent, type Layer, type PlacedFixture, type SwitchGroup } from "./types";

const PURPOSE: Record<Layer, string> = {
  ambient: "General light",
  task: "Task light",
  accent: "Accent light",
  decorative: "Decorative light",
};

function defaultTarget(f: PlacedFixture): string {
  if (f.type === "cove") return "Ceiling (indirect)";
  if (f.layer === "ambient") return "Floor and work surfaces";
  if (f.layer === "task") return "Work surface";
  if (f.layer === "accent") return "Feature / object";
  return "Room";
}

/** Intent for a fixture saved before intents were recorded. Nothing about the fixture changes. */
export function earlierVersionIntent(f: PlacedFixture): FixtureIntent {
  return {
    purpose: f.type === "cove" ? "Soft, indirect glow from the ceiling edge" : PURPOSE[f.layer],
    rationale: "From an earlier version of the plan — the reason for this exact position wasn't recorded.",
    target: defaultTarget(f),
    confidence: "medium",
    basis: [],
    origin: "earlier_version",
  };
}

/** Intent for a fixture added in the editor. */
export function editorIntent(f: PlacedFixture): FixtureIntent {
  return {
    purpose: f.type === "cove" ? "Soft, indirect glow from the ceiling edge" : PURPOSE[f.layer],
    rationale: "Added in the editor.",
    target: defaultTarget(f),
    confidence: "high",
    basis: ["Placed by you"],
    origin: "editor",
  };
}

const GROUP_LABEL: Record<string, string> = { ambient: "General light", cove: "Cove", task: "Task", accent: "Accent", decorative: "Decorative" };

/** Switching group key for a fixture: one channel per layer (task per zone), cove on its own. */
export function groupKey(f: PlacedFixture): string {
  if (f.type === "cove") return "cove";
  if (f.layer === "task") return `task:${(f.intent?.zone ?? "room").toLowerCase().replace(/\s+/g, "-")}`;
  return f.layer;
}

/** Assign every fixture to a switching / dimming group (knowledge base §9: one circuit per layer per zone). */
export function withGroups(d: Design): Design {
  const groups = new Map<string, SwitchGroup>();
  const fixtures = d.fixtures.map((f) => {
    const key = groupKey(f);
    if (!groups.has(key)) {
      const layer: Layer = f.type === "cove" ? "ambient" : f.layer;
      const zone = f.layer === "task" ? f.intent?.zone : undefined;
      groups.set(key, {
        id: key,
        label: key.startsWith("task:") ? `Task — ${zone ?? "room"}` : GROUP_LABEL[key] ?? key,
        layer,
        zone,
        dimmable: f.layer !== "task" || f.type === "wall_light",
      });
    }
    return f.group === key ? f : { ...f, group: key };
  });
  return { ...d, fixtures, groups: [...groups.values()] };
}

/** Loose structural check of a stored plan: enough to drop a corrupt fixture rather than crash. */
const storedFixtureSchema = z.object({
  id: z.string(),
  code: z.string(),
  layer: z.enum(["ambient", "task", "accent", "decorative"]),
  type: z.string(),
  x: z.number().finite(),
  y: z.number().finite(),
  lumens: z.number().finite(),
  watts: z.number().finite(),
  beamAngle: z.number().finite(),
  cct: z.number().finite(),
  cri: z.number().finite(),
});

/**
 * Bring any plan (generated, edited, loaded from storage, restored from a version)
 * to the current structure. Idempotent; never moves or re-specifies a fixture.
 */
export function normaliseDesign(d: Design): Design {
  const fixtures = d.fixtures
    .filter((f) => storedFixtureSchema.safeParse(f).success)
    .map((f) => (f.intent ? f : { ...f, intent: d.planVersion ? editorIntent(f) : earlierVersionIntent(f) }))
    // plans before version 3: the application comes from the product's classification (a generic
    // "wall light" from an earlier plan has none — the design checks flag it for review)
    .map((f) => (f.application || !f.referenceId ? f : { ...f, application: referenceById(f.referenceId)?.application?.[0] }))
    .map((f) => (f.application === undefined ? (({ application: _a, ...rest }) => rest)(f) : f));
  return withGroups({ ...d, fixtures, planVersion: PLAN_VERSION });
}

/** Re-aim a directional fitting at its stored target after it was moved or its beam changed. */
function reaim(f: PlacedFixture): PlacedFixture {
  if (!f.aim) return f;
  const aim = aimFrom({ x: f.x, y: f.y, z: f.aim.mountZ }, { x: f.aim.x, y: f.aim.y, z: f.aim.z }, f.beamAngle, { label: f.aim.label, targetWidth: f.aim.targetWidth, estimated: f.aim.estimated });
  return { ...f, aim: f.type === "wall_light" && f.aim.coverage === "covers" && f.beamAngle === 0 ? { ...aim, coverage: "covers" } : aim };
}

/**
 * After an edit in the editor: new fixtures get an editor intent, moved or
 * re-specified engine fixtures are marked as adjusted, and groups are refreshed.
 */
export function afterEdit(before: PlacedFixture[], after: PlacedFixture[], d: Design): Design {
  const prev = new Map(before.map((f) => [f.id, f]));
  const fixtures = after.map((f) => {
    const old = prev.get(f.id);
    if (!old) {
      const application = f.application ?? (f.referenceId ? referenceById(f.referenceId)?.application?.[0] : undefined);
      return { ...f, ...(application ? { application } : {}), intent: f.intent && f.intent.origin !== "engine" ? f.intent : editorIntent(f) };
    }
    if (!f.intent) return { ...f, intent: editorIntent(f) };
    // a different product: its application comes with it
    if (old.referenceId !== f.referenceId) {
      const application = f.referenceId ? referenceById(f.referenceId)?.application?.[0] : undefined;
      f = { ...f, application };
      if (!application) delete f.application;
    }
    const moved = old.x !== f.x || old.y !== f.y || old.beamAngle !== f.beamAngle;
    if (moved) f = reaim(f);
    const changed =
      old.x !== f.x || old.y !== f.y || old.x2 !== f.x2 || old.y2 !== f.y2 || old.lumens !== f.lumens || old.watts !== f.watts || old.beamAngle !== f.beamAngle || old.type !== f.type;
    const intent = f.intent!;
    return changed && !intent.adjusted && intent.origin === "engine" ? { ...f, intent: { ...intent, adjusted: true } } : f;
  });
  return withGroups({ ...d, fixtures, planVersion: PLAN_VERSION });
}

/** True when every fixture carries an intent and a group (used by tests and checks). */
export function isCanonical(d: Design): boolean {
  return d.planVersion === PLAN_VERSION && d.fixtures.every((f) => !!f.intent && !!f.group) && !!d.groups;
}

/**
 * Does an AI suggestion (free text from the photo reading) appear in the plan?
 * The page shows each suggestion with this status, so the narrative never
 * promises a light the fitting list doesn't contain.
 */
export type SuggestionStatus = { status: "in_plan"; codes: string[] } | { status: "advice" } | { status: "not_in_plan" };

const SUGGESTION_RULES: { words: RegExp; match: (f: PlacedFixture) => boolean }[] = [
  { words: /\b(reading|floor lamp|table lamp|bedside|lamp)\b/i, match: (f) => f.layer === "task" && /read|bedside/i.test(`${f.intent?.purpose} ${f.intent?.target}`) },
  { words: /\bcove|indirect|ceiling glow\b/i, match: (f) => f.type === "cove" },
  { words: /\b(under[- ]?cabinet|counter|worktop)\b/i, match: (f) => f.type === "led_strip" && f.layer === "task" },
  { words: /\b(shelf|shelves|display|niche|cabinet)\b/i, match: (f) => f.type === "led_strip" && f.layer === "accent" },
  { words: /\b(art|artwork|painting|frame|picture|deity|mandir)\b/i, match: (f) => f.layer === "accent" },
  { words: /\b(wall wash|feature wall|tv wall|texture|graz)/i, match: (f) => f.layer === "accent" },
  { words: /\bchandelier\b/i, match: (f) => f.type === "chandelier" },
  { words: /\b(pendant|dining|table)\b/i, match: (f) => f.type === "pendant" },
  { words: /\b(mirror|vanity)\b/i, match: (f) => f.layer === "task" && /mirror|face/i.test(`${f.intent?.purpose} ${f.intent?.target}`) },
  { words: /\b(linear|profile)\b/i, match: (f) => f.type === "linear_profile" },
  { words: /\b(track)\b/i, match: (f) => f.type === "track_spot" },
  { words: /\b(downlight|general light|ambient)\b/i, match: (f) => f.layer === "ambient" && f.type !== "cove" },
];
const ADVICE = /\b(dimm|dimmer|sensor|switch|scene|daylight|blind|curtain|smart|timer|warm white|cool white|colour|color|cct|cri)/i;

export function suggestionInPlan(text: string, layer: Layer, design: Design): SuggestionStatus {
  for (const rule of SUGGESTION_RULES) {
    if (!rule.words.test(text)) continue;
    const codes = design.fixtures.filter(rule.match).map((f) => f.code);
    return codes.length ? { status: "in_plan", codes } : { status: "not_in_plan" };
  }
  if (ADVICE.test(text)) return { status: "advice" };
  const codes = design.fixtures.filter((f) => f.layer === layer).map((f) => f.code);
  return codes.length ? { status: "in_plan", codes } : { status: "not_in_plan" };
}
