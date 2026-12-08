import { describe, expect, it } from "vitest";
import { defaultRequirements, defaultSpace } from "@/lib/project/options";
import type { Project } from "@/lib/project/types";
import { evaluateDesign } from "../evaluate";
import { designFromRender, normaliseGroup, renderReadingSchema, toPlan } from "../fromRender";
import { generateDesign } from "../generate";
import { ruleBrief } from "../brief";

const ft = (v: number) => v / 3.28084;
const office = (): Project => ({
  id: "p", name: "", spaceType: "office", style: "modern", city: "", kind: "renovation", createdAt: 0, updatedAt: 0, step: "plan", assets: [], analysis: null, design: null, versions: [],
  space: { ...defaultSpace(), length: { value: ft(20), unknown: false }, width: { value: ft(15), unknown: false }, ceilingHeight: { value: ft(10), unknown: false } },
  requirements: defaultRequirements("office"),
});

// what the picture in the user's screenshot shows: 4 staggered hanging linears and a track of spots on the right
const reading = renderReadingSchema.parse({
  fittings: [
    {
      kind: "suspended_linear",
      runs: [
        { from: { across: 0.15, depth: 0.45 }, to: { across: 0.45, depth: 0.45 } },
        { from: { across: 0.25, depth: 0.3 }, to: { across: 0.45, depth: 0.3 } },
        { from: { across: 0.5, depth: 0.3 }, to: { across: 0.65, depth: 0.3 } },
        { from: { across: 0.55, depth: 0.45 }, to: { across: 0.8, depth: 0.45 } },
      ],
    },
    { kind: "track_spot", at: [{ across: 0.75, depth: 0.25 }, { across: 0.82, depth: 0.3 }, { across: 0.9, depth: 0.35 }], aimedAt: "wall" },
  ],
});

describe("plan from the picture", () => {
  it("maps room positions seen from the camera onto the plan", () => {
    expect(toPlan({ across: 0, depth: 0 }, 10, 8, "top")).toEqual({ x: 0, y: 0 });
    expect(toPlan({ across: 1, depth: 1 }, 10, 8, "top")).toEqual({ x: 10, y: 8 });
    // camera facing the left wall: far = x 0, camera's left = bottom of the plan
    expect(toPlan({ across: 0, depth: 0 }, 10, 8, "left")).toEqual({ x: 0, y: 8 });
  });

  it("places exactly the lights the picture shows, where it shows them", () => {
    const p = office();
    const current = generateDesign(p);
    const d = designFromRender(p, current, reading)!;
    const linears = d.fixtures.filter((f) => f.type === "linear_profile");
    const spots = d.fixtures.filter((f) => f.type === "track_spot");
    expect(linears.length).toBe(4);
    expect(spots.length).toBe(3);
    for (const f of linears) {
      expect(f.mounting).toBe("suspended");
      expect(f.suspensionLength).toBeGreaterThan(1);
    }
    // first run: 15%→45% across a 20 ft room, 45% deep in a 15 ft room
    expect(linears[0]!.x).toBeCloseTo(ft(20) * 0.15, 2);
    expect(linears[0]!.y).toBeCloseTo(ft(15) * 0.45, 2);
    expect(d.matchedRender).toBeUndefined();
  });

  it("sizes the light output with the Neuhom standard, not the picture", () => {
    const p = office();
    const d = designFromRender(p, generateDesign(p), reading)!;
    const m = evaluateDesign(p, d);
    // the runs are short, so the engine picks the brightest suspended linear; density is reported honestly
    expect(m.density.effective).toBeGreaterThan(0);
    expect(d.fixtures.filter((f) => f.type === "linear_profile").every((f) => f.lumens === d.fixtures[0]!.lumens)).toBe(true);
  });

  it("keeps the current plan when the picture shows nothing usable", () => {
    const p = office();
    expect(designFromRender(p, generateDesign(p), { fittings: [] })).toBeNull();
  });
});

describe("/api/read-render answers", () => {
  it("accepts near-miss names and percentages", () => {
    const g = renderReadingSchema.shape.fittings.element.parse(normaliseGroup({ kind: "Hanging linear", runs: [{ from: { across: "15%", depth: 45 }, to: { across: 0.45, depth: "0.45" } }] }));
    expect(g.kind).toBe("suspended_linear");
    expect(g.runs[0]!.from).toEqual({ across: 0.15, depth: 0.45 });
    expect(g.runs[0]!.to).toEqual({ across: 0.45, depth: 0.45 });
  });

  it("reports not configured without an AI key", async () => {
    const { POST } = await import("@/app/api/read-render/route");
    const k = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const res = await POST(new Request("http://x", { method: "POST", body: "{}" }));
    expect(res.status).toBe(503);
    if (k !== undefined) process.env.ANTHROPIC_API_KEY = k;
  });
});

describe("picture matching keeps the engineering essentials (galley kitchen feedback)", () => {
  const galley = (): Project => ({
    ...office(),
    spaceType: "kitchen",
    space: { ...defaultSpace(), counterWalls: ["left", "right"], length: { value: ft(7), unknown: false }, width: { value: ft(14), unknown: false }, ceilingHeight: { value: ft(9), unknown: false } },
    requirements: { ...defaultRequirements("kitchen"), brief: { source: "ai", headline: "x", concept: "warm_cosy", cct: "3000", brightness: "balanced", ambient: "downlights", accent: "none", accentTarget: "shelves", cove: "no", decorative: "none", extras: ["shelf_strip"], budget: "standard", ceiling: "false_ceiling", rationale: [] } },
  });
  const twoAtFarEnd = renderReadingSchema.parse({ fittings: [{ kind: "recessed_downlight", at: [{ across: 0.35, depth: 0.15 }, { across: 0.65, depth: 0.15 }] }, { kind: "led_strip", runs: [{ from: { across: 0.9, depth: 0.2 }, to: { across: 0.9, depth: 0.8 } }] }] });

  it("neutral-white downlights in a kitchen, warm strips allowed", () => {
    const d = generateDesign(galley());
    expect(d.fixtures.filter((f) => f.layer === "ambient").every((f) => f.cct === 4000)).toBe(true);
    expect(d.fixtures.filter((f) => f.type === "led_strip").every((f) => f.cct === 3000)).toBe(true);
  });

  it("lights a galley along its whole length", () => {
    const d = generateDesign(galley());
    const ys = d.fixtures.filter((f) => f.layer === "ambient").map((f) => f.y);
    expect(Math.min(...ys)).toBeLessThan(ft(14) * 0.3);
    expect(Math.max(...ys)).toBeGreaterThan(ft(14) * 0.7);
  });

  it("keeps counter strips and the plan's downlights when the picture shows too few", () => {
    const p = galley();
    const d = generateDesign(p);
    const m = designFromRender(p, d, twoAtFarEnd)!;
    expect(m.fixtures.filter((f) => f.type === "led_strip" && f.layer === "task").length).toBe(2);
    expect(m.fixtures.filter((f) => f.layer === "ambient").length).toBe(d.fixtures.filter((f) => f.layer === "ambient").length);
  });
});

describe("kitchen guard against a 'modern' AI look (galley feedback)", () => {
  it("an AI look with linear profiles and a cove still gives a kitchen downlights, counter strips, no cove", () => {
    const p: Project = {
      ...office(),
      spaceType: "kitchen",
      space: { ...defaultSpace(), counterWalls: ["left", "right"], length: { value: ft(7), unknown: false }, width: { value: ft(14), unknown: false }, ceilingHeight: { value: ft(9), unknown: false } },
      requirements: { ...defaultRequirements("kitchen"), brief: { source: "ai", headline: "x", concept: "tailored", cct: "3000", brightness: "balanced", ambient: "linear_profiles", accent: "none", accentTarget: "shelves", cove: "yes", decorative: "none", extras: ["shelf_strip"], budget: "standard", ceiling: "false_ceiling", rationale: [] } },
    };
    const d = generateDesign(p, "tailored");
    expect(d.fixtures.some((f) => f.type === "cove")).toBe(false);
    expect(d.fixtures.some((f) => f.type === "linear_profile")).toBe(false);
    expect(d.fixtures.filter((f) => f.type === "recessed_downlight").length).toBeGreaterThanOrEqual(4);
    expect(d.fixtures.filter((f) => f.type === "led_strip" && f.layer === "task").length).toBe(2);
    expect(d.fixtures.filter((f) => f.layer === "ambient").every((f) => f.cct === 4000)).toBe(true);
  });
  it("a client who asks for linear lights in the kitchen gets them, along the room", () => {
    const p: Project = {
      ...office(),
      spaceType: "kitchen",
      space: { ...defaultSpace(), length: { value: ft(7), unknown: false }, width: { value: ft(14), unknown: false }, ceilingHeight: { value: ft(9), unknown: false } },
      requirements: { ...defaultRequirements("kitchen"), vibe: "linear profile lights" },
    };
    p.requirements.brief = ruleBrief(p);
    const runs = generateDesign(p, "tailored").fixtures.filter((f) => f.type === "linear_profile");
    expect(runs.length).toBeGreaterThan(0);
    for (const f of runs) expect(Math.hypot(f.x2! - f.x, f.y2! - f.y)).toBeGreaterThan(ft(14) * 0.5);
  });
});

describe("movable cylinder spots in the picture make it into the plan", () => {
  it("a ceiling cylinder aimed at the back wall becomes a Movable Cylinder accent", () => {
    const p: Project = { ...office(), spaceType: "kitchen" };
    const d = generateDesign(p);
    const r = renderReadingSchema.parse({ fittings: [
      { kind: "recessed_downlight", at: [{ across: 0.3, depth: 0.3 }, { across: 0.7, depth: 0.3 }, { across: 0.3, depth: 0.7 }, { across: 0.7, depth: 0.7 }] },
      { kind: "movable cylinder", at: [{ across: 0.5, depth: 0.08 }], aimedAt: "wall" },
    ].map((g) => normaliseGroup(g)) });
    const m = designFromRender(p, d, r)!;
    const spot = m.fixtures.filter((f) => f.referenceId?.startsWith("ce-mc"));
    expect(spot.length).toBe(1);
    expect(spot[0]!.layer).toBe("accent");
  });
});

describe("the ceiling above the camera isn't in the photo", () => {
  it("keeps the plan's lights near the camera when the picture shows lights only further back", () => {
    const p: Project = { ...office(), spaceType: "kitchen", space: { ...defaultSpace(), counterWalls: ["left", "right"], length: { value: ft(8), unknown: false }, width: { value: ft(14), unknown: false }, ceilingHeight: { value: ft(10), unknown: false } } };
    const d = generateDesign(p);
    const r = renderReadingSchema.parse({ fittings: [{ kind: "recessed_downlight", at: [{ across: 0.3, depth: 0.2 }, { across: 0.7, depth: 0.2 }, { across: 0.3, depth: 0.5 }, { across: 0.7, depth: 0.5 }] }] });
    const m = designFromRender(p, d, r)!;
    const ys = m.fixtures.filter((f) => f.layer === "ambient").map((f) => f.y / ft(14));
    expect(Math.max(...ys)).toBeGreaterThan(0.6); // something lights the end near the camera
  });
});

describe("no downlight right next to an accent row", () => {
  it("moves picture downlights that sit beside a track clear of it", () => {
    const p: Project = { ...office(), spaceType: "living_room" };
    const d = generateDesign(p);
    const r = renderReadingSchema.parse({ fittings: [
      { kind: "recessed_downlight", at: [{ across: 0.25, depth: 0.1 }, { across: 0.75, depth: 0.1 }, { across: 0.25, depth: 0.6 }, { across: 0.75, depth: 0.6 }] },
      { kind: "track_spot", at: [{ across: 0.35, depth: 0.12 }, { across: 0.5, depth: 0.12 }, { across: 0.65, depth: 0.12 }], aimedAt: "artwork" },
    ] });
    const m = designFromRender(p, d, r)!;
    const acc = m.fixtures.filter((f) => f.layer === "accent");
    for (const f of m.fixtures.filter((x) => x.layer === "ambient" && x.x2 === undefined && x.type !== "cove")) {
      const nearest = Math.min(...acc.map((a) => Math.hypot(a.x - f.x, a.y - f.y)));
      expect(nearest).toBeGreaterThanOrEqual(0.69);
    }
  });
  it("tells the picture model to keep the ceiling clear beside accent rows", async () => {
    const { buildScene, promptFromScene } = await import("@/lib/visual/scene");
    const p: Project = { ...office(), spaceType: "living_room", requirements: { ...defaultRequirements("living_room"), vibeChips: ["Premium / luxurious"] } };
    p.requirements.brief = ruleBrief(p);
    expect(promptFromScene(buildScene(p, generateDesign(p)))).toMatch(/no downlights above or beside the track or spots/);
  });
});
