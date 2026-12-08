/**
 * NEUHOM CATALOGUE — Architectural Lighting Collection 2026–27.
 *
 * Transcribed from the printed catalogue. Lumens are taken from the catalogue
 * where it prints them; otherwise they are estimated from the catalogue's
 * stated efficacy (120–140 lm/W) at the conservative end, 120 lm/W, and LED
 * strips at 100 lm/W. Wattage ranges (e.g. "10–15 W") use the model's
 * nominal wattage. Every product offers 3000 / 4000 / 6500 K; most offer
 * 15–60° beams on order (36° standard).
 *
 * The engine designs with these products directly, so quantities come from
 * real Neuhom outputs. Colour rendering: CRI 85+ standard, 95+ on order. Beams: panels (incl. Stellar Softglow) 120°; all other
 * fittings 36°; Axis, Pencil and tiltable series 15–60° on order. Types the catalogue does not cover yet (indoor wall
 * and bedside lights, chandeliers, decorative pendants) use generic sourced
 * items — see reference.ts.
 */
import type { ReferenceFitting } from "./reference";

export interface CatalogueInfo {
  code: string;
  /** product family as printed, e.g. "Stellar Softglow" */
  family: string;
  /** catalogue page */
  page: number;
  lumensSource: "catalogue" | "estimated";
  cutoutMm?: string;
  /** recess depth / body height, mm */
  heightMm?: number;
  /** colour rendering options printed in the catalogue */
  cri?: number[];
  ipRating?: string;
  note?: string;
}

type Cat = Omit<ReferenceFitting, "catalogue"> & { catalogue: CatalogueInfo };
const est = (watts: number, lmPerW = 120) => Math.round(watts * lmPerW);
const c = (f: Cat): ReferenceFitting => f;

export const CATALOGUE_FITTINGS: ReferenceFitting[] = [
  // ── General light: anti-glare downlights (homes, corridors, "ceilings people look up at") ──
  c({ id: "ce-hcl-6", type: "recessed_downlight", label: "Havelux COB 6 W", lumens: 660, watts: 6, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient", wetOk: true,
    catalogue: { code: "CE-HCL-6", family: "Havelux COB downlight", page: 19, lumensSource: "catalogue", cutoutMm: "55", note: "Mirrored reflector: rose gold, champagne gold, white, matte white, chrome" } }),
  // Pencil Fix: deep-recess fixed downlight (source hidden = low glare); fine output steps for premium schemes
  c({ id: "ce-pnf-03", type: "recessed_downlight", label: "Pencil Fix 3 W", lumens: est(3), watts: 3, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient",
    catalogue: { code: "CE-PNF-03", family: "Pencil Fix deep-recess downlight", page: 10, lumensSource: "estimated", cutoutMm: "25", heightMm: 60, note: "15–60° on order" } }),
  c({ id: "ce-pnf-07", type: "recessed_downlight", label: "Pencil Fix 7 W", lumens: est(7), watts: 7, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient",
    catalogue: { code: "CE-PNF-07", family: "Pencil Fix deep-recess downlight", page: 10, lumensSource: "estimated", cutoutMm: "35", heightMm: 97, note: "15–60° on order" } }),
  c({ id: "ce-pnf-12", type: "recessed_downlight", label: "Pencil Fix 10 W", lumens: est(10), watts: 10, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient",
    catalogue: { code: "CE-PNF-12", family: "Pencil Fix deep-recess downlight", page: 10, lumensSource: "estimated", cutoutMm: "45", heightMm: 153, note: "15–60° on order" } }),
  c({ id: "ce-dpb-07", type: "recessed_downlight", label: "Deep COB 7 W", lumens: est(7), watts: 7, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient",
    catalogue: { code: "CE-DPB-07", family: "Deep COB downlight", page: 19, lumensSource: "estimated", cutoutMm: "65", heightMm: 74, note: "Honeycomb mesh available for anti-glare; 36° beam" } }),
  // Sleek round panels used as slim downlights (120°): the small-output option
  c({ id: "ce-slp-6r", type: "recessed_downlight", label: "Sleek round 6 W", lumens: 710, watts: 6, beamAngle: 120, mounting: "recessed",  defaultLayer: "ambient", tier: "value",
    catalogue: { code: "CE-SLP-6", family: "Sleek LED panel (round)", page: 30, lumensSource: "catalogue", cutoutMm: "100" } }),
  c({ id: "ce-slp-12r", type: "recessed_downlight", label: "Sleek round 12 W", lumens: 1100, watts: 12, beamAngle: 120, mounting: "recessed",  defaultLayer: "ambient", tier: "value",
    catalogue: { code: "CE-SLP-12", family: "Sleek LED panel (round)", page: 30, lumensSource: "catalogue", cutoutMm: "127" } }),
  // front-closed COB downlights: suitable for bathrooms (Neuhom)
  c({ id: "ce-hcl-12", type: "recessed_downlight", label: "Havelux COB 12 W", lumens: 1320, watts: 12, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient", wetOk: true,
    catalogue: { code: "CE-HCL-12", family: "Havelux COB downlight", page: 19, lumensSource: "catalogue", cutoutMm: "70", note: "Front-closed: suitable for bathrooms" } }),
  c({ id: "ce-hcl-18", type: "recessed_downlight", label: "Havelux COB 18 W", lumens: 1980, watts: 18, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient", wetOk: true,
    catalogue: { code: "CE-HCL-18", family: "Havelux COB downlight", page: 19, lumensSource: "catalogue", cutoutMm: "95", note: "Front-closed: suitable for bathrooms" } }),
  c({ id: "ce-sun-08", type: "recessed_downlight", label: "Sunflower COB 7 W", lumens: est(7), watts: 7, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient", wetOk: true,
    catalogue: { code: "CE-SUN-08", family: "Sunflower COB downlight", page: 14, lumensSource: "estimated", cutoutMm: "65", heightMm: 50, note: "Front-closed: suitable for bathrooms" } }),
  c({ id: "ce-sun-12", type: "recessed_downlight", label: "Sunflower COB 12 W", lumens: est(12), watts: 12, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient", wetOk: true,
    catalogue: { code: "CE-SUN-12", family: "Sunflower COB downlight", page: 14, lumensSource: "estimated", cutoutMm: "75", heightMm: 65, note: "Front-closed: suitable for bathrooms" } }),
  c({ id: "ce-sun-18", type: "recessed_downlight", label: "Sunflower COB 18 W", lumens: est(18), watts: 18, beamAngle: 36, mounting: "recessed", defaultLayer: "ambient", wetOk: true,
    catalogue: { code: "CE-SUN-18", family: "Sunflower COB downlight", page: 14, lumensSource: "estimated", cutoutMm: "90", heightMm: 75, note: "Front-closed: suitable for bathrooms" } }),
  c({ id: "ce-ssl-12", type: "recessed_downlight", label: "Stellar Softglow 12 W", lumens: 1320, watts: 12, beamAngle: 120, mounting: "recessed", defaultLayer: "ambient",
    catalogue: { code: "CE-SSL-12", family: "Stellar Softglow anti-glare downlight", page: 31, lumensSource: "catalogue", cutoutMm: "75" } }),
  c({ id: "ce-ssl-18", type: "recessed_downlight", label: "Stellar Softglow 18 W", lumens: 1980, watts: 18, beamAngle: 120, mounting: "recessed", defaultLayer: "ambient",
    catalogue: { code: "CE-SSL-18", family: "Stellar Softglow anti-glare downlight", page: 31, lumensSource: "catalogue", cutoutMm: "95" } }),

  // ── Surface downlights (no false ceiling) ──
  c({ id: "ce-cs-6", type: "surface_downlight", label: "Cylinder Surface 6 W", lumens: 660, watts: 6, beamAngle: 36, mounting: "surface", defaultLayer: "ambient",
    catalogue: { code: "CE-CS-6", family: "Cylinder Surface", page: 24, lumensSource: "catalogue" } }),
  c({ id: "ce-cs-12", type: "surface_downlight", label: "Cylinder Surface 12 W", lumens: 1320, watts: 12, beamAngle: 36, mounting: "surface", defaultLayer: "ambient",
    catalogue: { code: "CE-CS-12", family: "Cylinder Surface", page: 24, lumensSource: "catalogue" } }),
  c({ id: "ce-cs-18", type: "surface_downlight", label: "Cylinder Surface 18 W", lumens: 1950, watts: 18, beamAngle: 36, mounting: "surface", defaultLayer: "ambient",
    catalogue: { code: "CE-CS-18", family: "Cylinder Surface", page: 24, lumensSource: "catalogue" } }),

  c({ id: "ce-sulp-6", type: "surface_downlight", label: "Surface LED panel 6 W", lumens: 710, watts: 6, beamAngle: 120, mounting: "surface",  defaultLayer: "ambient", tier: "value",
    catalogue: { code: "CE-SULP-6", family: "Surface LED panel", page: 30, lumensSource: "catalogue", note: "Round or square, 102 mm" } }),
  c({ id: "ce-sulp-12", type: "surface_downlight", label: "Surface LED panel 12 W", lumens: 1320, watts: 12, beamAngle: 120, mounting: "surface",  defaultLayer: "ambient", tier: "value",
    catalogue: { code: "CE-SULP-12", family: "Surface LED panel", page: 30, lumensSource: "catalogue", note: "Round or square, 153 mm" } }),
  c({ id: "ce-sulp-18", type: "surface_downlight", label: "Surface LED panel 18 W", lumens: 1950, watts: 18, beamAngle: 120, mounting: "surface",  defaultLayer: "ambient", tier: "value",
    catalogue: { code: "CE-SULP-18", family: "Surface LED panel", page: 30, lumensSource: "catalogue", note: "Round or square, 203 mm" } }),

  // Movable Cylinder: surface spot on a rotating base, for accenting art and walls from the ceiling
  c({ id: "ce-mc-6", type: "surface_downlight", label: "Movable Cylinder 6 W", lumens: 660, watts: 6, beamAngle: 36, mounting: "surface", defaultLayer: "accent", role: "spot",
    catalogue: { code: "CE-MC-6", family: "Movable Cylinder (surface spot)", page: 24, lumensSource: "catalogue", note: "Tilts and rotates; gunmetal or rose-gold reflector" } }),
  c({ id: "ce-mc-12", type: "surface_downlight", label: "Movable Cylinder 12 W", lumens: 1320, watts: 12, beamAngle: 36, mounting: "surface", defaultLayer: "accent", role: "spot",
    catalogue: { code: "CE-MC-12", family: "Movable Cylinder (surface spot)", page: 24, lumensSource: "catalogue", note: "Tilts and rotates; gunmetal or rose-gold reflector" } }),

  // ── Panels ──
  c({ id: "ce-slp-12", type: "panel", label: "Sleek panel 12 W", lumens: 1100, watts: 12, beamAngle: 120, mounting: "recessed",  defaultLayer: "ambient", tier: "value",
    catalogue: { code: "CE-SLP-12", family: "Sleek LED panel", page: 30, lumensSource: "catalogue", cutoutMm: "127" } }),
  c({ id: "ce-slp-18", type: "panel", label: "Sleek panel 18 W", lumens: 1600, watts: 18, beamAngle: 120, mounting: "recessed",  defaultLayer: "ambient", tier: "value",
    catalogue: { code: "CE-SLP-18", family: "Sleek LED panel", page: 30, lumensSource: "catalogue", cutoutMm: "178" } }),
  c({ id: "ce-slp-24", type: "panel", label: "Sleek panel 24 W", lumens: 2640, watts: 24, beamAngle: 120, mounting: "recessed",  defaultLayer: "ambient", tier: "value",
    catalogue: { code: "CE-SLP-24", family: "Sleek LED panel", page: 30, lumensSource: "catalogue", cutoutMm: "305" } }),
  c({ id: "ce-cbp-36", type: "panel", label: "2×2 recessed panel 36 W (12×24 in)", lumens: 3960, watts: 36, beamAngle: 120, mounting: "recessed",  defaultLayer: "ambient", tier: "value", onlyFor: ["office"],
    catalogue: { code: "CE-CBP-36", family: "2×2 recessed panel", page: 34, lumensSource: "catalogue", note: "For grid ceilings" } }),

  // ── Accent: adjustable recessed spots ──
  c({ id: "ce-axs-08", type: "cob_spot", label: "Axis spot 7 W", lumens: est(7), watts: 7, beamAngle: 24, mounting: "recessed", defaultLayer: "accent",
    catalogue: { code: "CE-AXS-08", family: "Axis Front Openable spotlight", page: 12, lumensSource: "estimated", cutoutMm: "55", heightMm: 78, cri: [80, 90, 95], note: "24° optic on order (36° standard)" } }),
  c({ id: "ce-axs-12", type: "cob_spot", label: "Axis spot 12 W", lumens: est(12), watts: 12, beamAngle: 24, mounting: "recessed", defaultLayer: "accent",
    catalogue: { code: "CE-AXS-12", family: "Axis Front Openable spotlight", page: 12, lumensSource: "estimated", cutoutMm: "75", heightMm: 101, cri: [80, 90, 95], note: "24° optic on order (36° standard)" } }),
  c({ id: "ce-axs-18", type: "cob_spot", label: "Axis spot 18 W", lumens: est(18), watts: 18, beamAngle: 24, mounting: "recessed", defaultLayer: "accent",
    catalogue: { code: "CE-AXS-18", family: "Axis Front Openable spotlight", page: 12, lumensSource: "estimated", cutoutMm: "95", heightMm: 110, cri: [80, 90, 95], note: "24° optic on order (36° standard)" } }),

  // ── Wall washing (TV / feature walls in homes) ──
  c({ id: "ce-axw-12", type: "cob_spot", label: "Axis Pro Wall Washer 12 W", lumens: est(12), watts: 12, beamAngle: 60, mounting: "recessed", defaultLayer: "accent", role: "wallwash",
    catalogue: { code: "CE-AXW-12", family: "Axis Pro Wall Washer", page: 13, lumensSource: "estimated", cutoutMm: "75", heightMm: 101, cri: [80, 90, 95], note: "Asymmetric wall-wash optic: even wash, no hot spots" } }),

  // ── Track: Axis track for shops and showrooms ──
  c({ id: "ce-axt-30", type: "track_spot", label: "Axis track 30 W", lumens: est(30), watts: 30, beamAngle: 36, mounting: "track", defaultLayer: "accent", onlyFor: ["retail", "hospitality", "office"],
    catalogue: { code: "CE-AXT-30", family: "Axis track light", page: 27, lumensSource: "estimated", heightMm: 195, note: "2 / 3 / 4-wire track; 25–30 W" } }),
  c({ id: "ce-axt-40", type: "track_spot", label: "Axis track 40 W", lumens: est(40), watts: 40, beamAngle: 36, mounting: "track", defaultLayer: "accent", onlyFor: ["retail", "hospitality", "office"],
    catalogue: { code: "CE-AXT-40", family: "Axis track light", page: 27, lumensSource: "estimated", heightMm: 204, note: "2 / 3 / 4-wire track; 36–40 W" } }),

  // ── Track ──
  c({ id: "ce-rtl-10", type: "track_spot", label: "Reflect track 10 W", lumens: est(10), watts: 10, beamAngle: 36, mounting: "track", defaultLayer: "accent",
    catalogue: { code: "CE-RTL-10", family: "Reflect track light", page: 27, lumensSource: "estimated", heightMm: 135, note: "2 / 3 / 4-wire track" } }),
  c({ id: "ce-rtl-20", type: "track_spot", label: "Reflect track 20 W", lumens: est(20), watts: 20, beamAngle: 36, mounting: "track", defaultLayer: "accent",
    catalogue: { code: "CE-RTL-20", family: "Reflect track light", page: 27, lumensSource: "estimated", heightMm: 150, note: "2 / 3 / 4-wire track" } }),
  c({ id: "ce-rtl-30", type: "track_spot", label: "Reflect track 30 W", lumens: est(30), watts: 30, beamAngle: 36, mounting: "track", defaultLayer: "accent",
    catalogue: { code: "CE-RTL-30", family: "Reflect track light", page: 27, lumensSource: "estimated", heightMm: 180, note: "2 / 3 / 4-wire track" } }),

  // ── Strips (per metre) ──
  c({ id: "ce-cob-strip-12", type: "cove", label: "COB strip 24 V 12 W/m", lumens: est(12, 100), watts: 12, beamAngle: 120, mounting: "cove", linear: true, defaultLayer: "ambient",
    catalogue: { code: "COB 24V 90CRI", family: "COB strip (dot-free)", page: 37, lumensSource: "estimated", cri: [90], ipRating: "IP20", note: "320 LED/m, 8 mm" } }),
  // lower-output option for coves where a 12 W/m strip would overpower the room (12 V: feed runs over ~5 m from both ends)
  c({ id: "ce-2835-12v-8", type: "cove", label: "2835 strip 12 V 8 W/m", lumens: est(8, 100), watts: 8, beamAngle: 120, mounting: "cove", linear: true, defaultLayer: "ambient",
    catalogue: { code: "2835 12V 120", family: "2835 strip 12 V", page: 36, lumensSource: "estimated", ipRating: "IP20", note: "120 LED/m, 5 mm; dimmable (RF / Bluetooth / Wi-Fi)" } }),
  c({ id: "ce-2835-24v-15", type: "cove", label: "2835 strip 24 V 15 W/m", lumens: est(15, 100), watts: 15, beamAngle: 120, mounting: "cove", linear: true, defaultLayer: "ambient",
    catalogue: { code: "2835 24V 180", family: "2835 strip 24 V", page: 36, lumensSource: "estimated", ipRating: "IP20", note: "180 LED/m, 5 mm" } }),
  c({ id: "ce-cob-strip-12t", type: "led_strip", label: "COB strip 24 V 12 W/m", lumens: est(12, 100), watts: 12, beamAngle: 120, mounting: "surface", linear: true, defaultLayer: "task",
    catalogue: { code: "COB 24V 90CRI", family: "COB strip (dot-free)", page: 37, lumensSource: "estimated", cri: [90], ipRating: "IP20", note: "In an aluminium profile with diffuser" } }),
  c({ id: "ce-2835-24v-ip65", type: "led_strip", label: "Weatherproof strip 24 V 12 W/m (IP65)", lumens: est(12, 100), watts: 12, beamAngle: 120, mounting: "surface", linear: true, defaultLayer: "task", ipRating: "IP65",
    catalogue: { code: "2835 24V IP65", family: "Weatherproof strip", page: 37, lumensSource: "estimated", ipRating: "IP65" } }),
  c({ id: "ce-2835-24v-24", type: "led_strip", label: "2835 strip 24 V 22–24 W/m", lumens: est(23, 100), watts: 23, beamAngle: 120, mounting: "surface", linear: true, defaultLayer: "task",
    catalogue: { code: "2835 24V 240", family: "2835 strip 24 V", page: 36, lumensSource: "estimated", ipRating: "IP20", note: "240 LED/m, 10 mm" } }),

  // ── Suspended linear (per metre, from the 4 ft / 8 ft modules; custom lengths on order) ──
  c({ id: "ce-lin5070", type: "linear_profile", label: "Linear Light 50×70, suspended", lumens: Math.round(4400 / 1.219), watts: Math.round((48 / 1.219) * 10) / 10, beamAngle: 100, mounting: "suspended", linear: true, defaultLayer: "ambient",
    catalogue: { code: "CE-LIN5070", family: "Linear Light 50×70 (suspended)", page: 8, lumensSource: "catalogue", note: "4 ft modules: 48 W, 4,400 lm each (8 ft = two modules)" } }),
];

/**
 * Outdoor catalogue products (Elevation series, floods, spikes). Classified
 * now so they can never be picked for an indoor job; the outdoor design mode
 * that uses them comes later. Where the catalogue does not print an IP rating
 * the product is marked outdoor (its catalogue section) and flagged for review.
 */
const NO_IP = "IP rating not printed in the catalogue: confirm before specifying";
export const OUTDOOR_CATALOGUE: ReferenceFitting[] = [
  c({ id: "ce-hkl-3", type: "wall_light", label: "Up-Down K Light 3 W", lumens: 330, watts: 3, beamAngle: 36, mounting: "wall", defaultLayer: "accent",
    application: ["exterior_elevation"], environment: "outdoor", distribution: "up_down", glare: "medium", needsReview: NO_IP,
    catalogue: { code: "CE-HKL-3", family: "Up-Down K Light (Elevation series)", page: 43, lumensSource: "catalogue", note: "Throws light up and down the wall plane; facades" } }),
  c({ id: "ce-fkl-6", type: "wall_light", label: "Up-Down K Light 3+3 W", lumens: 660, watts: 6, beamAngle: 36, mounting: "wall", defaultLayer: "accent",
    application: ["exterior_elevation"], environment: "outdoor", distribution: "up_down", glare: "medium", needsReview: NO_IP,
    catalogue: { code: "CE-FKL-6", family: "Up-Down K Light (Elevation series)", page: 43, lumensSource: "catalogue" } }),
  ...([["2", 3, 330], ["4", 8, 880], ["6", 12, 1320]] as const).map(([m, w, lm]) =>
    c({ id: `ce-ol-${m}`, type: "wall_light", label: `Up-Down Oval Light ${w} W`, lumens: lm, watts: w, beamAngle: 36, mounting: "wall", defaultLayer: "accent",
      application: ["exterior_elevation"], environment: "outdoor", distribution: "up_down", glare: "medium", needsReview: NO_IP,
      catalogue: { code: `CE-OL-${m}`, family: "Up-Down Oval Light (Elevation series)", page: 43, lumensSource: "catalogue", note: "Facade rhythms and lobby walls" } })),
  c({ id: "ce-d4w", type: "wall_light", label: "Diamond 4-way 8 W", lumens: 880, watts: 8, beamAngle: 36, mounting: "wall", defaultLayer: "accent",
    application: ["exterior_elevation"], environment: "outdoor", distribution: "up_down", glare: "medium", needsReview: NO_IP,
    catalogue: { code: "CE-D4W", family: "Diamond 4-way (Elevation series)", page: 44, lumensSource: "catalogue" } }),
  c({ id: "ce-wfl-5", type: "outdoor_light", label: "Wall Foot Light 6 W", lumens: 660, watts: 6, beamAngle: 120, mounting: "wall", defaultLayer: "task",
    application: ["exterior_step"], environment: "outdoor", distribution: "asymmetric", glare: "low", needsReview: NO_IP,
    catalogue: { code: "CE-WFL-5", family: "Wall Foot Light (recessed step)", page: 44, lumensSource: "catalogue" } }),
  ...([["10", 10, 1100], ["20", 20, 2200], ["30", 30, 3300]] as const).map(([m, w, lm]) =>
    c({ id: `ce-wm-${m}`, type: "wall_light", label: `Wall Mount Focus ${w} W`, lumens: lm, watts: w, beamAngle: 36, mounting: "wall", defaultLayer: "accent",
      application: ["exterior_elevation"], environment: "outdoor", distribution: "narrow", glare: "high", tiltMaxDeg: 90,
      needsReview: "Catalogue: 'for walls and elevations'. Indoor use and IP rating to be confirmed",
      catalogue: { code: `CE-WM-${m}`, family: "Wall Mount Focus (stem spot)", page: 25, lumensSource: "catalogue" } })),
  ...([["30", 30, 3300], ["50", 50, 5500], ["100", 100, 11000]] as const).flatMap(([m, w, lm]) => [
    c({ id: `ce-pf-${m}`, type: "outdoor_light", label: `Pixel Flood ${w} W`, lumens: lm, watts: w, beamAngle: 120, mounting: "surface", defaultLayer: "accent", ipRating: "IP65",
      application: ["exterior_flood"], environment: "outdoor", distribution: "wide", glare: "high", tiltMaxDeg: 90,
      catalogue: { code: `CE-PF-${m}`, family: "Pixel Flood", page: 40, lumensSource: "catalogue", ipRating: "IP65" } }),
    c({ id: `ce-gf-${m}`, type: "outdoor_light", label: `Glimz Flood ${w} W`, lumens: lm, watts: w, beamAngle: 120, mounting: "surface", defaultLayer: "accent", ipRating: "IP65",
      application: ["exterior_flood"], environment: "outdoor", distribution: "wide", glare: "high", tiltMaxDeg: 90,
      catalogue: { code: `CE-GF-${m}`, family: "Glimz Flood", page: 40, lumensSource: "catalogue", ipRating: "IP65" } }),
  ]),
  ...([["5", 5], ["8", 12], ["12", 12], ["20", 20]] as const).map(([m, w]) =>
    c({ id: `ce-sp-${m}`, type: "outdoor_light", label: `Spike Light ${w} W`, lumens: est(w), watts: w, beamAngle: 36, mounting: "surface", defaultLayer: "accent", ipRating: "IP65",
      application: ["exterior_landscape"], environment: "outdoor", distribution: "narrow", glare: "medium", tiltMaxDeg: 90,
      catalogue: { code: `CE-SP-${m}`, family: "Spike Light", page: 45, lumensSource: "estimated", ipRating: "IP65" } })),
  ...([["ip67-9", "24V IP67 120", 9, "IP67"], ["ip68-18", "24V IP68 240", 18, "IP68"]] as const).map(([id, code, w, ip]) =>
    c({ id: `ce-2835-${id}`, type: "led_strip", label: `Weatherproof strip ${w} W/m (${ip})`, lumens: est(w, 100), watts: w, beamAngle: 120, mounting: "surface", linear: true, defaultLayer: "accent", ipRating: ip,
      application: ["exterior_strip", "task_strip"], environment: "both", distribution: "linear", glare: "low",
      catalogue: { code: `2835 ${code}`, family: "Weatherproof strip", page: 37, lumensSource: "estimated", ipRating: ip } })),
];
