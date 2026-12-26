import { renderScene } from "../../src/harness/render.ts";
const r = await renderScene({ root: process.cwd(), scenePath: "samples/purple/props.json", outDir: "runs/_sample", minSeconds: 0, maxSeconds: 600, chrome: process.env.CHROME, composition: "PurpleWebsite" });
console.log(JSON.stringify(r, null, 1));
