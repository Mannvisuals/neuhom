/**
 * PICTURE CHECK — quality control only.
 *
 * Compares what a generated picture shows (read by the AI) with the canonical
 * plan, family by family. It reports differences; it never changes the plan.
 */
import type { RenderReading } from "@/lib/design/fromRender";
import { referenceById } from "@/lib/design/reference";
import type { Design, PlacedFixture } from "@/lib/design/types";

export type Family =
  | "downlights"
  | "surface_lights"
  | "panels"
  | "spots"
  | "wall_washers"
  | "track"
  | "linear"
  | "hanging_linear"
  | "cove"
  | "strips"
  | "pendants"
  | "chandelier"
  | "wall_lights";

const LABEL: Record<Family, [string, string]> = {
  downlights: ["downlight", "downlights"],
  surface_lights: ["surface light", "surface lights"],
  panels: ["panel", "panels"],
  spots: ["spotlight", "spotlights"],
  wall_washers: ["wall washer", "wall washers"],
  track: ["track spot", "track spots"],
  linear: ["linear run", "linear runs"],
  hanging_linear: ["hanging linear", "hanging linears"],
  cove: ["cove", "cove"],
  strips: ["LED strip", "LED strips"],
  pendants: ["pendant", "pendants"],
  chandelier: ["chandelier", "chandeliers"],
  wall_lights: ["wall light", "wall lights"],
};

export function planFamily(f: PlacedFixture): Family {
  switch (f.type) {
    case "recessed_downlight":
      return "downlights";
    case "surface_downlight":
      return f.layer === "accent" ? "spots" : "surface_lights";
    case "panel":
      return "panels";
    case "cob_spot":
      return referenceById(f.referenceId ?? "")?.role === "wallwash" ? "wall_washers" : "spots";
    case "track_spot":
      return "track";
    case "linear_profile":
      return f.mounting === "suspended" ? "hanging_linear" : "linear";
    case "cove":
      return "cove";
    case "led_strip":
      return "strips";
    case "pendant":
      return "pendants";
    case "chandelier":
      return "chandelier";
    case "wall_light":
      return "wall_lights";
    default:
      return "pendants";
  }
}

const RENDER_FAMILY: Record<RenderReading["fittings"][number]["kind"], Family> = {
  recessed_downlight: "downlights",
  surface_downlight: "surface_lights",
  panel: "panels",
  cob_spot: "spots",
  track_spot: "track",
  surface_spot: "spots",
  linear_profile: "linear",
  suspended_linear: "hanging_linear",
  pendant: "pendants",
  chandelier: "chandelier",
  wall_light: "wall_lights",
  cove: "cove",
  led_strip: "strips",
};

export interface PictureCheckItem {
  family: Family;
  label: string;
  inPlan: number;
  inPicture: number;
  status: "match" | "fewer" | "more" | "not_shown" | "not_in_plan";
  note: string;
}

export interface PictureCheck {
  createdAt: number;
  items: PictureCheckItem[];
  /** true when every planned family is shown in the right number and nothing extra appears */
  consistent: boolean;
}

/** Families that pictures often don't show clearly; a missing one is a note, not a mismatch. */
const OFTEN_HIDDEN = new Set<Family>(["strips", "wall_lights"]);

export function comparePictureWithPlan(design: Design, reading: RenderReading): PictureCheck {
  const plan = new Map<Family, number>();
  for (const f of design.fixtures) {
    const fam = planFamily(f);
    // a cove counts once however many sides it has; other linear fittings count per run
    plan.set(fam, fam === "cove" ? 1 : (plan.get(fam) ?? 0) + 1);
  }
  const picture = new Map<Family, number>();
  for (const g of reading.fittings) {
    const fam = RENDER_FAMILY[g.kind];
    const n = fam === "cove" ? 1 : g.at.length + g.runs.length;
    picture.set(fam, fam === "cove" ? 1 : (picture.get(fam) ?? 0) + n);
  }
  const families = [...new Set([...plan.keys(), ...picture.keys()])];
  const items: PictureCheckItem[] = families.map((family) => {
    const a = plan.get(family) ?? 0;
    const b = picture.get(family) ?? 0;
    const [one, many] = LABEL[family];
    const name = (n: number) => (family === "cove" ? "cove" : `${n} ${n === 1 ? one : many}`);
    let status: PictureCheckItem["status"];
    let note: string;
    if (a === b) {
      status = "match";
      note = family === "cove" ? "Cove shown as planned." : `${name(a)} — as planned.`;
    } else if (a === 0) {
      status = "not_in_plan";
      note = `The picture shows ${name(b)} that ${b === 1 ? "isn't" : "aren't"} in the plan. The plan is unchanged; add ${b === 1 ? "it" : "them"} in Customise if you want ${b === 1 ? "it" : "them"}.`;
    } else if (b === 0) {
      status = "not_shown";
      note = OFTEN_HIDDEN.has(family) ? `${name(a)} in the plan; often hidden in pictures.` : `${name(a)} in the plan, not shown in the picture.`;
    } else if (b < a) {
      status = "fewer";
      note = `Plan has ${name(a)}; the picture shows ${b}.`;
    } else {
      status = "more";
      note = `Plan has ${name(a)}; the picture shows ${b}.`;
    }
    return { family, label: many, inPlan: a, inPicture: b, status, note };
  });
  const consistent = items.every((i) => i.status === "match" || (i.status === "not_shown" && OFTEN_HIDDEN.has(i.family)));
  return { createdAt: Date.now(), items, consistent };
}

