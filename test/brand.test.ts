/** Brand rules from the approved sheet, checked in code so a colour edit can't quietly break them. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { BRAND, LOOKS, PALETTE, WARDROBE, pickLook } from "../src/brand.ts";
import { applyTheme, mascotSvg } from "../src/remotion/mascot/rig.ts";

const lum = (hex: string) => {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("every look: text readable (4.5:1), accent visible (3:1), text on accent readable for big captions (3:1)", () => {
  for (const l of LOOKS) {
    assert.ok(contrast(l.ink, l.bg) >= 4.5, `${l.name} ink`);
    assert.ok(contrast(l.muted, l.bg) >= 4.5, `${l.name} muted`);
    assert.ok(contrast(l.ink, l.card) >= 4.5, `${l.name} ink on card`);
    assert.ok(contrast(l.accent, l.bg) >= 3, `${l.name} accent vs bg`);
    assert.ok(contrast(l.onAccent, l.accent) >= 3, `${l.name} text on accent`);
  }
  assert.ok(contrast(BRAND.colors.ink, BRAND.colors.bg) >= 4.5 && contrast(BRAND.colors.accent, BRAND.colors.bg) >= 3);
});

test("Kobi's hoodie always stands out from the background it's paired with", () => {
  for (const l of LOOKS) assert.ok(contrast(WARDROBE[l.outfit].hood, l.bg) >= 1.6, `${l.name}: ${l.outfit} hoodie blends in`);
});

test("only the approved fonts; the accent is green (no pink/purple slipped in)", () => {
  // Voltage Cut (Adonis's own font, 2026-11-27) for V2: the one accent word per caption phrase
  assert.deepEqual(Object.values(BRAND.fonts), ["Bricolage Grotesque", "JetBrains Mono", "Voltage Cut"]);
  for (const hex of [PALETTE.terminal, PALETTE.terminalLight, ...LOOKS.map((l) => l.accent)]) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    assert.ok(g > r && g > b, `${hex} is not green`);
  }
});

test("pickLook: same seed, same look; seeds spread across looks", () => {
  assert.equal(pickLook("vid_0007").name, pickLook("vid_0007").name);
  const seen = new Set(Array.from({ length: 50 }, (_, i) => pickLook(`vid_${i}`).name));
  assert.equal(seen.size, LOOKS.length);
});

test("recolouring Kobi: a green hoodie stays green when the drawstrings change colour too", () => {
  const down = { e: [122, 452] as [number, number], w: [118, 530] as [number, number] };
  const svg = applyTheme(mascotSvg(down, down, { mouth: "X", brow: [0, 0], look: [0, 0], tilt: 0, lid: 0 }), WARDROBE.terminal);
  assert.ok(svg.includes(`fill="${PALETTE.terminal}"`), "hoodie lost its green");
  assert.ok(svg.includes('stroke="#E9E6DF"'), "drawstrings didn't turn off-white");
});

test("V2.3: runs alternate dark (odd) and light (even) looks", async () => {
  const { lookForRun } = await import("../src/brand.ts");
  assert.equal(lookForRun("vid_0007").dark, true);
  assert.equal(lookForRun("vid_0008").dark, false);
  assert.equal(lookForRun("vid_0011").dark, true);
  assert.equal(lookForRun("vid_0008").name, lookForRun("vid_0008").name, "stable per id");
});
