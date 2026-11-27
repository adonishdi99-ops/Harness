/**
 * fonts.ts — loads the brand fonts. Keep in sync with BRAND.fonts in brand.ts.
 * If you change fonts in brand.ts, change the imports here too.
 *
 * The font files come from npm (@fontsource/*) and are bundled with the video, so rendering
 * never needs the internet (Google Fonts was blocked in sandboxes and silently fell back to a
 * system monospace font). @remotion/fonts holds the render until every file has loaded.
 */
import { loadFont } from "@remotion/fonts";
import display500 from "@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-500-normal.woff2";
import display800 from "@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-800-normal.woff2";
import mono500 from "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2";
import mono700 from "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2";
import accent400 from "./fonts/VoltageCut-Regular.ttf";
import { BRAND, type FontKey } from "../brand.ts";

const FILES: [FontKey, string, string, ("normal" | "italic")?, ("woff2" | "truetype")?][] = [
  ["display", display500, "500"],
  ["display", display800, "800"],
  ["mono", mono500, "500"],
  ["mono", mono700, "700"],
  ["accent", accent400, "400", "normal", "truetype"],
];
for (const [key, url, weight, style, format] of FILES) {
  loadFont({ family: BRAND.fonts[key], url, weight, style: style ?? "normal", format: format ?? "woff2" });
}

// Only used if a font file is missing; H-checks and review should catch that visually.
const FALLBACK: Record<FontKey, string> = {
  display: "Arial, sans-serif",
  mono: "monospace",
  accent: "monospace",
};

export const fontFamily = (key: FontKey) => `'${BRAND.fonts[key]}', ${FALLBACK[key]}`;
