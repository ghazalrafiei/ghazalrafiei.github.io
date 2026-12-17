import { ALL_MIXTURES, ALL_ROUND_IDS, PANELS, ROUND_WEIGHTS, STANDARD_SINGLE_GRIDS } from "../dashboard/config.mjs";
import { $, datasetTitle, onBackbone, state, store } from "../dashboard/state.mjs";
import { MIXTURE_SHADES, TAXONOMY_LEAVES, leafRankingByDataset, rankLeaves, mixtureShade, taxonomyLeaf } from "../dashboard/taxonomy.mjs";
import { groupColor, methodShown, shadeColor } from "../dashboard/methods.mjs";
import { barNumber } from "../dashboard/plot.mjs";
import { AVERAGE_DATASET, keepBestWeights, pairKey, ranksAbove, snapshotExperiment } from "../dashboard/results.mjs";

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
const RANKING_METRICS = PANELS.map(([key, title]) => ({ key, title: title.replace(/ [↑↓]$/, ""), lower: title.endsWith("↓") }));
const POINT_MARGIN = 1;
const validTop = n => Number.isSafeInteger(n) && n > 0;
const savedTop = store.get("ranking.top", 10);

const ranking = { top: validTop(savedTop) ? savedTop : 10, metric: store.get("ranking.metric", "h3"),
                  order: store.get("ranking.order") === "share" ? "share" : "count", open: new Set(store.get("ranking.open", [])) };
const esc = (text) => String(text).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const rankingFamily = c => mixtureShade(c)?.id || taxonomyLeaf(c)?.id;
const memberKey = (c) => pairKey(c) || c.method;

// Keep one validation-selected result per method before computing either table.
function rankingTable(metric) {
  const value = c => c.metrics?.[metric.key]?.mean, sign = metric.lower ? -1 : 1;
  const better = c => [c.validation_retention >= state.data.retention_floor, c.validation_h3 ?? -Infinity];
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
    const top = topWithMargin(rankedMembers({ methods, value }, sign), ranking.top, value, sign, margin);
    const topCells = new Set(top.map(m => m.c));
    // Keep empty groups for coverage denominators. Each qualifying method contributes
    // once to its family, even when several pairs share one category label.
    const members = new Map();
    for (const [id, byKey] of methods) {
      const grouped = new Map();
      members.set(id, grouped);
      const leaves = id === "mixture:top_of_two" && (leafRankingByDataset.get(d.name) || rankLeaves(d));
      for (const [method, c] of byKey) {
        const within = id === "mixture:top_two" && mixtureShade(c).leaf;
        const categories = within ? [within] : leaves && TAXONOMY_LEAVES.filter(leaf =>
          leaves.get(leaf.id).some(m => c.components.includes(m.method)));
        const key = categories ? categories.map(leaf => leaf.id).join("+") : method;
        const label = categories ? categories.map(leaf => leaf.label).join(" + ") : c.label;
        if (!grouped.has(key)) grouped.set(key, { label, within, cells: [] });
        if (topCells.has(c)) grouped.get(key).cells.push(c);
      }
    }
    return { d, top, members, methods };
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
    `<th title="Datasets with at least one qualifying result / datasets with results">Datasets in Top ${ranking.top}</th>` +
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
  return `<table><caption>Top ${ranking.top} appearances <span>· Average ${esc(metric.title)} ± population SD across qualifying methods${metric.key === "h3" ? ` · Including gaps < ${POINT_MARGIN} H3 point` : ""} · – = no qualifying result</span></caption><thead>${head}</thead><tbody>${body}</tbody></table>`;

}

// Every member on a dataset (single signature, or pair at its kept weight), best ranked-metric value first.
const rankedMembers = (row, sign) => [...row.methods].flatMap(([family, byKey]) =>
  [...byKey.values()].map(c => ({ family, c }))).sort((a, b) => sign * (row.value(b.c) - row.value(a.c)));
function familyChip(family) {
  const fill = family.leaf ? shadeColor(family.shade) : groupColor(family);
  return `<span class="swatch" style="background:${fill}" title="${esc(family.label)}"></span>`;
}
function topWithMargin(ranked, count, value, sign, margin) {
  if (ranked.length <= count) return ranked;
  const cutoff = value(ranked[count - 1].c);
  return ranked.filter((m, i) => i < count || sign * (cutoff - value(m.c)) < margin);
}

// A family's distinct methods (signatures, or pairs) on the datasets shown, by label: the header's count and hover.
// One entry per method key; a label merged on one dataset ("Betweenness = Newman's load") uses its first label seen.
const familyMembers = (rows, id) => [...new Map(rows.flatMap(row => [...(row.methods.get(id) || [])])
  .reverse().map(([key, c]) => [key, c.label])).values()].sort((a, b) => a.localeCompare(b));
// Count each family in the top N, including near-ties for the last spot when ranking by H3.
function topMakeupHtml(rows, metric) {
  const totals = new Map();
  const margin = metric.key === "h3" ? POINT_MARGIN : 0;
  let totalMethods = 0;
  const body = rows.map(row => {
    const counts = new Map();
    const { top } = row;
    totalMethods += top.length;
    for (const { family } of top) {
      counts.set(family, (counts.get(family) || 0) + 1);
      totals.set(family, (totals.get(family) || 0) + 1);
    }
    const most = Math.max(...counts.values());
    return `<tr><th class="name">${esc(row.d.title)}</th><td>${top.length}</td>${RANKING_FAMILIES.map(f => {
      const n = counts.get(f.id) || 0;
      return `<td${n && n === most ? ' class="win"' : ""}>${n || "–"}</td>`; }).join("")}</tr>`;
  }).join("");
  const most = Math.max(...totals.values());
  const total = `<tr class="family"><th class="name">All datasets</th><td>${totalMethods}</td>${RANKING_FAMILIES.map(f => {
    const n = totals.get(f.id) || 0;
    return `<td${n && n === most ? ' class="win"' : ""}>${n}</td>`; }).join("")}</tr>`;
  const title = `Top ${ranking.top} by family${margin ? ` · Including gaps < ${margin} H3 point` : ""}`;
  return `<table><caption>${title} <span>· ${esc(metric.title)}</span></caption><thead><tr><th class="name" rowspan="2">Dataset</th>` +
    `<th rowspan="2">Total</th>` +
    `<th colspan="${TAXONOMY_LEAVES.length}">Taxonomy groups</th>` +
    `<th colspan="${MIXTURE_SHADES.length}">Fixed-weight mixtures (comb_h3)</th></tr><tr>` +
    `${RANKING_FAMILIES.map(f => { const names = familyMembers(rows, f.id);
      return `<th title="${esc(names.join("\n"))}">${familyChip(f)}${esc(f.label)} (${names.length})</th>`; }).join("")}</tr></thead>` +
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

// Mixture scales (Σ weight × scale) are commented out below.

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
  // Mixture scales table.
  // const pairs = new Map();  // sorted components -> dataset -> cell at its kept weight
  // datasets.forEach(d => d.cells.filter(c => c.group === "mixture" && c.weights && onBackbone(c)).forEach(c => {
  //   const key = [...c.components].sort().join("+");
  //   if (!pairs.has(key)) pairs.set(key, new Map());
  //   if (!pairs.get(key).has(d.name)) pairs.get(key).set(d.name, c);
  // }));
  // const mixtureRows = [...pairs.values()]
  //   .sort((a, b) => [...a.values()][0].label.localeCompare([...b.values()][0].label)).map(byDataset => {
  //     const first = [...byDataset.values()][0];
  //     const missingScale = first.components.filter(m => !SIGNATURE_SCALES[m]);
  //     if (missingScale.length) {
  //       return `<tr><th class="name">${esc(first.label)}</th><td class="name" colspan="${datasets.length + 1}">` +
  //         `no scale for ${esc(missingScale.join(", "))}</td></tr>`;
  //     }
  //     const units = [...new Set(first.components.map(m => SIGNATURE_SCALES[m].units))];
  //     return `<tr><th class="name">${esc(first.label)}</th><td class="${units.length > 1 ? "lose" : ""}">${units.join(" + ")}</td>` +
  //       datasets.map((d, i) => {
  //         const c = byDataset.get(d.name);
  //         if (!c) return "<td>–</td>";
  //         const terms = c.components.map(m => ({ weight: c.weights[m], entry: SIGNATURE_SCALES[m] }));
  //         return `<td title="weights ${weightText(c)}">${esc(finalScale(terms, graphs[i]))}</td>`;
  //       }).join("") + "</tr>";
  //   }).join("");
  return `<table><caption>Signature scales <span>· mean = 1 · Mean graph` +
    `${missing.length ? ` · Missing scale · ${esc(missing.join(", "))}` : ""}</span></caption><thead><tr>` +
    `<th class="name">Signature</th><th class="name">Family</th><th class="name">Scale (mean = 1)</th>` +
    `<th>Features × a gives</th>${columns}</tr></thead><tbody>${singles}</tbody></table>`;
  // + `<table><caption>Mixture scales <span>· Σ weight × scale · Feature terms = 1 · Red = different scaling</span></caption><thead><tr><th class="name">Mixture</th><th>Features × a gives</th>${columns}</tr></thead>` +
  // `<tbody>${mixtureRows || `<tr><td class="name" colspan="${datasets.length + 2}">No fixed-weight mixture.</td></tr>`}` +
  // `</tbody></table>`;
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
      // The dashboard can draw identical methods together. Give each signature one vote.
      for (const { method, label } of c.methods || [c]) {
        const previous = singles.get(method);
        if (!previous || c.validation_h3 > previous.validation_h3) singles.set(method, { ...c, label });
      }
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

export function renderRanking() {
  Plotly.purge("plot");
  const metric = RANKING_METRICS.find(m => m.key === ranking.metric) || RANKING_METRICS.find(m => m.key === "h3");
  const rows = rankingTable(metric);
  const option = (value, label, chosen) => `<option value="${value}"${value === chosen ? " selected" : ""}>${esc(label)}</option>`;
  $("hidden").textContent = rows.length ? "" : "No finished single signature or mixture is ticked.";
  $("rankingTables").innerHTML = `<div class="controls">` +
    `<label>Top <input type="number" data-ranking="top" min="1" step="1" required value="${ranking.top}" style="width: 5em"></label>` +
    `<label>Rank by <select data-ranking="metric">${RANKING_METRICS.map(m => option(m.key, m.title, metric.key)).join("")}</select></label>` +
    `<label>Order families by <select data-ranking="order">${option("count", `Datasets in Top ${ranking.top}`, ranking.order)}` +
    `${option("share", `Top ${ranking.top} share`, ranking.order)}</select></label>` +
    `<button type="button" data-scale-jump>Scale comparison ↓</button></div>` +
    (rows.length ? topMakeupHtml(rows, metric) + familyTableHtml(rows, metric) : "") +
    scaleComparisonHtml() + scaleTablesHtml();
}
$("rankingTables").addEventListener("change", (event) => {
  const key = event.target.dataset.ranking;
  if (!key) return;
  const value = key === "top" ? event.target.valueAsNumber : event.target.value;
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
  const family = event.target.closest("button[data-family]")?.dataset.family;
  if (!family) return;
  if (!ranking.open.delete(family)) ranking.open.add(family);
  store.set("ranking.open", [...ranking.open]); renderRanking();
});

// Count the validation-selected round for each configuration, and the best ratio per pair and backbone.
function winTable(data) {
  const datasets = data.datasets.map(d => ({ ...d, cells: d.cells.filter(c =>
    !c.failed && !c.below_floor && Number.isInteger(c.round) && Number.isFinite(c.validation_h3)) }));
  const ratio = c => c.components.map(m => Math.round(100 * c.weights[m])).join("∶");
  const pairs = datasets.map(d => ({ ...d, cells: d.cells.filter(c => c.weights && c.components?.length === 2) }));
  const ratios = [...new Set(pairs.flatMap(d => d.cells.map(ratio)))].sort((a, b) => parseInt(a) - parseInt(b));
  const selected = keepBestWeights({ ...data, datasets: pairs }).datasets;
  const rows = datasets.map((d, i) => ({
    title: datasetTitle(d.name), rounds: d.cells.map(c => c.round), ratios: selected[i].cells.map(ratio),
  }));
  rows.push({ title: "All datasets", rounds: rows.flatMap(r => r.rounds), ratios: rows.flatMap(r => r.ratios) });
  const cells = (values, keys) => {
    const counts = keys.map(key => values.filter(v => v === key).length);
    const max = Math.max(...counts);
    return `<td>${values.length}</td>` + counts.map(n => !values.length ? "<td>—</td>" :
      `<td${n === max ? ' class="most"' : ""}>${n}<small>${(100 * n / values.length).toFixed(1)}%</small></td>`).join("");
  };
  return `<table aria-describedby="winsNote"><thead><tr><th rowspan="2">Dataset</th>
    <th colspan="${ROUND_WEIGHTS.length + 1}">Round · α/β/γ</th>
    <th colspan="${ratios.length + 1}">Mixture ratio · first / second component</th></tr>
    <tr><th>Configs</th>${ROUND_WEIGHTS.map((w, i) => `<th>r${i}<small>${w}</small></th>`).join("")}
    <th>Pairs</th>${ratios.map(r => `<th>${r}</th>`).join("")}</tr></thead><tbody>` +
    rows.map(row => `<tr><th scope="row">${esc(row.title)}</th>${cells(row.rounds, ALL_ROUND_IDS)}${cells(row.ratios, ratios)}</tr>`).join("") +
    "</tbody></table>";
}

export async function loadWins(snapshot) {
  const note = $("winsNote");
  try {
    // This summary is independent of the ranking tab's experiment, backbone and round filters.
    const names = state.experiments.map(e => e.name);
    if (!names.length) throw new Error("No experiments");
    let data;
    if (snapshot) {
      data = snapshotExperiment(snapshot, names, "finished", ALL_ROUND_IDS);
    } else {
      const response = await fetch(`/api/experiment?name=${encodeURIComponent(names.join(","))}&seeds=finished`, { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = await response.json();
    }
    $("winsTable").innerHTML = winTable(data);
    note.textContent = `${names.length} experiments · All backbones · Finished seeds · Max mean validation H3 · Retention ≥ ${data.retention_floor}% · Wins and share of each row total · Green = most wins`;
  } catch (error) {
    $("winsTable").replaceChildren();
    note.textContent = `Win counts unavailable (${error.message})`;
  }
}
