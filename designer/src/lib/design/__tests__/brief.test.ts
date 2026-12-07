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
    accent: "track", accentTarget: "shelves", cove: "no", decorative: "none", extras: ["shelf_strip"], budget: "standard", ceiling: "flat_slab", rationale: ["Neutral white keeps steel looking true"],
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

  it("uses a few small downlights, none over the pillows", () => {
    const p = cosy();
    const d = generateDesign(p);
    const downs = d.fixtures.filter((f) => f.layer === "ambient" && f.x2 === undefined);
    // knowledge base: "a few dimmable downlights off the bed line"
    expect(downs.length).toBeGreaterThanOrEqual(2);
    expect(downs.length).toBeLessThanOrEqual(4);
    // bed wall is on the right: no downlight within 1 m of it
    for (const f of downs) expect(3.66 - f.x).toBeGreaterThan(1.0);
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

describe("panels only for budget schemes (Neuhom rule)", () => {
  const isPanel = (id?: string) => !!id && (id.startsWith("ce-slp") || id.startsWith("ce-sulp") || id.startsWith("ce-cbp"));
  it("never uses panels for standard, premium or modern looks", () => {
    for (const s of ["living_room", "bedroom", "kitchen", "office", "bathroom"] as const) {
      for (const vibe of ["", "premium modern look", "clean minimal"]) {
        const p = project({ spaceType: s });
        p.requirements = { ...defaultRequirements(s), vibe };
        p.requirements.brief = ruleBrief(p);
        expect(generateDesign(p).fixtures.some((f) => isPanel(f.referenceId)), `${s} "${vibe}"`).toBe(false);
      }
    }
  });
  it("allows panels when the client wants an affordable scheme", () => {
    const p = project({ spaceType: "office" });
    p.requirements = { ...defaultRequirements("office"), vibe: "keep it affordable" };
    p.requirements.brief = ruleBrief(p);
    expect(p.requirements.brief.budget).toBe("affordable");
    expect(p.requirements.brief.honoured).toContain("Budget-friendly fittings");
    expect(generateDesign(p).fixtures.some((f) => isPanel(f.referenceId))).toBe(true);
  });
});

describe("2×2 panels are for offices only", () => {
  it("an affordable home never gets 2×2 grid panels", () => {
    for (const s of ["living_room", "bedroom", "kitchen", "dining_room"] as const) {
      const p = project({ spaceType: s }, { length: { value: ft(20), unknown: false }, width: { value: ft(16), unknown: false } });
      p.requirements = { ...defaultRequirements(s), vibe: "budget, panel lights please" };
      p.requirements.brief = ruleBrief(p);
      expect(generateDesign(p).fixtures.some((f) => f.referenceId?.startsWith("ce-cbp")), s).toBe(false);
    }
  });
});

describe("office recommendations by need", () => {
  it("open plan → hanging linears; cabin / meeting → downlights; budget → panels", () => {
    const look = (vibe: string) => {
      const p = project({ spaceType: "office" });
      p.requirements = { ...defaultRequirements("office"), vibe };
      return ruleBrief(p).ambient;
    };
    expect(look("open plan workstations")).toBe("suspended_linears");
    expect(look("director's cabin, premium feel")).toBe("downlights");
    expect(look("meeting room")).toBe("downlights");
    expect(look("keep it affordable")).toBe("panels");
  });
});
