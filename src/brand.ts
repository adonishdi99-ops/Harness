/**
 * brand.ts — the ONLY colours, fonts and sizes a scene may use (check H7).
 *
 * Workers never invent colours or fonts: the schema turns these keys into enums,
 * so a scene that says "purple" or "Inter" fails validation before rendering.
 *
 * EXAMPLE VALUES. Replace them with the adonisbuilds brand (match the portfolio),
 * and load the same fonts in Remotion (src/remotion/fonts.ts, bundled from @fontsource).
 * House style: solid background + ONE accent, no gradients, no glow, no Inter/Roboto.
 */

export const COLOR_KEYS = ["bg", "surface", "ink", "muted", "accent"] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];

export const FONT_KEYS = ["display", "mono"] as const;
export type FontKey = (typeof FONT_KEYS)[number];

export const BRAND = {
  colors: {
    bg: "#0F0F0E", // near-black, warm
    surface: "#1A1A18", // cards / panels
    ink: "#EDEAE3", // main text
    muted: "#8A867D", // secondary text
    accent: "#FF5A1F", // the one accent colour
  } satisfies Record<ColorKey, string>,
  fonts: {
    display: "Bricolage Grotesque",
    mono: "JetBrains Mono",
  } satisfies Record<FontKey, string>,
  /** Minimum font sizes in px at 1080 wide (playbook §4.1). */
  type: {
    bodyMin: 64,
    keyMin: 96,
  },
  /** Grain overlay opacity range (house replacement for glow). */
  grain: { minOpacity: 0.04, maxOpacity: 0.08 },
} as const;
