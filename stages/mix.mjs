// Stage "mix": music bed + George, -14 LUFS, captions, no watermark (top-right holds the AI/credit tags) → output/deep-time/<slug>.mp4 + .srt
import { run, logTo, dirOf, rel } from "../lib.mjs";
import { musicBed } from "./music-bed.mjs";
import path from "node:path";
export default async function mix(slug) {
  const log = logTo(slug, "mix");
  const bed = musicBed(slug);
  const out = run("node", ["scripts/mix-explainer.mjs", `deep-time/${slug}`, rel(path.join(dirOf(slug), "work/delivery")), "--no-watermark", "--music", rel(bed), "--out", `output/deep-time/${slug}.mp4`]);
  log(out.slice(-3000));
  return { lufs: +(out.match(/(-?\d+(\.\d+)?) LUFS/) || [, NaN])[1], file: `output/deep-time/${slug}.mp4` };
}
