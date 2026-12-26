import { readFileSync } from "node:fs"; import { bundle } from "@remotion/bundler"; import { selectComposition, renderStill } from "@remotion/renderer";
const props = JSON.parse(readFileSync("samples/purple/props.json", "utf8")), b = process.env.CHROME, scale = Number(process.env.SCALE ?? 0.36);
const url = await bundle({ entryPoint: "src/remotion/index.ts" }), c = await selectComposition({ serveUrl: url, id: "PurpleWebsite", inputProps: props, browserExecutable: b, logLevel: "error" });
console.log("frames", c.durationInFrames); let i = 0;
for (const t of process.argv.slice(2).map(Number)) await renderStill({ composition: c, serveUrl: url, inputProps: props, frame: Math.min(c.durationInFrames - 1, Math.round(t * 30)), scale, imageFormat: "jpeg", jpegQuality: 88, output: `/tmp/st/p${String(i++).padStart(2, "0")}.jpg`, browserExecutable: b, logLevel: "error" });
