/**
 * Purpose-first regression scenarios: every light has a job, a directional
 * light has a target and an aim, nothing outdoor goes indoors, and the
 * picture prompt describes what the plan actually contains.
 */
import { describe, expect, it } from "vitest";
import { defaultRequirements, defaultSpace } from "@/lib/project/options";
import type { Project, Zone } from "@/lib/project/types";
import { buildScene, promptFromScene } from "@/lib/visual/scene";
import { isDirectional } from "../applications";
import { askKept, briefSchema, ruleBrief, type DesignBrief } from "../brief";
import { checkPlan } from "../checklist";
import { evaluateDesign } from "../evaluate";
import { generateDesign } from "../generate";
import { afterEdit, normaliseDesign } from "../plan";
import { OUTDOOR_FITTINGS, REFERENCE_FITTINGS, fittingsFor, referenceById } from "../reference";
import { headZones, inHeadZone, resolveTargets } from "../targets";
import { resolveProjectRoom } from "../room";
import type { Design, PlacedFixture } from "../types";

const ft = (v: number) => ({ value: v / 3.28084, unknown: false });
const zone = (kind: Zone["kind"], wall: Zone["wall"], label: string, extra: Partial<Zone> = {}): Zone => ({ id: `${kind}-${wall}`, kind, wall, label, source: "ai", ...extra });

function project(spaceType: Project["spaceType"], zones: Zone[], o: { activities?: Project["requirements"]["activities"]; L?: number; W?: number; brief?: DesignBrief; ceiling?: "false_ceiling" | "flat_slab" } = {}): Project {
  const req = defaultRequirements(spaceType);
  return {
    id: "p", name: "", spaceType, style: "modern", city: "", kind: "renovation", createdAt: 0, updatedAt: 0, step: "plan", assets: [], analysis: null, design: null, versions: [],
    space: { ...defaultSpace(), ceilingType: o.ceiling ?? "false_ceiling", length: ft(o.L ?? 11), width: ft(o.W ?? 14), ceilingHeight: ft(10), featureWall: "top", zones },
    requirements: { ...req, activities: o.activities ?? req.activities, ...(o.brief ? { brief: o.brief } : {}) },
  };
}

const brief = (over: Record<string, unknown>): DesignBrief => ({
  source: "ai",
  ...briefSchema.parse({
    headline: "Calm bedroom", concept: "tailored", cct: "2700", brightness: "soft", ambient: "downlights", accent: "none", accentTarget: "main_wall",
    cove: "yes", decorative: "none", extras: [], budget: "standard", ceiling: "false_ceiling", rationale: ["Warm and calm"], ...over,
  }),
});

const run = (p: Project, concept?: Parameters<typeof generateDesign>[1]) => {
  const d = generateDesign(p, concept);
  return { d, checks: checkPlan(p, d, evaluateDesign(p, d)) };
};
const directional = (f: PlacedFixture) => (f.application && isDirectional(f.application)) || f.type === "cob_spot" || f.type === "track_spot";
const BED = zone("bed", "top", "Double bed");
const ART = zone("artwork", "top", "Framed print above the bed");

/** rules that hold for every generated plan */
function invariants(p: Project, d: Design, checks: ReturnType<typeof checkPlan>) {
  const room = resolveProjectRoom(p);
  const heads = headZones(resolveTargets(p, room), room);
  for (const f of d.fixtures) {
    // purpose first: every fitting the engine places is tied to a recorded need
    expect(f.intent?.need, `${f.code} has no need`).toBeTruthy();
    expect(d.needs?.some((n) => n.id === f.intent!.need && n.status !== "not_needed"), `${f.code} need ${f.intent?.need}`).toBe(true);
    // no target → no spot
    if (directional(f)) expect(f.aim, `${f.code} (${f.application}) is directional but has no aim`).toBeTruthy();
    // indoor plans never use outdoor-only products
    const ref = referenceById(f.referenceId ?? "");
    expect(ref?.environment, `${f.code} uses an outdoor product`).not.toBe("outdoor");
    // nothing that throws light down sits over a pillow or a sofa head
    if (f.mounting !== "wall" && f.type !== "cove" && (f.layer !== "ambient" || directional(f))) expect(inHeadZone(f, heads), `${f.code} over a head`).toBeFalsy();
  }
  for (const id of ["environment", "application", "targets", "glare", "reasons"]) {
    const c = checks.find((x) => x.id === id);
    if (c) expect(c.status, `${id}: ${c.note}`).not.toBe("fail");
  }
}

describe("bedroom scenarios", () => {
  it("without artwork: no spotlights, accent recorded as not needed", () => {
    const p = project("bedroom", [BED]);
    for (const concept of ["warm_cosy", "premium_architectural", "tailored"] as const) {
      const { d, checks } = run(p, concept);
      invariants(p, d, checks);
      expect(d.fixtures.filter(directional).filter((f) => f.application !== "reading_light"), concept).toEqual([]);
      expect(d.fixtures.some((f) => f.application === "updown_wall_interior" || f.referenceId === "wl-6")).toBe(false);
    }
  });

  it("with artwork above the bed: a picture light, nothing directional over the pillows", () => {
    const p = project("bedroom", [BED, ART], { activities: ["reading"] });
    const { d, checks } = run(p, "warm_cosy");
    invariants(p, d, checks);
    const art = d.fixtures.filter((f) => f.intent?.need?.startsWith("art"));
    expect(art.length).toBeGreaterThan(0);
    for (const f of art) {
      expect(["picture_light", "accent_spot", "track_accent"]).toContain(f.application);
      expect(f.aim!.label).toMatch(/print/i);
      if (f.application !== "picture_light") expect(f.aim!.tiltDeg).toBeLessThanOrEqual(30);
    }
    // the position was estimated from the photo, so the plan says so instead of inventing precision
    expect(d.needs!.find((n) => n.id.startsWith("art"))!.status).toBe("needs_info");
    expect(art.every((f) => f.aim!.estimated)).toBe(true);
    expect(checks.find((c) => c.id === "aiming")!.status).toBe("info");
  });

  it("with artwork whose position is confirmed: the need is met, not estimated", () => {
    const p = project("bedroom", [BED, { ...ART, along: 0.5, widthM: 1.0, bottomM: 1.2, topM: 1.8, confirmed: true }]);
    const { d } = run(p, "warm_cosy");
    const n = d.needs!.find((x) => x.id.startsWith("art"));
    expect(n?.status).toBe("met");
  });

  it("with reading: adjustable reading lights with a calculated requirement, aimed at the book", () => {
    const p = project("bedroom", [BED], { activities: ["reading"] });
    const { d, checks } = run(p, "warm_cosy");
    invariants(p, d, checks);
    const rl = d.fixtures.filter((f) => f.application === "reading_light");
    expect(rl).toHaveLength(2);
    for (const f of rl) {
      expect(f.referenceId).toBe("req-reading");
      expect(f.requirement!.lumens).toBeGreaterThan(0);
      expect(f.requirement!.basis).toBeTruthy();
      expect(f.aim!.label).toMatch(/book|pillow/i);
      expect(f.aim!.mountZ).toBeGreaterThanOrEqual(1.0);
      expect(f.aim!.mountZ).toBeLessThanOrEqual(1.7);
    }
    // no invented product data in the library: the requirement item has no lumens of its own
    expect(referenceById("req-reading")!.lumens).toBe(0);
    expect(referenceById("req-reading")!.pending).toBe(true);
    expect(checks.find((c) => c.id === "glare")!.status).not.toBe("fail");
  });

  it("a single bed gets one reading light, on the open side", () => {
    const p = project("bedroom", [zone("bed", "top", "Single bed", { size: "small" })], { activities: ["reading"] });
    const { d } = run(p, "warm_cosy");
    expect(d.fixtures.filter((f) => f.application === "reading_light")).toHaveLength(1);
  });

  it("decorative bedside lights (no reading): soft sconces, not reading lights or up/down lights", () => {
    const p = project("bedroom", [BED], { activities: [], brief: brief({ extras: ["bedside"] }) });
    const { d, checks } = run(p);
    invariants(p, d, checks);
    const sc = d.fixtures.filter((f) => f.application === "decorative_sconce");
    expect(sc).toHaveLength(2);
    expect(sc.every((f) => f.referenceId === "req-sconce" && f.layer === "decorative")).toBe(true);
    expect(d.fixtures.some((f) => f.application === "reading_light")).toBe(false);
    expect(d.needs!.find((n) => n.id === "bedside_decorative")?.status).toBe("met");
  });

  it("records what the room does not need, with reasons", () => {
    const p = project("bedroom", [BED, zone("wardrobe", "left", "Wardrobe")]);
    const { d } = run(p, "warm_cosy");
    for (const id of ["wardrobe", "circulation"]) {
      const n = d.needs!.find((x) => x.id === id)!;
      expect(n.status).toBe("not_needed");
      expect(n.reason.length).toBeGreaterThan(10);
    }
  });

  it("the cove is sized, dimmed and not fixed at 12 W/m", () => {
    const p = project("bedroom", [BED]);
    const { d } = run(p, "warm_cosy");
    const cove = d.fixtures.filter((f) => f.type === "cove");
    expect(cove.length).toBeGreaterThan(0);
    expect(cove.every((f) => f.dim !== undefined && f.dim > 0 && f.dim <= 1)).toBe(true);
    expect(cove[0]!.watts).toBeLessThan(12);
    const n = d.needs!.find((x) => x.id === "cove")!;
    expect(n.quantityReason).toMatch(/options compared/);
  });
});

describe("living room scenarios", () => {
  it("artwork feature wall: spots aimed at the art, within tilt, covering it", () => {
    const p = project("living_room", [zone("sofa", "bottom", "Sofa"), zone("artwork", "top", "Large canvas", { along: 0.5, widthM: 1.2, bottomM: 1.2, topM: 2.0, confirmed: true })], { L: 16, W: 12 });
    const { d, checks } = run(p, "premium_architectural");
    invariants(p, d, checks);
    const art = d.fixtures.filter((f) => f.intent?.need?.startsWith("art"));
    expect(art.length).toBeGreaterThan(0);
    for (const f of art) {
      expect(f.aim!.label).toMatch(/canvas/i);
      if (f.application !== "picture_light") {
        expect(f.aim!.tiltDeg).toBeLessThanOrEqual(30);
        expect(f.aim!.coverage).not.toBe("unknown");
      }
      expect(f.aim!.estimated).toBe(false);
    }
    expect(checks.find((c) => c.id.startsWith("art-"))!.status).not.toBe("fail");
  });

  it("display shelves: a display strip with its own need", () => {
    const p = project("living_room", [zone("shelves", "left", "Open display shelves")], { L: 16, W: 12, activities: ["display"] });
    const { d, checks } = run(p, "premium_architectural");
    invariants(p, d, checks);
    expect(d.fixtures.some((f) => f.application === "display_strip" && f.intent?.need === "display")).toBe(true);
  });

  it("a minimal look with no target puts in no spots, and says why", () => {
    const p = project("living_room", [zone("sofa", "bottom", "Sofa")], { L: 16, W: 12 });
    const { d, checks } = run(p, "minimal_functional");
    invariants(p, d, checks);
    expect(d.fixtures.filter((f) => f.layer === "accent" && directional(f) && !f.aim)).toEqual([]);
  });
});

describe("indoor / outdoor classification", () => {
  it("exterior elevation lights are classified outdoor, and held back until their IP rating is confirmed", () => {
    const elev = OUTDOOR_FITTINGS.filter((f) => f.application?.includes("exterior_elevation"));
    expect(elev.some((f) => /up-down|oval|diamond/i.test(f.label))).toBe(true);
    expect(elev.every((f) => f.environment === "outdoor")).toBe(true);
    // the catalogue page doesn't print an IP rating for these: never auto-recommended until confirmed
    const ext = fittingsFor("exterior_elevation", { outdoor: true });
    expect(ext.every((f) => !f.needsReview)).toBe(true);
    expect(ext.some((f) => /up-down|oval|diamond/i.test(f.label))).toBe(false);
    // IP-rated outdoor floods are available for exterior design
    expect(fittingsFor("exterior_flood", { outdoor: true }).length).toBeGreaterThan(0);
  });

  it("indoor selection never returns an outdoor-only product", () => {
    for (const a of ["reading_light", "decorative_sconce", "updown_wall_interior", "accent_spot", "wall_wash", "general_downlight", "picture_light"] as const)
      expect(fittingsFor(a).filter((f) => f.environment === "outdoor"), a).toEqual([]);
    expect(REFERENCE_FITTINGS.filter((f) => f.environment === "outdoor")).toEqual([]);
    expect(OUTDOOR_FITTINGS.length).toBeGreaterThan(0);
  });

  it("an outdoor product put indoors by hand fails the check", () => {
    const p = project("bedroom", [BED]);
    const d = generateDesign(p, "warm_cosy");
    const out = OUTDOOR_FITTINGS.find((f) => /up-down/i.test(f.label))!;
    const bad = { ...d, fixtures: [...d.fixtures, { ...d.fixtures[0]!, id: "x", code: "Z1", type: out.type, referenceId: out.id, mounting: "wall" as const, layer: "accent" as const, x2: undefined, y2: undefined }] };
    expect(checkPlan(p, bad, evaluateDesign(p, bad)).find((c) => c.id === "environment")!.status).toBe("fail");
  });
});

describe("canonical plan compatibility", () => {
  it("an older plan with the generic wall light still loads and is flagged for review", () => {
    const p = project("bedroom", [BED]);
    const d = generateDesign(p, "warm_cosy");
    const legacy = {
      ...d,
      needs: undefined,
      fixtures: [...d.fixtures.map((f) => ({ ...f, application: undefined, intent: f.intent ? { ...f.intent, need: undefined } : undefined })), { ...d.fixtures[0]!, id: "w", code: "W1", type: "wall_light" as const, referenceId: "wl-6", mounting: "wall" as const, layer: "task" as const, application: undefined, x: 1, y: 0.05, x2: undefined, y2: undefined }],
    } as unknown as Design;
    const n = normaliseDesign(legacy);
    expect(n.fixtures.find((f) => f.code === "W1")).toBeTruthy();
    const env = checkPlan(p, n, evaluateDesign(p, n)).find((c) => c.id === "environment")!;
    expect(env.status).toBe("info");
  });

  it("moving an aimed light re-aims it at the same target", () => {
    const p = project("bedroom", [BED], { activities: ["reading"] });
    const d = generateDesign(p, "warm_cosy");
    const f = d.fixtures.find((x) => x.application === "reading_light")!;
    const moved = afterEdit(d.fixtures, d.fixtures.map((x) => (x.id === f.id ? { ...x, x: x.x + 0.3 } : x)), d);
    const g = moved.fixtures.find((x) => x.id === f.id)!;
    expect(g.aim!.x).toBeCloseTo(f.aim!.x);
    expect(g.aim!.distance).not.toBeCloseTo(f.aim!.distance, 3);
  });

  it("checks can say 'not enough information'", () => {
    const p = project("bedroom", [BED, ART]);
    const { checks } = run(p, "warm_cosy");
    expect(checks.some((c) => c.status === "info")).toBe(true);
  });
});

describe("picture prompt follows the plan", () => {
  it("describes reading and picture lights by their job, never as outdoor up/down lights", () => {
    const p = project("bedroom", [BED, ART], { activities: ["reading"] });
    const d = generateDesign(p, "warm_cosy");
    const s = buildScene(p, d);
    const kinds = s.groups.map((g) => g.kind);
    expect(kinds).toContain("reading_lights");
    expect(kinds).not.toContain("wall_lights");
    const prompt = promptFromScene(s);
    expect(prompt).toMatch(/reading light/);
    expect(prompt).toMatch(/not an outdoor up\/down|not outdoor up\/down/);
    if (d.fixtures.some((f) => f.application === "picture_light")) expect(prompt).toMatch(/picture light/);
    // nothing in the picture that isn't in the plan
    expect(kinds.filter((k) => ["cob_spots", "wall_washers", "track_spots", "surface_spots"].includes(k))).toEqual(
      d.fixtures.some((f) => f.type === "cob_spot" || f.type === "track_spot") ? expect.anything() : [],
    );
  });

  it("aims accent spots at their target from the plan, not the look preset", () => {
    const p = project("living_room", [zone("artwork", "top", "Large canvas", { along: 0.5, widthM: 1.2, bottomM: 1.2, topM: 2.0, confirmed: true })], { L: 16, W: 12 });
    const d = generateDesign(p, "premium_architectural");
    const s = buildScene(p, d);
    const art = s.groups.filter((g) => g.target === "artwork");
    if (d.fixtures.some((f) => f.intent?.need?.startsWith("art") && f.application !== "picture_light")) expect(art.length).toBeGreaterThan(0);
  });
});

describe("what the user names is always in the plan", () => {
  // reported case: "This saree showroom needs track lights", photo not analysed, so no shelves were read
  const showroom = (vibe: string, chips: string[], zones: Zone[] = []) => {
    const p = project("retail", zones, { L: 22, W: 17, ceiling: "flat_slab" });
    p.requirements = { ...p.requirements, vibe, vibeChips: chips };
    p.requirements = { ...p.requirements, brief: ruleBrief(p) };
    return p;
  };

  it("track lights asked, no photo reading: tracks on the assumed display walls, marked for confirmation", () => {
    const p = showroom("This saree showroom needs track lights", ["Clean & minimal", "Showroom"]);
    expect(p.requirements.brief!.honoured).toContain("Track lights");
    const { d, checks } = run(p);
    const tracks = d.fixtures.filter((f) => f.type === "track_spot");
    expect(tracks.length).toBeGreaterThan(0);
    expect(tracks.every((f) => f.aim && f.aim.estimated)).toBe(true);
    expect(d.needs!.filter((n) => n.id.startsWith("feature_wall")).every((n) => n.status === "needs_info")).toBe(true);
    expect(checks.find((c) => c.id === "asked")!.status).toBe("pass");
    invariants(p, d, checks);
  });

  it("with the shelves read from the photo: tracks aimed at that wall, not estimated", () => {
    const p = showroom("This saree showroom needs track lights", ["Showroom"], [zone("shelves", "top", "Saree shelving")]);
    const { d } = run(p);
    const tracks = d.fixtures.filter((f) => f.type === "track_spot");
    expect(tracks.length).toBeGreaterThan(0);
    expect(tracks.every((f) => f.y < 1.5 && !f.aim!.estimated)).toBe(true);
  });

  it("every named fitting is kept across space types", () => {
    for (const s of ["living_room", "bedroom", "retail", "office", "hospitality"] as const) {
      for (const vibe of ["I want track lights", "spotlights please", "cove lighting and downlights", "linear profiles", "a chandelier"]) {
        const p = project(s, [], { L: 16, W: 12 });
        p.requirements = { ...p.requirements, vibe };
        p.requirements = { ...p.requirements, brief: ruleBrief(p) };
        const { d, checks } = run(p);
        const c = checks.find((x) => x.id === "asked");
        expect(c?.status, `${s} "${vibe}": ${c?.note}`).not.toBe("fail");
        for (const a of p.requirements.brief!.honoured ?? []) expect(askKept(a, d), `${s}: ${a}`).toBe(true);
      }
    }
  });
});

describe("showroom picture prompt", () => {
  it("shows the track lights the plan has, aimed at the merchandise, one row per wall", () => {
    const p = project("retail", [], { L: 22, W: 17, ceiling: "flat_slab" });
    p.requirements = { ...p.requirements, vibe: "This saree showroom needs track lights", vibeChips: ["Showroom"] };
    p.requirements = { ...p.requirements, brief: ruleBrief(p) };
    const d = generateDesign(p);
    const s = buildScene(p, d);
    const tracks = s.groups.filter((g) => g.kind === "track_spots");
    expect(tracks.reduce((n, g) => n + g.count, 0)).toBe(d.fixtures.filter((f) => f.type === "track_spot").length);
    expect(tracks.length).toBeLessThanOrEqual(2);
    expect(tracks.every((g) => g.target === "shelves")).toBe(true);
    expect(promptFromScene(s)).toMatch(/shop or showroom/);
  });
});
