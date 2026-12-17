import { $, correlationView, state } from "./state.mjs";

export function exportPlot(setStatus) {
  const plot = $("plot");
  const traces = plot.data?.filter(t => t.visible !== false && t.visible !== "legendonly")
    .map(t => t.legendgroup && t.xaxis === "x" ? { ...t, showlegend: true } : t);
  if (!traces?.length) { setStatus("Open a plot with results before exporting", true); return; }
  const title = document.createElement("h1");
  title.textContent = `${$("title").textContent} · ${$("resultContext").textContent}`;
  const figure = JSON.stringify({ traces, layout: plot.layout }).replace(/</g, "\\u003c");
  const table = document.body.classList.contains("weights") ? $("weightTable").outerHTML : "";
  const noteId = correlationView() ? "correlationNote" : document.body.classList.contains("weights") ? "weightNote"
    : document.body.classList.contains("roundsview") ? "roundNote" : "barNote";
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MAGNet results snapshot</title>
<script src="https://cdn.plot.ly/plotly-${Plotly.version}.min.js"><\/script>
<style>
body{margin:16px;font:14px/1.4 system-ui,sans-serif;color:#1d1d1f} h1{font-size:18px}
#plot,#weightTable{overflow-x:auto} .note,small{color:#555}
table{border-collapse:collapse;margin:8px 0 18px} caption{text-align:left;font-weight:700}
td,th{border-bottom:1px solid #ddd;padding:4px 8px;text-align:right;white-space:nowrap}
td:first-child,th:first-child{text-align:left} .up{background:#e3f1e0} .down{background:#f8e1e1}
</style>
${title.outerHTML}<small>Results snapshot · ${new Date().toISOString().slice(0, 10)} (UTC)</small>
<div id="plot"></div>${table}${$(noteId).outerHTML}
<script type="application/json" id="figure">${figure}<\/script>
<script>
const {traces,layout} = JSON.parse(document.getElementById('figure').textContent);
Plotly.newPlot('plot',traces,layout,{displaylogo:false});
<\/script></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `magnet-${state.dataset}-${correlationView() ? "gcn" : state.backbone}.html`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
