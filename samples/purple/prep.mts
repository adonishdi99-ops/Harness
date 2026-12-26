// voice take → a touch faster (one continuous take, pitch kept) → props for the PurpleWebsite composition
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { envelope, readWav } from "../../src/harness/voice.ts";
const [take = "take2", speed = "1.07"] = process.argv.slice(2), k = Number(speed), dir = `samples/purple/${take}`;
const v = JSON.parse(readFileSync(`${dir}/voice.json`, "utf8"));
mkdirSync("public/_voice", { recursive: true });
execFileSync("ffmpeg", ["-nostdin", "-y", "-v", "error", "-i", `${dir}/voice.wav`, "-af", `atempo=${k}`, "-ar", "48000", "-c:a", "pcm_s16le", "public/_voice/purple.wav"]);
const { rate, samples } = readWav(readFileSync("public/_voice/purple.wav"));
const s = <T extends { start: number; end: number }>(x: T): T => ({ ...x, start: x.start / k, end: x.end / k });
const voice = { ...v, duration: samples.length / rate, words: v.words.map(s), mouthCues: v.mouthCues.map(s), env: envelope(samples, rate) };
writeFileSync("samples/purple/props.json", JSON.stringify({ voice, audio: "_voice/purple.wav", outro: JSON.parse(readFileSync("assets/voice/outro.json", "utf8")) }));
console.log(voice.duration.toFixed(2), voice.words.map((w: any) => `${w.w}@${w.start.toFixed(2)}`).join(" "));
