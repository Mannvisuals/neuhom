/**
 * DESIGN CHECKS — the validation list every plan runs before it is shown
 * (Neuhom lighting knowledge base, Section 11). Each check is computed from
 * the plan itself; nothing here comes from AI.
 */
import { askKept } from "./brief";
import { DEFAULT_CONFIG } from "@/lib/lighting";
import type { Project, Wall } from "@/lib/project/types";
import type { DesignMetrics } from "./evaluate";
import { resolveProjectRoom } from "./room";
import { isLinear, type Design, type PlacedFixture } from "./types";
import { APPLICATIONS, isDirectional, isExteriorApplication, type Application } from "./applications";
import { referenceById } from "./reference";
import { assumedTarget, headZones, inHeadZone, resolveTargets } from "./targets";
import { pointOnWall } from "./room";

/** pass / warning / fail, or "info": not enough information to decide (e.g. an estimated position to confirm). */
export type CheckStatus = "pass" | "warn" | "fail" | "info";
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

  // 9. power density: installed, and at the plan's dimmer settings (coves)
  const lpd = Math.round(m.lpdWPerM2 * 10) / 10;
  const dimmedW = design.fixtures.reduce((t, f) => t + (isLinear(f) ? f.watts * Math.hypot(f.x2! - f.x, f.y2! - f.y) : f.watts) * (f.dim ?? 1), 0);
  const lpdScene = Math.round((dimmedW / room.area) * 10) / 10;
  out.push({
    id: "lpd",
    label: "Energy use",
    status: lpdScene <= 8 ? "pass" : "warn",
    note:
      lpdScene < lpd
        ? `${lpd} W/m² installed; ${lpdScene} W/m² with the cove at its planned setting${lpdScene > 8 ? " — above the usual 3–6 for homes" : ""}.`
        : `${lpd} W/m² installed${lpd > 8 ? " — above the usual 3–6 for homes; a softer cove or fewer decorative lights would bring it down" : ""}.`,
  });

  out.push(...checkPurpose(p, design, room));

  // what the user named must be in the plan
  const asks = p.requirements.brief?.honoured ?? [];
  if (asks.length) {
    const missing = asks.filter((a) => !askKept(a, design));
    out.push({
      id: "asked",
      label: "What you asked for",
      status: missing.length ? "fail" : "pass",
      note: missing.length ? `Not in the plan: ${missing.join(", ")}.` : `All in the plan: ${asks.join(", ")}.`,
    });
  }
  return out;
}

const codes = (fs: PlacedFixture[]) => fs.map((f) => f.code).join(", ");
const LAYER_OK: Partial<Record<Application, string[]>> = {
  general_downlight: ["ambient", "task"],
  general_linear: ["ambient"],
  general_panel: ["ambient"],
  cove_indirect: ["ambient"],
  reading_light: ["task"],
  task_strip: ["task"],
  task_downlight: ["task", "ambient"],
  task_pendant: ["task"],
  mirror_light: ["task"],
  accent_spot: ["accent"],
  wall_wash: ["accent"],
  track_accent: ["accent"],
  picture_light: ["accent"],
  display_strip: ["accent"],
};

/**
 * Purpose checks: is every fitting the right kind of product for its job,
 * pointed at something real, clear of people's eyes, and there for a reason?
 */
export function checkPurpose(p: Project, design: Design, room: { length: number; width: number; ceilingHeight: number }): PlanCheck[] {
  const out: PlanCheck[] = [];
  const fx = design.fixtures;
  const outdoorSpace = p.spaceType === "balcony";
  const targets = resolveTargets(p, room);
  if (p.spaceType === "bedroom" && !targets.some((t) => t.kind === "bed")) targets.push(assumedTarget("bed", p.space.featureWall, room, "Bed"));
  const heads = headZones(targets, room);

  // 10. indoor / outdoor suitability
  const refOf = (f: PlacedFixture) => (f.referenceId ? referenceById(f.referenceId) : undefined);
  const outdoorOnly = fx.filter((f) => refOf(f)?.environment === "outdoor" && !outdoorSpace);
  const review = fx.filter((f) => !outdoorOnly.includes(f) && refOf(f)?.needsReview);
  out.push({
    id: "environment",
    label: "Indoor products indoors",
    status: outdoorOnly.length ? "fail" : review.length ? "info" : "pass",
    note: outdoorOnly.length
      ? `${codes(outdoorOnly)}: outdoor product${outdoorOnly.length > 1 ? "s" : ""} (${[...new Set(outdoorOnly.map((f) => refOf(f)!.label))].join(", ")}) in an indoor room.`
      : review.length
        ? `${codes(review)}: suitability not established — ${refOf(review[0]!)!.needsReview}.`
        : "Every fitting is an indoor product.",
  });

  // 11. the product suits the job
  const noJob = fx.filter((f) => !f.application);
  const wrong = fx.filter((f) => f.application && (isExteriorApplication(f.application) ? !outdoorSpace : LAYER_OK[f.application] && !LAYER_OK[f.application]!.includes(f.layer)));
  const offJob = fx.filter((f) => f.application && f.referenceId && refOf(f)?.application && !refOf(f)!.application!.includes(f.application));
  const bad = [...new Set([...wrong, ...offJob])];
  out.push({
    id: "application",
    label: "Right kind of fitting for each job",
    status: bad.length ? "fail" : noJob.length ? "info" : "pass",
    note: bad.length
      ? `${codes(bad)}: ${bad.map((f) => `${APPLICATIONS[f.application!].label.toLowerCase()} used as ${f.layer} light`).join("; ")}.`
      : noJob.length
        ? `${codes(noJob)}: job not specified (from an earlier plan or added in the editor) — say what ${noJob.length > 1 ? "they are" : "it is"} for.`
        : "Each fitting is specified for its job (general, reading, accent, wash …).",
  });

  // 12. directional fittings have a target
  const dirTypes = new Set(["cob_spot", "track_spot"]);
  const directional = fx.filter((f) => isDirectional(f.application) || dirTypes.has(f.type) || refOf(f)?.role === "spot");
  const untargeted = directional.filter((f) => !f.aim);
  out.push({
    id: "targets",
    label: "Every spotlight has a target",
    status: untargeted.length ? "fail" : "pass",
    note: untargeted.length
      ? `${codes(untargeted)} ${untargeted.length > 1 ? "have" : "has"} nothing to point at — a directional light needs a target, or it should not be there.`
      : directional.length
        ? `${directional.length} directional fitting${directional.length > 1 ? "s" : ""}, each aimed at ${[...new Set(directional.map((f) => f.aim!.label.toLowerCase()))].join(", ")}.`
        : "No directional fittings in this plan.",
  });

  // 13. aiming: within the product's tilt range, beam covers the target, target position known
  const aimed = fx.filter((f) => f.aim);
  const overTilt = aimed.filter((f) => {
    const max = refOf(f)?.tiltMaxDeg;
    return max !== undefined && f.mounting !== "wall" && f.aim!.tiltDeg > max + 0.5;
  });
  const partial = aimed.filter((f) => f.aim!.coverage === "partial");
  const estimated = aimed.filter((f) => f.aim!.estimated);
  if (aimed.length)
    out.push({
      id: "aiming",
      label: "Aiming",
      status: overTilt.length ? "fail" : partial.length ? "warn" : estimated.length ? "info" : "pass",
      note: overTilt.length
        ? `${codes(overTilt)} would need ${overTilt.map((f) => `${f.aim!.tiltDeg}°`).join(", ")} of tilt — more than the fitting allows (${refOf(overTilt[0]!)!.tiltMaxDeg}°).`
        : partial.length
          ? `${codes(partial)}: the beam (${partial[0]!.aim!.spreadM} m) covers only part of the ${partial[0]!.aim!.targetWidth} m target — choose a wider beam.`
          : estimated.length
            ? `Aimed correctly on the plan, but the target's position or size was estimated from the photo — confirm on site before fixing ${codes(estimated)}.`
            : "Every aimed fitting reaches its target within its tilt range.",
    });

  // 14. glare: nothing directional or downlight-like over the pillows / sofa; reading lights miss the partner's pillow
  const ceilingPoints = fx.filter((f) => !isLinear(f) && f.mounting !== "wall" && f.mounting !== "suspended" && f.type !== "cove");
  const overHeads = ceilingPoints.filter((f) => inHeadZone(f, heads) && (f.layer !== "ambient" || isDirectional(f.application)));
  const readers = fx.filter((f) => f.application === "reading_light" && f.aim);
  const bed = targets.find((t) => t.kind === "bed");
  const blinding = bed
    ? readers.filter((f) => {
        // partner's eye: on the other pillow, lying down — 30 cm out from the headboard wall, 65 cm up
        const other = fx.find((o) => o !== f && o.application === "reading_light" && o.aim);
        if (!other) return false;
        const along = bed.wall === "top" || bed.wall === "bottom" ? other.aim!.x : other.aim!.y;
        const e = pointOnWall(bed.wall, room, along, 0.3);
        const eye = { x: e.x, y: e.y, z: 0.65 };
        const axis = [f.aim!.x - f.x, f.aim!.y - f.y, f.aim!.z - f.aim!.mountZ];
        const toEye = [eye.x - f.x, eye.y - f.y, eye.z - f.aim!.mountZ];
        const cos = (axis[0]! * toEye[0]! + axis[1]! * toEye[1]! + axis[2]! * toEye[2]!) / (Math.hypot(...axis) * Math.hypot(...toEye));
        return (Math.acos(Math.min(1, cos)) * 180) / Math.PI < f.beamAngle / 2 + 5;
      })
    : [];
  if (heads.length || readers.length)
    out.push({
      id: "glare",
      label: p.spaceType === "bedroom" ? "No glare at the bed" : "No glare at the seating",
      status: overHeads.length || blinding.length ? "fail" : bed && heads.length && targets.find((t) => t.kind === "bed")?.positionEstimated ? "info" : "pass",
      note: overHeads.length
        ? `${codes(overHeads)} ${overHeads.length > 1 ? "sit" : "sits"} ${inHeadZone(overHeads[0]!, heads)!.label}, in the line of sight of someone lying or sitting there.`
        : blinding.length
          ? `${codes(blinding)}: the beam reaches the other pillow — narrow it or aim it closer to the wall.`
          : `No spot or downlight ${heads.map((h) => h.label).join(" or ")}${readers.length ? "; reading lights are aimed away from the other pillow" : ""}${bed?.positionEstimated ? " (bed position estimated — confirm)" : ""}.`,
    });

  // 15. artwork coverage
  const arts = targets.filter((t) => t.kind === "artwork");
  for (const art of arts) {
    const onIt = fx.filter((f) => f.aim && f.aim.label === art.label);
    const decided = design.needs?.find((n) => n.id.startsWith("artwork") && n.label.toLowerCase().includes(art.label.toLowerCase()) );
    const leftOut = design.needs?.some((n) => n.id === "artwork" && n.status === "not_needed");
    out.push({
      id: `art-${art.id}`,
      label: `Artwork: ${art.label}`,
      status: onIt.length ? (onIt.some((f) => f.aim!.coverage === "partial") ? "warn" : art.positionEstimated || art.sizeEstimated ? "info" : "pass") : leftOut ? "pass" : "warn",
      note: onIt.length
        ? `Lit by ${codes(onIt)} (${APPLICATIONS[onIt[0]!.application ?? "accent_spot"].label.toLowerCase()})${art.positionEstimated || art.sizeEstimated ? "; size and position estimated from the photo — confirm" : ""}.`
        : leftOut
          ? "Left to the general light in this look (no accent layer)."
          : `Nothing is aimed at it${decided ? "" : " — add a spot or picture light, or confirm it doesn't need one"}.`,
    });
  }

  // 16. mounting positions
  const badMount = fx.filter((f) => {
    if (f.application === "reading_light" && f.aim) return f.aim.mountZ < 1.0 || f.aim.mountZ > 1.7;
    if (f.application === "picture_light" && f.aim) return f.aim.mountZ < f.aim.z;
    if ((f.type === "cob_spot" || f.type === "track_spot") && f.aim) return f.aim.tiltDeg > 60;
    return false;
  });
  if (fx.some((f) => f.mounting === "wall" || f.aim))
    out.push({
      id: "mounting",
      label: "Mounting positions",
      status: badMount.length ? "warn" : "pass",
      note: badMount.length ? `${codes(badMount)}: mounting height or angle outside the usual range for the fitting.` : "Wall lights at a usable height; spots at a sensible angle to their targets.",
    });

  // 17–18. every fitting is there for a reason; quantities are explained
  const needIds = new Set((design.needs ?? []).filter((n) => n.status !== "not_needed").map((n) => n.id));
  const engineNoNeed = design.needs ? fx.filter((f) => f.intent?.origin === "engine" && (!f.intent.need || !needIds.has(f.intent.need))) : [];
  const unexplained = fx.filter((f) => f.intent?.origin === "earlier_version");
  const added = fx.filter((f) => f.intent?.origin === "editor");
  out.push({
    id: "reasons",
    label: "Every fitting has a reason",
    status: engineNoNeed.length ? "fail" : unexplained.length ? "info" : "pass",
    note: engineNoNeed.length
      ? `${codes(engineNoNeed)} ${engineNoNeed.length > 1 ? "are" : "is"} not tied to any need of the room.`
      : unexplained.length
        ? `${codes(unexplained)} come from an earlier version of the plan whose reasons weren't recorded — regenerate to explain them.`
        : `${(design.needs ?? []).filter((n) => n.status !== "not_needed").length} needs, each with its fittings and a reason for the quantity${added.length ? `; ${codes(added)} added by you` : ""}.`,
  });
  const decorative = fx.filter((f) => f.layer === "decorative");
  if (decorative.length) {
    const asked = !!p.requirements.brief?.honoured?.some((h) => /chandelier|pendant|sconce|bedside/i.test(h));
    const many = decorative.length > 2 && room.length * room.width < 20;
    out.push({
      id: "decorative",
      label: "Decorative lights earn their place",
      status: many ? "warn" : "pass",
      note: many ? `${decorative.length} decorative fittings in a ${Math.round(room.length * room.width)} m² room is a lot — keep one statement piece.` : asked ? "Asked for by you." : "Part of the chosen look; not counted in the light level.",
    });
  }
  return out;
}
