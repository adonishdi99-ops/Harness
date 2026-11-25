/**
 * cards.tsx — the explainer card templates. Each card gets its beat's local time (t, seconds since
 * the card appeared) and duration, and animates itself from that. Layout is fixed here so worker
 * text can never break it (lengths are capped in explainer.schema.ts).
 *
 * Shared frame: card surface, thick ink border, hard offset shadow (no blur, no gradients).
 */
import React from "react";
import { Img, spring, staticFile } from "remotion";
import type { Card } from "../../explainer.schema.ts";
import { PALETTE } from "../../brand.ts";
import { fontFamily } from "../fonts.ts";

export type Pal = { bg: string; card: string; ink: string; muted: string; accent: string; line: string; onAccent: string; dark: boolean };
type Pt = [number, number];

const DISPLAY = fontFamily("display"), MONO = fontFamily("mono");
/** Card area: below the captions (y ≈ 250–470), above Kobi's head (y ≈ 1270). */
export const AREA = { left: 90, top: 560, width: 900 } as const;
const CODE_ROW = 58, CODE_HEAD = 86, CODE_PAD = 24;

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const ease = (v: number) => 1 - Math.pow(1 - clamp(v), 3);
/** When item i of n appears inside a beat of `dur` seconds. */
const itemAt = (i: number, n: number, dur: number) => 0.25 + (Math.max(0.6, dur - 1.2) * i) / Math.max(1, n);
const springAt = (t: number, at: number, fps: number, stiff = 170) => spring({ frame: Math.round((t - at) * fps), fps, config: { damping: 14, stiffness: stiff } });

/** Where Kobi points / looks while this card is up (screen px). */
export function cardAnchor(c: Card): Pt {
  switch (c.kind) {
    case "code": return [AREA.left + 560, AREA.top + CODE_HEAD + CODE_PAD + ((c.highlight ?? Math.ceil(c.lines.length / 2)) - 0.5) * CODE_ROW];
    case "terminal": return [AREA.left + 420, AREA.top + 90 + c.lines.length * 54];
    case "chat": return [AREA.left + 560, AREA.top + 300];
    case "compare": return [AREA.left + 520, AREA.top + 430];
    case "cta": return [AREA.left + 450, AREA.top + 330];
    case "checklist": case "steps": return [AREA.left + 360, AREA.top + 140 + c.items.length * 50];
    default: return [AREA.left + 450, AREA.top + 240];
  }
}

const Frame: React.FC<{ P: Pal; children: React.ReactNode; style?: React.CSSProperties; dark?: boolean }> = ({ P, children, style, dark }) => (
  <div style={{ position: "absolute", left: AREA.left, top: AREA.top, width: AREA.width, background: dark ? "#16181A" : P.card, color: dark ? PALETTE.paper : P.ink,
    border: `5px solid ${P.ink}`, borderRadius: 30, boxShadow: `12px 12px 0 ${P.ink}`, overflow: "hidden", ...style }}>{children}</div>
);
const Dots: React.FC<{ c: string }> = ({ c }) => <>{[0, 1, 2].map((i) => <div key={i} style={{ width: 22, height: 22, borderRadius: 11, border: `4px solid ${c}` }} />)}</>;
const Tag: React.FC<{ P: Pal; children: React.ReactNode; s?: number }> = ({ P, children, s = 1 }) => (
  <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 26, background: P.ink, color: P.card, padding: "8px 16px", borderRadius: 999, transform: `scale(${s})`, transformOrigin: "right center", whiteSpace: "nowrap" }}>{children}</div>
);

type Props = { card: Card; P: Pal; t: number; dur: number; fps: number };

export const CardView: React.FC<Props> = (p) => {
  const { card } = p;
  switch (card.kind) {
    case "hook": return <Hook {...p} c={card} />;
    case "code": return <Code {...p} c={card} />;
    case "terminal": return <Terminal {...p} c={card} />;
    case "chat": return <Chat {...p} c={card} />;
    case "post": return <Post {...p} c={card} />;
    case "checklist": case "steps": return <List {...p} c={card} />;
    case "compare": return <Compare {...p} c={card} />;
    case "stat": return <Stat {...p} c={card} />;
    case "screenshot": return <Shot {...p} c={card} />;
    case "cta": return <Cta {...p} c={card} />;
  }
};

type C<K extends Card["kind"]> = Props & { c: Extract<Card, { kind: K }> };

const Hook: React.FC<C<"hook">> = ({ c, P, t, fps }) => {
  const words = c.title.split(/\s+/);
  return (
    <div style={{ position: "absolute", left: AREA.left, top: AREA.top + 40, width: AREA.width }}>
      {c.kicker && <div style={{ display: "inline-block", fontFamily: MONO, fontWeight: 700, fontSize: 34, background: P.accent, color: P.onAccent, padding: "10px 22px", borderRadius: 12,
        transform: `scale(${springAt(t, 0.05, fps)})`, transformOrigin: "left center" }}>{c.kicker}</div>}
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 118, lineHeight: 1.02, letterSpacing: -3, color: P.ink, marginTop: 34 }}>
        {words.map((w, i) => {
          const s = springAt(t, 0.15 + i * 0.09, fps, 200);
          return <span key={i} style={{ display: "inline-block", marginRight: 26, opacity: clamp(s * 1.5), transform: `translateY(${(1 - s) * 40}px)` }}>{w}</span>;
        })}
      </div>
    </div>
  );
};

const Code: React.FC<C<"code">> = ({ c, P, t, dur, fps }) => {
  const hlAt = Math.min(1.1, dur * 0.35), hl = ease((t - hlAt) / 0.35);
  return (
    <Frame P={P}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, height: CODE_HEAD, padding: "0 32px", borderBottom: `5px solid ${P.ink}`, background: P.bg, boxSizing: "border-box" }}>
        <Dots c={P.ink} />
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 32, marginLeft: 14 }}>{c.file}</div>
        {c.badge && <div style={{ marginLeft: "auto" }}><Tag P={P} s={springAt(t, hlAt + 0.2, fps)}>{c.badge}</Tag></div>}
      </div>
      <div style={{ padding: `${CODE_PAD}px 0`, fontFamily: MONO, fontSize: 36, lineHeight: `${CODE_ROW}px` }}>
        {c.lines.map((l, i) => {
          const shown = clamp((t - 0.1 - i * 0.07) / 0.15), on = i + 1 === c.highlight;
          return (
            <div key={i} style={{ display: "flex", position: "relative", whiteSpace: "pre", opacity: shown }}>
              {on && <div style={{ position: "absolute", inset: 0, background: P.accent, opacity: 0.18 * hl }} />}
              {on && <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 10, background: P.accent, transform: `scaleY(${hl})` }} />}
              <span style={{ width: 84, textAlign: "right", paddingRight: 26, color: P.muted, position: "relative" }}>{i + 1}</span>
              <span style={{ position: "relative", fontWeight: on ? 700 : 400 }}>{l}</span>
            </div>
          );
        })}
      </div>
    </Frame>
  );
};

const Terminal: React.FC<C<"terminal">> = ({ c, P, t }) => {
  // commands type out; output lines appear right after their command finishes
  let clock = 0.2;
  const rows = c.lines.map((l) => {
    const cmd = l.startsWith("$ "), start = clock, len = cmd ? l.length - 2 : 0;
    clock += cmd ? 0.25 + len * 0.035 : 0.18;
    return { l, cmd, start, chars: cmd ? Math.floor(clamp((t - start) / (len * 0.035 || 1)) * len) : 0, shown: t >= start };
  });
  const green = PALETTE.terminalLight;
  return (
    <Frame P={P} dark>
      <div style={{ display: "flex", gap: 18, alignItems: "center", height: 70, padding: "0 30px", borderBottom: "3px solid #2E3134" }}>
        <Dots c="#5E5A52" /><div style={{ fontFamily: MONO, fontSize: 28, color: "#9A968C", marginLeft: 12 }}>terminal</div>
      </div>
      <div style={{ padding: "26px 34px 32px", fontFamily: MONO, fontSize: 36, lineHeight: 1.5, minHeight: 200 }}>
        {rows.filter((r) => r.shown).map((r, i) => (
          <div key={i} style={{ whiteSpace: "pre", color: r.cmd ? PALETTE.paper : "#B4BCC4" }}>
            {r.cmd ? <><span style={{ color: green }}>$ </span>{r.l.slice(2, 2 + r.chars)}</> : r.l}
          </div>
        ))}
        <span style={{ color: green, opacity: Math.floor(t * 3) % 2 ? 1 : 0 }}>▍</span>
      </div>
    </Frame>
  );
};

const Chat: React.FC<C<"chat">> = ({ c, P, t, dur, fps }) => {
  const n = c.messages.length;
  return (
    <Frame P={P}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, height: 84, padding: "0 32px", borderBottom: `5px solid ${P.ink}`, background: P.bg }}>
        <div style={{ width: 40, height: 40, borderRadius: 12, background: P.accent, border: `4px solid ${P.ink}` }} />
        <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 38 }}>{c.app}</div>
      </div>
      <div style={{ padding: "28px 30px 34px", display: "flex", flexDirection: "column", gap: 22, minHeight: 260 }}>
        {c.messages.map((m, i) => {
          const at = itemAt(i, n, dur), you = m.from === "you";
          const thinking = !you && t >= at && t < at + 0.6;
          const s = springAt(t, you ? at : at + 0.6, fps);
          if (t < at) return null;
          return (
            <div key={i} style={{ alignSelf: you ? "flex-end" : "flex-start", maxWidth: 680, fontFamily: DISPLAY, fontWeight: 600, fontSize: 36, lineHeight: 1.3,
              background: you ? P.ink : P.bg, color: you ? P.card : P.ink, border: `4px solid ${P.ink}`, borderRadius: 26, padding: "18px 26px",
              transform: thinking ? "none" : `scale(${0.9 + 0.1 * s})`, transformOrigin: you ? "right bottom" : "left bottom", opacity: thinking ? 1 : clamp(s * 1.5) }}>
              {thinking ? <span style={{ fontFamily: MONO, color: P.muted }}>thinking{".".repeat(1 + (Math.floor(t * 6) % 3))}</span> : m.text}
            </div>
          );
        })}
      </div>
    </Frame>
  );
};

const Post: React.FC<C<"post">> = ({ c, P }) => (
  <Frame P={P} style={{ padding: "36px 40px" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
      <div style={{ width: 76, height: 76, borderRadius: 38, background: P.line, border: `4px solid ${P.ink}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: DISPLAY, fontWeight: 800, fontSize: 36 }}>
        {c.author === "you" ? "Y" : c.author.slice(2, 3).toUpperCase()}
      </div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 38 }}>{c.author}</div>
      {/* always marked: this is an illustration, not a real post */}
      <div style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 26, color: P.muted, border: `3px solid ${P.muted}`, borderRadius: 10, padding: "4px 12px" }}>example</div>
    </div>
    <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 44, lineHeight: 1.3, marginTop: 26 }}>{c.text}</div>
  </Frame>
);

const List: React.FC<C<"checklist" | "steps">> = ({ c, P, t, dur, fps }) => (
  <Frame P={P} style={{ padding: "38px 44px 44px" }}>
    <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 54, letterSpacing: -1 }}>{c.title}</div>
    {c.items.map((it, i) => {
      const at = itemAt(i, c.items.length, dur), s = springAt(t, at, fps), tick = springAt(t, at + 0.35, fps, 220);
      return (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 26, marginTop: 30, opacity: t < at ? 0.25 : 1 }}>
          {c.kind === "steps" ? (
            <div style={{ width: 62, height: 62, borderRadius: 31, background: t >= at ? P.accent : "transparent", border: `5px solid ${P.ink}`, display: "flex", alignItems: "center", justifyContent: "center",
              fontFamily: DISPLAY, fontWeight: 800, fontSize: 34, color: t >= at ? P.onAccent : P.ink, transform: `scale(${t >= at ? 0.8 + 0.2 * s : 1})` }}>{i + 1}</div>
          ) : (
            <div style={{ width: 58, height: 58, borderRadius: 14, border: `5px solid ${P.ink}`, background: t >= at + 0.35 ? P.accent : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="38" height="38" viewBox="0 0 38 38" style={{ transform: `scale(${t >= at + 0.35 ? tick : 0})` }}><path d="M7 20 L16 28 L31 10" fill="none" stroke={P.onAccent} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
          )}
          <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 44, transform: `translateX(${t >= at ? (1 - s) * 30 : 0}px)` }}>{it}</div>
        </div>
      );
    })}
  </Frame>
);

const Compare: React.FC<C<"compare">> = ({ c, P, t, dur, fps }) => {
  const goodAt = Math.max(0.8, dur * 0.45), sb = springAt(t, 0.1, fps), sg = springAt(t, goodAt, fps);
  const Row: React.FC<{ good: boolean; s: number; label: string; text: string }> = ({ good, s, label, text }) => (
    <div style={{ background: good ? P.card : P.bg, border: `5px solid ${P.ink}`, borderRadius: 26, boxShadow: `10px 10px 0 ${P.ink}`, padding: "28px 34px",
      opacity: clamp(s * 1.5), transform: `translateY(${(1 - s) * 40}px)` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <div style={{ width: 54, height: 54, borderRadius: 27, background: good ? P.accent : P.ink, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <svg width="30" height="30" viewBox="0 0 30 30">{good
            ? <path d="M5 16 L12 23 L25 8" fill="none" stroke={P.onAccent} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            : <path d="M8 8 L22 22 M22 8 L8 22" stroke={P.card} strokeWidth="5" strokeLinecap="round" />}</svg>
        </div>
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 32, color: good ? P.ink : P.muted, textTransform: "uppercase", letterSpacing: 2 }}>{label}</div>
      </div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 46, lineHeight: 1.2, marginTop: 16, color: good ? P.ink : P.muted, textDecoration: good ? "none" : "line-through", textDecorationThickness: 4 }}>{text}</div>
    </div>
  );
  return (
    <div style={{ position: "absolute", left: AREA.left, top: AREA.top, width: AREA.width, display: "flex", flexDirection: "column", gap: 34 }}>
      <Row good={false} s={sb} label={c.badLabel} text={c.bad} />
      {t >= goodAt && <Row good s={sg} label={c.goodLabel} text={c.good} />}
    </div>
  );
};

const Stat: React.FC<C<"stat">> = ({ c, P, t, fps }) => {
  const s = springAt(t, 0.1, fps, 140);
  return (
    <Frame P={P} style={{ padding: "50px 48px", textAlign: "center" }}>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 200, lineHeight: 1, color: P.accent, letterSpacing: -6, transform: `scale(${0.7 + 0.3 * s})` }}>{c.value}</div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 50, marginTop: 20 }}>{c.label}</div>
      <div style={{ fontFamily: MONO, fontSize: 26, color: P.muted, marginTop: 18 }}>source: {c.source}</div>
    </Frame>
  );
};

const Shot: React.FC<C<"screenshot">> = ({ c, P, t, fps }) => {
  const s = springAt(t, 0.05, fps);
  return (
    <Frame P={P} style={{ padding: 18, transform: `rotate(${(1 - s) * -2}deg) scale(${0.94 + 0.06 * s})` }}>
      <Img src={staticFile(c.asset)} style={{ display: "block", width: "100%", maxHeight: 560, objectFit: "contain", borderRadius: 16 }} />
      {c.caption && <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 30, padding: "16px 10px 6px" }}>{c.caption}</div>}
    </Frame>
  );
};

/** Simple line icons in house style (not any platform's own icons). */
const CTA_ICON: Record<"comment" | "save" | "share", string> = {
  comment: "M14 16 h52 a8 8 0 0 1 8 8 v28 a8 8 0 0 1 -8 8 h-30 l-14 12 v-12 h-8 a8 8 0 0 1 -8 -8 v-28 a8 8 0 0 1 8 -8 z",
  save: "M22 12 h36 a6 6 0 0 1 6 6 v54 l-24 -16 l-24 16 v-54 a6 6 0 0 1 6 -6 z",
  share: "M12 40 L70 14 L52 70 L40 46 Z M40 46 L70 14",
};
const CTA_LABEL = { comment: "Tell me in the comments", save: "Save this", share: "Send this to a friend" } as const;

const Cta: React.FC<C<"cta">> = ({ c, P, t, fps }) => {
  const s = springAt(t, 0.1, fps, 160), bounce = Math.max(0, Math.sin((t - 0.6) * 7)) * Math.exp(-Math.max(0, t - 0.6) * 1.6) * 14;
  return (
    <Frame P={P} style={{ padding: "48px 46px 52px", textAlign: "center" }}>
      <div style={{ width: 150, height: 150, borderRadius: 75, background: P.accent, border: `6px solid ${P.ink}`, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "center",
        transform: `translateY(${-bounce}px) scale(${0.6 + 0.4 * s})` }}>
        <svg width="84" height="84" viewBox="0 0 84 84"><path d={CTA_ICON[c.action]} fill="none" stroke={P.onAccent} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" /></svg>
      </div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 76, lineHeight: 1.05, letterSpacing: -2, marginTop: 34, opacity: clamp(s * 1.5) }}>{c.text}</div>
      <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 36, color: P.muted, marginTop: 24, textTransform: "uppercase", letterSpacing: 2, opacity: clamp((t - 0.5) / 0.3) }}>{CTA_LABEL[c.action]}</div>
    </Frame>
  );
};
