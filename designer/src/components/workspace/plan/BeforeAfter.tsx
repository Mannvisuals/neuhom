"use client";

import { useRef, useState } from "react";

/** Drag (or use the slider) to compare the original photo with the relit concept. */
export function BeforeAfter({ before, after, alt }: { before: string; after: string; alt: string }) {
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef(false);

  const move = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={box}
        className="relative w-full touch-none select-none overflow-hidden bg-[#15130f]"
        onPointerDown={(e) => {
          drag.current = true;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          move(e.clientX);
        }}
        onPointerMove={(e) => drag.current && move(e.clientX)}
        onPointerUp={() => (drag.current = false)}
        onPointerCancel={() => (drag.current = false)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={after} alt={`${alt} — with the new lighting`} className="block max-h-[520px] w-full object-contain" draggable={false} />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={before} alt={`${alt} — as it is now`} className="block h-full max-h-[520px] w-full object-contain" draggable={false} />
        </div>
        <div className="pointer-events-none absolute inset-y-0" style={{ left: `${pos}%` }}>
          <div className="absolute inset-y-0 -ml-px w-0.5 bg-white/90 shadow" />
          <div className="absolute top-1/2 -ml-4 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[11px] font-bold text-ink shadow-pop">⇆</div>
        </div>
        <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white">Now</span>
        <span className="pointer-events-none absolute right-3 top-3 rounded bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white">With Neuhom lighting</span>
      </div>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Compare before and after" className="mx-4 accent-[var(--color-ink)]" />
    </div>
  );
}
