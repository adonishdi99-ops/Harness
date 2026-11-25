/**
 * MascotTest — a ~10 s test scene for the voice + mascot pipeline (not a template yet).
 * Every timing comes from voice.json: cards, highlights, poses and gaze are keyed to the moment a
 * given word is spoken, so a different voice (or speed) still lines up. Props: { voice, audio }.
 */
import React from "react";
import { AbsoluteFill, Audio, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { VoiceData } from "../harness/voice.ts";
import { fontFamily } from "./fonts.ts";
import { Mascot, type LookKey, type PoseKey, type Placement } from "./mascot/Mascot.tsx";
import { LOOKS, WARDROBE, pickLook, type Look } from "../brand.ts";
import { Outro, outroSeconds, type OutroData } from "./parts/Outro.tsx";

/** look: a LOOKS name ("paper", "slate", …); omitted → picked from the script so each video differs.
 *  outro: the signature "Kobi here." line (assets/voice/outro.json). */
export type MascotTestProps = { voice: VoiceData; audio: string; look?: string; outro: OutroData };
/** Gap between the last word and the hard cut to the outro. */
const CUT_AFTER = 0.25;
export const totalSeconds = (p: MascotTestProps) => p.voice.duration + CUT_AFTER + outroSeconds(p.outro);

const lookFor = (p: MascotTestProps): Look => LOOKS.find((l) => l.name === p.look) ?? pickLook(p.voice.text);
const DISPLAY = fontFamily("display"), MONO = fontFamily("mono");
const PLACE: Placement = { left: -20, width: 620, top: 1920 - 356 * (620 / 320) };
const KEY_WORDS = new Set(["vibe", "coded", "one", "thing", "api", "key", "frontend", "anyone"]);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const bare = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Start time of the n-th time `word` is spoken (falls back to `fallback` if it isn't in the script). */
function at(voice: VoiceData, word: string, fallback: number, nth = 1): number {
  let seen = 0;
  for (const w of voice.words) if (bare(w.w) === word && ++seen === nth) return w.start;
  return fallback;
}
function enter(frame: number, fps: number, t0: number, t1?: number) {
  const s = spring({ frame: frame - t0 * fps, fps, config: { damping: 15, stiffness: 160 } });
  const o = t1 === undefined ? 1 : interpolate(frame, [t1 * fps, t1 * fps + 8], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return { opacity: Math.min(s * 1.4, 1) * o, transform: `translateY(${lerp(60, 0, s) - (1 - o) * 40}px) scale(${lerp(0.92, 1, s)})` };
}
type Pal = { paper: string; card: string; ink: string; muted: string; accent: string; line: string; onAccent: string };
const Card: React.FC<{ P: Pal; children: React.ReactNode; style?: React.CSSProperties }> = ({ P, children, style }) => (
  <div style={{ position: "absolute", left: 90, width: 900, background: P.card, color: P.ink, border: `5px solid ${P.ink}`, borderRadius: 30, boxShadow: `12px 12px 0 ${P.ink}`, overflow: "hidden", ...style }}>{children}</div>
);

/** Shows the sentence being spoken; words fade in as they're said; key words get an accent box. */
const Captions: React.FC<{ voice: VoiceData; t: number; P: Pal }> = ({ voice, t, P }) => {
  const sentences: { i0: number; i1: number }[] = [];
  voice.words.forEach((w, i) => {
    if (!sentences.length || /[.?!]$/.test(voice.words[i - 1]?.w ?? "")) sentences.push({ i0: i, i1: i });
    sentences[sentences.length - 1].i1 = i;
  });
  const cur = sentences.filter((s) => voice.words[s.i0].start <= t + 0.05).pop();
  if (!cur || t > voice.words[cur.i1].end + 0.35) return null;
  const words = voice.words.slice(cur.i0, cur.i1 + 1);
  return (
    <div style={{ position: "absolute", top: 250, left: 90, right: 90, textAlign: "center", fontFamily: DISPLAY, fontWeight: 800, fontSize: 76, lineHeight: 1.18, color: P.ink, letterSpacing: -1 }}>
      {words.map((w, i) => {
        const on = t >= w.start - 0.03, key = KEY_WORDS.has(bare(w.w)), active = on && key && t < w.end + 0.2;
        return (
          <span key={i} style={{ opacity: on ? 1 : 0.18, display: "inline-block", margin: "0 10px", position: "relative", transform: `translateY(${on ? 0 : 8}px)` }}>
            {key && on && <span style={{ position: "absolute", inset: "4px -10px 0 -10px", background: P.accent, borderRadius: 10, transform: `scaleX(${active ? 1 : 0})`, transformOrigin: "left", zIndex: -1 }} />}
            <span style={{ color: active ? P.onAccent : P.ink }}>{w.w}</span>
          </span>
        );
      })}
    </div>
  );
};

export const MascotTest: React.FC<MascotTestProps> = (props) => {
  const { voice, audio } = props, look = lookFor(props);
  const P: Pal = { paper: look.bg, card: look.card, ink: look.ink, muted: look.muted, accent: look.accent, line: look.line, onAccent: look.onAccent };
  const frame = useCurrentFrame(), { fps } = useVideoConfig(), t = frame / fps;
  const D = voice.duration;
  // beats, keyed to spoken words
  const tBut = at(voice, "but", D * 0.2), tOne = at(voice, "one", D * 0.4), tIs = at(voice, "is", D * 0.5);
  const tApi = at(voice, "api", D * 0.55), tFront = at(voice, "frontend", D * 0.65), tAnyone = at(voice, "anyone", D * 0.85), tCopy = at(voice, "copy", D * 0.9);
  const tNice = at(voice, "nice", D * 0.12), firstEnd = voice.words[0]?.end ?? 0.6;

  const poses: PoseKey[] = [[0, "wave"], [tNice, "neutral"], [tOne - 0.15, "pointAt", [800, 760]], [tIs - 0.1, "thinking"],
    [tApi - 0.05, "pointAt", [430, 905]], [tAnyone - 0.1, "shocked"], [D - 0.6, "neutral"]];
  const looks: LookKey[] = [[0, [700, 1500]], [0.4, [540, 820]], [tOne - 0.2, [800, 760]], [tIs, [540, 760]], [tApi, [430, 905]],
    [tFront, [820, 655]], [tFront + 0.7, [430, 905]], [tCopy + 0.2, [800, 1220]], [D - 0.6, [600, 1300]]];

  const prompt = "build me a SaaS app", typed = Math.floor(clamp((t - 0.3) / Math.max(0.4, tNice - 0.5), 0, 1) * prompt.length);
  const pop = spring({ frame: frame - tOne * fps, fps, config: { damping: 9, stiffness: 180 } });
  const hl = clamp((t - tApi) / 0.3, 0, 1), sel = clamp((t - tCopy) / 0.4, 0, 1);
  const badge = spring({ frame: frame - tFront * fps, fps, config: { damping: 12, stiffness: 170 } });
  const toast = spring({ frame: frame - (tCopy + 0.3) * fps, fps, config: { damping: 13, stiffness: 170 } });

  return (
    <AbsoluteFill style={{ background: P.paper }}>
      <Audio src={staticFile(audio)} />
      <div style={{ position: "absolute", inset: 0, backgroundImage: `radial-gradient(${P.line} 2.5px, transparent 2.5px)`, backgroundSize: "44px 44px" }} />
      <Captions voice={voice} t={t} P={P} />

      {t < tBut && (
        <Card P={P} style={{ top: 640, padding: "44px 48px", ...enter(frame, fps, 0.25, tBut - 0.3) }}>
          <div style={{ fontFamily: MONO, fontSize: 30, color: P.muted, marginBottom: 20 }}>AI coding agent</div>
          <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 52 }}><span style={{ color: P.accent }}>{">"} </span>{prompt.slice(0, typed)}<span style={{ opacity: Math.floor(frame / 8) % 2 }}>▍</span></div>
          <div style={{ fontFamily: MONO, fontSize: 40, marginTop: 26, opacity: t > Math.max(firstEnd, tNice - 0.2) ? 1 : 0 }}>✓ Done. Deployed.</div>
        </Card>
      )}
      {t >= tBut && t < tIs && (
        <Card P={P} style={{ top: 600, padding: "44px 48px", ...enter(frame, fps, tBut, tIs - 0.3) }}>
          <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 56 }}>Before you ship</div>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 26, marginTop: 34, opacity: i === 0 ? 1 : 0.35 }}>
              <div style={{ width: 52, height: 52, border: `5px solid ${P.ink}`, borderRadius: 12 }} />
              <div style={{ height: 30, width: i === 0 ? 560 : 420 - i * 60, background: i === 0 ? P.ink : P.line, borderRadius: 8 }} />
            </div>
          ))}
          <div style={{ position: "absolute", right: 46, top: 36, width: 150, height: 150, borderRadius: 75, background: P.accent, border: `5px solid ${P.ink}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: DISPLAY, fontWeight: 800, fontSize: 96, color: P.onAccent, transform: `scale(${pop}) rotate(${lerp(-30, 0, pop)}deg)` }}>1</div>
        </Card>
      )}
      {t >= tIs && (
        <>
          <Card P={P} style={{ top: 600, ...enter(frame, fps, tIs) }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "22px 32px", borderBottom: `5px solid ${P.ink}`, background: P.paper }}>
              {[0, 1, 2].map((i) => <div key={i} style={{ width: 22, height: 22, borderRadius: 11, border: `4px solid ${P.ink}` }} />)}
              <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 32, marginLeft: 14 }}>src/App.jsx</div>
              <div style={{ marginLeft: "auto", fontFamily: MONO, fontWeight: 700, fontSize: 26, background: P.ink, color: P.paper, padding: "8px 16px", borderRadius: 999, transform: `scale(${badge})`, transformOrigin: "right center" }}>runs in the browser</div>
            </div>
            <div style={{ padding: "28px 0", fontFamily: MONO, fontSize: 36, lineHeight: 1.75, color: P.ink }}>
              {[
                <><b>import</b> OpenAI <b>from</b> <span style={{ color: P.muted }}>"openai"</span>;</>,
                "",
                <><b>const</b> client = <b>new</b> OpenAI({"{"}</>,
                <>{"  "}apiKey: <span style={{ position: "relative" }}><span style={{ position: "absolute", inset: "-4px", background: P.accent, opacity: 0.35, transform: `scaleX(${sel})`, transformOrigin: "left" }} /><span style={{ position: "relative" }}>"sk-proj-8fK2…x91Q"</span></span>,</>,
                <>{"  "}dangerouslyAllowBrowser: <b>true</b>,</>,
                <>{"}"});</>,
              ].map((c, i) => (
                <div key={i} style={{ display: "flex", position: "relative", whiteSpace: "pre" }}>
                  {i === 3 && <div style={{ position: "absolute", inset: 0, background: P.accent, opacity: 0.16 * hl }} />}
                  {i === 3 && <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 10, background: P.accent, transform: `scaleY(${hl})` }} />}
                  <span style={{ width: 84, textAlign: "right", paddingRight: 26, color: P.muted, position: "relative" }}>{i + 1}</span>
                  <span style={{ position: "relative" }}>{c}</span>
                </div>
              ))}
            </div>
          </Card>
          <div style={{ position: "absolute", right: 90, top: 1180, whiteSpace: "nowrap", fontFamily: MONO, fontWeight: 700, fontSize: 34, background: P.ink, color: P.paper, padding: "20px 30px", borderRadius: 18, opacity: Math.min(toast * 1.4, 1), transform: `translateY(${lerp(40, 0, toast)}px)` }}>✓ Copied to clipboard</div>
        </>
      )}
      <Mascot frame={frame} fps={fps} poses={poses} looks={looks} mouthCues={voice.mouthCues} env={voice.env} place={PLACE} theme={WARDROBE[look.outfit]} />
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: look.dark ? 0.1 : 0.07, mixBlendMode: look.dark ? "screen" : "multiply", pointerEvents: "none" }}>
        <filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={Math.floor(frame / 2) % 50} stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#g)" />
      </svg>
      <Outro frame={frame} fps={fps} from={D + CUT_AFTER} look={look} outro={props.outro} />
    </AbsoluteFill>
  );
};
