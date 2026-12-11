// ai33.pro (OpenSpeaker) text-to-speech: ElevenLabs/Minimax/Fish voices through one API. Key: AI33_API_KEY in .env.
// usage: node scripts/ai33-tts.mjs <voice_id> <text-file> <out.mp3> [--speed 1] [--transcript out.json]
//        node scripts/ai33-tts.mjs --credits
// voice_id carries the provider prefix, e.g. elevenlabs_rSLmFOTRq9g87aTxSUr6 (list: GET /v3/voices?provider=elevenlabs&q=...).
// The API is async: POST /v3/text-to-speech → task_id → poll GET /v3/task/<id> until done → download the audio URL.
// Note: POST must use Node fetch; curl from Git Bash gets "400 Bad Request" from this API.
// Node fetch to api.ai33.pro times out now and then on this network while curl works, so GETs retry and then fall back to curl.
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const env = readFileSync(path.join(root, ".env"), "utf8");
const KEY = (env.match(/^AI33_API_KEY=(.+)$/m) || [])[1]?.trim();
if (!KEY) { console.error("✗ AI33_API_KEY missing in .env"); process.exit(1); }
const API = "https://api.ai33.pro";
const H = { "xi-api-key": KEY };
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i > -1 ? args[i + 1] : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// GET with timeout + retries, then curl as a last resort. The API key is only sent to api.ai33.pro (via stdin, not argv).
async function get(url, tries = 3) {
  const own = url.startsWith(API);
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { headers: own ? H : {}, signal: AbortSignal.timeout(30000) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      if (r.status < 500 && r.status !== 429) throw Object.assign(new Error(`GET ${r.status}`), { fatal: true });
    } catch (e) { if (e.fatal) throw e; }
    await sleep(1500 * i);
  }
  const a = ["-sSfL", "--max-time", "120", "--retry", "2"];
  if (own) a.push("-H", "@-");
  return execFileSync("curl", [...a, url], { input: own ? `xi-api-key: ${KEY}
` : "", maxBuffer: 512 * 1024 * 1024 });
}
const getJSON = async (url) => JSON.parse((await get(url)).toString("utf8"));

export async function credits() { return (await getJSON(`${API}/v1/credits`)).credits; }

export async function tts(voice, text, out, o = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const fd = new FormData();
    fd.set("text", text); fd.set("voice_id", voice); fd.set("speed", String(o.speed ?? 1)); fd.set("with_transcript", o.transcript ? "true" : "false");
    let r, j = {};
    try { r = await fetch(`${API}/v3/text-to-speech`, { method: "POST", headers: H, body: fd, signal: AbortSignal.timeout(60000) }); j = await r.json().catch(() => ({})); }
    catch (e) { console.error(`  start request error: ${e.message}`); await sleep(3000 * attempt); continue; }
    if (!j.task_id) { console.error(`  start failed (${r.status}): ${JSON.stringify(j).slice(0, 200)}`); await sleep(3000 * attempt); continue; }
    let t, waited = 0;
    while (waited < 600000) {
      await sleep(2500); waited += 2500;
      t = await getJSON(`${API}/v3/task/${j.task_id}`).catch(() => ({}));
      const st = String(t.status || t.data?.status || "").toLowerCase();
      if (/done|success|complete|finished/.test(st)) break;
      if (/fail|error/.test(st)) { console.error(`  task failed: ${JSON.stringify(t).slice(0, 300)}`); t = null; break; }
    }
    if (!t) continue;
    const meta = t.metadata || t.data?.metadata || t.data || t;
    const url = meta.audio_url || meta.url || meta.output_url || (JSON.stringify(t).match(/https?:\/\/[^"]+\.(?:mp3|wav)[^"]*/) || [])[0];
    if (!url) { console.error(`  no audio url in task: ${JSON.stringify(t).slice(0, 400)}`); continue; }
    writeFileSync(out, await get(url));
    if (o.transcript) {
      const tu = meta.srt_url || meta.transcript_url || meta.json_url || (JSON.stringify(t).match(/https?:\/\/[^"]+\.(?:srt|json)[^"]*/) || [])[0];
      writeFileSync(o.transcript, tu ? await get(tu) : JSON.stringify(t, null, 1));
    }
    return { out, task: t };
  }
  throw new Error(`ai33 tts failed for ${out}`);
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("ai33-tts.mjs")) {
  if (args[0] === "--credits") console.log(`credits: ${await credits()}`);
  else if (args.length >= 3) {
    const [voice, file, out] = args;
    const r = await tts(voice, readFileSync(file, "utf8").trim(), out, { speed: Number(opt("--speed", 1)), transcript: opt("--transcript", null) });
    console.log(`✓ ${out}`);
    if (args.includes("--debug")) console.log(JSON.stringify(r.task).slice(0, 1500));
  } else console.log("usage: node scripts/ai33-tts.mjs <voice_id> <text-file> <out.mp3> [--speed 1] [--transcript out.json] | --credits");
}
