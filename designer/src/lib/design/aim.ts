/**
 * AIMING — directional fittings are placed from their target, not the other
 * way round. Given a target point and a mounting point this works out the
 * tilt, direction, distance and beam spread, and whether the beam covers the
 * target. It also sizes the output a sourced light needs (a design
 * requirement, not an invented product) with the point-source method.
 */
import { pointOnWall } from "./room";
import { inHeadZone, targetPoint, type HeadZone, type Target } from "./targets";
import type { Wall } from "@/lib/project/types";
import type { Aim, Requirement } from "./types";

const DEG = Math.PI / 180;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function aimFrom(
  mount: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
  beamDeg: number,
  info: { label: string; targetWidth?: number; estimated: boolean },
): Aim {
  const dx = target.x - mount.x;
  const dy = target.y - mount.y;
  const h = Math.hypot(dx, dy);
  const drop = mount.z - target.z;
  const tilt = Math.atan2(h, drop) / DEG;
  const bearing = ((Math.atan2(dx, -dy) / DEG) % 360 + 360) % 360;
  const distance = Math.hypot(h, drop);
  const spread = beamDeg > 0 ? 2 * distance * Math.tan((beamDeg / 2) * DEG) : 0;
  return {
    x: r2(target.x),
    y: r2(target.y),
    z: r2(target.z),
    label: info.label,
    mountZ: r2(mount.z),
    tiltDeg: Math.round(tilt),
    bearingDeg: Math.round(bearing),
    distance: r2(distance),
    spreadM: r2(spread),
    targetWidth: info.targetWidth !== undefined ? r2(info.targetWidth) : undefined,
    coverage: info.targetWidth === undefined || beamDeg === 0 ? "unknown" : spread >= info.targetWidth * 0.85 ? "covers" : "partial",
    estimated: info.estimated,
  };
}

/** Angle between the beam and the wall's normal at the target (for light falling on a vertical surface). */
export function incidenceOnWall(aim: Aim, wall: Wall): number {
  const normal = { top: 180, bottom: 0, left: 270, right: 90 }[wall]; // direction the wall faces, as a bearing
  const into = (aim.bearingDeg + 180) % 360; // beam travels at `bearing`; the wall faces back toward the room
  const planOff = Math.abs((((into - normal) % 360) + 540) % 360 - 180) * DEG;
  // beam direction: horizontal component sin(tilt), vertical cos(tilt); wall normal is horizontal
  const cosInc = Math.sin(aim.tiltDeg * DEG) * Math.cos(planOff);
  return Math.acos(Math.min(1, Math.max(0, cosInc))) / DEG;
}

/**
 * Output a beam light needs to put `lux` on a target `distance` away
 * (point-source method): peak intensity I = E·d² / cos(incidence); the beam
 * (to half-peak) carries I × solid angle × 0.7, and about 60% of a spot's
 * output falls inside its beam. Divided by the maintenance factor.
 */
export function requiredBeamLumens(o: { lux: number; distance: number; beamDeg: number; incidenceDeg: number; mf: number }) {
  const I = (o.lux * o.distance ** 2) / Math.max(0.2, Math.cos(o.incidenceDeg * DEG));
  const omega = 2 * Math.PI * (1 - Math.cos((o.beamDeg / 2) * DEG));
  const lumens = (I * omega * 0.7) / 0.6 / o.mf;
  return Math.ceil(lumens / 10) * 10;
}

/** A sourced light's requirement: calculated output, the beam it needs, and a power allowance at 80 lm/W. */
export function requirement(lumens: number, beamDeg: number | undefined, basis: string): Requirement {
  return { lumens, beamDeg, wattsAllowance: Math.max(1, Math.round((lumens / 80) * 2) / 2), basis };
}

export interface CeilingAccent {
  x: number;
  y: number;
  aim: Aim;
  /** moved sideways to keep out of a head zone */
  shifted: boolean;
}

/**
 * Ceiling position for an adjustable spot lighting `target`: ideally 30° off
 * vertical (knowledge base: offset ≈ (H − target centre) × tan 30°), straight
 * out from the target. If that spot is above a head zone it slides sideways
 * until clear; if the tilt then exceeds what the product allows, there is no
 * valid ceiling position (null) and another fitting type must do the job.
 */
export function ceilingAccentFor(
  target: Target,
  room: { length: number; width: number; ceilingHeight: number },
  heads: HeadZone[],
  product: { beamAngle: number; tiltMaxDeg?: number },
  alongOffset = 0,
): CeilingAccent | { fail: string } {
  const H = room.ceilingHeight;
  const tp = targetPoint(target, room, alongOffset);
  const offset = Math.min(1.2, Math.max(0.4, (H - tp.z) * Math.tan(30 * DEG)));
  const tiltMax = product.tiltMaxDeg ?? 30;
  const wallLen = target.wall === "top" || target.wall === "bottom" ? room.length : room.width;
  const tries: number[] = [0];
  for (let s = 0.1; s <= 2.5; s += 0.1) tries.push(s, -s);
  let blocked: string | undefined;
  for (const s of tries) {
    const along = target.along + alongOffset + s;
    if (along < 0.25 || along > wallLen - 0.25) continue;
    const p = pointOnWall(target.wall, room, along, offset);
    const zone = inHeadZone(p, heads);
    if (zone) {
      blocked = zone.label;
      continue;
    }
    const aim = aimFrom({ x: p.x, y: p.y, z: H }, tp, product.beamAngle, { label: target.label, targetWidth: target.width, estimated: target.positionEstimated || target.sizeEstimated });
    if (aim.tiltDeg > tiltMax + 0.5) {
      return { fail: `${blocked ? `the spot ${blocked} is not allowed, and ` : ""}from the nearest clear ceiling point the head would need ${aim.tiltDeg}° of tilt (this spot tilts up to ${tiltMax}°)` };
    }
    return { x: p.x, y: p.y, aim, shifted: Math.abs(s) > 0.01 };
  }
  return { fail: "no clear ceiling position near the target" };
}
