export function renderCorrelation(ds, { data, plot, notice, config }) {
  const { methods, labels, datasets } = data;
  const input = datasets[ds.name];
  const runs = new Map(ds.cells.filter(c => c.backbone === "gcn").map(c => [c.method, c]));
  const scores = methods.map(m => new Map((runs.get(m)?.per_seed || [])
    .filter(row => Number.isFinite(row.h3)).map(row => [row.seed, row.h3])));
  const details = [];
  const gaps = scores.map((a, i) => {
    details[i] = [];
    return scores.map((b, j) => {
      const seeds = [...a.keys()].filter(seed => b.has(seed));
      if (!seeds.length) return null;
      const mean = s => seeds.reduce((total, seed) => total + s.get(seed), 0) / seeds.length;
      const ma = mean(a), mb = mean(b);
      details[i][j] = [ma, runs.get(methods[i]).round, mb, runs.get(methods[j]).round, seeds.join(", ")];
      return Math.abs(ma - mb);
    });
  });
  const absolute = methods.map((_, i) => methods.map((_, j) => input?.[Math.min(i, j)]?.[Math.abs(i - j)] ?? null));
  const missing = [];
  if (!input) missing.push("No paper-preprocessed input correlation matrix is available for this dataset.");
  if (!scores.some(s => s.size)) missing.push("No finished single-signature test H3 results match the selected seeds and rounds.");
  notice.textContent = missing.join(" ");

  const width = Math.max(890, plot.clientWidth), margin = { l: 152, r: 65, t: 44, b: 151 };
  const inner = width - margin.l - margin.r;
  const size = Math.min(530, (inner - 184) / 2), ratio = size / inner;
  const second = 1 - ratio;
  const axis = { type: "category", categoryorder: "array", categoryarray: labels, tickfont: { size: 9 },
    fixedrange: true, showgrid: false, zeroline: false };
  const trace = { type: "heatmap", x: labels, y: labels, zmin: 0, hoverongaps: false, xgap: 1, ygap: 1 };
  const correlation = { ...trace, z: absolute, zmax: 1, colorscale: "Blues",
    colorbar: { x: ratio, thickness: 10, len: 1, tickfont: { size: 9 } },
    hovertemplate: "%{y} × %{x}<br>|Pearson r| %{z:.3f}<extra></extra>" };
  const h3 = { ...trace, z: gaps, zmax: Math.max(1, Math.ceil(Math.max(...gaps.flat()) / 5) * 5), colorscale: "Oranges",
    xaxis: "x2", yaxis: "y2", customdata: details,
    colorbar: { x: 1, thickness: 10, len: 1, tickfont: { size: 9 } },
    hovertemplate: "%{y} × %{x}<br>|Δ test H3| %{z:.2f} points<br>" +
      "%{y}: %{customdata[0]:.2f} (r%{customdata[1]})<br>%{x}: %{customdata[2]:.2f} (r%{customdata[3]})<br>" +
      "Shared seeds: %{customdata[4]}<extra></extra>" };
  const headings = [[ratio / 2, "Absolute input correlation (|Pearson r|)"],
    [second + ratio / 2, "Absolute test H3 difference (points)"]];
  const annotations = headings.map(([x, text]) => ({ x, y: 1, xref: "paper", yref: "paper", yanchor: "bottom",
    yshift: 12, text, showarrow: false, font: { size: 13, color: "#1d1d1f" } }));
  return Plotly.react(plot, [correlation, h3], { width, height: size + margin.t + margin.b, margin, annotations,
    xaxis: { ...axis, domain: [0, ratio], tickangle: -90 },
    yaxis: { ...axis, autorange: "reversed" },
    xaxis2: { ...axis, domain: [second, 1], anchor: "y2", tickangle: -90 },
    yaxis2: { ...axis, anchor: "x2", autorange: "reversed" }, plot_bgcolor: "#eceef1",
  }, config);
}
