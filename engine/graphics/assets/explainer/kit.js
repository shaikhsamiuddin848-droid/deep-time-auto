/* Explainer kit: characters, backgrounds, UI pieces and a shot engine for
   Hyperframes scene compositions. Deterministic: no Math.random / Date.
   Load from a composition with <script src="../assets/explainer/kit.js"></script>. */
(function () {
  const INK = "#231d1a";
  const SKIN = "#e9bc93";
  const K = {};

  /* ---------------- CSS ---------------- */
  const css = `
  .clip{position:absolute;inset:0;overflow:hidden}
  .cam{position:absolute;inset:0;transform-origin:50% 50%}
  .cam>svg.bg,.photo{position:absolute;inset:0;width:100%;height:100%}
  .photo{background-size:cover;background-position:center}
  .item{position:absolute}
  .item>svg{display:block;width:100%;height:auto;overflow:visible}
  .o{stroke:${INK};stroke-width:5;stroke-linejoin:round;stroke-linecap:round}
  .o3{stroke:${INK};stroke-width:3;stroke-linejoin:round;stroke-linecap:round}
  .hand{font-family:"Patrick Hand",cursive;color:${INK}}
  .marker{font-family:"Permanent Marker",cursive}
  .type{font-family:"Special Elite",monospace}
  .card{background:#fbf5e6;border:5px solid ${INK};border-radius:18px;padding:16px 32px;box-shadow:8px 8px 0 rgba(0,0,0,.35);text-align:center}
  .tape{position:absolute;top:-22px;left:50%;width:120px;height:38px;margin-left:-60px;background:rgba(240,220,150,.85);transform:rotate(-4deg);border:2px solid rgba(35,29,26,.25)}
  .big{color:#fbf5e6;text-shadow:7px 7px 0 ${INK};text-align:center}
  .stamp{font-family:"Special Elite";color:#c8102e;border:9px solid #c8102e;padding:4px 26px;letter-spacing:.06em;text-align:center;background:rgba(251,245,230,.12)}
  .bubble{background:#fff;border:5px solid ${INK};border-radius:28px;padding:16px 30px;font-family:"Patrick Hand";color:${INK};text-align:center;box-shadow:6px 6px 0 rgba(0,0,0,.25)}
  .bubble:after{content:"";position:absolute;bottom:-34px;left:var(--tail,60px);border:18px solid transparent;border-top:20px solid ${INK}}
  .bubble:before{content:"";position:absolute;bottom:-24px;left:calc(var(--tail,60px) + 4px);border:14px solid transparent;border-top:16px solid #fff;z-index:1}
  .pill{display:inline-block;border:4px solid ${INK};border-radius:12px;padding:2px 18px;font-family:"Permanent Marker";color:#fff}
  .vig{background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.5) 100%);pointer-events:none}
  `;
  K.injectCSS = () => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); };

  /* ---------------- helpers ---------------- */
  const svgWrap = (vb, inner, opt = {}) => {
    const flip = opt.flip ? ` transform="scale(-1 1)"` : "";
    const pos = opt.x !== undefined ? ` x="${opt.x}" y="${opt.y}" width="${opt.w}" height="${opt.h || opt.w * 1.15}"` : "";
    return `<svg viewBox="${vb}" preserveAspectRatio="xMidYMid meet"${pos} overflow="visible"><g${flip}>${inner}</g></svg>`;
  };
  // thick outlined limb: dark stroke then colour stroke on top
  const limb = (d, col, w = 50) =>
    `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w + 10}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const handAt = (x, y, skin = SKIN, r = 24) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${skin}" class="o3"/>`;
  K.limb = limb;

  // arm paths per pose, from shoulders at (+-135, 225)
  const ARMS = {
    stand: { l: "M-135 225 Q-160 340 -150 450", r: "M135 225 Q160 340 150 450", lh: [-150, 460], rh: [150, 460] },
    open: { l: "M-135 225 Q-230 180 -280 60", r: "M135 225 Q230 180 280 60", lh: [-284, 46], rh: [284, 46] },
    think: { l: "M-135 225 Q-160 340 -150 450", r: "M135 225 Q190 330 70 250 Q60 200 52 140", lh: [-150, 460], rh: [50, 130] },
    point: { l: "M-135 225 Q-160 340 -150 450", r: "M135 225 Q240 230 320 160", lh: [-150, 460], rh: [330, 152] },
    shrug: { l: "M-135 225 Q-230 300 -230 200", r: "M135 225 Q230 300 230 200", lh: [-232, 186], rh: [232, 186] },
    phone: { l: "M-135 225 Q-160 340 -150 450", r: "M135 225 Q200 330 110 230 Q96 150 98 80", lh: [-150, 460], rh: [98, 70] },
    box: { l: "M-135 225 Q-170 330 -110 380", r: "M135 225 Q170 330 110 380", lh: [-104, 384], rh: [104, 384] },
    wave: { l: "M-135 225 Q-160 340 -150 450", r: "M135 225 Q250 180 260 40", lh: [-150, 460], rh: [262, 26] },
  };
  const BODY_VB = "-340 -200 680 780";

  /* ---------------- Jensen (caricature) ---------------- */
  function jensenHead(mood) {
    // caricature notes: no glasses, thick silver hair swept up and back, broad face,
    // high cheekbones, big toothy grin with eyes squeezed into crescents.
    const brows = {
      smile: ["M-78 -46 Q-52 -60 -24 -50", "M24 -50 Q52 -60 78 -46"],
      neutral: ["M-78 -48 Q-52 -56 -24 -50", "M24 -50 Q52 -56 78 -48"],
      worried: ["M-78 -40 Q-54 -44 -26 -62", "M26 -62 Q54 -44 78 -40"],
      sad: ["M-78 -38 Q-54 -44 -26 -60", "M26 -60 Q54 -44 78 -38"],
      serious: ["M-78 -54 Q-52 -50 -24 -42", "M24 -42 Q52 -50 78 -54"],
    }[mood] || [];
    const eyes = mood === "smile"
      ? `<path d="M-68 -10 Q-50 -26 -32 -10" fill="none" class="o" stroke-width="6"/><path d="M32 -10 Q50 -26 68 -10" fill="none" class="o" stroke-width="6"/>
         <path d="M-80 -14 L-90 -20 M-80 -6 L-92 -6 M80 -14 L90 -20 M80 -6 L92 -6" stroke="#b8865f" stroke-width="3" stroke-linecap="round"/>`
      : `<path d="M-66 -12 Q-50 -22 -34 -12 Q-50 -4 -66 -12Z" fill="#fff" class="o3"/><circle cx="-50" cy="-12" r="6" fill="${INK}"/>
         <path d="M34 -12 Q50 -22 66 -12 Q50 -4 34 -12Z" fill="#fff" class="o3"/><circle cx="50" cy="-12" r="6" fill="${INK}"/>
         <path d="M-64 2 Q-50 8 -36 2 M36 2 Q50 8 64 2" fill="none" stroke="#c99a74" stroke-width="3" stroke-linecap="round"/>`;
    const mouth = {
      smile: `<path d="M-56 46 Q0 116 56 46 Q0 62 -56 46Z" fill="#fff" class="o"/><path d="M-44 56 Q0 66 44 56" fill="none" stroke="#c9b9a8" stroke-width="3"/><path d="M-40 78 Q0 98 40 78" fill="none" stroke="#e08a7a" stroke-width="4" opacity=".6"/>`,
      neutral: `<path d="M-30 70 Q0 78 30 70" fill="none" class="o"/>`,
      worried: `<path d="M-32 78 Q-16 66 0 76 Q16 86 32 74" fill="none" class="o"/>`,
      sad: `<path d="M-32 86 Q0 64 32 86" fill="none" class="o"/>`,
      serious: `<path d="M-30 74 L30 72" fill="none" class="o"/>`,
    }[mood];
    return `
      <ellipse cx="-108" cy="8" rx="17" ry="27" fill="${SKIN}" class="o"/>
      <ellipse cx="108" cy="8" rx="17" ry="27" fill="${SKIN}" class="o"/>
      <path d="M-104 -30 Q-110 60 -70 104 Q-30 136 0 136 Q30 136 70 104 Q110 60 104 -30 Q100 -112 0 -114 Q-100 -112 -104 -30Z" fill="${SKIN}" class="o"/>
      <path d="M-110 -16 C-126 -100 -92 -170 -18 -184 C40 -196 104 -176 122 -122 C134 -88 124 -50 112 -16 C108 -60 96 -86 70 -96 C46 -106 20 -100 -4 -94 C-34 -104 -72 -96 -92 -70 C-102 -56 -108 -36 -110 -16Z" fill="#dfe2e6" class="o"/>
      <path d="M-70 -104 Q-50 -156 10 -172 M-34 -100 Q-10 -150 56 -166 M6 -98 Q36 -146 100 -142 M44 -100 Q76 -130 114 -110 M-92 -74 Q-96 -130 -46 -164" fill="none" stroke="#aeb3b9" stroke-width="5" stroke-linecap="round"/>
      <path d="M-110 -14 Q-116 -40 -104 -64 L-96 -12Z M112 -14 Q118 -40 108 -64 L100 -12Z" fill="#c8ccd1"/>
      <path d="${brows[0]}" fill="none" stroke="#56565c" stroke-width="10" stroke-linecap="round"/>
      <path d="${brows[1]}" fill="none" stroke="#56565c" stroke-width="10" stroke-linecap="round"/>
      ${eyes}
      <path d="M-6 6 Q-16 34 -6 40 Q6 44 16 38" fill="none" stroke="#b8865f" stroke-width="5" stroke-linecap="round"/>
      <path d="M-86 20 Q-70 40 -74 60 M86 20 Q70 40 74 60" fill="none" stroke="#d29d74" stroke-width="4" stroke-linecap="round"/>
      <path d="M-70 40 Q-80 66 -60 92 M70 40 Q80 66 60 92" fill="none" stroke="#c99a74" stroke-width="4" stroke-linecap="round"/>
      ${mouth}`;
  }
  function jacketBody(pose, skin, jacket = "#1b1b1f", lapel = "#34343c", tee = "#3a3a40") {
    const a = ARMS[pose] || ARMS.stand;
    const behind = pose === "box" ? "" : "";
    return `
      ${behind}
      <rect x="-26" y="100" width="52" height="84" fill="${skin}" class="o"/>
      <path d="M-150 580 L-142 255 Q-132 192 -60 176 L60 176 Q132 192 142 255 L150 580Z" fill="${jacket}" class="o"/>
      <path d="M-46 178 L0 262 L46 178Z" fill="${tee}"/>
      <path d="M-128 230 Q-110 200 -70 188 M128 230 Q110 200 70 188 M-118 330 Q-100 300 -96 260" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="8" stroke-linecap="round"/>
      <path d="M-60 176 L-104 206 L-46 318 L-12 236Z" fill="${lapel}" class="o3"/>
      <path d="M60 176 L104 206 L46 318 L12 236Z" fill="${lapel}" class="o3"/>
      <path d="M40 196 Q30 330 60 580" stroke="#9a9aa4" stroke-width="5" fill="none"/>
      <circle cx="-88" cy="214" r="6" fill="#9a9aa4"/><circle cx="88" cy="214" r="6" fill="#9a9aa4"/><circle cx="-56" cy="300" r="5" fill="#9a9aa4"/>
      <path d="M-128 470 L-60 470 M60 470 L128 470" stroke="#3a3a42" stroke-width="5"/>
      <path d="M-120 300 Q-110 420 -118 560 M120 300 Q110 420 118 560" stroke="#34343c" stroke-width="4" fill="none"/>
      ${limb(a.l, jacket)}${limb(a.r, jacket)}
      ${handAt(a.lh[0], a.lh[1], skin)}${handAt(a.rh[0], a.rh[1], skin)}
      ${pose === "phone" ? `<rect x="80" y="20" width="44" height="80" rx="8" fill="#222" class="o3"/>` : ""}
      ${pose === "box" ? `<path d="M-150 360 L150 360 L140 520 L-140 520Z" fill="#c99a62" class="o"/><path d="M-150 360 L-170 320 L130 320 L150 360" fill="#b88a52" class="o3"/><rect x="-90" y="270" width="70" height="80" fill="#e8dcc0" class="o3"/><path d="M60 330 Q50 260 90 240 M60 330 Q90 280 120 270" fill="none" stroke="#3f8a3a" stroke-width="6"/>` : ""}`;
  }
  const HEAD = (h) => `<g transform="translate(0 34) scale(1.3)">${h}</g>`;
  K.jensen = (o = {}) => svgWrap(BODY_VB, jacketBody(o.pose || "stand", SKIN) + HEAD(jensenHead(o.mood || "smile")), o);
  K.jensenHead = (o = {}) => svgWrap("-140 -190 280 340", jensenHead(o.mood || "smile"), o);

  /* ---------------- Alice: faceless silhouette ---------------- */
  K.alice = (o = {}) => {
    const C = "#17161c", RIM = "#7a6a92";
    const a = ARMS[o.pose || "stand"];
    const inner = `
      <path d="M-150 580 L-130 250 Q-120 190 -60 178 L60 178 Q120 190 130 250 L150 580Z" fill="${C}" stroke="${RIM}" stroke-width="5"/>
      ${`<path d="${a.l}" fill="none" stroke="${RIM}" stroke-width="50" stroke-linecap="round"/><path d="${a.l}" fill="none" stroke="${C}" stroke-width="40" stroke-linecap="round"/>`}
      ${`<path d="${a.r}" fill="none" stroke="${RIM}" stroke-width="50" stroke-linecap="round"/><path d="${a.r}" fill="none" stroke="${C}" stroke-width="40" stroke-linecap="round"/>`}
      <rect x="-24" y="100" width="48" height="84" fill="${C}"/>
      <g transform="translate(0 34) scale(1.3)"><path d="M-104 0 Q-110 -112 0 -116 Q110 -112 104 0 Q100 110 0 120 Q-100 110 -104 0Z" fill="${C}" stroke="${RIM}" stroke-width="5"/>
      <path d="M-118 10 Q-130 -136 0 -140 Q130 -136 118 10 L128 150 Q100 168 76 150 L84 20 Q60 -60 0 -70 Q-60 -60 -84 20 L-76 150 Q-100 168 -128 150Z" fill="${C}" stroke="${RIM}" stroke-width="5"/></g>
      ${o.q ? `<text x="0" y="40" text-anchor="middle" font-family="Permanent Marker" font-size="150" fill="#fbf5e6">?</text>` : ""}`;
    return svgWrap(BODY_VB, inner, o);
  };

  /* ---------------- Narrator (channel host) ---------------- */
  K.narrator = (o = {}) => {
    const mood = o.mood || "smile";
    const mouth = mood === "smile" ? `<path d="M-40 40 Q0 76 40 40" fill="none" class="o"/>`
      : mood === "wow" ? `<ellipse cx="0" cy="56" rx="24" ry="30" fill="#7a2a22" class="o"/>`
      : `<path d="M-26 56 Q0 46 26 58" fill="none" class="o"/>`;
    const inner = `
      ${jacketBody(o.pose || "point", SKIN, "#e4a92a", "#d29a1e", "#e4a92a")}
      <path d="M-60 180 Q0 240 60 180" fill="none" class="o"/>
      <g transform="translate(0 34) scale(1.3)"><path d="M-100 -10 Q-104 100 0 112 Q104 100 100 -10 Q96 -116 0 -118 Q-96 -116 -100 -10Z" fill="${SKIN}" class="o"/>
      <path d="M-108 -10 Q-118 -150 0 -150 Q118 -150 108 -20 Q86 -90 40 -84 Q20 -124 -20 -96 Q-66 -118 -108 -10Z" fill="#2e2622" class="o"/>
      <circle cx="-40" cy="-4" r="9" fill="${INK}"/><circle cx="40" cy="-4" r="9" fill="${INK}"/>
      <path d="M-64 -40 L-22 -46 M22 -46 L64 -40" fill="none" class="o" stroke-width="7"/>
      ${mouth}</g>
      ${o.pose === "point" ? `<line x1="330" y1="152" x2="440" y2="40" class="o" stroke-width="10"/>` : ""}`;
    return svgWrap(BODY_VB, inner, o);
  };

  /* ---------------- generic person ---------------- */
  K.person = (o = {}) => {
    const skin = o.skin || "#e2b48c", suit = o.suit || "#3b4a6b", hair = o.hair || "#3a2a20";
    const mood = o.mood || "neutral";
    const hairShape = {
      short: `<path d="M-104 -10 Q-112 -140 0 -140 Q112 -140 104 -10 Q90 -80 0 -86 Q-90 -80 -104 -10Z" fill="${hair}" class="o"/>`,
      bald: `<path d="M-104 0 Q-108 -40 -96 -50 L-90 0Z M104 0 Q108 -40 96 -50 L90 0Z" fill="${hair}"/>`,
      long: `<path d="M-116 120 Q-130 -140 0 -142 Q130 -140 116 120 L84 120 Q96 -60 0 -80 Q-96 -60 -84 120Z" fill="${hair}" class="o"/>`,
      bun: `<circle cx="0" cy="-150" r="44" fill="${hair}" class="o"/><path d="M-104 -10 Q-112 -140 0 -140 Q112 -140 104 -10 Q90 -80 0 -86 Q-90 -80 -104 -10Z" fill="${hair}" class="o"/>`,
    }[o.style || "short"];
    const mouth = mood === "smile" ? `<path d="M-34 50 Q0 80 34 50" fill="none" class="o"/>`
      : mood === "wow" ? `<ellipse cx="0" cy="60" rx="20" ry="26" fill="#7a2a22" class="o"/>`
      : mood === "angry" ? `<path d="M-30 68 Q0 54 30 68" fill="none" class="o"/>`
      : `<path d="M-24 62 L24 62" fill="none" class="o"/>`;
    const brows = mood === "angry" ? `<path d="M-66 -40 L-24 -24 M24 -24 L66 -40" class="o" stroke-width="8" fill="none"/>` : "";
    const a = ARMS[o.pose || "stand"];
    const inner = `
      <rect x="-26" y="100" width="52" height="84" fill="${skin}" class="o"/>
      <path d="M-150 580 L-142 255 Q-132 192 -60 176 L60 176 Q132 192 142 255 L150 580Z" fill="${suit}" class="o"/>
      <path d="M-40 178 L0 250 L40 178Z" fill="#f4f1ea" class="o3"/>
      ${o.tie !== false ? `<path d="M-10 196 L10 196 L16 300 L0 322 L-16 300Z" fill="${o.tie || "#a8322a"}" class="o3"/>` : ""}
      ${limb(a.l, suit)}${limb(a.r, suit)}${handAt(a.lh[0], a.lh[1], skin)}${handAt(a.rh[0], a.rh[1], skin)}
      <g transform="translate(0 34) scale(1.3)"><path d="M-100 -10 Q-104 100 0 112 Q104 100 100 -10 Q96 -116 0 -118 Q-96 -116 -100 -10Z" fill="${skin}" class="o"/>
      ${hairShape}
      <circle cx="-38" cy="-4" r="8" fill="${INK}"/><circle cx="38" cy="-4" r="8" fill="${INK}"/>
      ${o.glasses ? `<circle cx="-38" cy="-4" r="24" fill="none" class="o3"/><circle cx="38" cy="-4" r="24" fill="none" class="o3"/><path d="M-14 -4 L14 -4" class="o3"/>` : ""}
      ${brows}${mouth}</g>`;
    return svgWrap(BODY_VB, inner, o);
  };

  /* ---------------- props ---------------- */
  K.chip = (o = {}) => svgWrap("-200 -200 400 400", `
    <circle r="190" fill="#9dff3a" opacity="${o.glow === false ? 0 : 0.22}"/>
    ${[-90, -45, 0, 45, 90].map((p) => `<rect x="${p - 9}" y="-170" width="18" height="40" fill="#c9c9c9" class="o3"/><rect x="${p - 9}" y="130" width="18" height="40" fill="#c9c9c9" class="o3"/><rect x="-170" y="${p - 9}" width="40" height="18" fill="#c9c9c9" class="o3"/><rect x="130" y="${p - 9}" width="40" height="18" fill="#c9c9c9" class="o3"/>`).join("")}
    <rect x="-135" y="-135" width="270" height="270" rx="22" fill="#2f7d22" class="o"/>
    <rect x="-80" y="-80" width="160" height="160" rx="12" fill="#76b900" class="o"/>
    <path d="M-50 -30 L50 -30 M-50 0 L50 0 M-50 30 L50 30" stroke="#5a9a10" stroke-width="6"/>`, o);

  K.flagUS = (o = {}) => svgWrap("0 0 300 200", `
    <rect width="300" height="200" fill="#fff" class="o"/>
    ${[0, 2, 4, 6, 8, 10, 12].map((i) => `<rect y="${i * 15.4}" width="300" height="15.4" fill="#b22234"/>`).join("")}
    <rect width="130" height="108" fill="#3c3b6e"/>
    ${[0, 1, 2, 3].map((r) => [0, 1, 2, 3, 4].map((c) => `<circle cx="${16 + c * 25}" cy="${16 + r * 25}" r="5" fill="#fff"/>`).join("")).join("")}
    <rect width="300" height="200" fill="none" class="o"/>`, o);
  K.flagCN = (o = {}) => svgWrap("0 0 300 200", `
    <rect width="300" height="200" fill="#de2910" class="o"/>
    <polygon points="50,20 61,52 95,52 68,72 78,104 50,84 22,104 32,72 5,52 39,52" fill="#ffde00"/>
    ${[[110, 22], [130, 46], [130, 80], [110, 104]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#ffde00"/>`).join("")}`, o);

  K.calendarPage = (label, o = {}) => svgWrap("0 0 300 340", `
    <rect x="10" y="20" width="280" height="310" rx="10" fill="#f4ecd8" class="o"/>
    <rect x="10" y="20" width="280" height="80" fill="#c8402e" class="o"/>
    <circle cx="80" cy="20" r="12" fill="#999" class="o3"/><circle cx="220" cy="20" r="12" fill="#999" class="o3"/>
    <text x="150" y="78" text-anchor="middle" font-family="Permanent Marker" font-size="44" fill="#fff">${label[0]}</text>
    <text x="150" y="260" text-anchor="middle" font-family="Permanent Marker" font-size="140" fill="${INK}">${label[1]}</text>`, o);

  // line chart; pts are 0..1 pairs; path drawn with pathLength=1 so "draw" anim works
  K.chart = (o = {}) => {
    const W = 900, H = 520, pts = o.pts || [[0, .8], [.5, .4], [1, .1]];
    const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${60 + x * (W - 100)} ${40 + y * (H - 100)}`).join(" ");
    return svgWrap(`0 0 ${W} ${H}`, `
      <rect width="${W}" height="${H}" rx="18" fill="#1c2233" class="o"/>
      ${[1, 2, 3, 4].map((i) => `<line x1="60" x2="${W - 40}" y1="${40 + i * 95}" y2="${40 + i * 95}" stroke="#2f3850" stroke-width="3"/>`).join("")}
      <path d="${d}" pathLength="1" fill="none" stroke="${o.color || "#ff4d3d"}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" class="drawme"/>`, o);
  };

  K.pie = (pct, o = {}) => {
    const r = 160, a = (pct / 100) * Math.PI * 2;
    const x = Math.sin(a) * r, y = -Math.cos(a) * r, large = pct > 50 ? 1 : 0;
    const slice = pct >= 100 ? `<circle r="${r}" fill="${o.color || "#76b900"}"/>` : `<path d="M0 0 L0 ${-r} A${r} ${r} 0 ${large} 1 ${x} ${y}Z" fill="${o.color || "#76b900"}"/>`;
    return svgWrap("-200 -200 400 400", `<circle r="${r}" fill="#e7dcc4" class="o"/>${slice}<circle r="${r}" fill="none" class="o"/>`, o);
  };

  /* ---------------- backgrounds (1920x1080) ---------------- */
  const B = {};
  const windows = (x, y, w, h, col = "#ffe08a", op = 0.7) => {
    let s = ""; for (let yy = y + 16; yy < y + h - 30; yy += 46) for (let xx = x + 14; xx < x + w - 20; xx += 36) if (((xx * 7 + yy * 3) % 5) !== 0) s += `<rect x="${xx}" y="${yy}" width="16" height="22" fill="${col}" opacity="${op}"/>`; return s;
  };
  B.skyline = (o = {}) => `
    <defs><linearGradient id="skyG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${o.top || "#2b2857"}"/><stop offset=".6" stop-color="${o.mid || "#7d5389"}"/><stop offset="1" stop-color="${o.bot || "#f2a46c"}"/></linearGradient></defs>
    <rect width="1920" height="1080" fill="url(#skyG)"/>
    <g fill="#5d5487" class="o3"><rect x="40" y="560" width="200" height="520"/><rect x="250" y="480" width="160" height="600"/><rect x="1340" y="520" width="190" height="560"/><rect x="1560" y="600" width="170" height="480"/><rect x="1740" y="470" width="170" height="610"/></g>
    <g class="o"><rect x="430" y="610" width="230" height="470" fill="#3b3654"/><rect x="660" y="700" width="170" height="380" fill="#443e60"/><rect x="1090" y="660" width="210" height="420" fill="#3b3654"/><rect x="1300" y="760" width="190" height="320" fill="#443e60"/><rect x="840" y="560" width="250" height="520" fill="#3f3a5c"/></g>
    ${windows(430, 610, 230, 470)}${windows(1090, 660, 210, 420)}${windows(840, 560, 250, 520)}
    <rect y="1000" width="1920" height="80" fill="${INK}"/>`;
  B.office = (o = {}) => `
    <rect width="1920" height="1080" fill="${o.wall || "#d9c7a6"}"/>
    <rect x="1080" y="110" width="720" height="520" fill="${o.night ? "#1b2240" : "#9cc6e0"}" class="o"/>
    <g fill="${o.night ? "#2f3863" : "#7da6c4"}"><rect x="1100" y="380" width="120" height="250"/><rect x="1230" y="300" width="100" height="330"/><rect x="1350" y="420" width="140" height="210"/><rect x="1510" y="270" width="110" height="360"/><rect x="1640" y="380" width="140" height="250"/></g>
    <line x1="1440" y1="110" x2="1440" y2="630" class="o"/>
    <rect y="820" width="1920" height="260" fill="${o.floor || "#6d4c3a"}"/>
    ${o.desk === false ? "" : `<rect x="${o.deskX || 300}" y="640" width="1100" height="44" fill="#7a4e33" class="o"/><rect x="${(o.deskX || 300) + 40}" y="684" width="40" height="230" fill="#5e3a26" class="o"/><rect x="${(o.deskX || 300) + 1020}" y="684" width="40" height="230" fill="#5e3a26" class="o"/>`}
    ${o.plant ? `<path d="M160 820 L200 700 L240 820Z" fill="#b5653a" class="o"/><path d="M200 700 Q150 600 120 560 M200 700 Q210 580 250 540 M200 700 Q240 640 290 620" fill="none" stroke="#3f8a3a" stroke-width="12" stroke-linecap="round"/>` : ""}`;
  B.study = () => `
    <rect width="1920" height="1080" fill="#e9d6b4"/><rect y="860" width="1920" height="220" fill="#8a5a3b"/>
    <g class="o"><rect x="60" y="120" width="300" height="740" fill="#7a4e33"/><line x1="60" y1="300" x2="360" y2="300"/><line x1="60" y1="480" x2="360" y2="480"/><line x1="60" y1="660" x2="360" y2="660"/></g>
    <g class="o3"><rect x="90" y="200" width="36" height="100" fill="#c8402e"/><rect x="130" y="215" width="30" height="85" fill="#3f6fa8"/><rect x="165" y="190" width="40" height="110" fill="#e0b84a"/><rect x="90" y="390" width="40" height="90" fill="#4f8a4a"/><rect x="135" y="380" width="34" height="100" fill="#c8402e"/><rect x="240" y="560" width="40" height="100" fill="#3f6fa8"/><rect x="200" y="575" width="36" height="85" fill="#e0b84a"/></g>
    <rect x="900" y="130" width="920" height="600" rx="14" fill="#c99a62" class="o"/><rect x="930" y="160" width="860" height="540" fill="#d9ad74"/>
    <circle cx="970" cy="190" r="12" fill="#c8102e"/><circle cx="1750" cy="190" r="12" fill="#c8102e"/>`;
  B.stage = () => `
    <rect width="1920" height="1080" fill="#1c1a2c"/>
    <rect x="360" y="70" width="1200" height="620" rx="20" fill="#0f1a12" class="o"/>
    <polygon points="300,0 420,0 760,1000 420,1000" fill="#fff6c8" opacity=".10"/><polygon points="1500,0 1620,0 1500,1000 1160,1000" fill="#fff6c8" opacity=".10"/>
    <rect y="760" width="1920" height="320" fill="#3a2f45"/><rect y="752" width="1920" height="16" fill="${INK}"/>`;
  B.audience = () => `<g fill="#0c0b14">${[160, 420, 700, 980, 1240, 1520, 1780].map((x, i) => `<circle cx="${x}" cy="${1085 + (i % 2) * 15}" r="${110 + (i % 3) * 6}"/>`).join("")}</g>`;
  B.diner = () => `
    <rect width="1920" height="1080" fill="#b5483a"/><rect y="0" width="1920" height="120" fill="#8f342a"/>
    <rect x="1250" y="160" width="520" height="360" rx="10" fill="#f2e2b8" class="o"/><rect x="1280" y="190" width="460" height="300" fill="#8fc0d8"/>
    <rect y="700" width="1920" height="380" fill="#5b4636"/>
    <path d="M220 700 L220 470 Q220 430 260 430 L560 430 Q600 430 600 470 L600 700Z" fill="#c43a2e" class="o"/>
    <path d="M1320 700 L1320 470 Q1320 430 1360 430 L1660 430 Q1700 430 1700 470 L1700 700Z" fill="#c43a2e" class="o"/>
    <circle cx="1610" cy="80" r="40" fill="#ffd36a" class="o3"/>`;
  B.datacenter = () => `
    <rect width="1920" height="1080" fill="#101826"/>
    ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${80 + i * 300}" y="160" width="240" height="760" rx="8" fill="#1c2a40" class="o"/>${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((j) => `<rect x="${100 + i * 300}" y="${190 + j * 60}" width="200" height="40" rx="4" fill="#24364f"/><circle cx="${120 + i * 300}" cy="${210 + j * 60}" r="6" fill="${(i + j) % 3 ? "#76b900" : "#4ac0ff"}"/><circle cx="${144 + i * 300}" cy="${210 + j * 60}" r="6" fill="#76b900" opacity=".6"/>`).join("")}`).join("")}
    <rect y="920" width="1920" height="160" fill="#0a0f18"/>`;
  B.map = (o = {}) => `
    <rect width="1920" height="1080" fill="#2c5d85"/>
    <g stroke="#3a6f9a" stroke-width="3">${[1, 2, 3, 4, 5].map((i) => `<line x1="0" x2="1920" y1="${i * 180}" y2="${i * 180}"/>`).join("")}${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `<line y1="0" y2="1080" x1="${i * 192}" x2="${i * 192}"/>`).join("")}</g>
    <path d="M130 260 Q260 170 470 200 Q620 220 700 320 Q690 420 600 470 Q520 560 430 600 Q330 560 300 480 Q200 420 150 360Z" fill="#e6d4a8" class="o"/>
    <path d="M1180 230 Q1340 160 1560 200 Q1720 240 1760 340 Q1740 450 1640 500 Q1540 560 1400 540 Q1290 520 1230 450 Q1160 360 1180 230Z" fill="#e6d4a8" class="o"/>
    <path d="M1500 640 Q1530 620 1560 640 Q1570 670 1540 690 Q1506 676 1500 640Z" fill="#e6d4a8" class="o3"/>
    <path d="M1380 640 Q1400 600 1430 610 Q1440 650 1420 700 Q1396 690 1380 640Z" fill="#e6d4a8" class="o3"/>
    <text x="410" y="410" text-anchor="middle" font-family="Permanent Marker" font-size="70" fill="#6b5a3a">USA</text>
    <text x="1460" y="380" text-anchor="middle" font-family="Permanent Marker" font-size="70" fill="#6b5a3a">CHINA</text>
    ${o.sg ? `<circle cx="1452" cy="790" r="16" fill="#ff5a36" class="o3"/><text x="1452" y="860" text-anchor="middle" font-family="Permanent Marker" font-size="44" fill="#fbf5e6">SINGAPORE</text>` : ""}
    ${o.tw ? `<circle cx="1545" cy="660" r="12" fill="#ffde00" class="o3"/><text x="1640" y="680" text-anchor="middle" font-family="Permanent Marker" font-size="36" fill="#fbf5e6">TAIWAN</text>` : ""}
    ${o.my ? `<text x="1300" y="740" text-anchor="middle" font-family="Permanent Marker" font-size="36" fill="#fbf5e6">MALAYSIA</text>` : ""}`;
  B.capitol = (o = {}) => `
    <defs><linearGradient id="capSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${o.night ? "#1d2147" : "#7fb3d8"}"/><stop offset="1" stop-color="${o.night ? "#58467a" : "#f1dcc0"}"/></linearGradient></defs>
    <rect width="1920" height="1080" fill="url(#capSky)"/>
    <rect x="460" y="560" width="1000" height="300" fill="#efe9dc" class="o"/>
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `<rect x="${500 + i * 96}" y="600" width="30" height="240" fill="#ddd5c4" class="o3"/>`).join("")}
    <rect x="760" y="480" width="400" height="90" fill="#efe9dc" class="o"/>
    <path d="M800 480 Q800 280 960 260 Q1120 280 1120 480Z" fill="#f4efe4" class="o"/>
    <rect x="940" y="200" width="40" height="70" fill="#f4efe4" class="o"/><circle cx="960" cy="190" r="16" fill="#f4efe4" class="o"/>
    <rect y="860" width="1920" height="220" fill="#5f8a4a"/><rect x="760" y="860" width="400" height="220" fill="#d8cdb6"/>`;
  B.boardroom = () => `
    <rect width="1920" height="1080" fill="#2f3446"/>
    <rect x="560" y="120" width="800" height="380" fill="#1a2030" class="o"/><rect x="590" y="150" width="740" height="320" fill="#25304a"/>
    <rect y="760" width="1920" height="320" fill="#4a3a30"/>
    <ellipse cx="960" cy="820" rx="760" ry="140" fill="#6b4a32" class="o"/>
    ${[260, 520, 1400, 1660].map((x) => `<rect x="${x - 70}" y="540" width="140" height="200" rx="26" fill="#1a1a1e" class="o"/>`).join("")}`;
  B.newsdesk = () => `
    <rect width="1920" height="1080" fill="#16243c"/>
    ${[0, 1, 2, 3].map((i) => `<rect x="${120 + i * 440}" y="120" width="380" height="240" rx="10" fill="#22385c" class="o"/>`).join("")}
    <rect y="760" width="1920" height="320" fill="#0e1828"/>
    <rect x="300" y="700" width="1320" height="120" rx="20" fill="#c8102e" class="o"/>`;
  B.desk = () => `
    <defs><radialGradient id="lampD"><stop offset="0" stop-color="#ffe2a0" stop-opacity=".45"/><stop offset="1" stop-color="#ffe2a0" stop-opacity="0"/></radialGradient></defs>
    <rect width="1920" height="1080" fill="#4a2e1e"/>
    <g stroke="#3d2517" stroke-width="5">${[1, 2, 3, 4, 5].map((i) => `<line x1="0" x2="1920" y1="${i * 190}" y2="${i * 190 + (i % 2 ? 12 : -8)}"/>`).join("")}</g>
    <ellipse cx="960" cy="540" rx="900" ry="520" fill="url(#lampD)"/>`;
  B.dark = (c = "#141418") => `<rect width="1920" height="1080" fill="${c}"/>`;
  B.wall = (c = "#e9d6b4") => `<rect width="1920" height="1080" fill="${c}"/><rect y="880" width="1920" height="200" fill="#8a5a3b"/>`;
  B.restaurant = () => `
    <rect width="1920" height="1080" fill="#1d2747"/>
    <g stroke="#7f93c9" stroke-width="4" opacity=".45">${[80, 300, 520, 740, 960, 1180, 1400, 1620, 1840].map((x, i) => `<line x1="${x}" y1="${(i % 3) * 60}" x2="${x - 30}" y2="${(i % 3) * 60 + 200}"/><line x1="${x + 90}" y1="${400 + (i % 2) * 80}" x2="${x + 60}" y2="${600 + (i % 2) * 80}"/>`).join("")}</g>
    <ellipse cx="960" cy="700" rx="560" ry="230" fill="#ffb54a" opacity=".22"/>
    <rect x="460" y="740" width="1000" height="50" fill="#6e4630" class="o"/>
    <rect x="945" y="650" width="30" height="90" fill="#f4ecd8" class="o3"/><ellipse cx="960" cy="636" rx="12" ry="22" fill="#ffcf4a"/>
    <rect x="0" y="0" width="1920" height="1080" fill="none" stroke="#3b2a20" stroke-width="70"/>`;
  B.nightStreet = () => `
    <rect width="1920" height="1080" fill="#151a33"/>
    ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${i * 290}" y="${220 + (i % 3) * 70}" width="250" height="900" fill="${i % 2 ? "#232a4d" : "#1d2342"}" class="o3"/>${windows(i * 290, 220 + (i % 3) * 70, 250, 600, i % 2 ? "#ff9a6a" : "#ffe08a", .5)}`).join("")}
    <rect y="860" width="1920" height="220" fill="#0d0f1c"/>
    ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${i * 360 + 60}" y="960" width="160" height="14" fill="#ffe08a" opacity=".6"/>`).join("")}`;
  B.singapore = () => `
    <rect width="1920" height="1080" fill="#141a36"/><rect y="720" width="1920" height="360" fill="#1f2c5a"/>
    <g fill="#2f3a6e" class="o3"><rect x="80" y="340" width="140" height="380"/><rect x="240" y="240" width="120" height="480"/><rect x="1400" y="280" width="140" height="440"/><rect x="1580" y="380" width="120" height="340"/><rect x="1720" y="220" width="120" height="500"/></g>
    <g fill="#4a5a92" class="o3"><rect x="660" y="300" width="120" height="420"/><rect x="860" y="300" width="120" height="420"/><rect x="1060" y="300" width="120" height="420"/></g>
    <path class="o3" d="M600 300 Q920 240 1260 300 L1260 256 Q920 200 600 256Z" fill="#6c7bb5"/>
    <g fill="#ffe08a" opacity=".45"><rect x="690" y="760" width="60" height="160"/><rect x="890" y="760" width="60" height="160"/><rect x="1090" y="760" width="60" height="160"/></g>`;
  B.warehouse = () => `
    <rect width="1920" height="1080" fill="#1b1a1f"/>
    <polygon points="880,0 1040,0 1520,1080 400,1080" fill="#ffe7a6" opacity=".12"/>
    <line x1="960" y1="0" x2="960" y2="80" class="o"/><path class="o3" d="M890 80 L1030 80 L1000 130 L920 130Z" fill="#555"/>
    <rect x="60" y="560" width="320" height="320" fill="#4a3f36" class="o3"/><rect x="1540" y="500" width="300" height="380" fill="#4a3f36" class="o3"/>
    <rect y="880" width="1920" height="200" fill="#121116"/>`;
  B.checkboard = () => `
    <rect width="1920" height="1080" fill="#2a3a2e"/>
    <rect x="80" y="80" width="1760" height="920" rx="20" fill="#2f4a36" stroke="#8a5a3b" stroke-width="30"/>
    <line x1="960" y1="140" x2="960" y2="940" stroke="#e8e2d0" stroke-width="6" stroke-dasharray="20 20" opacity=".5"/>`;
  B.court = () => `
    <rect width="1920" height="1080" fill="#5a3a28"/>
    ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${i * 250}" y="0" width="20" height="1080" fill="#4a2e1e"/>`).join("")}
    <rect y="740" width="1920" height="340" fill="#3a2418"/>`;
  K.bg = B;

  /* ---------------- UI builders (return HTML strings) ---------------- */
  K.card = (t, o = {}) => `<div class="card hand" style="font-size:${o.size || 52}px;${o.style || ""}">${o.tape === false ? "" : '<div class="tape"></div>'}${t}</div>`;
  K.big = (t, o = {}) => `<div class="big marker" style="font-size:${o.size || 120}px;${o.style || ""}">${t}</div>`;
  K.stamp = (t, o = {}) => `<div class="stamp" style="font-size:${o.size || 84}px;transform:rotate(${o.rot ?? -12}deg);${o.color ? `color:${o.color};border-color:${o.color};` : ""}">${t}</div>`;
  K.bubble = (t, o = {}) => `<div class="bubble" style="position:relative;font-size:${o.size || 46}px;--tail:${o.tail || 60}px">${t}</div>`;
  K.pill = (t, c = "#76b900", s = 56) => `<span class="pill" style="background:${c};font-size:${s}px">${t}</span>`;
  K.folder = (lines, o = {}) => `<div style="position:relative;width:100%;aspect-ratio:1.3;background:#e3c88f;border:6px solid ${INK};border-radius:12px;box-shadow:10px 10px 0 rgba(0,0,0,.35);padding:40px 46px;transform:rotate(${o.rot ?? -3}deg)">
      <div style="position:absolute;top:-40px;left:40px;width:200px;height:44px;background:#e3c88f;border:6px solid ${INK};border-bottom:none;border-radius:12px 12px 0 0"></div>
      ${lines.map((l) => `<div class="type" style="font-size:${o.size || 40}px;color:${INK};margin-bottom:14px">${l}</div>`).join("")}</div>`;
  K.email = (from, subject, body, o = {}) => `<div style="background:#fff;border:6px solid ${INK};border-radius:16px;overflow:hidden;box-shadow:10px 10px 0 rgba(0,0,0,.35)">
      <div style="background:#2f3446;padding:14px 22px;display:flex;gap:12px"><span style="width:20px;height:20px;border-radius:50%;background:#ff5f56"></span><span style="width:20px;height:20px;border-radius:50%;background:#ffbd2e"></span><span style="width:20px;height:20px;border-radius:50%;background:#27c93f"></span></div>
      <div class="hand" style="padding:22px 34px;font-size:40px;border-bottom:3px solid #ddd"><b>From:</b> ${from}<br/><b>Subject:</b> ${subject}</div>
      <div class="hand" style="padding:26px 34px;font-size:${o.size || 44}px;line-height:1.3;min-height:180px">${body}</div></div>`;
  K.headline = (paper, text, o = {}) => `<div style="background:#f4f0e6;border:6px solid ${INK};box-shadow:10px 10px 0 rgba(0,0,0,.35);padding:30px 40px;transform:rotate(${o.rot ?? 2}deg)">
      <div class="type" style="font-size:38px;border-bottom:4px double ${INK};padding-bottom:10px;margin-bottom:18px;text-align:center;letter-spacing:.08em">${paper}</div>
      <div style="font-family:Georgia,serif;font-weight:bold;font-size:${o.size || 56}px;line-height:1.1;color:${INK}">${text}</div>
      <div style="margin-top:20px;height:14px;background:#cfc8b8;width:90%"></div><div style="margin-top:12px;height:14px;background:#cfc8b8;width:80%"></div><div style="margin-top:12px;height:14px;background:#cfc8b8;width:86%"></div></div>`;
  K.date = (t, o = {}) => `<div class="type" style="display:inline-block;background:${INK};color:#fbf5e6;font-size:${o.size || 44}px;padding:8px 22px;border-radius:8px">${t}</div>`;
  K.check = (t, ok) => `<div class="hand" style="display:flex;align-items:center;gap:22px;font-size:50px;color:#fbf5e6"><span style="display:inline-flex;width:64px;height:64px;border:5px solid #fbf5e6;border-radius:10px;align-items:center;justify-content:center;font-family:'Permanent Marker';font-size:52px;color:${ok ? "#7be05a" : "#ff6b5a"}">${ok ? "✓" : "?"}</span>${t}</div>`;
  K.title = (t) => `<div class="type" style="font-size:78px;color:#efe6d2;text-align:center">${t}</div>`;

  /* ---------------- shot engine ----------------
     shots: [{ d, bg, img, cam:[from,to], tr:'fade'|'cut'|'zoom'|'slide', items:[...] , shake:[t...] }]
     item: { html, x, y, w, at, anim, inCam, out, dx, dy, dur, count:{to,from,sel}, bob } */
  K.scene = function (compId, shots, opt = {}) {
    K.injectCSS();
    const root = document.querySelector(`[data-composition-id="${compId}"]`);
    const vars = (window.__hyperframes && window.__hyperframes.getVariables()) || {};
    // assets live in graphics/assets/<video>/ ; the scene's root div carries data-video="<video>".
    // (Hyperframes serves every composition as /index.html, so the page URL can't tell us the folder.)
    const video = root.dataset.video || "";
    const base = String(vars.assetBase || opt.assetBase || (video ? `/assets/${video}/` : "/assets/"));
    const XF = 0.4;
    const tl = gsap.timeline({ paused: true });
    let t = 0, prevClip = null, prevVid = null;
    shots.forEach((s, i) => {
      const last = i === shots.length - 1;
      const clip = document.createElement("div");
      clip.className = "clip shot";
      clip.dataset.start = String(+t.toFixed(3));
      clip.dataset.duration = String(+(s.d + (last ? 0 : XF)).toFixed(3));
      clip.dataset.trackIndex = String(i % 2);
      if (s.fill) clip.style.background = s.fill;
      const cam = document.createElement("div");
      cam.className = "cam";
      cam.innerHTML = (s.bg ? `<svg class="bg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">${s.bg}</svg>` : "") +
        (s.img ? `<div class="photo" style="background-image:url('${base}${s.img}');${s.imgPos ? `background-position:${s.imgPos};` : ""}${s.imgFilter ? `filter:${s.imgFilter};` : ""}"></div>` : "") +
        (s.over || "");
      clip.appendChild(cam);
      root.appendChild(clip);

      // real footage under the shot: s.video = { src: "whitehouse.mp4", start: 0 }
      let vid = null;
      if (s.video) {
        vid = document.createElement("video");
        vid.className = "clip vid";
        vid.src = `${base}clips/${s.video.src}`;
        vid.muted = true; vid.setAttribute("muted", ""); vid.setAttribute("playsinline", "");
        vid.dataset.start = clip.dataset.start;
        vid.dataset.duration = clip.dataset.duration;
        vid.dataset.mediaStart = String(s.video.start || 0);
        vid.dataset.trackIndex = String(2 + (i % 2));
        vid.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform-origin:50% 50%";
        root.insertBefore(vid, clip);
        const vz = s.video.zoom || [1.0, 1.08];
        tl.fromTo(vid, { scale: vz[0] }, { scale: vz[1], duration: s.d + (last ? 0 : XF), ease: "none" }, t);
        if (i > 0 && (s.tr || "fade") !== "cut") tl.fromTo(vid, { opacity: 0 }, { opacity: 1, duration: XF, ease: "none" }, t);
        // soft vignette + bottom shade so cards stay readable on footage
        cam.insertAdjacentHTML("afterbegin", '<div style="position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 50%,rgba(0,0,0,.45) 100%),linear-gradient(0deg,rgba(0,0,0,.35),rgba(0,0,0,0) 40%)"></div>');
      }

      // transition in
      const tr = s.tr || (i === 0 ? "cut" : "fade");
      if (tr === "fade") tl.fromTo(clip, { opacity: 0 }, { opacity: 1, duration: XF, ease: "none" }, t);
      else if (tr === "zoom") tl.fromTo(clip, { opacity: 0, scale: 1.25 }, { opacity: 1, scale: 1, duration: 0.5, ease: "power3.out" }, t);
      else if (tr === "slide") tl.fromTo(clip, { xPercent: 100 }, { xPercent: 0, duration: 0.45, ease: "power3.inOut" }, t);
      // additive cinematic transitions (opt-in per shot; older scenes never set these)
      else if (tr === "whip") { // directional whip-blur: the old shot is flung out, the new one slides in blurred
        const dir = s.whipDir === "r" ? -1 : 1;
        if (prevClip) tl.to(prevClip, { xPercent: -100 * dir, filter: "blur(26px)", duration: 0.36, ease: "power3.in" }, t);
        tl.fromTo(clip, { xPercent: 100 * dir, filter: "blur(26px)" }, { xPercent: 0, filter: "blur(0px)", duration: 0.42, ease: "power3.out" }, t + 0.06);
      } else if (tr === "blurzoom") { // push through: old shot zooms in and blurs away, new one settles out of a blur
        if (prevClip) tl.to(prevClip, { scale: 1.35, filter: "blur(16px)", opacity: 0, duration: 0.42, ease: "power2.in" }, t);
        tl.fromTo(clip, { scale: 1.3, opacity: 0, filter: "blur(18px)" }, { scale: 1, opacity: 1, filter: "blur(0px)", duration: 0.55, ease: "power3.out" }, t + 0.05);
      } else if (tr === "flash") { // ember light-leak / film-burn flash on a hard cut
        const leak = document.createElement("div");
        leak.style.cssText = "position:absolute;inset:-10%;z-index:45;pointer-events:none;mix-blend-mode:screen;background:radial-gradient(ellipse 60% 70% at " + (s.flashAt || "28% 42%") + ",rgba(255,214,150,1) 0%,rgba(255,122,47,.85) 30%,rgba(140,40,10,.35) 58%,rgba(0,0,0,0) 80%)";
        clip.appendChild(leak);
        tl.fromTo(leak, { opacity: 1, scale: 1.0 }, { opacity: 0, scale: 1.25, duration: 0.95, ease: "power2.out" }, t);
        tl.fromTo(clip, { filter: "brightness(1.9) saturate(1.2)" }, { filter: "brightness(1) saturate(1)", duration: 0.7, ease: "power2.out" }, t);
      } else if (tr === "dip") { // dip to black (time jumps)
        if (prevClip) tl.to(prevClip, { opacity: 0, duration: 0.35, ease: "power1.in" }, t - 0.35);
        if (prevVid) tl.to(prevVid, { opacity: 0, duration: 0.35, ease: "power1.in" }, t - 0.35);
        tl.fromTo(clip, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: "power1.out" }, t + 0.1);
      }
      // camera move
      const [cf, ct] = s.cam || [{ scale: 1.0 }, { scale: 1.08 }];
      tl.fromTo(cam, cf, { ...ct, duration: s.d + (last ? 0 : XF), ease: "none" }, t);

      (s.items || []).forEach((it) => {
        const el = document.createElement("div");
        el.className = "item";
        el.style.left = (it.x ?? 0) + "px";
        el.style.top = (it.y ?? 0) + "px";
        if (it.w) el.style.width = it.w + "px";
        if (it.z) el.style.zIndex = it.z;
        if (it.origin) el.style.transformOrigin = it.origin;
        el.innerHTML = it.html;
        (it.inCam ? cam : clip).appendChild(el);
        const at = t + (it.at ?? 0.3);
        const A = it.anim || "pop";
        if (A === "pop") tl.from(el, { scale: 0.3, opacity: 0, duration: 0.45, ease: "back.out(2)" }, at);
        else if (A === "slam") { tl.from(el, { scale: 2.6, opacity: 0, duration: 0.28, ease: "power4.in" }, at); tl.to(clip, { x: 10, duration: 0.05, yoyo: true, repeat: 5, ease: "none" }, at + 0.28); }
        else if (A === "up") tl.from(el, { y: 90, opacity: 0, duration: 0.5, ease: "back.out(1.6)" }, at);
        else if (A === "down") tl.from(el, { y: -90, opacity: 0, duration: 0.5, ease: "back.out(1.6)" }, at);
        else if (A === "left") tl.from(el, { x: -(it.dx || 400), opacity: 0, duration: it.dur || 0.6, ease: "power3.out" }, at);
        else if (A === "right") tl.from(el, { x: it.dx || 400, opacity: 0, duration: it.dur || 0.6, ease: "power3.out" }, at);
        else if (A === "walk") tl.from(el, { x: it.dx || -700, duration: it.dur || 1.6, ease: "power1.out" }, at);
        else if (A === "fade") tl.from(el, { opacity: 0, duration: it.dur || 0.5, ease: "none" }, at);
        else if (A === "wipe") tl.fromTo(el, { clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)", duration: it.dur || 0.8, ease: "power2.out" }, at);
        else if (A === "drop") tl.from(el, { y: -700, rotation: -10, duration: 0.6, ease: "bounce.out" }, at);
        else if (A === "draw") {
          el.querySelectorAll(".drawme, [pathLength]").forEach((p) => {
            p.style.strokeDasharray = "1"; tl.fromTo(p, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: it.dur || 1.4, ease: "power1.inOut" }, at);
          });
        }
        if (it.count) {
          const target = el.querySelector(it.count.sel || ".num");
          const c = { n: it.count.from || 0 };
          const fmt = it.count.fmt || ((n) => { const r = Math.round(n); return it.count.sep ? String(r).replace(/\B(?=(\d{3})+$)/g, it.count.sep) : r; });
          target.textContent = fmt(c.n);
          tl.to(c, { n: it.count.to, duration: it.count.dur || 1.2, ease: "power2.out", onUpdate: () => { target.textContent = fmt(c.n); } }, at + 0.1);
        }
        // highlighter sweep over .hl spans, `hl` seconds after the item appears
        if (it.hl !== undefined) el.querySelectorAll(".hl").forEach((h, k) =>
          tl.fromTo(h, { backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%", duration: 0.6, ease: "power2.out" }, at + it.hl + k * 0.5));
        if (it.bob) tl.to(el, { y: -14, duration: 0.5, yoyo: true, repeat: Math.max(1, Math.floor((s.d - (it.at || 0)) / 0.5) - 1), ease: "sine.inOut" }, at + 0.5);
        if (it.out !== undefined) tl.to(el, { opacity: 0, duration: 0.3 }, t + it.out);
        if (it.move) tl.to(el, { ...it.move.to, duration: it.move.dur || 1, ease: it.move.ease || "power2.inOut" }, t + it.move.at);
      });
      (s.shake || []).forEach((st) => tl.to(clip, { x: 10, duration: 0.05, yoyo: true, repeat: 5, ease: "none" }, t + st));
      // optional handheld drift (degrees): slow sway on rotation/yPercent, separate from the cam's scale/x/y move
      if (s.drift) tl.fromTo(cam, { rotation: -s.drift, yPercent: -0.5 }, { rotation: s.drift, yPercent: 0.5, duration: 1.1, yoyo: true, repeat: Math.max(1, Math.floor((s.d + XF) / 1.1)), ease: "sine.inOut" }, t);
      prevClip = clip; prevVid = vid;
      t += s.d;
    });
    if (opt.fadeOut !== false) {
      const lastClip = root.querySelectorAll(".shot");
      tl.to(lastClip[lastClip.length - 1], { opacity: 0, duration: 0.5 }, t - 0.5);
    }
    const vig = document.createElement("div");
    vig.className = "clip vig"; vig.dataset.start = "0"; vig.dataset.duration = String(+t.toFixed(3)); vig.dataset.trackIndex = "9";
    root.appendChild(vig);
    root.dataset.duration = String(+t.toFixed(3));
    window.__timelines = window.__timelines || {};
    window.__timelines[compId] = tl;
    tl.seek(0);
    return t;
  };

  // position helper for a character placed inside a background-sized svg
  K.place = (svg, x, y, w) => svg.replace("<svg ", `<svg x="${x}" y="${y}" width="${w}" height="${w * 1.15}" `);

  // two-line channel wordmark (e.g. SKETCHY / MONEY): ink top line, yellow outlined bottom line, red scribble underline
  K.wordmark = (top, bottom, o = {}) => {
    const s = o.size || 90;
    return `<div style="display:inline-block;transform:rotate(${o.rot ?? -4}deg);font-family:'Permanent Marker';line-height:.9">
      <div style="font-size:${s}px;color:${INK}">${top}</div>
      <div style="font-size:${Math.round(s * 1.28)}px;color:${o.color || "#e4a92a"};-webkit-text-stroke:${Math.round(s / 15)}px ${INK};paint-order:stroke fill;text-shadow:${Math.round(s / 20)}px ${Math.round(s / 20)}px 0 ${INK}">${bottom}</div>
      <svg viewBox="0 0 600 40" style="display:block;width:100%;height:auto;margin-top:4px"><path d="M10 26 Q150 6 300 22 T590 16" fill="none" stroke="#c8102e" stroke-width="12" stroke-linecap="round"/></svg></div>`;
  };
  K.svg = svgWrap;
  K.table = (c = "#e8e2d0") => svgWrap("0 0 800 360", `<rect x="0" y="0" width="800" height="40" rx="10" fill="${c}" class="o"/><rect x="370" y="40" width="60" height="320" fill="#9a9a9a" class="o"/>`);
  K.I = (html, x, y, w, at, anim, ex = {}) => ({ html, x, y, w, at, anim, ...ex });
  // small props used across scenes
  K.monitor = () => svgWrap("0 0 600 480", `
    <rect x="20" y="20" width="560" height="360" rx="24" fill="#d9d2bf" class="o"/><rect x="60" y="56" width="480" height="290" fill="#10202a" class="o3"/>
    ${[[100, 260, "#76b900"], [140, 260, "#76b900"], [180, 220, "#ffde00"], [300, 180, "#ff5a36"], [340, 180, "#ff5a36"], [420, 240, "#4ac0ff"], [460, 240, "#4ac0ff"], [460, 200, "#4ac0ff"]].map(([x, y, c]) => `<rect x="${x}" y="${y}" width="36" height="36" fill="${c}"/>`).join("")}
    <rect x="60" y="296" width="480" height="50" fill="#3a6a2a"/><rect x="250" y="380" width="100" height="60" fill="#bdb5a0" class="o3"/><rect x="180" y="436" width="240" height="24" rx="8" fill="#bdb5a0" class="o3"/>`);
  K.car = () => svgWrap("0 0 900 380", `
    <path d="M60 260 L90 170 Q120 110 220 100 L560 100 Q660 104 720 170 L840 200 Q880 214 880 260 L880 300 L60 300Z" fill="#2c3b5a" class="o"/>
    <path d="M250 120 L540 120 Q610 126 660 180 L230 180Z" fill="#7f93c9" opacity=".55" class="o3"/>
    <circle cx="350" cy="166" r="34" fill="#d6d9dd"/><rect x="316" y="166" width="68" height="20" fill="#1b1b1f"/>
    <circle cx="520" cy="166" r="34" fill="#17161c"/>
    <circle cx="230" cy="300" r="62" fill="#1b1b1f" class="o"/><circle cx="230" cy="300" r="26" fill="#8a8a8a"/>
    <circle cx="700" cy="300" r="62" fill="#1b1b1f" class="o"/><circle cx="700" cy="300" r="26" fill="#8a8a8a"/>
    <ellipse cx="866" cy="226" rx="18" ry="12" fill="#ffe08a"/>`);
  K.passport = () => svgWrap("0 0 360 480", `
    <rect x="20" y="20" width="320" height="440" rx="20" fill="#7a1f2b" class="o"/>
    <circle cx="180" cy="200" r="70" fill="none" stroke="#e0c070" stroke-width="8"/><path d="M130 200 L230 200 M180 150 L180 250" stroke="#e0c070" stroke-width="6"/>
    <text x="180" y="360" text-anchor="middle" font-family="Special Elite" font-size="44" fill="#e0c070">PASSPORT</text>`);
  K.plane = () => svgWrap("0 0 600 240", `
    <path d="M40 130 Q60 100 120 100 L470 100 Q560 104 580 130 Q560 156 470 160 L120 160 Q60 160 40 130Z" fill="#eef0f2" class="o"/>
    <path d="M260 104 L340 10 L380 10 L340 104Z M260 156 L340 236 L380 236 L340 156Z M70 104 L40 40 L80 40 L120 104Z" fill="#c8cdd4" class="o3"/>
    ${[0, 1, 2, 3, 4, 5].map((i) => `<circle cx="${180 + i * 45}" cy="124" r="9" fill="#4a6a9a"/>`).join("")}`);
  K.honey = () => svgWrap("0 0 360 420", `
    <rect x="70" y="40" width="220" height="50" rx="10" fill="#8a5a3b" class="o"/>
    <path d="M60 100 Q40 110 40 170 L40 340 Q40 390 100 390 L260 390 Q320 390 320 340 L320 170 Q320 110 300 100Z" fill="#f2a71e" class="o"/>
    <path d="M80 170 Q120 150 160 170 L160 230 Q150 250 140 230" fill="#ffc94a"/>
    <rect x="90" y="230" width="180" height="90" rx="12" fill="#fbf5e6" class="o3"/>
    <text x="180" y="290" text-anchor="middle" font-family="Permanent Marker" font-size="44" fill="${INK}">HONEY</text>`);
  K.wall = (h = 460) => `<div style="width:60px;height:${h}px;background:repeating-linear-gradient(0deg,#c8102e 0 40px,#a50d24 40px 44px);border:5px solid ${INK};border-radius:6px"></div>`;
  K.arrow = (w = 300, c = "#fbf5e6") => svgWrap(`0 0 ${w} 80`, `<path d="M10 40 L${w - 50} 40" pathLength="1" class="drawme" stroke="${c}" stroke-width="14" stroke-linecap="round" fill="none"/><path d="M${w - 70} 12 L${w - 20} 40 L${w - 70} 68" fill="none" stroke="${c}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`);

  K.podium = () => svgWrap("0 0 500 560", `
    <path d="M60 180 L440 180 L400 560 L100 560Z" fill="#6b4a32" class="o"/>
    <circle cx="250" cy="330" r="70" fill="#d8c08a" class="o3"/><circle cx="250" cy="330" r="46" fill="none" stroke="#6b4a32" stroke-width="6"/>
    <path d="M40 150 L460 150 L440 190 L60 190Z" fill="#8a5a3b" class="o"/>
    <path d="M230 150 L210 40 M270 150 L290 40" stroke="${INK}" stroke-width="8" fill="none"/>
    <circle cx="208" cy="34" r="16" fill="#333" class="o3"/><circle cx="292" cy="34" r="16" fill="#333" class="o3"/>`);
  K.door = () => svgWrap("0 0 420 640", `
    <rect x="20" y="20" width="380" height="600" fill="#7a4e33" class="o"/>
    <rect x="60" y="60" width="300" height="230" fill="#6b4329" class="o3"/><rect x="60" y="340" width="300" height="240" fill="#6b4329" class="o3"/>
    <circle cx="340" cy="330" r="16" fill="#e0c070" class="o3"/>
    <rect x="110" y="140" width="200" height="70" rx="8" fill="#fbf5e6" class="o3"/>
    <text x="210" y="188" text-anchor="middle" font-family="Permanent Marker" font-size="34" fill="${INK}">CLOSED</text>`);
  K.servers = (n = 4, col = "#7d8590") => svgWrap(`0 0 ${n * 170} 620`, Array.from({ length: n }, (_, i) => `
    <rect x="${i * 170 + 10}" y="20" width="150" height="600" rx="8" fill="${col}" class="o"/>
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((j) => `<rect x="${i * 170 + 26}" y="${44 + j * 64}" width="118" height="40" rx="4" fill="#5d636c"/>`).join("")}`).join(""));
  K.hairdryer = () => svgWrap("0 0 420 300", `
    <path d="M40 60 Q40 20 90 20 L300 20 Q340 20 340 60 L340 120 Q340 150 300 150 L90 150 Q40 150 40 110Z" fill="#e85d8a" class="o"/>
    <rect x="160" y="140" width="70" height="150" rx="20" fill="#e85d8a" class="o"/>
    <rect x="340" y="50" width="60" height="70" fill="#c94a72" class="o"/>
    <path d="M410 40 Q440 60 410 80 M410 90 Q440 110 410 130" stroke="#bbb" stroke-width="6" fill="none"/>`);
  K.easel = (t) => `<div style="position:relative;width:100%"><div style="background:#fbf5e6;border:6px solid ${INK};border-radius:10px;padding:46px 40px;box-shadow:8px 8px 0 rgba(0,0,0,.3)"><div class="marker" style="font-size:58px;color:${INK};text-align:center">${t}</div></div>
      <div style="display:flex;justify-content:space-between;padding:0 60px"><div style="width:16px;height:200px;background:#7a4e33;border:4px solid ${INK};transform:rotate(8deg)"></div><div style="width:16px;height:200px;background:#7a4e33;border:4px solid ${INK};transform:rotate(-8deg)"></div></div></div>`;
  K.boxes = () => svgWrap("0 0 900 520", [[40, 300], [260, 300], [480, 300], [700, 300], [150, 90], [370, 90], [590, 90]].map(([x, y]) => `
    <rect x="${x}" y="${y}" width="200" height="200" fill="#c99a62" class="o"/><path d="M${x} ${y + 40} L${x + 200} ${y + 40} M${x + 100} ${y} L${x + 100} ${y + 40}" stroke="${INK}" stroke-width="4"/>
    <rect x="${x + 50}" y="${y + 90}" width="100" height="44" fill="#76b900" class="o3"/>`).join(""));
  K.frame = (inner) => `<div style="background:#c99a62;border:6px solid ${INK};padding:26px;box-shadow:10px 10px 0 rgba(0,0,0,.35)"><div style="background:#9cc6e0;border:4px solid ${INK};display:flex;justify-content:center;align-items:flex-end;gap:10px;padding-top:30px;overflow:hidden;height:420px">${inner}</div></div>`;
  K.cork = (html) => `<div style="position:relative;width:100%;height:100%;background:#c99a62;border:12px solid #7a4e33;border-radius:10px">${html}</div>`;

  window.KIT = K;
})();
