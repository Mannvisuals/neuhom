import { describe, expect, it } from "vitest";
import { defaultRequirements, defaultSpace } from "@/lib/project/options";
import type { SpaceType } from "@/lib/lighting";
import type { Project } from "@/lib/project/types";
import { checkPlan } from "../checklist";
import { evaluateDesign } from "../evaluate";
import { generateDesign } from "../generate";

const ft = (v: number) => v / 3.28084;
const proj = (spaceType: SpaceType, space: Partial<Project["space"]> = {}): Project => ({
  id: "p", name: "", spaceType, style: "modern", city: "", kind: "renovation", createdAt: 0, updatedAt: 0, step: "plan", assets: [], analysis: null, design: null, versions: [],
  space: { ...defaultSpace(), length: { value: ft(14), unknown: false }, width: { value: ft(12), unknown: false }, ceilingHeight: { value: ft(10), unknown: false }, ...space },
  requirements: defaultRequirements(spaceType),
});
const run = (p: Project) => {
  const d = generateDesign(p);
  return { d, checks: checkPlan(p, d, evaluateDesign(p, d)) };
};

describe("design checks (knowledge base §11)", () => {
  it("generated plans pass the safety-critical checks", () => {
    for (const s of ["living_room", "bedroom", "kitchen", "bathroom", "dining_room"] as const) {
      const { checks } = run(proj(s));
      for (const id of ["bed", "fan", "counter", "cct", "ip"]) {
        const c = checks.find((x) => x.id === id);
        if (c) expect(c.status, `${s}: ${c.label} — ${c.note}`).toBe("pass");
      }
    }
  });

  it("catches a downlight moved over the pillows", () => {
    const p = proj("bedroom", { featureWall: "top" });
    const { d } = run(p);
    const moved = { ...d, fixtures: d.fixtures.map((f, i) => (i === d.fixtures.findIndex((x) => x.layer === "ambient" && x.x2 === undefined) ? { ...f, y: 0.4 } : f)) };
    const c = checkPlan(p, moved, evaluateDesign(p, moved)).find((x) => x.id === "bed")!;
    expect(c.status).toBe("fail");
  });

  it("flags mixed light colours", () => {
    const p = proj("living_room");
    const { d } = run(p);
    const i0 = d.fixtures.findIndex((f) => f.layer === "ambient" && f.type !== "cove");
    const mixed = { ...d, fixtures: d.fixtures.map((f, i) => (i === i0 ? { ...f, cct: 6500 } : f)) };
    expect(checkPlan(p, mixed, evaluateDesign(p, mixed)).find((x) => x.id === "cct")!.status).toBe("warn");
  });
});
