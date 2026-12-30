// Stage "photos": REAL material from Wikimedia Commons for every scene's search phrases (from Claude's script answer) + the topic's own
// photoQueries → licence check (CC / PD only, no NC/ND) → 1280 px JPG via the en.wikipedia imageinfo API, downloaded with curl
// → footage/cNNN-*.jpg, footage/credits.json, footage/index.json (id, title, description, query, scene).
// Lessons from Strange Earth: search hits include same-name places and junk (Claude marks them at the plan gate), and Wikimedia throttles
// bulk downloads (~600 KB/min once it notices): small thumbs, a pause per file, a long back-off on 429, and the stage can resume.
import { writeFileSync, existsSync, mkdirSync, statSync, rmSync, renameSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { dirOf, topicOf, readJson, writeJson, curl, wikiApi, logTo, sleep } from "../lib.mjs";

const MAX = 140, BUDGET_MIN = 80; // photos, minutes (a slow run keeps what it has; "Run again" continues)
const SKIP = /logo|flag of|coat of arms|\bicon\b|signature|seal of|stamp|banknote|coin|locator|\.svg|poster|cover|screenshot|diagram of|chart|graph|table|text page|title page/i;
const STOP = new Set("the and for with from into over under about after before million years ago their this that what when where which near fossil fossils photo image view".split(" "));
const strip = (h) => String(h || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const keyWords = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !STOP.has(w));

// too exact phrases ("J Thomson 1871 tillite Islay Scotland") find nothing: try the same words with one less, down to two
// (never a person's name alone: "J Thomson" brings other people of that name; the last two words only with a place or name in them, "aerial view" is anything)
const cap = (w) => /^\p{Lu}/u.test(w);
const shorter = (q) => {
  const w = String(q).replace(/\b(1[5-9]|20)\d\d\b/g, "").split(/\s+/).filter(Boolean), out = [];
  for (let n = w.length - 1; n >= 2 && out.length < 4; n--) if (!w.slice(0, n).every(cap)) out.push(w.slice(0, n).join(" "));
  const end = w.slice(-2); if (w.length > 2 && end.some(cap)) out.push(end.join(" "));
  return out;
};
const NOT_PICTURES = /\b(logo|narrator|microphone|render|intro|outro|title card)\b/i; // phrases about the video itself, not about its subject
// one photographer's series ("Tillite (Elatina Formation …) 1…40") filled Snowball Earth with the same cliff: five of a kind are enough
const SERIES = 5, kin = (title) => title.replace(/^File:/, "").replace(/\.[^.]+$/, "").toLowerCase().replace(/[^\p{L}]+/gu, " ").trim().slice(0, 32);

export default async function photos(slug) {
  const t = topicOf(slug), dir = dirOf(slug), log = logTo(slug, "photos"), t0 = Date.now();
  const foot = path.join(dir, "footage"); mkdirSync(foot, { recursive: true });
  const outline = readJson(path.join(dir, "research/outline.json"), { scenes: [] });
  const Q = [...(t.photoQueries || [])].map((q) => [q, 0]);
  for (const s of outline.scenes) for (const q of s.photoQueries || []) Q.push([q, s.n]);
  if (!Q.length) Q.push([t.topic, 0]);
  for (let i = Q.length - 1; i >= 0; i--) if (Q.length > 1 && NOT_PICTURES.test(Q[i][0])) Q.splice(i, 1);
  const exclude = t.photoExclude?.length ? new RegExp(t.photoExclude.join("|"), "i") : null;
  // 1. search (api.wikimedia.org; commons.wikimedia.org's own API is blocked on the PC's network)
  const seen = new Map(), kinds = new Map(), room = (title) => { const k = kin(title), n = kinds.get(k) || 0; if (n >= SERIES) return false; kinds.set(k, n + 1); return true; };
  for (const [query, scene] of Q) {
    let j = {};
    for (const q of [query, ...shorter(query)]) {
      let r = null;
      for (let k = 0; k < 3 && !r; k++) try { r = JSON.parse(curl(`https://api.wikimedia.org/core/v1/commons/search/page?q=${encodeURIComponent(q)}&limit=30`)); } catch { await sleep(4000 * (k + 1)); }
      if (!r) { log("· search failed:", q); continue; }
      if ((r.pages || []).length > (j.pages || []).length) j = r;
      if ((j.pages || []).filter((p) => /\.(jpe?g|png|tiff?)$/i.test(p.title)).length >= 4) { if (q !== query) log(`· "${query}" was too exact, used "${q}"`); break; }
      await sleep(500);
    }
    let k = 0;
    for (const p of j.pages || []) if (/^File:.*\.(jpe?g|png|tiff?)$/i.test(p.title) && !SKIP.test(p.title) && !seen.has(p.title) && room(p.title)) seen.set(p.title, { query, scene, rank: k++ });
    log(`· "${query}" → ${k} new`);
    await sleep(500);
  }
  // 2. order: best hits of every query first (round-robin by rank) so every scene gets pictures before the cap
  const list = [...seen].sort((a, b) => a[1].rank - b[1].rank || a[1].scene - b[1].scene);
  const credits = readJson(path.join(foot, "credits.json"), []), index = readJson(path.join(foot, "index.json"), []);
  const have = new Set(index.map((x) => x.title));
  let n = index.filter((x) => x.kind !== "ai").length, bytes = 0, gap = 2500;
  for (let k = 0; k < list.length && n < MAX; k += 40) {
    if ((Date.now() - t0) / 60000 > BUDGET_MIN) { log(`· time budget reached (${BUDGET_MIN} min): keeping ${n} photos`); break; }
    const part = list.slice(k, k + 40).filter(([title]) => !have.has(title.replace(/^File:/, "")));
    if (!part.length) continue;
    let j;
    try { j = wikiApi({ action: "query", prop: "imageinfo", iiprop: "url|extmetadata|size", iiurlwidth: 1280, titles: part.map((p) => p[0]).join("|") }); } catch { continue; }
    const norm = Object.fromEntries((j.query.normalized || []).map((x) => [x.to, x.from]));
    for (const pg of Object.values(j.query.pages)) {
      if (n >= MAX) break;
      const meta = seen.get(norm[pg.title] || pg.title) || seen.get(pg.title), ii = pg.imageinfo?.[0];
      if (!ii || !meta) continue;
      const m = ii.extmetadata || {}, lic = strip(m.LicenseShortName?.value);
      if (!/CC|public domain|PD|no restrictions|CC0/i.test(lic) || /NC|ND/.test(lic)) continue;
      if ((ii.width || 0) < 800 || (ii.height || 0) < 450) continue;
      const desc = strip(m.ImageDescription?.value), cats = strip(m.Categories?.value);
      const blob = `${pg.title} ${desc} ${cats}`.toLowerCase();
      if (!keyWords(meta.query).some((w) => blob.includes(w))) continue; // must share a real word with what was searched
      if (exclude && exclude.test(blob)) continue;
      const id = `c${String(n + 1).padStart(3, "0")}`;
      const file = `${id}-${pg.title.replace(/^File:/, "").replace(/\.[^.]+$/, "").replace(/[^\w]+/g, "-").slice(0, 30).toLowerCase()}.jpg`;
      let src = ii.thumburl || ii.url;
      if (src.split("?")[0] === ii.url.split("?")[0]) { // small originals: ask for a thumb (originals are throttled hardest)
        const mm = ii.url.split("?")[0].match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/(\w\/\w\w)\/([^/]+)$/);
        if (mm) src = `${mm[1]}/thumb/${mm[2]}/${mm[3]}/${Math.min(1280, ii.width - 1)}px-${mm[3]}${/\.(tiff?|png)$/i.test(mm[3]) ? ".jpg" : ""}`;
      }
      try { writeFileSync(path.join(foot, file), curl(src, { binary: true, tries: 4 })); }
      catch (e) { if (e.code === 429) { gap = Math.min(gap * 2, 30000); log(`· throttled (429): ${gap / 1000}s between files now`); } log("✗ download failed:", pg.title); continue; }
      // a file the renderer can't decode (HTML error page, CMYK/odd JPEG) would be a black shot: check it, re-encode it once, else drop it
      const fp = path.join(foot, file), ok = () => spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width", "-of", "csv=p=0", fp], { encoding: "utf8" }).stdout.trim() > 0;
      if (!ok() || spawnSync("ffmpeg", ["-v", "error", "-y", "-i", fp, "-vf", "format=yuvj420p", "-q:v", "3", fp + ".tmp.jpg"]).status !== 0) { rmSync(fp, { force: true }); rmSync(fp + ".tmp.jpg", { force: true }); log("✗ unreadable file:", pg.title); continue; }
      renameSync(fp + ".tmp.jpg", fp);
      bytes += statSync(fp).size;
      n++;
      credits.push({ file, source: `commons:${pg.title}`, title: pg.title.replace(/^File:/, ""), author: strip(m.Artist?.value).slice(0, 120) || "unknown", license: lic, page: ii.descriptionurl });
      index.push({ id, file, title: pg.title.replace(/^File:/, ""), desc: desc.slice(0, 240), date: strip(m.DateTimeOriginal?.value).slice(0, 40), w: ii.thumbwidth || ii.width, h: ii.thumbheight || ii.height, query: meta.query, scene: meta.scene, kind: "real" });
      await sleep(gap);
    }
    writeJson(path.join(foot, "credits.json"), credits); writeJson(path.join(foot, "index.json"), index);
    log(`✓ ${n} photos so far (${(bytes / 1e6).toFixed(1)} MB this run, ${((Date.now() - t0) / 60000).toFixed(0)} min)`);
  }
  writeJson(path.join(foot, "credits.json"), credits); writeJson(path.join(foot, "index.json"), index);
  log(`photos done: ${n} free-licence photos`);
  if (n < 50) log("⚠ fewer than 50 real photos: real material must be ≥ a third of the video. Add photoQueries / NASA or museum pictures to the topic, then Run again");
  return { photos: n, searched: Q.length };
}
