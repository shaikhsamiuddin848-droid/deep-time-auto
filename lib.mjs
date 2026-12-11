// Deep Time Auto: shared helpers (paths, per-video state, curl, free LLM, child processes).
// Separate from projects/strange-earth-auto on purpose: own repo, own Worker, own env names (DT_*).
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import path from "node:path";

export const AUTO = import.meta.dirname;
// ROOT = the "AI Video" folder on the PC; in GitHub Actions DT_ROOT points at engine/, which has the same layout
export const ROOT = process.env.DT_ROOT ? path.resolve(process.env.DT_ROOT) : path.resolve(AUTO, "../..");
export const CH = "deep-time";
export const PROJ = path.join(ROOT, "projects", CH);
export const OUT = path.join(ROOT, "output", CH);
export const dirOf = (slug) => path.join(PROJ, slug);
export const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
export const readJson = (f, d = null) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : d);
export const writeJson = (f, o) => { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(o, null, 1)); };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const words = (s) => (String(s).match(/\b[\w'’-]+\b/g) || []).length;
export const profile = () => readJson(path.join(ROOT, "channels", CH, "profile.json"), {});

// ---------------------------------------------------------------- stages (order = pipeline)
// who: auto = the runner (PC or GitHub Actions) · claude = a Claude gate · user = your approval on the dashboard
export const STAGES = [
  { id: "research", who: "auto", label: "Research" },
  { id: "script", who: "auto", label: "Script draft" },
  { id: "factcheck", who: "claude", label: "Script + fact check" },
  { id: "approve_script", who: "user", label: "Approve script" },
  { id: "voice", who: "auto", label: "Voice (ai33 George)" },
  { id: "photos", who: "auto", label: "Real photos (Commons)" },
  { id: "renders", who: "auto", label: "AI renders (Kaggle)" },
  { id: "plan", who: "claude", label: "Scene plan" },
  { id: "draft", who: "auto", label: "Draft render" },
  { id: "approve_draft", who: "user", label: "Approve draft" },
  { id: "delivery", who: "auto", label: "Final render" },
  { id: "mix", who: "auto", label: "Mix (-14 LUFS)" },
  { id: "finish", who: "auto", label: "Description + thumbnails" },
];

export const queueFile = path.join(AUTO, "queue.json");
export const stateFile = (slug) => path.join(dirOf(slug), "auto.json");
export function loadState(slug) {
  const s = readJson(stateFile(slug), null) || { slug, stages: {}, log: [] };
  for (const st of STAGES) s.stages[st.id] ||= { status: "todo" };
  return s;
}
export function saveState(s) { s.updated = new Date().toISOString(); writeJson(stateFile(s.slug), s); }
// live progress for the online dashboard (cloud runs only): state/<slug>/progress.json via the GitHub contents API,
// at most once every 2 minutes (each write is a small commit), forced when a stage starts. Never fails a stage.
let lastBeat = 0;
const beatSha = {};
export function beat(slug, stage, line, force = false) {
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.DT_GH_TOKEN;
  if (!process.env.DT_CLOUD || !repo || !token) return;
  const now = Date.now(); if (!force && now - lastBeat < 120000) return; lastBeat = now;
  const p = `state/${slug}/progress.json`, api = `https://api.github.com/repos/${repo}/contents/${p}`;
  const H = ["-H", `Authorization: Bearer ${token}`, "-H", "Accept: application/vnd.github+json", "-H", "X-GitHub-Api-Version: 2022-11-28"];
  try {
    if (beatSha[p] === undefined) { const r = spawnSync("curl", ["-s", "-m", "20", ...H, api]); try { beatSha[p] = JSON.parse(r.stdout.toString()).sha || null; } catch { beatSha[p] = null; } }
    const content = Buffer.from(JSON.stringify({ stage, line: String(line).slice(0, 300), at: new Date().toISOString() })).toString("base64");
    const body = JSON.stringify({ message: `progress ${slug}: ${stage}`, content, ...(beatSha[p] ? { sha: beatSha[p] } : {}) });
    const r = spawnSync("curl", ["-s", "-m", "20", "-X", "PUT", ...H, "-H", "Content-Type: application/json", "--data-binary", "@-", api], { input: body });
    try { beatSha[p] = JSON.parse(r.stdout.toString()).content?.sha ?? undefined; } catch { beatSha[p] = undefined; }
  } catch {}
}

export function setStage(slug, id, patch) {
  if (patch.status === "running") beat(slug, id, "started", true);
  const s = loadState(slug);
  s.stages[id] = { ...s.stages[id], ...patch, at: new Date().toISOString() };
  if (patch.note) s.log.push({ at: s.stages[id].at, stage: id, note: patch.note });
  if (s.log.length > 200) s.log = s.log.slice(-200);
  saveState(s);
  return s;
}
export function topicOf(slug) { return (readJson(queueFile, { topics: [] }).topics || []).find((t) => t.slug === slug); }

// ---------------------------------------------------------------- processes
export function run(cmd, args, opt = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28, shell: process.platform === "win32" && /^(npm|npx)$/.test(cmd), ...opt });
  if (r.status !== 0 && !opt.allowFail) throw new Error(`${cmd} ${args.slice(0, 3).join(" ")} failed: ${(r.stderr || r.stdout || "").slice(-1500)}`);
  return r.stdout || "";
}
export const bash = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash";
const pause = (ms) => spawnSync(process.execPath, ["-e", `setTimeout(()=>{},${ms})`]);

// Wikimedia + web pages through curl: Node fetch times out / truncates big files on this PC's network.
// Wikimedia throttles bulk downloads (~600 KB a minute from one address once it notices): 429 → wait longer each time.
export const UA = "DeepTimeDocTool/1.0 (educational documentary)";
export function curl(url, { tries = 4, binary = false, ua = UA, timeout = 90 } = {}) {
  let last = 0;
  for (let i = 0; i < tries; i++) {
    const r = spawnSync("curl", ["-s", "-L", "-m", String(timeout), "-A", ua, "-w", "\n%{http_code}", url], { maxBuffer: 1 << 28 });
    const buf = r.stdout || Buffer.alloc(0), cut = buf.lastIndexOf(10), code = +buf.subarray(cut + 1).toString();
    if (code === 200) return binary ? buf.subarray(0, cut) : buf.subarray(0, cut).toString();
    last = code;
    pause((code === 429 ? 30000 : 3000) * (i + 1));
  }
  const e = new Error(`curl ${last || "failed"} ${url.slice(0, 140)}`); e.code = last; throw e;
}
export const wikiApi = (params) => JSON.parse(curl("https://en.wikipedia.org/w/api.php?format=json&" + new URLSearchParams(params)));

// ---------------------------------------------------------------- free LLM (draft only: Claude checks everything)
// PC: the local OmniRoute gateway. Cloud (DT_CLOUD=1): free OpenAI-compatible tiers called directly with repo-secret keys.
const PROVIDERS = { groq: ["https://api.groq.com/openai/v1", "GROQ_API_KEY"], gemini: ["https://generativelanguage.googleapis.com/v1beta/openai", "GEMINI_API_KEY"], openrouter: ["https://openrouter.ai/api/v1", "OPENROUTER_API_KEY"] };
const DEFAULT_MODELS = { gemini: ["gemini-2.5-flash", "gemini-3.1-flash-lite"], groq: ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"], openrouter: ["nvidia/nemotron-3-ultra-550b-a55b:free"] };
export const cloud = () => process.env.DT_CLOUD === "1";
export const llmAvailable = () => !cloud() || Object.values(PROVIDERS).some(([, k]) => !!process.env[k]);
async function askDirect(prompt, { system, json, maxTokens }) {
  const cfg = readJson(path.join(AUTO, "cloud/config.json"), {}).llm || DEFAULT_MODELS;
  const ladder = Object.entries(cfg).filter(([p]) => PROVIDERS[p] && process.env[PROVIDERS[p][1]]).flatMap(([p, ms]) => ms.map((m) => [p, m]));
  if (!ladder.length) throw new Error("no free-LLM key in the cloud: add GEMINI_API_KEY or GROQ_API_KEY as a repo secret");
  let last;
  for (let round = 0; round < 3; round++) for (const [p, model] of ladder) {
    try {
      const r = await fetch(`${PROVIDERS[p][0]}/chat/completions`, { method: "POST", signal: AbortSignal.timeout(180000), headers: { "content-type": "application/json", authorization: `Bearer ${process.env[PROVIDERS[p][1]]}` },
        body: JSON.stringify({ model, messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }], max_tokens: maxTokens, ...(json ? { response_format: { type: "json_object" } } : {}) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { last = new Error(`${p}/${model} HTTP ${r.status}: ${JSON.stringify(j).slice(0, 200)}`); if (r.status === 429) await sleep(15000); continue; }
      const t = j.choices?.[0]?.message?.content;
      if (t && t.trim().length > 20) return t;
      last = new Error(`${p}/${model}: empty answer`);
    } catch (e) { last = e; }
  }
  throw last;
}
export async function ask(prompt, { system, model, tries = 4, json = false, maxTokens = 6000 } = {}) {
  if (cloud()) return askDirect(prompt, { system, json, maxTokens });
  const { chat } = await import(new URL("../../scripts/llm.mjs", import.meta.url));
  const models = [model, "auto/best-chat", "auto/pro-chat", "auto/chat"].filter(Boolean);
  let last;
  for (let i = 0; i < tries; i++) {
    try { const t = await chat(prompt, { system, model: models[i % models.length], json, maxTokens, timeoutMs: 150000 }); if (t && t.trim().length > 20) return t; last = new Error("empty answer"); }
    catch (e) { last = e; await sleep(4000 * (i + 1)); }
  }
  throw last;
}
// web page → markdown: OmniRoute's fetcher on the PC, the keyless Jina reader in the cloud (curl, both fall back to each other)
export async function fetchMd(url) {
  if (!cloud()) { try { const { fetchPage } = await import(new URL("../../scripts/llm.mjs", import.meta.url)); return await fetchPage(url); } catch {} }
  return curl(`https://r.jina.ai/${url}`, { tries: 1, timeout: 75 });
}
export async function webSearch(q, n = 6) {
  if (cloud()) return []; // no free search API in the cloud: research uses the Wikipedia articles' reference links
  try { const { search } = await import(new URL("../../scripts/llm.mjs", import.meta.url)); return await search(q, { n }); } catch { return []; }
}

export function logTo(slug, stage) {
  const f = path.join(dirOf(slug), "work", `auto-${stage}.log`);
  mkdirSync(path.dirname(f), { recursive: true });
  return (...a) => { const line = a.join(" "); console.log(line); appendFileSync(f, line + "\n"); beat(slug, stage, line); };
}
export { spawn };
