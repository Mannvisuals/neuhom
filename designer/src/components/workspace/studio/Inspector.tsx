"use client";

import { Copy, Info, Trash2, X } from "lucide-react";
import type { ResolvedRoom } from "@/lib/lighting";
import { Button, Field, IconButton, NumberInput, Segmented, Select } from "@/components/ui/primitives";
import { fixtureLumens, fixtureWatts } from "@/lib/design/evaluate";
import { BEAM_OPTIONS, CCT_OPTIONS, CRI_OPTIONS, fittingsOfType, LINEAR_TYPES, productStatus, referenceById } from "@/lib/design/reference";
import { APPLICATIONS, PRODUCT_STATUS_LABEL, applicationName } from "@/lib/design/applications";
import { formatLength, fromDisplay, toDisplay } from "@/lib/design/room";
import { LAYERS, fixtureLength, isLinear, type Layer, type PlacedFixture } from "@/lib/design/types";
import { FIXTURE_TYPES, fixtureLabel } from "@/lib/project/options";
import type { FixtureType, Unit } from "@/lib/project/types";
import { FixtureGlyph } from "./FixtureSymbol";
import { changeType } from "./fixtureOps";

const IP = ["", "IP20", "IP44", "IP54", "IP65"];

export function Inspector({
  f,
  room,
  unit,
  onChange,
  onDuplicate,
  onDelete,
  onClose,
  onApplyCctToAll,
}: {
  f: PlacedFixture;
  room: ResolvedRoom;
  unit: Unit;
  onChange: (next: PlacedFixture) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
  onApplyCctToAll: (cct: number) => void;
}) {
  const linear = isLinear(f);
  const refs = fittingsOfType(f.type);
  const refMatch = (f.referenceId ? refs.find((r) => r.id === f.referenceId) : undefined) ?? refs.find((r) => !r.pending && r.lumens === f.lumens && r.watts === f.watts && r.beamAngle === f.beamAngle);
  const ref = f.referenceId ? referenceById(f.referenceId) : undefined;
  const status = f.specSource === "user_input" && !ref ? "custom" : productStatus(ref);
  const color = LAYERS.find((l) => l.value === f.layer)!.color;
  const per = linear ? "/m" : "";
  const set = (patch: Partial<PlacedFixture>) => onChange({ ...f, ...patch });
  const setSpec = (patch: Partial<PlacedFixture>) => onChange({ ...f, ...patch, specSource: "user_input", referenceId: undefined });

  return (
    <div className="flex flex-col animate-fade-up">
      <div className="flex items-center gap-2.5 border-b border-line px-5 py-4">
        <FixtureGlyph type={f.type} color={color} linear={linear} />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold">
            {f.code} <span className="font-normal text-ink-2">· {applicationName(f.application) ?? fixtureLabel(f.type)}</span>
          </div>
          <div className="text-[12px] text-muted tabular">
            {Math.round(fixtureLumens(f))} lm · {Math.round(fixtureWatts(f) * 10) / 10} W{linear ? ` · ${formatLength(fixtureLength(f), unit)}` : ""}
          </div>
        </div>
        <IconButton label="Duplicate (Ctrl+D)" onClick={onDuplicate}>
          <Copy className="h-4 w-4" />
        </IconButton>
        <IconButton label="Delete (Del)" onClick={onDelete} className="hover:bg-danger-soft hover:text-danger">
          <Trash2 className="h-4 w-4" />
        </IconButton>
        <IconButton label="Close" onClick={onClose}>
          <X className="h-4 w-4" />
        </IconButton>
      </div>

      {f.intent && <WhyThisLight f={f} intent={f.intent} group={f.group} unit={unit} />}

      <div className="flex flex-col gap-5 p-5">
        <Field label="Layer">
          <Segmented
            size="sm"
            ariaLabel="Layer"
            value={f.layer}
            onChange={(v: Layer) => set({ layer: v })}
            options={LAYERS.map((l) => ({ value: l.value, label: l.label }))}
            className="w-full"
          />
        </Field>

        <Field label="Fitting type" htmlFor="ftype">
          <Select id="ftype" value={f.type} onChange={(e) => onChange(changeType(f, e.target.value as FixtureType, room))}>
            {FIXTURE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.short}
                {LINEAR_TYPES.includes(t.value) ? " (linear)" : ""}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label="Product"
          htmlFor="fout"
          hint={
            status === "catalogue"
              ? `${PRODUCT_STATUS_LABEL.catalogue}${ref?.catalogue ? ` · ${ref.catalogue.code}, p. ${ref.catalogue.page}` : ""}`
              : ref?.pending
                ? `${PRODUCT_STATUS_LABEL.sourced}: specified by job. Output and beam below are calculated requirements; the product is selected later.`
                : status === "custom"
                  ? "Custom values you entered."
                  : PRODUCT_STATUS_LABEL[status]
          }
        >
          <Select
            id="fout"
            value={refMatch?.id ?? "custom"}
            onChange={(e) => {
              const r = refs.find((x) => x.id === e.target.value);
              if (!r) return;
              // a requirement (sourced on order) keeps the calculated output; a product brings its own
              if (r.pending) set({ referenceId: r.id, application: r.application?.[0], mounting: r.mounting, specSource: "generic_reference" });
              else set({ lumens: r.lumens, watts: r.watts, beamAngle: r.beamAngle, mounting: r.mounting, specSource: r.catalogue ? "product_datasheet" : "generic_reference", referenceId: r.id, application: r.application?.[0] });
            }}
          >
            {refs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.pending ? `${r.label} — sourced on order` : `${r.label} — ${r.lumens} lm${per}${r.catalogue ? ` (${r.catalogue.code})` : ""}`}
              </option>
            ))}
            <option value="custom" disabled={!!refMatch}>
              Custom
            </option>
          </Select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={`Lumens${per}`} htmlFor="flm">
            <NumberInput id="flm" value={f.lumens} step={10} min={10} max={20000} onChange={(v) => v && v > 0 && setSpec({ lumens: Math.round(v) })} unit="lm" />
          </Field>
          <Field label={`Watts${per}`} htmlFor="fw">
            <NumberInput id="fw" value={f.watts} step={0.5} min={0.5} max={500} onChange={(v) => v && v > 0 && setSpec({ watts: v })} unit="W" />
          </Field>
        </div>

        {!linear && (
          <Field label="Beam angle" htmlFor="fbeam">
            <Select id="fbeam" value={String(f.beamAngle)} onChange={(e) => setSpec({ beamAngle: Number(e.target.value) })}>
              {[...new Set([...BEAM_OPTIONS, f.beamAngle])].sort((a, b) => a - b).map((b) => (
                <option key={b} value={b}>
                  {b}°{b <= 24 ? " — narrow spot" : b <= 40 ? " — spot" : b <= 70 ? " — flood" : " — wide"}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <Field label="Colour temperature">
          <Segmented
            size="sm"
            ariaLabel="Colour temperature"
            value={f.cct}
            onChange={(v) => set({ cct: v })}
            options={[...new Set([...CCT_OPTIONS, f.cct])].sort().map((k) => ({ value: k, label: `${k} K` }))}
            className="w-full"
          />
          <button type="button" onClick={() => onApplyCctToAll(f.cct)} className="self-start text-[12px] font-medium text-brass-ink hover:underline">
            Apply {f.cct} K to all fittings
          </button>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="CRI" htmlFor="fcri">
            <Select id="fcri" value={String(f.cri)} onChange={(e) => set({ cri: Number(e.target.value) })}>
              {CRI_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  Ra {c}+
                </option>
              ))}
            </Select>
          </Field>
          <Field label="IP rating" htmlFor="fip">
            <Select id="fip" value={f.ipRating ?? ""} onChange={(e) => set({ ipRating: e.target.value || undefined })}>
              {IP.map((ip) => (
                <option key={ip} value={ip}>
                  {ip || "Not specified"}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {(f.mounting === "suspended" || f.type === "pendant" || f.type === "chandelier") && (
          <Field label="Drop below ceiling" htmlFor="fdrop">
            <NumberInput
              id="fdrop"
              value={Number(toDisplay(f.suspensionLength ?? 0.7, unit).toFixed(2))}
              unit={unit}
              step={unit === "ft" ? 0.25 : 0.05}
              onChange={(v) => v !== null && set({ suspensionLength: Math.max(0.1, Math.min(room.ceilingHeight - room.workPlaneHeight - 0.3, fromDisplay(v, unit))) })}
            />
          </Field>
        )}

        <Field label="Position from top-left corner" hint="Drag on the plan, or use arrow keys (Shift for bigger steps).">
          <div className="grid grid-cols-2 gap-3">
            <NumberInput
              aria-label="Distance from left wall"
              value={Number(toDisplay(f.x, unit).toFixed(2))}
              unit={`${unit} →`}
              step={unit === "ft" ? 0.25 : 0.05}
              onChange={(v) => {
                if (v === null) return;
                const nx = Math.max(0, Math.min(room.length, fromDisplay(v, unit)));
                set(linear ? { x: nx, x2: f.x2! + (nx - f.x) } : { x: nx });
              }}
            />
            <NumberInput
              aria-label="Distance from top wall"
              value={Number(toDisplay(f.y, unit).toFixed(2))}
              unit={`${unit} ↓`}
              step={unit === "ft" ? 0.25 : 0.05}
              onChange={(v) => {
                if (v === null) return;
                const ny = Math.max(0, Math.min(room.width, fromDisplay(v, unit)));
                set(linear ? { y: ny, y2: f.y2! + (ny - f.y) } : { y: ny });
              }}
            />
          </div>
        </Field>

        {linear && (
          <Field label="Run length" htmlFor="flen">
            <NumberInput
              id="flen"
              value={Number(toDisplay(fixtureLength(f), unit).toFixed(2))}
              unit={unit}
              step={unit === "ft" ? 0.5 : 0.1}
              onChange={(v) => {
                if (!v || v <= 0) return;
                const len = fromDisplay(v, unit);
                const ang = Math.atan2(f.y2! - f.y, f.x2! - f.x);
                set({
                  x2: Math.max(0, Math.min(room.length, f.x + Math.cos(ang) * len)),
                  y2: Math.max(0, Math.min(room.width, f.y + Math.sin(ang) * len)),
                });
              }}
            />
          </Field>
        )}

        <div className="flex gap-2 rounded-md bg-sunken px-3 py-2.5 text-[12px] leading-snug text-ink-2">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
          Changes recalculate light levels, energy and the fitting schedule instantly.
        </div>
        <Button variant="danger" size="sm" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={onDelete} className="self-start">
          Remove {f.code}
        </Button>
      </div>
    </div>
  );
}

const CONFIDENCE: Record<NonNullable<PlacedFixture["intent"]>["confidence"], { label: string; note: string; cls: string }> = {
  high: { label: "High confidence", note: "based on sizes and objects you confirmed", cls: "bg-ok-soft text-ok" },
  medium: { label: "Medium confidence", note: "based on estimated sizes or objects read from your photo", cls: "bg-brass-soft text-brass-ink" },
  low: { label: "Low confidence", note: "based on an assumption — check on site", cls: "bg-warn-soft text-warn" },
};

/** The plan's reasoning for this fixture: purpose, target, zone, why here, and how sure the plan is. */
function WhyThisLight({ f, intent, group, unit }: { f: PlacedFixture; intent: NonNullable<PlacedFixture["intent"]>; group?: string; unit: Unit }) {
  const ref = f.referenceId ? referenceById(f.referenceId) : undefined;
  const status = f.specSource === "user_input" && !ref ? "custom" : productStatus(ref);
  const a = f.aim;
  const c = CONFIDENCE[intent.confidence];
  const groupLabel = group ? (group.startsWith("task:") ? `Task — ${group.slice(5).replace(/-/g, " ")}` : { ambient: "General light", cove: "Cove", accent: "Accent", decorative: "Decorative" }[group] ?? group) : undefined;
  return (
    <section className="flex flex-col gap-2 border-b border-line bg-paper px-5 py-4" aria-label="Why this light">
      <div className="flex items-center justify-between gap-2">
        <span className="eyebrow">Why this light</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${c.cls}`} title={c.note}>
          {c.label}
        </span>
      </div>
      <div className="text-[13.5px] font-medium leading-snug">{intent.purpose}</div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
        <dt className="text-muted">Lights</dt>
        <dd>{intent.target}</dd>
        <dt className="text-muted">Job</dt>
        <dd>{f.application ? APPLICATIONS[f.application].label : <span className="text-warn">Not specified — say what this light is for</span>}</dd>
        <dt className="text-muted">Product</dt>
        <dd>
          {PRODUCT_STATUS_LABEL[status]}
          {ref?.catalogue ? ` · ${ref.catalogue.code}` : ""}
          {ref?.needsReview ? <span className="block text-warn">Needs review: {ref.needsReview}</span> : null}
        </dd>
        {f.requirement && (
          <>
            <dt className="text-muted">Required</dt>
            <dd className="tabular">
              {f.requirement.lumens} lm{f.requirement.beamDeg ? `, ${f.requirement.beamDeg}° beam` : ""} · ≈ {f.requirement.wattsAllowance} W allowance
              <span className="block text-[11.5px] text-muted">{f.requirement.basis}</span>
            </dd>
          </>
        )}
        {a && (
          <>
            <dt className="text-muted">Aimed at</dt>
            <dd className="tabular">
              {a.label}
              <span className="block text-[11.5px] text-ink-2">
                {a.tiltDeg}° from vertical · {formatLength(a.distance, unit, 1)} away · target {Math.round(a.z * 100)} cm above the floor
                {a.spreadM > 0 ? ` · beam ${formatLength(a.spreadM, unit, 1)} wide${a.targetWidth ? ` on a ${formatLength(a.targetWidth, unit, 1)} target` : ""}` : ""}
                {a.coverage === "partial" ? " — covers only part of it" : ""}
              </span>
              {a.estimated && <span className="block text-[11.5px] text-warn">Target position estimated from the photo — confirm on site.</span>}
            </dd>
          </>
        )}
        {intent.zone && (
          <>
            <dt className="text-muted">Zone</dt>
            <dd>{intent.zone}</dd>
          </>
        )}
        {groupLabel && (
          <>
            <dt className="text-muted">Switch</dt>
            <dd>{groupLabel}</dd>
          </>
        )}
      </dl>
      <p className="text-[12.5px] leading-snug text-ink-2">{intent.rationale}</p>
      {intent.basis.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-[12px] text-muted">
          {intent.basis.map((b) => (
            <li key={b}>· {b}</li>
          ))}
        </ul>
      )}
      {intent.adjusted && <p className="text-[12px] text-brass-ink">You moved or changed this light after the plan placed it.</p>}
      <p className="text-[11.5px] text-muted">{c.note}.</p>
    </section>
  );
}
