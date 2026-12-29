// Stage "voice": paid ai33 ElevenLabs "George" (channels/deep-time/profile.json voice, speed 0.95) through scripts/explainer.mjs voice
// → vo/sNN.mp3 + .srt + vo/plan.json (cue times). ~1.25 ai33 credits per character: a 4,000-word script ≈ 30,000 credits.
import { run, logTo, ROOT, dirOf } from "../lib.mjs";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
export default async function voice(slug) {
  const log = logTo(slug, "voice");
  const envFile = path.join(ROOT, ".env");
  const free = JSON.parse(readFileSync(path.join(ROOT, "channels/deep-time/profile.json"), "utf8")).voice?.engine === "edge-tts";
  if (free && process.env.GITHUB_ACTIONS === "true") throw new Error("this channel's free voice is made on the PC (AI33_API_KEY is missing for the same reason): keep the PC on, the PC worker does it");
  if (!free && !process.env.AI33_API_KEY && !(existsSync(envFile) && /^AI33_API_KEY=\S+/m.test(readFileSync(envFile, "utf8"))))
    throw new Error("AI33_API_KEY is missing: add it on GitHub → deep-time-auto → Settings → Secrets and variables → Actions → New repository secret (name AI33_API_KEY, value from the .env file on the PC), then press Run next automatic step");
  const chars = readFileSync(path.join(dirOf(slug), "voiceover-ai.txt"), "utf8").length;
  log(`voicing ${chars} characters (${free ? "free voice" : `~${Math.round(chars * 1.25 / 1000)}k ai33 credits`})`);
  run("node", ["scripts/explainer.mjs", "new", `deep-time/${slug}`]);
  const out = run("node", ["scripts/explainer.mjs", "voice", `deep-time/${slug}`]);
  log(out.slice(-4000));
  const credits = +(out.match(/ai33: (\d+) credits used/) || [, 0])[1];
  const plan = JSON.parse(readFileSync(path.join(dirOf(slug), "vo/plan.json"), "utf8"));
  const secs = Object.values(plan).reduce((a, s) => a + s.sceneSeconds, 0);
  if (secs < 24 * 60) log(`⚠ only ${(secs / 60).toFixed(1)} min: the channel minimum is 25 min`);
  return { credits, minutes: +(secs / 60).toFixed(1) };
}
