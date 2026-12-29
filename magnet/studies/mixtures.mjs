import {
  ALL_MIXTURES, CATEGORY_COMPLETION, CATEGORY_PAIRS, CATEGORY_PAIRS_REDDIT, COLORS, metricName, PANELS,
  RED_GREEN_MIXTURES, REDDIT_MORAN, RETENTION_MIXTURES, SINGLES, STANDARD_SINGLE_GRIDS, WEIGHT_SWEEP_GRIDS,
} from "../dashboard/config.mjs";
import { $, floorPct, isValid, onBackbone, state } from "../dashboard/state.mjs";
import {
  hasMoranOrAssortativity, missingPairsNote, mixturePair, NEAR_TIE_H3, topTwoPairs, wantsPair, winnerPairs,
} from "../dashboard/taxonomy.mjs";
import { familyVisible, groupColorOf, methodShown } from "../dashboard/methods.mjs";
import { drawGrid, statsText, tickedPanels } from "../dashboard/plot.mjs";
import { summarize } from "../dashboard/results.mjs";

const isGroupPairs = c => c.experiment === CATEGORY_PAIRS || c.experiment === CATEGORY_PAIRS_REDDIT ||
  c.experiment === CATEGORY_COMPLETION || c.experiment.startsWith("comb_h3_group_pairs_") ||
  c.experiment.startsWith("comb_h3_category_completion_");
const isRedGreenMixture = (c, ds) => RED_GREEN_MIXTURES.includes(c.experiment) &&
  (c.experiment !== "comb_h3_red_green_rest_s41" || ds.name === "cifar");

function mixturePreset(experiments, includes) {
  return {
    category: "Mixtures",
    exps: [...experiments, ...STANDARD_SINGLE_GRIDS],
    label: () => null,
    allow: () => true,
    // Keep a standalone signature if it appears in any wanted mixture.
    scope: (c, ds) => includes(c, ds) || (STANDARD_SINGLE_GRIDS.includes(c.experiment) &&
      [...ds.cells, ...ds.hidden].some(m => includes(m, ds) && m.components?.includes(c.method))),
  };
}
export const groupPairs = {
  id: "4",
  title: "Study 4 · Cross-family mixtures",
  summary: "Cross-family pairs · Validation H3 winners",
  get note() {
    return `Finished seeds · Retention ≥ ${floorPct()} · Co-winners within ${NEAR_TIE_H3} H3 point${missingPairsNote(winnerPairs)}`;
  },
  ...mixturePreset(ALL_MIXTURES, wantsPair(winnerPairs)),
};

export const moranMixtures = {
  id: "category_moran",
  title: "Study 10 · Mixtures with Moran’s I or feature assortativity",
  summary: "Fixed weights · Component baselines",
  ...mixturePreset(ALL_MIXTURES, c => !!mixturePair(c) && hasMoranOrAssortativity(c)),
};

export const withinGroupPairs = {
  id: "top_two",
  title: "Study 21 · Top two of each group",
  summary: "Within-family pairs · Top 2 by validation H3",
  get note() {
    return `Finished seeds · Retention ≥ ${floorPct()}${missingPairsNote(topTwoPairs)}`;
  },
  ...mixturePreset(ALL_MIXTURES, wantsPair(topTwoPairs)),
};

export const weightSweeps = {
  id: "6",
  title: "Study 6 · Mixture weights",
  summary: "Weight sweep · Paired seed differences",
  view: "weights",
  ...mixturePreset(WEIGHT_SWEEP_GRIDS,
    (c, ds) => isRedGreenMixture(c, ds) || isGroupPairs(c) ||
  [RETENTION_MIXTURES, REDDIT_MORAN].includes(c.experiment)),
};

export const allMixtures = {
  id: "all_mixtures",
  title: "Study 15 · All mixtures",
  summary: "Fixed-weight pairs · Component baselines",
  ...mixturePreset(ALL_MIXTURES, c => c.group === "mixture"),
};

// Pairs x + y of the shown mixtures, each with its points by weight on x and the two singles (when drawn).
function weightPairs(ds) {
  const pairs = new Map();
  const waitingPairs = new Set();  // pairs with no finished weight yet, named under the plot
  const pairInfo = (c) => {
    if (c.residual_lambda != null) {
      const a = c.components[0];
      return { key: `${c.experiment}|${a}`, a, w: c.residual_lambda, residual: true,
               title: c.label.split(" − ")[0] };
    }
    if (c.weights) {
      const [a, b] = Object.keys(c.weights);
      return { key: `${c.experiment}|${a}+${b}`, a, b, w: c.weights[a], title: `${a} + ${b}` };
    }
    return null;
  };
  for (const c of ds.cells) {
    const info = pairInfo(c);
    if (!info || !methodShown(c, ds)) continue;
    if (!pairs.has(info.key)) pairs.set(info.key, { ...info, mixes: [], pending: [] });
    pairs.get(info.key).mixes.push({ w: info.w, cell: c });
  }
  for (const c of ds.hidden) {
    const info = pairInfo(c);
    if (!info || !onBackbone(c) || !familyVisible(c)) continue;
    const pair = pairs.get(info.key);
    if (pair) pair.pending.push(info.w);
    else waitingPairs.add(`${info.title} (${c.experiment})`);
  }
  const single = (m) => ds.cells.find(c => onBackbone(c) && !c.weights && c.method === m && SINGLES.includes(c.experiment))
    || ds.cells.find(c => onBackbone(c) && !c.weights && c.method === m && c.group !== "mixture");
  for (const pair of pairs.values()) {
    pair.mixes.sort((u, v) => u.w - v.w);
    if (pair.residual) {
      pair.best = pair.mixes.find(m => m.w === 0 && m.cell.metrics.h3)?.cell;
      pair.weightLabel = "λ";
      continue;
    }
    pair.sa = single(pair.a); pair.sb = single(pair.b);
    pair.weightLabel = "w";
    const val = (c) => c ? c.validation_h3 : -Infinity;
    pair.best = (pair.sa || pair.sb) ? (val(pair.sa) >= val(pair.sb) ? pair.sa : pair.sb) : null;
    pair.labelA = pair.sa ? pair.sa.label : pair.a; pair.labelB = pair.sb ? pair.sb.label : pair.b;
    pair.title = `${pair.labelA} + ${pair.labelB}`;
  }
  return { pairs: [...pairs.values()], waitingPairs };
}
// Paired by seed: mixture minus the single, over the seeds both finished at their kept rounds.
function pairedDelta(mix, ref, key) {
  if (!mix.per_seed || !ref || !ref.per_seed) return null;
  const refBySeed = new Map(ref.per_seed.map(r => [r.seed, r[key]]));
  const d = mix.per_seed.filter(r => r[key] != null && refBySeed.get(r.seed) != null)
    .map(r => r[key] - refBySeed.get(r.seed));
  if (!d.length) return null;
  return { ...summarize(d), n: d.length, up: d.filter(v => v > 0).length, down: d.filter(v => v < 0).length };
}
function deltaCell(d, higherIsBetter = true) {
  if (!d) return "<td>–</td>";
  const good = higherIsBetter ? d.up : d.down, bad = higherIsBetter ? d.down : d.up;
  const signed = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(1);
  const cls = d.n >= 2 && good === d.n ? "up" : d.n >= 2 && bad === d.n ? "down" : "";
  return `<td class="${cls}" title="${good} of ${d.n} seeds better">` +
         `${signed(d.mean)}${d.n > 1 ? ` ± ${d.sd.toFixed(1)}` : ""} <span class="bbn">(${good}/${d.n})</span></td>`;
}

const weightPairTick = (w) => `${+w.toFixed(2)}–${+(1 - w).toFixed(2)}`;

export function renderWeights(ds, bbName) {
  const { pairs, waitingPairs } = weightPairs(ds);
  $("hidden").textContent = [
    ...pairs.filter(p => p.pending.length).map(p =>
      `${p.title}: no finished round yet at ${p.weightLabel} = ${p.pending.sort().join(", ")}`),
    ...[...waitingPairs].map(name => `${name}: no weight has a finished round yet`)].join("; ");
  if (!pairs.length) {
    Plotly.purge("plot"); $("weightTable").innerHTML = "";
    $("plot").innerHTML = `<p class="note">No fixed-weight mixture with a finished round is ticked on this dataset (${bbName}).</p>`;
    return;
  }
  if ($("plot").querySelector("p.note")) $("plot").innerHTML = "";
  const panels = tickedPanels();
  if (!panels.length) return;
  const tag = (c) => `r${c.round}${c.provisional ? "*" : ""}${c.below_floor ? `, <${floorPct()}` : ""}`;
  const hoverOf = (c, w, key, title, weightLabel) => {
    const seeds = (c.per_seed || []).map(r => `${r.seed}: ${r[key] == null ? "–" : r[key].toFixed(1)}`).join(" · ");
    return `<b>${c.label}</b>${w == null ? "" : ` · ${weightLabel} = ${w}`} · ${tag(c)}<br>${statsText(title, c.metrics[key], c.seeds.length)}<br>` +
      `per seed ${seeds}<br>` +
      `val. retention ${c.validation_retention.toFixed(1)}% · val. H3 ${c.validation_h3.toFixed(1)}<br>experiment ${c.experiment}`;
  };
  // Columns: one pair each, bars from y alone (w = 0) through the mixtures to x alone (w = 1).
  const columns = pairs.map((pair, col) => {
    const color = COLORS.weightPairs[col % COLORS.weightPairs.length];
    const sweep = pair.mixes.map(m => ({ w: m.w, c: m.cell, single: false }));
    const slots = pair.residual ? sweep : [{ w: 0, c: pair.sb, single: true }, ...sweep,
                                          { w: 1, c: pair.sa, single: true }];
    return {
      best: pair.best, color,
      header: pair.residual
        ? `<b>${pair.title} − λ × mean</b><br><span style="color:#666">0 = weighted mean · 1 = full subtraction</span>`
        : `<b>${pair.title}</b><br><span style="color:#666">weights ${pair.labelA} – ${pair.labelB}</span>`,
      // Ordered by weight, 0–1 (y alone) through 1–0 (x alone); runs below the floor stay in place, faded.
      slots: slots.map(q => ({
        m: q.c, single: q.single, tick: pair.residual ? String(q.w) : weightPairTick(q.w),
        bottomTick: q.single ? `${weightPairTick(q.w)}<br>${q.w ? pair.labelA : pair.labelB}`
          : pair.residual ? String(q.w) : weightPairTick(q.w),
        color: q.single && q.c ? groupColorOf(q.c) : color, opacity: q.c && !isValid(q.c) ? 0.3 : 1, frame: q.single ? 1.2 : 0,
        hover: (key, title) => hoverOf(q.c, q.single ? null : q.w, key, title, pair.weightLabel) })),
    };
  });
  drawGrid(panels, columns, { panelH: 190, top: 84, bottom: 40, colPx: 300, headerShift: 26,
    filename: `${state.data.name}_${ds.name}_weights`,
    // λ = 0 for residuals, or the single with higher validation H3 for mixtures
    line: (col, key) => col.best && col.best.metrics[key]
      ? { y: col.best.metrics[key].mean, line: { color: "#555", width: 1, dash: "dash" } } : null });

  // Paired-seed differences from the better single.
  const metricTitle = (key) => metricName(PANELS.find(([id]) => id === key)[1]);
  const COLS = [["h3", metricTitle("h3"), true], ["acc_ret", metricTitle("acc_ret"), true],
                ["compression", metricTitle("compression"), true], ["overlap", metricTitle("overlap"), false],
                ["val_h3", "Validation H3", true]];
  $("weightTable").innerHTML = pairs.map(pair => {
    if (!pair.best) return `<p class="note">${pair.title}: comparison baseline pending.</p>`;
    const other = pair.best === pair.sa ? pair.sb : pair.sa;
    const rows = [...pair.mixes.filter(m => m.cell !== pair.best)
                    .map(m => ({ name: `${pair.weightLabel} = ${m.w}`, c: m.cell, single: false })),
                  ...(other ? [{ name: `${other.label} alone`, c: other, single: true }] : [])];
    const body = rows.map(row => `<tr class="${row.single ? "single" : ""}"><td>${row.name}</td>` +
      `<td>${row.c.metrics.h3 ? row.c.metrics.h3.mean.toFixed(1) : "–"}</td>` +
      COLS.map(([key, , up]) => deltaCell(pairedDelta(row.c, pair.best, key), up)).join("") +
      `<td>${tag(row.c)} · seeds ${row.c.seeds.join(", ")}</td></tr>`).join("");
    return `<table><caption>${pair.title} — change from ${pair.best.label} ` +
      `(test H3 ${pair.best.metrics.h3.mean.toFixed(1)}, ${tag(pair.best)}), paired by seed</caption>` +
      `<tr><th>${pair.residual ? "λ" : `weight on ${pair.labelA}`}</th><th>H3</th>${COLS.map(([, t]) => `<th>Δ ${t}</th>`).join("")}<th>round · seeds</th></tr>` +
      body + "</table>";
  }).join("");
}
