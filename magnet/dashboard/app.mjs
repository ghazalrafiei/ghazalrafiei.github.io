import { ALL_ROUND_IDS, PANELS, POLL_MS } from "./config.mjs";
import { $, correlationView, experimentLabel, listed, published, state, store } from "./state.mjs";
import { bindSidebarResize, loadColors, saveColors, renderExperiments, renderMethods, renderPanelChoice,
  renderRounds, renderSidebar, syncFloor } from "./sidebar.mjs";
import { renderLanding, restoreLandingSpot } from "./landing.mjs";
import { methodKey } from "./methods.mjs";
import { AVERAGE_DATASET, prepareResults, snapshotExperiment } from "./results.mjs";
import { loadPlotly, plotConfig } from "./plot.mjs";
import { renderBars } from "./bars.mjs";
import { exportPlot } from "./export-plot.mjs";
import { studyById } from "../studies/index.mjs";
import { renderWeights } from "../studies/mixtures.mjs";
import { renderRoundView } from "../studies/structural-signatures.mjs";
import { renderSubtasks } from "../studies/subtasks.mjs";
import { loadWins, renderRanking } from "../studies/ranking.mjs";
import { loadStructureStudy } from "../studies/structure-vs-features.mjs";

let correlationStudy;
let snapshot;
let resultsRequest = 0;

function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  return { exp: p.get("exp"), ds: p.get("ds"), bb: p.get("bb"), rounds: p.get("rounds"),
           study: p.get("study"), hiddenGroups: p.getAll("hideFamily"), methodOn: p.getAll("showMethod"),
           methodOff: p.getAll("hideMethod"), floor: p.get("floor") };
}
function applyHashFilters(hash) {
  state.hiddenGroups = new Set(hash?.hiddenGroups);
  state.methodOn = new Set(hash?.methodOn);
  state.methodOff = new Set(hash?.methodOff);
}
const allRounds = () => ALL_ROUND_IDS.every(r => state.rounds.includes(r));
// Links stay short: a study's own experiment list is left out, and "name*" stands for an experiment and all
// its shards (name_s41a, name_s41a0, ...) when every one of them is ticked.
const shardBase = (name) => name.replace(/_s\d+[a-z]?\d*$/, "");
const inGroup = (name, base) => name === base || name.startsWith(base + "_");
const studyDefault = (st) => { const names = listed().map(e => e.name); return (st.exps || names).filter(n => names.includes(n)); };
function packExps(names) {
  const chosen = new Set(names), available = state.experiments.map(e => e.name), out = [], done = new Set();
  for (const name of names) {
    const base = shardBase(name);
    const group = available.filter(n => inGroup(n, base));
    if (group.length > 1 && group.every(n => chosen.has(n))) {
      if (!done.has(base)) { out.push(base + "*"); done.add(base); }
    } else out.push(name);
  }
  // Drop entries a wider "name*" already covers (standard_singles* covers standard_singles_cifar*).
  const stars = out.filter(item => item.endsWith("*")).map(item => item.slice(0, -1));
  return out.filter(item => !stars.some(base => base !== item.replace(/\*$/, "") &&
                                                inGroup(item.replace(/\*$/, ""), base))).join(",");
}
function unpackExps(text) {
  const available = state.experiments.map(e => e.name);
  return [...new Set(String(text || "").split(",").filter(Boolean).flatMap(item =>
    item.endsWith("*") ? available.filter(n => inGroup(n, item.slice(0, -1))) : [item]))];
}
const sameSet = (a, b) => a.length === b.length && a.every(n => b.includes(n));
function hashFor(ds) {
  const exp = state.study && !correlationView() && sameSet(state.exps, studyDefault(state.study)) ? null : packExps(state.exps);
  const params = new URLSearchParams({
    ...(state.study ? { study: state.study.id } : {}), ...(exp === null ? {} : { exp }), ds: ds || "",
    bb: correlationView() ? "gcn" : state.backbone,
  });
  if (!allRounds() || state.study?.rounds) params.set("rounds", state.rounds.join(","));
  if (state.floor !== null) params.set("floor", state.floor);
  for (const group of state.hiddenGroups) params.append("hideFamily", group);
  for (const method of state.methodOn) params.append("showMethod", method);
  for (const method of state.methodOff) params.append("hideMethod", method);
  return "#" + params.toString();
}
function writeHash() { const h = hashFor(state.dataset); if (location.hash !== h) history.replaceState(null, "", h); }

async function loadExperiments() {
  let body = snapshot;
  if (!published) {
    const response = await fetch("/api/experiments", { cache: "no-cache" });
    if (!response.ok) throw new Error(`Experiments could not load (HTTP ${response.status})`);
    body = await response.json();
  }
  state.experiments = body.experiments;
  state.datasets = body.datasets;
  renderExperiments(selectExperiments);
  if (body.error) setStatus(body.error, true);
  if (!body.experiments.length) setStatus("No halving experiment has an output folder yet.", true);
}

async function fetchExperiment(force) {
  const request = ++resultsRequest;
  let source = "Results";
  try {
    if (!state.exps.length) {
      state.data = null; window.Plotly?.purge("plot"); $("datasets").innerHTML = ""; $("hidden").textContent = "";
      $("title").textContent = "Tick an experiment"; $("resultContext").textContent = "";
      $("plot").innerHTML = ""; setStatus(); return;
    }
    setStatus("Loading…");
    if (correlationView() && !correlationStudy) {
      source = "Correlation assets";
      const [{ renderCorrelation }, response] = await Promise.all([
        import("../studies/correlation.mjs"), fetch(new URL("../studies/correlation.json", import.meta.url), { cache: "no-cache" }),
      ]);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      correlationStudy = { renderCorrelation, data: await response.json() };
    }
    if (request !== resultsRequest) return;
    source = "Results";
    if (published) {
      await loadPlotly();
      if (request !== resultsRequest) return;
      state.seeds = "finished";
      if (!Object.hasOwn(snapshot.results[state.exps[0]][state.seeds], state.rounds.join(","))) {
        state.rounds = state.study?.rounds || ALL_ROUND_IDS;
      }
      state.data = prepareResults(snapshotExperiment(snapshot, state.exps, state.seeds, state.rounds), state.study);
      render();
      return;
    }
    // On a cold All experiments request, draw the selected dataset while the full grid loads.
    const preview = force && !state.fresh && state.study?.id === "all" && state.dataset !== AVERAGE_DATASET
      ? state.dataset || state.datasets[0]?.name : null;
    const url = `/api/experiment?name=${encodeURIComponent(state.exps.join(","))}&seeds=${state.seeds}` +
      (allRounds() ? "" : `&rounds=${state.rounds.join(",")}`) +
      (state.study?.view === "rounds" ? "&by_round=1" : "") +
      (state.study?.view === "subtasks" ? "&subtasks=1" : "") +
      (state.floor === null ? "" : `&floor=${state.floor}`) +
      (state.fresh ? "&fresh=1" : "");  // Refresh: the server rebuilds now instead of answering its stored copy
    state.fresh = false;
    const headers = (!force && state.etag && state.etagUrl === url) ? { "If-None-Match": state.etag } : {};
    const firstUrl = preview ? url + "&preview=" + encodeURIComponent(preview) : url;
    let [response] = await Promise.all([fetch(firstUrl, { headers, cache: "no-cache" }), loadPlotly()]);
    if (request !== resultsRequest) return;
    state.fetchedAt = new Date();
    if (response.status === 304) { setStatus(); return; }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    let payload = await response.json();
    if (request !== resultsRequest) return;
    const drewPreview = payload.preview;
    if (drewPreview) {
      state.data = prepareResults(payload, state.study);
      state.etag = null;
      render();
      response = await fetch(url, { cache: "no-cache" });
      if (request !== resultsRequest) return;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      payload = await response.json();
      if (request !== resultsRequest) return;
      state.fetchedAt = new Date();
    }
    const data = prepareResults(payload, state.study);
    if (request !== resultsRequest) return;
    const previous = state.data?.datasets.find(d => d.name === state.dataset);
    const current = data.datasets.find(d => d.name === state.dataset);
    const unchanged = (!force || drewPreview) && state.data?.name === data.name && previous && current &&
      JSON.stringify(previous) === JSON.stringify(current);
    state.etag = response.headers.get("ETag"); state.etagUrl = url;
    state.data = data;
    if (unchanged) { renderSidebar(hashFor, render, setStatus); renderRounds(setRounds); setStatus(); }
    else render();
  } catch (error) {
    if (request === resultsRequest) setStatus(`${source} could not load (${error.message})`, true);
  }
}

function setStatus(msg, bad) {
  const alert = $("pageError");
  alert.textContent = bad ? msg : "";
  alert.hidden = !bad;
  const status = $("status");
  status.toggleAttribute("data-loading", msg === "Loading…" && !bad);
  if (bad) { status.textContent = ""; return; }
  const t = state.fetchedAt ? state.fetchedAt.toLocaleTimeString() : "–";
  status.textContent = msg || (state.data?.preview ? "Loading remaining datasets…" :
    published ? $("snapshotDate").textContent : `checked ${t} · next check in 2 min`);
}
window.addEventListener("error", event => {
  if (event.message) setStatus(event.message, true);
});
window.addEventListener("unhandledrejection", event => {
  setStatus(event.reason?.message || String(event.reason), true);
});

function setRounds(rounds) {
  state.rounds = [...new Set(rounds)].sort((a, b) => a - b);
  store.set("rounds", state.rounds); state.etag = null; writeHash(); renderRounds(setRounds); fetchExperiment(true);
}
function setFloor(floor) {
  state.floor = floor; store.set("floor", floor); state.etag = null; writeHash(); fetchExperiment(true);
}

function showLanding() {
  ++resultsRequest;
  state.study = null; document.body.classList.add("landing");
  if ($("status").hasAttribute("data-loading")) setStatus();
  history.replaceState(null, "", location.pathname); document.title = "MagNet Studies";
  restoreLandingSpot(true);
}
async function openStudy(id, fromHash) {
  const st = studyById(id) || studyById("all");
  state.study = st; state.dataset = fromHash?.ds || null;
  applyHashFilters(fromHash);
  document.body.classList.remove("landing");
  if (!fromHash || !fromHash.rounds) { state.rounds = st.rounds ? [...st.rounds] : [...ALL_ROUND_IDS]; renderRounds(setRounds); }
  if (st.view === "ranking") void loadWins(snapshot);
  const exps = !correlationView() && fromHash && fromHash.exp ? unpackExps(fromHash.exp) : studyDefault(st);
  await selectExperiments(exps.length ? exps : defaultExperiments());
}

function render() {
  if (!state.data || !window.Plotly || document.body.classList.contains("landing")) return;
  if (!state.data.datasets.some(d => d.name === state.dataset)) state.dataset = state.data.datasets[0]?.name;
  if (!state.dataset) { Plotly.purge("plot"); setStatus("No datasets are available for this selection", true); return; }
  writeHash();
  renderSidebar(hashFor, render, setStatus);
  renderRounds(setRounds);
  syncFloor();
  const ds = state.data.datasets.find(d => d.name === state.dataset);
  const bbName = correlationView() ? "GCN" :
    { gcn: "GCN", gat: "GAT", gin: "GIN", graphsage: "GraphSAGE" }[state.backbone] || state.backbone;
  const plotTitle = state.study?.plotTitle || state.study?.title ||
    (state.exps.length === 1 ? experimentLabel(state.exps[0]) : "Selected experiments");
  // Study 20's tables cover every dataset, so it names none.
  const allDatasets = state.study?.view === "ranking";
  $("title").textContent = allDatasets ? "All datasets" : ds.title;
  $("resultContext").textContent = `${bbName} · ${plotTitle} · ${state.exps.length} experiment${state.exps.length === 1 ? "" : "s"}`;
  document.title = `${allDatasets ? "All datasets" : ds.title} · ${plotTitle} — MAGNet live`;
  setStatus();
  $("studyNote").innerHTML = state.study && state.study.id !== "all"
    ? `<b>${state.study.title}</b> · ${state.study.summary}${state.study.note ? `<br>${state.study.note}` : ""}` : "";
  document.body.classList.toggle("correlation", correlationView());
  const weightsView = !!(state.study && state.study.view === "weights");
  document.body.classList.toggle("weights", weightsView);
  const roundView = !!(state.study && state.study.view === "rounds");
  document.body.classList.toggle("roundsview", roundView);
  const subtaskView = state.study?.view === "subtasks";
  document.body.classList.toggle("subtasksview", subtaskView);
  const rankingView = state.study?.view === "ranking";
  document.body.classList.toggle("rankingview", rankingView);
  $("sortControl").hidden = weightsView || subtaskView || rankingView || correlationView();
  $("sortMetric").value = state.plotSort?.key || "";
  if (correlationView()) return correlationStudy?.renderCorrelation(ds, {
    data: correlationStudy.data, plot: $("plot"), notice: $("hidden"), config: plotConfig(`correlation_${ds.name}_gcn`),
  });
  renderMethods(ds, render);
  if (weightsView) return renderWeights(ds, bbName);
  if (roundView) return renderRoundView(ds, bbName, sortByAnnotation);
  if (subtaskView) return renderSubtasks(ds, bbName);
  if (rankingView) return renderRanking();
  renderBars(ds, bbName, sortByAnnotation);
}

function setMetricSort(key) {
  const metric = PANELS.find(([id]) => id === key);
  const direction = state.plotSort?.key === key ? -state.plotSort.direction : metric?.[1].endsWith("↓") ? 1 : -1;
  state.plotSort = metric ? { key, direction } : null;
  render();
}

function sortByAnnotation(event) {
  if (event.annotation.captureevents && event.annotation.name) setMetricSort(event.annotation.name);
}

// ---- wiring -------------------------------------------------------------------------------
async function selectExperiments(names) {
  // A saved link can refer to a study that is no longer in the current results.
  const available = new Set(state.experiments.map(exp => exp.name));
  const selected = names.filter(name => available.has(name));
  state.exps = names.length && !selected.length ? defaultExperiments([]) : selected;
  if (!correlationView()) store.set("exps." + state.backbone, state.exps);
  state.etag = null; renderExperiments(selectExperiments); writeHash();
  await fetchExperiment(true);
}
function defaultExperiments(wanted) {
  // The ticks kept for this backbone, else its most recent experiment.
  const names = listed().filter(e => (e.backbones || ["gcn"]).includes(state.backbone)).map(e => e.name);
  const kept = (wanted || store.get("exps." + state.backbone, [])).filter(n => names.includes(n));
  return kept.length ? kept : names.slice(0, 1);
}
function syncBackbone() { for (const r of document.querySelectorAll('input[name="backbone"]')) r.checked = r.value === state.backbone; }
for (const r of document.querySelectorAll('input[name="backbone"]')) {
  r.onchange = () => { state.backbone = r.value; store.set("backbone", r.value); state.dataset = null;
                       selectExperiments(defaultExperiments()); };
}
$("refresh").onclick = async () => {
  setStatus("Loading…");
  state.fresh = true;
  await loadExperiments();
  if (state.study?.view === "ranking") void loadWins(snapshot);
  await selectExperiments(state.exps);
};
for (const [key, title] of PANELS) $("sortMetric").add(new Option(title, key));
$("sortMetric").onchange = (event) => setMetricSort(event.target.value);
$("snapshot").onclick = () => exportPlot(setStatus);
$("showAll").checked = state.showAll;
$("showAll").onchange = (ev) => {
  state.showAll = ev.target.checked; store.set("showAll", state.showAll);
  const keep = state.exps.filter(n => listed().some(e => e.name === n));  // untick hidden experiments
  if (keep.length !== state.exps.length) selectExperiments(keep.length ? keep : defaultExperiments()); else renderExperiments(selectExperiments);
};
$("roundsAll").onclick = () => setRounds(ALL_ROUND_IDS);
$("home").onclick = () => showLanding();
$("reset").onclick = async () => {
  state.plotSort = null;
  state.showAll = $("showAll").checked = false;
  state.backbone = "gcn";
  state.rounds = [...(state.study?.rounds || ALL_ROUND_IDS)];
  state.floor = null;
  state.hiddenPanels.clear();
  applyHashFilters();
  store.set("showAll", false);
  store.set("backbone", state.backbone);
  store.set("rounds", state.rounds);
  store.set("floor", null);
  store.set("hiddenPanels", []);
  syncBackbone(); renderPanelChoice(render); renderRounds(setRounds);
  if (document.body.classList.contains("landing")) return;
  if (state.study) await openStudy(state.study.id, { ds: state.dataset });
  else await selectExperiments(defaultExperiments([]));
};
const currentCells = () => (state.data && state.data.datasets.find(d => d.name === state.dataset) || { cells: [] }).cells;
$("methAll").onclick = () => { state.methodOff.clear(); currentCells().forEach(c => state.methodOn.add(methodKey(c))); render(); };
$("methNone").onclick = () => { state.methodOn.clear(); currentCells().forEach(c => state.methodOff.add(methodKey(c))); render(); };
$("methStudy").onclick = () => { state.methodOn.clear(); state.methodOff.clear(); render(); };
$("roundsHalving").onclick = () => setRounds([0, 1, 2, 3, 4]);
$("roundsFirst").onclick = () => setRounds([0]);
$("floor").onchange = (ev) => {
  const floor = Number(ev.target.value);
  if (ev.target.value === "" || !(floor >= 0 && floor <= 100)) { syncFloor(); return; }
  setFloor(floor);
};
$("floorDefault").onclick = () => { $("floor").blur(); setFloor(null); };
$("famAll").onclick = () => { state.hiddenGroups.clear(); render(); };
$("famColors").onclick = () => { state.colors = {}; saveColors(setStatus); render(); };
$("famNone").onclick = () => {
  state.data.groups.forEach(g => state.hiddenGroups.add(g.id)); render();
};
window.addEventListener("hashchange", () => {
  if (document.documentElement.classList.contains("dataset-view")) return;
  const h = readHash();
  if (!h.study && h.exp === null) { showLanding(); return; }
  const rounds = h.rounds ? h.rounds.split(",").map(Number) : ALL_ROUND_IDS;
  const roundsChanged = rounds.join(",") !== state.rounds.join(",");
  state.rounds = rounds;
  const floor = published || h.floor === null ? null : Number(h.floor);
  const floorChanged = floor !== state.floor;
  state.floor = floor;
  if (h.bb && h.study !== "correlation") { state.backbone = h.bb; syncBackbone(); }
  if (h.study && (h.study !== state.study?.id || document.body.classList.contains("landing"))) {
    openStudy(h.study, h); return;
  }
  const viewChanged = !!state.study && !h.study;
  if (viewChanged) state.study = null;
  document.body.classList.remove("landing");
  applyHashFilters(h);
  state.dataset = h.ds;
  if (h.exp !== null && !sameSet(unpackExps(h.exp), state.exps)) selectExperiments(unpackExps(h.exp));
  else if (viewChanged || roundsChanged || floorChanged) fetchExperiment(true);
  else render();
});
bindSidebarResize(render);

function renderInputActivation() {
  for (const panel of document.querySelectorAll("#inputActivation figure")) {
    const groups = JSON.parse(panel.dataset.rates);
    const step = 468 / groups.length;
    const width = Math.min(66, step * 0.65);
    const grid = [0, 25, 50, 75, 100].map(tick => {
      const y = 190 - tick * 1.55;
      return `<line x1="49" x2="517" y1="${y}" y2="${y}"/>` +
        `<text x="42" y="${y + 4}" text-anchor="end">${tick}%</text>`;
    });
    const bars = groups.map(([lo, hi, n, percent], i) => {
      const size = lo === hi ? lo : lo + "–" + hi;
      const x = 49 + step * (i + 0.5), height = percent * 1.55;
      const label = Number(percent.toFixed(1)) + "%";
      return `<g><title>${size} nodes · ${n.toLocaleString("en-US")} graphs · ${label} active</title>` +
        `<rect x="${x - width / 2}" y="${190 - height}" width="${width}" height="${height}"/>` +
        `<text class="rate" x="${x}" y="${182 - height}">${label}</text>` +
        `<text x="${x}" y="209">${size}</text></g>`;
    });
    panel.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 540 240" role="img" text-anchor="middle">
      <title>Average active input channels by graph size</title>
      ${grid.join("")}${bars.join("")}<text x="283" y="233">Nodes per graph</text></svg>`);
  }
}

(async function start() {
  const datasetView = document.documentElement.classList.contains("dataset-view");
  if (datasetView) renderInputActivation();
  if (datasetView || document.documentElement.classList.contains("structure-view")) {
    const refresh = () => loadStructureStudy({ table: datasetView });
    if (!datasetView) $("structureRefresh").onclick = refresh;
    await refresh();
    if (!published) setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
    return;
  }
  if (published) {
    try {
      const response = await fetch(new URL("../results.json", import.meta.url), { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      snapshot = await response.json();
      $("snapshotDate").textContent = `Results snapshot · ${snapshot.date}`;
    } catch (error) {
      showLanding();
      setStatus(`Results snapshot could not load (${error.message})`, true);
      return;
    }
    state.showAll = false;
  }
  const h = readHash();
  if (h.rounds) state.rounds = h.rounds.split(",").map(Number);
  if (h.floor !== null) state.floor = Number(h.floor);
  if (published) state.floor = null;  // the snapshot's kept rounds are fixed at the runner's floor
  renderRounds(setRounds);
  syncFloor();
  if (h.bb) state.backbone = h.bb;
  syncBackbone();
  renderPanelChoice(render);
  if (published) {
    state.colors = store.get("colors", {});
    state.recentColors = store.get("recentColors", []);
    document.getElementById("studyButtons").setAttribute("aria-label", "Studies in the results snapshot");
  } else {
    await loadColors(setStatus);
  }
  await loadExperiments();
  renderLanding(openStudy);
  if (h.study) await openStudy(h.study, h);
  else if (h.exp !== null) { document.body.classList.remove("landing"); state.dataset = h.ds; applyHashFilters(h);
                    await selectExperiments(defaultExperiments(unpackExps(h.exp))); }
  else showLanding();
  if (!published) setInterval(() => {
    if (document.hidden || document.body.classList.contains("landing")) return;
    if (state.study?.view === "ranking") void loadWins(snapshot);
    fetchExperiment(false);
  }, POLL_MS);
})();
