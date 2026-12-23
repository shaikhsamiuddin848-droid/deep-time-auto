// Free AI images + AI video clips on Kaggle's GPUs (2x T4, ~30 GPU-hours a week).
//
//   npm run kaggle -- images <slug> <prompts-file>          FLUX.1-schnell stills, 1536x864
//   npm run kaggle -- video  <slug> <prompts-file> [--fast] Wan 2.1 clips, 5 s, 832x480 (--fast = 15 steps)
//   npm run kaggle -- status <slug> [images|video]
//   npm run kaggle -- get    <slug> [images|video]          download into projects/<slug>/footage/ai/
//
//   npm run kaggle -- upscale <slug> <image-dir>             Real-ESRGAN 2x of every png/jpg in the folder → footage/ai-2x/ (get <slug> upscale)
//   --gpu p100   one P100 instead of 2x T4 (often a shorter queue; slower for video)
// prompts-file: .json  [{ "name": "ship-engine-room", "prompt": "..." }, ...]
//           or  .txt   one shot per line:  ship-engine-room | cutaway of a giant cruise ship engine room ...
// .env: KAGGLE_USERNAME. Login: `python -m kaggle auth login` once (browser), or KAGGLE_API_TOKEN in .env.
// Kaggle needs a phone-verified account for GPU + internet.
// Never prompt real, identifiable people (no deepfakes) – machines, places and anonymous crowds only.
import { mkdir, readFile, writeFile, readdir, rename } from "node:fs/promises";
import path from "node:path";
import { loadEnv, die, parseArgs, r, fileExists, slugify, run, capture } from "./lib.mjs";

loadEnv();
const args = parseArgs(process.argv.slice(2));
const [cmd, slug, third] = args._;
const KINDS = ["images", "video"];
const ALL_KINDS = [...KINDS, "upscale", "i2v"];
const usage = "Usage: npm run kaggle -- images|video <slug> <prompts-file> [--fast]   |   status|get <slug> [images|video]";
if (!cmd || !slug) die(usage);

const user = process.env.KAGGLE_USERNAME;
if (!user) die("KAGGLE_USERNAME is missing from .env (your kaggle.com username).");
// Auth: KAGGLE_API_TOKEN in .env, or a one-time browser login (`python -m kaggle auth login`) – the CLI handles both.

const kernelId = (kind) => `${user}/${slugify(slug.replace(/[\\/]/g, "-")).slice(0, 40).replace(/-+$/, "")}-${kind}`;
// retry on network hiccups (Kaggle's API times out now and then); real errors (404, bad request) fail at once
const NET = /timed out|ConnectTimeout|Max retries exceeded|ConnectionError|RemoteDisconnected|503|502/i;
async function retry(fn, tries = 6, any = false) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      // visible (non-quiet) runs don't capture stderr, so their errors can't be classified: retry those too
      if (i >= tries || !(any || NET.test(String(e.message)))) throw e;
      console.log(`  (Kaggle network error, retry ${i}/${tries - 1} in 20s)`);
      await new Promise((res) => setTimeout(res, 20000));
    }
  }
}
const kaggle = (a, quiet) => retry(() => (quiet ? capture("python", ["-m", "kaggle", ...a]) : run("python", ["-m", "kaggle", ...a])), 6, !quiet);

async function readPrompts(file) {
  const text = (await readFile(r(file), "utf8")).replace(/^﻿/, "");
  const items = file.endsWith(".json")
    ? JSON.parse(text)
    : text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
        const [name, ...rest] = l.split("|");
        return { name: name.trim(), prompt: rest.join("|").trim() };
      });
  const seen = new Set();
  for (const it of items) {
    if (!it.name || !it.prompt) die(`Every shot needs a name and a prompt: ${JSON.stringify(it)}`);
    it.name = slugify(it.name);
    if (seen.has(it.name)) die(`Duplicate shot name: ${it.name}`);
    seen.add(it.name);
  }
  if (!items.length) die(`No prompts in ${file}`);
  return items;
}

async function pushUpscale(kind = "upscale") {
  if (!third) die(`Usage: npm run kaggle -- ${kind} <slug> <image-dir>`);
  const dsId = `${user}/${slugify(slug.replace(/[\\/]/g, "-")).slice(0, 36).replace(/-+$/, "")}-${kind === "i2v" ? "i2vin" : "upin"}`;
  const data = r("projects", slug, "work", `kaggle-${kind}-data`);
  await mkdir(data, { recursive: true });
  for (const f of await readdir(data)) if (/\.(png|jpe?g)$/i.test(f)) await (await import("node:fs/promises")).unlink(path.join(data, f));
  const src = r(third);
  let n = 0;
  for (const f of await readdir(src)) if (/\.(png|jpe?g)$/i.test(f)) { await (await import("node:fs/promises")).copyFile(path.join(src, f), path.join(data, f)); n++; }
  await writeFile(path.join(data, "dataset-metadata.json"), JSON.stringify({ title: dsId.split("/")[1], id: dsId, licenses: [{ name: "CC0-1.0" }] }, null, 2));
  const exists = await kaggle(["datasets", "status", dsId], true).then(() => true, () => false);
  console.log(`→ ${n} images → dataset ${dsId} (${exists ? "new version" : "new"})`);
  const dsExists = () => kaggle(["datasets", "status", dsId], true).then(() => true, () => false);
  if (exists) await kaggle(["datasets", "version", "-p", data, "-m", "images", "-r", "zip"]);
  else {
    // a create that times out after uploading must not be repeated (it would fail with "already exists")
    for (let i = 1; ; i++) {
      try { await run("python", ["-m", "kaggle", "datasets", "create", "-p", data, "-r", "zip"]); break; } catch (e) {
        if (await dsExists()) break;
        if (i >= 6) throw e;
        console.log(`  (dataset create failed, retry ${i}/5 in 20s)`);
        await new Promise((res) => setTimeout(res, 20000));
      }
    }
  }
  for (let i = 0; i < 60; i++) {
    const st = String(await kaggle(["datasets", "status", dsId], true).catch((e) => e.message));
    if (/ready/i.test(st)) break;
    await new Promise((res) => setTimeout(res, 10000));
  }
  const id = kernelId(kind);
  const dir = r("projects", slug, "work", `kaggle-${kind}`);
  await mkdir(dir, { recursive: true });
  const job = { prompt: args.prompt || "", steps: args.steps ? +args.steps : 40 };
  await writeFile(path.join(dir, `${kind}.py`), (await readFile(r("kaggle", `${kind}.py`), "utf8")).replace("__JOB__", Buffer.from(JSON.stringify(job)).toString("base64")));
  await writeFile(path.join(dir, "kernel-metadata.json"), JSON.stringify({
    id, title: id.split("/")[1], code_file: `${kind}.py`, language: "python", kernel_type: "script",
    is_private: true, enable_gpu: true, enable_internet: true, machine_shape: args.gpu === "p100" ? "NvidiaTeslaP100" : "NvidiaTeslaT4",
    dataset_sources: [dsId], competition_sources: [], kernel_sources: [],
  }, null, 2));
  await kaggle(["kernels", "push", "-p", dir]);
  console.log(`
Running on Kaggle. Check: npm run kaggle -- status ${slug} ${kind}
When it says complete: npm run kaggle -- get ${slug} ${kind}`);
}

async function push(kind) {
  if (!third) die(usage);
  const items = await readPrompts(third);
  const job = { items, ...(kind === "video" ? { steps: args.fast ? 15 : 30 } : {}) };
  // images only: optional --width/--height (keep width*height <= ~921600 px, i.e. 720p, or a T4 runs out of memory)
  if (kind === "images" && args.width && args.height) {
    const w = Math.round(+args.width / 16) * 16, h = Math.round(+args.height / 16) * 16;
    if (w * h > 1000000) die(`--width x --height too large for a T4 (${w}x${h}); keep it around 720p.`);
    Object.assign(job, { width: w, height: h });
  }
  const id = kernelId(kind);
  const dir = r("projects", slug, "work", `kaggle-${kind}`);
  await mkdir(dir, { recursive: true });
  const src = await readFile(r("kaggle", `${kind}.py`), "utf8");
  await writeFile(path.join(dir, `${kind}.py`), src.replace("__JOB__", Buffer.from(JSON.stringify(job)).toString("base64")));
  await writeFile(path.join(dir, "kernel-metadata.json"), JSON.stringify({
    id, title: id.split("/")[1], code_file: `${kind}.py`, language: "python", kernel_type: "script",
    is_private: true, enable_gpu: true, enable_internet: true, machine_shape: args.gpu === "p100" ? "NvidiaTeslaP100" : "NvidiaTeslaT4",
    dataset_sources: [], competition_sources: [], kernel_sources: [],
  }, null, 2));
  console.log(`→ ${items.length} ${kind === "video" ? "clips" : "images"} → kaggle.com/code/${id}`);
  await kaggle(["kernels", "push", "-p", dir]);
  console.log(`\nRunning on Kaggle. Check: npm run kaggle -- status ${slug} ${kind}\nWhen it says complete: npm run kaggle -- get ${slug} ${kind}`);
}

async function status(kinds) {
  for (const kind of kinds) {
    const out = await kaggle(["kernels", "status", kernelId(kind)], true).catch((e) => `not found (${e.message.trim().split("\n").pop()})`);
    console.log(`${kind}: ${String(out).trim()}`);
  }
}

async function get(kind) {
  const id = kernelId(kind);
  const tmp = r("projects", slug, "work", `kaggle-${kind}-out`);
  const dest = r("projects", slug, "footage", kind === "upscale" ? "ai-2x" : kind === "i2v" ? "i2v" : "ai");
  await mkdir(tmp, { recursive: true });
  await mkdir(dest, { recursive: true });
  await kaggle(["kernels", "output", id, "-p", tmp, "-o"]);
  const manifestFile = path.join(tmp, "manifest.json");
  if (!fileExists(manifestFile)) die(`No manifest.json yet – the run may still be going or it failed. Log: ${path.relative(r(), tmp)}`);
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  const ext = kind === "video" || kind === "i2v" ? ".mp4" : ".png";
  const creditsFile = r("projects", slug, "footage", "credits.json");
  const credits = fileExists(creditsFile) ? JSON.parse(await readFile(creditsFile, "utf8")) : [];
  let n = 0;
  for (const f of await readdir(tmp)) {
    if (!f.endsWith(ext)) continue;
    const name = f.slice(0, -ext.length);
    const item = manifest.items.find((i) => i.name === name);
    await rename(path.join(tmp, f), path.join(dest, f));
    const rel = `ai/${f}`;
    if (kind !== "upscale" && !credits.some((c) => c.file === rel))
      credits.push({ file: rel, source: `ai:${manifest.model} (Kaggle, free)`, prompt: item?.prompt, aiGenerated: true });
    n++;
  }
  await writeFile(creditsFile, JSON.stringify(credits, null, 2) + "\n");
  const secs = manifest.items.map((i) => i.seconds).filter(Boolean);
  const avg = secs.length ? ` (avg ${Math.round(secs.reduce((a, b) => a + b, 0) / secs.length)}s each)` : "";
  console.log(`✓ ${n} file(s) → ${path.relative(r(), dest)}${avg}`);
}

if (KINDS.includes(cmd)) await push(cmd);
else if (cmd === "upscale") await pushUpscale();
else if (cmd === "i2v") await pushUpscale("i2v");
else if (cmd === "status") await status(third ? [third] : ALL_KINDS);
else if (cmd === "get") await get(third || "images");
else die(usage);
