import { ALL_ROUND_IDS, FLOPS_KEY } from "./config.mjs";

export const published = document.documentElement.hasAttribute("data-snapshot");

export const store = {
  get(k, d) { try { const v = localStorage.getItem("liveplots." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("liveplots." + k, JSON.stringify(v)); } catch (e) { /* storage off */ } },
};
// The retention floor in force: the one asked for, else the one the answer was built with.
export const floorPct = () => { const f = state.floor ?? state.data?.retention_floor; return f == null ? "the floor" : `${f}%`; };
export const state = {
  datasets: [], // From dataset_catalog.py, via the live API or the published snapshot.
  experiments: [],
  exps: [],
  study: null,
  dataset: null,
  backbone: store.get("backbone", "gcn"),
  seeds: "finished",
  rounds: store.get("rounds", ALL_ROUND_IDS),
  floor: store.get("floor", null), // Validation retention in percent; null uses the runner's default.
  showAll: store.get("showAll", false),
  methodOn: new Set(),
  methodOff: new Set(),
  hiddenGroups: new Set(),
  hiddenPanels: new Set(store.get("hiddenPanels", [])
    .map(key => ["flops", "flops_per_graph", "flops_ratio"].includes(key) ? FLOPS_KEY : key)),
  plotSort: null,
  data: null,
  etag: null,
  etagUrl: null,
  fetchedAt: null,
  colors: {}, // Picked colors keyed by family, taxonomy leaf or mixture shade.
  recentColors: [],
};
export const $ = (id) => document.getElementById(id);

export const datasetInfo = (name) => state.datasets.find(d => d.name === name);
export const datasetTitle = (name) => datasetInfo(name)?.title || name.toUpperCase();
export const datasetRank = (name) => {  // the server's order; anything it does not list (all_ds_avg) goes last
  const index = state.datasets.findIndex(d => d.name === name);
  return index < 0 ? state.datasets.length : index;
};
export const correlationView = () => state.study?.view === "correlation";
export const experimentLabel = (name) => state.study?.experimentLabels?.[name] || name;
// Valid: mean test accuracy retention above the retention floor; every other method (or round) is faded.
export const isValid = (m) => !!(m && m.metrics && m.metrics.acc_ret && m.metrics.acc_ret.mean > state.data.retention_floor);
export const onBackbone = (c) => c.backbone === (correlationView() ? "gcn" : state.backbone);
// Standard-model experiments only, unless "show non-standard experiments" is ticked.
export const listed = () => state.experiments.filter(e => state.showAll || e.standard !== false);  // older server: no flag
