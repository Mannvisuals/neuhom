"use client";

import { analyseProject } from "@/lib/ai/client";
import { applyReadingAutomatically } from "@/lib/ai/suggestions";
import type { Project } from "@/lib/project/types";
import { honourAsks, ruleBrief } from "./brief";

export type PipelinePhase = "reading" | "look";

/**
 * Read the photos (if AI is available), apply what it's sure about, and
 * choose the look. Falls back to a rule-based look, recording why.
 * Returns the updated project; the caller generates the design.
 */
export async function readAndChooseLook(p: Project, aiOn: boolean, onPhase?: (ph: PipelinePhase) => void): Promise<Project> {
  const hasInput = p.assets.length > 0 || !!p.requirements.vibe?.trim() || (p.requirements.vibeChips?.length ?? 0) > 0;
  if (!aiOn || !hasInput) {
    onPhase?.("look");
    return { ...p, aiError: null, requirements: { ...p.requirements, brief: ruleBrief(p) } };
  }
  onPhase?.(p.assets.length ? "reading" : "look");
  const res = await analyseProject(p);
  if (!res.ok) {
    return { ...p, aiError: res.message, requirements: { ...p.requirements, brief: ruleBrief(p) } };
  }
  onPhase?.("look");
  const look = res.brief ?? { ...ruleBrief(p), source: undefined };
  const { project: applied, applied: keys } = applyReadingAutomatically(p, res.reading, look);
  return {
    ...applied,
    aiError: null,
    aiReading: { reading: res.reading, model: res.model, createdAt: Date.now(), imageCount: res.imageCount ?? 0, applied: keys, dismissed: [] },
    requirements: { ...applied.requirements, brief: res.brief ? honourAsks({ ...res.brief, source: "ai" as const }, vibeText(p)) : ruleBrief(applied) },
  };
}

const vibeText = (p: Project) => `${p.requirements.vibe ?? ""} ${(p.requirements.vibeChips ?? []).join(" ")}`;
