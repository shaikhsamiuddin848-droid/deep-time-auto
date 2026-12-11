# Deep Time Auto: the two Claude gates

Free AI writes nothing that is published. Two steps are Claude's job and can never be skipped (the Strange Earth trial showed
free models invent dates, numbers and quotes, and photo search returns same-name places and junk). Read
`channels/deep-time/rules.md` first.

Both gates go through ONE path: `packet.mjs` builds the prompt, Claude answers in the exact format, `packet.mjs apply` checks
the answer against the channel rules and only then writes the files and opens the next step. The same packet works in
**Claude Code** (subscription) and in the **free claude.ai chat** (dashboard → Copy packet → paste → Submit).

## Which video waits?
Online (the videos live in the cloud): open the dashboard, or on the PC
```
node projects/deep-time-auto/cloud.mjs pull <slug>          # restore the project files from release dt-<slug>
node projects/deep-time-auto/studio.mjs status <slug>
```

## Gate 1: script + fact check (stage `factcheck` = waiting)
```
node projects/deep-time-auto/packet.mjs build <slug> factcheck      # → projects/deep-time/<slug>/work/packet-factcheck.txt
```
1. Read the packet: rules, the free-AI draft (if any) and the RAW sources (`research/*.txt|*.md`). Write the answer in the
   packet's format: 16–22 scenes, 3,600–4,600 words (~25–30 min with George at 0.95), chapters, per-scene Commons search
   phrases, 35–60 AI render prompts (never a real or named person), 6–14 sources with URLs, and the FACTCHECK notes
   (which source backs each key number). Every number, date, name and quote must be in a source; disputed points get both sides.
2. Save it as `projects/deep-time/<slug>/work/answer-factcheck.txt`, then
   `node projects/deep-time-auto/packet.mjs apply <slug> factcheck projects/deep-time/<slug>/work/answer-factcheck.txt`
   (fix whatever the check reports and apply again).
3. Online: put the same text into the dashboard's answer box (or commit it as `state/<slug>/answer-factcheck.txt` and add an
   `answer` action) so the cloud run applies it. The user then approves the script on the dashboard (that starts the paid voice).
   If the user sent it back, the note is in the packet ("THE CHANNEL OWNER ASKED FOR THESE CHANGES").

## Gate 2: scene plan (stage `plan` = waiting, after voice + photos + renders)
```
node projects/deep-time-auto/packet.mjs build <slug> plan          # + the contact sheets in work/photos/contact-N.jpg
```
1. Look at EVERY contact sheet (cNNN real photos, aNN AI renders). Mark wrong-place / off-topic / junk photos.
2. Answer with the JSON plan: a picture per sentence group (5–7 s, on cue times), real ≥ ⅓ of the running time, 4–8 big
   numbers, era strips / timelines / quotes where they help, `note` captions that are TRUE, music sections, 3 thumbnails
   (2–4 words that do not repeat the title, no real people).
3. `node projects/deep-time-auto/packet.mjs apply <slug> plan <answer file>` → builds the scenes and prints real/AI share +
   warnings (`work/build-scenes.txt`). Then the draft renders by itself (cloud) or `node projects/deep-time-auto/studio.mjs next <slug>`.
4. Look at the draft frame sheet (`work/check/sheet-draft.jpg`) before the user is told the draft is ready.

## After the user approves the draft
The cloud runs final render (one job per scene) → mix (-14 LUFS, no watermark) → description (< 5,000 chars) + pinned-comment
credit files + 3 thumbnails. Look at the thumbnails and the description once before telling the user it is ready.
