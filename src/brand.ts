/**
 * brand.ts — Kobi Explains. The ONLY colours, fonts and sizes a scene may use (check H7).
 * Approved brand sheet: "Kobi Explains brand sheet" on the Channel logo options canvas (2026-11-25).
 *
 * Workers never invent colours or fonts: the schema turns these keys into enums,
 * so a scene that says "purple" or "Inter" fails validation before rendering.
 * Fonts are loaded in src/remotion/fonts.ts (bundled from @fontsource).
 *
 * Rules (from the sheet):
 *  - ONE accent: Terminal green. On dark scenes use Terminal light (Terminal is too dim there).
 *  - Ink is Charcoal, light is Paper. No pure black or white. No gradients, glow, pink or purple.
 *  - Backgrounds and Kobi's hoodie rotate per video (see LOOKS); the green never changes.
 *  - Green text only at 24 px+ on light backgrounds; small text stays Charcoal.
 */

/** The fixed palette. Everything below is built from these. */
export const PALETTE = {
  charcoal: "#1B1D1F",
  paper: "#F1EDE4",
  terminal: "#2E7D5B",
  terminalLight: "#5BB88E",
  sand: "#D9D3C5",
  slate: "#2B3A4A",
  sage: "#B9C4BC",
} as const;

/** Characters Voltage Cut has; a word with anything else stays in the display font (still accent green). */
export const ACCENT_GLYPHS = /^[A-Za-z0-9 !\-.:?]+$/;

export const COLOR_KEYS = ["bg", "surface", "ink", "muted", "accent"] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

export const FONT_KEYS = ["display", "mono", "accent"] as const;
export type FontKey = (typeof FONT_KEYS)[number];

export const BRAND = {
  name: "Kobi Explains",
  handle: "@kobiexplains",
  /** Promo templates are dark scenes: Charcoal ground, Paper text, Terminal light accent. */
  colors: {
    bg: PALETTE.charcoal,
    surface: "#26292B", // cards / panels on charcoal
    ink: PALETTE.paper, // main text
    muted: "#9A968C", // secondary text (5.7:1 on charcoal)
    accent: PALETTE.terminalLight, // the one accent, dark-scene version (7:1 on charcoal)
  } satisfies Record<ColorKey, string>,
  fonts: {
    display: "Bricolage Grotesque",
    mono: "JetBrains Mono",
    /** V2: the one emphasised word per caption phrase, in the accent colour. Adonis's own font (he made
     *  it and owns it; full permission to use, 2026-11-27). Caps-only, limited glyphs: see ACCENT_GLYPHS. */
    accent: "Voltage Cut",
  } satisfies Record<FontKey, string>,
  /** Minimum font sizes in px at 1080 wide (playbook §4.1). */
  type: {
    bodyMin: 64,
    keyMin: 96,
  },
  /** Grain overlay opacity range (house replacement for glow). */
  grain: { minOpacity: 0.04, maxOpacity: 0.08 },
} as const;

/* ------------------------------------------------------------------ per-video looks */

/** Kobi's hoodie colours; keys match the mascot rig's palette names. */
export const WARDROBE = {
  charcoal: { hood: "#2C2B2D", hoodSh: "#1E1D1F", hoodIn: "#3B393B", accent: PALETTE.terminal },
  offwhite: { hood: "#E9E6DF", hoodSh: "#CFCBC2", hoodIn: "#D9D5CC", accent: PALETTE.terminal },
  terminal: { hood: PALETTE.terminal, hoodSh: "#235F45", hoodIn: "#3A936C", accent: "#E9E6DF" },
  slate: { hood: "#3A4A5C", hoodSh: "#2B3846", hoodIn: "#4A5C70", accent: PALETTE.terminalLight },
  sand: { hood: "#B8A98E", hoodSh: "#9C8E74", hoodIn: "#C9BCA3", accent: PALETTE.terminal },
} as const;
export type Outfit = keyof typeof WARDROBE;

/** A scene look: background + matching text/card colours + the accent that reads on it. */
export type Look = {
  name: string;
  dark: boolean;
  bg: string; card: string; ink: string; muted: string; line: string;
  accent: string; // highlight boxes and shapes
  onAccent: string; // text placed on an accent box
  outfit: Outfit;
};

/**
 * The approved background + hoodie pairs (hoodie always contrasts with the background).
 * A video picks one with pickLook(), so the channel doesn't look identical every time.
 */
export const LOOKS: Look[] = [
  { name: "paper", dark: false, bg: PALETTE.paper, card: "#FBF8F2", ink: PALETTE.charcoal, muted: "#5E5A52", line: "#E1DBCF", accent: PALETTE.terminal, onAccent: PALETTE.paper, outfit: "charcoal" },
  { name: "slate", dark: true, bg: PALETTE.slate, card: "#34465A", ink: PALETTE.paper, muted: "#B4BCC4", line: "#3A4D62", accent: PALETTE.terminalLight, onAccent: PALETTE.charcoal, outfit: "offwhite" },
  { name: "sand", dark: false, bg: PALETTE.sand, card: "#ECE7DC", ink: PALETTE.charcoal, muted: "#5A554B", line: "#CBC4B4", accent: PALETTE.terminal, onAccent: PALETTE.paper, outfit: "terminal" },
  { name: "sage", dark: false, bg: PALETTE.sage, card: "#E4EAE5", ink: PALETTE.charcoal, muted: "#434B47", line: "#A9B5AD", accent: "#256B4D" /* deeper Terminal: sage is light-mid */, onAccent: PALETTE.paper, outfit: "slate" },
  { name: "charcoal", dark: true, bg: PALETTE.charcoal, card: "#26292B", ink: PALETTE.paper, muted: "#9A968C", line: "#2E3134", accent: PALETTE.terminalLight, onAccent: PALETTE.charcoal, outfit: "sand" },
];

/** Same seed (e.g. the run id) → same look, so a re-render of a video doesn't change its colours. */
export function pickLook(seed: string, tone?: "dark" | "light"): Look {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const pool = tone ? LOOKS.filter((l) => l.dark === (tone === "dark")) : LOOKS;
  return pool[(h >>> 0) % pool.length];
}

/** V2.3: videos alternate dark / light (Adonis: "switching it up between videos"): odd run numbers are
 *  dark, even ones light, and the exact look within that tone varies by id. */
export function lookForRun(id: string): Look {
  const n = Number(/(\d+)$/.exec(id)?.[1] ?? 0);
  return pickLook(id, n % 2 ? "dark" : "light");
}
