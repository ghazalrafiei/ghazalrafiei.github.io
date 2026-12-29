import { ALL_MIXTURES, FLOPS_KEY, FLOPS_REFERENCE_LINE, H3_TITLE,
  LEARNED_ATTENTION, STANDARD_SINGLE_GRIDS } from "../dashboard/config.mjs";
import { $, state } from "../dashboard/state.mjs";
import { categoryWinner } from "../dashboard/taxonomy.mjs";
import { groupColorOf, isLight, labelOf, methodShown } from "../dashboard/methods.mjs";
import { plotConfig, statsText, tickedPanels } from "../dashboard/plot.mjs";

// Subtask studies keep methods even before their subtasks/ results exist (note in the plot).
// Load only the grids that can contribute category winners / MODA ranks / related-work ranks —
// not every experiment (unknown arms used to crash the results API).
export const categorySubtasks = {
  id: "subtasks_categories",
  title: "Study 13 · Top of each category on subtasks",
  category: "Subtasks",
  summary: "k-class reuse · Best validation H3 per family",
  view: "subtasks", exps: STANDARD_SINGLE_GRIDS, scope: categoryWinner, taxonomy: true, allow: () => true, sortByH3: true,
  label: () => null,
};

export const topFiveSubtasks = {
  id: "subtasks_top5",
  title: "Study 14 · Top five on subtasks",
  category: "Subtasks",
  summary: "k-class reuse · MODA · Top 5 by test H3",
  view: "subtasks", exps: [...STANDARD_SINGLE_GRIDS, ...ALL_MIXTURES],
  allow: (c) => c.subtask_family === "MODA" && c.subtask_rank != null && c.subtask_rank < state.data.subtask_top,
  label: () => null,
};

export const relatedSubtasks = {
  id: "subtasks_related",
  title: "Study 16 · MODA vs related works on subtasks",
  category: "Subtasks",
  summary: "k-class reuse · Best test H3 per method family",
  view: "subtasks",
  exps: [...STANDARD_SINGLE_GRIDS, ...ALL_MIXTURES, "related_works", "related_works_reddit"],
  allow: (c) => c.subtask_rank === 0,
  label: (c) => c.subtask_family === "MODA" ? `MODA (${c.label})` : c.label,
};

export const allSubtasks = {
  id: "subtasks_all",
  title: "Study 19 · All subtask results",
  category: "Subtasks",
  summary: "k-class reuse · All methods · H3 rank",
  view: "subtasks",
  // No learned-weight (SWS) grids: drawnHere leaves their family out of every study.
  exps: [...STANDARD_SINGLE_GRIDS, ...ALL_MIXTURES, LEARNED_ATTENTION, "related_works", "related_works_reddit", "mwt_best"],
  allow: (c) => c.subtasks?.length > 0, label: () => null, sortByH3: true,
};

const SUBTASK_FAMILIES = ["GradSplitter", "INCITE", "MwT", "NeMo", "MODA"];
// Methods keep their family's color (groupColorOf); methods sharing one (e.g. the related works) differ by hatching.
const SUBTASK_PATTERNS = ["", "/", "x", ".", "\\", "+", "-", "|"];
const SIZE_TICKS = [1, 2.5, 5, 10, 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240];
const darker = (hex, f = 0.62) => "#" + [1, 3, 5].map(i =>
  Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, "0")).join("");
// A fixed-weight mixture as "x + y (w1/w2)" with its components' labels, like the H3 plot's merged pairs.
function subtaskLabel(c, ds) {
  if (!c.weights || !c.components) return labelOf(c);
  const name = (method) => [...ds.cells, ...ds.hidden].find(m => m.method === method && !m.weights)?.label || method;
  return `${c.components.map(name).join(" + ")} (${c.components.map(m => c.weights[m]).join("/")})`;
}
const barMarker = (c) => ({ color: c.color, line: { color: "#555", width: 0.6 },
  pattern: { shape: c.pattern, fillmode: "overlay", fgcolor: isLight(c.color) ? "#333" : "#fff", size: 6, solidity: 0.3 } });
export function renderSubtasks(ds, bbName) {
  $("weightTable").innerHTML = "";
  const related = state.study.id === "subtasks_related";
  const order = (c) => related ? SUBTASK_FAMILIES.indexOf(c.subtask_family) * 1000 + (c.subtask_rank ?? 999)
    : state.study.sortByH3 ? -(c.metrics.h3?.mean ?? -1)
    : (c.subtask_rank ?? 999);
  const shown = ds.cells.filter(c => methodShown(c, ds)).sort((a, b) => order(a) - order(b));
  const used = new Map();  // color -> methods drawn with it so far
  const methods = shown.filter(c => c.subtasks?.length).map(c => {
    const color = groupColorOf(c), n = used.get(color) || 0;
    used.set(color, n + 1);
    return { ...c, label: subtaskLabel(c, ds), color, pattern: SUBTASK_PATTERNS[n % SUBTASK_PATTERNS.length] };
  });
  const missing = shown.filter(c => !c.subtasks?.length).map(labelOf);
  const notes = [];
  if (missing.length) notes.push(`No subtask results yet for ${missing.join(", ")}.`);
  if (methods.some(c => c.subtask_family !== "MODA"))
    notes.push("Subtask FLOPs · MODA only");
  if (methods.some(c => c.subtasks.some(s => !s.acc_ret)))
    notes.push("Missing subtask reference · Retention and H3 unavailable");
  $("hidden").textContent = notes.join("  ");
  if (!methods.length) {
    Plotly.purge("plot");
    $("plot").innerHTML = `<p class="note">No ticked ${bbName} method has subtask results on this dataset yet.</p>`;
    return;
  }
  if ($("plot").querySelector("p.note")) $("plot").innerHTML = "";
  const ks = [...new Set(methods.flatMap(c => c.subtasks.map(s => s.k)))].sort((a, b) => a - b);
  const kText = ks.map(k => `${k}-class`);
  const perK = (c, k, key) => c.subtasks.find(s => s.k === k)?.[key] || null;
  // One order per subtask, by that subtask's H3. A shared order leaves a tall bar on the right whenever a
  // smaller subtask ranks methods differently from the full composition.
  const bySubtaskH3 = !!state.study.sortByH3;
  const n = methods.length;
  const GROUP_GAP = 1.4;
  const xIn = (k, index) => ks.indexOf(k) * (n + GROUP_GAP) + index;
  const rankAt = new Map(bySubtaskH3 ? ks.map(k => {
    const order = methods.slice().sort((a, b) => (perK(b, k, "h3")?.mean ?? -Infinity) - (perK(a, k, "h3")?.mean ?? -Infinity)
      || a.label.localeCompare(b.label));
    return [k, new Map(order.map((c, i) => [c, i]))];
  }) : []);
  const xFor = (c, k) => bySubtaskH3 ? xIn(k, rankAt.get(k).get(c)) : kText[ks.indexOf(k)];
  const groupX = bySubtaskH3 ? ks.map(k => xIn(k, (n - 1) / 2)) : kText;
  // Rows: reuse accuracy with the original model (MODA's figure a), then every ticked plot of the other studies.
  // Train time, training FLOPs, module compression and overlap do not depend on k: every subtask shows the run's value.
  const SAME = "  ·  the same for every subtask";
  const rows = [{ key: "acc", title: "Reuse accuracy (%) ↑", value: (c, k) => perK(c, k, "acc") },
    ...tickedPanels().map(([key, title]) => ({
      key, title: key === "model_compression" ? "Composed model size (bars) and FLOPs (curves), % of the original ↓  ·  log scale"
        : ["time_s", FLOPS_KEY, "compression", "overlap"].includes(key) ? title + SAME : key === "h3" ? H3_TITLE : title,
      value: ["acc_ret", "h3"].includes(key) ? (c, k) => perK(c, k, key)
        : key === "model_compression" ? (c, k) => perK(c, k, "size") : (c) => c.metrics[key] || null }))];
  const PANEL_H = 190, GAP = 52, TOP = 96, BOTTOM = 70;
  const height = TOP + BOTTOM + rows.length * PANEL_H + (rows.length - 1) * GAP, inner = height - TOP - BOTTOM;
  const traces = [], annotations = [], shapes = [];
  const layout = { height, width: Math.max($("plot").clientWidth || 900, (bySubtaskH3 ? 16 * n : 120) * ks.length + 140), barmode: "group",
    bargap: 0.22, bargroupgap: 0.04, margin: { l: 64, r: 16, t: TOP, b: BOTTOM }, plot_bgcolor: "#fffaf5", paper_bgcolor: "#fffaf5",
    hovermode: "closest", font: { family: "Helvetica, Arial, sans-serif", size: 11 },
    // Above the first row's title.
    legend: { orientation: "h", x: 0, y: 1 + 30 / (height - TOP - BOTTOM), yanchor: "bottom", font: { size: 11 } } };
  const seedsAt = (c, k) => c.subtasks.find(s => s.k === k)?.n;
  rows.forEach((row, r) => {
    const ax = r === 0 ? "" : String(r + 1), top = 1 - (r * (PANEL_H + GAP)) / inner, bottom = top - PANEL_H / inner;
    const log = row.key === "model_compression";
    const values = methods.flatMap(c => ks.flatMap(k => { const v = row.value(c, k); return v ? [v.min, v.max] : []; }));
    if (log) values.push(...methods.flatMap(c => ks.map(k => perK(c, k, "flops")?.mean)).filter(v => v > 0));
    if (row.key === "acc_ret") values.push(...ks.map(k => 100 / k));
    let lo = Math.min(...values), hi = Math.max(...values);
    if (row.key === "acc_ret") { lo = Math.min(lo, state.data.retention_floor); hi = Math.max(hi, 100); }
    if (row.key === FLOPS_KEY) { lo = 0; hi = Math.max(hi, 1); }
    const percent = row.key !== "time_s" && row.key !== FLOPS_KEY;
    const pad = Math.max((hi - lo) * 0.12, percent ? 1 : 0.05);
    const yaxis = { domain: [Math.max(0, bottom), Math.min(1, top)], anchor: "x" + ax, gridcolor: "#ececec", zeroline: false,
      linecolor: "#444", ticks: "outside", ticklen: 3, fixedrange: true, automargin: true };
    if (log) {
      const floor = Math.min(...values.filter(v => v > 0)) / 1.6, ceil = hi * 1.6;
      let tickvals = SIZE_TICKS.filter(v => v >= floor && v <= ceil);
      // A narrow range (every size near 100%) gets every 10% instead of MODA's doubling ticks.
      if (tickvals.length < 3) tickvals = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 150, 200].filter(v => v >= floor && v <= ceil);
      Object.assign(yaxis, { type: "log", range: [Math.log10(floor), Math.log10(ceil)], tickvals });
    } else {
      yaxis.range = [row.key === "acc" ? 0 : Math.max(0, lo - pad), row.key === "acc" ? 100 : hi + pad];
    }
    layout["yaxis" + ax] = yaxis;
    layout["xaxis" + ax] = { domain: [0, 1], anchor: "y" + ax, linecolor: "#444", ticks: "outside", ticklen: 3,
      fixedrange: true, tickfont: { size: 10 },
      ...(bySubtaskH3 ? { type: "linear", tickmode: "array", tickvals: groupX, ticktext: kText,
                          range: [-0.6, xIn(ks[ks.length - 1], n - 1) + 0.6] }
                      : { type: "category" }),
      ...(r === rows.length - 1 ? { title: { text: "<b>Sub-task type</b>", standoff: 6 } } : {}) };
    annotations.push({ text: `<b>${row.title}</b>`, xref: "paper", yref: "y" + ax + " domain", x: 0, y: 1,
      xanchor: "left", yanchor: "bottom", yshift: 4, showarrow: false, font: { size: 12 } });
    const hline = (y, line) => shapes.push({ type: "line", xref: "x" + ax + " domain", x0: 0, x1: 1, yref: "y" + ax,
                                             y0: y, y1: y, line });
    if (row.key === "acc_ret") hline(state.data.retention_floor, { color: "#b00020", width: 1, dash: "dot" });
    if (row.key === FLOPS_KEY) hline(1, FLOPS_REFERENCE_LINE);
    for (const c of methods) {
      const stats = ks.map(k => row.value(c, k)), base = log ? 0 : yaxis.range[0];
      traces.push({ type: "bar", name: c.label, legendgroup: c.label, showlegend: r === 0, xaxis: "x" + ax, yaxis: "y" + ax,
        x: ks.map(k => xFor(c, k)), y: stats.map(s => s ? (log ? s.mean : s.mean - base) : null),
        ...(bySubtaskH3 ? { width: 0.72 } : {}), ...(log ? {} : { base }),
        marker: barMarker(c), hoverinfo: "text",
        hovertext: stats.map((s, i) => s ? `<b>${c.label}</b> · ${kText[i]} (r${c.round})<br>` +
          statsText(row.title.split("  ·")[0], s, seedsAt(c, ks[i]) || c.seeds.length) : ""),
        error_y: { type: "data", symmetric: false, color: "#222", thickness: 1, width: 2,
          array: stats.map(s => s ? s.max - s.mean : 0), arrayminus: stats.map(s => s ? s.mean - Math.max(s.min, base) : 0) } });
    }
    if (row.key === "acc_ret") {
      traces.push({ type: "scatter", mode: "lines+markers", name: "Chance accuracy (100/k)", xaxis: "x" + ax,
        yaxis: "y" + ax, x: groupX, y: ks.map(k => 100 / k), hoverinfo: "text",
        hovertext: ks.map(k => `${k}-class uniform-guess chance: ${(100 / k).toFixed(1)}%`),
        line: { color: "#333", dash: "dash", width: 1.5 },
        marker: { symbol: "circle", size: 7, color: "#333", line: { color: "#fff", width: 1 } } });
    }
    if (row.key === "acc") {
      // The original model on the same subtasks: the related works' shared original model, else the standard
      // reference the first MODA method's retention divides by.
      const source = methods.find(c => c.subtask_family !== "MODA") || methods[0];
      const name = source.subtask_family !== "MODA" ? "Original model" : "Reference model";
      traces.push({ type: "scatter", mode: "lines+markers", name, x: groupX, xaxis: "x" + ax, yaxis: "y" + ax,
        y: ks.map(k => perK(source, k, "ref_acc")?.mean ?? null), hoverinfo: "text",
        hovertext: ks.map((k, i) => { const s = perK(source, k, "ref_acc");
          return s ? `<b>${name}</b> · ${kText[i]}<br>${statsText("Accuracy", s, seedsAt(source, k))}` : ""; }),
        line: { color: "#444", dash: "dash", width: 1.4 }, marker: { symbol: "diamond", size: 9, color: "#444" } });
    }
    if (log) for (const c of methods) {
      if (!ks.some(k => perK(c, k, "flops"))) continue;
      traces.push({ type: "scatter", mode: "lines+markers", name: `${c.label} FLOPs`, legendgroup: c.label, showlegend: false,
        x: ks.map(k => xFor(c, k)), xaxis: "x" + ax, yaxis: "y" + ax, y: ks.map(k => perK(c, k, "flops")?.mean ?? null), hoverinfo: "text",
        hovertext: ks.map((k, i) => { const s = perK(c, k, "flops");
          return s ? `<b>${c.label}</b> · ${kText[i]}<br>${statsText("Composed FLOPs (%)", s, seedsAt(c, k))}` : ""; }),
        line: { color: darker(c.color), dash: "dash", width: 1.4 }, marker: { symbol: "circle", size: 6, color: darker(c.color) } });
    }
  });
  layout.annotations = annotations; layout.shapes = shapes;
  Plotly.react("plot", traces, layout, plotConfig(`${state.study.id}_${ds.name}_${state.backbone}`));
}
