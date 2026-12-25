// Stage "finish": YouTube description (< 5,000 characters: hook, AI disclosure, chapters, sources, short credits, footer, hashtags)
// + the FULL photo credit list as pinned-comment files (≤ 9,500 characters each) + 3 thumbnails (edit.json "thumbs", Deep Time thumb.html).
// → output/deep-time/<slug>.description.txt, <slug>.credits-comment-N.txt, <slug>.thumb-1..3.jpg
import { writeFileSync, existsSync, readdirSync, rmSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ROOT, OUT, logTo, dirOf, readJson, profile } from "../lib.mjs";
import { isStock, stockLine } from "./clips-core.mjs";
import { buildScenes } from "../build-scenes.mjs";

const TRACKS = { "deep-haze": "Deep Haze", "the-descent": "The Descent", "dreams-become-real": "Dreams Become Real", "dark-fog": "Dark Fog", "ossuary-1": "Ossuary 1 - A Beginning", main: "Deep Haze" };
const ts = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
const title = (s) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export default async function finish(slug) {
  const log = logTo(slug, "finish"), dir = dirOf(slug), prof = profile();
  mkdirSync(OUT, { recursive: true });
  const pub = readJson(path.join(dir, "publish.json"), {}), plan = readJson(path.join(dir, "vo/plan.json"));
  const outline = readJson(path.join(dir, "research/outline.json"), {}), edit = readJson(path.join(dir, "edit.json"), {});
  const index = readJson(path.join(dir, "footage/index.json"), []), credits = readJson(path.join(dir, "footage/credits.json"), []);
  const used = new Set(buildScenes(slug).used);
  const usedReal = index.filter((x) => x.kind !== "ai" && used.has(x.id)), usedAi = index.filter((x) => x.kind === "ai" && used.has(x.id));
  // chapters: 0:00 + every chapter card (scene start times)
  const start = {}; let acc = 0; for (const n of Object.keys(plan).sort()) { start[n] = acc; acc += plan[n].sceneSeconds; }
  const sc1 = (outline.scenes || [])[0]?.title || "The Cold Open";
  const chapters = [`0:00 ${sc1}`, ...Object.entries(outline.chapters || {}).sort().map(([n, name]) => `${ts(start[n] || 0)} ${title(name)}`)];
  // credits (short here, full list in the pinned comments)
  const rows = usedReal.map((x) => credits.find((c) => c.file === x.file)).filter(Boolean);
  const free = rows.filter((c) => !isStock(c)), nClips = free.filter((c) => c.clip).length;
  const authors = new Set(free.map((c) => c.author)), lics = [...new Set(free.map((c) => c.license))].slice(0, 6);
  const tracks = [...new Set((edit.music || []).map((m) => m[0]))];
  const music = `Music: ${(tracks.length ? tracks : ["deep-haze"]).map((t) => `"${TRACKS[t] || t}"`).join(", ")} by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0 (creativecommons.org/licenses/by/4.0/)`;
  const disclaimer = usedAi.length ? prof.publish?.disclaimer || "Scenes of the distant past are AI reconstructions." : "Every picture in this video is a real photo, map or illustration from the credited sources; diagrams are simplified.";
  const p = prof.publish || {};
  const sources = (pub.sources || []).map((s) => `- ${s}`);
  const build = (srcLines) => [
    pub.title, "", pub.hook, "", disclaimer, "", "Chapters:", ...chapters, "", "Sources:", ...srcLines, "",
    "Credits:", music, `${nClips ? "Photos + clips" : "Photos"}: ${free.length - nClips} real photos${nClips ? ` and ${nClips} video clips` : ""} from Wikimedia Commons by ${authors.size} photographers and institutions (${lics.join(", ")}); full list with links in the pinned comment.`, ...(stockLine(rows) ? [stockLine(rows)] : []),
    ...(usedAi.length ? [`AI reconstructions (${usedAi.length} stills, tagged on screen): FLUX on Kaggle, based on the papers above. No real person is AI-generated.`] : []), "",
    p.footer || "DEEP TIME: the Earth you never knew.", "", (p.hashtags || ["#DeepTime"]).join(" "),
  ].join("\n");
  let body = build(sources), k = sources.length;
  while (body.length > 4900 && k > 3) body = build([...sources.slice(0, --k), `- and ${sources.length - k} more papers (see the pinned comment)`]);
  const tags = [...new Set([...(pub.tags || []), ...(p.tags || [])])].join(", ");
  writeFileSync(path.join(OUT, `${slug}.description.txt`), `${body}\n\n----- tags (YouTube Studio → Tags) -----\n${tags}\n\n----- tick in YouTube Studio -----\n${usedAi.length ? "Altered or synthetic content: YES (realistic AI reconstructions)" : "Altered or synthetic content: no"}\n`);
  // pinned-comment credit files (YouTube comments allow 10,000 characters)
  for (const f of readdirSync(OUT).filter((f) => f.startsWith(`${slug}.credits-comment-`))) rmSync(path.join(OUT, f));
  const lines = rows.map((c) => `${c.title.replace(/\.[a-z]{3,4}$/i, "")} – ${c.author} – ${c.license} – ${c.page}`);
  if (k < sources.length) lines.unshift("Sources (all):", ...(pub.sources || []), "", "Image credits:");
  const parts = []; let cur = [];
  for (const l of lines) { if ([...cur, l].join("\n").length > 9300) { parts.push(cur); cur = []; } cur.push(l); }
  if (cur.length) parts.push(cur);
  parts.forEach((ls, i) => writeFileSync(path.join(OUT, `${slug}.credits-comment-${i + 1}.txt`), `Image credits (Wikimedia Commons, free licences): (${i + 1}/${parts.length})\n${ls.join("\n")}\n`));
  log(`description: ${body.length} chars · ${chapters.length} chapters · ${rows.length} photos by ${authors.size} authors in ${parts.length} pinned comment(s) · ${usedAi.length} AI stills`);
  // thumbnails
  const chrome = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium-browser"].find(existsSync);
  const u = (f) => "file:///" + f.split(path.sep).join("/").replace(/^\//, "");
  const tmp = path.join(process.env.TEMP || "/tmp", "dt-auto-thumb");
  const thumbs = (edit.thumbs || []).slice(0, 3);
  if (!thumbs.length) log("⚠ no thumbs in edit.json: Claude adds 3 (2–4 words that do not repeat the title)");
  if (!chrome && thumbs.length) log("⚠ no Chrome found: thumbnails not made");
  else thumbs.forEach((v, i) => {
    const x = index.find((y) => y.id === v.img); if (!x) return log(`✗ thumb ${i + 1}: no picture ${v.img}`);
    const img = x.kind === "ai" ? path.join(dir, "footage/ai", x.file) : path.join(dir, "footage", x.file);
    const png = tmp + ".png", out = path.join(OUT, `${slug}.thumb-${i + 1}.jpg`);
    const params = { side: "left", ...v, img: u(img) };
    shoot(chrome, png, ["--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", `--user-data-dir=${tmp}-profile`, "--allow-file-access-from-files", "--virtual-time-budget=6000", "--window-size=1280,720", `--screenshot=${png}`, u(path.join(ROOT, "graphics/compositions/deep-time-brand/thumb.html")) + "?" + new URLSearchParams(params)]);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-q:v", "2", out]);
    log(`✓ thumbnail ${i + 1}: "${v.l1 || ""} ${v.hl || ""}" (title: ${pub.title})`);
  });
  return { descriptionChars: body.length, chapters: chapters.length, pinnedComments: parts.length, thumbs: thumbs.length };
}

// Chrome sometimes writes the picture but never exits (this stopped a finished video for 50 minutes): 90 s per try, 3 tries
function shoot(chrome, png, args) {
  for (let i = 1; ; i++) {
    rmSync(png, { force: true });
    try { execFileSync(chrome, args, { stdio: "ignore", timeout: 90000, killSignal: "SIGKILL" }); } catch (e) { if (i >= 3 && !existsSync(png)) throw e; }
    if (existsSync(png)) return;
    if (i >= 3) throw new Error("Chrome made no thumbnail picture");
  }
}
