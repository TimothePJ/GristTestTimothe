import { APP_CONFIG } from "../config.js";
import { toText } from "./gristService.js";
import { resolveRowStyle } from "./rowStyle.js";
import { describePlanningLinks, planningLinkKey } from "./planningLinks.js";

function toNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizeUtcDateToLocalCalendar(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  return new Date(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate()
  );
}

function toLocalNoon(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const noon = new Date(date);
  noon.setHours(12, 0, 0, 0);
  return noon;
}

function parseDate(value) {
  if (value == null || value === "") return null;

  if (value instanceof Date) {
    return normalizeUtcDateToLocalCalendar(value);
  }

  if (typeof value === "number") {
    const date = new Date(value > 1e9 && value < 1e11 ? value * 1000 : value);
    return normalizeUtcDateToLocalCalendar(date);
  }

  const text = String(value).trim();
  if (!text) return null;

  // ISO/Date-only: on conserve strictement le jour source (sans effet fuseau).
  const isoDateMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoDateMatch) {
    const year = Number(isoDateMatch[1]);
    const month = Number(isoDateMatch[2]);
    const day = Number(isoDateMatch[3]);
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day
    ) {
      return date;
    }
    return null;
  }

  const frMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+.*)?$/);
  if (frMatch) {
    const day = Number(frMatch[1]);
    const month = Number(frMatch[2]);
    const year = Number(frMatch[3]);
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day
    ) {
      return date;
    }
    return null;
  }

  const isoDate = new Date(text);
  return Number.isNaN(isoDate.getTime()) ? null : isoDate;
}

function isSameCalendarDay(a, b) {
  if (!(a instanceof Date) || !(b instanceof Date)) return false;
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function fmtCellDate(date) {
  return date ? date.toLocaleDateString("fr-FR") : "";
}

function fmtIsoDate(date) {
  if (!date) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function fmtDuration(value) {
  const number = toNumber(value);
  if (number == null) return "";
  return `${number} j`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildGroupContent(row) {
  const titleClass = row.isTitleRow || row.isBoldRow ? " row-is-title" : "";
  return `
    <div class="group-row-grid${titleClass}" style="display:grid;grid-template-columns:var(--col-id) var(--col-task) var(--col-start) var(--col-end) var(--col-duration) var(--col-team) var(--col-planning-link);align-items:center;width:var(--left-grid-width);min-height:var(--row-height);padding:0 var(--left-pad-x);box-sizing:content-box;">
      <div class="cell-id">${escapeHtml(row.id)}</div>
      <div class="cell-task">${escapeHtml(row.task)}</div>
      <div class="cell-start">${escapeHtml(row.start)}</div>
      <div class="cell-end">${escapeHtml(row.end)}</div>
      <div class="cell-duration">${escapeHtml(row.durationLabel)}</div>
      <div class="cell-team">${escapeHtml(row.teamLabel)}</div>
      <div class="cell-planning-link">${escapeHtml(row.planningLink?.text)}</div>
    </div>
  `;
}

function normalizeStyleToken(value) {
  const normalized = String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || "default";
}

function normalizeBarStyleLabel(value) {
  const text = toText(value);
  if (!text) return "";
  return text.replace(/\s*\|\s*\d+\s*$/, "").trim();
}

function isYesValue(value) {
  const normalized = toText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr");
  return normalized === "oui" || normalized === "yes" || normalized === "true" || normalized === "1";
}

function isBaseDefaultStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "base-style-par-defaut" || token === "base-style-par-defaut-00";
}

function isStructureMetalStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "go-structure-metal" || token.endsWith("-structure-metal");
}

function isTerrassementStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "st-terrassement" || token.endsWith("-terrassement");
}

function isDepollutionStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "st-depollution" || token.endsWith("-depollution");
}

function isVrdStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "st-vrd" || token.endsWith("-vrd");
}

function isCesStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "st-ces" || token.endsWith("-ces");
}

function isRsoStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "go-rso" || token.endsWith("-rso");
}

function isFondationsStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "go-fondations" || token.endsWith("-fondations");
}

function isStabiliteProvisoireStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "inst-stabilite-provisoire" || token.endsWith("-stabilite-provisoire");
}

function isMaterielStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "inst-materiel" || token.endsWith("-materiel");
}

function isInstallationChantierStyle(value) {
  const token = normalizeStyleToken(value);
  return (
    token === "inst-installation-de-chantier" ||
    token.endsWith("-installation-de-chantier")
  );
}

function isMainOeuvreTemporelleStyle(value) {
  const token = normalizeStyleToken(value);
  return (
    token === "mo-main-d-oeuvre-temporelle" ||
    token === "mo-main-d-uvre-temporelle" ||
    token.endsWith("-main-d-oeuvre-temporelle") ||
    token.endsWith("-main-d-uvre-temporelle")
  );
}

function isSecuriteStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "inst-securite" || token.endsWith("-securite");
}

function isEdtEtudesStyle(value) {
  const token = normalizeStyleToken(value);
  return (
    token === "edt-etudes" ||
    token === "etd-etudes" ||
    token.endsWith("-edt-etudes") ||
    token.endsWith("-etd-etudes")
  );
}

function isAutreCheminCritiqueStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "autre-chemin-critique" || token.endsWith("-chemin-critique");
}

function isAutresTemporisationStyle(value) {
  const token = normalizeStyleToken(value);
  return (
    token === "autres-temporisation" ||
    token === "autre-temporisation" ||
    token.endsWith("-autres-temporisation") ||
    token.endsWith("-autre-temporisation")
  );
}

function isEdtPreparationStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "edt-preparation" || token.endsWith("-edt-preparation");
}

function isDiversTravauxStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "divers-travaux-divers" || token.endsWith("-travaux-divers");
}

function isDiversTscStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "divers-tsc" || token.endsWith("-tsc");
}

function isDiversFinitionsStyle(value) {
  const token = normalizeStyleToken(value);
  return token === "divers-finitions" || token.endsWith("-finitions");
}

function resolveExplicitStyleClass(value) {
  const token = normalizeStyleToken(value);
  const classes = [];

  if (token === "st-demolition" || token.endsWith("-demolition")) {
    classes.push("bar-style-demolition");
  }

  if (isStructureMetalStyle(value)) {
    classes.push("bar-style-structure-metal");
  }

  if (isTerrassementStyle(value)) {
    classes.push("bar-style-terrassement");
  }

  if (isDepollutionStyle(value)) {
    classes.push("bar-style-depollution");
  }

  if (isVrdStyle(value)) {
    classes.push("bar-style-vrd");
  }

  if (isCesStyle(value)) {
    classes.push("bar-style-ces");
  }

  if (isRsoStyle(value)) {
    classes.push("bar-style-rso");
  }

  if (isFondationsStyle(value)) {
    classes.push("bar-style-fondations");
  }

  if (isStabiliteProvisoireStyle(value)) {
    classes.push("bar-style-stabilite-provisoire");
  }

  if (isMaterielStyle(value)) {
    classes.push("bar-style-materiel");
  }

  if (isInstallationChantierStyle(value)) {
    classes.push("bar-style-installation-chantier");
  }

  if (isMainOeuvreTemporelleStyle(value)) {
    classes.push("bar-style-main-oeuvre-temporelle");
  }

  if (isSecuriteStyle(value)) {
    classes.push("bar-style-securite");
  }

  if (isEdtEtudesStyle(value)) {
    classes.push("bar-style-edt-etudes");
  }

  if (isAutreCheminCritiqueStyle(value)) {
    classes.push("bar-style-chemin-critique");
  }

  if (isAutresTemporisationStyle(value)) {
    classes.push("bar-style-temporisation");
  }

  if (isEdtPreparationStyle(value)) {
    classes.push("bar-style-edt-preparation");
  }

  if (isDiversTravauxStyle(value)) {
    classes.push("bar-style-divers-travaux");
  }

  if (isDiversTscStyle(value)) {
    classes.push("bar-style-divers-tsc");
  }

  if (isDiversFinitionsStyle(value)) {
    classes.push("bar-style-divers-finitions");
  }

  return classes;
}

function resolveTaskInlineStyle(row) {
  if (isStructureMetalStyle(row?.barStyleLabel)) {
    return [
      "background-color:#5b21b6 !important",
      "background-image:none !important",
      "border-color:#4c1d95 !important",
      "color:#f5f3ff !important",
    ].join(";");
  }

  if (isAutreCheminCritiqueStyle(row?.barStyleLabel)) {
    return [
      "background-color:#dc2626 !important",
      "background-image:none !important",
      "border-color:#991b1b !important",
      "color:#fff1f2 !important",
    ].join(";");
  }

  if (isEdtEtudesStyle(row?.barStyleLabel)) {
    return [
      "background-color:#fff7ed !important",
      "background-image:repeating-linear-gradient(90deg, rgba(249, 115, 22, 0.42) 0px, rgba(249, 115, 22, 0.42) 2px, rgba(255, 247, 237, 1) 2px, rgba(255, 247, 237, 1) 8px) !important",
      "border-color:#fb923c !important",
      "color:#9a3412 !important",
    ].join(";");
  }

  if (isInstallationChantierStyle(row?.barStyleLabel)) {
    return [
      "background-color:#fef9c3 !important",
      "background-image:repeating-linear-gradient(45deg, rgba(202, 138, 4, 0.24) 0px, rgba(202, 138, 4, 0.24) 5px, rgba(254, 249, 195, 0.45) 5px, rgba(254, 249, 195, 0.45) 10px), repeating-linear-gradient(-45deg, rgba(202, 138, 4, 0.24) 0px, rgba(202, 138, 4, 0.24) 5px, rgba(254, 249, 195, 0.45) 5px, rgba(254, 249, 195, 0.45) 10px) !important",
      "border-color:#eab308 !important",
      "color:#854d0e !important",
    ].join(";");
  }

  if (isMainOeuvreTemporelleStyle(row?.barStyleLabel)) {
    return [
      "background-color:#fffde7 !important",
      "background-image:repeating-linear-gradient(45deg, rgba(234, 179, 8, 0.18) 0px, rgba(234, 179, 8, 0.18) 5px, rgba(255, 253, 231, 0.55) 5px, rgba(255, 253, 231, 0.55) 10px), repeating-linear-gradient(-45deg, rgba(234, 179, 8, 0.18) 0px, rgba(234, 179, 8, 0.18) 5px, rgba(255, 253, 231, 0.55) 5px, rgba(255, 253, 231, 0.55) 10px) !important",
      "border-color:#fde047 !important",
      "color:#854d0e !important",
    ].join(";");
  }

  if (isSecuriteStyle(row?.barStyleLabel)) {
    return [
      "background-color:#fee2e2 !important",
      "background-image:repeating-linear-gradient(45deg, rgba(220, 38, 38, 0.22) 0px, rgba(220, 38, 38, 0.22) 5px, rgba(254, 226, 226, 0.45) 5px, rgba(254, 226, 226, 0.45) 10px), repeating-linear-gradient(-45deg, rgba(220, 38, 38, 0.22) 0px, rgba(220, 38, 38, 0.22) 5px, rgba(254, 226, 226, 0.45) 5px, rgba(254, 226, 226, 0.45) 10px) !important",
      "border-color:#ef4444 !important",
      "color:#991b1b !important",
    ].join(";");
  }

  if (isAutresTemporisationStyle(row?.barStyleLabel)) {
    return [
      "background-color:transparent !important",
      "background-image:none !important",
      "border-top:0 !important",
      "border-bottom:0 !important",
      "border-left:1px solid #111827 !important",
      "border-right:1px solid #111827 !important",
      "box-shadow:none !important",
      "color:transparent !important",
    ].join(";");
  }

  return "";
}

function resolveTaskClass(row) {
  const classes = [`phase-task`, `bar-style-${normalizeStyleToken(row.barStyleLabel)}`];
  classes.push(...resolveExplicitStyleClass(row.barStyleLabel));

  if (row.isBaseDefaultStyle) {
    classes.push("base-default-style-task");
    classes.push(row.isBoldRow ? "base-default-bold-task" : "base-default-regular-task");
  }

  return classes.join(" ");
}

function resolveProjectFilterColumn(rawRows, config) {
  const explicitSourceName = config.columns.sourceName;
  if (
    explicitSourceName &&
    rawRows.some((row) => row && Object.prototype.hasOwnProperty.call(row, explicitSourceName))
  ) {
    return explicitSourceName;
  }

  const sourceNameCandidates = config.sourceNameCandidates || ["Nom"];
  const sourceCandidateMatch = sourceNameCandidates.find((column) =>
    rawRows.some((row) => row && Object.prototype.hasOwnProperty.call(row, column))
  );
  if (sourceCandidateMatch) {
    return sourceCandidateMatch;
  }

  const explicit = config.columns.projectLink;
  if (explicit && rawRows.some((row) => row && Object.prototype.hasOwnProperty.call(row, explicit))) {
    return explicit;
  }

  const candidates = config.projectLinkCandidates || [];
  return candidates.find((column) =>
    rawRows.some((row) => row && Object.prototype.hasOwnProperty.call(row, column))
  ) || null;
}

function compareRowsChronologically(a, b) {
  const aHasStart = a.startDate instanceof Date;
  const bHasStart = b.startDate instanceof Date;
  if (aHasStart && bHasStart && a.startDate.valueOf() !== b.startDate.valueOf()) {
    return a.startDate - b.startDate;
  }

  if (aHasStart !== bHasStart) {
    return aHasStart ? -1 : 1;
  }

  const aHasEnd = a.endDate instanceof Date;
  const bHasEnd = b.endDate instanceof Date;
  if (aHasEnd && bHasEnd && a.endDate.valueOf() !== b.endDate.valueOf()) {
    return a.endDate - b.endDate;
  }

  if (aHasEnd !== bHasEnd) {
    return aHasEnd ? -1 : 1;
  }

  return a.sourceIndex - b.sourceIndex;
}

function parsePlanningNumber(value) {
  const text = toText(value);
  if (!text) return null;
  const number = Number(text.replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

function compareRowsByXmlOrder(a, b) {
  const aOrder = parsePlanningNumber(a.indicatorLabel);
  const bOrder = parsePlanningNumber(b.indicatorLabel);
  const aHasOrder = aOrder != null;
  const bHasOrder = bOrder != null;

  if (aHasOrder && bHasOrder && aOrder !== bOrder) {
    return aOrder - bOrder;
  }

  if (aHasOrder !== bHasOrder) {
    return aHasOrder ? -1 : 1;
  }

  return a.sourceIndex - b.sourceIndex;
}

function compareRowsByPlanningNumber(a, b) {
  const aPlanningNumber = toText(a.uniqueNumberLabel);
  const bPlanningNumber = toText(b.uniqueNumberLabel);
  const aNumber = parsePlanningNumber(aPlanningNumber);
  const bNumber = parsePlanningNumber(bPlanningNumber);
  const aIsNumeric = aNumber != null;
  const bIsNumeric = bNumber != null;

  if (aIsNumeric && bIsNumeric && aNumber !== bNumber) {
    return aNumber - bNumber;
  }

  if (aIsNumeric !== bIsNumeric) {
    return aIsNumeric ? -1 : 1;
  }

  if (!aIsNumeric && !bIsNumeric) {
    const textCompare = aPlanningNumber.localeCompare(bPlanningNumber, "fr", {
      numeric: true,
      sensitivity: "base",
    });
    if (textCompare !== 0) return textCompare;
  }

  return a.sourceIndex - b.sourceIndex;
}

function compareRowsBySortMode(a, b, sortMode) {
  if (sortMode === "xml-order") {
    return compareRowsByXmlOrder(a, b);
  }

  if (sortMode === "planning-number") {
    return compareRowsByPlanningNumber(a, b);
  }
  return compareRowsChronologically(a, b);
}

function parseOutlineLevel(value) {
  const text = toText(value);
  if (!/^\d+$/.test(text)) return null;
  const level = Number(text);
  return level >= 1 ? level : null;
}

// Arborescence d'un planning rangé dans l'ordre du fichier XML : pour chaque ligne, sa
// profondeur, si elle contient d'autres lignes, et si une section repliée la masque.
// Renvoie `null` quand aucune ligne n'a de niveau (planning importé avant que le niveau soit
// enregistré) : l'affichage reste alors à plat, comme avant.
function buildOutline(rows, collapsedIds) {
  let hasLevel = false;
  let previousLevel = 1;
  // Une ligne sans niveau lisible reste dans la section de la ligne qui la précède.
  const levels = rows.map((row) => {
    const ownLevel = parseOutlineLevel(row.levelLabel);
    if (ownLevel != null) hasLevel = true;
    previousLevel = ownLevel ?? previousLevel;
    return previousLevel;
  });
  if (!hasLevel) return null;

  const collapsed = new Set(Array.from(collapsedIds || [], (id) => toText(id)));
  // Niveau de la section repliée en cours : tout ce qui est plus profond est masqué.
  let hiddenBelowLevel = null;

  return rows.map((row, index) => {
    const level = levels[index];
    if (hiddenBelowLevel != null && level > hiddenBelowLevel) {
      return { isHidden: true };
    }

    const isExpandable = index + 1 < rows.length && levels[index + 1] > level;
    const isCollapsed = isExpandable && collapsed.has(row.id);
    hiddenBelowLevel = isCollapsed ? level : null;
    return { isHidden: false, depth: level - 1, isExpandable, isCollapsed };
  });
}

// `collapsedIds` : numéros uniques des sections repliées. L'arborescence n'existe que dans
// l'ordre du fichier XML ; les autres tris affichent toutes les lignes à plat.
export function buildTimelineDataFromMsProjectRows(
  rawRows,
  selectedProject = "",
  sortMode = "xml-order",
  { collapsedIds = [], planningLinks = null } = {}
) {
  const config = APP_CONFIG.grist.msProjectTable;
  const columns = config.columns;
  const projectFilterColumn = resolveProjectFilterColumn(rawRows, config);

  let rows = rawRows.map((rawRow, index) => {
    const startDate = parseDate(rawRow[columns.start]);
    const durationValue = toNumber(rawRow[columns.duration]);
    const parsedEndDate = parseDate(rawRow[columns.end]);
    const endDate = parsedEndDate;
    const task = toText(rawRow[columns.taskName]) || `Tache ${index + 1}`;
    const uniqueNumber = toText(rawRow[columns.uniqueNumber]);
    const team = [toText(rawRow[columns.team]), toText(rawRow[columns.subTeam])]
      .filter(Boolean)
      .join(" / ");
    const barStyle = normalizeBarStyleLabel(rawRow[columns.barStyle]);
    const titleMarker = toText(rawRow[columns.title]);
    const level = toText(rawRow[columns.level]);
    const indicator = toText(rawRow[columns.indicator]);
    const effort = toNumber(rawRow[columns.effort]);
    const boldLabel = toText(rawRow[columns.bold]);
    const isTitleRow = titleMarker.toLocaleLowerCase("fr") === "titre";
    const isBoldRow = isYesValue(boldLabel);
    const baseDefaultStyle = isBaseDefaultStyle(barStyle);

    return {
      rowId: rawRow[columns.id] ?? index + 1,
      id: uniqueNumber || toText(rawRow[columns.id]) || String(index + 1),
      uniqueNumberLabel: uniqueNumber,
      task,
      startDate,
      endDate,
      startIso: fmtIsoDate(startDate),
      endIso: fmtIsoDate(endDate),
      start: fmtCellDate(startDate),
      end: fmtCellDate(endDate),
      durationValue,
      durationLabel: fmtDuration(rawRow[columns.duration]),
      teamLabel: team,
      subTeamLabel: toText(rawRow[columns.subTeam]),
      levelLabel: level,
      barStyleLabel: barStyle,
      boldLabel,
      titleMarkerLabel: titleMarker,
      isTitleRow,
      isBoldRow,
      isBaseDefaultStyle: baseDefaultStyle,
      // Couleur de fond de la ligne dans le tableau ; `null` : aspect habituel.
      rowStyle: resolveRowStyle({
        styleName: rawRow[columns.rowStyle],
        level: parseOutlineLevel(level),
        isSection: isBoldRow,
      }),
      indicatorLabel: indicator,
      effortValue: effort,
      // Éléments de Planning Projet reliés à la tâche (colonne « Planning »).
      planningLink: describePlanningLinks(planningLinks?.get(planningLinkKey(uniqueNumber))),
      projectLabel: projectFilterColumn ? toText(rawRow[projectFilterColumn]) : "",
      sourceIndex: index,
    };
  });

  if (!selectedProject) {
    rows = [];
  } else if (projectFilterColumn) {
    rows = rows.filter((row) => row.projectLabel === selectedProject);
  }

  rows.sort((a, b) => compareRowsBySortMode(a, b, sortMode));

  const outline = sortMode === "xml-order" ? buildOutline(rows, collapsedIds) : null;
  const groups = [];
  const items = [];

  rows.forEach((row, index) => {
    const outlineRow = outline ? outline[index] : null;
    if (outlineRow?.isHidden) return;

    // Identifiant stable basé sur la ligne Grist (indépendant du tri), pour
    // permettre une synchronisation différentielle du dataset vis-timeline.
    const groupId = `ms-${row.rowId}`;

    groups.push({
      id: groupId,
      rowId: row.rowId,
      content: buildGroupContent(row),
      idLabel: row.id,
      taskLabel: row.task,
      startLabel: row.start,
      endLabel: row.end,
      startIso: row.startIso,
      endIso: row.endIso,
      xmlNameLabel: row.projectLabel,
      durationLabel: row.durationLabel,
      teamLabel: row.teamLabel,
      styleLabel: row.barStyleLabel,
      isTitleRow: Boolean(row.isTitleRow),
      isBoldRow: Boolean(row.isBoldRow),
      isBaseDefaultStyle: Boolean(row.isBaseDefaultStyle),
      rowStyle: row.rowStyle,
      levelLabel: row.levelLabel,
      indicatorLabel: row.indicatorLabel,
      effortValue: row.effortValue,
      planningLink: row.planningLink,
      // Rang dans le planning complet : replier une section ne renumérote pas les lignes
      // qui restent, vis-timeline n'a donc pas à les redessiner.
      sortIndex: index,
      // `null` : planning sans arborescence, ligne affichée comme avant.
      outlineDepth: outlineRow ? outlineRow.depth : null,
      isExpandable: Boolean(outlineRow?.isExpandable),
      isCollapsed: Boolean(outlineRow?.isCollapsed),
    });

    if (!row.startDate || !row.endDate) return;
    const sharedTitle = `
      <b>${escapeHtml(row.task)}</b><br>
      Numero : ${escapeHtml(row.id)}<br>
      Debut : ${escapeHtml(fmtIsoDate(row.startDate))}<br>
      Fin : ${escapeHtml(fmtIsoDate(row.endDate))}<br>
      Duree : ${escapeHtml(row.durationLabel || "Non renseignee")}<br>
      Equipe : ${escapeHtml(row.teamLabel || "Non renseignee")}<br>
      Niveau : ${escapeHtml(row.levelLabel || "Non renseigne")}<br>
      Style : ${escapeHtml(row.barStyleLabel || "Non renseigne")}<br>
      Bold : ${escapeHtml(row.boldLabel || "Non")}<br>
      Effort : ${escapeHtml(row.effortValue == null ? "Non renseigne" : String(row.effortValue))}
    `;

    const singleDayTask = isSameCalendarDay(row.startDate, row.endDate);
    const rangeContent = row.isBaseDefaultStyle ? "" : row.barStyleLabel || "";
    const hasPositiveDuration = row.durationValue != null && row.durationValue > 0;
    const baseRegularWithoutDuration =
      row.isBaseDefaultStyle && !row.isBoldRow && !hasPositiveDuration;
    const inlineTaskStyle = resolveTaskInlineStyle(row);

    if (baseRegularWithoutDuration) {
      const milestoneStart = toLocalNoon(row.endDate) || toLocalNoon(row.startDate) || row.startDate;
      items.push({
        id: `${groupId}-base-default-no-duration`,
        group: groupId,
        start: milestoneStart,
        content: "",
        className: `${resolveTaskClass(row)} milestone-task`,
        style: inlineTaskStyle,
        type: "box",
        title: sharedTitle,
      });
      return;
    }

    if (row.endDate > row.startDate && !singleDayTask) {
      items.push({
        id: `${groupId}-task`,
        group: groupId,
        start: row.startDate,
        end: row.endDate,
        content: rangeContent,
        className: `${resolveTaskClass(row)}${row.isTitleRow ? " title-task" : ""}`,
        style: inlineTaskStyle,
        type: "range",
        title: sharedTitle,
      });
      return;
    }

    if (singleDayTask) {
      const milestoneStart = toLocalNoon(row.startDate) || row.startDate;
      items.push({
        id: `${groupId}-milestone`,
        group: groupId,
        start: milestoneStart,
        content: "",
        className: `${resolveTaskClass(row)} milestone-task${row.isTitleRow ? " title-task" : ""}`,
        style: inlineTaskStyle,
        type: "box",
        title: sharedTitle,
      });
      return;
    }

    const invalidStart = toLocalNoon(row.startDate) || row.startDate;
    items.push({
      id: `${groupId}-invalid-date-order`,
      group: groupId,
      start: invalidStart,
      content: "",
      className: `${resolveTaskClass(row)} milestone-task${row.isTitleRow ? " title-task" : ""}`,
      style: inlineTaskStyle,
      type: "box",
      title: `
        ${sharedTitle}<br>
        <i>Attention: Fin anterieure a Debut.</i>
      `,
    });
  });

  return {
    groups,
    items,
    rowCount: groups.length,
    hasOutline: Boolean(outline),
  };
}
