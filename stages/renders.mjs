// Stage "renders": the AI stills Claude listed in the script answer (research/outline.json "renders": past worlds, extinct animals,
// cut-aways; never real people) → free Kaggle GPU run (scripts/kaggle.mjs images, FLUX) → footage/ai/<name>.png, added to
// footage/index.json as aNN (kind "ai"), then numbered contact sheets of ALL pictures (real cNNN + AI aNN) for the Claude plan gate.
// Needs Kaggle: KAGGLE_USERNAME + KAGGLE_KEY (repo secrets in the cloud; .env / kaggle login on the PC). In the cloud without them
// the stage stops with "Kaggle login is missing in the cloud" and the PC makes the renders (cloud.mjs pc-renders / sync, PC on).
// A topic with "aiRenders": false in queue.json (or no Kaggle anywhere on the PC) skips them: real photos + graphics only.
import { writeFileSync, existsSync, mkdirSync, readdirSync, rmSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { homedir } from "node:os";
import { ROOT, CH, dirOf, readJson, writeJson, logTo, sleep, run, cloud, topicOf } from "../lib.mjs";
import { clips } from "./clips.mjs";

const SUFFIX = ", cinematic nature documentary still, photorealistic, deep natural colour, crushed black shadows, 35mm, highly detailed, no text, no watermark, no identifiable people";
const font = process.platform === "win32" ? "fontfile='C\\:/Windows/Fonts/arialbd.ttf':" : "";
export function kaggleReady() {
  const env = existsSync(path.join(ROOT, ".env")) ? readFileSync(path.join(ROOT, ".env"), "utf8") : "";
  const user = process.env.KAGGLE_USERNAME || /^KAGGLE_USERNAME=\S+/m.test(env);
  const key = process.env.KAGGLE_KEY || process.env.KAGGLE_API_TOKEN || /^KAGGLE_(KEY|API_TOKEN)=\S+/m.test(env) || ["kaggle.json", "access_token", "credentials.json"].some((f) => existsSync(path.join(homedir(), ".kaggle", f)));
  return !!(user && key);
}

// On the PC: Cloudflare first (seconds, free, ~60 a day for the whole network; shared code in network-auto), Kaggle only for the rest.
async function viaCloudflare(dir, todo, want, log) {
  const f = path.join(ROOT, "projects/network-auto/stages/cf-stills.mjs");
  if (!todo.length || cloud() || !existsSync(f)) return todo;
  try {
    const { cfStills } = await import(pathToFileURL(f));
    const m = new Set(await cfStills(dir, todo.map((r) => ({ name: r.name, prompt: `${r.prompt.replace(/\s*\|\s*/g, ", ").replace(/,?\s*no text\.?$/i, "")}${SUFFIX}` })), log)), left = todo.filter((r) => !m.has(r.name));
    if (m.size && left.length && left.length <= want.length * 0.15) { log(`· going on without ${left.length}: ${left.map((r) => r.name).join(", ")}`); return []; }
    return left;
  } catch (e) { log("· Cloudflare not used: " + String(e.message).slice(0, 160)); return todo; }
}

export default async function renders(slug) {
  const dir = dirOf(slug), log = logTo(slug, "renders");
  const outline = readJson(path.join(dir, "research/outline.json"), {}), want = outline.renders || [];
  const aiDir = path.join(dir, "footage/ai"); mkdirSync(aiDir, { recursive: true });
  const index = readJson(path.join(dir, "footage/index.json"), []);
  const have = new Set(readdirSync(aiDir).filter((f) => f.endsWith(".png")).map((f) => f.slice(0, -4)));
  let todo = want.filter((r) => !have.has(r.name));
  let skipped = null;
  const off = (topicOf(slug) || {}).aiRenders === false;
  if (!off) todo = await viaCloudflare(dir, todo, want, log);
  // the free GPUs can stand still for hours: with enough real photos the video waits 3 h in all (counted over restarts), then goes on without the missing stills
  const waitFile = path.join(dir, "work/renders-wait.txt"), real = index.filter((x) => x.kind !== "ai" && x.kind !== "junk").length;
  if (todo.length && !existsSync(waitFile)) { mkdirSync(path.dirname(waitFile), { recursive: true }); writeFileSync(waitFile, new Date().toISOString()); }
  const late = () => real >= 60 && Date.now() - (Date.parse(readFileSync(waitFile, "utf8")) || Date.now()) > 3 * 3600e3;
  const goOn = () => { skipped = `no free GPU for 3 h, ${todo.length} AI stills left out`; log(`· ${skipped}: the video goes on with ${real} real photos + graphics`); todo = []; };
  if (todo.length && late() && !/status "\S*(RUNNING|COMPLETE)/i.test(kaggleReady() ? run("node", ["scripts/kaggle.mjs", "status", `${CH}/${slug}`, "images"], { allowFail: true }) || "" : "")) goOn();
  if (todo.length && !off && !kaggleReady() && cloud()) throw new Error("Kaggle login is missing in the cloud: the PC makes the AI renders (node projects/deep-time-auto/cloud.mjs pc-renders " + slug + "; keep the PC on). To skip AI renders set \"aiRenders\": false for this topic.");
  if (todo.length && off) { skipped = "aiRenders: false for this topic"; log("· AI renders skipped (aiRenders: false)"); }
  else if (todo.length && !kaggleReady()) { skipped = "no Kaggle login (KAGGLE_USERNAME + KAGGLE_KEY)"; log(`· ${todo.length} AI renders skipped: ${skipped}. The plan uses real photos + graphics only.`); }
  else if (todo.length) {
    const pf = path.join(dir, "work/renders.txt"); mkdirSync(path.dirname(pf), { recursive: true });
    const list = todo.map((r) => `${r.name} | ${r.prompt.replace(/\s*\|\s*/g, ", ").replace(/,?\s*no text\.?$/i, "")}${SUFFIX}`).join("\n") + "\n";
    const ks = `${CH}/${slug}`;
    // same list already sent (the PC process stopped while Kaggle worked): pick that run up instead of sending it again
    const same = existsSync(pf) && readFileSync(pf, "utf8") === list && !/error|cancel|fail/i.test(run("node", ["scripts/kaggle.mjs", "status", ks, "images"], { allowFail: true }));
    if (same) log(`→ picking up the Kaggle run already sent for these ${todo.length} renders`);
    else {
      writeFileSync(pf, list);
      log(`→ ${todo.length} renders on Kaggle (free GPU, ~100 s each + queue)`);
      log(run("node", ["scripts/kaggle.mjs", "images", ks, path.relative(ROOT, pf)]).slice(-800));
    }
    const t0 = Date.now();
    for (;;) {
      await sleep(120000);
      const st = run("node", ["scripts/kaggle.mjs", "status", ks, "images"], { allowFail: true });
      if (/complete/i.test(st)) break;
      // Kaggle takes two jobs at a time and refuses the rest: a refused job does not exist there, so it is sent again until a place is free
      if (/not found/i.test(st) && !late()) { log("· Kaggle had no free place, sending again"); run("node", ["scripts/kaggle.mjs", "images", ks, path.relative(ROOT, pf)], { allowFail: true }); continue; }
      if (/status "\S*(ERROR|CANCEL)/i.test(st)) throw new Error("Kaggle run failed: " + st.trim().slice(-400) + " (log: kaggle.com → Code → your notebooks)");
      if (Date.now() - t0 > 4.5 * 3600e3) throw new Error("Kaggle run still not finished after 4.5 h: press Run again later (it picks the finished run up)");
      if (late() && !/status "\S*RUNNING/i.test(st)) { goOn(); break; }
      log(`· Kaggle: ${st.trim().split("\n").pop().slice(0, 120)} (${Math.round((Date.now() - t0) / 60000)} min)`);
    }
    if (!skipped) log(run("node", ["scripts/kaggle.mjs", "get", ks, "images"]).slice(-400));
  }
  // real video clips (Commons + stock); a fault here never stops a video
  try { await clips(slug, index, log); } catch (e) { log(`· video clips skipped: ${String(e.message).slice(0, 160)}`); }
  // index the renders as aNN
  let k = index.filter((x) => x.kind === "ai").length;
  for (const r of want) {
    const file = `${r.name}.png`;
    if (!existsSync(path.join(aiDir, file)) || index.some((x) => x.kind === "ai" && x.file === file)) continue;
    index.push({ id: `a${String(++k).padStart(2, "0")}`, file, title: r.name, desc: r.prompt.slice(0, 200), scene: r.scene, kind: "ai", w: 1536, h: 864 });
  }
  writeJson(path.join(dir, "footage/index.json"), index);
  const sheets = contactSheets(slug, index);
  log(`renders done: ${index.filter((x) => x.kind === "ai").length} AI renders, ${index.filter((x) => x.kind !== "ai").length} real photos · ${sheets} contact sheets`);
  return { ai: index.filter((x) => x.kind === "ai").length, real: index.filter((x) => x.kind !== "ai").length, sheets, skipped };
}

// numbered contact sheets: 20 thumbs (384x216) per sheet, placed with xstack (the tile filter reorders/drops frames)
export function contactSheets(slug, index) {
  const dir = dirOf(slug), cs = path.join(dir, "work/photos"), tdir = path.join(cs, "t");
  rmSync(tdir, { recursive: true, force: true }); mkdirSync(tdir, { recursive: true });
  for (const f of readdirSync(cs).filter((f) => /^contact-\d+\.jpg$/.test(f))) rmSync(path.join(cs, f));
  const list = index.filter((x) => x.kind !== "junk");
  writeJson(path.join(cs, "contact.json"), list.map((x) => x.id)); // the order on the sheets, for the free-AI plan gate
  list.forEach((x, i) => {
    const src = x.kind === "ai" ? path.join(dir, "footage/ai", x.file) : path.join(dir, "footage", x.file);
    spawnSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", `scale=384:216:force_original_aspect_ratio=decrease,pad=384:216:(ow-iw)/2:(oh-ih)/2:color=0x0b0c0e,drawtext=${font}text='${x.id}${x.clip ? " VIDEO" : ""}':x=6:y=6:fontsize=26:fontcolor=${x.kind === "ai" ? "0xc5d36a" : "white"}:box=1:boxcolor=black@0.7`, "-frames:v", "1", path.join(tdir, `t-${String(i + 1).padStart(4, "0")}.jpg`)]);
  });
  const layout = Array.from({ length: 20 }, (_, i) => `${(i % 5) * 384}_${Math.floor(i / 5) * 216}`).join("|");
  let k = 0;
  for (; k * 20 < list.length; k++) {
    const ins = [];
    for (let i = 0; i < 20; i++) { // a picture ffmpeg could not read becomes an empty tile (one bad file must not drop the whole sheet)
      const n = k * 20 + i + 1, th = path.join(tdir, `t-${String(n).padStart(4, "0")}.jpg`);
      if (n <= list.length && existsSync(th)) ins.push("-i", th); else ins.push("-f", "lavfi", "-i", "color=c=0x0b0c0e:s=384x216");
    }
    spawnSync("ffmpeg", ["-v", "error", "-y", ...ins, "-filter_complex", `xstack=inputs=20:layout=${layout}`, "-frames:v", "1", path.join(cs, `contact-${k + 1}.jpg`)]);
  }
  return k;
}
