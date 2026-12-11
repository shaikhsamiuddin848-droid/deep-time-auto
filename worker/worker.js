// Deep Time Studio online: Cloudflare Worker (free plan) in front of the deep-time-auto GitHub repo. Separate from Strange Earth Studio.
// Reads state/ (written by the cloud runs), writes dashboard actions to state/inbox.json and starts .github/workflows/pipeline.yml for that video.
// Secrets (wrangler secret put): GH_TOKEN (fine-grained, ONLY this repo: Contents + Actions read/write), DASH_PASSWORD.  Vars (wrangler.toml): REPO, BRANCH.
import APP from "../dashboard/index.html";

const STAGE_LIST = [["research", "auto", "Research"], ["script", "auto", "Script draft"], ["factcheck", "claude", "Script + fact check"], ["approve_script", "user", "Approve script"], ["voice", "auto", "Voice (ai33 George)"], ["photos", "auto", "Real photos (Commons)"], ["renders", "auto", "AI renders (Kaggle)"], ["plan", "claude", "Scene plan"], ["draft", "auto", "Draft render"], ["approve_draft", "user", "Approve draft"], ["delivery", "auto", "Final render"], ["mix", "auto", "Mix (-14 LUFS)"], ["finish", "auto", "Description + thumbnails"]].map(([id, who, label]) => ({ id, who, label }));
const SEC = { "content-security-policy": "default-src 'self'; img-src 'self' data:; media-src 'self' https://github.com https://*.githubusercontent.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const SLUG = /^[a-z0-9-]{2,60}$/;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === "/login" && req.method === "POST") {
        const pw = (await req.formData()).get("password") || "";
        if (!env.DASH_PASSWORD || !(await same(pw, env.DASH_PASSWORD))) { await new Promise((r) => setTimeout(r, 800)); return html(LOGIN.replace("<!--err-->", '<p class="err">Wrong password</p>'), 401); }
        return new Response(null, { status: 302, headers: { location: "/", "set-cookie": `dt=${await sign(env)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict` } });
      }
      if (url.pathname === "/logout") return new Response(null, { status: 302, headers: { location: "/", "set-cookie": "dt=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict" } });
      if (!(await authed(req, env))) return url.pathname.startsWith("/api/") ? json({ error: "login" }, 401) : html(LOGIN.replace("<!--err-->", ""));
      const gh = github(env), ref = env.BRANCH || "main";
      if (url.pathname === "/") return html(APP);
      if (url.pathname === "/api/state") return json(await state(gh, env));
      if (url.pathname === "/file") return file(gh, env, url.searchParams.get("path") || "");
      if (url.pathname === "/api/packet") { // Claude packet written by the cloud run into state/<slug>/
        const slug = url.searchParams.get("slug") || "", gate = url.searchParams.get("gate") || "";
        if (!SLUG.test(slug) || !["factcheck", "plan"].includes(gate)) return json({ error: "bad request" }, 400);
        const r = await gh(`/contents/state/${slug}/packet-${gate}.txt?ref=${ref}`, { accept: "application/vnd.github.raw", raw: true });
        if (!r.ok) return json({ error: "the packet is not ready yet (the cloud run writes it)" }, 404);
        const tree = await gh(`/git/trees/${ref}?recursive=1`);
        const images = (tree?.tree || []).map((x) => x.path).filter((p) => gate === "plan" && new RegExp(`^state/${slug}/contact-\\d+\\.jpg$`).test(p)).sort((a, b) => parseInt(a.split("contact-")[1]) - parseInt(b.split("contact-")[1])).map((p) => "/file?path=" + encodeURIComponent(p));
        return json({ text: await r.text(), images });
      }
      if (req.method !== "POST" || req.headers.get("x-dt") !== "1") return json({ error: "not found" }, 404);
      const body = await req.json().catch(() => ({}));
      if (url.pathname === "/api/answer") {
        if (!SLUG.test(body.slug || "") || !["factcheck", "plan"].includes(body.gate) || String(body.text || "").trim().length < 50) return json({ error: "bad request" }, 400);
        const p = `state/${body.slug}/answer-${body.gate}.txt`, cur = await gh(`/contents/${p}?ref=${ref}`);
        await gh(`/contents/${p}`, { method: "PUT", body: { message: `dashboard: Claude answer ${body.gate} ${body.slug}`, content: b64(String(body.text).slice(0, 600000)), branch: ref, ...(cur ? { sha: cur.sha } : {}) } });
        await addAction(gh, env, { id: crypto.randomUUID(), type: "answer", slug: body.slug, gate: body.gate, at: new Date().toISOString() });
        return json({ ok: true, queued: true });
      }
      if (url.pathname === "/api/add") { // new topic → queue.json (applied by a short cloud run)
        const topic = String(body.topic || "").trim().slice(0, 200);
        const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
        if (topic.length < 4 || !SLUG.test(slug)) return json({ error: "write the topic first" }, 400);
        await addAction(gh, env, { id: crypto.randomUUID(), type: "add", slug, topic, title: String(body.title || "").slice(0, 80), angle: String(body.angle || "").slice(0, 400), at: new Date().toISOString() });
        return json({ ok: true, queued: true, slug });
      }
      const type = { "/api/start": "start", "/api/approve": body.ok ? "approve" : "reject", "/api/uploaded": "uploaded", "/api/run": "run" }[url.pathname];
      if (!type || !SLUG.test(body.slug || "")) return json({ error: "bad request" }, 400);
      if ((type === "approve" || type === "reject") && !["approve_script", "approve_draft"].includes(body.gate)) return json({ error: "only the script and draft gates are yours" }, 400);
      await addAction(gh, env, { id: crypto.randomUUID(), type, slug: body.slug, gate: body.gate, note: String(body.note || "").slice(0, 2000), url: String(body.url || "").slice(0, 300), at: new Date().toISOString() });
      return json({ ok: true, queued: true });
    } catch (e) { return json({ error: String(e.message || e) }, 500); }
  },
};

// ---------------------------------------------------------------- auth (cookie = HMAC of the password)
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const sign = (env) => hmac(env.DASH_PASSWORD + "|" + (env.GH_TOKEN || "").slice(-6), "deep-time-studio");
const same = async (a, b) => (await hmac("cmp", a)) === (await hmac("cmp", b));
async function authed(req, env) { if (!env.DASH_PASSWORD) return false; const want = await sign(env); return (req.headers.get("cookie") || "").split(/;\s*/).includes(`dt=${want}`); }

// ---------------------------------------------------------------- GitHub
function github(env) {
  return async (p, { method = "GET", body, accept = "application/vnd.github+json", raw = false } = {}) => {
    const r = await fetch(`https://api.github.com/repos/${env.REPO}${p}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept, "user-agent": "deep-time-studio", "x-github-api-version": "2022-11-28", ...(body ? { "content-type": "application/json" } : {}) } });
    if (raw) return r;
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.status === 204 ? {} : r.json();
  };
}
const b64 = (s) => { const u = new TextEncoder().encode(s); let o = ""; for (let i = 0; i < u.length; i += 0x8000) o += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(o); };
const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), (c) => c.charCodeAt(0)));
async function readJson(gh, env, p, d) { const f = await gh(`/contents/${p}?ref=${env.BRANCH || "main"}`); return f && f.content ? JSON.parse(unb64(f.content)) : d; }
async function kick(gh, env, slug) { // start the cloud run for this video unless one is already waiting to start (it will pick the action up)
  const runs = await gh(`/actions/workflows/pipeline.yml/runs?per_page=20`).catch(() => null);
  if ((runs?.workflow_runs || []).some((r) => ["queued", "pending", "waiting", "requested"].includes(r.status) && (r.display_title || "").endsWith(" " + slug))) return;
  const r = await gh(`/actions/workflows/pipeline.yml/dispatches`, { method: "POST", raw: true, body: { ref: env.BRANCH || "main", inputs: { slug } } });
  if (!r.ok && r.status !== 204) throw new Error(`saved, but the cloud run did not start (GitHub ${r.status}): try again`);
}
async function addAction(gh, env, a) {
  for (let i = 0; i < 4; i++) {
    const cur = await gh(`/contents/state/inbox.json?ref=${env.BRANCH || "main"}`);
    const list = cur && cur.content ? JSON.parse(unb64(cur.content)) : [];
    const key = (x) => [x.type, x.slug, x.gate || ""].join("|"); // the same click within 10 min is saved once
    if (!["answer", "add"].includes(a.type) && list.some((x) => key(x) === key(a) && Date.parse(a.at) - Date.parse(x.at) < 600e3)) return;
    list.push(a);
    const r = await gh(`/contents/state/inbox.json`, { method: "PUT", raw: true, body: { message: `dashboard: ${a.type} ${a.slug}${a.gate ? " " + a.gate : ""}`, content: b64(JSON.stringify(list.slice(-300), null, 1)), branch: env.BRANCH || "main", ...(cur ? { sha: cur.sha } : {}) } });
    if (r.ok) { await kick(gh, env, a.slug); return; }
    if (r.status !== 409 && r.status !== 422) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
  throw new Error("could not save (busy), try again");
}

async function state(gh, env) {
  const ref = env.BRANCH || "main";
  const runs = await gh(`/actions/runs?per_page=30`).catch(() => null);
  const all = runs?.workflow_runs || [], active = all.filter((r) => r.status !== "completed");
  const mine = (r, slug) => (r.display_title || "").endsWith(" " + slug) || (r.display_title || "").includes(" " + slug + " ");
  const runningOf = (slug) => { const r = active.find((x) => mine(x, slug)); return r ? (r.name === "render" ? "final render (cloud)" : "cloud run") : null; };
  const runStarted = (slug) => { const r = active.find((x) => mine(x, slug)); return r ? r.run_started_at || r.created_at : null; };
  const failedRun = (slug) => { const r = all.find((x) => mine(x, slug)); return r && r.status === "completed" && r.conclusion === "failure" ? r.html_url : null; };
  const [tree, queue, inbox, applied] = await Promise.all([gh(`/git/trees/${ref}?recursive=1`), readJson(gh, env, "state/queue.json", null), readJson(gh, env, "state/inbox.json", []), readJson(gh, env, "cloud/applied.json", [])]);
  const q = queue || (await readJson(gh, env, "queue.json", { topics: [] }));
  const paths = new Set((tree?.tree || []).map((x) => x.path)), done = new Set(applied);
  const pending = inbox.filter((a) => !done.has(a.id));
  const topics = await Promise.all(q.topics.map(async (t) => {
    const pend = pending.filter((a) => a.slug === t.slug);
    if (t.manual || !paths.has(`state/${t.slug}/auto.json`)) return { ...t, pending: pend, running: runningOf(t.slug), failedRun: failedRun(t.slug) };
    const live = runningOf(t.slug) && paths.has(`state/${t.slug}/progress.json`);
    const [st, rel, prog] = await Promise.all([readJson(gh, env, `state/${t.slug}/auto.json`, null), readJson(gh, env, `state/${t.slug}/release.json`, {}), live ? readJson(gh, env, `state/${t.slug}/progress.json`, null) : null]);
    const S = (f) => `state/${t.slug}/${f}`, files = [];
    const add = (label, f) => { if (paths.has(S(f))) files.push({ label, path: S(f) }); };
    add("Script", "script.md"); add("Claude fact check", "factcheck.md"); add("Sources", "sources.json"); add("Draft frame sheet", "sheet-draft.jpg");
    if (rel.draftPreview) files.push({ label: "Draft video", url: rel.draftPreview });
    for (const f of [...paths].filter((p) => p.startsWith(S("")) && /^(thumb-\d\.jpg|description\.txt|credits-comment-\d\.txt|srt)$/.test(p.slice(S("").length)))) files.push({ label: "Final: " + f.slice(S("").length), path: f });
    if (rel.final) files.push({ label: "Final: video (mp4)", url: rel.final });
    return { ...t, state: st, files, pending: pend, running: runningOf(t.slug), runStarted: runStarted(t.slug), progress: prog, failedRun: failedRun(t.slug) };
  }));
  const adds = pending.filter((a) => a.type === "add" && !q.topics.some((t) => t.slug === a.slug)).map((a) => ({ slug: a.slug, topic: a.topic, title: a.title, status: "idea", pending: [a] }));
  return { ...q, topics: [...topics, ...adds], stages: STAGE_LIST, online: true, cloudRuns: active.map((r) => r.display_title) };
}
async function file(gh, env, p) {
  if (!/^state\/[a-z0-9-]+\/[\w.-]+$/.test(p)) return json({ error: "not found" }, 404);
  const r = await gh(`/contents/${p}?ref=${env.BRANCH || "main"}`, { accept: "application/vnd.github.raw", raw: true });
  if (!r.ok) return json({ error: "not found" }, 404);
  const type = { md: "text/plain; charset=utf-8", txt: "text/plain; charset=utf-8", srt: "text/plain; charset=utf-8", json: "application/json", jpg: "image/jpeg" }[p.split(".").pop()] || "application/octet-stream";
  return new Response(r.body, { headers: { "content-type": type, "cache-control": "private, max-age=60", ...SEC } });
}
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store", ...SEC } });
const html = (h, s = 200) => new Response(h, { status: s, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...SEC } });
const LOGIN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deep Time Studio</title>
<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600&family=IBM+Plex+Sans:wght@400;600&display=swap" rel="stylesheet">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0c0e;color:#ece6d9;font:16px 'IBM Plex Sans',system-ui,sans-serif}form{background:#1c1f22;border:1px solid #2a2e32;border-radius:12px;padding:28px;width:min(340px,90vw)}h1{color:#ece6d9;font:600 26px Cinzel,Georgia,serif;letter-spacing:.2em;margin:0 0 4px}.s{color:#c5d36a;font:12px monospace;letter-spacing:.3em;margin-bottom:16px}input,button{width:100%;box-sizing:border-box;padding:11px;border-radius:8px;border:1px solid #2a2e32;font-size:16px;margin-top:10px}input{background:#0b0c0e;color:#ece6d9}button{background:#c5d36a;color:#0b0c0e;font-weight:700;border:0;cursor:pointer}.err{color:#e8907e}</style></head>
<body><form method="post" action="/login"><h1>DEEP TIME</h1><div class="s">STUDIO</div><!--err--><input type="password" name="password" placeholder="Password" autofocus required><button>Sign in</button></form></body></html>`;
