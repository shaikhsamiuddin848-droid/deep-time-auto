// Faceless explainer videos for the channels in channels/<channel>/profile.json.
//
//   npm run explainer -- setup                                   install the free edge-tts voice engine (.venv-tts)
//   npm run explainer -- new    <channel>/<video>                create the project folders
//   npm run explainer -- voice  <channel>/<video> [NN ...]       voiceover-ai.txt → vo/sNN.mp3 + .srt + vo/plan.json (prints cue timings)
//   npm run explainer -- build  <channel>/<video>                scenes/NN.js → graphics/compositions/<video>/scene-NN.html, clip proxies, check
//   npm run explainer -- render <channel>/<video> [draft|delivery] [NN ...]   render scenes, join, mix voice + music + captions
//   npm run explainer -- status <channel>/<video>                what exists and what's missing
//   npm run explainer -- describe  <channel>/<video>             YouTube description: hook, chapters, sources, credits, tags
//   npm run explainer -- thumbnail <channel>/<video> [--init]    thumbnail.json → output/<channel>/<video>.thumb-N.jpg
//   npm run explainer -- finish    <channel>/<video>             render delivery (+ channel intro + watermark) → describe → thumbnail
//   (channel intro + watermark come from channels/<channel>/profile.json → brand.introVideo / brand.watermark; see scripts/publish-kit.mjs)
//
// Project layout (projects/<channel>/<video>/):
//   script.md          full script with visual notes (human-readable)
//   voiceover-ai.txt   spoken text only, one paragraph per scene, blank line between scenes
//   vo/                sNN.mp3 + sNN.srt per scene, plan.json (scene lengths + cue times)
//   scenes/NN.js       the scene's KIT.scene(...) call (see .claude/skills/video-explainer/SKILL.md)
//   clips/             licensed footage originals + CREDITS.txt
//   video.json         optional: { "voOffsets": { "01": 3.4 } } when a scene's voice must start later than 0.3 s
//   work/<quality>/    renders (safe to delete)
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, copyFileSync, rmSync, statSync, renameSync } from "node:fs";
import { ensureIntro, describe, thumbnail, initThumbnail } from "./publish-kit.mjs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const [cmd, slug, ...rest] = process.argv.slice(2);
const die = (m) => { console.error(`✗ ${m}`); process.exit(1); };
const rel = (p) => path.relative(root, p).replace(/\\/g, "/");
const run = (bin, args, opts = {}) => {
  const r = spawnSync(bin, args, { stdio: opts.capture ? "pipe" : "inherit", encoding: "utf8", shell: false, cwd: opts.cwd || root });
  if (r.status !== 0 && !opts.allowFail) die(`${path.basename(bin)} ${args.slice(0, 3).join(" ")} … failed${r.stderr ? `: ${r.stderr.slice(-400)}` : ""}`);
  return r;
};
const probe = (f) => Number(run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { capture: true }).stdout.trim());

const LEAD = 0.3, TAIL = 0.7; // voice starts 0.3 s into a scene; 0.7 s of air after it
const TTS = path.join(root, ".venv-tts", process.platform === "win32" ? "Scripts/edge-tts.exe" : "bin/edge-tts");
// One free voice request with a time limit: the service sometimes keeps the line open without sending anything.
// Windows: started with the real python.exe, because edge-tts.exe starts two more programs that a time limit would leave behind.
const pyHome = (() => { try { return /^executable = (.+)$/m.exec(readFileSync(path.join(root, ".venv-tts/pyvenv.cfg"), "utf8"))[1].trim(); } catch { return ""; } })();
function speak(v, base) {
  const a = ["--voice", v.id || "en-US-ChristopherNeural", `--rate=${v.rate || "+0%"}`, `--pitch=${v.pitch || "+0Hz"}`, "-f", `${base}.txt`, "--write-media", `${base}.mp3`, "--write-subtitles", `${base}.srt`];
  const direct = process.platform === "win32" && existsSync(pyHome), limit = 25000 + readFileSync(`${base}.txt`, "utf8").length * 90;
  return spawnSync(direct ? pyHome : TTS, direct ? ["-m", "edge_tts", ...a] : a, { stdio: "ignore", cwd: root, windowsHide: true, timeout: limit, killSignal: "SIGKILL", env: { ...process.env, ...(direct ? { PYTHONPATH: path.join(root, ".venv-tts/Lib/site-packages") } : {}) } });
}

function ctx(s) {
  if (!s || !s.includes("/")) die("Give the video as <channel>/<video>, e.g. sketchy-money/enron-scandal");
  const [channel, video] = s.split("/");
  const autoFile = path.join(root, "channels", channel, "auto-profile.json"); // Start pipeline videos (<channel>--<topic>) of an old channel
  const profileFile = video.startsWith(channel + "--") && existsSync(autoFile) ? autoFile : path.join(root, "channels", channel, "profile.json");
  if (!existsSync(profileFile)) die(`No channel profile at ${rel(profileFile)}. Channels: ${readdirSync(path.join(root, "channels")).join(", ")}`);
  const profile = JSON.parse(readFileSync(profileFile, "utf8"));
  const dir = path.join(root, "projects", channel, video);
  return { channel, video, profile, dir, comps: path.join(root, "graphics", "compositions", video), assets: path.join(root, "graphics", "assets", video) };
}

// ---------------------------------------------------------------- setup
function setup() {
  if (existsSync(TTS)) return console.log(`✓ edge-tts already installed (${rel(TTS)})`);
  const py = process.platform === "win32" ? "python" : "python3";
  run(py, ["-m", "venv", path.join(root, ".venv-tts")]);
  const pip = path.join(root, ".venv-tts", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  run(pip, ["-m", "pip", "install", "-q", "edge-tts"]);
  console.log("✓ edge-tts installed");
}

// ---------------------------------------------------------------- new
function create(c) {
  for (const d of ["vo", "scenes", "clips", "work"]) mkdirSync(path.join(c.dir, d), { recursive: true });
  mkdirSync(c.comps, { recursive: true });
  mkdirSync(path.join(c.assets, "clips"), { recursive: true });
  const sm = path.join(c.dir, "script.md");
  if (!existsSync(sm)) writeFileSync(sm, `# ${c.video}\n\nChannel: ${c.profile.displayName} (${c.channel}) · style: ${c.profile.style} · min ${c.profile.minMinutes || 12} min (~${c.profile.script?.wordsTarget || 2000} words)\nRules: channels/${c.channel}/${c.profile.script?.rules || "rules.md"}\n\n## Scene 1: Cold open\n**VISUAL:** \n\n**VO:**\n\n## Sources\n`);
  const vo = path.join(c.dir, "voiceover-ai.txt");
  if (!existsSync(vo)) writeFileSync(vo, "");
  const vj = path.join(c.dir, "video.json");
  if (!existsSync(vj)) writeFileSync(vj, JSON.stringify({ voOffsets: {} }, null, 2) + "\n");
  console.log(`✓ ${rel(c.dir)}/ (script.md, voiceover-ai.txt, vo/, scenes/, clips/)\n✓ ${rel(c.comps)}/\n✓ ${rel(c.assets)}/clips/`);
}

// ---------------------------------------------------------------- voice
// playable AND complete: the free service can stop after a few seconds, then the subtitles miss the rest of the text
function wholeVoice(text, base) {
  if (!existsSync(`${base}.srt`) || run("ffprobe", ["-v", "error", `${base}.mp3`], { capture: true, allowFail: true }).status !== 0) return false;
  const size = (s) => (s.match(/[\p{L}\p{N}]/gu) || []).length, rows = [...readFileSync(`${base}.srt`, "utf8").replace(/\r/g, "").matchAll(/[\d:,.]+ --> ([\d:,.]+)\n([\s\S]*?)(?=\n\n|\s*$)/g)];
  if (!rows.length || size(rows.map((x) => x[2]).join(" ")) < size(text) * 0.9) return false;
  const [h, m, s] = rows.at(-1)[1].replace(",", ".").split(":");
  return probe(`${base}.mp3`) > h * 3600 + m * 60 + +s - 1; // the sound reaches the last subtitle
}
// The free service sometimes refuses a long paragraph but takes the same voice in short pieces: 2-3 sentences at a time,
// the silence after each piece cut to a normal pause, then joined, with the subtitles moved to their new times.
// One long sentence it never takes is cut once more at a natural place near its middle (after a comma, or before a small word).
function halves(s) {
  let best = 0, score = Infinity;
  for (const m of s.matchAll(/[,;:]\s+|\s(?=(?:and|but|that|which|who|y|que|para|dan|yang|untuk|serta|et|qui|e|und)\s)/giu)) {
    const at = m.index + m[0].length, d = Math.abs(at / s.length - 0.5) + (/[,;:]/.test(m[0]) ? 0 : 0.08);
    if (d < 0.32 && d < score) { best = at; score = d; }
  }
  return best ? [s.slice(0, best), s.slice(best)] : null;
}
function voiceInParts(p, base, v) {
  const parts = [];
  for (const s of p.match(/[^.!?]+(?:[.!?]+(?![\s"”’)]|$)[^.!?]*)*[.!?]*["”’)]*\s*/g) || [p]) { if (parts.length && (parts.at(-1) + s).length <= 260) parts[parts.length - 1] += s; else parts.push(s); }
  if (parts.join("") !== p) return false; // never lose a word
  const sec = (x) => { const [h, m, s] = x.trim().replace(",", ".").split(":"); return h * 3600 + m * 60 + +s; };
  const fmt = (x) => { const ms = Math.round(x * 1000), z = (k, w = 2) => String(k).padStart(w, "0"); return `${z(Math.floor(ms / 3600000))}:${z(Math.floor(ms / 60000) % 60)}:${z(Math.floor(ms / 1000) % 60)},${z(ms % 1000, 3)}`; };
  const files = [], srt = []; let at = 0, whole = false;
  try {
    for (let k = 0; k < parts.length; k++) {
      const part = parts[k], two = part.trim().length > 90 ? halves(part) : null;
      const b = `${base}-part${k + 1}`; if (!files.includes(b)) files.push(b);
      // a piece made in an earlier run from this very text and voice is used again, so every run gets further
      const key = JSON.stringify([v.id, v.rate, v.pitch, part]);
      let ok = existsSync(`${b}.key`) && readFileSync(`${b}.key`, "utf8") === key && existsSync(`${b}.srt`) && existsSync(`${b}.mp3`) && wholeVoice(part, b);
      if (!ok) rmSync(`${b}.key`, { force: true });
      writeFileSync(`${b}.txt`, part.trim());
      for (let tries = 0; tries < (two ? 4 : 10) && !ok; tries++) {
        if (tries) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(3000 * tries, 12000));
        rmSync(`${b}.mp3`, { force: true });
        speak(v, b);
        ok = existsSync(`${b}.mp3`) && wholeVoice(part, b);
      }
      if (!ok && two) { parts.splice(k, 1, ...two); k--; continue; }
      if (!ok) return false;
      writeFileSync(`${b}.key`, key);
      const rows = [...readFileSync(`${b}.srt`, "utf8").replace(/\r/g, "").matchAll(/([\d:,.]+) --> ([\d:,.]+)\n([\s\S]*?)(?=\n\n|\s*$)/g)];
      if (!rows.length) return false;
      const len = Math.min(probe(`${b}.mp3`), sec(rows.at(-1)[2]) + 0.3);
      if (run("ffmpeg", ["-y", "-v", "error", "-i", `${b}.mp3`, "-t", len.toFixed(3), "-af", "apad", "-ar", "24000", "-ac", "1", `${b}.wav`], { capture: true, allowFail: true }).status !== 0) return false;
      for (const [, a, z, line] of rows) srt.push(`${srt.length + 1}\n${fmt(at + sec(a))} --> ${fmt(at + sec(z))}\n${line.trim()}\n`);
      at += len;
    }
    const args = files.flatMap((b) => ["-i", `${b}.wav`]);
    if (run("ffmpeg", ["-y", "-v", "error", ...args, "-filter_complex", `${files.map((_, k) => `[${k}:a]`).join("")}concat=n=${files.length}:v=0:a=1`, "-b:a", "96k", `${base}.mp3`], { capture: true, allowFail: true }).status !== 0) return false;
    writeFileSync(`${base}.srt`, srt.join("\n"));
    return whole = true;
  } finally { for (const b of files) for (const e of whole ? ["txt", "mp3", "srt", "wav", "key"] : ["wav"]) rmSync(`${b}.${e}`, { force: true }); }
}

async function voice(c, only) {
  const paid = (c.profile.voice || {}).engine === "ai33";
  if (!paid && !existsSync(TTS)) die("edge-tts is not installed. Run: npm run explainer -- setup");
  const txt = readFileSync(path.join(c.dir, "voiceover-ai.txt"), "utf8").replace(/\r/g, "").trim();
  if (!txt) die(`${rel(c.dir)}/voiceover-ai.txt is empty (one paragraph per scene, blank line between scenes).`);
  const paras = txt.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const v = c.profile.voice || {};
  const voDir = path.join(c.dir, "vo");
  mkdirSync(voDir, { recursive: true });
  // two runs at the same time (PC worker + sync) must not write the same files
  const lock = path.join(voDir, "voice.lock"), other = existsSync(lock) ? +readFileSync(lock, "utf8") : 0;
  if (other && other !== process.pid && Date.now() - statSync(lock).mtimeMs < 90 * 60e3) { let on = true; try { process.kill(other, 0); } catch { on = false; } if (on) die("this voice is already being made by another run"); }
  writeFileSync(lock, String(process.pid));
  process.on("exit", () => rmSync(lock, { force: true }));
  const planFile = path.join(voDir, "plan.json");
  const plan = existsSync(planFile) ? JSON.parse(readFileSync(planFile, "utf8")) : {};
  // a corrected script can have fewer scenes than the old one: put the old extra scenes away, or they end up at the end of the video
  for (const f of readdirSync(voDir)) { const m = f.match(/^s(\d+)\.(txt|mp3|srt|done)$/); if (m && +m[1] > paras.length) { mkdirSync(path.join(voDir, "old-scenes"), { recursive: true }); renameSync(path.join(voDir, f), path.join(voDir, "old-scenes", f)); console.log(`  · ${f}: not in the script any more, put away`); } }
  for (const n of Object.keys(plan)) if (+n > paras.length) delete plan[n];
  if (existsSync(c.comps)) for (const f of readdirSync(c.comps)) { const m = f.match(/^scene-(\d+)\.html$/); if (m && +m[1] > paras.length) { mkdirSync(path.join(voDir, "old-scenes"), { recursive: true }); renameSync(path.join(c.comps, f), path.join(voDir, "old-scenes", f)); } }
  const offsets = readVideoJson(c).voOffsets || {};
  if (paid) {
    // paid voice through ai33.pro (profile.voice = { engine: "ai33", id, speed }); 4 scenes at a time
    const { tts } = await import("./ai33-tts.mjs");
    const todo = paras.map((p, i) => [String(i + 1).padStart(2, "0"), p]).filter(([n]) => !only.length || only.includes(n));
    let spent = 0;
    for (let k = 0; k < todo.length; k += 4) {
      await Promise.all(todo.slice(k, k + 4).map(async ([n, p]) => {
        const base = path.join(voDir, `s${n}`);
        writeFileSync(`${base}.txt`, p);
        let r, err;
        // ai33-tts.mjs: tts(voiceId, text, outMp3, { speed, transcript }) → { out, task }; transcript = SRT saved next to the mp3
        for (let tries = 0; tries < 3 && !r; tries++) { try { r = await tts(v.id, p, `${base}.mp3`, { speed: v.speed || 1, transcript: `${base}.srt` }); } catch (e) { err = e; } }
        if (!r) die(`ai33 gave no audio for scene ${n}: ${err && err.message}`);
        if (!cues(`${base}.srt`).length) die(`ai33 gave no subtitles for scene ${n} (needed for cue times); see ${rel(base)}.srt`);
        const d = r.task?.data || r.task || {};
        const cost = (+d.credit_cost || 0) + (+d.transcript_credit_cost || 0);
        spent += cost;
        const dur = probe(`${base}.mp3`), off = offsets[n] ?? LEAD;
        plan[n] = { voSeconds: +dur.toFixed(2), voOffset: off, sceneSeconds: +(Math.ceil((off + dur + TAIL) * 10) / 10).toFixed(1), words: p.split(/\s+/).length, cues: cues(`${base}.srt`).map(([a, t]) => [+(a + off).toFixed(2), t]) };
        console.log(`  ✓ s${n}.mp3 ${dur.toFixed(1)}s (${cost} credits)`);
      }));
    }
    console.log(`ai33: ${spent} credits used`);
  }
  const missing = []; let short = false; // short: the service refused a whole paragraph, so the next scenes go in pieces at once
  if (!paid) paras.forEach((p, i) => {
    const n = String(i + 1).padStart(2, "0");
    if (only.length && !only.includes(n)) return;
    const base = path.join(voDir, `s${n}`);
    writeFileSync(`${base}.txt`, p);
    // a scene already voiced from this very text and voice is kept, so a second run only makes what is missing
    const mark = `${base}.done`, id = JSON.stringify([v.id || "", v.rate || "", ...(v.pitch && v.pitch !== "+0Hz" ? [v.pitch] : []), p]);
    let ok = !only.length && existsSync(mark) && readFileSync(mark, "utf8") === id && existsSync(`${base}.srt`) && existsSync(`${base}.mp3`) && wholeVoice(p, base);
    if (!ok) rmSync(mark, { force: true });
    for (let tries = 0; tries < (short ? 0 : 3) && !ok; tries++) {
      if (tries) { console.log(`  · scene ${n}: no audio, try ${tries + 1} of 3`); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(5000 * tries, 20000)); } // the free service refuses for a few seconds at a time
      rmSync(`${base}.mp3`, { force: true }); // an old recording must not pass as the new one
      speak(v, base);
      ok = existsSync(`${base}.mp3`) && wholeVoice(p, base);
    }
    if (!ok) { console.log(`  · scene ${n}: made in shorter parts instead`); short = true; ok = voiceInParts(p, base, v); }
    if (!ok) { missing.push(n); return; } // the other scenes are still made; the next run only needs the missing ones
    writeFileSync(mark, id);
    const dur = probe(`${base}.mp3`);
    const off = offsets[n] ?? LEAD;
    plan[n] = { voSeconds: +dur.toFixed(2), voOffset: off, sceneSeconds: +(Math.ceil((off + dur + TAIL) * 10) / 10).toFixed(1), words: p.split(/\s+/).length, cues: cues(`${base}.srt`).map(([a, t]) => [+(a + off).toFixed(2), t]) };
  });
  if (missing.length) die(`edge-tts gave no audio for scene ${missing.join(", ")} (the free service sometimes refuses; the finished parts are kept, run it again, or a different voice in profile.json).`);
  writeFileSync(planFile, JSON.stringify(plan, null, 1));
  let total = 0;
  for (const [n, s] of Object.entries(plan).sort()) {
    total += s.sceneSeconds;
    if (only.length && !only.includes(n)) continue;
    console.log(`\nscene ${n}: ${s.sceneSeconds}s (voice ${s.voSeconds}s, ${s.words} words)`);
    for (const [t, line] of s.cues) console.log(`  ${t.toFixed(2).padStart(6)}  ${line.slice(0, 90)}`);
  }
  const min = (c.profile.minMinutes || 0) * 60;
  console.log(`\n${Object.keys(plan).length} scenes, ${(total / 60).toFixed(1)} min total${min && total < min ? `  ⚠ under the channel minimum of ${c.profile.minMinutes} min: lengthen the script` : ""}`);
  console.log(`cue times above are SCENE times (voice offset included): start each shot on its sentence. Plan: ${rel(planFile)}`);
}
function cues(srt) {
  if (!existsSync(srt)) return [];
  const t = readFileSync(srt, "utf8").replace(/\r/g, "");
  const sec = (s) => { const [h, m, r] = s.split(":"); const [x, ms] = r.split(","); return +h * 3600 + +m * 60 + +x + +ms / 1000; };
  return [...t.matchAll(/(\d+:\d+:\d+,\d+) --> [^\n]+\n([\s\S]+?)(?:\n\n|$)/g)].map((m) => [sec(m[1]), m[2].replace(/\n/g, " ").trim()]);
}
function readVideoJson(c) {
  const f = path.join(c.dir, "video.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
}

// ---------------------------------------------------------------- build
const HTML = (c, n, dur, body) => `<!doctype html>
<!-- ${c.profile.displayName}: ${c.video}, scene ${n} (${dur} s). GENERATED by npm run explainer -- build from projects/${c.channel}/${c.video}/scenes/${n}.js. Edit that file, not this one. -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <link href="https://fonts.googleapis.com/css2?family=Special+Elite&family=Patrick+Hand&family=Permanent+Marker&display=block" rel="stylesheet" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <script src="../../assets/explainer/kit.js"></script>${(c.profile.sceneHead || []).map((l) => `\n    ${l}`).join("")}
    <style>* { margin: 0; padding: 0; box-sizing: border-box; } html, body { width: 1920px; height: 1080px; overflow: hidden; background: #000; }
      #scene-${n} { position: relative; width: 1920px; height: 1080px; overflow: hidden; background: #000; }</style>
  </head>
  <body>
    <div id="scene-${n}" data-composition-id="scene-${n}" data-video="${c.video}" data-start="0" data-duration="${dur}" data-width="1920" data-height="1080" data-fps="30"></div>
    <script>
      const { I, bg } = KIT;
${body.replace(/\s+$/, "")}
    </script>
  </body>
</html>
`;
function build(c) {
  const sdir = path.join(c.dir, "scenes");
  if (!existsSync(sdir)) die(`No ${rel(sdir)}/ yet. Write scenes/NN.js files first.`);
  const plan = existsSync(path.join(c.dir, "vo", "plan.json")) ? JSON.parse(readFileSync(path.join(c.dir, "vo", "plan.json"), "utf8")) : {};
  mkdirSync(c.comps, { recursive: true });
  const files = readdirSync(sdir).filter((f) => /^\d\d\.js$/.test(f)).sort();
  if (!files.length) die(`No scenes/NN.js files in ${rel(sdir)}.`);
  let warn = 0;
  for (const f of files) {
    const n = f.slice(0, 2);
    const body = readFileSync(path.join(sdir, f), "utf8");
    if (!body.includes(`KIT.scene("scene-${n}"`)) { console.log(`⚠ scenes/${f}: must call KIT.scene("scene-${n}", [...])`); warn++; }
    const dur = +[...body.matchAll(/\{\s*d:\s*([\d.]+)\s*,/g)].reduce((a, m) => a + Number(m[1]), 0).toFixed(2);
    const want = plan[n]?.sceneSeconds;
    if (want && Math.abs(want - dur) > 0.05) { console.log(`⚠ scene ${n}: shots add up to ${dur}s but the voice needs ${want}s`); warn++; }
    writeFileSync(path.join(c.comps, `scene-${n}.html`), HTML(c, n, dur, body));
    console.log(`✓ scene-${n}.html  ${dur}s`);
  }
  // footage proxies: 1080p, 30 fps, muted, gently graded, keyframe every second (fast seeking)
  const clipsDir = path.join(c.dir, "clips");
  if (existsSync(clipsDir)) {
    mkdirSync(path.join(c.assets, "clips"), { recursive: true });
    for (const f of readdirSync(clipsDir).filter((x) => /\.(mp4|mov|webm|mkv)$/i.test(x))) {
      const out = path.join(c.assets, "clips", f.replace(/\.\w+$/, ".mp4"));
      if (existsSync(out)) continue;
      run("ffmpeg", ["-v", "error", "-y", "-i", path.join(clipsDir, f), "-an", "-t", "30", "-vf",
        "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=30,eq=saturation=0.85:contrast=1.04,colorbalance=rs=0.03:bs=-0.03,format=yuv420p",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-g", "30", "-movflags", "+faststart", out]);
      console.log(`✓ clip proxy ${rel(out)}`);
    }
  }
  // npx is a .cmd on Windows, which Node only spawns through a shell
  const chk = spawnSync("npx -y hyperframes@0.9.52 check", { cwd: path.join(root, "graphics"), encoding: "utf8", shell: true });
  const passed = chk.status === 0 && /Check passed/.test(`${chk.stdout}${chk.stderr}`);
  console.log(passed ? "✓ hyperframes check passed" : `⚠ hyperframes check: ${(chk.stdout || chk.stderr || "").split("\n").filter((l) => /✗|error/i.test(l)).slice(0, 6).join(" | ")}`);
  if (warn) console.log(`${warn} warning(s) above.`);
}

// ---------------------------------------------------------------- render
function render(c, args) {
  const q = ["draft", "delivery"].includes(args[0]) ? args.shift() : "delivery";
  const bash = process.platform === "win32" ? "bash" : "bash";
  // channel intro (profile.brand.introVideo): copied in as scene-00 so the join and the mix put it first
  const intro = ensureIntro(c);
  if (intro) { mkdirSync(path.join(c.dir, "work", q), { recursive: true }); copyFileSync(intro, path.join(c.dir, "work", q, "scene-00.mp4")); }
  run(bash, [path.join(root, "scripts", "render-scenes.sh"), `${c.channel}/${c.video}`, q, ...args]);
  // a scene whose script throws is skipped by the renderer; never mix a video with holes in it
  const planFile = path.join(c.dir, "vo", "plan.json");
  if (existsSync(planFile)) {
    const missing = Object.keys(JSON.parse(readFileSync(planFile, "utf8"))).filter((n) => /^\d+$/.test(n) && !existsSync(path.join(c.dir, "work", q, `scene-${n}.mp4`)));
    if (missing.length) die(`scene(s) ${missing.join(" ")} did not render (see the render log above, often a script error such as "X is not defined"); fix and re-render: npm run explainer -- render ${c.channel}/${c.video} ${q} ${missing.join(" ")}`);
  }
  const out = path.join(root, c.profile.outputDir || `output/${c.channel}`, `${c.video}${q === "draft" ? "-draft" : ""}.mp4`);
  run("node", [path.join(root, "scripts", "mix-explainer.mjs"), `${c.channel}/${c.video}`, path.join(c.dir, "work", q), "--out", out]);
  console.log(`\nDescription credits:\n${c.profile.music?.credit || ""}${existsSync(path.join(c.dir, "clips", "CREDITS.txt")) ? `\n(footage: see ${rel(path.join(c.dir, "clips", "CREDITS.txt"))})` : ""}`);
}

// ---------------------------------------------------------------- status
function status(c) {
  const has = (p) => (existsSync(p) ? "✓" : "·");
  const voCount = existsSync(path.join(c.dir, "vo")) ? readdirSync(path.join(c.dir, "vo")).filter((f) => /^s\d\d\.mp3$/.test(f)).length : 0;
  const scCount = existsSync(path.join(c.dir, "scenes")) ? readdirSync(path.join(c.dir, "scenes")).filter((f) => /^\d\d\.js$/.test(f)).length : 0;
  const htmlCount = existsSync(c.comps) ? readdirSync(c.comps).filter((f) => /^scene-\d\d\.html$/.test(f)).length : 0;
  const out = path.join(root, c.profile.outputDir || `output/${c.channel}`, `${c.video}.mp4`);
  console.log(`${c.profile.displayName} / ${c.video}
  ${has(path.join(c.dir, "script.md"))} script.md
  ${voCount ? "✓" : "·"} voiceover: ${voCount} scene file(s)
  ${scCount ? "✓" : "·"} scene sources: ${scCount}   compositions: ${htmlCount}
  ${has(out)} final: ${rel(out)}`);
}

const c = cmd && cmd !== "setup" ? ctx(slug) : null;
switch (cmd) {
  case "setup": setup(); break;
  case "new": create(c); break;
  case "voice": await voice(c, rest); break;
  case "build": build(c); break;
  case "render": render(c, rest); break;
  case "status": status(c); break;
  case "describe": describe(c); break;
  case "thumbnail": if (rest.includes("--init")) initThumbnail(c); else thumbnail(c); break;
  case "finish":
    render(c, ["delivery"]);
    describe(c);
    if (existsSync(path.join(c.dir, "thumbnail.json"))) thumbnail(c);
    else console.log(`· no thumbnail.json yet: npm run explainer -- thumbnail ${c.channel}/${c.video} --init`);
    break;
  default: die("Usage: npm run explainer -- setup | new | voice | build | render | status | describe | thumbnail | finish <channel>/<video>  (see scripts/explainer.mjs)");
}
