/**
 * TARGETS — the objects light is aimed at, with coordinates.
 *
 * Objects come from the room reading or the user (Zone): which wall they are
 * against, and — where the photo shows it — roughly where along the wall and
 * how big. Anything not read reliably is filled with a typical size or the
 * wall's centre and marked ESTIMATED, so the plan never claims more precision
 * than it has. Confirmed sizes (from the user) override the estimates.
 *
 * Also defines "head zones": where people's heads are (pillows, sofa backs).
 * Directional fittings may not be mounted above them.
 */
import type { Project, Wall, Zone, ZoneKind } from "@/lib/project/types";
import { pointOnWall, wallGeometry } from "./room";

export interface Target {
  id: string;
  kind: ZoneKind;
  label: string;
  wall: Wall;
  /** centre along the wall, metres from the wall's start (wallGeometry x1,y1) */
  along: number;
  /** width along the wall, metres */
  width: number;
  /** height range above the floor, metres */
  bottom: number;
  top: number;
  /** how far the object comes out from the wall, metres (beds, sofas, desks) */
  depth: number;
  /** position along the wall was estimated (not read from the photo or confirmed) */
  positionEstimated: boolean;
  /** size was estimated (typical size) */
  sizeEstimated: boolean;
  source: "ai" | "user";
}

/** Typical sizes, metres: width by size class, height range, depth. */
const TYPICAL: Partial<Record<ZoneKind, { width: [number, number, number]; bottom: number; top: number; depth: number }>> = {
  bed: { width: [0.95, 1.65, 1.85], bottom: 0, top: 1.1, depth: 2.0 },
  sofa: { width: [1.6, 2.1, 2.8], bottom: 0, top: 0.85, depth: 0.9 },
  tv: { width: [1.0, 1.4, 1.9], bottom: 0.8, top: 1.6, depth: 0.45 },
  artwork: { width: [0.45, 0.9, 1.4], bottom: 1.25, top: 1.95, depth: 0.05 },
  shelves: { width: [0.8, 1.5, 2.4], bottom: 0.9, top: 2.1, depth: 0.3 },
  desk: { width: [0.9, 1.2, 1.6], bottom: 0, top: 0.75, depth: 0.6 },
  dining_table: { width: [1.2, 1.6, 2.2], bottom: 0, top: 0.75, depth: 0.9 },
  vanity: { width: [0.6, 0.9, 1.5], bottom: 0.85, top: 1.9, depth: 0.5 },
  wardrobe: { width: [1.2, 1.8, 2.7], bottom: 0, top: 2.2, depth: 0.6 },
};
const SIZE_INDEX = { small: 0, medium: 1, large: 2 } as const;

/** wallGeometry runs left→right as seen from inside for the top and right walls, and right→left for bottom and left. */
const reversed = (w: Wall) => w === "bottom" || w === "left";

export function resolveTargets(project: Project, room: { length: number; width: number; ceilingHeight: number }): Target[] {
  const zones = (project.space.zones ?? []).filter((z): z is Zone & { wall: Wall } => z.wall !== "centre");
  const out: Target[] = [];
  for (const z of zones) {
    const t = TYPICAL[z.kind];
    if (!t) continue;
    const g = wallGeometry(z.wall, room);
    const width = Math.min(g.length - 0.2, z.widthM ?? t.width[SIZE_INDEX[z.size ?? "medium"]]);
    let along = z.along !== undefined ? (reversed(z.wall) ? 1 - z.along : z.along) * g.length : g.length / 2;
    along = Math.min(g.length - width / 2 - 0.05, Math.max(width / 2 + 0.05, along));
    let bottom = z.bottomM ?? t.bottom;
    let top = z.topM ?? t.top;
    // artwork above a bed or sofa hangs above the headboard / back
    if (z.kind === "artwork" && z.bottomM === undefined) {
      const below = zones.find((o) => (o.kind === "bed" || o.kind === "sofa") && o.wall === z.wall);
      if (below) {
        const h = top - bottom;
        bottom = (TYPICAL[below.kind]!.top ?? 1) + 0.2;
        top = bottom + h;
      }
    }
    top = Math.min(top, room.ceilingHeight - 0.15);
    out.push({
      id: z.id,
      kind: z.kind,
      label: z.label || z.kind,
      wall: z.wall,
      along,
      width,
      bottom,
      top,
      depth: t.depth,
      positionEstimated: !z.confirmed && z.along === undefined,
      sizeEstimated: !z.confirmed && z.widthM === undefined,
      source: z.source,
    });
  }
  // artwork over a bed/sofa without its own position: centred on it
  for (const a of out.filter((x) => x.kind === "artwork" && x.positionEstimated)) {
    const host = out.find((o) => (o.kind === "bed" || o.kind === "sofa") && o.wall === a.wall);
    if (host) a.along = host.along;
  }
  return out;
}

/** An object the plan has to assume (e.g. a bed on the feature wall when the photo didn't show one): typical size, wall centre, estimated. */
export function assumedTarget(kind: ZoneKind, wall: Wall, room: { length: number; width: number }, label: string): Target {
  const t = TYPICAL[kind] ?? { width: [1, 1, 1] as [number, number, number], bottom: 1.2, top: 1.8, depth: 0.5 };
  const g = wallGeometry(wall, room);
  return { id: `assumed-${kind}`, kind, label, wall, along: g.length / 2, width: Math.min(g.length - 0.2, t.width[1]), bottom: t.bottom, top: t.top, depth: t.depth, positionEstimated: true, sizeEstimated: true, source: "ai" };
}

/** The centre of a target's face, in plan coordinates and height. */
export function targetPoint(t: Target, room: { length: number; width: number }, alongOffset = 0) {
  const p = pointOnWall(t.wall, room, t.along + alongOffset, 0.02);
  return { x: p.x, y: p.y, z: (t.bottom + t.top) / 2 };
}

export interface HeadZone {
  label: string;
  /** rectangle on the plan, metres */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** eye height of someone there, metres */
  eyeZ: number;
}

/**
 * Where heads are: over the pillows (bed head, 1 m out from the wall, bed width
 * plus 20 cm each side) and over the sofa back (seated heads).
 */
export function headZones(targets: Target[], room: { length: number; width: number }): HeadZone[] {
  const zones: HeadZone[] = [];
  for (const t of targets) {
    if (t.kind !== "bed" && t.kind !== "sofa") continue;
    const reach = t.kind === "bed" ? 1.0 : 0.9;
    const margin = 0.2;
    const a = pointOnWall(t.wall, room, t.along - t.width / 2 - margin, 0);
    const b = pointOnWall(t.wall, room, t.along + t.width / 2 + margin, reach);
    zones.push({
      label: t.kind === "bed" ? "above the pillows" : "above the sofa",
      x1: Math.min(a.x, b.x),
      y1: Math.min(a.y, b.y),
      x2: Math.max(a.x, b.x),
      y2: Math.max(a.y, b.y),
      eyeZ: t.kind === "bed" ? 0.9 : 1.15,
    });
  }
  return zones;
}

export const inHeadZone = (p: { x: number; y: number }, zones: HeadZone[]) =>
  zones.find((z) => p.x >= z.x1 - 1e-6 && p.x <= z.x2 + 1e-6 && p.y >= z.y1 - 1e-6 && p.y <= z.y2 + 1e-6);
