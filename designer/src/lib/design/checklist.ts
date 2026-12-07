/**
 * DESIGN CHECKS — the validation list every plan runs before it is shown
 * (Neuhom lighting knowledge base, Section 11). Each check is computed from
 * the plan itself; nothing here comes from AI.
 */
import { DEFAULT_CONFIG } from "@/lib/lighting";
import type { Project, Wall } from "@/lib/project/types";
import type { DesignMetrics } from "./evaluate";
import { resolveProjectRoom } from "./room";
import { isLinear, type Design } from "./types";

export type CheckStatus = "pass" | "warn" | "fail";
export interface PlanCheck {
  id: string;
  label: string;
  status: CheckStatus;
  note: string;
}

const OPP: Record<Wall, Wall> = { top: "bottom", bottom: "top", left: "right", right: "left" };
const IP_RANK = (ip?: string) => (ip ? Number(ip.replace(/\D/g, "").slice(0, 2)) || 0 : 0);

function distFromWall(f: { x: number; y: number }, w: Wall, L: number, W: number) {
  return w === "top" ? f.y : w === "bottom" ? W - f.y : w === "left" ? f.x : L - f.x;
}

export function checkPlan(p: Project, design: Design, m: DesignMetrics): PlanCheck[] {
  const out: PlanCheck[] = [];
  const room = resolveProjectRoom(p);
  const { length: L, width: W } = room;
  const std = DEFAULT_CONFIG.standards[p.spaceType];
  const zones = p.space.zones ?? [];
  const zoneWall = (k: string) => zones.find((z) => z.kind === k && z.wall !== "centre")?.wall as Wall | undefined;
  const downs = design.fixtures.filter((f) => f.layer === "ambient" && !isLinear(f) && f.type !== "cove");

  // 1. layers
  const layers = new Set(design.fixtures.map((f) => f.layer));
  const needThree = ["living_room", "dining_room", "bedroom"].includes(p.spaceType);
  const need = needThree ? 3 : 2;
  out.push({
    id: "layers",
    label: "Layered light",
    status: layers.size >= need ? "pass" : layers.size >= 2 ? "warn" : "fail",
    note: `${layers.size} of ambient, task, accent and decorative${needThree ? " (3 or more recommended for this room)" : ""}.`,
  });

  // 2. general light
  out.push({
    id: "level",
    label: "General light level",
    status: m.state === "ok" ? "pass" : "warn",
    note: m.method === "density" ? `${m.density.effective} lm/sq ft against the Neuhom standard of ${m.density.min}–${m.density.max}.` : `${m.ambient.achievedLux} lux against ${m.ambient.min}–${m.ambient.max}.`,
  });

  // 3. kitchen counters
  if (p.spaceType === "kitchen") {
    const runs = p.space.counterWalls?.length || 1;
    const strips = design.fixtures.filter((f) => f.type === "led_strip" && f.layer === "task").length;
    out.push({ id: "counter", label: "Under-cabinet light on every counter", status: strips >= runs ? "pass" : "fail", note: `${strips} strip run${strips === 1 ? "" : "s"} for ${runs} counter run${runs === 1 ? "" : "s"}.` });
  }

  // 4. nothing glary above the bed head / sofa line
  if (p.spaceType === "bedroom") {
    const bed = zoneWall("bed") ?? p.space.featureWall;
    const over = downs.filter((f) => distFromWall(f, bed, L, W) < 1.0);
    out.push({ id: "bed", label: "No downlight above the bed head", status: over.length ? "fail" : "pass", note: over.length ? `${over.map((f) => f.code).join(", ")} sit over the pillows.` : "Downlights are clear of the pillows." });
  }
  if (p.spaceType === "living_room") {
    const sofa = zoneWall("sofa") ?? OPP[zoneWall("tv") ?? p.space.featureWall];
    const over = downs.filter((f) => distFromWall(f, sofa, L, W) < 1.2);
    out.push({ id: "sofa", label: "No downlight above the sofa line", status: over.length ? "warn" : "pass", note: over.length ? `${over.map((f) => f.code).join(", ")} sit above the seating.` : "Downlights are clear of the seating." });
  }

  // 5. ceiling fan sweep
  const fan = p.space.ceilingFan ?? ["living_room", "bedroom", "dining_room"].includes(p.spaceType);
  if (fan) {
    const near = design.fixtures.filter((f) => (f.layer === "ambient" || f.layer === "accent") && !isLinear(f) && Math.hypot(f.x - L / 2, f.y - W / 2) < 0.85);
    out.push({
      id: "fan",
      label: "Clear of the ceiling fan",
      status: near.length ? "warn" : "pass",
      note: near.length ? `${near.map((f) => f.code).join(", ")} are inside the blade sweep and may flicker.` : `Downlights sit outside the fan's sweep${p.space.ceilingFan === undefined ? " (fan assumed at the centre)" : ""}.`,
    });
  }

  // 6. one light colour; homes warm
  // one colour for the general light; task / accent strips may be deliberately warmer
  const ambCcts = [...new Set(design.fixtures.filter((f) => f.layer === "ambient" && f.type !== "cove").map((f) => f.cct))];
  const allCcts = [...new Set(design.fixtures.map((f) => f.cct))];
  const spread = ambCcts.length ? Math.max(...ambCcts) - Math.min(...ambCcts) : 0;
  out.push({
    id: "cct",
    label: "One light colour",
    status: spread <= 500 ? "pass" : "warn",
    note: allCcts.length === 1 ? `${allCcts[0]} K throughout.` : spread <= 500 ? `General light ${ambCcts.join(" / ")} K; strips and accents ${allCcts.filter((c) => !ambCcts.includes(c)).join(" / ")} K.` : `${ambCcts.join(" K, ")} K mixed in the general light.`,
  });
  if (p.spaceType === "living_room" || p.spaceType === "bedroom") {
    const asked = design.concept === "tailored" && p.requirements.brief?.honoured?.some((h) => h.startsWith("Light colour"));
    out.push({ id: "warm", label: "Warm light for living and sleeping", status: design.cct <= 3000 || asked ? "pass" : "warn", note: design.cct <= 3000 ? `${design.cct} K.` : asked ? `${design.cct} K, as you asked.` : `${design.cct} K — 3000 K or warmer is usual here.` });
  }

  // 7. colour rendering
  const lowCri = design.fixtures.filter((f) => f.cri < std.minCri);
  out.push({ id: "cri", label: `Colour rendering ${std.minCri}+`, status: lowCri.length ? "warn" : "pass", note: lowCri.length ? `${lowCri.map((f) => f.code).join(", ")} below CRI ${std.minCri}.` : `All fittings CRI ${std.minCri} or higher.` });

  // 8. IP rating in wet / outdoor spaces
  if (std.minIpRating) {
    const need = IP_RANK(std.minIpRating);
    const low = design.fixtures.filter((f) => IP_RANK(f.ipRating) < need);
    out.push({ id: "ip", label: `${std.minIpRating} or better`, status: low.length ? "warn" : "pass", note: low.length ? `Choose ${std.minIpRating}+ versions of ${low.map((f) => f.code).join(", ")}.` : "All fittings suit the space." });
  }

  // 9. power density
  const lpd = Math.round(m.lpdWPerM2 * 10) / 10;
  out.push({ id: "lpd", label: "Energy use", status: lpd <= 8 ? "pass" : "warn", note: `${lpd} W/m² installed${lpd > 8 ? " — above the usual 3–6 for homes; a softer cove or fewer decorative lights would bring it down" : ""}.` });

  return out;
}
