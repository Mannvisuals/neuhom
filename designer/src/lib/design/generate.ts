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
import { fittingsOfType, referenceById, type ReferenceFitting } from "./reference";
import { resolvePreferences, type ResolvedPreferences } from "./preferences";
import { pointOnWall, resolveProjectRoom, toRoomInput, wallGeometry } from "./room";
import { LAYERS, PLAN_VERSION, type Concept, type Design, type FixtureIntent, type Layer, type PlacedFixture } from "./types";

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
  const place = (text: string, intent: { purpose: string; target: string; zone?: string; basis?: string[]; source?: "user" | "ai" | "assumed" | "rule" }) => {
    rationale.push(text);
    const basis = [...(intent.basis ?? []), sizeNote];
    for (let i = tagged; i < drafts.length; i++) {
      drafts[i]!.intent = { purpose: intent.purpose, rationale: text, target: intent.target, zone: intent.zone ?? roomZone, confidence: confidenceFrom(intent.source ?? "rule"), basis, origin: "engine" };
    }
    tagged = drafts.length;
  };
  /** note an adjustment on the general-light fixtures (e.g. moved clear of the sofa) */
  const noteAmbient = (text: string) => {
    for (const d of drafts) if (d.layer === "ambient" && d.type !== "cove" && d.intent) d.intent = { ...d.intent, basis: [...d.intent.basis, text] };
  };

  // ── Cove (indirect ambient) ──────────────────────────────────────────
  let coveLux = 0;
  let coveLumens = 0;
  if (prefs.cove && room.length > 1.6 && room.width > 1.6) {
    const inset = 0.25;
    const coveLength = 2 * (room.length - 2 * inset) + 2 * (room.width - 2 * inset);
    const req = calculateCove({ room: roomInput, coveLength });
    // a cove needs at least 10 W/m to read as a glow rather than a dotted line
    const options = fittingsOfType("cove").filter((o) => o.watts >= 10);
    const strip = options.find((o) => o.lumens >= req.requiredLumensPerMetre) ?? options[options.length - 1]!;
    const chk = calculateCove({ room: roomInput, coveLength, stripLumensPerMetre: strip.lumens });
    coveLux = chk.achievedLux ?? 0;
    coveLumens = strip.lumens * coveLength;
    const L = room.length - inset;
    const W = room.width - inset;
    for (const seg of [
      { x: inset, y: inset, x2: L, y2: inset },
      { x: L, y: inset, x2: L, y2: W },
      { x: L, y: W, x2: inset, y2: W },
      { x: inset, y: W, x2: inset, y2: inset },
    ]) {
      drafts.push(fromReference(strip, "ambient", prefs, seg));
    }
    place(`Cove lighting (${strip.lumens} lm/m) around the ceiling edge adds about ${coveLux} lux of soft, indirect light.`, {
      purpose: "Soft, indirect glow from the ceiling edge",
      target: "Ceiling (indirect)",
      basis: [`${strip.watts} W/m strip (knowledge base: 10–14 W/m for a soft glow)`, "About half its light counts towards general light", "On its own dimmable switch"],
      source: project.space.ceilingType === "false_ceiling" ? "rule" : "assumed",
    });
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
  for (const kind of prefs.taskKinds) {
    if (kind === "counter_strip") {
      // one strip under the wall cabinets along every counter run (L / U shapes)
      const runs: Wall[] = project.space.counterWalls?.length ? [...new Set(project.space.counterWalls)] : [zoneWall("stove", "sink") ?? fw];
      const opts = fittingsOfType("led_strip");
      const longest = Math.max(...runs.map((w) => wallGeometry(w, room).length));
      const req = calculateTask({ spaceType: "kitchen", taskKey: "counter", kind: "linear_under_cabinet", zoneLength: Math.max(0.6, longest - 0.6), zoneDepth: 0.6 });
      const strip = opts.find((o) => o.lumens >= req.requiredLumensPerMetre!) ?? opts[opts.length - 1]!;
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
        { purpose: "Task light on the worktop", target: `Kitchen counter${runs.length > 1 ? "s" : ""} (${runs.map(wallName).join(", ")})`, zone: "Kitchen", basis: ["Knowledge base: under-cabinet light on every counter run", "Counter target 500 lux"], source: project.space.counterWalls?.length ? "ai" : sourceOf("stove", "sink") },
      );
    }
    if (kind === "bedside") {
      const w = zoneWall("bed") ?? fw;
      const g = wallGeometry(w, room);
      const ref = fittingsOfType("wall_light")[0]!;
      const mid = g.length / 2;
      for (const along of [mid - 1.1, mid + 1.1]) {
        drafts.push(fromReference(ref, "task", prefs, pointOnWall(w, room, Math.max(0.3, Math.min(g.length - 0.3, along)), 0.05)));
      }
      place(`A pair of wall lights either side of the bed on the ${wallName(w)}, for reading without lighting the whole room.`, { purpose: "Bedside reading light", target: "Pillow / reading position", zone: "Bed area", basis: ["One per side, on separate switches"], source: sourceOf("bed") });
    }
    if (kind === "reading_wall") {
      const sofa = zoneWall("sofa");
      let side: Wall;
      let along: number;
      if (sofa) {
        // beside one end of the sofa
        side = sofa;
        along = wallGeometry(sofa, room).length * 0.2;
      } else {
        // a wall next to the feature wall, avoiding windows
        const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;
        const adjacent: Wall[] = fw === "top" || fw === "bottom" ? ["left", "right"] : ["top", "bottom"];
        const windows = project.space.windows;
        side = adjacent.find((w) => !windows.includes(w)) ?? (!windows.includes(opposite[fw]) ? opposite[fw] : adjacent[0]!);
        along = wallGeometry(side, room).length / 2;
      }
      drafts.push(fromReference(fittingsOfType("wall_light")[0]!, "task", prefs, pointOnWall(side, room, along, 0.05)));
      place(sofa ? `A reading light beside the sofa on the ${wallName(sofa)}.` : "A wall light beside the seating for reading.", { purpose: "Reading light", target: "Reading chair / sofa end", zone: "Seating", basis: ["Reading target 300–500 lux at the seat"], source: sofa ? sourceOf("sofa") : "assumed" });
    }
    if (kind === "table_pendant") {
      const count = room.length >= 3.6 ? 2 : 1;
      const opts = fittingsOfType("pendant");
      const req = calculateTask({
        spaceType: "dining_room",
        taskKey: "table",
        kind: "pendant_over_task",
        zoneLength: 1.8,
        zoneDepth: 0.9,
        fixtureLumens: opts[0]!.lumens,
        beamAngle: opts[0]!.beamAngle,
        heightAboveTask: 0.75,
      });
      const ref = (req.quantity ?? 1) > count ? opts[opts.length - 1]! : opts[0]!;
      const drop = Math.max(0.3, room.ceilingHeight - 0.75 - 1.5);
      // over the table: centre of the room, or 0.9 m out from the wall it stands against
      const tw = zoneWall("dining_table");
      const centre = tw ? pointOnWall(tw, room, wallGeometry(tw, room).length / 2, 0.9) : { x: room.length / 2, y: room.width / 2 };
      const alongX = !tw || tw === "top" || tw === "bottom";
      for (let i = 0; i < count; i++) {
        const off = count === 1 ? 0 : (i - 0.5) * 0.8;
        drafts.push(fromReference(ref, "task", prefs, alongX ? { x: centre.x + off, y: centre.y } : { x: centre.x, y: centre.y + off }, { suspensionLength: round(drop, 2) }));
      }
      place(`${count === 1 ? "A pendant" : "Two pendants"} hung about 75 cm above the table for a focused pool of light.`, { purpose: "Light on the dining table", target: "Dining table", zone: "Dining", basis: ["Bottom of pendant ~75 cm above the table", "Dimmable"], source: sourceOf("dining_table") });
    }
    if (kind === "mirror") {
      const w = zoneWall("vanity") ?? fw;
      const g = wallGeometry(w, room);
      const opts = fittingsOfType("wall_light");
      const mf = maintenanceFactor({ environment: room.environment, dailyHours: std.dailyHours }, DEFAULT_CONFIG).value;
      const req = calculateAccent({ spaceType: "bathroom", ambientLux: 300, ratio: 1, distance: 0.6, incidenceAngleDeg: 0, beamAngle: 110, maintenanceFactor: mf });
      const ref = opts.find((o) => o.lumens >= req.requiredLumens) ?? opts[opts.length - 1]!;
      // light the face from both sides of the mirror, not from above (no shadows under eyes and nose)
      const half = Math.min(0.45, g.length / 2 - 0.15);
      for (const off of [-half, half]) drafts.push(fromReference(ref, "task", prefs, pointOnWall(w, room, g.length / 2 + off, 0.05), { ipRating: wallIp ?? "IP44" }));
      place(`Two lights either side of the mirror on the ${wallName(w)}, at face height, so the face is lit evenly without shadows.`, { purpose: "Light on the face at the mirror", target: "Mirror / vanity", zone: "Vanity", basis: ["Knowledge base: light the face from both sides, not from above"], source: sourceOf("vanity") });
    }
  }

  // Desk or study table: a focused light above it
  const desk = zoneWall("desk");
  if (desk && project.spaceType !== "office") {
    const g = wallGeometry(desk, room);
    const ref = fittingsOfType(prefs.ambientType === "panel" ? "recessed_downlight" : prefs.ambientType)[0]!;
    drafts.push(fromReference(ref, "task", prefs, pointOnWall(desk, room, g.length / 2, 0.6)));
    place(`A focused light above the desk on the ${wallName(desk)}.`, { purpose: "Task light on the desk", target: "Desk", zone: "Work corner", basis: ["Desk target 500 lux, low glare"], source: sourceOf("desk") });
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
  if (fan && avoidFan(drafts, room, 0.9)) {
    const t = `Downlights kept out of the ceiling fan's sweep${project.space.ceilingFan === undefined ? " (fan assumed at the centre)" : ""}, so the blades don't flicker the light.`;
    rationale.push(t);
    noteAmbient(t);
  }

  // ── Accent: wall washing the feature wall ────────────────────────────
  const target = prefs.accentTarget;
  const accentWall =
    target === "main_wall"
      ? zoneWall("tv", "artwork") ?? fw
      : (target !== "none" ? zoneWall(target as Zone["kind"]) : undefined) ?? zoneWall("tv", "artwork") ?? fw;
  const awg = wallGeometry(accentWall, room);
  if (prefs.accent && awg.length >= 1.5) {
    const drop = Math.max(0.6, room.ceilingHeight - 1.5);
    const offset = round(Math.min(1.0, Math.max(0.5, drop * Math.tan(Math.PI / 6))), 2);
    const distance = drop / Math.cos(Math.PI / 6);
    const mf = maintenanceFactor({ environment: room.environment, dailyHours: std.dailyHours }, DEFAULT_CONFIG).value;
    const HOMES = ["living_room", "bedroom", "dining_room", "custom"];
    const washWall = HOMES.includes(project.spaceType) && prefs.accentType === "cob_spot" && (target === "main_wall" || target === "tv");
    const usable = fittingsOfType(prefs.accentType).filter((o) => !o.onlyFor || o.onlyFor.includes(project.spaceType));
    // commercial spaces: the Axis track family first (Neuhom default for shops and showrooms)
    const commercialTrack = usable.filter((o) => o.onlyFor);
    const opts = washWall
      ? usable.filter((o) => o.role === "wallwash")
      : (prefs.accentType === "track_spot" && commercialTrack.length ? commercialTrack : usable.filter((o) => !o.onlyFor)).filter((o) => o.role !== "wallwash");
    const pickFor = (beam: number) =>
      calculateAccent({ spaceType: project.spaceType, ambientLux: Math.max(targetLux, 50), distance, incidenceAngleDeg: 60, beamAngle: beam, maintenanceFactor: mf });
    const ref = opts.find((o) => o.lumens >= pickFor(o.beamAngle).requiredLumens) ?? opts[opts.length - 1]!;
    const n = Math.max(2, Math.round(awg.length / 1.2));
    for (let i = 0; i < n; i++) {
      const along = ((i + 0.5) * awg.length) / n;
      drafts.push(fromReference(ref, "accent", prefs, pointOnWall(accentWall, room, along, offset)));
    }
    // keep the general-light grid clear of the wall-washing row: squeeze it away from that wall
    clearOfRow(drafts, accentWall, room, offset + 0.6);
    const what = zones.find((z) => (z.kind === "tv" || z.kind === "artwork" || z.kind === target) && z.wall === accentWall)?.label;
    place(
      `${n} adjustable ${fixtureLabel(prefs.accentType).toLowerCase()}s ${Math.round(offset * 100)} cm from the ${wallName(accentWall)}${what ? ` (${what.toLowerCase()})` : ""}, aimed at about 30°, for a ${std.accentRatio.target}:1 highlight.`,
      {
        purpose: washWall ? "Even wash of light down the feature wall" : "Accent light on the feature",
        target: what ?? `${target === "main_wall" ? "Feature" : target.replace(/_/g, " ")} on the ${wallName(accentWall)}`,
        zone: target === "shelves" ? "Display" : target === "artwork" ? "Artwork" : roomZone,
        basis: [`${Math.round(offset * 100)} cm from the wall, aimed ~30° (knowledge base: offset ≈ 0.58 × (H − 1.6))`, `${std.accentRatio.target}:1 over the general light`, ref.catalogue ? `${ref.catalogue.code}, ${ref.beamAngle}° beam` : `${ref.beamAngle}° beam`],
        source: what ? sourceOf("tv", "artwork", target) : sourceOf("tv", "artwork"),
      },
    );
  }

  // Open shelves with display: a slim strip along their front edge
  const shelves = zoneWall("shelves");
  if (shelves && hasZone("shelves") && prefs.shelfStrip && prefs.concept !== "minimal_functional") {
    const g = wallGeometry(shelves, room);
    const opts = fittingsOfType("led_strip");
    const a = pointOnWall(shelves, room, 0.4, 0.15);
    const b = pointOnWall(shelves, room, Math.max(0.8, g.length - 0.4), 0.15);
    drafts.push(fromReference(opts[0]!, "accent", prefs, { x: a.x, y: a.y, x2: b.x, y2: b.y }));
    place(`A slim strip along the front of the open shelves on the ${wallName(shelves)} to light what's on display.`, { purpose: "Light on the displayed objects", target: `Open shelves (${wallName(shelves)})`, zone: "Display", basis: ["Front edge of the shelves, hidden from view"], source: sourceOf("shelves") });
  }

  // ── Decorative ───────────────────────────────────────────────────────
  const askedDecor = !!project.requirements.brief?.honoured?.some((h) => /chandelier|pendant/i.test(h));
  const fanConfirmed = project.space.ceilingFan === true;
  if (prefs.decorative && fanConfirmed && !askedDecor && project.spaceType !== "dining_room") {
    rationale.push(`No ${fixtureLabel(prefs.decorativeType).toLowerCase()} at the centre: that's where the ceiling fan goes.`);
  } else if (prefs.decorative) {
    if (fanConfirmed && project.spaceType !== "dining_room") rationale.push(`The ${fixtureLabel(prefs.decorativeType).toLowerCase()} you asked for sits at the centre, so the ceiling fan needs another spot.`);
    const ref = fittingsOfType(prefs.decorativeType)[prefs.decorativeType === "pendant" ? 1 : 0]!;
    const drop = Math.max(0.4, Math.min(0.9, room.ceilingHeight - 2.3));
    drafts.push(fromReference(ref, "decorative", prefs, { x: room.length / 2, y: room.width / 2 }, { suspensionLength: round(drop, 2) }));
    place(`A ${fixtureLabel(prefs.decorativeType).toLowerCase()} as a centrepiece (decorative — not counted towards general light levels).`, { purpose: "Decorative centrepiece", target: "Room centre", basis: ["Decorative layer: not counted in the light level", ...(fanConfirmed ? ["Fan to be relocated"] : [])], source: askedDecor ? "user" : "rule" });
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
    edited: false,
    method: "density",
    inputs: designInputs(project),
  });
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
function avoidFan(drafts: { layer: string; x: number; y: number; x2?: number }[], room: { length: number; width: number }, radius: number): boolean {
  const cx = room.length / 2;
  const cy = room.width / 2;
  let moved = false;
  for (const d of drafts) {
    if (d.x2 !== undefined || (d.layer !== "ambient" && d.layer !== "accent")) continue;
    const dx = d.x - cx;
    const dy = d.y - cy;
    const r = Math.hypot(dx, dy);
    if (r >= radius) continue;
    const [ux, uy] = r < 0.01 ? (room.length >= room.width ? [1, 0] : [0, 1]) : [dx / r, dy / r];
    d.x = Math.round((cx + ux * radius) * 1000) / 1000;
    d.y = Math.round((cy + uy * radius) * 1000) / 1000;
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
