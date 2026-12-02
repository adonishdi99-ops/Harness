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
import { Ban, Bell, Bot, Brain, Bug, Check, Clock, Cloud, Database, DollarSign, Download, Eye, EyeOff, File, FileCode, Flame, Folder,
  Gauge, GitBranch, GitCommitHorizontal, Globe, Key, Laptop, Link, Lock, LockOpen, Mail, MessageSquare, Package, RefreshCw, Search, Server, Code as CodeIcon,
  Shield, ShieldCheck, Smartphone, Sparkles, Terminal as TerminalIcon, Trash2, TriangleAlert, Upload, User, Users, Wrench, X, Zap, type LucideIcon } from "lucide-react";
import type { ICONS } from "../../explainer.schema.ts";

export type Pal = { bg: string; card: string; ink: string; muted: string; accent: string; line: string; onAccent: string; dark: boolean };
type Pt = [number, number];

const DISPLAY = fontFamily("display"), MONO = fontFamily("mono");
/** Card area: below the captions (y ≈ 250–470), above Kobi's head (y ≈ 1270). */
export const AREA = { left: 90, top: 560, width: 900 } as const;
const CODE_ROW = 58, CODE_HEAD = 86, CODE_PAD = 24;

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const ease = (v: number) => 1 - Math.pow(1 - clamp(v), 3);
/** When item i of n appears inside a beat of `dur` seconds. */
export const itemAt = (i: number, n: number, dur: number) => 0.25 + (Math.max(0.6, dur - 1.2) * i) / Math.max(1, n);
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
    case "verdict": return [AREA.left + 360, AREA.top + 140 + c.items.length * 50];
    case "concept": return [AREA.left + 450, AREA.top + 170];
    case "flow": return [AREA.left + 450, AREA.top + (c.title ? 230 : 130)];
    case "pick": return [AREA.left + 380, AREA.top + 250];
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

/** cues: local times (s) when each item should land, synced to the words Kobi says (see Explainer.revealCues);
 *  hlAt: when the important line lights up. Both optional: cards fall back to even timing. */
type Props = { card: Card; P: Pal; t: number; dur: number; fps: number; cues?: (number | undefined)[]; hlAt?: number;
  /** pick cards: their place in the list ("2 of 4"), counted by the template from the beats; countdown: 5 → 1. */
  pick?: { n: number; of: number; countdown?: boolean } };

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
    case "flow": return <Flow {...p} c={card} />;
    case "concept": return <Concept {...p} c={card} />;
    case "verdict": return <Verdict {...p} c={card} />;
    case "pick": return <Pick {...p} c={card} />;
  }
};

/** Draft icon names → line icons (Lucide, ISC licence). A fixed set: workers can't ask for logos. */
const ICON: Record<(typeof ICONS)[number], LucideIcon> = {
  lock: Lock, unlock: LockOpen, key: Key, warning: TriangleAlert, check: Check, cross: X, file: File, "code-file": FileCode, folder: Folder,
  server: Server, cloud: Cloud, bug: Bug, shield: Shield, "shield-ok": ShieldCheck, user: User, users: Users, database: Database, terminal: TerminalIcon,
  branch: GitBranch, commit: GitCommitHorizontal, bot: Bot, eye: Eye, hidden: EyeOff, clock: Clock, money: DollarSign, bolt: Zap, globe: Globe,
  phone: Smartphone, laptop: Laptop, code: CodeIcon, package: Package, mail: Mail, search: Search, bell: Bell, refresh: RefreshCw, trash: Trash2,
  upload: Upload, download: Download, sparkles: Sparkles, brain: Brain, chat: MessageSquare, wrench: Wrench, gauge: Gauge, fire: Flame, blocked: Ban, link: Link,
};

type C<K extends Card["kind"]> = Props & { c: Extract<Card, { kind: K }> };

/**
 * The hook as an OBJECT, not a second headline (Phase 1, 2 Dec: the old 118 px title repeated the caption for
 * 8 s). A card with the title at card size, the kicker slapped on as a tilted stamp: a thing to look at while
 * the caption carries the words.
 */
const Hook: React.FC<C<"hook">> = ({ c, P, t, fps }) => {
  const words = c.title.split(/\s+/), stamp = springAt(t, 0.55, fps, 260);
  return (
    <Frame P={P} style={{ top: AREA.top + 60, padding: "46px 48px 52px", boxSizing: "border-box", overflow: "visible" }}>
      <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 26, letterSpacing: 3, color: P.muted, textTransform: "uppercase" }}>kobi explains</div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 76, lineHeight: 1.04, letterSpacing: -2, color: P.ink, marginTop: 18 }}>
        {words.map((w, i) => {
          const s2 = springAt(t, 0.1 + i * 0.07, fps, 200);
          return <span key={i} style={{ display: "inline-block", marginRight: 18, opacity: clamp(s2 * 1.5), transform: `translateY(${(1 - s2) * 30}px)` }}>{w}</span>;
        })}
      </div>
      {c.kicker && <div style={{ position: "absolute", right: 34, bottom: -26, fontFamily: MONO, fontWeight: 700, fontSize: 32, letterSpacing: 1, textTransform: "uppercase",
        background: P.accent, color: P.onAccent, padding: "10px 20px", border: `4px solid ${P.ink}`, borderRadius: 10,
        opacity: clamp(stamp * 2), transform: `rotate(${-6 + (1 - stamp) * -8}deg) scale(${1.6 - 0.6 * stamp})`, transformOrigin: "center" }}>{c.kicker}</div>}
    </Frame>
  );
};

const Code: React.FC<C<"code">> = ({ c, P, t, dur, fps, hlAt: cueHl }) => {
  const hlAt = cueHl ?? Math.min(1.1, dur * 0.35), hl = ease((t - hlAt) / 0.35), sweep = ease((t - hlAt) / 0.5);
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
              {on && sweep > 0 && sweep < 1 && <div style={{ position: "absolute", top: 0, bottom: 0, left: `${sweep * 100 - 18}%`, width: "18%", background: P.accent, opacity: 0.35 }} />}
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

const List: React.FC<C<"checklist" | "steps">> = ({ c, P, t, dur, fps, cues }) => (
  <Frame P={P} style={{ padding: "38px 44px 44px" }}>
    <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 54, letterSpacing: -1 }}>{c.title}</div>
    {c.items.map((it, i) => {
      const at = cues?.[i] ?? itemAt(i, c.items.length, dur), s = springAt(t, at, fps), tick = springAt(t, at + 0.35, fps, 220);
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

const Compare: React.FC<C<"compare">> = ({ c, P, t, dur, fps, cues }) => {
  const goodAt = cues?.[1] ?? Math.max(0.8, dur * 0.45), sb = springAt(t, 0.1, fps), sg = springAt(t, goodAt, fps);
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
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 200, lineHeight: 1, color: P.accent, letterSpacing: -6, transform: `scale(${0.7 + 0.3 * s})` }}>{countUp(c.value, t)}</div>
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
const CTA_ICON: Record<"comment" | "save" | "share" | "follow", string> = {
  comment: "M14 16 h52 a8 8 0 0 1 8 8 v28 a8 8 0 0 1 -8 8 h-30 l-14 12 v-12 h-8 a8 8 0 0 1 -8 -8 v-28 a8 8 0 0 1 8 -8 z",
  save: "M22 12 h36 a6 6 0 0 1 6 6 v54 l-24 -16 l-24 16 v-54 a6 6 0 0 1 6 -6 z",
  share: "M12 40 L70 14 L52 70 L40 46 Z M40 46 L70 14",
  // a person with a plus: follow (for Part 2)
  follow: "M32 38 a12 12 0 1 0 0.1 0 Z M10 72 c0 -14 10 -22 22 -22 s22 8 22 22 M62 30 v20 M52 40 h20",
};
const CTA_LABEL = { comment: "Tell me in the comments", save: "Save this", share: "Send this to a friend", follow: "Follow for the next part" } as const;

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

/** "4,000" counts up from 0 over ~1 s, keeping its prefix/suffix and separators; non-numbers show as-is. */
function countUp(value: string, t: number): string {
  const m = /^(\D*)([\d,.]+)(\D*)$/.exec(value);
  if (!m) return value;
  const n = Number(m[2].replace(/,/g, "")), dec = (m[2].split(".")[1] ?? "").length;
  if (!Number.isFinite(n)) return value;
  const k = ease((t - 0.15) / 1.0), cur = n * k;
  const txt = cur.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: m[2].includes(",") });
  return `${m[1]}${txt}${m[3]}`;
}

/** Chain of icons joined by arrows; nodes and arrows draw in order; the "bad" node shakes and gets a ✗. */
const Flow: React.FC<C<"flow">> = ({ c, P, t, dur, fps, cues }) => {
  const n = c.nodes.length, gap = n === 4 ? 20 : 30, size = n === 4 ? 156 : n === 3 ? 200 : 230, arrow = n === 4 ? 40 : 70;
  const total = n * size + (n - 1) * (arrow + 2 * gap), x0 = (AREA.width - total) / 2;
  const even = (i: number) => 0.2 + (Math.max(0.8, dur * 0.7) * i) / n;
  const at = (i: number): number => Math.max(i ? at(i - 1) + 0.25 : 0, cues?.[i] ?? even(i));
  return (
    <div style={{ position: "absolute", left: AREA.left, top: AREA.top + 20, width: AREA.width, color: P.ink }}>
      {c.title && <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 54, letterSpacing: -1, textAlign: "center", marginBottom: 46, opacity: clamp(springAt(t, 0, fps) * 1.4) }}>{c.title}</div>}
      <div style={{ position: "relative", height: size + 90 }}>
        {c.nodes.map((nd, i) => {
          const s = springAt(t, at(i), fps, 190), Ico = ICON[nd.icon], bad = c.bad === i + 1, x = x0 + i * (size + arrow + 2 * gap);
          const shake = bad && t > at(i) + 0.5 ? Math.sin((t - at(i)) * 40) * 6 * clamp(1 - (t - at(i) - 0.5) / 0.6) : 0;
          return (
            <React.Fragment key={i}>
              <div style={{ position: "absolute", left: x, top: 0, width: size, textAlign: "center", opacity: t < at(i) ? 0 : clamp(s * 1.5), transform: `translate(${shake}px, ${(1 - s) * 30}px) scale(${0.85 + 0.15 * s})` }}>
                <div style={{ width: size, height: size, borderRadius: 34, background: bad ? P.ink : P.card, border: `5px solid ${P.ink}`, boxShadow: `9px 9px 0 ${P.ink}`,
                  display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
                  <Ico size={size * 0.48} strokeWidth={2.2} color={bad ? P.card : i === n - 1 && !c.bad ? P.accent : P.ink} />
                  {bad && t > at(i) + 0.35 && <div style={{ position: "absolute", right: -18, top: -18, width: 62, height: 62, borderRadius: 31, background: P.card, border: `5px solid ${P.ink}`,
                    display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${springAt(t, at(i) + 0.35, fps, 260)})` }}><X size={34} strokeWidth={3.5} color={P.ink} /></div>}
                </div>
                <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: n === 4 ? 26 : 30, marginTop: 20, letterSpacing: 1 }}>{nd.label}</div>
              </div>
              {i < n - 1 && (() => {
                const k = ease((t - at(i) - 0.15) / Math.max(0.2, at(i + 1) - at(i) - 0.15));
                return (
                  <svg style={{ position: "absolute", left: x + size + gap, top: size / 2 - 20, overflow: "visible" }} width={arrow} height={40}>
                    <path d={`M0 20 L${arrow * k} 20`} stroke={P.ink} strokeWidth={7} strokeLinecap="round" />
                    {k > 0.9 && <path d={`M${arrow - 16} 6 L${arrow} 20 L${arrow - 16} 34`} fill="none" stroke={P.ink} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />}
                  </svg>
                );
              })()}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

/** One idea as a picture: a huge icon in a badge, the word slams in under it. */
const Concept: React.FC<C<"concept">> = ({ c, P, t, fps }) => {
  // lands like a stamp: comes down big and fast, presses in (shadow grows as it "hits"), no bounce on the word
  const s = springAt(t, 0.05, fps, 320), w = springAt(t, 0.35, fps, 230), Ico = ICON[c.icon];
  const fill = c.tone === "good" ? P.accent : c.tone === "bad" ? P.ink : P.card, stroke = c.tone === "neutral" ? P.ink : c.tone === "good" ? P.onAccent : P.card;
  return (
    <div style={{ position: "absolute", left: AREA.left, top: AREA.top, width: AREA.width, display: "flex", flexDirection: "column", alignItems: "center", color: P.ink }}>
      <div style={{ position: "relative", width: 330, height: 330, borderRadius: 80, background: fill, border: `6px solid ${P.ink}`,
        display: "flex", alignItems: "center", justifyContent: "center", opacity: t < 0.05 ? 0 : 1,
        transform: `rotate(${(1 - s) * -6}deg) scale(${1.7 - 0.7 * s})`, boxShadow: `${14 * s}px ${14 * s}px 0 ${P.ink}` }}>
        <Ico size={180} strokeWidth={2} color={stroke} />
      </div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 118, letterSpacing: -3, lineHeight: 1, marginTop: 50, textTransform: "uppercase",
        opacity: t < 0.35 ? 0 : 1, transform: `scale(${1.4 - 0.4 * w})` }}>{c.word}</div>
      {c.sub && <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 44, color: P.muted, marginTop: 18, textAlign: "center", opacity: clamp(springAt(t, 0.7, fps) * 1.4) }}>{c.sub}</div>}
    </div>
  );
};

/** Items pop in one by one and get stamped ✓ (accent) or ✗ (ink, struck through). */
const Verdict: React.FC<C<"verdict">> = ({ c, P, t, dur, fps, cues }) => (
  <Frame P={P} style={{ padding: "38px 44px 44px" }}>
    <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 54, letterSpacing: -1 }}>{c.title}</div>
    {c.items.map((it, i) => {
      const at = cues?.[i] ?? itemAt(i, c.items.length, dur), s = springAt(t, at, fps), stamp = springAt(t, at + 0.3, fps, 260), done = t >= at + 0.3;
      return (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 26, marginTop: 30, opacity: t < at ? 0 : 1, transform: `translateX(${(1 - s) * 40}px)` }}>
          <div style={{ position: "relative", width: 64, height: 64, borderRadius: 32, flexShrink: 0, background: done ? (it.ok ? P.accent : P.ink) : "transparent", border: `5px solid ${P.ink}`,
            display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${done ? 0.6 + 0.4 * stamp : 1})` }}>
            {done && (it.ok ? <Check size={38} strokeWidth={4} color={P.onAccent} /> : <X size={38} strokeWidth={4} color={P.card} />)}
          </div>
          <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 46, color: done && !it.ok ? P.muted : P.ink,
            textDecoration: done && !it.ok ? "line-through" : "none", textDecorationThickness: 4 }}>{it.text}</div>
        </div>
      );
    })}
  </Frame>
);


/** One item of a "save this" list. The number stamps in first (accent), the name rises, then what it does;
 *  the tag pops last. The icon breathes while the card holds (idle things breathe). Name size steps by length
 *  so a 24-character name still fits on one line, without measuring text. */
const Pick: React.FC<C<"pick">> = ({ c, P, t, fps, pick }) => {
  const num = springAt(t, 0.05, fps, 300), name = springAt(t, 0.22, fps, 200), does = springAt(t, 0.5, fps), tag = springAt(t, 0.85, fps, 260);
  const Ico = ICON[c.icon], size = c.name.length <= 12 ? 104 : c.name.length <= 18 ? 80 : 64, breathe = 1 + 0.025 * Math.sin(t * 2.4);
  return (
    <Frame P={P} style={{ padding: "40px 44px 46px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
        <div style={{ width: 120, height: 120, borderRadius: 60, background: P.accent, border: `5px solid ${P.ink}`, display: "flex", alignItems: "center", justifyContent: "center",
          fontFamily: DISPLAY, fontWeight: 800, fontSize: 76, color: P.onAccent, opacity: t < 0.05 ? 0 : 1, transform: `scale(${1.6 - 0.6 * num}) rotate(${(1 - num) * -10}deg)` }}>
          {pick?.n ?? "•"}
        </div>
        {pick && <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 30, color: pick.countdown && pick.n === 1 ? P.accent : P.muted, letterSpacing: 2, opacity: clamp(num * 1.4) }}>
          {pick.countdown ? (pick.n === 1 ? "LAST ONE" : "COUNTDOWN") : `OF ${pick.of}`}</div>}
        <div style={{ marginLeft: "auto", width: 132, height: 132, borderRadius: 34, border: `5px solid ${P.ink}`, background: P.bg, display: "flex", alignItems: "center", justifyContent: "center",
          transform: `scale(${clamp(springAt(t, 0.3, fps, 220)) * breathe})` }}>
          <Ico size={76} strokeWidth={2.2} color={P.ink} />
        </div>
      </div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: size, letterSpacing: -2, lineHeight: 1.05, marginTop: 36, whiteSpace: "nowrap",
        opacity: clamp(name * 1.5), transform: `translateY(${(1 - name) * 36}px)` }}>{c.name}</div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 46, lineHeight: 1.2, color: P.muted, marginTop: 18,
        opacity: clamp(does * 1.4), transform: `translateY(${(1 - does) * 20}px)` }}>{c.does}</div>
      {c.tag && <div style={{ display: "flex", marginTop: 30 }}><div style={{ transform: `scale(${t < 0.85 ? 0 : tag})`, transformOrigin: "left center" }}>
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 28, background: P.ink, color: P.card, padding: "8px 18px", borderRadius: 999, textTransform: "uppercase", letterSpacing: 1 }}>{c.tag}</div>
      </div></div>}
    </Frame>
  );
};
