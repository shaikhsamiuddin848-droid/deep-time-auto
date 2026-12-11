// Everything AI through the local OmniRoute gateway (one OpenAI-compatible endpoint for many providers, free tiers first).
//
//   npm run llm -- status                         # is OmniRoute running? which models can it use?
//   npm run llm -- start                          # start the gateway (dashboard: http://localhost:20128)
//   npm run llm -- ask "prompt" [--model m] [--system "..."] [--file in.txt] [--out out.txt] [--json]
//   npm run llm -- image "prompt" --out file.png [--model m] [--size 1024x576]   # free AI Horde by default (~1-2 min)
//   npm run llm -- tts "text" --out file.mp3 [--model m] [--voice v]          # needs a TTS-capable provider
//   npm run llm -- search "query" [--n 8] [--json]                            # free web search (DuckDuckGo via OmniRoute)
//   npm run llm -- fetch <url> [--out page.md]                               # page → markdown (Jina; keyless fallback)
//   npm run llm -- transcribe <audio> [--out file.srt|.txt] [--lang en]         # speech → text/captions (Groq Whisper, free)
//
// Settings in .env (all optional):
//   OMNIROUTE_URL    default http://localhost:20128/v1
//   OMNIROUTE_KEY    API key made in the OmniRoute dashboard (only if you turned on key auth)
//   OMNIROUTE_MODEL  default model / combo name (default "auto" = OmniRoute picks with fallback)
//
// Other scripts: import { chat } from "./llm.mjs"; const text = await chat("prompt", { system, model });
import { spawn } from "node:child_process";
import { readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { homedir } from "node:os";
import { loadEnv, die, parseArgs } from "./lib.mjs";

loadEnv();
export const BASE = (process.env.OMNIROUTE_URL || "http://localhost:20128/v1").replace(/\/$/, "");
const headers = () => ({
  "content-type": "application/json",
  ...(process.env.OMNIROUTE_KEY ? { authorization: `Bearer ${process.env.OMNIROUTE_KEY}` } : {}),
});

export async function listModels() {
  const res = await fetch(`${BASE}/models`, { headers: headers(), signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`OmniRoute /models → HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return ((await res.json()).data || []).map((m) => m.id);
}

export async function isUp() {
  try {
    const res = await fetch(`${BASE}/models`, { headers: headers(), signal: AbortSignal.timeout(3000) });
    return res.ok || res.status === 401; // 401 = running, but needs OMNIROUTE_KEY
  } catch { return false; }
}
const KEY_HELP = "Create a key in the dashboard (http://localhost:20128 → API Keys) and put OMNIROUTE_KEY=... in .env";

// Tried in order until one answers (Google free tier often returns 503 "high demand" on one model).
const FALLBACKS = [
  "groq/openai/gpt-oss-120b",                          // Groq free, ~1-2 s
  "gemini/gemini-3.1-flash-lite",                      // Google free tier, ~3 s
  "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free", // OpenRouter free
  "cloudflare-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast", // Cloudflare Workers AI free daily quota
  "groq/qwen/qwen3.8-27b",
  "openrouter/google/gemma-4-31b-it:free",
  "gemini/gemini-3.8-flash",                           // best Gemini, but often "high demand" → last
];

export async function chat(prompt, opts = {}) {
  const list = opts.model ? [opts.model] : [...new Set([process.env.OMNIROUTE_MODEL, ...FALLBACKS].filter(Boolean))];
  let last;
  for (const model of list) {
    try { return await chatOnce(prompt, { timeoutMs: list.length > 1 ? 45000 : 120000, ...opts, model }); }
    catch (e) { last = e; if (/not reachable|needs an API key/.test(e.message)) throw e; }
  }
  throw last;
}

async function chatOnce(prompt, { system, model, json = false, temperature, maxTokens, timeoutMs = 90000 } = {}) {
  const messages = [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }];
  const body = {
    model,
    stream: false, // OmniRoute streams by default; without this a plain fetch waits until timeout
    messages,
    ...(temperature != null ? { temperature } : {}),
    ...(maxTokens ? { max_tokens: maxTokens } : {}),
    ...(json ? { response_format: { type: "json_object" } } : {}),
  };
  let res;
  try {
    res = await fetch(`${BASE}/chat/completions`, { method: "POST", headers: headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    if (e.name === "TimeoutError") throw new Error(`${model} timed out after ${timeoutMs / 1000}s`);
    throw new Error(`OmniRoute is not reachable at ${BASE} (${e.message}). Start it with: npm run llm -- start`);
  }
  const text = await res.text();
  if (res.status === 401 && /Authentication required|Invalid API key/i.test(text)) throw new Error(`OmniRoute needs an API key. ${KEY_HELP}`);
  if (!res.ok) throw new Error(`OmniRoute HTTP ${res.status}: ${text.slice(0, 500)}`);
  const data = JSON.parse(text);
  return data.choices?.[0]?.message?.content ?? "";
}

async function post(path, body, timeoutMs = 300000) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { method: "POST", headers: headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new Error(`OmniRoute is not reachable at ${BASE} (${e.message}). Start it with: npm run llm -- start`);
  }
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 401 && /invalid_api_key/.test(text) && /Invalid API key|Authentication required/i.test(text)) throw new Error(`OmniRoute needs an API key. ${KEY_HELP}`);
    throw new Error(`OmniRoute ${path} HTTP ${res.status}: ${text.slice(0, 400)}`);
  }
  return res;
}

// Free community GPUs (AI Horde, anonymous). Prompts are seen by volunteer workers: nothing private in prompts.
export const IMAGE_FALLBACKS = ["aihorde/AlbedoBase XL (SDXL)", "aihorde/AlbedoBase XL 3.1", "gemini/gemini-3.1-flash-image-preview"];

/** Returns { buffer, ext } of the first image. */
export async function image(prompt, { model, size = "1024x576" } = {}) {
  const list = model ? [model] : [...new Set([process.env.OMNIROUTE_IMAGE_MODEL, ...IMAGE_FALLBACKS].filter(Boolean))];
  let last;
  for (const m of list) {
    try {
      const res = await post("/images/generations", { model: m, prompt, n: 1, size }, 600000);
      const d = (await res.json()).data?.[0] || {};
      let buffer;
      if (d.b64_json) buffer = Buffer.from(d.b64_json, "base64");
      else if (d.url) buffer = Buffer.from(await (await fetch(d.url)).arrayBuffer());
      else throw new Error("no image in response");
      const sig = buffer.subarray(0, 12).toString("latin1");
      const ext = sig.startsWith("RIFF") ? "webp" : sig.includes("PNG") ? "png" : "jpg";
      return { buffer, ext, model: m };
    } catch (e) { last = e; if (/not reachable|needs an API key/.test(e.message)) throw e; }
  }
  throw last;
}

export async function tts(text, { model, voice } = {}) {
  const list = model ? [model] : [...new Set([process.env.OMNIROUTE_TTS_MODEL, "google/gemini-2.5-flash-preview-tts", "google/gemini-3.1-flash-tts-preview"].filter(Boolean))];
  let last;
  for (const m of list) {
    try {
      const res = await post("/audio/speech", { model: m, input: text, ...(voice ? { voice } : {}), response_format: "mp3" });
      return Buffer.from(await res.arrayBuffer());
    } catch (e) { last = e; if (/not reachable|needs an API key/.test(e.message)) throw e; }
  }
  throw last;
}

export async function search(query, { n = 8 } = {}) {
  const res = await post("/search", { query, max_results: n }, 60000);
  return (await res.json()).results || [];
}

export async function fetchPage(url) {
  try {
    const res = await post("/web/fetch", { url, format: "markdown" }, 120000);
    const j = await res.json();
    return j.content ?? j.markdown ?? j.text ?? JSON.stringify(j);
  } catch (e) {
    // No fetch-provider key in OmniRoute yet: Jina Reader also works keyless (lower rate limit, ~20 pages/min).
    if (!/No credentials configured for any web-fetch provider/.test(e.message)) throw e;
    const res = await fetch(`https://r.jina.ai/${url}`, { headers: { "X-Return-Format": "markdown" }, signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new Error(`Jina Reader HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.text();
  }
}

export async function transcribe(file, { model = "groq/whisper-large-v3-turbo", lang, format = "json" } = {}) {
  const form = new FormData();
  form.append("file", new Blob([await readFile(file)]), path.basename(file));
  form.append("model", model);
  const wantSubs = format === "srt" || format === "vtt";
  form.append("response_format", wantSubs ? "verbose_json" : format);
  if (lang) form.append("language", lang);
  const h = headers(); delete h["content-type"];
  const res = await fetch(`${BASE}/audio/transcriptions`, { method: "POST", headers: h, body: form, signal: AbortSignal.timeout(600000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`OmniRoute /audio/transcriptions HTTP ${res.status}: ${text.slice(0, 400)}`);
  if (!wantSubs) return format === "json" ? JSON.parse(text).text : text;
  const segs = JSON.parse(text).segments || [];
  const ts = (t, sep) => { const ms = Math.round(t * 1000); const p = (n, w = 2) => String(n).padStart(w, "0");
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`; };
  const cue = (g, sep) => `${ts(g.start, sep)} --> ${ts(g.end, sep)}\n${g.text.trim()}\n`;
  if (format === "vtt") return "WEBVTT\n\n" + segs.map((g) => cue(g, ".")).join("\n");
  return segs.map((g, i) => `${i + 1}\n${cue(g, ",")}`).join("\n");
}

async function saveImage(buf, ext, out) {
  const want = path.extname(out).slice(1).toLowerCase();
  if (!want || want === ext) return writeFile(out, buf);
  const tmp = `${out}.src.${ext}`;
  await writeFile(tmp, buf);
  const { requireBin, run } = await import("./lib.mjs");
  await run(requireBin("ffmpeg"), ["-loglevel", "error", "-y", "-i", tmp, out], { quiet: true });
  await unlink(tmp);
}

function startGateway() {
  // run from the home folder so OmniRoute doesn't read (and warn about) this project's .env
  const child = spawn("omniroute", ["serve"], { cwd: homedir(), detached: true, stdio: "ignore", shell: process.platform === "win32", windowsHide: true });
  child.unref();
}

// ---- CLI ----
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (cmd === "status") {
    try {
      const models = await listModels();
      console.log(`✔ OmniRoute is running at ${BASE}`);
      console.log(models.length ? `  ${models.length} models, e.g. ${models.slice(0, 15).join(", ")}` : "  No models yet: open http://localhost:20128 and connect a provider.");
    } catch (e) {
      if (/HTTP 401/.test(e.message)) { console.log(`! OmniRoute is running at ${BASE} but needs an API key.\n  → ${KEY_HELP}`); process.exit(1); }
      console.log(`✖ OmniRoute not reachable at ${BASE}\n  ${e.message}\n  → npm run llm -- start`);
      process.exit(1);
    }
  } else if (cmd === "start") {
    if (await isUp()) { console.log(`✔ Already running at ${BASE}`); process.exit(0); }
    startGateway();
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (await isUp()) { console.log(`✔ OmniRoute started. Dashboard: http://localhost:20128`); process.exit(0); }
    }
    die("OmniRoute did not answer within 30 s. Run `omniroute` in a terminal to see the error.");
  } else if (cmd === "ask") {
    let prompt = args._.slice(1).join(" ");
    if (args.file) prompt = `${prompt}\n\n${await readFile(args.file, "utf8")}`.trim();
    if (!prompt) die('Usage: npm run llm -- ask "prompt" [--model m] [--system "..."] [--file in.txt] [--out out.txt] [--json]');
    try {
      const out = await chat(prompt, { system: args.system, model: args.model, json: !!args.json });
      if (args.out) { await writeFile(args.out, out); console.log(`✔ Saved ${args.out}`); }
      else console.log(out);
    } catch (e) { die(e.message); }
  } else if (cmd === "image") {
    const prompt = args._.slice(1).join(" ");
    if (!prompt || !args.out) die('Usage: npm run llm -- image "prompt" --out file.png [--model m] [--size 1024x576]');
    try {
      const { buffer, ext, model } = await image(prompt, { model: args.model, size: args.size });
      await saveImage(buffer, ext, args.out);
      console.log(`✔ Saved ${args.out} (${model})`);
    } catch (e) { die(e.message); }
  } else if (cmd === "tts") {
    const text = args.file ? await readFile(args.file, "utf8") : args._.slice(1).join(" ");
    if (!text || !args.out) die('Usage: npm run llm -- tts "text" --out file.mp3 [--file in.txt] [--model m] [--voice v]');
    try { await writeFile(args.out, await tts(text, { model: args.model, voice: args.voice })); console.log(`✔ Saved ${args.out}`); }
    catch (e) { die(e.message); }
  } else if (cmd === "search") {
    const q = args._.slice(1).join(" ");
    if (!q) die('Usage: npm run llm -- search "query" [--n 8] [--json]');
    try {
      const results = await search(q, { n: Number(args.n) || 8 });
      if (args.json) console.log(JSON.stringify(results, null, 2));
      else for (const r of results) console.log(`- ${r.title}
  ${r.url}
  ${(r.snippet || "").slice(0, 200)}`);
    } catch (e) { die(e.message); }
  } else if (cmd === "fetch") {
    const url = args._[1];
    if (!url) die("Usage: npm run llm -- fetch <url> [--out page.md]");
    try {
      const md = await fetchPage(url);
      if (args.out) { await writeFile(args.out, md); console.log(`✔ Saved ${args.out}`); } else console.log(md);
    } catch (e) { die(e.message); }
  } else if (cmd === "transcribe") {
    const file = args._[1];
    if (!file) die("Usage: npm run llm -- transcribe <audio/video file> [--out file.srt|.vtt|.txt] [--lang en] [--model m]");
    const ext = args.out ? path.extname(args.out).slice(1).toLowerCase() : "";
    const format = ext === "srt" || ext === "vtt" ? ext : "json";
    try {
      const out = await transcribe(file, { model: args.model, lang: args.lang, format });
      if (args.out) { await writeFile(args.out, out); console.log(`✔ Saved ${args.out}`); } else console.log(out);
    } catch (e) { die(e.message); }
  } else {
    console.log('npm run llm -- status | start | ask "prompt" | image "prompt" --out f.png | tts "text" --out f.mp3 | search "query" | fetch <url> | transcribe <audio>');
  }
}
