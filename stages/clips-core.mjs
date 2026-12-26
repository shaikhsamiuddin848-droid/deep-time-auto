// Real VIDEO CLIPS (THE SAME FILE in network-auto, strange-earth-auto, deep-time-auto, odd-origins-auto, buried-atlas-auto: change it in network-auto
// and copy it to the others; tests: network-auto/clips.test.mjs):
//   1. Wikimedia Commons videos (free licence) found with the scenes' photo searches: footage of the real place or thing
//   2. Pexels + Pixabay stock (keys in the PC's .env; without keys only Commons): filmed clips only, never AI-made ones, tagged STOCK FOOTAGE on screen
// Each clip = 5–10 s without a cut inside, 1920x1080, no sound → footage/vNN-*.mp4 + a still vNN-*.jpg from its middle (contact sheet, thumbnails,
// and the picture for a shot that is longer than the clip) + footage/index.json {clip, dur, stock} + credits.json. clips.json = done mark; when the
// cloud searched without the stock keys, the PC adds the stock clips later.
import { existsSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import path from "node:path";

const MAX = 40, MAX_STOCK = 34, MAX_REAL = 12, LEN = 10, MIN = 5, BUDGET = 14 * 60e3; // clips, stock clips, seconds, seconds, time for the whole search
const UA = "NetworkDocTool/1.0 (educational documentaries)";
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const readJson = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : d), writeJson = (f, o) => writeFileSync(f, JSON.stringify(o, null, 1));
const strip = (h) => String(h || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const STOP = new Set("the and for with from into over under about after before this that what when where which near view photo image video footage aerial night interior exterior inside outside historic modern city people".split(" "));
export const keyWords = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !STOP.has(w));
export const shares = (query, text, need = 1) => { const t = " " + keyWords(text).join(" ") + " ", k = [...new Set(keyWords(query))]; return k.length > 0 && k.filter((w) => t.includes(" " + w.replace(/s$/, ""))).length >= Math.min(need, k.length); };
const NOT = /interview|testif|respond|remarks|secretary|senator|committee|statement|briefing|need to know|\bv\. |ribbon cutting|hearing|exhibit|hyperwall|narrated|lecture|speech|talk\b|conference|press briefing|webinar|podcast|tutorial|animation|animated|render|simulation|timeline|slideshow|trailer|vertical|logo|explained|how to|evolution\.|minecraft|game/i;

// two stock clips with the same subject words look the same on screen
export const look = (c) => keyWords(c.title).filter((w) => w !== "stock").sort().slice(0, 4).join(" ") || c.ref;

const env = (root) => { const f = path.join(root, ".env"), e = existsSync(f) ? Object.fromEntries(readFileSync(f, "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")])) : {}; return { px: process.env.PEXELS_API_KEY || e.PEXELS_API_KEY, pb: process.env.PIXABAY_API_KEY || e.PIXABAY_API_KEY }; };
const get = async (u, headers = {}) => { const r = await fetch(u, { headers, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`${r.status} from ${new URL(u).host}`); return r.json(); }; // the address holds the key: never print it

// all searches first, then ONE question about all files (Wikimedia slows down many small ones)
export function commonsClips(queries, curl, log = () => {}) {
  const from = new Map(), out = []; let slow = 0, missed = [];
  const search = ([query, scene], again) => {
    let j = {}; try { j = JSON.parse(curl(`https://api.wikimedia.org/core/v1/commons/search/page?q=${encodeURIComponent(query + " filetype:video")}&limit=8`, { tries: 1, timeout: 20 })); }
    catch (e) { log(`· clip search "${query}": ${e.code || "failed"}`); if (!again) missed.push([query, scene]); if (e.code === 429) { slow++; pause(30000 * slow); } return; }
    for (const x of (j.pages || []).map((p) => p.title)) if (/\.(webm|ogv|mpe?g)$/i.test(x) && !NOT.test(x) && !from.has(x)) from.set(x, { query, scene });
  };
  for (const q of queries) { if (slow > 3) break; search(q); }
  if (missed.length && slow <= 3) { pause(20000); for (const q of missed.slice(0, 6)) { search(q, true); pause(2000); } } // the first searches name the subject itself: ask once more
  const t = [...from.keys()].slice(0, 50); if (!t.length) return [];
  const w = JSON.parse(curl("https://en.wikipedia.org/w/api.php?format=json&" + new URLSearchParams({ action: "query", prop: "videoinfo", viprop: "url|size|extmetadata|derivatives", titles: t.join("|") }))), back = Object.fromEntries((w.query?.normalized || []).map((x) => [x.to, x.from]));
  for (const p of Object.values(w.query?.pages || {})) {
    const q = from.get(back[p.title] || p.title) || from.get(p.title), v = p.videoinfo?.[0], m = v?.extmetadata || {}, lic = strip(m.LicenseShortName?.value); if (!q || !v || !/CC|public domain|PD|no restrictions/i.test(lic) || /NC|ND/.test(lic)) continue;
    if ((v.width || 0) < 960 || v.width / v.height < 1.3 || (v.duration || 0) < MIN + 1) continue;
    const title = p.title.replace(/^File:/, ""), desc = strip(m.ImageDescription?.value); if (!shares(q.query, title) || !shares(q.query, `${title} ${desc.slice(0, 400)}`, 2)) continue; // the subject must be in the file's name, not only somewhere in a long text
    const d = (v.derivatives || []).filter((x) => /^video/.test(x.type || "") && x.height >= 700 && x.height <= 1080).sort((a, b) => b.height - a.height)[0]; // a ready-made 1080/720p copy: lighter than the original
    out.push({ ...q, ref: `commons:${p.title}`, src: d?.src || v.url, dur: v.duration, title, desc, author: strip(m.Artist?.value).slice(0, 120) || "unknown", license: lic, page: v.descriptionurl, stock: false });
  }
  return out.sort((a, b) => a.scene - b.scene);
}
export const pixabayHit = (h) => { // filmed clips only: the library is full of AI-made "footage"
  if (h.isAiGenerated !== false || h.type !== "film" || h.duration < MIN) return null;
  const f = Object.values(h.videos || {}).filter((x) => x.url && x.width > x.height && x.height >= 720 && x.height <= 1080).sort((a, b) => b.height - a.height)[0]; if (!f) return null;
  return { ref: `pixabay:${h.id}`, src: f.url, dur: h.duration, title: h.heading || h.tags.split(",").slice(0, 4).join(","), desc: `${h.description || ""} ${h.tags}`.trim(), author: `${h.user} / Pixabay`, license: "Stock footage", page: h.pageURL, stock: true };
};
export const pexelsHit = (v) => {
  const f = (v.video_files || []).filter((x) => x.file_type === "video/mp4" && x.width > x.height && x.height >= 720 && x.height <= 1080).sort((a, b) => b.height - a.height)[0]; if (!f || v.duration < MIN) return null;
  const words = decodeURIComponent(String(v.url).split("/").filter(Boolean).pop() || "").replace(/-\d+$/, "").replace(/-/g, " ");
  return /\bai\b|generated|animation/i.test(words) ? null : { ref: `pexels:${v.id}`, src: f.link, dur: v.duration, title: words, desc: words, author: `${v.user?.name || "unknown"} / Pexels`, license: "Stock footage", page: v.url, stock: true };
};
async function stockClips(query, k, log) {
  const out = [], one = async (name, f) => { try { out.push(...(await f()).filter(Boolean)); } catch (e) { log(`· ${name}: ${String(e.message).slice(0, 60)}`); if (/^40[13]/.test(e.message)) k[name] = null; } };
  if (k.px) await one("px", async () => ((await get("https://api.pexels.com/videos/search?" + new URLSearchParams({ query, per_page: "6", orientation: "landscape" }), { Authorization: k.px })).videos || []).map(pexelsHit));
  if (k.pb) await one("pb", async () => ((await get("https://pixabay.com/api/videos/?" + new URLSearchParams({ key: k.pb, q: query.slice(0, 100), per_page: "10", safesearch: "true" }))).hits || []).map(pixabayHit));
  return out.filter((c) => shares(query, `${c.title} ${c.desc}`, 2) && !/\b(abstract|flags?|protest|rally|background|loop|green ?screen|overlay|bokeh|template|animated?|3d|christmas|halloween|bikini)\b/i.test(c.title));
}
const ff = (a, t = 150000) => new Promise((ok) => { // not blocking: three stock clips are made side by side
  const c = spawn("ffmpeg", ["-hide_banner", "-nostdin", "-y", ...a], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] }); let e = ""; const k = setTimeout(() => c.kill("SIGKILL"), t);
  c.stderr.on("data", (d) => { e += d; }); c.on("error", () => { clearTimeout(k); ok({ status: 1, stderr: e }); }); c.on("close", (s) => { clearTimeout(k); ok({ status: s ?? 1, stderr: e }); });
});
// longest piece without a hard cut: [from, to]
export function calm(cuts, dur) { const e = [0, ...cuts, dur]; let best = [0, 0]; for (let i = 1; i < e.length; i++) if (e[i] - e[i - 1] > best[1] - best[0]) best = [e[i - 1], e[i]]; return best; }
// Wikimedia answers 429 when ffmpeg opens a file several times: download it once, politely, then cut it here
function fetchWhole(url, to) {
  for (let i = 0; i < 3; i++) {
    const r = spawnSync("curl", ["-s", "-L", "-m", "150", "--max-filesize", "180000000", "-A", UA, "-o", to, "-w", "%{http_code}", url.split("?")[0]], { encoding: "utf8", windowsHide: true }), code = r.stdout.trim().slice(-3);
    if (r.status === 0 && code === "200") { pause(1500); return; }
    if (r.status === 63) throw new Error("file too big"); if (r.status === 28) throw new Error("download too slow"); if (code !== "429") throw new Error(`download failed (${code || r.status})`);
    pause(20000 * (i + 1));
  }
  throw new Error("Wikimedia is busy (429)");
}
async function makeClip(c, base, LEN, MIN) {
  const raw = base + ".raw.mp4", whole = base + ".src", take = Math.min(LEN + 5, c.dur), from = Math.max(0, Math.min(c.dur * 0.3, c.dur - take));
  try {
    const cut = (at) => ff([...(c.stock ? ["-user_agent", UA] : []), ...at, "-an", "-vf", "scale=1920:1080:force_original_aspect_ratio=increase:flags=lanczos,crop=1920:1080,setsar=1,fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", raw]), empty = () => !existsSync(raw) || statSync(raw).size < 50000;
    if (!c.stock) { fetchWhole(c.src, whole); c = { ...c, src: whole }; }
    let a = await cut(["-ss", from.toFixed(2), "-t", take.toFixed(2), "-i", c.src]);
    if (a.status === 0 && empty()) a = await cut(["-i", c.src, "-ss", Math.min(from, 20).toFixed(2), "-t", take.toFixed(2)]); // many Wikimedia files have no index to jump with: read from the start
    if (a.status !== 0 || empty()) throw new Error("could not be read");
    const s = await ff(["-i", raw, "-vf", "blackdetect=d=0.4:pix_th=0.08,select='gt(scene,0.28)',showinfo", "-f", "null", "-"]);
    const len = +(s.stderr.match(/Duration: 00:00:([\d.]+)/)?.[1] || 0), cuts = [...s.stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => +m[1]);
    for (const m of s.stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)) cuts.push(+m[1], +m[2]);
    let [x, y] = calm(cuts.filter((v) => v > 0 && v < len).sort((p, q) => p - q), len); if (cuts.length) { x += 0.15; y -= 0.15; } const d = Math.min(LEN, y - x);
    if (d < MIN) throw new Error(`no quiet piece of ${MIN} s`);
    const b = await ff(["-ss", x.toFixed(2), "-t", d.toFixed(2), "-i", raw, "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-maxrate", "3200k", "-bufsize", "7000k", "-g", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart", base + ".mp4"]);
    const j = await ff(["-ss", (d / 2).toFixed(2), "-i", base + ".mp4", "-frames:v", "1", "-q:v", "3", base + ".jpg"]);
    if (b.status !== 0 || j.status !== 0 || !existsSync(base + ".jpg")) throw new Error("could not be cut");
    return +d.toFixed(2);
  } catch (e) { rmSync(base + ".mp4", { force: true }); rmSync(base + ".jpg", { force: true }); throw e; } finally { rmSync(raw, { force: true }); rmSync(whole, { force: true }); }
}

// queries = [[search, scene], ...] best first; index = footage/index.json (gets the clips, the caller writes it); curl = the pipeline's own; kinds = its words
export const needsClips = (root, dir) => { const m = readJson(path.join(dir, "footage/clips.json"), null), k = env(root); return !m || (!!(k.px || k.pb) && (!m.stockSearched || (!m.words && existsSync(path.join(dir, "research/clip-words.json"))))); };
export async function addClips({ root, dir, queries: Q, index, curl, log, kinds = { real: "real", stock: "real" }, commons = true, max = MAX, maxStock = MAX_STOCK, len = LEN, min = MIN }) {
  if (!needsClips(root, dir) || !Q.length) return 0;
  // searches written for film clips (gate-ai.mjs, clipWords): [[search, scene, pass, second in the scene]]; the photo searches name people and places no stock library has
  const words = readJson(path.join(dir, "research/clip-words.json"), null), own = Array.isArray(words) && words.length > 0;
  const foot = path.join(dir, "footage"), mark = path.join(foot, "clips.json"), before = readJson(mark, null), old = index.filter((x) => x.clip), has = new Set(old.map((x) => x.file));
  const cf = path.join(foot, "credits.json"), credits = readJson(cf, []).filter((c) => !c.clip || has.has(c.file)) /* no leftovers of a run that was cut off */, k = env(root), t0 = Date.now();
  const used = new Set(credits.filter((c) => c.clip).flatMap((c) => [c.source, look(c)])), per = {}; let n = old.length, stock = old.filter((x) => x.stock).length; for (const x of old) per[x.scene] = (per[x.scene] || 0) + 1;
  let num = old.reduce((a, x) => Math.max(a, +x.id.slice(1) || 0), 0);
  const add = async (c, scene, query, at) => {
    const id = `v${String(++num).padStart(2, "0")}`, name = `${id}-${c.title.replace(/\.[^.]+$/, "").replace(/[^\w]+/g, "-").slice(0, 30).toLowerCase()}`; used.add(c.ref); used.add(look(c)); per[scene] = (per[scene] || 0) + 1; // taken at once: other lanes work at the same time
    let dur; try { dur = await makeClip(c, path.join(foot, name), len, min); } catch (x) { log(`· clip "${c.title.slice(0, 50)}": ${String(x.message).slice(0, 60)}`); per[scene]--; return false; }
    n++; if (c.stock) stock++;
    index.push({ id, file: `${name}.jpg`, clip: `${name}.mp4`, dur, ...(c.stock ? { stock: true } : {}), ...(at != null ? { at } : {}), title: `VIDEO CLIP: ${c.title}`.slice(0, 140), desc: c.desc.slice(0, 240), date: "", w: 1920, h: 1080, query, scene, kind: c.stock ? kinds.stock : kinds.real });
    credits.push({ file: `${name}.jpg`, source: c.ref, title: c.title, author: c.author, license: c.license, page: c.page, clip: true });
    writeJson(cf, credits); log(`✓ clip ${id} (${dur} s, ${c.stock ? "stock" : "Commons"}, scene ${scene}): ${c.title.slice(0, 70)}`); return true;
  };
  const timeLeft = () => Date.now() - t0 < BUDGET;
  if (!before && commons) { // the real thing first
    let real = []; try { real = commonsClips(Q.slice(0, 24), curl, log); } catch (x) { log("· Commons clips: " + String(x.message).slice(0, 80)); }
    for (const c of real) { if (c.dur < min + 1) continue; if (n >= Math.min(max, MAX_REAL) || !timeLeft()) break; if ((per[c.scene] || 0) < 2) await add(c, c.scene, c.query); }
  }
  const list = own ? words : Q; let next = 0, going = 0;
  await Promise.all([0, 1, 2].map(async () => { while (next < list.length && n + going < max && stock + going < maxStock && timeLeft() && (k.px || k.pb)) {
    const [q, s, pass = 1, at] = list[next++]; if ((per[s] || 0) >= pass) continue;
    going++; try {
      const c = (await stockClips(q, k, log)).filter((x) => x.dur >= min);
      for (let go = 0; go < 2; go++) { const x = c.find((x) => !used.has(x.ref) && !used.has(look(x))); if (!x || await add(x, s, q, at)) break; }
    } finally { going--; }
  } }));
  const searched = !!(k.px || k.pb); writeJson(mark, { at: new Date().toISOString(), clips: n, stock, stockSearched: searched, words: own });
  log(`video clips: ${n} (${n - stock} from Wikimedia Commons, ${stock} stock${searched ? "" : ", the PC looks for stock later"}) in ${Math.round((Date.now() - t0) / 1000)} s`);
  return n - old.length;
}
// [[search, scene]] from the outline: the first search of every scene, then the second ones …
export const queriesOf = (scenes, topic) => { const Q = []; for (let r = 0; r < 4; r++) for (const s of scenes || []) if (s.photoQueries?.[r]) Q.push([s.photoQueries[r], s.n]); if (!Q.length && topic) Q.push([topic, 1]); return Q; };
// ---- scene plan: rule for the planner, and the clips it left out (stock clips only where the planner put them). pre = "ph:" where shots are written ph:c001
export const clipRule = (index, pre = "") => index.some((x) => x.clip && x.kind !== "junk") ? `- VIDEO CLIPS (vNN${pre ? `, written "${pre}v01"` : ""}) bring the film to life: use EVERY good clip once or twice, spread over the whole video, one in the first 20 seconds. A clip only plays in a shot at least 0.5 s shorter than its length (see the list); no "scan" on it. A STOCK clip is a general picture (sea, storm, street, machine): only where the sentence is general, never where the narration names a certain place, person, animal, object or event it does not show.\n` : "";
export const clipTag = (x) => `VIDEO CLIP ${x.dur}s${x.stock ? ", STOCK" : ", real"}`;
export function useClips(scenes, plan, index, pre = "") {
  const used = new Set(Object.values(scenes).flat().map((b) => b.s)), isClip = new Set(index.filter((x) => x.clip).map((x) => pre + x.id)); let n = 0;
  for (const x of index.filter((x) => x.clip && !x.stock && !["junk", "context"].includes(x.kind) && !used.has(pre + x.id))) {
    const k = String(x.scene).padStart(2, "0"), beats = scenes[k]; if (!beats || !plan[k]) continue;
    const len = (i) => (beats[i + 1]?.t ?? plan[k].sceneSeconds) - beats[i].t;
    const i = beats.findIndex((b, i) => !b.s.startsWith("g:") && !isClip.has(b.s) && !isClip.has(beats[i - 1]?.s) && !isClip.has(beats[i + 1]?.s) && Object.keys(b).every((q) => ["t", "s", "pos"].includes(q)) && len(i) >= 2.5 && len(i) + 0.45 <= x.dur);
    if (i >= 0) { beats[i] = { t: beats[i].t, s: pre + x.id }; n++; }
  }
  return n;
}
// ---- credits: clips from stock libraries stand apart from the free-licence pictures
export const isStock = (c) => !!c.clip && /^(pixabay|pexels):/.test(c.source || "");
export const stockLine = (rows) => { const s = rows.filter(isStock); return s.length ? `Stock footage: ${s.length} clips, ${[...new Set(s.map((c) => c.author))].join(", ")}.`.slice(0, 400) : ""; };
