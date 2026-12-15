// Grist fetch + TimeSegment CRUD for planning-synchro.
// Ported from `gestion-depenses2/assets/js/services/gristService.js`
// (getGrist, normalizeFetchTableResult, normalizeColumnName, resolveColumnId,
// getAvailableColumnIds, fetchTableRaw, fetchTableRows, initGrist,
// createTimeSegment, updateTimeSegment, removeTimeSegment, applyActions,
// ~lines 1-146, 253-258, 311-320, 563-693) trimmed to what planning-synchro
// needs (no timeReal / timesheet / budget tables). `toReferenceId` is not
// available in this widget's utils, so it is ported locally (verbatim from
// gestion-depenses2/assets/js/utils/format.js ~lines 29-58) rather than
// imported across widget folders.
//
// `normalizeFetchTableResult` and `resolveColumnId` are pure (no top-level
// window/DOM access) and are exported for unit testing under `node --test`.
// The rest of the module only touches `window.grist` inside function bodies
// (via `getGrist()`), so the module still imports cleanly in Node.

import { APP_CONFIG } from "../config.js";
import { toText } from "../utils/dates.js";
import { toFiniteNumber } from "../utils/format.js";
import { isoToGristDate } from "../top/manualDates.js";
import { toGristMonthValue, getMonthBusinessDays } from "../utils/monthSegments.js";

const resolvedColumnCache = new Map();

const TIME_SEGMENT_COLUMN_ALIASES = {
  id: ["id"],
  projectNumber: ["NumeroProjet", "Numero_Projet", "Project_Number", "ProjectNumber"],
  name: ["Name", "Nom", "Worker_Name", "Team_Member_Name"],
  mois: ["Mois", "Month"],
  startDate: ["Start_At", "Start_Date", "StartAt", "StartDate", "Start"],
  endDate: ["End_At", "End_Date", "EndAt", "EndDate", "End"],
  allocationDays: [
    "Allocation_Days",
    "AllocationDays",
    "Allocation",
    "Days",
  ],
  effectif: ["Effectif"],
  label: ["Label", "Title"],
  service: ["Service"],
};

function getActiveService() {
  if (typeof globalThis === "undefined") return "Structure";
  return globalThis.GristServiceContext?.getService?.()
    || globalThis.GristServiceContextCore?.normalizeService?.(
      globalThis.localStorage?.getItem("grist.selected-service")
    )
    || "Structure";
}

function toReferenceId(value) {
  if (value == null || value === "") return null;

  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }

  if (typeof value === "string") {
    const numeric = Number(value.trim());
    return Number.isInteger(numeric) ? numeric : null;
  }

  if (Array.isArray(value) && value.length > 0) {
    return toReferenceId(value[0]);
  }

  if (typeof value === "object") {
    if (Object.prototype.hasOwnProperty.call(value, "id")) {
      return toReferenceId(value.id);
    }
    if (Object.prototype.hasOwnProperty.call(value, "rowId")) {
      return toReferenceId(value.rowId);
    }
    if (Object.prototype.hasOwnProperty.call(value, "value")) {
      return toReferenceId(value.value);
    }
  }

  return null;
}

function getGrist() {
  if (window.grist) {
    return window.grist;
  }
  try {
    if (window.parent && window.parent !== window && window.parent.grist) {
      return window.parent.grist;
    }
  } catch (_error) {
    // Ignore cross-context access issues and fallback to local window.
  }

  throw new Error("API Grist introuvable (window.grist).");
}

export function normalizeFetchTableResult(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.records)) return raw.records;

  if (typeof raw === "object") {
    const keys = Object.keys(raw);
    if (!keys.length) return [];

    const maxLen = Math.max(
      ...keys.map((key) => (Array.isArray(raw[key]) ? raw[key].length : 0))
    );

    if (maxLen <= 0) return [];

    const rows = [];
    for (let index = 0; index < maxLen; index += 1) {
      const row = {};
      for (const key of keys) {
        row[key] = Array.isArray(raw[key]) ? raw[key][index] : undefined;
      }
      rows.push(row);
    }
    return rows;
  }

  return [];
}

function normalizeColumnName(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function resolveColumnId(availableColumns, requestedColumnId, aliases = []) {
  const allCandidates = [requestedColumnId, ...aliases].filter(Boolean);
  const directMatch = allCandidates.find((candidate) =>
    availableColumns.includes(candidate)
  );
  if (directMatch) {
    return directMatch;
  }

  const normalizedAvailable = new Map(
    availableColumns.map((columnId) => [normalizeColumnName(columnId), columnId])
  );

  for (const candidate of allCandidates) {
    const normalizedCandidate = normalizeColumnName(candidate);
    if (normalizedAvailable.has(normalizedCandidate)) {
      return normalizedAvailable.get(normalizedCandidate);
    }
  }

  return requestedColumnId;
}

function getAvailableColumnIds(raw) {
  if (Array.isArray(raw)) {
    return raw.length > 0 && typeof raw[0] === "object" && raw[0] != null
      ? Object.keys(raw[0])
      : [];
  }

  if (raw && typeof raw === "object") {
    return Object.keys(raw);
  }

  return [];
}

async function fetchTableRaw(tableName, options = undefined) {
  const grist = getGrist();
  if (!grist.docApi || typeof grist.docApi.fetchTable !== "function") {
    throw new Error("grist.docApi.fetchTable(...) indisponible.");
  }

  // Les options sont celles du wrapper de contexte partage, pas de l'API RPC
  // Grist native (ni du mock de dev/harness.html), qui n'acceptent que le nom de
  // table : leur passer un second argument serait au mieux ignore.
  return options && grist.docApi.__serviceContextPatched
    ? grist.docApi.fetchTable(tableName, options)
    : grist.docApi.fetchTable(tableName);
}

export async function fetchTableRows(tableName, options = undefined) {
  const raw = await fetchTableRaw(tableName, options);
  return normalizeFetchTableResult(raw);
}

async function getResolvedColumns(tableName, configuredColumns, aliasesByKey = {}) {
  const cacheKey = tableName;
  if (resolvedColumnCache.has(cacheKey)) {
    return resolvedColumnCache.get(cacheKey);
  }

  const raw = await fetchTableRaw(cacheKey);
  const availableColumns = getAvailableColumnIds(raw);

  const resolved = Object.fromEntries(
    Object.entries(configuredColumns).map(([key, requestedColumnId]) => [
      key,
      resolveColumnId(
        availableColumns,
        requestedColumnId,
        aliasesByKey[key] || []
      ),
    ])
  );

  resolvedColumnCache.set(cacheKey, resolved);
  return resolved;
}

async function getResolvedTimeSegmentColumns() {
  return getResolvedColumns(
    APP_CONFIG.grist.tables.timeSegment,
    APP_CONFIG.grist.columns.timeSegment,
    TIME_SEGMENT_COLUMN_ALIASES
  );
}

function setTimeSegmentLabelField(fields, columns, label) {
  if (
    !columns.label ||
    columns.label === columns.name ||
    columns.label === columns.projectNumber ||
    Object.prototype.hasOwnProperty.call(fields, columns.label)
  ) {
    return;
  }

  fields[columns.label] = label;
}

export function initGrist() {
  const grist = getGrist();
  if (typeof grist.ready === "function") {
    grist.ready({ requiredAccess: "full" });
  }
}

export async function applyActions(actions) {
  if (!Array.isArray(actions) || !actions.length) return;

  const grist = getGrist();
  if (!grist.docApi || typeof grist.docApi.applyUserActions !== "function") {
    throw new Error("grist.docApi.applyUserActions(...) indisponible.");
  }

  return grist.docApi.applyUserActions(actions);
}

// Grist maps `Time-Out` (hyphen) to a `Time_Out` table id; some docs also use
// `TimeOut`. Try each id in turn and keep the first that fetches without error.
async function resolveTimeOutTableId() {
  for (const id of ["Time-Out", "Time_Out", "TimeOut"]) {
    try {
      await fetchTableRows(id);
      return id;
    } catch (_e) {
      // next
    }
  }
  return "Time-Out";
}

// Charge Planning_Projet (filtre par NomProjet), TimeSegment + ProjectTeam
// (filtres par NumeroProjet) pour un projet donne. Team + Time-Out sont
// recuperes globalement (non filtres) pour construire l'index d'absences.
// `only` : relecture EN PLACE du pane bas (main.js, reloadChargeFromGrist), qui
// n'a besoin que des tables annoncees modifiees : `{ planning, timeSegment }`.
// Une table non demandee n'est pas relue et vaut null dans la reponse ;
// ProjectTeam, Team et Time-Out, dont ce chemin ne se sert pas, ne le sont
// jamais. Avant, chaque segment modifie (ici ou ailleurs) relisait les six
// tables, dont Planning_Projet, la plus grosse du widget. Sans `only` (chargement
// d'un projet) : tout, comme avant.
export async function fetchProjectData({ name, number }, { only = null } = {}) {
  const t = APP_CONFIG.grist.tables;
  const readPlanning = !only || Boolean(only.planning);
  const readTimeSegment = !only || Boolean(only.timeSegment);
  const readPeople = !only;
  const timeOutTableId = readPeople ? await resolveTimeOutTableId() : null;
  const [
    planningRows,
    timeSegmentRows,
    allTimeSegmentRows,
    projectTeamRows,
    teamRows,
    timeOutRows,
  ] = await Promise.all([
    readPlanning ? fetchTableRows(t.planningProject).catch(() => []) : null,
    readTimeSegment ? fetchTableRows(t.timeSegment).catch(() => []) : null,
    // Lecture NON FILTREE, pour la seule barre de charge mensuelle de la fenetre
    // segment (voir le commentaire d'`allTimeSegmentRows` plus bas). La lecture
    // ordinaire ci-dessus reste filtree projet + service : c'est elle qui
    // alimente la vue projet, et le pane bas ne doit rien montrer d'autre.
    readTimeSegment ? fetchTableRows(t.timeSegment, { fullTable: true }).catch(() => null) : null,
    readPeople ? fetchTableRows(t.projectTeam).catch(() => []) : null,
    readPeople ? fetchTableRows(t.team).catch(() => []) : null,
    readPeople ? fetchTableRows(timeOutTableId).catch(() => []) : null,
  ]);
  const pc = APP_CONFIG.grist.columns;
  const projectTimeSegmentRows = readTimeSegment
    ? timeSegmentRows.filter((r) => String(r?.[pc.timeSegment.projectNumber] ?? "").trim() === String(number).trim())
    : null;
  return {
    planningRows: readPlanning
      ? planningRows.filter((r) => String(r?.[pc.planningProject.projectName] ?? "").trim() === name)
      : null,
    timeSegmentRows: projectTimeSegmentRows,
    projectTeamRows: readPeople
      ? projectTeamRows.filter((r) => String(r?.[pc.projectTeam.projectNumber] ?? "").trim() === String(number).trim())
      : null,
    // Lignes TimeSegment BRUTES, tous projets et tous SERVICES confondus. Deux
    // filtres les perdaient : celui par projet fait ici meme, et — beaucoup moins
    // visible — celui que shared/grist-service-context.js applique d'office a
    // TimeSegment (politique REST_PROJECT_SERVICE), qui restreignait la lecture
    // au projet ET au service courants avant meme que ce fichier ne voie une
    // ligne. D'ou la lecture `{ fullTable: true }` dediee ci-dessus.
    //
    // La barre de charge mensuelle de la fenetre segment raisonne sur la
    // PERSONNE, pas sur le projet affiche : une personne a 5 jours ailleurs est
    // deja a 5 jours pris, que cet ailleurs soit un autre projet ou un autre
    // service. Le tri (mois, nom, segment edite) est le travail de
    // utils/monthLoad.js.
    //
    // Repli : lecture complete en echec -> les lignes du projet, comme avant. La
    // barre sous-estime alors la charge, mais la fenetre s'ouvre quand meme.
    allTimeSegmentRows: allTimeSegmentRows || timeSegmentRows,
    // Team + Time-Out are global (unfiltered): buildAbsenceIndex maps them per-worker.
    teamRows,
    timeOutRows,
  };
}

export async function createTimeSegment({
  projectNumber,
  name,
  monthKey,
  effectif,
  label = "",
}) {
  const tableName = APP_CONFIG.grist.tables.timeSegment;
  const columns = await getResolvedTimeSegmentColumns();
  const normalizedProjectNumber = toText(projectNumber);
  const normalizedName = toText(name);
  const monthValue = toGristMonthValue(monthKey);

  if (!normalizedProjectNumber || !normalizedName || monthValue == null) {
    throw new Error("Segment invalide : numero projet, nom ou mois manquant.");
  }

  const fields = Object.fromEntries(
    Object.entries({
      [columns.projectNumber]: normalizedProjectNumber,
      [columns.name]: normalizedName,
      [columns.mois]: monthValue,
      // Denormalise : ecrit pour la lisibilite de la grille Grist, jamais relu.
      [columns.allocationDays]: getMonthBusinessDays(monthKey),
      [columns.effectif]: toFiniteNumber(effectif, 0),
      [columns.service]: getActiveService(),
    }).filter(([, value]) => value !== undefined)
  );
  if (toText(label)) {
    setTimeSegmentLabelField(fields, columns, label);
  }

  const result = await applyActions([
    [
      "AddRecord",
      tableName,
      null,
      fields,
    ],
  ]);

  return result?.retValues?.[0] ?? null;
}

export async function updateTimeSegment({
  segmentId,
  projectNumber,
  name,
  monthKey,
  effectif,
  label,
}) {
  const normalizedId = toReferenceId(segmentId);
  if (!normalizedId) {
    throw new Error("Segment invalide : id manquant.");
  }

  const columns = await getResolvedTimeSegmentColumns();
  const fields = {};

  if (projectNumber != null) {
    const normalizedProjectNumber = toText(projectNumber);
    if (!normalizedProjectNumber) {
      throw new Error("Numero projet invalide pour la mise a jour du segment.");
    }
    fields[columns.projectNumber] = normalizedProjectNumber;
  }

  if (name != null) {
    const normalizedName = toText(name);
    if (!normalizedName) {
      throw new Error("Nom invalide pour la mise a jour du segment.");
    }
    fields[columns.name] = normalizedName;
  }

  if (monthKey != null) {
    const monthValue = toGristMonthValue(monthKey);
    if (monthValue == null) {
      throw new Error("Mois invalide pour la mise a jour du segment.");
    }
    fields[columns.mois] = monthValue;
    fields[columns.allocationDays] = getMonthBusinessDays(monthKey);
  }

  if (effectif !== undefined) {
    fields[columns.effectif] =
      effectif === "" ? "" : toFiniteNumber(effectif, 0);
  }

  if (label != null) {
    setTimeSegmentLabelField(fields, columns, label);
  }

  if (!Object.keys(fields).length) {
    return;
  }

  await applyActions([
    ["UpdateRecord", APP_CONFIG.grist.tables.timeSegment, normalizedId, fields],
  ]);
}

// Ecriture des trois colonnes de duree (Duree_Projet / Duree_Zone /
// Duree_Force) sur Planning_Projet, a partir des `writes` collectes par
// bottom/chargeAssignModal.js::collectChargeWrites.
//
// Premiere ecriture de ce widget hors TimeSegment. La couche partagee valide
// chaque ligne mutee (shared/grist-service-context.js -> rowMatchesContext) :
// pour Planning_Projet elle exige que le Service de la ligne corresponde au
// service courant, que NomProjet figure parmi les noms du projet selectionne,
// et qu'un numero de projet soit selectionne. Les trois sont vraies ici — mais
// un refus ne se verrait qu'a l'enregistrement, en production, d'ou le test
// « updatePlanningDurations : le lot traverse la couche de contexte partagee »
// (tests/gristService.test.mjs), qui fait passer le lot REEL produit ici par
// les VRAIES fonctions du module partage (core.isProtectedMutationAction,
// core.rowMatchesContext, core.transformActions), et non par un bouchon.
// Ce test fixe aussi ce que la couche AJOUTE au passage — elle complete chaque
// UpdateRecord de Planning_Projet avec Service et NomProjet — pour qu'une
// evolution du contrat partage se voie ici plutot qu'en production.
//
// UN SEUL applyUserActions : assigner Duree_Projet au COFFRAGE d'un projet
// reel touche 112 lignes, et un lot par ligne declencherait 112
// rafraichissements via le relais de synchronisation inter-widgets.
//
// FUSION PAR recordId (et non plusieurs UpdateRecord successifs pour la meme
// ligne) : collectChargeWrites peut emettre plusieurs entrees pour LA MEME
// ligne quand l'utilisateur touche le type, la zone ET le document d'une
// meme ligne dans la meme session de la fenetre — chacune portant une colonne
// differente. Une seule UpdateRecord par ligne, champs fusionnes, evite de
// dependre d'un ordre d'application de plusieurs actions visant la meme ligne
// dans un seul lot, que rien ne garantit cote Grist ; l'oublier perdrait
// silencieusement l'une des editions de l'utilisateur.
//
// Validation de CHAQUE id AVANT de construire les actions : un id invalide
// fait echouer la fonction avant le moindre appel a applyActions — il n'y a
// pas de transaction a annuler, donc aucune ecriture partielle ne doit partir.
export async function updatePlanningDurations(writes) {
  const list = Array.isArray(writes) ? writes : [];

  const fieldsById = new Map();
  const order = [];
  for (const write of list) {
    const recordId = toReferenceId(write?.recordId);
    if (!recordId) {
      throw new Error("Ligne de planning invalide : id manquant.");
    }
    if (!fieldsById.has(recordId)) {
      fieldsById.set(recordId, {});
      order.push(recordId);
    }
    Object.assign(fieldsById.get(recordId), write?.fields || {});
  }

  const actions = order.map((recordId) => [
    "UpdateRecord",
    APP_CONFIG.grist.tables.planningProject,
    recordId,
    fieldsById.get(recordId),
  ]);

  if (!actions.length) return;
  await applyActions(actions);
}

// Reglages de lissage (Projets2.Lissage, texte JSON — cf. top/smoothingSettings.js).
// Relit la table Projets2 a chaque appel (l'instantane du demarrage n'est jamais
// reconstruit) et renvoie la ligne d'id demande, ou null si elle est absente.
//
// `fresh: true` contourne les DEUX caches du fetchTable patche par
// shared/grist-service-context.js : celui des tables de contexte (30 s, chemin
// REST) et celui des lectures brutes (45 s, chemin de repli : Projets2 est une
// table d'acces). Ces caches ne sont vides que par NOS ecritures : sans cette
// option, l'entree qu'un collegue vient d'enregistrer n'apparaitrait pas, et
// l'ecriture suivante l'effacerait. Les options ne partent que vers la couche
// partagee (cf. fetchTableRaw) ; l'API native et le mock les ignorent.
export async function fetchProjectRow(projectId, { fresh = false } = {}) {
  const id = toReferenceId(projectId);
  if (!id) return null;
  const rows = await fetchTableRows(
    APP_CONFIG.grist.tables.projects,
    fresh ? { forceRefresh: true, forceRawRefresh: true } : undefined
  );
  return rows.find((row) => Number(row.id) === id) || null;
}

// Ecrit la colonne Lissage de la ligne projet ET, le cas echeant, les dates
// manuelles modifiees (Planning_Projet.Date_Manuel_Lissage) en UN SEUL
// applyUserActions : un enregistrement ne doit pas laisser les reglages et les
// dates dans deux etats differents, et un lot unique ne declenche qu'un
// rafraichissement via le relais de synchronisation inter-widgets.
//
// `manualWrites` = [{ rowId, iso | null }] (cf. top/manualDates.js::
// diffManualDates) ; iso est converti en secondes UTC (isoToGristDate), null
// efface la cellule. Sans ecriture manuelle (defaut), le lot reste l'unique
// UpdateRecord de Projets2, aucune autre colonne.
//
// Ordre du lot : Projets2 d'abord, puis une UpdateRecord par ligne de
// planning. La couche partagee valide chaque ligne mutee et complete les
// UpdateRecord de Planning_Projet (Service, NomProjet), cf. le test
// « updateProjectSmoothing : le lot traverse la couche de contexte partagee ».
//
// Validation de CHAQUE id et de CHAQUE date AVANT de construire les actions :
// un id (projet ou ligne) ou une date invalide fait echouer la fonction avant
// tout appel a applyActions — aucune ecriture partielle ne doit partir.
export async function updateProjectSmoothing(projectId, value, manualWrites = []) {
  const id = toReferenceId(projectId);
  if (!id || id < 1) {
    throw new Error("Projet invalide : id manquant.");
  }

  const manualColumn = APP_CONFIG.grist.columns.planningProject.manualSmoothingDate;
  const manualActions = (Array.isArray(manualWrites) ? manualWrites : []).map((write) => {
    const rowId = toReferenceId(write?.rowId);
    if (!rowId || rowId < 1) {
      throw new Error("Ligne de planning invalide : id manquant.");
    }
    const hasDate = write?.iso !== null && write?.iso !== undefined && write?.iso !== "";
    const seconds = hasDate ? isoToGristDate(write.iso) : null;
    if (hasDate && seconds === null) {
      throw new Error("Date manuelle invalide.");
    }
    return [
      "UpdateRecord",
      APP_CONFIG.grist.tables.planningProject,
      rowId,
      { [manualColumn]: seconds },
    ];
  });

  await applyActions([
    [
      "UpdateRecord",
      APP_CONFIG.grist.tables.projects,
      id,
      { [APP_CONFIG.grist.columns.projects.lissage]: String(value ?? "") },
    ],
    ...manualActions,
  ]);
}

export async function removeTimeSegment(segmentId) {
  const normalizedId = toReferenceId(segmentId);
  if (!normalizedId) return;

  await applyActions([
    ["RemoveRecord", APP_CONFIG.grist.tables.timeSegment, normalizedId],
  ]);
}
