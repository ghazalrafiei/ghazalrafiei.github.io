import { ROUND_WEIGHTS, STANDARD_SINGLE_GRIDS } from "./config.mjs";
import { datasetRank } from "./state.mjs";
import { drawnHere, leafRankingByDataset, rankLeaves, TAXONOMY_LEAVES, taxonomyLeaf } from "./taxonomy.mjs";

export function snapshotExperiment(snapshot, names, seeds, rounds) {
  const scope = rounds.join(",");
  const parts = names.map(name => snapshot.results[name][seeds][scope]);
  const datasets = new Map(), totals = {};
  const addCounts = (into, from) => {
    for (const [key, count] of Object.entries(from)) into[key] = (into[key] || 0) + count;
  };
  for (const part of parts) {
    for (const [r, tally] of Object.entries(part.rounds)) addCounts(totals[r] ??= {}, tally);
    for (const bucket of part.datasets) {
      if (!datasets.has(bucket.name)) datasets.set(bucket.name, {
        ...bucket, cells: [], hidden: [], counts: {},
      });
      const merged = datasets.get(bucket.name);
      merged.reference_time_s ??= bucket.reference_time_s;
      addCounts(merged.counts, bucket.counts);
      for (const key of ["cells", "hidden"]) {
        merged[key].push(...bucket[key].map(cell => ({ ...cell, experiment: part.name })));
      }
    }
  }
  for (const merged of datasets.values()) {
    for (const key of ["cells", "hidden"]) {
      const seen = new Set();
      merged[key] = merged[key].filter(cell => {
        const identity = JSON.stringify([cell.method, cell.round ?? null, cell.per_seed ?? null]);
        if (seen.has(identity)) return false;
        seen.add(identity);
        return true;
      });
    }
    merged.cells.sort((a, b) => (b.metrics.h3?.mean ?? -1) - (a.metrics.h3?.mean ?? -1));
  }
  const ordered = [...datasets.values()].sort((a, b) => {
    return datasetRank(a.name) - datasetRank(b.name) || (a.name > b.name ? 1 : a.name < b.name ? -1 : 0);
  });
  return { ...parts[0], name: names.join(" + "), datasets: ordered, rounds: totals };
}

function scopeResults(data, study) {
  // Every study colors a single signature by its taxonomy leaf; every other family keeps the server's group.
  const asLeaf = c => STANDARD_SINGLE_GRIDS.includes(c.experiment) && taxonomyLeaf(c) ? { ...c, group: taxonomyLeaf(c).id } : c;
  const drawn = data.datasets.map(ds => ({
    ...ds,
    cells: ds.cells.filter(c => drawnHere(c, ds)).map(asLeaf),
    hidden: (ds.hidden || []).filter(c => drawnHere(c, ds)).map(asLeaf),
  }));
  const used = new Set(drawn.flatMap(ds => [...ds.cells, ...ds.hidden].map(c => c.group)));
  for (const ds of drawn) leafRankingByDataset.set(ds.name, rankLeaves(ds));
  data = { ...data, datasets: drawn, groups: [...TAXONOMY_LEAVES, ...data.groups].filter(group => used.has(group.id)) };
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
// weights or subtasks keep every weight and get no average.
const VIEWS_WITH_EVERY_WEIGHT = new Set(["weights", "rounds", "subtasks", "correlation"]);
// A fixed-weight pair is named after its components' single-signature labels, "x + y"; its weights and round are in
// the hover box.
function labelPairsByComponents(data) {
  const labels = new Map(data.datasets.flatMap(ds => [...ds.cells, ...ds.hidden]
    .filter(c => !c.weights).map(c => [c.method, c.label])));
  const relabel = c => c.weights && c.components ? { ...c, label: c.components.map(m => labels.get(m) || m).join(" + ") } : c;
  return { ...data, datasets: data.datasets.map(ds => ({ ...ds, cells: ds.cells.map(relabel), hidden: ds.hidden.map(relabel) })) };
}
export const pairKey = c => c.weights && c.components && !c.failed ? `${c.backbone}|${[...c.components].sort().join("+")}` : null;
export const ranksAbove = (a, b) => { const i = a.findIndex((v, k) => v !== b[k]); return i >= 0 && a[i] > b[i]; };
export function keepBestWeights(data, study) {
  if (VIEWS_WITH_EVERY_WEIGHT.has(study?.view)) return data;
  const score = c => [c.validation_retention >= data.retention_floor, c.validation_h3 ?? -Infinity];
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
      const names = pairKey(cell) ? [{ method: pairKey(cell), label: cell.label }] : cell.methods || [{ method: cell.method, label: cell.label }];
      for (const { method, label } of names) {
        if (!picked.has(method) || ranksAbove(preference(cell), preference(picked.get(method).cell))) {
          picked.set(method, { ds, cell, label });
        }
      }
    }
    for (const [method, entry] of picked) entries.set(method, [...(entries.get(method) || []), entry]);
  }
  const summary = values => {
    values = values.filter(Number.isFinite);
    if (!values.length) return null;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const sd = values.length > 1 ? Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1)) : 0;
    return { mean, sd, min: Math.min(...values), max: Math.max(...values) };
  };
  const cells = [...entries].map(([method, list]) => {
    const keys = [...new Set(list.flatMap(e => Object.keys(e.cell.metrics)))];
    const covered = new Set(list.map(e => e.ds.name));
    return {
      ...list[0].cell, method, label: list[0].label, methods: undefined, weights: undefined, weights_tried: undefined, dataset: AVERAGE_DATASET,
      metrics: Object.fromEntries(keys.map(k => [k, summary(list.map(e => e.cell.metrics[k]?.mean))]).filter(([, s]) => s)),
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
      validation_h3: summary(list.map(e => e.cell.validation_h3))?.mean,
      validation_retention: summary(list.map(e => e.cell.validation_retention))?.mean,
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


export function prepareResults(data, study) {
  const labeled = labelPairsByComponents(data);
  const scoped = scopeResults(labeled, study);
  return withDatasetAverage(keepBestWeights(scoped, study), study);
}
