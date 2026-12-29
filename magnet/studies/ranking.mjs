import { ALL_MIXTURES, ALL_ROUND_IDS, metricName, PANELS, ROUND_WEIGHTS, STANDARD_SINGLE_GRIDS } from "../dashboard/config.mjs";
import { $, datasetTitle, onBackbone, state, store } from "../dashboard/state.mjs";
import { MIXTURE_SHADES, TAXONOMY_LEAVES, leafRankingByDataset, rankLeaves, mixtureShade, taxonomyLeaf } from "../dashboard/taxonomy.mjs";
import { groupColor, methodShown, shadeColor } from "../dashboard/methods.mjs";
import { barNumber } from "../dashboard/plot.mjs";
import { loadResult, AVERAGE_DATASET, pairKey, ranksAbove, snapshotExperiment, validationRank } from "../dashboard/results.mjs";

export const rankingStudy = {
  id: "ranking",
  title: "Study 20 · Ranking signatures and mixtures",
  category: "Results analysis",
  summary: "Top N by family · Family appearances · Scale comparison · Round and mixture wins · Signature and mixture scales",
  view: "ranking", exps: [...STANDARD_SINGLE_GRIDS, ...ALL_MIXTURES],
  scope: c => (STANDARD_SINGLE_GRIDS.includes(c.experiment) && !!taxonomyLeaf(c)) || c.group === "mixture",
  allow: () => true, label: () => null,
};

const RANKING_FAMILIES = [...TAXONOMY_LEAVES, ...MIXTURE_SHADES];
const isMixtureFamily = id => MIXTURE_SHADES.some(m => m.id === id);
const RANKING_METRICS = PANELS.map(([key, title]) => ({ key, title: metricName(title), lower: title.endsWith("↓") }));
const POINT_MARGIN = 1;
// The Top box takes a count, or ABOVE_MEAN: every entry better than its dataset's mean of the ranked metric.
const ABOVE_MEAN = ">mean";
const validTop = n => n === ABOVE_MEAN || (Number.isSafeInteger(n) && n > 0);
const topLabel = () => ranking.top === ABOVE_MEAN ? "Above mean" : `Top ${ranking.top}`;
const savedTop = store.get("ranking.top", 10);

const ranking = { top: validTop(savedTop) ? savedTop : 10, metric: store.get("ranking.metric", "h3"),
                  order: store.get("ranking.order") === "share" ? "share" : "count", open: new Set(store.get("ranking.open", [])),
                  openColumns: new Set(store.get("ranking.openColumns", [])) };
const esc = (text) => String(text).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const rankingFamily = c => mixtureShade(c)?.id || taxonomyLeaf(c)?.id;
const memberKey = (c) => pairKey(c) || c.method;
// Anchors the "other mixtures" are named by (Moran's I + X); a pair with neither is named by its two groups.
const MIXTURE_ANCHORS = [["moran", "Moran's I"], ["feature_assortativity", "Feature assortativity"]];
const leafPair = (c, leaves) => TAXONOMY_LEAVES.filter(leaf => leaves.get(leaf.id).some(m => c.components.includes(m.method)));
// A mixture's subcategory within its family: the group of a top-two pair, the two groups of a top-of-two pair, and
// the anchor signature (else the two groups) of any other pair. Groups come from the dataset's single rankings.
function mixtureSubcategory(family, c, leaves) {
  if (family === "mixture:top_two") return { key: mixtureShade(c).leaf.id, label: mixtureShade(c).leaf.label };
  const anchors = MIXTURE_ANCHORS.filter(([method]) => c.components.includes(method));
  if (family === "mixture:other" && anchors.length) {
    return { key: anchors.map(([method]) => method).join("+"),
             label: anchors.length === 2 ? anchors.map(([, label]) => label).join(" + ") : `${anchors[0][1]} + X` };
  }
  // A component outside the ranked taxonomy (e.g. p_laplacian) shows as "other".
  const categories = leafPair(c, leaves), labels = categories.map(leaf => leaf.label);
  return { key: categories.map(leaf => leaf.id).join("+") || "none",
           label: [...labels, ...Array(2 - labels.length).fill("other")].join(" + ") };
}

// Keep one validation-selected result per method before computing either table.
function rankingTable(metric) {
  const value = c => c.metrics?.[metric.key]?.mean, sign = metric.lower ? -1 : 1;
  const better = c => validationRank(c, state.data.retention_floor);
  return state.data.datasets.filter(d => d.name !== AVERAGE_DATASET).map(d => {
    const methods = new Map();  // Top N counts distinct signature pairs.
    for (const c of d.cells) {
      const family = rankingFamily(c);
      if (!family || c.failed || !Number.isFinite(value(c)) || !methodShown(c, d)) continue;
      if (!methods.has(family)) methods.set(family, new Map());
      const byKey = methods.get(family), key = memberKey(c);
      if (!byKey.has(key) || ranksAbove(better(c), better(byKey.get(key)))) byKey.set(key, c);
    }
    const margin = metric.key === "h3" ? POINT_MARGIN : 0;
    const top = topWithMargin(rankedMembers({ methods, value }, sign), value, sign, margin);
    const topCells = new Set(top.map(m => m.c));
    // Keep empty groups for coverage denominators. Each qualifying method contributes
    // once to its family, even when several pairs share one category label.
    const members = new Map();
    // Per mixture family, subcategory key -> label, distinct pairs on the dataset, and pairs in the top.
    const subcategories = new Map();
    const datasetLeaves = leafRankingByDataset.get(d.name) || rankLeaves(d);
    for (const [id, byKey] of methods) {
      const grouped = new Map();
      members.set(id, grouped);
      const leaves = id === "mixture:top_of_two" && datasetLeaves;
      if (isMixtureFamily(id)) subcategories.set(id, new Map());
      for (const [method, c] of byKey) {
        if (isMixtureFamily(id)) {
          const { key: subKey, label: subLabel } = mixtureSubcategory(id, c, datasetLeaves);
          const subs = subcategories.get(id);
          if (!subs.has(subKey)) subs.set(subKey, { label: subLabel, size: 0, n: 0 });
          subs.get(subKey).size += 1;
          subs.get(subKey).n += topCells.has(c) ? 1 : 0;
        }
        const within = id === "mixture:top_two" && mixtureShade(c).leaf;
        const categories = within ? [within] : leaves && leafPair(c, leaves);
        const key = categories ? categories.map(leaf => leaf.id).join("+") : method;
        const label = categories ? categories.map(leaf => leaf.label).join(" + ") : c.label;
        if (!grouped.has(key)) grouped.set(key, { label, within, cells: [] });
        if (topCells.has(c)) grouped.get(key).cells.push(c);
      }
    }
    return { d, top, members, methods, subcategories };
  }).filter(row => row.top.length);
}

// Each dataset counts once, even when several pairs in the same category qualify.
function rankingSummary(entries) {
  const datasets = entries.filter(e => e !== undefined).length;
  const count = entries.filter(cells => cells?.length).length;
  return { datasets, count, share: datasets ? count / datasets : 0 };
}
const rankingOrder = (a, b) => ranking.order === "share"
  ? b.share - a.share || b.count - a.count
  : b.count - a.count || b.share - a.share;

function rankingCellHtml(cells, metric) {
  if (!cells?.length) return "<td>–</td>";
  const values = cells.map(c => c.metrics[metric.key].mean);
  const average = values.reduce((sum, v) => sum + v, 0) / values.length;
  // Describe the full qualifying set, with one seed-averaged score per method.
  const sd = Math.sqrt(values.reduce((sum, v) => sum + (v - average) ** 2, 0) / values.length);
  const title = `Average of ${values.length} qualifying result${values.length === 1 ? "" : "s"} · ` +
    values.map(v => barNumber(v, metric.key)).join(", ");
  return `<td class="win" title="${esc(title)}">${barNumber(average, metric.key)} ± ${barNumber(sd, metric.key)}${cells.some(c => c.provisional) ? "*" : ""}</td>`;
}

function familyTableHtml(rows, metric) {
  const families = RANKING_FAMILIES.map(family => {
    const groups = rows.map(row => row.members.get(family.id));
    const entries = groups.map(group => group && [...group.values()].flatMap(m => m.cells));
    const keys = [...new Set(groups.flatMap(group => [...(group?.keys() || [])]))];
    const members = keys.map(key => {
      const results = groups.map(group => group?.get(key));
      const memberEntries = results.map(result => result?.cells);
      const { label, within } = results.find(Boolean);
      const chip = within ? familyChip({ leaf: within, shade: family, label }) : "";
      return { label, chip, entries: memberEntries, ...rankingSummary(memberEntries) };
    }).sort(rankingOrder);
    return { family, entries, members, ...rankingSummary(entries) };
  }).filter(f => f.datasets).sort(rankingOrder);
  const head = `<tr><th class="name">Family / member</th>` +
    `<th title="Datasets with at least one qualifying result / datasets with results">Datasets in ${topLabel()}</th>` +
    `${rows.map(row => `<th>${esc(row.d.title)}</th>`).join("")}</tr>`;
  const scores = r => `<td>${r.count} / ${r.datasets}</td>` +
    r.entries.map(cells => rankingCellHtml(cells, metric)).join("");
  const body = families.map(r => {
    const { family, members } = r;
    const open = ranking.open.has(family.id);
    const familyRow = `<tr class="family"><th class="name"><button type="button" class="toggle" data-family="${family.id}" ` +
      `aria-expanded="${open}">${open ? "▾" : "▸"} ${familyChip(family)}` +
      `${esc(family.label)} <span class="note">(${members.length})</span></button></th>${scores(r)}</tr>`;
    const memberRows = open ? members.map(m => `<tr class="member"><th class="name">${m.chip}${esc(m.label)}</th>${scores(m)}</tr>`).join("") : "";
    return familyRow + memberRows;
  }).join("");
  return `<table><caption>${topLabel()} appearances <span>· Average ${esc(metric.title)} ± population SD across qualifying methods${metric.key === "h3" && ranking.top !== ABOVE_MEAN ? ` · Including gaps < ${POINT_MARGIN} H3 point` : ""} · – = no qualifying result</span></caption><thead>${head}</thead><tbody>${body}</tbody></table>`;

}

// Every member on a dataset (single signature, or pair at its kept weight), best ranked-metric value first.
const rankedMembers = (row, sign) => [...row.methods].flatMap(([family, byKey]) =>
  [...byKey.values()].map(c => ({ family, c }))).sort((a, b) => sign * (row.value(b.c) - row.value(a.c)));
function familyChip(family) {
  const fill = family.leaf ? shadeColor(family.shade) : groupColor(family);
  return `<span class="swatch" style="background:${fill}" title="${esc(family.label)}"></span>`;
}
// The entries the Top box selects from ``ranked`` (best first): above the mean, or the top count plus near-ties
// within ``margin`` of the last place.
function topWithMargin(ranked, value, sign, margin) {
  if (ranking.top === ABOVE_MEAN) {
    const mean = ranked.reduce((sum, m) => sum + value(m.c), 0) / ranked.length;
    return ranked.filter(m => sign * (value(m.c) - mean) > 0);
  }
  const count = ranking.top;
  if (ranked.length <= count) return ranked;
  const cutoff = value(ranked[count - 1].c);
  return ranked.filter((m, i) => i < count || sign * (cutoff - value(m.c)) < margin);
}

// A family's distinct methods (signatures, or pairs) on the datasets shown, by label: the header's count and hover.
// One entry per method key; a label merged on one dataset ("Betweenness = Newman's load") uses its first label seen.
const familyMembers = (rows, id) => [...new Map(rows.flatMap(row => [...(row.methods.get(id) || [])])
  .reverse().map(([key, c]) => [key, c.label])).values()].sort((a, b) => a.localeCompare(b));
// Count each family in the top N, including near-ties for the last spot when ranking by H3, next to its
// representation ratio: places taken / places expected if every method on the dataset were equally likely, i.e.
// top size × family members / all members on that dataset. Large families (pair grids) no longer win on size alone.
function topMakeupHtml(rows, metric) {
  // Columns: every family, and each opened mixture family's subcategories (most places in the top first).
  const columns = RANKING_FAMILIES.flatMap(f => {
    if (!isMixtureFamily(f.id) || !ranking.openColumns.has(f.id)) return [{ id: f.id, family: f }];
    const totals = new Map();
    for (const row of rows) {
      for (const [key, s] of row.subcategories.get(f.id) || []) {
        const total = totals.get(key) || { label: s.label, n: 0 };
        totals.set(key, { ...total, n: total.n + s.n });
      }
    }
    const subs = [...totals].sort(([, a], [, b]) => b.n - a.n || a.label.localeCompare(b.label));
    return subs.length ? subs.map(([key, s]) => ({ id: `${f.id}/${key}`, family: f, key, label: s.label }))
      : [{ id: f.id, family: f }];
  });
  const observed = new Map(), expected = new Map();
  const margin = metric.key === "h3" ? POINT_MARGIN : 0;
  const add = (map, id, n) => map.set(id, (map.get(id) || 0) + n);
  const ratioCell = (n, e, best) => {
    if (!e) return "<td>n/a</td>";
    const ratio = n / e;
    return `<td${ratio === best ? ' class="win"' : ""} title="${n} in top / ${e.toFixed(1)} expected">` +
      `${n} <span class="note">· ${ratio.toFixed(1)}×</span></td>`;
  };
  let totalMethods = 0;
  const body = rows.map(row => {
    const counts = new Map();
    const { top } = row;
    totalMethods += top.length;
    for (const { family } of top) add(counts, family, 1);
    const size = id => row.methods.get(id)?.size || 0;
    const members = RANKING_FAMILIES.reduce((sum, f) => sum + size(f.id), 0);
    const cells = columns.map(col => {
      const sub = col.key !== undefined && row.subcategories.get(col.family.id)?.get(col.key);
      const n = col.key === undefined ? counts.get(col.id) || 0 : sub ? sub.n : 0;
      const e = top.length * (col.key === undefined ? size(col.id) : sub ? sub.size : 0) / members;
      add(observed, col.id, n);
      add(expected, col.id, e);
      return [n, e];
    });
    const best = Math.max(...cells.filter(([, e]) => e).map(([n, e]) => n / e));
    return `<tr><th class="name">${esc(row.d.title)}</th><td>${top.length}</td>` +
      `${cells.map(([n, e]) => ratioCell(n, e, best)).join("")}</tr>`;
  }).join("");
  const totals = columns.map(col => [observed.get(col.id) || 0, expected.get(col.id) || 0]);
  const best = Math.max(...totals.filter(([, e]) => e).map(([n, e]) => n / e));
  const total = `<tr class="family"><th class="name">All datasets</th><td>${totalMethods}</td>` +
    `${totals.map(([n, e]) => ratioCell(n, e, best)).join("")}</tr>`;
  const title = `${topLabel()} by family${margin && ranking.top !== ABOVE_MEAN ? ` · Including gaps < ${margin} H3 point` : ""}`;
  const split = columns.some(col => col.key !== undefined), depth = split ? 3 : 2;
  const familyHead = f => {
    const names = familyMembers(rows, f.id), span = columns.filter(col => col.family === f).length;
    const label = `${familyChip(f)}${esc(f.label)} (${names.length})`;
    const opened = ranking.openColumns.has(f.id);
    const text = isMixtureFamily(f.id) ? `<button type="button" class="toggle" data-column="${f.id}" aria-expanded="${opened}" ` +
      `title="${opened ? "Merge" : "Split by subcategory"}">${opened ? "▾" : "▸"} ${label}</button>` : label;
    const rowspan = split && span === 1 && !(opened && columns.some(col => col.family === f && col.key !== undefined)) ? 2 : 1;
    return `<th colspan="${span}" rowspan="${rowspan}" title="${esc(names.join("\n"))}">${text}</th>`;
  };
  const subHead = columns.filter(col => col.key !== undefined).map(col => `<th>${esc(col.label)}</th>`).join("");
  return `<table><caption>${title} <span>· ${esc(metric.title)} · count · ratio to the count expected from the ` +
    `family's share of methods on that dataset (1.0× = its size alone; pairs count once across weights) · ` +
    `n/a = not run · ▸ splits a mixture family by subcategory</span></caption><thead><tr><th class="name" rowspan="${depth}">Dataset</th>` +
    `<th rowspan="${depth}">Total</th>` +
    `<th colspan="${TAXONOMY_LEAVES.length}">Taxonomy groups</th>` +
    `<th colspan="${columns.length - TAXONOMY_LEAVES.length}">Fixed-weight mixtures (comb_h3)</th></tr><tr>` +
    `${RANKING_FAMILIES.map(familyHead).join("")}</tr>${split ? `<tr>${subHead}</tr>` : ""}</thead>` +
    `<tbody>${body}${total}</tbody></table>`;
}

// A signature's size with the mean signature as 1, on a graph with n nodes and m edges: ``scale`` in words,
// ``size(g)`` the structural multiplier where n and m fix it, ``factor`` the feature term (relative to the channel
// mean), and ``units`` how the value grows when every feature is multiplied by a.
const SIGNATURE_SCALES = {
  mean: { scale: "1", size: () => 1, factor: "", units: "a" },
  sum: { scale: "n", size: g => g.n, factor: "", units: "a" },
  max: { scale: "≥ 1 (mean + a few σ)", size: () => 1, factor: "", units: "a" },
  min: { scale: "≤ 1 (mean − a few σ)", size: () => 1, factor: "", units: "a" },
  std: { scale: "σ", size: () => 1, factor: "σ", units: "a" },
  skewness: { scale: "σ³ (signed)", size: () => 1, factor: "σ³", units: "a³" },
  kurtosis: { scale: "σ⁴", size: () => 1, factor: "σ⁴", units: "a⁴" },
  degree_weighted: { scale: "2m / (n − 1) ≈ mean degree",
                     size: g => 2 * g.m / (g.n - 1), factor: "", units: "a" },
  harmonic_weighted_mean: { scale: "1", size: () => 1, factor: "", units: "a" },
  closeness_weighted_mean: { scale: "1", size: () => 1, factor: "", units: "a" },
  bridge_weighted_mean: { scale: "1", size: () => 1, factor: "", units: "a" },
  degree_weighted_mean: { scale: "1", size: () => 1, factor: "", units: "a" },
  degree_weighted_sum: { scale: "2m", size: g => 2 * g.m, factor: "", units: "a" },
  betweenness_weighted: { scale: "≈ ℓ̄ − 1", size: null, factor: "", units: "a" },
  load_weighted: { scale: "≈ ℓ̄ − 1", size: null, factor: "", units: "a" },
  closeness_weighted: { scale: "≈ n / ℓ̄", size: null, factor: "", units: "a" },
  harmonic_weighted: { scale: "n(n − 1)·mean(1/dist), at most n(n − 1)", size: null, factor: "", units: "a" },
  pagerank_weighted: { scale: "1", size: () => 1, factor: "", units: "a" },
  hits_hub_weighted: { scale: "1", size: () => 1, factor: "", units: "a" },
  hits_authority_weighted: { scale: "1", size: () => 1, factor: "", units: "a" },
  bridge_weighted: { scale: "bridge endpoints (0 to n)", size: null, factor: "", units: "a" },
  scattering1_j1_q2: { scale: "n·Δ²", size: g => g.n, factor: "Δ²", units: "a²" },
  scattering2_j1_j2_q2: { scale: "n·Δ² (second order: smaller)",
                          size: g => g.n, factor: "Δ²", units: "a²" },
  tv: { scale: "m·Δ", size: g => g.m, factor: "Δ", units: "a" },
  p_laplacian: { scale: "m·Δ^1.5", size: g => g.m, factor: "Δ^1.5", units: "a^1.5" },
  raw_dirichlet: { scale: "m·Δ²", size: g => g.m, factor: "Δ²", units: "a²" },
  graph_shift_tv: { scale: "n·r", size: g => g.n, factor: "r", units: "a" },
  graph_shift_quadratic: { scale: "n·r² / 2", size: g => g.n / 2, factor: "r²", units: "a²" },
  moran: { scale: "I, in [−1, 1]", size: () => 1, factor: "I", units: "none" },
  geary: { scale: "c, in [0, 2]", size: () => 1, factor: "c", units: "none" },
  getis_ord: { scale: "≈ density 2m / (n(n − 1))",
               size: g => 2 * g.m / (g.n * (g.n - 1)), factor: "", units: "none" },
  laplacian_score: { scale: "in [0, 2]", size: () => 1, factor: "L", units: "none" },
  feature_assortativity: { scale: "in [−1, 1]", size: () => 1, factor: "ρ", units: "none" },
};
// The dataset's mean graph, from the Dataset statistics table (mean nodes, mean edges).
function meanGraph(ds) {
  const row = [...$("datasetStatsRows").rows].find(r => r.dataset.dataset === ds.name);
  if (!row) return null;
  const n = parseFloat(row.cells[4].textContent), m = parseFloat(row.cells[6].textContent.replace(/,/g, ""));
  return Number.isFinite(n) && Number.isFinite(m) && n > 1 ? { n, m } : null;
}
const sizeText = (v) => v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v >= 0.01 ? v.toFixed(2) : v.toExponential(1);
// Terms [{ weight, entry }] as one sum on the mean graph: known sizes add up by feature term, the rest stay symbolic.
function scaleSum(terms, graph) {
  const byFactor = new Map(), symbolic = [];
  for (const { weight, entry } of terms) {
    if (graph && entry.size) byFactor.set(entry.factor, (byFactor.get(entry.factor) || 0) + weight * entry.size(graph));
    else symbolic.push(`${weight === 1 ? "" : `${weight}·`}(${entry.scale})`);
  }
  return [...[...byFactor].sort((a, b) => b[1] - a[1]).map(([factor, v]) => factor ? `${sizeText(v)}·${factor}` : sizeText(v)),
          ...symbolic].join(" + ");
}

// Scales on every dataset's mean graph: one column per dataset.
function scaleTablesHtml() {
  const datasets = state.data.datasets.filter(d => d.name !== AVERAGE_DATASET);
  const graphs = datasets.map(meanGraph);
  const all = datasets.flatMap(d => d.cells.filter(onBackbone));
  const methods = new Set(all.filter(c => rankingFamily(c) && !isMixtureFamily(rankingFamily(c))).map(c => c.method));
  const missing = [...methods].filter(m => !SIGNATURE_SCALES[m]);
  const labels = new Map(all.filter(c => !c.weights).map(c => [c.method, c.label]));
  const columns = datasets.map((d, i) => `<th title="${graphs[i] ? `mean graph: n = ${graphs[i].n}, m = ${graphs[i].m}`
    : "no Dataset statistics row"}">${esc(d.title)}</th>`).join("");
  const singles = Object.entries(SIGNATURE_SCALES).filter(([method]) => methods.has(method)).map(([method, e]) => {
    const leaf = TAXONOMY_LEAVES.find(l => l.id === rankingFamily(all.find(c => c.method === method && !c.weights)));
    return `<tr><th class="name">${esc(labels.get(method) || method)}</th><td class="name">` +
      `${leaf ? `<span class="swatch" style="background:${leaf.color}"></span>${esc(leaf.label)}` : ""}</td>` +
      `<td class="name">${esc(e.scale)}</td><td>${e.units}</td>` +
      graphs.map(g => `<td>${g ? esc(scaleSum([{ weight: 1, entry: e }], g)) : "–"}</td>`).join("") + "</tr>";
  }).join("");
  return `<table><caption>Signature scales <span>· mean = 1 · Mean graph` +
    `${missing.length ? ` · Missing scale · ${esc(missing.join(", "))}` : ""}</span></caption><thead><tr>` +
    `<th class="name">Signature</th><th class="name">Family</th><th class="name">Scale (mean = 1)</th>` +
    `<th>Features × a gives</th>${columns}</tr></thead><tbody>${singles}</tbody></table>`;
}


// Fixed comparison cohort from the scale study. Exclude plain sum/mean, density-based
// Getis–Ord G, mixtures and later single-round normalization controls.
const SCALE_AWARE = new Set([
  "degree_weighted", "degree_weighted_sum", "closeness_weighted", "harmonic_weighted", "bridge_weighted",
  "betweenness_weighted", "load_weighted", "graph_shift_tv", "graph_shift_quadratic",
  "scattering1_j1_q2", "scattering2_j1_j2_q2", "tv", "p_laplacian", "raw_dirichlet",
]);
const SCALE_AGNOSTIC = new Set([
  "degree_weighted_mean", "pagerank_weighted", "hits_authority_weighted", "hits_hub_weighted",
  "std", "skewness", "kurtosis", "min", "max", "moran", "geary", "laplacian_score", "feature_assortativity",
]);

function scaleComparisonHtml() {
  const inputs = new Map([...$("inputActivation").querySelectorAll("figure[data-dataset]")]
    .map(f => [f.dataset.dataset, f.dataset]));
  const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
  const rows = [];
  for (const ds of state.data.datasets) {
    if (ds.name === AVERAGE_DATASET) continue;
    const singles = new Map();
    for (const c of ds.cells) {
      if (c.group === "mixture" || c.failed || c.provisional || c.seeds?.length !== 3 ||
          !(c.validation_retention >= state.data.retention_floor) || !Number.isFinite(c.metrics?.h3?.mean) ||
          !methodShown(c, ds)) continue;
      const previous = singles.get(c.method);
      if (!previous || c.validation_h3 > previous.validation_h3) singles.set(c.method, c);
    }
    const group = methods => [...methods].map(m => singles.get(m)).filter(Boolean);
    const a = group(SCALE_AWARE), b = group(SCALE_AGNOSTIC);
    if (!a.length || !b.length) continue;
    const score = list => mean(list.map(c => c.metrics.h3.mean));
    const input = inputs.get(ds.name);
    rows.push({ title: ds.title, active: input?.active, rho: input?.rho, a, b, x: score(a), y: score(b) });
  }
  const heading = "Average test H3 · Scale-aware vs scale-agnostic signatures";
  if (!rows.length) return `<p id="scaleComparison">${heading} · No dataset has eligible three-seed singles in both groups.</p>`;
  rows.sort((a, b) => (b.rho ?? -2) - (a.rho ?? -2));
  const signed = n => (n > 0 ? "+" : "") + n.toFixed(2);
  const scores = (x, y) => {
    const diff = x - y, tie = Math.abs(diff) <= POINT_MARGIN;
    return `<td${!tie && diff > 0 ? ' class="win"' : ""}>${x.toFixed(2)}</td>` +
      `<td${!tie && diff < 0 ? ' class="win"' : ""}>${y.toFixed(2)}</td>` +
      `<td class="${tie ? "note" : diff > 0 ? "win" : "lose"}">${tie ? "≈ " : ""}${signed(diff)}</td>`;
  };
  const names = cells => cells.map(c => esc(c.label)).join(", ");
  const body = rows.map(r => `<tr><th class="name" scope="row">${esc(r.title)}</th>` +
    `<td>${r.active == null ? "–" : Number(r.active).toFixed(1) + "%"}</td>` +
    `<td>${r.rho == null ? "–" : signed(Number(r.rho))}</td>${scores(r.x, r.y)}` +
    `<td title="Scale-aware · ${names(r.a)}&#10;Scale-agnostic · ${names(r.b)}">${r.a.length} / ${r.b.length}</td></tr>`).join("");
  const wins = rows.filter(r => r.x - r.y > POINT_MARGIN).length;
  const losses = rows.filter(r => r.y - r.x > POINT_MARGIN).length;
  return `<table id="scaleComparison"><caption>${heading}<span> · Scale-aware wins ${wins} · Ties ${rows.length - wins - losses} · Losses ${losses}</span></caption>` +
    `<thead><tr><th class="name">Dataset</th><th>Avg. input activation</th><th>Size–activation ρ</th>` +
    `<th>Scale-aware H3</th><th>Scale-agnostic H3</th><th>Δ H3</th><th>Signatures (aware / agnostic)</th></tr></thead>` +
    `<tbody>${body}<tr class="family"><th class="name" scope="row">Average · ${rows.length} datasets</th><td></td><td></td>` +
    `${scores(mean(rows.map(r => r.x)), mean(rows.map(r => r.y)))}<td></td></tr></tbody></table>` +
    `<p class="note">Δ H3 = aware − agnostic · ≈ within one point · Equal weight per signature, then per dataset. Hover over counts for names.<br>` +
    `Three completed seeds · Validation retention ≥ ${state.data.retention_floor}% · Excludes plain sum, mean, Getis–Ord G and single-round controls.<br>` +
    `Spearman ρ compares node count with the active share of GCN input channels across individual graphs, all splits. A dash means constant values or unavailable inputs.</p>`;
}

// These tables stay mounted while another study is open.
let lastTables, lastWins;
export function renderRanking() {
  Plotly.purge("plot");
  const filters = JSON.stringify([state.backbone, [...state.hiddenGroups], [...state.methodOff], [...state.methodOn], state.colors]);
  const controls = JSON.stringify([ranking.top, ranking.metric, ranking.order, [...ranking.open], [...ranking.openColumns]]);
  const sameFilters = lastTables?.data === state.data && lastTables.filters === filters;
  if (sameFilters && lastTables.controls === controls) {
    $("hidden").textContent = lastTables.notice;
    return renderWins();
  }
  const metric = RANKING_METRICS.find(m => m.key === ranking.metric) || RANKING_METRICS.find(m => m.key === "h3");
  const rows = rankingTable(metric);
  const option = (value, label, chosen) => `<option value="${value}"${value === chosen ? " selected" : ""}>${esc(label)}</option>`;
  $("hidden").textContent = rows.length ? "" : "No finished single signature or mixture is ticked.";
  $("rankingTables").innerHTML = `<div class="controls">` +
    `<label>Top <select data-ranking="top" title="A count, or every entry better than the dataset's mean">` +
    `${[...new Set([3, 5, 10, 15, 20, ranking.top, ABOVE_MEAN])].filter(v => v !== ABOVE_MEAN).sort((a, b) => a - b)
      .concat(ABOVE_MEAN).map(v => option(String(v), v === ABOVE_MEAN ? "> mean" : String(v), String(ranking.top))).join("")}</select></label>` +
    `<label>Rank by <select data-ranking="metric">${RANKING_METRICS.map(m => option(m.key, m.title, metric.key)).join("")}</select></label>` +
    `<label>Order families by <select data-ranking="order">${option("count", `Datasets in ${topLabel()}`, ranking.order)}` +
    `${option("share", `${topLabel()} share`, ranking.order)}</select></label>` +
    `<button type="button" data-scale-jump>Scale comparison ↓</button></div>` +
    (rows.length ? topMakeupHtml(rows, metric) + familyTableHtml(rows, metric) : "");
  if (!sameFilters) $("scaleTables").innerHTML = scaleComparisonHtml() + scaleTablesHtml();
  lastTables = { data: state.data, filters, controls, notice: $("hidden").textContent };
  renderWins();
}
$("rankingTables").addEventListener("change", (event) => {
  const key = event.target.dataset.ranking;
  if (!key) return;
  const value = key !== "top" || event.target.value === ABOVE_MEAN ? event.target.value : Number(event.target.value);
  if (key === "top" && !validTop(value)) {
    event.target.value = ranking.top;
    return;
  }
  ranking[key] = value;
  store.set(`ranking.${key}`, value);
  renderRanking();
});
$("rankingTables").addEventListener("click", (event) => {
  if (event.target.closest("[data-scale-jump]")) return $("scaleComparison").scrollIntoView({ block: "start", inline: "start" });
  const column = event.target.closest("button[data-column]")?.dataset.column;
  if (column) {
    if (!ranking.openColumns.delete(column)) ranking.openColumns.add(column);
    store.set("ranking.openColumns", [...ranking.openColumns]); return renderRanking();
  }
  const family = event.target.closest("button[data-family]")?.dataset.family;
  if (!family) return;
  if (!ranking.open.delete(family)) ranking.open.add(family);
  store.set("ranking.open", [...ranking.open]); renderRanking();
});

$("winsTable").addEventListener("change", (event) => {
  const key = event.target.dataset.budget;
  if (!key) return;
  ranking[key] = event.target.value;
  store.set(`ranking.${key}`, event.target.value);
  renderWins();
});

// A round within this many validation-H3 points of a configuration's kept round also counts as a win.
const ROUND_TIE_H3 = 0.5;
let winsData = null, winsExperiments = 0;  // the last loaded win data; redrawn when Top N or Rank by changes

// Per dataset, the Top N signatures and pairs by the ranked metric, by the ranking table's rules: one entry per
// signature or pair (a pair at its best weight by validation), taxonomy signatures and mixtures only, and near-ties
// for the last place when ranking by H3. Among them, count the winning rounds (kept round, plus rounds at the
// retention floor within ROUND_TIE_H3 validation H3 of it) and each pair's weight ratio.
function winTable(data, metric) {
  const value = c => c.metrics?.[metric.key]?.mean, sign = metric.lower ? -1 : 1;
  const margin = metric.key === "h3" ? POINT_MARGIN : 0;
  const better = c => validationRank(c, data.retention_floor);
  const datasets = data.datasets.map(d => {
    const members = new Map();
    for (const c of d.cells) {
      if (c.failed || c.below_floor || !Number.isInteger(c.round) || !Number.isFinite(c.validation_h3)
          || !Number.isFinite(value(c)) || (c.group !== "mixture" && !taxonomyLeaf(c))) continue;
      const key = memberKey(c);
      if (!members.has(key) || ranksAbove(better(c), better(members.get(key)))) members.set(key, c);
    }
    const ranked = [...members.values()].map(c => ({ c })).sort((a, b) => sign * (value(b.c) - value(a.c)));
    return { ...d, cells: topWithMargin(ranked, value, sign, margin).map(m => m.c) };
  });
  const wonRounds = c => Object.entries(c.by_round).filter(([, b]) => b.validation_retention >= data.retention_floor
    && b.validation_h3 >= c.validation_h3 - ROUND_TIE_H3).map(([r]) => Number(r));
  // A pair's weight split, larger share first: 90:10 and 10:90 are one split, since which component a study lists
  // first is bookkeeping (best single first in comb_h3_retention, node-centric first in comb_h3_red_green, ...).
  const ratio = c => c.components.map(m => Math.round(100 * c.weights[m])).sort((a, b) => b - a).join("∶");
  const isPair = c => c.weights && c.components?.length === 2;
  const ratios = [...new Set(datasets.flatMap(d => d.cells.filter(isPair).map(ratio)))]
    .sort((a, b) => parseInt(a) - parseInt(b));
  // Each pair's stronger component: the one whose own single run (same dataset and backbone) ranks higher by validation,
  // as a pair's weights are picked. A pair missing either single has no stronger side and is left out of that table.
  const singles = new Map(data.datasets.map(d => {
    const best = new Map();
    for (const c of [...d.cells, ...(d.hidden || [])]) {
      if (c.weights || c.components?.length !== 1 || c.components[0] !== c.method || !Number.isFinite(c.validation_h3)) continue;
      const key = `${c.backbone}|${c.method}`;
      if (!best.has(key) || ranksAbove(better(c), better(best.get(key)))) best.set(key, c);
    }
    return [d.name, best];
  }));
  const STRONGER_SHARES = ["10%", "30%", "50%", "70%", "90%"];
  const strongerShare = (c, name) => {
    const [x, y] = c.components.map(m => singles.get(name).get(`${c.backbone}|${m}`));
    if (!x || !y) return null;
    const strong = ranksAbove(better(y), better(x)) ? c.components[1] : c.components[0];
    return [`${Math.round(100 * c.weights[strong])}%`];
  };
  // Which family leads a pair: for a pair of two different taxonomy families with unequal weights, each family is
  // "in" it, and the one with the larger weight "leads" it. Pairs within one family would lead both ways; left out.
  const FAMILY_IDS = TAXONOMY_LEAVES.map(leaf => leaf.id);
  const familyLead = c => {
    const leaves = c.components.map(method => taxonomyLeaf({ method })?.id);
    const [wx, wy] = c.components.map(m => c.weights[m]);
    if (!leaves[0] || !leaves[1] || leaves[0] === leaves[1] || wx === wy) return null;
    return { lead: [leaves[wx > wy ? 0 : 1]], present: leaves };
  };
  // Per entry, the keys it won and the keys it could win: rounds with finished seeds, and every ratio for a pair.
  const rows = datasets.map(d => ({
    title: datasetTitle(d.name), rounds: d.cells.map(wonRounds), roundsRun: d.cells.map(c => Object.keys(c.by_round).map(Number)),
    ratios: d.cells.filter(isPair).map(c => [ratio(c)]), ratiosRun: d.cells.filter(isPair).map(() => ratios),
    stronger: d.cells.filter(isPair).map(c => strongerShare(c, d.name)).filter(Boolean),
    leads: d.cells.filter(isPair).map(familyLead).filter(Boolean),
  }));
  for (const row of rows) {
    row.strongerRun = row.stronger.map(() => STRONGER_SHARES);
    [row.led, row.ledRun] = [row.leads.map(l => l.lead), row.leads.map(l => l.present)];
  }
  rows.push({ title: "All datasets", ...Object.fromEntries(["rounds", "roundsRun", "ratios", "ratiosRun", "stronger", "strongerRun",
                                                             "led", "ledRun"]
    .map(key => [key, rows.flatMap(r => r[key])])) });
  // n wins out of the m entries that ran the key; the share and the green "most" are n / m.
  const cells = (won, run, keys) => {
    const counts = keys.map(key => [won.filter(v => v.includes(key)).length, run.filter(v => v.includes(key)).length]);
    const best = Math.max(...counts.filter(([, m]) => m).map(([n, m]) => n / m));
    return `<td>${won.length}</td>` + counts.map(([n, m]) => !m ? "<td>—</td>" :
      `<td${n / m === best ? ' class="most"' : ""}>${n} <span class="note">/ ${m}</span><small>${(100 * n / m).toFixed(1)}%</small></td>`).join("");
  };
  const table = (caption, head, part) => `<table aria-describedby="winsNote"><caption>${caption}</caption>` +
    `<thead><tr><th>Dataset</th>${head}</tr></thead><tbody>` +
    rows.map(row => `<tr><th scope="row">${esc(row.title)}</th>${part(row)}</tr>`).join("") + "</tbody></table>";
  return table("Rounds · α/β/γ", `<th>In top</th>${ROUND_WEIGHTS.map((w, i) => `<th>r${i}<small>${w}</small></th>`).join("")}`,
               row => cells(row.rounds, row.roundsRun, ALL_ROUND_IDS)) +
    table("Mixture weights · larger share : smaller share", `<th>Pairs</th>${ratios.map(r => `<th>${r}</th>`).join("")}`,
          row => cells(row.ratios, row.ratiosRun, ratios)) +
    table("Weight on the stronger single · its share of the pair",
          `<th>Pairs</th>${STRONGER_SHARES.map(s => `<th>${s}</th>`).join("")}`,
          row => cells(row.stronger, row.strongerRun, STRONGER_SHARES)) +
    table("Larger weight by family · how often the family's signature leads its pair",
          `<th>Pairs</th>${TAXONOMY_LEAVES.map(leaf => `<th>${familyChip(leaf)}${esc(leaf.label)}</th>`).join("")}`,
          row => cells(row.led, row.ledRun, FAMILY_IDS));
}

// Spearman rank correlation of two equal-length value lists (average ranks on ties).
function spearman(xs, ys) {
  const ranks = vs => {
    const order = vs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), out = Array(vs.length);
    for (let i = 0; i < order.length;) {
      let j = i;
      while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
      for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2;
      i = j + 1;
    }
    return out;
  };
  const [rx, ry] = [ranks(xs), ranks(ys)], mean = (xs.length - 1) / 2;
  const cov = rx.reduce((s, r, i) => s + (r - mean) * (ry[i] - mean), 0);
  const sd = v => Math.sqrt(v.reduce((s, r) => s + (r - mean) ** 2, 0));
  return cov / (sd(rx) * sd(ry));
}

const median = vs => { const s = [...vs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// The usual ranking (``all``: entry key -> value) against another one (``fixed``), on the entries both have (at least
// 5): Spearman rho, the share of the usual Top N still in the other's Top N (``topFixed``, its keys), and whether the
// two #1s overlap (entries within ROUND_TIE_H3 of the best when ranking by H3). None with fewer than 5 shared entries.
function compareRankings(all, fixed, metric) {
  const sign = metric.lower ? -1 : 1;
  const margin = metric.key === "h3" ? POINT_MARGIN : 0, tie = metric.key === "h3" ? ROUND_TIE_H3 : 0;
  const keys = [...all.keys()].filter(key => fixed.has(key));
  if (keys.length < 5) return null;
  const ranked = values => keys.map(key => ({ c: { key, v: values.get(key) } })).sort((a, b) => sign * (b.c.v - a.c.v));
  const top = values => new Set(topWithMargin(ranked(values), o => o.v, sign, margin).map(m => m.c.key));
  const first = values => { const best = ranked(values)[0].c.v; return keys.filter(key => sign * (best - values.get(key)) <= tie); };
  const [topAll, topFixed, firstFixed] = [top(all), top(fixed), new Set(first(fixed))];
  return { rho: spearman(keys.map(key => all.get(key)), keys.map(key => fixed.get(key))),
           kept: [...topAll].filter(key => topFixed.has(key)).length / topAll.size,
           same: first(all).some(key => firstFixed.has(key)), topAll, topFixed };
}

// The ranking with each entry at its kept round (all rounds) against every entry at one fixed round. Same population
// as the wins tables, on the page's backbone; a pair takes its best weight by validation at that round, and an entry
// below the retention floor at the round drops out. Compared on the entries both rankings have (at least 5).
function roundRankingTable(data, metric) {
  const floor = data.retention_floor;
  const pick = (map, key, entry) => {
    const rank = e => validationRank(e, floor);
    if (!map.has(key) || ranksAbove(rank(entry), rank(map.get(key)))) map.set(key, entry);
  };
  const rows = data.datasets.map(d => {
    const kept = new Map(), byRound = new Map();
    for (const c of d.cells) {
      if (c.failed || !onBackbone(c) || (c.group !== "mixture" && !taxonomyLeaf(c))) continue;
      const key = memberKey(c);
      if (!c.below_floor && Number.isFinite(c.validation_h3) && Number.isFinite(c.metrics?.[metric.key]?.mean))
        pick(kept, key, { ...c, value: c.metrics[metric.key].mean });
      for (const [round, b] of Object.entries(c.by_round || {})) {
        if (!Number.isFinite(b.validation_h3) || !Number.isFinite(b.metrics?.[metric.key]?.mean)) continue;
        if (!byRound.has(round)) byRound.set(round, new Map());
        pick(byRound.get(round), key, { ...b, value: b.metrics[metric.key].mean });
      }
    }
    const values = map => new Map([...map].filter(([, e]) => e.validation_retention >= floor).map(([key, e]) => [key, e.value]));
    return { title: datasetTitle(d.name),
             rounds: ALL_ROUND_IDS.map(round => byRound.has(String(round))
               ? compareRankings(values(kept), values(byRound.get(String(round))), metric) : null) };
  });
  const cell = r => !r ? "<td>—</td>" :
    `<td${r.rho >= 0.9 ? ' class="most"' : ""}>${r.rho.toFixed(2)}<small>top ${(100 * r.kept).toFixed(0)}% · #1 ${r.same ? "same" : "changed"}</small></td>`;
  const summary = ALL_ROUND_IDS.map((round, i) => {
    const rs = rows.map(row => row.rounds[i]).filter(Boolean);
    if (!rs.length) return "<td>—</td>";
    const rho = median(rs.map(r => r.rho)), kept = rs.reduce((s, r) => s + r.kept, 0) / rs.length;
    return `<td${rho >= 0.9 ? ' class="most"' : ""}>${rho.toFixed(2)}<small>top ${(100 * kept).toFixed(0)}% · ` +
      `#1 same ${rs.filter(r => r.same).length} / ${rs.length}</small></td>`;
  }).join("");
  return `<table aria-describedby="winsNote"><caption>One round vs all rounds · rank correlation with the ranking ` +
    `over all rounds</caption><thead><tr><th>Dataset</th>${ROUND_WEIGHTS.map((w, i) => `<th>r${i}<small>${w}</small></th>`).join("")}` +
    `</tr></thead><tbody>` + rows.map(row => `<tr><th scope="row">${esc(row.title)}</th>${row.rounds.map(cell).join("")}</tr>`).join("") +
    `<tr><th scope="row">All datasets</th>${summary}</tr></tbody></table>`;
}

// Equal budget: every entry picks its result by validation from the same rounds; a pair either at 50:50 alone (the
// singles' budget exactly) or at its best of five weights (five times a single's budget). A round counts only with
// all FULL_SEEDS seeds finished.
const BUDGET_ROUNDS = { "0,5,6": [0, 5, 6], "0-6": [0, 1, 2, 3, 4, 5, 6] };
const FULL_SEEDS = 3;
ranking.budgetRounds = BUDGET_ROUNDS[store.get("ranking.budgetRounds")] ? store.get("ranking.budgetRounds") : "0,5,6";
ranking.budgetWeights = store.get("ranking.budgetWeights") === "best" ? "best" : "even";
const isEven = c => !c.weights || c.components.every(m => c.weights[m] === c.weights[c.components[0]]);

// Per dataset (page backbone, taxonomy singles and mixtures): each entry's selection budget, i.e. the distinct
// round × weight settings with finished seeds its result was picked from, and the ranking with every entry picked from
// the same budget, against the usual one (kept round, best weight). An entry missing a budget setting, or below the
// retention floor at its pick, is left out of the equal-budget ranking.
function budgetTables(data, metric) {
  const floor = data.retention_floor, rounds = BUDGET_ROUNDS[ranking.budgetRounds];
  const value = b => b.metrics?.[metric.key]?.mean, rank = b => validationRank(b, floor);
  const rows = data.datasets.map(d => {
    const entries = new Map();  // key -> { label, pair, kept (usual pick), settings: weight key -> round -> by-round result }
    for (const c of d.cells) {
      if (c.failed || !onBackbone(c) || (c.group !== "mixture" && !taxonomyLeaf(c))) continue;
      const key = memberKey(c);
      if (!entries.has(key)) entries.set(key, { label: c.label, pair: !!pairKey(c), kept: null, settings: new Map() });
      const entry = entries.get(key), weight = c.weights ? JSON.stringify(c.weights) : "";
      if (!c.below_floor && Number.isFinite(c.validation_h3) && Number.isFinite(value(c))
          && (!entry.kept || ranksAbove(rank(c), rank(entry.kept)))) entry.kept = c;
      if (!entry.settings.has(weight)) entry.settings.set(weight, { even: isEven(c), label: c.label, byRound: new Map() });
      for (const [round, b] of Object.entries(c.by_round || {})) entry.settings.get(weight).byRound.set(Number(round), b);
    }
    const usual = new Map(), equal = new Map(), budgets = new Map(), picked = new Map();  // picked: key -> label at its pick
    for (const [key, entry] of entries) {
      budgets.set(key, [...entry.settings.values()].reduce((n, s) => n + s.byRound.size, 0));
      if (entry.kept && entry.kept.validation_retention >= floor) usual.set(key, value(entry.kept));
      const settings = [...entry.settings.values()].filter(s => ranking.budgetWeights === "best" || s.even);
      const picks = settings.flatMap(s => rounds.map(r => ({ b: s.byRound.get(r), label: s.label })));
      if (!settings.length || picks.some(({ b }) => !b || b.seeds?.length < FULL_SEEDS || !Number.isFinite(b.validation_h3)
                                                   || !Number.isFinite(value(b)))) continue;
      const best = picks.reduce((x, y) => ranksAbove(rank(y.b), rank(x.b)) ? y : x);
      if (best.b.validation_retention < floor) continue;
      equal.set(key, value(best.b));
      picked.set(key, best.label);
    }
    return { title: datasetTitle(d.name), entries, budgets, usual, equal, picked, result: compareRankings(usual, equal, metric) };
  }).filter(row => row.entries.size);
  const spread = vs => !vs.length ? "–" : `${median(vs)} <span class="note">(${Math.min(...vs)}–${Math.max(...vs)})</span>`;
  // A pair's label without its weight split, since its budget covers all of its weights.
  const listed = (row, keys) => [...keys].map(k => `${row.entries.get(k).label.replace(/ \(\d+\/\d+\)$/, "")}: ` +
    `${row.budgets.get(k)}`).sort().join("\n");
  const budgetRow = row => {
    const keys = pair => [...row.entries.keys()].filter(k => row.entries.get(k).pair === pair);
    const inTop = pair => [...(row.result?.topAll || [])].filter(k => row.entries.get(k).pair === pair);
    return `<tr><th scope="row">${esc(row.title)}</th>` + [keys(false), keys(true), inTop(false), inTop(true)].map(ks =>
      `<td title="${esc(listed(row, ks))}">${spread(ks.map(k => row.budgets.get(k)))}</td>`).join("") + "</tr>";
  };
  const equalRow = row => {
    const r = row.result;
    if (!r) return `<tr><th scope="row">${esc(row.title)}</th><td>${row.equal.size} / ${row.usual.size}</td><td colspan="4">—</td></tr>`;
    const names = [...r.topFixed].map(k => `${r.topAll.has(k) ? "" : "<b>new</b> "}${esc(row.picked.get(k))}`).join(" · ");
    return `<tr><th scope="row">${esc(row.title)}</th><td>${row.equal.size} / ${row.usual.size}</td>` +
      `<td${r.rho >= 0.9 ? ' class="most"' : ""}>${r.rho.toFixed(2)}</td><td>${(100 * r.kept).toFixed(0)}%</td>` +
      `<td>${r.same ? "same" : "changed"}</td><td class="name">${names}</td></tr>`;
  };
  const compared = rows.map(row => row.result).filter(Boolean);
  const option = (value, label, chosen) => `<option value="${value}"${value === chosen ? " selected" : ""}>${label}</option>`;
  return `<div class="controls">Equal budget · <label>Rounds <select data-budget="budgetRounds">` +
    `${option("0,5,6", "0, 5, 6", ranking.budgetRounds)}${option("0-6", "0–6", ranking.budgetRounds)}</select></label>` +
    `<label>Pairs at <select data-budget="budgetWeights">${option("even", "50:50 only (same budget as a single)", ranking.budgetWeights)}` +
    `${option("best", "best of 5 weights (5× a single)", ranking.budgetWeights)}</select></label></div>` +
    `<table aria-describedby="winsNote"><caption>Selection budget · settings (round × weight) each entry's result was ` +
    `picked from</caption><thead><tr><th>Dataset</th><th>Singles</th><th>Pairs</th><th>Singles in ${esc(topLabel())}</th>` +
    `<th>Pairs in ${esc(topLabel())}</th></tr></thead><tbody>${rows.map(budgetRow).join("")}</tbody></table>` +
    `<table aria-describedby="winsNote"><caption>Equal budget · rounds ${rounds.join(", ")} for every entry, pairs ` +
    `${ranking.budgetWeights === "best" ? "at their best of 5 weights" : "at 50:50 only"}</caption><thead><tr><th>Dataset</th>` +
    `<th>Ranked</th><th>ρ vs usual</th><th>${esc(topLabel())} kept</th><th>#1</th><th class="name">${esc(topLabel())} at equal budget</th>` +
    `</tr></thead><tbody>${rows.map(equalRow).join("")}<tr><th scope="row">All datasets</th><td></td>` +
    (compared.length ? `<td>${median(compared.map(r => r.rho)).toFixed(2)}</td>` +
      `<td>${(100 * compared.reduce((s, r) => s + r.kept, 0) / compared.length).toFixed(0)}%</td>` +
      `<td>same ${compared.filter(r => r.same).length} / ${compared.length}</td><td></td>` : `<td colspan="4">—</td>`) +
    `</tr></tbody></table>`;
}

function renderWins() {
  if (!winsData || winsQuery !== winQuery()) return;
  const controls = JSON.stringify([ranking.top, ranking.metric, state.backbone]);
  if (lastWins?.data === winsData && lastWins.controls === controls) return;
  const metric = RANKING_METRICS.find(m => m.key === ranking.metric) || RANKING_METRICS.find(m => m.key === "h3");
  // Budget tables hidden for now (21 Dec); append budgetTables(winsData, metric) and its two notes below to show them.
  $("winsTable").innerHTML = winTable(winsData, metric) + roundRankingTable(winsData, metric);
  const floor = winsData.retention_floor;
  $("winsNote").innerHTML = [
    `<b>In top</b> · the signatures and pairs counted on each dataset: ${esc(topLabel())} by ${esc(metric.title)}` +
    `${metric.key === "h3" && ranking.top !== ABOVE_MEAN ? ` (with gaps < ${POINT_MARGIN} H3 point to the last place)` : ""}, ` +
    `one entry per signature or pair (a pair at its best weight by validation H3).`,
    `<b>Round cells, n / m</b> · m = entries in the top that have this round on finished seeds (r7 and r8 ran only ` +
    `for some cells); n = those for which this round wins: it is their kept round (best validation H3 at ≥ ${floor}% ` +
    `validation retention) or within ${ROUND_TIE_H3} validation H3 of it at ≥ ${floor}% retention. An entry can win ` +
    `several rounds, so a row's percentages can add up to more than 100%.`,
    `<b>Mixture weights</b> · Pairs = mixtures in the top. Cells, n / m · m = those pairs (each ran all five ` +
    `weights); n = pairs whose best weight is this split. 90:10 counts both 0.9/0.1 and 0.1/0.9: which component a ` +
    `study lists first is bookkeeping, so only how uneven the split is counts.`,
    `<b>Weight on the stronger single</b> · the stronger component is the one whose own single run ranks higher by ` +
    `validation H3 (at ≥ ${floor}% retention first) on that dataset and backbone. Cells, n / m · m = top pairs with ` +
    `both singles run; n = pairs whose best weight gives the stronger single this share. 90% = the stronger single ` +
    `dominates, 10% = the weaker one does.`,
    `<b>Larger weight by family</b> · Pairs = top pairs of two different families with unequal weights. Cells, ` +
    `n / m · m = those pairs with a signature of this family; n = those where it has the larger weight. 50% = no ` +
    `preference; above 50% = the family usually leads its mixture.`,
    `<b>One round vs all rounds</b> · ranks this dataset's signatures and pairs (${esc(state.backbone.toUpperCase())}) ` +
    `by ${esc(metric.title)} with every entry at one round, against the usual ranking where each entry keeps its own ` +
    `round. A pair takes its best weight by validation at that round; entries below ${floor}% validation retention ` +
    `drop out. Cell = Spearman rank correlation (green ≥ 0.9) · top = share of the all-rounds ${esc(topLabel())} ` +
    `still in the one-round top · #1 same = the entries within ${ROUND_TIE_H3} of the best overlap. All datasets = ` +
    `median correlation, mean top share, datasets with the same #1.`,
    // `<b>Selection budget</b> · per entry, the distinct round × weight settings with finished seeds its result was ` +
    // `picked from by validation H3: 7 for a single on rounds 0–6, 9 with r7/r8, 15 for a pair on rounds 0, 5, 6, 35 on ` +
    // `rounds 0–6. Cell = median (range) over the dataset's entries; hover for every entry's count. More settings = more ` +
    // `chances to land a high validation pick.`,
    // `<b>Equal budget</b> · every entry re-picked by validation H3 from the same rounds (all ${FULL_SEEDS} seeds ` +
    // `finished at each), a pair at 50:50 only (exactly a single's budget) or at its best of 5 weights. Entries missing ` +
    // `one of those settings, or below ${floor}% validation retention at the pick, drop out. Ranked = entries at equal ` +
    // `budget / entries in the usual ranking · ρ = Spearman on the entries both have · ${esc(topLabel())} kept = share of ` +
    // `the usual top still in the equal-budget top · <b>new</b> = not in the usual top.`,
    `% = n / m · green = highest % in the row · — = not run · ${winsExperiments} experiments · all backbones · finished seeds.`,
  ].join("<br>");
  lastWins = { data: winsData, controls };
}

let winsQuery, winsRequest = 0;
function winQuery() {
  const names = state.experiments.map(e => e.name);
  const floor = state.floor === null ? "" : `&floor=${state.floor}`;
  return `/api/experiment?name=${encodeURIComponent(names.join(","))}&seeds=finished&by_round=1${floor}`;
}

export async function loadWins(snapshot, check = false) {
  const request = ++winsRequest, url = winQuery();
  const current = () => request === winsRequest && state.study?.view === "ranking" && url === winQuery();
  if (url !== winsQuery) {
    winsData = lastWins = null;
    $("winsTable").replaceChildren();
    $("winsNote").textContent = "Loading wins across all experiments…";
  }
  try {
    const names = state.experiments.map(e => e.name);
    if (!names.length) throw new Error("No experiments");
    const data = snapshot
      ? winsData || snapshotExperiment(snapshot, names, null, state.floor)
      : (await loadResult(url, { check })).payload;
    if (!current()) return;
    winsQuery = url;
    winsData = data;
    winsExperiments = names.length;
    renderWins();
  } catch (error) {
    if (!current()) return;
    lastWins = null;
    $("winsTable").replaceChildren();
    $("winsNote").textContent = `Win counts unavailable (${error.message})`;
  }
}
