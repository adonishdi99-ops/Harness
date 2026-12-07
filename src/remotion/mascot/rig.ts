/**
 * rig.ts — the rigged hoodie-dev mascot as an SVG string builder (no React, easy to test).
 * Rig: shoulder -> elbow -> wrist (pivots), hands, head (tilt), eyes (look + blink),
 * brows, mouth (Rhubarb shapes A–H, X + expressions). Poses are plain data.
 * Coordinates are the mascot's own SVG space: viewBox "40 128 320 356".
 */
export type Pt = [number, number];
export type HandType = "palm" | "point" | "fist" | "thumb";
export type Hand = { type: HandType; flip?: number; scale?: number; twist?: number };
export type ArmPose = { e: Pt; w: Pt; hand?: Hand };
export type Face = {
  mouth: string; brow: [number, number]; look: Pt; tilt: number; lid: number; wide?: boolean; dy?: number;
  /** "prompt": the eyes become a terminal prompt, > and _ (the brand mark). */
  eyes?: "normal" | "prompt";
};

export const VIEW = { x: 40, y: 128, w: 320, h: 356 };
export const SL: Pt = [136, 378];
export const SR: Pt = [264, 378];
export const EYE_CENTER: Pt = [200, 253];

const C = {
  ink: "#17130F", skin: "#8E5533", skinSh: "#6F3E22", hood: "#2C2B2D", hoodSh: "#1E1D1F", hoodIn: "#3B393B",
  hair: "#15100C", hairHi: "#2E241C", fade: "#3D281A", accent: "#2E7D5B", tip: "#C9C4BC", white: "#FBF7F0",
  iris: "#5A3519", mouth: "#3A140C", tongue: "#C24B3A",
};
const INK = `stroke="${C.ink}" stroke-linecap="round" stroke-linejoin="round"`;
const deg = (r: number) => (r * 180) / Math.PI;
const ang = (a: Pt, b: Pt) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const f = (n: number) => n.toFixed(2);

function capsule(a: Pt, b: Pt, w: number) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return `<rect x="${f(-w / 2)}" y="${f(-w / 2)}" width="${f(L + w)}" height="${w}" rx="${w / 2}" transform="translate(${f(a[0])} ${f(a[1])}) rotate(${f(deg(ang(a, b)))})"/>`;
}
function merged(shapes: string[], fill: string, ow = 10) {
  return `<g fill="${C.ink}" stroke="${C.ink}" stroke-width="${ow}" stroke-linejoin="round">${shapes.join("")}</g><g fill="${fill}">${shapes.join("")}</g>`;
}
function handShapes(type: HandType) {
  const cap = (x1: number, y1: number, x2: number, y2: number, w: number) => capsule([x1, y1], [x2, y2], w);
  if (type === "palm")
    return {
      s: [`<rect x="-20" y="-14" width="40" height="36" rx="13"/>`, cap(-13, -8, -16, -40, 10), cap(-4, -10, -5, -48, 10.5),
        cap(6, -10, 7, -46, 10.5), cap(15, -6, 18, -34, 9.5), cap(-17, 10, -34, -6, 11)],
      l: `<path d="M-9 -11 v6 M1 -12 v6 M11 -10 v5" ${INK} stroke-width="2.4" fill="none"/>`,
    };
  if (type === "point")
    return {
      s: [`<rect x="-19" y="-15" width="38" height="36" rx="13"/>`, cap(-8, -10, -8, -52, 11), cap(-19, 4, -5, -6, 11)],
      l: `<path d="M1 -7 q8 0 9 6 M1 4 q8 0 9 6" ${INK} stroke-width="2.8" fill="none"/>`,
    };
  if (type === "thumb") // Phase 4: thumbs up. A fist with the thumb along the forearm's direction; creases = curled fingers
    return {
      s: [`<rect x="-19" y="-15" width="38" height="36" rx="14"/>`, cap(-11, -10, -12, -44, 13)],
      l: `<path d="M3 -6 q7 -3 14 0 M3 3 q7 -3 14 0 M3 12 q7 -3 14 0" ${INK} stroke-width="2.6" fill="none"/>`,
    };
  return {
    s: [`<rect x="-19" y="-17" width="38" height="36" rx="14"/>`, cap(-19, 0, -10, -14, 11)],
    l: `<path d="M-8 -6 q5 -4 10 0 q5 -4 10 0" ${INK} stroke-width="2.8" fill="none"/>`,
  };
}
function arm(S: Pt, p: ArmPose) {
  const { e: E, w: W, hand } = p;
  let out = merged([capsule(S, E, 29), capsule(E, W, 27)], C.hood, 11);
  const a = ang(E, W), ux = Math.cos(a), uy = Math.sin(a);
  out += `<rect x="-16" y="-8" width="32" height="16" rx="7" transform="translate(${f(W[0])} ${f(W[1])}) rotate(${f(deg(a) + 90)})" fill="${C.hoodIn}" ${INK} stroke-width="4.5"/>`;
  if (hand) {
    const h = handShapes(hand.type), k = hand.scale ?? 1;
    const cx = W[0] + ux * 20 * k, cy = W[1] + uy * 20 * k;
    out += `<g transform="translate(${f(cx)} ${f(cy)}) rotate(${f(deg(a) + 90 + (hand.twist ?? 0))}) scale(${f((hand.flip ?? 1) * k)} ${f(k)})">${merged(h.s, C.skin, 9)}${h.l}</g>`;
  }
  return out;
}
const MOUTH: Record<string, string> = {
  X: `<path d="M187 286 Q200 293 213 286" ${INK} stroke-width="4.2" fill="none"/>`,
  A: `<path d="M187 287 Q200 290 213 287" ${INK} stroke-width="4.6" fill="none"/>`,
  B: `<path d="M186 283 Q200 281 214 283 Q212 293 200 294 Q188 293 186 283 Z" fill="${C.mouth}" ${INK} stroke-width="3.6"/><path d="M189 285 Q200 283 211 285 L210 288 Q200 287 190 288 Z" fill="${C.white}"/>`,
  C: `<path d="M185 281 Q200 278 215 281 Q213 299 200 300 Q187 299 185 281 Z" fill="${C.mouth}" ${INK} stroke-width="3.6"/><path d="M188 283 Q200 281 212 283 L211 287 Q200 286 189 287 Z" fill="${C.white}"/>`,
  D: `<path d="M183 279 Q200 275 217 279 Q215 305 200 307 Q185 305 183 279 Z" fill="${C.mouth}" ${INK} stroke-width="3.6"/><path d="M187 281 Q200 279 213 281 L212 285 Q200 284 188 285 Z" fill="${C.white}"/><ellipse cx="200" cy="300" rx="9" ry="4" fill="${C.tongue}"/>`,
  E: `<ellipse cx="200" cy="290" rx="10" ry="11" fill="${C.mouth}" ${INK} stroke-width="3.6"/><ellipse cx="200" cy="296" rx="5" ry="2.5" fill="${C.tongue}"/>`,
  F: `<ellipse cx="200" cy="290" rx="6.5" ry="7" fill="${C.mouth}" ${INK} stroke-width="3.6"/>`,
  G: `<path d="M187 286 Q200 283 213 286 Q211 293 200 293 Q189 293 187 286 Z" fill="${C.mouth}" ${INK} stroke-width="3.4"/><path d="M190 286 Q200 284 210 286 L209 290 Q200 289 191 290 Z" fill="${C.white}"/>`,
  H: `<path d="M185 281 Q200 278 215 281 Q213 299 200 300 Q187 299 185 281 Z" fill="${C.mouth}" ${INK} stroke-width="3.6"/><path d="M193 284 Q200 279 207 284 L206 290 Q200 292 194 290 Z" fill="${C.tongue}"/>`,
  grin: `<path d="M183 280 Q200 304 217 280 Q200 285 183 280 Z" fill="${C.white}" ${INK} stroke-width="4"/>`,
  flat: `<path d="M189 289 Q200 286 211 289" ${INK} stroke-width="4.2" fill="none"/>`,
  /** Phase 4: lopsided "meh" for the shrug. */
  meh: `<path d="M187 291 Q199 292 213 284" ${INK} stroke-width="4.2" fill="none"/>`,
  shock: `<ellipse cx="200" cy="292" rx="10" ry="13" fill="${C.mouth}" ${INK} stroke-width="3.6"/><ellipse cx="200" cy="299" rx="6" ry="3.5" fill="${C.tongue}"/>`,
};
let CURLS = "";
{
  const rows: [number, number, number, number][] = [[156, 8, 168, 232], [166, 10, 157, 243], [177, 11, 151, 249], [188, 11, 149, 251]];
  rows.forEach(([y, n, x0, x1], ri) => {
    for (let i = 0; i < n; i++) {
      const x = x0 + ((x1 - x0) * i) / (n - 1) + (ri % 2 ? 3 : -3);
      CURLS += `<circle cx="${x.toFixed(1)}" cy="${y + ((i * 7) % 5)}" r="${9 + ((i + ri) % 3)}"/>`;
    }
  });
}
const CURL_HI = CURLS.replace(/r="(\d+)"/g, (_m, r) => `r="${(Number(r) * 0.33).toFixed(1)}"`).replace(/cy="(\d+)"/g, (_m, y) => `cy="${Number(y) - 3}"`);
const FACE = "M143 228 C143 186 168 164 200 164 C232 164 257 186 257 228 C257 276 236 308 200 310 C164 308 143 276 143 228 Z";

function head(o: Face) {
  const lk = o.look, b = o.brow;
  const ry = o.wide ? 11.5 : 9.5;
  const promptEye = (cx: number) => cx < 200
    ? `<path d="M${cx - 7} 230 L${cx + 6} 239 L${cx - 7} 248" fill="none" stroke="${C.accent}" stroke-width="5.5" stroke-linecap="square" stroke-linejoin="miter"/>`
    : `<rect x="${cx - 9}" y="243" width="18" height="5.5" fill="${C.accent}"/>`;
  const eye = (cx: number) => o.eyes === "prompt" ? promptEye(cx) :
    o.lid >= 0.95
      ? `<path d="M${cx - 11} 240 Q${cx} 246 ${cx + 11} 240" ${INK} stroke-width="4" fill="none"/>`
      : `<ellipse cx="${cx}" cy="${f(238 + o.lid * 4)}" rx="10.5" ry="${f(ry * (1 - o.lid * 0.7))}" fill="${C.white}" ${INK} stroke-width="3"/>
       ${o.lid < 0.4 ? `<circle cx="${f(cx + lk[0])}" cy="${f(239 + lk[1])}" r="6.5" fill="${C.iris}"/><circle cx="${f(cx + lk[0])}" cy="${f(239 + lk[1])}" r="3.4" fill="${C.ink}"/>
       <circle cx="${f(cx + lk[0] + 2.4)}" cy="${f(236 + lk[1])}" r="1.9" fill="#fff"/>` : `<path d="M${cx - 6} ${f(239 + o.lid * 4)} h12" stroke="${C.ink}" stroke-width="5" stroke-linecap="round"/>`}
       <path d="M${cx - 11} ${f(231 + o.lid * 7)} Q${cx} ${f(225 + o.lid * 9)} ${cx + 11} ${f(231 + o.lid * 7)}" ${INK} stroke-width="3.6" fill="none"/>`;
  return `<g transform="translate(0 ${f(14 + (o.dy ?? 0))}) rotate(${f(o.tilt)} 200 312)">
  <path d="M186 292 L186 340 Q200 347 214 340 L214 292 Z" fill="${C.skin}" ${INK} stroke-width="5"/>
  <path d="M186 296 Q200 316 214 296 L214 312 Q200 326 186 312 Z" fill="${C.skinSh}"/>
  <ellipse cx="143" cy="242" rx="11" ry="16" fill="${C.skin}" ${INK} stroke-width="4.8"/><path d="M141 236 q5 5 0 12" stroke="${C.skinSh}" stroke-width="3" fill="none" stroke-linecap="round"/>
  <ellipse cx="257" cy="242" rx="11" ry="16" fill="${C.skin}" ${INK} stroke-width="4.8"/><path d="M259 236 q-5 5 0 12" stroke="${C.skinSh}" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="${FACE}" fill="${C.skin}" ${INK} stroke-width="5.2"/>
  <rect x="140" y="160" width="124" height="160" fill="${C.skinSh}" mask="url(#faceShadow)" opacity=".8"/>
  <path d="M147 222 C145 200 150 186 158 178 L162 216 Z" fill="${C.fade}"/>
  <path d="M253 222 C255 200 250 186 242 178 L238 216 Z" fill="${C.fade}"/>
  <g fill="${C.ink}" stroke="${C.ink}" stroke-width="9">${CURLS}</g><g fill="${C.hair}">${CURLS}</g><g fill="${C.hairHi}">${CURL_HI}</g>
  <path d="M160 ${f(213 - b[0])} Q172 ${f(206 - b[0])} 186 ${f(211 - b[0] * 0.5)}" ${INK} stroke-width="6" fill="none"/>
  <path d="M214 ${f(211 - b[1] * 0.5)} Q228 ${f(206 - b[1])} 240 ${f(213 - b[1])}" ${INK} stroke-width="6" fill="none"/>
  ${eye(174)}${eye(226)}
  <circle cx="174" cy="239" r="21" fill="none" ${INK} stroke-width="4"/><circle cx="226" cy="239" r="21" fill="none" ${INK} stroke-width="4"/>
  <path d="M195 237 Q200 233 205 237 M153 235 L145 231 M247 235 L255 231" ${INK} stroke-width="3.8" fill="none"/>
  <path d="M201 249 Q207 262 199 266 Q194 267 192 263" ${INK} stroke-width="3.4" fill="none"/>
  ${MOUTH[o.mouth] ?? MOUTH.X}</g>`;
}
const BODY = `
  <path d="M106 500 C104 430 110 390 134 374 C152 362 174 356 200 356 C226 356 248 362 266 374 C290 390 296 430 294 500 Z" fill="${C.hood}" ${INK} stroke-width="5.2"/>
  <path d="M256 380 C278 398 288 432 286 500 L262 500 C264 448 262 410 256 380 Z" fill="${C.hoodSh}"/>
  <path d="M155 362 C164 338 181 333 200 344 C219 333 236 338 245 362 C235 378 221 387 211 389 L200 368 L189 389 C179 387 165 378 155 362 Z" fill="${C.hoodIn}" ${INK} stroke-width="5"/>
  <path d="M188 389 L200 368 L212 389 Z" fill="${C.hoodSh}"/>
  <path d="M187 381 L183 446" stroke="${C.ink}" stroke-width="10" stroke-linecap="round"/><path d="M187 381 L183 446" stroke="${C.accent}" stroke-width="5.5" stroke-linecap="round"/>
  <path d="M213 381 L217 446" stroke="${C.ink}" stroke-width="10" stroke-linecap="round"/><path d="M213 381 L217 446" stroke="${C.accent}" stroke-width="5.5" stroke-linecap="round"/>
  <rect x="178.5" y="444" width="9" height="15" rx="3" fill="${C.tip}" ${INK} stroke-width="2.8"/>
  <rect x="212.5" y="444" width="9" height="15" rx="3" fill="${C.tip}" ${INK} stroke-width="2.8"/>`;

export type BodyFx = { lean: number; squash: number; breathe: number };
/** Colour overrides, e.g. { hood: "#EFEDE6", accent: "#2FD28A" }. Keys are the palette names in C. */
export type Theme = Partial<Record<keyof typeof C, string>>;
export function applyTheme(svg: string, theme: Theme = {}) {
  // Two passes through placeholder tokens, so one swap can't be caught by the next
  // (e.g. hoodie -> green, then green drawstrings -> white would also whiten the hoodie).
  const entries = Object.entries(theme).filter(([, v]) => v) as [keyof typeof C, string][];
  let out = svg;
  entries.forEach(([k], i) => { out = out.split(C[k]).join(`@@T${i}@@`); });
  entries.forEach(([, v], i) => { out = out.split(`@@T${i}@@`).join(v); });
  return out;
}
export function mascotSvg(L: ArmPose, R: ArmPose, face: Face, fx: BodyFx = { lean: 0, squash: 1, breathe: 0 }) {
  // whole figure leans/squashes around the hips (200,484); breathing lifts head + shoulders slightly
  return `<svg viewBox="${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" style="overflow:visible">
  <g transform="translate(200 484) rotate(${f(fx.lean)}) scale(${f(2 - fx.squash)} ${f(fx.squash + fx.breathe)}) translate(-200 -484)">
  <defs><mask id="faceShadow"><path d="${FACE}" fill="#fff"/><circle cx="187" cy="230" r="66" fill="#000"/></mask></defs>
  ${BODY}${head(face)}${arm(SL, L)}${arm(SR, R)}</g></svg>`;
}
