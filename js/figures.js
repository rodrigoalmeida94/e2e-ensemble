/* Interactive figures of the paper page.
 *
 * Data: window.FIGDATA (curves, data/figdata.js) and window.MAPS (quantised fields
 * + coastlines, split into parts under data/maps/ that are fetched only when a map
 * needs them: base, stations, grid/<var>-<lead>). Both are written by build/export_data.py.
 */
(function () {
  "use strict";

  const D = () => window.FIGDATA;
  // all reader-facing text comes from index.html (js/text.js): h = HTML, p = Plotly string, t = plain text
  const [hPage, pPage, tPage] = UIText.scope("page");
  const SANS = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif';
  const CFG = { displaylogo: false, responsive: true,
                modeBarButtonsToRemove: ["select2d", "lasso2d", "autoScale2d", "toggleSpikelines"],
                toImageButtonOptions: { format: "svg", scale: 1 } };
  const MARKERS = { o: "circle", s: "square", D: "diamond", "^": "triangle-up",
                    v: "triangle-down", P: "cross", X: "x" };
  const LEAD_TITLE = () => pPage("lead-time-axis");
  // Plot colours follow the page theme (<html data-theme>, set by js/theme.js). T is reassigned on a
  // theme switch and every figure already built is redrawn (see redrawForTheme).
  const THEMES = {
    dark: { ink: "#e3e6e8", muted: "#9aa4ab", bg: "#15181b", plot: "#15181b", grid: "#2a2f34", axis: "#5d666d",
            ref: "#d7dadd", legend: "rgba(21,24,27,0.88)", legendLine: "#3a4148", map: "#1d2125",
            coast: "rgba(235,235,235,0.65)" },
    light: { ink: "#222", muted: "#666", bg: "#fff", plot: "#fff", grid: "#eee", axis: "#999",
             ref: "#000", legend: "rgba(255,255,255,0.85)", legendLine: "#ddd", map: "#fafafa",
             coast: "rgba(40,40,40,0.75)" },
  };
  const currentTheme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  let T = THEMES[currentTheme()];

  // ── small helpers ───────────────────────────────────────────────────────────
  const el = (tag, attrs = {}, html = "") => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (html) e.innerHTML = html;
    return e;
  };
  const rgba = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const varColor = (v) => D().meta.style[v].color;
  const varSymbol = (v) => MARKERS[D().meta.style[v].marker] || "circle";
  const disp = (v) => D().meta.display[v];
  const fmt = (x, d = 2) => (x == null ? "–" : Number(x).toFixed(d));

  // Every curve panel has the same fixed size; legends live inside the axes and
  // margins never auto-expand, so switching a control cannot resize a plot.
  const PLOT_H = 340;
  const LEGEND_IN = (pos = "tl") => Object.assign({
    bgcolor: T.legend, bordercolor: T.legendLine, borderwidth: 1, font: { size: 10 },
    tracegroupgap: 2, itemwidth: 30,
  }, { tl: { x: 0.02, y: 0.98, xanchor: "left", yanchor: "top" },
       tr: { x: 0.98, y: 0.98, xanchor: "right", yanchor: "top" },
       br: { x: 0.98, y: 0.02, xanchor: "right", yanchor: "bottom" },
       mr: { x: 0.98, y: 0.5, xanchor: "right", yanchor: "middle" } }[pos]);
  function baseLayout(extra = {}) {
    return Object.assign({
      font: { family: SANS, size: 11.5, color: T.ink },
      height: PLOT_H,
      margin: { l: 52, r: 10, t: 34, b: 42, autoexpand: false },
      paper_bgcolor: T.bg, plot_bgcolor: T.plot,
      hovermode: "x unified",
      hoverlabel: { font: { family: SANS, size: 11, color: T.ink }, bgcolor: T.bg, bordercolor: T.legendLine },
      showlegend: false,
      xaxis: { title: { text: LEAD_TITLE(), standoff: 6 }, dtick: 2, zeroline: false,
               gridcolor: T.grid, linecolor: T.axis, ticks: "outside", ticklen: 3 },
      yaxis: { gridcolor: T.grid, linecolor: T.axis, zeroline: false, ticks: "outside", ticklen: 3 },
    }, extra);
  }
  const title = (t, letter = "") => ({ text: (letter ? `<b>${letter}</b>  ` : "") + t, x: 0, xref: "paper", xanchor: "left", font: { size: 13, family: SANS } });
  const refLine = (y, dash = "dash", color = T.ref) => ({
    type: "line", xref: "paper", x0: 0, x1: 1, y0: y, y1: y,
    line: { color, width: 1.1, dash } });

  /** Confidence band as two traces (lower, then upper filled to it). */
  function band(x, lo, hi, color, name, alpha = 0.16) {
    return [
      { x, y: lo, mode: "lines", line: { width: 0 }, hoverinfo: "skip", showlegend: false,
        legendgroup: name },
      { x, y: hi, mode: "lines", line: { width: 0 }, fill: "tonexty",
        fillcolor: rgba(color, alpha), hoverinfo: "skip", showlegend: false, legendgroup: name },
    ];
  }
  /** Line with markers, hollow where `sig` is false. */
  function sigLine(x, y, sig, color, symbol, name, extra = {}) {
    const sym = sig ? sig.map((s) => (s ? symbol : symbol + "-open")) : symbol;
    return Object.assign({
      x, y, name, mode: "lines+markers", legendgroup: name,
      line: { color, width: 1.8 },
      marker: { color, symbol: sym, size: 6.5, line: { color, width: 1.2 } },
      hovertemplate: `${name}: %{y:.2f}<extra></extra>`,
    }, extra);
  }

  // ── shareable view: a control given a `key` registers on its element (data-state + _ctl), and the
  // figure's address then carries every such control that differs from its default, e.g.
  // #fig-decomposition-c?var=z500&lead=5 (see writeState / applyState further down)
  let applyingState = false;
  function registerCtl(node, key, get, set) {
    if (!key) return;
    node.dataset.state = key;
    node._ctl = { get, set, def: get() };
  }
  function stateChanged(node) {
    if (applyingState) return;
    const fig = node.closest("figure[data-fig]");
    if (fig) writeState(fig);
  }

  function chips(container, items, onChange, { multi = true, initial, key } = {}) {
    const state = new Set(initial || items.map((i) => i.key));
    const wrap = el("span", { class: "chips" });
    const paint = () => [...wrap.children].forEach((c, i) => c.classList.toggle("on", state.has(items[i].key)));
    items.forEach((it) => {
      const b = el("button", { class: "chip" + (state.has(it.key) ? " on" : ""), type: "button" }, it.label);
      b.style.setProperty("--c", it.color || "#3b4650");
      b.addEventListener("click", () => {
        if (multi) {
          if (state.has(it.key) && state.size > 1) state.delete(it.key); else state.add(it.key);
        } else { state.clear(); state.add(it.key); }
        paint();
        onChange(state);
        stateChanged(wrap);
      });
      wrap.appendChild(b);
    });
    container.appendChild(wrap);
    registerCtl(wrap, key, () => items.filter((i) => state.has(i.key)).map((i) => i.key).join(","), (v) => {
      const want = v.split(",").filter((k) => items.some((i) => i.key === k));
      if (!want.length) return;
      state.clear();
      want.forEach((k) => state.add(k));
      paint();
      onChange(state);
    });
    return state;
  }
  function segmented(container, items, onChange, initial, key) {
    let cur = initial ?? items[0].key;
    const wrap = el("span", { class: "seg" });
    const pick = (k) => {
      cur = k;
      [...wrap.children].forEach((c, i) => c.classList.toggle("on", items[i].key === cur));
      onChange(cur);
    };
    items.forEach((it) => {
      const b = el("button", { type: "button", class: it.key === cur ? "on" : "" }, it.label);
      b.addEventListener("click", () => { pick(it.key); stateChanged(wrap); });
      wrap.appendChild(b);
    });
    container.appendChild(wrap);
    registerCtl(wrap, key, () => cur, (v) => { if (v !== cur && items.some((i) => i.key === v)) pick(v); });
    return () => cur;
  }
  function dropdown(container, items, onChange, initial, key) {
    const sel = el("select");
    items.forEach((it) => sel.appendChild(el("option", { value: it.key }, it.label)));
    sel.value = initial ?? items[0].key;
    sel.addEventListener("change", () => { onChange(sel.value); stateChanged(sel); });
    container.appendChild(sel);
    registerCtl(sel, key, () => sel.value, (v) => {
      if (v !== sel.value && items.some((i) => i.key === v)) { sel.value = v; onChange(v); }
    });
    return sel;
  }
  /** `toUrl` / `fromUrl` map the slider position to what the address shows (lead in days, noise 0.6). */
  function slider(container, label, min, max, value, onInput, fmtv = (v) => v,
                  { key, toUrl = (v) => v, fromUrl = Number } = {}) {
    const lab = el("label", {}, `${label} `);
    const inp = el("input", { type: "range", min, max, step: 1, value });
    const out = el("span", { class: "val" }, fmtv(value));
    const fill = () => inp.style.setProperty("--p", (inp.value - min) / (max - min || 1));   // filled track
    const show = () => { fill(); out.textContent = fmtv(+inp.value); };
    fill();
    inp.addEventListener("input", () => { show(); onInput(+inp.value); stateChanged(inp); });
    lab.append(inp, out);
    container.appendChild(lab);
    registerCtl(inp, key, () => String(toUrl(+inp.value)), (v) => {
      const x = fromUrl(v);
      if (!Number.isFinite(x) || x < min || x > max || x === +inp.value) return;
      inp.value = x;
      show();
      onInput(x);
    });
    return inp;
  }
  function group(container, label) {
    const g = el("span", {});
    if (label) g.appendChild(el("span", { class: "group-label" }, label));
    container.appendChild(g);
    return g;
  }
  function panelGrid(host, n, cols, cls = "") {
    const grid = el("div", { class: `panels cols-${cols}` });
    const panels = [];
    for (let i = 0; i < n; i++) {
      const p = el("div", { class: "panel " + cls });
      const plot = el("div", { class: "plot" });
      p.appendChild(plot);
      grid.appendChild(p);
      panels.push(plot);
    }
    host.appendChild(grid);
    return panels;
  }
  /** Pin the div to the layout height first so a re-render never collapses it. */
  const react = (div, traces, layout) => {
    layout.margin = Object.assign({}, layout.margin, { autoexpand: false });
    if (layout.height) div.style.height = `${layout.height}px`;
    return Plotly.react(div, traces, layout, CFG);
  };
  /** One-line takeaway in the slot above a subplot that has no controls of its own. */
  function panelNote(plot) {
    const c = el("div", { class: "panel-ctrl note" });
    plot.parentNode.insertBefore(c, plot);
    return c;
  }
  /** Control bar above one subplot; `empty` keeps sibling plots vertically aligned. */
  function panelCtrl(plot, empty = false) {
    const c = el("div", { class: "controls panel-ctrl" + (empty ? " empty" : "") });
    plot.parentNode.insertBefore(c, plot);
    return c;
  }

  // ── quantised maps ──────────────────────────────────────────────────────────
  function decode(q) {
    if (!q || !q.b64) return null;
    const bin = atob(q.b64);
    const out = new Float32Array(bin.length);
    const s = (q.v1 - q.v0) / 254;
    for (let i = 0; i < bin.length; i++) {
      const c = bin.charCodeAt(i);
      out[i] = c === 255 ? NaN : q.v0 + c * s;
    }
    return out;
  }
  function to2d(flat, shape) {
    const [ny, nx] = shape, z = [];
    for (let j = 0; j < ny; j++) {
      const row = new Array(nx);
      for (let i = 0; i < nx; i++) { const v = flat[j * nx + i]; row[i] = Number.isNaN(v) ? null : v; }
      z.push(row);
    }
    return z;
  }
  function robust(flat, lo = 0.02, hi = 0.98) {
    const v = Array.from(flat).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
    if (!v.length) return [0, 1];
    return [v[Math.floor(lo * (v.length - 1))], v[Math.floor(hi * (v.length - 1))]];
  }
  /** Load one map part (data/maps/<name>.js, which sets window.MAPS[name]); each is fetched once.
   *  Script tags rather than fetch() so the page also works opened from disk (file://). */
  const partPromises = {};
  function loadPart(name) {
    const M = (window.MAPS = window.MAPS || {});
    if (M[name]) return Promise.resolve(M[name]);
    if (!partPromises[name]) {
      partPromises[name] = new Promise((res, rej) => {
        const v = D().meta.maps_version;
        const s = el("script", { src: `data/maps/${name}.js${v ? `?v=${v}` : ""}` });
        s.onload = () => (M[name] ? res(M[name]) : rej(new Error(`map part ${name} is empty`)));
        s.onerror = () => { delete partPromises[name]; rej(new Error(`map part ${name} did not load`)); };
        document.head.appendChild(s);
      });
    }
    return partPromises[name];
  }
  /** Fetch parts one after another in the background (the other leads of the map on screen); a new
   *  call replaces the queue, so switching variable stops fetching the old one's leads. */
  let prefetchGen = 0;
  function prefetchParts(names) {
    const gen = ++prefetchGen, todo = names.filter((n) => !(window.MAPS || {})[n]);
    const next = () => { const n = gen === prefetchGen && todo.shift(); if (n) loadPart(n).then(next, next); };
    (window.requestIdleCallback || ((f) => setTimeout(f, 200)))(next);
  }
  const coastTrace = () => ({
    x: window.MAPS.base.coast.x, y: window.MAPS.base.coast.y, mode: "lines", type: "scattergl",
    line: { color: T.coast, width: 0.7 }, hoverinfo: "skip", showlegend: false });
  function mapLayout(t) {
    return {
      font: { family: SANS, size: 11, color: T.ink },
      margin: { l: 6, r: 6, t: 30, b: 6 }, title: title(t), showlegend: false,
      paper_bgcolor: T.bg, plot_bgcolor: T.map, hovermode: "closest",
      xaxis: { range: [-180, 180], visible: false, constrain: "domain", fixedrange: false },
      yaxis: { range: [-90, 90], visible: false, scaleanchor: "x", scaleratio: 1, constrain: "domain" },
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Figure 2: skill and calibration
  // ═══════════════════════════════════════════════════════════════════════════
  function figSkill(host) {
    const S = D().skill, V = D().meta.vars;
    const [h, p] = UIText.scope("skill");
    const ctrl = el("div", { class: "controls" });
    host.appendChild(ctrl);
    const [pa, pb, pc, pd] = panelGrid(host, 4, 2);
    let vars = new Set(V), tail = "above", ssrMode = "mean";

    const g1 = group(ctrl, h("group-variables"));
    chips(g1, V.map((v) => ({ key: v, label: disp(v), color: varColor(v) })), (s) => { vars = s; draw(); },
          { key: "vars" });
    const noteA = panelNote(pa);
    const g2 = group(panelCtrl(pb), h("group-events"));
    segmented(g2, [{ key: "above", label: h("events-above") }, { key: "below", label: h("events-below") }],
              (k) => { tail = k; draw(); }, "above", "events");
    const noteC = panelNote(pc);
    const g3 = group(panelCtrl(pd), h("group-show"));
    segmented(g3, [{ key: "mean", label: h("show-mean") }, { key: "vars", label: h("show-vars") }],
              (k) => { ssrMode = k; draw(); }, "mean", "show");

    const meanOf = (getter, sel) => {
      const arrs = [...sel].map(getter);
      return arrs[0].map((_, i) => {
        const xs = arrs.map((a) => a[i]).filter((x) => x != null);
        return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
      });
    };

    function draw() {
      const L = S.leads, Lf = S.leads_f, sel = V.filter((v) => vars.has(v));
      // takeaways for the panels without controls, for the selected variables
      const sigs = sel.flatMap((v) => S.rmse[v].sig || []), better = sel.flatMap((v) =>
        S.rmse[v].y.map((y, i) => y < 0 && (S.rmse[v].sig ? S.rmse[v].sig[i] : true)));
      noteA.innerHTML = `<span>${h("note-a", { better: better.filter(Boolean).length, total: sigs.length || better.length })}</span>`;
      const gap = meanOf((v) => S.crps_ifs[v].y, sel), i1 = Lf.indexOf(1), i10 = Lf.indexOf(10);
      noteC.innerHTML = `<span>${h("note-c", { day1: Math.round(gap[i1]), day10: Math.round(gap[i10]) })}</span>`;
      // (a) RMSE change
      let tr = [];
      sel.forEach((v) => {
        const d = S.rmse[v], a = S.rmse_abs[v], u = D().meta.units[v];
        tr.push(...band(L, d.lo, d.hi, varColor(v), v));
        tr.push(sigLine(L, d.y, d.sig, varColor(v), varSymbol(v), disp(v), {
          customdata: L.map((_, i) => [a.ens[i], a.det[i]]),
          hovertemplate: p("hover-rmse", { var: disp(v), unit: u }) }));
      });
      tr.push({ x: L, y: meanOf((v) => S.rmse[v].y, sel), name: p("mean"), mode: "lines",
                line: { color: T.ref, width: 3 }, hovertemplate: p("hover-mean-pct") });
      react(pa, tr, baseLayout({ title: title(p("title-a"), "a"),
        yaxis: { ...baseLayout().yaxis, title: { text: p("y-a"), standoff: 4 }, ticksuffix: "" },
        shapes: [refLine(0)],
        annotations: [{ xref: "paper", x: 1, y: 0, yanchor: "top", xanchor: "right", text: p("ref-aardvark"),
                        showarrow: false, font: { size: 10, color: T.muted } },
                      { xref: "paper", yref: "paper", x: 0.02, y: 0.02, text: p("lower-better"), showarrow: false,
                        xanchor: "left", font: { size: 10, color: T.muted } }] }));

      // (b) REV difference
      tr = [];
      sel.forEach((v) => {
        const d = S.value[tail][v];
        tr.push(...band(L, d.lo, d.hi, varColor(v), v, 0.13));
        tr.push(sigLine(L, d.y, d.sig, varColor(v), varSymbol(v), disp(v),
                        { hovertemplate: p("hover-value", { var: disp(v) }) }));
      });
      tr.push({ x: L, y: meanOf((v) => S.value[tail][v].y, sel), name: p("mean"), mode: "lines",
                line: { color: T.ref, width: 3 }, hovertemplate: p("hover-mean") });
      react(pb, tr, baseLayout({ title: title(p(tail === "above" ? "title-b-above" : "title-b-below"), "b"),
        yaxis: { ...baseLayout().yaxis, title: { text: p("y-b"), standoff: 4 }, rangemode: "tozero" },
        shapes: [refLine(0)],
        annotations: [{ xref: "paper", yref: "paper", x: 0.02, y: 0.98, text: p("higher-better"), showarrow: false,
                        xanchor: "left", yanchor: "top", font: { size: 10, color: T.muted } }] }));

      // (c) CRPS vs IFS ENS
      tr = [];
      sel.forEach((v) => {
        const d = S.crps_ifs[v];
        tr.push(...band(Lf, d.lo, d.hi, varColor(v), v, 0.13));
        tr.push(sigLine(Lf, d.y, null, varColor(v), varSymbol(v), disp(v), {
          customdata: Lf.map((_, i) => [d.crps[i], d.ifs[i]]),
          hovertemplate: p("hover-crps", { var: disp(v) }) }));
      });
      tr.push({ x: Lf, y: meanOf((v) => S.crps_ifs[v].y, sel), name: p("mean"), mode: "lines",
                line: { color: T.ref, width: 3 }, hovertemplate: p("hover-mean-pct") });
      react(pc, tr, baseLayout({ title: title(p("title-c"), "c"),
        xaxis: { ...baseLayout().xaxis, range: [-0.4, 10.4] },
        yaxis: { ...baseLayout().yaxis, title: { text: p("y-c"), standoff: 4 } },
        shapes: [refLine(0)],
        annotations: [{ xref: "paper", x: 1, y: 0, yanchor: "bottom", xanchor: "right", text: p("ref-ifs"),
                        showarrow: false, font: { size: 10, color: T.muted } }] }));

      // (d) spread-skill ratio
      const C = D().meta.colors;
      tr = [];
      if (ssrMode === "mean") {
        const m = sel.length === V.length;
        const e2e = m ? S.ssr.mean.spread : meanOf((v) => S.ssr.per_var[v].spread, sel);
        const ifs = m ? S.ssr.ifs.mean : meanOf((v) => S.ssr.ifs[v], sel);
        const ifsA = m ? S.ssr.ifs_an.mean : meanOf((v) => S.ssr.ifs_an[v], sel);
        tr.push(sigLine(L, e2e, null, C.tot, "circle", p("e2e"), { line: { color: C.tot, width: 2.6 } }));
        tr.push({ x: L, y: ifs, name: p("ifs"), mode: "lines+markers", line: { color: T.ref, dash: "dot", width: 2 },
                  marker: { symbol: "diamond", size: 6, color: T.ref }, hovertemplate: p("hover-ifs") });
        tr.push({ x: L, y: ifsA, name: p("ifs-analysis"), mode: "lines",
                  line: { color: T.ref, dash: "dashdot", width: 1.6 }, hovertemplate: p("hover-ifs-analysis") });
      } else {
        sel.forEach((v) => tr.push(sigLine(L, S.ssr.per_var[v].spread, null, varColor(v), varSymbol(v), disp(v),
                                           { hovertemplate: p("hover-value", { var: disp(v) }) })));
      }
      react(pd, tr, baseLayout({ title: title(p("title-d"), "d"),
        // narrow plots: the note goes on a second line, or the rotated title runs past the plot height
        yaxis: { ...baseLayout().yaxis,
                 title: { text: `${p("y-d")}${pd.clientWidth < 480 ? "<br>" : " "}${p("y-d-note")}`, standoff: 4 },
                 range: [0.4, 1.7] },
        ...(pd.clientWidth < 480 ? { margin: { ...baseLayout().margin, l: 66 } } : {}),
        showlegend: ssrMode !== "vars",
        // free corner: below the calibrated line on the right
        legend: LEGEND_IN("br"),
        shapes: [refLine(1)] }));
    }
    draw();
    const leg = el("p", { class: "legend-note" }, h("help"));
    host.appendChild(leg);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Figure 3: stations
  // ═══════════════════════════════════════════════════════════════════════════
  function figStations(host) {
    const S = D().stations, C = D().meta.colors;
    const [h, p] = UIText.scope("stations");
    const ctrl = el("div", { class: "controls" });
    host.appendChild(ctrl);
    const top = panelGrid(host, 3, 3);
    const mapHost = el("div", { class: "panels cols-2" });
    host.appendChild(mapHost);
    let v = "tas";
    const g1 = group(ctrl, h("group-variable"));
    segmented(g1, [{ key: "tas", label: disp("tas") }, { key: "ws", label: disp("ws") }], (k) => { v = k; drawCurves(); },
              "tas", "var");

    const unit = (k) => D().meta.units[k];
    function drawCurves() {
      const d = S[v];
      let tr = [...band(d.leads, d.rmse_lo, d.rmse_hi, C.tot, "ens", 0.18),
        { x: d.leads_det, y: d.rmse_det, name: p("aardvark"), mode: "lines+markers",
          line: { color: C.det, width: 1.8 }, marker: { symbol: "square", size: 6, color: C.det },
          hovertemplate: p("hover-aardvark") },
        sigLine(d.leads, d.rmse, d.rmse_sig, C.tot, "circle", p("e2e"),
                { line: { color: C.tot, width: 2.4 } })];
      react(top[0], tr, baseLayout({ title: title(p("title-a", { var: disp(v) }), "a"), showlegend: true,
        legend: LEGEND_IN("tl"),
        yaxis: { ...baseLayout().yaxis, title: { text: p("y-a", { unit: unit(v) }), standoff: 4 } } }));
      tr = [["spread", p("total"), C.tot, "circle"], ["drop", p("dropout"), C.drop, "triangle-up"],
            ["enc", p("encoder"), C.enc, "square"]].map(([k, n, c, s]) =>
        sigLine(d.leads, d[k], null, c, s, n, { line: { color: c, width: 1.8, dash: "dash" } }));
      react(top[1], tr, baseLayout({ title: title(p("title-b", { var: disp(v) }), "b"), showlegend: true,
        legend: LEGEND_IN("mr"),
        yaxis: { ...baseLayout().yaxis, title: { text: p("y-b", { unit: unit(v) }), standoff: 4 }, rangemode: "tozero" } }));
      const ssrTr = [sigLine(d.leads, d.ssr, null, varColor(v), varSymbol(v), disp(v),
        { hovertemplate: p("hover-ssr", { var: disp(v) }), line: { color: varColor(v), width: 2.2 } })];
      react(top[2], ssrTr, baseLayout({ title: title(p("title-c", { var: disp(v) }), "c"),
        yaxis: { ...baseLayout().yaxis, title: { text: p("y-c"), standoff: 4 }, range: [0, 1.15] },
        shapes: [refLine(1)],
        annotations: [{ xref: "paper", x: 1, y: 1, yanchor: "bottom", xanchor: "right", text: p("calibrated"),
                        showarrow: false, font: { size: 10, color: T.muted } }] }));
    }
    drawCurves();

    // (d) station map, loaded with the map bundle
    const mp = el("div", { class: "panel map" });
    const mctrl = el("div", { class: "controls panel-ctrl" });
    const mplot = el("div", { class: "plot" });
    mp.append(mctrl, mplot);
    mp.style.gridColumn = "1 / -1";
    mapHost.appendChild(mp);
    mplot.appendChild(el("div", { class: "fig-loading" }, hPage("loading-station-map")));
    Promise.all([loadPart("base"), loadPart("stations")]).then(([, SM]) => {
      let metric = "ssr", li = SM.leads.indexOf(5);
      const metrics = [
        { key: "ssr", label: p("metric-ssr"), cs: "RdBu", fixed: [0, 2], unit: "" },
        { key: "rmse", label: p("metric-rmse"), cs: "Viridis", unit: "K" },
        { key: "crps", label: p("metric-crps"), cs: "Viridis", unit: "K" },
        { key: "spread", label: p("metric-spread"), cs: "Viridis", unit: "K" },
        { key: "bias", label: p("metric-bias"), cs: "RdBu", sym: true, unit: "K" },
      ];
      segmented(group(mctrl, h("group-metric")), metrics.map((m) => ({ key: m.key, label: m.label })),
                (k) => { metric = k; draw(); }, "ssr", "metric");
      slider(group(mctrl, ""), h("slider-lead"), 0, SM.leads.length - 1, li, (i) => { li = i; draw(); },
             (i) => SM.leads[i], { key: "lead", toUrl: (i) => SM.leads[i], fromUrl: (d) => SM.leads.indexOf(+d) });
      mplot.innerHTML = "";
      function draw() {
        const m = metrics.find((x) => x.key === metric);
        const vals = Array.from(decode(SM.fields[metric][li]), (x) => (Number.isNaN(x) ? null : x));
        let [lo, hi] = m.fixed || robust(Float32Array.from(vals.filter((x) => x != null)));
        if (m.sym) { const a = Math.max(Math.abs(lo), Math.abs(hi)); lo = -a; hi = a; }
        const tr = [coastTrace(), {
          type: "scattergl", mode: "markers", x: SM.lon, y: SM.lat,
          marker: { size: 4, color: vals, colorscale: m.cs, reversescale: !!m.rev, cmin: lo, cmax: hi,
                    colorbar: { thickness: 10, len: 0.82, x: 1, xanchor: "left", xpad: 8, outlinewidth: 0,
                                tickfont: { size: 10 }, title: { text: m.unit || p("unit-ssr"), side: "top",
                                font: { size: 11 } } } },
          hovertemplate: p("hover-map", { metric: m.label, unit: m.unit }) }];
        const lay = mapLayout(`<b>d</b>  ${p("title-d", { metric: m.label, lead: SM.leads[li] })}`);
        lay.yaxis.range = [-60, 85];
        lay.margin.r = 70;
        // height that fits the 360 x 145 degree map exactly, so no empty band above or below it
        const w = (mplot.clientWidth || 800) - lay.margin.l - lay.margin.r;
        lay.height = Math.round(w * 145 / 360) + lay.margin.t + lay.margin.b;
        react(mplot, tr, lay);
      }
      draw();
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Figure 4: decomposition
  // ═══════════════════════════════════════════════════════════════════════════
  const streamName = (s) => UIText.plotly("decomposition", `stream-${s}`);

  function figDecomposition(host) {
    const X = D().decomposition, C = D().meta.colors, V = D().meta.vars;
    const [h, p] = UIText.scope("decomposition");
    const [pa, pb] = panelGrid(host, 2, 2);
    let bvar = "mean", bmode = "stack", stream = "iasi";

    const g1 = group(panelCtrl(pa), h("group-variable"));
    dropdown(g1, [{ key: "mean", label: h("variable-mean") }, ...V.map((v) => ({ key: v, label: disp(v) }))],
             (k) => { bvar = k; drawBudget(); }, "mean", "budget");
    segmented(g1, [{ key: "stack", label: h("mode-stacked") }, { key: "share", label: h("mode-shares") }],
              (k) => { bmode = k; drawBudget(); }, "stack", "mode");
    const g2 = group(panelCtrl(pb), h("group-stream"));
    dropdown(g2, Object.keys(X.denial).map((s) => ({ key: s, label: streamName(s) })),
             (k) => { stream = k; drawDenial(); }, stream, "stream");

    function drawBudget() {
      const b = X.budget[bvar], L = X.leads;
      const tot = b.enc.map((e, i) => e + b.drop[i]);
      let tr, lay;
      if (bmode === "stack") {
        tr = [
          { x: L, y: b.enc, name: p("u-enc"), mode: "lines", stackgroup: "u", line: { width: 0, color: C.enc },
            fillcolor: rgba(C.enc, 0.85), hovertemplate: p("hover-u-enc") },
          { x: L, y: b.drop, name: p("u-drop"), mode: "lines", stackgroup: "u", line: { width: 0, color: C.drop },
            fillcolor: rgba(C.drop, 0.85), hovertemplate: p("hover-u-drop") },
          { x: L, y: tot, name: p("u-tot"), mode: "lines", line: { color: C.tot, width: 2.4 },
            hovertemplate: p("hover-u-tot") },
        ];
        lay = baseLayout({ title: title(p("title-a-stacked", { var: bvar === "mean" ? p("variable-mean") : disp(bvar) }), "a"),
          yaxis: { ...baseLayout().yaxis, title: { text: p("y-a-stacked"), standoff: 4 }, range: [0, 1.03] } });
      } else {
        const enc = b.enc.map((e, i) => e / tot[i]), drop = b.drop.map((d, i) => d / tot[i]);
        tr = [sigLine(L, drop, null, C.drop, "triangle-up", p("rho-drop"), { hovertemplate: p("hover-drop-share") }),
              sigLine(L, enc, null, C.enc, "square", p("encoder-share"), { hovertemplate: p("hover-encoder-share") })];
        lay = baseLayout({ title: title(p("title-a-shares"), "a"),
          yaxis: { ...baseLayout().yaxis, title: { text: p("y-a-shares"), standoff: 4 }, range: [0, 1.03] } });
      }
      lay.showlegend = true;
      lay.legend = LEGEND_IN("tl");
      react(pa, tr, lay);
    }
    function drawDenial() {
      const d = X.denial[stream], L = X.ose_leads;
      const tr = [];
      [["var_enc", p("delta-u-enc"), C.enc, "square"], ["var_drop", p("delta-u-drop"), C.drop, "triangle-up"],
       ["var_tot", p("delta-u-tot"), C.tot, "circle"]].forEach(([k, n, c, s]) => {
        tr.push(...band(L, d[k].lo, d[k].hi, c, k, 0.18));
        tr.push(sigLine(L, d[k].y, d[k].sig, c, s, n, { hovertemplate: p("hover-delta", { name: n }) }));
      });
      react(pb, tr, baseLayout({ title: title(p("title-b", { stream: streamName(stream) }), "b"),
        showlegend: true, legend: LEGEND_IN("tr"),
        yaxis: { ...baseLayout().yaxis, title: { text: p("y-b"), standoff: 4 } },
        shapes: [refLine(0, "dot", T.muted)] }));
    }
    drawBudget();
    drawDenial();

    // (c) maps
    const mwrap = el("div", { class: "panel map" });
    mwrap.style.marginTop = "0.6rem";
    const mctrl = el("div", { class: "controls" });
    const mplots = el("div", { class: "panels cols-3" });
    mwrap.append(mctrl, mplots);
    host.appendChild(mwrap);
    mplots.appendChild(el("div", { class: "fig-loading" }, hPage("loading-maps")));
    loadPart("base").then((G) => {
      mplots.innerHTML = "";
      const divs = [0, 1, 2].map(() => { const d = el("div", { class: "plot" }); mplots.appendChild(d); return d; });
      let mv = "t2m", lead = 1;
      const gv = group(mctrl, h("group-variable"));
      dropdown(gv, V.map((v) => ({ key: v, label: disp(v) })), (k) => { mv = k; draw(); }, mv, "var");
      slider(group(mctrl, ""), h("slider-map-lead"), 0, G.n_leads - 1, lead, (x) => { lead = x; draw(); },
             (x) => tPage("days-short", { n: x }), { key: "lead" });
      const shape = [G.lat.length, G.lon.length];
      const scales = { t2m: "YlOrRd", t850: "Hot", u10: "YlGnBu", v10: "YlGnBu", z500: "Blues", mslp: "Purples" };
      const CB_H = 9, CB_LEN = 0.7, CB_Y = -0.03;   // horizontal colour bar: px, plot fraction, paper y
      function one(div, q, t, cs, unit, rev) {
        if (!q) {   // dropout acts only in the processor: no dropout map at the analysis (lead 0)
          const lay = mapLayout(t);
          lay.margin.b = 52;
          lay.height = Math.round((div.clientWidth || 300) * 0.5) + 90;
          lay.annotations = [{ xref: "paper", yref: "paper", x: 0.5, y: 0.5, text: p("no-dropout-at-0"),
                               showarrow: false, font: { size: 11, color: T.muted } }];
          react(div, [], lay);
          return;
        }
        const flat = decode(q);
        const [lo, hi] = robust(flat);
        const tr = [{ type: "heatmap", x: G.lon, y: G.lat, z: to2d(flat, shape), zmin: lo, zmax: hi,
                      colorscale: cs, reversescale: !!rev, zsmooth: false,
                      colorbar: { thickness: CB_H, len: CB_LEN, orientation: "h", x: 0.5, xanchor: "center",
                                  y: CB_Y, yanchor: "top", ypad: 0, outlinewidth: 0, tickfont: { size: 9 } },
                      hovertemplate: p("hover-map", { unit }) },
                    coastTrace()];
        const lay = mapLayout(t);
        lay.margin.b = 52;
        lay.annotations = [{ xref: "paper", yref: "paper", x: 0.5 + CB_LEN / 2, xanchor: "left", xshift: 6,
                             y: CB_Y, yanchor: "middle", yshift: -CB_H / 2, text: unit, showarrow: false,
                             font: { size: 11, color: T.ink } }];
        lay.height = Math.round((div.clientWidth || 300) * 0.5) + 90;
        react(div, tr, lay);
      }
      // one small file per variable and lead: draw the newest request only (a dragged slider
      // asks for several), then fetch the variable's other leads quietly for the next drag
      let ticket = 0;
      function draw() {
        const want = ++ticket, v = mv, l = lead;
        mplots.classList.add("busy");
        loadPart(`grid/${v}-${l}`).then((m) => {
          if (want !== ticket) return;
          mplots.classList.remove("busy");
          const u = D().meta.units[v];
          one(divs[0], m.enc, `<b>c</b>  ${p("title-c-encoder", { var: disp(v), lead: l })}`, scales[v], u, true);
          one(divs[1], m.drop, p("title-c-dropout", { var: disp(v), lead: l }), scales[v], u, true);
          one(divs[2], m.rho, p("title-c-rho", { lead: l }), "Viridis", p("rho-unit"), false);
          prefetchParts([...Array(G.n_leads).keys()].map((k) => `grid/${v}-${k}`));
        }, () => { if (want === ticket) mplots.classList.remove("busy"); });
      }
      draw();
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Figure 1: interactive schematic (pipeline + nested ensemble)
  // ═══════════════════════════════════════════════════════════════════════════
  const NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs = {}, parent = null, text = null) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function svgText(parent, x, y, html, attrs = {}) {
    // tiny markup: _{..} subscript, ^{..} superscript, **..** bold, *..* italic
    const t = svg("text", { x, y, ...attrs }, parent);
    const re = /(_\{[^}]*\}|\^\{[^}]*\}|\*\*[^*]+\*\*|\*[^*]+\*)/g;
    let last = 0, m;
    const add = (txt, a = {}) => { if (txt) svg("tspan", a, t, txt); };
    while ((m = re.exec(html))) {
      add(html.slice(last, m.index));
      const tok = m[0];
      if (tok[0] === "_") add(tok.slice(2, -1), { "baseline-shift": "sub", "font-size": "72%" });
      else if (tok[0] === "^") add(tok.slice(2, -1), { "baseline-shift": "super", "font-size": "72%" });
      else if (tok.startsWith("**")) add(tok.slice(2, -2), { "font-weight": 700 });
      else add(tok.slice(1, -1), { "font-style": "italic", "font-family": "Georgia, 'Times New Roman', serif" });
      last = m.index + tok.length;
    }
    add(html.slice(last));
    return t;
  }

  // stage labels, loss targets and texts are in index.html (method: stage-<key>-label / -target / -text)
  const STAGES = {
    inference: { train: [], span: null },
    s1: { train: ["enc"], span: ["enc", "z0"] },
    s2: { train: ["proc"], span: ["proc", "zt"] },
    s3: { train: ["enc", "proc"], span: ["enc", "zt"] },
    s4: { train: ["enc", "proc", "dec"], span: ["enc", "out"] },
  };

  function pipelinePanel(host) {
    const [h, , t] = UIText.scope("method");
    const C = { enc: "#31659C", drop: "#D9640E", det: "#7A7A7A", train: "#c41e3a", ink: "#2b3138" };
    // box tints of the published Fig. 1 (fig_methodology_slim_standalone_v2.tex: aleaFill, episFill, detFill)
    const TINT = { [C.enc]: "#E4ECF5", [C.drop]: "#FCEADA", [C.det]: "#F1F1F1" };
    const wrap = el("div", { class: "method-a" });
    host.appendChild(wrap);
    const ctrl = el("div", { class: "controls" });
    wrap.appendChild(ctrl);
    const s = svg("svg", { viewBox: "0 0 1000 268", class: "method-svg", role: "img",
                           "aria-label": t("aria-pipeline") }, wrap);
    const defs = svg("defs", {}, s);
    const marker = (id, color) => {
      const mk = svg("marker", { id, viewBox: "0 0 10 10", refX: 8.5, refY: 5, markerWidth: 6.5, markerHeight: 6.5, orient: "auto-start-reverse" }, defs);
      svg("path", { d: "M0,1 L9,5 L0,9 z", fill: color }, mk);
    };
    marker("arr-ink", C.ink); marker("arr-enc", C.enc); marker("arr-drop", C.drop); marker("arr-train", C.train);
    svgText(s, 4, 18, "a", { "font-weight": 700, "font-size": 18 });

    const Y = 138, H = 92, TOP = Y - H / 2, BOT = Y + H / 2;
    const nodes = {};
    const line = (pts, cls, color, mk, parent = s) =>
      svg("path", { d: "M " + pts.map((p) => p.join(" ")).join(" L "), fill: "none", stroke: color,
                    "stroke-width": 1.8, class: cls, "marker-end": mk ? `url(#${mk})` : "" }, parent);

    function box(key, x, w, color, fillId, title, kind, math) {
      const g = svg("g", { class: "node", "data-key": key, tabindex: 0 }, s);
      // light tint, coloured outline and dark text, as in the published figure
      svg("rect", { x, y: TOP, width: w, height: H, rx: 14, fill: TINT[color], stroke: color,
                    "stroke-width": 2, class: "node-box tint" }, g);
      svgText(g, x + w / 2, TOP + 26, title, { "text-anchor": "middle", "font-size": 17, "font-weight": 700, fill: C.ink });
      svg("text", { x: x + w / 2, y: TOP + 44, "text-anchor": "middle", "font-size": 10, "font-weight": 700,
                    fill: color, "letter-spacing": ".08em" }, g, kind.toUpperCase());
      svgText(g, x + w / 2, TOP + 72, math, { "text-anchor": "middle", "font-size": 15, fill: C.ink });
      const tag = svg("g", { class: "train-tag", opacity: 0 }, g);
      svg("rect", { x: x + w - 62, y: TOP - 11, width: 58, height: 20, rx: 10, fill: C.train, stroke: "#fff", "stroke-width": 2 }, tag);
      svg("text", { x: x + w - 33, y: TOP + 3, "text-anchor": "middle", "font-size": 10.5, "font-weight": 700, fill: "#fff" }, tag, t("trained-tag"));
      nodes[key] = { g, x, w, tag };
    }
    function source(key, cx, label, color, fillId) {
      const g = svg("g", { class: "node", "data-key": key, tabindex: 0 }, s);
      svg("rect", { x: cx - 62, y: BOT + 42, width: 124, height: 34, rx: 17, fill: "#fff", stroke: color,
                    "stroke-width": 1.8, "stroke-dasharray": "6 4", class: "node-box" }, g);   // dashed, as published
      svgText(g, cx, BOT + 64, label, { "text-anchor": "middle", "font-size": 15, fill: color });
      nodes[key] = { g, x: cx - 62, w: 124 };
      line([[cx, BOT + 42], [cx, BOT + 3]], "flow", color, color === C.enc ? "arr-enc" : "arr-drop");
    }

    // observations
    const og = svg("g", { class: "node", "data-key": "obs", tabindex: 0 }, s);
    svg("rect", { x: 14, y: Y - 32, width: 70, height: 64, rx: 14, fill: "#fff", stroke: "#6b7680", "stroke-width": 1.6, class: "node-box" }, og);
    svgText(og, 49, Y + 2, t("obs-symbol"), { "text-anchor": "middle", "font-size": 20, fill: C.ink });
    svg("text", { x: 49, y: Y + 20, "text-anchor": "middle", "font-size": 10, "font-weight": 700, fill: "#6b7680", "letter-spacing": ".06em" }, og, t("obs-label"));
    nodes.obs = { g: og, x: 14, w: 70 };

    box("enc", 122, 206, C.enc, "g-enc", t("box-encoder"), t("box-encoder-kind"), t("box-encoder-math"));
    box("proc", 384, 214, C.drop, "g-drop", t("box-processor"), t("box-processor-kind"), t("box-processor-math"));
    box("dec", 656, 166, C.det, "g-det", t("box-decoder"), t("box-decoder-kind"), t("box-decoder-math"));
    source("noise", 225, t("noise-math"), C.enc, "g-enc");
    source("drop", 491, t("dropout-math"), C.drop, "g-drop");

    // forward data flow (straight, animated)
    line([[86, Y], [120, Y]], "flow", C.ink, "arr-ink");
    line([[330, Y], [382, Y]], "flow", C.ink, "arr-ink");
    svgText(s, 356, Y - 10, t("z0-label"), { "text-anchor": "middle", "font-size": 15, fill: C.ink });
    line([[600, Y], [654, Y]], "flow", C.ink, "arr-ink");
    svgText(s, 627, Y - 10, t("ztau-label"), { "text-anchor": "middle", "font-size": 15, fill: C.ink });
    line([[824, Y], [858, Y]], "flow", C.ink, "arr-ink");
    // autoregressive loop: right-angled, back into the processor
    line([[560, TOP], [560, TOP - 24], [422, TOP - 24], [422, TOP - 2]], "flow", C.drop, "arr-drop");
    svgText(s, 491, TOP - 30, t("loop-label"), { "text-anchor": "middle", "font-size": 12, fill: C.drop });

    // output ensemble
    const outg = svg("g", { class: "node", "data-key": "out", tabindex: 0 }, s);
    for (let k = 2; k >= 0; k--) {
      svg("rect", { x: 862 + 6 * k, y: Y - 34 - 6 * k, width: 112, height: 68, rx: 12, fill: "#fff", stroke: "#6b7680", "stroke-width": 1.4,
                    class: k === 0 ? "node-box" : "" }, outg);
    }
    svgText(outg, 918, Y + 2, t("output-math"), { "text-anchor": "middle", "font-size": 19, fill: C.ink });
    svg("text", { x: 918, y: Y + 22, "text-anchor": "middle", "font-size": 10.5, fill: "#6b7680" }, outg, t("output-label"));
    nodes.out = { g: outg, x: 862, w: 112 };
    nodes.z0 = { x: 330, w: 52 };
    nodes.zt = { x: 600, w: 54 };

    // training signal: from the loss back into every trained component
    const bus = svg("g", { class: "bus", opacity: 0 }, s);
    const BUSY = 36;

    // one info panel: the selected stage on top, the clicked component below
    const panel = el("div", { class: "method-info" });
    const stageNote = el("div", { class: "method-stage" });
    const info = el("div", { class: "method-comp" });
    panel.append(stageNote, info);
    const showInfo = (key) => {
      info.innerHTML = `<strong>${h(`component-${key}-title`)}.</strong> ${h(`component-${key}-text`)}`;
      linkFigRefs(info);
      Object.entries(nodes).forEach(([k, n]) => n.g && n.g.classList.toggle("selected", k === key));
    };
    Object.entries(nodes).forEach(([k, n]) => {
      if (!n.g) return;
      n.g.addEventListener("click", () => showInfo(k));
      n.g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); showInfo(k); } });
    });

    function setStage(key) {
      const st = STAGES[key];
      s.classList.toggle("training", key !== "inference");
      ["enc", "proc", "dec"].forEach((k) => {
        const on = st.train.includes(k);
        nodes[k].g.classList.toggle("trained", on);
        nodes[k].g.classList.toggle("dim", key !== "inference" && !on);
        nodes[k].tag.setAttribute("opacity", on ? 1 : 0);
      });
      while (bus.firstChild) bus.removeChild(bus.firstChild);
      if (st.span) {
        const a = nodes[st.span[0]], b = nodes[st.span[1]];
        const xL = a.x + a.w / 2, xR = b.x + b.w / 2, yT = BUSY;
        // loss pill at the output end
        const label = t("loss-label", { target: t(`stage-${key}-target`) });
        const pw = 14 + label.length * 6.6;
        const px = Math.min(1000 - pw - 4, Math.max(4, xR - pw / 2));
        // gradient path: from the output end up to the bus, back along it, then down into each trained box
        line([[xR, (st.span[1] === "out" ? Y - 34 : Y - 28)], [xR, yT]], "grad", C.train, null, bus);
        // drop points into the trained boxes; the processor's sits left of its loop arrow
        const drops = st.train.map((k) => (k === "proc" ? nodes[k].x + 16 : nodes[k].x + nodes[k].w / 2));
        // the horizontal bus must reach the leftmost drop, not just the span's centre
        line([[xR, yT], [Math.min(xL, ...drops), yT]], "grad", C.train, null, bus);
        drops.forEach((cx) => line([[cx, yT], [cx, TOP - 3]], "grad", C.train, "arr-train", bus));
        svg("rect", { x: px, y: yT - 13, width: pw, height: 24, rx: 12, fill: "#fff", stroke: C.train, "stroke-width": 1.4 }, bus);
        svg("text", { x: px + pw / 2, y: yT + 3.5, "text-anchor": "middle", "font-size": 12, "font-weight": 700, fill: C.train }, bus, label);
        bus.setAttribute("opacity", 1);
      } else bus.setAttribute("opacity", 0);
      stageNote.innerHTML = h(`stage-${key}-text`);
      linkFigRefs(stageNote);
    }
    segmented(group(ctrl, ""), Object.keys(STAGES).map((k) => ({ key: k, label: h(`stage-${k}-label`) })), setStage,
              "inference", "stage");
    wrap.append(panel);
    setStage("inference");
    info.innerHTML = h("component-prompt");
  }

  function nestedPanel(host) {
    const [h, , t] = UIText.scope("method"), tx = t;   // drawLead's `t` is the lead time
    const C = { enc: "#31659C", drop: "#D9640E", tot: "#59A14F" };
    const wrap = el("div", { class: "method-b" });
    host.appendChild(wrap);
    const ctrl = el("div", { class: "controls one-line" });
    wrap.appendChild(ctrl);
    const st = { M: 7, N: 7, se: 6, sd: 10, lead: 1 };   // se 0.6: the 7 analyses stay apart, encoder share 27% at 1 d
    let seed = 11;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const gauss = () => { let u = 0; while (u === 0) u = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); };

    const noise = (key) => ({ key, toUrl: (v) => (v / 10).toFixed(1), fromUrl: (x) => Math.round(10 * x) });
    slider(ctrl, h("slider-encoder-noise"), 0, 20, st.se, (v) => { st.se = v; simulate(); }, (v) => (v / 10).toFixed(1),
           noise("encoder-noise"));
    slider(ctrl, h("slider-dropout-noise"), 0, 20, st.sd, (v) => { st.sd = v; simulate(); }, (v) => (v / 10).toFixed(1),
           noise("dropout-noise"));
    const leadIn = slider(ctrl, h("slider-lead"), 0, 10, st.lead, (v) => { st.lead = v; drawLead(); },
                          (v) => tPage("days-short", { n: v }), { key: "lead" });

    const W = 1000, HGT = 330, X0 = 50, XA = 220, XE = 820, YC = 165, AMP = 130;
    const dx = (XE - XA) / 10;
    const s = svg("svg", { viewBox: `0 0 ${W} ${HGT}`, class: "method-svg", role: "img",
                           "aria-label": t("aria-nested") }, wrap);
    svgText(s, 6, 18, "b", { "font-weight": 700, "font-size": 18 });
    const clip = svg("clipPath", { id: "nested-clip" }, svg("defs", {}, s));
    svg("rect", { x: 0, y: 30, width: XE + 4, height: HGT - 58 }, clip);
    const gFan = svg("g", { "clip-path": "url(#nested-clip)" }, s), gMem = svg("g", { "clip-path": "url(#nested-clip)" }, s), gSpine = svg("g", {}, s), gTop = svg("g", {}, s);
    // axis
    svg("line", { x1: XA, y1: HGT - 26, x2: XE, y2: HGT - 26, stroke: "#999" }, gTop);
    for (let tk = 0; tk <= 10; tk += 2) {
      svg("line", { x1: XA + tk * dx, y1: HGT - 26, x2: XA + tk * dx, y2: HGT - 21, stroke: "#999" }, gTop);
      svg("text", { x: XA + tk * dx, y: HGT - 8, "text-anchor": "middle", "font-size": 11, fill: "#555" }, gTop, tk === 0 ? t("axis-analysis") : tPage("days-short", { n: tk }));
    }
    svgText(gTop, X0, YC + 5, t("nested-x"), { "text-anchor": "middle", "font-size": 18, "font-weight": 700 });
    svg("circle", { cx: X0 + 14, cy: YC, r: 3, fill: "#333" }, gTop);
    svgText(gTop, (XA + X0) / 2, 22, t("nested-encoder-label"), { "text-anchor": "middle", "font-size": 12, fill: C.enc });
    svgText(gTop, (XA + XE) / 2, 22, t("nested-dropout-label"), { "text-anchor": "middle", "font-size": 12, fill: C.drop });
    const leadLine = svg("line", { y1: 30, y2: HGT - 26, stroke: "#333", "stroke-width": 1, "stroke-dasharray": "3 3" }, gTop);

    // variance bar
    const BX = 880, BW = 48, BTOP = 50, BH = HGT - 100;
    // the bar frame is the day-10 total, the same normalization as the uncertainty budget of Fig. 4a
    svg("rect", { x: BX, y: BTOP, width: BW, height: BH, fill: "#f4f6f7", stroke: "#ccc" }, gTop);
    [[0, "0"], [0.5, "0.5"], [1, "1"]].forEach(([f, txt]) => {
      const y = BTOP + BH * (1 - f);
      svg("line", { x1: BX - 4, x2: BX, y1: y, y2: y, stroke: "#999" }, gTop);
      svg("text", { x: BX - 7, y: y + 4, "text-anchor": "end", "font-size": 11, fill: "#555" }, gTop, txt);
    });
    const barEnc = svg("rect", { x: BX, width: BW, fill: C.enc }, gTop);
    const barDrop = svg("rect", { x: BX, width: BW, fill: C.drop }, gTop);
    const barLab = svg("text", { x: BX + BW / 2, y: BTOP - 10, "text-anchor": "middle", "font-size": 12, "font-weight": 700 }, gTop);
    const encLab = svg("text", { x: BX + BW + 6, "font-size": 11, fill: C.enc, "font-weight": 600 }, gTop);
    const dropLab = svg("text", { x: BX + BW + 6, "font-size": 11, fill: C.drop, "font-weight": 600 }, gTop);
    // the frame's top edge marks the day-10 total
    svg("line", { x1: BX - 4, x2: BX + BW, y1: BTOP, y2: BTOP, stroke: C.tot, "stroke-width": 2, "stroke-dasharray": "4 3" }, gTop);
    svgText(gTop, BX + BW / 2, BTOP + BH + 16, t("bar-label-1"), { "text-anchor": "middle", "font-size": 11, fill: "#555" });
    svgText(gTop, BX + BW / 2, BTOP + BH + 30, t("bar-label-2"), { "text-anchor": "middle", "font-size": 11, fill: C.tot, "font-weight": 600 });

    let Y = null, maxAll = 1, scaleSet = false, animate = true;
    const ys = (v) => YC - (v / maxAll) * AMP;
    // Fixed 7 x 7 design with one frozen set of standard-normal draws, so the
    // noise sliders rescale the same ensemble instead of resampling it.
    // The encoder offsets are the standard-normal quantiles at (i + 0.5) / 7 rather than random draws:
    // random draws from this seed put three pairs of analyses within half a pixel of each other, so
    // only four of the seven showed. The discarded gauss() keeps the dropout draws as they were.
    const ENC_QUANTILES = [-1.4652, -0.7916, -0.3661, 0, 0.3661, 0.7916, 1.4652];
    const Z = ENC_QUANTILES.map((q) => {
      gauss();
      return { a: q, steps: Array.from({ length: st.N }, () => Array.from({ length: 10 }, gauss)) };
    });
    function simulate() {
      const se = st.se / 10, sd = st.sd / 10;
      // member value at lead t: encoder offset (slowly growing) + accumulated dropout steps
      Y = Z.map(({ a: z, steps }) => {
        const a = se * z;
        return steps.map((zs) => {
          const tr = [a];
          let walk = 0;
          zs.forEach((e, k) => { walk += sd * 0.9 * e; tr.push(a * (1 + 0.06 * (k + 1)) + walk); });
          return tr;
        });
      });
      // the y scale is set once at the default noise, so the sliders visibly widen or narrow the fan
      if (!scaleSet) { maxAll = Math.max(0.5, ...Y.flat(2).map(Math.abs)); scaleSet = true; }
      draw();
    }
    function draw() {
      [gFan, gMem, gSpine].forEach((g) => { while (g.firstChild) g.removeChild(g.firstChild); });
      Y.forEach((grp, i) => {
        const gi = svg("g", { class: "grp" }, gMem);
        const spine = Array.from({ length: 11 }, (_, t) => grp.reduce((s2, tr) => s2 + tr[t], 0) / grp.length);
        svg("line", { x1: X0 + 14, y1: YC, x2: XA, y2: ys(grp[0][0]), stroke: C.enc, "stroke-width": 1.6, opacity: 0.8, class: "fan" }, gFan);
        grp.forEach((tr) => {
          const d = tr.map((v, t) => `${t ? "L" : "M"} ${XA + t * dx} ${ys(v)}`).join(" ");
          svg("path", { d, fill: "none", stroke: C.drop, "stroke-width": 1, opacity: 0.55, class: animate ? "mem draw-in" : "mem" }, gi);
        });
        const d = spine.map((v, t) => `${t ? "L" : "M"} ${XA + t * dx} ${ys(v)}`).join(" ");
        svg("path", { d, fill: "none", stroke: C.enc, "stroke-width": 2.4, class: animate ? "spine draw-in" : "spine" }, gi);
        svg("circle", { cx: XA, cy: ys(grp[0][0]), r: 2.2, fill: C.enc }, gi);
        // invisible hit area for hovering the group
        svg("path", { d, fill: "none", stroke: "transparent", "stroke-width": 16, class: "hit" }, gi);
        gi.addEventListener("mouseenter", () => gMem.classList.add("focus") || gi.classList.add("on"));
        gi.addEventListener("mouseleave", () => { gMem.classList.remove("focus"); gi.classList.remove("on"); });
      });
      animate = false;
      drawLead();
    }
    function drawLead() {
      const t = st.lead, x = XA + t * dx;
      leadLine.setAttribute("x1", x); leadLine.setAttribute("x2", x);
      const M = Y.length, N = Y[0].length;
      const vals = Y.map((grp) => grp.map((tr) => tr[t]));
      const gm = vals.map((r) => r.reduce((a, b) => a + b, 0) / N);
      const grand = gm.reduce((a, b) => a + b, 0) / M;
      let ssw = 0; vals.forEach((r, i) => r.forEach((v) => { ssw += (v - gm[i]) ** 2; }));
      const msw = N > 1 ? ssw / (M * (N - 1)) : 0;
      const msb = N * gm.reduce((a, b) => a + (b - grand) ** 2, 0) / (M - 1);
      const uEnc = Math.max(0, (msb - msw) / N), uDrop = msw, tot = uEnc + uDrop || 1;
      // bar height relative to the day-10 total, as in Fig. 4a, so a full bar is U_tot(10 d)
      const v10 = Y.map((grp) => grp.map((tr) => tr[10]));
      const g10 = v10.map((r) => r.reduce((a, b) => a + b, 0) / N), gr10 = g10.reduce((a, b) => a + b, 0) / M;
      let w10 = 0; v10.forEach((r, i) => r.forEach((q) => { w10 += (q - g10[i]) ** 2; }));
      const mw10 = N > 1 ? w10 / (M * (N - 1)) : 0, mb10 = N * g10.reduce((a, b) => a + (b - gr10) ** 2, 0) / (M - 1);
      const tot10 = Math.max(0, (mb10 - mw10) / N) + mw10;
      const hTot = Math.min(BH, BH * (uEnc + uDrop) / (tot10 || 1)), hEnc = hTot * uEnc / tot;
      const yBot = BTOP + BH;
      barEnc.setAttribute("y", yBot - hEnc); barEnc.setAttribute("height", hEnc);
      barDrop.setAttribute("y", yBot - hTot); barDrop.setAttribute("height", hTot - hEnc);
      barLab.textContent = tPage("days-short", { n: t });
      const yEnc = Math.min(yBot - 4, yBot - hEnc / 2 + 4);
      encLab.setAttribute("y", yEnc); encLab.textContent = tx("bar-encoder", { pct: Math.round(100 * uEnc / tot) });
      // keep the dropout label at least one line above the encoder label
      dropLab.setAttribute("y", Math.max(BTOP + 10, Math.min(yEnc - 14, yBot - hEnc - (hTot - hEnc) / 2 + 4))); dropLab.textContent = t === 0 ? "" : tx("bar-dropout", { pct: Math.round(100 * uDrop / tot) });
    }
    simulate();
    leadIn.value = st.lead;
    wrap.appendChild(el("p", { class: "legend-note" }, h("nested-note")));
  }

  function figMethod(host) {
    pipelinePanel(host);
    nestedPanel(host);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Headline cards: a sparkline of the curve behind each number
  // ═══════════════════════════════════════════════════════════════════════════
  function sparkSeries(key) {
    const S = D().skill, V = D().meta.vars;
    // the card numbers average days 1 to 10, so the curves leave out the analysis (lead 0)
    const fc = S.leads.map((l, i) => [l, i]).filter(([l]) => l >= 1);
    if (key === "rmse") {
      return { x: fc.map(([l]) => l), ref: 0,
               y: fc.map(([, i]) => V.reduce((a, v) => a + S.rmse[v].y[i], 0) / V.length) };
    }
    if (key === "ssr") return { x: fc.map(([l]) => l), ref: 1, y: fc.map(([, i]) => S.ssr.mean.spread[i]) };
    if (key === "iasi") {
      const X = D().decomposition;
      return { x: X.ose_leads, ref: 0, y: X.denial.iasi.var_enc.y };
    }
    return null;
  }
  function sparklines() {
    document.querySelectorAll(".finding [data-spark]").forEach((host) => {
      const d = sparkSeries(host.dataset.spark);
      if (!d) return;
      // The viewBox is sized to the card's pixel width (so the end dot stays round), hence the
      // sparkline must be redrawn whenever the card changes width (resize, zoom, late font load);
      // drawn once, it would shrink and centre inside a wider card.
      const draw = () => {
        host.querySelectorAll(".spark, .spark-axis").forEach((e) => e.remove());
        const W = Math.max(120, Math.round(host.clientWidth || 200)), H = 38, P = 4;
        const ys = d.y.filter((v) => v != null).concat([d.ref]);
        const lo = Math.min(...ys), hi = Math.max(...ys);
        const sx = (x) => P + (x - d.x[0]) / (d.x[d.x.length - 1] - d.x[0]) * (W - 2 * P);
        const sy = (y) => H - P - (y - lo) / (hi - lo || 1) * (H - 2 * P);
        const sv = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "spark", "aria-hidden": "true" });
        svg("line", { x1: P, x2: W - P, y1: sy(d.ref), y2: sy(d.ref), class: "spark-ref" }, sv);
        const pts = d.x.map((x, i) => [sx(x), sy(d.y[i])]).filter((_, i) => d.y[i] != null);
        svg("path", { d: "M " + pts.map((q) => q.join(" ")).join(" L "), class: "spark-line" }, sv);
        const [ex, ey] = pts[pts.length - 1];
        svg("circle", { cx: ex, cy: ey, r: 2.6, class: "spark-dot" }, sv);
        host.appendChild(sv);
        host.insertAdjacentHTML("beforeend", `<span class="spark-axis">${hPage("spark-day", { n: d.x[0] })}<span>${hPage("spark-day", { n: d.x[d.x.length - 1] })}</span></span>`);
        host.dataset.sparkW = W;
      };
      draw();
      if ("ResizeObserver" in window) {
        new ResizeObserver(() => {
          if (Math.round(host.clientWidth) !== +host.dataset.sparkW) draw();
        }).observe(host);
      }
    });
  }

  const BUILDERS = { method: figMethod, skill: figSkill, stations: figStations, decomposition: figDecomposition };

  /** Move each figure's caption into an "i" tooltip in its header, like the visual abstract's.
   *  The figcaption stays in the DOM (hidden on screen, shown again in print). */
  function captionTips() {
    const tips = [];
    document.querySelectorAll("figure.fig").forEach((fig, k) => {
      const cap = fig.querySelector(":scope > figcaption"), head = fig.querySelector(":scope > .fig-head");
      if (!cap || !head) return;
      const id = `fig-tip-${k}`;
      const info = el("button", { class: "va-info fig-info", type: "button", "aria-label": tPage("figure-legend-aria"),
                                  "aria-expanded": "false", "aria-describedby": id }, "i");
      const tip = el("div", { class: "va-tip fig-tip", id, role: "tooltip" });
      tip.innerHTML = cap.innerHTML;
      head.append(info, tip);
      fig.classList.add("has-tip");
      const set = (open) => { tip.classList.toggle("open", open); info.setAttribute("aria-expanded", String(open)); };
      info.addEventListener("click", (ev) => { ev.stopPropagation(); const o = !tip.classList.contains("open"); tips.forEach((f) => f(false)); set(o); });
      tips.push(set);
    });
    document.addEventListener("click", (ev) => { if (!ev.target.closest(".fig-tip")) tips.forEach((f) => f(false)); });
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") tips.forEach((f) => f(false)); });
  }

  /** Copy button on the BibTeX block; the tooltip turns into "Copied" for a moment. */
  function bibCopy() {
    document.querySelectorAll(".bib-copy").forEach((btn) => {
      const pre = btn.parentElement.querySelector("pre"), tip = btn.dataset.tip;
      btn.addEventListener("click", async () => {
        const text = pre.textContent;
        try {
          await navigator.clipboard.writeText(text);
        } catch {   // older browsers or no clipboard permission: select-and-copy fallback
          const ta = Object.assign(document.createElement("textarea"), { value: text });
          ta.style.position = "fixed"; ta.style.opacity = "0";
          document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
        }
        btn.dataset.tip = "Copied"; btn.classList.add("done");
        clearTimeout(btn._t);
        btn._t = setTimeout(() => { btn.dataset.tip = tip; btn.classList.remove("done"); }, 1600);
      });
    });
  }

  // ── links to figures and panels ──────────────────────────────────────────
  // Every "Fig. 2d" / "Figs. 2 and 4" in the text becomes a link to that figure (href="#fig-skill", so it
  // works without JavaScript too); a click scrolls to the panel itself and flashes it. Write plain
  // "Fig. N" or "Fig. Nx" in index.html: the numbers come from the "Figure N |" titles.
  let ensureBuilt = (fig) => {};   // replaced in start() once the figures can be drawn
  const figById = () => {
    const map = {};
    document.querySelectorAll("figure.fig[id]").forEach((f) => {
      const m = /Figure\s+(\d+)/.exec(f.querySelector(".fig-title")?.textContent || "");
      if (m) map[m[1]] = f.id;
    });
    return map;
  };
  const FIG_REF = /\b(Figs?\.)([\s ])(\d+[a-z]?(?:(?:,\s|\sand\s|–)(?:\d+[a-z]?|[a-z]))*)/g;
  const SKIP_REF = "a, script, style, pre, svg, .va-zone-text, .fig-title";

  /** Wrap figure references in the text under `root` into links. */
  function linkFigRefs(root, figs = figById()) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement.closest(SKIP_REF) || !/Figs?\.[\s ]\d/.test(n.data)
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      const frag = document.createDocumentFragment();
      let last = 0;
      node.data.replace(FIG_REF, (all, word, space, list, at) => {
        frag.append(node.data.slice(last, at));
        let num = null, lead = word + space;   // "Fig. " goes inside the first link of the list
        // one link per item of the list: "2a", "4", or a bare letter that continues the last number;
        // split() keeps the separators (", ", " and ", "–") at the odd positions
        list.split(/(,\s|\sand\s|–)/).forEach((item, k) => {
          const m = k % 2 ? null : /^(\d+)?([a-z])?$/.exec(item);
          if (!m) { frag.append(item); return; }
          if (m[1]) num = m[1];
          const id = figs[num], text = lead + item;
          lead = "";
          if (!id) { frag.append(text); return; }
          frag.append(el("a", { class: "fig-ref", href: `#${id}${m[2] ? "-" + m[2] : ""}` }, text));
        });
        last = at + all.length;
        return all;
      });
      frag.append(node.data.slice(last));
      node.replaceWith(frag);
    });
  }

  /** The element holding panel `letter` of a built figure: a Plotly plot whose title starts with the
   *  letter, or a Fig. 1 schematic whose corner label is the letter. */
  function findPanel(fig, letter) {
    for (const t of fig.querySelectorAll(".fig-live .gtitle")) {
      if (t.textContent.trim().split(/\s/)[0] === letter) return t.closest(".panel") || t.closest(".js-plotly-plot");
    }
    for (const t of fig.querySelectorAll(".fig-live svg > text")) {
      if (t.textContent.trim() === letter) return t.closest("svg").parentElement;
    }
    return null;
  }
  const flash = (node) => {
    node.classList.remove("flash");
    void node.offsetWidth;   // restart the animation
    node.classList.add("flash");
    node.addEventListener("animationend", () => node.classList.remove("flash"), { once: true });
  };
  /** Flash `node` once the page has stopped scrolling, so the reader sees the whole highlight. The scroll
   *  position is sampled every frame; figures that build on the way can stall the page mid-scroll, so
   *  "stopped" means unchanged for STILL_MS of wall time, not merely no scroll event lately. */
  const STILL_MS = 250, MAX_WAIT_MS = 3000;
  let flashToken = 0;
  const flashWhenSettled = (node) => {
    const token = ++flashToken, t0 = performance.now();
    let lastY = window.scrollY, lastMove = t0;
    const tick = (now) => {
      if (token !== flashToken) return;   // a newer jump took over
      if (window.scrollY !== lastY) { lastY = window.scrollY; lastMove = now; }
      if (now - lastMove >= STILL_MS || now - t0 >= MAX_WAIT_MS) flash(node);
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  /** Keep `node` at the top of the window for HOLD_MS while the page around it settles (lazy figures
   *  change height as they build); the first wheel, touch, key or click hands control back. */
  const HOLD_MS = 2500;
  function holdInPlace(node) {
    const t0 = performance.now(), events = ["wheel", "touchstart", "keydown", "mousedown"];
    let stop = false;
    const release = () => { stop = true; events.forEach((e) => window.removeEventListener(e, release)); };
    events.forEach((e) => window.addEventListener(e, release, { passive: true }));
    const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const tick = (now) => {
      if (stop) return;
      if (Math.abs(node.getBoundingClientRect().top - pad) > 2) node.scrollIntoView({ block: "start" });
      if (now - t0 < HOLD_MS) requestAnimationFrame(tick); else release();
    };
    requestAnimationFrame(tick);
  }

  /** "#fig-skill" -> Figure 2, "#fig-skill-d" -> its panel d; null for any other address. These are the
   *  addresses the links use, so a copied link opens the page on that panel. */
  function parseFigHash(hash) {
    const m = /^#(fig-[\w-]+?)(?:-([a-z]))?(?:\?(.*))?$/.exec(hash || "");
    if (!m) return null;
    const params = new URLSearchParams(m[3] || "");   // view settings, e.g. ?var=z500&lead=5
    let fig = document.getElementById(m[1]);
    if (fig?.matches("figure")) return { fig, letter: m[2] || null, params };
    fig = document.getElementById(m[1] + (m[2] ? "-" + m[2] : ""));   // a figure id that ends in "-x"
    return fig?.matches("figure") ? { fig, letter: null, params } : null;
  }

  /** The figure's controls that differ from their defaults, as "key=value" pairs (commas kept readable). */
  function stateOf(fig) {
    return [...fig.querySelectorAll("[data-state]")]
      .filter((n) => n._ctl.get() !== n._ctl.def)
      .map((n) => `${n.dataset.state}=${encodeURIComponent(n._ctl.get()).replace(/%2C/g, ",")}`).join("&");
  }
  /** Keep the address in step with the controls, so a copied address reopens this view. replaceState:
   *  moving a slider adds no history entries, and a panel letter already in the address is kept. */
  function writeState(fig) {
    const cur = parseFigHash(location.hash), q = stateOf(fig);
    const letter = cur && cur.fig === fig && cur.letter ? `-${cur.letter}` : "";
    history.replaceState(history.state, "", `#${fig.id}${letter}${q ? `?${q}` : ""}`);
  }
  /** Set the figure's controls from address parameters. Map controls appear only once their data
   *  has loaded, so keys not found yet are retried for a few seconds. */
  function applyState(fig, params) {
    let todo = [...(params || [])];
    const t0 = performance.now();
    const pass = () => {
      applyingState = true;
      todo = todo.filter(([k, v]) => {
        const node = fig.querySelector(`[data-state="${CSS.escape(k)}"]`);
        if (node) node._ctl.set(v);
        return !node;
      });
      applyingState = false;
      if (todo.length && performance.now() - t0 < 8000) setTimeout(pass, 150);
    };
    if (todo.length) pass();
  }

  /** Jump to a figure, or to one of its panels once it is drawn (maps load a moment later). */
  function jumpTo(fig, letter, { instant = false } = {}) {
    const live = fig.querySelector(".fig-live");
    if (live && live.hidden) fig.querySelector('.fig-tabs button[data-view="live"]')?.click();
    ensureBuilt(fig);
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = reduce || instant ? "auto" : "smooth";
    let panel = letter ? findPanel(fig, letter) : null;
    (panel || fig).scrollIntoView({ behavior, block: panel ? "center" : "start" });
    flashWhenSettled(panel || fig);
    if (letter && !panel) {   // not drawn yet: wait for it, then move on to the panel
      const t0 = performance.now();
      const poll = () => {
        panel = findPanel(fig, letter);
        if (panel) { panel.scrollIntoView({ behavior, block: "center" }); flashWhenSettled(panel); }
        else if (performance.now() - t0 < 3000) setTimeout(poll, 100);
      };
      setTimeout(poll, 100);
    }
    // figures built on the way can shift the page while it scrolls: settle on the target once more
    setTimeout(() => {
      const r = (panel || fig).getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) (panel || fig).scrollIntoView({ block: panel ? "center" : "start" });
    }, reduce ? 50 : 900);
  }

  /** Clicks on figure links and headline cards jump to their panel, and the header's in-page buttons
   *  (Cite) to their section; a floating button then brings the reader back to where they were (the cards,
   *  the top of the page, or the sentence of the link) and flashes the link. */
  function wireFigLinks() {
    const back = el("button", { type: "button", class: "back-to-top" });
    document.body.append(back);
    let from = null, home = null, homeVisible = true, io = null;
    const update = () => back.classList.toggle("show", !!from && !homeVisible);
    const setHome = (a) => {
      from = a;
      // cards return to the card row; a link inside a tooltip to its figure; any other link to itself
      home = a.matches("a.finding") ? document.getElementById("highlights") || a
           : a.closest(".va-tip, .fig-tip") ? a.closest("figure") : a;
      const kind = a.matches("a.finding") ? "highlights" : a.closest(".actions") ? "top" : "text";
      if (kind === "top") home = a.closest(".actions");
      back.dataset.kind = kind;
      back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>'
                     + hPage(`back-to-${kind}`);
      back.setAttribute("aria-label", tPage(`back-to-${kind}-aria`));
      if (io) io.disconnect();
      homeVisible = false;
      if ("IntersectionObserver" in window) {
        io = new IntersectionObserver(([en]) => { homeVisible = en.isIntersecting; update(); });
        io.observe(home);
      }
      update();
    };
    back.addEventListener("click", () => {
      const a = from, target = home;
      from = null;
      update();
      if (!a) return;
      const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (back.dataset.kind === "top") window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      else target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      a.focus({ preventScroll: true });
      flashWhenSettled(a);
    });

    document.addEventListener("click", (ev) => {
      const a = ev.target.closest("a.fig-ref, a.finding, .actions a[href^='#']");
      if (!a || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
      const href = a.getAttribute("href");
      if (a.closest(".actions")) {   // header button to a section of the page (Cite)
        const sec = document.getElementById(href.slice(1));
        if (!sec) return;
        ev.preventDefault();
        if (location.hash !== href) history.pushState(null, "", href);
        setHome(a);
        const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        sec.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        // figures drawn on the way push the section down while the page scrolls: keep re-aiming at it
        // for a few seconds, unless the reader takes over with the wheel, touch or keys
        let userMoved = false;
        const stop = () => { userMoved = true; };
        ["wheel", "touchstart", "keydown"].forEach((t) => window.addEventListener(t, stop, { once: true, passive: true }));
        const t0 = performance.now();
        const settle = () => {
          if (userMoved) return;
          const rest = parseFloat(getComputedStyle(sec).scrollMarginTop) || 0;   // where "start" leaves it
          const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
          if (!atBottom && Math.abs(sec.getBoundingClientRect().top - rest) > 4) sec.scrollIntoView({ block: "start" });
          if (performance.now() - t0 < 3000) setTimeout(settle, 300);
        };
        setTimeout(settle, reduce ? 50 : 900);
        return;
      }
      const target = parseFigHash(href);
      if (!target) return;
      ev.preventDefault();
      if (location.hash !== href) history.pushState(null, "", href);
      setHome(a);
      jumpTo(target.fig, target.letter);
    });
  }

  function init() {
    linkFigRefs(document.querySelector("article"));
    captionTips();
    wireFigLinks();
    bibCopy();
    // Plotly measures text when it draws (margins, legend widths): wait for the vendored font
    const fontsIn = document.fonts ? Promise.race([document.fonts.load('1em "Inter"'), new Promise((r) => setTimeout(r, 1500))])
                                   : Promise.resolve();
    fontsIn.then(start, start);
  }

  function start() {
    if (!window.Plotly || !window.FIGDATA) {
      document.querySelectorAll(".fig-loading").forEach((n) => {
        n.textContent = tPage("data-missing");
      });
      return;
    }
    sparklines();
    const built = new Set();
    const build = (fig) => {
      const live = fig.querySelector(".fig-live");
      live.querySelectorAll(".js-plotly-plot").forEach((p) => Plotly.purge(p));
      live.innerHTML = "";
      BUILDERS[fig.dataset.fig](live);
      linkFigRefs(live);
      if (fig.dataset.fig === "stations") loadPart("base").then(() => loadPart("stations"), () => {});
      built.add(fig);
    };
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        build(en.target);
      });
    }, { rootMargin: "600px 0px" });
    document.querySelectorAll("figure[data-fig]").forEach((f) => io.observe(f));
    ensureBuilt = (fig) => { if (!built.has(fig) && fig.dataset.fig in BUILDERS) { io.unobserve(fig); build(fig); } };

    // a link from outside (…/#fig-skill-d) opens on that panel; back/forward and edited addresses too.
    // Any other address (a section, #results) is left to the browser, then held in place while the
    // figures around it are drawn, since a figure that builds above it pushes it down the page.
    const followHash = (opts) => {
      const t = parseFigHash(location.hash);
      if (t) { jumpTo(t.fig, t.letter, opts); applyState(t.fig, t.params); return; }
      let target = null;
      try { target = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch {}
      if (target) holdInPlace(target);
    };
    followHash({ instant: true });
    window.addEventListener("hashchange", () => followHash());

    // Day / night switch: plot colours are baked into traces and layouts, so rebuild the figures
    // drawn so far (their settings are carried over); figures not yet built pick up T later.
    document.addEventListener("themechange", () => {
      T = THEMES[currentTheme()];
      built.forEach((fig) => {   // keep the reader's settings across the rebuild
        const q = stateOf(fig);
        build(fig);
        applyState(fig, new URLSearchParams(q));
      });
    });


    document.querySelectorAll(".fig-tabs").forEach((tabs) => {
      const fig = tabs.closest("figure");
      tabs.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
        tabs.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
        const live = b.dataset.view === "live";
        fig.querySelector(".fig-live").hidden = !live;
        fig.querySelector(".fig-static").hidden = live;
        if (live) fig.querySelectorAll(".js-plotly-plot").forEach((p) => Plotly.Plots.resize(p));
      }));
    });

    // headline boxes jump to their panel through wireFigLinks (href="#fig-skill-a")


  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", init) : init();
})();
