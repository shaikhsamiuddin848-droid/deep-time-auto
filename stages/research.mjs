// Stage "research": Wikipedia articles (en.wikipedia API via curl) + the papers / museum / agency pages they cite
// (+ OmniRoute web search on the PC) → research/*.txt|*.md + research/sources.json (+ research/facts.md with a free LLM).
// The Claude gate later checks the script against these RAW files, never against facts.md.
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { dirOf, topicOf, wikiApi, ask, logTo, webSearch, fetchMd, llmAvailable } from "../lib.mjs";

// sources worth reading for Earth history: journals, preprints' publishers, agencies, museums, universities, science news
const GOOD = /nature\.com|science\.org|sciencemag\.org|pnas\.org|ncbi\.nlm\.nih\.gov|pmc\.|doi\.org|peerj\.com|plos|frontiersin\.org|copernicus\.org|agu|wiley\.com|springer|cell\.com|royalsocietypublishing|cambridge\.org\/core|geoscienceworld|palaeo-electronica|\.gov\b|\.gov\/|usgs\.gov|nasa\.gov|noaa\.gov|nsf\.gov|\.edu\b|\.edu\/|\.ac\.uk|nhm\.ac\.uk|amnh\.org|si\.edu|smithsonianmag\.com|nationalgeographic\.com|newscientist\.com|scientificamerican\.com|sciencedaily\.com|eurekalert\.org|phys\.org|livescience\.com|bbc\.|theguardian\.com|nytimes\.com|reuters\.com|apnews\.com|britannica\.com|unesco\.org|esa\.int|awi\.de|antarctica\.gov\.au|bas\.ac\.uk|mpg\.de|cnrs\.fr|theconversation\.com|quantamagazine\.org|newatlas\.com|smithsonian/i;
const BAD = /wikipedia\.org|wikimedia|youtube\.com|tiktok|instagram|facebook|pinterest|reddit|archive\.org\/details|books\.google|jstor\.org\/stable|worldcat|amazon\./i;

export default async function research(slug) {
  const t = topicOf(slug); if (!t) throw new Error(`${slug} is not in queue.json`);
  const log = logTo(slug, "research");
  const dir = path.join(dirOf(slug), "research"); mkdirSync(dir, { recursive: true });
  const sources = [], seen = new Set();
  // 1. Wikipedia: titles from queue.json ("wiki"), else the top search hits for the topic
  let titles = t.wiki || [];
  if (!titles.length) titles = wikiApi({ action: "query", list: "search", srsearch: t.topic, srlimit: 3 }).query.search.map((s) => s.title);
  for (const title of titles) {
    const j = wikiApi({ action: "query", prop: "extracts|info", explaintext: 1, inprop: "url", redirects: 1, titles: title });
    const pg = Object.values(j.query.pages)[0];
    if (!pg || !pg.extract) { log("✗ no Wikipedia article:", title); continue; }
    const id = `S${sources.length + 1}`, f = `wiki-${pg.title.replace(/[^\w]+/g, "_")}.txt`;
    writeFileSync(path.join(dir, f), `${pg.title}\n${pg.fullurl}\n\n${pg.extract.replace(/\n== (See also|References|External links|Further reading|Notes|Bibliography) ==[\s\S]*$/, "").slice(0, 70000)}`);
    sources.push({ id, kind: "wikipedia", title: pg.title, url: pg.fullurl, file: f }); seen.add(pg.fullurl);
    log(`✓ ${id} Wikipedia: ${pg.title} (${pg.extract.length} chars)`);
  }
  const keep = (u, title, md) => {
    if (sources.some((x) => x.title.slice(0, 50).toLowerCase() === title.slice(0, 50).toLowerCase())) return; // same paper under another URL
    const id = `S${sources.length + 1}`, f = `web-${sources.length + 1}.md`;
    writeFileSync(path.join(dir, f), `${title}\n${u}\n\n${md.slice(0, 24000)}`);
    sources.push({ id, kind: "web", title, url: u, file: f }); seen.add(u);
    log(`✓ ${id} ${title.slice(0, 70)} · ${u}`);
  };
  // a page must be readable AND about the topic: the topic's key words (from the topic + Wikipedia titles) at least 3 times
  const KEYS = [...new Set(`${t.topic} ${titles.join(" ")}`.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 4 && !/^(about|their|which|where|there|first|earth|years|world|island|north|south|great)$/.test(w)))];
  const onTopic = (md) => { const low = md.toLowerCase(); return KEYS.reduce((a, k) => a + (low.split(k).length - 1), 0) >= 3; };
  const looksOk = (md) => md && md.length > 2500 && !/captcha|access denied|are you a robot|enable javascript|subscribe to continue|404 not found|page not found/i.test(md.slice(0, 3000)) && onTopic(md);
  const titleOf = (md, u) => (md.match(/^Title:\s*(.+)$/m) || md.match(/^#\s+(.+)$/m) || [, u])[1].trim().slice(0, 140);
  const want = t.webSources || 6;
  // 2. pages you listed in queue.json ("urls": papers, press releases), always first
  for (const u of t.urls || []) { try { const md = await fetchMd(u); if (looksOk(md)) keep(u, titleOf(md, u), md); else log("· unreadable:", u); } catch (e) { log("· skip", u, e.message.slice(0, 80)); } }
  // 3. web search (PC only: OmniRoute)
  for (const q of t.webQueries || [`${t.topic} study discovery`, `${t.topic} new research`]) {
    if (sources.filter((s) => s.kind === "web").length >= want) break;
    const hits = (await webSearch(q, 6)).filter((h) => h.url && !BAD.test(h.url) && !seen.has(h.url)).slice(0, 2);
    for (const h of hits) { try { const md = await fetchMd(h.url); if (looksOk(md)) keep(h.url, h.title || titleOf(md, h.url), md); } catch (e) { log("· skip", h.url, e.message.slice(0, 80)); } }
  }
  // 4. the reference links of the Wikipedia articles (papers, agencies, museums): the main source in the cloud
  for (const s of sources.filter((x) => x.kind === "wikipedia")) {
    if (sources.filter((x) => x.kind === "web").length >= want) break;
    const j = wikiApi({ action: "query", prop: "extlinks", ellimit: 500, redirects: 1, titles: s.title });
    // readable pages first (open-access papers, agencies, museums, science news); doi.org redirects and paywalls mostly fail → last
    const rank = (u) => /ncbi\.nlm\.nih\.gov\/pmc|pmc\.ncbi|plos|peerj|frontiersin|copernicus|nature\.com\/articles\/s4|sciencedaily|eurekalert|phys\.org|\.gov|nhm\.ac\.uk|amnh|smithsonian|nationalgeographic|newscientist|scientificamerican|livescience|theconversation|bbc\.|theguardian/i.test(u) ? 0 : /doi\.org|wiley|springer|elsevier|sciencedirect|tandfonline|jstor/i.test(u) ? 2 : 1;
    const links = [...new Set((Object.values(j.query.pages)[0].extlinks || []).map((l) => l["*"].replace(/^\/\//, "https://")))].filter((u) => /^https?:/.test(u) && GOOD.test(u) && !BAD.test(u) && !seen.has(u)).sort((a, b) => rank(a) - rank(b));
    log(`· ${links.length} reference links in "${s.title}"`);
    let tried = 0;
    for (const u of links) {
      if (sources.filter((x) => x.kind === "web").length >= want || tried++ >= 18) break;
      seen.add(u);
      try { const md = await fetchMd(u); if (looksOk(md)) keep(u, titleOf(md, u), md); } catch (e) { log("· skip", u, e.message.slice(0, 80)); }
    }
  }
  writeFileSync(path.join(dir, "sources.json"), JSON.stringify(sources, null, 1));
  if (sources.length < 2) throw new Error(`only ${sources.length} source(s): add "wiki" titles or "urls" to the topic in queue.json, then run research again`);
  // 5. fact list (free LLM, optional). Without one Claude reads the raw sources in the gate packet.
  if (!llmAvailable()) {
    writeFileSync(path.join(dir, "facts.md"), `# Research: ${t.topic}\n\nNo free LLM here: Claude writes the script straight from the raw sources.\n\n${sources.map((s) => `- ${s.id} ${s.title}: ${s.url}`).join("\n")}\n`);
    log(`research done: ${sources.length} sources (no fact list: no free-LLM key)`);
    return { sources: sources.length, facts: false };
  }
  const facts = [];
  for (const s of sources) {
    const text = readFileSync(path.join(dir, s.file), "utf8").slice(0, 26000);
    try {
      const out = await ask(`Source ${s.id}: "${s.title}" (${s.url})\n\n${text}\n\n---\nList the 25–45 most important CONCRETE facts in this source about: ${t.topic}. Dates and ages (million years ago), numbers with units, names of scientists/expeditions/ships, what was found where, methods (cores, isotopes, scans), what changed in our understanding, open debates. One fact per line, starting with "- [${s.id}] ". Copy numbers exactly. Nothing that is not in the source.`, { system: "You extract facts from a source text. Never add outside knowledge." });
      facts.push(`## ${s.id} ${s.title}\n${s.url}\n${out.split("\n").filter((l) => /^\s*-\s*\[S\d+\]/.test(l)).join("\n")}`);
      log(`✓ facts from ${s.id}`);
    } catch (e) { log(`· no facts from ${s.id}: ${e.message.slice(0, 100)}`); }
  }
  writeFileSync(path.join(dir, "facts.md"), `# Research: ${t.topic}\n\n${facts.join("\n\n")}\n`);
  log(`research done: ${sources.length} sources → research/facts.md`);
  return { sources: sources.length, facts: true };
}
