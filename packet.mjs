// The two Claude gates, as one prompt each ("packet") + a strict check of Claude's answer.
// Works the same with Claude Code (subscription) and with the FREE claude.ai chat (dashboard: Copy packet → paste → Submit answer).
//   buildPacket(slug, gate) → { text, images }   gate = factcheck (write/rewrite + fact check the script) | plan (picture per sentence)
//   applyAnswer(slug, gate, answer)               parse, check against the Deep Time rules, write the files, open the next step
//   node projects/deep-time-auto/packet.mjs build <slug> <factcheck|plan>
//   node projects/deep-time-auto/packet.mjs apply <slug> <factcheck|plan> <answer.txt>
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from "node:fs";
import path from "node:path";
import { ROOT, CH, dirOf, readJson, writeJson, setStage, loadState, rel, topicOf, words } from "./lib.mjs";
import { useClips, clipRule, clipTag } from "./stages/clips-core.mjs";

const RULES = () => readFileSync(path.join(ROOT, "channels", CH, "rules.md"), "utf8").replace(/\r/g, "");
export const MUSIC = () => readdirSync(path.join(ROOT, "music", CH)).filter((f) => /\.mp3$/.test(f) && f !== "main.mp3").map((f) => f.replace(/\.mp3$/, ""));
const BANNED = /welcome to deep time|in this video|smash (that|the) like|nasa confirmed|mind-?blowing|\binsane\b|\[S\d+\]|narrator:/i;
const BANNED_TITLE = /nasa confirmed|shocking|breaking|unreal|watch now|terrif|[!?]{2}|[A-Z]{5,}.*[A-Z]{5,}/;
const SCENES = [16, 26], WORDS = [3000, 5200];

// ---------------------------------------------------------------- gate 1: script + fact check
function sourcesText(slug, max = 150000) {
  const d = dirOf(slug), sources = readJson(path.join(d, "research/sources.json"), []);
  let left = max;
  return sources.map((s) => {
    const f = path.join(d, "research", s.file);
    const body = (existsSync(f) ? readFileSync(f, "utf8").replace(/\r/g, "") : "").slice(0, Math.min(s.kind === "wikipedia" ? 32000 : 14000, Math.max(3000, left)));
    left -= body.length;
    return `### SOURCE ${s.id}: ${s.title}\n${s.url}\n\n${body}`;
  }).join("\n\n");
}
function factcheckPacket(slug) {
  const d = dirOf(slug), t = topicOf(slug) || { topic: slug };
  const st = loadState(slug), request = st.stages.factcheck.request || st.stages.approve_script.note && st.stages.approve_script.status === "rejected" && st.stages.approve_script.note;
  const draftF = path.join(d, "research/draft.md"), old = path.join(d, "voiceover-ai.txt");
  const draft = existsSync(old) && readFileSync(old, "utf8").trim() ? readFileSync(path.join(d, "script.md"), "utf8") : existsSync(draftF) ? readFileSync(draftF, "utf8") : "";
  return `You are the writer and fact checker for the faceless YouTube documentary channel DEEP TIME (@DeepTimeDocs): voiceover-only films about Earth's lost past and the discoveries that revealed it.
TOPIC: ${t.topic}${t.angle ? "\nANGLE: " + t.angle : ""}${t.title ? "\nWORKING TITLE: " + t.title : ""}
Below: the channel rules, ${draft ? "a DRAFT (" + (existsSync(old) && readFileSync(old, "utf8").trim() ? "the current script" : "written by a free AI model: it often invents dates, numbers and quotes") + "), " : ""}and the RAW SOURCES (Wikipedia + the papers, agencies and museum pages they cite).

YOUR JOB: ${draft ? "rewrite the draft into" : "write"} the full narration of a 25–30 minute documentary, using ONLY facts in the RAW SOURCES.
- ${SCENES[0]}–${SCENES[1] - 2} scenes (aim 20). Each scene = ONE paragraph of spoken narration, ~180–230 words; the last scene ~90 words. TOTAL 3,600–4,600 words (George reads ~150 words a minute: 4,000 words ≈ 27 min). Never pad: if the story runs out, add a second discovery thread from the sources.
- Structure: cold open (first 30 s: drop into the past world + ONE impossible true fact + the question; no greeting) → the world as it was (second person allowed: "If you stood here 90 million years ago…") → how we found out (first clue → the people/expedition → the core/fossil/scan → the paper, real scientists named) → what it changed ("we were wrong about…": old idea vs new evidence; where scientists still argue, give both sides) → today's stake → a quiet memorable last line (at most one short subscribe line).
- A fresh question or reveal every 2–3 minutes. Every number, date, name and quote must be in the sources; "scientists think" / "the evidence suggests" where it is not settled. No invented quotes, people or details. Attribute papers by lead author + year.
- American spelling; miles/feet/°F first with metric after; "million years ago" spelled out; numbers written the way they are read aloud. No lists, headings, stage directions or source tags inside the narration.
- Title: ≤ 60 characters, honest curiosity ("When ___ Was ___", "We Were Wrong About ___", "What They Found Inside ___", "The ___ That Shouldn't Exist"); never NASA CONFIRMED / SHOCKING / BREAKING / UNREAL / ALL CAPS / emoji.
- CHAPTERS: 5–8 chapter cards ("LAYER I…"), each starting at a scene (not scene 1), with a 1–4 word name.
- PHOTOS: per scene 2–4 short Wikimedia Commons search phrases for REAL material of what that scene says (fossils, cores, ships, sites, museum specimens, maps, the real scientists' institutions; never a different site posing as this one).
- RENDERS: 35–60 photoreal AI stills (Kaggle FLUX, 16:9) for what no camera could film: past landscapes, extinct animals, deep sea, cut-aways, ice-sheet interiors, the moment of an event. NEVER a real or named person (no scientists, explorers, crews' faces); anonymous prehistoric people only as silhouettes / from behind. Prompt style: "<subject>, <setting>, <light>, cinematic nature documentary still, photorealistic, deep natural colour, crushed black shadows, highly detailed, no text". Name = short-kebab-case.
- SOURCES: the papers/agency pages the video relies on, as they should appear in the YouTube description ("Lead author et al. YEAR, Journal (what it showed): URL"), 6–14 lines, URLs taken from the sources.${request ? `\n- THE CHANNEL OWNER ASKED FOR THESE CHANGES: ${request}` : ""}

ANSWER IN EXACTLY THIS FORMAT (plain text, nothing before or after, keep the <<< >>> markers):
<<<TITLE>>>
the title
<<<ALT TITLES>>>
3 other honest titles, one per line
<<<HOOK>>>
two sentences for the description (no clickbait)
<<<TAGS>>>
10–15 YouTube search tags, comma separated
<<<CHAPTERS>>>
2 | CHAPTER NAME
5 | CHAPTER NAME
(one line per chapter: first scene number | name)
<<<PHOTOS>>>
1: phrase; phrase; phrase
2: …
(one line per scene)
<<<RENDERS>>>
1 | short-name | prompt
1 | other-name | prompt
(scene number | name | prompt; 35–60 lines)
<<<SOURCES>>>
- Author et al. YEAR, Journal (what it showed): https://…
<<<SCENE 1: short scene title>>>
narration paragraph
<<<SCENE 2: short scene title>>>
narration paragraph
… (every scene)
<<<FACTCHECK>>>
- which source supports each key number/date/claim (e.g. "S3: 5.96–5.33 million years ago"), what you changed from the draft and why, and what you left out because sources disagree

========== CHANNEL RULES ==========
${RULES()}
${draft ? `\n========== DRAFT ==========\n${draft.slice(0, 40000)}\n` : ""}
========== RAW SOURCES ==========
${sourcesText(slug)}
`;
}

// persons named in the narration ("paleontologist Kenshu Shimada", "Dr. Smith", "Smith and his team") — never in an AI prompt
function peopleIn(text) {
  const names = new Set();
  for (const m of text.matchAll(/\b(?:Dr\.?|Professor|paleontologist|palaeontologist|geologist|geophysicist|scientist|researcher|explorer|captain|Captain|biologist|chemist|naturalist|student|engineer)\s+((?:[A-Z][\w'’-]+\s){0,2}[A-Z][\w'’-]+)/g)) names.add(m[1]);
  for (const m of text.matchAll(/\b([A-Z][a-z'’-]+ (?:[A-Z]\.\s)?[A-Z][a-z'’-]+)(?:,| and)? (?:and (?:his|her) (?:team|colleagues)|said|wrote|argued|found|named|realized|noticed|led|published)/g)) names.add(m[1]);
  return [...names].flatMap((n) => [n, n.split(/\s+/).at(-1)]).filter((n) => n.length > 3);
}

function applyFactcheck(slug, ans) {
  const d = dirOf(slug), t = ans.replace(/\r/g, "");
  const sec = (name) => (t.match(new RegExp(`<<<${name}>>>\\s*([\\s\\S]*?)(?=\\n<<<|$)`)) || [, ""])[1].trim();
  const title = sec("TITLE").split("\n")[0].replace(/^["“]|["”]$/g, "").trim(), hook = sec("HOOK").replace(/\s*\n\s*/g, " ");
  const scenes = [...t.matchAll(/<<<SCENE\s+(\d+)\s*:\s*([^>]*)>>>\s*([\s\S]*?)(?=\n<<<|$)/g)].map((m) => ({ n: +m[1], title: m[2].trim(), vo: m[3].replace(/\s*\n+\s*/g, " ").trim() }));
  const errs = [], warn = [];
  if (!title) errs.push("no <<<TITLE>>>");
  if (title.length > 70 || BANNED_TITLE.test(title)) errs.push(`title "${title}" breaks the title rules (≤ 60 chars, no hype / caps)`);
  if (scenes.length < SCENES[0] || scenes.length > SCENES[1]) errs.push(`${scenes.length} scenes (needs ${SCENES[0]}–${SCENES[1] - 2})`);
  scenes.forEach((s, i) => { if (s.n !== i + 1) errs.push(`scene numbers out of order at ${s.n}`); if (words(s.vo) < 60) errs.push(`scene ${s.n} is almost empty`); if (words(s.vo) > 420) errs.push(`scene ${s.n} is ${words(s.vo)} words (split it: max ~260)`); });
  const total = scenes.reduce((a, s) => a + words(s.vo), 0);
  if (total < WORDS[0] || total > WORDS[1]) errs.push(`${total} words (needs ${WORDS[0]}–5,000, aim ~4,000 for 25+ min)`);
  const all = scenes.map((s) => s.vo).join(" ");
  const ban = all.match(BANNED); if (ban) errs.push(`narration has a banned phrase / tag: "${ban[0]}"`);
  const chapters = Object.fromEntries(sec("CHAPTERS").split("\n").map((l) => l.match(/^\s*(\d+)\s*[|:]\s*(.+)$/)).filter(Boolean).map((m) => [String(+m[1]).padStart(2, "0"), m[2].trim().toUpperCase().slice(0, 40)]));
  if (Object.keys(chapters).length < 4 || Object.keys(chapters).length > 9) errs.push(`${Object.keys(chapters).length} chapters (needs 5–8)`);
  if (chapters["01"]) delete chapters["01"];
  const photos = Object.fromEntries(sec("PHOTOS").split("\n").map((l) => l.match(/^\s*(\d+)\s*[:.)-]\s*(.+)$/)).filter(Boolean).map((m) => [+m[1], m[2].split(/[;|]/).map((x) => x.trim()).filter(Boolean).slice(0, 4)]));
  if (Object.keys(photos).length < scenes.length * 0.6) errs.push(`photo searches for only ${Object.keys(photos).length} of ${scenes.length} scenes`);
  const renders = sec("RENDERS").split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p.length >= 3 && /^\d+$/.test(p[0]))
    .map(([n, name, ...p]) => ({ scene: +n, name: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40), prompt: p.join(" | ") }));
  if (renders.length < 20) errs.push(`only ${renders.length} AI renders (needs 35–60)`);
  const dup = renders.map((r) => r.name).filter((n, i, a) => a.indexOf(n) !== i); if (dup.length) errs.push(`render names used twice: ${[...new Set(dup)].join(", ")}`);
  const people = peopleIn(all);
  for (const r of renders) {
    const who = people.find((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(r.prompt));
    if (who) errs.push(`render "${r.name}" names a real person (${who}): never AI real people`);
    else if (/\b(portrait|selfie|face of|faces of)\b/i.test(r.prompt)) errs.push(`render "${r.name}" asks for a portrait/face`);
    else if (/\b(man|woman|men|women|person|people|scientists?|explorers?|crew|sailors?|researchers?|geologists?|pal(?:a)?eontologists?|workers?|divers?|miners?|hunters?|child|children|family)\b/i.test(r.prompt.replace(/\b(?:no|without|empty of|devoid of|free of)\s+(?:any\s+)?(?:people|persons?|humans?|figures?|crew|men|women)\b/gi, "")) && !/silhouett|from behind|back view|seen from the back|no faces?|faceless|tiny figure|distant figure/i.test(r.prompt))
      errs.push(`render "${r.name}" shows people: only anonymous silhouettes / from behind ("no faces")`);
  }
  const sources = sec("SOURCES").split("\n").map((l) => l.replace(/^\s*[-•*]\s*/, "").trim()).filter((l) => /https?:\/\//.test(l));
  if (sources.length < 4) errs.push(`only ${sources.length} source lines with a URL (needs 6–14)`);
  if (errs.length) throw new Error("Claude's answer was not used: " + errs.slice(0, 10).join("; ") + (errs.length > 10 ? ` (+${errs.length - 10} more)` : "") + ". Paste this back to Claude and ask for the full answer again in the exact format.");
  if (title.length > 60) warn.push(`title is ${title.length} characters`);
  // files
  const t0 = topicOf(slug) || {}, raw = readJson(path.join(d, "research/sources.json"), []);
  writeFileSync(path.join(d, "script.md"), `# ${slug}\n\nChannel: Deep Time (deep-time) · style: footage · 25–35 min (3,000–5,000 words)\nRules: channels/deep-time/rules.md\nTitle: ${title}\nAlt titles: ${sec("ALT TITLES").split("\n").filter(Boolean).map((a) => `"${a.trim()}"`).join(" · ")}\nFormat: written + fact-checked by Claude from the raw sources (Deep Time Auto), see factcheck.md\n\n`
    + scenes.map((s) => { const n = String(s.n).padStart(2, "0"); return `${chapters[n] ? `# ${chapters[n]}\n\n` : ""}## Scene ${s.n}: ${s.title}\n**VISUAL:** real: ${(photos[s.n] || []).join(" · ")} | AI: ${renders.filter((r) => r.scene === s.n).map((r) => r.name).join(", ")}\n\n**VO:** ${s.vo}\n`; }).join("\n")
    + `\n## Sources\n${sources.map((s) => `- ${s}`).join("\n")}\n\n## Research files\n${raw.map((s) => `- ${s.id} ${s.title}: ${s.url}`).join("\n")}\n`);
  writeFileSync(path.join(d, "voiceover-ai.txt"), scenes.map((s) => s.vo).join("\n\n") + "\n");
  const tags = sec("TAGS").split(/[,\n]/).map((x) => x.replace(/^#/, "").trim()).filter(Boolean).slice(0, 16);
  writeJson(path.join(d, "publish.json"), { title, hook, tags: [...new Set([...tags, "earth history", "science documentary", "Deep Time"])], titleIdeas: sec("ALT TITLES").split("\n").map((x) => x.trim()).filter(Boolean), sources });
  writeJson(path.join(d, "research/outline.json"), { title, chapters, scenes: scenes.map((s) => ({ n: s.n, title: s.title, photoQueries: photos[s.n] || [] })), renders });
  writeFileSync(path.join(d, "factcheck.md"), `# Script + fact check: ${slug} (Claude, ${new Date().toISOString().slice(0, 10)})\n\n${sec("FACTCHECK") || "(no notes given)"}\n\nResult: ${total} words (~${Math.round(total / 150)} min), ${scenes.length} scenes, ${Object.keys(chapters).length} chapters, ${renders.length} AI renders. Title: "${title}"\n`);
  setStage(slug, "script", { status: "done", note: t0 && existsSync(path.join(d, "research/draft.md")) ? "free-LLM draft rewritten by Claude" : "written by Claude from the sources" });
  setStage(slug, "factcheck", { status: "done", note: `Claude: ${total} words, ${scenes.length} scenes${warn.length ? " · ⚠ " + warn.join(", ") : ""}`, request: null, error: null });
  setStage(slug, "approve_script", { status: "waiting" });
  return { words: total, minutes: Math.round(total / 150), scenes: scenes.length, title, renders: renders.length, warn };
}

// ---------------------------------------------------------------- gate 2: scene plan
export function sheetsOf(slug) {
  const dir = path.join(dirOf(slug), "work/photos");
  return existsSync(dir) ? readdirSync(dir).filter((f) => /^contact-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(8)) - parseInt(b.slice(8))) : [];
}
function planPacket(slug) {
  const d = dirOf(slug);
  const plan = readJson(path.join(d, "vo/plan.json")), index = readJson(path.join(d, "footage/index.json"), []);
  const outline = readJson(path.join(d, "research/outline.json"), {}), pub = readJson(path.join(d, "publish.json"), {});
  const request = loadState(slug).stages.plan.request, sheets = sheetsOf(slug);
  const ch = outline.chapters || {};
  const cues = Object.keys(plan).sort().map((n) => `SCENE ${n}${ch[n] ? ` (chapter card: ${ch[n]})` : ""} (length ${plan[n].sceneSeconds}s)\n${plan[n].cues.map((c) => `  ${c[0].toFixed(2)}  ${c[1]}`).join("\n")}`).join("\n");
  const list = index.map((x) => `${x.id} | ${x.kind === "ai" ? "AI RENDER" : x.clip ? clipTag(x) : "real"} | ${x.title.slice(0, 80)} | ${(x.desc || "").slice(0, 120)}${x.date ? " | " + x.date.slice(0, 10) : ""} | scene ${x.scene || "-"}`).join("\n");
  return `You are the picture editor for the faceless YouTube documentary channel DEEP TIME (@DeepTimeDocs). Video: "${pub.title || slug}".
I am attaching ${sheets.length} CONTACT SHEETS (20 numbered pictures each: cNNN = real photos from Wikimedia Commons, aNN = our AI renders, vNN = moving VIDEO CLIPS, the sheet shows one frame of each). LOOK AT EVERY PICTURE. Below: the picture list and every narration sentence with its start time in seconds.

YOUR JOB: choose the picture for every sentence and return the edit plan.
Rules:
- At least ONE THIRD of the running time must be REAL material (cNNN photos: fossils, cores, sites, ships, museum specimens, maps). AI renders (aNN) show what no camera could: the past, extinct animals, the deep, cut-aways. Never show a real photo of a DIFFERENT site/fossil while the narration names this one; mark wrong-place, off-topic, blurry or text-heavy photos "junk" and never use them.
- A cut every 5–7 seconds (never under 3.5 s, never over 9 s); every shot starts exactly on a sentence start time of its scene ("t" = seconds from the scene start; the first shot of each scene is t: 0). Never the same picture twice in a row; vary render / real photo / graphic; reuse a picture at most 3 times in the whole video.
${clipRule(index)}- Scene 01 = the strongest pictures for the cold open.
- Big numbers on 4–8 key facts the narration says: on a picture beat add "num": {"big": "6.5 IN", "unit": "THE BIGGEST TEETH", "note": "short line", "to": 6.5 (optional count-up, plain number)}.
- Era strip when the story jumps in time: {"t": …, "s": "g:era", "era": {"label": "66 MILLION YEARS AGO", "pos": 0.0-1.0 (where on the strip; 1 = today), "left": "OLDEST POINT", "right": "TODAY", "title": "SHORT TITLE"}}.
- Timeline for a sequence of dated discoveries: {"s": "g:timeline", "timeline": [["1909", "the giant jaw"], ["2022", "3D model"]], "hi": index of the item to light}.
- A short quote the narration reads from a paper/interview: {"s": "g:quote", "quote": {"text": "…", "by": "WHO · PAPER YEAR"}}.
- "note": "SHORT TRUE CAPTION" on real photos where it adds information (what, where, year); not on every shot. "pos": "50% 20%" to keep the top of a portrait photo.
- music: 4–7 sections [track, first scene] from: ${MUSIC().join(", ")} (slow ambient / wonder / low tension; switch at chapters).
- thumbs: 3 options {"img": "aNN or cNNN", "l1": "SMALL WORDS", "hl": "BIG WORD", "side": "left"|"right", "era": "66 MILLION YEARS AGO" (optional), "pos": "50% 50%", "zoom": "120%", "size": "96"}: 2–4 words total that do NOT repeat the title, one big focal subject, no real people.${request ? `\n- THE CHANNEL OWNER ASKED FOR THESE CHANGES: ${request}` : ""}

ANSWER WITH ONE JSON CODE BLOCK ONLY:
\`\`\`json
{
 "kinds": { "c001": "real", "c002": "junk" },
 "scenes": {
  "01": [ { "t": 0, "s": "a03" }, { "t": 5.42, "s": "c014", "note": "MEGALODON TOOTH · FLORIDA", "num": { "big": "6.5 IN", "unit": "THE BIGGEST TEETH", "note": "three times a great white's" } }, { "t": 11.9, "s": "g:era", "era": { "label": "23 MILLION YEARS AGO", "pos": 0.6, "left": "66 MYA", "right": "TODAY", "title": "THE MIOCENE" } } ],
  "02": [ { "t": 0, "s": "c019" } ]
 },
 "music": [["deep-haze", "01"], ["the-descent", "05"]],
 "thumbs": [ { "img": "a03", "l1": "NOT A", "hl": "GREAT WHITE", "side": "left", "era": "23–3.6 MILLION YEARS AGO", "pos": "90% 10%", "zoom": "118%", "size": "96" } ]
}
\`\`\`
"kinds": give "real" or "junk" for EVERY cNNN photo and vNN clip. Include EVERY scene (${Object.keys(plan).sort().join(", ")}).

========== PICTURES (id | type | title | description | date | scene it was searched for) ==========
${list}

========== NARRATION (start time in seconds | sentence) ==========
${cues}
`;
}

export function buildPacket(slug, gate) {
  const text = gate === "factcheck" ? factcheckPacket(slug) : gate === "plan" ? planPacket(slug) : null;
  if (!text) throw new Error("gate must be factcheck or plan");
  const d = dirOf(slug); mkdirSync(path.join(d, "work"), { recursive: true });
  writeFileSync(path.join(d, `work/packet-${gate}.txt`), text);
  const images = gate === "plan" ? sheetsOf(slug).map((f) => rel(path.join(d, "work/photos", f))) : [];
  return { text, images, chars: text.length };
}

async function applyPlan(slug, ans) {
  const d = dirOf(slug);
  const m = ans.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, ans.slice(ans.indexOf("{"), ans.lastIndexOf("}") + 1)];
  let j;
  try { j = JSON.parse(m[1]); } catch (e) { throw new Error("Claude's answer is not valid JSON (" + e.message.slice(0, 80) + "). Ask Claude: 'answer again with only the JSON code block'."); }
  const plan = readJson(path.join(d, "vo/plan.json")), index = readJson(path.join(d, "footage/index.json"), []);
  const ids = new Set(index.map((x) => x.id)), errs = [], G = ["g:era", "g:timeline", "g:quote", "g:num", "g:end"];
  for (const n of Object.keys(plan)) if (!j.scenes?.[n]?.length) errs.push(`scene ${n} missing`);
  for (const [n, beats] of Object.entries(j.scenes || {})) {
    if (!plan[n]) { errs.push(`unknown scene ${n}`); continue; }
    beats.forEach((b, i) => {
      if (typeof b.t !== "number" || !b.s) return errs.push(`scene ${n} shot ${i + 1}: needs "t" and "s"`);
      if (i === 0) b.t = 0;
      if (i > 0 && b.t <= beats[i - 1].t) errs.push(`scene ${n}: times not increasing at ${b.t}`);
      if (b.t >= plan[n].sceneSeconds) errs.push(`scene ${n}: shot at ${b.t}s is after the scene ends (${plan[n].sceneSeconds}s)`);
      if (b.s.startsWith("g:")) { if (!G.includes(b.s)) errs.push(`scene ${n}: unknown graphic ${b.s}`); }
      else if (!ids.has(b.s)) errs.push(`scene ${n}: no picture ${b.s}`);
      else if (j.kinds?.[b.s] === "junk") errs.push(`scene ${n}: uses ${b.s} which it marked junk`);
      if (b.s === "g:era" && !b.era?.label) errs.push(`scene ${n} @${b.t}: g:era needs era.label`);
      if (b.s === "g:timeline" && !(b.timeline || []).length) errs.push(`scene ${n} @${b.t}: g:timeline needs timeline`);
      if (b.s === "g:quote" && !b.quote?.text) errs.push(`scene ${n} @${b.t}: g:quote needs quote.text`);
    });
  }
  for (const [trk] of j.music || []) if (!MUSIC().includes(trk)) errs.push(`unknown music track ${trk}`);
  if (errs.length) throw new Error("Claude's plan was not used: " + errs.slice(0, 8).join("; ") + (errs.length > 8 ? ` (+${errs.length - 8} more)` : "") + ". Paste these errors back to Claude and ask for a corrected JSON.");
  for (const x of index) if (x.kind !== "ai" && j.kinds?.[x.id]) x.kind = j.kinds[x.id] === "junk" ? "junk" : "real";
  writeJson(path.join(d, "footage/index.json"), index);
  useClips(j.scenes, plan, index);
  const pub = readJson(path.join(d, "publish.json"), {});
  writeJson(path.join(d, "edit.json"), { scenes: j.scenes, music: j.music || [], thumbs: (j.thumbs || []).filter((t) => ids.has(t.img)).slice(0, 3), title: j.title || null, by: "Claude", titleText: pub.title });
  const { buildScenes } = await import("./build-scenes.mjs");
  const b = buildScenes(slug);
  if (b.realPct < 33) throw new Error(`plan saved, but real material is only ${b.realPct}% (rule: at least a third). Ask Claude to swap some AI renders for real photos.`);
  setStage(slug, "plan", { status: "done", note: `Claude: ${b.summary}${b.warn.length ? " · " + b.warn.length + " warnings" : ""}`, request: null, error: null });
  // a new plan = a new draft: after a draft was sent back, the old one must never count as done (it would be approved again)
  for (const x of ["draft", "approve_draft", "delivery", "mix", "finish"]) if (loadState(slug).stages[x] && loadState(slug).stages[x].status !== "todo") setStage(slug, x, { status: "todo", note: "", error: null });
  return { summary: b.summary, warn: b.warn };
}

export async function applyAnswer(slug, gate, answer) {
  if (!answer || answer.trim().length < 50) throw new Error("paste Claude's whole answer");
  mkdirSync(path.join(dirOf(slug), "work"), { recursive: true });
  writeFileSync(path.join(dirOf(slug), `work/answer-${gate}.txt`), answer);
  if (gate === "factcheck") return applyFactcheck(slug, answer);
  if (gate === "plan") return applyPlan(slug, answer);
  throw new Error("gate must be factcheck or plan");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const [cmd, slug, gate, file] = process.argv.slice(2);
  try {
    if (cmd === "build") { const p = buildPacket(slug, gate); console.log(`✓ projects/deep-time/${slug}/work/packet-${gate}.txt (${p.chars} chars)${p.images.length ? ` + attach ${p.images.length} images:\n  ` + p.images.join("\n  ") : ""}`); }
    else if (cmd === "apply") console.log("✓", JSON.stringify(await applyAnswer(slug, gate, readFileSync(file, "utf8"))));
    else console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 7).join("\n"));
  } catch (e) { console.error("✗", e.message); process.exit(1); }
}
