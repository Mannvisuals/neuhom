"use client";

import { newId } from "@/lib/design/generate";
import type { Design } from "@/lib/design/types";
import { repository } from "@/lib/project/repository";
import type { Project, RenderRecord } from "@/lib/project/types";
import { buildScene, sceneKey } from "./scene";
import type { VisualiseResponse } from "@/app/api/visualise/route";
import type { CheckVisualResponse } from "@/app/api/check-visual/route";

const MAX_EDGE = 1280;
const MAX_RENDERS = 12;

async function shrinkWithSize(blob: Blob): Promise<{ data: string; aspect: number }> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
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
export type RenderPhase = "drawing" | "checking" | "fixing";

async function postJson<T>(url: string, body: unknown): Promise<{ status: number; json: T | null }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      return { status: res.status, json: (await res.json()) as T };
    } catch {
      return { status: res.status, json: null };
    }
  } catch {
    return { status: 0, json: null };
  }
}

const b64ToBlob = (b64: string, type: string) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });

/**
 * Relight `sourceAssetId` with `design`, then have the picture checked
 * against the plan; if lights are missing or wrong, redo it once with the
 * checker's fixes. Returns the new render record (already stored) or an
 * error message.
 */
export async function createRender(
  p: Project,
  design: Design,
  sourceAssetId: string,
  onPhase?: (ph: RenderPhase) => void,
): Promise<{ ok: true; record: RenderRecord; prune: string[] } | { ok: false; code: string; message: string }> {
  const blob = await repository.getAsset(sourceAssetId);
  if (!blob) return { ok: false, code: "invalid_request", message: "The photo couldn't be found in this browser." };
  const scene = buildScene(p, design);
  const { data, aspect } = await shrinkWithSize(blob);
  const ask = (extra: Record<string, unknown> = {}) => postJson<VisualiseResponse>("/api/visualise", { image: { mediaType: "image/jpeg", data }, aspect, scene, ...extra });

  onPhase?.("drawing");
  const first = await ask();
  if (!first.json) {
    return { ok: false, code: "failed", message: first.status === 0 ? "Couldn't reach the visual service. Check your connection." : first.status === 504 ? "The visual took too long. Please try again." : `The visual service returned an error (${first.status}).` };
  }
  if (!first.json.ok) return first.json;
  let result = first.json;

  // self-check: does the picture show the planned lights? one corrected retry if not
  onPhase?.("checking");
  const small = await shrinkWithSize(b64ToBlob(result.image, result.mediaType));
  const check = await postJson<CheckVisualResponse>("/api/check-visual", { image: { mediaType: "image/jpeg", data: small.data }, scene });
  if (check.json?.ok && !check.json.matches && check.json.problems.length) {
    onPhase?.("fixing");
    const second = await ask({ fixes: check.json.problems, fixesToken: check.json.token });
    if (second.json?.ok) result = second.json;
  }

  const assetId = newId("r");
  await repository.putAsset(assetId, b64ToBlob(result.image, result.mediaType));
  const record: RenderRecord = { id: newId("rv"), assetId, sourceAssetId, key: sceneKey(scene), concept: design.concept, createdAt: Date.now(), model: result.model };

  // keep storage bounded: drop the oldest renders beyond the limit
  const existing = p.renders ?? [];
  const prune = existing.length + 1 > MAX_RENDERS ? existing.slice(0, existing.length + 1 - MAX_RENDERS).map((r) => r.assetId) : [];
  await Promise.all(prune.map((id) => repository.removeAsset(id)));
  return { ok: true, record, prune };
}
