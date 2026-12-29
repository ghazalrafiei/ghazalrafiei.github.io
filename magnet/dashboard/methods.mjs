import { correlationView, onBackbone, state } from "./state.mjs";
import { mixtureShade } from "./taxonomy.mjs";

const colorFor = (id, fallback) => state.colors[id] || fallback;
export const shadeColor = (m) => colorFor(m.id, m.color);
export const groupColor = (g) => colorFor(g.id, g.color);

export const methodKey = (c) => `${c.experiment}|${c.method}`;
const methodSelected = (c, ds) => state.methodOn.has(methodKey(c)) || !state.study || state.study.allow(c, ds);
export const methodVisible = (c, ds) => !state.methodOff.has(methodKey(c)) && methodSelected(c, ds);
export const methodInScope = (c, ds) => onBackbone(c) && (correlationView() || methodSelected(c, ds));
export const colorFamily = (c) => mixtureShade(c)?.id || c.group;
export const familyVisible = (c) => !state.hiddenGroups.has(c.group) && !state.hiddenGroups.has(colorFamily(c));
export const methodShown = (c, ds) => onBackbone(c) && (correlationView() || (familyVisible(c) && methodVisible(c, ds)));
export function labelOf(c) { return (state.study && state.study.label(c)) || c.label; }

export const groupColorOf = (c) => {
  const shade = mixtureShade(c);
  if (shade) return shadeColor(shade);
  const g = state.data.groups.find(g => g.id === c.group);
  return g ? groupColor(g) : "#888";
};

// Light fills get dark label text (relative luminance, so picked colors work too).
export const isLight = (hex) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
};

export const weightText = (c) => c.weights ? c.components.map(m => c.weights[m]).join("/") : "";
