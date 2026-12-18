import { APP_CONFIG } from "../config.js";
import { toText } from "./gristService.js";
import {
  buildPlanningIndiceProgress,
  buildPlanningDocumentIdentity,
  buildTargetIndiceByTypeFromAvancement,
  computePlanningRealisationValue,
  computePlanningRetardDays,
  findBestPlanningDocumentMatches,
  formatPlanningCalendarDateFr,
  formatPlanningCalendarDateIso,
  getPlanningIndiceRank,
  getTargetIndiceForDocumentType,
  normalizePlanningDocumentType,
  normalizePlanningIndice,
} from "../../../../gestion-depenses2/assets/js/utils/planningRealisation.js";

function toNumber(value) {
  if (value == null || value === "") return null;
  const normalizedValue =
    typeof value === "string" ? value.trim().replace(/\s/g, "").replace(",", ".") : value;
  const n = Number(normalizedValue);
  return Number.isFinite(n) ? n : null;
}

function formatPositiveRetardValue(value) {
  const numericValue = toNumber(value);
  return numericValue != null && numericValue > 0 ? String(Math.trunc(numericValue)) : "";
}

function parseDate(value) {
  if (value == null || value === "") return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "number") {
    let n = value;

    // timestamp en secondes -> ms
    if (n > 1e9 && n < 1e11) n *= 1000;

    const d = new Date(n);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const str = String(value).trim();
  if (!str) return null;

  // Secondes Grist rendues en texte par certaines voies REST : même lecture qu'un nombre
  // (et que le calcul du retard, planningRetard.js), sinon la barre disparaît.
  if (/^-?\d+(?:\.\d+)?$/.test(str)) return parseDate(Number(str));

  // DD/MM/YYYY
  const frMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+.*)?$/);
  if (frMatch) {
    const day = Number(frMatch[1]);
    const month = Number(frMatch[2]);
    const year = Number(frMatch[3]);

    const d = new Date(year, month - 1, day);
    if (
      d.getFullYear() === year &&
      d.getMonth() === month - 1 &&
      d.getDate() === day
    ) {
      return d;
    }
    return null;
  }

  // ISO
  const iso = new Date(str);
  return Number.isNaN(iso.getTime()) ? null : iso;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function addWeeks(date, weeks) {
  return addDays(date, weeks * 7);
}

function subtractWeeks(date, weeks) {
  return addDays(date, -(weeks * 7));
}

function getCurrentInstant() {
  return new Date();
}

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function isAllowedTypeDoc(value) {
  return Boolean(toText(value));
}

function isCoffrageTypeDoc(value) {
  const normalized = String(value ?? "").toUpperCase();
  return normalized.includes("COFFRAGE");
}

function isArmaturesTypeDoc(value) {
  const normalized = String(value ?? "").toUpperCase();
  return normalized.includes("ARMATURES");
}

function isNdcTypeDoc(value) {
  return normalizePlanningDocumentType(value) === "NDC";
}

function isCoupesTypeDoc(value) {
  return normalizePlanningDocumentType(value) === "COUPES";
}

function isDemolitionTypeDoc(value) {
  return normalizePlanningDocumentType(value) === "DEMOLITION";
}

function isCustomTypeDoc(value) {
  if (!toText(value)) return false;
  const normalizedType = normalizePlanningDocumentType(value);
  return !["NDC", "COFFRAGE", "ARMATURES", "DEMOLITION", "COUPES"].includes(normalizedType);
}

function normalizeProjectLookupKey(value) {
  return toText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Indices de référence (« 100 % réalisé ») par projet et par type de document. La
// configuration d'avancement est tenue par service : la table vaut pour `selectedService`
// seulement — sans lui, pour le service affiché au moment de l'appel.
export function buildProjectRealisationTargetLookup(projectConfigs = [], selectedService = undefined) {
  const lookup = new Map();

  (projectConfigs || []).forEach((projectConfig) => {
    const targetIndiceByType = buildTargetIndiceByTypeFromAvancement(
      projectConfig?.avancementConfigRaw,
      selectedService || undefined
    );

    [
      projectConfig?.projectId,
      projectConfig?.projectName,
      projectConfig?.projectNumber,
    ].forEach((projectKey) => {
      const normalizedProjectKey = normalizeProjectLookupKey(projectKey);
      if (normalizedProjectKey && !lookup.has(normalizedProjectKey)) {
        lookup.set(normalizedProjectKey, targetIndiceByType);
      }
    });
  });

  return lookup;
}

function getProjectTargetIndiceByType(projectKey, targetLookup) {
  if (!(targetLookup instanceof Map)) {
    return null;
  }

  return targetLookup.get(normalizeProjectLookupKey(projectKey)) || null;
}

function getPlanningTargetIndice(typeDoc, projectKey, targetLookup) {
  return getTargetIndiceForDocumentType(
    typeDoc,
    getProjectTargetIndiceByType(projectKey, targetLookup)
  );
}

export function computePlanningRealiseValue(
  typeDoc,
  indice,
  targetIndice = "",
  dateCloture = null
) {
  return computePlanningRealisationValue(typeDoc, indice, targetIndice, dateCloture);
}

// Jours de retard d'une ligne, en jours ouvrés. La règle (échéance, date de réalisation,
// décompte) est celle du module partagé planningRetard.js, que ListeDePlan applique aussi :
// ici, on ne fait que calculer le réalisé à partir de l'indice.
export function computePlanningRetardValue(
  {
    typeDoc,
    indice,
    targetIndice,
    currentRetard,
    lignePlanningRaw,
    diffCoffrageRaw,
    diffArmatureRaw,
    demarrageRaw,
    duree3Raw,
    dateRealiseRaw,
    dateClotureRaw,
  },
  currentInstant = getCurrentInstant()
) {
  return computePlanningRetardDays(
    {
      typeDoc,
      realise: computePlanningRealiseValue(typeDoc, indice, targetIndice, dateClotureRaw),
      lignePlanning: lignePlanningRaw,
      diffCoffrage: diffCoffrageRaw,
      diffArmature: diffArmatureRaw,
      demarrage: demarrageRaw,
      duree3: duree3Raw,
      dateRealise: dateRealiseRaw,
      dateCloture: dateClotureRaw,
      currentRetard,
    },
    currentInstant
  );
}

export function buildPlanningRealiseUpdates(rawRows, targetLookup = null) {
  const cfg = APP_CONFIG.grist.planningTable.columns;
  const projectLinkCol = cfg.projectLink || cfg.nomProjet;

  return (rawRows || []).reduce((updates, row) => {
    const rowId = Number(row?.[cfg.id]);
    if (!Number.isInteger(rowId) || rowId <= 0) {
      return updates;
    }

    const typeDoc = toText(row?.[cfg.typeDoc]);
    const nextRealise = computePlanningRealiseValue(
      typeDoc,
      toText(row?.[cfg.indice]),
      getPlanningTargetIndice(typeDoc, row?.[projectLinkCol], targetLookup),
      row?.[cfg.dateCloture]
    );
    const currentRealise = toNumber(row?.[cfg.realise]);
    const forcedClosureIso = formatPlanningCalendarDateIso(row?.[cfg.dateCloture]);
    const currentDateRealise = normalizeIsoDateValue(row?.[cfg.dateRealise]) || "";
    const update = { id: rowId };

    if (currentRealise !== nextRealise) {
      update.realise = nextRealise;
    }
    if (forcedClosureIso && currentDateRealise !== forcedClosureIso) {
      update.dateRealise = forcedClosureIso;
    } else if (!forcedClosureIso && nextRealise < 100 && currentDateRealise) {
      update.dateRealise = null;
    }

    if (Object.keys(update).length > 1) updates.push(update);
    return updates;
  }, []);
}

export function buildPlanningRetardUpdates(
  rawRows,
  currentInstant = getCurrentInstant(),
  targetLookup = null
) {
  const cfg = APP_CONFIG.grist.planningTable.columns;
  const projectLinkCol = cfg.projectLink || cfg.nomProjet;

  return (rawRows || []).reduce((updates, row) => {
    const rowId = Number(row?.[cfg.id]);
    if (!Number.isInteger(rowId) || rowId <= 0) {
      return updates;
    }

    const typeDoc = toText(row?.[cfg.typeDoc]);
    const nextRetard = computePlanningRetardValue(
      {
        typeDoc,
        indice: toText(row?.[cfg.indice]),
        targetIndice: getPlanningTargetIndice(typeDoc, row?.[projectLinkCol], targetLookup),
        currentRetard: row?.[cfg.retards],
        lignePlanningRaw: row?.[cfg.lignePlanning],
        diffCoffrageRaw: row?.[cfg.diffCoffrage],
        diffArmatureRaw: row?.[cfg.diffArmature],
        demarrageRaw: row?.[cfg.demarragesTravaux],
        duree3Raw: row?.[cfg.duree3],
        dateRealiseRaw: row?.[cfg.dateRealise],
        dateClotureRaw: row?.[cfg.dateCloture],
      },
      currentInstant
    );
    const currentRetard = toNumber(row?.[cfg.retards]);
    if (currentRetard === nextRetard) {
      return updates;
    }

    updates.push({
      id: rowId,
      retards: nextRetard,
    });
    return updates;
  }, []);
}

function getPlanningDateSortValue(value) {
  const date = parseDate(value);
  return date ? date.getTime() : Number.NEGATIVE_INFINITY;
}

function getFirstPlanningValue(row, columnNames = []) {
  for (const columnName of columnNames) {
    if (row?.[columnName] != null && row?.[columnName] !== "") {
      return row[columnName];
    }
  }

  return "";
}

function buildProjectIdToNameLookup(projectConfigs = []) {
  const lookup = new Map();

  (projectConfigs || []).forEach((projectConfig) => {
    const projectId = toText(projectConfig?.projectId);
    const projectName = toText(projectConfig?.projectName);
    if (projectId && projectName && !lookup.has(projectId)) {
      lookup.set(projectId, projectName);
    }
  });

  return lookup;
}

function normalizeSyncProjectValue(value, projectIdToName = null) {
  const rawValue = toText(value);
  if (projectIdToName instanceof Map && projectIdToName.has(rawValue)) {
    return projectIdToName.get(rawValue);
  }

  return rawValue;
}

// Lignes d'un projet, avec la règle de la synchronisation ListePlan : le projet d'une ligne peut
// arriver comme nom ou comme identifiant de référence (traduit par les configurations de projet).
export function filterRowsOfProject(rows, projectName, projectConfigs = [], columnNames = ["Nom_projet", "NomProjet"]) {
  const projectIdToName = buildProjectIdToNameLookup(projectConfigs);
  const wanted = toText(projectName);
  return (rows || []).filter((row) => (
    normalizeSyncProjectValue(getFirstPlanningValue(row, columnNames), projectIdToName) === wanted
  ));
}

function normalizeIsoDateValue(value) {
  const parsed = parseDate(value);
  if (parsed) {
    return fmtIsoCellDate(parsed);
  }

  return toText(value);
}

// Diffusions de la liste de plans (ListePlan_NDC_COF) exploitables : indice reconnu et date
// de diffusion lisible, chacune avec l'identité du document qu'elle concerne.
function buildListePlanDiffusionCandidates(listePlanRows, projectIdToName) {
  const listePlanCandidates = [];

  (listePlanRows || []).forEach((row) => {
    const indice = normalizePlanningIndice(row?.Indice);
    const indiceRank = getPlanningIndiceRank(indice);
    const dateDiffusion = row?.DateDiffusion;
    const dateSortValue = getPlanningDateSortValue(dateDiffusion);
    if (!indice || indiceRank == null || !Number.isFinite(dateSortValue)) {
      return;
    }

    const projectValue = normalizeSyncProjectValue(
      getFirstPlanningValue(row, ["Nom_projet", "NomProjet"]),
      projectIdToName
    );
    const documentNumber = getFirstPlanningValue(row, ["NumeroDocument", "ID2"]);
    const typeDocument = getFirstPlanningValue(row, ["Type_document", "Type_doc", "TypeDoc"]);
    const designation = getFirstPlanningValue(row, ["Designation", "NomDocument", "Taches", "Tache"]);
    const zone = getFirstPlanningValue(row, ["Zone"]);
    const service = getFirstPlanningValue(row, ["Service"]);
    const latestRecord = {
      indice,
      indiceRank,
      dateDiffusion,
      dateSortValue,
      identity: buildPlanningDocumentIdentity({
        project: projectValue,
        service,
        documentNumber,
        typeDocument,
        zone,
        designation,
      }),
    };
    listePlanCandidates.push(latestRecord);
  });

  return listePlanCandidates;
}

// Diffusions de la liste de plans qui concernent une ligne du planning (même projet, service,
// numéro, type, zone, désignation — voir findBestPlanningDocumentMatches).
function findPlanningRowDiffusions(row, listePlanCandidates, projectIdToName) {
  const cfg = APP_CONFIG.grist.planningTable.columns;
  const projectLinkCol = cfg.projectLink || cfg.nomProjet;
  return findBestPlanningDocumentMatches(
    {
      project: normalizeSyncProjectValue(row?.[projectLinkCol], projectIdToName),
      service: row?.[cfg.service],
      documentNumber: row?.[cfg.id2],
      typeDocument: toText(row?.[cfg.typeDoc]),
      zone: row?.[cfg.zone],
      designation: row?.[cfg.taches] ?? row?.[cfg.tacheAlt],
    },
    listePlanCandidates,
    (candidate) => candidate.identity
  );
}

// Réalisation forcée : les indices du plan diffusés dans la liste de plans, chacun une fois
// avec sa PREMIÈRE date de diffusion, du plus bas au plus haut. Une diffusion datée après
// aujourd'hui (saisie à l'avance) n'est pas encore une diffusion : elle n'est pas proposée.
// Liste vide : rien n'a été diffusé, la réalisation ne peut pas être forcée.
export function buildPlanningClosureIndiceOptions(
  planningRow,
  listePlanRows,
  projectConfigs = [],
  currentInstant = getCurrentInstant()
) {
  const todayIso = fmtIsoCellDate(currentInstant);
  const projectIdToName = buildProjectIdToNameLookup(projectConfigs);
  const candidates = buildListePlanDiffusionCandidates(listePlanRows, projectIdToName);
  const firstByIndice = new Map();
  findPlanningRowDiffusions(planningRow, candidates, projectIdToName).forEach((record) => {
    const known = firstByIndice.get(record.indice);
    if (!known || record.dateSortValue < known.dateSortValue) firstByIndice.set(record.indice, record);
  });
  return [...firstByIndice.values()]
    .sort((left, right) => left.indiceRank - right.indiceRank)
    .map((record) => ({
      indice: record.indice,
      dateIso: fmtIsoCellDate(parseDate(record.dateDiffusion)),
    }))
    .filter((option) => option.dateIso && option.dateIso <= todayIso);
}

// État de la fenêtre de réalisation forcée. Indice proposé : celui dont la date est la
// réalisation forcée actuelle, sinon le plus haut. Une réalisation forcée qui ne correspond à
// aucune diffusion (date saisie à la main avant le choix par indice) est signalée.
export function describePlanningClosureChoice(options = [], dateCloture = null) {
  const list = Array.isArray(options) ? options : [];
  if (!list.length) {
    return {
      canSave: false,
      selectedIndice: "",
      manualNote: "",
      emptyMessage:
        "Aucun indice de ce plan n'a été diffusé dans la liste de plans : la réalisation ne peut pas être forcée.",
    };
  }
  const currentIso = formatPlanningCalendarDateIso(dateCloture);
  const matching = currentIso ? list.find((option) => option.dateIso === currentIso) : null;
  return {
    canSave: true,
    selectedIndice: (matching || list[list.length - 1]).indice,
    manualNote: currentIso && !matching
      ? `Réalisation forcée actuelle : le ${formatPlanningCalendarDateFr(currentIso)} (date saisie à la main, sans indice).`
      : "",
    emptyMessage: "",
  };
}

// Date de réalisation de l'indice choisi : sa date de diffusion, refusée si l'indice n'est pas
// diffusé pour ce plan ou si cette date est future.
export function resolvePlanningClosureIndiceDate(options = [], indice = "", currentInstant = getCurrentInstant()) {
  const wanted = normalizePlanningIndice(indice);
  const option = (Array.isArray(options) ? options : []).find((item) => item.indice === wanted);
  if (!option) {
    return {
      ok: false,
      error: `L'indice ${wanted || "choisi"} n'est pas diffusé dans la liste de plans pour ce plan.`,
    };
  }
  if (option.dateIso > fmtIsoCellDate(currentInstant)) {
    return {
      ok: false,
      error: `L'indice ${wanted} est diffusé le ${formatPlanningCalendarDateFr(option.dateIso)}, une date future : ` +
        "la réalisation ne peut pas être forcée.",
    };
  }
  return { ok: true, indice: wanted, dateIso: option.dateIso };
}

export function buildPlanningListePlanSyncUpdates(
  planningRows,
  listePlanRows,
  projectConfigs = [],
  targetLookup = null,
  currentInstant = getCurrentInstant()
) {
  const cfg = APP_CONFIG.grist.planningTable.columns;
  const projectIdToName = buildProjectIdToNameLookup(projectConfigs);
  const effectiveTargetLookup =
    targetLookup instanceof Map ? targetLookup : buildProjectRealisationTargetLookup(projectConfigs);
  const listePlanCandidates = buildListePlanDiffusionCandidates(listePlanRows, projectIdToName);

  return (planningRows || []).reduce((updates, row) => {
    const rowId = Number(row?.[cfg.id]);
    if (!Number.isInteger(rowId) || rowId <= 0) {
      return updates;
    }

    const projectValue = normalizeSyncProjectValue(row?.[cfg.projectLink || cfg.nomProjet], projectIdToName);
    const typeDoc = toText(row?.[cfg.typeDoc]);
    const matchingRecords = findPlanningRowDiffusions(row, listePlanCandidates, projectIdToName);

    const targetIndice = getPlanningTargetIndice(typeDoc, projectValue, effectiveTargetLookup);
    const progress = buildPlanningIndiceProgress(
      matchingRecords,
      targetIndice
    );
    const latestIndice = progress.latestIndice;
    const forcedClosureIso = formatPlanningCalendarDateIso(row?.[cfg.dateCloture]);
    const targetRealise = computePlanningRealiseValue(
      typeDoc,
      latestIndice,
      targetIndice,
      row?.[cfg.dateCloture]
    );
    // Date de la première diffusion qui atteint l'indice cible : un indice supérieur diffusé
    // plus tard ne la déplace pas (ni, donc, le retard du document).
    const nextDateRealise = forcedClosureIso || (
      progress.targetReached && progress.realisationRecord
        ? fmtIsoCellDate(parseDate(progress.realisationRecord.dateDiffusion))
        : null
    );
    const targetRetard = computePlanningRetardValue(
      {
        typeDoc,
        indice: latestIndice,
        targetIndice,
        currentRetard: row?.[cfg.retards],
        lignePlanningRaw: row?.[cfg.lignePlanning],
        diffCoffrageRaw: row?.[cfg.diffCoffrage],
        diffArmatureRaw: row?.[cfg.diffArmature],
        demarrageRaw: row?.[cfg.demarragesTravaux],
        duree3Raw: row?.[cfg.duree3],
        dateRealiseRaw: targetRealise >= 100 ? nextDateRealise : "",
        dateClotureRaw: row?.[cfg.dateCloture],
      },
      currentInstant
    );

    const update = { id: rowId };
    if (toText(row?.[cfg.indice]) !== latestIndice) {
      update.indice = latestIndice;
    }
    if (toNumber(row?.[cfg.realise]) !== targetRealise) {
      update.realise = targetRealise;
    }
    if ((normalizeIsoDateValue(row?.[cfg.dateRealise]) || "") !== (nextDateRealise || "")) {
      update.dateRealise = nextDateRealise;
    }
    if (toNumber(row?.[cfg.retards]) !== targetRetard) {
      update.retards = targetRetard;
    }

    if (Object.keys(update).length > 1) {
      updates.push(update);
    }

    return updates;
  }, []);
}

function hasPlanningLinkValue(value) {
  const text = toText(value);
  if (!text) return false;

  const numericValue = Number(text);
  if (Number.isFinite(numericValue)) {
    return numericValue !== 0;
  }

  return true;
}

function resolveCoffrageDiffCoffrageDate({
  typeDoc,
  lignePlanningRaw,
  diffCoffrageRaw,
  demarrageRaw,
  duree3Raw,
}) {
  if (!isCoffrageTypeDoc(typeDoc)) {
    return parseDate(diffCoffrageRaw);
  }

  if (!hasPlanningLinkValue(lignePlanningRaw)) {
    return parseDate(diffCoffrageRaw);
  }

  const demarrageDate = parseDate(demarrageRaw);
  const duree3Weeks = toNumber(duree3Raw);
  if (demarrageDate && duree3Weeks != null && duree3Weeks >= 0) {
    return subtractWeeks(demarrageDate, duree3Weeks);
  }

  return parseDate(diffCoffrageRaw);
}

function resolveCoffrageDateLimiteDate(dateLimiteRaw, diffCoffrageRaw, duree1Raw) {
  const diffCoffrageDate = parseDate(diffCoffrageRaw);
  const duree1Weeks = toNumber(duree1Raw);

  if (diffCoffrageDate && duree1Weeks != null && duree1Weeks >= 0) {
    return subtractWeeks(diffCoffrageDate, duree1Weeks);
  }

  return parseDate(dateLimiteRaw);
}

function resolveBandStartDate(typeDoc, dateLimiteRaw, diffCoffrageRaw, duree1Raw) {
  const normalized = String(typeDoc ?? "").toUpperCase();
  if (normalized.includes("ARMATURES")) return parseDate(diffCoffrageRaw);
  if (normalized.includes("COFFRAGE") || isNdcTypeDoc(typeDoc) || isCoupesTypeDoc(typeDoc) || isDemolitionTypeDoc(typeDoc) || isCustomTypeDoc(typeDoc)) {
    return resolveCoffrageDateLimiteDate(dateLimiteRaw, diffCoffrageRaw, duree1Raw);
  }
  return null;
}

function resolveBandEndDate(typeDoc, diffCoffrageRaw, diffArmatureRaw) {
  const normalized = String(typeDoc ?? "").toUpperCase();
  if (normalized.includes("ARMATURES")) return parseDate(diffArmatureRaw);
  if (normalized.includes("COFFRAGE") || isNdcTypeDoc(typeDoc) || isCoupesTypeDoc(typeDoc) || isDemolitionTypeDoc(typeDoc)) return parseDate(diffCoffrageRaw);
  if (isCustomTypeDoc(typeDoc)) return parseDate(diffCoffrageRaw);
  return null;
}

function resolveDisplayedDurations(
  typeDoc,
  duree1Raw,
  duree2Raw,
  duree3Raw,
  { showPlanningLinkedCoffrageDuration2 = false } = {}
) {
  if (isArmaturesTypeDoc(typeDoc)) {
    return {
      dureeDebutFin: toText(duree2Raw),
      dureeFinDemarrage: toText(duree3Raw),
    };
  }

  if (isCoffrageTypeDoc(typeDoc)) {
    return {
      dureeDebutFin: toText(duree1Raw),
      dureeFinDemarrage: showPlanningLinkedCoffrageDuration2
        ? toText(duree3Raw)
        : "",
    };
  }

  if (isNdcTypeDoc(typeDoc) || isCoupesTypeDoc(typeDoc) || isDemolitionTypeDoc(typeDoc) || isCustomTypeDoc(typeDoc)) {
    return {
      dureeDebutFin: toText(duree1Raw),
      dureeFinDemarrage: toText(duree3Raw),
    };
  }

  return {
    dureeDebutFin: "",
    dureeFinDemarrage: "",
  };
}

function fmtCellDate(date) {
  if (!date) return "";
  return date.toLocaleDateString("fr-FR");
}

function fmtIsoCellDate(date) {
  if (!date) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtDate(date) {
  if (!date) return "â€”";
  return date.toLocaleDateString("fr-FR");
}

function fmtDateIso(date) {
  if (!date) return "â€”";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getReferenceReceptionSummary(rowId, lookup) {
  const normalizedRowId = Number(rowId);
  if (!Number.isInteger(normalizedRowId) || normalizedRowId <= 0 || !lookup) {
    return null;
  }

  if (lookup instanceof Map) {
    return lookup.get(normalizedRowId) || lookup.get(String(normalizedRowId)) || null;
  }

  if (typeof lookup === "object") {
    return lookup[normalizedRowId] || lookup[String(normalizedRowId)] || null;
  }

  return null;
}

function buildReferenceReceptionTooltipHtml(row, summary) {
  const references = Array.isArray(summary?.references) ? summary.references : [];
  const rows = references
    .map((reference) => {
      const isReceived = Boolean(reference?.received);
      const color = isReceived ? "#86efac" : "#fca5a5";
      const status = isReceived ? "Recu" : "Manquant";
      const emetteur = escapeHtml(reference?.emetteur || "Donnee");
      const refLabel = escapeHtml(reference?.reference || "-");
      const dateLabel = escapeHtml(reference?.dateLimiteIso || "");
      const recuLabel = reference?.recuIso ? ` - recu le ${escapeHtml(reference.recuIso)}` : "";
      return `
        <div style="display:flex;gap:6px;align-items:flex-start;color:${color};">
          <span style="font-weight:800;">&bull;</span>
          <span><strong>${emetteur}</strong> - ${refLabel} : ${status}${recuLabel}${dateLabel ? ` (${dateLabel})` : ""}</span>
        </div>
      `;
    })
    .join("");

  return `
    <div><strong>${escapeHtml(row?.taches || "Tache")}</strong></div>
    <div>Données d'entrées bloquantes</div>
    <div>Première date limite : <strong>${escapeHtml(summary?.firstDateLimiteIso || "")}</strong></div>
    <div>${Number(summary?.receivedCount) || 0} recue(s) / ${Number(summary?.missingCount) || 0} manquante(s)</div>
    <div style="margin-top:6px;display:grid;gap:3px;">${rows}</div>
  `;
}

function buildReferenceReceptionNativeTitle(row, summary) {
  const references = Array.isArray(summary?.references) ? summary.references : [];
  return [
    row?.taches || "Tache",
    "Données d'entrées bloquantes",
    `Première date limite : ${summary?.firstDateLimiteIso || ""}`,
    `${Number(summary?.receivedCount) || 0} recue(s) / ${Number(summary?.missingCount) || 0} manquante(s)`,
    ...references.map((reference) => {
      const status = reference?.received ? "Recu" : "Manquant";
      const recuLabel = reference?.recuIso ? ` - recu le ${reference.recuIso}` : "";
      return `${reference?.emetteur || "Donnee"} - ${reference?.reference || "-"} : ${status}${recuLabel}`;
    }),
  ].join("\n");
}

function isIsoDateValue(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "").trim());
}

function getInclusiveDaySpan(startDateValue, endDateValue) {
  if (!isIsoDateValue(startDateValue) || !isIsoDateValue(endDateValue)) {
    return 0;
  }

  const startDate = new Date(`${startDateValue}T12:00:00`);
  const endDate = new Date(`${endDateValue}T12:00:00`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
    return 0;
  }

  return Math.round((endDate.getTime() - startDate.getTime()) / 86400000) + 1;
}

function getTimelineRowsDateBounds(rows) {
  let startDate = "";
  let endDate = "";

  (rows || []).forEach((row) => {
    const candidates = [row?.debutIso, row?.finIso, row?.demarrageIso]
      .map((value) => String(value || "").trim())
      .filter(isIsoDateValue);

    candidates.forEach((dateValue) => {
      if (!startDate || dateValue < startDate) {
        startDate = dateValue;
      }

      if (!endDate || dateValue > endDate) {
        endDate = dateValue;
      }
    });
  });

  if (!startDate || !endDate) {
    return null;
  }

  return {
    startDate,
    endDate,
    spanDays: getInclusiveDaySpan(startDate, endDate),
  };
}

function getTimelineItemsDateBounds(items) {
  let startDate = "";
  let endDate = "";

  (items || []).forEach((item) => {
    if (item?.type === "background") {
      return;
    }

    const start = parseDate(item?.start);
    const end = parseDate(item?.end) || start;
    if (!start || !end) {
      return;
    }

    const startIso = fmtIsoCellDate(start);
    const endReferenceDate = new Date(Math.max(start.getTime(), end.getTime() - 1));
    const endIso = fmtIsoCellDate(endReferenceDate);
    if (!startIso || !endIso) {
      return;
    }

    if (!startDate || startIso < startDate) {
      startDate = startIso;
    }

    if (!endDate || endIso > endDate) {
      endDate = endIso;
    }
  });

  if (!startDate || !endDate) {
    return null;
  }

  return {
    startDate,
    endDate,
    spanDays: getInclusiveDaySpan(startDate, endDate),
  };
}

function getFirstRowFirstSegment(groups = [], items = []) {
  const firstRowGroup = (groups || []).find((group) => group && !group.isZoneHeader);
  if (!firstRowGroup?.id) {
    return null;
  }

  const rowSegments = (items || [])
    .filter((item) => item?.group === firstRowGroup.id && item?.type !== "background")
    .map((item) => {
      const startDate = parseDate(item?.businessStart || item?.start);
      if (!startDate) return null;

      return {
        startDate,
        startDateIso: fmtIsoCellDate(startDate),
        itemId: String(item?.id || ""),
        label: toText(item?.phaseLabel || item?.content || ""),
      };
    })
    .filter((segment) => segment?.startDateIso)
    .sort((left, right) => left.startDate - right.startDate);

  const firstSegment = rowSegments[0] || null;
  if (!firstSegment) {
    return null;
  }

  return {
    startDate: firstSegment.startDateIso,
    itemId: firstSegment.itemId,
    label: firstSegment.label,
    groupId: String(firstRowGroup.id || ""),
    rowId: String(firstRowGroup.rowId || ""),
    rowLabel: [firstRowGroup.id2Label, firstRowGroup.tachesLabel]
      .map(toText)
      .filter(Boolean)
      .join(" - "),
  };
}

function buildGroupContent(row) {
  const retardLabel = formatPositiveRetardValue(row.retards);
  const retardClassName = `cell-retards${retardLabel ? " has-retard" : ""}`;
  const realiseLabel = row.dateClotureLabel
    ? `100 % — réalisation forcée le ${row.dateClotureLabel}`
    : row.realise ?? "";
  return `
    <div class="group-row-grid" style="display:grid;grid-template-columns:var(--col-id2) var(--col-task) var(--col-ligne-planning) var(--col-start) var(--col-duration-1) var(--col-end) var(--col-duration-2) var(--col-demarrage) var(--col-indice) var(--col-realise) var(--col-retards);align-items:center;width:var(--left-grid-width);min-height:var(--planning-row-height);padding:0 var(--left-pad-x);box-sizing:content-box;">
      <div class="cell-id2">${escapeHtml(row.id2 ?? "")}</div>
      <div class="cell-task">${escapeHtml(row.taches ?? "")}</div>
      <div class="cell-ligne-planning">${escapeHtml(row.lignePlanning ?? "")}</div>
      <div class="cell-start">${escapeHtml(row.debut ?? "")}</div>
      <div class="cell-duration-1">${escapeHtml(row.dureeDebutFin ?? "")}</div>
      <div class="cell-end">${escapeHtml(row.fin ?? "")}</div>
      <div class="cell-duration-2">${escapeHtml(row.dureeFinDemarrage ?? "")}</div>
      <div class="cell-demarrage">${escapeHtml(row.demarrage ?? "")}</div>
      <div class="cell-indice">${escapeHtml(row.indice ?? "")}</div>
      <div class="cell-realise${row.dateClotureLabel ? " is-forced-closure" : ""}">${escapeHtml(realiseLabel)}</div>
      <div class="${retardClassName}">${escapeHtml(retardLabel)}</div>
    </div>
  `;
}

function createPhaseItem({
  itemId,
  groupId,
  start,
  end,
  businessStart = start,
  businessEnd = end,
  label,
  className,
  title,
  style = "",
  tooltipHtml = "",
  nativeTitle = "",
  referenceReception = null,
}) {
  return {
    id: itemId,
    group: groupId,
    start,
    end,
    businessStart,
    businessEnd,
    content: label,
    phaseLabel: label,
    className,
    title,
    tooltipHtml,
    nativeTitle,
    referenceReception,
    type: "range",
    style,
  };
}

function createReferenceReceptionPhaseItem({ groupId, row, summary }) {
  const firstDate = parseDate(summary?.firstTimelineDateLimiteIso || summary?.firstDateLimiteIso);
  if (!firstDate) return null;

  const endDate = addDays(firstDate, 1);
  const status = ["complete", "missing", "mixed"].includes(summary?.status)
    ? summary.status
    : "missing";

  return createPhaseItem({
    itemId: `${groupId}-reference-reception`,
    groupId,
    start: firstDate,
    end: endDate,
    businessStart: firstDate,
    businessEnd: endDate,
    label: "Données d'entrées",
    className: `phase-reference-reception phase-reference-reception--${status}`,
    title: buildReferenceReceptionTooltipHtml(row, summary),
    tooltipHtml: buildReferenceReceptionTooltipHtml(row, summary),
    nativeTitle: buildReferenceReceptionNativeTitle(row, summary),
    referenceReception: summary,
  });
}

function clampPercentage(value) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return 0;
  }

  return Math.max(0, Math.min(100, numericValue));
}

function getPhasePalette(className) {
  const normalizedClassName = String(className || "");

  if (normalizedClassName.includes("phase-coffrage")) {
    if (normalizedClassName.includes("phase-past")) {
      return {
        background: "#ead7a2",
        border: "#d6bd74",
        text: "#7a4b12",
        overdueBackground: "#d88f8f",
        overdueBorder: "#bb6b6b",
      };
    }

    return {
      background: "#fef3c7",
      border: "#fde68a",
      text: "#92400e",
      overdueBackground: "#d99b9b",
      overdueBorder: "#c97c7c",
    };
  }

  if (normalizedClassName.includes("phase-armature")) {
    if (normalizedClassName.includes("phase-past")) {
      return {
        background: "#e5e7eb",
        border: "#cbd5e1",
        text: "#334155",
        overdueBackground: "#efc2c2",
        overdueBorder: "#dc9f9f",
      };
    }

    return {
      background: "#f3f4f6",
      border: "#d1d5db",
      text: "#475569",
      overdueBackground: "#fee2e2",
      overdueBorder: "#fecaca",
    };
  }

  if (normalizedClassName.includes("phase-ndc")) {
    if (normalizedClassName.includes("phase-past")) {
      return {
        background: "#d8d2e6",
        border: "#b8aecf",
        text: "#3f365a",
        overdueBackground: "#e3b7c4",
        overdueBorder: "#c991a4",
      };
    }

    return {
      background: "#e9e6f2",
      border: "#c9c0de",
      text: "#4d426a",
      overdueBackground: "#efd0d9",
      overdueBorder: "#d8a8b8",
    };
  }

  if (normalizedClassName.includes("phase-coupes")) {
    if (normalizedClassName.includes("phase-past")) {
      return {
        background: "#b8e8d0",
        border: "#2da862",
        text: "#14452a",
        overdueBackground: "#fef08a",
        overdueBorder: "#facc15",
      };
    }

    return {
      background: "#d4f7e6",
      border: "#43CD80",
      text: "#1a5c38",
      overdueBackground: "#fef9c3",
      overdueBorder: "#fde047",
    };
  }

  if (normalizedClassName.includes("phase-demolition")) {
    if (normalizedClassName.includes("phase-past")) {
      return {
        background: "#f5cfcf",
        border: "#a80000",
        text: "#5c0000",
        overdueBackground: "#fde68a",
        overdueBorder: "#f59e0b",
      };
    }

    return {
      background: "#fde8e8",
      border: "#CD0000",
      text: "#7a0000",
      overdueBackground: "#fef3c7",
      overdueBorder: "#fcd34d",
    };
  }

  if (normalizedClassName.includes("phase-generic")) {
    if (normalizedClassName.includes("phase-past")) {
      return {
        background: "#dad4ff",
        border: "#6858e0",
        text: "#2d2266",
        overdueBackground: "#fef08a",
        overdueBorder: "#facc15",
      };
    }

    return {
      background: "#ede9ff",
      border: "#8470FF",
      text: "#3d2e8a",
      overdueBackground: "#fef9c3",
      overdueBorder: "#fde047",
    };
  }

  return null;
}

// Couleurs d'une barre en retard et pas encore réalisée : la part réalisée (`realise` %, de 0 à
// 100) garde sa couleur (`done`), le reste prend la couleur de retard (`late`). null : barre à
// ses couleurs habituelles. Lue aussi par la vue Global, qui redessine ces barres.
export function retardPhasePaint(className, realiseValue, retardDays) {
  const palette = getPhasePalette(className);
  if (!palette) {
    return null;
  }

  const normalizedRetardDays = toNumber(retardDays);
  if (normalizedRetardDays == null || normalizedRetardDays <= 0) {
    return null;
  }

  const normalizedRealise = clampPercentage(realiseValue);
  if (normalizedRealise >= 100) {
    return null;
  }

  return {
    realise: normalizedRealise,
    done: palette.background,
    late: palette.overdueBackground,
    border: normalizedRealise <= 0 ? palette.overdueBorder : palette.border,
    text: palette.text,
  };
}

export function buildRetardPhaseStyle(className, realiseValue, retardDays) {
  const paint = retardPhasePaint(className, realiseValue, retardDays);
  if (!paint) {
    return "";
  }

  const background = paint.realise <= 0
    ? paint.late
    : `linear-gradient(to right, ${paint.done} 0%, ${paint.done} ${paint.realise}%, ${paint.late} ${paint.realise}%, ${paint.late} 100%)`;
  return [
    `background: ${background} !important`,
    `border-color: ${paint.border} !important`,
    `color: ${paint.text} !important`,
  ].join("; ");
}

export function buildPhaseClassName(className, realiseValue) {
  return clampPercentage(realiseValue) >= 100
    ? `${className} phase-realise-complete`
    : className;
}

// Barre d'une phase, coupée à l'heure actuelle en partie passée et partie à venir (exportée
// pour la vue Global, qui dessine ses barres de section de la même façon).
export function createSplitPhaseItems({
  itemIdBase,
  groupId,
  start,
  end,
  businessStart = start,
  businessEnd = end,
  label,
  className,
  title,
  style = "",
  pastStyle = "",
}) {
  const currentInstant = getCurrentInstant();

  if (!(start instanceof Date) || !(end instanceof Date) || end <= start) {
    return [];
  }

  if (end <= currentInstant) {
    return [
      createPhaseItem({
        itemId: itemIdBase,
        groupId,
        start,
        end,
        businessStart,
        businessEnd,
        label,
        className: `${className} phase-past`,
        title,
        style: pastStyle,
      }),
    ];
  }

  if (start >= currentInstant) {
    return [
      createPhaseItem({
        itemId: itemIdBase,
        groupId,
        start,
        end,
        businessStart,
        businessEnd,
        label,
        className,
        title,
        style,
      }),
    ];
  }

  return [
    createPhaseItem({
      itemId: `${itemIdBase}-past`,
      groupId,
      start,
      end: currentInstant,
      businessStart,
      businessEnd,
      label: "",
      className: `${className} phase-past`,
      title,
      style: pastStyle,
    }),
    createPhaseItem({
      itemId: `${itemIdBase}-current`,
      groupId,
      start: currentInstant,
      end,
      businessStart,
      businessEnd,
      label,
      className,
      title,
      style,
    }),
  ];
}

function createRangeFromStartAndWeeks(startDateRaw, weeksRaw) {
  const start = parseDate(startDateRaw);
  const weeks = toNumber(weeksRaw);

  if (!start || weeks == null || weeks <= 0) return null;

  const end = addWeeks(start, weeks);
  return { start, end, durationLabel: `${weeks} sem.` };
}

function createRangeFromStartAndDays(startDateRaw, daysRaw) {
  const start = parseDate(startDateRaw);
  const days = toNumber(daysRaw);

  if (!start || days == null || days <= 0) return null;

  const end = addDays(start, days);
  return { start, end, durationLabel: `${days} j` };
}

function createVisualRangeBetweenDates(startDateRaw, endDateRaw, demarrageDateRaw) {
  const businessStart = parseDate(startDateRaw);
  const businessEnd = parseDate(endDateRaw);
  if (!businessStart || !businessEnd) return null;

  const businessStartDay = startOfDay(businessStart);
  const businessEndDay = startOfDay(businessEnd);
  if (businessEndDay < businessStartDay) return null;

  if (businessEndDay > businessStartDay) {
    return {
      start: businessStart,
      end: businessEnd,
      businessStart,
      businessEnd,
    };
  }

  const demarrageDate = parseDate(demarrageDateRaw);
  if (!demarrageDate || startOfDay(demarrageDate) <= businessEndDay) return null;

  return {
    start: businessStart,
    end: addDays(businessStart, 1),
    businessStart,
    businessEnd,
  };
}

function resolveDurationEditMeta(
  typeDoc,
  bandEndDate,
  demarrageDate,
  { allowPlanningLinkedCoffrageDuration2 = false } = {}
) {
  if (isArmaturesTypeDoc(typeDoc)) {
    return {
      dureeDebutFinColumnKey: "duree2",
      dureeDebutFinLeftDateColumnKey: "diffCoffrage",
      dureeDebutFinRightIso: fmtIsoCellDate(bandEndDate),
      dureeDebutFinEditable: Boolean(bandEndDate),
      dureeFinDemarrageColumnKey: "duree3",
      dureeFinDemarrageLeftDateColumnKey: "diffArmature",
      dureeFinDemarrageRightIso: fmtIsoCellDate(demarrageDate),
      dureeFinDemarrageEditable: Boolean(demarrageDate),
    };
  }

  if (isCoffrageTypeDoc(typeDoc)) {
    return {
      dureeDebutFinColumnKey: "duree1",
      dureeDebutFinLeftDateColumnKey: "dateLimite",
      dureeDebutFinRightIso: fmtIsoCellDate(bandEndDate),
      dureeDebutFinEditable: Boolean(bandEndDate),
      dureeFinDemarrageColumnKey: allowPlanningLinkedCoffrageDuration2
        ? "duree3"
        : "",
      dureeFinDemarrageLeftDateColumnKey: allowPlanningLinkedCoffrageDuration2
        ? "diffCoffrage"
        : "",
      dureeFinDemarrageRightIso: allowPlanningLinkedCoffrageDuration2
        ? fmtIsoCellDate(demarrageDate)
        : "",
      dureeFinDemarrageEditable: allowPlanningLinkedCoffrageDuration2 && Boolean(demarrageDate),
    };
  }

  if (isNdcTypeDoc(typeDoc) || isCoupesTypeDoc(typeDoc) || isDemolitionTypeDoc(typeDoc) || isCustomTypeDoc(typeDoc)) {
    return {
      dureeDebutFinColumnKey: "duree1",
      dureeDebutFinLeftDateColumnKey: "dateLimite",
      dureeDebutFinRightIso: fmtIsoCellDate(bandEndDate),
      dureeDebutFinEditable: Boolean(bandEndDate),
      dureeFinDemarrageColumnKey: "duree3",
      dureeFinDemarrageLeftDateColumnKey: "diffCoffrage",
      dureeFinDemarrageRightIso: fmtIsoCellDate(demarrageDate),
      dureeFinDemarrageEditable: Boolean(demarrageDate),
    };
  }

  return {
    dureeDebutFinColumnKey: "",
    dureeDebutFinLeftDateColumnKey: "",
    dureeDebutFinRightIso: "",
    dureeDebutFinEditable: false,
    dureeFinDemarrageColumnKey: "",
    dureeFinDemarrageLeftDateColumnKey: "",
    dureeFinDemarrageRightIso: "",
    dureeFinDemarrageEditable: false,
  };
}

function compareRowsBaseOrder(a, b) {
  const aLine = a.lignePlanningNum;
  const bLine = b.lignePlanningNum;
  if (aLine != null && bLine != null && aLine !== bLine) return aLine - bLine;
  if (aLine != null && bLine == null) return -1;
  if (aLine == null && bLine != null) return 1;

  const aId2 = a.id2Num;
  const bId2 = b.id2Num;
  if (aId2 != null && bId2 != null && aId2 !== bId2) return aId2 - bId2;
  if (aId2 != null && bId2 == null) return -1;
  if (aId2 == null && bId2 != null) return 1;

  const typeCmp = (a.typeDoc || "").localeCompare(b.typeDoc || "", "fr");
  if (typeCmp !== 0) return typeCmp;

  return (a.taches || "").localeCompare(b.taches || "", "fr");
}

function compareNullableDatesAsc(aDate, bDate) {
  const aValid = aDate instanceof Date && !Number.isNaN(aDate.getTime());
  const bValid = bDate instanceof Date && !Number.isNaN(bDate.getTime());
  if (aValid && bValid) {
    if (aDate.valueOf() !== bDate.valueOf()) {
      return aDate - bDate;
    }
    return 0;
  }
  if (aValid && !bValid) return -1;
  if (!aValid && bValid) return 1;
  return 0;
}

function compareRowsChronologicalOrder(a, b) {
  const dateCmp = compareNullableDatesAsc(a?.dateLimiteDate, b?.dateLimiteDate);
  if (dateCmp !== 0) return dateCmp;
  return compareRowsBaseOrder(a, b);
}

function compareArmaturesByDemarrageOrder(a, b) {
  const demarrageCmp = compareNullableDatesAsc(
    a?.demarragesTravauxDate,
    b?.demarragesTravauxDate
  );
  if (demarrageCmp !== 0) return demarrageCmp;
  return compareRowsChronologicalOrder(a, b);
}

function getGroupMinDateLimite(rows) {
  let minDate = null;
  for (const row of rows || []) {
    const date = row?.dateLimiteDate;
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) continue;
    if (!minDate || date < minDate) {
      minDate = date;
    }
  }
  return minDate;
}

function compareZoneKeys(a, b) {
  const aKey = String(a ?? "");
  const bKey = String(b ?? "");
  if (aKey && bKey) {
    const cmp = aKey.localeCompare(bKey, "fr", {
      sensitivity: "base",
      numeric: true,
    });
    if (cmp !== 0) return cmp;
  }
  if (aKey && !bKey) return -1;
  if (!aKey && bKey) return 1;
  return 0;
}

function buildGroupCompositeKey(zoneKey, groupeKey) {
  const g = String(groupeKey ?? "");
  if (!g) return "";
  const z = String(zoneKey ?? "");
  return `${z}||${g}`;
}

function formatZoneHeaderLabel(zoneLabel) {
  const normalized = String(zoneLabel ?? "").trim();
  if (!normalized) return "Sans zone";
  return normalized;
}

function toZoneSoftKey(value) {
  return toText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/[^a-z0-9]+/g, "");
}

export function buildTimelineDataFromPlanningRows(
  rawRows,
  selectedProject = "",
  selectedZone = "",
  targetLookup = null,
  referenceReceptionLookup = null,
  sharedZones = []
) {
  const cfg = APP_CONFIG.grist.planningTable.columns;
  const projectLinkCol = cfg.projectLink || cfg.nomProjet;
  const selectedZoneKey = String(selectedZone ?? "")
    .trim()
    .toLocaleLowerCase("fr");

  // Toutes les lignes du projet (y compris sans typeDoc) pour le catalogue de zones.
  const allProjectRows = !selectedProject
    ? []
    : (rawRows || []).filter((row) => {
        if (projectLinkCol && toText(row?.[projectLinkCol]) !== selectedProject) {
          return false;
        }
        const zoneKey = toText(row?.[cfg.zone]).toLocaleLowerCase("fr");
        if (selectedZoneKey && zoneKey !== selectedZoneKey) {
          return false;
        }
        return true;
      });

  const sourceRows = allProjectRows.filter((row) => isAllowedTypeDoc(row?.[cfg.typeDoc]));

  let rows = sourceRows.map((r) => {
    const id2Text = toText(r[cfg.id2]);
    const groupeText = toText(r[cfg.groupe]);
    const zoneText = toText(r[cfg.zone]);
    const lignePlanningText = toText(r[cfg.lignePlanning]);
    const tachesText = toText(r[cfg.taches]) || toText(r[cfg.tacheAlt]);
    const typeDocText = toText(r[cfg.typeDoc]);
    const projectLinkText = projectLinkCol ? toText(r[projectLinkCol]) : "";
    const targetIndice = getPlanningTargetIndice(typeDocText, projectLinkText, targetLookup);
    const dateLimiteValue = r[cfg.dateLimite];
    const diffCoffrageValue = r[cfg.diffCoffrage];
    const diffArmatureValue = r[cfg.diffArmature];
    const duree1Value = r[cfg.duree1];
    const duree2Value = r[cfg.duree2];
    const duree3Value = r[cfg.duree3];
    const demarrageTravauxValue = r[cfg.demarragesTravaux];
    const demarrageTravauxDate = parseDate(demarrageTravauxValue);
    const isCoffrage = isCoffrageTypeDoc(typeDocText);
    const isNdc = isNdcTypeDoc(typeDocText);
    const isCoupes = isCoupesTypeDoc(typeDocText);
    const isDemolition = isDemolitionTypeDoc(typeDocText);
    const isCustom = isCustomTypeDoc(typeDocText);
    const isPlanningLinkedCoffrage =
      isCoffrage && hasPlanningLinkValue(lignePlanningText);
    const resolvedDiffCoffrageDate = resolveCoffrageDiffCoffrageDate({
      typeDoc: typeDocText,
      lignePlanningRaw: lignePlanningText,
      diffCoffrageRaw: diffCoffrageValue,
      demarrageRaw: demarrageTravauxValue,
      duree3Raw: duree3Value,
    });
    const diffCoffrageForDisplay = resolvedDiffCoffrageDate || diffCoffrageValue;
    const dateLimiteDate = isCoffrage || isNdc || isCoupes || isDemolition || isCustom
      ? resolveCoffrageDateLimiteDate(
          dateLimiteValue,
          diffCoffrageForDisplay,
          duree1Value
        )
      : parseDate(dateLimiteValue);
    const bandStartDate = resolveBandStartDate(
      typeDocText,
      dateLimiteValue,
      diffCoffrageForDisplay,
      duree1Value
    );
    const bandEndDate = resolveBandEndDate(
      typeDocText,
      diffCoffrageForDisplay,
      diffArmatureValue
    );
    const demarrageDisplayDate =
      !isCoffrage || isPlanningLinkedCoffrage ? demarrageTravauxDate : null;
    const displayedDurations = resolveDisplayedDurations(
      typeDocText,
      duree1Value,
      duree2Value,
      duree3Value,
      {
        showPlanningLinkedCoffrageDuration2: isPlanningLinkedCoffrage,
      }
    );
    const durationEditMeta = resolveDurationEditMeta(
      typeDocText,
      bandEndDate,
      demarrageTravauxDate,
      {
        allowPlanningLinkedCoffrageDuration2: isPlanningLinkedCoffrage,
      }
    );
    const planningRowId = r[cfg.id] ?? null;
    const referenceReception = getReferenceReceptionSummary(
      planningRowId,
      referenceReceptionLookup
    );

    return {
      rowId: planningRowId,
      projectLink: projectLinkText,

      // Colonnes affichees
      id2: id2Text,
      groupe: groupeText,
      groupeKey: !(isNdc || isCoupes || isDemolition || isCustom) && groupeText ? groupeText.toLocaleLowerCase("fr") : "",
      zone: zoneText,
      zoneKey: zoneText ? zoneText.toLocaleLowerCase("fr") : "",
      groupCompositeKey: (isNdc || isCoupes || isDemolition || isCustom)
        ? ""
        : buildGroupCompositeKey(
            zoneText ? zoneText.toLocaleLowerCase("fr") : "",
            groupeText ? groupeText.toLocaleLowerCase("fr") : ""
          ),
      taches: tachesText,
      typeDoc: typeDocText,
      debut: fmtCellDate(bandStartDate),
      fin: fmtCellDate(bandEndDate),
      demarrage: fmtCellDate(demarrageDisplayDate),
      debutIso: fmtIsoCellDate(bandStartDate),
      finIso: fmtIsoCellDate(bandEndDate),
      demarrageIso: fmtIsoCellDate(demarrageDisplayDate),
      dureeDebutFin: displayedDurations.dureeDebutFin,
      dureeFinDemarrage: displayedDurations.dureeFinDemarrage,
      dureeDebutFinColumnKey: durationEditMeta.dureeDebutFinColumnKey,
      dureeDebutFinLeftDateColumnKey: durationEditMeta.dureeDebutFinLeftDateColumnKey,
      dureeDebutFinRightIso: durationEditMeta.dureeDebutFinRightIso,
      dureeDebutFinEditable: durationEditMeta.dureeDebutFinEditable,
      dureeFinDemarrageColumnKey: durationEditMeta.dureeFinDemarrageColumnKey,
      dureeFinDemarrageLeftDateColumnKey: durationEditMeta.dureeFinDemarrageLeftDateColumnKey,
      dureeFinDemarrageRightIso: durationEditMeta.dureeFinDemarrageRightIso,
      dureeFinDemarrageEditable: durationEditMeta.dureeFinDemarrageEditable,
      lignePlanning: lignePlanningText,
      hasPlanningLink: isPlanningLinkedCoffrage,

      // Valeurs numeriques de tri (robustes)
      id2Num: toNumber(id2Text),
      lignePlanningNum: toNumber(lignePlanningText),

      // Phases planning
      dateLimite: dateLimiteDate || dateLimiteValue,
      dateLimiteDate,
      duree1: duree1Value,

      diffCoffrage: diffCoffrageForDisplay,
      duree2: duree2Value,

      diffArmature: diffArmatureValue,
      duree3: duree3Value,

      demarragesTravaux: demarrageTravauxValue,
      demarragesTravauxDate: demarrageTravauxDate,
      indice: toText(r[cfg.indice]),
      targetIndice,
      service: toText(r[cfg.service]),
      dateCloture: formatPlanningCalendarDateIso(r[cfg.dateCloture]),
      dateClotureLabel: formatPlanningCalendarDateFr(r[cfg.dateCloture]),
      dateClotureColumnAvailable: Object.prototype.hasOwnProperty.call(
        r || {},
        cfg.dateCloture
      ),
      realise: (() => {
        const computedRealise = computePlanningRealiseValue(
          typeDocText,
          toText(r[cfg.indice]),
          targetIndice,
          r[cfg.dateCloture]
        );
        return String(computedRealise ?? 0);
      })(),
      // Retard calculé à l'affichage, comme le réalisé : la valeur enregistrée dans Retards
      // n'est réécrite que par une synchronisation (refusée en lecture seule, espacée
      // d'une minute), elle peut donc dater de la veille.
      retards: String(computePlanningRetardValue({
        typeDoc: typeDocText,
        indice: toText(r[cfg.indice]),
        targetIndice,
        currentRetard: r[cfg.retards],
        lignePlanningRaw: r[cfg.lignePlanning],
        diffCoffrageRaw: diffCoffrageValue,
        diffArmatureRaw: diffArmatureValue,
        demarrageRaw: demarrageTravauxValue,
        duree3Raw: duree3Value,
        dateRealiseRaw: r[cfg.dateRealise],
        dateClotureRaw: r[cfg.dateCloture],
      })),
      remarque: toText(r[cfg.remarque || "Remarque"]),
      referenceReception,
    };
  });

  // Catalogue de zones construit depuis toutes les lignes du projet,
  // y compris les lignes sans typeDoc utilisées comme marqueurs de zone.
  const zoneCatalog = new Map();
  allProjectRows.forEach((row) => {
    const zoneText = toText(row[cfg.zone]);
    const zoneKey = zoneText.toLocaleLowerCase("fr");
    if (!zoneCatalog.has(zoneKey)) {
      zoneCatalog.set(zoneKey, zoneText);
    }
  });
  // Complète avec les zones issues des lignes traitées (sécurité).
  rows.forEach((row) => {
    const zoneKey = String(row.zoneKey || "");
    if (!zoneCatalog.has(zoneKey)) {
      zoneCatalog.set(zoneKey, String(row.zone || ""));
    }
  });
  // Zones du projet créées depuis un autre service : elles ont leur bandeau,
  // vide tant qu'aucun document de ce service n'y est rangé.
  const knownZoneSoftKeys = new Set([...zoneCatalog.values()].map(toZoneSoftKey));
  (Array.isArray(sharedZones) ? sharedZones : []).forEach((zoneName) => {
    const zoneText = toText(zoneName);
    const softKey = toZoneSoftKey(zoneText);
    if (!softKey || knownZoneSoftKeys.has(softKey)) return;
    const zoneKey = zoneText.toLocaleLowerCase("fr");
    if (selectedZoneKey && zoneKey !== selectedZoneKey) return;
    knownZoneSoftKeys.add(softKey);
    zoneCatalog.set(zoneKey, zoneText);
  });
  // "Sans zone" toujours présente par défaut.
  if (!zoneCatalog.has("")) {
    zoneCatalog.set("", "");
  }

  const minArmatureDiffByGroup = new Map();
  rows.forEach((row) => {
    if (!row.groupCompositeKey || !isArmaturesTypeDoc(row.typeDoc)) return;
    const armatureDiffDate = parseDate(row.diffCoffrage);
    if (!armatureDiffDate) return;

    const existingMin = minArmatureDiffByGroup.get(row.groupCompositeKey);
    if (!existingMin || armatureDiffDate < existingMin) {
      minArmatureDiffByGroup.set(row.groupCompositeKey, armatureDiffDate);
    }
  });

  rows = rows.map((row) => {
    if (
      !row.groupCompositeKey ||
      !isCoffrageTypeDoc(row.typeDoc) ||
      row.hasPlanningLink
    ) {
      return row;
    }

    const resolvedDiffCoffrage = minArmatureDiffByGroup.get(row.groupCompositeKey);
    if (!resolvedDiffCoffrage) return row;

    const normalizedDiffCoffrage = new Date(resolvedDiffCoffrage);
    const normalizedDateLimite = resolveCoffrageDateLimiteDate(
      row.dateLimite,
      normalizedDiffCoffrage,
      row.duree1
    );
    const durationEditMeta = resolveDurationEditMeta(
      row.typeDoc,
      normalizedDiffCoffrage,
      parseDate(row.demarragesTravaux),
      {
        allowPlanningLinkedCoffrageDuration2: Boolean(row.hasPlanningLink),
      }
    );

    return {
      ...row,
      dateLimite: normalizedDateLimite || row.dateLimite,
      dateLimiteDate: normalizedDateLimite || row.dateLimiteDate,
      debut: fmtCellDate(normalizedDateLimite || row.dateLimiteDate),
      debutIso: fmtIsoCellDate(normalizedDateLimite || row.dateLimiteDate),
      diffCoffrage: normalizedDiffCoffrage,
      fin: fmtCellDate(normalizedDiffCoffrage),
      finIso: fmtIsoCellDate(normalizedDiffCoffrage),
      ...durationEditMeta,
    };
  });

  rows.sort(compareRowsChronologicalOrder);

  const groupedRows = new Map();
  const ungroupedRows = [];

  rows.forEach((row) => {
    if (!row.groupCompositeKey) {
      ungroupedRows.push(row);
      return;
    }

    if (!groupedRows.has(row.groupCompositeKey)) {
      groupedRows.set(row.groupCompositeKey, {
        zoneKey: row.zoneKey || "",
        zoneLabel: row.zone || "",
        groupeKey: row.groupeKey || "",
        groupeLabel: row.groupe || "",
        coffrage: [],
        armatures: [],
        others: [],
      });
    }

    const bucket = groupedRows.get(row.groupCompositeKey);
    if (isCoffrageTypeDoc(row.typeDoc)) {
      bucket.coffrage.push(row);
    } else if (isArmaturesTypeDoc(row.typeDoc)) {
      bucket.armatures.push(row);
    } else {
      bucket.others.push(row);
    }
  });

  const groupedEntries = [...groupedRows.values()].map((bucket) => {
    bucket.coffrage.sort(compareRowsChronologicalOrder);
    bucket.armatures.sort(compareArmaturesByDemarrageOrder);
    bucket.others.sort(compareRowsChronologicalOrder);

    const orderedRows = [...bucket.coffrage, ...bucket.armatures, ...bucket.others];
    const minDateLimite = getGroupMinDateLimite(orderedRows);

    return {
      zoneKey: bucket.zoneKey || "",
      zoneLabel: bucket.zoneLabel || "",
      groupeKey: bucket.groupeKey || "",
      groupeLabel: bucket.groupeLabel || "",
      minDateLimite,
      orderedRows,
    };
  });

  groupedEntries.sort((a, b) => {
    const zoneCmp = compareZoneKeys(a.zoneKey, b.zoneKey);
    if (zoneCmp !== 0) return zoneCmp;

    const chronoCmp = compareNullableDatesAsc(a.minDateLimite, b.minDateLimite);
    if (chronoCmp !== 0) return chronoCmp;

    const groupCmp = String(a.groupeLabel || a.groupeKey || "").localeCompare(
      String(b.groupeLabel || b.groupeKey || ""),
      "fr",
      { sensitivity: "base", numeric: true }
    );
    if (groupCmp !== 0) return groupCmp;

    const aFirst = a.orderedRows[0];
    const bFirst = b.orderedRows[0];
    if (aFirst && bFirst) {
      return compareRowsBaseOrder(aFirst, bFirst);
    }

    return 0;
  });

  ungroupedRows.sort((a, b) => {
    const zoneCmp = compareZoneKeys(a.zoneKey, b.zoneKey);
    if (zoneCmp !== 0) return zoneCmp;
    return compareRowsChronologicalOrder(a, b);
  });

  rows = [];
  groupedEntries.forEach((entry) => {
    rows.push(...entry.orderedRows);
  });
  rows.push(...ungroupedRows);

  const rowsByZone = new Map();
  rows.forEach((row) => {
    const zoneKey = String(row.zoneKey || "");
    if (!rowsByZone.has(zoneKey)) {
      rowsByZone.set(zoneKey, []);
    }
    rowsByZone.get(zoneKey).push(row);
  });

  for (const [zoneKey, zoneRows] of rowsByZone.entries()) {
    if (zoneCatalog.has(zoneKey)) continue;
    zoneCatalog.set(zoneKey, String(zoneRows?.[0]?.zone || ""));
  }

  const orderedZoneKeys = [...new Set([...zoneCatalog.keys(), ...rowsByZone.keys()])].sort(
    compareZoneKeys
  );

  // Groupes (zone + numéro) qui ont des armatures : leur coffrage les suit, il ne reçoit pas de
  // date de démarrage à lui. Même règle que le dépôt d'une tâche MS Project (zone requise).
  const armatureGroupKeys = new Set(
    rows
      .filter((row) => row.groupCompositeKey && isArmaturesTypeDoc(row.typeDoc))
      .map((row) => row.groupCompositeKey)
  );

  const groups = [];
  const items = [];
  let groupSortIndex = 0;
  let zoneHeaderIndex = 0;
  let fallbackRowIndex = 0;

  const appendPlanningRow = (row) => {
    const rowFallbackIndex = fallbackRowIndex++;
    const groupId = `g-${row.rowId ?? `${row.id2 || "x"}-${row.lignePlanning || "x"}-${rowFallbackIndex}`}`;
    const realiseValue =
      toNumber(row.realise) ?? computePlanningRealiseValue(row.typeDoc, row.indice, row.targetIndice);
    const followsArmatures =
      isCoffrageTypeDoc(row.typeDoc) &&
      Boolean(row.zoneKey) &&
      armatureGroupKeys.has(row.groupCompositeKey);
    // Les types auxquels la frise dessine une barre (voir plus bas) : les seuls qui ont un démarrage.
    const isDrawnType =
      isCoffrageTypeDoc(row.typeDoc) ||
      isArmaturesTypeDoc(row.typeDoc) ||
      isNdcTypeDoc(row.typeDoc) ||
      isCoupesTypeDoc(row.typeDoc) ||
      isDemolitionTypeDoc(row.typeDoc) ||
      isCustomTypeDoc(row.typeDoc);

    // Groupe avec champs de tri explicites (pour vis-timeline)
    groups.push({
      id: groupId,
      rowId: row.rowId,
      isZoneHeader: false,
      className: "planning-row-group",
      content: buildGroupContent(row),
      projectLabel: row.projectLink ?? "",
      id2Label: row.id2 ?? "",
      tachesLabel: row.taches ?? "",
      typeDocLabel: row.typeDoc ?? "",
      serviceLabel: row.service ?? "",
      groupeLabel: row.groupe ?? "",
      zoneLabel: row.zone ?? "",
      debutLabel: row.debut ?? "",
      debutIso: row.debutIso ?? "",
      dureeDebutFinLabel: row.dureeDebutFin ?? "",
      dureeDebutFinColumnKey: row.dureeDebutFinColumnKey ?? "",
      dureeDebutFinLeftDateColumnKey: row.dureeDebutFinLeftDateColumnKey ?? "",
      dureeDebutFinRightIso: row.dureeDebutFinRightIso ?? "",
      dureeDebutFinEditable: Boolean(row.dureeDebutFinEditable),
      finLabel: row.fin ?? "",
      finIso: row.finIso ?? "",
      dureeFinDemarrageLabel: row.dureeFinDemarrage ?? "",
      dureeFinDemarrageColumnKey: row.dureeFinDemarrageColumnKey ?? "",
      dureeFinDemarrageLeftDateColumnKey: row.dureeFinDemarrageLeftDateColumnKey ?? "",
      dureeFinDemarrageRightIso: row.dureeFinDemarrageRightIso ?? "",
      dureeFinDemarrageEditable: Boolean(row.dureeFinDemarrageEditable),
      demarrageLabel: row.demarrage ?? "",
      demarrageIso: row.demarrageIso ?? "",
      // La date de démarrage peut-elle être saisie à la main sur cette ligne ? Pas sur un coffrage
      // qui suit les armatures de son groupe, ni sur un type que la frise ne sait pas dessiner.
      demarrageFollowsArmatures: followsArmatures,
      demarrageEditable: isDrawnType && !followsArmatures,
      lignePlanningLabel: row.lignePlanning ?? "",
      indiceLabel: row.indice ?? "",
      realiseLabel: row.realise ?? "",
      dateClotureIso: row.dateCloture ?? "",
      dateClotureLabel: row.dateClotureLabel ?? "",
      dateClotureColumnAvailable: Boolean(row.dateClotureColumnAvailable),
      retardsLabel: row.retards ?? "",
      remarqueLabel: row.remarque ?? "",

      // Champs de tri explicites (plus fiable que meta uniquement)
      sortIndex: groupSortIndex++,
      sortLignePlanning: row.lignePlanningNum ?? Number.MAX_SAFE_INTEGER,
      sortID2: row.id2Num ?? Number.MAX_SAFE_INTEGER,

      // On garde meta pour debug / usages futurs
      meta: row,
    });

    if (isCoffrageTypeDoc(row.typeDoc)) {
      // COFFRAGE : Date_limite -> Diff_coffrage
      const pCoffrage = createVisualRangeBetweenDates(
        row.dateLimite,
        row.diffCoffrage,
        row.demarragesTravaux
      );
      if (pCoffrage) {
        const coffrageClassName = buildPhaseClassName("phase-coffrage", realiseValue);
        items.push(
          ...createSplitPhaseItems({
            itemIdBase: `${groupId}-p-coffrage`,
            groupId,
            start: pCoffrage.start,
            end: pCoffrage.end,
            businessStart: pCoffrage.businessStart,
            businessEnd: pCoffrage.businessEnd,
            label: "Coffrage",
            className: coffrageClassName,
            style: buildRetardPhaseStyle(coffrageClassName, realiseValue, row.retards),
            pastStyle: buildRetardPhaseStyle(
              `${coffrageClassName} phase-past`,
              realiseValue,
              row.retards
            ),
            title: `
              <b>${escapeHtml(row.taches || "Tache")}</b><br>
              Coffrage<br>
              Date limite : ${fmtDate(pCoffrage.businessStart)} (${fmtDateIso(pCoffrage.businessStart)})<br>
              Diff coffrage : ${fmtDate(pCoffrage.businessEnd)} (${fmtDateIso(pCoffrage.businessEnd)})
            `,
          })
        );
      }
    } else if (isArmaturesTypeDoc(row.typeDoc)) {
      // ARMATURES : Diff_coffrage -> Diff_armature
      const pArmature = createVisualRangeBetweenDates(
        row.diffCoffrage,
        row.diffArmature,
        row.demarragesTravaux
      );
      if (pArmature) {
        const armatureClassName = buildPhaseClassName("phase-armature", realiseValue);
        items.push(
          ...createSplitPhaseItems({
            itemIdBase: `${groupId}-p-armature`,
            groupId,
            start: pArmature.start,
            end: pArmature.end,
            businessStart: pArmature.businessStart,
            businessEnd: pArmature.businessEnd,
            label: "Armature",
            className: armatureClassName,
            style: buildRetardPhaseStyle(armatureClassName, realiseValue, row.retards),
            pastStyle: buildRetardPhaseStyle(
              `${armatureClassName} phase-past`,
              realiseValue,
              row.retards
            ),
            title: `
              <b>${escapeHtml(row.taches || "Tache")}</b><br>
              Armature<br>
              Diff coffrage : ${fmtDate(pArmature.businessStart)} (${fmtDateIso(pArmature.businessStart)})<br>
              Diff armature : ${fmtDate(pArmature.businessEnd)} (${fmtDateIso(pArmature.businessEnd)})
            `,
          })
        );
      }
    } else if (isNdcTypeDoc(row.typeDoc)) {
      // NDC : Date_limite -> Diff_coffrage, sans logique de groupe.
      const pNdc = createVisualRangeBetweenDates(
        row.dateLimite,
        row.diffCoffrage,
        row.demarragesTravaux
      );
      if (pNdc) {
        const ndcClassName = buildPhaseClassName("phase-ndc", realiseValue);
        items.push(
          ...createSplitPhaseItems({
            itemIdBase: `${groupId}-p-ndc`,
            groupId,
            start: pNdc.start,
            end: pNdc.end,
            businessStart: pNdc.businessStart,
            businessEnd: pNdc.businessEnd,
            label: "NDC",
            className: ndcClassName,
            style: buildRetardPhaseStyle(ndcClassName, realiseValue, row.retards),
            pastStyle: buildRetardPhaseStyle(
              `${ndcClassName} phase-past`,
              realiseValue,
              row.retards
            ),
            title: `
              <b>${escapeHtml(row.taches || "Tache")}</b><br>
              NDC<br>
              Date limite : ${fmtDate(pNdc.businessStart)} (${fmtDateIso(pNdc.businessStart)})<br>
              Diff coffrage : ${fmtDate(pNdc.businessEnd)} (${fmtDateIso(pNdc.businessEnd)})
            `,
          })
        );
      }
    } else if (isCoupesTypeDoc(row.typeDoc)) {
      // COUPES : Date_limite -> Diff_coffrage, sans logique de groupe.
      const pCoupes = createVisualRangeBetweenDates(
        row.dateLimite,
        row.diffCoffrage,
        row.demarragesTravaux
      );
      if (pCoupes) {
        const coupesClassName = buildPhaseClassName("phase-coupes", realiseValue);
        items.push(
          ...createSplitPhaseItems({
            itemIdBase: `${groupId}-p-coupes`,
            groupId,
            start: pCoupes.start,
            end: pCoupes.end,
            businessStart: pCoupes.businessStart,
            businessEnd: pCoupes.businessEnd,
            label: "COUPES",
            className: coupesClassName,
            style: buildRetardPhaseStyle(coupesClassName, realiseValue, row.retards),
            pastStyle: buildRetardPhaseStyle(
              `${coupesClassName} phase-past`,
              realiseValue,
              row.retards
            ),
            title: `
              <b>${escapeHtml(row.taches || "Tache")}</b><br>
              COUPES<br>
              Date limite : ${fmtDate(pCoupes.businessStart)} (${fmtDateIso(pCoupes.businessStart)})<br>
              Diff coffrage : ${fmtDate(pCoupes.businessEnd)} (${fmtDateIso(pCoupes.businessEnd)})
            `,
          })
        );
      }
    } else if (isDemolitionTypeDoc(row.typeDoc)) {
      // DÉMOLITION : Date_limite -> Diff_coffrage, sans logique de groupe.
      const pDemolition = createVisualRangeBetweenDates(
        row.dateLimite,
        row.diffCoffrage,
        row.demarragesTravaux
      );
      if (pDemolition) {
        const demolitionClassName = buildPhaseClassName("phase-demolition", realiseValue);
        items.push(
          ...createSplitPhaseItems({
            itemIdBase: `${groupId}-p-demolition`,
            groupId,
            start: pDemolition.start,
            end: pDemolition.end,
            businessStart: pDemolition.businessStart,
            businessEnd: pDemolition.businessEnd,
            label: "DÉMOLITION",
            className: demolitionClassName,
            style: buildRetardPhaseStyle(demolitionClassName, realiseValue, row.retards),
            pastStyle: buildRetardPhaseStyle(
              `${demolitionClassName} phase-past`,
              realiseValue,
              row.retards
            ),
            title: `
              <b>${escapeHtml(row.taches || "Tache")}</b><br>
              DÉMOLITION<br>
              Date limite : ${fmtDate(pDemolition.businessStart)} (${fmtDateIso(pDemolition.businessStart)})<br>
              Diff coffrage : ${fmtDate(pDemolition.businessEnd)} (${fmtDateIso(pDemolition.businessEnd)})
            `,
          })
        );
      }
    } else if (isCustomTypeDoc(row.typeDoc)) {
      const genericPhase = createVisualRangeBetweenDates(
        row.dateLimite,
        row.diffCoffrage,
        row.demarragesTravaux
      );
      if (genericPhase) {
        const genericLabel = toText(row.typeDoc) || "Type personnalisé";
        const genericClassName = buildPhaseClassName("phase-generic", realiseValue);
        items.push(
          ...createSplitPhaseItems({
            itemIdBase: `${groupId}-p-generic`,
            groupId,
            start: genericPhase.start,
            end: genericPhase.end,
            businessStart: genericPhase.businessStart,
            businessEnd: genericPhase.businessEnd,
            label: genericLabel,
            className: genericClassName,
            style: buildRetardPhaseStyle(genericClassName, realiseValue, row.retards),
            pastStyle: buildRetardPhaseStyle(
              `${genericClassName} phase-past`,
              realiseValue,
              row.retards
            ),
            title: `
              <b>${escapeHtml(row.taches || "Tache")}</b><br>
              ${escapeHtml(genericLabel)}<br>
              Date limite : ${fmtDate(genericPhase.businessStart)} (${fmtDateIso(genericPhase.businessStart)})<br>
              Diff coffrage : ${fmtDate(genericPhase.businessEnd)} (${fmtDateIso(genericPhase.businessEnd)})
            `,
          })
        );
      }
    }

    const referenceReceptionItem = createReferenceReceptionPhaseItem({
      groupId,
      row,
      summary: row.referenceReception,
    });
    if (referenceReceptionItem) {
      items.push(referenceReceptionItem);
    }

    // Debut des travaux :
    // - ARMATURES : toujours visible
    // - COFFRAGE : visible seulement pour les coffrages individuels
    //   qui conservent encore leur lien direct avec MS Project
    const demarrageTravauxDate = parseDate(row.demarragesTravaux);
    const shouldShowDemarragePhase =
      demarrageTravauxDate &&
      (
        !isCoffrageTypeDoc(row.typeDoc) ||
        Boolean(row.hasPlanningLink)
      );
    if (shouldShowDemarragePhase) {
      const demarrageTravauxEnd = addDays(demarrageTravauxDate, 1);
      items.push(
        createPhaseItem({
          itemId: `${groupId}-demarrage`,
          groupId,
          start: demarrageTravauxDate,
          end: demarrageTravauxEnd,
          label: "",
          className: "phase-demarrage",
          title: `
            <b>${escapeHtml(row.taches || "Tache")}</b><br>
            Debut des travaux<br>
            ${fmtDate(demarrageTravauxDate)} (${fmtDateIso(demarrageTravauxDate)})
          `,
        })
      );
    }

    // Pas de barre "Retard" dans la timeline: affichage en colonne dédiée.
  };

  orderedZoneKeys.forEach((zoneKey) => {
    const zoneRows = rowsByZone.get(zoneKey) || [];
    const zoneLabel = String(zoneCatalog.get(zoneKey) ?? zoneRows?.[0]?.zone ?? "");
    const zoneHeaderId = `zone-${zoneHeaderIndex}-${zoneKey || "sans-zone"}`;
    zoneHeaderIndex += 1;

    groups.push({
      id: zoneHeaderId,
      rowId: null,
      isZoneHeader: true,
      zoneLabel,
      zoneHeaderLabel: formatZoneHeaderLabel(zoneLabel),
      className: "zone-header-group",
      sortIndex: groupSortIndex++,
      sortLignePlanning: Number.MIN_SAFE_INTEGER,
      sortID2: Number.MIN_SAFE_INTEGER,
      meta: {
        isZoneHeader: true,
        zoneKey,
        zoneLabel,
      },
    });

    items.push({
      id: `${zoneHeaderId}-bg`,
      group: zoneHeaderId,
      start: new Date(new Date().getFullYear() - 5, 0, 1),
      end: new Date(new Date().getFullYear() + 15, 11, 31),
      type: "background",
      className: "zone-header-fill",
      content: "",
    });

    zoneRows.forEach((row) => {
      appendPlanningRow(row);
    });
  });

  return {
    groups,
    items,
    rowCount: rows.length || orderedZoneKeys.length,
    dateBounds: getTimelineItemsDateBounds(items) || getTimelineRowsDateBounds(rows),
    firstRowFirstSegment: getFirstRowFirstSegment(groups, items),
  };
}
