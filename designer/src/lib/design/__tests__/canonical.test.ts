/**
 * Phase 2 regression tests: the lighting plan (Design) is the single source of
 * truth. Every fixture explains itself; older saved plans upgrade without
 * changing; the fitting list, narrative, checks, picture prompt and picture
 * check all read the same plan; picture output never changes it.
 */
import { describe, expect, it } from "vitest";
import type { SpaceType } from "@/lib/lighting";
import { defaultRequirements, defaultSpace } from "@/lib/project/options";
import type { Project } from "@/lib/project/types";
import { buildScene } from "@/lib/visual/scene";
import { comparePictureWithPlan } from "@/lib/visual/check";
import { renderReadingSchema } from "../fromRender";
import { checkPlan } from "../checklist";
import { evaluateDesign } from "../evaluate";
import { generateDesign } from "../generate";
import { afterEdit, isCanonical, normaliseDesign, suggestionInPlan } from "../plan";
import { describeLights, fittingList } from "../plainPlan";
import { CONCEPTS, PLAN_VERSION, isLinear, type Design } from "../types";

const ft = (v: number) => v / 3.28084;
const SPACES: SpaceType[] = ["living_room", "bedroom", "kitchen", "dining_room", "bathroom", "balcony", "office", "retail", "hospitality"];
function project(spaceType: SpaceType, space: Partial<Project["space"]> = {}, measured = true): Project {
  const dim = (v: number) => ({ value: ft(v), unknown: false, approx: !measured });
  return {
    id: "p", name: "", spaceType, style: "modern", city: "", kind: "renovation", createdAt: 0, updatedAt: 0, step: "plan", assets: [], analysis: null, design: null, versions: [],
    space: { ...defaultSpace(), length: dim(16), width: dim(12), ceilingHeight: dim(10), ...space },
    requirements: defaultRequirements(spaceType),
  };
}

/** A plan as saved before Phase 2: no intents, no groups, no version. */
function legacy(d: Design): Design {
  const { planVersion: _v, groups: _g, ...rest } = d;
  return { ...rest, fixtures: d.fixtures.map(({ intent: _i, group: _gr, ...f }) => f) };
}

describe("every fixture carries its reason, zone, target, confidence and switch group", () => {
  it.each(SPACES)("%s — all concepts", (s) => {
    for (const c of CONCEPTS.map((x) => x.value)) {
      const d = generateDesign(project(s), c);
      expect(isCanonical(d), `${s} ${c}`).toBe(true);
      for (const f of d.fixtures) {
        expect(f.intent!.purpose.length, `${s} ${c} ${f.code}`).toBeGreaterThan(3);
        expect(f.intent!.rationale.length).toBeGreaterThan(10);
        expect(f.intent!.target.length).toBeGreaterThan(2);
        expect(f.intent!.origin).toBe("engine");
        expect(d.groups!.some((g) => g.id === f.group)).toBe(true);
      }
    }
  });

  it("the narrative rationale and the fixtures' own rationale are the same text", () => {
    const d = generateDesign(project("living_room", {}, true), "premium_architectural");
    for (const f of d.fixtures) expect(d.rationale).toContain(f.intent!.rationale);
  });

  it("confidence reflects the inputs: estimated sizes lower it, an assumed fan is noted", () => {
    const measured = generateDesign(project("kitchen", { counterWalls: ["left"] }, true));
    const estimated = generateDesign(project("kitchen", { counterWalls: ["left"] }, false));
    expect(measured.fixtures.filter((f) => f.layer === "ambient").every((f) => f.intent!.confidence === "high")).toBe(true);
    expect(estimated.fixtures.filter((f) => f.layer === "ambient").every((f) => f.intent!.confidence === "medium")).toBe(true);
    const living = generateDesign(project("living_room"));
    const moved = living.fixtures.filter((f) => f.intent!.basis.some((b) => /fan/.test(b)));
    for (const f of moved) expect(f.intent!.basis.join(" ")).toMatch(/assumed/);
  });

  it("each layer is on its own switch, with the cove separate (knowledge base §9)", () => {
    const d = generateDesign(project("living_room"), "premium_architectural");
    const ids = new Set(d.fixtures.map((f) => f.group));
    if (d.fixtures.some((f) => f.type === "cove")) expect(ids.has("cove")).toBe(true);
    expect(d.fixtures.filter((f) => f.type !== "cove" && f.layer === "ambient").every((f) => f.group === "ambient")).toBe(true);
  });
});

describe("plans saved before Phase 2 keep working (IndexedDB compatibility)", () => {
  it("upgrades an old plan without moving or re-specifying any fixture", () => {
    const old = legacy(generateDesign(project("living_room"), "premium_architectural"));
    const up = normaliseDesign(old);
    expect(up.planVersion).toBe(PLAN_VERSION);
    expect(isCanonical(up)).toBe(true);
    expect(up.fixtures.map(({ intent: _i, group: _g, ...f }) => f)).toEqual(old.fixtures);
    expect(up.fixtures.every((f) => f.intent!.origin === "earlier_version")).toBe(true);
  });

  it("is idempotent", () => {
    const once = normaliseDesign(legacy(generateDesign(project("bedroom"))));
    expect(normaliseDesign(once)).toEqual(once);
  });

  it("drops a corrupt stored fixture instead of crashing", () => {
    const d = legacy(generateDesign(project("kitchen")));
    const broken = { ...d, fixtures: [...d.fixtures, { id: "bad", code: "A99", layer: "ambient", x: Number.NaN } as never] };
    expect(normaliseDesign(broken).fixtures.length).toBe(d.fixtures.length);
  });

  it("plans that were matched to a picture before Phase 2 still load", () => {
    const d = { ...legacy(generateDesign(project("office"))), matchedRender: "r_123" };
    expect(isCanonical(normaliseDesign(d))).toBe(true);
  });
});

describe("the editor works on the same plan", () => {
  it("a light added in the editor gets an editor intent; a moved one is marked adjusted; others untouched", () => {
    const d = generateDesign(project("living_room"));
    const [first, ...rest] = d.fixtures;
    const added = { ...first!, id: "new1", code: "A99", intent: undefined, group: undefined };
    const moved = { ...first!, x: first!.x + 0.3 };
    const next = afterEdit(d.fixtures, [moved, ...rest, added], d);
    expect(next.fixtures.find((f) => f.id === "new1")!.intent!.origin).toBe("editor");
    expect(next.fixtures.find((f) => f.id === first!.id)!.intent!.adjusted).toBe(true);
    for (const f of rest) expect(next.fixtures.find((x) => x.id === f.id)!.intent!.adjusted).toBeFalsy();
    expect(isCanonical(next)).toBe(true);
  });
});

describe("narrative, fitting list, checks and picture all come from the same plan", () => {
  it.each(SPACES)("%s: the fitting list covers every fixture exactly once", (s) => {
    const p = project(s);
    const d = generateDesign(p, "premium_architectural");
    const lines = fittingList(d, p);
    const codes = lines.flatMap((l) => l.codes).sort();
    expect(codes).toEqual(d.fixtures.map((f) => f.code).sort());
    const pcs = lines.filter((l) => l.unit === "pcs").reduce((t, l) => t + l.quantity, 0);
    expect(pcs).toBe(d.fixtures.filter((f) => !isLinear(f)).length);
    expect(describeLights(d, p).length).toBe(lines.length);
  });

  it("the picture prompt describes only fittings that are in the plan", () => {
    const p = project("living_room");
    const d = generateDesign(p, "premium_architectural");
    const scene = buildScene(p, d);
    const pointGroups = scene.groups.filter((g) => !["cove", "linear_profiles", "suspended_linears", "under_cabinet_strip", "shelf_strip", "led_strip"].includes(g.kind));
    expect(pointGroups.reduce((t, g) => t + g.count, 0)).toBe(d.fixtures.filter((f) => !isLinear(f)).length);
  });

  it("the design checks read the plan (moving a light changes the result)", () => {
    const p = project("bedroom", { featureWall: "top" });
    const d = generateDesign(p);
    const i = d.fixtures.findIndex((f) => f.layer === "ambient" && !isLinear(f));
    const over = { ...d, fixtures: d.fixtures.map((f, k) => (k === i ? { ...f, y: 0.3 } : f)) };
    expect(checkPlan(p, d, evaluateDesign(p, d)).find((c) => c.id === "bed")!.status).toBe("pass");
    expect(checkPlan(p, over, evaluateDesign(p, over)).find((c) => c.id === "bed")!.status).toBe("fail");
  });

  it("an AI suggestion shows whether the plan includes it (the reading-lamp case)", () => {
    const p = project("living_room");
    const withReading = generateDesign(p);
    const none = { ...withReading, fixtures: withReading.fixtures.filter((f) => f.layer !== "task") };
    const reading = withReading.fixtures.filter((f) => f.layer === "task" && /read/i.test(f.intent!.purpose));
    if (reading.length) expect(suggestionInPlan("Add a reading lamp beside the sofa", "task", withReading)).toEqual({ status: "in_plan", codes: reading.map((f) => f.code) });
    expect(suggestionInPlan("Add a reading lamp beside the sofa", "task", none)).toEqual({ status: "not_in_plan" });
    expect(suggestionInPlan("Put the lights near the windows on dimmers", "ambient", none)).toEqual({ status: "advice" });
  });
});

describe("the picture is checked against the plan, never applied to it", () => {
  it("reports an extra fitting in the picture and leaves the plan unchanged", () => {
    const p = project("kitchen", { counterWalls: ["left", "right"] });
    const d = generateDesign(p);
    const snapshot = JSON.stringify(d);
    const downs = d.fixtures.filter((f) => f.type === "recessed_downlight").length;
    const reading = renderReadingSchema.parse({
      fittings: [
        { kind: "recessed_downlight", at: Array.from({ length: downs }, (_, k) => ({ across: 0.5, depth: (k + 0.5) / downs })) },
        { kind: "surface_spot", at: [{ across: 0.5, depth: 0.05 }], aimedAt: "wall" },
      ],
    });
    const check = comparePictureWithPlan(d, reading);
    expect(JSON.stringify(d)).toBe(snapshot);
    expect(check.items.find((i) => i.family === "downlights")!.status).toBe("match");
    expect(check.items.find((i) => i.family === "spots")!.status).toBe("not_in_plan");
    expect(check.items.find((i) => i.family === "strips")!.status).toBe("not_shown");
    expect(check.consistent).toBe(false);
  });

  it("a picture that shows exactly the plan is consistent (hidden strips are only a note)", () => {
    const p = project("kitchen", { counterWalls: ["left"] });
    const d = generateDesign(p);
    const n = d.fixtures.filter((f) => f.type === "recessed_downlight").length;
    const check = comparePictureWithPlan(d, renderReadingSchema.parse({ fittings: [{ kind: "recessed_downlight", at: Array.from({ length: n }, () => ({ across: 0.5, depth: 0.5 })) }] }));
    expect(check.consistent).toBe(true);
  });
});

describe("honest numbers", () => {
  it("estimated room sizes give lengths in half metres marked 'about'; measured sizes stay exact", () => {
    const est = project("living_room", {}, false);
    const lines = fittingList(generateDesign(est, "premium_architectural"), est).filter((l) => l.unit === "m");
    for (const l of lines) {
      expect(l.approx).toBe(true);
      expect((l.quantity * 2) % 1).toBeCloseTo(0, 6);
    }
    const meas = project("living_room", {}, true);
    for (const l of fittingList(generateDesign(meas, "premium_architectural"), meas).filter((x) => x.unit === "m")) expect(l.approx).toBe(false);
  });

  it("room sizes in the assumptions are shown to the centimetre, not 15 digits", () => {
    const p = project("living_room", { length: { value: 4.876799843942405, unknown: false, approx: true } }, false);
    const a = evaluateDesign(p, generateDesign(p)).assumptions.find((x) => x.id === "dimension.length")!;
    expect(String(a.value)).toMatch(/^\d+(\.\d{1,2})?$/);
  });

  it("the energy breakdown adds up and states its hours", () => {
    const p = project("living_room");
    const m = evaluateDesign(p, generateDesign(p, "premium_architectural"));
    const w = m.calc.byLayer.reduce((t, r) => t + r.watts, 0);
    const kwh = m.calc.byLayer.reduce((t, r) => t + r.kWhPerYear, 0);
    expect(w).toBeCloseTo(m.connectedLoadW, 0);
    expect(kwh).toBeCloseTo(m.annualKWh, 0);
    expect(m.calc.byLayer.find((r) => r.layer === "accent")!.hoursPerDay).toBeCloseTo(m.calc.dailyHours * 0.6, 5);
    expect(m.calc.deliveredLumens).toBeLessThan(m.calc.ambientLumens);
  });
});
