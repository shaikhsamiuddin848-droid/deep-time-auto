// Stage "plan" (rough free fallback, normally NOT used): spreads each scene's own pictures over its sentences so a test draft can render
// without Claude. Marked "auto": the dashboard keeps asking for the real Claude plan (packet.mjs plan).
import path from "node:path";
import { dirOf, readJson, writeJson, logTo } from "../lib.mjs";
export default async function planStage(slug) {
  const log = logTo(slug, "plan"), dir = dirOf(slug);
  const plan = readJson(path.join(dir, "vo/plan.json")), index = readJson(path.join(dir, "footage/index.json"), []).filter((x) => x.kind !== "junk");
  const used = new Map(), scenes = {};
  const pick = (scene, ai) => {
    const pool = [...index.filter((x) => x.scene === scene && (x.kind === "ai") === ai), ...index.filter((x) => (x.kind === "ai") === ai), ...index];
    pool.sort((a, b) => (used.get(a.id) || 0) - (used.get(b.id) || 0));
    const x = pool[0]; used.set(x.id, (used.get(x.id) || 0) + 1); return x.id;
  };
  for (const n of Object.keys(plan).sort()) {
    const beats = []; let lastT = -99, k = 0;
    for (const t of [0, ...plan[n].cues.map((c) => +c[0].toFixed(2))]) {
      if (t - lastT < 5 || plan[n].sceneSeconds - t < 3) continue;
      beats.push({ t, s: pick(+n, k++ % 2 === 1) }); lastT = t;
    }
    scenes[n] = beats;
  }
  const keys = Object.keys(scenes).sort(), L = scenes[keys.at(-1)], endT = +(plan[keys.at(-1)].sceneSeconds - 4).toFixed(2);
  if (!L.length || endT > L.at(-1).t + 3) L.push({ t: endT, s: "g:end" });
  writeJson(path.join(dir, "edit.json"), { auto: true, scenes, music: [], thumbs: [] });
  log(`rough auto plan: ${Object.values(scenes).flat().length} shots (Claude should redo it)`);
  return { auto: true };
}
