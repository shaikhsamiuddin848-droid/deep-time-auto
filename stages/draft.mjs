// Stage "draft": edit.json → scenes (rule gate: real material ≥ a third) → draft render (only scenes that are new or changed)
// → draft mix with George + music (work/draft/draft-mix.mp4) → frame sheets + a 720p preview for the dashboard.
import { existsSync, readdirSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { ROOT, AUTO, run, bash, logTo, dirOf, rel } from "../lib.mjs";
import { buildScenes } from "../build-scenes.mjs";
import { musicBed } from "./music-bed.mjs";

const font = process.platform === "win32" ? "fontfile='C\\:/Windows/Fonts/arial.ttf':" : "";
export default async function draft(slug) {
  const log = logTo(slug, "draft"), dir = dirOf(slug);
  const b = buildScenes(slug);
  log(b.summary); if (b.warn.length) log("⚠ " + b.warn.join("\n⚠ "));
  if (b.realPct < 33) throw new Error(`real material only ${b.realPct}% (rule ≥ 33%): change edit.json before rendering`);
  const wd = path.join(dir, "work/draft"), comps = path.join(ROOT, "graphics/compositions", slug);
  mkdirSync(wd, { recursive: true });
  const scenes = readdirSync(comps).filter((f) => /^scene-\d\d\.html$/.test(f)).map((f) => f.slice(6, 8));
  const todo = scenes.filter((n) => { const m = path.join(wd, `scene-${n}.mp4`); return !existsSync(m) || statSync(m).mtimeMs < statSync(path.join(comps, `scene-${n}.html`)).mtimeMs; });
  log(`rendering: ${todo.length ? todo.join(" ") : "nothing new"}`);
  if (todo.length) log(run(bash, [path.join(ROOT, "scripts/render-scenes.sh"), `deep-time/${slug}`, "draft", ...todo]).slice(-2500));
  else { writeFileSync(path.join(wd, "list.txt"), scenes.map((n) => `file 'scene-${n}.mp4'`).join("\n") + "\n"); run("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "joined.mp4"], { cwd: wd }); }
  const missing = scenes.filter((n) => !existsSync(path.join(wd, `scene-${n}.mp4`)));
  if (missing.length) throw new Error(`draft scene(s) ${missing.join(" ")} did not render`);
  const bed = musicBed(slug);
  log(run("node", ["scripts/mix-explainer.mjs", `deep-time/${slug}`, rel(wd), "--no-watermark", "--music", rel(bed), "--out", rel(path.join(wd, "draft-mix.mp4"))]).slice(-1500));
  const ck = path.join(dir, "work/check"); mkdirSync(ck, { recursive: true });
  for (const n of scenes) spawnSync("ffmpeg", ["-v", "error", "-y", "-i", path.join(wd, `scene-${n}.mp4`), "-vf", `fps=1/4,scale=384:-2,drawtext=${font}text='${n} %{pts\\:hms}':x=6:y=6:fontsize=18:fontcolor=yellow:box=1:boxcolor=black,tile=5x5`, "-frames:v", "1", path.join(ck, `s${n}-draft.jpg`)]);
  spawnSync("ffmpeg", ["-v", "error", "-y", "-i", path.join(wd, "joined.mp4"), "-vf", `fps=1/15,scale=320:-2,drawtext=${font}text='%{pts\\:hms}':x=6:y=6:fontsize=16:fontcolor=yellow:box=1:boxcolor=black,tile=8x14`, "-frames:v", "1", path.join(ck, "sheet-draft.jpg")]);
  let preview = null;
  try { if (existsSync(path.join(AUTO, ".env")) || process.env.DT_GH_TOKEN) preview = (await import("../cloud.mjs")).preview(slug); } catch (e) { log("· preview upload failed: " + e.message.slice(0, 200)); }
  return { preview, realPct: b.realPct, aiPct: b.aiPct, warnings: b.warn.length, summary: b.summary };
}
