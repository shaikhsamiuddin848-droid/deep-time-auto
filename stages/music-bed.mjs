// Section music bed timed to vo/plan.json from the Deep Time set (music/deep-time/, Kevin MacLeod CC BY), sections from edit.json "music",
// 4 s crossfades (profile.music.crossfade). The mix puts it at profile.music.dbUnderVoice (-20 dB) under George.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { ROOT, CH, dirOf, readJson, profile } from "../lib.mjs";
import { moodSound } from "./moods-core.mjs";
// the music + the sound effects of the story's moods (work/fx-bed.mp3, picked up by scripts/mix-explainer.mjs); a fault in the effects never stops a video
export function musicBed(slug) {
  const bed = plainBed(slug), proj = dirOf(slug), outline = readJson(path.join(proj, "research/outline.json"), {});
  try { const r = moodSound({ proj, plan: readJson(path.join(proj, "vo/plan.json")), edit: readJson(path.join(proj, "edit.json"), {}), chapters: outline.chapters || {}, bed }); if (r) console.log(`sound: ${r.cues} effects, ${r.music} music moves`); }
  catch (e) { console.log("· sound effects skipped: " + String(e.message).slice(0, 200)); }
  return bed;
}
function plainBed(slug) {
  const proj = dirOf(slug), plan = readJson(path.join(proj, "vo/plan.json")), edit = readJson(path.join(proj, "edit.json"), {});
  const outline = readJson(path.join(proj, "research/outline.json"), {});
  const keys = Object.keys(plan).sort(), start = {}; let acc = 0;
  for (const n of keys) { start[n] = acc; acc += plan[n].sceneSeconds; }
  const total = acc, X = profile().music?.crossfade || 4;
  // default: wonder for the cold open, then rotate the set at every chapter
  const set = ["deep-haze", "dreams-become-real", "the-descent", "dark-fog", "ossuary-1"];
  const def = [["deep-haze", "01"], ...Object.keys(outline.chapters || {}).sort().map((n, i) => [set[(i + 1) % set.length], n])];
  const S = (edit.music && edit.music.length ? edit.music : def)
    .filter(([, n], i, a) => start[n] !== undefined && a.findIndex((x) => x[1] === n) === i).sort((a, b) => start[a[1]] - start[b[1]]);
  const ins = [], parts = [];
  S.forEach(([trk, n], i) => {
    const e = i < S.length - 1 ? start[S[i + 1][1]] : total, len = e - start[n] + (i < S.length - 1 ? X : 0);
    ins.push("-stream_loop", "-1", "-i", path.join(ROOT, "music", CH, `${trk}.mp3`));
    parts.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-16:TP=-2,atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS[s${i}]`);
  });
  let chain = "[s0]";
  for (let i = 1; i < S.length; i++) { parts.push(`${chain}[s${i}]acrossfade=d=${X}:c1=tri:c2=tri[x${i}]`); chain = `[x${i}]`; }
  parts.push(`${chain}atrim=0:${total.toFixed(3)},afade=t=out:st=${Math.max(0, total - 6).toFixed(2)}:d=6[out]`);
  const out = path.join(proj, "work/music-bed.mp3");
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...ins, "-filter_complex", parts.join(";"), "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "192k", out], { encoding: "utf8" });
  if (r.status) throw new Error("music bed: " + r.stderr.slice(-800));
  return out;
}
export const tracksUsed = (slug) => { const e = readJson(path.join(dirOf(slug), "edit.json"), {}); return [...new Set((e.music || []).map((m) => m[0]))]; };
