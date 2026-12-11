// Publishing helpers for faceless explainer videos (used by scripts/explainer.mjs):
//   ensureIntro(c)          render the channel's intro sting once (profile.brand.introComposition → introVideo)
//   introFor(c)             path of the intro mp4 to prepend as scene-00, or null when the channel has none
//   describe(c)             output/<channel>/<video>.description.txt: title, hook, chapters, sources, credits, tags
//   thumbnail(c)            projects/<channel>/<video>/thumbnail.json → output/<channel>/<video>.thumb-N.jpg (1280x720)
//
// Optional per-video overrides in projects/<channel>/<video>/publish.json:
//   { "title": "...", "hook": "...", "tags": ["..."], "titleIdeas": ["..."] }
// Channel defaults in channels/<channel>/profile.json → "publish": { "disclaimer", "tags", "hashtags", "footer" }
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, copyFileSync, rmSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const rel = (p) => path.relative(root, p).replace(/\\/g, "/");
const HF = "npx -y hyperframes@0.9.52";
const sh = (cmd, cwd = root) => spawnSync(cmd, { cwd, encoding: "utf8", shell: true });
const ff = (args) => {
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.slice(-300)}`);
};
const probe = (f) => Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }).stdout.trim());
const readJson = (f, d = {}) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : d);
const outDir = (c) => path.join(root, c.profile.outputDir || `output/${c.channel}`);

// render one composition file (relative to graphics/) to an mp4
function renderComp(comp, out, quality = "delivery") {
  mkdirSync(path.dirname(out), { recursive: true });
  const r = sh(`${HF} render -c "${comp}" -o "${out}" --format mp4 --quality ${quality} --quiet`, path.join(root, "graphics"));
  if (!existsSync(out)) throw new Error(`render of ${comp} failed: ${(r.stderr || r.stdout || "").slice(-400)}`);
}

// ---------------------------------------------------------------- intro
export function introFor(c) {
  const b = c.profile.brand || {};
  if (!b.introVideo) return null;
  return path.join(root, "channels", c.channel, b.introVideo);
}
export function ensureIntro(c) {
  const b = c.profile.brand || {};
  const mp4 = introFor(c);
  if (!mp4) return null;
  const comp = b.introComposition ? path.join(root, b.introComposition) : null;
  const stale = comp && existsSync(comp) && (!existsSync(mp4) || statSync(comp).mtimeMs > statSync(mp4).mtimeMs);
  if (stale) {
    console.log(`… rendering channel intro ${rel(comp)}`);
    renderComp(path.relative(path.join(root, "graphics"), comp).replace(/\\/g, "/"), mp4);
  }
  if (!existsSync(mp4)) { console.log(`⚠ intro ${rel(mp4)} missing and no introComposition to render it from; skipping intro`); return null; }
  return mp4;
}

// ---------------------------------------------------------------- describe
// which work dir holds the final scene renders: delivery, else the newest one with joined.mp4
function workDir(c) {
  const w = path.join(c.dir, "work");
  if (existsSync(path.join(w, "delivery", "joined.mp4"))) return path.join(w, "delivery");
  const dirs = existsSync(w) ? readdirSync(w).map((d) => path.join(w, d)).filter((d) => existsSync(path.join(d, "joined.mp4"))) : [];
  dirs.sort((a, b) => statSync(path.join(b, "joined.mp4")).mtimeMs - statSync(path.join(a, "joined.mp4")).mtimeMs);
  return dirs[0] || null;
}
const clock = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// spoken forms back to written ones for the description text
const unspeak = (t) => t.replace(/\b([A-Z])\.(?=[A-Z]\.)/g, "$1").replace(/\b([A-Z])\.(?=\s|,|$)/g, "$1").replace(/\bA\.I\b/g, "AI");

export function describe(c, opts = {}) {
  const pub = readJson(path.join(c.dir, "publish.json"));
  const P = c.profile.publish || {};
  const script = existsSync(path.join(c.dir, "script.md")) ? readFileSync(path.join(c.dir, "script.md"), "utf8").replace(/\r/g, "") : "";
  const title = pub.title || (script.match(/^#\s+(.+)$/m)?.[1] || c.video).replace(/\s*\((long|short) version\)\s*$/i, "").trim();

  // hook: publish.json, else the first two sentences of the cold open
  const vo = existsSync(path.join(c.dir, "voiceover-ai.txt")) ? readFileSync(path.join(c.dir, "voiceover-ai.txt"), "utf8").replace(/\r/g, "").trim().split(/\n\s*\n/) : [];
  const hook = pub.hook || unspeak((vo[0] || "").split(/(?<=[.?!])\s+/).slice(0, 3).join(" "));

  // chapters from the rendered scene lengths + "## Scene N: Title" headings
  const titles = {};
  for (const m of script.matchAll(/^##\s+Scene\s+(\d+)\s*:\s*(.+)$/gm)) titles[String(m[1]).padStart(2, "0")] = cap(m[2].trim());
  const wd = workDir(c);
  const chapters = [];
  if (wd) {
    let t = 0;
    const files = readdirSync(wd).filter((f) => /^scene-\d\d\.mp4$/.test(f)).sort();
    for (const f of files) {
      const n = f.slice(6, 8), d = probe(path.join(wd, f));
      if (n === "00") { t += d; continue; } // the channel intro belongs to the first chapter
      const label = titles[n] || `Part ${Number(n)}`;
      const prev = chapters.at(-1);
      // YouTube: first chapter at 0:00, every chapter ≥ 10 s → fold short scenes into the previous one
      if (prev && d < 10) { prev.end = t + d; t += d; continue; }
      chapters.push({ start: chapters.length ? t : 0, end: t + d, label });
      t += d;
    }
  }

  // sources = every URL in the script's Sources section
  const srcBlock = script.split(/^##\s+Sources.*$/m)[1] || "";
  const sources = [...srcBlock.matchAll(/^-\s+(.+)$/gm)].map((m) => m[1].trim()).filter((s) => /https?:\/\//.test(s));

  // credits: music line + footage credits
  const credits = [];
  if (c.profile.music?.credit) credits.push(c.profile.music.credit);
  const cf = path.join(c.dir, "clips", "CREDITS.txt");
  if (existsSync(cf)) {
    const lines = readFileSync(cf, "utf8").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
    const rows = lines.filter((l) => /^\S+\.(mp4|mov|webm|jpg|png)\s/i.test(l) && /https?:\/\//.test(l)).map((l) => {
      const m = l.match(/"([^"]+)"\s+(.+?)\s+(https?:\/\/\S+)/);
      return m ? `"${m[1]}" by ${m[2]} – ${m[3]}` : l.replace(/^\S+\.mp4\s+/, "");
    });
    if (rows.length) credits.push(`Stock footage (Pexels, free licence):\n${rows.join("\n")}`);
  }
  // archive / official media logged by `npm run archive -- get` (or by hand) in footage/credits.json
  const fj = path.join(c.dir, "footage", "credits.json");
  if (existsSync(fj)) {
    const rows = readJson(fj, []).filter((r) => r && r.author).map((r) => `${String(r.title || r.file).replace(/\.(png|jpe?g|webm|mp4)$/i, "")} – ${r.author} – ${r.license}${r.page ? ` – ${r.page}` : ""}`);
    if (rows.length) credits.push(`Images and video:\n${rows.join("\n")}`);
  }

  const tags = [...new Set([...(pub.tags || []), ...(P.tags || [])])];
  const hashtags = (pub.hashtags || P.hashtags || []).join(" ");
  const text = [
    title, "",
    hook, "",
    P.disclaimer || "",
    chapters.length >= 3 ? `\nChapters:\n${chapters.map((ch) => `${clock(ch.start)} ${ch.label}`).join("\n")}` : "",
    sources.length ? `\nSources:\n${sources.map((s) => `- ${s}`).join("\n")}` : "",
    credits.length ? `\nCredits:\n${credits.join("\n")}` : "",
    P.footer ? `\n${P.footer}` : "",
    hashtags ? `\n${hashtags}` : "",
  ].filter((x, i, a) => !(x === "" && a[i - 1] === "")).join("\n").replace(/\n{3,}/g, "\n\n").trim()
    // YouTube rejects angle brackets in descriptions
    .replace(/\s*>\s*/g, " over ").replace(/\s*<\s*/g, " under ").replace(/ {2,}/g, " ");

  const tagLine = tags.join(", ");
  const file = path.join(outDir(c), `${c.video}.description.txt`);
  mkdirSync(path.dirname(file), { recursive: true });
  const ideas = pub.titleIdeas?.length ? `\n\n----- other title ideas -----\n${pub.titleIdeas.join("\n")}` : "";
  writeFileSync(file, `${text}\n\n----- tags (paste into YouTube Studio → Tags, max 500 chars) -----\n${tagLine.slice(0, 500)}${ideas}\n`, "utf8");
  if (!opts.quiet) console.log(`✓ ${rel(file)}  (${chapters.length} chapters, ${sources.length} sources, ${tags.length} tags)`);
  if (title.length > 100) console.log(`⚠ title is ${title.length} chars; YouTube allows 100`);
  if (text.length > 5000) console.log(`⚠ description is ${text.length} chars; YouTube allows 5000. Shorten the sources in script.md or the hook.`);
  return file;
}

// ---------------------------------------------------------------- thumbnail
// thumbnail.json: { "variants": [ { "bg": "boardroom" | "#hex", "bgOpts": {}, "burst": "#e4a92a",
//   "text": ["LINE 1", "LINE 2"], "hl": 1, "textColor": "#fbf5e6", "hlColor": "#e4a92a",
//   "character": { "kit": "jensen", "pose": "box", "mood": "sad", "flip": false, ...kit options },
//   "badge": "-$1T", "badgeColor": "#c8102e", "stamp": "RESIGNED", "arrow": true, "prop": "chip" | "flagCN" | ... } ] }
export function thumbnail(c, opts = {}) {
  const specFile = path.join(c.dir, "thumbnail.json");
  if (!existsSync(specFile)) throw new Error(`No ${rel(specFile)}. Write one (see scripts/publish-kit.mjs) or run: npm run explainer -- thumbnail ${c.channel}/${c.video} --init`);
  const spec = readJson(specFile);
  const variants = spec.variants || [spec];
  const compDir = path.join(root, "graphics", "compositions", c.video);
  mkdirSync(compDir, { recursive: true });
  const n = variants.length;
  const html = `<!doctype html>
<!-- ${c.profile.displayName}: ${c.video} thumbnails (${n}). GENERATED by npm run explainer -- thumbnail from projects/${c.channel}/${c.video}/thumbnail.json. Edit that file, not this one. -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <link href="https://fonts.googleapis.com/css2?family=Special+Elite&family=Patrick+Hand&family=Permanent+Marker&display=block" rel="stylesheet" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <script src="../../assets/explainer/kit.js"></script>
    <script src="../../assets/explainer/thumb.js"></script>
    <style>* { margin: 0; padding: 0; box-sizing: border-box; } html, body { width: 1920px; height: 1080px; overflow: hidden; background: #000; }
      #thumbs { position: relative; width: 1920px; height: 1080px; overflow: hidden; background: #000; }</style>
  </head>
  <body>
    <div id="thumbs" data-composition-id="thumbs" data-video="${c.video}" data-start="0" data-duration="${n}" data-width="1920" data-height="1080" data-fps="30"></div>
    <script>
      KIT.thumbs("thumbs", ${JSON.stringify(variants)});
    </script>
  </body>
</html>
`;
  const comp = path.join(compDir, "thumbnails.html");
  writeFileSync(comp, html);
  const tmp = path.join(c.dir, "work", "thumbs.mp4");
  console.log(`… rendering ${n} thumbnail variant(s)`);
  renderComp(`compositions/${c.video}/thumbnails.html`, tmp, "delivery");
  const outs = [];
  for (let i = 0; i < n; i++) {
    const out = path.join(outDir(c), `${c.video}.thumb-${i + 1}.jpg`);
    ff(["-ss", String(i + 0.5), "-i", tmp, "-frames:v", "1", "-vf", "scale=1280:720:flags=lanczos", "-q:v", "2", out]);
    outs.push(out);
    console.log(`✓ ${rel(out)}`);
  }
  if (!opts.keep) rmSync(tmp, { force: true });
  return outs;
}

// starter thumbnail.json from the script title
export function initThumbnail(c) {
  const f = path.join(c.dir, "thumbnail.json");
  if (existsSync(f)) return console.log(`· ${rel(f)} already exists`);
  const spec = { variants: [
    { bg: "newsdesk", burst: "#e4a92a", text: ["BIG", "QUESTION?"], hl: 1, character: { kit: "narrator", pose: "shrug", mood: "wow" }, badge: "$?", arrow: true },
    { bg: "#1c2233", burst: "#c8102e", text: ["WHAT", "HAPPENED?"], hl: 1, character: { kit: "narrator", pose: "point", mood: "wow" }, stamp: "EXPLAINED" },
  ] };
  writeFileSync(f, JSON.stringify(spec, null, 2) + "\n");
  console.log(`✓ ${rel(f)} (starter: edit the text and character, then run thumbnail again)`);
}
