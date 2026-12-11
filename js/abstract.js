/* Visual abstract: one looping, illustrative SVG of the whole paper.
 *
 * Observations (satellites, stations, a ship, a radiosonde balloon) stream into
 * the stochastic encoder, which returns 7 noisy analyses; the processor rolls each
 * out under Monte Carlo dropout into a widening 49-member fan; a bar splits the
 * spread into its observation (encoder) and model (dropout) share. Then IASI is
 * withheld, the same inference runs again and only the encoder share grows (the
 * paper's denial result), and the bar steps from day 1 to days 5 and 10, where the
 * model share dominates. The map tiles are real model output
 * (build/make_abstract_tiles.py). Pure SVG + SMIL, no external requests.
 */
(function () {
  "use strict";

  // "clean": a calm banner with a realistic globe, one beat at a time (default);
  // "illustrative": the busier scene with orbits, particles, ship and balloon.
  const STYLE = "clean";
  // reader-facing text of the banner is in index.html (js/text.js): h = HTML, t = plain text
  const [h, , t] = window.UIText ? UIText.scope("abstract") : [(k) => k, null, (k) => k];
  const CYCLE = 18.3;         // seconds per loop; the IASI orbit and the denial share it
  const DENY = [0.6, 0.66, 0.92, 0.98];   // fractions of the cycle: fade out, gone, back
  const ENC_SHARE = [0.15, 0.25];         // encoder share of the bar: normal, IASI withheld (illustrative style)

  /** Numbers of the clean abstract at one lead (days), read from the page's data (Fig. 4) when it is
   *  loaded: encoder share of the variance with all streams (e0) and without IASI (e1), and the
   *  IASI-denial change of the encoder variance in percent (d). */
  const FALLBACK = { 1: { e0: 0.142, e1: 0.232, d: 65.8 }, 5: { e0: 0.062, e1: 0.105, d: 67.4 },
                     10: { e0: 0.044, e1: 0.063, d: 42.4 } };   // figdata.js
  function iasiAt(day) {
    try {
      const X = window.FIGDATA.decomposition, b = X.budget.mean, ia = X.denial.iasi;
      const i = X.leads.indexOf(day), j = X.ose_leads.indexOf(day);
      if (i < 0 || j < 0) throw new Error(`lead ${day} missing`);
      const e0 = b.enc[i] / (b.enc[i] + b.drop[i]);
      const enc = e0 * (1 + ia.var_enc.y[j] / 100), drop = (1 - e0) * (1 + ia.var_drop.y[j] / 100);
      return { e0, e1: enc / (enc + drop), d: ia.var_enc.y[j] };
    } catch (err) {
      return FALLBACK[day];
    }
  }
  const DAYS = [1, 5, 10];
  const EARTH = { cx: 170, cy: 600, r: 360 };
  const surfaceY = (x) => EARTH.cy - Math.sqrt(EARTH.r ** 2 - (x - EARTH.cx) ** 2);

  // deterministic pseudo-random numbers, so the drawing is the same on every load
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());

  /** Animated attribute that follows the denial schedule: `a` normally, `b` while IASI is withheld. */
  const denial = (attr, a, b) =>
    `<animate attributeName="${attr}" dur="${CYCLE}s" repeatCount="indefinite"
       values="${a};${a};${b};${b};${a};${a}" keyTimes="0;${DENY[0]};${DENY[1]};${DENY[2]};${DENY[3]};1"
       calcMode="linear"/>`;

  function station(x) {
    const y = surfaceY(x);
    return `<g transform="translate(${x} ${y})" class="va-station">
      <path d="M-5 0 L0 -15 L5 0" fill="none" stroke="#2b3138" stroke-width="1.6" stroke-linejoin="round"/>
      <circle cy="-15" r="2.6" fill="#f2b134"/>
      <circle cy="-15" r="3" fill="none" stroke="#f2b134" stroke-width="1.4">
        <animate attributeName="r" values="3;11" dur="2s" begin="${(x % 7) / 5}s" repeatCount="indefinite"/>
        <animate attributeName="opacity" values="0.9;0" dur="2s" begin="${(x % 7) / 5}s" repeatCount="indefinite"/>
      </circle></g>`;
  }

  function satellite(id, label, orbit, dur, deny) {
    // outer group moves along the orbit; only the inner group fades when withheld, not the tag
    return `<g class="va-sat" ${deny ? 'id="va-iasi"' : ""}>
      <animateMotion dur="${dur}s" repeatCount="indefinite" rotate="0"><mpath href="#${orbit}"/></animateMotion>
      <g>${deny ? denial("opacity", 1, 0.22) : ""}
      <path d="M0 8 L-17 74 L17 74 Z" fill="url(#va-beam)">
        <animate attributeName="opacity" values="0.35;0.8;0.35" dur="1.6s" repeatCount="indefinite"/>
      </path>
      <use href="#va-sat-icon"/>
      <text y="-14" text-anchor="middle" class="va-sat-label">${label}</text></g>
      ${deny ? `<g opacity="0">${denial("opacity", 0, 1)}
        <rect x="-30" y="-44" width="60" height="17" rx="8.5" fill="#D9640E"/>
        <text y="-32" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff">Withheld</text></g>` : ""}
    </g>`;
  }

  /** Observation particles flowing along `pathId`; `n` dots evenly staggered. */
  function stream(pathId, n, color, dur = 2.6) {
    let out = "";
    for (let k = 0; k < n; k++) {
      const begin = -(k * dur) / n;
      out += `<circle r="3.2" fill="${color}" class="va-dot">
        <animateMotion dur="${dur}s" begin="${begin}s" repeatCount="indefinite"><mpath href="#${pathId}"/></animateMotion>
        <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.15;0.8;1" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/>
      </circle>`;
    }
    return out;
  }

  /** The 7 x 7 ensemble fan: thin orange rollouts around blue group means, widening with lead. */
  function fan(x0, x1, yc) {
    const steps = 10, dx = (x1 - x0) / steps;
    const groups = [];
    for (let i = 0; i < 7; i++) {
      const a = 7 * gauss();
      const members = [];
      for (let j = 0; j < 7; j++) {
        let walk = 0;
        const ys = [yc + a];
        for (let t = 1; t <= steps; t++) { walk += 6.5 * gauss(); ys.push(yc + a * (1 + 0.08 * t) + walk); }
        members.push(ys);
      }
      groups.push(members);
    }
    const path = (ys) => ys.map((y, t) => `${t ? "L" : "M"}${(x0 + t * dx).toFixed(1)} ${y.toFixed(1)}`).join(" ");
    const draw = (delay) => `
      <animate attributeName="stroke-dashoffset" dur="${CYCLE}s" repeatCount="indefinite"
        values="1;1;0;0" keyTimes="0;${delay};${delay + 0.3};1"/>
      <animate attributeName="opacity" dur="${CYCLE}s" repeatCount="indefinite"
        values="0;1;1;0" keyTimes="0;0.02;0.97;1"/>`;
    // envelope band
    const all = groups.flat();
    const hi = [], lo = [];
    for (let t = 0; t <= steps; t++) {
      const col = all.map((ys) => ys[t]);
      hi.push(Math.min(...col) - 3); lo.push(Math.max(...col) + 3);
    }
    const env = hi.map((y, t) => `${(x0 + t * dx).toFixed(1)},${y.toFixed(1)}`)
      .concat(lo.map((y, t) => `${(x0 + t * dx).toFixed(1)},${y.toFixed(1)}`).reverse()).join(" ");
    let out = `<polygon points="${env}" fill="#D9640E" opacity="0.10"/>`;
    groups.forEach((members, i) => {
      const delay = 0.06 + 0.02 * i;
      members.forEach((ys) => {
        out += `<path d="${path(ys)}" pathLength="1" stroke-dasharray="1" fill="none" stroke="#D9640E"
                  stroke-width="1" opacity="0.6">${draw(delay)}</path>`;
      });
      const mean = members[0].map((_, t) => members.reduce((s, ys) => s + ys[t], 0) / members.length);
      out += `<path d="${path(mean)}" pathLength="1" stroke-dasharray="1" fill="none" stroke="#31659C"
                stroke-width="2.2">${draw(delay)}</path>`;
    });
    // lead-time axis
    const ay = 305;
    out += `<line x1="${x0}" x2="${x1}" y1="${ay}" y2="${ay}" class="va-axis"/>`;
    [0, 5, 10].forEach((t) => {
      out += `<line x1="${x0 + t * dx}" x2="${x0 + t * dx}" y1="${ay}" y2="${ay + 4}" class="va-axis"/>
              <text x="${x0 + t * dx}" y="${ay + 17}" text-anchor="middle" class="va-small">${t === 0 ? "analysis" : `day ${t}`}</text>`;
    });
    return out;
  }

  function bar(x, y0, h, w) {
    const enc = (f) => (h * f).toFixed(1);
    const [e0, e1] = ENC_SHARE;
    return `
      <rect x="${x}" y="${y0}" width="${w}" height="${h}" rx="6" class="va-bar-bg"/>
      <rect x="${x}" width="${w}" rx="6" fill="#D9640E" y="${y0}" height="${(h * (1 - e0)).toFixed(1)}">
        ${denial("height", (h * (1 - e0)).toFixed(1), (h * (1 - e1)).toFixed(1))}</rect>
      <rect x="${x}" width="${w}" rx="6" fill="#31659C" y="${(y0 + h * (1 - e0)).toFixed(1)}" height="${enc(e0)}">
        ${denial("y", (y0 + h * (1 - e0)).toFixed(1), (y0 + h * (1 - e1)).toFixed(1))}
        ${denial("height", enc(e0), enc(e1))}</rect>
      <text x="${x + w + 12}" y="${y0 + 52}" class="va-lab" fill="#D9640E">Model</text>
      <text x="${x + w + 12}" y="${y0 + 68}" class="va-small">Dropout branch</text>
      <text x="${x + w + 12}" y="${y0 + h - 16}" class="va-lab" fill="#31659C">Observations</text>
      <text x="${x + w + 12}" y="${y0 + h - 1}" class="va-small">Encoder branch</text>
      <g opacity="0">${denial("opacity", 0, 1)}
        <text x="${x + w + 12}" y="${y0 + h - 36}" font-size="15" font-weight="800" fill="#31659C">+66 %</text></g>
      <text x="${x + w / 2}" y="${y0 + h + 18}" text-anchor="middle" class="va-small">Day 1</text>`;
  }

  function build() {
    const land = "#6aa85a";
    const stations = [62, 140, 248].map(station).join("");
    const shipX = 322, shipY = surfaceY(shipX);
    const balloonX = 205, balloonY = surfaceY(balloonX);
    const inlet = [392, 215];
    const toEnc = (x, y, bend = -40) =>
      `M${x} ${y} Q ${(x + inlet[0]) / 2} ${Math.min(y, inlet[1]) + bend} ${inlet[0]} ${inlet[1]}`;
    return `
<svg viewBox="0 0 1200 400" class="va-svg" role="img"
     aria-label="Visual abstract: satellites, stations, ships and balloons feed a stochastic encoder that produces seven noisy analyses; a processor with Monte Carlo dropout rolls them out into a widening 49-member ensemble; a bar splits the spread into an observation share and a model share, and withholding the IASI satellite grows only the observation share.">
  <defs>
    <linearGradient id="va-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" class="va-sky0"/><stop offset="1" class="va-sky1"/></linearGradient>
    <radialGradient id="va-earth" cx="0.35" cy="0.15" r="0.9">
      <stop offset="0" stop-color="#4f8fd6"/><stop offset="1" stop-color="#1b4c8a"/></radialGradient>
    <linearGradient id="va-beam" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f2b134" stop-opacity="0.75"/><stop offset="1" stop-color="#f2b134" stop-opacity="0"/></linearGradient>
    <linearGradient id="va-enc" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2b8ad0"/><stop offset="1" stop-color="#1a659e"/></linearGradient>
    <linearGradient id="va-proc" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e2403f"/><stop offset="1" stop-color="#b51f20"/></linearGradient>
    <clipPath id="va-clip"><rect width="1200" height="400" rx="18"/></clipPath>
    <clipPath id="va-earth-clip"><circle cx="${EARTH.cx}" cy="${EARTH.cy}" r="${EARTH.r}"/></clipPath>
    <g id="va-sat-icon">
      <rect x="-25" y="-5" width="16" height="10" rx="1.5" fill="#2f6db5" stroke="#cfe3f7" stroke-width="0.8"/>
      <rect x="9" y="-5" width="16" height="10" rx="1.5" fill="#2f6db5" stroke="#cfe3f7" stroke-width="0.8"/>
      <path d="M-17 -5 V5 M17 -5 V5" stroke="#cfe3f7" stroke-width="0.7"/>
      <rect x="-8" y="-7" width="16" height="14" rx="2.5" fill="#e0a93b" stroke="#8a6416" stroke-width="0.8"/>
      <path d="M0 7 V11" stroke="#8a6416" stroke-width="1.4"/><circle cy="12" r="2.2" fill="#cfd6dc"/>
    </g>
    <path id="va-orbit1" d="M-40 196 Q 175 18 420 150"/>
    <path id="va-orbit2" d="M-40 128 Q 200 58 420 102"/>
    <path id="va-p-iasi" d="${toEnc(150, 118, -10)}"/>
    <path id="va-p-amsu" d="${toEnc(270, 96, -10)}"/>
    <path id="va-p-st1" d="${toEnc(62, surfaceY(62) - 15, -70)}"/>
    <path id="va-p-st2" d="${toEnc(140, surfaceY(140) - 15, -55)}"/>
    <path id="va-p-st3" d="${toEnc(248, surfaceY(248) - 15, -40)}"/>
    <path id="va-p-ship" d="${toEnc(shipX, shipY - 14, -30)}"/>
    <path id="va-p-balloon" d="${toEnc(balloonX, 150, -20)}"/>
  </defs>

  <g clip-path="url(#va-clip)">
    <rect width="1200" height="400" fill="url(#va-sky)"/>
    <g class="va-stars">
      ${Array.from({ length: 26 }, () => `<circle cx="${(rand() * 1200).toFixed(0)}" cy="${(rand() * 170 + 50).toFixed(0)}" r="${(rand() * 1.1 + 0.4).toFixed(1)}"/>`).join("")}
    </g>

    <!-- Earth with atmosphere, land and a graticule -->
    <circle cx="${EARTH.cx}" cy="${EARTH.cy}" r="${EARTH.r + 16}" class="va-atmo"/>
    <circle cx="${EARTH.cx}" cy="${EARTH.cy}" r="${EARTH.r}" fill="url(#va-earth)"/>
    <g clip-path="url(#va-earth-clip)">
      <path d="M-10 290 Q 20 255 70 250 Q 120 238 165 246 Q 182 262 150 274 Q 110 300 60 296 Q 20 310 -10 300 Z" fill="${land}"/>
      <path d="M190 250 Q 215 241 262 247 Q 284 256 270 270 Q 240 284 214 276 Q 186 266 190 250 Z" fill="${land}"/>
      <path d="M60 330 Q 95 312 130 322 Q 150 340 120 352 Q 80 360 62 348 Z" fill="${land}"/>
      <g fill="none" stroke="#fff" stroke-opacity="0.16" stroke-width="1">
        <ellipse cx="${EARTH.cx}" cy="${EARTH.cy}" rx="120" ry="${EARTH.r}"/>
        <ellipse cx="${EARTH.cx}" cy="${EARTH.cy}" rx="250" ry="${EARTH.r}"/>
        <circle cx="${EARTH.cx}" cy="${EARTH.cy - 300}" r="280"/>
        <circle cx="${EARTH.cx}" cy="${EARTH.cy - 330}" r="320"/>
      </g>
    </g>
    ${stations}
    <!-- ship -->
    <g transform="translate(${shipX} ${shipY + 2}) rotate(14)">
      <animateTransform attributeName="transform" type="translate" additive="sum" values="0 0;0 -1.5;0 0" dur="2.4s" repeatCount="indefinite"/>
      <path d="M-15 -4 L15 -4 L10 3 L-11 3 Z" fill="#e8ecef" stroke="#2b3138" stroke-width="1"/>
      <rect x="-6" y="-10" width="9" height="6" fill="#e8ecef" stroke="#2b3138" stroke-width="1"/>
      <path d="M8 -4 V-16" stroke="#2b3138" stroke-width="1.2"/><circle cx="8" cy="-17" r="2.2" fill="#f2b134"/>
    </g>
    <!-- radiosonde balloon -->
    <g>
      <animateTransform attributeName="transform" type="translate" values="${balloonX} ${balloonY - 6};${balloonX + 10} 130"
        dur="7s" repeatCount="indefinite"/>
      <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.08;0.85;1" dur="7s" repeatCount="indefinite"/>
      <path d="M0 0 V16" stroke="#8b949a" stroke-width="1"/><rect x="-2.5" y="16" width="5" height="5" fill="#f2b134"/>
      <circle cy="-8" r="9" fill="#f6f7f8" stroke="#aab3b9" stroke-width="1"/>
    </g>

    <!-- orbits, observation streams, satellites -->
    <use href="#va-orbit1" fill="none" class="va-orbit"/><use href="#va-orbit2" fill="none" class="va-orbit"/>
    <g>${denial("opacity", 1, 0)}${stream("va-p-iasi", 4, "#f2b134")}</g>
    ${stream("va-p-amsu", 4, "#f2b134", 2.9)}
    ${stream("va-p-st1", 3, "#ffd27a", 3.2)}${stream("va-p-st2", 3, "#ffd27a", 3)}${stream("va-p-st3", 3, "#ffd27a", 2.7)}
    ${stream("va-p-ship", 2, "#ffd27a", 2.4)}${stream("va-p-balloon", 2, "#ffd27a", 2.2)}
    ${satellite("iasi", "IASI", "va-orbit1", CYCLE, true)}
    ${satellite("amsu", "AMSU-A", "va-orbit2", 13, false)}

    <!-- encoder -->
    <rect x="392" y="150" width="122" height="130" rx="16" fill="url(#va-enc)"/>
    <text x="453" y="188" text-anchor="middle" class="va-box-title">Encoder</text>
    <text x="453" y="205" text-anchor="middle" class="va-box-sub">LEARNED NOISE</text>
    <g fill="#fff">
      ${Array.from({ length: 9 }, (_, k) => {
        const x = 410 + (k % 5) * 21 + (k > 4 ? 10 : 0), y = 230 + (k > 4 ? 20 : 0);
        return `<circle cx="${x}" cy="${y}" r="2.4"><animate attributeName="opacity" values="0.15;1;0.15" dur="${1 + (k % 4) * 0.35}s" repeatCount="indefinite"/></circle>`;
      }).join("")}
    </g>
    <path d="M516 215 H530" class="va-flow" marker-end="url(#va-arrow)"/>

    <!-- seven noisy analyses: real encoder-spread tiles -->
    ${[3, 2, 1, 0].map((k) => `
      <g transform="translate(${538 + 6 * k} ${188 - 6 * k})" opacity="${k === 0 ? 1 : 0.55}">
        ${k === 0 ? `<animateTransform attributeName="transform" type="translate" dur="1.4s" repeatCount="indefinite"
            values="538 188;540 187;537 189.5;539 188.5;538 188"/>` : ""}
        <image href="figures/abstract-enc.png" width="112" height="56" preserveAspectRatio="none"/>
        <rect width="112" height="56" rx="3" fill="none" class="va-tile"/></g>`).join("")}
    <text x="594" y="268" text-anchor="middle" class="va-lab">7 noisy analyses</text>
    <path d="M662 215 H676" class="va-flow" marker-end="url(#va-arrow)"/>

    <!-- processor with its daily loop -->
    <rect x="680" y="150" width="104" height="130" rx="16" fill="url(#va-proc)"/>
    <text x="732" y="188" text-anchor="middle" class="va-box-title">Processor</text>
    <text x="732" y="205" text-anchor="middle" class="va-box-sub">MC DROPOUT</text>
    <g stroke="#fff" stroke-width="1.6" opacity="0.9">
      ${Array.from({ length: 4 }, (_, k) => `<line x1="${702 + k * 20}" x2="${702 + k * 20}" y1="226" y2="258">
        <animate attributeName="opacity" values="1;0.15;1" dur="${0.6 + k * 0.17}s" repeatCount="indefinite"/></line>`).join("")}
    </g>
    <path d="M764 150 V132 H700 V146" fill="none" stroke="#D9640E" stroke-width="1.6" class="va-loop" marker-end="url(#va-arrow-red)"/>
    <text x="732" y="125" text-anchor="middle" font-size="12" font-weight="700" fill="#D9640E">×10 days</text>
    <path d="M786 215 H800" class="va-flow" marker-end="url(#va-arrow)"/>

    <!-- 49-member ensemble -->
    ${fan(806, 975, 215)}
    <text x="890" y="128" text-anchor="middle" class="va-lab">49-member ensemble</text>

    <!-- spread by source -->
    ${bar(1012, 112, 190, 38)}

    <!-- stage headers -->
    <a href="#approach"><text x="24" y="36" class="va-stage"><tspan class="va-num">1</tspan>  Raw observations</text></a>
    <a href="#fig-method"><text x="392" y="36" class="va-stage"><tspan class="va-num">2</tspan>  Ensemble analysis</text></a>
    <a href="#results"><text x="680" y="36" class="va-stage"><tspan class="va-num">3</tspan>  Dropout rollouts</text></a>
    <a href="#attribution"><text x="1012" y="36" class="va-stage"><tspan class="va-num">4</tspan>  Spread by source</text></a>

    <!-- caption line that changes during the denial -->
    <text x="840" y="384" text-anchor="middle" class="va-caption">
      ${denial("opacity", 1, 0)}Two random sources: observations enter through the encoder, dynamics through the processor</text>
    <text x="840" y="384" text-anchor="middle" class="va-caption va-caption-deny" opacity="0">
      ${denial("opacity", 0, 1)}IASI withheld: the observation share grows, the model share stays put</text>
  </g>
  <defs>
    <marker id="va-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M0 1 L9 5 L0 9 z" class="va-arrowhead"/></marker>
    <marker id="va-arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M0 1 L9 5 L0 9 z" fill="#D9640E"/></marker>
  </defs>
</svg>`;
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // Clean banner: realistic globe, one connecting line, one moving thing at a time
  // ═══════════════════════════════════════════════════════════════════════════
  /** SMIL animation from (second, value) pairs on the shared CYCLE-second loop; holds the last value. */
  function tl(attr, pairs, extra = "") {
    const pts = pairs[0][0] > 0 ? [[0, pairs[0][1]], ...pairs] : pairs;
    if (pts[pts.length - 1][0] < CYCLE) pts.push([CYCLE, pts[pts.length - 1][1]]);
    return `<animate attributeName="${attr}" dur="${CYCLE}s" repeatCount="indefinite" ${extra}
      values="${pts.map((q) => q[1]).join(";")}" keyTimes="${pts.map((q) => +(q[0] / CYCLE).toFixed(4)).join(";")}"/>`;
  }
  /** ICOADS marker: a buoy (half-disc float, mast and pennant), origin at the waterline. */
  const BUOY = '<path d="M-3.4 0 A3.4 3.4 0 0 0 3.4 0 Z M0 0 V-6.2" class="vac-buoy"/><path d="M0 -6.2 L3.4 -5.1 L0 -4 Z" class="vac-buoy-flag"/>';
  /** Legend text with every "(...)" muted, so abbreviations such as (HadISD) stay secondary. */
  const muteParens = (text) => text.replace(/\(([^()<>]*)\)/g, '<tspan class="vac-abbr">($1)</tspan>');
  // the story's beats, in seconds of the cycle
  const B = { enc: 1.0, tiles: 1.4, toProc: 2.0, toBar: 4.6, bar: 5.3,
              barEnd: 6.0, deny: 6.8, denyFull: 7.4,
              reEnc: 8.6, reProc: 9.4, reBar: 12.0, denyHit: 13.7, d5: 15.2, d10: 16.4,   // denyHit: after run 2 has refilled the bar
              reset: 17.6, end: 18.1 };
  /** The story in steps: `at` = when it begins, `settle` = the frame the step buttons land on,
   *  `focus` = where the action is (fraction of the banner width; narrow screens scroll there). */
  function chapters() {
    const L = Object.fromEntries(DAYS.map((d) => [d, iasiAt(d)]));
    const pc = (v) => `${Math.round(100 * v)} %`;
    return [
      { at: 0, settle: 0.7, focus: 0.2, text: "Nine observation streams, at their real locations and orbits, feed the encoder." },
      { at: 1.2, settle: 2.0, focus: 0.38, text: "The encoder’s learned noise turns them into seven analyses, each a stack of six variables." },
      { at: 2.1, settle: 4.5, focus: 0.62, text: "The processor rolls every analysis out to day 10 under Monte Carlo dropout. The blue band is the spread of the seven analyses." },
      { at: 4.6, settle: 6.3, focus: 0.86, text: `Day-1 spread by source: ${pc(L[1].e0)} from the encoder (observations), ${pc(1 - L[1].e0)} from dropout (model).` },
      { at: 6.8, settle: 7.6, focus: 0.18, text: "Now IASI, the infrared sounder on MetOp, is withheld." },
      { at: 7.7, settle: 9.4, focus: 0.38, text: "The same inference runs again without it: the analyses spread further apart." },
      { at: 9.4, settle: 11.9, focus: 0.62, text: "The new ensemble starts wider than the first one (faint)." },
      { at: 12.0, settle: 14.5, focus: 0.86, text: `Only the encoder share grows: withholding IASI raises the encoder variance by ${Math.round(L[1].d)} % at day 1.` },
      { at: B.d5, settle: B.d5 + 0.8, focus: 0.86, text: `By day 5 dropout dominates: the encoder holds ${pc(L[5].e0)} of the spread, yet withholding IASI still raises its variance by ${Math.round(L[5].d)} %.` },
      { at: B.d10, settle: B.d10 + 0.8, focus: 0.86, text: `By day 10 the encoder holds ${pc(L[10].e0)}, and withholding IASI raises its variance by ${Math.round(L[10].d)} %: observations matter most in the first days.` },
    ];
  }
  // run 1 (0..6): all nine streams. Run 2 (deny..): IASI struck out, then the whole inference runs
  // again without it (re*), and only when its ensemble reaches the bar does the encoder part grow

  /** A dot that runs along a horizontal stretch of the line between t0 and t1. */
  function runner(x0, x1, y, t0, t1, color) {
    return `<circle cy="${y}" r="4.5" fill="${color}" opacity="0">
      ${tl("cx", [[0, x0], [t0, x0], [t1, x1]])}
      ${tl("opacity", [[0, 0], [t0 - 0.01, 0], [t0, 1], [t1 - 0.05, 1], [t1, 0]])}</circle>`;
  }

  // ── globe geometry: the same orthographic view as figures/abstract-globe.png ──
  const VIEW = { lon: -5, lat: 28 };                       // GLOBE_CENTRE of make_abstract_tiles.py
  const rad = (d) => (d * Math.PI) / 180;
  const unit = (lat, lon) => [Math.cos(rad(lat)) * Math.cos(rad(lon)), Math.cos(rad(lat)) * Math.sin(rad(lon)), Math.sin(rad(lat))];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const OUT = unit(VIEW.lat, VIEW.lon);
  const EAST = [-Math.sin(rad(VIEW.lon)), Math.cos(rad(VIEW.lon)), 0];
  const NORTH = [-Math.sin(rad(VIEW.lat)) * Math.cos(rad(VIEW.lon)), -Math.sin(rad(VIEW.lat)) * Math.sin(rad(VIEW.lon)), Math.cos(rad(VIEW.lat))];
  /** Screen position of an Earth-centred unit vector `v` at radius `k` Earth radii; hidden behind the disk or not. */
  function project(G, v, k = 1) {
    const x = G.cx + G.r * k * dot3(v, EAST), y = G.cy - G.r * k * dot3(v, NORTH), depth = k * dot3(v, OUT);
    const hidden = depth < 0 && Math.hypot(x - G.cx, y - G.cy) < G.r;
    return { x, y, depth, hidden };
  }
  /** Circular orbit: inclination `inc`, ascending node `node` (degrees), argument of latitude `u` (radians). */
  function orbitVec(inc, node, u) {
    const x = Math.cos(u), y = Math.sin(u) * Math.cos(rad(inc)), z = Math.sin(u) * Math.sin(rad(inc));
    return [x * Math.cos(rad(node)) - y * Math.sin(rad(node)), x * Math.sin(rad(node)) + y * Math.cos(rad(node)), z];
  }

  // Polar orbiters at their real geometry: sun-synchronous, 98.7 degrees inclination, about 817 km
  // (1.128 Earth radii). Geostationary satellites sit over the equator at 35 786 km (6.6 Earth
  // radii); that ring is drawn closer in (not to scale) to fit the banner.
  const LEO_K = 1 + 817 / 6371;
  const GEO_K_DRAWN = 1.24;
  // orbit colours: purple and pink, kept apart from the encoder blue, dropout orange and total green
  const SATS = [
    { id: "metop", name: "MetOp", inst: ["IASI", "ASCAT", "AMSU-A", "MHS", "HIRS"], inc: 98.7, node: 25,
      period: CYCLE, frontAt: 13.5, color: "#8E6BB8" },   // in front of the globe while IASI is withheld
    { id: "noaa", name: "NOAA", inst: ["AMSU-A", "AMSU-B", "HIRS"], inc: 98.7, node: -55,
      period: 13, frontAt: 3.0, color: "#CC79A7" },
  ];
  const GEOS = [{ name: "Meteosat", lon: 0 }, { name: "GOES-E", lon: -75.2 }];
  // in-situ networks at real locations
  const HADISD = [[51.5, -0.1], [40.4, -3.7], [41.9, 12.5], [30.0, 31.2], [14.7, -17.4], [6.5, 3.4], [-1.3, 36.8],
    [-4.3, 15.3], [-26.2, 28.0], [64.1, -21.9], [59.9, 10.7], [36.7, 3.1], [-8.0, -34.9], [40.7, -74.0],
    [10.5, -66.9], [-22.9, -43.2], [55.7, 37.6], [24.7, 46.7], [12.0, -1.5], [33.6, -7.6], [48.9, 2.3], [-15.8, -47.9]];
  const IGRA = [[52.2, 14.1], [36.2, -5.3], [32.4, -64.7], [9.0, 38.8], [13.5, 2.2], [64.0, -22.6], [-25.7, 28.2], [-3.1, -60.0]];
  const ICOADS = [[45, -35], [30, -45], [10, -30], [-10, -20], [-25, -5], [38, -20], [55, -22], [20, -58], [34, 20], [-32, -32], [0, -5]];

  function buildClean() {
    const W = 1200, H = 414, Y = 196, PAD = 0;   // PAD: extra SVG margin (the box padding is in CSS)
    const G = { cx: 172, cy: Y, r: 126 };
    const enc = { x: 344, w: 126 }, cube = { x: 494, w: 58, h: 22, dx: 4, dy: 2.6, pitch: 44 }, proc = { x: 598, w: 126 };
    const fanX = [752, 972], bar = { x: 1004, w: 30, y: Y - 108, h: 216 };
    const LD = Object.fromEntries(DAYS.map((d) => [d, iasiAt(d)]));
    const IA = LD[1], e0 = IA.e0;
    const pct = (v) => Math.round(v);

    // the 7 x 7 ensemble as smooth curves: one blue mean per encoder draw (the analysis
    // noise), with orange dropout rollouts scattering around it and growing with lead time
    const smooth = (pts) => {   // Catmull-Rom through the points, as cubic Beziers
      let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
        const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
        d += ` C${c1.map((v) => v.toFixed(1)).join(" ")} ${c2.map((v) => v.toFixed(1)).join(" ")} ${p2.map((v) => v.toFixed(1)).join(" ")}`;
      }
      return d;
    };
    // Every travelling dot moves at the same speed, so its travel time follows from its path length
    const V = 220;   // px per second
    const travel = (...pts) => pts.slice(1).reduce((t, q, k) => t + Math.hypot(q[0] - pts[k][0], q[1] - pts[k][1]) / V, 0);
    // every analysis crosses the processor in its own lane, at its own height (same weights, its own
    // dropout masks), and leaves it as the init dot its rollouts start from
    const memberRight = cube.x + cube.w + cube.dx * 5 + 3;
    const memberAt = (i) => [memberRight, Y - 3 * cube.pitch + i * cube.pitch];
    const laneIn = (i) => [proc.x, memberAt(i)[1]], laneOut = (i) => [proc.x + proc.w, memberAt(i)[1]];
    const FAN_K = 1.35;   // vertical stretch of the fan (encoder offsets and dropout scatter alike)
    const ROLLOUTS = 7;   // dropout passes per analysis: 7 x 7 = 49 members
    const STEPS = 6, xs = Array.from({ length: STEPS + 1 }, (_, t) => fanX[0] + (t / STEPS) * (fanX[1] - fanX[0]));
    // One 7 x 3 ensemble per run. Run 2 (IASI withheld) is a fresh draw whose encoder offsets are wider by
    // the measured growth of the encoder variance (sqrt of 1 + the IASI change), while the dropout scatter keeps its size.
    // Each member's encoder trajectory (an initial offset from the normal quantiles, shuffled so neighbours
    // differ, that grows, plus a slow meander) is shared by the two runs and scaled up in run 2, so run 2 is
    // wider member by member; the dropout scatter around it is drawn afresh in each run
    const Z = [0.35, -1.37, 0.76, 0, -0.76, 1.37, -0.35];
    const traj = Z.map((z) => ({ a: 10 * z, amp: 4 + 5 * rand(), ph: 2 * Math.PI * rand(), drift: 10 * gauss() }));
    const ensemble = (encScale, depart) => {
      const means = [], members = [], arrive = [], pass = [];
      for (let i = 0; i < 7; i++) {
        const { a, amp, ph, drift } = traj[i];
        const m = xs.map((x, t) => [x, Y + FAN_K * encScale * (a * (1 + 0.25 * t) + (t / STEPS) * (amp * Math.sin(ph + 1.3 * t) + drift * (t / STEPS)))]);
        means.push(m);
        for (let j = 0; j < ROLLOUTS; j++) {
          let walk = 0;
          members.push({ g: i, pts: m.map(([x, y], t) => { if (t) walk += 6 * FAN_K * gauss() * Math.sqrt(t / STEPS + 0.2); return [x, y + walk]; }) });
        }
        // the member's dot leaves its stack, passes the processor and lands as the rollout's init dot
        arrive.push(depart + 0.03 * i + travel(memberAt(i), laneIn(i), laneOut(i), m[0]));
        pass.push(depart + 0.03 * i + travel(memberAt(i), laneIn(i)));   // when it enters the processor
      }
      return { means, members, arrive, pass };
    };
    // run 1: all streams; run 2: IASI withheld
    const [R1, R2] = [ensemble(1, B.toProc), ensemble(Math.sqrt(1 + IA.d / 100), B.reProc)];
    const DRAW = 1.2;    // seconds a rollout takes to draw itself once its init dot has landed
    const GHOST = 0.18;  // run 1 stays behind this faint while run 2 draws, so the two can be compared
    const rollout = (mb, run) => {
      const s0 = run.arrive[mb.g] + 0.03;
      const op = run === R1
        ? [[0, 0], [s0 - 0.01, 0], [s0, 1], [B.reEnc, 1], [B.reEnc + 0.4, GHOST], [B.reset, GHOST], [B.end, 0]]
        : [[0, 0], [s0 - 0.01, 0], [s0, 1], [B.reset, 1], [B.end, 0]];
      return `<path d="${smooth(mb.pts)}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"
        fill="none" stroke="#D9640E" stroke-width="1" stroke-linecap="round" stroke-opacity="0.5" opacity="0">
        ${tl("stroke-dashoffset", [[0, 1], [s0, 1], [s0 + DRAW, 0], [B.reset, 0], [B.end, 1]])}${tl("opacity", op)}</path>`;
    };
    // run 1's init dots are solid and fade to a ghost with its rollouts; run 2's are hollow
    const SOLID = 'fill="#31659C" stroke="var(--bg-soft)" stroke-width="1.2"';
    const HOLLOW = 'fill="var(--bg-soft)" stroke="#31659C" stroke-width="2"';
    const initDots = (run) => run.means.map((m, i) => {
      const a = run.arrive[i];
      const op = run === R1
        ? [[0, 0], [a - 0.01, 0], [a, 1], [B.reEnc, 1], [B.reEnc + 0.4, 0.3], [B.reset, 0.3], [B.end, 0]]
        : [[0, 0], [a - 0.01, 0], [a, 1], [B.reset, 1], [B.end, 0]];
      return `<circle cx="${m[0][0].toFixed(1)}" cy="${m[0][1].toFixed(1)}" r="3.6" opacity="0" ${run === R1 ? SOLID : HOLLOW}>
          ${tl("opacity", op)}</circle>`;
    }).join("");
    // the encoder spread as a light blue band around the seven analyses (their envelope over the lead
    // times); run 1's band stays behind as a dashed outline when run 2 draws its wider one
    const band = (run) => {
      const up = xs.map((x, t) => [x, Math.min(...run.means.map((m) => m[t][1])) - 3]);
      const lo = xs.map((x, t) => [x, Math.max(...run.means.map((m) => m[t][1])) + 3]).reverse();
      const d = `${smooth(up)} ${smooth(lo).replace(/^M/, "L")} Z`;
      const t0 = Math.min(...run.arrive), t1 = Math.max(...run.arrive) + DRAW;
      const fill = run === R1 ? [[0, 0], [t0, 0], [t1, 0.16], [B.reEnc, 0.16], [B.reEnc + 0.4, 0], [B.end, 0]]
                              : [[0, 0], [t0, 0], [t1, 0.16], [B.reset, 0.16], [B.end, 0]];
      const line = run === R1 ? [[0, 0], [B.reEnc, 0], [B.reEnc + 0.4, 0.55], [B.reset, 0.55], [B.end, 0]] : [[0, 0]];
      return `<path d="${d}" fill="#31659C" fill-opacity="0" stroke="#31659C" stroke-width="1.2" stroke-dasharray="4 3"
        stroke-opacity="0">${tl("fill-opacity", fill)}${tl("stroke-opacity", line)}</path>`;
    };
    // a cursor on the fan marks the lead time the bar shows
    const dayX = (d) => fanX[0] + (d / 10) * (fanX[1] - fanX[0]);
    const cursor = `<line class="vac-cursor" y1="${Y - 100}" y2="${Y + 90}" x1="${dayX(1)}" x2="${dayX(1)}" opacity="0">
        ${["x1", "x2"].map((a) => tl(a, [[0, dayX(1)], [B.d5, dayX(1)], [B.d5 + 0.6, dayX(5)], [B.d10, dayX(5)],
                                          [B.d10 + 0.6, dayX(10)], [B.end, dayX(10)]])).join("")}
        ${tl("opacity", [[0, 0], [B.bar, 0], [B.bar + 0.3, 1], [B.reEnc, 1], [B.reEnc + 0.3, 0], [B.denyHit, 0], [B.denyHit + 0.3, 1], [B.reset, 1], [B.end, 0]])}</line>`;
    const fanSvg = band(R1) + band(R2) + R1.members.map((mb) => rollout(mb, R1)).join("") + R2.members.map((mb) => rollout(mb, R2)).join("")
      // a lead-time axis under the fan: the init dots are the analysis (day 0), the rollouts run to day 10
      + `<g class="vac-axis">
          <line x1="${dayX(0)}" x2="${dayX(10)}" y1="${Y + 108}" y2="${Y + 108}"/>
          ${Array.from({ length: 11 }, (_, d) => `<line x1="${dayX(d)}" x2="${dayX(d)}" y1="${Y + 108}" y2="${Y + (d % 5 && d !== 1 ? 111 : 113)}"/>`).join("")}
          ${[0, 1, 5, 10].map((d) => `<text x="${dayX(d)}" y="${Y + 127}" text-anchor="middle" class="vac-small">${d}</text>`).join("")}
          <text x="${dayX(5)}" y="${Y + 146}" text-anchor="middle" class="vac-small">${h("axis-days")}</text></g>`
      + initDots(R1) + initDots(R2) + cursor;

    // the ensemble pours into the bar: one dot from the end of every fourth rollout drops onto the bar's
    // current fill level, and the bar rises by one step as it lands (fillAnim below), so it fills from the
    // bottom; returns the dots' SVG and their landing times in arrival order
    const barWave = (run, base) => {
      const flow = run.members.filter((_, k) => k % 4 === 0), n = flow.length, xIn = bar.x + bar.w / 2;
      const level = (f) => bar.y + bar.h * (1 - f);   // y of the fill surface at fill fraction f
      // order of arrival from a first estimate (landing mid-bar), then each dot lands on the level reached so far
      const est = flow.map((mb, k) => base + 0.04 * k + travel(mb.pts[mb.pts.length - 1], [xIn, bar.y - 6]));
      const rank = [];
      est.map((t, k) => k).sort((i, j) => est[i] - est[j]).forEach((k, i) => { rank[k] = i; });
      const times = [];
      const svg = flow.map((mb, k) => {
        const [x0, y0] = mb.pts[mb.pts.length - 1];
        // in through the bar's open top, then straight down onto the fill
        const x1 = xIn, y1 = level((rank[k] + 0.5) / n), top = [xIn, bar.y - 6];
        const t0 = base + 0.04 * k, tTop = t0 + travel([x0, y0], top), t1 = tTop + travel(top, [x1, y1]);
        times.push(t1);
        return `<circle r="3.4" fill="#D9640E" opacity="0">
          ${tl("cx", [[0, x0.toFixed(1)], [t0, x0.toFixed(1)], [tTop, x1], [t1, x1]])}
          ${tl("cy", [[0, y0.toFixed(1)], [t0, y0.toFixed(1)], [tTop, top[1]], [t1, y1.toFixed(1)]])}
          ${tl("opacity", [[0, 0], [t0 - 0.01, 0], [t0, 0.9], [t1 - 0.08, 0.9], [t1, 0]])}</circle>`;
      }).join("");
      return { svg, times: times.sort((p, q) => p - q) };
    };
    const W1 = barWave(R1, B.toBar - 0.1), W2 = barWave(R2, B.reBar);
    const toBar = W1.svg + W2.svg;   // + encWave.svg, added once it is built below
    // the bar's fill level: empty until run 1's first dot lands, one step up per landing dot, full until
    // run 2 pours in, emptied just before its first dot lands and refilled the same way (it must be full
    // again before the IASI step at B.denyHit), empty again at the loop's end
    const fillPts = (() => {
      const pts = [[0, 0]];
      const step = (w) => w.times.forEach((t, i) => { pts.push([t - 0.1, i / w.times.length], [t, (i + 1) / w.times.length]); });
      step(W1);
      const drain = W2.times[0] - 0.45;
      pts.push([drain, 1], [drain + 0.3, 0]);
      step(W2);
      pts.push([B.reset, 1], [B.end, 0]);
      for (let i = 1; i < pts.length; i++) pts[i][0] = Math.max(pts[i][0], pts[i - 1][0]);   // keyTimes never go back
      return pts;
    })();
    if (W2.times[W2.times.length - 1] > B.denyHit) console.warn("visual abstract: run 2 fills the bar only after the IASI step: move B.denyHit later");
    // IASI withheld: run 2's seven analyses (the hollow init dots) travel into the bar and each one raises
    // the encoder share by a seventh of its growth, from e0 to e1, landing on top of the blue part; the
    // landings are spread over half a second from B.denyHit (encStep below drives the blue rect)
    const encFrom = e0, encTo = LD[1].e1;
    const encWave = (() => {
      const order = R2.means.map((m, i) => i).sort((i, j) => R2.means[i][0][1] - R2.means[j][0][1]).reverse();   // lowest first
      const times = [], dots = order.map((i, r) => {
        const [x0, y0] = R2.means[i][0];
        const fTop = encFrom + ((encTo - encFrom) * (r + 0.5)) / order.length;
        const y1 = bar.y + bar.h * (1 - fTop), side = [bar.x - 12, y1], x1 = bar.x + bar.w / 2;
        const t1 = B.denyHit + (0.5 * r) / (order.length - 1), dur = travel([x0, y0], side, [x1, y1]);
        const t0 = t1 - dur, tSide = t0 + travel([x0, y0], side);
        times.push(t1);
        return `<circle r="3.6" opacity="0" ${HOLLOW}>
          ${tl("cx", [[0, x0.toFixed(1)], [t0, x0.toFixed(1)], [tSide, side[0]], [t1, x1]])}
          ${tl("cy", [[0, y0.toFixed(1)], [t0, y0.toFixed(1)], [tSide, y1.toFixed(1)], [t1, y1.toFixed(1)]])}
          ${tl("opacity", [[0, 0], [t0 - 0.01, 0], [t0, 1], [t1 - 0.06, 1], [t1, 0]])}</circle>`;
      });
      if (times[0] - travel(R2.means[order[0]][0], [bar.x, bar.y + bar.h * (1 - encFrom)]) < W2.times[W2.times.length - 1] - 1.5)
        console.warn("visual abstract: the encoder dots leave long before run 2 has filled the bar");
      return { svg: dots.join(""), times };
    })();
    // the blue rect's share over the loop: e0, then one step per landing dot up to e1, then days 5 and 10
    const encStep = [[B.denyHit - 0.1, encFrom], ...encWave.times.flatMap((t, k) => [
      [t - 0.06, encFrom + ((encTo - encFrom) * k) / encWave.times.length],
      [t, encFrom + ((encTo - encFrom) * (k + 1)) / encWave.times.length]])];
    const fillY = (f) => (bar.y + bar.h * (1 - f)).toFixed(1), fillH = (f) => (bar.h * f).toFixed(1);
    const fillAnim = `<clipPath id="vac-bar-fill"><rect x="${bar.x - 1}" width="${bar.w + 2}" y="${fillY(0)}" height="0">
        ${tl("y", fillPts.map(([t, f]) => [t, fillY(f)]))}${tl("height", fillPts.map(([t, f]) => [t, fillH(f)]))}</rect></clipPath>`;

    // the nine observation streams flow into the encoder: one yellow dot per stream, each leaving
    // from where that stream sits (a station, a ship, a radiosonde, a geostationary satellite and
    // five points on the front arcs of the MetOp and NOAA orbits), all reaching the encoder together
    const frontU = (s0) => {
      let uf = 0, best = -Infinity;
      for (let i = 0; i < 180; i++) {
        const u = (2 * Math.PI * i) / 180, q = project(G, orbitVec(s0.inc, s0.node, u), LEO_K);
        if (q.depth > best) { best = q.depth; uf = u; }
      }
      return uf;
    };
    const onOrbit = (s0, du) => project(G, orbitVec(s0.inc, s0.node, frontU(s0) + du), LEO_K);
    const firstOnFace = (pts) => pts.map(([la, lo]) => project(G, unit(la, lo))).find((q) => q.depth > 0.3);
    const [metop, noaa] = SATS;
    const sources = [
      firstOnFace(HADISD), firstOnFace(ICOADS), firstOnFace(IGRA),
      project(G, unit(0, GEOS[0].lon), GEO_K_DRAWN),                                  // GridSat
      onOrbit(metop, -0.45), onOrbit(metop, 0), onOrbit(metop, 0.45),                 // IASI, ASCAT, HIRS
      onOrbit(noaa, -0.3), onOrbit(noaa, 0.3),                                        // AMSU-A, AMSU-B/MHS
    ].filter(Boolean);
    const IASI_SRC = 4;   // index of IASI in sources
    const obsWave = (land, skip) => sources.map((q, k) => {
      const x1 = enc.x, y1 = Y - 20 + (40 * k) / (sources.length - 1);
      // the far streams need longer than the first beat allows: they set off at the loop's start and land late
      const dur = travel([q.x, q.y], [x1, y1]), t0 = Math.max(0.02, land + 0.03 * k - dur), t1 = t0 + dur;
      if (k === skip) return blocked(q, [x1, y1], t0);
      return `<circle r="3.6" fill="#e0a93b" stroke="var(--bg-soft)" stroke-width="1" opacity="0">
        ${tl("cx", [[0, q.x.toFixed(1)], [t0, q.x.toFixed(1)], [t1, x1]])}
        ${tl("cy", [[0, q.y.toFixed(1)], [t0, q.y.toFixed(1)], [t1, y1.toFixed(1)]])}
        ${tl("opacity", [[0, 0], [t0, 0], [t0 + 0.15, 1], [t1 - 0.06, 1], [t1, 0]])}</circle>`;
    }).join("");
    // the withheld stream in run 2: IASI's dot sets off with the others, stops a third of the way to the
    // encoder, turns grey and fades, and a small red cross marks where it was held back
    const BLOCK_AT = 0.33, GREY = "#9aa3ab";
    function blocked(q, [x1, y1], t0) {
      // stop just outside the globe so the halted dot and the cross sit on the card, not on the dark ocean
      let f = BLOCK_AT;
      for (let u = 0; u <= 1; u += 0.01) {
        if (Math.hypot(q.x + u * (x1 - q.x) - G.cx, q.y + u * (y1 - q.y) - G.cy) > G.r + 16) { f = Math.max(f, u); break; }
      }
      const xs = q.x + f * (x1 - q.x), ys = q.y + f * (y1 - q.y);
      const ts = t0 + travel([q.x, q.y], [xs, ys]), tz = ts + 0.7;
      const c = 4.5;
      return `<circle r="4.2" fill="#e0a93b" stroke="var(--bg-soft)" stroke-width="1" opacity="0">
          ${tl("cx", [[0, q.x.toFixed(1)], [t0, q.x.toFixed(1)], [ts, xs.toFixed(1)]])}
          ${tl("cy", [[0, q.y.toFixed(1)], [t0, q.y.toFixed(1)], [ts, ys.toFixed(1)]])}
          ${tl("fill", [[0, "#e0a93b"], [ts, "#e0a93b"], [ts + 0.25, GREY], [B.end, GREY], [B.end + 0.01, "#e0a93b"]])}
          ${tl("opacity", [[0, 0], [t0, 0], [t0 + 0.15, 1], [ts + 0.25, 1], [tz, 0]])}</circle>
        <path d="M${(xs - c).toFixed(1)} ${(ys - c).toFixed(1)} L${(xs + c).toFixed(1)} ${(ys + c).toFixed(1)}
                 M${(xs + c).toFixed(1)} ${(ys - c).toFixed(1)} L${(xs - c).toFixed(1)} ${(ys + c).toFixed(1)}"
              class="vac-block" opacity="0">
          ${tl("opacity", [[0, 0], [ts, 0], [ts + 0.1, 1], [tz + 0.3, 1], [tz + 0.7, 0]])}</path>`;
    }
    const obsFlow = obsWave(B.enc - 0.05, -1) + obsWave(B.reEnc - 0.05, IASI_SRC);

    // a pulse on each box when a run passes through it
    const yHit = bar.y + bar.h * (1 - e0 / 2), xRing = bar.x + bar.w / 2;
    const pulse = (b, color, times, y0 = Y - 35, h = 70) => `<rect x="${b.x - 5}" y="${y0 - 5}" width="${b.w + 10}" height="${h + 10}" rx="19"
        fill="none" stroke="${color}" stroke-width="3" opacity="0">
        ${tl("opacity", times.flatMap((t) => [[t - 0.05, 0], [t, 0.85], [t + 0.6, 0]]))}</rect>`;
    // the noise injector: a Gaussian above the encoder feeding into it (as on the social card). Each
    // time the encoder runs, three draws flash on the curve and drop into the box as it pulses
    const NI = { cx: enc.x + enc.w / 2, w: 100, h: 40, base: Y - 35 - 30 };
    const bellAt = (z) => [NI.cx + (z / 3) * (NI.w / 2), NI.base - NI.h * Math.exp(-z * z / 2)];
    const bellPath = Array.from({ length: 41 }, (_, i) => {
      const [x, y] = bellAt(-3 + (6 * i) / 40);
      return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(" ");
    const DRAWS = [-1.15, 0.35, 1.4];   // the three samples shown per run, in standard deviations
    const draws = (hit) => DRAWS.map((z, k) => {
      const [x0, yTop] = bellAt(z), t0 = hit - 0.62 + 0.12 * k, t1 = t0 + 0.42;
      return `<line x1="${x0.toFixed(1)}" x2="${x0.toFixed(1)}" y1="${NI.base}" y2="${yTop.toFixed(1)}" stroke="#31659C"
          stroke-width="2" stroke-linecap="round" opacity="0">${tl("opacity", [[0, 0], [t0 - 0.15, 0], [t0, 1], [t1, 0.25], [t1 + 0.3, 0]])}</line>
        <circle r="4" fill="#a9cdea" stroke="#6fa8d6" stroke-width="0.8" opacity="0">
          ${tl("cx", [[0, x0], [t0, x0], [t1, NI.cx]])}${tl("cy", [[0, NI.base], [t0, NI.base], [t1, Y - 37]])}
          ${tl("opacity", [[0, 0], [t0 - 0.01, 0], [t0, 1], [t1 - 0.05, 1], [t1, 0]])}</circle>`;
    }).join("");
    const fires = [B.enc + 0.1, B.reEnc + 0.1];
    // only the bell carries the encoder's hover zone: the falling samples have no static position, and the
    // zone is fitted to its elements' boxes (wireZones), so they would stretch it
    const noiseInjector = `<g class="vac-noise">
      <path d="${bellPath} Z" fill="#31659C" fill-opacity="0.16" data-z="enc">
        ${tl("fill-opacity", fires.flatMap((t) => [[t - 0.7, 0.16], [t - 0.4, 0.38], [t + 0.2, 0.38], [t + 0.6, 0.16]]))}</path>
      <path d="${bellPath}" fill="none" stroke="#31659C" stroke-width="2.4" stroke-linejoin="round"/>
      <line x1="${NI.cx - NI.w / 2 - 6}" x2="${NI.cx + NI.w / 2 + 6}" y1="${NI.base}" y2="${NI.base}" stroke="#31659C" stroke-width="1.3" stroke-opacity="0.5"/>
      <path d="M${NI.cx} ${NI.base + 4} V${Y - 44}" stroke="#31659C" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M${NI.cx - 5} ${Y - 46} L${NI.cx} ${Y - 38} L${NI.cx + 5} ${Y - 46} Z" fill="#31659C"/>
      ${fires.map(draws).join("")}</g>`;
    const denyRing = `<circle cx="${xRing}" cy="${yHit.toFixed(1)}" r="6" fill="none" stroke="#31659C" stroke-width="2.5" opacity="0">
        ${tl("r", [[0, 6], [B.denyHit, 6], [B.denyHit + 0.6, 30]])}
        ${tl("opacity", [[0, 0], [B.denyHit - 0.01, 0], [B.denyHit, 0.9], [B.denyHit + 0.6, 0]])}</circle>`;

    // ── observations on the globe ──
    const onFace = (pts, draw) => pts.map(([la, lo], k) => {
      const q = project(G, unit(la, lo));
      return q.depth > 0.12 ? draw(q.x, q.y, k) : "";
    }).join("");
    const stations = onFace(HADISD, (x, y, k) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.1" class="vac-st">
        <animate attributeName="opacity" values="1;0.4;1" dur="${1.7 + (k % 5) * 0.21}s" repeatCount="indefinite"/></circle>`);
    const sondes = onFace(IGRA, (x, y) => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" class="vac-sonde">
        <path d="M0 0 V-6" /><circle cy="-8.6" r="3"/></g>`);
    const ships = onFace(ICOADS, (x, y) => `<g transform="translate(${x.toFixed(1)} ${(y + 1).toFixed(1)}) scale(0.75)">${BUOY}</g>`);

    // ── orbits: back half before the globe, front half after it ──
    const orbitPaths = (pts) => {
      const segs = { back: [], front: [] };
      let cur = null, side = null;
      pts.forEach((q) => {
        const sd = q.hidden || q.depth < 0 ? "back" : "front";
        if (sd !== side) { if (cur) segs[side].push(cur); cur = [], side = sd; }
        cur.push(q);
      });
      if (cur) segs[side].push(cur);
      const d = (list) => list.map((c) => "M" + c.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(" L")).join(" ");
      return { back: d(segs.back), front: d(segs.front) };
    };
    const N = 180;
    const leo = SATS.map((s0) => orbitPaths(Array.from({ length: N + 1 }, (_, i) =>
      project(G, orbitVec(s0.inc, s0.node, (2 * Math.PI * i) / N), LEO_K))));
    const geoRing = orbitPaths(Array.from({ length: N + 1 }, (_, i) => project(G, unit(0, (360 * i) / N), GEO_K_DRAWN)));

    // MetOp carries a small "no" badge while IASI is withheld
    const offBadge = `<g transform="translate(15 -9)" opacity="0">
        ${tl("opacity", [[0, 0], [B.deny, 0], [B.denyFull, 1], [B.reset, 1], [B.end, 0]])}
        <circle r="6.5" class="vac-off"/><path d="M-4.2 4.2 L4.2 -4.2" class="vac-off-bar"/></g>`;
    const satIcon = (s0) => `<g id="vac-sat-${s0.id}" class="vac-satg"><use href="#vac-sat"/>${s0.id === "metop" ? offBadge : ""}</g>`;
    const geoSats = GEOS.map((g) => {
      const q = project(G, unit(0, g.lon), GEO_K_DRAWN);
      return `<g transform="translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})"><use href="#vac-sat" transform="scale(0.6)"/></g>`;
    }).join("");
    // every satellite's name tag sits outside the globe, centred on the ray from the globe's centre
    // through the satellite, with a leader line when the satellite is over the globe's face;
    // runOrbits places them (the polar orbiters' tags move with their satellites)
    const tags = SATS.map((s0) => [s0.id, s0.name]).map(([id, name]) =>
      `<line id="vac-lead-${id}" class="vac-leader" opacity="0"/>
       <text id="vac-tag-${id}" class="vac-tag" text-anchor="middle" dominant-baseline="central" opacity="0"${id.startsWith("geo") ? ' data-z="obs"' : ""}>${name}</text>`).join("");

    // the four stage headings light up in turn as the story reaches them (in both runs); the rest are dimmed
    const DIM = 0.35, FADE = 0.25;
    const STAGES = [
      [[0, 1.2], [B.deny, 7.7], [B.end - FADE, CYCLE]],   // streams (and IASI withheld)
      [[1.2, B.toProc], [7.7, B.reProc]],                 // ensemble analysis
      [[B.toProc, B.toBar], [B.reProc, B.reBar]],         // dropout rollouts
      [[B.toBar, B.deny], [B.reBar, B.reset]],            // spread by source
    ];
    const stageAnim = (k) => {
      const pts = [];
      STAGES[k].forEach(([a, b], j) => {
        if (a === 0) pts.push([0, 1]); else pts.push([a, DIM], [a + FADE, 1]);
        pts.push([b, 1]);
        if (b < CYCLE) pts.push([b + FADE, DIM]);
      });
      if (pts[0][0] > 0) pts.unshift([0, DIM]);
      return tl("opacity", pts);
    };
    const label = (x, text, cls, k) =>
      `<text x="${x}" y="20" text-anchor="middle" class="vac-stage ${cls}" opacity="${k ? DIM : 1}">${stageAnim(k)}${h(text)}</text>`;
    const procWave = (run, depart, hollow) => run.means.map((m, i) => {
      const [x0, y0] = memberAt(i), [x2, y2] = m[0];
      const t0 = depart + 0.03 * i, t1 = run.arrive[i];
      const tOut = t0 + travel([x0, y0], laneIn(i), laneOut(i)), [xo] = laneOut(i);
      return `<circle r="3.6" opacity="0" ${hollow ? 'fill="var(--bg-soft)" stroke="#31659C" stroke-width="2"' : 'fill="#31659C" stroke="var(--bg-soft)" stroke-width="1"'}>
        ${tl("cx", [[0, x0], [t0, x0], [tOut, xo], [t1, x2.toFixed(1)]])}
        ${tl("cy", [[0, y0], [t0, y0], [tOut, y0], [t1, y2.toFixed(1)]])}
        ${tl("opacity", [[0, 0], [t0 - 0.01, 0], [t0, 1], [t1 - 0.03, 1], [t1, 0]])}</circle>`;
    }).join("");
    const toProc = procWave(R1, B.toProc, false) + procWave(R2, B.reProc, true);

    // the processor: one tall box with a lane per analysis; at rest every lane shows one dropout mask (one
    // or two units dropped, orange), and while an analysis crosses its lane the units flicker through fresh
    // random masks (one for each of the 7 passes) before settling back
    const PB = { y: memberAt(0)[1] - 26, h: memberAt(6)[1] - memberAt(0)[1] + 52 + 44 };   // + label strip
    const UNITS = 4, U = 7, FLICK = 0.11;   // seconds per mask
    const crossing = (run, depart, i) => {   // when the analysis enters and leaves lane i
      const t0 = depart + 0.03 * i + travel(memberAt(i), laneIn(i));
      return [t0, t0 + travel(laneIn(i), laneOut(i))];
    };
    const lanes = Array.from({ length: 7 }, (_, i) => {
      const [, y] = memberAt(i);
      const windows = [crossing(R1, B.toProc, i), crossing(R2, B.reProc, i)];
      const dropped = new Set([Math.floor(rand() * UNITS)]);
      if (rand() < 0.5) dropped.add(Math.floor(rand() * UNITS));
      const units = Array.from({ length: UNITS }, (_, k) => {
        const rest = dropped.has(k) ? 0.9 : 0;
        const pts = [[0, rest]];
        windows.forEach(([a, b]) => {
          pts.push([a - 0.005, rest]);   // hold the resting mask until the analysis arrives
          for (let t = a; t < b; t += FLICK) {
            const v = rand() < 0.35 ? 0.9 : 0;
            pts.push([t, v], [Math.min(t + FLICK, b) - 0.005, v]);
          }
          pts.push([b, rest]);
        });
        const x = proc.x + 26 + k * ((proc.w - 52) / (UNITS - 1)) - U / 2;
        return `<rect x="${x.toFixed(1)}" y="${y - U / 2}" width="${U}" height="${U}" rx="1.5" class="vac-unit"/>
          <rect x="${x.toFixed(1)}" y="${y - U / 2}" width="${U}" height="${U}" rx="1.5" fill="#D9640E" opacity="0">
            ${tl("opacity", pts)}</rect>`;
      }).join("");
      return `<line x1="${proc.x}" x2="${proc.x + proc.w}" y1="${y}" y2="${y}" class="vac-lane"/>${units}`;
    }).join("");
    // a loop arrow in the box's bottom-right corner: the processor is applied once per day (autoregressive),
    // and it turns while the rollouts are drawn
    const LA = { x: proc.x + proc.w - 15, y: PB.y + PB.h - 17, r: 6.5 };
    /** End point of a clockwise arc of radius r ending at angle phi, and a filled arrowhead pointing along it. */
    const arrowAt = (r, phi) => {
      const e = [r * Math.cos(phi), r * Math.sin(phi)], t = [-Math.sin(phi), Math.cos(phi)], n = [Math.cos(phi), Math.sin(phi)];
      const pt = (a, b) => `${(e[0] + a * t[0] + b * n[0]).toFixed(2)} ${(e[1] + a * t[1] + b * n[1]).toFixed(2)}`;
      return { end: `${e[0].toFixed(2)} ${e[1].toFixed(2)}`, head: `M ${pt(3.4, 0)} L ${pt(-1.2, 3)} L ${pt(-1.2, -3)} Z` };
    };
    const spins = [R1, R2].map((r) => [Math.min(...r.arrive), Math.max(...r.arrive) + DRAW]);
    const rot = [[0, 0]];
    spins.forEach(([a, b], k) => { const base = 720 * k; rot.push([a, base], [b, base + 720]); });
    rot.push([B.end, 1440]);
    const loopArrow = `<g class="vac-loop" transform="translate(${LA.x} ${LA.y})">
        <title>${h("loop-title")}</title>
        <g><animateTransform attributeName="transform" type="rotate" dur="${CYCLE}s" repeatCount="indefinite"
            values="${[...rot, [CYCLE, 1440]].map((q) => q[1]).join(";")}" keyTimes="${[...rot, [CYCLE, 1440]].map((q) => +(q[0] / CYCLE).toFixed(4)).join(";")}"/>
          <path d="M ${LA.r} 0 A ${LA.r} ${LA.r} 0 1 1 ${arrowAt(LA.r, -0.75).end}" fill="none"/>
          <path d="${arrowAt(LA.r, -0.75).head}" class="vac-loop-head"/></g></g>`;
    const procBox = `
      <rect x="${proc.x}" y="${PB.y}" width="${proc.w}" height="${PB.h}" rx="15" class="vac-box" stroke="#D9640E" data-z="proc"/>
      ${lanes}
      <text x="${proc.x + proc.w / 2}" y="${PB.y + PB.h - 31}" text-anchor="middle" class="vac-box-title" fill="#D9640E">${h("box-processor")}</text>
      <text x="${proc.x + proc.w / 2 - 9}" y="${PB.y + PB.h - 12}" text-anchor="middle" class="vac-box-sub">${h("box-processor-sub")}</text>
      ${loopArrow}`;

    const box = (b, color, title, sub, z) => `
      <rect x="${b.x}" y="${Y - 35}" width="${b.w}" height="70" rx="15" class="vac-box" stroke="${color}" data-z="${z}"/>
      <text x="${b.x + b.w / 2}" y="${Y - 2}" text-anchor="middle" class="vac-box-title" fill="${color}">${title}</text>
      <text x="${b.x + b.w / 2}" y="${Y + 20}" text-anchor="middle" class="vac-box-sub">${sub}</text>`;
    // the ensemble analysis: 7 encoder draws stacked vertically, each a "cube" of the six
    // variables (one hue each, z500 at the back, T2M in front); the tiles are real encoder spread
    const VARS = ["z500", "mslp", "v10", "u10", "t850", "t2m"];
    const memberY = (m) => Y - 3 * cube.pitch + m * cube.pitch;   // centre of member m's front tile
    const tileStack = Array.from({ length: 7 }, (_, m) => {
      const t0 = B.tiles + 0.08 * Math.abs(m - 3), t2 = B.reEnc + 0.25 + 0.08 * Math.abs(m - 3), fy = memberY(m) - cube.h / 2;
      const layers = VARS.map((v, k) => {
        const d = VARS.length - 1 - k;   // depth: 0 = front
        return `<g transform="translate(${(cube.x + cube.dx * d).toFixed(1)} ${(fy - cube.dy * d).toFixed(1)})">
          <image href="figures/abstract-layer-${v}.png" width="${cube.w}" height="${cube.h}" preserveAspectRatio="none"/>
          <rect width="${cube.w}" height="${cube.h}" rx="2" fill="none" class="vac-tile"/></g>`;
      }).join("");
      const ex = enc.x + enc.w, px = proc.x, my = memberY(m), lx = cube.x - 3, rx = cube.x + cube.w + cube.dx * 5 + 3;
      return `<g opacity="0">
        ${tl("opacity", [[t0, 0], [t0 + 0.3, 1], [B.reEnc, 1], [B.reEnc + 0.1, 0.15], [t2, 0.15], [t2 + 0.3, 1], [B.reset, 1], [B.end, 0]])}
        <path d="M${ex} ${Y} C${ex + 14} ${Y} ${lx - 14} ${my} ${lx} ${my}" class="vac-link"/>
        <path d="M${rx} ${my} H${px}" class="vac-link"/>
        <g data-z="tiles">${layers}</g></g>`;
    }).join("") + `<text x="${cube.x + cube.w / 2}" y="${memberY(6) + cube.h / 2 + 22}" text-anchor="middle"
        class="vac-small" opacity="0" data-z="tiles">${tl("opacity", [[B.tiles + 0.3, 0], [B.tiles + 0.6, 1], [B.reset, 1], [B.end, 0]])}${h("members")}</text>`;
    const encH = (f) => (bar.h * f).toFixed(1), encY = (f) => (bar.y + bar.h * (1 - f)).toFixed(1);
    const LY = G.cy + G.r + 47;   // legend rows under the globe (below the satellite tags): every stream by name
    // the stream legend: four rows, each centred on the globe by runOrbits once the text is measured;
    // an item is an icon at x = 0 and its label from x = 9, on the row's baseline
    const item = (icon, text, extra = "") => `<g class="vac-litem">${icon}<text x="9" y="0">${muteParens(text)}</text>${extra}</g>`;
    const row = (k, items) => `<g class="vac-lrow" transform="translate(${G.cx} ${LY + 21 * k})">${items.join("")}</g>`;
    // one legend entry for every satellite (polar orbiters and geostationary; the orbits keep their colours);
    // it is struck through and greyed out while IASI (on MetOp) is withheld, the strike drawn left to
    // right and placed on the measured text by placeText
    const satItem = () => {
      const icon = `<use href="#vac-sat" transform="translate(-1 -5) scale(0.4)"/>`;   // the globe's satellite glyph
      const strike = `<line id="vac-metop-strike" class="vac-strike" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" opacity="0">
          ${tl("opacity", [[B.deny, 0], [B.deny + 0.05, 1], [B.reset, 1], [B.end, 0]])}
          ${tl("stroke-dashoffset", [[B.deny, 1], [B.denyFull, 0], [B.end - 0.01, 0], [B.end, 1]])}</line>`;
      const text = `<tspan id="vac-metop-word">${h("legend-satellites")}${tl("fill-opacity",
          [[B.denyFull, 1], [B.denyFull + 0.4, 0.45], [B.reset, 0.45], [B.end, 1]])}</tspan>`;
      return `<g class="vac-litem">${icon}<text x="9" y="0">${text}</text>${strike}</g>`;
    };
    const legend = `
      <g class="vac-legend" id="vac-legend" data-z="obs">
        ${row(0, [item('<circle cy="-5" r="3.5" class="vac-st"/>', h("legend-hadisd")),
                  item('<g transform="translate(0 1)" class="vac-sonde"><path d="M0 0 V-6"/><circle cy="-8.6" r="3"/></g>', h("legend-igra"))])}
        ${row(1, [item(`<g transform="translate(0 -2.5) scale(1.15)">${BUOY}</g>`, h("legend-icoads")), satItem()])}
      </g>`;

    return `
<svg viewBox="${-PAD} ${-PAD} ${W + 2 * PAD} ${H + 2 * PAD}" class="va-svg vac" role="img"
     aria-label="${h("aria-banner")}">
  <defs>
    <radialGradient id="vac-light" cx="0.34" cy="0.3" r="0.75">
      <stop offset="0" stop-color="#fff" stop-opacity="0.26"/><stop offset="0.45" stop-color="#fff" stop-opacity="0"/>
      <stop offset="0.82" stop-color="#000" stop-opacity="0.16"/><stop offset="1" stop-color="#000" stop-opacity="0.48"/></radialGradient>
    <radialGradient id="vac-glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0.86" stop-color="#7cc0ff" stop-opacity="0.55"/><stop offset="1" stop-color="#7cc0ff" stop-opacity="0"/></radialGradient>
    <clipPath id="vac-globe"><circle cx="${G.cx}" cy="${G.cy}" r="${G.r}"/></clipPath>
    <g id="vac-sat">
      <rect x="-19" y="-4" width="12" height="8" rx="1.2" fill="#2f6db5" stroke="#cfe3f7" stroke-width="0.7"/>
      <rect x="7" y="-4" width="12" height="8" rx="1.2" fill="#2f6db5" stroke="#cfe3f7" stroke-width="0.7"/>
      <rect x="-6" y="-5.5" width="12" height="11" rx="2" fill="#e0a93b" stroke="#8a6416" stroke-width="0.7"/>
    </g>
  </defs>

  <g opacity="1">${stageAnim(0)}
    <text x="${G.cx}" y="20" text-anchor="middle" class="vac-stage">${tl("opacity", [[B.deny - 0.2, 1], [B.deny, 0], [B.reset, 0], [B.end, 1]])}${h("stage-streams")}</text></g>
  <!-- not dimmed with the other stages: it labels the whole second run -->
  <text x="${G.cx}" y="20" text-anchor="middle" class="vac-stage vac-stage-withheld" opacity="0">${tl("opacity", [[B.deny - 0.2, 0], [B.deny, 1], [B.reset, 1], [B.end, 0]])}${h("stage-withheld")}</text>
  ${label(enc.x + enc.w / 2 + 52, "stage-analysis", "enc", 1)}
  ${label((proc.x + fanX[1]) / 2, "stage-rollouts", "drop", 2)}
  ${label(bar.x + 76, "stage-spread", "", 3)}

  <path d="M${G.cx + G.r + 46} ${Y} H${bar.x - 12}" class="vac-line"/>

  <!-- far side of the orbits, then the lit globe, then the near side -->
  <path d="${geoRing.back}" class="vac-geo vac-back" data-z="obs"/>
  ${leo.map((o, i) => `<path d="${o.back}" class="vac-orbit vac-back" stroke="${SATS[i].color}" data-z="obs"/>`).join("")}
  <circle cx="${G.cx}" cy="${G.cy}" r="${G.r + 7}" fill="url(#vac-glow)"/>
  <image href="figures/abstract-globe.png" x="${G.cx - G.r}" y="${G.cy - G.r}" width="${2 * G.r}" height="${2 * G.r}"
         clip-path="url(#vac-globe)" data-z="obs"/>
  <circle cx="${G.cx}" cy="${G.cy}" r="${G.r}" fill="url(#vac-light)"/>
  ${ships}${stations}${sondes}
  <path d="${geoRing.front}" class="vac-geo" data-z="obs"/>
  ${leo.map((o, i) => `<path d="${o.front}" class="vac-orbit" stroke="${SATS[i].color}" data-z="obs"/>`).join("")}
  ${geoSats}
  ${SATS.map(satIcon).join("")}
  ${tags}
  ${legend}

  <!-- beats: observations into the encoder, analyses to the processor, ensemble to the bar -->
  ${obsFlow}
  ${noiseInjector}
  ${box(enc, "#31659C", h("box-encoder"), h("box-encoder-sub"), "enc")}
  ${pulse(enc, "#31659C", [B.enc + 0.1, B.reEnc + 0.1])}
  ${tileStack}
  ${procBox}
  ${pulse(proc, "#D9640E", [R1, R2].map((r) => r.pass.reduce((a, b) => a + b, 0) / r.pass.length), PB.y, PB.h)}
  ${toProc}
  <g data-z="fan">${fanSvg}</g>
  ${toBar}
  ${encWave.svg}

  <!-- spread by source, vertical: observations (encoder, blue) at the bottom, model (dropout, orange) above -->
  ${fillAnim}
  <g opacity="0" data-z="bar">${tl("opacity", [[0, 0], [W1.times[0] - 0.5, 0], [W1.times[0] - 0.2, 1], [B.reset, 1], [B.end, 0]])}
    <!-- the empty bar the dots pour into; the two shares below are revealed from the bottom by the fill -->
    <rect x="${bar.x}" y="${bar.y}" width="${bar.w}" height="${bar.h}" rx="8" class="vac-bar-track"/>
    <g clip-path="url(#vac-bar-fill)">
    <rect x="${bar.x}" y="${bar.y}" width="${bar.w}" height="${bar.h}" rx="8" fill="#D9640E"/>
    <rect x="${bar.x}" width="${bar.w}" rx="8" fill="#31659C" y="${encY(e0)}" height="${encH(e0)}">
      ${[["y", encY], ["height", encH]].map(([a, f]) => tl(a, [...encStep.map(([t, v]) => [t, f(v)]),
          [B.d5, f(LD[1].e1)], [B.d5 + 0.6, f(LD[5].e1)], [B.d10, f(LD[5].e1)], [B.d10 + 0.6, f(LD[10].e1)],
          [B.reset, f(LD[10].e1)], [B.end, f(e0)]])).join("")}</rect></g>
    <!-- the encoder share with all streams, kept as a tick once IASI is withheld -->
    <line x1="${bar.x - 4}" x2="${bar.x + bar.w + 4}" class="vac-tick" opacity="0" y1="${encY(e0)}" y2="${encY(e0)}">
      ${["y1", "y2"].map((a) => tl(a, [[0, encY(e0)], [B.d5, encY(e0)], [B.d5 + 0.6, encY(LD[5].e0)], [B.d10, encY(LD[5].e0)],
          [B.d10 + 0.6, encY(LD[10].e0)], [B.end, encY(LD[10].e0)]])).join("")}
      ${tl("opacity", [[0, 0], [B.denyHit + 0.4, 0], [B.denyHit + 0.7, 1], [B.reset, 1], [B.end, 0]])}</line>
    <text x="${bar.x + bar.w + 12}" y="${bar.y + 18}" class="vac-lab" fill="#D9640E">${h("bar-dropout")}</text>
    <text x="${bar.x + bar.w + 12}" y="${bar.y + 37}" class="vac-small">${h("bar-dropout-sub")}</text>
    <text x="${bar.x + bar.w + 12}" y="${bar.y + bar.h - 21}" class="vac-lab" fill="#31659C">${h("bar-encoder")}</text>
    <text x="${bar.x + bar.w + 12}" y="${bar.y + bar.h - 2}" class="vac-small">${h("bar-encoder-sub")}</text>
    ${DAYS.map((d, k) => {
      // each day's label and IASI change shows from its step until the next one
      const on = [0, B.d5, B.d10][k], off = [B.d5, B.d10, B.reset][k];
      const vis = (a) => tl("opacity", k === 0 ? [[0, 1], [off - 0.15, 1], [off + 0.15, 0], [B.end, 0], [B.end + 0.01, 1]]
                                             : k === 2 ? [[0, 0], [on - 0.15, 0], [on + 0.15, 1], [B.reset, 1], [B.end, 0]]
                                                       : [[0, 0], [on - 0.15, 0], [on + 0.15, 1], [off - 0.15, 1], [off + 0.15, 0]]);
      const dvis = tl("opacity", k === 0 ? [[0, 0], [B.denyHit + 0.1, 0], [B.denyHit + 0.5, 1], [off - 0.15, 1], [off + 0.15, 0]]
                                         : k === 2 ? [[0, 0], [on - 0.15, 0], [on + 0.15, 1], [B.reset, 1], [B.end, 0]]
                                                   : [[0, 0], [on - 0.15, 0], [on + 0.15, 1], [off - 0.15, 1], [off + 0.15, 0]]);
      return `<text x="${bar.x + bar.w / 2}" y="${bar.y + bar.h + 22}" text-anchor="middle" class="vac-small vac-day"
          opacity="${k === 0 ? 1 : 0}">${vis()}${h("bar-day", { n: d })}</text>
        <text x="${bar.x + bar.w + 12}" y="${bar.y + bar.h - 52}" class="vac-deny" opacity="0">${dvis}${h("bar-increase", { pct: pct(LD[d].d) })}</text>`;
    }).join("")}
    <g opacity="0">${tl("opacity", [[B.denyHit + 0.1, 0], [B.denyHit + 0.5, 1], [B.reset, 1], [B.end, 0]])}
      <text x="${bar.x + bar.w + 12}" y="${bar.y + bar.h - 72}" class="vac-small">${
        // a <br> in the label splits it into lines stacked upwards from the baseline above the "+N %"
        h("bar-withheld").split(/<br\s*\/?>/i).map((ln, i, all) =>
          `<tspan x="${bar.x + bar.w + 12}" dy="${i ? 17 : -17 * (all.length - 1)}">${ln.trim()}</tspan>`).join("")}</text></g>
  </g>
  ${denyRing}
  ${hoverZones({ LD })}
</svg>`;
  }

  /** The story told per component: transparent hit areas over each part of the banner, each carrying
   *  the text that the hover tooltip shows. Drawn last, so they sit on top; wireZones sizes each one to
   *  the drawn elements tagged with its key (data-z), since the legend's layout depends on the font.
   *  The wording lives in index.html (<dl class="va-zone-text">: a <dt data-zone> title and a <dd> text per
   *  zone); <span data-val="name"> in a text is filled from VALS, computed here from the figure data. */
  const ZONE_COLORS = { obs: "#e0a93b", enc: "#31659C", proc: "#D9640E", bar: "#31659C" };
  /** Drawn parts (their data-z tags) covered by each hover zone: the encoder's zone includes its seven
   *  analyses, the processor's its rollouts. */
  const ZONE_PARTS = { obs: ["obs"], enc: ["enc", "tiles"], proc: ["proc", "fan"], bar: ["bar"] };
  function hoverZones({ LD }) {
    const pc = (v) => `${Math.round(100 * v)}\u00a0%`;
    const L1 = LD[1], L5 = LD[5], L10 = LD[10];
    const VALS = {
      enc1: pc(L1.e0), drop1: pc(1 - L1.e0), enc5: pc(L5.e0), enc10: pc(L10.e0),
      deny1: `${Math.round(L1.d)}\u00a0%`, deny5: `${Math.round(L5.d)}\u00a0%`, deny10: `${Math.round(L10.d)}\u00a0%`,
    };
    const list = document.querySelector(".va-zone-text");
    if (!list) { console.warn("visual abstract: no .va-zone-text list in the page, hover texts disabled"); return ""; }
    const zones = [];
    list.querySelectorAll("dt[data-zone]").forEach((dt) => {
      const key = dt.dataset.zone, dd = dt.nextElementSibling;
      if (!(key in ZONE_COLORS)) { console.warn(`visual abstract: unknown hover zone "${key}"`); return; }
      if (!dd || dd.tagName !== "DD") { console.warn(`visual abstract: hover zone "${key}" has no <dd> text`); return; }
      const body = dd.cloneNode(true);
      body.querySelectorAll("[data-val]").forEach((sp) => {
        const v = VALS[sp.dataset.val];
        if (v === undefined) console.warn(`visual abstract: unknown value "${sp.dataset.val}" in zone "${key}"`);
        else sp.textContent = v;
      });
      zones.push({ z: key, color: ZONE_COLORS[key], title: dt.textContent.trim(), text: body.innerHTML.trim() });
    });
    Object.keys(ZONE_COLORS).filter((k) => !zones.some((z) => z.z === k))
      .forEach((k) => console.warn(`visual abstract: no hover text for zone "${k}" in index.html`));
    const attr = (t) => t.replace(/\s+/g, " ").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    return `<g class="vac-zones">${zones.map((z) => `
      <rect class="vac-zone" data-zone="${z.z}" rx="12"
        style="--zc:${z.color}" tabindex="0" role="button" aria-label="${attr(z.title)}"
        data-title="${attr(z.title)}" data-text="${attr(z.text)}"/>`).join("")}</g>`;
  }

  /** Move the polar orbiters along their tracks, driven by the SVG clock so pausing and seeking work;
   *  `onTick(t)` is called every frame with the time in the loop. */
  function runOrbits(svgEl, onTick) {
    const G = { cx: 172, cy: 196, r: 126 };   // must match buildClean
    const N = 360;
    // ── satellite name tags around the globe ──
    const RING = G.r + 12, PAD = 4;   // tags start beyond this radius; gap to their satellite
    const tagOf = (id) => ({ el: svgEl.querySelector(`#vac-tag-${id}`), lead: svgEl.querySelector(`#vac-lead-${id}`), w: 0, h: 0 });
    const measure = (t) => { const bb = t.el.getBBox(); t.w = bb.width; t.h = bb.height; };
    /** Put tag `t` of a satellite at screen point `q` on the ray from the globe's centre; returns its box. */
    function placeTag(t, q) {
      let ux = q.x - G.cx, uy = q.y - G.cy;
      const d = Math.hypot(ux, uy) || 1;
      ux /= d; uy /= d;
      const half = Math.abs(ux) * t.w / 2 + Math.abs(uy) * t.h / 2;   // tag centre to its edge along the ray
      const dist = Math.max(d + 8, RING) + half;
      const x = G.cx + ux * dist, y = G.cy + uy * dist;
      t.el.setAttribute("x", x.toFixed(1)); t.el.setAttribute("y", y.toFixed(1));
      const long = dist - half - d > 14;   // far from its satellite: draw a leader line
      if (long) {
        t.lead.setAttribute("x1", (q.x + ux * 7).toFixed(1)); t.lead.setAttribute("y1", (q.y + uy * 7).toFixed(1));
        t.lead.setAttribute("x2", (x - ux * (half + 2)).toFixed(1)); t.lead.setAttribute("y2", (y - uy * (half + 2)).toFixed(1));
      }
      return { x0: x - t.w / 2 - PAD, x1: x + t.w / 2 + PAD, y0: y - t.h / 2 - PAD, y1: y + t.h / 2 + PAD, long };
    }
    const FAR = 1e4, ENC_X = 344, LEGEND_TOP = G.cy + G.r + 47 - 15;   // enc.x and the legend's LY in buildClean
    const BOUNDS = [{ x0: -FAR, x1: 0, y0: -FAR, y1: FAR }, { x0: ENC_X - 4, x1: FAR, y0: -FAR, y1: FAR },
                    { x0: -FAR, x1: FAR, y0: LEGEND_TOP, y1: FAR }];
    const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    const show = (t, on, long) => {
      t.el.style.opacity = on ? 1 : 0;
      t.lead.style.opacity = on && long ? 1 : 0;
    };
    const sats = SATS.map((s0) => {
      // phase so that the satellite is at the front-most point of its track at `frontAt`
      let uf = 0, best = -Infinity;
      for (let i = 0; i < N; i++) {
        const u = (2 * Math.PI * i) / N, q = project(G, orbitVec(s0.inc, s0.node, u), LEO_K);
        if (q.depth > best) { best = q.depth; uf = u; }
      }
      return { ...s0, uf, el: svgEl.querySelector(`#vac-sat-${s0.id}`), tag: tagOf(s0.id) };
    });
    const geos = [];   // the geostationary satellites carry no name tag (the GridSat legend entry covers them)
    // centre the stream legend's rows under the globe: that depends on the text
    // widths, so place them now and again once the vendored font has loaded
    function placeText() {
      sats.forEach((s0) => measure(s0.tag));
      geos.forEach((g) => { measure(g.tag); g.box = placeTag(g.tag, g.q); show(g.tag, true, g.box.long); });
      // legend rows: lay the items out left to right from their measured widths, then centre the row
      // on the globe (the row keeps its baseline y; transforms are set absolutely, so re-running is safe)
      const ITEM_GAP = 20;
      svgEl.querySelectorAll(".vac-lrow").forEach((r) => {
        let x = 0;
        [...r.children].forEach((it, k) => {
          const bb = it.querySelector("text").getBBox();
          const left = -5;   // every icon starts 5 px left of the item's origin
          if (k) x += ITEM_GAP;
          it.setAttribute("transform", `translate(${(x - left).toFixed(1)} 0)`);
          x += bb.x + bb.width - left;
        });
        const y = r.transform.baseVal.consolidate()?.matrix.f ?? 0;
        r.setAttribute("transform", `translate(${(G.cx - x / 2).toFixed(1)} ${y.toFixed(1)})`);
      });
      // the MetOp strike lives in the same item as its text, so the text's box applies as it is
      const word = svgEl.querySelector("#vac-metop-word"), strike = svgEl.querySelector("#vac-metop-strike");
      if (word && strike) {
        const bb = word.parentNode.getBBox(), yMid = bb.y + bb.height * 0.5;
        strike.setAttribute("x1", bb.x - 1); strike.setAttribute("x2", bb.x + bb.width + 1);
        strike.setAttribute("y1", yMid); strike.setAttribute("y2", yMid);
      }
    }
    placeText();
    if (document.fonts) document.fonts.ready.then(placeText);
    function frame() {
      const t = svgEl.getCurrentTime();
      const qs = sats.map((s0) => {
        const u = s0.uf + (2 * Math.PI * (t % s0.period - s0.frontAt)) / s0.period;
        const q = project(G, orbitVec(s0.inc, s0.node, u), LEO_K);
        s0.el.setAttribute("transform", `translate(${q.x.toFixed(1)} ${q.y.toFixed(1)}) scale(0.75)`);
        s0.el.style.opacity = q.hidden ? 0 : q.depth < 0 ? 0.55 : 1;
        return q;
      });
      // the geostationary tags are fixed; a polar orbiter's tag hides while its satellite is behind the
      // globe or when it would overlap a geostationary tag or, if it is further back, the other one's
      // ...and stays clear of the banner's left edge, the encoder box and the legend
      const fixed = [...geos.map((g) => g.box), ...BOUNDS];
      const boxes = sats.map((s0, i) => placeTag(s0.tag, qs[i]));
      sats.forEach((s0, i) => {
        const b = boxes[i];
        const clash = fixed.some((f) => overlap(b, f))
          || boxes.some((o, j) => j !== i && qs[j].depth >= 0 && qs[j].depth > qs[i].depth && overlap(b, o));
        show(s0.tag, qs[i].depth >= 0 && !clash, b.long);
      });
      if (onTick) onTick(t % CYCLE);
      requestAnimationFrame(frame);
    }
    frame();
  }

  /** Hover (or focus, or tap) a component of the banner to read its part of the story in a tooltip that
   *  sits just above the component, inside the abstract's box. */
  function wireZones(svgEl) {
    const wrap = svgEl.closest(".va-wrap"), zones = svgEl.querySelectorAll(".vac-zone");
    if (!wrap || !zones.length) return;
    const tip = document.createElement("div");
    tip.className = "va-ztip";
    tip.setAttribute("role", "tooltip");
    tip.id = "va-ztip";
    wrap.append(tip);
    // fit every zone to the union of its elements' boxes (none of them carries its own transform)
    const PAD = 7;
    const fit = () => zones.forEach((z) => {
      const parts = ZONE_PARTS[z.dataset.zone] || [z.dataset.zone];
      const els = [...svgEl.querySelectorAll(parts.map((k) => `[data-z="${k}"]`).join(", "))];
      if (!els.length) return;
      const bb = els.map((e) => e.getBBox()).filter((b) => b.width || b.height);
      // padded, but kept inside the banner (the GOES-E tag sits right at its left edge)
      const vb = svgEl.viewBox.baseVal;
      const x0 = Math.max(vb.x + 1, Math.min(...bb.map((b) => b.x)) - PAD), y0 = Math.max(vb.y + 1, Math.min(...bb.map((b) => b.y)) - PAD);
      const x1 = Math.min(vb.x + vb.width - 1, Math.max(...bb.map((b) => b.x + b.width)) + PAD);
      const y1 = Math.min(vb.y + vb.height - 1, Math.max(...bb.map((b) => b.y + b.height)) + PAD);
      Object.entries({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 })
        .forEach(([k, v]) => z.setAttribute(k, v.toFixed(1)));
    });
    fit();
    if (document.fonts) document.fonts.ready.then(() => requestAnimationFrame(fit));
    let active = null;
    const place = (z) => {
      const wr = wrap.getBoundingClientRect(), zr = z.getBoundingClientRect();
      const w = tip.offsetWidth, h = tip.offsetHeight, m = 8;
      // beside the component (right if there is room, else left), so the part being read stays visible
      const zl = zr.left - wr.left, zrt = zr.right - wr.left, gap = 6;
      let left = zrt + gap + w <= wr.width - m ? zrt + gap : zl - gap - w >= m ? zl - gap - w : (zl + zrt - w) / 2;
      left = Math.max(m, Math.min(wr.width - w - m, left));
      const top = Math.max(m, Math.min(wr.height - h - m, zr.top - wr.top + 0.12 * zr.height));
      tip.style.left = `${left}px`; tip.style.top = `${top}px`;
    };
    const open = (z) => {
      if (active === z) return;
      if (active) active.classList.remove("on");
      active = z;
      z.classList.add("on");
      z.setAttribute("aria-describedby", tip.id);
      tip.innerHTML = `<strong>${z.dataset.title}.</strong> ${z.dataset.text}`;
      tip.classList.add("open");
      place(z);
    };
    const close = () => {
      if (!active) return;
      active.classList.remove("on");
      active.removeAttribute("aria-describedby");
      active = null;
      tip.classList.remove("open");
    };
    zones.forEach((z) => {
      z.addEventListener("pointerenter", () => open(z));
      z.addEventListener("focus", () => open(z));
      z.addEventListener("blur", close);
      z.addEventListener("click", (ev) => { ev.stopPropagation(); active === z ? close() : open(z); });
    });
    svgEl.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse") close(); });
    document.addEventListener("click", close);
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") close(); });
    svgEl.closest(".va-scroll")?.addEventListener("scroll", () => active && place(active));
  }

  function init() {
    const host = document.getElementById("visual-abstract-host");
    if (!host) return;
    // info button: hover shows the explanation; click or tap pins it open, Escape or a click elsewhere closes it
    const info = document.querySelector(".va-info"), tip = document.getElementById("va-tip");
    if (info && tip) {
      const set = (open) => { tip.classList.toggle("open", open); info.setAttribute("aria-expanded", String(open)); };
      info.addEventListener("click", (ev) => { ev.stopPropagation(); set(!tip.classList.contains("open")); });
      document.addEventListener("click", (ev) => { if (!tip.contains(ev.target)) set(false); });
      document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") set(false); });
    }
    host.innerHTML = STYLE === "clean" ? buildClean() : build();
    const svgEl = host.querySelector("svg");
    wireZones(svgEl);
    const foot = document.querySelector(".va-foot"), ctl = document.querySelector(".va-controls");
    const scroller = host.closest(".va-scroll");
    const CH = STYLE === "clean" ? chapters() : [];
    const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
    const REST = CH.length ? CH[7].settle : 5;   // the still frame: the IASI result at day 1

    // banner wider than its box (phones): a position track under it, beside the controls, shows the visible
    // part and can be tapped or dragged; the wrap's "scrolls" class switches that layout on (css/paper.css)
    const wrapEl = host.closest(".va-wrap"), track = wrapEl && wrapEl.querySelector(".va-track");
    const thumb = track && track.querySelector(".va-thumb");
    const syncTrack = () => {
      if (!scroller || !wrapEl) return;
      const sw = scroller.scrollWidth, cw = scroller.clientWidth;
      wrapEl.classList.toggle("scrolls", sw > cw + 4);
      if (!thumb || sw <= cw + 4) return;
      thumb.style.width = `${(100 * cw) / sw}%`;
      thumb.style.left = `${(100 * scroller.scrollLeft) / sw}%`;
    };
    if (scroller) {
      scroller.addEventListener("scroll", syncTrack, { passive: true });
      window.addEventListener("resize", syncTrack);
      if ("ResizeObserver" in window) new ResizeObserver(syncTrack).observe(scroller);
      syncTrack();
    }
    if (track) {
      // put the thumb's centre under the finger; the scroll listener below then marks it as the reader's scroll
      const jump = (ev) => {
        const r = track.getBoundingClientRect(), f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
        scroller.scrollLeft = f * scroller.scrollWidth - scroller.clientWidth / 2;
      };
      track.addEventListener("pointerdown", (ev) => { track.setPointerCapture(ev.pointerId); jump(ev); });
      track.addEventListener("pointermove", (ev) => { if (track.hasPointerCapture(ev.pointerId)) jump(ev); });
    }

    // narrow screens scroll the banner to follow the story, unless the reader has just scrolled it
    let manualUntil = 0, autoUntil = 0;
    if (scroller) scroller.addEventListener("scroll", () => { if (performance.now() > autoUntil) manualUntil = performance.now() + 6000; });
    const follow = (c) => {
      if (!scroller || scroller.scrollWidth <= scroller.clientWidth + 4 || performance.now() < manualUntil) return;
      const left = Math.max(0, Math.min(scroller.scrollWidth - scroller.clientWidth, c.focus * scroller.scrollWidth - scroller.clientWidth / 2));
      if (Math.abs(left - scroller.scrollLeft) < 8) return;
      autoUntil = performance.now() + 1200;
      scroller.scrollTo({ left, behavior: still && still.matches ? "auto" : "smooth" });
    };

    // narrow screens follow the story step by step
    let cur = -1;
    const show = (t) => {
      let k = 0;
      CH.forEach((c, i) => { if (t >= c.at) k = i; });
      if (k === cur) return;
      cur = k;
      follow(CH[k]);
    };
    if (STYLE === "clean") runOrbits(svgEl, CH.length ? show : null);

    // readers who ask for less motion get one representative frame and can still play it with the
    // controls; a pause by the reader holds until they press play again
    let userPaused = !!(still && still.matches), onScreen = true;
    const sync = () => {
      const run = !userPaused && onScreen;
      run ? svgEl.unpauseAnimations() : svgEl.pauseAnimations();
      if (!ctl) return;
      ctl.classList.toggle("paused", userPaused);
      const play = ctl.querySelector('[data-act="play"]');
      play.setAttribute("aria-label", t(userPaused ? "play-aria" : "pause-aria"));
      play.dataset.tip = t(userPaused ? "play-tip" : "pause-tip");
    };
    if (userPaused) svgEl.setCurrentTime(REST);
    sync();
    if (still && still.addEventListener) still.addEventListener("change", () => {
      userPaused = still.matches; if (userPaused) svgEl.setCurrentTime(REST); sync();
    });
    // pause while off screen
    new IntersectionObserver(([en]) => { onScreen = en.isIntersecting; sync(); }).observe(svgEl);

    if (foot && CH.length) {
      foot.hidden = false;
      const goTo = (k) => { userPaused = true; manualUntil = 0; svgEl.setCurrentTime(CH[k].settle); sync(); };
      if (ctl) ctl.addEventListener("click", (ev) => {
        const act = ev.target.closest("[data-act]")?.dataset.act;
        if (!act) return;
        if (act === "play") { userPaused = !userPaused; manualUntil = 0; sync(); return; }
        // the steps land on settled frames of the story and pause there
        const now = svgEl.getCurrentTime() % CYCLE;
        const settles = CH.map((c) => c.settle);
        const to = act === "next" ? settles.findIndex((c) => c > now + 0.05)
                                  : settles.map((c, i) => [c, i]).reverse().find(([c]) => c < now - 0.3)?.[1] ?? -1;
        goTo(to >= 0 ? to : act === "next" ? 0 : CH.length - 1);
      });
    }
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", init) : init();
})();
