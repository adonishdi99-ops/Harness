/**
 * cards.tsx — the explainer card templates. Each card gets its beat's local time (t, seconds since
 * the card appeared) and duration, and animates itself from that. Layout is fixed here so worker
 * text can never break it (lengths are capped in explainer.schema.ts).
 *
 * Shared frame: card surface, thick ink border, hard offset shadow (no blur, no gradients).
 */
import React from "react";
import { Img, spring, staticFile } from "remotion";
import type { Card, Then } from "../../explainer.schema.ts";
import { PALETTE } from "../../brand.ts";
import { fontFamily } from "../fonts.ts";
import { Ban, Bell, Bot, Brain, Bug, Check, Clock, Cloud, Database, DollarSign, Download, Eye, EyeOff, File, FileCode, Flame, Folder,
  Gauge, GitBranch, GitCommitHorizontal, Globe, Key, Laptop, Link, Lock, LockOpen, Mail, MessageSquare, Package, RefreshCw, Search, Server, Code as CodeIcon,
  ArrowLeft, ArrowRight, ChevronLeft, GitMerge, GitPullRequest, Plus,
  Shield, ShieldCheck, Smartphone, Sparkles, Terminal as TerminalIcon, Trash2, TriangleAlert, Upload, User, Users, Wrench, X, Zap, type LucideIcon } from "lucide-react";
import type { ICONS } from "../../explainer.schema.ts";
import { itemAt, prMergeAt, settingsFlipAt, urlDoneAt } from "./timing.ts";
export { itemAt, prMergeAt, settingsFlipAt, urlDoneAt };
const urlDone = urlDoneAt;

export type Pal = { bg: string; card: string; ink: string; muted: string; accent: string; line: string; onAccent: string; dark: boolean };
type Pt = [number, number];

const DISPLAY = fontFamily("display"), MONO = fontFamily("mono");
/** Card area: below the captions (y ≈ 250–470), above Kobi's head (y ≈ 1270). */
export const AREA = { left: 90, top: 560, width: 900 } as const;
const CODE_ROW = 58, CODE_HEAD = 86, CODE_PAD = 24;
const BROWSER_HEAD = 72 + 88, SETTINGS_ROW = 132;

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const ease = (v: number) => 1 - Math.pow(1 - clamp(v), 3);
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
    case "browser": return [AREA.left + 460, AREA.top + BROWSER_HEAD + 64 + ((c.highlight ?? 1) - 1) * 62];
    case "pr": return [AREA.left + 470, AREA.top + 330 + Math.min(c.diff.length, 3) * 26];
    case "settings": return [AREA.left + 720, AREA.top + 84 + ((c.flip ?? 1) - 0.5) * SETTINGS_ROW];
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
  pick?: { n: number; of: number; countdown?: boolean };
  /** Phase 2 highlighter: the beat's caption keys with the local time Kobi says each one. The first card word
   *  matching a key gets a hand-drawn accent underline at that moment. */
  marks?: { w: string; at: number }[] };

/** Highlighter state for one card render: which keys are already underlined (each key marks one word, once). */
const MarkCtx = React.createContext<{ marks: Map<string, number>; used: Set<string>; t: number; P: Pal } | null>(null);
const bareWord = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Card text that can carry the highlighter: plain text, except the first word matching a key, which gets an
 *  accent underline drawn left to right when Kobi says it (no glow, a solid hand-drawn stroke). */
const Marked: React.FC<{ text: string }> = ({ text }) => {
  const m = React.useContext(MarkCtx);
  if (!m || !m.marks.size) return <>{text}</>;
  const parts = text.split(/(\s+)/);
  let hit = -1, at = 0;
  for (let i = 0; i < parts.length && hit < 0; i++) {
    const b = bareWord(parts[i]);
    if (b && m.marks.has(b) && !m.used.has(b)) { hit = i; at = m.marks.get(b)!; m.used.add(b); }
  }
  if (hit < 0) return <>{text}</>;
  const k = ease((m.t - at) / 0.3);
  return (
    <>
      {parts.slice(0, hit).join("")}
      <span style={{ position: "relative", display: "inline-block" }}>
        {parts[hit]}
        {/* Fix (9 Dec, Adonis: "it underlines the first two letters, then the last letter… looks like slop"): the line
            used to grow with a stroke dash (pathLength=1). On a stretched, non-scaling stroke Chrome measures that dash
            wrongly, so long words got broken pieces of line. Now the whole line is always drawn and a clip uncovers it
            left to right: one unbroken stroke at every frame. */}
        {m.t >= at && <svg viewBox="0 0 100 12" preserveAspectRatio="none" style={{ position: "absolute", left: "-4%", bottom: "-0.12em", width: "108%", height: "0.26em",
          overflow: "visible", clipPath: `inset(-60% ${((1 - k) * 100).toFixed(2)}% -60% -10%)` }}>
          <path d="M2 7 C 25 3, 50 10, 75 5 S 96 6, 98 6" fill="none" stroke={m.P.accent} strokeWidth={9} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>}
      </span>
      {parts.slice(hit + 1).join("")}
    </>
  );
};

export const CardView: React.FC<Props> = (p) => (
  <MarkCtx.Provider value={{ marks: new Map((p.marks ?? []).map((m) => [bareWord(m.w), m.at])), used: new Set(), t: p.t, P: p.P }}>
    <CardBody {...p} />
  </MarkCtx.Provider>
);

const CardBody: React.FC<Props> = (p) => {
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
    case "browser": return <Browser {...p} c={card} />;
    case "pr": return <Pr {...p} c={card} />;
    case "settings": return <Settings {...p} c={card} />;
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
  // a line starting with two spaces right after a command continues it (3 Dec): typed on, in the command colour
  let clock = 0.2, inCmd = false;
  const rows = c.lines.map((l) => {
    const cmd = l.startsWith("$ "), cont = !cmd && inCmd && /^ {2}\S/.test(l), typed = cmd || cont;
    inCmd = typed;
    const start = clock, len = cmd ? l.length - 2 : cont ? l.length : 0;
    clock += typed ? (cont ? 0.05 : 0.25) + len * 0.035 : 0.18;
    return { l, cmd, cont, start, chars: typed ? Math.floor(clamp((t - start) / (len * 0.035 || 1)) * len) : 0, shown: t >= start };
  });
  const green = PALETTE.terminalLight;
  return (
    <Frame P={P} dark>
      <div style={{ display: "flex", gap: 18, alignItems: "center", height: 70, padding: "0 30px", borderBottom: "3px solid #2E3134" }}>
        <Dots c="#5E5A52" /><div style={{ fontFamily: MONO, fontSize: 28, color: "#9A968C", marginLeft: 12 }}>terminal</div>
      </div>
      <div style={{ padding: "26px 34px 32px", fontFamily: MONO, fontSize: 36, lineHeight: 1.5, minHeight: 200 }}>
        {rows.filter((r) => r.shown).map((r, i) => (
          <div key={i} style={{ whiteSpace: "pre", color: r.cmd || r.cont ? PALETTE.paper : "#B4BCC4" }}>
            {r.cmd ? <><span style={{ color: green }}>$ </span>{r.l.slice(2, 2 + r.chars)}</> : r.cont ? r.l.slice(0, r.chars) : r.l}
          </div>
        ))}
        <span style={{ color: green, opacity: Math.floor(t * 3) % 2 ? 1 : 0 }}>▍</span>
      </div>
    </Frame>
  );
};

const Chat: React.FC<C<"chat">> = ({ c, P, t, dur, fps, cues }) => {
  const n = c.messages.length;
  return (
    <Frame P={P}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, height: 84, padding: "0 32px", borderBottom: `5px solid ${P.ink}`, background: P.bg }}>
        <div style={{ width: 40, height: 40, borderRadius: 12, background: P.accent, border: `4px solid ${P.ink}` }} />
        <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 38 }}>{c.app}</div>
      </div>
      <div style={{ padding: "28px 30px 34px", display: "flex", flexDirection: "column", gap: 22, minHeight: 260 }}>
        {c.messages.map((m, i) => {
          const at = cues?.[i] ?? itemAt(i, n, dur), you = m.from === "you";
          const thinking = !you && t >= at && t < at + 0.6;
          const s = springAt(t, you ? at : at + 0.6, fps);
          if (t < at) return null;
          return (
            <div key={i} style={{ alignSelf: you ? "flex-end" : "flex-start", maxWidth: 680, fontFamily: DISPLAY, fontWeight: 600, fontSize: 36, lineHeight: 1.3,
              background: you ? P.ink : P.bg, color: you ? P.card : P.ink, border: `4px solid ${P.ink}`, borderRadius: 26, padding: "18px 26px",
              transform: thinking ? "none" : `scale(${0.9 + 0.1 * s})`, transformOrigin: you ? "right bottom" : "left bottom", opacity: thinking ? 1 : clamp(s * 1.5) }}>
              {thinking ? <span style={{ fontFamily: MONO, color: P.muted }}>thinking{".".repeat(1 + (Math.floor(t * 6) % 3))}</span> : <Marked text={m.text} />}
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
    <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 44, lineHeight: 1.3, marginTop: 26 }}><Marked text={c.text} /></div>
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
          <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 44, transform: `translateX(${t >= at ? (1 - s) * 30 : 0}px)` }}><Marked text={it} /></div>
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
      <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 46, lineHeight: 1.2, marginTop: 16, color: good ? P.ink : P.muted, textDecoration: good ? "none" : "line-through", textDecorationThickness: 4 }}><Marked text={text} /></div>
    </div>
  );
  return (
    <div style={{ position: "absolute", left: AREA.left, top: AREA.top, width: AREA.width, display: "flex", flexDirection: "column", gap: 34 }}>
      <Row good={false} s={sb} label={c.badLabel} text={c.bad} />
      {/* the good row is laid out from the start (invisible) so the card's height never jumps */}
      <div style={{ visibility: t >= goodAt ? "visible" : "hidden" }}><Row good s={t >= goodAt ? sg : 0} label={c.goodLabel} text={c.good} /></div>
    </div>
  );
};

const Stat: React.FC<C<"stat">> = ({ c, P, t, fps, cues }) => {
  const said = Math.min(cues?.[0] ?? 0, 3); // Phase 2: count up as Kobi says the number
  const s = springAt(t, 0.1, fps, 140);
  return (
    <Frame P={P} style={{ padding: "50px 48px", textAlign: "center" }}>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 200, lineHeight: 1, color: P.accent, letterSpacing: -6, transform: `scale(${0.7 + 0.3 * s})` }}>{countUp(c.value, t - said)}</div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 50, marginTop: 20 }}><Marked text={c.label} /></div>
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
              {/* Phase 2: every step is there from the start as a faint dashed outline, so the card is never empty
                  while Kobi sets it up; each fills in when he says it */}
              {t < at(i) + 0.2 && <div style={{ position: "absolute", left: x, top: 0, width: size, height: size, borderRadius: 34, border: `5px dashed ${P.muted}`,
                boxSizing: "border-box", opacity: 0.45 * (t < at(i) ? 1 : 1 - (t - at(i)) / 0.2) }} />}
              <div style={{ position: "absolute", left: x, top: 0, width: size, textAlign: "center", opacity: t < at(i) ? 0 : clamp(s * 1.5), transform: `translate(${shake}px, ${(1 - s) * 30}px) scale(${0.85 + 0.15 * s})` }}>
                <div style={{ width: size, height: size, borderRadius: 34, background: bad ? P.ink : P.card, border: `5px solid ${P.ink}`, boxShadow: `9px 9px 0 ${P.ink}`,
                  display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
                  <Ico size={size * 0.48} strokeWidth={2.2} color={bad ? P.card : i === n - 1 && !c.bad ? P.accent : P.ink} />
                  {bad && t > at(i) + 0.35 && <div style={{ position: "absolute", right: -18, top: -18, width: 62, height: 62, borderRadius: 31, background: P.card, border: `5px solid ${P.ink}`,
                    display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${springAt(t, at(i) + 0.35, fps, 260)})` }}><X size={34} strokeWidth={3.5} color={P.ink} /></div>}
                </div>
                <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: n === 4 ? 26 : 30, marginTop: 20, letterSpacing: 1 }}><Marked text={nd.label} /></div>
              </div>
              {i < n - 1 && (() => {
                const k = ease((t - at(i) - 0.15) / Math.max(0.2, at(i + 1) - at(i) - 0.15));
                return (
                  <svg style={{ position: "absolute", left: x + size + gap, top: size / 2 - 20, overflow: "visible" }} width={arrow} height={40}>
                    {k < 1 && <path d={`M0 20 L${arrow} 20`} stroke={P.muted} strokeWidth={5} strokeLinecap="round" strokeDasharray="4 12" opacity={0.45} />}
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
const Concept: React.FC<C<"concept">> = ({ c, P, t, dur, fps, cues }) => {
  // lands like a stamp: comes down big and fast, presses in (shadow grows as it "hits"), no bounce on the word.
  // Phase 2: the word lands when Kobi says it (else at 0.35 s), the sub-line when he says it (else 0.35 s later)
  const wAt = Math.max(0.35, Math.min(cues?.[0] ?? 0.35, dur * 0.5)), subAt = Math.max(wAt + 0.35, Math.min(cues?.[1] ?? wAt + 0.35, dur - 1.5));
  const s = springAt(t, 0.05, fps, 320), w = springAt(t, wAt, fps, 230), Ico = ICON[c.icon];
  const fill = c.tone === "good" ? P.accent : c.tone === "bad" ? P.ink : P.card, stroke = c.tone === "neutral" ? P.ink : c.tone === "good" ? P.onAccent : P.card;
  return (
    <div style={{ position: "absolute", left: AREA.left, top: AREA.top, width: AREA.width, display: "flex", flexDirection: "column", alignItems: "center", color: P.ink }}>
      <div style={{ position: "relative", width: 330, height: 330, borderRadius: 80, background: fill, border: `6px solid ${P.ink}`,
        display: "flex", alignItems: "center", justifyContent: "center", opacity: t < 0.05 ? 0 : 1,
        transform: `rotate(${(1 - s) * -6}deg) scale(${1.7 - 0.7 * s})`, boxShadow: `${14 * s}px ${14 * s}px 0 ${P.ink}` }}>
        <Ico size={180} strokeWidth={2} color={stroke} />
      </div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 118, letterSpacing: -3, lineHeight: 1, marginTop: 50, textTransform: "uppercase",
        opacity: t < wAt ? 0 : 1, transform: `scale(${1.4 - 0.4 * w})` }}><Marked text={c.word} /></div>
      {c.sub && <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 44, color: P.muted, marginTop: 18, textAlign: "center", opacity: t < subAt ? 0 : clamp(springAt(t, subAt, fps) * 1.4) }}><Marked text={c.sub} /></div>}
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
            textDecoration: done && !it.ok ? "line-through" : "none", textDecorationThickness: 4 }}><Marked text={it.text} /></div>
        </div>
      );
    })}
  </Frame>
);


/** One item of a "save this" list. The number stamps in first (accent), the name rises, then what it does;
 *  the tag pops last. The icon breathes while the card holds (idle things breathe). Name size steps by length
 *  so a 24-character name still fits on one line, without measuring text. */
const Pick: React.FC<C<"pick">> = ({ c, P, t, dur, fps, pick, cues }) => {
  // Phase 2: what it does lands when Kobi says it (not all in the first second), the tag right after or on its own words
  const doesAt = Math.max(0.5, Math.min(cues?.[0] ?? 0.5, dur - 1.5)), tagAt = Math.max(doesAt + 0.35, Math.min(cues?.[1] ?? 0, dur - 1));
  const num = springAt(t, 0.05, fps, 300), name = springAt(t, 0.22, fps, 200), does = springAt(t, doesAt, fps), tag = springAt(t, tagAt, fps, 260);
  const Ico = ICON[c.icon], size = c.name.length <= 12 ? 104 : c.name.length <= 18 ? 80 : 64, breathe = 1 + 0.025 * Math.sin(t * 2.4);
  return (
    <Frame P={P} style={{ padding: "40px 44px 46px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
        <div style={{ width: 120, height: 120, borderRadius: 60, background: P.accent, border: `5px solid ${P.ink}`, display: "flex", alignItems: "center", justifyContent: "center",
          fontFamily: DISPLAY, fontWeight: 800, fontSize: 76, color: P.onAccent, opacity: t < 0.05 ? 0 : 1, transform: `scale(${1.6 - 0.6 * num}) rotate(${(1 - num) * -10}deg)` }}>
          {pick?.n ?? "•"}
        </div>
        <div style={{ marginLeft: "auto", width: 132, height: 132, borderRadius: 34, border: `5px solid ${P.ink}`, background: P.bg, display: "flex", alignItems: "center", justifyContent: "center",
          transform: `scale(${clamp(springAt(t, 0.3, fps, 220)) * breathe})` }}>
          <Ico size={76} strokeWidth={2.2} color={P.ink} />
        </div>
      </div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: size, letterSpacing: -2, lineHeight: 1.05, marginTop: 36, whiteSpace: "nowrap",
        opacity: clamp(name * 1.5), transform: `translateY(${(1 - name) * 36}px)` }}><Marked text={c.name} /></div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 46, lineHeight: 1.2, color: P.muted, marginTop: 18,
        opacity: t < doesAt ? 0 : clamp(does * 1.4), transform: `translateY(${(1 - does) * 20}px)` }}><Marked text={c.does} /></div>
      {c.tag && <div style={{ display: "flex", marginTop: 30 }}><div style={{ transform: `scale(${t < tagAt ? 0 : tag})`, transformOrigin: "left center" }}>
        <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 28, background: P.ink, color: P.card, padding: "8px 18px", borderRadius: 999, textTransform: "uppercase", letterSpacing: 1 }}>{c.tag}</div>
      </div></div>}
    </Frame>
  );
};

/**
 * Phase 2 "then": the second move on a card (explainer.schema.ts ThenSchema). Wraps the card so it can find the
 * card's real bottom edge (heights differ per card and per text), then hangs the stamp or chips on that edge:
 *  - stamp: tilted, accent, slapped onto the bottom-right corner (same language as the hook's kicker stamp);
 *  - chips: small tags along the bottom-left edge, popping in one by one.
 * The position is read from the laid-out card on every frame (offsetTop/offsetHeight ignore transforms, so the
 * camera zoom and transitions don't disturb it) and set before the frame is painted: no state, no flicker.
 * `at` = local times when the stamp / each chip lands (Explainer.thenTimes).
 */
export const ThenLayer: React.FC<{ then?: Then; P: Pal; t: number; fps: number; at: number[]; kind: Card["kind"]; children: React.ReactNode }> = ({ then, P, t, fps, at, kind, children }) => {
  const box = React.useRef<HTMLDivElement>(null), tag = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const card = box.current?.firstElementChild as HTMLElement | null, el = tag.current;
    if (!card || !el) return;
    // A concept card hangs it on its icon badge (a two-line word leaves no room under it); a flow card under its
    // labels; framed cards straddle their bottom border (mostly outside, so it never covers the last line).
    // Never lower than 1215 px, so Kobi's head never covers it. (First render frames, 3 Dec: chips sat on a concept's
    // sub-line, a stamp on a flow label.)
    const badge = kind === "concept" ? (card.firstElementChild as HTMLElement | null) : null;
    const top = card.offsetTop + (badge ? badge.offsetTop : 0), left = card.offsetLeft + (badge ? badge.offsetLeft : 0);
    const w = badge ? badge.offsetWidth : card.offsetWidth, bottom = top + (badge ? badge.offsetHeight : card.offsetHeight);
    el.style.top = `${Math.min(1215, bottom + (kind === "flow" ? -14 : -20))}px`;
    if (then && "stamp" in then) el.style.right = `${1080 - (left + w) + (badge ? -90 : 28)}px`;
    else if (badge) { el.style.left = "0px"; el.style.width = "1080px"; el.style.justifyContent = "center"; el.style.maxWidth = "none"; }
    else el.style.left = `${left + 30}px`;
  });
  return (
    <div ref={box} style={{ position: "absolute", inset: 0 }}>
      {children}
      {then && "stamp" in then && (() => {
        const k = springAt(t, at[0], fps, 260);
        return <div ref={tag} style={{ position: "absolute", fontFamily: MONO, fontWeight: 700, fontSize: 34, letterSpacing: 1, textTransform: "uppercase", whiteSpace: "nowrap",
          background: P.accent, color: P.onAccent, padding: "10px 22px", border: `4px solid ${P.ink}`, borderRadius: 10,
          opacity: t < at[0] ? 0 : clamp(k * 2), transform: `rotate(${-5 + (1 - k) * -8}deg) scale(${1.6 - 0.6 * k})`, transformOrigin: "center" }}>{then.stamp}</div>;
      })()}
      {then && "chips" in then && (
        <div ref={tag} style={{ position: "absolute", display: "flex", flexWrap: "wrap", gap: 14, maxWidth: 840 }}>
          {then.chips.map((x, i) => {
            const k = springAt(t, at[i] ?? at[0], fps, 240);
            return <div key={i} style={{ fontFamily: MONO, fontWeight: 700, fontSize: 28, whiteSpace: "nowrap", background: P.card, color: P.ink, padding: "9px 20px",
              border: `4px solid ${P.ink}`, borderRadius: 999, boxShadow: `5px 5px 0 ${P.ink}`,
              opacity: t < (at[i] ?? at[0]) ? 0 : clamp(k * 1.6), transform: `translateY(${(1 - k) * 24}px) scale(${0.8 + 0.2 * k})` }}>{x}</div>;
          })}
        </div>
      )}
    </div>
  );
};


// ---------------------------------------------------------------- Phase 2c (7 Dec): real-looking objects
// Adonis: "don't make them look too generic". So: real UI detail (a tab strip with a favicon and a close mark,
// back/forward/reload, a padlock in the address bar, a loading bar; PR status pill, branch chips, a file header and
// diff gutter; a settings header with a back chevron, hints under labels, switches with a knob). Still our palette
// and our ink outlines, and nobody's logo.


const Browser: React.FC<C<"browser">> = ({ c, P, t, dur, fps, cues }) => {
  const typed = Math.floor(clamp((t - 0.25) / (c.url.length * 0.028)) * c.url.length), done = urlDone(c);
  const load = ease((t - done) / 0.55), cut = c.url.search(/[/:]/), host = cut < 0 ? c.url : c.url.slice(0, cut), path = cut < 0 ? "" : c.url.slice(cut);
  const shownHost = host.slice(0, typed), shownPath = path.slice(0, Math.max(0, typed - host.length));
  const hl = c.highlight ? ease((t - Math.max(done + 0.5, (cues?.[c.highlight - 1] ?? done + 0.5) + 0.25)) / 0.35) : 0;
  return (
    <Frame P={P}>
      {/* tab strip */}
      <div style={{ display: "flex", alignItems: "flex-end", gap: 18, height: 72, padding: "0 26px", background: P.bg, boxSizing: "border-box" }}>
        <div style={{ display: "flex", gap: 12, alignSelf: "center" }}><Dots c={P.ink} /></div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, height: 56, padding: "0 22px", marginLeft: 8, background: P.card, border: `4px solid ${P.ink}`, borderBottom: "none",
          borderRadius: "16px 16px 0 0", maxWidth: 520, boxSizing: "border-box", position: "relative", top: 4 }}>
          <div style={{ width: 28, height: 28, borderRadius: 8, background: P.ink, display: "flex", alignItems: "center", justifyContent: "center" }}><Globe size={18} color={P.card} strokeWidth={2.6} /></div>
          <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 26, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{load > 0.3 ? c.title : "Loading…"}</div>
          <X size={22} color={P.muted} strokeWidth={3} style={{ marginLeft: 8, flexShrink: 0 }} />
        </div>
        <Plus size={28} color={P.muted} strokeWidth={3} style={{ alignSelf: "center" }} />
      </div>
      {/* toolbar + address bar */}
      <div style={{ display: "flex", alignItems: "center", gap: 18, height: 88, padding: "0 24px", borderTop: `4px solid ${P.ink}`, borderBottom: `4px solid ${P.ink}`, boxSizing: "border-box", position: "relative" }}>
        <ArrowLeft size={32} color={P.ink} strokeWidth={2.6} /><ArrowRight size={32} color={P.muted} strokeWidth={2.6} />
        <RefreshCw size={28} color={P.ink} strokeWidth={2.6} style={{ transform: `rotate(${load < 1 ? t * 400 : 0}deg)` }} />
        <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 12, height: 56, padding: "0 22px", background: P.bg, border: `3px solid ${P.ink}`, borderRadius: 999, overflow: "hidden" }}>
          <Lock size={24} color={P.ink} strokeWidth={2.8} style={{ flexShrink: 0 }} />
          <div style={{ fontFamily: MONO, fontSize: 30, whiteSpace: "nowrap" }}>
            <span style={{ fontWeight: 700 }}>{shownHost}</span><span style={{ color: P.muted }}>{shownPath}</span>
            {t < done + 0.3 && <span style={{ opacity: Math.floor(t * 3) % 2 ? 1 : 0 }}>▍</span>}
          </div>
        </div>
        {/* loading bar along the toolbar's bottom edge */}
        {load > 0 && load < 1 && <div style={{ position: "absolute", left: 0, bottom: -4, height: 7, width: `${load * 100}%`, background: P.ink }} />}
      </div>
      {/* the page */}
      <div style={{ padding: "30px 44px 40px", minHeight: 230 }}>
        {c.lines.map((l, i) => {
          const at = Math.max(done + 0.35 + i * 0.12, cues?.[i] ?? 0), s = springAt(t, at, fps, 220), head = i === 0, on = i + 1 === c.highlight;
          return (
            <div key={i} style={{ position: "relative", fontFamily: head ? DISPLAY : MONO, fontWeight: head ? 800 : 400, fontSize: head ? 46 : 32, lineHeight: head ? 1.15 : "52px",
              marginTop: i === 1 ? 18 : 6, padding: on ? "0 14px" : 0, marginLeft: on ? -14 : 0, whiteSpace: head ? "normal" : "pre",
              opacity: t < at ? 0 : clamp(s * 1.5), transform: `translateY(${(1 - clamp(s)) * 14}px)` }}>
              {on && <div style={{ position: "absolute", inset: 0, background: P.accent, opacity: 0.2 * hl, borderRadius: 8 }} />}
              {on && <div style={{ position: "absolute", left: 0, top: 6, bottom: 6, width: 8, background: P.accent, transform: `scaleY(${hl})`, borderRadius: 4 }} />}
              <span style={{ position: "relative" }}><Marked text={l} /></span>
            </div>
          );
        })}
      </div>
    </Frame>
  );
};


const Pr: React.FC<C<"pr">> = ({ c, P, t, dur, fps, cues }) => {
  const mergeAt = prMergeAt(c, dur, cues), merged = mergeAt !== undefined && t >= mergeAt, pop = mergeAt === undefined ? 1 : springAt(t, mergeAt, fps, 280);
  const state = merged ? "merged" : c.status === "merged" ? "open" : c.status;
  const pill = state === "open" ? { bg: P.accent, fg: P.onAccent, Icon: GitPullRequest, text: "Open" }
    : state === "merged" ? { bg: P.ink, fg: P.card, Icon: GitMerge, text: "Merged" } : { bg: "transparent", fg: P.ink, Icon: TriangleAlert, text: "Changes requested" };
  const Chip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <span style={{ fontFamily: MONO, fontSize: 26, background: P.bg, border: `3px solid ${P.ink}`, borderRadius: 10, padding: "2px 12px", whiteSpace: "nowrap" }}>{children}</span>
  );
  return (
    <Frame P={P}>
      <div style={{ padding: "32px 40px 26px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, background: pill.bg, color: pill.fg, border: `4px solid ${P.ink}`, borderRadius: 999, padding: "8px 22px 8px 16px",
            fontFamily: DISPLAY, fontWeight: 800, fontSize: 30, transform: `scale(${merged ? 1.25 - 0.25 * pop : 1})`, transformOrigin: "left center" }}>
            <pill.Icon size={28} color={pill.fg} strokeWidth={2.8} />{pill.text}
          </div>
          <div style={{ fontFamily: MONO, fontSize: 26, color: P.muted }}>pull request</div>
        </div>
        <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 46, lineHeight: 1.15, letterSpacing: -1, marginTop: 20 }}><Marked text={c.title} /></div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 18, fontFamily: DISPLAY, fontWeight: 600, fontSize: 28, color: P.muted, flexWrap: "nowrap" }}>
          <div style={{ width: 40, height: 40, borderRadius: 20, background: P.line, border: `3px solid ${P.ink}`, display: "flex", alignItems: "center", justifyContent: "center",
            fontWeight: 800, fontSize: 22, color: P.ink, flexShrink: 0 }}>Y</div>
          <span>{merged ? "merged" : "wants to merge"}</span><Chip>{c.branch}</Chip><span>into</span><Chip>main</Chip>
        </div>
      </div>
      <div style={{ margin: "0 30px 32px", border: `4px solid ${P.ink}`, borderRadius: 18, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, height: 58, padding: "0 20px", background: P.bg, borderBottom: `3px solid ${P.ink}`, fontFamily: MONO, fontWeight: 700, fontSize: 28 }}>
          <FileCode size={26} color={P.ink} strokeWidth={2.6} />{c.file}
        </div>
        {c.diff.map((d, i) => {
          const at = cues?.[i] ?? itemAt(i, c.diff.length, dur), s = springAt(t, at, fps, 220), add = d.op === "+";
          return (
            <div key={i} style={{ display: "flex", position: "relative", fontFamily: MONO, fontSize: 32, lineHeight: "54px", whiteSpace: "pre", opacity: t < at ? 0.12 : 1 }}>
              <div style={{ position: "absolute", inset: 0, background: add ? P.accent : P.ink, opacity: (add ? 0.2 : 0.07) * clamp(s), transformOrigin: "left", transform: `scaleX(${t < at ? 0 : clamp(s)})` }} />
              <span style={{ width: 56, textAlign: "center", fontWeight: 700, color: add ? P.ink : P.muted, borderRight: `3px solid ${P.line}`, position: "relative" }}>{d.op === "-" ? "−" : "+"}</span>
              <span style={{ paddingLeft: 18, color: add ? P.ink : P.muted, position: "relative", fontWeight: add ? 700 : 400 }}>{d.text}</span>
            </div>
          );
        })}
      </div>
    </Frame>
  );
};


const Settings: React.FC<C<"settings">> = ({ c, P, t, dur, fps, cues }) => {
  const flipAt = settingsFlipAt(c, dur, cues), k = flipAt === undefined ? 1 : springAt(t, flipAt, fps, 260);
  return (
    <Frame P={P}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, height: 84, padding: "0 26px", background: P.bg, borderBottom: `4px solid ${P.ink}`, boxSizing: "border-box" }}>
        <ChevronLeft size={40} color={P.ink} strokeWidth={2.8} />
        <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 38 }}>{c.title}</div>
      </div>
      {c.rows.map((r, i) => {
        const flipping = c.flip === i + 1, s = springAt(t, 0.12 + i * 0.07, fps, 220);
        // the flipped row starts the other way round and springs to its value
        const on = flipping ? (t >= (flipAt ?? 0) ? clamp(r.on ? k : 1 - k, 0, 1.1) : r.on ? 0 : 1) : r.on ? 1 : 0;
        const lit = flipping && flipAt !== undefined ? clamp(1 - Math.abs(t - flipAt - 0.4) / 0.9) : 0;
        return (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 24, height: SETTINGS_ROW, padding: "0 36px 0 40px", boxSizing: "border-box", position: "relative",
            borderTop: i ? `3px solid ${P.line}` : "none", opacity: clamp(s * 1.5), transform: `translateY(${(1 - clamp(s)) * 16}px)` }}>
            <div style={{ position: "absolute", inset: 0, background: P.accent, opacity: 0.12 * lit }} />
            <div style={{ flex: 1, position: "relative", minWidth: 0 }}>
              <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 40, whiteSpace: "nowrap" }}><Marked text={r.label} /></div>
              {r.hint && <div style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: 27, color: P.muted, marginTop: 4, whiteSpace: "nowrap" }}>{r.hint}</div>}
            </div>
            {/* switch: track + knob, on = accent */}
            <div style={{ position: "relative", width: 112, height: 62, borderRadius: 31, border: `4px solid ${P.ink}`, boxSizing: "border-box", flexShrink: 0,
              background: on > 0.5 ? P.accent : P.bg }}>
              <div style={{ position: "absolute", top: 5, left: 5 + 50 * on, width: 44, height: 44, borderRadius: 22, background: P.card, border: `4px solid ${P.ink}`, boxSizing: "border-box" }} />
            </div>
          </div>
        );
      })}
    </Frame>
  );
};
