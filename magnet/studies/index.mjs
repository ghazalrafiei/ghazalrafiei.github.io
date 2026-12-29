import { SINGLES } from "../dashboard/config.mjs";
import { modaVsRelated, pairwiseGraphs, signaturesInMwt, existingPooling } from "./related-works.mjs";
import { structuralTaxonomy, taxonomyPlus, centralityWeighting, roundsStudy } from "./structural-signatures.mjs";
import { groupPairs, moranMixtures, withinGroupPairs, weightSweeps, allMixtures } from "./mixtures.mjs";
import { categorySubtasks, topFiveSubtasks, relatedSubtasks, allSubtasks } from "./subtasks.mjs";
import { rankingStudy } from "./ranking.mjs";
import { lossWeightStudy } from "./loss-weights.mjs";
import { otherBackbones } from "./backbones.mjs";
import { explainability } from "./explainability.mjs";

const allExperiments = {
  id: "all",
  title: "All experiments",
  category: "Overview",
  summary: "All methods and datasets",
  exps: null, allow: () => true, label: () => null,
};

// Opened from the landing page's Datasets section, not listed with the numbered studies.
const correlation = {
  id: "correlation",
  title: "Correlation matrix", landing: false,
  summary: "Input correlation · Test H3 difference",
  exps: [...SINGLES], view: "correlation",
};

// Preserve the landing-page order within each section.
export const STUDIES = [
  modaVsRelated, pairwiseGraphs, structuralTaxonomy, taxonomyPlus, centralityWeighting,
  groupPairs, moranMixtures, withinGroupPairs, signaturesInMwt, weightSweeps, allMixtures,
  roundsStudy, lossWeightStudy, allExperiments, correlation, existingPooling,
  categorySubtasks, topFiveSubtasks, relatedSubtasks, allSubtasks, rankingStudy, otherBackbones,
  explainability,
];
const STUDY_ALIASES = new Map([["reddit_moran", "category_moran"], ["red_green", "4"],
  ["subtasks_category", "subtasks_categories"]]);
export const studyById = (id) => STUDIES.find(st => st.id === (STUDY_ALIASES.get(id) || id)) || null;
