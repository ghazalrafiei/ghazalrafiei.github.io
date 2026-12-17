import { $, store } from "./state.mjs";
import { STUDIES, studyById } from "../studies/index.mjs";

// The home page remembers, per browser tab, how far it was scrolled and what was opened from it, so "Home" (or a
// link back from the dataset and structure pages) returns to the same spot with that study marked.
const LANDING_SPOT = "liveplots.landingSpot";
function rememberLandingSpot(id) {
  try { sessionStorage.setItem(LANDING_SPOT, JSON.stringify({ scroll: window.scrollY, id })); } catch (e) { /* storage off */ }
}
export function restoreLandingSpot(scroll) {
  let spot = null;
  try { spot = JSON.parse(sessionStorage.getItem(LANDING_SPOT)); } catch (e) { /* storage off */ }
  for (const item of document.querySelectorAll("#landing .last-opened")) item.classList.remove("last-opened");
  if (!spot) return;
  document.querySelector(`#landing [data-spot="${CSS.escape(String(spot.id))}"]`)?.classList.add("last-opened");
  if (scroll) requestAnimationFrame(() => window.scrollTo(0, spot.scroll || 0));
}
export function renderLanding(openStudy) {
  const grid = $("studyButtons"); grid.replaceChildren();
  const layout = store.get("landingLayout", "boxes");
  grid.classList.toggle("list", layout === "list");
  $("landing").classList.toggle("list", layout === "list");
  for (const button of document.querySelectorAll("#landing .layout-toggle button")) {
    button.setAttribute("aria-pressed", String(button.dataset.layout === layout));
    button.onclick = () => { store.set("landingLayout", button.dataset.layout); renderLanding(openStudy); };
  }
  const columns = new Map(), pinned = store.get("pinnedStudies", []);
  // Pinned studies first (in pin order), then the rest in registry order.
  const ordered = [...pinned.map(studyById).filter(Boolean), ...STUDIES.filter(st => !pinned.includes(st.id))];
  for (const st of ordered) {
    if (st.landing === false) continue;
    const isPinned = pinned.includes(st.id);
    const b = document.createElement("button");
    const [, number, title] = st.title.match(/^Study (\d+) · (.*)$/) || [null, "∗", st.title];
    b.className = "study" + (st.id === "all" ? " all" : "");
    b.innerHTML = (st.id === "all" ? "" : `<span class="num" aria-hidden="true">${number}</span>`) +
      `<b>${title}</b><span class="summary">${st.summary}</span>` +
      `<span class="pin${isPinned ? " on" : ""}" role="button" data-pin="${st.id}" ` +
      `title="${isPinned ? "Unpin" : "Pin to the top"}" aria-label="${isPinned ? "Unpin" : "Pin"} ${title}">` +
      `${isPinned ? "★" : "☆"}</span>`;
    b.dataset.spot = st.id;
    b.onclick = (event) => {
      if (event.target.closest(".pin")) {  // toggle the pin; don't open the study
        const current = store.get("pinnedStudies", []);
        store.set("pinnedStudies", current.includes(st.id) ? current.filter(id => id !== st.id) : [...current, st.id]);
        renderLanding(openStudy);
        return;
      }
      rememberLandingSpot(st.id); openStudy(st.id);
    };
    // The list gives every study a titled section; boxes keep uncategorized studies as cards of their own.
    const category = isPinned ? "Pinned" : st.category || (layout === "list" ? "Other studies" : null);
    if (!category) { grid.appendChild(b); continue; }
    if (!columns.has(category)) {
      const column = document.createElement("section");
      column.className = "study-column" + (category === "Pinned" ? " pinned" : "");
      const heading = document.createElement("h2");
      heading.textContent = category;
      column.appendChild(heading);
      grid.appendChild(column);
      columns.set(category, column);
    }
    columns.get(category).appendChild(b);
  }
  if (columns.has("Other studies")) grid.appendChild(columns.get("Other studies"));  // last, after the named sections
  for (const link of document.querySelectorAll("#landing .resource-card")) {
    link.dataset.spot = link.getAttribute("href");
    link.onclick = () => rememberLandingSpot(link.dataset.spot);  // the link still navigates
  }
  restoreLandingSpot(false);
}
