import { cachedResult, loadResult } from "../dashboard/results.mjs";
import { $, state } from "../dashboard/state.mjs";
import { labelOf, methodKey } from "../dashboard/methods.mjs";
import { plotConfig } from "../dashboard/plot.mjs";

const EXPERIMENT = "loss_weight_sweep";
// r0's weights: each sweep moves one of them (scripts/run_moda_halving.py, EXTRA_ROUND_WEIGHTS r9-r21).
const CENTER = { alpha: 1, beta: 1, gamma: 0.3 };
const SWEEPS = [["alpha", "α", "intra-class affinity"], ["beta", "β", "inter-class dispersion"],
  ["gamma", "γ", "compactness"]];
// Curves per epoch (training_curves in training_summary.json), then the decomposed result per weight value.
const COLUMNS = [
  ["affinity", "Affinity", "modular_loss_epochs"], ["dispersion", "Dispersion", "modular_loss_epochs"],
  ["compactness", "Compactness", "modular_loss_epochs"], ["val_acc", "Val. acc. (%)", "val_epochs"],
];
const RESULT_TITLE = "Test H3 ─ · ret. ┈";
// Ordered values, so a sequential ramp: low weight dark, high weight light.
const RAMP = ["#0d0887", "#5c01a6", "#9c179e", "#cc4778", "#ed7953", "#f0a020"];
const rampColor = (i, n) => RAMP[Math.round(i * (RAMP.length - 1) / Math.max(1, n - 1))];

export const lossWeightStudy = {
  id: "loss_weights",
  title: "Study 22 · Loss weights α, β, γ",
  category: "Structural signatures",
  summary: "One weight at a time around r0 (1/1/0.3) · Mean and each dataset's best single",
  note: "Per-epoch curves averaged over trained seeds · Validation accuracy per epoch (test is scored only at the end)",
  exps: [EXPERIMENT], view: "loss_weights",
  allow: () => true, label: (c) => c.method === "mean" ? "MODA (mean)" : null,
};

let drawn = 0;

/** Epoch-wise mean over the seeds that reached each epoch. */
function seedMean(seeds, key, epochKey) {
  const sums = new Map();
  for (const run of Object.values(seeds)) {
    (run[key] || []).forEach((y, i) => {
      const x = run[epochKey][i], s = sums.get(x) || [0, 0];
      sums.set(x, [s[0] + y, s[1] + 1]);
    });
  }
  const xs = [...sums.keys()].sort((a, b) => a - b);
  return { x: xs, y: xs.map(x => sums.get(x)[0] / sums.get(x)[1]) };
}

/** The rounds on one sweep's axis, ordered by the swept weight. */
function sweepRounds(rounds, weight) {
  return Object.entries(rounds)
    .filter(([, r]) => Object.keys(CENTER).every(k => k === weight || r.weights[k] === CENTER[k]))
    .sort(([, a], [, b]) => a.weights[weight] - b.weights[weight]);
}

/** ``captured``: the published snapshot's curves by dataset; the live page fetches the dataset's own. */
export async function renderLossWeights(ds, bbName, captured) {
  const ticket = ++drawn;
  $("weightTable").innerHTML = "";
  const url = `/api/curves?name=${EXPERIMENT}&dataset=${encodeURIComponent(ds.name)}`;
  let curves, warning = "";
  try {
    curves = captured ? captured[ds.name] : (await loadResult(url)).payload;
  } catch (error) {
    curves = cachedResult(url)?.payload;
    warning = `Curves unavailable (${error.message})`;
  }
  if (ticket !== drawn || state.study?.view !== "loss_weights") return;
  const cells = new Map([...ds.cells, ...ds.hidden].filter(c => c.experiment === EXPERIMENT).map(c => [c.method, c]));
  const methods = Object.entries(curves || {})
    .filter(([method, rounds]) => Object.keys(rounds).length && !state.methodOff.has(methodKey({ experiment: EXPERIMENT, method })));
  $("hidden").textContent = warning;
  if (!methods.length) {
    Plotly.purge("plot");
    $("plot").innerHTML = `<p class="note">No ${bbName} run of ${EXPERIMENT} on this dataset has saved training curves yet.</p>`;
    return;
  }
  if ($("plot").querySelector("p.note")) $("plot").innerHTML = "";

  const nCols = COLUMNS.length + 1, nRows = methods.length * SWEEPS.length;
  const traces = [], annotations = [], axes = {};
  const gapX = 0.04, gapY = 0.5 / nRows;
  const width = $("plot").clientWidth, rowPx = 190, top = 70;
  const height = top + nRows * rowPx + 40;
  const colW = (1 - gapX * (nCols - 1)) / nCols, rowH = (1 - gapY * (nRows - 1)) / nRows;
  methods.forEach(([method, rounds], m) => {
    const cell = cells.get(method);
    const label = cell ? labelOf(cell) : method;
    SWEEPS.forEach(([weight, symbol, meaning], s) => {
      const row = m * SWEEPS.length + s;
      const y1 = 1 - row * (rowH + gapY), y0 = y1 - rowH;
      const points = sweepRounds(rounds, weight);
      const others = Object.keys(CENTER).filter(k => k !== weight)
        .map(k => `${SWEEPS.find(w => w[0] === k)[1]} = ${CENTER[k]}`).join(", ");
      const colorKey = points.map(([, r], i) => `<span style="color:${rampColor(i, points.length)}">━ ${r.weights[weight]}</span>`)
        .join("  ");
      annotations.push({ x: 0, y: y1, xref: "paper", yref: "paper", xanchor: "left", yanchor: "bottom", yshift: 16,
        showarrow: false, align: "left", font: { size: 12 },
        text: `<b>${label}</b> · ${symbol} (${meaning} weight), ${others} · ${symbol} = ${colorKey}` });
      for (let col = 0; col < nCols; col++) {
        const n = row * nCols + col + 1, x0 = col * (colW + gapX);
        const xa = `xaxis${n === 1 ? "" : n}`, ya = `yaxis${n === 1 ? "" : n}`;
        const resultCol = col === COLUMNS.length;
        axes[xa] = { domain: [x0, x0 + colW], anchor: `y${n === 1 ? "" : n}`, zeroline: false,
          tickfont: { size: 10 }, ...(resultCol ? { range: [-0.1, 2.1] } : {}), title: { text: row === nRows - 1 ? (resultCol ? "Weight" : "Epoch") : "", font: { size: 11 } } };
        axes[ya] = { domain: [y0, y1], anchor: `x${n === 1 ? "" : n}`, zeroline: false, tickfont: { size: 10 } };
        if (row === 0) annotations.push({ x: x0 + colW / 2, y: 1, xref: "paper", yref: "paper", yanchor: "bottom",
          yshift: 40, showarrow: false, font: { size: 12 }, text: resultCol ? RESULT_TITLE : COLUMNS[col][1] });
        const xref = `x${n === 1 ? "" : n}`, yref = `y${n === 1 ? "" : n}`;
        if (resultCol) {
          const decomposed = points.filter(([r]) => cell?.by_round?.[r]);
          for (const [key, name, dash] of [["h3", "Test H3", "solid"], ["acc_ret", "Test accuracy retention", "dot"]]) {
            traces.push({ type: "scatter", mode: "lines+markers", xaxis: xref, yaxis: yref, name,
              line: { color: "#333", dash, width: 1.5 },
              x: decomposed.map(([, r]) => r.weights[weight]),
              y: decomposed.map(([r]) => cell.by_round[r].metrics[key]?.mean ?? null),
              hovertemplate: `${symbol} = %{x}<br>${name} %{y:.1f}<extra></extra>` });
          }
          continue;
        }
        const [key, title, epochKey] = COLUMNS[col];
        points.forEach(([, r], i) => {
          const v = r.weights[weight], curve = seedMean(r.seeds, key, epochKey);
          if (key === "val_acc") curve.y = curve.y.map(y => 100 * y);
          traces.push({ type: "scatter", mode: "lines", xaxis: xref, yaxis: yref, x: curve.x, y: curve.y,
            name: `${symbol} = ${v}`, line: { color: rampColor(i, points.length), width: 1.4 },
            hovertemplate: `${symbol} = ${v} · ${Object.keys(r.seeds).length} seed(s)<br>epoch %{x}<br>` +
              `${title} %{y:.3f}<extra></extra>` });
        });
      }
    });
  });
  return Plotly.react("plot", traces, {
    width, height, margin: { l: 40, r: 10, t: top, b: 40 }, annotations, ...axes, showlegend: false,
    hoverlabel: { font: { size: 11 } },
  }, plotConfig(`${state.data.name}_${ds.name}_loss_weights`));
}
