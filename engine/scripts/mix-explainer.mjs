// Mix per-scene voiceover (and optional music) under a joined explainer video,
// normalise loudness, and write YouTube captions.
//
// usage: node scripts/mix-explainer.mjs <channel>/<video> [scene-video-dir] [--watermark png | --no-watermark] [--music music/file.mp3] [--music-db -16] [--no-music] [--sfx sfx-bed.wav] [--sfx-db -6] [--out output/<channel>/<video>.mp4]
//   e.g. node scripts/mix-explainer.mjs sketchy-money/jensen-huang-scandal projects/sketchy-money/jensen-huang-scandal/work/v2
//
// Expects projects/<channel>/<video>/vo/sNN.mp3 (+ sNN.srt from edge-tts) and <scene-video-dir>/scene-NN.mp4 + joined.mp4.
// Music and its level default to channels/<channel>/profile.json ("music").
// Voice starts 0.3 s into each scene unless an offsets file says otherwise (see VO_OFFSET below).
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const slug = args[0];
const sceneDir = path.resolve(root, args[1] && !args[1].startsWith("--") ? args[1] : `projects/${slug}/work/delivery`);
const opt = (k, d) => { const i = args.indexOf(k); return i > -1 ? args[i + 1] : d; };
const channel = slug.includes("/") ? slug.split("/")[0] : null;
const autoFile = channel && slug.split("/")[1].startsWith(channel + "--") ? path.join(root, "channels", channel, "auto-profile.json") : null; // Start pipeline video of an old channel
const profileFile = autoFile && existsSync(autoFile) ? autoFile : channel ? path.join(root, "channels", channel, "profile.json") : null;
const profile = profileFile && existsSync(profileFile) ? JSON.parse(readFileSync(profileFile, "utf8")) : {};
const music = args.includes("--no-music") ? null : opt("--music", profile.music?.file || null);
const musicDb = Number(opt("--music-db", profile.music?.dbUnderVoice ?? -16)); // level below the voice, after normalising the track
const out = path.resolve(root, opt("--out", `output/${slug}.mp4`));
mkdirSync(path.dirname(out), { recursive: true });
// per-scene voice start overrides, first match wins:
//   projects/<slug>/video.json  { "voOffsets": { "01": 3.4 } }   (written by `npm run explainer -- new`)
//   projects/<slug>/vo/offsets.json  { "01": 3.4 }
//   otherwise { "01": 3.4 } (the original cartoon title card)
const videoJson = path.join(root, "projects", slug, "video.json");
const offsetsFile = path.join(root, "projects", slug, "vo", "offsets.json");
const VO_OFFSET = existsSync(videoJson) && JSON.parse(readFileSync(videoJson, "utf8")).voOffsets
  ? JSON.parse(readFileSync(videoJson, "utf8")).voOffsets
  : existsSync(offsetsFile) ? JSON.parse(readFileSync(offsetsFile, "utf8")) : { "01": 3.4 };
const DEFAULT_OFFSET = 0.3;

const probe = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());
const voDir = path.join(root, "projects", slug, "vo");
const scenes = readdirSync(sceneDir).filter((f) => /^scene-\d\d\.mp4$/.test(f)).sort().map((f) => f.slice(6, 8));
if (!scenes.length) throw new Error(`no scene-NN.mp4 in ${sceneDir}`);

// timeline: where each scene starts, where its voice starts
let t = 0;
const plan = scenes.map((n) => {
  const dur = probe(path.join(sceneDir, `scene-${n}.mp4`));
  const vo = path.join(voDir, `s${n}.mp3`);
  const p = { n, start: t, dur, vo: existsSync(vo) ? vo : null, off: VO_OFFSET[n] ?? DEFAULT_OFFSET };
  t += dur;
  return p;
});
const total = t;
console.log(`${scenes.length} scenes, ${total.toFixed(1)} s${music ? `, music ${path.basename(music)} at ${musicDb} dB` : ", no music"}`);

// ---- captions: shift each scene's edge-tts cues to the global timeline
const ts = (s) => { const ms = Math.round(s * 1000); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`; };
const parse = (s) => { const [h, m, r] = s.split(":"); const [sec, ms] = r.split(","); return +h * 3600 + +m * 60 + +sec + +ms / 1000; };
let srt = [], idx = 1;
for (const p of plan) {
  const f = path.join(voDir, `s${p.n}.srt`);
  if (!existsSync(f)) continue;
  const cues = readFileSync(f, "utf8").replace(/\r/g, "").trim().split(/\n\n+/);
  for (const c of cues) {
    const lines = c.split("\n"); const tm = lines.find((l) => l.includes("-->")); if (!tm) continue;
    const [a, b] = tm.split(" --> ").map(parse);
    const text = lines.slice(lines.indexOf(tm) + 1).join(" ").trim();
    srt.push(`${idx++}\n${ts(p.start + p.off + a)} --> ${ts(p.start + p.off + b)}\n${text}\n`);
  }
}
const srtOut = out.replace(/\.mp4$/, ".srt");
writeFileSync(srtOut, srt.join("\n"), "utf8");

// ---- audio graph
const inputs = ["-i", path.join(sceneDir, "joined.mp4")];
const parts = [];
let k = 1;
for (const p of plan) {
  if (!p.vo) continue;
  inputs.push("-i", p.vo);
  const delay = Math.round((p.start + p.off) * 1000);
  parts.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${delay}|${delay}[v${k}]`);
  k++;
}
const voCount = k - 1;
let graph = parts.join(";") + `;${Array.from({ length: voCount }, (_, i) => `[v${i + 1}]`).join("")}amix=inputs=${voCount}:normalize=0:dropout_transition=0,apad,atrim=0:${total.toFixed(3)}[voice]`;
let mixOut = "[voice]";
if (music) {
  inputs.push("-stream_loop", "-1", "-i", path.resolve(root, music));
  const m = k;
  graph += `;[voice]asplit=2[voiceA][voiceSC]`;
  graph += `;[${m}:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-14:TP=-2,atrim=0:${total.toFixed(3)},volume=${musicDb}dB,afade=t=in:d=2,afade=t=out:st=${(total - 4).toFixed(2)}:d=4[bed]`;
  graph += `;[bed][voiceSC]sidechaincompress=threshold=0.05:ratio=3:attack=30:release=500[ducked]`;
  graph += `;[voiceA][ducked]amix=inputs=2:normalize=0[premix]`;
  mixOut = "[premix]";
}
// optional sound-effects bed (same length as the video): mixed in after the music ducking, at --sfx-db
const fxBed = `projects/${slug}/work/fx-bed.mp3`; // made by the auto pipelines (stages/moods-core.mjs), already at its own level
const sfx = args.includes("--no-sfx") ? null : opt("--sfx", existsSync(path.join(root, fxBed)) ? fxBed : null);
if (sfx) {
  inputs.push("-i", path.resolve(root, sfx));
  const sIdx = k + (music ? 1 : 0);
  graph += `;[${sIdx}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${total.toFixed(3)},volume=${Number(opt("--sfx-db", sfx === fxBed ? -4 : -6))}dB[sfxb];${mixOut}[sfxb]amix=inputs=2:normalize=0[withsfx]`;
  mixOut = "[withsfx]";
}
graph += `;${mixOut}loudnorm=I=-14:TP=-1.5:LRA=11[aout]`;

// optional channel watermark (profile.brand.watermark or --watermark png): small, top-right, semi-transparent.
// Burning it in means re-encoding the video instead of copying it.
const wmFile = args.includes("--no-watermark") ? null : opt("--watermark", profile.brand?.watermark ? path.join(root, "channels", channel, profile.brand.watermark) : null);
let vMap = "0:v", vCodec = ["-c:v", "copy"];
if (wmFile) {
  const wm = profile.brand?.watermarkStyle || {};
  inputs.push("-loop", "1", "-i", path.resolve(root, wmFile));
  const w = k + (music ? 1 : 0) + (sfx ? 1 : 0);
  graph += `;[${w}:v]scale=${wm.size || 96}:-1,format=rgba,colorchannelmixer=aa=${wm.opacity ?? 0.55}[wm];[0:v][wm]overlay=W-w-${wm.margin || 44}:${wm.margin || 44}:shortest=1[vout]`;
  vMap = "[vout]";
  vCodec = ["-c:v", "libx264", "-preset", opt("--preset", "medium"), "-crf", opt("--crf", "18"), "-pix_fmt", "yuv420p"];
}

execFileSync("ffmpeg", ["-v", "error", "-y", ...inputs, "-filter_complex", graph, "-map", vMap, "-map", "[aout]",
  ...vCodec, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", total.toFixed(3), "-movflags", "+faststart", out], { stdio: "inherit" });
console.log(`video:    ${path.relative(root, out)}`);
console.log(`captions: ${path.relative(root, srtOut)} (${idx - 1} cues)`);
