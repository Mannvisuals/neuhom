"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, FileText, ImagePlus, Loader2, Sparkles, Trash2, Upload } from "lucide-react";
import type { SpaceType } from "@/lib/lighting";
import { Button, Chip, Field, NumberInput, Panel, TextInput, cn } from "@/components/ui/primitives";
import { analyseProject } from "@/lib/ai/client";
import { applyReadingAutomatically } from "@/lib/ai/suggestions";
import { VIBE_CHIPS, ruleBrief } from "@/lib/design/brief";
import { generateDesign, newId } from "@/lib/design/generate";
import { fromDisplay } from "@/lib/design/room";
import { SPACE_TYPES, defaultRequirements, spaceLabel } from "@/lib/project/options";
import { repository } from "@/lib/project/repository";
import { useWorkspace } from "@/lib/project/store";
import type { AssetMeta, Project } from "@/lib/project/types";
import { useAssetUrl } from "@/lib/project/useAssetUrl";

/** Typical sizes per room type, in feet: small / medium / large. */
const SIZE_PRESETS: Record<SpaceType, [number, number][]> = {
  living_room: [[12, 11], [16, 12], [20, 14]],
  bedroom: [[10, 10], [12, 11], [14, 12]],
  kitchen: [[8, 7], [10, 8], [12, 10]],
  dining_room: [[10, 9], [12, 10], [14, 12]],
  bathroom: [[6, 5], [8, 6], [10, 7]],
  balcony: [[6, 4], [10, 5], [15, 6]],
  office: [[10, 8], [15, 10], [20, 15]],
  retail: [[15, 10], [25, 15], [40, 20]],
  hospitality: [[20, 15], [30, 20], [50, 30]],
  custom: [[10, 10], [14, 12], [20, 15]],
};
const CEILINGS: { label: string; ft: number }[] = [
  { label: "Low · ~8.5 ft", ft: 8.5 },
  { label: "Standard · ~10 ft", ft: 10 },
  { label: "High · ~12 ft", ft: 12 },
  { label: "Double height", ft: 16 },
];

type SizeChoice = 0 | 1 | 2 | "exact" | "unknown";
type Phase = "idle" | "reading" | "look" | "calculating";

const MAX_BYTES = 15 * 1024 * 1024;

export function QuickStart() {
  const p = useWorkspace((s) => s.project)!;
  const update = useWorkspace((s) => s.update);
  const setDesign = useWorkspace((s) => s.setDesign);
  const setStep = useWorkspace((s) => s.setStep);
  const [aiOn, setAiOn] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [notice, setNotice] = useState<string | null>(null);
  const [size, setSize] = useState<SizeChoice>(p.space.length.value !== null && !p.space.length.approx ? "exact" : 1);
  const [ceilingFt, setCeilingFt] = useState(10);
  const [exact, setExact] = useState<{ l: number | null; w: number | null }>({
    l: p.space.length.value !== null ? Number((p.space.length.value * 3.28084).toFixed(1)) : null,
    w: p.space.width.value !== null ? Number((p.space.width.value * 3.28084).toFixed(1)) : null,
  });
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/analyse", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { configured?: boolean }) => setAiOn(!!j.configured))
      .catch(() => setAiOn(false));
  }, []);

  const req = p.requirements;
  const chips = req.vibeChips ?? [];
  const presets = SIZE_PRESETS[p.spaceType];
  const hasPlan = p.assets.some((a) => a.kind === "floor_plan");
  const busy = phase !== "idle";

  async function addFiles(files: FileList | File[]) {
    const added: AssetMeta[] = [];
    for (const file of Array.from(files)) {
      const isPdf = file.type === "application/pdf";
      if (!isPdf && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) continue;
      if (file.size > MAX_BYTES) continue;
      const id = newId("a");
      await repository.putAsset(id, file);
      const looksLikePlan = isPdf || /plan|layout|floor|drawing/i.test(file.name);
      added.push({ id, kind: looksLikePlan ? "floor_plan" : "room_photo", name: file.name, mime: file.type, size: file.size, addedAt: Date.now() });
    }
    if (added.length) update((x) => ({ ...x, assets: [...x.assets, ...added] }));
  }

  function setKind(id: string, kind: AssetMeta["kind"]) {
    update((x) => ({ ...x, assets: x.assets.map((a) => (a.id === id ? { ...a, kind } : a)) }));
  }

  async function removeAsset(id: string) {
    await repository.removeAsset(id);
    update((x) => ({ ...x, assets: x.assets.filter((a) => a.id !== id) }));
  }

  /** Put the chosen size and ceiling into the project. */
  function withSize(x: Project): Project {
    const ceiling = { value: fromDisplay(ceilingFt, "ft"), unknown: false, approx: true };
    if (size === "unknown") return { ...x, space: { ...x.space, length: { value: null, unknown: true }, width: { value: null, unknown: true }, ceilingHeight: ceiling } };
    if (size === "exact" && exact.l && exact.w) {
      return {
        ...x,
        space: { ...x.space, unit: "ft", length: { value: fromDisplay(Math.max(exact.l, exact.w), "ft"), unknown: false }, width: { value: fromDisplay(Math.min(exact.l, exact.w), "ft"), unknown: false }, ceilingHeight: ceiling },
      };
    }
    const [l, w] = presets[typeof size === "number" ? size : 1]!;
    return {
      ...x,
      space: { ...x.space, unit: "ft", length: { value: fromDisplay(l, "ft"), unknown: false, approx: true }, width: { value: fromDisplay(w, "ft"), unknown: false, approx: true }, ceilingHeight: ceiling },
    };
  }

  async function create() {
    setNotice(null);
    let proj = withSize({ ...p, name: p.name.trim() || `${spaceLabel(p)}${p.city ? ` · ${p.city}` : ""}` });
    update(() => proj);

    const canUseAi = aiOn && (proj.assets.length > 0 || !!req.vibe?.trim() || chips.length > 0);
    if (canUseAi) {
      setPhase(proj.assets.length ? "reading" : "look");
      const res = await analyseProject(proj);
      if (res.ok) {
        setPhase("look");
        const { project: applied, applied: keys } = applyReadingAutomatically(proj, res.reading, res.brief);
        proj = {
          ...applied,
          aiReading: { reading: res.reading, model: res.model, createdAt: Date.now(), imageCount: res.imageCount ?? 0, applied: keys, dismissed: [] },
          requirements: { ...applied.requirements, brief: { ...res.brief, source: "ai" } },
        };
      } else {
        setNotice(res.code === "rate_limited" ? res.message : "AI couldn't read this time, so the look was chosen from your description.");
        proj = { ...proj, requirements: { ...proj.requirements, brief: ruleBrief(proj) } };
      }
    } else {
      setPhase("look");
      proj = { ...proj, requirements: { ...proj.requirements, brief: ruleBrief(proj) } };
    }

    setPhase("calculating");
    update(() => proj);
    setDesign(generateDesign(proj, "tailored"), "First design");
    setStep("plan");
  }

  const sizeReady = size !== "exact" || (!!exact.l && !!exact.w && exact.l >= 3 && exact.w >= 3);

  return (
    <div className="flex-1">
      <div className="mx-auto flex max-w-[820px] flex-col gap-8 px-4 pt-8 pb-16 sm:px-8 sm:pt-12">
        <div className="flex flex-col gap-2 animate-fade-up">
          <span className="eyebrow text-brass">New design</span>
          <h1 className="font-display text-[32px] leading-[1.12] tracking-[-0.01em] sm:text-[40px]">Show us the space. Tell us the feel.</h1>
          <p className="max-w-[58ch] text-[15px] leading-relaxed text-ink-2">
            Neuhom reads your photo, picks a look that matches the mood you describe, and calculates every light for you. You can fine-tune it all afterwards.
          </p>
        </div>

        <Panel className="flex flex-col divide-y divide-line">
          {/* 1. Room type */}
          <section className="flex flex-col gap-3 p-5 sm:p-6">
            <Label n={1} title="Which space?" />
            <div role="radiogroup" aria-label="Type of space" className="flex flex-wrap gap-2">
              {SPACE_TYPES.filter((s) => s.value !== "custom").map((s) => (
                <Chip
                  key={s.value}
                  active={p.spaceType === s.value}
                  onClick={() =>
                    update((x) => (x.spaceType === s.value ? x : { ...x, spaceType: s.value, requirements: { ...defaultRequirements(s.value), vibe: x.requirements.vibe, vibeChips: x.requirements.vibeChips } }))
                  }
                >
                  {s.label}
                </Chip>
              ))}
            </div>
          </section>

          {/* 2. Photo / plan */}
          <section className="flex flex-col gap-3 p-5 sm:p-6">
            <Label n={2} title="Add a photo or floor plan" hint="Take the first photo from the doorway. A plan with sizes written on it is even better." />
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void addFiles(e.dataTransfer.files);
              }}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-line-strong bg-paper p-4"
            >
              {p.assets.map((a) => (
                <AssetThumb key={a.id} asset={a} onKind={(k) => setKind(a.id, k)} onRemove={() => removeAsset(a.id)} />
              ))}
              <button
                type="button"
                onClick={() => input.current?.click()}
                className="flex h-[104px] w-[132px] flex-col items-center justify-center gap-1.5 rounded-md border border-line-strong bg-surface text-[12.5px] font-medium text-ink-2 transition-colors hover:text-ink"
              >
                {p.assets.length ? <Upload className="h-4 w-4" /> : <ImagePlus className="h-5 w-5" strokeWidth={1.5} />}
                {p.assets.length ? "Add more" : "Add photos"}
              </button>
              <input
                ref={input}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="sr-only"
                aria-label="Upload photos or floor plan"
                onChange={(e) => {
                  if (e.target.files) void addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
            <p className="text-[11.5px] text-muted">
              Optional. JPG, PNG or PDF. Photos are analysed by our AI provider (Anthropic) when you create the design and are not used to train AI models.
            </p>
          </section>

          {/* 3. Vibe */}
          <section className="flex flex-col gap-3 p-5 sm:p-6">
            <Label n={3} title="Describe the feel you want" hint="In your own words — the mood, how you use the room, anything you love." />
            <textarea
              rows={3}
              maxLength={600}
              value={req.vibe ?? ""}
              onChange={(e) => update((x) => ({ ...x, requirements: { ...x.requirements, vibe: e.target.value } }))}
              placeholder={
                p.spaceType === "retail"
                  ? "e.g. A bright, premium showroom that makes the steel products shine"
                  : p.spaceType === "kitchen"
                    ? "e.g. Bright and clean for cooking, with a softer glow in the evening"
                    : "e.g. Warm and cosy for movie nights, but bright enough to read"
              }
              className="w-full rounded-md border border-line-strong bg-surface px-3 py-2.5 text-[14.5px] leading-relaxed placeholder:text-faint focus:border-brass focus:outline-none focus:ring-3 focus:ring-brass/15"
            />
            <div className="flex flex-wrap gap-2">
              {VIBE_CHIPS.map((c) => (
                <Chip
                  key={c.id}
                  active={chips.includes(c.label)}
                  onClick={() =>
                    update((x) => {
                      const cur = x.requirements.vibeChips ?? [];
                      return { ...x, requirements: { ...x.requirements, vibeChips: cur.includes(c.label) ? cur.filter((v) => v !== c.label) : [...cur, c.label] } };
                    })
                  }
                >
                  {c.label}
                </Chip>
              ))}
            </div>
          </section>

          {/* 4. Size */}
          <section className="flex flex-col gap-3 p-5 sm:p-6">
            <Label n={4} title="Roughly how big?" hint={hasPlan && aiOn ? "If your plan has sizes written on it, we'll use those instead." : "A rough size is fine — you can enter exact measurements later."} />
            <div role="radiogroup" aria-label="Room size" className="flex flex-wrap gap-2">
              {presets.map(([l, w], i) => (
                <Chip key={i} active={size === i} onClick={() => setSize(i as 0 | 1 | 2)}>
                  {["Small", "Medium", "Large"][i]} · {l} × {w} ft
                </Chip>
              ))}
              <Chip active={size === "exact"} onClick={() => setSize("exact")}>
                Enter size
              </Chip>
              <Chip active={size === "unknown"} onClick={() => setSize("unknown")}>
                Not sure
              </Chip>
            </div>
            {size === "exact" && (
              <div className="grid max-w-[360px] grid-cols-2 gap-3 animate-fade-up">
                <Field label="Length" htmlFor="ql">
                  <NumberInput id="ql" value={exact.l} unit="ft" step={0.5} min={3} max={300} onChange={(v) => setExact((e) => ({ ...e, l: v }))} />
                </Field>
                <Field label="Width" htmlFor="qw">
                  <NumberInput id="qw" value={exact.w} unit="ft" step={0.5} min={3} max={300} onChange={(v) => setExact((e) => ({ ...e, w: v }))} />
                </Field>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-ink-2">Ceiling</span>
              {CEILINGS.map((c) => (
                <Chip key={c.ft} active={ceilingFt === c.ft} onClick={() => setCeilingFt(c.ft)}>
                  {c.label}
                </Chip>
              ))}
            </div>
          </section>

          {/* name */}
          <section className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <Field label="Project name" htmlFor="qn" optional>
              <TextInput id="qn" value={p.name} placeholder={spaceLabel(p)} maxLength={80} onChange={(e) => update((x) => ({ ...x, name: e.target.value }))} />
            </Field>
            <Field label="City" htmlFor="qc" optional>
              <TextInput id="qc" value={p.city} placeholder="e.g. Pune" maxLength={60} onChange={(e) => update((x) => ({ ...x, city: e.target.value }))} />
            </Field>
          </section>
        </Panel>

        {notice && <p className="rounded-md bg-warn-soft px-4 py-3 text-[13px] text-warn">{notice}</p>}

        <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => setStep("project")} className="text-left text-[13px] font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline">
            Prefer to fill in every detail? Use the detailed setup
          </button>
          <Button variant="primary" size="lg" onClick={create} disabled={busy || !sizeReady} icon={busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}>
            {busy ? "Designing…" : "Create my design"} {!busy && <ArrowRight className="h-4 w-4" />}
          </Button>
        </div>

        {busy && <Progress phase={phase} withPhotos={p.assets.length > 0 && !!aiOn} />}
      </div>
    </div>
  );
}

function Label({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line-strong text-[11.5px] font-semibold tabular">{n}</span>
      <div>
        <div className="text-[15px] font-semibold">{title}</div>
        {hint && <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{hint}</p>}
      </div>
    </div>
  );
}

function AssetThumb({ asset, onKind, onRemove }: { asset: AssetMeta; onKind: (k: AssetMeta["kind"]) => void; onRemove: () => void }) {
  const url = useAssetUrl(asset.id);
  const pdf = asset.mime === "application/pdf";
  return (
    <div className="group relative w-[132px] overflow-hidden rounded-md border border-line bg-surface">
      <div className="h-[72px] bg-sunken">
        {pdf ? (
          <div className="flex h-full items-center justify-center text-muted">
            <FileText className="h-6 w-6" strokeWidth={1.25} />
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          url && <img src={url} alt={asset.name} className="h-full w-full object-cover" />
        )}
      </div>
      <div className="flex">
        {(["room_photo", "floor_plan"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onKind(k)}
            aria-pressed={asset.kind === k}
            className={cn("flex-1 py-1 text-[10.5px] font-semibold transition-colors", asset.kind === k ? "bg-ink text-canvas" : "text-muted hover:text-ink")}
          >
            {k === "room_photo" ? "Photo" : "Plan"}
          </button>
        ))}
      </div>
      <button type="button" onClick={onRemove} aria-label={`Remove ${asset.name}`} className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded bg-surface/95 text-danger opacity-0 shadow-panel transition-opacity group-hover:opacity-100 focus:opacity-100">
        <Trash2 className="h-3 w-3" />
      </button>
    </div>
  );
}

function Progress({ phase, withPhotos }: { phase: Phase; withPhotos: boolean }) {
  const steps: { id: Phase; label: string }[] = [
    ...(withPhotos ? [{ id: "reading" as Phase, label: "Reading your photos" }] : []),
    { id: "look", label: "Choosing the look" },
    { id: "calculating", label: "Calculating every light" },
  ];
  const idx = steps.findIndex((s) => s.id === phase);
  return (
    <Panel className="flex flex-col gap-2.5 p-5 animate-fade-up" aria-live="polite">
      {steps.map((s, i) => (
        <div key={s.id} className={cn("flex items-center gap-2.5 text-[13.5px]", i > idx ? "text-faint" : "text-ink")}>
          {i < idx ? <Check className="h-4 w-4 text-ok" /> : i === idx ? <Loader2 className="h-4 w-4 animate-spin text-brass" /> : <span className="h-4 w-4 rounded-full border border-line-strong" />}
          {s.label}
          {s.id === "reading" && i === idx && <span className="text-[12px] text-muted">· about 20–40 seconds</span>}
        </div>
      ))}
    </Panel>
  );
}
