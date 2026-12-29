import { FLOPS_KEY, FLOPS_REFERENCE_LINE, FRAMED_RETENTION, H3_TITLE, metricName, PERCENT_TICKS, RETENTION_AXIS,
  RETENTION_STEP_ABOVE_100, ROUND_WEIGHTS } from "./config.mjs";
import { $, floorPct, isValid, onBackbone, state } from "./state.mjs";
import { MIXTURE_SHADES } from "./taxonomy.mjs";
import { colorFamily, groupColorOf, isLight, labelOf, methodShown, weightText } from "./methods.mjs";
import { barNumber, bindMetricSort, ciText, metricHeading, plotConfig, retentionTitle,
  sortMethods, spanOf, tickedPanels } from "./plot.mjs";
import { averagedText } from "./results.mjs";

function retentionY(v) {  // piecewise-linear retention axis (position in tick steps)
  const t = PERCENT_TICKS, last = t.length - 1;
  if (v <= t[0]) return (v - t[0]) / (t[1] - t[0]);
  if (v >= t[last]) return last + (v - t[last]) / RETENTION_STEP_ABOVE_100;
  for (let i = 1; i <= last; i++) if (v <= t[i]) return i - 1 + (v - t[i - 1]) / (t[i] - t[i - 1]);
}

export function renderBars(ds, bbName, sortByAnnotation) {
  const groups = Object.fromEntries(state.data.groups.map(g => [g.id, g]));
  // Keep faded methods to the right, including when sorting by a different metric.
  const below = (c) => !isValid(c);
  const shown = ds.cells.filter(c => methodShown(c, ds))
    .map(c => ({ ...c, label: labelOf(c) }));
  // Fixed-weight mixtures of one pair that end up next to each other are drawn as one bar: the first (highest H3)
  // weight's metrics, labelled "x + y" with every merged weight on a second line.
  const nameOf = (method) => (ds.cells.find(m => m.method === method && !m.weights) || {}).label || method;
  const pairOf = (c) => c.weights && c.components ? `${c.experiment}|${c.components.join("+")}` : null;
  // Weights below the retention floor merge only with each other, so a faded bar never stands for a passing weight.
  const cells = [];
  for (const c of shown) {
    const last = cells[cells.length - 1], pair = pairOf(c);
    if (last && pair && pair === pairOf(last) && below(c) === below(last)) last.merged.push(c);
    else cells.push({ ...c, merged: [c] });
  }
  sortMethods(cells);
  cells.sort((a, b) => below(a) - below(b));  // stable: each side keeps its H3 or metric order
  const invalid = shown.filter(c => c.failed).map(c => `${c.label} [${c.experiment}]: ${c.error}`);
  $("hidden").textContent = invalid.length ? "Failed runs (grey ✕) · " + invalid.join(" · ") : "";
  if (!cells.length) {
    Plotly.purge("plot");
    const anyOnBackbone = ds.cells.some(onBackbone) || ds.hidden.some(onBackbone);
    $("plot").innerHTML = `<p class="note">${!anyOnBackbone ? `The ticked experiments have no ${bbName} methods on this dataset.`
      : ds.cells.some(onBackbone) ? "Every family with results here is switched off."
      : `No method of this dataset has a round with ≥ ${floorPct()} validation retention yet.`}</p>`;
    return;
  }
  if ($("plot").querySelector("p.note")) $("plot").innerHTML = "";

  const panels = tickedPanels();
  if (!panels.length) return;
  const guides = state.study?.guides?.(ds) || [];  // models drawn as a line: [{ name, line, values: { metric: y } }]
  const n = cells.length;
  const colorOf = groupColorOf;
  const famLabel = (f) => (MIXTURE_SHADES.find(m => m.id === f) || {}).label || groups[f].label;
  const pointsByFamily = new Map();
  cells.forEach((c, i) => {
    const family = colorFamily(c);
    if (!pointsByFamily.has(family)) pointsByFamily.set(family, []);
    pointsByFamily.get(family).push([c, i]);
  });
  const legendOrder = state.data.groups.flatMap(g =>
    g.id === "mixture" ? [g.id, ...MIXTURE_SHADES.map(m => m.id)] : [g.id]);
  const PANEL_H = 190, GAP = 36, TOP = 72;
  const width = Math.max($("plot").clientWidth || 900, 44 * n + 110);
  const coverageTag = (c) => `${c.averaged.datasets.length}/${c.averaged.of} datasets${c.provisional ? "*" : ""}` +
    (c.averaged.below_floor ? `, ${c.averaged.below_floor} <${floorPct()}` : "");
  // Names only; the round, its α/β/γ and a mixture's weights are in the hover box.
  const tickText = cells.map(c => c.failed ? `${c.label} (INVALID: failed)`
    : c.averaged ? `${c.label} (${coverageTag(c)})`
    : `${c.label}${c.provisional ? "*" : ""}${c.below_floor ? ` (<${floorPct()})` : ""}`);
  // Vertical labels need room below the axis for the longest line.
  const longest = Math.max(...tickText.flatMap(t => t.split("<br>").map(line => line.length)));
  const BOTTOM = Math.max(200, Math.ceil(longest * 6.3 * Math.SQRT1_2) + 40);
  // H3 (drawn last) gets extra room above it for the band that sets it apart from the metrics it combines.
  const h3At = panels.findIndex(([key]) => key === "h3"), H3_SPACE = h3At > 0 ? 26 : 0;
  // Bar names go under the bottom panel, and under every fourth one in a study with a longer panel list of its own.
  const named = (p) => p === panels.length - 1 || (!!state.study?.panels && p % 4 === 3);
  const namesAbove = (p) => panels.slice(0, p).filter((_, i) => named(i)).length * BOTTOM;
  const height = TOP + BOTTOM + panels.length * PANEL_H + (panels.length - 1) * GAP + H3_SPACE + namesAbove(panels.length - 1);
  // Tick labels are vertical (-90°), so they stay over their bar: the left margin only holds the y tick labels.
  const marginLeft = 44;
  const inner = height - TOP - BOTTOM;
  const traces = [], annotations = [], shapes = [];
  const barWidth = n < 8 ? 0.35 : 0.72;  // set on the bars: Plotly widens them where only a few methods have a value
  const layout = {
    height, width, margin: { l: marginLeft, r: 16, t: TOP, b: BOTTOM },
    legend: { orientation: "h", x: 0, xanchor: "left", y: 1 + 30 / inner, yanchor: "bottom", font: { size: 11 },
              itemclick: false, itemdoubleclick: false },
    font: { family: "Helvetica, Arial, sans-serif", size: 11 }, plot_bgcolor: "#fffaf5", paper_bgcolor: "#fffaf5",
  };
  panels.forEach(([key, title, percent], p) => {
    const ax = p === 0 ? "" : String(p + 1);
    const top = 1 - (p * (PANEL_H + GAP) + (p >= h3At && h3At > 0 ? H3_SPACE : 0) + namesAbove(p)) / inner, bottom = top - PANEL_H / inner;
    const yaxis = { domain: [Math.max(0, bottom), Math.min(1, top)], gridcolor: "#ececec", zeroline: false,
                    linecolor: "#444", ticks: "outside", ticklen: 3, fixedrange: true, automargin: true };
    if (key === "h3" && p > 0) {  // H3 combines the panels above it: a tinted band and a thin rule set it apart
      const y = top + (GAP + H3_SPACE / 2 - 2) / inner;
      shapes.push({ type: "rect", xref: "paper", x0: -0.045, x1: 1.005, yref: "paper", y0: bottom - 4 / inner, y1: y,
                    fillcolor: "#f4f6fa", line: { width: 0 }, layer: "below" });
      shapes.push({ type: "line", xref: "paper", x0: -0.045, x1: 1.005, yref: "paper", y0: y, y1: y,
                    line: { color: "#9aa3b2", width: 1.2 } });
    }
    const isRet = key === "acc_ret";
    const tr = isRet ? retentionY : (v) => v;
    const base = isRet ? retentionY(RETENTION_AXIS[0]) : 0;
    let peak = 0;
    for (const c of cells) { const s = c.metrics[key]; if (s) peak = Math.max(peak, spanOf(s).hi); }
    if (isRet) {
      const ticks = PERCENT_TICKS.filter(t => t >= RETENTION_AXIS[0]);
      for (let t = 100 + RETENTION_STEP_ABOVE_100; t <= RETENTION_AXIS[1]; t += RETENTION_STEP_ABOVE_100) ticks.push(t);
      Object.assign(yaxis, { range: RETENTION_AXIS.map(retentionY), tickvals: ticks.map(retentionY), ticktext: ticks.map(String) });
      const floor = retentionY(state.data.retention_floor);
      shapes.push({ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y" + ax, y0: floor, y1: floor,
                    line: { color: "#444", width: 1, dash: "dash" } });
      shapes.push({ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y" + ax, y0: tr(100), y1: tr(100),
                    line: { color: "#444", width: 1.5, dash: "solid" } });
    } else if (percent) {
      Object.assign(yaxis, { range: [0, Math.max(100, 5 * Math.ceil(peak / 5))], dtick: 10 });
      for (const { values, line } of guides) {
        if (key in values) shapes.push({ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y" + ax, y0: values[key], y1: values[key], line });
      }
    } else {
      const ref = key === FLOPS_KEY ? 1 : key === "time_s" ? ds.reference_time_s : null;
      const top = Math.max(peak || 1, ref || 0) * 1.45;
      Object.assign(yaxis, { range: [0, top] });
      if (ref != null) {
        shapes.push({ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y" + ax, y0: ref, y1: ref,
                      line: key === FLOPS_KEY ? FLOPS_REFERENCE_LINE : { color: "#111", width: 1.5, dash: "solid" } });
      }
    }
    if (key === FLOPS_KEY) yaxis.ticksuffix = "×";
    layout["yaxis" + ax] = yaxis;
    // Each panel draws its own method axis line (labels only where named).
    layout["xaxis" + ax] = { anchor: "y" + ax, matches: p ? "x" : undefined, range: [-0.6, n - 0.4],
      tickvals: cells.map((_, i) => i), ticktext: tickText, ticklabeloverflow: "allow",
      showticklabels: named(p), tickangle: -90, fixedrange: true, linecolor: "#444",
      ticks: "outside", ticklen: 3, automargin: false };
    const heading = isRet ? retentionTitle(title, cells) : key === "h3" ? H3_TITLE : title;
    annotations.push({ ...metricHeading(key, heading), xref: "paper", yref: "paper", x: 0, y: yaxis.domain[1], xanchor: "left",
                       yanchor: "bottom", yshift: 4, showarrow: false, font: { size: 12 } });
    cells.forEach((c, i) => {  // methods whose every run failed keep their column: grey band, a cross, "invalid"
      if (!c.failed) return;
      shapes.push({ type: "rect", xref: "x" + ax, yref: "paper", x0: i - 0.4, x1: i + 0.4,
                    y0: yaxis.domain[0], y1: yaxis.domain[1], fillcolor: "#bbb", opacity: 0.25, line: { width: 0 } });
      annotations.push({ text: p === 0 ? "✕ invalid" : "✕", x: i, xref: "x" + ax, yref: "paper",
                         y: (yaxis.domain[0] + yaxis.domain[1]) / 2, showarrow: false, textangle: p === 0 ? -90 : 0,
                         font: { size: p === 0 ? 11 : 14, color: "#b00020" }, hovertext: `${c.label}: ${c.error}` });
    });
    for (const [fam, points] of pointsByFamily) {
      const pts = points.filter(([c]) => c.metrics[key]);
      if (!pts.length) continue;
      const y = [], err = [], errMinus = [], line = [], hover = [], opac = [];
      for (const [c] of pts) {
        const s = c.metrics[key], ty = tr(s.mean), span = spanOf(s);
        y.push(Math.max(ty - base, 0));
        err.push(Math.max(tr(span.hi) - ty, 0));
        errMinus.push(Math.max(ty - Math.max(tr(span.lo), base), 0));
        const ret = c.metrics.acc_ret;
        opac.push(below(c) ? 0.3 : 1);
        line.push(ret && ret.mean >= FRAMED_RETENTION ? 1.3 : 0);
        hover.push(`<b>${c.label}</b> · ${c.failed ? "invalid" : c.averaged ? "mean over datasets"
                     : `round ${c.round} (α/β/γ ${ROUND_WEIGHTS[c.round]})`}` +
                   `${c.provisional ? " (provisional)" : ""}` +
                   (c.weights && c.components
                     ? `<br>weights ${c.components.map(m => `${nameOf(m)} ${c.weights[m]}`).join(" · ")}` : "") +
                   `${c.below_floor ? ` · no round reached ${floorPct()} validation retention; best round shown` : ""}<br>` +
          `${metricName(title)}: ${s.mean.toFixed(2)} ± ${s.sd.toFixed(2)} (min ${s.min.toFixed(2)}, max ${s.max.toFixed(2)})<br>` +
          (c.averaged ? `${averagedText(c.averaged)}` +
                        `${c.averaged.below_floor ? `<br>${c.averaged.below_floor} not above ${floorPct()} test retention` : ""}<br>`
            : `${ciText(s, c.seeds.length)}<br>`) +
          (c.failed ? `every run failed: ${c.error}`  // failed runs keep only their train time
            : `${c.averaged ? "mean of the datasets'" : `seeds ${c.seeds.join(", ")} ·`} val. retention ` +
              `${c.validation_retention?.toFixed(1)}% · val. H3 ${c.validation_h3?.toFixed(1)}`) +
          (c.weights_tried > 1 ? `<br>best of ${c.weights_tried} weights by validation H3 (≥ ${floorPct()} val. retention)` : "") +
          (c.backbone !== "gcn" ? `<br>GNN model ${c.backbone}` : "") + `<br>experiment ${c.experiment}` +
          (c.merged.length > 1 ? "<br>merged weights (bar = the first): " + c.merged.map(m =>
            `${weightText(m)} r${m.round} ${metricName(title)} ${(m.metrics[key] || { mean: NaN }).mean.toFixed(1)}`).join(" · ") : ""));
      }
      traces.push({
        type: "bar", name: famLabel(fam), legendgroup: fam, legendrank: legendOrder.indexOf(fam),
        showlegend: false, xaxis: "x" + ax, yaxis: "y" + ax,
        x: pts.map(([, i]) => i), y, width: barWidth, base: isRet ? base : undefined,
        marker: { color: colorOf(pts[0][0]), opacity: opac,
                  line: { color: "#000", width: line } },
        error_y: { type: "data", symmetric: false, array: err, arrayminus: errMinus, color: "#222", thickness: 1.1, width: 3 },
        hovertext: hover, hoverinfo: "text",
      });
      for (const [c, i] of pts) {
        const s = c.metrics[key], span = spanOf(s);
        // Inside the bar (from its base) when the bar is tall enough for the label, as dataset_panels.py does.
        const barPx = (tr(s.mean) - base) / (yaxis.range[1] - yaxis.range[0]) * PANEL_H;
        const inside = percent && barPx >= 62;
        const dark = isLight(colorOf(c)) || below(c) || fam === "mixture:top_two";
        annotations.push({
          text: `${barNumber(s.mean, key)}±${barNumber(s.sd, key)}`, x: i, xref: "x" + ax, yref: "y" + ax, textangle: -90, showarrow: false,
          y: inside ? base : tr(span.hi), yanchor: "bottom", yshift: 3, xanchor: "center",
          bgcolor: inside && fam === "mixture:top_two" ? "rgba(255,255,255,0.85)" : "transparent",
          font: { size: 9, color: inside && !dark ? "#fff" : "#111" },
        });
      }
    }
  });
  // Legend-only entries for the guide lines and the frame.
  traces.push({ type: "scatter", mode: "lines", x: [null], y: [null], name: `${state.data.retention_floor}% retention`,
                line: { color: "#444", dash: "dash", width: 1 }, hoverinfo: "skip" });
  if (ds.reference_time_s != null) {
    traces.push({ type: "scatter", mode: "lines", x: [null], y: [null],
                  name: `reference (${ds.reference_time_s.toFixed(0)} s)`,
                  line: { color: "#111", dash: "solid", width: 1.5 }, hoverinfo: "skip" });
  }
  for (const { name, line } of guides) {
    traces.push({ type: "scatter", mode: "lines", x: [null], y: [null], name, line, hoverinfo: "skip" });
  }
  traces.push({ type: "bar", x: [null], y: [null], name: "retention ≥ 100% (framed)", hoverinfo: "skip",
                marker: { color: "#fff", line: { color: "#000", width: 1.3 } } });
  layout.annotations = annotations; layout.shapes = shapes;
  Plotly.react("plot", traces, layout, plotConfig(`${state.data.name}_${ds.name}`)).then(plot => bindMetricSort(plot, sortByAnnotation));
}
