# Deep Time Auto: plan

Semi-automatic production for **Deep Time** (@DeepTimeDocs, `channels/deep-time`). You pick a topic on the dashboard and
approve twice (script, draft); everything else runs in the cloud or is done by Claude. Same quality bar as video #1
(Megalodon, made by hand 2026-12-10): 25–35 min, ai33 George, real material ≥ ⅓, AI renders only for what no camera could
film, never an AI real person, every fact sourced, description < 5,000 characters with the full credits as pinned comments.

Kept fully separate from Strange Earth Auto: own folder, own GitHub repo, own Worker (`deep-time-studio`), own env names
(`DT_*`), own release tags (`dt-<slug>`). Nothing in `projects/strange-earth-auto/` is used or changed.

## The pipeline (one video)

| # | Stage | Who | Output |
|---|---|---|---|
| 1 | Research | cloud | Wikipedia articles + the open papers / agencies / museum pages they cite (must be on-topic) → `research/*.txt|md`, `sources.json` |
| 2 | Script draft | cloud, free LLM (optional) | `research/draft.md` (never voiced as is). Skipped without a free-LLM key |
| 3 | **Script + fact check** | **Claude** | 16–22 scenes, 3,600–4,600 words, chapters, photo searches, 35–60 AI render prompts, sources, `factcheck.md`. `packet.mjs` rejects answers that break the rules (length, banned words, hype titles, AI prompts naming a real person or showing faces) |
| 4 | **Approve script** | **you** | dashboard. Request changes → back to gate 1 with your note |
| 5 | Voice | cloud | ai33 George (speed 0.95) → `vo/sNN.mp3/.srt`, `vo/plan.json` · ~1.25 credits/char ≈ 30k credits for 4,000 words |
| 6 | Real photos | cloud | Wikimedia Commons per scene, CC/PD only, curl, 1280 px, throttle-aware (≤ 80 min, resumable) → `footage/cNNN-*.jpg`, `credits.json`, `index.json` |
| 7 | AI renders | cloud (Kaggle, free) | FLUX stills → `footage/ai/*.png` as aNN + numbered contact sheets of everything. Skipped without Kaggle secrets |
| 8 | **Scene plan** | **Claude** | `edit.json`: picture per sentence, numbers, era strips, timelines, quotes, music, 3 thumbs. Rejected if real < 33% |
| 9 | Draft render | cloud | scenes (Deep Time kit `dt.js`), draft mix, frame sheets, 720p preview on the dashboard |
| 10 | **Approve draft** | **you** | dashboard. Request changes → back to gate 2 |
| 11 | Final render | cloud | one GitHub job per scene (render.yml), CRF 17 |
| 12 | Mix | cloud | -14 LUFS, captions, music −20 dB under George, no watermark |
| 13 | Description + thumbnails | cloud | `<slug>.description.txt` (< 5,000), `<slug>.credits-comment-N.txt`, `<slug>.thumb-1..3.jpg` |

Your work per video: pick a topic, 2 approvals (+ the two Claude gates in free claude.ai if no Claude Code), upload + "Mark as uploaded".

## Files
```
projects/deep-time-auto/
  studio.mjs        runner (next / run / approve / status) + local dashboard (serve, port 8788)
  packet.mjs        the two Claude gates: build the prompt, check + apply the answer
  build-scenes.mjs  edit.json → graphics/compositions/<slug>/scene-NN.html (megalodon look, generic)
  cloud.mjs         GitHub: job (one video in Actions), render/wait/preview, pull, engine, sync
  stages/           research, script, voice, photos, renders, plan (rough fallback), draft, delivery, mix, music-bed, finish
  queue.json        the topic queue (from channels/deep-time/topics.md; Antarctica rainforest is marked as overlapping Strange Earth)
  dashboard/        the page (same page locally and online)
  worker/           Cloudflare Worker deep-time-studio (password, reads state/, writes state/inbox.json, starts pipeline.yml)
  .github/workflows pipeline.yml (whole video, PC off) · render.yml (final render, matrix per scene)
  engine/           copy of what the cloud needs (scripts, kits, profile, rules, music) — refresh: node cloud.mjs engine
  state/            small files the dashboard reads (queue, per-video auto.json, script, packets, thumbs, description)
```
Project files of a cloud video live in the release `dt-<slug>/project.tgz` (not on the PC). `node cloud.mjs pull <slug>` restores them.

## Setup (done once, needs the user's OK; see the session that built it)
1. GitHub repo `deep-time-auto` (public = unlimited free Actions minutes; only code, state and free-licence photos in it).
2. Fine-grained token for ONLY that repo (Contents, Actions, Workflows: read/write) → `projects/deep-time-auto/.env` as `DT_GH_TOKEN`.
3. `cloud/config.json` "repo" + `worker/wrangler.toml` REPO = `<owner>/deep-time-auto`; `git init` here, push.
4. Worker: `wrangler deploy` in `worker/`, secrets `GH_TOKEN` (the same token) and `DASH_PASSWORD` (also in `.env`).
5. Repo secrets the user adds (Settings → Secrets and variables → Actions): `AI33_API_KEY` (voice; needed from stage 5), Until it exists, the PC does the voice: `node cloud.mjs pc-voice <slug>` (or `sync`) uses the root .env key, uploads, and restarts the cloud run; the PC must be on for that step. Same for AI renders while `KAGGLE_USERNAME` + `KAGGLE_KEY` are missing: the cloud stops at "AI renders" and `node cloud.mjs pc-renders <slug>` (or `sync`) makes them with the PC's Kaggle login (up to ~4.5 h), then the cloud carries on to the scene-plan gate. `"aiRenders": false` on a topic skips them.
   optional `KAGGLE_USERNAME` + `KAGGLE_KEY` (AI renders), optional `GEMINI_API_KEY` / `GROQ_API_KEY` (free draft).

## Commands
```
node projects/deep-time-auto/studio.mjs serve                 # local dashboard http://localhost:8788
node projects/deep-time-auto/studio.mjs status [slug]
node projects/deep-time-auto/packet.mjs build|apply <slug> factcheck|plan [answer.txt]
node projects/deep-time-auto/build-scenes.mjs <slug>
node projects/deep-time-auto/cloud.mjs pull <slug> | runs | engine
```

## Limits (v1)
- No real video clips yet (Megalodon used 6 Commons clips via fetch-videos.mjs); photos + renders + graphics only. Claude can add clips by hand.
- No then/now globe and no core-sample cut-away in the automatic kit yet (era strip, timeline, numbers, quotes, chapter cards, title, end card are in).
- AI renders need Kaggle secrets; without them the plan gate has only real photos (still fine for most topics, real ≥ ⅓ is easy).
- Free claude.ai: the gate-1 packet is large (~150k characters of sources); if it is too long for the free plan, Claude Code does it.

## PC sync task
Windows task **Deep Time Sync** runs `pc-sync.vbs` every 30 min (hidden): `node cloud.mjs sync` → voice / AI renders on the PC while the repo secrets are missing. Log: `cloud/sync.log`. Stop it: `Disable-ScheduledTask -TaskName "Deep Time Sync"`; remove: `Unregister-ScheduledTask -TaskName "Deep Time Sync"`.
