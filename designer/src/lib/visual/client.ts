"use client";

import { newId } from "@/lib/design/generate";
import type { Design } from "@/lib/design/types";
import { repository } from "@/lib/project/repository";
import type { Project, RenderRecord } from "@/lib/project/types";
import { buildScene, sceneKey } from "./scene";
import type { VisualiseResponse } from "@/app/api/visualise/route";
import type { ReadRenderResponse } from "@/app/api/read-render/route";
import { designFromRender } from "@/lib/design/fromRender";
import { resolveProjectRoom } from "@/lib/design/room";

const MAX_EDGE = 1280;
const MAX_RENDERS = 12;

async function shrinkWithSize(blob: Blob, maxEdge = MAX_EDGE): Promise<{ data: string; aspect: number }> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const out: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.85));
  const data = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1] ?? "");
    r.onerror = () => rej(r.error);
    r.readAsDataURL(out);
  });
  return { data, aspect: w / h };
}

export function renderFor(p: Project, design: Design, sourceAssetId: string): RenderRecord | undefined {
  const key = sceneKey(buildScene(p, design));
  return (p.renders ?? []).find((r) => r.key === key && r.sourceAssetId === sourceAssetId);
}

export async function visualiseAvailable(): Promise<boolean> {
  try {
    const r = await fetch("/api/visualise", { cache: "no-store" });
    return !!((await r.json()) as { configured?: boolean }).configured;
  } catch {
    return false;
  }
}

/**
 * Relight `sourceAssetId` with `design`. Returns the new render record (already
 * stored) or an error message.
 */
export async function createRender(
  p: Project,
  design: Design,
  sourceAssetId: string,
): Promise<{ ok: true; record: RenderRecord; prune: string[] } | { ok: false; code: string; message: string }> {
  const blob = await repository.getAsset(sourceAssetId);
  if (!blob) return { ok: false, code: "invalid_request", message: "The photo couldn't be found in this browser." };
  const scene = buildScene(p, design);
  const { data, aspect } = await shrinkWithSize(blob);

  let res: Response;
  try {
    res = await fetch("/api/visualise", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ image: { mediaType: "image/jpeg", data }, aspect, scene }),
    });
  } catch {
    return { ok: false, code: "failed", message: "Couldn't reach the visual service. Check your connection." };
  }
  let json: VisualiseResponse;
  try {
    json = (await res.json()) as VisualiseResponse;
  } catch {
    return { ok: false, code: "failed", message: res.status === 504 ? "The visual took too long. Please try again." : `The visual service returned an error (${res.status}).` };
  }
  if (!json.ok) return json;

  const bytes = Uint8Array.from(atob(json.image), (c) => c.charCodeAt(0));
  const assetId = newId("r");
  await repository.putAsset(assetId, new Blob([bytes], { type: json.mediaType }));
  const record: RenderRecord = { id: newId("rv"), assetId, sourceAssetId, key: sceneKey(scene), concept: design.concept, createdAt: Date.now(), model: json.model };

  // keep storage bounded: drop the oldest renders beyond the limit
  const existing = p.renders ?? [];
  const prune = existing.length + 1 > MAX_RENDERS ? existing.slice(0, existing.length + 1 - MAX_RENDERS).map((r) => r.assetId) : [];
  await Promise.all(prune.map((id) => repository.removeAsset(id)));
  return { ok: true, record, prune };
}

/**
 * Read where the new lights are in a relit picture and build a plan that
 * follows it. Returns null when the reading isn't available or usable; the
 * current plan is then kept.
 */
export async function matchPlanToRender(p: Project, design: Design, sourceAssetId: string, renderAssetId: string): Promise<{ ok: true; design: Design } | { ok: false; reason: string }> {
  const [before, after] = await Promise.all([repository.getAsset(sourceAssetId), repository.getAsset(renderAssetId)]);
  if (!before || !after) return { ok: false, reason: "the pictures couldn't be found in this browser" };
  const [b, a] = await Promise.all([shrinkWithSize(before, 1024), shrinkWithSize(after, 1024)]);
  const room = resolveProjectRoom(p);
  try {
    const res = await fetch("/api/read-render", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        before: { mediaType: "image/jpeg", data: b.data },
        after: { mediaType: "image/jpeg", data: a.data },
        room: { spaceType: p.spaceType, lengthM: room.length, widthM: room.width, ceilingM: room.ceilingHeight },
      }),
    });
    let json: ReadRenderResponse;
    try {
      json = (await res.json()) as ReadRenderResponse;
    } catch {
      return { ok: false, reason: res.status === 504 ? "reading the picture took too long" : `the reading service returned an error (${res.status})` };
    }
    if (!json.ok) return { ok: false, reason: json.message };
    const next = designFromRender(p, design, json.reading);
    return next ? { ok: true, design: { ...next, matchedRender: renderAssetId } } : { ok: false, reason: "no general or accent lights were found in the picture" };
  } catch {
    return { ok: false, reason: "couldn't reach the reading service" };
  }
}
