import { describe, expect, it } from "vitest";
import { defaultRequirements, defaultSpace } from "@/lib/project/options";
import type { Project } from "@/lib/project/types";
import { briefSchema, honourAsks, ruleBrief, type DesignBrief } from "../brief";
import { evaluateDesign } from "../evaluate";
import { generateDesign } from "../generate";

const ft = (v: number) => v / 3.28084;
function project(over: Partial<Project> = {}, space: Partial<Project["space"]> = {}): Project {
  const spaceType = over.spaceType ?? "living_room";
  return {
    id: "p", name: "", spaceType, style: "modern", city: "", kind: "renovation", createdAt: 0, updatedAt: 0, step: "plan", assets: [],
    space: { ...defaultSpace(), length: { value: ft(18), unknown: false }, width: { value: ft(13), unknown: false }, ceilingHeight: { value: ft(10), unknown: false }, ...space },
    requirements: defaultRequirements(spaceType), analysis: null, design: null, versions: [],
    ...over,
  };
}

const brief = (over: Partial<DesignBrief> = {}): DesignBrief => ({
  source: "ai",
  ...briefSchema.parse({
    headline: "Bright steel showroom", concept: "bright_contemporary", cct: "4000", brightness: "bright", ambient: "linear_profiles",
    accent: "track", accentTarget: "shelves", cove: "no", decorative: "none", extras: ["shelf_strip"], ceiling: "flat_slab", rationale: ["Neutral white keeps steel looking true"],
  }),
  ...over,
});

describe("design brief drives the look", () => {
  it("uses linear profiles, neutral white and track spots on the shelves for a showroom", () => {
    const p = project(
      { spaceType: "retail", requirements: { ...defaultRequirements("retail"), brief: brief() } },
      { length: { value: ft(32), unknown: false }, width: { value: ft(20), unknown: false }, ceilingType: "flat_slab", zones: [{ id: "s", kind: "shelves", wall: "left", label: "Steel shelving", source: "ai" }] },
    );
    const d = generateDesign(p);
    const m = evaluateDesign(p, d);
    const ambient = d.fixtures.filter((f) => f.layer === "ambient");
    expect(ambient.every((f) => f.type === "linear_profile")).toBe(true);
    expect(d.cct).toBe(4000);
    const accents = d.fixtures.filter((f) => f.layer === "accent" && f.type === "track_spot");
    expect(accents.length).toBeGreaterThan(0);
    expect(accents.every((f) => f.x < 1.2)).toBe(true); // aimed at the left-wall shelves
    expect(m.state).toBe("ok");
    expect(d.rationale[0]).toMatch(/Bright steel showroom/);
  });

  it("linear profiles stay within the Neuhom standard across room types", () => {
    for (const s of ["living_room", "bedroom", "kitchen", "office", "retail"] as const) {
      const p = project({ spaceType: s, requirements: { ...defaultRequirements(s), brief: brief({ concept: "tailored", brightness: "balanced" }) } });
      expect(evaluateDesign(p, generateDesign(p)).state, s).toBe("ok");
    }
  });

  it("other style buttons still override the brief", () => {
    const p = project({ requirements: { ...defaultRequirements("living_room"), brief: brief() } });
    expect(generateDesign(p, "warm_cosy").cct).toBe(2700);
  });

  it("adds a cove and chandelier when the brief asks", () => {
    const p = project({ requirements: { ...defaultRequirements("living_room"), brief: brief({ ambient: "downlights", cove: "yes", decorative: "chandelier", cct: "2700", accent: "spots", accentTarget: "main_wall" }) } });
    const d = generateDesign(p);
    expect(d.fixtures.some((f) => f.type === "cove")).toBe(true);
    expect(d.fixtures.some((f) => f.type === "chandelier")).toBe(true);
  });
});

describe("rule-based brief (no AI)", () => {
  const withVibe = (vibe: string, chips: string[] = [], spaceType: Project["spaceType"] = "living_room") =>
    ruleBrief(project({ spaceType, requirements: { ...defaultRequirements(spaceType), vibe, vibeChips: chips } }));

  it("reads warm and bright vibes", () => {
    expect(withVibe("warm and cosy like a cafe").cct).toBe("2700");
    expect(withVibe("bright and airy").brightness).toBe("bright");
    expect(withVibe("", ["premium"]).concept).toBe("premium_architectural");
  });

  it("uses linear profiles and track for retail", () => {
    const b = withVibe("", ["showroom"], "retail");
    expect(b.ambient).toBe("linear_profiles");
    expect(b.accent).toBe("track");
  });

  it("is always schema-valid", () => {
    expect(briefSchema.safeParse(withVibe("anything at all")).success).toBe(true);
  });
});

describe("cosy bedrooms (real feedback)", () => {
  const cosy = () => {
    const p = project({ spaceType: "bedroom" }, { featureWall: "right", length: { value: ft(12), unknown: false }, width: { value: ft(11), unknown: false } });
    p.requirements = { ...defaultRequirements("bedroom"), vibe: "I want a more cosy look and not so bright room", vibeChips: ["Warm & cosy"] };
    p.requirements.brief = ruleBrief(p);
    return p;
  };

  it("reads 'not so bright' as a wish for soft light", () => {
    const b = cosy().requirements.brief!;
    expect(b.brightness).toBe("soft");
    expect(b.concept).toBe("warm_cosy");
    expect(b.cct).toBe("2700");
  });

  it("uses two downlights at the foot of the bed, none over the pillows", () => {
    const p = cosy();
    const d = generateDesign(p);
    const downs = d.fixtures.filter((f) => f.layer === "ambient" && f.x2 === undefined);
    expect(downs.length).toBe(2);
    // bed wall is on the right: every downlight at least ~2 m out from it
    for (const f of downs) expect(3.66 - f.x).toBeGreaterThan(1.9);
    const m = evaluateDesign(p, d);
    expect(m.density.effective).toBeLessThan(16);
  });
});

describe("named fittings are kept (real feedback: hanging linears)", () => {
  const office = () => {
    const p = project({ spaceType: "office" }, { rows: [{ kind: "desks", runs: "top_to_bottom", count: 4 }], length: { value: ft(50), unknown: false }, width: { value: ft(40), unknown: false } });
    p.requirements = { ...defaultRequirements("office"), vibe: "I want hanging linears on tables with a more minimal look", vibeChips: ["Clean & minimal"] };
    return p;
  };

  it("reads 'hanging linears' as suspended linear lights and says so", () => {
    const b = ruleBrief(office());
    expect(b.ambient).toBe("suspended_linears");
    expect(b.honoured).toContain("Hanging linear lights");
    expect(b.concept).toBe("minimal_functional");
  });

  it("overrides an AI look that picked something else", () => {
    const aiLook = brief({ ambient: "linear_profiles" });
    expect(honourAsks(aiLook, "hanging linears over the tables").ambient).toBe("suspended_linears");
    expect(honourAsks(aiLook, "no cove please, warm white").cove).toBe("no");
    expect(honourAsks(aiLook, "no cove please, warm white").cct).toBe("3000");
  });

  it("hangs one linear over each desk row, along the rows, above the desks", () => {
    const p = office();
    p.requirements.brief = { ...ruleBrief(p), concept: "tailored" };
    const d = generateDesign(p, "tailored");
    const runs = d.fixtures.filter((f) => f.type === "linear_profile");
    expect(runs.length).toBe(4);
    for (const f of runs) {
      expect(f.mounting).toBe("suspended");
      expect(f.x).toBeCloseTo(f.x2!, 3); // rows run top to bottom
      expect(f.suspensionLength!).toBeGreaterThan(1);
    }
  });
});

describe("desk groups that run different ways (real feedback)", () => {
  it("hangs each group's linears along that group's desks", () => {
    const p = project({ spaceType: "office" }, {
      length: { value: ft(50), unknown: false }, width: { value: ft(40), unknown: false },
      rows: [
        { kind: "desks", runs: "left_to_right", count: 1, at: { y: "bottom", x: "centre" }, size: "long" },
        { kind: "desks", runs: "top_to_bottom", count: 2, at: { y: "middle", x: "centre" }, size: "short" },
      ],
    });
    p.requirements = { ...defaultRequirements("office"), vibe: "hanging linears over the tables" };
    p.requirements.brief = { ...ruleBrief(p), concept: "tailored" };
    const runs = generateDesign(p, "tailored").fixtures.filter((f) => f.type === "linear_profile");
    expect(runs.length).toBe(3);
    const across = runs.filter((f) => Math.abs(f.y - f.y2!) < 1e-6);
    const away = runs.filter((f) => Math.abs(f.x - f.x2!) < 1e-6);
    expect(across.length).toBe(1);
    expect(away.length).toBe(2);
    // the front desk's light is near the front (bottom) of the plan
    expect(across[0]!.y).toBeGreaterThan(12.19 * 0.6);
  });
});
