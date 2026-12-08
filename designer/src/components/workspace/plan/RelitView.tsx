"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, ScanSearch, Sparkles, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import type { Design } from "@/lib/design/types";
import { useWorkspace } from "@/lib/project/store";
import type { AssetMeta } from "@/lib/project/types";
import { useAssetUrl } from "@/lib/project/useAssetUrl";
import { checkRenderAgainstPlan, createRender, renderFor, visualiseAvailable } from "@/lib/visual/client";
import type { PictureCheck } from "@/lib/visual/check";
import { BeforeAfter } from "./BeforeAfter";

/**
 * The user's own photo, relit with this design. Generates automatically the
 * first time a design is shown (one image per exact design), and on request.
 */
export function RelitView({ design, photos, auto = true }: { design: Design; photos: AssetMeta[]; auto?: boolean }) {
  const p = useWorkspace((s) => s.project)!;
  const update = useWorkspace((s) => s.update);
  const [photoId, setPhotoId] = useState(photos[0]!.id);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(new Set<string>());

  const record = renderFor(p, design, photoId);
  const before = useAssetUrl(photoId);
  const after = useAssetUrl(record?.assetId);

  useEffect(() => {
    visualiseAvailable().then(setAvailable);
  }, []);

  async function generate(force = false) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await createRender(p, design, photoId);
    if (!res.ok) {
      setBusy(false);
      setError(res.message);
      return;
    }
    // quality check against the plan — reported, never applied
    setChecking(true);
    const c = await checkRenderAgainstPlan(p, design, photoId, res.record.assetId);
    setChecking(false);
    const record = c.ok ? { ...res.record, check: c.check } : res.record;
    if (!c.ok) setNotice(`The picture couldn't be checked against the plan: ${c.reason}.`);
    setBusy(false);
    update((x) => ({
      ...x,
      renders: [...(x.renders ?? []).filter((r) => !res.prune.includes(r.assetId) && !(force && r.key === res.record.key && r.sourceAssetId === photoId)), record],
    }));
  }

  async function checkNow() {
    if (!record || busy) return;
    setBusy(true);
    setChecking(true);
    setNotice(null);
    const c = await checkRenderAgainstPlan(p, design, photoId, record.assetId);
    setChecking(false);
    setBusy(false);
    if (!c.ok) {
      setNotice(`The picture couldn't be checked: ${c.reason}.`);
      return;
    }
    update((x) => ({ ...x, renders: (x.renders ?? []).map((r) => (r.id === record.id ? { ...r, check: c.check } : r)) }));
  }

  // first view of a design with this photo: create its visual automatically
  const autoKey = `${photoId}|${design.id}|${design.fixtures.length}|${design.cct}`;
  useEffect(() => {
    if (auto && available && !record && !busy && !tried.current.has(autoKey)) {
      tried.current.add(autoKey);
      void generate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, record, autoKey]);

  return (
    <div className="flex flex-col">
      {available === false ? (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {before && <img src={before} alt="Your room" className="mx-auto block max-h-[460px] w-full object-contain opacity-60" />}
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <p className="max-w-[360px] rounded-lg bg-surface/95 p-4 text-center text-[13px] leading-snug text-ink-2 shadow-pop">
              The relit view of your photo isn&apos;t switched on yet. The lighting preview tab shows where the light falls.
            </p>
          </div>
        </div>
      ) : record && after && before ? (
        <BeforeAfter before={before} after={after} alt="Your room" />
      ) : (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {before && <img src={before} alt="Your room" className="mx-auto block max-h-[460px] w-full object-contain opacity-40 blur-[1px]" />}
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <div className="flex max-w-[360px] flex-col items-center gap-3 rounded-lg bg-surface/95 p-5 text-center shadow-pop">
              {busy || available === null ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin text-brass" />
                  <div className="text-[14px] font-semibold">{checking ? "Checking the picture against the plan…" : "Lighting up your room…"}</div>
                  <p className="text-[12.5px] text-muted">{checking ? "Counting the lights in the picture and comparing them with the fitting list. The plan itself doesn't change." : "Creating a picture of your space with this design. About 20–40 seconds."}</p>
                </>
              ) : error ? (
                <>
                  <TriangleAlert className="h-5 w-5 text-warn" />
                  <p className="text-[13px] leading-snug text-ink-2">{error}</p>
                  <Button size="sm" onClick={() => generate()} icon={<RefreshCw className="h-3.5 w-3.5" />}>
                    Try again
                  </Button>
                </>
              ) : (
                <Button variant="primary" size="sm" onClick={() => generate()} icon={<Sparkles className="h-3.5 w-3.5" />}>
                  Show my room with this lighting
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 print:hidden">
        <p className="text-[12px] leading-snug text-muted">
          Concept visual of the plan. The plan and fitting list are the specification; the picture never changes them.
        </p>
        {notice && <p className="w-full text-[12.5px] text-warn">{notice}</p>}
        {record?.check && <PictureCheckView check={record.check} />}
        {record && !record.check && !busy && (
          <Button size="sm" onClick={checkNow} icon={<ScanSearch className="h-3.5 w-3.5" />}>
            Check picture against plan
          </Button>
        )}
        <div className="flex items-center gap-2">
          {photos.length > 1 && (
            <select
              aria-label="Photo to relight"
              value={photoId}
              onChange={(e) => setPhotoId(e.target.value)}
              className="h-8 rounded-md border border-line-strong bg-surface px-2 text-[12.5px]"
            >
              {photos.map((ph, i) => (
                <option key={ph.id} value={ph.id}>
                  Photo {i + 1}
                </option>
              ))}
            </select>
          )}
          {record && available && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => generate(true)} icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}>
              New variation
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** What the picture shows compared with the plan, family by family. */
function PictureCheckView({ check }: { check: PictureCheck }) {
  const off = check.items.filter((i) => i.status !== "match");
  return (
    <div className="w-full rounded-md border border-line bg-paper px-3 py-2.5 text-[12.5px]">
      <div className="mb-1 font-medium">{check.consistent ? "Picture matches the plan" : "Picture check: differences from the plan"}</div>
      <ul className="flex flex-col gap-0.5 text-ink-2">
        {(off.length ? off : check.items).map((i) => (
          <li key={i.family} className="flex gap-2">
            <span className={i.status === "match" ? "text-ok" : i.status === "not_in_plan" || i.status === "more" ? "text-warn" : "text-muted"}>{i.status === "match" ? "✓" : "!"}</span>
            <span>{i.note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
