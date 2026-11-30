"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, Sparkles, TriangleAlert, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import type { Design } from "@/lib/design/types";
import { useWorkspace } from "@/lib/project/store";
import type { AssetMeta } from "@/lib/project/types";
import { useAssetUrl } from "@/lib/project/useAssetUrl";
import { createRender, matchPlanToRender, renderFor, visualiseAvailable } from "@/lib/visual/client";
import { buildScene, sceneKey } from "@/lib/visual/scene";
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
  const [matching, setMatching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const setDesign = useWorkspace((s) => s.setDesign);
  const saveVersion = useWorkspace((s) => s.saveVersion);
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
    // make the plan follow the picture; a customised plan is kept in Versions first
    let record = res.record;
    setMatching(true);
    const m = await matchPlanToRender(p, design, photoId, res.record.assetId);
    setMatching(false);
    if (m.ok) record = { ...record, key: sceneKey(buildScene(p, m.design)) };
    else setNotice(`The plan wasn't changed: ${m.reason}. Tap "Match plan to this picture" to try again.`);
    setBusy(false);
    update((x) => ({
      ...x,
      renders: [...(x.renders ?? []).filter((r) => !res.prune.includes(r.assetId) && !(force && r.key === res.record.key && r.sourceAssetId === photoId)), record],
    }));
    if (m.ok) {
      if (design.edited) saveVersion("Customised plan (before matching the picture)");
      setDesign(m.design, "Plan matched to the picture");
    }
  }

  async function matchNow() {
    if (!record || busy) return;
    setBusy(true);
    setMatching(true);
    setNotice(null);
    const m = await matchPlanToRender(p, design, photoId, record.assetId);
    setMatching(false);
    setBusy(false);
    if (!m.ok) {
      setNotice(`The plan wasn't changed: ${m.reason}.`);
      return;
    }
    if (design.edited) saveVersion("Customised plan (before matching the picture)");
    const rec = { ...record, key: sceneKey(buildScene(p, m.design)) };
    update((x) => ({ ...x, renders: [...(x.renders ?? []).filter((r) => r.id !== record.id), rec] }));
    setDesign(m.design, "Plan matched to the picture");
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
                  <div className="text-[14px] font-semibold">{matching ? "Matching the plan to the picture…" : "Lighting up your room…"}</div>
                  <p className="text-[12.5px] text-muted">{matching ? "Reading where each light sits in the picture, then sizing every fitting with the Neuhom standard." : "Creating a picture of your space with this design. About 20–40 seconds."}</p>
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
          {design.matchedRender && record?.assetId === design.matchedRender
            ? "The plan and fitting list follow this picture: same lights, same places. Light output is sized by the Neuhom standard."
            : "Concept visual: shows the mood. Light positions are approximate — the fitting list is the specification."}
        </p>
        {notice && <p className="w-full text-[12.5px] text-warn">{notice}</p>}
        {record && design.matchedRender !== record.assetId && !busy && (
          <Button size="sm" onClick={matchNow} icon={<Wand2 className="h-3.5 w-3.5" />}>
            Match plan to this picture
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
