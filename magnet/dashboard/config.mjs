export const POLL_MS = 120000;  // two minutes; unchanged data costs one 304

export const FLOPS_KEY = "training_flops_ratio";
export const FLOPS_REFERENCE_LINE = { color: "#111", width: 1.5 };
// Metric key, display title and whether the axis is a percentage. Order follows the paper.
export const PANELS = [
  ["time_s", "Train time (s) ↓", false],
  ["acc_ret", "Accuracy retention (%) ↑", true],
  ["compression", "Module compression (%) ↑", true],
  ["model_compression", "Model compression (%) ↑", true],
  [FLOPS_KEY, "Training FLOPs per epoch (reference training = 1.0×) ↓", false],
  ["overlap", "Overlap (%) ↓", true],
  ["h3", "H3 ↑", true],
];
// A panel title without its better-direction arrow.
export const metricName = (title) => title.replace(/ [↑↓]$/, "");
export const H3_TITLE = 'H3 ↑<span style="color:#6b6b70;font-weight:normal">  ·  harmonic mean of accuracy retention, module compression, and 100 − overlap</span>';
// Piecewise-linear retention scale: the spacing changes past 100%.
export const PERCENT_TICKS = [0, 50, 60, 70, 80, 85, 90, 95, 100];
export const RETENTION_AXIS = [70, 130];
export const RETENTION_STEP_ABOVE_100 = 10;
export const FRAMED_RETENTION = 100;

// run_moda_halving: r0-r4 halve alpha/beta/gamma from 1/1/0.3; r5-r8 are EXTRA_ROUND_WEIGHTS.
export const ROUND_WEIGHTS = [
  "1/1/0.3", "0.5/0.5/0.15", "0.25/0.25/0.075", "0.125/0.125/0.0375",
  "0.0625/0.0625/0.01875", "1/1/1", "0.5/0.5/1", "1/1/2", "2/2/2",
];
export const ALL_ROUND_IDS = ROUND_WEIGHTS.map((_w, i) => i);

// Experiment names shared by several studies.
export const SINGLES = ["standard_singles", "standard_singles_reddit"];
// Weighted-mean centrality readouts. Outside the taxonomy; Taxonomy+ draws them.
export const EXTRA_TAXONOMY_GRIDS = [...[0, 2, 4, 5, 6].map(r => `centrality_mean_r${r}`), "centrality_wmean"];
export const STANDARD_SINGLE_GRIDS = [
  ...SINGLES, "standard_singles_reddit12k", "moment_singles", "moment_singles_coilrag",
  "standard_singles_collab", "standard_singles_mnist", "standard_singles_cifar", "standard_singles_new4",
  // new4's slices (scripts/halving_experiments.py): their cells keep the slice's name.
  "standard_singles_new4_mean", "standard_singles_new4_coildel", "standard_singles_new4_msrc_9",
  "standard_singles_new4_msrc_21", "standard_singles_new4_synthie", "standard_singles_new4_msrc_9_r4",
  "standard_singles_new4_msrc_21_r4", "standard_singles_new4_synthie_r4",
  "taxonomy_fill_reddit", "taxonomy_fill_collab", "taxonomy_fill_mnist", "taxonomy_fill_cifar",
  // Rounds 7-8 of the small datasets' singles (each dataset's top five, then the rest): where loaded, their cells
  // replace standard_singles', so the group rankings (and the mixture shades they decide) must count them as singles.
  "standard_singles_top5_r78", "standard_singles_rest_r78",
  // 22 Dec: skewness and kurtosis r7-8 on the small datasets, and on REDDIT-12K.
  "moment_singles_r78", "standard_singles_reddit12k_moments",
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
  "comb_h3_group_pairs_reddit12k",
  "comb_h3_group_pairs_new4", // MSRC_9, MSRC_21 and Synthie; slices read the same runs.
  ...RED_GREEN_MIXTURES, RETENTION_MIXTURES, REDDIT_MORAN,
];
export const ALL_MIXTURES = [...WEIGHT_SWEEP_GRIDS, "comb_h3_rule_fill_coilrag", "comb_h3_rule_fill_large",
  // Dec 16 grids. The parent reads the per-dataset slices' runs (ENZYMES, MSRC-21, Synthie).
  "comb_h3_top_two", "comb_h3_group_fill",
  // COLLAB, MNIST, CIFAR-10 and REDDIT-5K; reads its per-dataset slices' runs too.
  "comb_h3_top_two_large",
  // Pairs the singles' rounds 7-8 made necessary (23 Dec), and the last four top-two pairs (26 Dec).
  "comb_h3_letter_winners", "comb_h3_winner_fill", "comb_h3_winner_fill_synthie",
  // Rounds 7-8 of the small datasets' pairs, each at its best weight, so pairs and singles are ranked on the same rounds.
  "comb_h3_group_fill_top3_r78", "comb_h3_group_pairs_top3_r78", "comb_h3_top_two_imdbmulti_top3_r78",
  "comb_h3_retention_top3_r78", "comb_h3_category_completion_top3_r78", "comb_h3_top_two_letter_low_top3_r78",
  "comb_h3_top_two_letter_med_top3_r78", "comb_h3_red_green_top3_r78", "comb_h3_top_two_letter_high_top3_r78",
  "comb_h3_top_two_rest_r78", "comb_h3_red_green_rest_r78", "comb_h3_group_pairs_rest_r78",
  "comb_h3_category_completion_rest_r78", "comb_h3_group_fill_rest_r78", "comb_h3_retention_rest_r78",
  "comb_h3_red_green_rest_rest_r78",
];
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
