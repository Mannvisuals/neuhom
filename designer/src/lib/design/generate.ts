/**
 * DESIGN GENERATION — deterministic.
 *
 * Turns a project into a placed, layered lighting design using the
 * calculation engine. Every quantity, output and position comes from the
 * engine or from explicit placement rules below; nothing comes from AI.
 */
import {
  calculateAccent,
  calculateCove,
  calculateDensityAmbient,
  calculateTask,
  maintenanceFactor,
  DEFAULT_CONFIG,
  type DensityResult,
  type FixtureSpec,
  LUMEN_DENSITY,
  SQFT_PER_M2,
  roomAdjustment,
  type ResolvedRoom,
} from "@/lib/lighting";
import type { Project, Wall, Zone } from "@/lib/project/types";
import { fixtureLabel } from "@/lib/project/options";
import { designInputs } from "./inputs";
import { withGroups } from "./plan";
import { fittingsFor, fittingsOfType, referenceById, type ReferenceFitting } from "./reference";
import type { Application } from "./applications";
import { aimFrom, ceilingAccentFor, incidenceOnWall, requiredBeamLumens, requirement } from "./aim";
import { assumedTarget, headZones, inHeadZone, resolveTargets, targetPoint, type Target } from "./targets";
import { resolvePreferences, type ResolvedPreferences } from "./preferences";
import { canRecess, pointOnWall, resolveProjectRoom, toRoomInput, wallGeometry } from "./room";
import { LAYERS, PLAN_VERSION, type Concept, type Design, type DesignNeed, type FixtureIntent, type Layer, type PlacedFixture } from "./types";

const round = (v: number, dp = 3) => Math.round(v * 10 ** dp) / 10 ** dp;

let idCounter = 0;
export const newId = (prefix = "f") => `${prefix}_${Date.now().toString(36)}${(idCounter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type Draft = Omit<PlacedFixture, "id" | "code">;

function fromReference(ref: ReferenceFitting, layer: Layer, prefs: ResolvedPreferences, pos: { x: number; y: number; x2?: number; y2?: number }, extra: Partial<Draft> = {}): Draft {
  return {
    layer,
    type: ref.type,
    lumens: ref.lumens,
    watts: ref.watts,
    beamAngle: ref.beamAngle,
    cct: prefs.cct,
    cri: prefs.cri,
    mounting: ref.mounting,
    specSource: ref.catalogue ? "product_datasheet" : "generic_reference",
    referenceId: ref.id,
    ipRating: ref.ipRating,
    application: ref.application?.[0],
    ...pos,
    ...extra,
  };
}

const toSpec = (ref: ReferenceFitting): FixtureSpec => ({
  lumens: ref.lumens,
  watts: ref.watts,
  beamAngle: ref.beamAngle,
  mounting: ref.mounting,
  specSource: "generic_reference",
});

/** Assign stable layer codes A1, A2, T1 ... in plan reading order. */
export function assignCodes(drafts: Draft[] | PlacedFixture[]): PlacedFixture[] {
  const counters: Record<Layer, number> = { ambient: 0, task: 0, accent: 0, decorative: 0 };
  return drafts.map((d) => {
    const prefix = LAYERS.find((l) => l.value === d.layer)!.prefix;
    counters[d.layer] += 1;
    return { ...d, id: "id" in d && d.id ? d.id : newId(), code: `${prefix}${counters[d.layer]}` } as PlacedFixture;
  });
}

export function generateDesign(project: Project, concept: Concept = "tailored"): Design {
  const prefs = resolvePreferences(project, concept);
  const room = resolveProjectRoom(project);
  const roomInput = toRoomInput(project);
  const std = DEFAULT_CONFIG.standards[project.spaceType];
  const drafts: Draft[] = [];
  const rationale: string[] = [];
  const wallIp = std.minIpRating;

  if (prefs.lookName) rationale.push(`The look: ${prefs.lookName}.`);

  // ── Intent: every fixture records why it is in the plan ──────────────
  const dimsKnown = [project.space.length, project.space.width].every((d) => d.value !== null && !d.unknown && !d.approx);
  const sizeNote = dimsKnown ? "Room sizes as entered" : "Room sizes estimated — quantities may change";
  const ZONE_NAME: Partial<Record<string, string>> = { living_room: "Seating", bedroom: "Bed area", kitchen: "Kitchen", dining_room: "Dining", bathroom: "Bathroom", office: "Work area", retail: "Sales floor", hospitality: "Guest area", balcony: "Balcony" };
  const roomZone = ZONE_NAME[project.spaceType] ?? "Room";
  const placedZones = project.space.zones ?? [];
  /** how the plan knows about an object: from the user, from the AI reading, or assumed */
  const sourceOf = (...kinds: string[]): "user" | "ai" | "assumed" => {
    const z = placedZones.find((x) => kinds.includes(x.kind));
    if (z) return z.source === "user" ? "user" : "ai";
    return project.space.aiFilled?.includes("featureWall") ? "ai" : "assumed";
  };
  const confidenceFrom = (src: "user" | "ai" | "assumed" | "rule"): FixtureIntent["confidence"] =>
    src === "assumed" ? "low" : dimsKnown && (src === "user" || src === "rule") ? "high" : "medium";
  let tagged = 0;
  /** add a plan rationale line and attach the intent to the fixtures placed since the last call */
  const place = (text: string, intent: { purpose: string; target: string; zone?: string; basis?: string[]; source?: "user" | "ai" | "assumed" | "rule"; need?: string }) => {
    rationale.push(text);
    const basis = [...(intent.basis ?? []), sizeNote];
    for (let i = tagged; i < drafts.length; i++) {
      drafts[i]!.intent = { purpose: intent.purpose, rationale: text, target: intent.target, zone: intent.zone ?? roomZone, confidence: confidenceFrom(intent.source ?? "rule"), basis, origin: "engine", need: intent.need };
    }
    tagged = drafts.length;
  };

  // ── Purpose first: the room's needs, each met with fittings or left out with a reason ──
  const needs: DesignNeed[] = [];
  const need = (n: DesignNeed) => {
    needs.push(n);
    return n.id;
  };
  const mf = maintenanceFactor({ environment: room.environment, dailyHours: std.dailyHours }, DEFAULT_CONFIG).value;
  const fw0 = project.space.featureWall;
  const targets = resolveTargets(project, room);
  // bedrooms: if the photo didn't show the bed, it is assumed on the feature wall (as the downlight layout already does)
  if (project.spaceType === "bedroom" && !targets.some((t) => t.kind === "bed")) targets.push(assumedTarget("bed", fw0, room, `Bed (assumed on the ${fw0} wall)`));
  const heads = headZones(targets, room);
  const recessOk = canRecess(project.space.ceilingType);
  /** note an adjustment on the general-light fixtures (e.g. moved clear of the sofa) */
  const noteAmbient = (text: string) => {
    for (const d of drafts) if (d.layer === "ambient" && d.type !== "cove" && d.intent) d.intent = { ...d.intent, basis: [...d.intent.basis, text] };
  };

  // ── Cove (indirect ambient): sized for its share of the general light ──
  let coveLux = 0;
  let coveLumens = 0;
  const targetLux0 = Math.round(Math.min(std.ambient.max, Math.max(std.ambient.min, std.ambient.target * DEFAULT_CONFIG.brightnessMultiplier[prefs.brightness])));
  if (prefs.cove && room.length > 1.6 && room.width > 1.6) {
    const c = sizeCove(project, room, roomInput, prefs.brightness, targetLux0);
    coveLux = Math.round(c.achievedLux * c.dim);
    coveLumens = c.strip.lumens * c.length * c.dim;
    for (const seg of c.segments) drafts.push(fromReference(c.strip, "ambient", prefs, seg, { dim: c.dim }));
    const id = need({
      id: "cove",
      label: "Soft indirect glow (cove)",
      status: "met",
      reason: `The look calls for a soft ceiling glow and the false ceiling can hide a cove.`,
      application: "cove_indirect",
      quantityReason: `${c.length.toFixed(1)} m on ${c.label}: ${c.why}. ${c.considered} options compared (strip output × which walls); this one gives ${c.achievedLux} lux at full output and meets the ${c.needLux} lux share at about ${Math.round(c.dim * 100)}%.`,
    });
    place(
      `Cove on ${c.label} (${c.length.toFixed(1)} m of ${c.strip.label.toLowerCase()}): about ${c.achievedLux} lux at full output, set to about ${Math.round(c.dim * 100)}% on its dimmer for the ${Math.round(c.share * 100)}% of general light (${c.needLux} lux) a ${prefs.brightness} scheme gives the cove.`,
      {
        purpose: "Soft, indirect glow from the ceiling edge",
        target: "Ceiling (indirect)",
        basis: [
          `Cove share of the ${targetLux0} lux general-light target: ${Math.round(c.share * 100)}% (${prefs.brightness} scheme)`,
          `${c.strip.watts} W/m, ${c.strip.lumens} lm/m; cove utilisation from the room size and a light ceiling`,
          `Recess assumed about 150 mm deep, strip set back from the edge`,
          `Dimmable: about ${Math.round(c.dim * 100)}% for the main scene, 100% available`,
          ...(c.strip.id.includes("12v") ? ["12 V strip: feed runs over about 5 m from both ends"] : []),
        ],
        source: project.space.ceilingType === "false_ceiling" ? "rule" : "assumed",
        need: id,
      },
    );
  }

  // ── Ambient grid — sized by the Neuhom standard (lumens per sq ft) ───
  // The cove is mood light on its own switch and is not counted here, so the
  // room is properly lit with the cove off.
  const targetLux = Math.round(
    Math.min(std.ambient.max, Math.max(std.ambient.min, std.ambient.target * DEFAULT_CONFIG.brightnessMultiplier[prefs.brightness])),
  );
  const candidates = prefs.ambientType === "linear_profile" ? [] : fittingsOfType(prefs.ambientType).filter(
          (r) => r.role !== "spot" && (prefs.allowValue || r.tier !== "value") && (!r.onlyFor || r.onlyFor.includes(project.spaceType) || !!project.requirements.brief?.honoured?.includes("Panel lights")),
        );
  if (project.spaceType === "bathroom" && candidates.some((r) => r.wetOk)) {
    // wet areas: front-closed fittings only (Havelux, Sunflower, Stellar COB)
    for (let k = candidates.length - 1; k >= 0; k--) if (!candidates[k]!.wetOk) candidates.splice(k, 1);
  }
  // A cove is part of the ambient layer ("cove + a few downlights"): count about
  // half its light (indirect, trough losses) so fewer downlights are needed, but
  // keep the room at its minimum with the cove switched off.
  const std0 = LUMEN_DENSITY[project.spaceType];
  const coveDensity = coveLumens > 0 ? (coveLumens * 0.5) / (room.area * SQFT_PER_M2) : 0;
  const baseTarget = Math.min(std0.max, Math.max(std0.min, std0.target * DEFAULT_CONFIG.brightnessMultiplier[prefs.brightness]));
  const ceilingTarget = coveDensity > 0 ? Math.round(Math.max(std0.min, baseTarget - coveDensity) * 10) / 10 : undefined;
  if (prefs.ambientType === "linear_profile") {
    const lp = linearProfileLayout(project, room, prefs);
    drafts.push(...lp.drafts);
    place(lp.rationale, {
      purpose: prefs.ambientSuspended ? "General light hung over the work surfaces" : "General light",
      target: prefs.ambientSuspended ? "Desks / work surfaces below" : "Floor and work surfaces",
      basis: [`Neuhom standard ${LUMEN_DENSITY[project.spaceType].min}–${LUMEN_DENSITY[project.spaceType].max} lm/sq ft`, ...(prefs.ambientSuspended ? ["Hung about 85 cm above the work surface", "Whole 4 ft modules"] : [])],
      source: project.space.rows?.length ? "ai" : "rule",
      need: need({ id: "general", label: "General light", status: "met", reason: `Every room needs even general light: Neuhom standard ${LUMEN_DENSITY[project.spaceType].min}–${LUMEN_DENSITY[project.spaceType].max} lm/sq ft here.`, application: "general_linear", quantityReason: lp.rationale }),
    });
  }
  let best: { ref: ReferenceFitting; result: DensityResult; score: number } | undefined;
  for (const ref of candidates) {
    const result = calculateDensityAmbient({ room: roomInput, fixture: toSpec(ref), brightness: prefs.brightness, targetDensity: ceilingTarget, supportedByIndirect: coveDensity > 0 });
    const score =
      (result.state === "ok" ? 0 : 1000) +
      (result.layout?.tooDense ? 500 : 0) +
      result.quantity * 3 +
      // one big light in the middle of a room is glary and flat; two smaller ones read better
      (result.quantity === 1 && result.areaSqFt > 80 ? 25 : 0) +
      (Math.abs(result.effectiveDensity - result.targetDensity) / result.targetDensity) * 20;
    if (!best || score < best.score) best = { ref, result, score };
  }
  if (best && best.result.layout) {
    const r = best.result;
    for (const p of r.layout!.positions) drafts.push(fromReference(best.ref, "ambient", prefs, p));
    place(
      `${r.quantity} × ${best.ref.label.toLowerCase()} on a ${r.layout!.cols} × ${r.layout!.rows} grid give about ${Math.round(r.effectiveDensity)} lumens per sq ft — the Neuhom standard for this room is ${r.range.min}–${r.range.max}.`,
      {
        purpose: "General light",
        target: "Floor and work surfaces",
        basis: [`Neuhom standard ${r.range.min}–${r.range.max} lm/sq ft${ceilingTarget !== undefined ? ` (cove carries part of it)` : ""}`, `Spacing from the ${best.ref.beamAngle}° beam and ceiling height`],
        need: need({
          id: "general",
          label: "General light",
          status: "met",
          reason: `Every room needs even general light: Neuhom standard ${r.range.min}–${r.range.max} lm/sq ft here.`,
          application: best.ref.application?.[0],
          quantityReason: `${r.quantity} fittings: the fewest of the candidate products that reach about ${Math.round(r.effectiveDensity)} lm/sq ft${ceilingTarget !== undefined ? " with the cove counted at half (the room stays at the minimum with the cove off)" : ""}, spaced for the beam and ceiling height.`,
        }),
      },
    );
  }

  // ── Layout: walls of furniture and fixtures (from the user or the AI reading) ──
  const fw = project.space.featureWall;
  const zones = project.space.zones ?? [];
  /** wall of the first zone of a kind that sits against a wall */
  const zoneWall = (...kinds: Zone["kind"][]): Wall | undefined =>
    zones.find((z) => kinds.includes(z.kind) && z.wall !== "centre")?.wall as Wall | undefined;
  const hasZone = (kind: Zone["kind"]) => zones.some((z) => z.kind === kind);
  const wallName = (w: Wall) => `${w} wall`;

  // ── Task ─────────────────────────────────────────────────────────────
  const req = (id: string) => referenceById(id)!;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  /**
   * A wall-mounted reading light: placed beside `host` (bed / sofa end) and
   * aimed at the reading position. Output and beam are calculated
   * requirements; the product is sourced later.
   */
  const readingLight = (host: Target, side: 1 | -1, o: { lux: number; mountZ: number; readOut: number; readZ: number; label: string }) => {
    const g = wallGeometry(host.wall, room);
    const mountAlong = host.along + side * (host.width / 2 + 0.2);
    if (mountAlong < 0.15 || mountAlong > g.length - 0.15) return undefined;
    const m = pointOnWall(host.wall, room, mountAlong, 0.08);
    const t = pointOnWall(host.wall, room, host.along + side * Math.max(0.2, host.width / 2 - 0.35), o.readOut);
    const d0 = Math.hypot(m.x - t.x, m.y - t.y, o.mountZ - o.readZ);
    // a pool about 50 cm across (book and hands), rounded to 5°
    const beam = Math.min(60, Math.max(20, Math.round(((2 * Math.atan(0.25 / d0)) / (Math.PI / 180)) / 5) * 5));
    const aim = aimFrom({ ...m, z: o.mountZ }, { ...t, z: o.readZ }, beam, { label: o.label, targetWidth: 0.5, estimated: host.positionEstimated || host.sizeEstimated });
    const lm = requiredBeamLumens({ lux: o.lux, distance: aim.distance, beamDeg: beam, incidenceDeg: aim.tiltDeg, mf });
    const rq = requirement(lm, beam, `${o.lux} lux on the book ${aim.distance} m away, ${beam}° beam for a ~50 cm pool (point-source method, maintenance factor ${mf})`);
    return fromReference(req("req-reading"), "task", prefs, m, { lumens: lm, watts: rq.wattsAllowance, beamAngle: beam, requirement: rq, aim });
  };

  for (const kind of prefs.taskKinds) {
    if (kind === "counter_strip") {
      // one strip under the wall cabinets along every counter run (L / U shapes)
      const runs: Wall[] = project.space.counterWalls?.length ? [...new Set(project.space.counterWalls)] : [zoneWall("stove", "sink") ?? fw];
      const opts = fittingsFor("task_strip").filter((o) => o.type === "led_strip" && o.environment === "indoor");
      const longest = Math.max(...runs.map((w) => wallGeometry(w, room).length));
      const treq = calculateTask({ spaceType: "kitchen", taskKey: "counter", kind: "linear_under_cabinet", zoneLength: Math.max(0.6, longest - 0.6), zoneDepth: 0.6 });
      const strip = opts.find((o) => o.lumens >= treq.requiredLumensPerMetre!) ?? opts[opts.length - 1]!;
      for (const w of runs) {
        const g = wallGeometry(w, room);
        const a = pointOnWall(w, room, 0.3, 0.3);
        const b = pointOnWall(w, room, g.length - 0.3, 0.3);
        drafts.push(fromReference(strip, "task", prefs, { x: a.x, y: a.y, x2: b.x, y2: b.y }, { ipRating: "IP20" }));
      }
      place(
        runs.length > 1
          ? `Under-cabinet strips (${strip.lumens} lm/m) along each counter run — ${runs.map(wallName).join(" and ")} — so every worktop is lit without shadows.`
          : `Under-cabinet strip (${strip.lumens} lm/m) along the counter on the ${wallName(runs[0]!)} for shadow-free worktops.`,
        {
          purpose: "Task light on the worktop",
          target: `Kitchen counter${runs.length > 1 ? "s" : ""} (${runs.map(wallName).join(", ")})`,
          zone: "Kitchen",
          basis: ["Knowledge base: under-cabinet light on every counter run", `Counter target 500 lux: needs ${treq.requiredLumensPerMetre} lm/m`],
          source: project.space.counterWalls?.length ? "ai" : sourceOf("stove", "sink"),
          need: need({ id: "counter", label: "Light on the worktops", status: "met", reason: "Cooking needs shadow-free light on every counter; ceiling lights alone leave you in your own shadow.", application: "task_strip", quantityReason: `One strip per counter run (${runs.length}).` }),
        },
      );
    }
    if (kind === "bedside") {
      const bed = targets.find((t) => t.kind === "bed")!;
      const reading = project.requirements.activities.includes("reading");
      const single = bed.width < 1.2;
      const g = wallGeometry(bed.wall, room);
      // a single bed in a corner: one light, on the open side
      const sides: (1 | -1)[] = single ? [bed.along < g.length / 2 ? 1 : -1] : [-1, 1];
      if (reading) {
        const rd = DEFAULT_CONFIG.standards.bedroom.tasks.bedside_reading!;
        const mountZ = r2(Math.max(1.2, bed.top + 0.15));
        const placed = sides.map((sd) => readingLight(bed, sd, { lux: rd.target, mountZ, readOut: 0.55, readZ: 0.85, label: `Book / pillow, ${sd < 0 ? "left" : "right"} side of the bed` })).filter((d): d is Draft => !!d);
        drafts.push(...placed);
        const rq = placed[0]?.requirement;
        place(
          `${placed.length === 1 ? "An adjustable reading light" : "A pair of adjustable reading lights"} beside the headboard on the ${wallName(bed.wall)}, about ${Math.round(mountZ * 100)} cm up and aimed down at the book${rq ? ` (${rq.lumens} lm in a ${rq.beamDeg}° beam)` : ""}, so one person can read without lighting the other's pillow.`,
          {
            purpose: "Bedside reading light",
            target: "Book / pillow (reading position)",
            zone: "Bed area",
            basis: [
              `Reading target ${rd.target} lux (bedroom standard ${rd.min}–${rd.max})`,
              `Mounted just outside the bed, ${Math.round(mountZ * 100)} cm up: light comes over the shoulder, out of the reader's line of sight`,
              "Adjustable head (indoor reading light), on its own switch per side",
              "Sourced on order: output and beam are requirements, product to be selected",
              ...(bed.positionEstimated ? ["Bed position estimated — confirm before fixing points"] : []),
            ],
            source: sourceOf("bed"),
            need: need({ id: "bedside_reading", label: "Bedside reading", status: "met", reason: "Reading in bed was asked for: it needs focused light on the book, not more room light.", application: "reading_light", quantityReason: single ? "One: a single bed with one open side." : "One per side of a double bed, switched separately." }),
          },
        );
      } else {
        // asked for bedside lights but not for reading: a soft decorative glow
        const mountZ = r2(Math.max(1.25, bed.top + 0.25));
        for (const sd of sides) {
          const along = bed.along + sd * (bed.width / 2 + 0.25);
          if (along < 0.15 || along > g.length - 0.15) continue;
          const m = pointOnWall(bed.wall, room, along, 0.08);
          const rq = requirement(200, undefined, "Decorative glow: about 200 lm, diffused, so it reads as a soft glow and stays below the general light");
          drafts.push(fromReference(req("req-sconce"), "decorative", prefs, m, { lumens: rq.lumens, watts: rq.wattsAllowance, beamAngle: 120, requirement: rq }));
        }
        place(`Soft decorative wall sconces either side of the headboard, about ${Math.round(mountZ * 100)} cm up, for a warm glow at bedtime.`, {
          purpose: "Decorative bedside glow",
          target: "Wall beside the headboard",
          zone: "Bed area",
          basis: ["Bedside lights were asked for, without reading: a diffused sconce, not a reading spot", "Shaded source: no glare at pillow height", "Sourced on order"],
          source: sourceOf("bed"),
          need: need({ id: "bedside_decorative", label: "Bedside glow", status: "met", reason: "Bedside lights were asked for (no reading requirement).", application: "decorative_sconce", quantityReason: single ? "One, on the open side." : "One per side." }),
        });
      }
    }
    if (kind === "reading_wall") {
      const rd = DEFAULT_CONFIG.standards[project.spaceType].tasks.reading ?? { target: 300, min: 300, max: 500 };
      const sofa = targets.find((t) => t.kind === "sofa");
      let host: Target;
      if (sofa) host = sofa;
      else {
        // a wall next to the feature wall, avoiding windows: an assumed reading chair
        const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;
        const adjacent: Wall[] = fw === "top" || fw === "bottom" ? ["left", "right"] : ["top", "bottom"];
        const windows = project.space.windows;
        const side = adjacent.find((w) => !windows.includes(w)) ?? (!windows.includes(opposite[fw]) ? opposite[fw] : adjacent[0]!);
        host = assumedTarget("sofa", side, room, `Reading chair (assumed on the ${side} wall)`);
        host.width = 0.9;
      }
      const d = readingLight(host, 1, { lux: rd.target, mountZ: 1.4, readOut: 0.5, readZ: 0.75, label: sofa ? "Book at the end of the sofa" : "Book at the reading chair" });
      if (d) {
        drafts.push(d);
        place(`An adjustable reading light on the ${wallName(host.wall)} beside the ${sofa ? "end of the sofa" : "reading chair"}, about 140 cm up, aimed at the book (${d.requirement!.lumens} lm, ${d.requirement!.beamDeg}° beam).`, {
          purpose: "Reading light",
          target: sofa ? "Book at the sofa end" : "Book at the reading chair",
          zone: "Seating",
          basis: [`Reading target ${rd.target} lux`, "Above and beside the seated head, out of the line of sight", "Sourced on order: output and beam are requirements", ...(sofa ? [] : ["Chair position assumed — confirm"])],
          source: sofa ? sourceOf("sofa") : "assumed",
          need: need({ id: "reading", label: "Reading corner", status: "met", reason: "Reading was asked for.", application: "reading_light", quantityReason: "One, at the reading seat." }),
        });
      }
    }
    if (kind === "table_pendant") {
      const count = room.length >= 3.6 ? 2 : 1;
      const tableLux = DEFAULT_CONFIG.standards.dining_room.tasks.table?.target ?? 300;
      // lumen method over a 1.8 × 0.9 m table, pendant ~75 cm above it (utilisation ~0.5)
      const lm = Math.ceil((tableLux * 1.8 * 0.9) / (0.5 * mf) / count / 10) * 10;
      const rq = requirement(lm, undefined, `${tableLux} lux on a 1.8 × 0.9 m table from ${count} pendant${count > 1 ? "s" : ""} about 75 cm above it (lumen method, utilisation 0.5, maintenance factor ${mf})`);
      const drop = Math.max(0.3, room.ceilingHeight - 0.75 - 1.5);
      // over the table: centre of the room, or 0.9 m out from the wall it stands against
      const tw = zoneWall("dining_table");
      const centre = tw ? pointOnWall(tw, room, wallGeometry(tw, room).length / 2, 0.9) : { x: room.length / 2, y: room.width / 2 };
      const alongX = !tw || tw === "top" || tw === "bottom";
      for (let i = 0; i < count; i++) {
        const off = count === 1 ? 0 : (i - 0.5) * 0.8;
        drafts.push(fromReference(req("req-pendant"), "task", prefs, alongX ? { x: centre.x + off, y: centre.y } : { x: centre.x, y: centre.y + off }, { suspensionLength: round(drop, 2), lumens: lm, watts: rq.wattsAllowance, beamAngle: 90, requirement: rq }));
      }
      place(`${count === 1 ? "A pendant" : "Two pendants"} hung about 75 cm above the table for a focused pool of light (${lm} lm each).`, {
        purpose: "Light on the dining table",
        target: "Dining table",
        zone: "Dining",
        basis: ["Bottom of pendant ~75 cm above the table", "Dimmable", "Sourced on order: output is a requirement"],
        source: sourceOf("dining_table"),
        need: need({ id: "table", label: "Light on the dining table", status: "met", reason: "Meals need a focused pool of light on the table.", application: "task_pendant", quantityReason: count === 1 ? "One for a room under 3.6 m long." : "Two, 80 cm apart, to cover a table in a room 3.6 m or longer." }),
      });
    }
    if (kind === "mirror") {
      const w = zoneWall("vanity") ?? fw;
      const g = wallGeometry(w, room);
      const areq = calculateAccent({ spaceType: "bathroom", ambientLux: 300, ratio: 1, distance: 0.6, incidenceAngleDeg: 0, beamAngle: 110, maintenanceFactor: mf });
      const rq = requirement(areq.requiredLumens, undefined, `About 300 lux on the face from 0.6 m, light from both sides (maintenance factor ${mf})`);
      // light the face from both sides of the mirror, not from above (no shadows under eyes and nose)
      const half = Math.min(0.45, g.length / 2 - 0.15);
      for (const off of [-half, half]) drafts.push(fromReference(req("req-mirror"), "task", prefs, pointOnWall(w, room, g.length / 2 + off, 0.05), { ipRating: wallIp ?? "IP44", lumens: rq.lumens, watts: rq.wattsAllowance, beamAngle: 120, requirement: rq }));
      place(`Two lights either side of the mirror on the ${wallName(w)}, at face height, so the face is lit evenly without shadows.`, {
        purpose: "Light on the face at the mirror",
        target: "Mirror / vanity",
        zone: "Vanity",
        basis: ["Knowledge base: light the face from both sides, not from above", "Sourced on order: output is a requirement"],
        source: sourceOf("vanity"),
        need: need({ id: "mirror", label: "Light at the mirror", status: "met", reason: "Grooming needs even light on the face.", application: "mirror_light", quantityReason: "Two: one each side of the mirror, so neither side of the face is in shadow." }),
      });
    }
  }

  // Desk or study table: a focused light above it
  const desk = zoneWall("desk");
  if (desk && project.spaceType !== "office") {
    const g = wallGeometry(desk, room);
    const pool = fittingsFor("task_downlight").filter((o) => o.mounting === (recessOk ? "recessed" : "surface"));
    const ref = pool.find((o) => o.lumens >= 600) ?? pool[0]!;
    drafts.push(fromReference(ref, "task", prefs, pointOnWall(desk, room, g.length / 2, 0.6), { application: "task_downlight" }));
    place(`A focused light above the desk on the ${wallName(desk)}.`, {
      purpose: "Task light on the desk",
      target: "Desk",
      zone: "Work corner",
      basis: ["Desk target 500 lux, low glare", "60 cm out from the wall: in front of the person, so no shadow on the page"],
      source: sourceOf("desk"),
      need: need({ id: "desk", label: "Light on the desk", status: "met", reason: "A desk was found in the room.", application: "task_downlight", quantityReason: "One, over the desk." }),
    });
  }

  // Bedrooms: wardrobe and walkway are considered, not added by default
  if (project.spaceType === "bedroom") {
    if (targets.some((t) => t.kind === "wardrobe"))
      need({ id: "wardrobe", label: "Wardrobe", status: "not_needed", reason: "Wardrobe interior light belongs to the joinery (a door-switched strip inside): specify it with the wardrobe maker. The general light lights the wardrobe front." });
    need({ id: "circulation", label: "Walkway", status: "not_needed", reason: "The general light already covers the path from the door to the bed; no separate walkway light needed." });
  }

  // ── Bedrooms: no downlight over the pillows ─────────────────────────
  if (project.spaceType === "bedroom") keepOffBed(drafts, zoneWall("bed") ?? fw, room);
  // ── Living rooms: no downlight above the sofa line / TV viewing seat ─
  if (project.spaceType === "living_room") {
    const OPP = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;
    const sofaWall = zoneWall("sofa") ?? OPP[zoneWall("tv") ?? fw];
    const before = drafts.filter((d) => d.layer === "ambient" && d.x2 === undefined).map((d) => `${d.x},${d.y}`).join();
    clearOfRow(drafts, sofaWall, room, Math.min(1.4, (sofaWall === "top" || sofaWall === "bottom" ? room.width : room.length) / 2));
    if (before !== drafts.filter((d) => d.layer === "ambient" && d.x2 === undefined).map((d) => `${d.x},${d.y}`).join())
    {
      const t = `Downlights kept clear of the sofa on the ${wallName(sofaWall)}, so nobody sitting there looks straight into one.`;
      rationale.push(t);
      noteAmbient(t);
    }
  }
  // ── Ceiling fan: keep downlights out of the blade sweep (strobing) ───
  const fan = project.space.ceilingFan ?? ["living_room", "bedroom", "dining_room"].includes(project.spaceType);
  if (fan && avoidFan(drafts, room, 0.9, heads)) {
    const t = `Downlights kept out of the ceiling fan's sweep${project.space.ceilingFan === undefined ? " (fan assumed at the centre)" : ""}, so the blades don't flicker the light.`;
    rationale.push(t);
    noteAmbient(t);
  }

  // ── Accent: only where there is something to light ─────────────────
  // Purpose first: find the targets (artwork, the TV / feature wall, display),
  // then the fitting that suits each, then its position from the target, then
  // the aim. No target → no directional light.
  const HOMES = ["living_room", "bedroom", "dining_room", "custom"];
  const commercial = !HOMES.includes(project.spaceType) && project.spaceType !== "kitchen" && project.spaceType !== "bathroom";
  const accentLux = Math.max(targetLux, 50) * std.accentRatio.target;
  const brief = project.requirements.brief;
  const wantsArt = prefs.accent || brief?.accentTarget === "artwork";
  // fittings the user named win over the look's defaults
  const askedTrack = !!brief?.honoured?.includes("Track lights");
  const askedSpots = !!brief?.honoured?.includes("Spotlights");
  const accentProducts = (): ReferenceFitting[] =>
    askedTrack && !commercial
      ? fittingsFor("track_accent", { space: project.spaceType })
      : commercial && (prefs.accentType === "track_spot" || askedTrack)
      ? (() => {
          // shops and showrooms: the Axis track family (Neuhom default) when the space allows it
          const t = fittingsFor("track_accent", { space: project.spaceType });
          const own = t.filter((o) => o.onlyFor);
          return own.length ? own : t;
        })()
      : !recessOk && commercial
        ? fittingsFor("track_accent", { space: project.spaceType })
        : recessOk
        ? fittingsFor("accent_spot").filter((o) => o.mounting === "recessed")
        : fittingsFor("accent_spot").filter((o) => o.mounting === "surface");
  const lit = new Set<Wall>();

  // Artwork: each piece gets its own light, aimed at it
  const artworks = targets.filter((t) => t.kind === "artwork");
  if (artworks.length && !wantsArt)
    need({ id: "artwork", label: "Artwork", status: "not_needed", reason: "This look keeps to essentials: the artwork is lit by the general light. Ask for accent lighting to light it on its own." });
  for (const [i, art] of artworks.entries()) {
    if (!wantsArt) break;
    const est = art.positionEstimated || art.sizeEstimated;
    const pool = accentProducts();
    // one beam covers up to ~1 m; wider pieces get two, aimed at each half
    const offsets = art.width > 1.1 ? [-art.width / 4, art.width / 4] : [0];
    const spots: Draft[] = [];
    let fail: string | undefined;
    for (const off of offsets) {
      let placed = false;
      for (const prod of pool) {
        const pos = ceilingAccentFor(art, room, heads, prod, off);
        if ("fail" in pos) {
          fail = pos.fail;
          break;
        }
        const lm = requiredBeamLumens({ lux: accentLux, distance: pos.aim.distance, beamDeg: prod.beamAngle, incidenceDeg: incidenceOnWall(pos.aim, art.wall), mf });
        if (prod.lumens < lm && prod !== pool[pool.length - 1]) continue;
        spots.push(fromReference(prod, "accent", prefs, { x: pos.x, y: pos.y }, { aim: { ...pos.aim, targetWidth: r2(art.width / offsets.length) }, application: prod.application?.[0] }));
        placed = true;
        break;
      }
      if (!placed) break;
    }
    const nid = `artwork${artworks.length > 1 ? `_${i + 1}` : ""}`;
    if (spots.length === offsets.length) {
      drafts.push(...spots);
      const a0 = spots[0]!.aim!;
      place(
        `${spots.length === 1 ? "An adjustable spot" : "Two adjustable spots"} aimed at the ${art.label.toLowerCase()} on the ${wallName(art.wall)}: ${a0.tiltDeg}° from vertical, ${a0.distance} m away, a ${a0.spreadM} m beam on a ${r2(art.width)} m wide piece${spots.some((sp) => sp.aim && sp.aim.coverage === "partial") ? " (partly covered — a wider beam on order would cover it fully)" : ""}.`,
        {
          purpose: "Accent light on the artwork",
          target: art.label,
          zone: "Artwork",
          basis: [
            `${std.accentRatio.target}:1 over the general light: about ${Math.round(accentLux)} lux on the piece`,
            "Positioned from the artwork: about 30° off vertical (knowledge base), clear of anyone's head",
            `${spots[0]!.referenceId ? referenceById(spots[0]!.referenceId)!.label : ""}, ${spots[0]!.beamAngle}° beam`,
            ...(est ? ["Artwork position / size estimated from the photo — confirm before fixing the ceiling points"] : []),
          ],
          source: art.source === "user" ? "user" : "ai",
          need: need({ id: nid, label: `Light the ${art.label.toLowerCase()}`, status: est ? "needs_info" : "met", reason: est ? "Lit as planned, but the artwork's exact position and size were estimated from the photo: confirm them so the spot can be aimed precisely." : "Artwork was identified and the look calls for accent light.", application: spots[0]!.application, quantityReason: offsets.length > 1 ? `Two: the piece (${r2(art.width)} m) is wider than one beam covers.` : "One: a single beam covers the piece." }),
        },
      );
      lit.add(art.wall);
      continue;
    }
    // no valid ceiling position: a picture light mounted on the wall above the piece
    const g = wallGeometry(art.wall, room);
    const n = art.width > 1.6 ? 2 : 1;
    const mz = r2(Math.min(room.ceilingHeight - 0.1, art.top + 0.12));
    const lm = Math.ceil((accentLux * art.width * (art.top - art.bottom)) / (0.6 * mf) / n / 10) * 10;
    for (let k = 0; k < n; k++) {
      const along = Math.min(g.length - 0.2, Math.max(0.2, art.along + (n === 1 ? 0 : (k - 0.5) * (art.width / 2))));
      const m = pointOnWall(art.wall, room, along, 0.05);
      const tp = targetPoint(art, room, n === 1 ? 0 : (k - 0.5) * (art.width / 2));
      const aim = aimFrom({ ...m, z: mz }, tp, 0, { label: art.label, targetWidth: art.width / n, estimated: est });
      const rq = requirement(lm, undefined, `${Math.round(accentLux)} lux over a ${r2(art.width)} × ${r2(art.top - art.bottom)} m piece (${std.accentRatio.target}:1 over the general light), picture-light utilisation ~0.6, maintenance factor ${mf}`);
      drafts.push(fromReference(req("req-picture"), "accent", prefs, m, { lumens: lm, watts: rq.wattsAllowance, beamAngle: 0, requirement: rq, aim: { ...aim, coverage: "covers" } }));
    }
    place(`A picture light mounted just above the ${art.label.toLowerCase()} on the ${wallName(art.wall)} (about ${Math.round(mz * 100)} cm up), because a ceiling spot can't light it properly: ${fail}.`, {
      purpose: "Accent light on the artwork",
      target: art.label,
      zone: "Artwork",
      basis: [`${std.accentRatio.target}:1 over the general light: about ${Math.round(accentLux)} lux on the piece`, "Picture light: lights the piece from just above, no glare to anyone below", "Sourced on order: output is a requirement", ...(est ? ["Artwork position / size estimated from the photo — confirm before wiring"] : [])],
      source: art.source === "user" ? "user" : "ai",
      need: need({ id: nid, label: `Light the ${art.label.toLowerCase()}`, status: est ? "needs_info" : "met", reason: `Artwork identified; ceiling spot ruled out (${fail}).${est ? " Position and size estimated: confirm." : ""}`, application: "picture_light", quantityReason: n === 1 ? "One picture light, about two-thirds the width of the piece." : "Two: the piece is wider than 1.6 m." }),
    });
    lit.add(art.wall);
  }

  // The TV / feature wall: an even wash (homes) or a row of track spots (shops), aimed at the wall itself
  const target = prefs.accentTarget;
  // the user named track or spot lights: they must appear, aimed at the most likely target if the photo didn't show one
  const askedAccent = askedTrack || askedSpots;
  const identified: Wall | undefined =
    target === "shelves"
      ? (zoneWall("shelves") ?? (commercial ? undefined : fw))
      : target === "artwork" || target === "none"
        ? undefined
        : target === "bed"
          ? targets.find((t) => t.kind === "bed")?.wall
          : (zoneWall("tv") ?? fw);
  const washTargets: { wall: Wall; estimated: boolean; fallback?: boolean }[] = [];
  if (identified) washTargets.push({ wall: identified, estimated: false });
  else if (commercial && (target === "shelves" || askedAccent || prefs.accentType === "track_spot")) {
    // a shop or showroom with no display read from the photo: merchandise usually lines the long walls (not window walls)
    const long: Wall[] = room.length >= room.width ? ["top", "bottom"] : ["left", "right"];
    const clear = long.filter((w) => !project.space.windows.includes(w));
    for (const w of clear.length ? clear : long) washTargets.push({ wall: w, estimated: true });
  } else if (askedAccent && !lit.size) washTargets.push({ wall: fw, estimated: true });
  // named fittings that can't go on the first wall (e.g. it would put them over the pillows): try the facing wall, then the sides
  if (askedAccent && washTargets.length) {
    const first = washTargets[0]!.wall;
    const OPPOSITE: Record<Wall, Wall> = { top: "bottom", bottom: "top", left: "right", right: "left" };
    const sides: Wall[] = first === "top" || first === "bottom" ? ["left", "right"] : ["top", "bottom"];
    for (const w of [OPPOSITE[first], ...sides]) if (!washTargets.some((t) => t.wall === w)) washTargets.push({ wall: w, estimated: true, fallback: true });
  }
  const multi = washTargets.filter((t) => !t.fallback).length > 1;
  for (const { wall: washTarget, estimated: estWall, fallback } of washTargets) {
  if (fallback && lit.size) break;
  if (prefs.accent && !lit.has(washTarget)) {
    const awg = wallGeometry(washTarget, room);
    const wallWhat = zones.find((z) => (z.kind === "tv" || z.kind === target) && z.wall === washTarget)?.label ?? (project.spaceType === "bedroom" ? "Wall behind the bed" : commercial ? (estWall ? "Display wall (assumed)" : "Display wall") : estWall ? "Feature wall (assumed)" : `Feature wall`);
    const washer = recessOk && HOMES.includes(project.spaceType) && !askedAccent ? fittingsFor("wall_wash")[0] : undefined;
    const prods = washer ? [washer] : accentProducts();
    const drop = Math.max(0.6, room.ceilingHeight - 1.5);
    const offset = round(Math.min(1.0, Math.max(0.5, drop * Math.tan(Math.PI / 6))), 2);
    const n = Math.max(2, Math.round((awg.length - 0.3) / 1.2));
    const aimZ = washer ? room.ceilingHeight * 0.45 : 1.5;
    const rows: Draft[] = [];
    const skipped: string[] = [];
    for (let k = 0; k < n; k++) {
      const along = ((k + 0.5) * awg.length) / n;
      const p = pointOnWall(washTarget, room, along, offset);
      const hz = inHeadZone(p, heads);
      if (hz) {
        skipped.push(hz.label);
        continue;
      }
      const tp = pointOnWall(washTarget, room, along, 0.02);
      const prod = prods.find((o) => o.lumens >= requiredBeamLumens({ lux: accentLux, distance: Math.hypot(offset, room.ceilingHeight - aimZ), beamDeg: o.beamAngle, incidenceDeg: 60, mf })) ?? prods[prods.length - 1]!;
      // a wash should join up along the wall (coverage = its share of the wall); a row of spots accents, it doesn't have to
      const aim = aimFrom({ ...p, z: room.ceilingHeight }, { ...tp, z: aimZ }, prod.beamAngle, { label: wallWhat, targetWidth: washer ? awg.length / n : undefined, estimated: estWall });
      rows.push(fromReference(prod, "accent", prefs, p, { aim, application: prod.application?.[0] }));
    }
    const enough = rows.length >= 2 && rows.length >= Math.ceil(n * 0.7);
    if (enough) {
      drafts.push(...rows);
      clearOfRow(drafts, washTarget, room, offset + 0.6);
      const prod = referenceById(rows[0]!.referenceId!)!;
      const kindTxt = washer ? "wall washers" : prod.type === "track_spot" ? "track spots" : "adjustable spots";
      place(
        `${rows.length} ${kindTxt} ${Math.round(offset * 100)} cm from the ${wallName(washTarget)} (${wallWhat.toLowerCase()}), aimed ${rows[0]!.aim!.tiltDeg}° from vertical at the wall${washer ? " for one even wash" : ""}${skipped.length ? `; ${skipped.length} position${skipped.length > 1 ? "s" : ""} ${skipped[0]} left out` : ""}.`,
        {
          purpose: washer ? "Even wash of light down the feature wall" : "Accent light on the display wall",
          target: wallWhat,
          zone: commercial ? "Display" : roomZone,
          basis: [`${Math.round(offset * 100)} cm from the wall, aimed ~30° (knowledge base: offset ≈ 0.58 × (H − 1.6))`, `${std.accentRatio.target}:1 over the general light`, prod.catalogue ? `${prod.catalogue.code}, ${prod.beamAngle}° beam` : `${prod.beamAngle}° beam`],
          source: zones.some((z) => z.wall === washTarget && (z.kind === "tv" || z.kind === target)) ? sourceOf("tv", target) : sourceOf("tv", "artwork"),
          need: need({ id: multi || fallback ? `feature_wall-${washTarget}` : "feature_wall", label: washer ? "Wash the feature wall" : `Light the display wall${multi ? ` (${wallName(washTarget)})` : ""}`, status: estWall ? "needs_info" : "met", reason: estWall ? `${askedAccent ? `You asked for ${prods[0]!.type === "track_spot" ? "track lights" : "spotlights"}` : "The look calls for accent light"}, but the photo didn't show where the ${commercial ? "merchandise" : "feature"} is, so the ${wallName(washTarget)} is assumed: confirm which walls hold the ${commercial ? "display" : "feature"} so the lights can be aimed precisely.` : `The look calls for accent light and the ${wallName(washTarget)} is the ${wallWhat.toLowerCase()}.`, application: rows[0]!.application, quantityReason: `${rows.length} at about ${(awg.length / n).toFixed(1)} m spacing along a ${awg.length.toFixed(1)} m wall${skipped.length ? `, minus ${skipped.length} that would sit ${skipped[0]}` : ""}.` }),
        },
      );
      lit.add(washTarget);
    } else {
      need({ id: multi || fallback ? `feature_wall-${washTarget}` : "feature_wall", label: "Wash the feature wall", status: "not_needed", reason: `Washing the ${wallName(washTarget)} would put fittings ${skipped[0] ?? "where they don't fit"}; without them the wash would be patchy, so it is left out.` });
    }
  }
  }
  if (prefs.accent && !lit.size && !needs.some((x) => x.id.startsWith("artwork") || x.id.startsWith("feature_wall")))
    need({ id: "accent", label: "Accent light", status: "not_needed", reason: "No artwork, display or feature wall was identified to highlight, so no spotlights: a spot needs something to light." });

  // Open shelves with display: a slim strip along their front edge
  const shelves = zoneWall("shelves");
  if (shelves && hasZone("shelves") && prefs.shelfStrip && prefs.concept !== "minimal_functional") {
    const g = wallGeometry(shelves, room);
    const opts = fittingsFor("display_strip").filter((o) => o.environment === "indoor");
    const a = pointOnWall(shelves, room, 0.4, 0.15);
    const b = pointOnWall(shelves, room, Math.max(0.8, g.length - 0.4), 0.15);
    drafts.push(fromReference(opts[0]!, "accent", prefs, { x: a.x, y: a.y, x2: b.x, y2: b.y }, { application: "display_strip" }));
    place(`A slim strip along the front of the open shelves on the ${wallName(shelves)} to light what's on display.`, {
      purpose: "Light on the displayed objects",
      target: `Open shelves (${wallName(shelves)})`,
      zone: "Display",
      basis: ["Front edge of the shelves, hidden from view"],
      source: sourceOf("shelves"),
      need: need({ id: "display", label: "Light the display shelves", status: "met", reason: "Open shelves with things on display were identified.", application: "display_strip", quantityReason: "One strip along the shelf run." }),
    });
  }

  // ── Decorative ───────────────────────────────────────────────────────
  const askedDecor = !!project.requirements.brief?.honoured?.some((h) => /chandelier|pendant/i.test(h));
  const fanConfirmed = project.space.ceilingFan === true;
  if (prefs.decorative && fanConfirmed && !askedDecor && project.spaceType !== "dining_room") {
    rationale.push(`No ${fixtureLabel(prefs.decorativeType).toLowerCase()} at the centre: that's where the ceiling fan goes.`);
    need({ id: "centrepiece", label: "Decorative centrepiece", status: "not_needed", reason: "The ceiling fan takes the centre of the ceiling." });
  } else if (prefs.decorative) {
    if (fanConfirmed && project.spaceType !== "dining_room") rationale.push(`The ${fixtureLabel(prefs.decorativeType).toLowerCase()} you asked for sits at the centre, so the ceiling fan needs another spot.`);
    const ref = req(prefs.decorativeType === "pendant" ? "req-deco-pendant" : "req-chandelier");
    const drop = Math.max(0.4, Math.min(0.9, room.ceilingHeight - 2.3));
    const generalLm = drafts.filter((d) => d.layer === "ambient" && d.type !== "cove").reduce((t, d) => t + d.lumens, 0);
    const lm = Math.max(300, Math.ceil((generalLm * 0.2) / 50) * 50);
    const rq = requirement(lm, undefined, `Decorative: about 20% of the general light's output (${Math.round(generalLm)} lm), dimmable, so it sparkles without becoming the main light`);
    drafts.push(fromReference(ref, "decorative", prefs, { x: room.length / 2, y: room.width / 2 }, { suspensionLength: round(drop, 2), lumens: lm, watts: rq.wattsAllowance, beamAngle: 120, requirement: rq }));
    place(`A ${fixtureLabel(prefs.decorativeType).toLowerCase()} as a centrepiece (decorative — not counted towards general light levels).`, {
      purpose: "Decorative centrepiece",
      target: "Room centre",
      basis: ["Decorative layer: not counted in the light level", "Sourced on order: output is a design target", ...(fanConfirmed ? ["Fan to be relocated"] : [])],
      source: askedDecor ? "user" : "rule",
      need: need({ id: "centrepiece", label: "Decorative centrepiece", status: "met", reason: askedDecor ? "You asked for it." : `Part of the ${prefs.lookName ?? concept.replace(/_/g, " ")} look.`, application: ref.application?.[0], quantityReason: "One, at the centre of the room." }),
    });
  }

  if (!prefs.cove && project.space.ceilingType === "false_ceiling" && concept === "tailored" && prefs.types.includes("cove")) {
    rationale.push("Cove lighting was skipped because the room is too small for it.");
  }

  // Kitchens: general light in neutral white (food, safety, cleaning) unless the client
  // named a colour; under-cabinet and shelf strips keep the look's warmer colour.
  const askedColour = concept === "tailored" && !!project.requirements.brief?.honoured?.some((h) => h.startsWith("Light colour"));
  if (project.spaceType === "kitchen" && !askedColour && prefs.cct < 4000) {
    for (const d of drafts) if (d.layer === "ambient") d.cct = 4000;
    rationale.push(`Ceiling lights in neutral white (4000 K) for cooking and cleaning; the strips stay at ${prefs.cct} K for warmth.`);
  }

  return withGroups({
    planVersion: PLAN_VERSION,
    id: newId("d"),
    concept,
    createdAt: Date.now(),
    brightness: prefs.brightness,
    cct: prefs.cct,
    // wet and outdoor spaces: every fitting is specified at the room's minimum IP rating
    fixtures: assignCodes(drafts.map((d) => roundDraft(withCri(std.minIpRating && !d.ipRating ? { ...d, ipRating: std.minIpRating } : d, std.minCri, prefs.cri), room))),
    rationale,
    needs,
    edited: false,
    method: "density",
    inputs: designInputs(project),
  });
}

/**
 * Cove sizing. The cove provides a share of the general-light target that
 * depends on the scheme (soft 55%, balanced 35%, bright 20%). Every
 * combination of catalogue cove strip × perimeter (all four walls, the two
 * long walls, three walls leaving out a window wall) is compared by the lux
 * it gives at full output (lumen method, indirect utilisation). The chosen
 * one meets the share on its dimmer at a comfortable setting (~70%), without
 * running nearly off (oversized) or flat out (undersized). Full perimeter is
 * preferred for evenness; partial runs need a reason (shape, window wall).
 */
function sizeCove(project: Project, room: ResolvedRoom, roomInput: ReturnType<typeof toRoomInput>, brightness: string, targetLux: number) {
  const share = brightness === "soft" ? 0.55 : brightness === "bright" ? 0.2 : 0.35;
  const needLux = Math.max(10, Math.round(targetLux * share));
  const inset = 0.25;
  const L = room.length;
  const W = room.width;
  const SEG: Record<Wall, { x: number; y: number; x2: number; y2: number }> = {
    top: { x: inset, y: inset, x2: L - inset, y2: inset },
    right: { x: L - inset, y: inset, x2: L - inset, y2: W - inset },
    bottom: { x: L - inset, y: W - inset, x2: inset, y2: W - inset },
    left: { x: inset, y: W - inset, x2: inset, y2: inset },
  };
  const lenOf = (w: Wall) => (w === "top" || w === "bottom" ? L : W) - 2 * inset;
  const ALL: Wall[] = ["top", "right", "bottom", "left"];
  const longPair: Wall[] = L >= W ? ["top", "bottom"] : ["left", "right"];
  const windows = [...new Set(project.space.windows ?? [])];
  const configs: { walls: Wall[]; label: string; penalty: number; why: string }[] = [{ walls: ALL, label: "all four walls", penalty: 0, why: "an even glow all round" }];
  if (Math.max(L, W) / Math.min(L, W) >= 1.25)
    configs.push({ walls: longPair, label: `the two long walls (${longPair.join(" and ")})`, penalty: 0.2, why: "in a long room the long walls carry the glow; the short ends stay calmer" });
  if (windows.length === 1)
    configs.push({ walls: ALL.filter((w) => w !== windows[0]), label: `three walls (not the ${windows[0]} wall)`, penalty: 0.1, why: `the ${windows[0]} wall has the window, where the curtain pelmet goes` });
  const strips = fittingsFor("cove_indirect");
  let best: { strip: ReferenceFitting; c: (typeof configs)[number]; length: number; achieved: number; dim: number; score: number } | undefined;
  for (const strip of strips)
    for (const c of configs) {
      const length = c.walls.reduce((t, w) => t + lenOf(w), 0);
      const achieved = calculateCove({ room: roomInput, coveLength: length, stripLumensPerMetre: strip.lumens }).achievedLux ?? 0;
      if (achieved <= 0) continue;
      const dim = needLux / achieved;
      let score = c.penalty + Math.abs(Math.min(1, dim) - 0.7) * 0.4;
      if (dim > 1) score += (dim - 1) * 3; // too weak even at full output
      if (dim < 0.3) score += (0.3 - dim) * 4; // would sit nearly off: oversized for the room
      if (strip.id.includes("12v") && Math.max(...c.walls.map(lenOf)) > 5) score += 0.2; // voltage drop on long 12 V runs
      if (brightness === "soft" && strip.id === "ce-cob-strip-12") score -= 0.05; // dot-free COB reads smoothest in a soft scheme
      if (!best || score < best.score) best = { strip, c, length, achieved, dim, score };
    }
  const b = best!;
  return {
    strip: b.strip,
    label: b.c.label,
    why: b.c.why,
    segments: b.c.walls.map((w) => SEG[w]),
    length: round(b.length, 2),
    achievedLux: Math.round(b.achieved),
    needLux,
    share,
    dim: Math.round(Math.min(1, Math.max(0.3, b.dim)) * 20) / 20,
    considered: strips.length * configs.length,
  };
}

function roundDraft(d: Draft, room: ResolvedRoom): Draft {
  const clampX = (v: number) => round(Math.min(room.length, Math.max(0, v)));
  const clampY = (v: number) => round(Math.min(room.width, Math.max(0, v)));
  return {
    ...d,
    x: clampX(d.x),
    y: clampY(d.y),
    ...(d.x2 !== undefined ? { x2: clampX(d.x2) } : {}),
    ...(d.y2 !== undefined ? { y2: clampY(d.y2) } : {}),
  };
}

/**
 * Linear profiles as general light: parallel runs along the room's long
 * side, sized by the Neuhom standard (lumens per sq ft). Chooses the profile
 * output and number of runs that land inside the room's range; shortens the
 * run if even one dim run would be too bright.
 */
function linearProfileLayout(project: Project, room: ResolvedRoom, prefs: ResolvedPreferences) {
  const range = LUMEN_DENSITY[project.spaceType];
  const areaSqFt = room.area * SQFT_PER_M2;
  const adj = roomAdjustment(room, project.space.wallFinish).total;
  const target = Math.min(range.max, Math.max(range.min, range.target * DEFAULT_CONFIG.brightnessMultiplier[prefs.brightness]));
  const required = areaSqFt * target * adj;
  const suspended = !!prefs.ambientSuspended;
  const refs = fittingsOfType("linear_profile", suspended ? "suspended" : "recessed");
  // hanging linears follow the desk / table rows when we know them
  const row = suspended ? project.space.rows?.find((r) => r.kind === "desks" || r.kind === "tables" || r.kind === "counters") : undefined;
  const alongX = row ? row.runs === "left_to_right" : room.length >= room.width;
  const long = alongX ? room.length : room.width;
  const cross = alongX ? room.width : room.length;
  // hanging Linear 50×70 comes in 4 ft (1.22 m) modules: runs are whole modules
  const MODULE = 1.219;
  const fullRun = suspended ? Math.max(1, Math.floor((long - 1.2) / MODULE)) * MODULE : Math.max(0.6, long - 1.0);
  const densityOf = (ref: ReferenceFitting, n: number, run: number) => (n * ref.lumens * run) / areaSqFt / adj;

  let best: { ref: ReferenceFitting; n: number; run: number; dev: number } | undefined;
  const minRuns = row ? Math.max(1, Math.min(20, row.count)) : Math.max(1, Math.ceil(cross / 2.6));
  for (const ref of refs) {
    const maxRuns = row ? minRuns : Math.max(minRuns, Math.ceil(required / (ref.lumens * fullRun)) + 1);
    // fewer runs than the width suggests are allowed (with a small evenness penalty) rather than stub-length runs
    for (let n = row ? minRuns : 1; n <= maxRuns; n++) {
      let run = fullRun;
      // one or two dim runs would still be too bright: shorten them
      if (densityOf(ref, n, run) > range.max * 1.1) {
        // never chop a run to a stub: at least 60% of the room's length
        run = Math.max(1.2, fullRun * 0.6, Math.min(fullRun, required / (ref.lumens * n)));
        if (suspended) run = Math.max(1, Math.round(run / MODULE)) * MODULE;
      }
      const d = densityOf(ref, n, run);
      const inRange = d >= range.min * 0.95 && d <= range.max * 1.1;
      // in range first, then close to target, then fewer runs (cleaner ceiling)
      const dev = (inRange ? 0 : 1000) + Math.abs(d - target) / target + n * 0.15 + Math.max(0, minRuns - n) * 0.5;
      if (!best || dev < best.dev) best = { ref, n, run, dev };
    }
  }
  const { ref, n, run } = best!;
  const drafts: Draft[] = [];
  const start = (long - run) / 2;
  // hang about 85 cm above the desk / table top
  const drop = suspended ? round(Math.min(2, Math.max(0.3, room.ceilingHeight - 0.75 - 0.85)), 2) : undefined;
  for (let i = 0; i < n; i++) {
    const c = round(((i + 0.5) * cross) / n, 3);
    const seg = alongX ? { x: start, y: c, x2: start + run, y2: c } : { x: c, y: start, x2: c, y2: start + run };
    drafts.push(fromReference(ref, "ambient", prefs, seg, drop !== undefined ? { suspensionLength: drop } : {}));
  }
  const d = densityOf(ref, n, run);
  const low = d < range.min * 0.95;
  const what = row ? (row.kind === "desks" ? "desk row" : row.kind === "tables" ? "table" : "counter") : undefined;
  return {
    drafts,
    rationale: suspended
      ? `${n} hanging linear light${n === 1 ? "" : "s"}${what ? `, one over each ${what}` : ""}, ${Math.round(run / MODULE)} × 4 ft module${Math.round(run / MODULE) === 1 ? "" : "s"} each (${run.toFixed(1)} m), hung about ${drop} m below the ceiling (about 85 cm above the ${what ? `${what}s` : "work surface"}).${low ? " Even the brightest runs fall a little short of the standard here; add a run or uplight between rows if the room feels dim." : ""}`
      : `${n} run${n === 1 ? "" : "s"} of ${ref.label.toLowerCase()}, ${run.toFixed(1)} m each, along the length of the room for even, glare-free general light.`,
  };
}

/**
 * Move ambient point fittings that crowd an accent row. The grid is rescaled
 * along the axis away from the wall, so rows stay evenly spaced.
 */
function clearOfRow(drafts: { layer: string; x: number; y: number; x2?: number }[], wall: Wall, room: { length: number; width: number }, minDist: number) {
  const pts = drafts.filter((d) => d.layer === "ambient" && d.x2 === undefined);
  if (pts.length === 0) return;
  const depth = wall === "top" || wall === "bottom" ? room.width : room.length;
  const dist = (d: { x: number; y: number }) => (wall === "top" ? d.y : wall === "bottom" ? room.width - d.y : wall === "left" ? d.x : room.length - d.x);
  const ds = pts.map(dist);
  const lo = Math.min(...ds);
  const hi = Math.max(...ds);
  if (lo >= minDist - 0.15 || minDist >= depth / 2) return;
  for (const d of pts) {
    const nd = hi - lo < 0.01 ? Math.max(lo, Math.min(minDist, depth / 2)) : minDist + ((dist(d) - lo) / (hi - lo)) * (Math.max(hi, minDist) - minDist);
    const v = Math.round(nd * 100) / 100;
    if (wall === "top") d.y = v;
    else if (wall === "bottom") d.y = Math.round((room.width - v) * 100) / 100;
    else if (wall === "left") d.x = v;
    else d.x = Math.round((room.length - v) * 100) / 100;
  }
}

/**
 * Bedrooms: one or two downlights go in a line at the foot of the bed
 * (parallel to the bed wall); bigger grids keep clear of the headboard zone.
 */
function keepOffBed(drafts: { layer: string; x: number; y: number; x2?: number }[], bedWall: Wall, room: { length: number; width: number }) {
  const pts = drafts.filter((d) => d.layer === "ambient" && d.x2 === undefined);
  if (!pts.length) return;
  const alongX = bedWall === "top" || bedWall === "bottom";
  const depth = alongX ? room.width : room.length;
  const span = alongX ? room.length : room.width;
  if (pts.length > 2) {
    clearOfRow(drafts, bedWall, room, Math.min(1.1, depth / 2));
    return;
  }
  // foot of the bed: about 2.3 m out from the bed wall, but never closer than 0.7 m to the opposite wall
  const d = Math.max(Math.min(2.3, depth - 0.7), depth / 2);
  pts.forEach((pt, i) => {
    const along = Math.round((((i + 0.5) * span) / pts.length) * 100) / 100;
    const out = Math.round((bedWall === "top" || bedWall === "left" ? d : depth - d) * 100) / 100;
    if (alongX) {
      pt.x = along;
      pt.y = out;
    } else {
      pt.x = out;
      pt.y = along;
    }
  });
}

/**
 * Push downlights and spots out of a ceiling fan's blade sweep (fan at the
 * room centre). Lights under moving blades strobe. Returns true if any moved.
 */
function avoidFan(
  drafts: { layer: string; x: number; y: number; x2?: number; aim?: unknown }[],
  room: { length: number; width: number },
  radius: number,
  heads: { x1: number; y1: number; x2: number; y2: number }[] = [],
): boolean {
  const cx = room.length / 2;
  const cy = room.width / 2;
  let moved = false;
  for (const d of drafts) {
    // aimed fittings are placed from their target; they are kept, not pushed
    if (d.x2 !== undefined || (d.layer !== "ambient" && d.layer !== "accent") || d.aim) continue;
    const dx = d.x - cx;
    const dy = d.y - cy;
    const r = Math.hypot(dx, dy);
    if (r >= radius) continue;
    const [ux, uy] = r < 0.01 ? (room.length >= room.width ? [1, 0] : [0, 1]) : [dx / r, dy / r];
    // straight out from the fan first; if that lands over a pillow / sofa or on another light, try the other directions
    const dirs = [[ux, uy], [-ux, -uy], [-uy, ux], [uy, -ux]] as const;
    const clearOf = (x: number, y: number) =>
      !heads.some((h) => x >= h.x1 && x <= h.x2 && y >= h.y1 && y <= h.y2) &&
      !drafts.some((o) => o !== d && o.x2 === undefined && (o.layer === "ambient" || o.layer === "accent") && Math.hypot(o.x - x, o.y - y) < 0.6) &&
      x > 0.3 && y > 0.3 && x < room.length - 0.3 && y < room.width - 0.3;
    const pick = dirs.map(([a, b]) => [cx + a * radius, cy + b * radius] as const).find(([x, y]) => clearOf(x, y)) ?? [cx + ux * radius, cy + uy * radius];
    d.x = Math.round(pick[0] * 1000) / 1000;
    d.y = Math.round(pick[1] * 1000) / 1000;
    moved = true;
  }
  return moved;
}

/**
 * Neuhom fittings are CRI 85+ as standard with a 95+ option: use 95 where the
 * room needs 90+ (kitchens, dining, bathrooms, shops), for accent light on art
 * and walls, and for premium looks; 85 elsewhere. Sourced items keep the plan's value.
 */
function withCri<T extends { layer: string; cri: number; referenceId?: string }>(d: T, minCri: number, lookCri: number): T {
  const ref = d.referenceId ? referenceById(d.referenceId) : undefined;
  if (!ref?.catalogue) return d;
  return { ...d, cri: minCri >= 90 || d.layer === "accent" || lookCri >= 95 ? 95 : 85 };
}
