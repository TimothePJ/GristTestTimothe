// Ton et info-bulle de la cellule Indice d'une tâche Synthèse : où en est la diffusion de son
// document par rapport à la fin prévue (un jalon : sa date).
import { calendarDayDiff, diffusionTitle } from "./syntheseGanttGeometry.js";

const NONE = Object.freeze({ tone: null, title: "" });

// `line` : ligne de tâche du modèle ; `today` : la date du jour (null : pas de retard calculé).
// Ton : « on-time » diffusé au plus tard le jour prévu, « late-done » diffusé après, « overdue »
// pas diffusé et la fin est passée (le jour de fin lui-même n'est pas encore en retard).
export function indiceStatus(line, today) {
  if (line?.kind !== "task" || !String(line.indice ?? "").trim()) return NONE;
  const planned = line.isMilestone ? line.start : line.end;
  const end = planned instanceof Date ? planned : null;
  if (line.done) {
    if (!(line.doneDate instanceof Date)) return NONE;
    const title = diffusionTitle(line.doneDate, end);
    if (!end) return { tone: null, title };
    return { tone: calendarDayDiff(line.doneDate, end) > 0 ? "late-done" : "on-time", title };
  }
  if (!end || !(today instanceof Date)) return NONE;
  const late = calendarDayDiff(today, end);
  return late > 0 ? { tone: "overdue", title: `Pas encore diffusé · ${late} j de retard` } : NONE;
}

/* ---------- Ordre des indices d'un plan, liste proposée et alignement des cycles ---------- */

// Nombre d'indices proposés après le minimum (ou à partir de « 0 » sans minimum).
const SUGGESTED_COUNT = 5;
const PREV_PATTERN = /^PREV\s*0$/;
const COLLATOR = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

function toText(value) {
  return value == null ? "" : String(value).trim();
}

function normalizeIndice(value) {
  return toText(value).replace(/\s+/g, " ").toLocaleUpperCase("fr");
}

// Rang d'un indice : famille 0 « Prev 0 », 1 nombre (« 0 », 1, 2…), 2 lettres (« A »… « Z », « AA »…),
// 3 autre forme. Un indice qui commence par un nombre ou des lettres suivis d'autre chose (« B1 ») se
// range juste après ce début ; une forme sans début reconnu, après toutes les lettres, par ordre
// alphabétique.
function rankOf(value) {
  const text = normalizeIndice(value);
  if (PREV_PATTERN.test(text)) return { family: 0, core: "", rest: "" };
  const digits = /^(\d+)(.*)$/.exec(text);
  if (digits) return { family: 1, core: digits[1].replace(/^0+(?=\d)/, ""), rest: digits[2] };
  const letters = /^([A-Z]+)(.*)$/.exec(text);
  if (letters) return { family: 2, core: letters[1], rest: letters[2] };
  return { family: 3, core: text, rest: "" };
}

// Nombres et lettres : le plus court d'abord (9 < 10, Z < AA), puis dans l'ordre des caractères.
function compareLengthFirst(left, right) {
  if (left.length !== right.length) return left.length - right.length;
  return left < right ? -1 : left > right ? 1 : 0;
}

// Ordre des indices (spec « Décisions ») : « Prev 0 » < « 0 » < 1 < 2 … < « A » … « Z » < « AA » …,
// sans casse ni espaces de bord. Négatif, nul ou positif, comme pour un tri.
export function compareIndices(left, right) {
  const a = rankOf(left);
  const b = rankOf(right);
  if (a.family !== b.family) return a.family - b.family;
  const core = a.family === 3 ? COLLATOR.compare(a.core, b.core) : compareLengthFirst(a.core, b.core);
  if (core) return core;
  if (a.rest === b.rest) return 0;
  if (!a.rest || !b.rest) return a.rest ? 1 : -1;
  return COLLATOR.compare(a.rest, b.rest);
}

function nextLetters(letters) {
  const chars = [...letters];
  let index = chars.length - 1;
  while (index >= 0 && chars[index] === "Z") {
    chars[index] = "A";
    index -= 1;
  }
  if (index < 0) return `A${chars.join("")}`;
  chars[index] = String.fromCharCode(chars[index].charCodeAt(0) + 1);
  return chars.join("");
}

// Indice suivant : « Prev 0 » → « 0 », « 0 » → « A », n → n + 1, une lettre → la suivante (« Z » →
// « AA »). D'après son début pour « B1 » (→ « C ») ; "" pour une forme sans début reconnu.
export function nextIndice(value) {
  const { family, core } = rankOf(value);
  if (family === 0) return "0";
  if (family === 1) return core === "0" ? "A" : String(BigInt(core) + 1n);
  if (family === 2) return nextLetters(core);
  return "";
}

// Jour d'une date ISO (« 2026-12-15… » → « 2026-12-15 ») ; null si illisible.
function isoDay(value) {
  return /^\d{4}-\d{2}-\d{2}/.exec(toText(value))?.[0] || null;
}

// « 2026-12-15 » → « 15/12/2026 ».
function frenchDate(day) {
  const [year, month, date] = day.split("-");
  return `${date}/${month}/${year}`;
}

// Choix de la liste d'une cellule Indice : l'indice actuel (toujours), les indices du plan
// (`planIndices` : [{ indice, date }] de la liste de plans, date ISO ou null) au-dessus de
// `minimumExclusive` (l'indice du cycle précédent du même plan ; null : aucun), et les cinq indices qui
// suivent ce minimum (à partir de « 0 » sans minimum) ; triés, sans doublon (sans casse). Un indice
// présent plusieurs fois dans le plan prend sa première date, celle qui rend la tâche réalisée.
// « Prev 0 » (date prévisionnelle, pas une diffusion) n'est jamais proposé.
export function indiceChoices({ current = "", minimumExclusive = null, planIndices = [] } = {}) {
  const minimum = toText(minimumExclusive);
  const above = (value) => !minimum || compareIndices(value, minimum) > 0;
  const entries = new Map();
  const add = (value, date = null) => {
    const text = toText(value);
    if (!text) return;
    const key = normalizeIndice(text);
    const known = entries.get(key);
    if (!known) entries.set(key, { value: text, date });
    else if (date && (!known.date || date < known.date)) entries.set(key, { ...known, date });
  };
  // L'actuel d'abord : sa graphie est celle de la cellule, la liste s'ouvre dessus.
  add(current);
  (Array.isArray(planIndices) ? planIndices : []).forEach((entry) => {
    const indice = toText(entry?.indice);
    if (!indice || rankOf(indice).family === 0 || !above(indice)) return;
    add(indice, isoDay(entry?.date));
  });
  let next = minimum ? nextIndice(minimum) : "0";
  for (let count = 0; next && count < SUGGESTED_COUNT; count += 1) {
    add(next);
    next = nextIndice(next);
  }
  return [...entries.values()]
    .sort((left, right) => compareIndices(left.value, right.value))
    .map(({ value, date }) => ({
      value,
      label: date ? `${value} — diffusé le ${frenchDate(date)}` : `${value} — pas encore`,
    }));
}

// L'indice du dernier cycle qui précède `taskId` et en a un, parmi `tasksInOrder` (tâches du même plan
// dans l'étage, dans l'ordre d'affichage : { id, indice }) ; null s'il n'y en a pas.
export function previousIndice(tasksInOrder, taskId) {
  const list = Array.isArray(tasksInOrder) ? tasksInOrder : [];
  const index = list.findIndex((task) => task?.id === taskId);
  for (let at = index - 1; at >= 0; at -= 1) {
    const indice = toText(list[at]?.indice);
    if (indice) return indice;
  }
  return null;
}

// Indice `value` choisi pour la tâche `taskId` : refusé s'il n'est pas au-dessus de celui du cycle
// précédent ; sinon `changes` (id → indice) porte la tâche choisie et chaque tâche suivante dont
// l'indice n'est pas déjà au-dessus de celui de la précédente : elle prend l'indice qui suit. Celles
// déjà au-dessus ne bougent pas, une tâche sans indice est sautée. Un indice effacé n'aligne rien.
export function alignFollowingIndices(tasksInOrder, taskId, value) {
  const chosen = toText(value);
  const changes = new Map([[taskId, chosen]]);
  if (!chosen) return { ok: true, changes };
  const previous = previousIndice(tasksInOrder, taskId);
  if (previous && compareIndices(chosen, previous) <= 0) {
    return { ok: false, error: `L'indice doit être supérieur à celui du cycle précédent (${previous}).`, changes: new Map() };
  }
  const list = Array.isArray(tasksInOrder) ? tasksInOrder : [];
  const index = list.findIndex((task) => task?.id === taskId);
  if (index < 0) return { ok: true, changes };
  let reached = chosen;
  list.slice(index + 1).forEach((task) => {
    const own = toText(task?.indice);
    if (!own) return;
    const raised = compareIndices(own, reached) > 0 ? "" : nextIndice(reached);
    // Déjà au-dessus, ou rien de calculable après une forme inconnue : la tâche garde le sien.
    if (!raised) {
      reached = own;
      return;
    }
    changes.set(task.id, raised);
    reached = raised;
  });
  return { ok: true, changes };
}
