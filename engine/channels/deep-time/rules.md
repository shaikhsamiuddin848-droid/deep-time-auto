# Deep Time: channel rules

**LENGTH (user, 2026-12-31, stronger than every other length in this file): each video is UNDER 12 minutes; aim for 9–11 minutes.** One strong story, no filler; a fresh question or reveal every 1–2 minutes.

New faceless Earth-discovery channel, set up 2026-12-09 from the niche study in `channels/_research/discovery-niche.md` (New Nature, Astrum Earth, Mr. Science: ~1M+ median views with honest curiosity titles and cinematic visuals). Read `profile.json` first.

## Lane (vs. Strange Earth)
- **Deep Time = Earth's lost past and the discoveries that revealed it**: past worlds, ancient climates, giant animals, impacts, ice ages, oldest rocks/ice/water, lost land, mass extinctions, early humans' world (never real named people).
- **Strange Earth = strange real places as they are today.** If a topic sits on both topic lists, it is made on one channel only (check both `topics.md` before starting).

## Format (fixed)
- **Voiceover only.** No AI avatar, no presenter, no talking head, no split-screen host (user decision 2026-12-09).
- **25–35 min**, script **3,000–5,000 words** (aim ~4,000). Never pad: if the story runs out at 22 min, add a second discovery thread, not filler.
- 1920×1080, calm British narrator (ai33 **George**, see profile), slow premium pace, a cut every **5–7 s**.
- One video a week at most; quality over quantity.

## Script structure
1. **Cold open (0:00–0:30)**: drop straight into the place/past world + one "impossible" true fact + the question. No "Welcome to Deep Time", no channel intro, no "in this video".
2. **The world as it was** (immersive, second person allowed: "If you stood here 90 million years ago…").
3. **How we found out**: the discovery story in order (first clue → the people/expedition → the drill core / fossil / scan → the paper). Real scientists are named and quoted from their papers/interviews; they are never AI-drawn.
4. **What it changed** ("We were wrong about…"): the old idea vs the new evidence. Where scientists still argue, say so and give both sides.
5. **Today's stake**: why it matters now (climate, sea level, a new expedition, a race, a risk). End on a quiet, memorable line, then a one-line subscribe ask at most.
- 5–8 chapters, each with a chapter card. Every 2–3 min a fresh question or reveal to keep retention.
- **Every claim true and sourced** (paper, agency, museum). Numbers checked twice. Use "scientists think / the evidence suggests" where it isn't settled. No made-up quotes, no invented "NASA said".
- AI text via OmniRoute (`npm run llm`) is a draft only; Claude checks every fact and every line against these rules.

## Titles
- Honest curiosity, short (≤ ~60 chars). Winning formats:
  - "When Antarctica Was a Jungle" / "When the Mediterranean Dried Up"
  - "We Were Wrong About Megalodon"
  - "What They Found Inside the Oldest Ice on Earth"
  - "The Crater That Shouldn't Exist"
- **Never**: NASA CONFIRMED, SHOCKING, BREAKING, UNREAL, WATCH NOW, "scientists are terrified", all caps, emoji, fake urgency, claims the video doesn't prove.
- "(4K)" or "(No AI narration)" are not used: the visuals include AI renders and we say so.

## Thumbnails
- One big cinematic visual (a photoreal past-world render or a striking real photo), dark obsidian edges.
- **2–4 words** in wide-spaced **Cinzel**, limestone white, one word in lichen green; optional tiny Plex Mono era tag ("66 MILLION YEARS AGO").
- No arrows, red circles, news bars, logos (NASA/CNN/etc.), shocked faces, real people. Premium and quiet beats loud.
- Make 3 options per video; the user picks (YouTube Test & Compare).

## Visuals
- **At least a third real material**: expedition/ship footage, fossils, cores, dig sites, NASA/NOAA/USGS/NSF imagery, museum photos, maps (`npm run archive`, agency media libraries; credits in `projects/deep-time/<video>/footage/credits.json`).
- **AI renders** (`npm run kaggle`) for the past and the unseeable: ancient landscapes, extinct animals, cut-aways, deep sea, ice-sheet interiors. Photoreal, nature-documentary framing. Tag **AI RECONSTRUCTION** small in a corner when a render could pass for a photo.
- **Never AI-generate real people** (scientists, explorers, any named person). Anonymous prehistoric humans only from behind/silhouette, never presented as a specific individual.
- Stock (`npm run footage`) only when it honestly matches what is said (generic ocean/ice/rock is fine with general narration; never stock of a different site posing as the real one).
- No fake news bars, LIVE tags, channel logos of real broadcasters or agencies over footage.
- Vary shot types: render, real photo, map/globe, core-sample cut-away, era strip, big number, real footage — never two of the same in a row for long.

## Look (must stay distinct, see `channels/STYLES.md`)
- Colours: obsidian black, basalt grey, limestone white, **lichen green** accent, iron-oxide red only for danger/extinction moments.
- Fonts: Cinzel (titles, wide-spaced), IBM Plex Sans (text), IBM Plex Mono (eras, numbers, data).
- Signature graphics: **era strip** (geologic-time ribbon with sliding marker), **core sample** cut-away, **then/now globe**, **LAYER I** chapter cards with a strata wipe, Plex Mono count-ups.
- Never reuse another channel's cards: no DOC cards, no Strange Earth pin tags/parchment, no Last Light CHAPTER cards, no Impact Desk paper.

## Audio
- Voice: ai33 George (`elevenlabs_JBFqnCBsd6RMkjVDRZzb`), speed 1.0. Check credits before voicing a 4,000-word script.
- Music: own set in `music/deep-time/` (ambient wonder / slow cinematic / low tension), −20 dB under voice, switch per chapter with 4 s crossfades. Licensed only (Epidemic Sound or CC BY with credit).
- Light SFX only (wind, water, distant rumble) under renders; no whooshes on every cut.
- Final loudness −14 LUFS; captions `.srt` delivered with the video.

## Publishing
- Description: 2-line hook (no clickbait), chapters, **sources** (papers with year, agencies, museums), footage/photo credits, music credit, AI disclosure line + footer from profile.json.
- Tick YouTube's "altered or synthetic content" box when AI renders are realistic.
