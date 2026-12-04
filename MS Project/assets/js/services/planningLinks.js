// planningLinks.js — à quels éléments de Planning Projet une tâche MS Project est reliée.
//
// Module pur, sans DOM ni Grist. Un élément de Planning_Projet est relié à une tâche quand
// sa colonne Ligne_planning porte le numéro unique de la tâche (et Nom_XML le nom de son
// planning : le service ne rend que ceux-là). C'est le lien que pose le dépôt d'une tâche
// dans Planning Projet et que suivent l'import XML et l'édition d'un début.
//
// Un élément, tel que le service le rend :
//   { uniqueNumber, rowId, number, name, zone, typeDoc, service }

const FRENCH_COLLATOR = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

// Signal posé par Planning Projet quand il pose ou retire des liens (même navigateur, autre
// cadre de la page) : { at, source, xmlName, nonce }. Il ne coûte aucune requête.
export const PLANNING_LINKS_CHANGE_STORAGE_KEY = "grist.planning-links-change";

function toText(value) {
  return value == null ? "" : String(value).trim();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Clé de comparaison d'un numéro unique : Grist le rend en texte ou en nombre selon le type
// de la colonne, « 42 », 42 et « 42.0 » désignent la même tâche.
export function planningLinkKey(value) {
  const text = toText(value);
  if (!text) return "";
  const number = Number(text);
  return Number.isFinite(number) ? String(number) : text;
}

function compareLinks(a, b) {
  return (
    FRENCH_COLLATOR.compare(toText(a.zone), toText(b.zone)) ||
    FRENCH_COLLATOR.compare(toText(a.number), toText(b.number)) ||
    FRENCH_COLLATOR.compare(toText(a.name), toText(b.name)) ||
    (Number(a.rowId) || 0) - (Number(b.rowId) || 0)
  );
}

// Éléments reliés, par tâche : Map clé du numéro unique → éléments rangés par zone puis N°.
export function indexPlanningLinks(links = []) {
  const index = new Map();
  (Array.isArray(links) ? links : []).forEach((link) => {
    const key = planningLinkKey(link?.uniqueNumber);
    if (!key) return;
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(link);
  });
  index.forEach((items) => items.sort(compareLinks));
  return index;
}

// « N° — nom », comme les coffrages dans la fenêtre « Lien Structure » de Planning Projet.
export function planningLinkLabel(link = {}) {
  const number = toText(link.number);
  const name = toText(link.name);
  if (number && name) return `${number} — ${name}`;
  return number || name || `Ligne ${toText(link.rowId)}`;
}

// Ce que montre la cellule : rien, le nom du seul élément relié, ou « … » s'il y en a
// plusieurs ; `entries` donne la liste complète pour l'infobulle.
export function describePlanningLinks(links) {
  const items = Array.isArray(links) ? links : [];
  const entries = items.map((link) => ({
    label: planningLinkLabel(link),
    meta: [link.zone, link.typeDoc, link.service].map(toText).filter(Boolean).join(" · "),
  }));
  let text = "";
  if (entries.length === 1) text = entries[0].label;
  else if (entries.length > 1) text = "…";
  return { text, count: entries.length, entries };
}

// Infobulle de la cellule, dans le style de celle des barres.
export function buildPlanningLinkTooltipHtml(description) {
  const entries = Array.isArray(description?.entries) ? description.entries : [];
  if (!entries.length) return "";
  const title = entries.length === 1
    ? "Relié à 1 élément de Planning Projet"
    : `Relié à ${entries.length} éléments de Planning Projet`;
  const rows = entries.map(({ label, meta }) => (
    `<div class="tooltip-meta-row"><strong>${escapeHtml(label)}</strong>` +
    `${meta ? ` · ${escapeHtml(meta)}` : ""}</div>`
  ));
  return `<div class="tooltip-task-name">${escapeHtml(title)}</div>${rows.join("")}`;
}

// Faut-il relire les liens du planning affiché sur cet évènement « storage » ? Oui pour le
// signal de Planning Projet qui le concerne, ou qui ne dit pas quel planning il touche.
export function isPlanningLinksSignalFor(storageEvent, selectedXmlName) {
  if (storageEvent?.key !== PLANNING_LINKS_CHANGE_STORAGE_KEY) return false;
  if (!storageEvent.newValue || !toText(selectedXmlName)) return false;
  let xmlName = "";
  try {
    xmlName = toText(JSON.parse(storageEvent.newValue)?.xmlName);
  } catch (_error) {
    xmlName = "";
  }
  return !xmlName || xmlName === toText(selectedXmlName);
}
