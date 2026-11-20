/**
 * fonts.ts — loads the brand fonts. Keep in sync with BRAND.fonts in brand.ts.
 * If you change fonts in brand.ts, change the imports here too.
 *
 * Set REMOTION_SKIP_GOOGLE_FONTS=1 only for offline smoke tests (falls back to system fonts).
 */
import { loadFont as loadDisplay } from "@remotion/google-fonts/BricolageGrotesque";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import { BRAND, type FontKey } from "../brand.ts";

const skip = process.env.REMOTION_SKIP_GOOGLE_FONTS === "1";

if (!skip) {
  loadDisplay("normal", { weights: ["500", "800"], subsets: ["latin"] });
  loadMono("normal", { weights: ["500", "700"], subsets: ["latin"] });
}

const FALLBACK: Record<FontKey, string> = {
  display: "'Helvetica Neue', Arial, sans-serif",
  mono: "'DejaVu Sans Mono', monospace",
};

export const fontFamily = (key: FontKey) => `'${BRAND.fonts[key]}', ${FALLBACK[key]}`;
