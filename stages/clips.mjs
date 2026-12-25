// Video clips for one video (called by stage "renders" and before the scene plan); the work is in clips-core.mjs
import path from "node:path";
import { ROOT, dirOf, readJson, writeJson, curl, topicOf } from "../lib.mjs";
import { addClips, needsClips, queriesOf } from "./clips-core.mjs";
export async function clips(slug, index, log) {
  const dir = dirOf(slug), outline = readJson(path.join(dir, "research/outline.json"), { scenes: [] });
  return addClips({ root: ROOT, dir, queries: queriesOf(outline.scenes, topicOf(slug)?.topic), index, curl, log });
}
// PC, right before the scene plan: a cloud run searched without the stock keys, or the pictures are older than the clips → add clips now
export async function beforePlan(slug, log = console.log) {
  const dir = dirOf(slug), f = path.join(dir, "footage/index.json"), index = readJson(f, []);
  if (!needsClips(ROOT, dir)) return 0;
  const n = await clips(slug, index, log);
  if (n) { writeJson(f, index); (await import("./renders.mjs")).contactSheets(slug, index); }
  return n;
}
