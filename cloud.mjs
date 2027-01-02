// Deep Time Auto ↔ GitHub (its OWN repo, see PLAN.md "Online"). Token: DT_GH_TOKEN in projects/deep-time-auto/.env (never printed).
//   node projects/deep-time-auto/cloud.mjs sync               PC: refresh engine/ (+ in "pc" mode: apply dashboard actions, run stages, push state)
//   node projects/deep-time-auto/cloud.mjs engine             copy the render engine (scripts, kits, profile, music) into engine/
//   node projects/deep-time-auto/cloud.mjs job <slug>          GitHub Actions (pipeline.yml): one video, PC off
//   node projects/deep-time-auto/cloud.mjs render <slug> [draft|delivery]   bundle → release dt-<slug> → render.yml (one job per scene + mix)
//   node projects/deep-time-auto/cloud.mjs wait <slug>         wait for that render, download the final mp4 + srt into output/deep-time/
//   node projects/deep-time-auto/cloud.mjs preview <slug>      720p draft preview → release (watch the draft on the phone)
//   node projects/deep-time-auto/cloud.mjs pull <slug>         PC: restore a cloud video's project files (release project.tgz) for Claude Code
//   node projects/deep-time-auto/cloud.mjs approve|reject <slug> <gate> [note]   PC: same as the dashboard button
//   node projects/deep-time-auto/cloud.mjs pc-voice [slug]     PC: voice with the root .env key while the AI33_API_KEY repo secret is missing (sync does it too)
//   node projects/deep-time-auto/cloud.mjs pc-renders [slug]   PC: AI renders on the PC's Kaggle login while the KAGGLE_* repo secrets are missing (sync too)
//   node projects/deep-time-auto/cloud.mjs runs                last cloud runs
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, copyFileSync, statSync, rmSync, cpSync } from "node:fs";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import path from "node:path";
import { ROOT, AUTO, CH, OUT, STAGES, readJson, writeJson, loadState, setStage, saveState, queueFile, dirOf, sleep } from "./lib.mjs";

const env = Object.fromEntries((existsSync(path.join(AUTO, ".env")) ? readFileSync(path.join(AUTO, ".env"), "utf8") : "").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const cfg = readJson(path.join(AUTO, "cloud/config.json"), {});
const REPO = cfg.repo;
const TOKEN = env.DT_GH_TOKEN || process.env.DT_GH_TOKEN;
const TAG = (slug) => `dt-${slug}`;
const need = () => { if (!TOKEN || !REPO) { console.error("DT_GH_TOKEN (projects/deep-time-auto/.env) or repo (cloud/config.json) missing"); process.exit(1); } };

// ---------------------------------------------------------------- GitHub (curl: Node fetch times out on the PC)
export function gh(p, { method = "GET", body, file, accept = "application/vnd.github+json", upload = false, raw = false, tries = 5 } = {}) {
  need();
  const url = upload ? p : `https://api.github.com/repos/${REPO}${p}`;
  for (let i = 1; ; i++) {
    const args = ["-s", "-L", "-m", upload ? "10800" : "90", "-X", method, "-H", `Authorization: Bearer ${TOKEN}`, "-H", `Accept: ${accept}`, "-H", "X-GitHub-Api-Version: 2022-11-28", "-w", "\n%{http_code}"];
    if (body !== undefined) args.push("-H", "Content-Type: application/json", "--data-binary", "@-");
    if (file) args.push("-H", "Content-Type: application/octet-stream", "--data-binary", `@${file}`);
    const r = spawnSync("curl", [...args, url], { input: body !== undefined ? JSON.stringify(body) : undefined, maxBuffer: 1 << 30 });
    const buf = r.stdout || Buffer.alloc(0), cut = buf.lastIndexOf(10), code = +buf.subarray(cut + 1).toString(), out = buf.subarray(0, cut);
    if (code >= 200 && code < 300) return raw ? out : out.length ? JSON.parse(out.toString()) : {};
    if (code === 404 && method === "GET") return null;
    if (i >= tries || (code >= 400 && code < 500 && code !== 429)) throw new Error(`GitHub ${method} ${p.slice(0, 80)} → ${code}: ${out.toString().slice(0, 300)}`);
    spawnSync(process.execPath, ["-e", `setTimeout(()=>{},${6000 * i})`]);
  }
}
function git(...a) {
  for (let i = 1; ; i++) {
    try {
      if (process.env.GITHUB_ACTIONS) return execFileSync("git", a, { cwd: AUTO, stdio: ["ignore", "pipe", "pipe"] }).toString();
      need();
      return execFileSync("git", ["-c", "credential.helper=", "-c", `http.extraHeader=Authorization: Basic ${Buffer.from("x-access-token:" + TOKEN).toString("base64")}`, ...a], { cwd: AUTO, stdio: ["ignore", "pipe", "pipe"] }).toString();
    } catch (e) {
      const msg = String(e.stderr || e.message);
      if (i >= 5 || !/Failed to connect|Could not resolve|timed out|Connection reset|early EOF|unexpected disconnect|RPC failed|SSL/i.test(msg)) throw new Error(msg.replace(/Authorization: Basic \S+/g, "Authorization: ***").trim());
      execFileSync(process.execPath, ["-e", `setTimeout(()=>{},${10000 * i})`]);
    }
  }
}
function pushRetry() {
  for (let i = 1; ; i++) {
    try { git("push", "-q", "origin", "main"); return; }
    catch (e) {
      if (i >= 4) throw e;
      if (process.env.GITHUB_ACTIONS) { git("pull", "--rebase", "--autostash", "origin", "main"); continue; }
      // PC: on a clash our own commit wins, then the newest auto.json of every video is exported again; a stopped rebase never stays behind
      try { git("pull", "--rebase", "--autostash", "-X", "theirs", "origin", "main"); } catch (x) { try { git("rebase", "--abort"); } catch {} throw x; }
      exportState(); git("add", "-A", "state", "queue.json", "cloud/applied.json");
      if (git("diff", "--cached", "--name-only").trim()) git("commit", "-q", "-m", "state reindex " + new Date().toISOString().slice(0, 16));
    }
  }
}

// ---------------------------------------------------------------- engine/ = what the cloud needs, laid out like the AI Video folder
export function engine() {
  const E = path.join(AUTO, "engine");
  const files = ["scripts/render-scenes.sh", "scripts/mix-explainer.mjs", "scripts/explainer.mjs", "scripts/ai33-tts.mjs", "scripts/publish-kit.mjs", "scripts/lib.mjs", "scripts/llm.mjs", "scripts/kaggle.mjs",
    `channels/${CH}/profile.json`, `channels/${CH}/rules.md`, "graphics/package.json", "graphics/hyperframes.json", "graphics/meta.json", "graphics/index.html",
    "graphics/assets/explainer/kit.js", "graphics/assets/deep-time/dt.js", "graphics/compositions/deep-time-brand/thumb.html"];
  for (const f of files) { const d = path.join(E, f); mkdirSync(path.dirname(d), { recursive: true }); copyFileSync(path.join(ROOT, f), d); }
  mkdirSync(path.join(E, "music", CH), { recursive: true });
  for (const f of readdirSync(path.join(ROOT, "music", CH))) copyFileSync(path.join(ROOT, "music", CH, f), path.join(E, "music", CH, f));
  return E;
}

// ---------------------------------------------------------------- state/ = small files the online dashboard reads
const STATE = path.join(AUTO, "state");
const upMark = (slug) => path.join(dirOf(slug), "work/uploading");
const uploading = (slug) => { try { return Date.now() - statSync(upMark(slug)).mtimeMs < 3 * 3600e3; } catch { return false; } };
export function exportState() {
  mkdirSync(STATE, { recursive: true });
  const q = readJson(queueFile);
  writeJson(path.join(STATE, "queue.json"), q);
  for (const t of q.topics) {
    if (t.manual || uploading(t.slug) || !existsSync(path.join(dirOf(t.slug), "auto.json"))) continue;
    // state/ is newer than this copy (the PC may hold an old one of another video): keep it, never overwrite it
    if (String(readJson(path.join(STATE, t.slug, "auto.json"), {}).updated || "") > String(readJson(path.join(dirOf(t.slug), "auto.json"), {}).updated || "")) continue;
    const d = dirOf(t.slug), S = path.join(STATE, t.slug); mkdirSync(S, { recursive: true });
    const cp = (src, dst = path.basename(src)) => { if (existsSync(src)) copyFileSync(src, path.join(S, dst)); };
    cp(path.join(d, "auto.json")); cp(path.join(d, "script.md")); cp(path.join(d, "factcheck.md")); cp(path.join(d, "publish.json")); cp(path.join(d, "research/sources.json"), "sources.json");
    const sheet = path.join(d, "work/check/sheet-draft.jpg");
    if (existsSync(sheet)) spawnSync("ffmpeg", ["-v", "error", "-y", "-i", sheet, "-vf", "scale=1600:-2", "-q:v", "5", path.join(S, "sheet-draft.jpg")]);
    for (const f of existsSync(OUT) ? readdirSync(OUT).filter((f) => f.startsWith(t.slug + ".") && /\.(jpg|txt|srt)$/.test(f)) : []) cp(path.join(OUT, f), f.slice(t.slug.length + 1));
    const rel = readJson(path.join(d, "work/release.json"), null); if (rel) writeJson(path.join(S, "release.json"), rel);
    // free claude.ai packets for a waiting Claude gate (the online dashboard copies them)
    const st = readJson(path.join(d, "auto.json"), { stages: {} });
    for (const gate of ["factcheck", "plan"]) {
      const pf = path.join(S, `packet-${gate}.txt`);
      if (st.stages[gate]?.status !== "waiting") { rmSync(pf, { force: true }); continue; }
      try { writeFileSync(pf, buildPacketSync(t.slug, gate)); } catch (e) { console.log(`· no ${gate} packet for ${t.slug}: ${e.message.slice(0, 100)}`); }
      if (gate === "plan" && existsSync(path.join(d, "work/photos"))) for (const f of readdirSync(path.join(d, "work/photos")).filter((f) => /^contact-\d+\.jpg$/.test(f))) spawnSync("ffmpeg", ["-v", "error", "-y", "-i", path.join(d, "work/photos", f), "-q:v", "4", path.join(S, f)]);
    }
    if (st.stages.plan?.status === "done") for (const f of readdirSync(S).filter((f) => /^contact-\d+\.jpg$/.test(f))) rmSync(path.join(S, f));
  }
}
let buildPacketSync = () => { throw new Error("packet module not loaded"); };
export const loadPacket = async () => { const m = await import("./packet.mjs"); buildPacketSync = (s, g) => m.buildPacket(s, g).text; return m; };

// ---------------------------------------------------------------- dashboard actions (state/inbox.json, written by the Worker)
const appliedFile = path.join(AUTO, "cloud/applied.json");
export function addTopic(a) {
  const q = readJson(queueFile);
  const slug = String(a.slug || a.topic || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
  if (!slug || q.topics.some((t) => t.slug === slug)) throw new Error("topic exists or has no name");
  q.topics.push({ slug, topic: String(a.topic).slice(0, 200), title: a.title ? String(a.title).slice(0, 80) : undefined, angle: a.angle ? String(a.angle).slice(0, 400) : undefined, status: "idea", added: new Date().toISOString().slice(0, 10) });
  writeJson(queueFile, q);
  return slug;
}
export async function applyInbox(onlySlug) {
  const { applyAnswer } = await loadPacket();
  const { approve } = await import("./studio.mjs");
  const inbox = readJson(path.join(STATE, "inbox.json"), []), applied = new Set(readJson(appliedFile, []));
  const started = [];
  for (const a of inbox) {
    if (applied.has(a.id) || (onlySlug && a.slug !== onlySlug)) continue;
    applied.add(a.id);
    try {
      if (a.type === "add") { addTopic(a); console.log(`✓ added topic ${a.slug}`); continue; }
      const q = readJson(queueFile), t = q.topics.find((x) => x.slug === a.slug);
      if (!t) continue;
      if (a.type === "start") { t.status = "active"; writeJson(queueFile, q); saveState(loadState(a.slug)); started.push(a.slug); }
      else if (a.type === "approve" || a.type === "reject") { approve(a.slug, a.gate, a.type === "approve", a.type === "approve" ? `approved online${a.note ? ": " + a.note : ""}` : a.note || "sent back online"); if (a.type === "approve") started.push(a.slug); }
      else if (a.type === "uploaded") { t.status = "uploaded"; t.uploadedAt = a.at.slice(0, 10); if (a.url) t.youtube = a.url; writeJson(queueFile, q); }
      else if (a.type === "run") { // a failed stage is run again
        const st = loadState(a.slug); for (const x of STAGES) if (st.stages[x.id].status === "failed") setStage(a.slug, x.id, { status: "todo", error: null });
        started.push(a.slug);
      }
      else if (a.type === "redo") {
        const i = STAGES.findIndex((x) => x.id === a.stage); if (i < 0) throw new Error("unknown stage " + a.stage);
        for (const x of STAGES.slice(i)) setStage(a.slug, x.id, { status: "todo", result: null, error: null, request: null, note: x.id === a.stage ? "redo: " + (a.note || "") : null });
        started.push(a.slug);
      }
      else if (a.type === "answer") {
        const f = path.join(STATE, a.slug, `answer-${a.gate}.txt`);
        try { await applyAnswer(a.slug, a.gate, readFileSync(f, "utf8")); if (a.gate === "plan") started.push(a.slug); }
        catch (e) { setStage(a.slug, a.gate, { status: "waiting", error: e.message.slice(0, 1500) }); }
      }
      console.log(`✓ applied ${a.type} ${a.slug}${a.gate ? " " + a.gate : ""}`);
    } catch (e) { console.log(`✗ ${a.type} ${a.slug}: ${e.message}`); }
  }
  writeJson(appliedFile, [...applied]);
  return [...new Set(started)];
}

// ---------------------------------------------------------------- PC
export async function sync() {
  if (!existsSync(path.join(AUTO, ".git"))) throw new Error("projects/deep-time-auto is not a git repo yet (see PLAN.md → Setup)");
  git("pull", "--rebase", "--autostash", "origin", "main");
  engine(); git("add", "-A", "engine");
  if (git("status", "--porcelain", "engine").trim()) { git("commit", "-q", "-m", "engine update from the PC"); pushRetry(); console.log("pushed engine"); }
  if (git("rev-list", "--count", "origin/main..HEAD").trim() !== "0") { pushRetry(); console.log("pushed code changes"); }
  if (cfg.runIn !== "pc") { await pcStage("voice"); await pcStage("renders"); console.log("cloud mode: videos run in GitHub Actions"); return; }
  await loadPacket();
  const go = await applyInbox();
  for (const t of readJson(queueFile).topics.filter((t) => t.status === "active" && !t.manual)) {
    const st = loadState(t.slug), nxt = STAGES.find((x) => st.stages[x.id].status !== "done");
    if (!nxt || nxt.who !== "auto" || Object.values(st.stages).some((v) => v.status === "running")) continue;
    if (go.includes(t.slug) || nxt.id !== "draft") { console.log(`▶ ${t.slug}: ${nxt.label}`); spawn(process.execPath, [path.join(AUTO, "studio.mjs"), "next", t.slug], { cwd: ROOT, detached: true, stdio: "ignore", windowsHide: true }).unref(); }
  }
  exportState();
  git("add", "-A");
  if (git("status", "--porcelain").trim()) { git("commit", "-q", "-m", `sync ${new Date().toISOString().slice(0, 16)}`); pushRetry(); console.log("pushed"); }
}
// restore a cloud video on the PC (for Claude Code at a gate, or a hand fix): project files from the release, state from the repo
export function pull(slug) {
  git("pull", "--rebase", "--autostash", "origin", "main");
  const tgz = path.join(ROOT, `project-${slug}.tgz`);
  const rel = gh(`/releases/tags/${TAG(slug)}`), a = (rel?.assets || []).find((x) => x.name === "project.tgz");
  if (!a) throw new Error(`no project.tgz in release ${TAG(slug)} yet`);
  execFileSync("curl", ["-s", "-f", "-L", "-m", "900", "--retry", "5", "-o", tgz, a.browser_download_url]);
  execFileSync("tar", ["-xzf", path.basename(tgz)], { cwd: ROOT, stdio: "inherit" }); // relative path: Windows tar reads "C:" as a host
  rmSync(tgz, { force: true });
  console.log(`✓ projects/deep-time/${slug} restored from the cloud`);
}

// send a cloud video's project + state back up and let pipeline.yml carry on (after a step done on the PC)
export function pushBack(slug, msg) {
  packProject(slug);
  exportState();
  git("add", "-A", "state", "queue.json", "cloud/applied.json");
  if (git("status", "--porcelain").trim()) { git("commit", "-q", "-m", `${msg} ${new Date().toISOString().slice(0, 16)}`); pushRetry(); }
  gh("/actions/workflows/pipeline.yml/dispatches", { method: "POST", body: { ref: "main", inputs: { slug } } });
  console.log(`✓ ${slug}: pushed, cloud pipeline started`);
}
// approve / send back a gate of a cloud video from the PC (same effect as the dashboard button)
export async function approveCloud(slug, gate, ok, note) {
  await loadPacket();
  pull(slug);
  const { approve } = await import("./studio.mjs");
  approve(slug, gate, ok, note);
  pushBack(slug, `${ok ? "approve" : "reject"} ${gate} ${slug} (PC)`);
}
// PC fallbacks while a repo secret is missing (PC on, key on the PC): a cloud video whose stage failed only on that key
// (or, with a slug, one that is ready for it) is restored from the release, the stage runs here, and the project goes back
// up and the cloud pipeline continues.  voice: AI33_API_KEY in the root .env.  renders: the PC's Kaggle login (free GPU, up to ~4.5 h).
const PC_STAGES = {
  voice: { missing: /AI33_API_KEY is missing/, after: "approve_script", why: "repo secret AI33_API_KEY missing",
    ready: () => existsSync(path.join(ROOT, ".env")) && /^AI33_API_KEY=\S+/m.test(readFileSync(path.join(ROOT, ".env"), "utf8")) },
  renders: { missing: /Kaggle login is missing in the cloud/, after: "photos", why: "repo secrets KAGGLE_USERNAME + KAGGLE_KEY missing",
    ready: async () => (await import("./stages/renders.mjs")).kaggleReady() },
};
export async function pcStage(stage, only) {
  const S = PC_STAGES[stage]; if (!S) throw new Error("pc stage must be " + Object.keys(PC_STAGES).join(" or "));
  if (!(await S.ready())) { if (only) console.log(`· ${stage}: no key / login for it on this PC`); return []; }
  await loadPacket();
  git("pull", "-q", "--rebase", "--autostash", "origin", "main"); // read the cloud's latest state, not the PC's old copy
  const done = [];
  for (const t of readJson(queueFile).topics.filter((t) => t.status === "active" && !t.manual && (!only || t.slug === only))) {
    const st = readJson(path.join(STATE, t.slug, "auto.json"), null);
    if (!st) continue;
    const v = st.stages[stage] || {};
    const missing = v.status === "failed" && S.missing.test(v.error || "");
    const ready = only && st.stages[S.after]?.status === "done" && !["done", "running"].includes(v.status);
    if (!missing && !ready) continue;
    const lock = path.join(AUTO, `cloud/pc-${stage}-${t.slug}.lock`); // one PC run at a time (sync may fire again while Kaggle works)
    const alive = (pid) => { try { process.kill(+pid, 0); return true; } catch { return false; } }; // a stopped PC run leaves its lock behind
    if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs < 6 * 3600e3 && alive(readFileSync(lock, "utf8"))) { console.log(`… ${t.slug}: ${stage} already running on the PC`); continue; }
    writeFileSync(lock, String(process.pid));
    try {
      console.log(`▶ ${t.slug}: ${stage} on the PC (${S.why})`);
      pull(t.slug);
      setStage(t.slug, stage, { status: "todo", error: null, note: `run on the PC (${S.why})` });
      const r = spawnSync(process.execPath, [path.join(AUTO, "studio.mjs"), "run", stage, t.slug], { cwd: ROOT, stdio: "inherit" });
      if (r.status) { console.log(`✗ ${t.slug}: ${stage} failed on the PC`); continue; }
      pushBack(t.slug, `${stage} ${t.slug} (PC)`);
      done.push(t.slug);
    } finally { rmSync(lock, { force: true }); }
  }
  return done;
}
export const pcVoice = (only) => pcStage("voice", only);

// ---------------------------------------------------------------- releases (bundles, scene renders, previews, finals)
function release(slug) {
  return gh(`/releases/tags/${TAG(slug)}`) || gh("/releases", { method: "POST", body: { tag_name: TAG(slug), name: `Deep Time: ${slug}`, body: "Project + render files (made by Deep Time Auto).", prerelease: true } });
}
// The new file is uploaded under another name first and only then takes the place of the old one: a long upload or a broken one never leaves the release without it.
function uploadAsset(rel, file, name = path.basename(file)) {
  const list = () => gh(`/releases/${rel.id}/assets?per_page=100`) || [], drop = (n) => { for (const x of list().filter((x) => x.name === n)) gh(`/releases/assets/${x.id}`, { method: "DELETE" }); };
  const tmp = "new-" + name;
  drop(tmp);
  const a = gh(rel.upload_url.replace(/\{.*\}$/, "") + `?name=${encodeURIComponent(tmp)}`, { method: "POST", file, upload: true });
  if (a.size !== undefined && a.size !== statSync(file).size) throw new Error(`${name}: only ${a.size} of ${statSync(file).size} bytes arrived`);
  drop(name);
  const b = gh(`/releases/assets/${a.id}`, { method: "PATCH", body: { name } });
  console.log(`✓ uploaded ${name} (${(statSync(file).size / 1e6).toFixed(0)} MB)`);
  return b;
}
function noteRelease(slug, patch) { const f = path.join(dirOf(slug), "work/release.json"); writeJson(f, { ...readJson(f, {}), ...patch, repo: REPO, tag: TAG(slug) }); }
export function preview(slug) {
  const src = path.join(dirOf(slug), "work/draft/draft-mix.mp4"), dst = path.join(dirOf(slug), "work/draft/draft-preview.mp4");
  spawnSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", "scale=1280:-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", dst]);
  const a = uploadAsset(release(slug), dst);
  noteRelease(slug, { draftPreview: a.browser_download_url });
  return a.browser_download_url;
}
export function render(slug, quality = "delivery", only = []) {
  const tmp = path.join(dirOf(slug), "work/bundle"); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  const put = (r) => { const s = path.join(ROOT, r); if (existsSync(s)) cpSync(s, path.join(tmp, r), { recursive: true }); };
  put(`graphics/compositions/${slug}`); put(`graphics/assets/${slug}`);
  for (const f of ["vo", "video.json", "work/music-bed.mp3", "work/fx-bed.mp3", "script.md", "publish.json"]) put(`projects/${CH}/${slug}/${f}`);
  const tgz = path.join(dirOf(slug), "work/bundle.tgz");
  execFileSync("tar", ["-czf", "../bundle.tgz", "."], { cwd: tmp, stdio: "inherit" });
  const rel = release(slug);
  const all = only.length ? only : readdirSync(path.join(ROOT, "graphics/compositions", slug)).filter((f) => /^scene-\d\d\.html$/.test(f)).map((f) => f.slice(6, 8));
  // every scene was rendered from this same draft and only the join failed: join again, do not render hours again
  const as = gh(`/releases/${rel.id}/assets?per_page=100`) || [], b0 = as.find((a) => a.name === "bundle.tgz"), draftAt = loadState(slug).stages.draft?.at || "9";
  const old = readJson(path.join(dirOf(slug), "work/release.json"), {});
  const reuse = !only.length && quality === "delivery" && old.quality === "delivery" && b0 && b0.updated_at > draftAt && all.every((n) => as.some((a) => a.name === `scene-${n}.mp4` && a.updated_at > b0.updated_at));
  if (!reuse) uploadAsset(rel, tgz, "bundle.tgz");
  const scenes = reuse ? [] : all;
  const started = new Date(Date.now() - 20000).toISOString(); // before the start: GitHub created_at can be a second earlier than our clock and waitRender would then never find its run
  gh("/actions/workflows/render.yml/dispatches", { method: "POST", body: { ref: "main", inputs: { slug, quality, scenes: JSON.stringify(scenes) } } });
  noteRelease(slug, { renderStarted: started, quality });
  console.log(`started cloud ${quality} render of ${slug} (${reuse ? "join only, scenes reused" : scenes.length + " scenes"})`);
}
export async function waitRender(slug, { maxHours = 5 } = {}) {
  const since = readJson(path.join(dirOf(slug), "work/release.json"), {}).renderStarted || new Date(Date.now() - 3600e3).toISOString();
  const t0 = Date.now();
  for (;;) {
    const runs = gh(`/actions/workflows/render.yml/runs?per_page=10`)?.workflow_runs || [];
    const run = runs.find((r) => r.created_at >= since.slice(0, 19) && (r.display_title || "").includes(slug));
    if (run && run.status === "completed") {
      if (run.conclusion !== "success") throw new Error(`cloud render ${run.conclusion}: ${run.html_url}`);
      const assets = gh(`/releases/${release(slug).id}/assets?per_page=100`) || [];
      mkdirSync(OUT, { recursive: true });
      for (const a of assets.filter((a) => a.name.startsWith(slug + "."))) {
        execFileSync("curl", ["-s", "-L", "-f", "-m", "1200", "--speed-limit", "50000", "--speed-time", "60", "--retry", "5", "--retry-all-errors", "-o", path.join(OUT, a.name), a.browser_download_url]);
        console.log(`✓ downloaded ${a.name}`);
        if (a.name.endsWith(".mp4")) noteRelease(slug, { final: a.browser_download_url });
      }
      return run.html_url;
    }
    if (Date.now() - t0 > maxHours * 3600e3) throw new Error("cloud render still not finished after " + maxHours + " h");
    await sleep(60000);
  }
}

// ---------------------------------------------------------------- GitHub Actions job (pipeline.yml): one video, PC off
// small update from the PC (LIGHT=1, tools/send.mjs … light): only text files and files newer than the cloud's project.tgz; pipeline.yml unpacks patch.tgz over the project.
// Use it when pictures already in the cloud only change places. It cannot delete files, but pipeline.yml removes scene files that are no longer in edit.json.
function packPatch(slug) {
  const rel = release(slug), base = (gh(`/releases/${rel.id}/assets?per_page=100`) || []).find((a) => a.name === "project.tgz");
  if (!base) return false;
  const since = Date.parse(base.updated_at) - 3600e3, skip = /(^|\/)work\/(draft\/[^/]*\.mp4$|delivery|uploading|bundle|kaggle-|photos\/t(\/|$))|\.tgz$/, list = [];
  const walk = (r) => { for (const e of readdirSync(path.join(ROOT, r), { withFileTypes: true })) { const q = r + "/" + e.name; if (skip.test(q)) continue; if (e.isDirectory()) { walk(q); continue; } const st = statSync(path.join(ROOT, q)); if (st.mtimeMs > since || (st.size < 400e3 && /\.(json|html|md|txt|srt|js|css)$/i.test(q))) list.push(q); } };
  for (const r of [`projects/${CH}/${slug}`, `graphics/compositions/${slug}`, `graphics/assets/${slug}`]) if (existsSync(path.join(ROOT, r))) walk(r);
  const tgz = path.join(ROOT, `project-${slug}-patch.tgz`), names = path.join(ROOT, `project-${slug}-patch.txt`);
  try { writeFileSync(names, list.join("\n") + "\n"); execFileSync("tar", ["-czf", path.basename(tgz), "-T", path.basename(names)], { cwd: ROOT, stdio: "inherit" }); console.log(`small update: ${list.length} files`); uploadAsset(rel, tgz, "patch.tgz"); } finally { rmSync(tgz, { force: true }); rmSync(names, { force: true }); }
  return true;
}
function packProject(slug) {
  if (!process.env.GITHUB_ACTIONS && process.env.LIGHT === "1" && packPatch(slug)) return;
  const parts = [`projects/${CH}/${slug}`, `graphics/compositions/${slug}`, `graphics/assets/${slug}`].filter((p) => existsSync(path.join(ROOT, p)));
  if (!parts.length) return;
  const tgz = path.join(ROOT, `project-${slug}.tgz`);
  if (!process.env.GITHUB_ACTIONS) { mkdirSync(path.dirname(upMark(slug)), { recursive: true }); writeFileSync(upMark(slug), ""); }
  try { execFileSync("tar", ["-czf", path.basename(tgz), "--exclude=work/draft/*.mp4", "--exclude=work/delivery", "--exclude=work/uploading", "--exclude=work/bundle", "--exclude=*.tgz", "--exclude=work/kaggle-*", "--exclude=work/photos/t", ...parts], { cwd: ROOT, stdio: "inherit" }); } catch (e) { rmSync(tgz, { force: true }); rmSync(upMark(slug), { force: true }); throw e; } // disk full: no half-made package stays behind
  try { uploadAsset(release(slug), tgz, "project.tgz"); } finally { rmSync(upMark(slug), { force: true }); if (!process.env.GITHUB_ACTIONS) rmSync(tgz, { force: true }); }
  rmSync(tgz, { force: true });
}
function uploadOutputs(slug) {
  if (!existsSync(OUT)) return;
  const files = readdirSync(OUT).filter((f) => f.startsWith(slug + ".") && !f.endsWith(".mp4"));
  if (files.length) { const rel = release(slug); for (const f of files) uploadAsset(rel, path.join(OUT, f)); }
}
// Save this video's state from the cloud. Another run, a progress note or a dashboard click can push at the same time and the
// rebase then conflicts on state/ files: start again from the remote, put back this video's queue entry + applied action ids, re-export.
// (mine/applied are read BEFORE the push: after a failed rebase the files hold conflict markers and are not valid JSON.)
function pushState(slug) {
  const mine = readJson(queueFile).topics.find((x) => x.slug === slug), applied = readJson(appliedFile, []);
  for (let i = 1; ; i++) {
    exportState();
    git("add", "-A", "state", "queue.json", "cloud/applied.json");
    if (!git("status", "--porcelain", "state", "queue.json", "cloud/applied.json").trim()) return;
    git("commit", "-q", "-m", `cloud: ${slug} ${new Date().toISOString().slice(0, 16)}`);
    try { pushRetry(); console.log("state pushed"); return; }
    catch (e) {
      if (i >= 6 || !process.env.GITHUB_ACTIONS) throw e; // only on the throwaway cloud checkout: never reset the PC's working copy
      console.log("· push conflict, merging with the remote state and trying again");
      try { git("rebase", "--abort"); } catch {}
      git("fetch", "-q", "origin", "main"); git("reset", "-q", "--hard", "origin/main");
      const q = readJson(queueFile), at = q.topics.findIndex((x) => x.slug === slug);
      if (mine) { if (at >= 0) q.topics[at] = mine; else q.topics.push(mine); writeJson(queueFile, q); }
      writeJson(appliedFile, [...new Set([...readJson(appliedFile, []), ...applied])]);
    }
  }
}
export async function job(slug) {
  await loadPacket();
  let failure = null;
  try {
    await applyInbox(slug);
    const t = readJson(queueFile).topics.find((x) => x.slug === slug);
    // "done" but a step is open again (redo): it is made again: active, else the cloud would skip it
    if (t?.status === "done" && STAGES.some((x) => loadState(slug).stages[x.id]?.status !== "done")) {
      const q = readJson(queueFile), k = q.topics.find((x) => x.slug === slug);
      k.status = t.status = "active"; delete k.doneAt; writeJson(queueFile, q);
    }
    if (!t) console.log(`${slug} is not in the queue (yet): nothing to run`);
    else if (t.manual) console.log(`${slug} is made by hand: nothing to run`);
    else if (t.status === "active" && existsSync(path.join(dirOf(slug), "auto.json"))) {
      // one cloud run per video at a time: a step still "running" here belongs to a run that was cut off
      if (process.env.GITHUB_ACTIONS) for (const x of STAGES) if (loadState(slug).stages[x.id]?.status === "running") setStage(slug, x.id, { status: "todo", error: null, note: "the earlier run was cut off, started again" });
      const r = spawnSync(process.execPath, [path.join(AUTO, "studio.mjs"), "next", slug], { cwd: ROOT, stdio: "inherit", env: process.env });
      if (r.status) failure = new Error("a stage failed (see the log above and the dashboard)");
    } else console.log(`${slug}: status ${t.status}, nothing to run`);
  } catch (e) { failure = e; }
  try { if (existsSync(dirOf(slug))) { packProject(slug); uploadOutputs(slug); } } catch (e) { console.log("✗ could not upload the project: " + e.message); failure ||= e; }
  pushState(slug);
  if (failure) throw failure;
}

const [cmd, a, b] = process.argv.slice(2);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    if (cmd === "sync") await sync();
    else if (cmd === "job") await job(a);
    else if (cmd === "engine") console.log("engine →", engine());
    else if (cmd === "export") { await loadPacket(); exportState(); console.log("state/ written"); }
    else if (cmd === "pull") pull(a);
    else if (cmd === "approve" || cmd === "reject") await approveCloud(a, b, cmd === "approve", process.argv.slice(5).join(" "));
    else if (cmd === "pc-voice" || cmd === "pc-renders") { const sg = cmd.slice(3); console.log(`${sg} on the PC:`, (await pcStage(sg, a)).join(", ") || "nothing to do"); }
    else if (cmd === "render") render(a, b || "delivery", process.argv.slice(5));
    else if (cmd === "wait") console.log("✓", await waitRender(a));
    else if (cmd === "preview") console.log(preview(a));
    else if (cmd === "runs") for (const r of gh("/actions/runs?per_page=8").workflow_runs) console.log(`${r.created_at} ${r.name.padEnd(10)} ${r.status} ${r.conclusion || ""} ${r.display_title} ${r.html_url}`);
    else console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 10).join("\n"));
  } catch (e) { console.error("✗", e.message); process.exit(1); }
}
