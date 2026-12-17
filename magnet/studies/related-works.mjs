import { STANDARD_SINGLE_GRIDS } from "../dashboard/config.mjs";
import { FEATURE_ONLY_LEAVES } from "../dashboard/taxonomy.mjs";

export const modaVsRelated = {
  id: "1",
  title: "Study 1 · MODA vs related works",
  category: "Related works",
  summary: "MODA · MwT · NeMo · GradSplitter · INCITE",
  exps: [...STANDARD_SINGLE_GRIDS, "related_works", "related_works_reddit"],
  allow: (c) => STANDARD_SINGLE_GRIDS.includes(c.experiment) ? ["mean", "sum", "min"].includes(c.method)
    : c.experiment === "related_works" ? ["mwt", "mwt+sum", "mwt+min", "nemo", "grad_splitter", "incite"].includes(c.method)
    : c.experiment === "related_works_reddit" ? ["mwt+mean", "mwt+sum", "mwt+min", "nemo+mean", "grad_splitter", "incite"].includes(c.method)
    : true,
  label: (c) => STANDARD_SINGLE_GRIDS.includes(c.experiment) ? `MODA (${c.method})`
  : ({ mwt: "MwT (mean)", "mwt+mean": "MwT (mean)", "nemo+mean": "NeMo" })[c.method],
};

export const pairwiseGraphs = {
  id: "2",
  title: "Study 2 · MODA + pairwise graph comparisons",
  category: "Related works",
  summary: "r0 · Summary statistics vs graph distances",
  plotTitle: "MODA basics + pairwise graph comparisons",
  experimentLabels: { standard_singles: "MODA basics", pairwise_std: "Pairwise graph comparisons" },
  exps: ["standard_singles", "pairwise_std"], rounds: [0],
  scope: (c) => (c.experiment === "standard_singles" && FEATURE_ONLY_LEAVES.includes(c.group)) ||
    (c.experiment === "pairwise_std" && c.group === "moda_direct"),
  allow: () => true,
  label: (c) => c.method === "mean" ? "MODA (mean)" : null,
};

export const signaturesInMwt = {
  id: "5",
  title: "Study 5 · MODA's best signatures inside MwT",
  category: "Related works",
  summary: "Matched signatures · MODA vs MwT · Mean baseline",
  exps: ["standard_singles", "related_works", "mwt_best"],
  allow: (c, ds) => c.experiment === "mwt_best" || (c.experiment === "related_works" && c.method === "mwt")
    || (c.experiment === "standard_singles" && (c.method === "mean" ||
        [...ds.cells, ...ds.hidden].some(m => m.experiment === "mwt_best" && m.method === `mwt+${c.method}`))),
  label: (c) => c.experiment === "standard_singles" ? `MODA (${c.label})`
  : c.experiment === "related_works" && c.method === "mwt" ? "MwT (mean)" : null,
};

export const existingPooling = {
  id: "existing_pooling",
  title: "Study 9 · Existing pooling",
  category: "Related works",
  summary: "MODA · Published pooling methods · MwT · NeMo",
  exps: ["existing_pooling", "related_works", "mwt_best"],
  allow: (c, ds) => c.experiment === "existing_pooling" ||
    (c.experiment === "related_works" && ["mwt", "mwt+sum", "mwt+min", "nemo"].includes(c.method)) ||
    (c.experiment === "mwt_best" && ds.cells.some(m =>
      m.experiment === "existing_pooling" && c.method === `mwt+${m.method}`)),
  label: (c) => ({ mwt: "MwT (mean)", nemo: "NeMo (mean)" })[c.method],
};
