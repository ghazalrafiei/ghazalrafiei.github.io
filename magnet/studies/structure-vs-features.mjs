import { COLORS } from "../dashboard/config.mjs";
import { $, datasetTitle, published } from "../dashboard/state.mjs";
import { loadPlotly } from "../dashboard/plot.mjs";

export async function loadStructureStudy({ table = false } = {}) {
  const status = $(table ? "datasetStructureStatus" : "structureStatus");
  const picker = $(table ? "datasetStructureMetric" : "structureMetric");
  const plot = $("structurePlot");
  const variants = [
    ["full", "Full", COLORS.structure.full],
    ["feature_only", "Feature-only", COLORS.structure.featureOnly],
    ["structure_only", "Structure-only", COLORS.structure.structureOnly],
  ];
  const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
  const summarize = values => {
    if (!values.length) return { mean: null, sd: null };
    const average = mean(values);
    const sd = values.length > 1
      ? Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1)) : null;
    return { mean: average, sd };
  };
  try {
    const response = await fetch(published ? new URL("../results.json", import.meta.url) : "/api/structure-ablation", { cache: "no-cache" });
    if (response.status === 404 && !published) throw new Error("restart the live monitor to enable this study");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const rows = published ? (payload.structure_ablation || []) : payload;
    if (!table) $("structureRefresh").hidden = published;
    if (!table && !rows.length) {
      status.textContent = "No original-model comparisons have been recorded yet.";
      return;
    }
    if (!table) await loadPlotly();
    const stats = new Map([...$("datasetStatsRows").rows].map(row => [row.dataset.dataset, row.cells]));
    const draw = () => {
      const metric = picker.value;
      const datasets = rows.map(row => {
        const runs = row.runs.filter(run => variants.every(([key]) => Number.isFinite(run.variants[key]?.[metric])));
        return { dataset: row.dataset, name: stats.get(row.dataset)?.[0].textContent || datasetTitle(row.dataset), runs,
          classes: row.runs[0]?.classes,
          scores: Object.fromEntries(variants.map(([key]) => [key, summarize(runs.map(run => run.variants[key][metric]))])),
          gap: summarize(runs.map(run => run.variants.full[metric] - run.variants.feature_only[metric])) };
      });
      const count = datasets.filter(row => row.runs.length).length;
      status.textContent = rows.length ? `${count}/${rows.length} datasets · Matched seeds`
        : "No original-model comparisons are available in this snapshot.";
      if (table) {
        const formatted = (score, unit) => {
          if (score.mean === null) return "—";
          return `${score.mean.toFixed(2)}${score.sd === null ? "" : ` ± ${score.sd.toFixed(2)}`}${unit}`;
        };
        $("datasetStructureRows").replaceChildren(...datasets.map(row => {
          const tr = document.createElement("tr");
          const th = document.createElement("th");
          th.scope = "row";
          th.textContent = row.name;
          tr.append(th);
          for (const value of [...variants.map(([key]) => formatted(row.scores[key], "%")),
                               formatted(row.gap, ""), row.runs.map(run => run.seed).join(", ") || "—"]) {
            tr.insertCell().textContent = value;
          }
          return tr;
        }));
        return;
      }
      status.textContent += " · Mean ± SD · Dashed = 1 / classes";
      const labels = variants.map(([, name]) => name);
      for (const row of datasets) {
        const classes = row.classes || Number(stats.get(row.dataset)?.[2].textContent);
        const chance = classes > 0 ? 100 / classes : null;
        let panel = $(`structure-panel-${row.dataset}`);
        if (!panel) {
          panel = document.createElement("article");
          panel.id = `structure-panel-${row.dataset}`;
          panel.className = "structure-panel";
          panel.innerHTML = '<header><h2></h2><span class="meta"></span></header><div></div>';
          panel.querySelector("h2").textContent = row.name;
          plot.append(panel);
          const chart = panel.lastElementChild;
          new ResizeObserver(() => {
            if (chart.layout && chart.layout.width !== chart.clientWidth) {
              Plotly.relayout(chart, { width: chart.clientWidth });
            }
          }).observe(chart);
        }
        const chart = panel.lastElementChild;
        panel.querySelector(".meta").textContent = chance === null ? "" : `Chance ${chance.toFixed(1)}%`;
        const trace = { type: "bar", x: labels, y: variants.map(([key]) => row.scores[key].mean),
          marker: { color: variants.map(([, , color]) => color) },
          error_y: { array: variants.map(([key]) => row.scores[key].sd ?? 0) },
          customdata: [row.gap.mean === null ? "" : `<br>Full − feature-only: ${row.gap.mean.toFixed(2)} pp`, "", ""],
          hovertemplate: `%{x}<br>%{y:.2f}%<br>Seeds ${row.runs.map(run => run.seed).join(", ")}%{customdata}<extra></extra>` };
        const shapes = chance === null ? [] : [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: chance, y1: chance,
          line: { color: "#344054", width: 1.5, dash: "dash" } }];
        const annotations = row.runs.length ? [] : [{ xref: "paper", yref: "paper", x: .5, y: .68,
          text: "Waiting for matched seeds", showarrow: false, font: { color: "#596579" } }];
        Plotly.react(chart, [trace], { width: chart.clientWidth, height: 240, margin: { t: 12, r: 8, b: 42, l: 42 },
          xaxis: { type: "category", categoryorder: "array", categoryarray: labels, tickangle: 0, fixedrange: true },
          yaxis: { range: [0, 100], ticksuffix: "%", dtick: 25, fixedrange: true }, shapes, annotations },
          { displayModeBar: false });
      }
    };
    picker.onchange = draw;
    draw();
  } catch (error) {
    status.textContent = `Study results unavailable (${error.message}).`;
  }
}
