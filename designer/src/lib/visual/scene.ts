/**
 * VISUALISATION SCENE
 *
 * A structured, validated description of a lighting design, used to relight
 * the user's photo. The browser sends only this (plus the photo); the server
 * turns it into the image prompt, so the image key can't be used for
 * arbitrary prompts. Positions are described in photo terms: photo 1 is taken
 * from the doorway, so the plan's top wall is the far wall facing the camera.
 */
import { z } from "zod";
import type { Project, Wall } from "@/lib/project/types";
import { fixtureLength, isLinear, type Design, type PlacedFixture } from "@/lib/design/types";
import { resolveProjectRoom } from "@/lib/design/room";
import type { Application } from "@/lib/design/applications";

const where = z.enum(["far_wall", "left_wall", "right_wall", "near_wall", "ceiling_grid", "ceiling_centre", "ceiling_perimeter", "ceiling_runs_across", "ceiling_runs_away"]);

export const sceneSchema = z.object({
  spaceType: z.enum(["living_room", "bedroom", "kitchen", "dining_room", "bathroom", "balcony", "office", "retail", "hospitality", "custom"]),
  cct: z.number().int().min(2200).max(6500),
  mood: z.enum(["soft", "balanced", "bright"]),
  look: z.enum(["tailored", "warm_cosy", "minimal_functional", "premium_architectural", "bright_contemporary"]),
  groups: z
    .array(
      z.object({
        kind: z.enum(["recessed_downlights", "surface_downlights", "surface_spots", "panels", "cob_spots", "wall_washers", "track_spots", "linear_profiles", "suspended_linears", "cove", "under_cabinet_strip", "shelf_strip", "led_strip", "pendants", "chandelier", "wall_lights", "reading_lights", "picture_lights", "sconces", "mirror_lights", "updown_lights", "decorative"]),
        count: z.number().int().min(1).max(200),
        where,
        target: z.enum(["none", "shelves", "artwork", "tv", "bed", "dining_table", "counter", "mirror", "feature_wall", "desks", "tables", "bedside", "reading_seat", "headboard_wall"]),
        /** hanging fittings: drop below the ceiling, cm */
        dropCm: z.number().int().min(0).max(400).optional(),
        /** for grids: rows going away from the camera × fittings per row (left to right) */
        rows: z.number().int().min(1).max(40).optional(),
        perRow: z.number().int().min(1).max(40).optional(),
        /** for rows along a wall: distance from that wall, cm */
        fromWallCm: z.number().int().min(0).max(2000).optional(),
        /** small grids: where each fitting is, as seen in the photo */
        spots: z.array(z.enum(["back_left", "back_centre", "back_right", "middle_left", "centre", "middle_right", "front_left", "front_centre", "front_right"])).max(6).optional(),
        /** distance between neighbouring fittings, cm */
        apartCm: z.number().int().min(0).max(2000).optional(),
      }),
    )
    .max(20),
});

export type Scene = z.infer<typeof sceneSchema>;

const CLOCKWISE: Wall[] = ["top", "right", "bottom", "left"];

/** Where each plan wall appears in the photo, given the wall the camera faces. */
export function photoWalls(facing: Wall = "top"): Record<Wall, "far_wall" | "right_wall" | "near_wall" | "left_wall"> {
  const i = CLOCKWISE.indexOf(facing);
  const at = (k: number) => CLOCKWISE[(i + k) % 4]!;
  return { [at(0)]: "far_wall", [at(1)]: "right_wall", [at(2)]: "near_wall", [at(3)]: "left_wall" } as Record<Wall, "far_wall" | "right_wall" | "near_wall" | "left_wall">;
}

/** Which wall a fitting sits against (or is nearest to), in plan terms. */
function nearestWall(f: PlacedFixture, L: number, W: number): Wall {
  const d = { left: f.x, right: L - f.x, top: f.y, bottom: W - f.y };
  return (Object.entries(d).sort((a, b) => a[1] - b[1])[0]![0] as Wall) ?? "top";
}

function nearestWallOfPoint(x: number, y: number, L: number, W: number): Wall {
  const d = { left: x, right: L - x, top: y, bottom: W - y };
  return Object.entries(d).sort((a, b) => a[1] - b[1])[0]![0] as Wall;
}

function kindOf(f: PlacedFixture, p: Project): Scene["groups"][number]["kind"] | undefined {
  switch (f.type) {
    case "recessed_downlight":
      return "recessed_downlights";
    case "surface_downlight":
      return f.layer === "accent" ? "surface_spots" : "surface_downlights";
    case "panel":
      return "panels";
    case "cob_spot":
      return f.referenceId === "ce-axw-12" ? "wall_washers" : "cob_spots";
    case "track_spot":
      return "track_spots";
    case "pendant":
      return "pendants";
    case "chandelier":
      return "chandelier";
    case "wall_light":
      return wallKind(f.application);
    case "decorative":
      return "decorative";
  }
  void p;
  return undefined;
}

type Spot = "back_left" | "back_centre" | "back_right" | "middle_left" | "centre" | "middle_right" | "front_left" | "front_centre" | "front_right";

/** Where a ceiling fitting appears in the photo: back/middle/front × left/centre/right. */
function spotOf(f: PlacedFixture, L: number, W: number, facing: Wall): Spot {
  // depth: 0 = far wall, 1 = near the camera; lateral: 0 = left edge of the photo, 1 = right edge
  const [depth, lateral] =
    facing === "top" ? [f.y / W, f.x / L] : facing === "bottom" ? [1 - f.y / W, 1 - f.x / L] : facing === "left" ? [f.x / L, 1 - f.y / W] : [1 - f.x / L, f.y / W];
  const d = depth < 0.4 ? "back" : depth > 0.6 ? "front" : "middle";
  const l = lateral < 0.4 ? "left" : lateral > 0.6 ? "right" : "centre";
  if (d === "middle" && l === "centre") return "centre";
  return `${d}_${l}` as Spot;
}

type Kind = Scene["groups"][number]["kind"];
type Target = Scene["groups"][number]["target"];

/** Wall fittings are drawn by their job in the plan, never as a generic "wall light". */
function wallKind(a: Application | undefined): Kind {
  switch (a) {
    case "reading_light":
      return "reading_lights";
    case "picture_light":
      return "picture_lights";
    case "decorative_sconce":
      return "sconces";
    case "mirror_light":
      return "mirror_lights";
    case "updown_wall_interior":
      return "updown_lights";
    default:
      return "wall_lights";
  }
}

/** What an accent fitting is aimed at, from the plan's own need and aim (not the look preset). */
function aimedAt(f: PlacedFixture, p: Project, wallZones: Set<string>, fallback: Target): Target {
  const need = f.intent?.need ?? "";
  if (need.startsWith("art")) return "artwork";
  if (need === "display" || f.application === "display_strip") return "shelves";
  if (need === "bedside_reading" || need === "bedside_decorative") return "bedside";
  if (need === "reading") return "reading_seat";
  if (need === "mirror") return "mirror";
  if (need.startsWith("feature_wall")) {
    if (p.spaceType === "retail") return "shelves";
    if (p.spaceType === "bedroom") return need === "feature_wall" ? "headboard_wall" : "feature_wall";
    if (wallZones.has("tv")) return "tv";
    if (wallZones.has("shelves")) return "shelves";
    return "feature_wall";
  }
  return fallback;
}

function nearestGap(fs: PlacedFixture[]): number | undefined {
  let best: number | undefined;
  for (const a of fs) for (const b of fs) if (a !== b) best = Math.min(best ?? Infinity, Math.hypot(a.x - b.x, a.y - b.y));
  return best;
}

/** The wall a row of fittings runs along: they share an x (left/right wall) or a y (top/bottom wall). */
function rowWall(fs: PlacedFixture[], L: number, W: number): Wall | undefined {
  if (fs.length < 2) return undefined;
  const sameX = fs.every((f) => Math.abs(f.x - fs[0]!.x) < 0.05);
  const sameY = fs.every((f) => Math.abs(f.y - fs[0]!.y) < 0.05);
  if (sameX) return fs[0]!.x < L / 2 ? "left" : "right";
  if (sameY) return fs[0]!.y < W / 2 ? "top" : "bottom";
  return undefined;
}

export function buildScene(p: Project, design: Design): Scene {
  const room = resolveProjectRoom(p);
  const L = room.length;
  const W = room.width;
  const facing = p.space.photoFacing ?? "top";
  const WALL_IN_PHOTO = photoWalls(facing);
  // camera looking along the plan's x axis: "across" and "away" swap, and so do grid rows/columns
  const sideways = facing === "left" || facing === "right";
  const accentRow = rowWall(design.fixtures.filter((f) => f.layer === "accent" && !isLinear(f)), L, W);
  const brief = design.concept === "tailored" ? p.requirements.brief : null;
  const accentTarget = (brief?.accentTarget ?? "feature_wall") as string;
  // only for older plans whose accent lights carry no need: newer plans say what each light is aimed at
  const legacyTarget: Target = ["shelves", "artwork", "tv", "bed", "dining_table"].includes(accentTarget) ? (accentTarget as Target) : "feature_wall";
  const zonesOn = (f: PlacedFixture) => {
    const w = f.aim ? nearestWallOfPoint(f.aim.x, f.aim.y, L, W) : nearestWall(f, L, W);
    return new Set((p.space.zones ?? []).filter((z) => z.wall === w).map((z) => z.kind as string));
  };
  const groups = new Map<string, Scene["groups"][number]>();
  const add = (g: Scene["groups"][number]) => {
    const key = `${g.kind}|${g.where}|${g.target}`;
    const cur = groups.get(key);
    groups.set(key, cur ? { ...cur, count: cur.count + g.count } : g);
  };

  for (const f of design.fixtures) {
    // an aimed light belongs to the wall it lights; others to the accent row or the nearest wall
    const wall = WALL_IN_PHOTO[f.aim && f.mounting !== "wall" ? nearestWallOfPoint(f.aim.x, f.aim.y, L, W) : f.layer === "accent" && !isLinear(f) && accentRow ? accentRow : nearestWall(f, L, W)];
    switch (f.type) {
      case "recessed_downlight":
        add({ kind: "recessed_downlights", count: 1, where: "ceiling_grid", target: "none" });
        break;
      case "surface_downlight":
        if (f.layer === "accent") add({ kind: "surface_spots", count: 1, where: wall, target: aimedAt(f, p, zonesOn(f), legacyTarget) });
        else add({ kind: "surface_downlights", count: 1, where: "ceiling_grid", target: "none" });
        break;
      case "panel":
        add({ kind: "panels", count: 1, where: "ceiling_grid", target: "none" });
        break;
      case "cob_spot":
      case "track_spot":
        add({
          kind: f.referenceId === "ce-axw-12" ? "wall_washers" : f.type === "cob_spot" ? "cob_spots" : "track_spots",
          count: 1,
          where: f.layer === "accent" ? wall : "ceiling_grid",
          target: f.layer === "accent" ? aimedAt(f, p, zonesOn(f), legacyTarget) : "none",
        });
        break;
      case "linear_profile": {
        const across = Math.abs((f.x2 ?? f.x) - f.x) > Math.abs((f.y2 ?? f.y) - f.y) !== sideways;
        if (f.mounting === "suspended") {
          const row = p.space.rows?.find((r) => r.kind === "desks" || r.kind === "tables" || r.kind === "counters");
          add({
            kind: "suspended_linears",
            count: 1,
            where: across ? "ceiling_runs_across" : "ceiling_runs_away",
            target: row?.kind === "desks" ? "desks" : row ? "tables" : "none",
            dropCm: f.suspensionLength ? Math.round(f.suspensionLength * 100) : undefined,
          });
        } else add({ kind: "linear_profiles", count: 1, where: across ? "ceiling_runs_across" : "ceiling_runs_away", target: "none" });
        break;
      }
      case "cove":
        groups.set("cove", { kind: "cove", count: 1, where: "ceiling_perimeter", target: "none" });
        break;
      case "led_strip":
        if (isLinear(f) && fixtureLength(f) > 0)
          add({ kind: f.layer === "task" ? "under_cabinet_strip" : f.layer === "accent" ? "shelf_strip" : "led_strip", count: 1, where: wall, target: f.layer === "task" ? "counter" : f.layer === "accent" ? "shelves" : "none" });
        break;
      case "pendant":
        add({ kind: "pendants", count: 1, where: "ceiling_centre", target: p.spaceType === "dining_room" ? "dining_table" : "none" });
        break;
      case "chandelier":
        add({ kind: "chandelier", count: 1, where: "ceiling_centre", target: "none" });
        break;
      case "wall_light":
        if (f.application) add({ kind: wallKind(f.application), count: 1, where: wall, target: aimedAt(f, p, zonesOn(f), "none") });
        // older plans without a job: keep the earlier description
        else add({ kind: "wall_lights", count: 1, where: wall, target: p.spaceType === "bathroom" ? "mirror" : p.spaceType === "bedroom" ? "bed" : "none" });
        break;
      case "decorative":
        add({ kind: "decorative", count: 1, where: wall, target: "none" });
        break;
    }
  }

  // grid shape and wall distance from the actual positions, so the picture can match the plan
  const members = new Map<string, PlacedFixture[]>();
  for (const f of design.fixtures) {
    if (isLinear(f)) continue;
    const g = [...groups.entries()].find(([, v]) => v.kind === kindOf(f, p));
    if (g) members.set(g[0], [...(members.get(g[0]) ?? []), f]);
  }
  for (const [key, fs] of members) {
    const g = groups.get(key)!;
    if (g.where === "ceiling_grid" && fs.length > 1) {
      const rows = new Set(fs.map((f) => Math.round(f.y * 10))).size;
      const cols = new Set(fs.map((f) => Math.round(f.x * 10))).size;
      const perRow = Math.max(1, Math.round(fs.length / rows)) || cols;
      const spots = fs.length <= 6 ? fs.map((f) => spotOf(f, L, W, facing)) : undefined;
      const apart = nearestGap(fs);
      const shape = sideways ? { rows: Math.max(1, Math.round(fs.length / cols)), perRow: cols } : { rows, perRow };
      groups.set(key, { ...g, ...shape, spots: spots && new Set(spots).size === spots.length ? spots : undefined, apartCm: apart ? Math.round(apart * 100) : undefined });
    }
    const row = rowWall(fs, L, W);
    if (row && g.where !== "ceiling_grid" && !WALL_MOUNTED.has(g.kind)) {
      const d = row === "left" ? fs[0]!.x : row === "right" ? L - fs[0]!.x : row === "top" ? fs[0]!.y : W - fs[0]!.y;
      groups.set(key, { ...g, fromWallCm: Math.round(d * 100) });
    }
  }

  return sceneSchema.parse({
    spaceType: p.spaceType,
    // the colour people see first is the general light (e.g. neutral downlights in a kitchen)
    cct: design.fixtures.find((f) => f.layer === "ambient" && f.type !== "cove")?.cct ?? design.cct,
    mood: design.brightness,
    look: design.concept,
    groups: [...groups.values()].slice(0, 20),
  });
}

/** Stable key: a render belongs to one exact design. */
export function sceneKey(s: Scene): string {
  return JSON.stringify(s);
}

const WALL_MOUNTED = new Set<Kind>(["wall_lights", "reading_lights", "picture_lights", "sconces", "mirror_lights", "updown_lights"]);

const PLACE: Record<Scene["groups"][number]["where"], string> = {
  far_wall: "on or toward the far wall facing the camera",
  left_wall: "along the left wall",
  right_wall: "along the right wall",
  near_wall: "near the wall behind the camera",
  ceiling_grid: "spread evenly across the ceiling in a neat grid",
  ceiling_centre: "hanging from the centre of the ceiling",
  ceiling_perimeter: "hidden in a recess around the edge of the ceiling",
  ceiling_runs_across: "running left to right across the ceiling, parallel and evenly spaced",
  ceiling_runs_away: "running from the front of the room toward the back, parallel and evenly spaced",
};

const TARGET: Record<Scene["groups"][number]["target"], string> = {
  none: "",
  shelves: "the shelves and the products on them",
  artwork: "the artwork",
  tv: "the TV wall",
  bed: "the bed",
  dining_table: "the dining table",
  counter: "the worktop",
  mirror: "the mirror",
  feature_wall: "the main feature wall",
  desks: "the desks",
  tables: "the tables",
  bedside: "the pillow and book on that side of the bed",
  reading_seat: "the book at the reading seat",
  headboard_wall: "the wall behind the bed, kept off the pillows",
};

const NOUN: Record<Scene["groups"][number]["kind"], [string, string]> = {
  recessed_downlights: ["small round recessed LED downlight", "small round recessed LED downlights"],
  surface_downlights: ["round surface-mounted LED downlight", "round surface-mounted LED downlights"],
  panels: ["square flat LED panel", "square flat LED panels"],
  surface_spots: ["small ceiling-mounted cylinder spotlight, tilted toward the wall", "small ceiling-mounted cylinder spotlights, tilted toward the wall"],
  cob_spots: ["small recessed adjustable spotlight", "small recessed adjustable spotlights"],
  wall_washers: ["small recessed wall-washer downlight casting an even wash down the wall (no bright scallops)", "small recessed wall-washer downlights casting one even wash down the wall (no bright scallops)"],
  track_spots: ["black track spotlight on a ceiling track", "black track spotlights on a ceiling track"],
  linear_profiles: ["slim continuous linear LED profile set flush into the ceiling", "slim continuous linear LED profiles set flush into the ceiling"],
  suspended_linears: ["slim suspended linear LED light hanging on two thin steel cables", "slim suspended linear LED lights, each hanging on two thin steel cables"],
  cove: ["concealed LED cove", "concealed LED coves"],
  under_cabinet_strip: ["concealed LED strip under the wall cabinets or shelf", "concealed LED strips under the wall cabinets or shelves"],
  shelf_strip: ["slim LED strip along the front edge of the shelves", "slim LED strips along the front edges of the shelves"],
  led_strip: ["concealed LED strip", "concealed LED strips"],
  pendants: ["pendant light", "pendant lights"],
  chandelier: ["statement chandelier", "statement chandeliers"],
  wall_lights: ["wall light", "wall lights"],
  reading_lights: [
    "slim indoor wall-mounted reading light with a small adjustable head, giving a narrow pool of light onto the book (an interior fitting, not an outdoor up/down wall light)",
    "slim indoor wall-mounted reading lights, each with a small adjustable head giving a narrow pool of light onto the book (interior fittings, not outdoor up/down wall lights)",
  ],
  picture_lights: [
    "slim indoor picture light mounted on the wall just above the artwork, its short arm reaching forward to light the picture from above",
    "slim indoor picture lights mounted on the wall just above the artwork, short arms reaching forward to light the picture from above",
  ],
  sconces: [
    "small decorative indoor wall sconce with a soft shaded glow (an interior fitting, not an outdoor wall light)",
    "small decorative indoor wall sconces with a soft shaded glow (interior fittings, not outdoor wall lights)",
  ],
  mirror_lights: ["slim vertical indoor light beside the mirror, lighting the face evenly", "slim vertical indoor lights, one each side of the mirror, lighting the face evenly"],
  updown_lights: ["slim indoor up/down wall light washing the wall above and below", "slim indoor up/down wall lights washing the wall above and below"],
  decorative: ["decorative light", "decorative lights"],
};

export function promptFromScene(s: Scene): string {
  const colour = s.cct <= 2700 ? "warm white (2700 K, golden and cosy)" : s.cct <= 3000 ? "soft warm white (3000 K)" : s.cct <= 3500 ? "natural white (3500 K)" : "neutral white (4000 K, clean and crisp)";
  const mood = s.mood === "soft" ? "soft, relaxed and intimate" : s.mood === "bright" ? "bright, crisp and energetic" : "balanced and comfortable";
  const space = s.spaceType === "retail" ? "shop or showroom" : s.spaceType === "hospitality" ? "restaurant or café" : s.spaceType.replace(/_/g, " ");
  const lines = s.groups.map((g) => {
    const [one, many] = NOUN[g.kind];
    const linear = ["linear_profiles", "cove", "under_cabinet_strip", "shelf_strip", "led_strip"].includes(g.kind);
    const what = g.count === 1 ? `exactly one ${one}` : linear && g.kind !== "linear_profiles" ? `${many}` : `exactly ${g.count} ${many}`;
    const SPOT: Record<string, string> = {
      back_left: "toward the back on the left", back_centre: "toward the back in the middle", back_right: "toward the back on the right",
      middle_left: "halfway back on the left", centre: "in the centre", middle_right: "halfway back on the right",
      front_left: "near the camera on the left", front_centre: "near the camera in the middle", front_right: "near the camera on the right",
    };
    const single = g.count > 1 ? " Each is a single separate light — not a cluster or group of lights" : "";
    const apart = g.apartCm ? `, about ${g.apartCm} cm apart` : "";
    const grid =
      g.where === "ceiling_grid" && g.count > 1
        ? g.spots
          ? ` — one ${g.spots.map((x) => SPOT[x]).join(", one ")}${apart}.${single}`
          : g.rows && g.perRow
            ? ` — ${g.rows} rows of ${g.perRow}, rows running left to right, spaced evenly from the far wall to the near wall${apart}.${single}`
            : `.${single}`
        : "";
    const place = g.where === "ceiling_grid" && g.spots && g.count > 1
      ? "set into the ceiling"
      : g.fromWallCm !== undefined ? `in a straight row about ${g.fromWallCm} cm out from ${PLACE[g.where].replace(/^(on or toward |along |near )/, "")}` : PLACE[g.where];
    const hang =
      g.kind === "suspended_linears"
        ? `${g.dropCm ? `, hanging about ${g.dropCm} cm below the ceiling` : ""}${g.target === "desks" || g.target === "tables" ? `, one directly above each row of ${g.target}, running along the length of the ${g.target}` : ""}. They are not recessed into the ceiling and not flush with it`
        : "";
    const aim = g.kind === "suspended_linears" ? "" : g.kind === "sconces" && g.target === "bedside" ? `, ${g.count > 1 ? "one on each side of the headboard" : "beside the bed"}, glowing softly (not a reading light)` : g.kind === "reading_lights" && g.target === "bedside" ? `, ${g.count > 1 ? "one on each side of the headboard, just outside it" : "beside the headboard"}, each aimed down at the pillow and book on its own side — not at the wall above the bed` : g.target !== "none" && g.target !== "counter" && g.kind !== "shelf_strip" ? `, aimed to light ${TARGET[g.target]}` : g.target === "counter" ? ", lighting the worktop below" : "";
    const glow = g.kind === "cove" ? ", washing the ceiling with a soft even glow" : "";
    // accent rows along a wall: nothing else on the ceiling right next to them
    const wallRow = ["cob_spots", "wall_washers", "track_spots", "surface_spots"].includes(g.kind) && /_wall$/.test(g.where);
    const clear = wallRow ? ". Keep the ceiling between this row and the wall, and about 60 cm either side of the row, free of any other light — no downlights above or beside the track or spots" : "";
    const line = `- ${what}, ${place}${grid}${hang}${aim}${glow}${clear}`;
    return line.endsWith(".") ? line : `${line}.`;
  });
  return [
    `Edit this photo of a ${space} to show a new lighting design installed and switched on, as a realistic interior photograph taken in the evening.`,
    "",
    "Keep the room exactly as it is: the same walls, windows, doors, ceiling shape, floor, furniture, objects, materials, colours, camera position and framing. Do not add, remove or move furniture or decor. Only change the lighting and add the light fittings listed below.",
    "If the room is unfinished, keep it unfinished but show the fittings installed.",
    "",
    "New lighting — add exactly these fittings, in these positions, and nothing else:",
    ...lines,
    "Do not add any other ceiling lights, downlights, spotlights, tracks, lamps or fixtures beyond this list. Remove or switch off any existing light fittings that are not in the list.",
    "",
    `Light colour: ${colour}. Overall mood: ${mood}.`,
    "Daylight from windows should be low (dusk), so the artificial lighting defines the scene.",
    "Show realistic light pools, soft shadows, gentle falloff and natural reflections on surfaces. No lens flare, no glowing haze, no text, no labels, no people.",
  ].join("\n");
}
