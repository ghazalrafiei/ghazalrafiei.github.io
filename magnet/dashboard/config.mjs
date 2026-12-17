export const POLL_MS = 120000;  // two minutes; unchanged data costs one 304

export const FLOPS_KEY = "training_flops_ratio";
export const FLOPS_REFERENCE_LINE = { color: "#111", width: 1.5 };
// Metric key, display title and whether the axis is a percentage. Order follows the paper.
export const PANELS = [
  ["time_s", "Train time (s) ↓", false],
  ["acc_ret", "Accuracy retention (%) ↑", true],
  ["compression", "Module compression (%) ↑", true],
  ["model_compression", "Model compression (%) ↑", true],
  [FLOPS_KEY, "Training FLOPs (reference training = 1.0×) ↓", false],
  ["overlap", "Overlap (%) ↓", true],
  ["h3", "H3 ↑", true],
];
export const H3_TITLE = 'H3 ↑<span style="color:#6b6b70;font-weight:normal">  ·  harmonic mean of accuracy retention, module compression, and 100 − overlap</span>';
// Piecewise-linear retention scale: the spacing changes past 100%.
export const PERCENT_TICKS = [0, 50, 60, 70, 80, 85, 90, 95, 100];
export const RETENTION_AXIS = [70, 130];
export const RETENTION_STEP_ABOVE_100 = 10;
export const FRAMED_RETENTION = 100;

// run_moda_halving: r0-r4 halve alpha/beta/gamma from 1/1/0.3; r5 and r6 are EXTRA_ROUND_WEIGHTS.
export const ROUND_WEIGHTS = [
  "1/1/0.3", "0.5/0.5/0.15", "0.25/0.25/0.075", "0.125/0.125/0.0375",
  "0.0625/0.0625/0.01875", "1/1/1", "0.5/0.5/1",
];
export const ALL_ROUND_IDS = ROUND_WEIGHTS.map((_w, i) => i);

// Experiment names shared by several studies.
export const SINGLES = ["standard_singles", "standard_singles_reddit"];
export const STANDARD_SINGLE_GRIDS = [
  ...[0, 2, 4, 5, 6].map(r => `centrality_mean_r${r}`),
  ...SINGLES, "standard_singles_reddit12k", "moment_singles", "moment_singles_coilrag",
  "standard_singles_collab", "standard_singles_mnist", "standard_singles_cifar", "standard_singles_new4",
  // new4's slices (scripts/halving_experiments.py): their cells keep the slice's name.
  "standard_singles_new4_mean", "standard_singles_new4_coildel", "standard_singles_new4_msrc_9",
  "standard_singles_new4_msrc_21", "standard_singles_new4_synthie", "standard_singles_new4_msrc_9_r4",
  "standard_singles_new4_msrc_21_r4", "standard_singles_new4_synthie_r4",
  "taxonomy_fill_reddit", "taxonomy_fill_collab", "taxonomy_fill_mnist", "taxonomy_fill_cifar",
];
export const CATEGORY_PAIRS = "comb_h3_group_pairs";
export const CATEGORY_PAIRS_REDDIT = "comb_h3_group_pairs_reddit";
export const CATEGORY_COMPLETION = "comb_h3_category_completion";
export const RETENTION_MIXTURES = "comb_h3_retention";
export const REDDIT_MORAN = "comb_h3_moran_top5";
export const RED_GREEN_MIXTURES = [
  "comb_h3_red_green", "comb_h3_red_green_collab", "comb_h3_red_green_mnist",
  "comb_h3_red_green_rest", "comb_h3_red_green_rest_s41",
];
export const WEIGHT_SWEEP_GRIDS = [
  CATEGORY_PAIRS, CATEGORY_PAIRS_REDDIT, CATEGORY_COMPLETION,
  "comb_h3_group_pairs_collab", "comb_h3_group_pairs_mnist", "comb_h3_group_pairs_cifar",
  "comb_h3_group_pairs_new4", // MSRC_9, MSRC_21 and Synthie; slices read the same runs.
  ...RED_GREEN_MIXTURES, RETENTION_MIXTURES, REDDIT_MORAN,
];
export const ALL_MIXTURES = [...WEIGHT_SWEEP_GRIDS, "comb_h3_rule_fill_coilrag", "comb_h3_rule_fill_large"];
// Learned combinations included in the all-subtasks view.
export const LEARNED_WEIGHTS = ["signed_weighted_signature", "signed_weighted_signature_gated"];
export const LEARNED_ATTENTION = "signature_attention_red_green";

// Default browser palettes. Broad method-family colors come from the results API or snapshot.
export const COLORS = {
  taxonomy: {
    firstOrder: "#4C78A8", higherOrder: "#EAC43D", extrema: "#8C8C8C",
    nodeCentric: "#E45756", connectedVariation: "#54A24B",
  },
  mixtures: {
    topOfTwo: "#3D2385", topTwo: "#AD77EE", other: "#CFC7E2",
  },
  weightPairs: ["#4C78A8", "#F58518", "#54A24B", "#E45756", "#B279A2", "#9D755D", "#2CA5A5", "#EDC948"],
  structure: { full: "#356297", featureOnly: "#d98237", structureOnly: "#41947d" },
};
