import { ALL_ROUND_IDS, metricName, ROUND_WEIGHTS } from "./config.mjs";
import { $, correlationView, datasetRank, everyBackbone, experimentLabel, floorPct, listed, onBackbone, published, state, store, studyPanels } from "./state.mjs";
import { groupColor, labelOf, methodInScope, methodKey, methodShown, methodVisible, shadeColor } from "./methods.mjs";
import { MIXTURE_SHADES } from "./taxonomy.mjs";

function renderBackbones() {
  for (const label of $("backbones").querySelectorAll("label")) {
    const value = label.querySelector("input").value;
    const n = listed().filter(e => (e.backbones || ["gcn"]).includes(value)).length;
    label.querySelector(".bbn").textContent = n ? `${n} experiment${n > 1 ? "s" : ""}` : "none";
    label.className = n ? "" : "empty";
  }
}

export function renderExperiments(selectExperiments) {
  renderBackbones();
  const box = $("exps"); box.innerHTML = "";
  const visible = everyBackbone() ? listed().filter(e => state.study.exps.includes(e.name))
    : listed().filter(e => (e.backbones || ["gcn"]).includes(state.backbone));
  if (!visible.length) box.innerHTML = `<span class="bbn">No experiment has ${state.backbone.toUpperCase()} runs.</span>`;
  for (const e of visible) {
    const label = document.createElement("label");
    const when = new Date(e.updated * 1000);
    label.title = e.output || e.name;
    label.innerHTML = `<input type="checkbox" value="${e.name}"${state.exps.includes(e.name) ? " checked" : ""}>` +
      `<span>${experimentLabel(e.name)}</span><span class="when">${when.toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>`;
    label.querySelector("input").onchange = (ev) => {
      state.exps = ev.target.checked ? [...state.exps, e.name] : state.exps.filter(n => n !== e.name);
      selectExperiments(state.exps);
    };
    box.appendChild(label);
  }
}

export function renderSidebar(hashFor, render, setStatus) {
  const nav = $("datasets"); nav.innerHTML = "";
  const datasets = [...state.data.datasets].sort((a, b) => datasetRank(a.name) - datasetRank(b.name)
    || a.name.localeCompare(b.name));
  for (const d of datasets) {
    const a = document.createElement("a");
    a.href = hashFor(d.name);
    a.className = d.name === state.dataset ? "on" : "";
    const drawn = d.cells.filter(c => methodShown(c, d)).length;
    const total = d.cells.filter(c => methodInScope(c, d)).length + d.hidden.filter(c => methodInScope(c, d)).length;
    a.innerHTML = `<span>${d.title}</span><span class="n">${drawn}/${total}</span>`;
    a.title = `Showing ${drawn} of ${total} ${everyBackbone() ? "" : (correlationView() ? "gcn" : state.backbone).toUpperCase() + " "}methods in this study`;
    a.onclick = (ev) => { ev.preventDefault(); state.dataset = d.name; render(); };
    nav.appendChild(a);
  }
  const fam = $("families"); fam.innerHTML = "";
  for (const g of state.data.groups) {
    const block = document.createElement("div");
    block.className = "fam-block" + (state.hiddenGroups.has(g.id) ? " off" : "");
    const div = document.createElement("div");
    div.className = "fam";
    div.dataset.g = g.id;
    // A right click on a swatch opens the color picker; a left click anywhere on the row toggles the family.
    const swatch = (id, title, color) => {
      const sw = document.createElement("span");
      sw.className = "sw pick"; sw.style.background = groupColor({ id, color });
      sw.title = `${title}: click to show or hide, right-click to change the color`;
      sw.onclick = (ev) => { ev.stopPropagation(); if (ev.detail <= 1) toggleGroup(id, render); };
      sw.oncontextmenu = (ev) => { ev.preventDefault(); openPicker(ev, id, title, color, render, setStatus); };
      return sw;
    };
    // Mixtures have no color of their own: every bar takes its sub-group's shade (MIXTURE_SHADES).
    const head = swatch(g.id, g.label, groupColor(g));
    if (g.id === "mixture") { head.style.background = "transparent"; head.style.boxShadow = "none"; head.style.border = "0"; }
    div.appendChild(head);
    const name = document.createElement("span");
    name.textContent = g.label;
    div.appendChild(name);
    // A plain click toggles; a double/triple click or a drag selects the text instead.
    let pending = null;
    div.onclick = (ev) => {
      clearTimeout(pending);
      const sel = window.getSelection();
      if (ev.detail > 1 || (!sel.isCollapsed && div.contains(sel.anchorNode))) return;
      pending = setTimeout(() => toggleGroup(g.id, render), 250);
    };
    block.appendChild(div);
    const shades = g.id === "mixture" ? MIXTURE_SHADES.map(m => ({ id: m.id, label: m.label, color: shadeColor(m) })) : [];
    for (const shade of shades) {
      const sub = document.createElement("div");
      sub.className = "fam-sub" + (state.hiddenGroups.has(shade.id) ? " off" : "");
      sub.appendChild(swatch(shade.id, shade.label, shade.color));
      const label = document.createElement("span");
      label.textContent = shade.label;
      sub.appendChild(label);
      sub.oncontextmenu = (ev) => { ev.preventDefault(); openPicker(ev, shade.id, shade.label, shade.color, render, setStatus); };
      block.appendChild(sub);
    }
    fam.appendChild(block);
  }
}
export function renderRounds(setRounds) {
  const box = $("rounds"); box.innerHTML = "";
  const totals = (state.data && state.data.rounds) || {};
  for (const r of ALL_ROUND_IDS) {
    const t = totals[String(r)];
    const label = document.createElement("label");
    label.className = t ? "" : "empty";
    label.title = t ? `round ${r}, α/β/γ = ${ROUND_WEIGHTS[r]}: ${t.done} of ${t.total} jobs finished in the ticked experiments`
                    : `round ${r} (α/β/γ = ${ROUND_WEIGHTS[r]}) is not part of the ticked experiments`;
    label.innerHTML = `<input type="checkbox" value="${r}"${state.rounds.includes(r) ? " checked" : ""}${published ? " disabled" : ""}>` +
      `<span>r${r}</span><span class="w">${ROUND_WEIGHTS[r]}</span><span class="n">${t ? `${t.done}/${t.total}` : "–"}</span>`;
    label.querySelector("input").onchange = (ev) => {
      const next = ev.target.checked ? [...state.rounds, r] : state.rounds.filter(x => x !== r);
      setRounds(next);
    };
    box.appendChild(label);
  }
}
export function syncFloor() {
  if (document.activeElement !== $("floor")) $("floor").value = state.floor ?? state.data?.retention_floor ?? "";
  $("floor").disabled = published;
  for (const span of document.querySelectorAll(".floorPct")) span.textContent = floorPct();
}
export function renderPanelChoice(render) {
  const box = $("panelChoice"); box.innerHTML = "";
  $("sortMetric").length = 1;  // keeps "Default (H3)"
  for (const [key, title] of studyPanels()) {
    $("sortMetric").add(new Option(title, key));
    const label = document.createElement("label");
    label.innerHTML = `<input type="checkbox" value="${key}"${state.hiddenPanels.has(key) ? "" : " checked"}> ${metricName(title)}`;
    label.querySelector("input").onchange = (ev) => {
      ev.target.checked ? state.hiddenPanels.delete(key) : state.hiddenPanels.add(key);
      store.set("hiddenPanels", [...state.hiddenPanels]); render();
    };
    box.appendChild(label);
  }
}
function toggleGroup(id, render) {
  // A mixture sub-group clicked while the whole family is off (e.g. after "none") turns the family back on with only
  // that sub-group; otherwise the click would only hide the sub-group too and nothing could come back.
  if (id.startsWith("mixture:") && state.hiddenGroups.has("mixture")) {
    state.hiddenGroups.delete("mixture");
    for (const shade of MIXTURE_SHADES) if (shade.id !== id) state.hiddenGroups.add(shade.id);
    state.hiddenGroups.delete(id);
  } else {
    state.hiddenGroups.has(id) ? state.hiddenGroups.delete(id) : state.hiddenGroups.add(id);
  }
  render();
}

export function renderMethods(ds, render) {
  const box = $("methods"); box.innerHTML = "";
  // Alphabetical, or with ``sortByH3`` in the plot's order: full-composition test H3, highest first.
  const h3 = (c) => c.metrics.h3?.mean ?? -Infinity;
  const all = ds.cells.filter(onBackbone).slice().sort((a, b) =>
    (state.study?.sortByH3 ? h3(b) - h3(a) : 0) || labelOf(a).localeCompare(labelOf(b)));
  for (const c of all) {
    const label = document.createElement("label");
    label.innerHTML = `<input type="checkbox"${methodVisible(c, ds) ? " checked" : ""}><span>${labelOf(c)}</span>` +
      `<span class="exp">${experimentLabel(c.experiment)}</span>`;
    label.querySelector("input").onchange = (ev) => {
      const key = methodKey(c);
      if (ev.target.checked) { state.methodOff.delete(key); state.methodOn.add(key); }
      else { state.methodOn.delete(key); state.methodOff.add(key); }
      render();
    };
    box.appendChild(label);
  }
  if (!all.length) box.innerHTML = `<span class="bbn">No finished method here yet.</span>`;
}
// ---- picked colors ---------------------------------------------------------------------------
const RECENT_COLORS = 8;  // chips kept in the picker's history
// Picked colors live in the server's colors.json, so they are the defaults in every browser.
// This browser keeps a copy, used while serve.py predates colors.json (and saved there once it does).
export async function loadColors(setStatus) {
  const r = await fetch("/colors.json", { cache: "no-cache" });
  const saved = r.ok ? await r.json() : { colors: {}, recent: [] };
  state.colors = saved.colors; state.recentColors = saved.recent;
  const local = store.get("colors", null);
  if (local && Object.keys(local).length && !Object.keys(state.colors).length) {
    state.colors = local; state.recentColors = store.get("recentColors", []);
    saveColors(setStatus);
  }
}
export function saveColors(setStatus) {
  store.set("colors", state.colors); store.set("recentColors", state.recentColors);
  if (published) return;
  fetch("/api/colors", { method: "POST", headers: { "Content-Type": "application/json" },
                         body: JSON.stringify({ colors: state.colors, recent: state.recentColors }) })
    .then(r => { if (!r.ok) setStatus(`colors not saved (HTTP ${r.status}): restart serve.py`, true); });
}
// Sets a family's color; ``remember`` saves it and adds it to the history (not every step of a drag).
function pickColor(id, render, setStatus) {
  return (color, remember = true) => {
    state.colors[id] = color;
    if (remember) {
      state.recentColors = [color, ...state.recentColors.filter(c => c !== color)].slice(0, RECENT_COLORS);
      saveColors(setStatus);
    }
    render();
  };
}
function openPicker(ev, id, title, current, render, setStatus) {
  ev.stopPropagation();
  closePicker();
  const box = document.createElement("div");
  box.id = "picker";
  box.innerHTML = `<b>${title}</b><input type="color" value="${current}"><div class="recent"></div>` +
    `<a data-act="reset">default</a><a data-act="close">close</a>`;
  const apply = pickColor(id, render, setStatus);
  box.querySelector("input").oninput = (e) => apply(e.target.value, false);
  box.querySelector("input").onchange = (e) => apply(e.target.value);
  for (const c of state.recentColors) {
    const chip = document.createElement("span");
    chip.style.background = c; chip.title = c;
    chip.onclick = () => { apply(c); box.querySelector("input").value = c; };
    box.querySelector(".recent").appendChild(chip);
  }
  box.querySelector('[data-act="reset"]').onclick = () => {
    delete state.colors[id]; saveColors(setStatus); closePicker(); render();
  };
  box.querySelector('[data-act="close"]').onclick = closePicker;
  box.onclick = (e) => e.stopPropagation();
  box.style.left = `${Math.min(ev.clientX + 8, window.innerWidth - 180)}px`;
  box.style.top = `${Math.min(ev.clientY + 8, window.innerHeight - 160)}px`;
  document.body.appendChild(box);
}
function closePicker() { const box = $("picker"); if (box) box.remove(); }
document.addEventListener("click", closePicker);

// Sidebar width: drag the handle on its right edge; kept across reloads.
const SIDE_MIN = 160, SIDE_MAX = 640, SIDE_DEFAULT = 236;
function setSide(px) {
  const w = Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, px)));
  document.documentElement.style.setProperty("--side", w + "px");
  return w;
}
setSide(store.get("side", SIDE_DEFAULT));

export function bindSidebarResize(render) {
  $("resizer").addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    const handle = $("resizer"); handle.setPointerCapture(ev.pointerId);
    handle.classList.add("drag"); document.body.classList.add("resizing");
    let width = null;
    const move = (e) => { width = setSide(e.clientX); };
    const up = () => {
      handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up);
      handle.classList.remove("drag"); document.body.classList.remove("resizing");
      if (width !== null) { store.set("side", width); render(); }
    };
    handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", up);
  });
  $("resizer").ondblclick = () => { store.set("side", setSide(SIDE_DEFAULT)); render(); };
  let resizeTimer;
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 200); });
}
