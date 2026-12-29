import { FLOPS_KEY, FLOPS_REFERENCE_LINE, metricName, RETENTION_AXIS } from "./config.mjs";
import { $, isValid, state, studyPanels } from "./state.mjs";


export function loadPlotly() {
  if (!plotlyReady) {
    plotlyReady = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = new URL("../plotly.min.js", import.meta.url).href;
      script.onload = resolve;
      script.onerror = () => { script.remove(); reject(new Error("Plotly could not load")); };
      document.head.appendChild(script);
    }).catch(error => { plotlyReady = null; throw error; });
  }
  return plotlyReady;
}

let plotlyReady;

export function retentionGroups(items, method) {
  const faded = [], remaining = [];
  for (const item of items) {
    const result = method(item);
    (result && !isValid(result) ? faded : remaining).push(item);
  }
  return [faded, remaining];
}

export const barNumber = (value, key) => value.toFixed(key === FLOPS_KEY ? 2 : 1);
// 95% two-sided Student t quantiles by degrees of freedom (n - 1).
const T975 = [NaN, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160,
              2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086];
const tCrit = (df) => df < T975.length ? T975[df] : (df <= 30 ? 2.04 : 1.96);
const MIN_CI_SEEDS = 3;
const confidence = (s, n) => {  // 95% interval of the mean, or null below MIN_CI_SEEDS seeds
  if (!s || n < MIN_CI_SEEDS) return null;
  const half = tCrit(n - 1) * s.sd / Math.sqrt(n);
  return { lo: s.mean - half, hi: s.mean + half };
};
// The error bar spans the lowest to highest seed.
export const spanOf = (s) => ({ lo: s.min, hi: s.max });
export const ciText = (s, n) => { const ci = confidence(s, n);
  return ci ? `95% CI [${ci.lo.toFixed(2)}, ${ci.hi.toFixed(2)}]` : `95% CI: needs ≥ ${MIN_CI_SEEDS} seeds`; };

export function retentionTitle(title, cells) {
  const accuracies = cells.map(c => c?.metrics?.original_test_acc?.mean).filter(Number.isFinite);
  if (!accuracies.length) return title;
  const low = Math.min(...accuracies).toFixed(1), high = Math.max(...accuracies).toFixed(1);
  return `${title} (original test accuracy ${low === high ? low : `${low}–${high}`}%)`;
}

export function plotConfig(filename) {
  return { displaylogo: false, responsive: false,
    modeBarButtonsToRemove: ["zoom2d", "pan2d", "select2d", "lasso2d", "zoomIn2d", "zoomOut2d", "autoScale2d", "resetScale2d"],
    toImageButtonOptions: { format: "svg", filename } };
}

export function sortMethods(methods) {
  if (!state.plotSort) return;
  const { key, direction } = state.plotSort;
  methods.sort((a, b) => {
    const av = a.metrics[key]?.mean, bv = b.metrics[key]?.mean;
    if (!Number.isFinite(av)) return Number.isFinite(bv) ? 1 : 0;
    if (!Number.isFinite(bv)) return -1;
    return direction * (av - bv);
  });
}

export function metricHeading(key, title) {
  const order = state.plotSort?.key === key ? (state.plotSort.direction === 1 ? " ▲" : " ▼") : "";
  return { name: key, text: `<b>${title}${order}</b>`, captureevents: true };
}

export function bindMetricSort(plot, sortByAnnotation) {
  plot.removeListener("plotly_clickannotation", sortByAnnotation);
  plot.on("plotly_clickannotation", sortByAnnotation);
}

// The panels ticked under Plots (in grid order with ``ordered``); with none, a note in place of the plot.
export function tickedPanels() {
  const panels = studyPanels().filter(([key]) => !state.hiddenPanels.has(key));
  if (!panels.length) { Plotly.purge("plot"); $("plot").innerHTML = `<p class="note">No plot is ticked under Plots.</p>`; }
  return panels;
}

// ``columns``: [{ header, color, divider (x of a dotted line, or absent), slots: [{ m (has metrics and seeds, or null),
// tick, bottomTick, color, opacity, frame (outline width), hover(key, title) }] }]. Slots are drawn in the given order.
// ``o.line(column, key)``: an extra { y, line } per panel, or null.
export function drawGrid(panels, columns, o) {
  // A metric no slot has gets no row, so ticked but unrecorded metrics leave no blank band.
  panels = panels.filter(([key]) => columns.some(col => col.slots.some(s => s.m && s.m.metrics[key])));
  if (!panels.length) return;
  const GAP = 46, COL_GAP_PX = 36, nr = panels.length, nc = columns.length;
  const height = o.top + o.bottom + nr * o.panelH + (nr - 1) * GAP, inner = height - o.top - o.bottom;
  const width = Math.max($("plot").clientWidth || 900, o.colPx * nc + 60);
  // The gap is fixed in pixels; a fraction of the width would grow with the number of columns.
  const COL_GAP = COL_GAP_PX / (width - 60), colW = (1 - COL_GAP * (nc - 1)) / nc;
  // Value labels turn vertical where a bar is too narrow for them, and the y range leaves room above.
  const upright = columns.every(col => colW * (width - 60) / col.slots.length >= 34);
  const traces = [], annotations = [], shapes = [];
  const layout = { height, width, margin: { l: 44, r: 16, t: o.top, b: o.bottom }, showlegend: false, plot_bgcolor: "#fffaf5", paper_bgcolor: "#fffaf5",
                   font: { family: "Helvetica, Arial, sans-serif", size: 11 }, hovermode: "closest", bargap: 0.25 };
  const hline = (ax, y, line) => shapes.push({ type: "line", xref: "x" + ax + " domain", x0: 0, x1: 1, yref: "y" + ax,
                                               y0: y, y1: y, line });
  columns.forEach((col, c) => annotations.push({ text: col.header, xref: "paper", yref: "paper",
    x: c * (colW + COL_GAP) + colW / 2, y: 1, yshift: o.headerShift, xanchor: "center", yanchor: "bottom",
    showarrow: false, font: { size: 12, color: col.color } }));
  panels.forEach(([key, title, percent], row) => {
    const top = 1 - (row * (o.panelH + GAP)) / inner, bottom = top - o.panelH / inner;
    const has = (s) => s.m && s.m.metrics[key];
    const span = (s) => spanOf(s.m.metrics[key]);
    const mean = (s) => s.m.metrics[key].mean;
    // One y range per metric row, shared by every column, so the bars compare across columns too.
    const vals = columns.flatMap(col => col.slots.filter(has).flatMap(s => { const sp = span(s); return [sp.lo, sp.hi]; }));
    if (!vals.length) return;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (key === "acc_ret") { lo = Math.min(lo, state.data.retention_floor); hi = Math.max(hi, 100); }
    if (key === FLOPS_KEY) { lo = 0; hi = Math.max(hi, 1); }
    const pad = Math.max((hi - lo) * 0.15, key === FLOPS_KEY ? 0.05 : percent ? 1 : 5);
    // Retention keeps one fixed range on every dataset; other metrics fit their data, with headroom for labels.
    const yRange = key === "acc_ret" ? [...RETENTION_AXIS] : [Math.max(0, lo - pad), hi + pad * (upright ? 1.6 : 2.8)];
    columns.forEach((col, c) => {
      const idx = row * nc + c + 1, ax = idx === 1 ? "" : String(idx), x0 = c * (colW + COL_GAP);
      layout["xaxis" + ax] = { domain: [x0, x0 + colW], anchor: "y" + ax, range: [-0.6, col.slots.length - 0.4],
        tickvals: col.slots.map((_, i) => i), ticktext: col.slots.map(s => row === nr - 1 ? s.bottomTick : s.tick),
        tickfont: { size: 10 }, fixedrange: true, linecolor: "#444", ticks: "outside", ticklen: 3, zeroline: false };
      layout["yaxis" + ax] = { domain: [Math.max(0, bottom), Math.min(1, top)], anchor: "x" + ax, range: yRange,
        gridcolor: "#ececec", zeroline: false, linecolor: "#444", ticks: "outside", ticklen: 3, fixedrange: true, automargin: true };
      if (key === FLOPS_KEY) {
        layout["yaxis" + ax].ticksuffix = "×";
        hline(ax, 1, FLOPS_REFERENCE_LINE);
      }
      if (col.divider != null) {
        shapes.push({ type: "line", xref: "x" + ax, yref: "y" + ax + " domain",
                      x0: col.divider, x1: col.divider, y0: 0, y1: 1,
                      line: { color: "#888", width: 1, dash: "dot" } });
      }
      if (c === 0) {
        let name = title;
        if (key === "acc_ret") name = retentionTitle(name, columns.flatMap(column => column.slots.map(slot => slot.m)));
        const heading = o.sortByAnnotation ? metricHeading(key, name) : { text: `<b>${name}</b>` };
        annotations.push({ ...heading, xref: "paper", yref: "y" + ax + " domain", x: 0, y: 1,
                           xanchor: "left", yanchor: "bottom", yshift: 4, showarrow: false, font: { size: 12 } });
      }
      const extra = o.line(col, key);
      if (extra) hline(ax, extra.y, extra.line);
      if (key === "acc_ret") hline(ax, state.data.retention_floor, { color: "#b00020", width: 1, dash: "dot" });
      const pts = col.slots.map((s, i) => ({ ...s, i })).filter(has);
      if (!pts.length) return;
      const base = yRange[0], spans = pts.map(span);
      traces.push({
        type: "bar", xaxis: "x" + ax, yaxis: "y" + ax, x: pts.map(s => s.i), y: pts.map(s => mean(s) - base), base,
        marker: { color: pts.map(s => s.color), opacity: pts.map(s => s.opacity),
                  line: { color: "#000", width: pts.map(s => s.frame) } },
        error_y: { type: "data", symmetric: false, color: "#222", thickness: 1.1, width: 3,
                   array: pts.map((s, k) => Math.max(spans[k].hi - mean(s), 0)),
                   arrayminus: pts.map((s, k) => Math.max(mean(s) - Math.max(spans[k].lo, base), 0)) },
        hovertext: pts.map(s => s.hover(key, title)), hoverinfo: "text",
      });
      pts.forEach((s, k) => annotations.push({
        text: barNumber(mean(s), key), x: s.i, xref: "x" + ax, yref: "y" + ax,
        y: spans[k].hi, yanchor: "bottom", yshift: 2, textangle: upright ? 0 : -90, showarrow: false,
        font: { size: 9, color: "#111" } }));
    });
  });
  layout.annotations = annotations; layout.shapes = shapes;
  const drawn = Plotly.react("plot", traces, layout, plotConfig(o.filename));
  if (o.sortByAnnotation) drawn.then(plot => bindMetricSort(plot, o.sortByAnnotation));
}

export const statsText = (title, s, n) => `${metricName(title)}: ${s.mean.toFixed(2)} ± ${s.sd.toFixed(2)} ` +
  `(min ${s.min.toFixed(2)}, max ${s.max.toFixed(2)})<br>${ciText(s, n)}`;
