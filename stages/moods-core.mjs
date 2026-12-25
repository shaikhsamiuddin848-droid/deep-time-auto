// MOODS: colour, movement and sound that follow the story (THE SAME FILE in network-auto, strange-earth-auto, deep-time-auto, odd-origins-auto,
// buried-atlas-auto: change it in network-auto and copy it; tests: network-auto/moods.test.mjs).
// A shot in edit.json may carry "mood": suspense | danger | excite | reveal | sad (chosen by network-hq/gate-ai.mjs, moments()).
//   moodShots()  → the picture: colour change, camera, transition (called by build-scenes.mjs)
//   moodSound()  → work/fx-bed.mp3 (own sounds, made here by calculation: no licence needed) + the music goes down / up / stops for a breath
// Without any mood a video still gets the quiet sounds of its own graphics (chapter card, number page, stamp). Sleep channels get nothing.
import { spawnSync } from "node:child_process";
import { existsSync, rmSync, renameSync } from "node:fs";
import path from "node:path";

export const MOODS = ["suspense", "danger", "excite", "reveal", "sad"];
const q = JSON.stringify;
const layer = (bg, at, dur, extra = {}) => ({ js: q(`<div style="width:1920px;height:1080px;background:${bg}"></div>`), x: 0, y: 0, w: 1920, at, anim: "fade", dur, z: 3, ...extra });
const LOOKS = {
  suspense: { filter: "saturate(.5) brightness(.9) contrast(1.12)", cam: [{ scale: 1.02 }, { scale: 1.17 }], tr: "dip",
    layers: (d) => [layer("radial-gradient(ellipse at center,rgba(10,26,58,.2) 25%,rgba(3,8,22,.72) 100%)", 0.1, Math.min(1.8, d * 0.5))] },
  danger: { filter: "saturate(.85) brightness(.86) contrast(1.22)", cam: [{ scale: 1.06 }, { scale: 1.15 }], tr: "cut", shake: true, drift: 0.35,
    layers: (d) => beatsOf(d).map((at) => layer("radial-gradient(ellipse at center,rgba(120,0,0,0) 35%,rgba(150,8,8,.62) 100%)", at, 0.18, { out: +(at + 0.5).toFixed(2) })) },
  excite: { filter: "saturate(1.28) brightness(1.05) contrast(1.08)", cam: [{ scale: 1.0 }, { scale: 1.16 }], tr: "zoom",
    layers: () => [layer("linear-gradient(120deg,rgba(255,150,40,.24),rgba(255,90,60,0) 55%)", 0.05, 0.4)] },
  reveal: { filter: "saturate(1.12) brightness(1.03) contrast(1.06)", cam: [{ scale: 1.2 }, { scale: 1.02 }], tr: "flash", layers: () => [] },
  sad: { filter: "saturate(.28) brightness(.86) contrast(1.02)", cam: [{ scale: 1.08 }, { scale: 1.02 }], tr: "fade", layers: (d) => [layer("rgba(20,26,40,.3)", 0.1, Math.min(2, d * 0.5))] },
};
export const beatsOf = (d) => { const out = []; for (let t = 0.15; t < d - 0.9 && out.length < 6; t += 1.3) out.push(+t.toFixed(2)); return out; }; // red pulse and heartbeat at the same moments

// shots = the built shots of one scene, beats = its shots in edit.json (same order)
export function moodShots(shots, beats) {
  let n = 0;
  beats.forEach((b, i) => {
    const s = shots[i], L = LOOKS[b.mood]; if (!s || !L || b.s.startsWith("g:")) return;
    const moving = !!s.video, near = moving || !!shots[i - 1]?.video, first = beats[i - 1]?.mood !== b.mood;
    if (s.img) { if ((s.imgFilter || "").includes("blur(")) s.over = `<div style="position:absolute;inset:0;filter:${L.filter}">${s.over || ""}</div>`; /* a framed picture takes the colour too */ else s.imgFilter = L.filter; if (!b.scan) s.cam = L.cam; }
    if (first && i > 0 && (!near || ["dip", "fade", "cut"].includes(L.tr))) s.tr = L.tr; // flash and zoom do not reach a video clip under the shot
    if (L.shake && first && !moving) s.shake = [0.05];
    if (L.drift && !moving) s.drift = L.drift;
    s.items.unshift(...L.layers(s.d)); n++;
  });
  return n;
}

// ---------------------------------------------------------------- sound
const SR = 32000;
const noise = () => { let x = 987654321; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 2147483648 - 1; }; }; // always the same noise: a render can be repeated
const make = (sec, f) => { const a = new Float32Array(Math.round(sec * SR)); for (let i = 0; i < a.length; i++) a[i] = f(i / SR, i); return a; };
const band = (freq, res) => { let lo = 0, bp = 0; return (x, t) => { const f = 2 * Math.sin((Math.PI * Math.min(freq(t), SR / 7)) / SR); lo += f * bp; const hi = x - lo - res * bp; bp += f * hi; return bp; }; };
const drop = (from, to, fall) => { let ph = 0; return (t) => { ph += (2 * Math.PI * (to + (from - to) * Math.exp(-t * fall))) / SR; return Math.sin(ph); }; };
export const SOUNDS = {
  boom: () => { const r = noise(), o = drop(95, 38, 8), lp = band(() => 160, 1); return make(2.6, (t) => Math.min(1, t * 200) * (0.9 * o(t) * Math.exp(-t * 2.1) + 1.4 * lp(r(), t) * Math.exp(-t * 7))); },
  hit: () => { const r = noise(), o = drop(170, 58, 22), lp = band(() => 900, 1); return make(0.8, (t) => Math.min(1, t * 400) * (0.8 * o(t) * Math.exp(-t * 7) + 0.5 * lp(r(), t) * Math.exp(-t * 28))); },
  whoosh: () => { const r = noise(), D = 0.85, bp = band((t) => 350 + 2400 * Math.sin((Math.PI * t) / D) ** 2, 0.5); return make(D, (t) => 0.75 * bp(r(), t) * Math.sin((Math.PI * t) / D) ** 2); },
  riser: () => { const r = noise(), D = 3, bp = band((t) => 260 * 14 ** (t / D), 0.45); let ph = 0; return make(D, (t) => { ph += (2 * Math.PI * 90 * 4 ** (t / D)) / SR; const e = (t / D) ** 2.3 * Math.min(1, (D - t) * 60); return e * (0.65 * bp(r(), t) + 0.22 * Math.sin(ph)); }); },
  heart: () => { const a = drop(85, 46, 30), b = drop(80, 42, 30); return make(0.75, (t) => (t < 0.27 ? Math.min(1, t * 150) * a(t) * Math.exp(-t * 13) : 0.7 * Math.min(1, (t - 0.27) * 150) * b(t - 0.27) * Math.exp(-(t - 0.27) * 13))); },
  bell: () => make(2.4, (t) => Math.min(1, t * 80) * [[659.3, 0.3, 1.6], [987.8, 0.22, 2], [1318.5, 0.14, 2.6], [1975.5, 0.06, 3.4]].reduce((s, [f, g, k]) => s + g * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * k), 0)),
  tick: () => make(0.03, (t) => 0.6 * Math.sin(2 * Math.PI * 1900 * t) * Math.exp(-t * 160)),
};
const drone = (len) => { const r = noise(), lp = band(() => 130, 1); return make(len, (t) => Math.min(1, t / 1.4, (len - t) / 0.7) * (0.3 * Math.sin(2 * Math.PI * 55 * t) + 0.26 * Math.sin(2 * Math.PI * 55.8 * t) + 0.16 * Math.sin(2 * Math.PI * 82.6 * t) + 0.1 * Math.sin(2 * Math.PI * 116.7 * t) * (0.6 + 0.4 * Math.sin(1.1 * t)) + 0.5 * lp(r(), t))); };

// what sounds when: { cues: [[second, sound, level, length?]], music: [[from, to, dB]] }
export function soundPlan(plan, edit, chapters = {}, { cartoon = false } = {}) {
  const cues = [], music = [], all = []; let acc = 0;
  const big = cartoon ? "hit" : "boom", add = (t, s, g, len) => { if (t >= 0) cues.push([+t.toFixed(3), s, g, len]); };
  for (const n of Object.keys(plan).sort()) {
    const beats = edit.scenes?.[n] || [];
    beats.forEach((b, i) => all.push({ ...b, n, i, at: acc + b.t, end: acc + (beats[i + 1]?.t ?? plan[n].sceneSeconds) }));
    if (chapters[n]) add(acc + 0.5, big, 0.42);
    acc += plan[n].sceneSeconds;
  }
  for (let i = 0; i < all.length; i++) {
    const b = all[i], d = b.end - b.at, mood = b.s.startsWith("g:") ? null : b.mood, before = all[i - 1], start = before?.mood !== b.mood;
    if (b.s === "g:title") add(b.at + 0.4, big, 0.45);
    else if (b.s.startsWith("g:") && b.s !== "g:end" && !(b.i === 0 && chapters[b.n])) add(b.at - 0.2, "whoosh", 0.3);
    if (b.num?.to) for (let k = 0; k < 10; k++) add(b.at + 0.55 + 0.012 * k * k + 0.05 * k, "tick", 0.16);
    if (b.stamp) add(b.at + 1.0, "hit", 0.4);
    if (!MOODS.includes(mood)) continue;
    if (start) { // the whole run of shots with this mood
      let e = i; while (all[e + 1]?.mood === mood && !all[e + 1].s.startsWith("g:")) e++;
      const end = all[e].end, next = all[e + 1], turn = next && ["reveal", "danger", "excite"].includes(next.mood);
      if (mood === "suspense") {
        add(b.at, "drone", 0.5, end - b.at); music.push([b.at, turn ? Math.max(b.at, end - 0.9) : end, -5]);
        for (let t = Math.max(b.at + 1, end - 7); t < end - (turn ? 1 : 0.8); t += 1.15) add(t, "heart", 0.42);
        if (turn) { if (end - b.at >= 3) add(end - 3, "riser", 0.5); music.push([end - 0.9, end + 0.1, -26]); } // a breath of silence before the turn
      }
      if (mood === "danger") { add(b.at, big, 0.7); music.push([b.at, end, 1.5]); }
      if (mood === "excite") { music.push([b.at, end, 3]); if (!cartoon) for (let t = b.at; t < end - 0.4; t += 0.5) add(t, "hit", (Math.round((t - b.at) * 2) % 4 ? 0.13 : 0.24)); }
      if (mood === "reveal") { add(b.at, big, 0.6); add(b.at + 0.08, "bell", 0.42); }
      if (mood === "sad") music.push([b.at, end, -4]);
    }
    if (mood === "danger") for (const t of beatsOf(d)) add(b.at + t, "heart", 0.45);
    if (mood === "excite") add(b.at - 0.35, "whoosh", 0.36);
  }
  return { cues: cues.sort((a, b) => a[0] - b[0]), music, total: acc };
}

export function moodSound({ proj, plan, edit, chapters, bed, sleep = false, cartoon = false }) {
  const out = path.join(proj, "work/fx-bed.mp3"); rmSync(out, { force: true });
  if (sleep || !plan || !edit?.scenes) return null;
  const { cues, music, total } = soundPlan(plan, edit, chapters, { cartoon }); if (!cues.length) return null;
  const mix = new Float32Array(Math.ceil(total * SR)), ready = {};
  for (const [t, name, gain, len] of cues) {
    const s = name === "drone" ? drone(len) : (ready[name] ||= SOUNDS[name]()), o = Math.round(t * SR);
    for (let i = 0; i < s.length && o + i < mix.length; i++) mix[o + i] += s[i] * gain;
  }
  const pcm = Buffer.alloc(mix.length * 2); for (let i = 0; i < mix.length; i++) pcm.writeInt16LE(Math.round(Math.tanh(mix[i]) * 32000), i * 2);
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", String(SR), "-ac", "1", "-i", "pipe:0", "-ac", "2", "-ar", "48000", "-c:a", "libmp3lame", "-b:a", "160k", out], { input: pcm, maxBuffer: 1 << 26 });
  if (r.status) throw new Error("fx bed: " + String(r.stderr).slice(-300));
  if (bed && existsSync(bed) && music.length) { // the music follows: soft half-second ramps
    const tmp = bed.replace(/\.mp3$/, ".moods.mp3"), terms = music.filter(([a, b]) => b - a > 0.3).map(([a, b, dB]) => { const k = Math.min(0.5, (b - a) / 3).toFixed(2); return `${dB}*clip((t-${a.toFixed(2)})/${k},0,1)*clip((${b.toFixed(2)}-t)/${k},0,1)`; });
    const m = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", bed, "-af", `volume='pow(10,(${terms.join("+")})/20)':eval=frame`, "-c:a", "libmp3lame", "-b:a", "192k", tmp], { encoding: "utf8", maxBuffer: 1 << 26 });
    if (m.status) { rmSync(tmp, { force: true }); throw new Error("music moves: " + m.stderr.slice(-300)); }
    rmSync(bed, { force: true }); renameSync(tmp, bed);
  }
  return { cues: cues.length, music: music.length };
}
