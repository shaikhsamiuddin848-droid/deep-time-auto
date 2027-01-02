// Deep Time Auto: projects/deep-time/<slug>/edit.json → graphics/compositions/<slug>/scene-NN.html
// Generic version of projects/deep-time/megalodon/scenes.mjs (same look: graphics/assets/deep-time/dt.js on the KIT.scene shot engine).
// usage: node projects/deep-time-auto/build-scenes.mjs <slug> [NN ...]
//
// edit.json (Claude's scene plan, checked by packet.mjs):
// { "scenes": { "01": [ beat, ... ] }, "music": [["deep-haze","01"], ...], "thumbs": [ {img,l1,hl,side,era,pos,zoom,size}, x3 ], "title": {"l1","l2"} (optional) }
// beat = { t: seconds from scene start (on a sentence cue of vo/plan.json), s: picture or graphic, ...extras }
//   s: "cNNN" real photo (footage/cNNN-*.jpg) · "aNN" AI render (footage/ai/<name>.png, tagged AI RECONSTRUCTION)
//      "g:era" {era:{label,pos,left,right,title}} · "g:timeline" {timeline:[[a,b],..], hi} · "g:quote" {quote:{text,by}} · "g:num" {num} · "g:end"
//   extras on pictures: note: "CAPTION" · num: {big, unit, note, to} (left panel over the picture) · pos: "50% 20%"
// Chapter cards (LAYER I…) come from research/outline.json "chapters"; the title card closes scene 01.
import { writeFileSync, mkdirSync, readFileSync, existsSync, copyFileSync, readdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ROOT, dirOf, readJson } from "./lib.mjs";
import { moodShots } from "./stages/moods-core.mjs";

const q = JSON.stringify;
const GRADE_AI = "saturate(.92) contrast(1.1) brightness(.92)", GRADE_P = "saturate(.95) contrast(1.06) brightness(.94)";
const TONE = '<div style="position:absolute;inset:0;background:linear-gradient(0deg,rgba(11,12,14,.55),rgba(11,12,14,0) 34%),linear-gradient(180deg,rgba(11,12,14,.3),rgba(11,12,14,0) 22%)"></div>';
const BLUR_BG = "blur(34px) brightness(.32) saturate(.6)";
const BLACK = '<div style="width:1920px;height:1080px;background:#000"></div>';
const CAMS = [[{ scale: 1.03 }, { scale: 1.12 }], [{ scale: 1.11, x: 40 }, { scale: 1.11, x: -40 }], [{ scale: 1.13 }, { scale: 1.04 }], [{ scale: 1.11, x: -40 }, { scale: 1.11, x: 40 }], [{ scale: 1.05, y: 18 }, { scale: 1.12, y: -18 }]];
const I = (js, x, y, w, at = 0.4, anim = "fade", extra = {}) => ({ js, x, y, w, at, anim, ...extra });
const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const dims = (f) => { try { const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim().split(",").map(Number); return w / h; } catch { return 1.6; } };

export function buildScenes(slug, only = []) {
  const proj = dirOf(slug);
  const assets = path.join(ROOT, "graphics/assets", slug), out = path.join(ROOT, "graphics/compositions", slug);
  for (const d of [out, path.join(assets, "photo"), path.join(assets, "ai"), path.join(proj, "work")]) mkdirSync(d, { recursive: true });
  const plan = readJson(path.join(proj, "vo/plan.json")), edit = readJson(path.join(proj, "edit.json"));
  // the counting animation rounds to whole numbers: "8.4 billion" must stand still, not end on 8
  for (const b of Object.values(edit.scenes || {}).flat()) if (b.num && b.num.to !== undefined && !Number.isInteger(+b.num.to)) delete b.num.to;
  if (!plan || !edit) throw new Error("needs vo/plan.json and edit.json");
  const index = readJson(path.join(proj, "footage/index.json"), []), credits = readJson(path.join(proj, "footage/credits.json"), []);
  const outline = readJson(path.join(proj, "research/outline.json"), {}), pub = readJson(path.join(proj, "publish.json"), {});
  const chapters = outline.chapters || {}, chapterNo = Object.fromEntries(Object.keys(chapters).sort().map((n, i) => [n, i + 1]));
  const keys = Object.keys(plan).sort(), last = keys.at(-1);

  // media: id → file under /assets/<slug>/, aspect, credit line
  const media = {}, aspect = {}, creditOf = {}, kind = {}, clip = {};
  for (const x of index) {
    const src = x.kind === "ai" ? path.join(proj, "footage/ai", x.file) : path.join(proj, "footage", x.file);
    if (!existsSync(src)) continue;
    const sub = x.kind === "ai" ? "ai" : "photo", dst = path.join(assets, sub, x.file);
    if (!existsSync(dst)) copyFileSync(src, dst);
    media[x.id] = `${sub}/${x.file}`; kind[x.id] = x.kind || "real";
    if (x.clip && existsSync(path.join(proj, "footage", x.clip))) clip[x.id] = { file: x.clip, dur: +x.dur || 0, stock: !!x.stock };
    aspect[x.id] = x.w && x.h ? x.w / x.h : dims(dst);
    const c = credits.find((c) => c.file === x.file);
    if (c && x.kind !== "ai") creditOf[x.id] = `${/^unknown$|^$/i.test(c.author.trim()) ? "WIKIMEDIA COMMONS" : c.author.replace(/^(Image|Photo) (by|created by) /i, "").replace(/\s*\(.*?\)\s*/g, " ").replace(/,? using .*/i, "").replace(/\s+/g, " ").trim().slice(0, 36)} · ${c.license}`.toUpperCase();
  }
  const BASE = `/assets/${slug}/`;
  const framed = (id) => { const r = aspect[id] || 1, W = 1600, H = 880; const w = Math.round(Math.min(W, H * r)), h = Math.round(w / r);
    return `<div style="position:absolute;left:${(1920 - w) / 2}px;top:${(1080 - h) / 2 - 6}px;width:${w}px;height:${h}px;outline:2px solid rgba(236,230,217,.75);outline-offset:10px;box-shadow:0 30px 80px rgba(0,0,0,.8);background:url(${BASE}${media[id]}) center/contain no-repeat #111"></div>`; };
  const stats = { real: 0, ai: 0, g: 0, stock: 0, clips: 0, moods: 0, warn: [], used: new Set(), uses: {} };
  let camI = 0;

  const graphic = (b) => {
    const items = [];
    if (b.s === "g:era") {
      const e = b.era || {};
      items.push(I(`DT.era(${q(e.label || "")},${Math.max(0, Math.min(1, +e.pos || 0.5))},{left:${q(e.left || "OLDER")},right:${q(e.right || "TODAY")}})`, 0, 860, 1920, 0.5, "fade"));
      if (e.title) items.push(I(`DT.title(${q(e.title)},${q(e.sub || "")},{size:92})`, 0, 330, 1920, 0.6, "fade"));
    } else if (b.s === "g:timeline") items.push(I(`DT.timeline(${q((b.timeline || []).map(([a, c]) => [String(a), String(c)]))},{hi:${+b.hi || 0}})`, 210, 380, 1500, 0.4, "up"));
    else if (b.s === "g:quote") items.push(I(q(`<div style="width:1500px;text-align:center"><div style="font-family:Cinzel,Georgia,serif;font-size:96px;line-height:.6;color:#c5d36a">“</div><div style="font-family:'IBM Plex Sans',Arial,sans-serif;font-size:56px;line-height:1.3;color:#ece6d9">${esc(b.quote?.text)}</div><div style="font-family:'IBM Plex Mono',monospace;font-size:26px;letter-spacing:.24em;color:#c5d36a;margin-top:34px">${esc(b.quote?.by || "")}</div></div>`), 210, 300, 1500, 0.4, "up"));
    else if (b.s === "g:num") { const n = b.num || {}; items.push(I(`DT.num(${q(n.to ? '<span class="num">0</span>' : n.big || "")},${q(n.unit || "")},{note:${q(n.note || "")}})`, 0, 330, 1920, 0.4, "up", n.to ? { count: { to: +n.to, dur: 1.4 } } : {})); }
    else if (b.s === "g:end") {
      items.push(I(`'<div style="width:1920px;display:flex;justify-content:center;white-space:nowrap">'+DT.mark({size:1})+'</div>'`, 0, 250, 1920, 0.6, "fade"));
      items.push(I(`'<div style="width:1920px;text-align:center;font-family:IBM Plex Mono;font-size:30px;letter-spacing:.3em;color:#c5d36a">SUBSCRIBE FOR THE NEXT DISCOVERY</div>'`, 0, 820, 1920, 1.6, "fade"));
    }
    return { fill: "#0b0c0e", overJs: "DT.page()", cam: [{ scale: 1.0 }, { scale: 1.035 }], tr: "fade", items };
  };
  const picture = (id, b, i, d) => {
    const s = { tr: "cut", items: [] };
    // a video clip moves by itself; a shot longer than the clip (or with a scan over it) shows the clip's still instead
    const v = clip[id], moves = v && !b.scan && d + 0.45 <= v.dur;
    if (moves) { mkdirSync(path.join(assets, "clips"), { recursive: true }); const to = path.join(assets, "clips", v.file); if (!existsSync(to)) copyFileSync(path.join(proj, "footage", v.file), to);
      s.video = { src: v.file, start: 0, zoom: [1, 1.03] }; s.over = ""; s.cam = [{ scale: 1 }, { scale: 1 }]; stats.clips++; }
    else if (v) stats.warn.push(`${id}: shot of ${d}s is longer than the clip (${v.dur}s), its still is shown`);
    if (moves) {} else if (kind[id] !== "ai" && (aspect[id] || 1.6) < 1.45) { // portrait / square: framed over its own blurred copy
      s.img = media[id]; s.imgFilter = BLUR_BG; s.over = framed(id) + TONE; s.cam = i % 2 ? [{ scale: 1.0 }, { scale: 1.06 }] : [{ scale: 1.06 }, { scale: 1.0 }];
    } else { s.img = media[id]; s.imgFilter = kind[id] === "ai" ? GRADE_AI : GRADE_P; s.over = TONE; s.cam = CAMS[camI++ % CAMS.length]; if (b.pos) s.imgPos = b.pos; }
    if (kind[id] === "ai") s.items.push(I(`DT.recon()`, 1560, 40, null, 0.3, "fade"));
    else if (creditOf[id]) s.items.push(I(`DT.credit(${q(creditOf[id])})`, Math.max(40, 1880 - 11.5 * creditOf[id].length), 40, null, 0.4, "fade"));
    if (b.note) s.items.push(I(`DT.note(${q(String(b.note).toUpperCase())},{size:32})`, 120, 880, null, 0.8, "up"));
    if (b.num) {
      const n = b.num, big = n.to ? '<span class="num">0</span>' : n.big || "";
      s.items.push({ js: q('<div style="position:absolute;left:0;top:0;width:1920px;height:1080px;background:linear-gradient(90deg,rgba(11,12,14,.82) 0%,rgba(11,12,14,.5) 40%,rgba(11,12,14,0) 66%)"></div>'), x: 0, y: 0, w: 1920, at: 0.3, anim: "fade", dur: 0.5 });
      s.items.push(I(`DT.num(${q(big)},${q(n.unit || "")},{align:"left",size:${String(n.big || "").length > 8 ? 150 : 200},note:${q(n.note || "")}})`, 140, 330, 1100, 0.5, "up", n.to ? { count: { to: +n.to, dur: 1.4 } } : {}));
    }
    return s;
  };

  function build(n) {
    const beats = edit.scenes[n] || [], total = plan[n].sceneSeconds, shots = [];
    if (!beats.length) { stats.warn.push(`${n}: no shots`); return { total, shots: [{ d: total, fill: "#0b0c0e", items: [] }] }; }
    beats.forEach((b, i) => {
      const end = i < beats.length - 1 ? beats[i + 1].t : total, d = +(end - b.t).toFixed(2);
      if (d < 2.5) stats.warn.push(`${n}@${b.t}: very short shot ${d}s`);
      if (d > 10) stats.warn.push(`${n}@${b.t}: long shot ${d}s`);
      let s;
      if (b.s.startsWith("g:")) { s = graphic(b); stats.g += d; }
      else if (!media[b.s]) { stats.warn.push(`${n}@${b.t}: missing picture ${b.s}`); s = graphic({ s: "g:page" }); stats.g += d; }
      else {
        s = picture(b.s, b, i, d); stats.used.add(b.s); stats.uses[b.s] = (stats.uses[b.s] || 0) + 1;
        if (kind[b.s] === "ai") stats.ai += d; else if (clip[b.s]?.stock) stats.stock += d; else stats.real += d;
        if (i > 0 && beats[i - 1].s === b.s) stats.warn.push(`${n}@${b.t}: same picture twice in a row`);
      }
      shots.push({ d, ...s });
    });
    // chapter card over the first ≥ 6 s of a chapter scene
    stats.moods += moodShots(shots, beats);
    if (chapters[n]) {
      const f = shots[0], out = Math.min(4.6, f.d - 0.4);
      if (f.d < 5) stats.warn.push(`${n}: first shot under 5 s for the chapter card`);
      f.items.push({ js: q('<div style="position:absolute;left:0;top:0;width:1920px;height:1080px;background:linear-gradient(180deg,rgba(11,12,14,.35),rgba(11,12,14,.85) 32%,rgba(11,12,14,.85) 68%,rgba(11,12,14,.35))"></div>'), x: 0, y: 0, w: 1920, at: 0.4, anim: "fade", dur: 0.9, out, z: 39 });
      f.items.push(I(`DT.layer(${chapterNo[n]},${q(chapters[n])})`, 0, 390, 1920, 0.6, "fade", { dur: 1.0, out, z: 40 }));
    }
    if (n === "01") { // title card on the last shot of the cold open
      const L = shots[shots.length - 1], tt = edit.title || splitTitle(pub.title || slug);
      L.items.push({ js: q('<div style="position:absolute;left:0;top:0;width:1920px;height:1080px;background:rgba(11,12,14,.55)"></div>'), x: 0, y: 0, w: 1920, at: 0.3, anim: "fade", dur: 1.0, z: 39 });
      L.items.push(I(`DT.title(${q(String(tt.l1).toUpperCase())},${q(String(tt.l2 || "").toUpperCase())})`, 0, 400, 1920, 0.5, "fade", { dur: 1.2, z: 40 }));
    }
    if (n === last && !beats.some((b) => b.s === "g:end")) stats.warn.push(`${n}: no g:end card at the end`);
    shots.forEach((s, k) => { if (k % 3 === 1 && s.tr === "cut") s.tr = "fade"; });
    shots[0].items.unshift({ js: q(BLACK), x: 0, y: 0, w: 1920, at: 0, anim: "none", move: { at: 0.02, to: { opacity: 0 }, dur: 0.9 }, z: 50 });
    return { total, shots };
  }
  const shotJs = (s) => {
    const { overJs, items, ...rest } = s;
    let o = JSON.stringify(rest);
    o = o.slice(0, -1) + (overJs ? `,"over":${overJs}` : "");
    return `${o},"items":[${items.map(({ js, ...it }) => `{"html":${js},${JSON.stringify(it).slice(1)}`).join(",")}]}`;
  };
  const html = (n, { total, shots }) => `<!doctype html>
<!-- Deep Time: ${slug}, scene ${n}. Generated by projects/deep-time-auto/build-scenes.mjs from edit.json (edit there, then re-run). -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600&family=IBM+Plex+Sans:wght@500;700&family=IBM+Plex+Mono:wght@400;500&display=block" rel="stylesheet" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <script src="../../assets/explainer/kit.js"></script>
    <script src="../../assets/deep-time/dt.js"></script>
    <style>* { margin: 0; padding: 0; box-sizing: border-box; } html, body { width: 1920px; height: 1080px; overflow: hidden; background: #000; }
      #scene-${n} { position: relative; width: 1920px; height: 1080px; overflow: hidden; background: #0b0c0e; }
      #scene-${n}::after { content: ""; position: absolute; inset: 0; z-index: 60; pointer-events: none; opacity: .07; mix-blend-mode: overlay;
        background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23g)'/></svg>"); }</style>
  </head>
  <body>
    <div id="scene-${n}" data-composition-id="scene-${n}" data-video="${slug}" data-start="0" data-duration="${total}" data-width="1920" data-height="1080" data-fps="30"></div>
    <script>
      document.head.insertAdjacentHTML("beforeend", "<style>" + DT.gradeCSS("scene-${n}") + "</style>");
KIT.scene("scene-${n}", [
${shots.map(shotJs).join(",\n")}
], { fadeOut: ${n === last} });
    </script>
  </body>
</html>
`;
  const lines = [];
  if (keys.length && !only.length) for (const f of readdirSync(out)) if (/^scene-\d\d\.html$/.test(f) && !keys.includes(f.slice(6, 8))) rmSync(path.join(out, f)); // scenes no longer in the plan: else they are rendered after the ending
  for (const n of keys) {
    const b = build(n);
    lines.push(`${n}: ${b.shots.length} shots / ${b.total}s (avg ${(b.total / b.shots.length).toFixed(1)}s)`);
    if (only.length && !only.includes(n)) continue;
    writeFileSync(path.join(out, `scene-${n}.html`), html(n, b));
  }
  for (const [id, k] of Object.entries(stats.uses)) if (k > 3) stats.warn.push(`${id} used ${k} times`);
  const all = stats.real + stats.ai + stats.g + stats.stock || 1;
  const realPct = Math.round((100 * stats.real) / all), aiPct = Math.round((100 * stats.ai) / all), stockPct = Math.round((100 * stats.stock) / all), gPct = 100 - realPct - aiPct - stockPct;
  const shotsN = keys.reduce((a, n) => a + (edit.scenes[n] || []).length, 0), mins = (keys.reduce((a, n) => a + plan[n].sceneSeconds, 0) / 60).toFixed(1);
  const summary = `${shotsN} shots · ${mins} min · real ${realPct}% · AI ${aiPct}% · graphics ${gPct}%${stockPct ? ` · stock ${stockPct}%` : ""}${stats.clips ? ` · ${stats.clips} video clips` : ""}${stats.moods ? ` · ${stats.moods} mood shots` : ""} (real ≥ 33% required)`;
  writeFileSync(path.join(proj, "work/build-scenes.txt"), [summary, ...lines, ...stats.warn.map((w) => "⚠ " + w)].join("\n") + "\n");
  return { summary, lines, warn: [...new Set(stats.warn)], realPct, aiPct, used: [...stats.used] };
}
export function splitTitle(t) { // "We Were Wrong About Megalodon" → WE WERE WRONG / ABOUT MEGALODON
  const w = String(t).split(/\s+/); const k = Math.ceil(w.length / 2);
  return { l1: w.slice(0, k).join(" "), l2: w.slice(k).join(" ") };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const [slug, ...only] = process.argv.slice(2);
  const b = buildScenes(slug, only);
  console.log(b.lines.join("\n")); console.log(b.summary);
  if (b.warn.length) console.log("⚠ " + b.warn.join("\n⚠ "));
}
