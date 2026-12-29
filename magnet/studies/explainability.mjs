import { PANELS, STANDARD_SINGLE_GRIDS } from "../dashboard/config.mjs";
import { AVERAGE_DATASET, summarize } from "../dashboard/results.mjs";
import { taxonomyLeaf } from "../dashboard/taxonomy.mjs";

const METRICS = [
  ["class_selectivity", "Class selectivity index × 100 ↑", true],
  ["exclusive_selectivity", "Removing a class's own units · recall lost on it minus on other classes (points) ↑", true],
  ["unit_fidelity_plus", "Units · Fidelity+ · predictions changed without the top 5% of units (%) ↑", true],
  ["unit_fidelity_minus", "Units · Fidelity− · predictions changed with only the top 5% of units (%) ↓", true],
  ["unit_characterization", "Units · characterization score × 100 of the two fidelities ↑", true],
  // Mean, sum, nonmodular and compactness-only models:
  ["edge_fidelity_plus", "Edges · Fidelity+ · predictions changed without GNNExplainer's top 25% of edges (%) ↑", true],
  ["edge_fidelity_minus", "Edges · Fidelity− · predictions changed with only those edges (%) ↓", true],
  ["rule_tree_accuracy", "INSIDE-GNN · predictions a decision tree on the activation rules repeats (%) ↑", true],
  ["rule_fidelity", "INSIDE-GNN · Fidelity · predictions changed without the best rule's edges (%) ↑", true],
  ["rule_infidelity", "INSIDE-GNN · Infidelity · predictions changed with only those edges (%) ↓", true],
  ["rule_sparsity", "INSIDE-GNN · Sparsity · share of the graph outside the explanation (%) ↑", true],
];
let scores;  // explainability.json: { datasets: { name: { signatures: { method: { round, metric: [per seed] } }, reference, sparsity, sparsity_sum } } }

const percentages = (entry) => Object.fromEntries(METRICS.filter(([key]) => entry[key])
  .map(([key]) => [key, summarize(entry[key].map(v => 100 * v))]));
const means = (entry) => Object.fromEntries(Object.entries(percentages(entry)).map(([key, s]) => [key, s.mean]));

// Skewness and kurtosis have rounds 7-8 in an experiment of their own: keep a signature's better cell only.
const better = (a, b) => (b.below_floor || false) - (a.below_floor || false) || a.validation_h3 - b.validation_h3;
const isBest = (c, i, cells) => !cells.some((other, j) => j !== i && other.method === c.method && better(other, c) > 0);

export const explainability = {
  id: "explainability",
  title: "Study 24 · Explainability",
  category: "Explainability",
  summary: "GCN single signatures · Class selectivity, unit removal, fidelity and INSIDE-GNN rules against the nonmodular model",
  note: "Bars · modular GCNs, one per signature · Black line · the nonmodular GCN, the same model for every signature · "
    + "Red lines · GCNs trained with the compactness term alone, dashed with the mean and dotted with the sum signature "
    + "(dotted: unit panels only). Test graphs, seeds 41–43. "
    + "Scored at each signature's default round; other rounds or floors can leave bars out. The edge and INSIDE-GNN "
    + "panels have bars for mean and sum only. A negative value has no bar, only its number.",
  panels: [...["h3", "acc_ret"].map(key => PANELS.find(([id]) => id === key)), ...METRICS],
  exps: STANDARD_SINGLE_GRIDS, taxonomy: true, scope: c => STANDARD_SINGLE_GRIDS.includes(c.experiment) && taxonomyLeaf(c),
  allow: () => true, label: (c) => c.method === "mean" ? "MODA (mean)" : null,
  async load() {
    if (scores) return;
    const response = await fetch(new URL("./explainability.json", import.meta.url), { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    scores = (await response.json()).datasets;
  },
  addMetrics: (data) => ({ ...data, datasets: data.datasets.filter(ds => scores[ds.name]).map(ds => ({ ...ds,
    cells: ds.cells.filter(isBest).map(c => {
      const scored = scores[ds.name].signatures[c.method];
      return scored?.round === c.round && !c.failed ? { ...c, metrics: { ...c.metrics, ...percentages(scored) } } : c;
    }) })) }),
  guides(ds) {
    const nonmodular = { name: "nonmodular", line: { color: "#111", width: 1.5 } };
    const compactness = [["sparsity", "mean", "dash"], ["sparsity_sum", "sum", "dot"]].map(([model, signature, dash]) =>
      ({ model, name: `compactness only, ${signature}`, line: { color: "#b00020", width: 1.5, dash } }));
    if (ds.name === AVERAGE_DATASET) {
      const average = (model) => {
        const all = Object.values(scores).map(d => means(d[model]));
        return Object.fromEntries(Object.keys(all[0]).map(key => [key, summarize(all.map(m => m[key])).mean]));
      };
      return [{ ...nonmodular, values: average("reference") },
        ...compactness.map(({ model, ...guide }) => ({ ...guide, values: average(model) }))];
    }
    const models = scores[ds.name];
    return [{ ...nonmodular, values: means(models.reference) },
      ...compactness.map(({ model, name, line }) =>
        ({ name: `${name} (γ = ${models[model].gamma})`, line, values: means(models[model]) }))];
  },
};
