import { FRAMED_RETENTION, ROUND_WEIGHTS } from "../dashboard/config.mjs";
import { $, floorPct, isValid, state } from "../dashboard/state.mjs";
import { groupColorOf, methodShown } from "../dashboard/methods.mjs";
import { drawGrid, sortMethods, statsText, tickedPanels } from "../dashboard/plot.mjs";

// Labels start with the backbone ("GIN Moran's I"); the column header already names it.
const signatureLabel = c => c.label.slice(c.label.indexOf(" ") + 1);

export const otherBackbones = {
  id: "backbones",
  title: "Study 23 · Other architectures",
  category: "Architectures",
  summary: "GAT · GIN · GraphSAGE · Test H3 and retention per signature",
  note: "One column per architecture and setup; the two setups are never averaged. Signatures keep one order within a "
    + "setup, highest mean test H3 first. Faded = test retention "
    + "at or below the floor. Hover for the seeds: most signatures have seed 41 only.",
  experimentLabels: { bb_paper: "Paper-form models", standard_backbones: "Published models" },
  exps: ["bb_paper", "standard_backbones"], view: "backbones",
  allow: () => true, label: () => null,
};

const BACKBONES = [["gat", "GAT"], ["gin", "GIN"], ["graphsage", "GraphSAGE"]];

export function renderBackbones(ds, sortByAnnotation) {
  $("weightTable").innerHTML = "";
  const shown = ds.cells.filter(c => methodShown(c, ds));
  const failed = shown.filter(c => c.failed).map(c => `${c.label}: ${c.error}`);
  $("hidden").textContent = failed.length ? `Failed runs · ${failed.join(" · ")}` : "";
  const finished = shown.filter(c => !c.failed);
  if (!finished.length) {
    Plotly.purge("plot");
    $("plot").innerHTML = `<p class="note">No ticked method has a finished round on this dataset yet.</p>`;
    return;
  }
  if ($("plot").querySelector("p.note")) $("plot").innerHTML = "";
  const panels = tickedPanels();
  if (!panels.length) return;
  const columns = otherBackbones.exps.flatMap(experiment => {
    const cells = finished.filter(c => c.experiment === experiment);
    const meanH3 = label => {
      const scores = cells.filter(c => signatureLabel(c) === label).map(c => c.metrics.h3?.mean ?? 0);
      return scores.reduce((sum, h3) => sum + h3, 0) / scores.length;
    };
    const rank = new Map([...new Set(cells.map(signatureLabel))].map(label => [label, meanH3(label)]));
    return BACKBONES.map(([backbone, name]) => {
      const methods = cells.filter(c => c.backbone === backbone)
        .sort((a, b) => rank.get(signatureLabel(b)) - rank.get(signatureLabel(a)) || signatureLabel(a).localeCompare(signatureLabel(b)));
      sortMethods(methods);
      return {
        color: "#222",
        header: `<b>${name}</b><br><span style="color:#666">${otherBackbones.experimentLabels[experiment]}</span>`,
        slots: methods.map(c => ({
          m: c, tick: "", bottomTick: signatureLabel(c) + (c.below_floor ? ` (<${floorPct()})` : ""),
          color: groupColorOf(c), opacity: isValid(c) ? 1 : 0.3,
          frame: c.metrics.acc_ret?.mean >= FRAMED_RETENTION ? 1.3 : 0,
          hover: (key, title) => `<b>${name} · ${signatureLabel(c)}</b> · round ${c.round} (α/β/γ ${ROUND_WEIGHTS[c.round]})<br>` +
            `${statsText(title, c.metrics[key], c.seeds.length)}<br>seeds ${c.seeds.join(", ")} · ` +
            `val. retention ${c.validation_retention.toFixed(1)}% · val. H3 ${c.validation_h3.toFixed(1)}`,
        })),
      };
    }).filter(column => column.slots.length);
  });
  drawGrid(panels, columns, { panelH: 180, top: 70, bottom: 170, colPx: 300, headerShift: 22, sortByAnnotation,
    filename: `backbones_${ds.name}`, line: () => null });
}
