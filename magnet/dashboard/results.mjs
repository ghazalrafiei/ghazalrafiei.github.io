import { POLL_MS, ROUND_WEIGHTS } from "./config.mjs";
import { datasetRank } from "./state.mjs";
import { drawnHere, leafRankingByDataset, rankLeaves, TAXONOMY_LEAVES, taxonomyLeaf } from "./taxonomy.mjs";

// Keep raw answers so studies sharing a query can apply their own filters and labels.
const answers = new Map(), pending = new Map();
const MAX_ANSWERS = 24;

export function clearResults() {
  answers.clear();
  pending.clear();
}

export function cachedResult(url) {
  const entry = answers.get(url);
  if (entry) {
    answers.delete(url);
    answers.set(url, entry);
  }
  return entry;
}

export function loadResult(url, { check = false, fresh = false, preview = null } = {}) {
  if (!fresh && pending.has(url)) return pending.get(url);
  const cached = !fresh && cachedResult(url);
  if (!check && cached && Date.now() - cached.at < POLL_MS) return Promise.resolve(cached);

  const headers = cached?.etag ? { "If-None-Match": cached.etag } : {};
  const suffix = fresh ? "&fresh=1" : preview ? "&preview=" + encodeURIComponent(preview) : "";
  const request = fetch(url + suffix, { headers, cache: "no-cache" }).then(async response => {
    if (!response.ok && !(cached && response.status === 304)) throw new Error(`HTTP ${response.status}`);
    const payload = response.status === 304 ? cached.payload : await response.json();
    const entry = { payload, at: new Date(), etag: response.status === 304 ? cached.etag : response.headers.get("ETag") };
    // A refresh may have superseded this request while its body was downloading.
    if (pending.get(url) === request && !payload.preview) {
      answers.delete(url);
      answers.set(url, entry);
      if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value);
    }
    return entry;
  }).finally(() => {
    if (pending.get(url) === request) pending.delete(url);
  });
  pending.set(url, request);
  return request;
}

// One cell of the published snapshot as the server's Studies.cell gives it, from its rounds' per-seed rows: every
// round's metrics, and the round to draw among ``rounds`` (null: all) at validation retention floor ``floor``.
function snapshotCell({ rounds: stored, folders, complete, failed_metrics, ...cell }, fields, rounds, floor) {
  const chosen = Object.entries(stored).filter(([r]) => !rounds || rounds.includes(Number(r)));
  const pending = chosen.some(([, { counts }]) => Object.keys(counts).some(s => s !== "complete" && s !== "failed"));
  const by_round = {};
  for (const [r, round] of chosen) {
    if (!round.seeds) continue;
    const column = (field) => round.seeds.map(row => row[fields.indexOf(field)]);
    by_round[r] = { seeds: column("seed"),
      validation_retention: round.validation[0], validation_h3: round.validation[1],
      metrics: Object.fromEntries(fields.filter(f => !["seed", "val_h3", "val_ret"].includes(f)).map(f => [f, summarize(column(f))])) };
  }
  const drawable = Object.keys(by_round);  // ascending
  if (!drawable.length) {
    return pending || !chosen.length ? { ...cell, pending }
      : { ...cell, pending, failed: true, error: "Run failed", metrics: failed_metrics || {}, round: null, seeds: [],
          provisional: false, below_floor: true };
  }
  // halving_rules.kept_round: the highest validation H3 at the floor, the lower round on a tie; else the best retention.
  const best = (list, key) => list.reduce((kept, r) => by_round[r][key] > by_round[kept][key] ? r : kept);
  const passing = drawable.filter(r => by_round[r].validation_retention >= floor);
  const kept = passing.length ? best(passing, "validation_h3") : best(drawable, "validation_retention");
  return { ...cell, pending, provisional: pending, below_floor: !passing.length, round: Number(kept), ...by_round[kept],
    per_seed: stored[kept].seeds.map(row => Object.fromEntries(fields.map((f, i) => [f, row[i]]))),
    subtasks: stored[kept].subtasks, by_round };
}

// The server's ranks for the subtask studies (serve.py rank_subtask_cells): within a backbone's family, mean test
// retention above the floor first, then mean test H3; a method, or a mixture's pair of signatures, is ranked once.
function rankSubtaskCells(cells, floor) {
  const above = c => (c.metrics.acc_ret?.mean ?? 0) > floor, h3 = c => c.metrics.h3?.mean ?? -1;
  const seen = new Map();
  for (const c of cells.filter(c => !c.failed).sort((a, b) => above(b) - above(a) || h3(b) - h3(a))) {
    const family = `${c.backbone} ${c.subtask_family}`;
    if (!seen.has(family)) seen.set(family, new Set());
    const ranked = seen.get(family), key = c.components?.length ? [...c.components].sort().join("+") : c.method;
    if (!ranked.has(key)) { c.subtask_rank = ranked.size; ranked.add(key); }
  }
}
// The answer /api/experiment gives for these experiments, from the published snapshot.
export function snapshotExperiment(snapshot, names, rounds, floor) {
  const datasets = new Map(), totals = {};
  const h3 = c => c.metrics.h3?.mean ?? -1;
  floor ??= snapshot.retention_floor;
  for (const experiment of names) {
    for (const [name, bucket] of Object.entries(snapshot.results[experiment])) {
      if (!datasets.has(name)) datasets.set(name, { name, title: bucket.title, cells: [], hidden: [], counts: {} });
      const merged = datasets.get(name);
      merged.reference_time_s ??= bucket.reference_time_s;
      const cells = [], hidden = [];
      for (const stored of bucket.cells) {
        for (const [r, { counts }] of Object.entries(stored.rounds)) {
          const total = totals[r] ??= { done: 0, total: 0 };
          for (const [status, count] of Object.entries(counts)) {
            total.total += count;
            if (status === "complete") total.done += count;
            if (!rounds || rounds.includes(Number(r))) merged.counts[status] = (merged.counts[status] || 0) + count;
          }
        }
        const cell = { ...snapshotCell(stored, snapshot.fields, rounds, floor), dataset: name, experiment };
        (cell.metrics ? cells : hidden).push([cell, stored]);
      }
      merged.cells.push(...cells.sort(([a], [b]) => h3(b) - h3(a)));
      merged.hidden.push(...hidden);
    }
  }
  for (const merged of datasets.values()) {
    // The server's merge (serve.py Studies.combined): entries whose runs overlap, directly or through another entry,
    // are one method, drawn once: a drawn entry before a hidden one, then the most complete runs over all its rounds,
    // then the most finished seeds at its kept round, then the first experiment.
    const groups = []; // [{ folders: Set, entries }]
    const items = ["cells", "hidden"].flatMap(key => merged[key].map(item => [key, item]));
    items.forEach(([key, [item, runs]], index) => {
      let folders = new Set(runs.folders);
      let entries = [{ order: [key === "cells" ? 1 : 0, runs.complete, (item.seeds || []).length, -index], key, item }];
      for (const group of groups.filter(g => runs.folders.some(id => g.folders.has(id)))) {
        groups.splice(groups.indexOf(group), 1);
        folders = new Set([...folders, ...group.folders]);
        entries = [...group.entries, ...entries];
      }
      groups.push({ folders, entries });
    });
    merged.cells = [];
    merged.hidden = [];
    for (const { entries } of groups) {
      const kept = entries.reduce((best, entry) => {
        const i = entry.order.findIndex((v, k) => v !== best.order[k]);
        return entry.order[i] > best.order[i] ? entry : best;
      });
      merged[kept.key].push(kept.item);
    }
    merged.cells.sort((a, b) => h3(b) - h3(a));
    rankSubtaskCells(merged.cells, floor);
  }
  const ordered = [...datasets.values()].sort((a, b) => {
    return datasetRank(a.name) - datasetRank(b.name) || (a.name > b.name ? 1 : a.name < b.name ? -1 : 0);
  });
  return { name: names.join(" + "), names, datasets: ordered, rounds: totals, groups: snapshot.groups,
    retention_floor: floor, subtask_top: snapshot.subtask_top };
}

// The server's broad families drawn as one taxonomy leaf each, so every family has one color and one toggle.
const FOLDED_FAMILIES = { centrality: "taxonomy:node_centric", edge: "taxonomy:connected_variation" };
// The server's feature-only basics, by leaf; other backbones name them with a prefix (gat_mean, gin_max, ...).
const FOLDED_BASICS = Object.fromEntries([
  ["taxonomy:first_order", ["mean", "sum", "median"]], ["taxonomy:higher_order", ["std", "var", "skewness", "kurtosis"]],
  ["taxonomy:extrema", ["max", "min"]],
].flatMap(([leaf, methods]) => methods.map(method => [method, leaf])));
const basicLeaf = c => FOLDED_BASICS[c.method.replace(/^(gat|gin|graphsage)_/, "")];

function scopeResults(data, study) {
  // Every study colors a method by its taxonomy leaf; methods outside every leaf take the leaf of their server family.
  const asLeaf = c => {
    const group = taxonomyLeaf(c)?.id || FOLDED_FAMILIES[c.group] || (c.group === "basics" && basicLeaf(c));
    return group ? { ...c, group } : c;
  };
  const drawn = data.datasets.map(ds => ({
    ...ds,
    cells: ds.cells.filter(c => drawnHere(c, ds)).map(asLeaf),
    hidden: (ds.hidden || []).filter(c => drawnHere(c, ds)).map(asLeaf),
  }));
  const used = new Set(drawn.flatMap(ds => [...ds.cells, ...ds.hidden].map(c => c.group)));
  for (const ds of drawn) leafRankingByDataset.set(ds.name, rankLeaves(ds));
  const seen = new Set();
  // Extra-taxonomy (the server's family of the centrality weighted means) first, then the leaves, then the rest.
  const extra = data.groups.filter(group => group.id === "extra_taxonomy");
  const groups = [...extra, ...TAXONOMY_LEAVES, ...data.groups].filter(group => {
    if (!used.has(group.id) || seen.has(group.id)) return false;
    seen.add(group.id);
    return true;
  });
  data = { ...data, datasets: drawn, groups };
  const scope = study?.scope;
  if (!scope) return data;
  const families = new Set();
  const scoped = (items, ds) => items.filter(c => scope(c, ds));
  const datasets = data.datasets.map(ds => {
    const cells = scoped(ds.cells, ds), hidden = scoped(ds.hidden, ds);
    for (const cell of [...cells, ...hidden]) families.add(cell.group);
    return { ...ds, cells, hidden };
  }).filter(ds => ds.cells.length || ds.hidden.length);
  return { ...data, datasets, groups: study.taxonomy ? TAXONOMY_LEAVES : data.groups.filter(group => families.has(group.id)) };
}

// Bar views draw one weight per fixed-weight pair: the runner's rule, highest validation H3 among weights with at
// least the retention floor of validation retention (highest validation H3 overall when none pass). Views built on seeds, rounds,
// weights, subtasks or several setups of one method (backbones) keep every weight and get no average.
const VIEWS_WITH_EVERY_WEIGHT = new Set(["weights", "rounds", "subtasks", "correlation", "backbones"]);
// A fixed-weight pair is named after its components' single-signature labels, "x + y"; its weights and round are in
// the hover box.
function labelPairsByComponents(data) {
  const labels = new Map(data.datasets.flatMap(ds => [...ds.cells, ...ds.hidden]
    .filter(c => !c.weights).map(c => [c.method, c.label])));
  const relabel = c => c.weights && c.components ? { ...c, label: c.components.map(m => labels.get(m) || m).join(" + ") } : c;
  return { ...data, datasets: data.datasets.map(ds => ({ ...ds, cells: ds.cells.map(relabel), hidden: ds.hidden.map(relabel) })) };
}
// The runner's pick among results of one method: validation retention at the floor first, then validation H3.
export const validationRank = (c, floor) => [c.validation_retention >= floor, c.validation_h3 ?? -Infinity];
export const pairKey = c => c.weights && c.components && !c.failed ? `${c.backbone}|${[...c.components].sort().join("+")}` : null;
export const ranksAbove = (a, b) => { const i = a.findIndex((v, k) => v !== b[k]); return i >= 0 && a[i] > b[i]; };
export function keepBestWeights(data, study) {
  if (VIEWS_WITH_EVERY_WEIGHT.has(study?.view)) return data;
  const score = c => validationRank(c, data.retention_floor);
  const datasets = data.datasets.map(ds => {
    const best = new Map(), tried = new Map();
    for (const c of ds.cells.filter(pairKey)) {
      const key = pairKey(c);
      tried.set(key, (tried.get(key) || 0) + 1);
      if (!best.has(key) || ranksAbove(score(c), score(best.get(key)))) best.set(key, c);
    }
    const cells = ds.cells.filter(c => !pairKey(c) || best.get(pairKey(c)) === c)
      .map(c => pairKey(c) ? { ...c, weights_tried: tried.get(pairKey(c)) } : c);
    return { ...ds, cells };
  });
  return { ...data, datasets };
}

// Mean, sample SD (0 for one value), lowest and highest of the finite values; null without any (serve.summarize).
export function summarize(values) {
  values = values.filter(Number.isFinite);
  if (!values.length) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = values.length > 1 ? Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1)) : 0;
  return { mean, sd, min: Math.min(...values), max: Math.max(...values) };
}

// "All datasets (avg)": each method's metrics averaged over the datasets the study shows it on, one entry per
// dataset (highest validation H3, then the most finished seeds). A fixed-weight pair counts with
// its best weight on each dataset (keepBestWeights runs first). Error bars span the lowest to highest dataset.
export const AVERAGE_DATASET = "all_ds_avg";
function withDatasetAverage(data, study) {
  if (data.preview || VIEWS_WITH_EVERY_WEIGHT.has(study?.view)) return data;
  const datasets = data.datasets.filter(ds => ds.cells.length);
  const preference = c => [c.validation_h3 ?? -Infinity, c.seeds.length];
  const entries = new Map();  // method or pair -> [{ ds, cell, label }], one per dataset
  for (const ds of datasets) {
    const picked = new Map();
    for (const cell of ds.cells.filter(c => !c.failed)) {
      const method = pairKey(cell) || cell.method;
      if (!picked.has(method) || ranksAbove(preference(cell), preference(picked.get(method).cell))) {
        picked.set(method, { ds, cell, label: cell.label });
      }
    }
    for (const [method, entry] of picked) entries.set(method, [...(entries.get(method) || []), entry]);
  }
  const cells = [...entries].map(([method, list]) => {
    const keys = [...new Set(list.flatMap(e => Object.keys(e.cell.metrics)))];
    const covered = new Set(list.map(e => e.ds.name));
    return {
      ...list[0].cell, method, label: list[0].label, weights: undefined, weights_tried: undefined, dataset: AVERAGE_DATASET,
      metrics: Object.fromEntries(keys.map(k => [k, summarize(list.map(e => e.cell.metrics[k]?.mean))]).filter(([, s]) => s)),
      per_seed: undefined, seeds: [], round: null, below_floor: false,
      provisional: list.some(e => e.cell.provisional),
      averaged: {
        of: datasets.length,
        missing: datasets.filter(ds => !covered.has(ds.name)).map(ds => ds.title),
        below_floor: list.filter(e => !(e.cell.metrics.acc_ret?.mean > data.retention_floor)).length,
        datasets: list.map(({ ds, cell }) => ({
          title: ds.title, round: cell.round, h3: cell.metrics.h3?.mean, seeds: cell.seeds.length,
          weight: cell.weights ? cell.components.map(m => cell.weights[m]).join("/") : null,
          weights_tried: cell.weights_tried,
        })),
      },
      validation_h3: summarize(list.map(e => e.cell.validation_h3))?.mean,
      validation_retention: summarize(list.map(e => e.cell.validation_retention))?.mean,
    };
  }).sort((a, b) => (b.metrics.h3?.mean ?? -1) - (a.metrics.h3?.mean ?? -1));
  if (!cells.length) return data;
  const average = { name: AVERAGE_DATASET, title: "All datasets (avg)", cells, hidden: [], counts: {}, reference_time_s: null };
  return { ...data, datasets: [...data.datasets, average] };
}
// One line per averaged dataset for the hover: weight (pairs), kept round with its α/β/γ, H3, seeds.
export const averagedText = (a) => a.datasets.map(d => `${d.title}: ` +
  (d.weight ? `weight ${d.weight} (best of ${d.weights_tried}) · ` : "") +
  `r${d.round} (α/β/γ ${ROUND_WEIGHTS[d.round]}) · H3 ${d.h3?.toFixed(1)} · ${d.seeds} seed${d.seeds === 1 ? "" : "s"}`).join("<br>") +
  `<br>not run on: ${a.missing.length ? a.missing.join(", ") : "none"}`;


// Ranking spans every dataset. Restore its taxonomy rankings too, since other studies replace them.
let lastRanking;
export function prepareResults(data, study) {
  if (study?.view === "ranking" && lastRanking?.source === data) {
    for (const [name, leaves] of lastRanking.leaves) leafRankingByDataset.set(name, leaves);
    return lastRanking.result;
  }
  const labeled = labelPairsByComponents(study?.addMetrics ? study.addMetrics(data) : data);
  const scoped = scopeResults(labeled, study);
  const result = withDatasetAverage(keepBestWeights(scoped, study), study);
  if (study?.view === "ranking") {
    const leaves = data.datasets.map(d => [d.name, leafRankingByDataset.get(d.name)]);
    lastRanking = { source: data, result, leaves };
  }
  return result;
}
