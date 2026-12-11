// Deep Time Auto: runner + local dashboard.
//   node projects/deep-time-auto/studio.mjs serve [--port 8788]        dashboard at http://localhost:8788
//   node projects/deep-time-auto/studio.mjs run <stage> <slug>         one stage (research | script | voice | photos | renders | plan | draft | delivery | mix | finish)
//   node projects/deep-time-auto/studio.mjs next <slug>                automatic stages until the next gate (Claude or your approval)
//   node projects/deep-time-auto/studio.mjs approve <slug> <approve_script|approve_draft|factcheck|plan> ["note"]
//   node projects/deep-time-auto/studio.mjs reject <slug> <gate> "what to change"
//   node projects/deep-time-auto/studio.mjs status [slug]
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, createReadStream, readdirSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { ROOT, AUTO, PROJ, OUT, STAGES, loadState, setStage, saveState, readJson, writeJson, queueFile, dirOf, rel, cloud } from "./lib.mjs";

const AUTO_STAGES = STAGES.filter((s) => s.who === "auto").map((s) => s.id);
const RUNNABLE = [...AUTO_STAGES, "plan"]; // plan = rough free fallback; normally Claude writes edit.json

export async function runStage(stage, slug) {
  if (!RUNNABLE.includes(stage)) throw new Error(`unknown stage ${stage}`);
  const st = loadState(slug);
  // gates: no paid voice / AI renders before you approve the script, no final render before you approve the draft
  if (["voice", "renders", "plan", "draft"].includes(stage) && st.stages.approve_script.status !== "done") throw new Error("approve the script first");
  if (stage === "photos" && st.stages.factcheck.status !== "done") throw new Error("photos start after the Claude script check");
  if (["delivery", "mix", "finish"].includes(stage) && st.stages.approve_draft.status !== "done") throw new Error("approve the draft first");
  if (["research", "script"].includes(stage) && !cloud()) { // the free-LLM stages use the local OmniRoute gateway on the PC
    try {
      const { isUp } = await import(new URL("../../scripts/llm.mjs", import.meta.url));
      if (!(await isUp())) { console.log("· OmniRoute is down, starting it"); spawnSync(process.execPath, [path.join(ROOT, "scripts/llm.mjs"), "start"], { cwd: ROOT, stdio: "ignore", timeout: 120000 }); }
    } catch {}
  }
  setStage(slug, stage, { status: "running", error: null, started: new Date().toISOString() });
  const t0 = Date.now();
  try {
    const mod = await import(`./stages/${stage}.mjs`);
    const res = await mod.default(slug);
    const after = { status: "done", result: res || null, seconds: Math.round((Date.now() - t0) / 1000) };
    if (stage === "plan") Object.assign(after, { status: "waiting", note: "rough auto plan written; Claude should redo edit.json" });
    setStage(slug, stage, after);
    const next = { script: "factcheck", renders: "plan", draft: "approve_draft" }[stage]; // the next gate opens
    if (next && loadState(slug).stages[next].status !== "done") setStage(slug, next, { status: "waiting" });
    return res;
  } catch (e) {
    setStage(slug, stage, { status: "failed", error: String(e.message || e).slice(0, 2000) });
    throw e;
  }
}

export async function next(slug) {
  for (;;) {
    const st = loadState(slug);
    const s = STAGES.find((x) => st.stages[x.id].status !== "done");
    if (!s) {
      const q = readJson(queueFile), t = q.topics.find((x) => x.slug === slug);
      if (t && t.status === "active") { t.status = "done"; t.doneAt = new Date().toISOString().slice(0, 10); writeJson(queueFile, q); }
      console.log("✓ all stages done"); return;
    }
    if (st.stages[s.id].status === "running") { console.log(`… ${s.label} is already running (another process)`); return; }
    if (s.who !== "auto") { console.log(`⏸ waiting for ${s.who === "user" ? "your approval" : "Claude"}: ${s.label}`); setStage(slug, s.id, { status: "waiting" }); return; }
    console.log(`▶ ${s.label}`);
    await runStage(s.id, slug);
  }
}

export function approve(slug, gate, ok, note = "") {
  const gates = ["approve_script", "approve_draft", "factcheck", "plan"];
  if (!gates.includes(gate)) throw new Error(`gate must be one of ${gates.join(", ")}`);
  if (ok) return setStage(slug, gate, { status: "done", note: note || "approved", error: null });
  // send back: the Claude gate before it opens again with your note as the change request
  setStage(slug, gate, { status: "rejected", note: note || "rejected" });
  return setStage(slug, ["approve_script", "factcheck"].includes(gate) ? "factcheck" : "plan", { status: "waiting", request: note });
}

function status(slug) {
  const slugs = slug ? [slug] : existsSync(PROJ) ? readdirSync(PROJ).filter((d) => existsSync(path.join(PROJ, d, "auto.json"))) : [];
  for (const s of slugs) {
    const st = loadState(s);
    console.log(`\n${s}`);
    for (const x of STAGES) { const v = st.stages[x.id]; console.log(`  ${{ done: "✓", running: "▶", waiting: "⏸", failed: "✗", rejected: "↩", todo: "·" }[v.status] || "·"} ${x.label.padEnd(26)} ${v.status}${v.error ? " · " + v.error.slice(0, 100) : ""}${v.note ? " · " + v.note.slice(0, 80) : ""}`); }
  }
}

// ---------------------------------------------------------------- local dashboard (same page as online)
const jobs = new Map();
function startJob(slug, stage) {
  if (jobs.has(slug)) throw new Error(`${slug} is already running ${jobs.get(slug).stage}`);
  const child = spawn(process.execPath, [path.join(AUTO, "studio.mjs"), stage === "next" ? "next" : "run", ...(stage === "next" ? [slug] : [stage, slug])], { cwd: ROOT, stdio: "ignore", windowsHide: true });
  jobs.set(slug, { stage, child, at: Date.now() });
  child.on("exit", () => jobs.delete(slug));
}
function files(slug) {
  const d = dirOf(slug), list = [];
  const add = (p, label) => { if (existsSync(p)) list.push({ label, path: rel(p) }); };
  add(path.join(d, "script.md"), "Script"); add(path.join(d, "factcheck.md"), "Claude fact check"); add(path.join(d, "research/sources.json"), "Sources");
  add(path.join(d, "work/check/sheet-draft.jpg"), "Draft frame sheet"); add(path.join(d, "work/draft/draft-mix.mp4"), "Draft video");
  for (const f of existsSync(OUT) ? readdirSync(OUT).filter((f) => f.startsWith(slug + ".")) : []) add(path.join(OUT, f), "Final: " + f.slice(slug.length + 1));
  return list;
}
function state() {
  const q = readJson(queueFile, { topics: [] });
  return { ...q, stages: STAGES, topics: q.topics.map((t) => {
    if (t.manual) return t;
    const has = existsSync(path.join(dirOf(t.slug), "auto.json"));
    return { ...t, state: has ? loadState(t.slug) : null, running: jobs.get(t.slug)?.stage || null, files: has ? files(t.slug) : [] };
  }) };
}
const send = (res, code, body, type = "application/json") => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(type === "application/json" ? JSON.stringify(body) : body); };
function serve(port) {
  createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    try {
      if (url.pathname === "/") return send(res, 200, readFileSync(path.join(AUTO, "dashboard/index.html")), "text/html; charset=utf-8");
      if (url.pathname === "/api/state") return send(res, 200, state());
      if (url.pathname === "/api/packet") {
        const { buildPacket } = await import("./packet.mjs");
        const p = buildPacket(url.searchParams.get("slug"), url.searchParams.get("gate"));
        return send(res, 200, { text: p.text, images: p.images.map((x) => "/file?path=" + encodeURIComponent(x)) });
      }
      if (url.pathname === "/file") { // read-only, only this channel's project + output folders
        const p = path.resolve(ROOT, url.searchParams.get("path") || "");
        if (!(p.startsWith(PROJ + path.sep) || p.startsWith(OUT + path.sep)) || !existsSync(p)) return send(res, 404, { error: "not found" });
        const type = { ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4", ".srt": "text/plain; charset=utf-8" }[path.extname(p)] || "application/octet-stream";
        res.writeHead(200, { "content-type": type, "content-length": statSync(p).size }); return createReadStream(p).pipe(res);
      }
      if (req.method !== "POST" || req.headers["x-dt"] !== "1") return send(res, 404, { error: "not found" });
      const body = JSON.parse(await new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b || "{}")); }));
      const q = readJson(queueFile);
      if (url.pathname === "/api/add") { const { addTopic } = await import("./cloud.mjs"); addTopic(body); return send(res, 200, { ok: true }); }
      const t = q.topics.find((x) => x.slug === body.slug);
      if (!t) return send(res, 400, { error: "unknown topic" });
      if (url.pathname === "/api/start") { t.status = "active"; writeJson(queueFile, q); saveState(loadState(t.slug)); startJob(t.slug, "next"); return send(res, 200, { ok: true }); }
      if (url.pathname === "/api/run") { startJob(t.slug, body.stage); return send(res, 200, { ok: true }); }
      if (url.pathname === "/api/approve") {
        approve(t.slug, body.gate, !!body.ok, body.note);
        if (body.ok) startJob(t.slug, "next");
        return send(res, 200, { ok: true });
      }
      if (url.pathname === "/api/answer") {
        const { applyAnswer } = await import("./packet.mjs");
        try { const r = await applyAnswer(t.slug, body.gate, body.text); if (body.gate === "plan") startJob(t.slug, "next"); return send(res, 200, { ok: true, result: r }); }
        catch (e) { return send(res, 400, { error: e.message }); }
      }
      if (url.pathname === "/api/uploaded") { t.status = "uploaded"; t.uploadedAt = new Date().toISOString().slice(0, 10); if (body.url) t.youtube = body.url; writeJson(queueFile, q); return send(res, 200, { ok: true }); }
      send(res, 404, { error: "not found" });
    } catch (e) { send(res, 500, { error: String(e.message || e) }); }
  }).listen(port, "127.0.0.1", () => console.log(`Deep Time Auto dashboard: http://localhost:${port}`));
}

const [cmd, a, b, c] = process.argv.slice(2);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    if (cmd === "serve") serve(Number(process.argv[process.argv.indexOf("--port") + 1]) || 8788);
    else if (cmd === "run") { await runStage(a, b); console.log(`✓ ${a} done`); }
    else if (cmd === "next") await next(a);
    else if (cmd === "approve") { approve(a, b, true, c); console.log(`✓ ${b} approved`); }
    else if (cmd === "reject") { approve(a, b, false, c); console.log(`↩ ${b} sent back`); }
    else if (cmd === "status") status(a);
    else console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 7).join("\n"));
  } catch (e) { console.error("✗", e.message); process.exit(1); }
}
