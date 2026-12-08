/**
 * PRODUCT APPLICATIONS — what each fitting is FOR.
 *
 * A fitting's type ("wall light", "spotlight") says what it looks like; its
 * application says which job it does. The engine works purpose-first: it
 * decides the job (bedside reading, light the artwork, wash the TV wall …)
 * and then looks only at products whose application matches. Products of the
 * same type are never interchangeable across applications — an exterior
 * elevation up/down light is never a bedside light.
 *
 * Every product also carries:
 *  · environment — indoor / outdoor / both. Outdoor-only products are never
 *    chosen for an indoor job, and products whose suitability is unknown are
 *    flagged for review and never chosen automatically.
 *  · distribution — the shape of its light (narrow beam, wide, indirect, up/down …)
 *  · glare — how visible the bright source is (low = deep-set or shielded)
 *  · tiltMaxDeg — directional fittings: how far the head tilts from straight down
 */
export type Application =
  // general light
  | "general_downlight"
  | "general_linear"
  | "general_panel"
  | "cove_indirect"
  // task
  | "task_strip"
  | "task_downlight"
  | "task_pendant"
  | "reading_light"
  | "mirror_light"
  // accent
  | "accent_spot"
  | "wall_wash"
  | "track_accent"
  | "picture_light"
  | "display_strip"
  // decorative
  | "decorative_sconce"
  | "updown_wall_interior"
  | "decorative_pendant"
  | "chandelier"
  | "decorative"
  // exterior (outdoor design mode comes later; these must never be used indoors)
  | "exterior_elevation"
  | "exterior_flood"
  | "exterior_landscape"
  | "exterior_strip"
  | "exterior_step";

export type Environment = "indoor" | "outdoor" | "both";
export type Distribution = "narrow" | "medium" | "wide" | "indirect" | "asymmetric" | "up_down" | "diffuse" | "linear";
export type Glare = "low" | "medium" | "high";

export interface ApplicationInfo {
  label: string;
  /** aimed at a target: needs a target point and an aiming direction */
  directional: boolean;
  /** what the picture generator should draw — the look of this kind of fitting */
  looks: [one: string, many: string];
}

export const APPLICATIONS: Record<Application, ApplicationInfo> = {
  general_downlight: { label: "General downlight", directional: false, looks: ["small round recessed LED downlight", "small round recessed LED downlights"] },
  general_linear: { label: "General linear light", directional: false, looks: ["linear LED light", "linear LED lights"] },
  general_panel: { label: "General panel", directional: false, looks: ["flat LED panel", "flat LED panels"] },
  cove_indirect: { label: "Cove (indirect)", directional: false, looks: ["concealed LED cove", "concealed LED coves"] },
  task_strip: { label: "Task strip", directional: false, looks: ["concealed LED strip under the wall cabinets", "concealed LED strips under the wall cabinets"] },
  task_downlight: { label: "Task downlight", directional: false, looks: ["small recessed downlight above the work surface", "small recessed downlights above the work surfaces"] },
  task_pendant: { label: "Task pendant", directional: false, looks: ["pendant light", "pendant lights"] },
  reading_light: {
    label: "Adjustable reading light (indoor)",
    directional: true,
    looks: [
      "slim indoor wall-mounted reading light with a small adjustable head on a short arm, angled down at the pillow — an interior bedroom fitting, not an outdoor up/down wall light",
      "slim indoor wall-mounted reading lights, each with a small adjustable head on a short arm angled down at the pillow — interior bedroom fittings, not outdoor up/down wall lights",
    ],
  },
  mirror_light: { label: "Mirror light", directional: false, looks: ["slim vertical mirror light at face height", "slim vertical mirror lights at face height, one either side of the mirror"] },
  accent_spot: { label: "Adjustable accent spot", directional: true, looks: ["small recessed adjustable spotlight", "small recessed adjustable spotlights"] },
  wall_wash: { label: "Wall washer", directional: true, looks: ["small recessed wall-washer downlight casting an even wash down the wall", "small recessed wall-washer downlights casting one even wash down the wall"] },
  track_accent: { label: "Track accent spot", directional: true, looks: ["black track spotlight on a ceiling track", "black track spotlights on a ceiling track"] },
  picture_light: {
    label: "Picture light (indoor)",
    directional: true,
    looks: ["slim indoor picture light on a short arm mounted just above the artwork, lighting it from above", "slim indoor picture lights on short arms mounted just above the artwork, lighting it from above"],
  },
  display_strip: { label: "Display strip", directional: false, looks: ["slim LED strip along the front edge of the shelves", "slim LED strips along the front edges of the shelves"] },
  decorative_sconce: {
    label: "Decorative wall sconce (indoor)",
    directional: false,
    looks: ["small indoor decorative wall sconce with a soft fabric or opal glass shade giving a gentle glow", "small indoor decorative wall sconces with soft fabric or opal glass shades giving a gentle glow"],
  },
  updown_wall_interior: { label: "Interior up/down wall light", directional: false, looks: ["slim interior up/down wall light", "slim interior up/down wall lights"] },
  decorative_pendant: { label: "Decorative pendant", directional: false, looks: ["decorative pendant light", "decorative pendant lights"] },
  chandelier: { label: "Chandelier", directional: false, looks: ["statement chandelier", "statement chandeliers"] },
  decorative: { label: "Decorative light", directional: false, looks: ["decorative light", "decorative lights"] },
  exterior_elevation: { label: "Exterior elevation light", directional: true, looks: ["outdoor elevation wall light", "outdoor elevation wall lights"] },
  exterior_flood: { label: "Exterior floodlight", directional: true, looks: ["outdoor floodlight", "outdoor floodlights"] },
  exterior_landscape: { label: "Landscape spike light", directional: true, looks: ["garden spike light", "garden spike lights"] },
  exterior_strip: { label: "Weatherproof strip", directional: false, looks: ["weatherproof LED strip", "weatherproof LED strips"] },
  exterior_step: { label: "Step / foot light", directional: false, looks: ["recessed step light", "recessed step lights"] },
};

/** Short name for fittings whose job matters more than their housing (wall lights, pendants): the schedule and editor show this, not "Wall light". */
const SHORT: Partial<Record<Application, string>> = {
  reading_light: "Reading light",
  picture_light: "Picture light",
  decorative_sconce: "Wall sconce",
  mirror_light: "Mirror light",
  updown_wall_interior: "Up/down wall light",
  task_pendant: "Pendant over table",
  decorative_pendant: "Decorative pendant",
  wall_wash: "Wall washer",
  accent_spot: "Accent spot",
  display_strip: "Display strip",
};
export const applicationName = (a: Application | undefined): string | undefined => (a ? SHORT[a] : undefined);

export const isDirectional = (a: Application | undefined) => !!a && APPLICATIONS[a].directional;
export const isExteriorApplication = (a: Application | undefined) => !!a && a.startsWith("exterior_");

/** How a product is supplied: from the Neuhom catalogue, sourced on order, or made to the plan's specification. */
export type ProductStatus = "catalogue" | "sourced" | "custom";
export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  catalogue: "Neuhom catalogue",
  sourced: "Sourced on order",
  custom: "Custom (made to specification)",
};
