import { ALL_ROUND_IDS, EXTRA_TAXONOMY_GRIDS, ROUND_WEIGHTS, STANDARD_SINGLE_GRIDS } from "../dashboard/config.mjs";
import { $, floorPct, isValid, state } from "../dashboard/state.mjs";
import { taxonomyLeaf } from "../dashboard/taxonomy.mjs";
import { groupColorOf, labelOf, methodShown } from "../dashboard/methods.mjs";
import { drawGrid, retentionGroups, sortMethods, statsText, tickedPanels } from "../dashboard/plot.mjs";

export const structuralTaxonomy = {
  id: "3",
  title: "Study 3 · The taxonomy of structural signatures",
  category: "Structural signatures",
  summary: "Single signatures · Five families",
  note: "Higher moments · SD, skewness, kurtosis",
  taxonomy: true, scope: c => STANDARD_SINGLE_GRIDS.includes(c.experiment) && taxonomyLeaf(c),
  exps: STANDARD_SINGLE_GRIDS, allow: () => true, label: (c) => c.method === "mean" ? "MODA (mean)" : null,
};

// The taxonomy, plus the centrality weighted-mean readouts. Those stay out of Study 3.
export const taxonomyPlus = {
  id: "taxonomy_plus",
  title: "Taxonomy+",
  category: "Structural signatures",
  summary: "Taxonomy singles, plus the weighted-mean readouts",
  note: "Extra-taxonomy · Each node centrality's weighted sum divided by the graph's total centrality",
  exps: [...STANDARD_SINGLE_GRIDS, ...EXTRA_TAXONOMY_GRIDS],
  scope: c => (STANDARD_SINGLE_GRIDS.includes(c.experiment) && !!taxonomyLeaf(c)) || c.group === "extra_taxonomy",
  allow: () => true, label: (c) => c.method === "mean" ? "MODA (mean)" : null,
};

// Each node centrality as ACRead's weighted sum (sum_v c_v x_v) beside its weighted mean (the same sum over sum_v c_v).
const CENTRALITY_SUMS = new Set(["degree", "betweenness", "closeness", "bridge", "load", "harmonic", "pagerank", "hits_hub",
  "hits_authority"].map(name => `${name}_weighted`).concat("degree_weighted_sum"));
export const centralityWeighting = {
  id: "centrality_weighting",
  title: "Centrality weighting · sum vs mean",
  category: "Structural signatures",
  summary: "Single signatures · Weighted sum vs weighted mean",
  note: "Red · ACRead's weighted sum, sum_v c_v x_v · Purple · the same sum divided by the graph's total centrality",
  exps: [...STANDARD_SINGLE_GRIDS, ...EXTRA_TAXONOMY_GRIDS],
  scope: c => CENTRALITY_SUMS.has(c.method) || c.method.endsWith("_weighted_mean"),
  allow: () => true, label: (c) => c.method.endsWith("_weighted") ? `${c.label} (weighted sum)` : null,
};

export const roundsStudy = {
  id: "7",
  title: "Study 7 · Rounds (α/β/γ) of a method",
  category: "Structural signatures",
  summary: "Single signatures · r0–r6",
  exps: STANDARD_SINGLE_GRIDS, view: "rounds",
  allow: (c, ds) => {
    // Picked by validation alone, as the runner keeps rounds: a kept round at the floor, then validation H3.
    const best = ds.cells.filter(m => STANDARD_SINGLE_GRIDS.includes(m.experiment) && !m.below_floor && !m.failed
      && Number.isFinite(m.validation_h3) && m.backbone === c.backbone)
      .sort((a, b) => b.validation_h3 - a.validation_h3)[0];
    return STANDARD_SINGLE_GRIDS.includes(c.experiment) && (c.method === "mean" || (best && c.method === best.method));
  },
  label: () => null,
};

const MAX_ROUND_COLUMNS = 6;
export function renderRoundView(ds, bbName, sortByAnnotation) {
  $("weightTable").innerHTML = "";
  const all = ds.cells.filter(c => methodShown(c, ds) && c.by_round && Object.keys(c.by_round).length);
  sortMethods(all);
  const methods = all.slice(0, MAX_ROUND_COLUMNS).map(c => ({ ...c, label: labelOf(c) }));
  $("hidden").textContent = all.length > MAX_ROUND_COLUMNS
    ? `Showing ${MAX_ROUND_COLUMNS} of ${all.length} ticked methods; untick some under "Methods (this dataset)".` : "";
  if (!methods.length) {
    Plotly.purge("plot");
    $("plot").innerHTML = `<p class="note">No ticked ${bbName} method has a finished round on this dataset ` +
      `(the server sends rounds after a restart of live_plots/serve.py).</p>`;
    return;
  }
  if ($("plot").querySelector("p.note")) $("plot").innerHTML = "";
  const panels = tickedPanels();
  if (!panels.length) return;
  const rounds = ALL_ROUND_IDS.filter(r => methods.some(c => c.by_round[String(r)]));
  // Columns: one method each, a bar per round; the kept round is framed, rounds not above the retention floor faded.
  const columns = methods.map(c => ({
    color: groupColorOf(c),
    header: `<b>${c.label}</b><br><span style="color:#666">kept round r${c.round}` +
            `${c.below_floor ? ` (no round ≥ ${floorPct()})` : ""} · ${c.experiment}</span>`,
    slots: rounds.map(r => {
      const b = c.by_round[String(r)];
      return { m: b, tick: `r${r}`, bottomTick: `r${r}<br><span style="font-size:9px;color:#888">${ROUND_WEIGHTS[r]}</span>`,
        color: groupColorOf(c), opacity: b && !isValid(b) ? 0.3 : 1,
        frame: r === c.round ? 2.2 : 0,
        hover: (key, title) => `<b>${c.label}</b> · r${r} (α/β/γ ${ROUND_WEIGHTS[r]})${r === c.round ? " · kept round" : ""}<br>` +
          `${statsText(title, b.metrics[key], b.seeds.length)}<br>seeds ${b.seeds.join(", ")} · ` +
          `val. retention ${b.validation_retention.toFixed(1)}% · val. H3 ${b.validation_h3.toFixed(1)}` };
    }),
  }));
  // Rounds below the retention floor move to the right of a dotted line.
  const grouped = columns.map(col => {
    const [faded, remaining] = retentionGroups(col.slots, slot => slot.m);
    const divider = faded.length && remaining.some(slot => slot.m) ? remaining.length - 0.5 : null;
    return { ...col, slots: [...remaining, ...faded], divider };
  });
  drawGrid(panels, grouped, { panelH: 180, top: 70, bottom: 56, colPx: 260, headerShift: 22, sortByAnnotation,
    filename: `${state.data.name}_${ds.name}_rounds`,
    line: (_col, key) => key === "time_s" && ds.reference_time_s != null
      ? { y: ds.reference_time_s, line: { color: "#111", width: 1.2 } } : null });
}
