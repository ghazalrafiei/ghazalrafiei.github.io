import { COLORS, STANDARD_SINGLE_GRIDS } from "./config.mjs";
import { datasetInfo, state } from "./state.mjs";
import { AVERAGE_DATASET } from "./results.mjs";  // read at call time, so the import cycle with results.mjs is safe

// Centrality-minus-mean (comb_h3_mean_residual) stays out of colors and results for now.
const isMeanResidual = c => c.residual_lambda != null || c.experiment === "comb_h3_mean_residual";
// Related works (the brown "related" family) are shown only on the small datasets that run on CPU.
export const drawnHere = (c, ds) => !isMeanResidual(c) && c.group !== "learning_weights"
  && (c.group !== "related" || !!datasetInfo(ds.name)?.small_cpu);
// The paper's taxonomy: each leaf lists exactly its methods, the signature figure's plus the degree weighted sum (kept
// on 23 Dec). Anything else (the centrality weighted means, p-Laplacian with p = 1.5) belongs to no leaf, so it is left
// out of the leaf rankings and keeps the server's family color.
const leaf = (id, label, color, methods) => ({ id, label, color, methods, test: c => methods.includes(c.method) });
export const TAXONOMY_LEAVES = [
  leaf("taxonomy:first_order", "First-order summaries", COLORS.taxonomy.firstOrder, ["mean", "sum"]),
  leaf("taxonomy:higher_order", "Higher-order summaries", COLORS.taxonomy.higherOrder, ["std", "skewness", "kurtosis"]),
  leaf("taxonomy:extrema", "Extrema", COLORS.taxonomy.extrema, ["max", "min"]),
  leaf("taxonomy:node_centric", "Node-centric", COLORS.taxonomy.nodeCentric, [
    "degree_weighted", "betweenness_weighted", "load_weighted", "closeness_weighted", "harmonic_weighted",
    "pagerank_weighted", "hits_hub_weighted", "hits_authority_weighted", "bridge_weighted",  // ACRead sums
    "degree_weighted_sum",
    "graph_shift_tv", "graph_shift_quadratic", "scattering1_j1_q2", "scattering2_j1_j2_q2"]),
  leaf("taxonomy:connected_variation", "Connected nodes variation", COLORS.taxonomy.connectedVariation, [
    "geary", "moran", "tv", "raw_dirichlet", "laplacian_score", "feature_assortativity", "getis_ord"]),
];
// A method's leaf, from the leaf lists alone: scopeResults also folds the server's broad families into the leaves for
// color, so a method outside every list (p-Laplacian, ...) can carry a leaf's group without being in its ranking.
export const taxonomyLeaf = c => TAXONOMY_LEAVES.find(l => l.test(c));
// The server's "basics" family (feature-only summaries) is these three leaves.
export const FEATURE_ONLY_LEAVES = ["taxonomy:first_order", "taxonomy:higher_order", "taxonomy:extrema"];
// Each leaf's singles on a dataset, best first by validation H3 among finished GCN runs (any seeds done) with
// at least the floor's validation retention (one entry per method). scopeResults ranks every loaded dataset before a
// study narrows its singles, so a study that shows only some singles still ranks against all of them.
export const leafRankingByDataset = new Map();
export function rankLeaves(ds) {
  const eligible = [...ds.cells, ...(ds.hidden || [])].filter(m => STANDARD_SINGLE_GRIDS.includes(m.experiment) &&
    m.backbone === "gcn" && taxonomyLeaf(m) && !m.below_floor && m.seeds?.length &&
    Number.isFinite(m.validation_h3));
  eligible.sort((a, b) => b.validation_h3 - a.validation_h3 || a.method.localeCompare(b.method));
  return new Map(TAXONOMY_LEAVES.map(leaf => [leaf.id, eligible.filter((m, i) =>
    taxonomyLeaf(m).id === leaf.id && eligible.findIndex(other => other.method === m.method) === i)]));
}
const leafRanking = (ds) => leafRankingByDataset.get(ds.name) || rankLeaves(ds);
export const categoryWinner = (c, ds) => [...leafRanking(ds).values()].some(list => list[0] &&
  list[0].method === c.method && list[0].experiment === c.experiment && c.backbone === "gcn");
// Mixture studies: which fixed-weight pairs each one wants on a dataset, as [x, y] method pairs.
// A fixed-weight pair; an all-datasets average row has its weights dropped (they differ per dataset) but is still one.
export const mixturePair = c => c.group === "mixture" && (c.weights || c.averaged) && c.components?.length === 2
  ? c.components : null;
const hasPair = (c, [x, y]) => { const pair = mixturePair(c); return !!pair && pair.includes(x) && pair.includes(y); };
// A group's winners: its best single and any within NEAR_TIE_H3 validation H3 points of it, since a gap that small can
// flip with another seed.
export const NEAR_TIE_H3 = 1;
const groupWinners = (list) => list.filter(m => m.validation_h3 >= list[0].validation_h3 - NEAR_TIE_H3);
export const winnerPairs = (ranking) => {  // every pair of winners from two different groups (ten with no near-ties)
  const groups = [...ranking.values()].filter(list => list.length).map(list => groupWinners(list).map(m => m.method));
  return groups.flatMap((xs, i) => groups.slice(i + 1).flatMap(ys => xs.flatMap(x => ys.map(y => [x, y]))));
};
export const topTwoPairs = (ranking) => [...ranking.values()].filter(list => list.length > 1)
  .map(list => [list[0].method, list[1].method]);  // each leaf's best and second best
export const wantsPair = (pairs) => (c, ds) => pairs(leafRanking(ds)).some(pair => hasPair(c, pair));
// The study note's list of wanted pairs with no run on the open dataset.
export function missingPairsNote(pairs) {
  const ranking = leafRankingByDataset.get(state.dataset), ds = state.data?.datasets.find(d => d.name === state.dataset);
  if (!ranking || !ds) return "";
  const labels = new Map([...ranking.values()].flat().map(m => [m.method, m.label]));
  const missing = pairs(ranking).filter(pair => ![...ds.cells, ...ds.hidden].some(c => hasPair(c, pair)));
  return missing.length ? `<br>Missing pairs · ${missing.map(pair => pair.map(m => labels.get(m) || m)
    .join(" + ")).join("; ")}.` : "";
}

export const hasMoranOrAssortativity = c => (c.components || []).some(m => m === "moran" || m === "feature_assortativity");

function topTwoLeaf(c, ds) {
  if (!ds) return null;
  const ranking = leafRanking(ds);
  return TAXONOMY_LEAVES.find(leaf => {
    const list = ranking.get(leaf.id);
    return list?.length >= 2 && hasPair(c, [list[0].method, list[1].method]);
  });
}

// Classify pairs by the live dataset ranking. Study 10 filters by component
// independently, so its pairs follow the same top-pair and fallback rules.
export const MIXTURE_SHADES = [
  { id: "mixture:top_of_two", label: "Top of two groups", color: COLORS.mixtures.topOfTwo,
    test: (c, ds) => !!ds && winnerPairs(leafRanking(ds)).some(pair => hasPair(c, pair)) },
  { id: "mixture:top_two", label: "Top two of one group", color: COLORS.mixtures.topTwo,
    test: topTwoLeaf },
  { id: "mixture:other", label: "Other mixtures", color: COLORS.mixtures.other, test: () => true },
];
// The loaded dataset a cell belongs to (cells are not tagged with it). Bars are drawn from copies of the cells, so a
// cell not found among the loaded ones belongs to the open dataset.
const cellDatasets = new WeakMap();
function datasetOf(c) {
  if (!cellDatasets.has(c)) {
    for (const ds of state.data?.datasets || []) for (const m of [...ds.cells, ...ds.hidden]) cellDatasets.set(m, ds);
  }
  return cellDatasets.get(c) || state.data?.datasets.find(ds => ds.name === state.dataset) || null;
}
// On the all-datasets average a mixture takes the darkest shade it has on any dataset, so a pair that is a top pair on
// one dataset and only a lighter shade on another counts as the top pair.
export const mixtureShade = (c) => {
  if (c.group !== "mixture") return null;
  const ds = datasetOf(c);
  const datasets = ds?.name === AVERAGE_DATASET ? state.data.datasets.filter(d => d.name !== AVERAGE_DATASET) : [ds];
  for (const shade of MIXTURE_SHADES) {
    for (const d of datasets) {
      const match = shade.test(c, d);
      if (match) return shade.id === "mixture:top_two" ? { ...shade, leaf: match } : shade;
    }
  }
  return null;
};
