/* Deep Time kit: premium museum-film overlays for Earth's-lost-past documentaries.
   Used ONLY by the Deep Time channel. Sits on top of the shot engine in ../explainer/kit.js (KIT.scene).
   Every function returns an HTML string for a KIT.scene item ({ html, x, y, w, at, anim, ... }) or a shot `over`.
   Fonts (load in the scene <head>): Cinzel (titles, wide-spaced), IBM Plex Sans (text), IBM Plex Mono (eras, numbers, data).
   Look: obsidian black, basalt grey, limestone white, lichen green accent, iron-oxide red for danger only.
   Never Strange Earth pin tags / parchment, DOC cards, Last Light CHAPTER cards, Impact Desk paper.

   DT.layer(n, title)          chapter card: "LAYER IV" (Plex Mono) + wide Cinzel title + strata bars (item, full width at x 0)
   DT.page(o)                  obsidian page with faint horizontal strata (shot.over) for numbers / diagrams
   DT.num(big, unit, o)        big Plex Mono count-up in lichen (wrap digits in <span class="num">), limestone unit
   DT.note(text, o)            caption, lower-left, thin lichen rule (o.w)
   DT.era(label, pos, o)       era strip: geologic ribbon along the bottom, marker slides to pos (0..1) → item at x 0, y 930
   DT.credit(text)             small photo credit (top-right)
   DT.recon(text)              "AI RECONSTRUCTION" tag
   DT.title(text, sub)         big wide-spaced Cinzel title, centred (title / end cards)
   DT.compare(o)               silhouettes on obsidian: o.rows = [{label, len (m), kind: "classic"|"slender"|"white"|"human"|"bus", color}] (shot.over)
   DT.timeline(items, o)       horizontal timeline on obsidian: [[year, text], ...], o.hi (item, 1500 wide)
   DT.frame(img, cap, o)       framed archive print (limestone mat) for small / old images
   DT.ladder(rows, o)          food-chain ladder: rows = [[label, level]], o.hi (item)
   DT.rings(o)                 vertebra cross-section with growth rings (item ~520 wide), o.n rings
   DT.mark(o)                  channel mark: ammonite spiral ring + DEEP TIME wordmark ({size,text:false,fill}) (end card, brand)
   DT.gradeCSS(id)             CSS for the scene root: deep blacks + soft vignette
*/
(function () {
  const C = { obs: "#0b0c0e", bas: "#1c1f22", bas2: "#2a2e32", lime: "#ece6d9", lime2: "#bdb5a6", lich: "#c5d36a", iron: "#b2462f", sea: "#2f4f5c" };
  const CZ = "font-family:'Cinzel',Georgia,serif;", PS = "font-family:'IBM Plex Sans',Arial,sans-serif;", PM = "font-family:'IBM Plex Mono',monospace;";
  const DT = { C };
  let uidN = 0; const uid = (p) => p + "_" + (++uidN);
  const full = (svg) => `<svg style="position:absolute;inset:0" width="1920" height="1080" viewBox="0 0 1920 1080">${svg}</svg>`;
  const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
  // strata colours (muted geologic-time palette)
  const STRATA = ["#5b6b3a", "#7d6a3f", "#8a5a3a", "#6c4f5e", "#4f5e6e", "#3f6a63", "#6e6a4a", "#8c7a52", "#5e4a3a", "#7a8a5a"];

  DT.layer = (n, title, o = {}) => `<div style="width:1920px;text-align:center">
      <div style="${PM}font-size:30px;letter-spacing:.5em;color:${C.lich};padding-left:.5em">LAYER ${ROMAN[n] || n}</div>
      <div style="${CZ}font-weight:600;font-size:${o.size || 104}px;letter-spacing:.18em;padding-left:.18em;color:${C.lime};margin-top:18px;line-height:1.05;text-shadow:0 4px 30px rgba(0,0,0,.8)">${title}</div>
      <div style="display:flex;justify-content:center;gap:6px;margin-top:34px">${STRATA.slice(0, 7).map((c, i) => `<div style="width:${[60, 110, 40, 150, 70, 90, 50][i]}px;height:6px;background:${i === 3 ? C.lich : c}"></div>`).join("")}</div></div>`;

  DT.page = (o = {}) => { const g = uid("pg");
    let lines = ""; let y = 0, i = 0; let sd = o.seed || 3; const rnd = () => ((sd = (sd * 9301 + 49297) % 233280) / 233280);
    while (y < 1080) { const h = 30 + rnd() * 90; lines += `<rect x="0" y="${y.toFixed(0)}" width="1920" height="${h.toFixed(0)}" fill="${STRATA[i++ % STRATA.length]}" opacity="${(0.05 + rnd() * 0.05).toFixed(3)}"/>`; y += h; }
    return full(`<defs><radialGradient id="${g}" cx="50%" cy="45%" r="75%"><stop offset="0%" stop-color="${C.bas}"/><stop offset="100%" stop-color="${C.obs}"/></radialGradient></defs><rect width="1920" height="1080" fill="url(#${g})"/>${lines}`);
  };

  DT.num = (big, unit, o = {}) => `<div style="text-align:${o.align || "center"}">
      <div style="${PM}font-weight:500;font-size:${o.size || 230}px;line-height:.95;color:${o.color || C.lich};letter-spacing:-.02em;text-shadow:0 0 60px rgba(197,211,106,.18);white-space:nowrap">${big}</div>
      ${unit ? `<div style="${CZ}font-weight:600;font-size:${o.unit || 46}px;letter-spacing:.22em;color:${C.lime};margin-top:20px;white-space:nowrap">${unit}</div>` : ""}
      ${o.note ? `<div style="${PS}font-size:30px;color:${C.lime2};margin-top:16px">${o.note}</div>` : ""}</div>`;

  DT.note = (text, o = {}) => `<div style="display:inline-block;${o.w ? `width:${o.w}px;` : "white-space:nowrap;"}border-left:3px solid ${o.color || C.lich};padding:6px 0 8px 22px;background:linear-gradient(90deg,rgba(11,12,14,.78),rgba(11,12,14,0))">
      <div style="${PS}font-weight:500;font-size:${o.size || 38}px;line-height:1.25;color:${C.lime};letter-spacing:.01em;text-shadow:0 2px 10px rgba(0,0,0,.8)">${text}</div></div>`;

  DT.era = (label, pos = 0.5, o = {}) => {
    const w = 1600, x0 = 160, mx = x0 + pos * w;
    const segs = [[0, .18, "#4f5e6e"], [.18, .37, "#6c4f5e"], [.37, .55, "#5b6b3a"], [.55, .72, "#7d6a3f"], [.72, .86, "#8a5a3a"], [.86, 1, "#3f6a63"]];
    return `<div style="position:relative;width:1920px;height:120px">
      <div style="position:absolute;left:${x0}px;top:62px;width:${w}px;height:10px;display:flex">${segs.map(([a, b, c]) => `<div style="width:${(b - a) * w}px;height:10px;background:${c};opacity:.85"></div>`).join("")}</div>
      <div style="position:absolute;left:${x0}px;top:84px;${PM}font-size:20px;color:${C.lime2};letter-spacing:.2em">${o.left || "OLDER"}</div>
      <div style="position:absolute;right:${1920 - x0 - w}px;top:84px;${PM}font-size:20px;color:${C.lime2};letter-spacing:.2em">${o.right || "TODAY"}</div>
      <div class="dt-era-mark" style="position:absolute;left:${mx - 2}px;top:40px;width:4px;height:54px;background:${C.lich};box-shadow:0 0 18px ${C.lich}"></div>
      <div style="position:absolute;left:${Math.min(Math.max(mx - 400, 40), 1080)}px;width:800px;top:0;text-align:center;${PM}font-weight:500;font-size:30px;letter-spacing:.24em;color:${C.lich};text-shadow:0 2px 10px #000">${label}</div></div>`;
  };

  DT.credit = (text) => `<div style="${PM}font-size:20px;color:${C.lime};opacity:.7;text-shadow:0 1px 4px #000;white-space:nowrap;letter-spacing:.04em">${text}</div>`;
  DT.recon = (text) => `<div style="${PM}font-size:20px;letter-spacing:.22em;color:${C.lime};opacity:.8;border:1px solid rgba(236,230,217,.55);padding:4px 12px;white-space:nowrap;background:rgba(11,12,14,.35)">${text || "AI RECONSTRUCTION"}</div>`;

  DT.title = (text, sub, o = {}) => `<div style="width:1920px;text-align:center">
      <div style="${CZ}font-weight:600;font-size:${o.size || 120}px;letter-spacing:.2em;padding-left:.2em;color:${C.lime};line-height:1.1;text-shadow:0 6px 40px rgba(0,0,0,.9)">${text}</div>
      ${sub ? `<div style="${PM}font-size:30px;letter-spacing:.4em;padding-left:.4em;color:${C.lich};margin-top:26px">${sub}</div>` : ""}</div>`;

  // ---------------------------------------------------------------- silhouettes
  const shark = (len, h, slender, color) => { // side silhouette, length px, body height px
    const L = len, H = h, t = slender ? .78 : .7;
    return `<path d="M0 ${H * .55} C${L * .05} ${H * .2} ${L * .25} ${H * .05} ${L * .45} ${H * .08}
      L${L * .5} ${-H * .55} L${L * .58} ${H * .1}
      C${L * t} ${H * .2} ${L * .82} ${H * .32} ${L * .86} ${H * .42}
      L${L * .97} ${-H * .45} L${L * .93} ${H * .52} L${L} ${H * 1.25} L${L * .86} ${H * .66}
      C${L * .7} ${H * .85} ${L * .45} ${H * 1.05} ${L * .3} ${H * .95}
      L${L * .36} ${H * 1.45} L${L * .24} ${H * .95}
      C${L * .12} ${H * .9} ${L * .02} ${H * .8} 0 ${H * .55}Z" fill="${color}"/>`;
  };
  DT.compare = (o = {}) => {
    const rows = o.rows || [], max = Math.max(...rows.map((r) => r.len)), x0 = 300;
    const kOf = (r) => (r.kind === "slender" ? .07 : r.kind === "human" || r.kind === "bus" ? 0 : .11);
    // shark body H = L*k; fins reach .55H above and 1.45H below → span 2H. Fit all rows into 180..930.
    const spanOf = (r, sc) => (r.kind === "human" ? r.len * sc : r.kind === "bus" ? r.len * sc * .25 : 2 * r.len * sc * kOf(r));
    let scale = (o.width || 1400) / max;
    const need = (sc) => rows.reduce((a, r) => a + Math.max(spanOf(r, sc), 40) + 40, 0);
    while (need(scale) > 750 && scale > 5) scale *= .95;
    let yCur = 190;
    const g = rows.map((r) => {
      const L = r.len * scale, col = r.color || (r.kind === "white" ? C.lime2 : C.lime), span = Math.max(spanOf(r, scale), 40);
      let art, ly;
      if (r.kind === "human") { const hgt = Math.max(L, 30), base = yCur + hgt; art = `<g fill="${col}"><circle cx="${x0 + 8}" cy="${base - hgt * .88}" r="${hgt * .12}"/><rect x="${x0 + 8 - hgt * .1}" y="${base - hgt * .74}" width="${hgt * .2}" height="${hgt * .74}"/></g>`; ly = base - hgt * .4; }
      else if (r.kind === "bus") { art = `<rect x="${x0}" y="${yCur}" width="${L}" height="${L * .25}" rx="${L * .03}" fill="${col}"/>`; ly = yCur + L * .125; }
      else { const h = L * kOf(r); art = `<g transform="translate(${x0} ${yCur + h * .55})">${shark(L, h, r.kind === "slender", col)}</g>`; ly = yCur + h * 1.1; }
      yCur += span + 40;
      return `${art}<text x="${x0 - 30}" y="${ly + 10}" font-family="IBM Plex Mono" font-size="28" fill="${C.lich}" text-anchor="end">${r.label}</text>`;
    }).join("");
    let ticks = ""; for (let m = 0; m <= max; m += (o.step || 5)) ticks += `<path d="M${x0 + m * scale} 960 V976" stroke="${C.lime2}" stroke-width="2"/><text x="${x0 + m * scale}" y="1008" font-family="IBM Plex Mono" font-size="22" fill="${C.lime2}" text-anchor="middle">${m} m</text>`;
    return DT.page({ seed: 9 }).replace("</svg>", `${o.title ? `<text x="960" y="120" font-family="Cinzel" font-weight="600" font-size="54" letter-spacing="10" fill="${C.lime}" text-anchor="middle">${o.title}</text>` : ""}${g}<path d="M${x0} 960 H${x0 + max * scale}" stroke="${C.lime2}" stroke-width="2"/>${ticks}</svg>`);
  };

  DT.timeline = (items, o = {}) => {
    const w = o.w || 1500, n = items.length, step = w / (n - 1 || 1);
    return `<div style="position:relative;width:${w}px;height:280px">
      <div style="position:absolute;left:0;right:0;top:112px;height:2px;background:${C.lime2}"></div>
      ${items.map(([l, txt], i) => `<div style="position:absolute;left:${i * step - 150}px;top:0;width:300px;text-align:center">
        <div style="${PM}font-weight:500;font-size:52px;line-height:1;color:${i === o.hi ? C.lich : C.lime}">${l}</div>
        <div style="margin:${i === o.hi ? 30 : 34}px auto 0;width:${i === o.hi ? 26 : 16}px;height:${i === o.hi ? 26 : 16}px;transform:rotate(45deg);background:${i === o.hi ? C.lich : C.lime2}"></div>
        <div style="${PS}font-size:28px;line-height:1.25;color:${C.lime2};margin-top:22px">${txt}</div></div>`).join("")}</div>`;
  };

  DT.frame = (img, cap, o = {}) => {
    const r = document.querySelector("[data-video]"), base = r ? `/assets/${r.dataset.video}/` : "/assets/";
    return `<div style="display:inline-block;background:${C.lime};padding:14px 14px ${cap ? 8 : 14}px;box-shadow:0 20px 50px rgba(0,0,0,.75)">
      <img src="${base}${img}" style="display:block;width:${o.w || 560}px;${o.h ? `height:${o.h}px;object-fit:${o.fit || "cover"};` : ""}"/>
      ${cap ? `<div style="${PM}font-size:20px;color:${C.obs};margin-top:8px;text-align:center;letter-spacing:.06em">${cap}</div>` : ""}</div>`;
  };

  DT.ladder = (rows, o = {}) => `<div style="width:${o.w || 900}px">${rows.map(([label, lv], i) => `<div style="display:flex;align-items:center;gap:24px;margin:${i ? 18 : 0}px 0 0 ${lv * 60}px">
      <div style="width:${o.bar || 380}px;height:${i === o.hi ? 64 : 52}px;background:${i === o.hi ? C.lich : C.bas2};border-left:4px solid ${i === o.hi ? C.lime : C.lich}"></div>
      <div style="${PS}font-weight:${i === o.hi ? 700 : 500};font-size:${i === o.hi ? 40 : 32}px;color:${i === o.hi ? C.lich : C.lime};white-space:nowrap">${label}</div></div>`).reverse().join("")}</div>`;

  DT.rings = (o = {}) => { const n = o.n || 46, R = 240;
    let rings = ""; for (let i = 1; i <= n; i++) { const r = 30 + (R - 30) * Math.sqrt(i / n); rings += `<circle cx="260" cy="260" r="${r.toFixed(1)}" fill="none" stroke="${i % 5 ? C.lime2 : C.lich}" stroke-opacity="${i % 5 ? .35 : .8}" stroke-width="${i % 5 ? 1.4 : 2.4}"/>`; }
    return `<svg width="520" height="520" viewBox="0 0 520 520"><circle cx="260" cy="260" r="250" fill="#3a332a" stroke="${C.lime2}" stroke-width="4"/>${rings}<circle cx="260" cy="260" r="26" fill="${C.iron}"/></svg>`;
  };

  DT.mark = (o = {}) => { const s = o.size || 1;
    // ammonite spiral (logo chosen 2026-12-10): log spiral + ribs, lichen-green centre, limestone ring
    const K = 0.1066, R0 = 7.64, CY = 4.2, T = 4.15 * Math.PI * 2, P = (r, t) => `${(r * Math.cos(t)).toFixed(1)} ${(CY + r * Math.sin(t)).toFixed(1)}`;
    const pts = []; for (let t = 0; t <= T; t += 0.05) pts.push(P(R0 * Math.exp(K * t), t));
    let ribs = ""; for (let t = 2.2; t <= T; t += 0.32) { const [a, b] = [P(R0 * Math.exp(K * (t - 2 * Math.PI)), t), P(R0 * Math.exp(K * t), t)].map((v) => v.split(" "));
      ribs += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${C.lime}" stroke-width="2.1" opacity=".55"/>`; }
    return `<div style="display:inline-flex;flex-direction:column;align-items:center;gap:${26 * s}px">
      <svg width="${300 * s}" height="${300 * s}" viewBox="-150 -150 300 300"><circle r="140" fill="${o.fill || "none"}" stroke="${C.lime}" stroke-width="6.8"/>${ribs}<path d="M${pts.join(" L")}" fill="none" stroke="${C.lime}" stroke-width="6.8" stroke-linecap="round"/><circle cx="0" cy="${CY}" r="8.5" fill="${C.lich}"/></svg>
      ${o.text === false ? "" : `<div style="${CZ}font-weight:600;font-size:${76 * s}px;letter-spacing:.3em;padding-left:.3em;color:${C.lime}">DEEP TIME</div>`}</div>`;
  };

  DT.gradeCSS = (id) => `#${id} .photo{filter:saturate(1.04) contrast(1.08) brightness(.96)}
    #${id} .vig{background:radial-gradient(ellipse at center,rgba(0,0,0,0) 58%,rgba(11,12,14,.45) 100%)}`;

  window.DT = DT;
})();
