// Tableau de tâches de la vue Synthese, façon MS Project : en-tête collant, une ligne
// par entrée du modèle de lignes (zone, étage ou tâche), hauteur de ligne fixe, panneau
// droit réservé au Gantt et séparateur déplaçable. Il gère l'édition dans les cellules
// (tâches, nom des étages), le menu contextuel et les poignées de glisser, mais ne lit ni
// n'écrit jamais Grist : il signale les intentions au contrôleur.
import { floorKeyOf, formatDate, formatDuration, stepDurationText } from "../services/syntheseTaskModel.js";
import { indiceStatus } from "../services/syntheseIndices.js";
import { sameValue } from "../utils/sameValue.js";
import { createTaskDrag } from "./syntheseTaskDrag.js";

// « .v2 » : la largeur mémorisée avant les colonnes réglables (plus larges) est oubliée une fois.
const LEFT_WIDTH_STORAGE_KEY = "planning-projet.synthese-tasks.left-width.v3";
// Ancienne clé, d'avant les colonnes N° de ligne et Lien : sa largeur est reprise, élargie d'elles.
const LEGACY_LEFT_WIDTH_STORAGE_KEY = "planning-projet.synthese-tasks.left-width.v2";
const COLUMN_WIDTHS_STORAGE_KEY = "planning-projet.synthese-tasks.column-widths";
// Largeur par défaut des colonnes à droite du nom (px), identique aux --stt-col-* de
// styles.css ; le nom prend le reste du tableau.
export const DEFAULT_COLUMN_WIDTHS = Object.freeze({ line: 36, id2: 56, indice: 56, duration: 60, start: 92, end: 92, link: 72 });
export const MIN_COLUMN_WIDTH = 36;
export const MIN_NAME_WIDTH = 120;
const DEFAULT_NAME_WIDTH = 320;
const MIN_RIGHT_WIDTH = 160;
// Hauteur d'une ligne, identique à --stt-row-height (styles.css) : le Gantt s'aligne dessus.
const ROW_HEIGHT_PX = 26;
// Hauteur de l'en-tête collant, identique à --stt-head-height (styles.css).
const HEAD_HEIGHT_PX = 32;
const KEYBOARD_STEP_PX = 24;
const INFO_STATUS_DELAY_MS = 6000;
const GRIP_GLYPH = "⠿";
// Comme MS Project : numéro de ligne tout à gauche (sans titre), Lien (prédécesseur) après Fin.
const COLUMNS = Object.freeze([
  { field: "line", label: "", title: "N° de ligne" },
  { field: "name", label: "Nom de la tâche" },
  { field: "id2", label: "N°" },
  { field: "indice", label: "Indice" },
  { field: "duration", label: "Durée" },
  { field: "start", label: "Début" },
  { field: "end", label: "Fin" },
  { field: "link", label: "Lien" },
].map((column) => Object.freeze(column)));
export const TABLE_COLUMNS = COLUMNS;
// Ni le numéro de ligne ni le Lien ne se saisissent dans le tableau : le lien se choisit dans la
// fenêtre ouverte par le clic droit sur une tâche (« Modifier le lien… »).
const READ_ONLY_FIELDS = new Set(["line", "link"]);
const EDITABLE_FIELDS = COLUMNS.map((column) => column.field).filter((field) => !READ_ONLY_FIELDS.has(field));
const CODE_FIELDS = new Set(["id2", "indice"]);
// Lignes récapitulatives : triangle de repli, Durée / Début / Fin calculés.
const SUMMARY_KINDS = new Set(["zone", "floor", "storey", "group"]);
// Actions qui ouvrent une saisie.
const EDIT_ACTIONS = new Set(["edit", "editFloor", "editStorey", "editGroup"]);
// Dernière entrée de la liste des indices : « Autre… » ouvre le champ texte (valeur jamais écrite).
const OTHER_INDICE_VALUE = "__autre__";
// Touches qui, sur une liste fermée, en changent la valeur sans l'ouvrir (sous Windows) : flèches,
// début / fin, pages. Les lettres et chiffres aussi (recherche dans la liste).
const LIST_BROWSE_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

// Vrai si la touche parcourt la liste fermée sans l'ouvrir. Alt+↓, F4 ou Espace l'ouvrent : le choix
// qui suit est voulu.
function browsesClosedList(event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return false;
  return LIST_BROWSE_KEYS.has(event.key) || (event.key?.length === 1 && event.key !== " ");
}

// Un rafraîchissement arrivant pendant une saisie (écriture, relecture, signal d'un
// autre widget) détruirait la cellule en cours : on garde le dernier état demandé et
// on le dessine à la fermeture de la saisie. Hors saisie, redemander ce qui est déjà dessiné
// (`isSame`) ne redessine rien : une saisie est suivie de relectures qui ne rapportent rien de neuf.
export function createDeferredRenderer(draw, { isSame = () => false } = {}) {
  let latest = null;
  let hasLatest = false;
  let editing = false;
  let drawn = null;
  let hasDrawn = false;
  function paint(payload) {
    drawn = payload;
    hasDrawn = true;
    draw(payload);
  }
  return {
    render(payload) {
      latest = payload;
      hasLatest = true;
      if (editing || (hasDrawn && isSame(drawn, payload))) return;
      paint(payload);
    },
    beginEditing() {
      editing = true;
    },
    // Toujours redessiné, même à l'identique : la saisie a remplacé le contenu d'une cellule par un champ.
    endEditing() {
      editing = false;
      if (hasLatest) paint(latest);
    },
    get isEditing() {
      return editing;
    },
  };
}

// Entrée « contrôle par rapport au coffrage » d'une tâche d'étage : la choisir comme tâche
// contrôlée de son étage, ou la décocher pour revenir au choix par défaut. La tâche contrôlée
// par défaut le dit, en grisé.
function formworkCheckItem(line) {
  const item = { action: "setFormworkCheck", taskId: line.taskId };
  if (line.isChosenControlTask) return { label: "Ne plus contrôler par rapport au coffrage", ...item, checked: false };
  if (line.isControlTask) {
    return { label: "Contrôlée par rapport au coffrage (par défaut)", ...item, checked: true, disabled: true };
  }
  return { label: "Contrôler par rapport au coffrage", ...item, checked: true };
}

// Entrées « mode » d'un cycle, d'après son mode lu dans les liens : en escalier, il propose de passer
// en parallèle ; en parallèle, en escalier ; s'il mélange les deux, les deux ; avec moins de deux
// éléments, rien.
function cycleModeItems(line) {
  const toSeries = { label: "Passer en escalier", action: "setCycleMode", groupRowId: line.groupRowId, mode: "series" };
  const toParallel = { label: "Passer en parallèle", action: "setCycleMode", groupRowId: line.groupRowId, mode: "parallel" };
  if (line.cycleMode === "series") return [toParallel];
  if (line.cycleMode === "parallel") return [toSeries];
  if (line.cycleMode === "mixed") return [toSeries, toParallel];
  return [];
}

// Entrées du menu contextuel selon la ligne visée : zone (sauf « Sans zone ») → tâche ou
// étage ; « Sans zone » → tâche ; étage → tâche, cycle ou suppression de l'étage ; cycle /
// sous-cycle → tâche, sous-cycle, passage en escalier ou en parallèle (avec la colonne Lien) ou
// suppression du cycle ; tâche → tâche dans le même conteneur, contrôle par rapport au coffrage
// (tâche d'étage) ou suppression de la tâche. En affichage par étage, la ligne étage (`storey`)
// propose « Ajouter un étage… » (fenêtre de choix des zones), d'ajouter l'étage à une zone qui ne
// l'a pas, ou de le supprimer ; le bloc « Sans étage » n'a que « Ajouter un étage… », comme ses
// zones (où elle remplace l'ajout direct). Avec un filtre de zone, ces entrées sont grisées.
export function buildMenuItems(
  line,
  { canAddFloor = true, canAddCycle = true, canSetCycleMode = true, canEditLink = true, zoneFiltered = false, templateMode = false } = {},
) {
  if (!line) return [];
  // Mode modèle (fenêtre « Paramètre ») : l'étage du modèle n'a que l'ajout d'une tâche ou d'un cycle,
  // la zone n'a aucun menu ; les menus de tâche et de cycle restent ceux du tableau principal.
  if (templateMode && line.kind === "zone") return [];
  if (templateMode && line.kind === "floor") {
    return buildMenuItems(line, { canAddFloor, canAddCycle, canSetCycleMode, canEditLink, zoneFiltered })
      .filter((item) => ["addTask", "addMeeting", "addCycle"].includes(item.action));
  }
  // « Ajouter une réunion » suit chaque « Ajouter une tâche », pour la même place ; grisée sans les
  // colonnes du modèle d'étage (Nature…), comme l'ajout d'un cycle.
  const withMeeting = (items) => items.flatMap((item) => (item.action === "addTask"
    ? [item, { ...item, label: "Ajouter une réunion", action: "addMeeting", disabled: !canAddCycle }]
    : [item]));
  return withMeeting(baseMenuItems(line, { canAddFloor, canAddCycle, canSetCycleMode, canEditLink, zoneFiltered }));
}

function baseMenuItems(line, { canAddFloor, canAddCycle, canSetCycleMode, canEditLink, zoneFiltered }) {
  if (line.kind === "storey") {
    const addStorey = { label: "Ajouter un étage…", action: "addStorey", zoneKey: "", disabled: !canAddFloor || zoneFiltered };
    if (!line.floorKey) return [addStorey];
    const missing = Array.isArray(line.missingZones) ? line.missingZones : [];
    const add = zoneFiltered || !missing.length
      ? [{ label: "Ajouter une zone", action: "addZoneToFloor", floorKey: line.floorKey, zoneKey: "", disabled: true }]
      : missing.map(({ zoneKey, label }) => ({
        // L'entrée nomme l'étage ajouté et la zone qui le reçoit : « Ajouter « R+1 » dans « Zone 3 » ».
        label: `Ajouter « ${line.name} » dans « ${label} »`,
        action: "addZoneToFloor",
        floorKey: line.floorKey,
        zoneKey,
        disabled: !canAddFloor,
      }));
    const remove = { label: "Supprimer l'étage", action: "deleteStorey", floorKey: line.floorKey, danger: true };
    if (zoneFiltered) remove.disabled = true;
    return [addStorey, ...add, remove];
  }
  if (line.kind === "zone") {
    const items = [{ label: "Ajouter une tâche", action: "addTask", zoneKey: line.zoneKey, floorKey: "" }];
    if (line.zoneKey && line.layout === "floor") {
      items.push({ label: "Ajouter un étage…", action: "addStorey", zoneKey: line.zoneKey, disabled: !canAddFloor || zoneFiltered });
    } else if (line.zoneKey) {
      items.push({ label: "Ajouter un étage", action: "addFloor", zoneKey: line.zoneKey, disabled: !canAddFloor });
    }
    return items;
  }
  if (line.kind === "floor") {
    // Étage d'une zone, en affichage par étage : seule la suppression change de libellé.
    const inStorey = line.look === "zone";
    return [
      { label: "Ajouter une tâche", action: "addTask", zoneKey: line.zoneKey, floorKey: line.floorKey },
      {
        label: "Ajouter un cycle",
        action: "addCycle",
        zoneKey: line.zoneKey,
        floorKey: line.floorKey,
        parentGroupRowId: null,
        disabled: !canAddCycle,
      },
      {
        label: inStorey ? "Supprimer l'étage dans cette zone" : "Supprimer l'étage",
        action: "deleteFloor",
        zoneKey: line.zoneKey,
        floorKey: line.floorKey,
        danger: true,
      },
    ];
  }
  if (line.kind === "group") {
    return [
      { label: "Ajouter une tâche", action: "addTask", zoneKey: line.zoneKey, floorKey: line.floorKey, groupRowId: line.groupRowId },
      {
        label: "Ajouter un sous-cycle",
        action: "addCycle",
        zoneKey: line.zoneKey,
        floorKey: line.floorKey,
        parentGroupRowId: line.groupRowId,
        disabled: !canAddCycle,
      },
      ...(canSetCycleMode ? cycleModeItems(line) : []),
      {
        label: line.nature === "cycle" ? "Supprimer le cycle" : "Supprimer le sous-cycle",
        action: "deleteGroup",
        groupRowId: line.groupRowId,
        danger: true,
      },
    ];
  }
  if (line.kind === "task") {
    const addTask = { label: "Ajouter une tâche", action: "addTask", zoneKey: line.zoneKey, floorKey: line.floorKey || "" };
    if (line.groupRowId) addTask.groupRowId = line.groupRowId;
    // Avec la colonne Ordre, la nouvelle tâche va juste sous la tâche cliquée.
    addTask.afterTaskId = line.taskId;
    return [
      addTask,
      // Grisé sans la colonne Lien : le contrôleur dit qu'elle manque.
      { label: "Modifier le lien…", action: "editLink", taskId: line.taskId, disabled: !canEditLink },
      ...(line.floorKey ? [formworkCheckItem(line)] : []),
      { label: "Supprimer la tâche", action: "deleteTask", taskId: line.taskId, danger: true },
    ];
  }
  return [];
}

function sumWidths(widths) {
  return Object.values(widths).reduce((total, width) => total + width, 0);
}

const DEFAULT_LEFT_WIDTH = DEFAULT_NAME_WIDTH + sumWidths(DEFAULT_COLUMN_WIDTHS);

// Largeur minimale du tableau : toutes les colonnes, plus un nom lisible.
export function minLeftWidth(widths) {
  return sumWidths(widths) + MIN_NAME_WIDTH;
}

// Largeurs mémorisées (texte JSON) : chaque colonne connue reprend la sienne, au moins
// MIN_COLUMN_WIDTH ; ce qui manque ou ne se lit pas garde la largeur par défaut.
export function readColumnWidths(raw) {
  let stored = null;
  try {
    stored = raw ? JSON.parse(raw) : null;
  } catch (_error) {
    stored = null;
  }
  const widths = { ...DEFAULT_COLUMN_WIDTHS };
  if (stored && typeof stored === "object") {
    Object.keys(widths).forEach((field) => {
      const value = Number(stored[field]);
      if (Number.isFinite(value) && value > 0) widths[field] = Math.max(MIN_COLUMN_WIDTH, Math.round(value));
    });
  }
  return widths;
}

// Glisser le bord droit d'une colonne de `delta` px : la colonne change de largeur et le
// tableau avec elle (le Gantt se décale), les autres colonnes gardent la leur. Le nom prend
// le reste du tableau : son bord déplace la limite du tableau, sans descendre sous un nom
// de MIN_NAME_WIDTH.
export function dragColumn({ widths, leftWidth }, field, delta) {
  if (field === "name") {
    return { widths: { ...widths }, leftWidth: Math.max(minLeftWidth(widths), leftWidth + delta) };
  }
  const width = Math.max(MIN_COLUMN_WIDTH, Math.round(widths[field] + delta));
  return { widths: { ...widths, [field]: width }, leftWidth: leftWidth + width - widths[field] };
}

// Largeur mémorisée du tableau (texte) : celle de la clé actuelle, sinon celle de l'ancienne clé
// élargie des colonnes N° de ligne et Lien, sinon la largeur par défaut.
export function readLeftWidth(current, legacy) {
  const value = Number(current);
  if (current != null && Number.isFinite(value) && value > 0) return value;
  const former = Number(legacy);
  if (legacy != null && Number.isFinite(former) && former > 0) {
    return former + DEFAULT_COLUMN_WIDTHS.line + DEFAULT_COLUMN_WIDTHS.link;
  }
  return DEFAULT_LEFT_WIDTH;
}

// Clés de stockage des largeurs : celles du tableau principal, ou celles d'une autre instance
// (`storageKeys` : { leftWidth, columnWidths }) qui ne doit pas partager les réglages du principal.
function readStoredWidth(key = LEFT_WIDTH_STORAGE_KEY) {
  try {
    return readLeftWidth(
      window.localStorage.getItem(key),
      key === LEFT_WIDTH_STORAGE_KEY ? window.localStorage.getItem(LEGACY_LEFT_WIDTH_STORAGE_KEY) : null,
    );
  } catch (_error) {
    return DEFAULT_LEFT_WIDTH;
  }
}

function storeWidth(width, key = LEFT_WIDTH_STORAGE_KEY) {
  try {
    window.localStorage.setItem(key, String(Math.round(width)));
  } catch (_error) {
    // Stockage indisponible : la largeur reste celle de la session.
  }
}

function readStoredColumnWidths(key = COLUMN_WIDTHS_STORAGE_KEY) {
  try {
    return readColumnWidths(window.localStorage.getItem(key));
  } catch (_error) {
    return { ...DEFAULT_COLUMN_WIDTHS };
  }
}

function storeColumnWidths(widths, key = COLUMN_WIDTHS_STORAGE_KEY) {
  try {
    window.localStorage.setItem(key, JSON.stringify(widths));
  } catch (_error) {
    // Stockage indisponible : les largeurs restent celles de la session.
  }
}

function toInputDate(date) {
  if (!(date instanceof Date)) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

// Emblème de lien d'un étage, à côté de son nom : deux maillons (dessinés en CSS), verts quand
// l'étage est lié à un coffrage de Structure, rouges sinon. Le survol le dit en toutes lettres.
export function buildLinkBadge(line, doc = document) {
  const badge = doc.createElement("span");
  badge.className = `stt-floor-link ${line.structureLink ? "is-linked" : "is-unlinked"}`;
  badge.title = line.structureLinkNote;
  badge.setAttribute("role", "img");
  badge.setAttribute("aria-label", line.structureLinkNote);
  return badge;
}

// Repère : un petit dessin (fait en CSS) à côté d'un nom, que le survol dit en toutes lettres.
function buildMark(className, text, doc) {
  const mark = doc.createElement("span");
  mark.className = className;
  mark.title = text;
  mark.setAttribute("role", "img");
  mark.setAttribute("aria-label", text);
  return mark;
}

// Mode d'une tâche d'après le type de son lien : nom du dessin et phrase du survol.
const TASK_MODES = new Map([
  ["FD", { name: "series", note: "En escalier : commence après la tâche qu'elle suit" }],
  ["FF", { name: "parallel", note: "En parallèle : finit en même temps que la tâche qu'elle suit" }],
  ["DD", { name: "start", note: "Commence en même temps que la tâche qu'elle suit" }],
]);

// Repère du mode d'une tâche, à côté de son nom, lu dans son lien : trois petits traits discrets, en
// escalier (fin → début), en parallèle (fin → fin : ils finissent au même bord) ou partant du même
// bord (début → début). Le survol le dit et rappelle le lien (« 13FD »). null sans lien. Les cycles
// n'en portent pas : leur mode est celui de leurs tâches.
export function buildTaskModeBadge(line, doc = document) {
  const mode = line?.kind === "task" ? TASK_MODES.get(line.link?.type) : null;
  if (!mode) return null;
  const text = line.linkText ? `${mode.note} (lien ${line.linkText}).` : `${mode.note}.`;
  return buildMark(`stt-task-mode is-${mode.name}`, text, doc);
}

// Repère de la tâche contrôlée par rapport au coffrage, à côté de son nom : un petit trait arrêté
// par le pointillé de sa limite, rouge quand la Fin la dépasse. Le survol dit si elle l'est par choix ou
// par défaut, et sa limite quand elle est connue (étage lié à un coffrage daté). null pour les autres
// lignes.
export function buildControlBadge(line, doc = document) {
  if (line?.kind !== "task" || !line.isControlTask) return null;
  const base = line.isChosenControlTask
    ? "Tâche contrôlée par rapport au coffrage."
    : "Tâche contrôlée par rapport au coffrage (par défaut).";
  return buildMark("stt-control-task", line.endLimitNote ? `${base} ${line.endLimitNote}` : base, doc);
}

// Une ligne récapitulative sans tâche datée n'a pas de récapitulatif : cellules vides. Une
// tâche sans dates affiche « — » (et sa durée prévue). N° et Indice : tâches seulement. Chaque
// ligne montre son numéro ; une tâche, son lien (« 20FD »).
export function cellText(line, field) {
  if (field === "line") return line.lineNumber == null ? "" : String(line.lineNumber);
  if (field === "link") return line.kind === "task" ? (line.linkText || "") : "";
  if (CODE_FIELDS.has(field)) return line.kind === "task" ? (line[field] || "") : "";
  if (SUMMARY_KINDS.has(line.kind) && line.durationDays == null) return "";
  if (field === "duration") return formatDuration(line.durationDays);
  if (field === "start") return formatDate(line.start);
  return formatDate(line.end);
}

// Une cellule se saisit-elle ? En mode modifiable : celles d'une tâche sauf le numéro de ligne et
// le Lien (il se choisit par le clic droit), et le nom d'un étage ou d'un cycle (pas
// celui d'une zone dans un étage, ni du bloc « Sans étage »).
export function isEditableCell(line, field, { editable = false, templateMode = false } = {}) {
  if (!editable || READ_ONLY_FIELDS.has(field)) return false;
  if (line.kind === "task") return true;
  // Mode modèle : l'étage du modèle garde son nom.
  if (line.kind === "floor") return !templateMode && line.look !== "zone" && field === "name";
  return (line.kind === "storey" ? Boolean(line.floorKey) : line.kind === "group") && field === "name";
}

// Où poser le trait d'insertion d'une place visée (`slot` : { taskId, side } ou { groupRowId, side }) :
// à la limite haute ou basse de la ligne de la tâche ou du cycle visé, au retrait de son niveau
// (celui du conteneur d'arrivée, pour distinguer « après la dernière tâche d'un cycle » de
// « avant le cycle suivant »). null si la ligne n'est pas affichée.
export function placeOfDropSlot(lines, slot, { headHeight = 32, rowHeight = 26, indentPx = 16, offsetPx = 0 } = {}) {
  if (!slot) return null;
  const index = lines.findIndex((line) => (slot.taskId != null
    ? line.kind === "task" && line.taskId === slot.taskId
    : line.kind === "group" && line.groupRowId === slot.groupRowId));
  if (index < 0) return null;
  return {
    top: headHeight + (index + (slot.side === "after" ? 1 : 0)) * rowHeight,
    left: offsetPx + lines[index].level * indentPx,
  };
}

export function createSyntheseTaskTable(host, {
  onEdit,
  // Liste de la cellule Indice d'une tâche : (taskId) => { choices: [{ value, label }], … } ou null
  // (champ texte).
  getIndiceChoices,
  onRenameFloor,
  onRenameGroup,
  onAddTask,
  onAddMeeting,
  onAddFloor,
  onAddStorey,
  onAddCycle,
  onMoveCycle,
  onSetCycleMode,
  onDeleteTask,
  onEditLink,
  onDeleteFloor,
  onDeleteGroup,
  onToggleStorey,
  onRenameStorey,
  onAddZoneToFloor,
  onDeleteStorey,
  onSetFormworkCheck,
  onMoveTask,
  onToggleZone,
  onToggleFloor,
  onToggleGroup,
  onLockedAttempt,
} = {}, {
  createGantt,
  hiddenFields = [],
  rightPane = true,
  templateMode = false,
  storageKeys = null,
} = {}) {
  // Colonnes affichées par cette instance (la fenêtre « Paramètre » masque Début et Fin).
  const hidden = new Set(hiddenFields);
  const columns = COLUMNS.filter((column) => !hidden.has(column.field));
  const editableFields = EDITABLE_FIELDS.filter((field) => !hidden.has(field));
  const leftWidthKey = storageKeys?.leftWidth || LEFT_WIDTH_STORAGE_KEY;
  const columnWidthsKey = storageKeys?.columnWidths || COLUMN_WIDTHS_STORAGE_KEY;
  // Largeurs des seules colonnes affichées : les champs masqués ne comptent ni dans le minimum du
  // tableau ni dans sa largeur totale.
  const visibleWidths = (widths) => Object.fromEntries(Object.entries(widths).filter(([field]) => !hidden.has(field)));
  const root = createElement("div", rightPane ? "stt" : "stt stt--no-right");
  const scroller = createElement("div", "stt-scroll");
  scroller.setAttribute("role", "treegrid");
  scroller.setAttribute("aria-label", "Tâches du projet");

  const head = createElement("div", "stt-line stt-line--head");
  head.setAttribute("role", "row");
  const headLeft = createElement("div", "stt-left");
  columns.forEach(({ field, label, title }) => {
    const cell = createElement("div", `stt-cell stt-cell--${field}`, label);
    cell.setAttribute("role", "columnheader");
    if (title) {
      cell.title = title;
      cell.setAttribute("aria-label", title);
    }
    // Poignée de largeur sur le bord droit de l'en-tête, comme dans MS Project.
    const handle = createElement("span", "stt-col-resize");
    handle.dataset.field = field;
    handle.setAttribute("aria-hidden", "true");
    handle.title = `Glisser pour changer la largeur de « ${label || title} » ; double-clic : largeur par défaut`;
    cell.appendChild(handle);
    headLeft.appendChild(cell);
  });
  // Bande réservée à l'échelle des dates du Gantt.
  const headRight = createElement("div", "stt-right stt-right--head");
  if (rightPane) head.append(headLeft, headRight);
  else head.append(headLeft);

  const body = createElement("div", "stt-body");
  body.setAttribute("role", "rowgroup");
  const empty = createElement("p", "stt-empty");
  empty.hidden = true;
  scroller.append(head, body, empty);

  // Couche du Gantt : enfant du conteneur défilant mais hors du corps, que chaque rendu
  // reconstruit ; alignée sur les lignes par la hauteur fixe.
  const ganttLayer = createElement("div", "stt-gantt-layer");
  scroller.appendChild(ganttLayer);
  // Trait d'insertion du glisser, à la limite de deux lignes.
  const dropLine = createElement("div", "stt-drop-line");
  dropLine.setAttribute("aria-hidden", "true");
  dropLine.hidden = true;
  scroller.appendChild(dropLine);
  const gantt = rightPane && typeof createGantt === "function"
    ? createGantt({ headHost: headRight, layerHost: ganttLayer, interactionHost: scroller, rowHeight: ROW_HEIGHT_PX })
    : null;

  const splitter = createElement("div", "stt-splitter");
  splitter.setAttribute("role", "separator");
  splitter.setAttribute("aria-orientation", "vertical");
  splitter.setAttribute("aria-label", "Largeur du tableau des tâches");
  splitter.tabIndex = 0;

  const status = createElement("p", "stt-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.hidden = true;

  const menu = createElement("div", "stt-menu");
  menu.setAttribute("role", "menu");
  menu.hidden = true;

  if (rightPane) root.append(scroller, splitter, status, menu);
  else root.append(scroller, status, menu);
  host.replaceChildren(root);

  let lines = [];
  let editable = false;
  let canAddFloor = true;
  let canAddCycle = true;
  // Colonne Lien présente (colonnes du modèle d'étage) : passer un cycle en escalier ou en parallèle.
  let canSetCycleMode = true;
  // Colonne Ordre présente en plus des colonnes du modèle d'étage : glisser un cycle.
  let canMoveCycles = false;
  // Colonne Ordre présente : glisser une tâche entre deux autres.
  let canOrder = false;
  let canEditLink = false;
  // Filtre de zone actif : l'étage ne peut ni gagner une zone ni être supprimé.
  let zoneFiltered = false;
  // Date du jour, donnée par le contrôleur : sert au ton de la cellule Indice (diffusion en retard).
  let today = null;
  let dropTargetKey = null;
  // Place visée par le glisser ({ taskId, side } ou { groupRowId, side }), montrée par le trait d'insertion.
  let dropSlot = null;
  let dragSourceKey = null;
  let taskDrag = null;
  let editor = null;
  let queuedAction = null;
  let ignoreNextClick = false;
  let statusTimer = 0;
  // Place disponible (largeur de la vue) au dernier dessin.
  let drawnAvailableWidth = null;
  // Lignes dessinées, par clé (l'élément et la ligne qu'il montre), et leur ordre.
  let drawnRows = new Map();
  let drawnKeys = [];
  // Ce qui change l'allure de toutes les lignes : tableau modifiable, cycles déplaçables.
  let drawnRowLook = "";
  // Lignes dont une cellule a été remplacée par un champ de saisie : refaites au dessin suivant.
  const editedKeys = new Set();
  // Le Gantt a reçu ses lignes au moins une fois.
  let ganttFed = false;
  let leftWidth = readStoredWidth(leftWidthKey);
  let columnWidths = readStoredColumnWidths(columnWidthsKey);
  // Largeur par défaut sans les colonnes masquées (une largeur mémorisée est reprise telle quelle).
  if (leftWidth === DEFAULT_LEFT_WIDTH && hidden.size) {
    leftWidth -= sumWidths(Object.fromEntries(Object.entries(columnWidths).filter(([field]) => hidden.has(field))));
  }
  // Pistes de la grille : seulement les colonnes affichées. Sans colonne masquée, la variable n'est pas
  // posée et le CSS garde ses huit pistes.
  if (hidden.size) {
    const tracks = columns.map(({ field }) => (field === "name" ? "minmax(0, 1fr)" : `var(--stt-col-${field})`));
    root.style.setProperty("--stt-left-columns", tracks.join(" "));
  }
  // Glisser une bordure : le calcul ne voit que les colonnes affichées, les largeurs masquées sont reprises telles quelles.
  function dragVisibleColumn(state, field, delta) {
    const next = dragColumn({ widths: visibleWidths(state.widths), leftWidth: state.leftWidth }, field, delta);
    return { widths: { ...state.widths, ...next.widths }, leftWidth: next.leftWidth };
  }

  /* ---------- Largeur du panneau gauche et des colonnes ---------- */

  function clampWidth(width) {
    const min = minLeftWidth(visibleWidths(columnWidths));
    const available = root.clientWidth;
    const max = available && rightPane ? Math.max(min, available - MIN_RIGHT_WIDTH) : Infinity;
    return Math.min(max, Math.max(min, width));
  }

  function applyColumnWidths() {
    Object.entries(columnWidths).forEach(([field, width]) => {
      root.style.setProperty(`--stt-col-${field}`, `${width}px`);
    });
  }

  // Nouvelle largeur d'une colonne (et du tableau, qui la suit). La largeur du tableau d'abord : elle
  // lit la place disponible, ce qui, après des largeurs déjà posées, forcerait le navigateur à refaire
  // la mise en page sur-le-champ, à chaque mouvement de souris.
  function resizeColumn(next, { persist = false } = {}) {
    columnWidths = next.widths;
    applyWidth(next.leftWidth, { persist });
    applyColumnWidths();
    if (persist) storeColumnWidths(columnWidths, columnWidthsKey);
  }

  function applyWidth(width, { persist = false } = {}) {
    leftWidth = clampWidth(width);
    root.style.setProperty("--stt-left-width", `${Math.round(leftWidth)}px`);
    splitter.setAttribute("aria-valuenow", String(Math.round(leftWidth)));
    if (persist) storeWidth(leftWidth, leftWidthKey);
    gantt?.resize();
  }

  /* ---------- Rendu ---------- */

  function buildNameCell(line) {
    const cell = createElement("div", "stt-cell stt-cell--name");
    cell.setAttribute("role", "gridcell");
    cell.dataset.field = "name";
    cell.title = line.name;
    // Poignée d'un cycle, avant le triangle de repli : glisser le cycle vers une autre place de son étage.
    if (line.kind === "group" && editable && canMoveCycles) {
      const grip = createElement("span", "stt-grip", GRIP_GLYPH);
      grip.setAttribute("aria-hidden", "true");
      grip.title = line.nature === "cycle" ? "Glisser pour déplacer le cycle" : "Glisser pour déplacer le sous-cycle";
      cell.appendChild(grip);
    }
    if (SUMMARY_KINDS.has(line.kind)) {
      const toggle = createElement("button", "stt-toggle", line.collapsed ? "▸" : "▾");
      toggle.type = "button";
      toggle.dataset.action = "toggle";
      // Replier / déplier n'écrit rien : bouton de navigation, que le contexte partagé laisse
      // actif en lecture seule (le nom de zone pourrait ressembler à une action d'écriture).
      toggle.dataset.serviceContextNavigation = "";
      toggle.setAttribute("aria-label", `${line.collapsed ? "Déplier" : "Replier"} ${line.name}`);
      cell.appendChild(toggle);
    }
    // Poignée pour glisser la tâche vers un autre étage ou une autre zone ; aucune sur la fin d'étage
    // fixe (SIGNATURE, DEMARRAGE GO), qui ne se déplace pas.
    if (line.kind === "task" && editable && !line.floorEnd) {
      const grip = createElement("span", "stt-grip", GRIP_GLYPH);
      grip.setAttribute("aria-hidden", "true");
      grip.title = "Glisser pour déplacer la tâche";
      cell.appendChild(grip);
    }
    cell.appendChild(createElement("span", "stt-text", line.name));
    // Repères après le nom d'une tâche : son mode (lu dans son lien), puis la tâche contrôlée par
    // rapport au coffrage.
    [buildTaskModeBadge(line), buildControlBadge(line)].forEach((mark) => {
      if (mark) cell.appendChild(mark);
    });
    // Pas d'emblème dans la fenêtre Paramètre : « Étage type » n'est lié à aucune Structure.
    if (line.kind === "floor" && line.structureLinkNote && !templateMode) cell.appendChild(buildLinkBadge(line));
    return cell;
  }

  function buildLine(line) {
    // En affichage par étage, `look` donne l'aspect (étage, zone, groupe, tâche) et `kind` le comportement.
    const element = createElement("div", `stt-line stt-line--${line.look || line.kind}`);
    // Retrait sans plafond : le CSS le calcule depuis le niveau de la ligne.
    element.style.setProperty("--stt-level", String(line.level));
    element.setAttribute("role", "row");
    element.setAttribute("aria-level", String(line.level + 1));
    element.dataset.kind = line.kind;
    if (line.layout) element.dataset.layout = line.layout;
    if (line.look) element.dataset.look = line.look;
    element.dataset.lineKey = line.key;
    element.dataset.zoneKey = line.zoneKey;
    element.dataset.floorKey = line.floorKey || "";
    element.dataset.groupRowId = line.groupRowId ? String(line.groupRowId) : "";
    if (SUMMARY_KINDS.has(line.kind)) element.setAttribute("aria-expanded", String(!line.collapsed));
    if (line.kind === "task") element.dataset.taskId = String(line.taskId);
    if (line.kind === "task" && line.floorKey) element.classList.add("is-in-floor");
    else if (line.kind === "task" && line.layout === "floor") element.classList.add("is-in-block");
    // Couleur de la capture : cycle (gris), réunion (bleu), démarrage (rouge).
    if (line.nature) element.classList.add(`is-nature-${line.nature}`);
    if (line.isMilestone) element.classList.add("is-milestone");
    // Plan de réservations du cycle 3 dont la Fin dépasse le début du plan de coffrage de son étage.
    if (line.isOverEndLimit) element.classList.add("is-over-limit");
    if (line.key === dropTargetKey) element.classList.add("is-drop-target");
    if (line.key === dragSourceKey) element.classList.add("is-drag-source");

    const left = createElement("div", "stt-left");
    columns.forEach(({ field }) => {
      const cell = field === "name"
        ? buildNameCell(line)
        : createElement("div", `stt-cell stt-cell--${field}`, cellText(line, field));
      // Le numéro de ligne et le Lien ne sont pas des cellules de saisie : pas de data-field (un clic
      // n'y ouvre rien, ni n'avertit d'un verrouillage) ; le lien se choisit par le clic droit.
      if (field !== "name" && !READ_ONLY_FIELDS.has(field)) {
        cell.setAttribute("role", "gridcell");
        cell.dataset.field = field;
      }
      if (field === "line") cell.setAttribute("role", "rowheader");
      if (field === "link") cell.setAttribute("role", "gridcell");
      if (field === "end" && line.endLimitNote) cell.title = line.endLimitNote;
      // Tâche reliée à un document diffusé : coche en CSS, la saisie reste l'indice seul.
      if (field === "indice" && line.kind === "task") {
        if (line.done) cell.classList.add("is-done");
        // Couleur et info-bulle selon la diffusion par rapport à la fin prévue.
        const status = indiceStatus(line, today);
        if (status.tone) cell.classList.add(`is-tone-${status.tone}`);
        if (status.title) cell.title = status.title;
      }
      if (isEditableCell(line, field, { editable, templateMode })) {
        cell.classList.add("is-editable");
        cell.tabIndex = 0;
      }
      left.appendChild(cell);
    });
    // Emplacement de la ligne dans le Gantt : même hauteur, même ordre.
    if (rightPane) element.append(left, createElement("div", "stt-right"));
    else element.append(left);
    return element;
  }

  function draw({ lines: nextLines, options }) {
    // Mode modèle : les lignes de zone ne sont pas dessinées. La liste filtrée est celle du tableau,
    // pour que le glisser, le trait d'insertion et les recherches de ligne voient les lignes rendues.
    const received = Array.isArray(nextLines) ? nextLines : [];
    lines = templateMode ? received.filter((line) => line.kind !== "zone") : received;
    editable = Boolean(options?.editable);
    canAddFloor = options?.canAddFloor !== false;
    canAddCycle = options?.canAddCycle !== false;
    canSetCycleMode = options?.canSetCycleMode !== false;
    canMoveCycles = options?.canMoveCycles === true;
    canOrder = Boolean(options?.canOrder);
    canEditLink = options?.canEditLink === true;
    zoneFiltered = options?.zoneFiltered === true;
    today = options?.today instanceof Date ? options.today : null;
    // Tableau devenu non modifiable : un glisser en cours est abandonné, sans dépôt.
    if (!editable) taskDrag?.cancel();
    drawnAvailableWidth = root.clientWidth;
    // La largeur n'est reposée (et le Gantt prévenu) que si la place disponible la change.
    if (clampWidth(leftWidth) !== leftWidth) applyWidth(leftWidth);
    root.classList.toggle("is-readonly", !editable);
    const message = options?.emptyMessage || "";
    empty.textContent = message;
    empty.hidden = !message;
    body.hidden = Boolean(message);
    const listChanged = drawRows(message ? [] : lines);
    // Le Gantt ne redessine ses barres que si la liste des lignes a changé : ni pour une saisie
    // refermée sans changement, ni pour un tableau devenu (non) modifiable.
    if (listChanged || !ganttFed) {
      ganttFed = true;
      gantt?.render(message ? [] : lines);
    }
    placeDropLine();
  }

  // Met le corps du tableau à jour ligne par ligne : une ligne redemandée à l'identique garde son
  // élément (et le focus qu'il porte), seules les lignes changées, ajoutées ou saisies sont refaites ;
  // les éléments gardés ne bougent que si leur place change. Renvoie vrai si la liste des lignes a
  // changé (contenu, présence ou ordre).
  function drawRows(shown) {
    // Le jour courant en fait partie : passé minuit, les tons de l'Indice sont refaits.
    const look = `${editable}|${canMoveCycles}|${today ? formatDate(today) : ""}`;
    const sameLook = look === drawnRowLook;
    const nextRows = new Map();
    let keptCount = 0;
    let listChanged = shown.length !== drawnKeys.length;
    const elements = shown.map((line, index) => {
      // Une clé ne garde qu'un élément : une ligne de même clé plus bas en reçoit un neuf.
      const known = nextRows.has(line.key) ? null : drawnRows.get(line.key);
      const sameLine = Boolean(known) && sameValue(known.line, line);
      if (!sameLine || drawnKeys[index] !== line.key) listChanged = true;
      const keep = sameLine && sameLook && !editedKeys.has(line.key);
      if (keep) keptCount += 1;
      const element = keep ? known.element : buildLine(line);
      nextRows.set(line.key, { element, line });
      return element;
    });
    if (!keptCount) {
      body.replaceChildren(...elements);
    } else {
      // Les lignes disparues ou refaites sortent d'abord : les lignes gardées restent alors en place.
      const kept = new Set(elements);
      [...body.children].forEach((child) => {
        if (!kept.has(child)) child.remove();
      });
      let cursor = body.firstElementChild;
      elements.forEach((element) => {
        if (element === cursor) cursor = cursor.nextElementSibling;
        else body.insertBefore(element, cursor);
      });
    }
    drawnRows = nextRows;
    drawnKeys = shown.map((line) => line.key);
    drawnRowLook = look;
    editedKeys.clear();
    return listChanged;
  }

  // Même contenu redemandé : rien n'est refait, sauf si la place disponible a changé depuis le dernier
  // dessin (vue masquée pendant que la fenêtre changeait de taille) — le dessin recale la largeur du tableau.
  const renderer = createDeferredRenderer(draw, {
    isSame: (drawn, next) => root.clientWidth === drawnAvailableWidth && sameValue(drawn, next),
  });

  /* ---------- Édition dans les cellules ---------- */

  function findCell(taskId, field) {
    return body.querySelector(`.stt-line--task[data-task-id="${taskId}"] .stt-cell--${field}`);
  }

  function findFloorCell(zoneKey, floorKey) {
    return body.querySelector(
      `.stt-line[data-kind="floor"][data-zone-key="${zoneKey}"][data-floor-key="${floorKey}"] .stt-cell--name`
    );
  }

  function findStoreyCell(floorKey) {
    return body.querySelector(`.stt-line[data-kind="storey"][data-floor-key="${floorKey}"] .stt-cell--name`);
  }

  function findGroupCell(groupRowId) {
    return body.querySelector(`.stt-line--group[data-group-row-id="${groupRowId}"] .stt-cell--name`);
  }

  function startEditing(taskId, field) {
    if (!editable || !editableFields.includes(field)) return;
    if (editor) {
      queuedAction = { type: "edit", taskId, field };
      return;
    }
    const line = lines.find((candidate) => candidate.kind === "task" && candidate.taskId === taskId);
    const cell = findCell(taskId, field);
    if (!line || !cell) return;
    openEditor({ target: { kind: "task", taskId }, field, cell, input: createInput(field, line) });
  }

  // Nom d'un étage : même saisie que le nom d'une tâche ; la validation le renomme.
  function startEditingFloor(zoneKey, floorKey) {
    if (!editable || templateMode) return;
    if (editor) {
      queuedAction = { type: "editFloor", zoneKey, floorKey };
      return;
    }
    const line = lines.find((candidate) => (
      candidate.kind === "floor" && candidate.zoneKey === zoneKey && candidate.floorKey === floorKey
    ));
    const cell = findFloorCell(zoneKey, floorKey);
    if (!line || !cell) return;
    openEditor({ target: { kind: "floor", zoneKey, floorKey }, field: "name", cell, input: createInput("name", line) });
  }

  // Nom d'une ligne étage (affichage par étage) : la validation renomme l'étage dans toutes ses zones.
  function startEditingStorey(floorKey) {
    if (!editable || !floorKey) return;
    if (editor) {
      queuedAction = { type: "editStorey", floorKey };
      return;
    }
    const line = lines.find((candidate) => candidate.kind === "storey" && candidate.floorKey === floorKey);
    const cell = findStoreyCell(floorKey);
    if (!line || !cell) return;
    openEditor({ target: { kind: "storey", floorKey }, field: "name", cell, input: createInput("name", line) });
  }

  // Nom d'un cycle ou d'un sous-groupe : même saisie que le nom d'une tâche.
  function startEditingGroup(groupRowId) {
    if (!editable) return;
    if (editor) {
      queuedAction = { type: "editGroup", groupRowId };
      return;
    }
    const line = lines.find((candidate) => candidate.kind === "group" && candidate.groupRowId === groupRowId);
    const cell = findGroupCell(groupRowId);
    if (!line || !cell) return;
    openEditor({ target: { kind: "group", groupRowId }, field: "name", cell, input: createInput("name", line) });
  }

  // Indice d'une tâche : une liste des choix du contrôleur (indices du plan et suite normale), puis
  // « Autre… ». `list: false`, ou sans choix : le champ texte.
  function createInput(field, line, { list = true } = {}) {
    if (list && field === "indice" && line.kind === "task") {
      const offer = getIndiceChoices?.(line.taskId);
      if (offer?.choices?.length) return createIndiceList(line, offer.choices);
    }
    const input = document.createElement("input");
    input.className = "stt-input";
    if (field === "name") {
      input.type = "text";
      input.maxLength = 200;
      input.value = line.name;
    } else if (CODE_FIELDS.has(field)) {
      input.type = "text";
      input.maxLength = 50;
      input.autocomplete = "off";
      input.value = line[field] || "";
    } else if (field === "duration") {
      // Texte et non « number » : la molette sur un champ numérique actif changerait la
      // valeur au lieu de faire défiler le tableau.
      input.type = "text";
      input.inputMode = "numeric";
      input.autocomplete = "off";
      input.value = line.durationDays == null ? "" : String(line.durationDays);
    } else {
      input.type = "date";
      input.value = toInputDate(line[field]);
    }
    const labels = { floor: "Nom de l'étage", storey: "Nom de l'étage", group: "Nom du cycle" };
    input.setAttribute("aria-label", labels[line.kind] || COLUMNS.find((column) => column.field === field).label);
    return input;
  }

  // Liste native, ouverte sur l'indice actuel (toujours parmi les choix).
  function createIndiceList(line, choices) {
    const select = document.createElement("select");
    select.className = "stt-input";
    [...choices, { value: OTHER_INDICE_VALUE, label: "Autre…" }].forEach(({ value, label }) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      select.appendChild(option);
    });
    select.value = line.indice || "";
    select.setAttribute("aria-label", "Indice");
    return select;
  }

  // « Autre… » : la liste laisse place au champ texte de l'indice, sur l'indice actuel ; même validation.
  function switchToIndiceText() {
    const current = editor;
    if (!current || current.finalized || current.input.tagName !== "SELECT") return;
    const line = lines.find((candidate) => candidate.kind === "task" && candidate.taskId === current.target.taskId)
      || { kind: "task" };
    const input = createInput("indice", { ...line, indice: current.initialValue }, { list: false });
    current.input = input;
    current.cell.replaceChildren(input);
    bindEditorInput(input, current.field);
    input.focus();
    input.select();
  }

  // ↑ / ↓ ou ▲▼ dans la saisie de la Durée : ±1 jour ; la valeur reste sélectionnée pour
  // enchaîner ou retaper. Enregistrée à la validation, comme une durée tapée.
  function stepDuration(step) {
    if (editor?.field !== "duration" || editor.finalized) return;
    editor.input.value = stepDurationText(editor.input.value, step);
    editor.input.select();
  }

  // Boutons ▲▼ de la saisie de la Durée, comme dans MS Project. L'appui ne prend pas le
  // focus : sinon la saisie, en le perdant, serait enregistrée et fermée.
  function createDurationSpin() {
    const spin = createElement("div", "stt-spin");
    [
      [1, "▲", "Augmenter la durée d'un jour"],
      [-1, "▼", "Diminuer la durée d'un jour"],
    ].forEach(([step, glyph, label]) => {
      const button = createElement("button", "stt-spin__button", glyph);
      button.type = "button";
      button.tabIndex = -1;
      button.setAttribute("aria-label", label);
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => stepDuration(step));
      spin.appendChild(button);
    });
    return spin;
  }

  function openEditor({ target, field, cell, input }) {
    editor = { target, field, input, cell, initialValue: input.value, finalized: false };
    renderer.beginEditing();
    // Le champ prend la place du contenu de la cellule : sa ligne sera refaite à la fin de la saisie.
    const editedKey = cell.closest(".stt-line")?.dataset.lineKey;
    if (editedKey) editedKeys.add(editedKey);
    cell.replaceChildren(input);
    if (field === "duration") cell.appendChild(createDurationSpin());
    cell.classList.add("is-editing");
    bindEditorInput(input, field);

    cell.scrollIntoView?.({ block: "nearest" });
    input.focus();
    if (input.tagName !== "SELECT" && (field === "name" || field === "duration" || CODE_FIELDS.has(field))) {
      try {
        input.select();
      } catch (_error) {
        // Certains types de champ ne permettent pas la sélection.
      }
    }
  }

  // Clavier et perte du focus d'un champ de saisie (ou de la liste des indices) : Entrée valide, Échap
  // annule, Tab / Maj+Tab valident et passent au champ voisin. Liste : une valeur choisie à la souris (ou
  // dans la liste ouverte) valide aussitôt ; parcourue au clavier sur la liste fermée, elle attend Entrée,
  // Tab ou la sortie ; « Autre… » ouvre le champ texte.
  function bindEditorInput(input, field) {
    const isList = input.tagName === "SELECT";
    let browsing = false;
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (isList && input.value === OTHER_INDICE_VALUE) switchToIndiceText();
        else void finishEditing({ commit: true, refocus: true });
      } else if (event.key === "Escape") {
        event.preventDefault();
        void finishEditing({ commit: false, refocus: true });
      } else if (event.key === "Tab") {
        event.preventDefault();
        void finishEditing({ commit: true, move: event.shiftKey ? -1 : 1 });
      } else if (field === "duration" && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault();
        stepDuration(event.key === "ArrowUp" ? 1 : -1);
      } else if (isList) {
        browsing = browsesClosedList(event);
      }
    });
    if (isList) {
      input.addEventListener("pointerdown", () => {
        browsing = false;
      });
      input.addEventListener("change", () => {
        if (browsing || editor?.input !== input) return;
        if (input.value === OTHER_INDICE_VALUE) switchToIndiceText();
        else void finishEditing({ commit: true, refocus: true });
      });
    }
    input.addEventListener("blur", () => {
      // La liste remplacée par le champ texte (« Autre… ») ne ferme pas la saisie.
      if (editor && editor.input !== input) return;
      void finishEditing({ commit: true });
    });
  }

  async function finishEditing({ commit, move = 0, refocus = false }) {
    const current = editor;
    if (!current || current.finalized) return;
    current.finalized = true;
    // « Autre… » resté choisi dans la liste, sans ouvrir le champ texte : rien de saisi.
    const { input } = current;
    const value = input.tagName === "SELECT" && input.value === OTHER_INDICE_VALUE ? current.initialValue : input.value;
    const { target } = current;
    // Le contrôleur affiche la saisie et l'enregistre en arrière-plan : on enchaîne tout de
    // suite, sans bloquer le clavier.
    if (commit && value !== current.initialValue) {
      try {
        if (target.kind === "floor") await onRenameFloor?.(target.zoneKey, target.floorKey, value);
        else if (target.kind === "storey") await onRenameStorey?.(target.floorKey, value);
        else if (target.kind === "group") await onRenameGroup?.(target.groupRowId, value);
        else await onEdit?.(target.taskId, current.field, value);
      } catch (error) {
        console.error("Saisie de tâche non enregistrée :", error);
      }
    }
    editor = null;
    renderer.endEditing();

    const queued = queuedAction;
    queuedAction = null;
    const nextIndex = editableFields.indexOf(current.field) + move;
    if (target.kind === "task" && move && nextIndex >= 0 && nextIndex < editableFields.length) {
      startEditing(target.taskId, editableFields[nextIndex]);
    } else if (queued) {
      runAction(queued);
    } else if (refocus || (move && target.kind !== "task")) {
      // Un étage renommé change de clé : on le retrouve sous l'ancienne (refus, même clé) ou
      // sous la nouvelle.
      let cell;
      if (target.kind === "floor") {
        cell = findFloorCell(target.zoneKey, target.floorKey) || findFloorCell(target.zoneKey, floorKeyOf(value));
      } else if (target.kind === "storey") {
        cell = findStoreyCell(target.floorKey) || findStoreyCell(floorKeyOf(value));
      } else if (target.kind === "group") {
        cell = findGroupCell(target.groupRowId);
      } else {
        cell = findCell(target.taskId, current.field);
      }
      cell?.focus();
    }
  }

  /* ---------- Menu contextuel ---------- */

  function closeMenu() {
    if (menu.hidden) return;
    menu.hidden = true;
    menu.replaceChildren();
  }

  function runMenuItem(item) {
    if (item.action === "addTask") {
      return onAddTask?.(item.zoneKey, item.floorKey, item.groupRowId ?? null, item.afterTaskId ?? null);
    }
    if (item.action === "addMeeting") {
      return onAddMeeting?.(item.zoneKey, item.floorKey, item.groupRowId ?? null, item.afterTaskId ?? null);
    }
    if (item.action === "addFloor") return onAddFloor?.(item.zoneKey);
    if (item.action === "addStorey") return onAddStorey?.(item.zoneKey);
    if (item.action === "addCycle") return onAddCycle?.(item.zoneKey, item.floorKey, item.parentGroupRowId ?? null);
    if (item.action === "setCycleMode") return onSetCycleMode?.(item.groupRowId, item.mode);
    if (item.action === "deleteFloor") return onDeleteFloor?.(item.zoneKey, item.floorKey);
    if (item.action === "addZoneToFloor") return onAddZoneToFloor?.(item.floorKey, item.zoneKey);
    if (item.action === "deleteStorey") return onDeleteStorey?.(item.floorKey);
    if (item.action === "deleteGroup") return onDeleteGroup?.(item.groupRowId);
    if (item.action === "deleteTask") return onDeleteTask?.(item.taskId);
    if (item.action === "editLink") return onEditLink?.(item.taskId);
    if (item.action === "setFormworkCheck") return onSetFormworkCheck?.(item.taskId, item.checked);
    return undefined;
  }

  function openMenu(lineElement, clientX, clientY) {
    if (!editable) {
      onLockedAttempt?.();
      return;
    }
    const line = lines.find((candidate) => candidate.key === lineElement.dataset.lineKey);
    // Le filtre de zone ne concerne que la ligne étage et les zones du bloc « Sans étage ».
    const items = templateMode
      ? buildMenuItems(line, { canAddFloor, canAddCycle, canSetCycleMode, canEditLink, templateMode })
      : line?.kind === "storey" || (line?.kind === "zone" && line.layout === "floor")
        ? buildMenuItems(line, { canAddFloor, canAddCycle, canSetCycleMode, canEditLink, zoneFiltered })
        : buildMenuItems(line, { canAddFloor, canAddCycle, canSetCycleMode, canEditLink });
    if (!items.length) return;
    menu.replaceChildren(...items.map((item) => {
      const classes = ["stt-menu__item"];
      if (item.danger) classes.push("is-danger");
      if (item.disabled) classes.push("is-disabled");
      const button = createElement("button", classes.join(" "), item.label);
      button.type = "button";
      button.setAttribute("role", "menuitem");
      // Grisée mais cliquable : le contrôleur explique pourquoi l'action est impossible.
      if (item.disabled) button.setAttribute("aria-disabled", "true");
      button.addEventListener("click", () => {
        closeMenu();
        void runMenuItem(item);
      });
      return button;
    }));
    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(clientX, window.innerWidth - rect.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(clientY, window.innerHeight - rect.height - 4))}px`;
    menu.querySelector("button")?.focus();
  }

  menu.addEventListener("keydown", (event) => {
    const items = [...menu.querySelectorAll("button")];
    const index = items.indexOf(document.activeElement);
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(index + step + items.length) % items.length]?.focus();
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!menu.hidden && !menu.contains(event.target)) closeMenu();
  }, true);
  scroller.addEventListener("scroll", closeMenu, { passive: true });
  window.addEventListener("blur", closeMenu);

  /* ---------- Souris et clavier sur les lignes ---------- */

  // Action d'un appui, d'un clic ou d'une touche sur une ligne : replier / déplier une zone,
  // un étage ou un groupe, ou ouvrir la saisie d'une cellule de tâche ou d'un nom d'étage ou
  // de groupe.
  function actionAt(target, lineElement) {
    const { kind = "", zoneKey = "", floorKey = "", groupRowId = "" } = lineElement.dataset;
    if (target.closest('[data-action="toggle"]')) {
      if (kind === "group") return { type: "toggleGroup", groupRowId: Number(groupRowId) };
      if (kind === "storey") return { type: "toggleStorey", floorKey };
      return kind === "floor" ? { type: "toggleFloor", zoneKey, floorKey } : { type: "toggle", zoneKey };
    }
    const cell = target.closest(".stt-cell[data-field]");
    if (!cell || cell.classList.contains("is-editing")) return null;
    if (kind === "task") return { type: "edit", taskId: Number(lineElement.dataset.taskId), field: cell.dataset.field };
    // Une zone dans un étage (aspect « zone ») ne se renomme pas ici ; le bloc « Sans étage » non plus.
    if (kind === "floor" && !templateMode && lineElement.dataset.look !== "zone" && cell.dataset.field === "name") {
      return { type: "editFloor", zoneKey, floorKey };
    }
    if (kind === "storey" && floorKey && cell.dataset.field === "name") return { type: "editStorey", floorKey };
    if (kind === "group" && cell.dataset.field === "name") return { type: "editGroup", groupRowId: Number(groupRowId) };
    return null;
  }

  function runAction(action) {
    if (action.type === "edit") startEditing(action.taskId, action.field);
    else if (action.type === "editFloor") startEditingFloor(action.zoneKey, action.floorKey);
    else if (action.type === "editStorey") startEditingStorey(action.floorKey);
    else if (action.type === "editGroup") startEditingGroup(action.groupRowId);
    else if (action.type === "toggle") onToggleZone?.(action.zoneKey);
    else if (action.type === "toggleFloor") onToggleFloor?.(action.zoneKey, action.floorKey);
    else if (action.type === "toggleStorey") onToggleStorey?.(action.floorKey);
    else if (action.type === "toggleGroup") onToggleGroup?.(action.groupRowId);
  }

  // Un appui ailleurs pendant une saisie la ferme (perte du focus) et redessine le
  // tableau avant l'arrivée du click, que le navigateur perd alors. L'action est donc
  // mémorisée dès l'appui et rejouée à la fermeture de la saisie ; le click qui suit,
  // s'il arrive, est ignoré pour ne pas la jouer deux fois. La poignée de glisser n'est
  // pas une action de ligne.
  body.addEventListener("pointerdown", (event) => {
    ignoreNextClick = false;
    if (!editor || event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    const lineElement = target?.closest(".stt-line");
    if (!lineElement || target.closest(".stt-grip")) return;
    const action = actionAt(target, lineElement);
    if (!action) return;
    queuedAction = action;
    ignoreNextClick = true;
  });

  body.addEventListener("click", (event) => {
    if (ignoreNextClick) {
      ignoreNextClick = false;
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const lineElement = target?.closest(".stt-line");
    if (!lineElement || target.closest(".stt-grip")) return;
    const action = actionAt(target, lineElement);
    if (!action) return;
    if (EDIT_ACTIONS.has(action.type) && !editable) {
      onLockedAttempt?.();
      return;
    }
    runAction(action);
  });

  body.addEventListener("contextmenu", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const lineElement = target?.closest(".stt-line");
    if (!lineElement) return;
    event.preventDefault();
    openMenu(lineElement, event.clientX, event.clientY);
  });

  body.addEventListener("keydown", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const cell = target?.closest(".stt-cell[data-field]");
    const lineElement = target?.closest(".stt-line");
    if (!cell || !lineElement || cell.classList.contains("is-editing")) return;
    if (event.key === "Enter" || event.key === "F2") {
      const action = actionAt(target, lineElement);
      if (!EDIT_ACTIONS.has(action?.type)) return;
      event.preventDefault();
      if (!editable) {
        onLockedAttempt?.();
        return;
      }
      runAction(action);
    } else if (
      (event.key === "ArrowUp" || event.key === "ArrowDown")
      && cell.dataset.field === "duration"
      && lineElement.dataset.kind === "task"
    ) {
      // Durée sélectionnée sans saisie : ↑ / ↓ ouvre la saisie avec la valeur déjà changée.
      event.preventDefault();
      if (!editable) {
        onLockedAttempt?.();
        return;
      }
      const taskId = Number(lineElement.dataset.taskId);
      startEditing(taskId, "duration");
      stepDuration(event.key === "ArrowUp" ? 1 : -1);
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const rect = cell.getBoundingClientRect();
      openMenu(lineElement, rect.left + 8, rect.bottom);
    }
  });

  /* ---------- Glisser-déposer des tâches ---------- */

  // Surligne l'en-tête du conteneur visé (zone ou étage) ; réappliqué à chaque redessin.
  function highlightDropTarget(key) {
    if (key === dropTargetKey) return;
    if (dropTargetKey) body.querySelector(`[data-line-key="${dropTargetKey}"]`)?.classList.remove("is-drop-target");
    dropTargetKey = key;
    if (key) body.querySelector(`[data-line-key="${key}"]`)?.classList.add("is-drop-target");
  }

  // Estompe la ligne de la tâche glissée ; réappliqué à chaque redessin.
  function markDragSource(key) {
    if (key === dragSourceKey) return;
    if (dragSourceKey) body.querySelector(`[data-line-key="${dragSourceKey}"]`)?.classList.remove("is-drag-source");
    dragSourceKey = key;
    if (key) body.querySelector(`[data-line-key="${key}"]`)?.classList.add("is-drag-source");
  }

  // Trait d'insertion à la limite haute (avant) ou basse (après) de la tâche ou du cycle visé, au
  // retrait de son niveau ; caché sans place visée ou si la ligne n'est plus affichée. Replacé à
  // chaque redessin.
  function placeDropLine() {
    // Décalé de la colonne N° de ligne, à gauche du nom.
    const place = placeOfDropSlot(lines, dropSlot, { headHeight: HEAD_HEIGHT_PX, rowHeight: ROW_HEIGHT_PX, offsetPx: columnWidths.line });
    if (!place) {
      dropLine.hidden = true;
      return;
    }
    dropLine.style.top = `${place.top}px`;
    dropLine.style.left = `${place.left}px`;
    dropLine.hidden = false;
  }

  function markDropSlot(slot) {
    dropSlot = slot;
    placeDropLine();
  }

  // Copie de la ligne glissée, tenue sous le pointeur : même rendu que dans le tableau, sans
  // la partie Gantt ni l'estompage.
  function renderDragPreview(line) {
    const element = buildLine(line);
    element.classList.remove("is-drag-source");
    element.querySelector(".stt-right")?.remove();
    return element;
  }

  taskDrag = createTaskDrag({
    root,
    scroller,
    body,
    rowHeight: ROW_HEIGHT_PX,
    headHeight: HEAD_HEIGHT_PX,
    getLines: () => lines,
    isEnabled: () => editable,
    highlight: highlightDropTarget,
    renderPreview: renderDragPreview,
    markSource: markDragSource,
    canOrder: () => canOrder && editable,
    markSlot: markDropSlot,
    canMoveCycles: () => canMoveCycles && editable,
    onDrop: (taskId, target) => onMoveTask?.(taskId, target),
    onDropCycle: (groupRowId, target) => onMoveCycle?.(groupRowId, target),
  });

  /* ---------- Largeur des colonnes (poignées de l'en-tête) ---------- */

  head.addEventListener("pointerdown", (event) => {
    const handle = event.target instanceof Element ? event.target.closest(".stt-col-resize") : null;
    if (!handle || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const { field } = handle.dataset;
    const startX = event.clientX;
    const start = { widths: { ...columnWidths }, leftWidth };
    try {
      handle.setPointerCapture(event.pointerId);
    } catch (_error) {
      // Pointeur déjà relâché.
    }
    root.classList.add("is-resizing");
    // Le Gantt garde son dessin pendant le glisser et le refait une fois, au relâchement.
    gantt?.hold?.();
    let ended = false;
    const onMove = (moveEvent) => {
      // Bouton relâché sans pointerup reçu (capture refusée) : le glisser est fini.
      if (!(moveEvent.buttons & 1)) {
        onEnd();
        return;
      }
      resizeColumn(dragVisibleColumn(start, field, moveEvent.clientX - startX));
    };
    const onEnd = () => {
      if (ended) return;
      ended = true;
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onEnd);
      handle.removeEventListener("pointercancel", onEnd);
      handle.removeEventListener("lostpointercapture", onEnd);
      root.classList.remove("is-resizing");
      resizeColumn({ widths: columnWidths, leftWidth }, { persist: true });
      gantt?.release?.();
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onEnd);
    handle.addEventListener("pointercancel", onEnd);
    handle.addEventListener("lostpointercapture", onEnd);
  });

  // Double-clic sur une poignée : la colonne reprend sa largeur par défaut.
  head.addEventListener("dblclick", (event) => {
    const handle = event.target instanceof Element ? event.target.closest(".stt-col-resize") : null;
    if (!handle) return;
    const { field } = handle.dataset;
    const current = field === "name" ? leftWidth - sumWidths(visibleWidths(columnWidths)) : columnWidths[field];
    const wanted = field === "name" ? DEFAULT_NAME_WIDTH : DEFAULT_COLUMN_WIDTHS[field];
    resizeColumn(dragVisibleColumn({ widths: columnWidths, leftWidth }, field, wanted - current), { persist: true });
  });

  /* ---------- Séparateur ---------- */

  splitter.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = leftWidth;
    try {
      splitter.setPointerCapture(event.pointerId);
    } catch (_error) {
      // Pointeur déjà relâché.
    }
    root.classList.add("is-resizing");
    // Le Gantt garde son dessin pendant le glisser et le refait une fois, au relâchement.
    gantt?.hold?.();
    let ended = false;
    const onMove = (moveEvent) => {
      // Bouton relâché sans pointerup reçu (capture refusée) : le glisser est fini.
      if (!(moveEvent.buttons & 1)) {
        onEnd();
        return;
      }
      applyWidth(startWidth + moveEvent.clientX - startX);
    };
    const onEnd = () => {
      if (ended) return;
      ended = true;
      splitter.removeEventListener("pointermove", onMove);
      splitter.removeEventListener("pointerup", onEnd);
      splitter.removeEventListener("pointercancel", onEnd);
      splitter.removeEventListener("lostpointercapture", onEnd);
      root.classList.remove("is-resizing");
      applyWidth(leftWidth, { persist: true });
      gantt?.release?.();
    };
    splitter.addEventListener("pointermove", onMove);
    splitter.addEventListener("pointerup", onEnd);
    splitter.addEventListener("pointercancel", onEnd);
    splitter.addEventListener("lostpointercapture", onEnd);
  });

  splitter.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const step = event.key === "ArrowRight" ? KEYBOARD_STEP_PX : -KEYBOARD_STEP_PX;
    applyWidth(leftWidth + step, { persist: true });
  });

  window.addEventListener("resize", () => {
    closeMenu();
    applyWidth(leftWidth);
  });

  /* ---------- Barre d'état ---------- */

  function setStatus(text, tone = "info") {
    window.clearTimeout(statusTimer);
    status.textContent = text || "";
    status.dataset.tone = tone;
    status.hidden = !text;
    if (text && tone === "info") {
      statusTimer = window.setTimeout(() => {
        status.hidden = true;
        status.textContent = "";
      }, INFO_STATUS_DELAY_MS);
    }
  }

  applyColumnWidths();
  applyWidth(leftWidth);

  return {
    render(nextLines, options = {}) {
      renderer.render({ lines: nextLines, options });
    },
    startEditing,
    startEditingFloor,
    setStatus,
    startEditingGroup,
    startEditingStorey,
  };
}
