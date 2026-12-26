/**
 * PurpleWebsite — a hand-built SAMPLE of the new Kobi style (26 Dec), not a template the harness uses yet.
 * What it tries: the joke and the problem on screen in frame one, a hook of 7 words, things shown instead of written
 * on cards, a new shot for every beat, and humour that comes from what happens.
 * Every move hangs on a spoken word (`at("bakery")`), so a new voice take re-times the whole video.
 */
import React from "react";
import { AbsoluteFill, Audio, Easing, Sequence, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/fonts";
import inter500 from "./fonts/inter-latin-500-normal.woff2";
import inter800 from "./fonts/inter-latin-800-normal.woff2";
import caprasimo from "./fonts/caprasimo-latin-400-normal.woff2";
import bodoni500 from "./fonts/bodoni-moda-latin-500-normal.woff2";
import bodoni800 from "./fonts/bodoni-moda-latin-800-normal.woff2";
import bowlby from "./fonts/bowlby-one-latin-400-normal.woff2";
import { LOOKS, WARDROBE } from "../../brand.ts";
import { fontFamily } from "../fonts.ts";
import { Mascot, type LookKey, type PoseKey } from "../mascot/Mascot.tsx";
import { Outro, outroSeconds, type OutroData } from "../parts/Outro.tsx";
import type { VoiceData } from "../../harness/voice.ts";

for (const [family, url, weight] of [["Inter", inter500, "500"], ["Inter", inter800, "800"], ["Caprasimo", caprasimo, "400"],
  ["Bodoni Moda", bodoni500, "500"], ["Bodoni Moda", bodoni800, "800"], ["Bowlby One", bowlby, "400"]] as const)
  loadFont({ family, url, weight, format: "woff2" });

export type SampleProps = { voice: VoiceData; outro: OutroData; audio: string };
const CUT_AFTER = 0.85;
export const sampleSeconds = (p: SampleProps) => p.voice.duration + CUT_AFTER + outroSeconds(p.outro);

const LOOK = LOOKS.find((l) => l.name === "sand")!;
const INK = LOOK.ink, PAPER = "#FBF8F2", ACCENT = LOOK.accent;
const PURPLE = "#7C3AED"; // the villain of this video, never a brand colour
const DISPLAY = fontFamily("display"), MONO = fontFamily("mono");
const SLOP = "linear-gradient(150deg, #5B5BF0 0%, #8B45F2 55%, #C04BEA 100%)"; // on purpose: this is what the video laughs at
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const bare = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
const abs = (left: number, top: number, width?: number, height?: number): React.CSSProperties => ({ position: "absolute", left, top, width, height });

// ------------------------------------------------------------------ the three businesses

const SHOPS = [
  { id: "bakery", name: "Rosa's Bakery", url: "rosasbakery.example", noun: "bread", tag: "BAKERY" },
  { id: "law", name: "Hale & Finch", url: "halefinch.example", noun: "lawsuits", tag: "LAW FIRM" },
  { id: "boats", name: "Pete's Boat Repair", url: "petesboats.example", noun: "boats", tag: "BOAT REPAIR" },
] as const;

/** The website every AI makes. Drawn at 800 × 780. */
const SlopSite: React.FC<{ name: string; url: string; noun: string }> = ({ name, url, noun }) => (
  <div style={{ width: 800, height: 780, borderRadius: 22, overflow: "hidden", background: "#fff", border: `5px solid ${INK}`, boxSizing: "border-box", fontFamily: "Inter", position: "relative" }}>
    <div style={{ height: 50, background: "#ECECEF", display: "flex", alignItems: "center", gap: 10, padding: "0 20px", borderBottom: `4px solid ${INK}` }}>
      {[0, 1, 2].map((i) => <div key={i} style={{ width: 16, height: 16, borderRadius: 8, background: "#B9B9C2" }} />)}
      <div style={{ marginLeft: 14, fontSize: 22, fontWeight: 500, color: "#5C5C66" }}>{url}</div>
    </div>
    <div style={{ height: 440, background: SLOP, color: "#fff", position: "relative" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 28px" }}>
        <div style={{ fontWeight: 800, fontSize: 26 }}>{name}</div>
        <div style={{ background: "#fff", color: PURPLE, fontWeight: 800, fontSize: 19, padding: "9px 20px", borderRadius: 99 }}>Get Started</div>
      </div>
      <div style={{ textAlign: "center", fontWeight: 800, fontSize: 56, lineHeight: 1.06, letterSpacing: -2, marginTop: 0 }}>The all-in-one<br />platform for {noun}</div>
      <div style={{ textAlign: "center", fontWeight: 500, fontSize: 25, marginTop: 20, opacity: 0.88 }}>Streamline your workflow. Unlock your potential.</div>
      <div style={{ display: "flex", gap: 16, justifyContent: "center", marginTop: 26 }}>
        <div style={{ background: "#fff", color: PURPLE, fontWeight: 800, fontSize: 23, padding: "14px 30px", borderRadius: 14 }}>Get Started</div>
        <div style={{ border: "2px solid rgba(255,255,255,.7)", fontWeight: 800, fontSize: 23, padding: "14px 30px", borderRadius: 14 }}>Learn More</div>
      </div>
    </div>
    <div style={{ display: "flex", gap: 18, padding: "26px 26px" }}>
      {["Lightning Fast", "Secure", "Scalable"].map((x) => (
        <div key={x} style={{ flex: 1, height: 200, borderRadius: 18, background: "#F7F6FE", border: "2px solid #E3DFFB", padding: 20, boxSizing: "border-box" }}>
          <div style={{ width: 46, height: 46, borderRadius: 14, background: SLOP }} />
          <div style={{ fontWeight: 800, fontSize: 24, color: "#22203A", marginTop: 16, letterSpacing: -0.5 }}>{x}</div>
          <div style={{ height: 9, width: "92%", borderRadius: 5, background: "#D8D4EE", marginTop: 14 }} />
          <div style={{ height: 9, width: "64%", borderRadius: 5, background: "#D8D4EE", marginTop: 10 }} />
        </div>
      ))}
    </div>
  </div>
);

// ------------------------------------------------------------------ the three sites with some taste (full screen)

const Nav: React.FC<{ left: string; right: string; color: string; font: string; size?: number }> = ({ left, right, color, font, size = 40 }) => (
  <div style={{ ...abs(64, 408, 952), display: "flex", justifyContent: "space-between", alignItems: "baseline", color, fontFamily: font, fontSize: size }}>
    <span>{left}</span><span style={{ fontSize: size * 0.8 }}>{right}</span>
  </div>
);

const Loaf: React.FC<{ t: number }> = ({ t }) => (
  <svg viewBox="0 0 620 420" style={{ width: "100%", height: "100%", overflow: "visible" }}>
    {[190, 310, 430].map((x, i) => {
      const p = (t * 0.55 + i * 0.33) % 1;
      return <path key={x} d={`M${x} ${110 - p * 90} q 26 -26 0 -52 q -26 -26 0 -52`} fill="none" stroke="#FFF6DC" strokeWidth={15} strokeLinecap="round" opacity={Math.sin(p * Math.PI) * 0.95} />;
    })}
    <path d="M36 300 C 20 190 120 122 310 122 C 500 122 600 190 584 300 C 578 356 540 372 310 372 C 80 372 42 356 36 300 Z" fill="#B65A1E" stroke="#3A1A0A" strokeWidth={12} />
    <path d="M70 268 C 84 196 170 156 310 156 C 440 156 520 190 546 250" fill="none" stroke="#DB8A3C" strokeWidth={26} strokeLinecap="round" />
    {[150, 262, 374, 482].map((x, i) => <path key={x} d={`M${x} ${204 + (i % 3 ? 0 : 10)} q 34 34 14 92`} fill="none" stroke="#F8DFA6" strokeWidth={24} strokeLinecap="round" />)}
    {[[110, 330], [210, 342], [330, 336], [450, 344], [530, 322]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={6} fill="#F8DFA6" />)}
  </svg>
);

const BakerySite: React.FC<{ t: number }> = ({ t }) => {
  const RED = "#C92A1E";
  return (
    <AbsoluteFill style={{ background: "#F7C03E" }}>
      <Nav left="Rosa's" right="Open till it's gone" color={RED} font="Caprasimo" size={50} />
      <div style={{ ...abs(56, 500, 980), fontFamily: "Caprasimo", fontSize: 178, lineHeight: 0.88, letterSpacing: -5, color: RED }}>Out of the oven at 7.</div>
      <div style={{ ...abs(420, 940, 640, 430), transform: `rotate(-5deg) scale(${spring({ frame: t * 30 - 4, fps: 30, config: { damping: 11, stiffness: 150 } })})` }}><Loaf t={t} /></div>
    </AbsoluteFill>
  );
};

const LawSite: React.FC<{ t: number }> = ({ t }) => (
  <AbsoluteFill style={{ background: "#4E0F1C", color: "#E9E0D2" }}>
    <Nav left="Hale & Finch" right="Call us first" color="#E9E0D2" font="Bodoni Moda" size={42} />
    <div style={{ ...abs(58, 500, 1000), fontFamily: "Bodoni Moda", fontWeight: 800, fontSize: 236, lineHeight: 0.84, letterSpacing: -10 }}><span style={{ marginRight: -26 }}>W</span>e read the</div>
    <div style={{ ...abs(70, 948, 700), fontFamily: "Bodoni Moda", fontWeight: 500, fontSize: 40, opacity: clamp(t * 2 - 0.5) }}>small print. (Yes, this bit too.)</div>
    <div style={{ ...abs(70, 1010, 520 * clamp(t * 1.6 - 0.7), 5), background: "#E9E0D2" }} />
  </AbsoluteFill>
);

const Boat: React.FC<{ t: number }> = ({ t }) => (
  <svg viewBox="0 0 700 520" style={{ width: "100%", height: "100%", overflow: "visible" }}>
    <g transform={`translate(0 ${Math.sin(t * 3) * 9}) rotate(${Math.sin(t * 2.4) * 2.6} 350 380)`}>
      <rect x={398} y={34} width={64} height={110} fill="#F26B21" stroke="#0B1F33" strokeWidth={12} />
      <rect x={398} y={62} width={64} height={24} fill="#F4F1E6" />
      <path d="M232 144 H 512 V 262 H 232 Z" fill="#F4F1E6" stroke="#0B1F33" strokeWidth={12} strokeLinejoin="round" />
      {[290, 372, 454].map((x) => <circle key={x} cx={x} cy={203} r={25} fill="#7CC4E8" stroke="#0B1F33" strokeWidth={10} />)}
      <path d="M50 262 H 660 L 590 420 H 140 Z" fill="#F26B21" stroke="#0B1F33" strokeWidth={12} strokeLinejoin="round" />
      <path d="M72 312 H 638 L 626 342 H 86 Z" fill="#F4F1E6" />
      {/* the repair */}
      <g transform="rotate(-8 480 372)"><rect x={440} y={350} width={92} height={48} fill="#C9A26A" stroke="#0B1F33" strokeWidth={8} />{[452, 520].map((x) => <circle key={x} cx={x} cy={374} r={5} fill="#0B1F33" />)}</g>
      <text x={150} y={394} fontFamily="Bowlby One" fontSize={46} fill="#F4F1E6">PETE</text>
    </g>
  </svg>
);
const Waves: React.FC<{ t: number; y: number; fill: string; speed: number; amp: number }> = ({ t, y, fill, speed, amp }) => {
  const d = Array.from({ length: 60 }, (_, i) => `${i ? "L" : "M"}${i * 20 - 40} ${y + Math.sin(i * 0.42 + t * speed) * amp}`).join(" ");
  return <path d={`${d} L 1140 1920 L -40 1920 Z`} fill={fill} />;
};
const BoatSite: React.FC<{ t: number; zoom: number }> = ({ t, zoom }) => (
  <AbsoluteFill style={{ background: "#7CC4E8" }}>
    <div style={{ position: "absolute", inset: 0 }}>
      <Nav left="Pete's Boat Repair" right="Call Pete" color="#0B1F33" font="Bowlby One" size={34} />
      <div style={{ ...abs(58, 484, 1000), fontFamily: "Bowlby One", fontSize: 168, lineHeight: 0.92, letterSpacing: -5, color: "#0B1F33" }}>It floats now.</div>
      <svg viewBox="0 0 1080 1920" style={{ position: "absolute", inset: 0 }}><Waves t={t} y={1190} fill="#2C7FB8" speed={2} amp={13} /></svg>
      <div style={{ ...abs(330, 800, 660, 490), transform: `translateX(${interpolate(clamp(t / 0.75), [0, 1], [820, 0], { easing: Easing.out(Easing.cubic) })}px) scale(${1 + zoom * 0.2})`, transformOrigin: "60% 90%" }}><Boat t={t} /></div>
      <svg viewBox="0 0 1080 1920" style={{ position: "absolute", inset: 0 }}><Waves t={t + 2} y={1226} fill="#0E4C82" speed={2.6} amp={15} /></svg>
    </div>
  </AbsoluteFill>
);

// ------------------------------------------------------------------ small parts

const Sticker: React.FC<{ children: React.ReactNode; k: number; rot?: number; bg?: string; color?: string; size?: number; style?: React.CSSProperties }> = ({ children, k, rot = -3, bg = PAPER, color = INK, size = 42, style }) => (
  <div style={{ position: "absolute", background: bg, color, border: `5px solid ${INK}`, borderRadius: 12, padding: "8px 22px", fontFamily: DISPLAY, fontWeight: 800, fontSize: size, letterSpacing: -0.5, whiteSpace: "nowrap",
    boxShadow: `7px 7px 0 ${INK}`, opacity: clamp(k * 3), transform: `rotate(${rot}deg) scale(${1.5 - 0.5 * Math.min(1.04, k)})`, ...style }}>{children}</div>
);

export const PurpleWebsite: React.FC<SampleProps> = ({ voice, outro, audio }) => {
  const frame = useCurrentFrame(), { fps } = useVideoConfig(), t = frame / fps, W = voice.words, D = voice.duration;
  /** Start of the n-th time a word is said. */
  const at = (word: string, n = 1, end = false) => { const m = W.filter((w) => bare(w.w) === word)[n - 1]; if (!m) throw new Error(`"${word}" #${n} is not in the voice take`); return end ? m.end : m.start; };
  const pop = (from: number, damping = 13, stiffness = 210) => (t < from ? 0 : spring({ frame: Math.round((t - from) * fps), fps, config: { damping, stiffness } }));
  const T = {
    diff: at("different"), biz: at("businesses"), one: at("one"), purple1: at("purple"), nobody: at("nobody"), but: at("but"), inter: at("inter"), grad: at("gradient"), cards: at("cards"),
    so: at("so"), theres: at("theres"), frontend: at("frontend"), plan: at("plan"), colors: at("colors"), fonts: at("fonts"), before: at("before"), code: at("code"),
    same: at("same"), now: at("now"), law: at("law"), expensive: at("expensive"), and: at("pete") - 0.2, boat: at("boat"), his: at("his"), install: at("install"), honest: at("honest"), is: at("is", W.filter((w) => bare(w.w) === "is").length), purpleEnd: at("purple", 3),
  };
  const L = 0.08; // pictures land a hair before the word
  const scene = t < T.nobody - L ? "hook" : t < T.but - L ? "ask" : t < T.so - L ? "slop" : t < T.same - L ? "plan" : t < T.now - L ? "again" : t < T.law - 0.2 ? "bakery" : t < T.and - L ? "law" : t < T.install - L ? "boat" : "end";
  const gag = t >= T.purpleEnd - 0.02; // everything goes purple

  // ---------------- Kobi
  const V: [number, number] = [540, 1500];
  const poses: PoseKey[] = [[0, "neutral"], [T.one, "neutral"], [T.purple1 - 0.1, "shrug"], [T.nobody + 0.1, "handsOnHead"], [T.but + 0.1, "neutral"], [T.inter - 0.2, "pointAtL", [420, 640]], [T.cards - 0.1, "pointAtL", [400, 1060]],
    [T.so, "neutral"], [T.so + 0.55, "shrug"], [T.theres, "thumbsUp"], [T.plan - 0.2, "pointAtL", [400, 760]], [T.before, "neutral"], [T.same, "thinking"], [T.now + 0.35, "thumbsUp"], [T.law - 0.2, "neutral"], [T.expensive - 0.15, "shocked"],
    [T.and, "neutral"], [T.boat + 0.1, "smile"], [T.his + 0.1, "pointAt", [700, 1000]], [T.install - 0.05, "pointAtL", [320, 700]], [T.honest - 0.4, "neutral"], [T.purpleEnd + 0.12, "shocked"]];
  const looks: LookKey[] = [[0, [540, 760]], [T.diff, [540, 900]], [T.one + 0.25, V], [T.nobody, [540, 800]], [T.nobody + 0.7, V], [T.but, [420, 640]], [T.grad, [640, 780]], [T.cards, [540, 1080]], [T.so, V], [T.theres + 0.5, [540, 600]], [T.before, [540, 1080]], [T.code, V],
    [T.same, [540, 800]], [T.now + 0.2, [700, 900]], [T.law, [420, 700]], [T.expensive, V], [T.and, [900, 1000]], [T.boat + 0.3, V], [T.his, [700, 1000]], [T.install, [540, 700]], [T.honest - 0.3, V], [T.purpleEnd, [540, 1900]], [T.purpleEnd + 0.45, V]];
  // his place per shot: [left, scale]
  const SHOT: Record<string, [number, number]> = { hook: [230, 0.94], ask: [230, 1.12], slop: [330, 0.86], taste: [230, 1.36], plan: [330, 0.86], again: [230, 0.94], bakery: [-20, 0.92], law: [330, 1], boat: [-70, 0.84], end: [330, 0.98], honest: [230, 1.42] };
  const cuts: [number, string][] = [[0, "hook"], [T.nobody - L, "ask"], [T.but - L, "slop"], [T.so - L, "taste"], [T.theres - L, "plan"], [T.same - L, "again"], [T.now - L, "bakery"], [T.law - 0.2, "law"], [T.and - L, "boat"], [T.install - L, "end"], [T.is - 0.1, "honest"]];
  let [kx, ks] = SHOT.hook;
  cuts.forEach(([c, s], i) => { if (i && t >= c) { const k = pop(c, 17, 150), [x, z] = SHOT[s]; kx += (x - kx) * k; ks += (z - ks) * k; } });
  const punch = gag ? 0.1 * pop(T.purpleEnd, 12, 200) : 0;
  const KW = 620, KTOP = 1920 - 356 * (KW / 320);

  // ---------------- captions: only what has been said, big; "purple" is purple
  const phrases: [number, number][] = [];
  { let s = 0; W.forEach((w, i) => { const len = W.slice(s, i + 1).map((x) => x.w).join(" ").length; if (/[.?!:,]$/.test(w.w) || (s > 0 && len + (W[i + 1]?.w.length ?? 0) > 24) || i === W.length - 1) { phrases.push([s, i]); s = i + 1; } }); }
  const cur = phrases.filter(([s]) => (s === 0 ? true : W[s].start - 0.05 <= t)).pop()!;
  const capInk = scene === "bakery" ? "#3A1A0A" : scene === "law" ? "#E9E0D2" : scene === "boat" ? "#0B1F33" : gag ? PAPER : INK;
  const KEY = new Set(["different", "nobody", "inter", "gradient", "taste", "frontend", "design", "colors", "fonts", "before", "bakery", "expensive", "boat", "install"]);
  const caption = (
    <div style={{ ...abs(64, 168, 952), fontFamily: DISPLAY, fontWeight: 800, fontSize: 98, lineHeight: 1.02, letterSpacing: -3, color: capInk, display: "flex", flexWrap: "wrap", columnGap: 24 }}>
      {W.slice(cur[0], cur[1] + 1).map((w, i) => {
        const n = cur[0] + i, first = cur[0] === 0, k = first ? 1 : pop(w.start - 0.05, 15, 260), b = bare(w.w);
        const plain = ["bakery", "law", "boat"].includes(scene) || gag;
        return <span key={n} style={{ opacity: clamp(k * 3), transform: `translateY(${(1 - k) * 22}px)`, color: plain ? capInk : b === "purple" ? PURPLE : KEY.has(b) ? ACCENT : capInk }}>{w.w}</span>;
      })}
    </div>
  );

  // ---------------- pictures
  const bump = (i: number) => { const b = [0.08, 0.36, 0.64][i], x = (t - b) / 0.32; return x > 0 && x < 1 ? Math.sin(x * Math.PI) : 0; };
  const Y = [392, 664, 936];
  const trio = (merge: number, showTags: boolean) => SHOPS.map((s, i) => {
    const noun = merge > 0.98 ? SHOPS[Math.floor(((t - T.one) * 7) % 3)] : s; // merged: only one word ever changes
    return (
      <div key={s.id} style={{ ...abs(70 + i * 46, Y[i] + (Y[0] + 20 - Y[i]) * merge, 800), transform: `translateY(${-bump(i) * 26}px) scale(${1 + bump(i) * 0.025}) rotate(${[-1.6, 0.8, -0.8][i] * (1 - merge)}deg)`, marginLeft: (70 - i * 46) * merge }}>
        <SlopSite {...(merge > 0.98 ? noun : s)} />
        {showTags && merge < 0.5 && <Sticker k={1} rot={[3, -3, 3][i]} size={46} style={{ right: -30, top: 4 }}>{s.tag}</Sticker>}
      </div>
    );
  });
  const mergeK = clamp(interpolate(t, [T.one - 0.02, T.one + 0.2], [0, 1], { easing: Easing.in(Easing.cubic), extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const slam = t > T.one + 0.2 && t < T.one + 0.5 ? Math.sin((t - T.one - 0.2) * 60) * 9 * (1 - (t - T.one - 0.2) / 0.3) : 0;

  /** A dashed-outline box plus its label, drawn over the slop site. */
  const spot = (from: number, x: number, y: number, w: number, h: number, label: string, lx: number, ly: number, rot: number) => t >= from - L && (
    <>
      <div style={{ ...abs(x, y, w, h), border: `9px solid ${INK}`, borderRadius: 20, boxSizing: "border-box", clipPath: `inset(-10px ${100 - clamp((t - from + L) / 0.22) * 101}% -10px -10px)` }} />
      <Sticker k={pop(from - L)} rot={rot} bg={ACCENT} color={PAPER} size={62} style={{ left: lx, top: ly }}>{label}</Sticker>
    </>
  );
  const S = 1.13; // slop site scale in the close shot (800 → 904)
  const swatches: [string, string][] = [["#F7C03E", "butter"], ["#C92A1E", "tomato"], ["#B65A1E", "crust"]];
  const cmd1 = "/plugin install", cmd2 = "frontend-design@claude-plugins-official", typed = Math.floor(clamp((t - T.install + 0.05) / 0.6) * (cmd1.length + cmd2.length));
  const reveal = (from: number) => `inset(0 ${(1 - ease(clamp((t - from) / 0.24))) * 100}% 0 0)`;

  const cues: [number, string, number][] = [[0.05, "blip0", 0.14], [0.38, "blip1", 0.14], [0.66, "blip2", 0.14], [T.one + 0.19, "stamp", 0.4], [T.nobody - L, "whoosh", 0.12], [T.nobody + 0.55, "sample-nope", 0.3], [T.but - L, "whoosh", 0.12], [T.inter - L, "stamp", 0.24], [T.grad - L, "stamp", 0.24], [T.cards - L, "stamp", 0.24],
    [T.so - L, "whoosh", 0.2], [T.so + 0.55, "sample-gavel", 0.2], [T.frontend - L, "pop", 0.24], [T.colors - L, "blip0", 0.16], [T.colors + 0.12, "blip1", 0.16], [T.colors + 0.27, "blip2", 0.16], [T.fonts - L, "stamp", 0.22], [T.before, "tick", 0.16], [T.same - L, "whoosh", 0.12],
    [T.now - L, "whoosh", 0.16], [T.now + 0.15, "sample-bell", 0.32], [T.law - 0.2, "whoosh", 0.16], [T.law + 0.02, "sample-gavel", 0.42], [T.and - L, "whoosh", 0.16], [T.boat - 0.1, "sample-horn", 0.3], [T.install - L, "morph", 0.2], [T.install + 0.05, "scan", 0.12], [T.purpleEnd, "stamp", 0.45]];

  const bg = gag ? PURPLE : LOOK.bg;
  return (
    <AbsoluteFill style={{ background: bg }}>
      <Audio src={staticFile(audio)} />
      {cues.map(([s, src, volume], i) => <Sequence key={i} from={Math.max(0, Math.round(s * fps))} durationInFrames={Math.round(1.4 * fps)} layout="none"><Audio src={staticFile(`sfx/${src}.wav`)} volume={volume} /></Sequence>)}

      {(scene === "hook") && <div style={{ position: "absolute", inset: 0, transform: `translate(${slam}px, ${slam * 0.6}px)` }}>{trio(mergeK, true)}</div>}

      {scene === "ask" && (() => {
        const k = pop(T.nobody - L, 16, 190), f = pop(T.nobody + 0.35);
        return (
          <div style={{ position: "absolute", inset: 0, transform: `translateY(${(1 - k) * 90}px)`, opacity: clamp(k * 3) }}>
            <div style={{ ...abs(64, 470, 952, 420), background: PAPER, border: `5px solid ${INK}`, borderRadius: 26, boxSizing: "border-box", boxShadow: `10px 10px 0 ${INK}`, padding: "34px 40px" }}>
              <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 30, color: LOOK.muted }}>you, to Claude</div>
              <div style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: 66, lineHeight: 1.14, letterSpacing: -1.5, color: INK, marginTop: 18 }}>Make a website for my bakery. It should feel like a bakery.</div>
            </div>
            <div style={{ ...abs(356, 828, 660, 118), background: INK, color: PAPER, borderRadius: 20, display: "flex", alignItems: "center", padding: "0 32px", boxSizing: "border-box", fontFamily: MONO, fontWeight: 700, fontSize: 42,
              transform: `translateY(${(1 - f) * 40}px) rotate(-1.5deg)`, opacity: clamp(f * 3) }}>
              <span style={{ color: "#B79CF7" }}>purple</span><span style={{ marginLeft: "auto" }}>0 results</span>
            </div>
          </div>
        );
      })()}

      {scene === "slop" && (() => {
        const k = pop(T.but - L, 18, 170);
        return (
          <div style={{ position: "absolute", inset: 0, transform: `translateY(${(1 - k) * 120}px) scale(${1 + 0.03 * clamp((t - T.but) / 5)})`, transformOrigin: "540px 760px", opacity: clamp(k * 3) }}>
            <div style={{ ...abs(88, 396, 800), transform: `scale(${S})`, transformOrigin: "0 0" }}><SlopSite {...SHOPS[0]} /></div>
            {spot(T.inter, 88 + 150 * S, 396 + 111 * S, 505 * S, 134 * S, "Inter", 700, 460, 5)}
            {spot(T.grad, 88 - 6, 396 + 50 * S, 800 * S + 12, 446 * S, "gradient", 60, 836, -5)}
            {spot(T.cards, 88 + 12, 396 + 502 * S, 776 * S, 228 * S, "3 little cards", 470, 930, 3)}
          </div>
        );
      })()}

      {scene === "plan" && (() => {
        const chip = pop(T.frontend - L), sheet = pop(T.plan - L, 17, 170), wait = pop(T.before - L, 16, 180);
        return (
          <>
            {t < T.so + 0.9 && (() => { const f = t - T.so + L; return (
              <div style={{ ...abs(88, 396, 904, 882), transform: `translateY(${2600 * f * f - 260 * f}px) rotate(${-46 * f}deg)`, transformOrigin: "20% 90%" }}>
                <div style={{ transform: `scale(${S})`, transformOrigin: "0 0", width: 800 }}><SlopSite {...SHOPS[0]} /></div>
              </div>); })()}
            {t < T.plan - L && <div style={{ ...abs(64, 540, 952), display: "flex", justifyContent: "center" }}>
              <div style={{ background: INK, color: PAPER, fontFamily: MONO, fontWeight: 700, fontSize: 76, padding: "40px 50px", borderRadius: 26, letterSpacing: -3, opacity: clamp(chip * 3), transform: `rotate(-2deg) scale(${0.7 + 0.3 * chip})`, whiteSpace: "nowrap" }}>frontend-design</div>
            </div>}
            {t >= T.plan - L && <div style={{ ...abs(64, 400, 952, 560), background: PAPER, border: `5px solid ${INK}`, borderRadius: 26, boxSizing: "border-box", boxShadow: `10px 10px 0 ${INK}`, padding: "30px 40px", transform: `translateY(${(1 - sheet) * 100}px)`, opacity: clamp(sheet * 3) }}>
              <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 50, letterSpacing: -1.5, color: INK }}>The plan for Rosa's</div>
              <div style={{ display: "flex", gap: 22, marginTop: 24 }}>
                {swatches.map(([c, n], i) => { const s = pop(T.colors - L + i * 0.14, 11, 210); return (
                  <div key={n} style={{ flex: 1, transform: `translateY(${(1 - s) * -70}px) rotate(${(1 - s) * 14}deg)`, opacity: clamp(s * 3) }}>
                    <div style={{ height: 150, borderRadius: 18, background: c, border: `5px solid ${INK}` }} />
                    <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 32, color: INK, marginTop: 8 }}>{n}</div>
                  </div>); })}
              </div>
              <div style={{ fontFamily: "Caprasimo", fontSize: 148, lineHeight: 1, color: "#C92A1E", letterSpacing: -3, marginTop: 10, whiteSpace: "nowrap", opacity: clamp(pop(T.fonts - L) * 3), transform: `scale(${0.86 + 0.14 * pop(T.fonts - L, 10, 220)})`, transformOrigin: "0 60%" }}>Fresh bread</div>
            </div>}
            {t >= T.before - L && <div style={{ ...abs(64, 996, 600, 138), background: INK, color: PAPER, borderRadius: 22, boxSizing: "border-box", padding: "22px 32px", fontFamily: MONO, fontWeight: 700, transform: `translateY(${(1 - wait) * 50}px)`, opacity: clamp(wait * 3) }}>
              <div style={{ fontSize: 28, color: "#9A968C" }}>index.html</div>
              <div style={{ fontSize: 40, marginTop: 4 }}>waiting its turn{".".repeat(1 + (Math.floor(t * 3) % 3))}</div>
            </div>}
          </>
        );
      })()}

      {(scene === "again" || (scene === "bakery" && t < T.now + 0.18)) && <div style={{ position: "absolute", inset: 0, transform: `translateY(${(1 - pop(T.same - L, 18, 170)) * 120}px)`, opacity: clamp(pop(T.same - L) * 3) }}>{trio(0, true)}</div>}
      {(scene === "bakery" || (scene === "law" && t < T.law + 0.06)) && <AbsoluteFill style={{ clipPath: reveal(T.now - L) }}><BakerySite t={t - T.now + L} /></AbsoluteFill>}
      {(scene === "law" || (scene === "boat" && t < T.and + 0.18)) && <AbsoluteFill style={{ clipPath: reveal(T.law - 0.2) }}><LawSite t={t - T.law + 0.2} /></AbsoluteFill>}
      {scene === "boat" && <AbsoluteFill style={{ clipPath: reveal(T.and - L) }}><BoatSite t={t - T.boat + 0.35 < 0 ? 0 : t - T.boat + 0.35} zoom={pop(T.his - L, 20, 90)} /></AbsoluteFill>}

      {scene === "end" && t < T.is - 0.1 && (() => { const k = pop(T.install - L, 16, 190); return (
        <div style={{ ...abs(50, 470, 980, 290), background: INK, color: PAPER, borderRadius: 26, boxSizing: "border-box", padding: "34px 34px", fontFamily: MONO, fontWeight: 700, transform: `translateY(${(1 - k) * 80}px)`, opacity: clamp(k * 3) }}>
          <div style={{ fontSize: 28, color: "#9A968C" }}>in Claude Code, on one line</div>
          <div style={{ fontSize: 56, marginTop: 20, letterSpacing: -1 }}>{cmd1.slice(0, typed)}</div>
          <div style={{ fontSize: 38, marginTop: 14, letterSpacing: -0.6, color: LOOKS.find((l) => l.name === "charcoal")!.accent, whiteSpace: "nowrap" }}>{cmd2.slice(0, Math.max(0, typed - cmd1.length))}</div>
        </div>); })()}
      {gag && <div style={{ ...abs(64, 560, 952), textAlign: "center", fontFamily: DISPLAY, fontWeight: 800, fontSize: 72, letterSpacing: -2, color: PAPER, opacity: clamp(pop(T.purpleEnd + 0.35) * 3) }}>Tell me in the comments</div>}

      {caption}

      {t < D + CUT_AFTER && <div style={{ position: "absolute", inset: 0, transform: `scale(${ks + punch})`, transformOrigin: `${kx + KW / 2}px 1920px` }}>
        <Mascot frame={frame} fps={fps} poses={poses} looks={looks} mouthCues={voice.mouthCues} env={voice.env} place={{ left: kx, top: KTOP, width: KW }} moveLean={0}
          theme={gag ? { hood: "#5B21B6", hoodSh: "#45178F", hoodIn: "#7434D8", accent: "#E9E6DF" } : WARDROBE[LOOK.outfit]} />
      </div>}
      {["bakery", "law", "boat", "hook", "slop", "again"].includes(scene) && <div style={{ ...abs(["bakery", "boat"].includes(scene) ? 640 : 64, 1864, 380), textAlign: ["bakery", "boat"].includes(scene) ? "right" : "left", fontFamily: MONO, fontWeight: 700, fontSize: 24, color: scene === "boat" ? PAPER : capInk, opacity: 0.7 }}>made-up businesses</div>}
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0.07, mixBlendMode: "multiply", pointerEvents: "none" }}>
        <filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={Math.floor(frame / 2) % 50} stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#g)" />
      </svg>
      <Outro frame={frame} fps={fps} from={D + CUT_AFTER} look={LOOK} outro={outro} />
    </AbsoluteFill>
  );
};
const ease = (v: number) => 1 - Math.pow(1 - v, 3);
