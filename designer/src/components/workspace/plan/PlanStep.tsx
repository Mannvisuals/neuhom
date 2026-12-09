"use client";

import { askKept } from "@/lib/design/brief";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, Download, ImageIcon, Loader2, MessageCircle, Moon, PencilRuler, RefreshCw, TriangleAlert } from "lucide-react";
import { DEFAULT_CONFIG } from "@/lib/lighting";
import { Badge, Button, Panel, cn } from "@/components/ui/primitives";
import { analyseSpaceRuleBased } from "@/lib/design/analysis";
import { evaluateDesign } from "@/lib/design/evaluate";
import { generateDesign } from "@/lib/design/generate";
import { readAndChooseLook } from "@/lib/design/pipeline";
import { designInputs } from "@/lib/design/inputs";
import {
  FEATURE_WALL_SHORT,
  NEUHOM_WHATSAPP,
  brightnessWord,
  colourWord,
  describeLights,
  fittingList,
  planHeadline,
  whatsappMessage,
} from "@/lib/design/plainPlan";
import { formatLength, resolveProjectRoom } from "@/lib/design/room";
import { CONCEPTS, LAYERS, type Concept, type Design } from "@/lib/design/types";
import { spaceLabel } from "@/lib/project/options";
import { useWorkspace } from "@/lib/project/store";
import { useAssetUrl } from "@/lib/project/useAssetUrl";
import { NightPreview } from "./NightPreview";
import { RelitView } from "./RelitView";
import { checkPlan, type PlanCheck } from "@/lib/design/checklist";
import { suggestionInPlan } from "@/lib/design/plan";
import { photoWalls } from "@/lib/visual/scene";
import type { Project, Wall } from "@/lib/project/types";

type PhotoPos = "left_wall" | "far_wall" | "right_wall" | "near_wall";
const PHOTO_POS: { value: PhotoPos; label: string }[] = [
  { value: "left_wall", label: "On the left" },
  { value: "far_wall", label: "Facing the camera" },
  { value: "right_wall", label: "On the right" },
  { value: "near_wall", label: "Behind the camera" },
];

const LAYER_NAME: Record<string, string> = { ambient: "General light", task: "Task", accent: "Accent", decorative: "Decorative" };

/** The formulas, inputs and assumptions behind the headline numbers. */
function HowWorkedOut({ m }: { m: ReturnType<typeof evaluateDesign> }) {
  const c = m.calc;
  return (
    <div className="mt-6 rounded-md border border-line bg-paper px-4 py-3.5 text-[12.5px] leading-snug text-ink-2">
      <div className="mb-2 eyebrow">How these numbers are worked out</div>
      <ul className="flex flex-col gap-1.5">
        <li>
          <span className="font-medium text-ink">Light level</span> — lumen method: rated lumens × utilisation factor × maintenance factor ÷ floor area. General light only
          (downlights and cove); task and accent light are on top. Rated {c.ambientLumens.toLocaleString("en-IN")} lm → about {c.deliveredLumens.toLocaleString("en-IN")} lm reaching the work surface (average UF ×
          MF ≈ {c.ambientLumens ? Math.round((c.deliveredLumens / c.ambientLumens) * 100) / 100 : 0}; MF {c.maintenanceFactor}
          {c.coveWatts ? "; a cove's UF is low because its light bounces off the ceiling first" : ""}) over {c.areaM2} m²{c.sizesEstimated ? " (estimated size)" : ""}. Utilisation factors are a generic model, not product photometry — this is an estimate, not a simulation.
        </li>
        <li>
          <span className="font-medium text-ink">Power density</span> — connected watts ÷ floor area: {Math.round(m.connectedLoadW)} W ÷ {c.areaM2} m² ={" "}
          {Math.round(m.lpdWPerM2 * 10) / 10} W/m²{c.coveWatts ? `, of which the cove is ${c.coveWatts} W` : ""}. Homes usually land around 3–6 W/m².
        </li>
        <li>
          <span className="font-medium text-ink">Energy</span> — watts × hours a day × 365, every light at full output (dimming would lower it):
          <table className="mt-1.5 w-full max-w-md text-[12px] tabular">
            <thead>
              <tr className="text-muted">
                <th className="py-0.5 text-left font-normal">Layer</th>
                <th className="py-0.5 text-right font-normal">W</th>
                <th className="py-0.5 text-right font-normal">h/day</th>
                <th className="py-0.5 text-right font-normal">kWh/yr</th>
              </tr>
            </thead>
            <tbody>
              {c.byLayer
                .filter((r) => r.watts > 0)
                .map((r) => (
                  <tr key={r.layer}>
                    <td className="py-0.5">{LAYER_NAME[r.layer]}</td>
                    <td className="py-0.5 text-right">{r.watts}</td>
                    <td className="py-0.5 text-right">{r.hoursPerDay}</td>
                    <td className="py-0.5 text-right">{r.kWhPerYear}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <span className="text-muted">
            Daily use {c.dailyHours} h for general and task light (Neuhom default for this room); accent and decorative about 60% of that. Tariff ₹{c.tariffPerKWh}/kWh (varies by state).
          </span>
        </li>
      </ul>
    </div>
  );
}

/** Purpose first: what the room needs, how the plan meets each need, and what was left out and why. */
function RoomNeeds({ needs, design }: { needs: NonNullable<Design["needs"]>; design: Design }) {
  const mark = { met: "✓", needs_info: "?", not_needed: "–" } as const;
  const tone = { met: "text-ok", needs_info: "text-warn", not_needed: "text-muted" } as const;
  return (
    <section className="rounded-lg border border-line bg-surface px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">What this room needs</h2>
        <span className="text-[12.5px] text-muted">Every light is here for one of these reasons</span>
      </div>
      <ul className="mt-3 flex flex-col gap-2.5">
        {needs.map((n) => {
          const codes = design.fixtures.filter((f) => f.intent?.need === n.id).map((f) => f.code);
          return (
            <li key={n.id} className="flex gap-2.5 text-[13px] leading-snug">
              <span className={cn("mt-px w-3 shrink-0 text-center font-semibold", tone[n.status])} aria-hidden>
                {mark[n.status]}
              </span>
              <span>
                <span className="font-medium">{n.label}</span>
                {codes.length > 0 && <span className="text-muted"> · {codes.join(", ")}</span>}
                {n.status === "not_needed" && <span className="text-muted"> · not included</span>}
                {n.status === "needs_info" && <span className="text-warn"> · confirm details</span>}
                <span className="block text-ink-2">{n.reason}</span>
                {n.quantityReason && <span className="block text-[12px] text-muted">Quantity: {n.quantityReason}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function DesignChecks({ checks }: { checks: PlanCheck[] }) {
  const passed = checks.filter((c) => c.status === "pass").length;
  const tone = { pass: "text-ok", warn: "text-warn", fail: "text-danger", info: "text-muted" } as const;
  const mark = { pass: "✓", warn: "!", fail: "✕", info: "?" } as const;
  return (
    <section className="rounded-lg border border-line bg-surface px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">Design checks</h2>
        <span className="text-[12.5px] text-muted">
          {passed} of {checks.length} passed · from the Neuhom lighting knowledge base
        </span>
      </div>
      <ul className="mt-3 grid gap-x-6 gap-y-2 md:grid-cols-2">
        {checks.map((c) => (
          <li key={c.id} className="flex gap-2.5 text-[13px] leading-snug">
            <span className={cn("mt-px w-3 shrink-0 text-center font-semibold", tone[c.status])} aria-label={c.status}>
              {mark[c.status]}
              <span className="sr-only">{c.status === "info" ? "not enough information" : c.status}</span>
            </span>
            <span>
              <span className="font-medium">{c.label}.</span> <span className="text-muted">{c.note}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ShapePicker({ runsAway, onPick }: { runsAway: boolean; onPick: (away: boolean) => void }) {
  const opts = [
    { away: false, label: "Side to side" },
    { away: true, label: "Away from the camera" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-paper px-4 py-2.5 print:hidden">
      <span className="text-[12.5px] text-ink-2">The room&apos;s long side runs</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Which way the room's long side runs in your photo">
        {opts.map((o) => (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={runsAway === o.away}
            onClick={() => onPick(o.away)}
            className={cn(
              "rounded-full border px-3 py-1 text-[12px] font-medium transition-colors",
              runsAway === o.away ? "border-ink bg-ink text-canvas" : "border-line-strong bg-surface text-ink-2 hover:text-ink",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function PhotoWallPicker({ label, current, onPick }: { label: string; current: PhotoPos; onPick: (p: PhotoPos) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-paper px-4 py-2.5 print:hidden">
      <span className="text-[12.5px] text-ink-2">
        In your photo, the <span className="font-medium lowercase text-ink">{label}</span> is
      </span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Where the ${label.toLowerCase()} is in your photo`}>
        {PHOTO_POS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={current === o.value}
            onClick={() => onPick(o.value)}
            className={cn(
              "rounded-full border px-3 py-1 text-[12px] font-medium transition-colors",
              current === o.value ? "border-ink bg-ink text-canvas" : "border-line-strong bg-surface text-ink-2 hover:text-ink",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const STYLE_CHOICES: Concept[] = ["tailored", "warm_cosy", "minimal_functional", "premium_architectural", "bright_contemporary"];
const STYLE_LABEL: Partial<Record<Concept, string>> = { tailored: "Made for you", minimal_functional: "Minimal", premium_architectural: "Premium", bright_contemporary: "Bright" };

const SOURCE: Record<string, string> = {
  neuhom_default: "Neuhom default",
  standard_guidance: "Standard",
  generic_model: "Generic model",
  photo_estimate: "From photo",
  user_estimate: "Your estimate",
  product_data: "Neuhom catalogue",
};

export function PlanStep() {
  const p = useWorkspace((s) => s.project)!;
  const setDesign = useWorkspace((s) => s.setDesign);
  const saveVersion = useWorkspace((s) => s.saveVersion);
  const setStep = useWorkspace((s) => s.setStep);
  const design = p.design;
  const inputs = useMemo(() => designInputs(p), [p]);
  const stale = !!design && design.inputs !== undefined && design.inputs !== inputs;

  // Create the plan on arrival; refresh it automatically if inputs changed and the user hasn't edited it.
  useEffect(() => {
    if (!design) setDesign(generateDesign(p, "tailored"), "First plan");
    else if (stale && !design.edited) setDesign(generateDesign(p, design.concept));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, stale]);

  const [view, setView] = useState<"night" | "relit" | null>(null);
  const [techOpen, setTechOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const update = useWorkspace((s) => s.update);

  async function retryAi() {
    setRetrying(true);
    const next = await readAndChooseLook(p, true);
    setRetrying(false);
    update(() => next);
    if (!next.aiError) {
      if (design?.edited) saveVersion("Before AI re-read");
      setDesign(generateDesign(next, "tailored"), "Look from AI photo reading");
    }
  }
  const room = useMemo(() => resolveProjectRoom(p), [p]);
  const metrics = useMemo(() => (design ? evaluateDesign(p, design) : null), [p, design]);
  const analysis = useMemo(() => analyseSpaceRuleBased(p), [p]);
  const roomPhotos = p.assets.filter((a) => a.kind === "room_photo");
  // the relit photo is the first thing people see when they gave us a photo
  const activeView = view ?? (roomPhotos.length ? "relit" : "night");

  if (!design || !metrics) {
    return (
      <div className="flex flex-1 items-center justify-center gap-3 text-muted">
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-ink" /> Creating your lighting plan…
      </div>
    );
  }

  const unit = p.space.unit;
  const lines = fittingList(design, p);
  const sentences = describeLights(design, p);
  const bright = brightnessWord(metrics.state, metrics.density.effective, metrics.density.target);
  const colour = colourWord(design.cct);
  const featureLabel = FEATURE_WALL_SHORT[p.spaceType] ?? "Feature wall";
  const waText = whatsappMessage(design, p, metrics, (m) => formatLength(m, unit));
  const waHref = `https://wa.me/${NEUHOM_WHATSAPP}?text=${encodeURIComponent(waText)}`;
  const std = DEFAULT_CONFIG.standards[p.spaceType];

  function chooseStyle(c: Concept) {
    if (!design || c === design.concept) return;
    if (design.edited && !confirm("Switch style? Your customised plan will be kept in Versions inside the editor.")) return;
    if (design.edited) saveVersion("Customised plan (before style change)");
    setDesign(generateDesign(p, c), `${CONCEPTS.find((x) => x.value === c)?.label} style`);
  }

  /** The user says where the feature wall is in their photo: move it in the plan and redo the design. */
  function pickFeatureWall(pos: PhotoPos) {
    const map = photoWalls(p.space.photoFacing);
    const wall = (Object.keys(map) as Wall[]).find((w) => map[w] === pos)!;
    if (!design || wall === p.space.featureWall) return;
    const next = { ...p, space: { ...p.space, featureWall: wall } };
    update(() => next);
    if (design.edited) saveVersion("Customised plan (before moving the feature wall)");
    setDesign(generateDesign(next, design.concept), "Feature wall set from your photo");
  }

  /** Which way the room runs in the photo; turns the plan (swaps length and width) if needed. */
  const yIsAway = (p.space.photoFacing ?? "top") === "top" || (p.space.photoFacing ?? "top") === "bottom";
  // use the size the plan actually uses (a rough size may not be saved as length / width)
  const lenV = room.length;
  const widV = room.width;
  const square = Math.abs(lenV - widV) < 0.05;
  const runsAway: boolean = yIsAway ? widV > lenV : lenV > widV;
  function pickShape(away: boolean) {
    if (!design || square || runsAway === away) return;
    const keep = (d: Project["space"]["length"], v: number) => ({ ...d, value: v, unknown: false, approx: d.approx ?? (d.value === null || d.unknown) });
    const next = { ...p, space: { ...p.space, length: keep(p.space.length, widV), width: keep(p.space.width, lenV) } };
    update(() => next);
    if (design.edited) saveVersion("Customised plan (before turning the room)");
    setDesign(generateDesign(next, design.concept), away ? "Room runs away from the camera" : "Room runs side to side");
  }

  function refresh() {
    if (!design) return;
    saveVersion("Customised plan (before update)");
    setDesign(generateDesign(p, design.concept), "Updated from new room details");
  }

  return (
    <>
      <div className="flex-1">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-8 px-4 pt-8 pb-28 sm:px-8 sm:pt-12 print:max-w-none print:p-0">
          {/* ── Heading ── */}
          <div className="flex flex-col gap-3 animate-fade-up">
            <span className="eyebrow text-brass">Your lighting plan</span>
            <h1 className="max-w-[24ch] font-display text-[30px] leading-[1.12] tracking-[-0.01em] sm:text-[38px]">{planHeadline(design, p, metrics)}</h1>
            <p className="max-w-[62ch] text-[14.5px] leading-relaxed text-ink-2">
              Based on the details you shared about your {spaceLabel(p).toLowerCase()}. Try another style below, share it with our team, or customise every light yourself.
            </p>
          </div>

          {stale && design.edited && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warn/30 bg-warn-soft px-4 py-3 text-[13.5px] text-warn print:hidden">
              <TriangleAlert className="h-4 w-4 shrink-0" />
              <span className="flex-1">You changed your room details after customising this plan.</span>
              <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={refresh}>
                Update plan
              </Button>
            </div>
          )}

          {/* ── Style choice ── */}
          <div className="flex flex-col gap-2.5 print:hidden">
            <span className="text-[13px] font-medium text-ink-2">Style</span>
            <div role="radiogroup" aria-label="Lighting style" className="flex flex-wrap gap-2">
              {STYLE_CHOICES.map((c) => {
                const meta = CONCEPTS.find((x) => x.value === c)!;
                const active = design.concept === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={meta.description}
                    onClick={() => chooseStyle(c)}
                    className={cn(
                      "h-9 rounded-full border px-4 text-[13px] font-medium transition-colors",
                      active ? "border-ink bg-ink text-canvas" : "border-line-strong bg-surface text-ink-2 hover:text-ink",
                    )}
                  >
                    {c === "tailored" && p.requirements.brief ? p.requirements.brief.headline : STYLE_LABEL[c] ?? meta.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── The look (design brief) ── */}
          {p.requirements.brief && design.concept === "tailored" && (
            <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="eyebrow">The look</span>
                  <div className="mt-1 font-display text-[22px] leading-tight">{p.requirements.brief.headline}</div>
                </div>
                <Badge tone={p.requirements.brief.source === "ai" ? "brass" : "neutral"}>
                  {p.requirements.brief.source === "ai" ? "Chosen by AI from your photo and words" : "Chosen from your description"}
                </Badge>
              </div>
              {p.requirements.brief.source === "rules" && (p.aiError || p.assets.length > 0) && (
                <div className="flex flex-wrap items-center gap-3 rounded-md bg-warn-soft px-3 py-2.5 text-[13px] text-warn print:hidden">
                  <TriangleAlert className="h-4 w-4 shrink-0" />
                  <span className="flex-1">{p.aiError ? `Your photo wasn't analysed: ${p.aiError}` : "Your photo wasn't analysed, so the look is based on your words only."}</span>
                  <Button size="sm" onClick={retryAi} disabled={retrying} icon={retrying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}>
                    {retrying ? "Reading your photo…" : "Try AI again"}
                  </Button>
                </div>
              )}
              {(p.requirements.vibe || (p.requirements.vibeChips?.length ?? 0) > 0) && (
                <p className="text-[13px] text-muted">
                  You asked for: “{[p.requirements.vibe?.trim(), ...(p.requirements.vibeChips ?? [])].filter(Boolean).join(", ")}”
                </p>
              )}
              {(() => {
                const asks = p.requirements.brief.honoured ?? [];
                const kept = p.design ? asks.filter((h) => askKept(h, p.design!)) : [];
                const lost = p.design ? asks.filter((h) => !askKept(h, p.design!)) : [];
                return (
                  <>
                    {!!kept.length && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
                        <span className="text-muted">Kept exactly as you asked:</span>
                        {kept.map((h) => (
                          <Badge key={h} tone="brass">
                            {h}
                          </Badge>
                        ))}
                      </div>
                    )}
                    {!!lost.length && (
                      <p className="text-[12.5px] font-medium text-[#9a4a1f]">
                        Not in this plan yet: {lost.join(", ")}. Add them in Customise, or talk to a Neuhom expert.
                      </p>
                    )}
                  </>
                );
              })()}
              <ul className="flex flex-col gap-1.5">
                {p.requirements.brief.rationale.map((r, i) => (
                  <li key={i} className="flex gap-2.5 text-[13.5px] leading-snug text-ink-2">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-brass" />
                    {r}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* ── Preview + feel ── */}
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
            <Panel className="overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5 print:hidden">
                <div className="flex gap-1">
                  {roomPhotos.length > 0 && (
                    <ViewTab active={activeView === "relit"} onClick={() => setView("relit")} icon={<ImageIcon className="h-3.5 w-3.5" />}>
                      Your room, relit
                    </ViewTab>
                  )}
                  <ViewTab active={activeView === "night"} onClick={() => setView("night")} icon={<Moon className="h-3.5 w-3.5" />}>
                    Where the light falls
                  </ViewTab>
                </div>
              </div>
              {activeView === "relit" ? (
                <>
                  <PhotoWallPicker label={featureLabel} current={photoWalls(p.space.photoFacing)[p.space.featureWall]} onPick={pickFeatureWall} />
                  {!square && <ShapePicker runsAway={runsAway} onPick={pickShape} />}
                  <RelitView key={design.id} design={design} photos={roomPhotos} />
                </>
              ) : (
                <>
                  <div className="bg-[#15130f]">
                    <NightPreview
                      room={room}
                      fixtures={design.fixtures}
                      unit={unit}
                      windows={p.space.windows}
                      featureWall={p.space.featureWall}
                      featureLabel={featureLabel}
                      className="mx-auto block max-h-[460px] w-full"
                    />
                  </div>
                  <p className="border-t border-line px-4 py-2.5 text-[12px] text-muted">
                    Top view of your room at night, showing where light falls. An illustration, not a photo-realistic render.
                  </p>
                </>
              )}
            </Panel>

            <div className="flex flex-col gap-6">
              <Panel className="divide-y divide-line">
                <Feel label="Brightness" value={bright.label} note={bright.note} tone={metrics.state === "ok" ? "ok" : "warn"} />
                <Feel label="Light colour" value={colour.label} note={colour.note} swatch={design.cct} />
                <Feel label="Electricity" value={`About ₹${(Math.round(metrics.annualCost / 100) * 100 || metrics.annualCost).toLocaleString("en-IN")} a year`} note={`${Math.round(metrics.connectedLoadW)} W when everything is on`} />
              </Panel>
              {metrics.quality.status === "preliminary" && (
                <div className="flex gap-2.5 rounded-lg border border-line bg-surface px-4 py-3 text-[12.5px] leading-snug text-ink-2">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
                  <span>
                    Some room sizes were estimated, so quantities may change. <button type="button" onClick={() => setStep("space")} className="font-medium text-brass-ink underline-offset-2 hover:underline print:hidden">Add measurements</button>
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* ── What the lights do ── */}
          <section className="flex flex-col gap-4">
            <h2 className="text-[17px] font-semibold">What each light does</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {sentences.map((s, i) => (
                <li key={i} className="flex gap-3 rounded-lg border border-line bg-surface px-4 py-3.5 text-[14px] leading-snug">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: LAYERS.find((l) => l.value === s.layer)!.color }} />
                  {s.text}
                </li>
              ))}
            </ul>
          </section>

          {/* ── AI observations ── */}
          {p.aiReading && (
            <section className="flex flex-col gap-4">
              <div>
                <h2 className="text-[17px] font-semibold">What we noticed in your photos</h2>
                <p className="mt-0.5 text-[13px] text-muted">AI observations from your photo. Each suggestion shows whether the plan includes it; the fitting list is the specification.</p>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <ul className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-4 py-3.5">
                  {p.aiReading.reading.observations.map((o, i) => (
                    <li key={i} className="flex gap-2.5 text-[13.5px] leading-snug">
                      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-brass" />
                      {o.text}
                    </li>
                  ))}
                </ul>
                {p.aiReading.reading.suggestions.length > 0 && (
                  <ul className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-4 py-3.5">
                    {p.aiReading.reading.suggestions.map((sg, i) => {
                      const st = suggestionInPlan(sg.text, sg.layer, design);
                      return (
                        <li key={i} className="flex gap-2.5 text-[13.5px] leading-snug text-ink-2">
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: LAYERS.find((l) => l.value === sg.layer)!.color }} />
                          <span>
                            {sg.text}{" "}
                            <span className={cn("whitespace-nowrap text-[12px] font-medium", st.status === "in_plan" ? "text-ok" : st.status === "advice" ? "text-muted" : "text-warn")}>
                              {st.status === "in_plan" ? `· In the plan: ${st.codes.slice(0, 6).join(", ")}${st.codes.length > 6 ? "…" : ""}` : st.status === "advice" ? "· Advice (no fitting)" : "· Not in this plan"}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          )}

          {/* ── Fitting list (BOQ, quantities only) ── */}
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-[17px] font-semibold">What you&apos;ll need</h2>
                <p className="mt-0.5 text-[13px] text-muted">Fitting list with quantities. Prices will be added with the Neuhom product catalogue.</p>
              </div>
              <Badge tone="neutral">{lines.length} items</Badge>
            </div>
            <Panel className="overflow-hidden">
              <table className="w-full text-left text-[13.5px]">
                <thead className="border-b border-line bg-paper text-[11.5px] uppercase tracking-[0.06em] text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Item</th>
                    <th className="hidden px-4 py-2.5 font-semibold sm:table-cell">Where</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {lines.map((l) => (
                    <tr key={l.key} className="align-top">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 font-medium">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: LAYERS.find((x) => x.value === l.layer)!.color }} />
                          {l.name}
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-px text-[10.5px] font-medium",
                              l.status === "catalogue" ? "bg-ok-soft text-ok" : l.status === "sourced" ? "bg-brass-soft text-brass-ink" : "bg-paper text-ink-2 ring-1 ring-line",
                            )}
                          >
                            {l.status === "catalogue" ? "Catalogue" : l.status === "sourced" ? "Sourced" : "Custom"}
                          </span>
                        </div>
                        <div className="mt-0.5 pl-4 text-[12px] text-muted tabular">{l.spec}</div>
                        <div className="mt-0.5 pl-4 text-[12px] text-ink-2 sm:hidden">{l.where}</div>
                      </td>
                      <td className="hidden px-4 py-3 text-ink-2 sm:table-cell">{l.where}</td>
                      <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular">{l.unit === "m" ? `${l.approx ? "≈ " : ""}${formatLength(l.quantity, unit)}` : `${l.quantity} ${l.quantity === 1 ? "pc" : "pcs"}`}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-line bg-paper text-[13px]">
                  <tr>
                    <td className="px-4 py-3 font-semibold" colSpan={1}>
                      Total
                    </td>
                    <td className="hidden sm:table-cell" />
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular">
                      {metrics.totalFixtures} pcs{metrics.totalLinearMetres ? ` + ${formatLength(metrics.totalLinearMetres, unit)}` : ""}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </Panel>
            <p className="text-[12px] text-muted">
              Fittings are typical LED specifications used to size your plan; a Neuhom expert can match them to specific products.
            </p>
          </section>

          {/* ── Design checks (knowledge base §11) ── */}
          {design.needs && design.needs.length > 0 && <RoomNeeds needs={design.needs} design={design} />}
          <DesignChecks checks={checkPlan(p, design, metrics)} />

          {/* ── Technical details (collapsed) ── */}
          <section className="rounded-lg border border-line bg-surface">
            <button type="button" onClick={() => setTechOpen((o) => !o)} aria-expanded={techOpen} className="flex w-full items-center justify-between px-5 py-4 text-left print:hidden">
              <span>
                <span className="block text-[14.5px] font-semibold">Technical details</span>
                <span className="block text-[12.5px] text-muted">Light levels, power and assumptions — for your electrician or designer</span>
              </span>
              <ChevronDown className={cn("h-4 w-4 text-muted transition-transform", techOpen && "rotate-180")} />
            </button>
            <div className={cn("border-t border-line px-5 py-5", !techOpen && "hidden print:block")}>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-[13px] sm:grid-cols-3 lg:grid-cols-5">
                <Tech label="General light" value={`${Math.round(metrics.density.effective)} lm/sq ft`} sub={`Neuhom standard ${metrics.density.min}–${metrics.density.max}`} />
                <Tech label="Average light level" value={`${metrics.calc.sizesEstimated ? "≈ " : ""}${metrics.ambient.achievedLux} lux`} sub={`general light (downlights${metrics.ambient.fromCoveLux ? " + cove" : ""}), estimate; guidance ${metrics.ambient.min}–${metrics.ambient.max}`} />
                <Tech label="Colour temperature" value={`${design.cct} K`} sub={`${std.cct.min}–${std.cct.max} K for this room`} />
                <Tech label="Connected load" value={`${Math.round(metrics.connectedLoadW)} W`} sub={`${metrics.calc.sizesEstimated ? "≈ " : ""}${Math.round(metrics.lpdWPerM2 * 10) / 10} W/m² of floor`} />
                <Tech label="Energy" value={`${Math.round(metrics.annualKWh)} kWh/yr`} sub={`≈ ₹${metrics.annualCost.toLocaleString("en-IN")} at ₹${metrics.calc.tariffPerKWh}/kWh, all at full output`} />
              </dl>
              <HowWorkedOut m={metrics} />
              <div className="mt-6 grid gap-6 md:grid-cols-2">
                <div>
                  <div className="mb-2 eyebrow">Installation notes</div>
                  <ul className="flex flex-col gap-1.5 text-[12.5px] leading-snug text-ink-2">
                    {analysis.considerations.map((c) => (
                      <li key={c} className="flex gap-2">
                        <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-muted" />
                        {c}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="mb-2 eyebrow">Assumptions</div>
                  <ul className="flex flex-col divide-y divide-line text-[12.5px]">
                    {metrics.assumptions.map((a) => (
                      <li key={a.id} className="flex items-baseline justify-between gap-3 py-1.5">
                        <span className="text-ink-2">
                          {a.label}: <span className="tabular text-ink">{a.value}{a.unit ? ` ${a.unit}` : ""}</span>
                        </span>
                        <span className="shrink-0 text-[11px] text-muted">{SOURCE[a.source] ?? a.source}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <p className="mt-5 text-[11.5px] leading-snug text-muted">
                Estimated with the lumen method using generic data — not a photometric simulation. {p.aiReading ? "Room details were checked against an AI reading of your photos; quantities come from the Neuhom standard." : "Plan based on the details entered; photos were not analysed."}
              </p>
            </div>
          </section>
        </div>
      </div>

      {/* ── Action bar ── */}
      <div className="sticky bottom-0 z-20 border-t border-line bg-paper/95 backdrop-blur print:hidden">
        <div className="mx-auto flex min-h-16 max-w-[1120px] flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-8">
          <Button variant="ghost" icon={<ArrowLeft className="h-4 w-4" />} onClick={() => setStep(p.requirements.brief ? "start" : "needs")} className="hidden sm:inline-flex">
            Back
          </Button>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <Button variant="ghost" icon={<Download className="h-4 w-4" />} onClick={() => window.print()}>
              <span className="hidden sm:inline">Download</span> PDF
            </Button>
            <Button variant="ghost" onClick={() => setStep("space")}>
              Edit details
            </Button>
            <Button variant="secondary" icon={<PencilRuler className="h-4 w-4" />} onClick={() => setStep("design")}>
              Customise
            </Button>
            <a href={waHref} target="_blank" rel="noopener noreferrer">
              <Button variant="primary" icon={<MessageCircle className="h-4 w-4" />}>
                Talk to a Neuhom expert
              </Button>
            </a>
          </div>
        </div>
      </div>
    </>
  );
}

function ViewTab({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn("flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium transition-colors", active ? "bg-sunken text-ink" : "text-muted hover:text-ink")}
    >
      {icon}
      {children}
    </button>
  );
}

function Feel({ label, value, note, tone, swatch }: { label: string; value: string; note: string; tone?: "ok" | "warn"; swatch?: number }) {
  return (
    <div className="flex items-start gap-4 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="text-[12px] text-muted">{label}</div>
        <div className={cn("mt-0.5 flex items-center gap-2 text-[19px] font-semibold tracking-[-0.01em]", tone === "warn" && "text-warn")}>
          {swatch && <span className="h-3.5 w-3.5 rounded-full border border-black/10" style={{ background: swatch <= 2700 ? "#f3c27e" : swatch <= 3000 ? "#f6d9a8" : swatch <= 3500 ? "#f7e6c6" : "#f4efe4" }} />}
          {value}
        </div>
        <div className="mt-0.5 text-[12.5px] leading-snug text-ink-2">{note}</div>
      </div>
    </div>
  );
}

function Tech({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div>
      <dt className="text-[11.5px] text-muted">{label}</dt>
      <dd className="text-[15px] font-semibold tabular">{value}</dd>
      <dd className="text-[11.5px] text-muted">{sub}</dd>
    </div>
  );
}
