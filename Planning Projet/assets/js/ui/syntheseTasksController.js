// Chef d'orchestre du tableau de tâches de la vue Synthese : charge les lignes
// Planning_Projet du projet et du service courants, se tient à jour, applique les
// saisies dans Grist et redessine le tableau. Ses dépendances sont injectées (le
// contexte partagé, l'API Grist, la fabrique du tableau, les minuteries) : doublures en
// test.
import {
  NO_ZONE_KEY,
  PLANNING_TABLE,
  TASK_COLUMNS,
  applyTaskEdit,
  buildFloorDeleteActions,
  buildFloorDeleteQuestion,
  buildFloorRenameActions,
  buildFloorRenameChanges,
  buildGroupDeleteActions,
  buildGroupDeleteQuestion,
  buildGroupRenameAction,
  buildRowModel,
  buildSections,
  dateFieldsOf,
  filterSections,
  detectFloorColumn,
  detectFormworkCheckColumn,
  detectOrderColumn,
  detectStructureLinkColumn,
  detectTemplateColumns,
  findGroup,
  descendantGroups,
  floorCollapseKey,
  floorEndRenameFields,
  floorKeyOf,
  floorRemovalIds,
  groupCollapseKey,
  groupRemovalIds,
  moveTaskStart,
  nextFloorName,
  storeyCollapseKey,
  validateFloorName,
  validateGroupName,
} from "../services/syntheseTaskModel.js";
import { LAYOUT_FLOOR, LAYOUT_ZONE } from "../services/syntheseLayout.js";
import {
  buildStoreyDeleteQuestion,
  buildStoreyRename,
  checkNewZoneName,
  storeyFloorsOf,
  storeyRemovalIds,
  validateNewStorey,
  validateStoreyRename,
  zonesWithFloorName,
} from "../services/syntheseStoreys.js";
import {
  buildBulkAddAction,
  FLOOR_TEMPLATE,
  buildFloorFromTemplate,
  buildTemplateLinks,
  buildZoneAnchorRow,
  completeZoneAnchorRow,
} from "../services/syntheseFloorTemplate.js";
import { cascadeFrom } from "../services/syntheseLinks.js";
import { applyLineNumbers, lineNumbersOf, linkChoices, planLinkChange, previewLink } from "../services/syntheseLinkColumn.js";
import { createLinkDialog as createDefaultLinkDialog } from "./syntheseLinkDialog.js";
import { createFloorDialog as createDefaultFloorDialog } from "./syntheseFloorDialog.js";
import { planCycleInsert, planCycleMove, planCycleRemoval } from "../services/syntheseCycles.js";
import {
  applyCycleModes,
  cycleModes,
  parallelPilot,
  planCycleMode,
  planParallelRealign,
  planParentsParallel,
} from "../services/syntheseCycleModes.js";
import {
  buildUpdateActions,
  mergeChanges,
  planInsertFollowUp,
  planOrphanLinks,
  planTaskInsert,
  planTaskMove,
  planTaskRemoval,
} from "../services/syntheseTaskOrder.js";
import {
  applyControlTasks,
  applyEndLimits,
  applyFloorLinks,
  controlTaskEndLimits,
  findFloorStart,
  readControlTasks,
  readFloorLinks,
} from "../services/structureLinkModel.js";
import { controlTaskChoices, planControlTask } from "../services/syntheseControlChoice.js";
import { alignFollowingIndices, indiceChoices, previousIndice } from "../services/syntheseIndices.js";
import { remember } from "../utils/remember.js";
import { sameValue } from "../utils/sameValue.js";
import "../../../../shared/document-codification-core.js";
import "../../../../shared/synthese-task-link-core.js";

// Règle « tâche réalisée » partagée avec la synchronisation du planning : une tâche reliée (N° +
// indice) est réalisée à la première date de diffusion de cet indice dans la liste de plans.
const taskLink = globalThis.GristSyntheseTaskLink || null;
const codification = globalThis.GristDocumentCodification || null;

// Liste de plans du projet : les indices proposés dans la cellule Indice, et leur date.
const PLAN_LIST_TABLE = "ListePlan_NDC_COF";

const SAVING_DELAY_MS = 1000;
// Projet sans zone connue des autres services : toujours la même liste (voir remember).
const NO_SHARED_ZONES = Object.freeze([]);

// Saisies qui changent les dates : les tâches liées en aval suivent.
const DATE_FIELDS = new Set(["start", "end", "duration"]);

const MESSAGES = Object.freeze({
  noProject: "Choisissez un projet pour afficher ses tâches.",
  loading: "Chargement des tâches…",
  noZone: "Aucune zone pour ce projet. Ajoutez-en une avec la liste « Zone » du bandeau (« Ajouter une zone »).",
  readFailed: "Les tâches du projet n'ont pas pu être lues. Elles seront relues au prochain changement.",
  locked: "Activez « Editer » dans le bandeau pour modifier les tâches.",
  readOnly: "Ce service est en lecture seule pour vous : les tâches ne sont pas modifiables.",
  saving: "Enregistrement…",
  layoutFailed: "Le mode d'affichage n'a pas pu être enregistré dans Projets2 : l'affichage ne change pas. Vérifiez vos droits sur Projets2, puis réessayez.",
  contextChanged: "Le projet ou le service a changé avant l'enregistrement : recommencez.",
  noFloorColumn: "La colonne « Etage » n'existe pas dans Planning_Projet : ajoutez-la (type Booléen) pour créer des étages.",
  noTemplateColumns: "Les colonnes « Nature », « Parent » et « Lien » (Texte) manquent dans Planning_Projet : ajoutez-les pour créer des étages.",
  noCycleColumns: "Les colonnes « Nature », « Parent » et « Lien » (Texte) manquent dans Planning_Projet : ajoutez-les pour créer des cycles.",
  noMeetingColumns: "Les colonnes « Nature », « Parent » et « Lien » (Texte) manquent dans Planning_Projet : ajoutez-les pour créer des réunions.",
  noTaskLinkColumn: "La colonne « Lien » (Texte) manque dans Planning_Projet : ajoutez-la pour lier les tâches.",
  templateFailed: "L'étage n'a pas pu être créé complètement : rien n'a été gardé. Réessayez.",
  noLinkColumn: "La colonne « Lien_Structure » (Texte) manque dans Planning_Projet : ajoutez-la pour lier les étages aux coffrages.",
  noCheckColumn: "La colonne « Controle_Coffrage » (Booléen) manque dans Planning_Projet : ajoutez-la pour choisir la tâche contrôlée par rapport au coffrage.",
  controlNotReady: "Les étages ne sont pas encore chargés : fermez la fenêtre puis rouvrez-la.",
  controlTaskGone: "Cette tâche n'existe plus dans les étages du projet : choisissez-en une autre.",
  floorGone: "Cet étage n'existe plus : fermez la fenêtre puis rouvrez-la.",
  noFloorRow: "Cet étage n'a pas de ligne « étage » dans Planning_Projet : le lien ne peut pas être mémorisé.",
  noPlanTask: "Cet étage n'a pas de tâche « FOND DE PLAN DE SYNTHESE » : aucune date ne peut être posée.",
  badIssueDate: "La date 0 Prev de ce coffrage n'est pas utilisable (elle doit être entre 2000 et 2100) : corrigez-la dans la liste de plans.",
  insertFailed: "La tâche n'a pas pu être ajoutée complètement : elle a été retirée. Réessayez.",
  insertCleanupFailed: "La tâche n'a pas pu être ajoutée complètement et n'a pas pu être retirée : supprimez « Nouvelle tâche » à la main.",
  storeyDeleteFiltered: "Retirez le filtre de zone pour supprimer l'étage dans toutes ses zones.",
  storeyAddZoneFiltered: "Retirez le filtre de zone pour ajouter une zone à cet étage.",
  storeyInAllZones: "Toutes les zones du projet ont déjà cet étage.",
  storeyAddFiltered: "Retirez le filtre de zone pour ajouter un étage.",
});

// « 2 zones », « 1 zone ».
function zoneCountText(count) {
  return `${count} zone${count > 1 ? "s" : ""}`;
}

// « 2 étages », « 1 étage ».
function floorCountText(count) {
  return `${count} étage${count > 1 ? "s" : ""}`;
}

// Seul cas où la création d'un étage ne peut ni réussir ni être annulée : le dire précisément.
function floorCleanupFailedMessage(name) {
  return `L'étage n'a pas pu être créé complètement et ses lignes n'ont pas pu être retirées : supprimez l'étage « ${name} » à la main.`;
}

function toText(value) {
  return value == null ? "" : String(value).trim();
}

function toProjectKey(name) {
  return toText(name).replace(/\s+/g, " ").toLocaleLowerCase("fr");
}

// N° d'un plan, comparé sans casse ni espaces.
function planNumberKey(value) {
  return toText(value).toLocaleLowerCase("fr").replace(/\s+/g, "");
}

// Indices du plan `number` dans la liste de plans lue (service Synthèse, comme la règle « réalisée »),
// avec leur date de diffusion (ISO, null sans date). Liste non lue : aucun.
function planIndicesOf(number, documentRows) {
  const key = planNumberKey(number);
  if (!key || !Array.isArray(documentRows)) return [];
  return documentRows
    .filter((row) => planNumberKey(row?.NumeroDocument) === key)
    .filter((row) => codification?.isCodificationService?.(row?.Service) ?? true)
    .map((row) => ({ indice: toText(row?.Indice), date: taskLink?.toIsoDate?.(row?.DateDiffusion) || null }));
}

// Tâches d'un étage dans l'ordre d'affichage : celles des cycles et sous-cycles à leur place.
function floorTasksInOrder(items, found = []) {
  items.forEach((item) => {
    if (item.kind === "task") found.push(item.task);
    else if (item.kind === "group") floorTasksInOrder(item.group.items, found);
  });
  return found;
}

function describeWriteError(error) {
  if (error?.userMessage) return error.userMessage;
  const message = String(error?.message || "");
  if (/lecture seule|read.?only/i.test(message)) {
    return "Ce service est en lecture seule pour vous : rien n'a été enregistré.";
  }
  if (/a changé pendant/i.test(message)) {
    return "Le projet ou le service a changé pendant l'enregistrement : recommencez.";
  }
  // Colonne du lien Structure inconnue de Grist.
  if (/\bLien_Structure\b/.test(message)) return MESSAGES.noLinkColumn;
  // Colonne de la tâche contrôlée inconnue de Grist.
  if (/\bControle_Coffrage\b/.test(message)) return MESSAGES.noCheckColumn;
  // Grist refuse une colonne inconnue : seule l'écriture d'un étage utilise Etage.
  if (/\bEtage\b/.test(message)) return MESSAGES.noFloorColumn;
  // Colonnes du modèle d'étage inconnues de Grist.
  if (/\b(Nature|Parent|Lien)\b/.test(message)) return MESSAGES.noTemplateColumns;
  return "L'enregistrement dans Grist a échoué. Réessayez.";
}

// Champs de plusieurs lignes (mêmes colonnes) → colonnes d'un BulkUpdateRecord.
function toColumns(fieldsList) {
  const columns = {};
  fieldsList.forEach((fields, index) => Object.entries(fields).forEach(([name, value]) => {
    if (!columns[name]) columns[name] = new Array(fieldsList.length).fill(null);
    columns[name][index] = value;
  }));
  return columns;
}

export function createSyntheseTasksController({
  context,
  docApi,
  createTable,
  confirm = (message) => window.confirm(message),
  now = () => new Date(),
  timers = {
    setTimeout: (callback, delay) => setTimeout(callback, delay),
    clearTimeout: (handle) => clearTimeout(handle),
  },
  // Lecture des coffrages de Structure du projet : N°, zone et début de leur plan.
  loadFormworkStarts = null,
  // Fenêtre « Lien de la tâche » (clic droit) : créée à la première ouverture.
  createLinkDialog = createDefaultLinkDialog,
  // Fenêtre « Ajouter un étage… » (clic droit, affichage par étage) : créée à la première ouverture.
  createFloorDialog = createDefaultFloorDialog,
  // Écriture du mode d'affichage dans Projets2 (bouton « Par étage »), fournie par main.js :
  // async (layout) => void ; elle applique aussi l'affichage une fois Grist confirmé.
  saveLayout = null,
  // Modèle d'étage du projet courant : { template, invalid } (voir floorTemplateFor). Par défaut le
  // modèle d'origine ; main.js fournit celui du paramètre du projet.
  getFloorTemplate = () => ({ template: FLOOR_TEMPLATE, invalid: false }),
  // Numéros de ligne sans les lignes de zone : la fenêtre « Paramètre » les masque, ses numéros (colonne
  // Lien, fenêtre de lien) suivent ce qu'elle affiche. Le tableau principal les compte.
  skipZoneLines = false,
} = {}) {
  let active = false;
  let bound = false;
  let editingEnabled = false;
  let zoneFilter = "";
  let rows = [];
  let loaded = false;
  let readError = false;
  let projectKey = "";
  let sharedZones = [];
  let sharedZonesProjectKeys = new Set();
  let sections = [];
  let loadToken = 0;
  // Coffrages de Structure du projet et début de leur plan : la limite de fin du plan de
  // réservations du cycle 3. Lus à part des tâches (voir loadStarts).
  let formworkStarts = [];
  let startsToken = 0;
  let startsDue = false;
  // Lignes de la liste de plans du projet (ListePlan_NDC_COF), lues après chaque lecture des tâches :
  // la liste de la cellule Indice s'ouvre sans attendre. null tant qu'elles ne sont pas lues, ou
  // illisibles : la liste propose alors la suite normale des indices.
  let planRows = null;
  let planToken = 0;
  const collapsedZoneKeys = new Set();
  const collapsedFloorKeys = new Set();
  const collapsedGroupKeys = new Set();
  // Lignes étage repliées (affichage par étage) : clés de storeyCollapseKey.
  const collapsedStoreyKeys = new Set();
  // Affichage du projet : par zone (défaut) ou par étage (voir setLayout).
  let layout = LAYOUT_ZONE;
  // Colonne Etage : true / false d'après les lignes lues, null tant qu'on ne sait pas.
  let floorColumn = null;
  // Colonnes Nature, Parent et Lien (modèle d'étage) : même principe que Etage.
  let templateColumns = null;
  // Colonne Lien_Structure (lien vers un coffrage de Structure) : même principe que Etage.
  let structureLinkColumn = null;
  // Colonne Controle_Coffrage (tâche contrôlée choisie à la main) : même principe que Etage.
  let formworkCheckColumn = null;
  // Colonne Ordre (rang libre des tâches) : même principe que Etage. Sans elle, ni ordre libre
  // ni chaînage automatique.
  let orderColumn = null;
  // Opérations affichées mais pas encore enregistrées, dans l'ordre (voir submit).
  let pendingOps = [];
  let writeQueue = Promise.resolve();
  let queuedWrites = 0;
  // Nombre d'écritures du tableau enregistrées par Grist : une lecture qui en a croisé une a pu
  // partir avant elle (voir load).
  let savedWrites = 0;
  let savingTimer = null;
  let savingShown = false;
  let layoutSaving = false;
  let errorShown = false;
  // La file est occupée depuis plus d'une seconde : « Enregistrement… » doit rester affiché.
  let savingDue = false;

  const table = createTable({
    onEdit: (taskId, field, rawValue) => handleEdit(taskId, field, rawValue),
    getIndiceChoices: (taskId) => getIndiceChoices(taskId),
    onRenameFloor: (zoneKey, floorKey, rawValue) => handleRenameFloor(zoneKey, floorKey, rawValue),
    onRenameGroup: (groupRowId, rawValue) => handleRenameGroup(groupRowId, rawValue),
    onAddTask: (zoneKey, floorKey = "", groupRowId = null, afterTaskId = null) => (
      handleAddTask(zoneKey, floorKey, groupRowId, afterTaskId)
    ),
    onAddMeeting: (zoneKey, floorKey = "", groupRowId = null, afterTaskId = null) => (
      handleAddTask(zoneKey, floorKey, groupRowId, afterTaskId, { meeting: true })
    ),
    onAddFloor: (zoneKey) => handleAddFloor(zoneKey),
    onAddStorey: (zoneKey) => handleAddStorey(zoneKey),
    onAddCycle: (zoneKey, floorKey, parentGroupRowId = null) => handleAddCycle(zoneKey, floorKey, parentGroupRowId),
    onDeleteTask: (taskId) => handleDeleteTask(taskId),
    onEditLink: (taskId) => handleEditLink(taskId),
    onDeleteFloor: (zoneKey, floorKey) => handleDeleteFloor(zoneKey, floorKey),
    onDeleteGroup: (groupRowId) => handleDeleteGroup(groupRowId),
    onRenameStorey: (floorKey, rawValue) => handleRenameStorey(floorKey, rawValue),
    onAddZoneToFloor: (floorKey, zoneKey) => handleAddZoneToFloor(floorKey, zoneKey),
    onDeleteStorey: (floorKey) => handleDeleteStorey(floorKey),
    onSetFormworkCheck: (taskId, checked) => handleSetFormworkCheck(taskId, checked),
    onMoveTask: (taskId, target) => handleMoveTask(taskId, target),
    onMoveCycle: (groupRowId, target) => handleMoveCycle(groupRowId, target),
    onSetCycleMode: (groupRowId, mode) => handleSetCycleMode(groupRowId, mode),
    onToggleZone: (zoneKey) => toggleZone(zoneKey),
    onToggleFloor: (zoneKey, floorKey) => toggleFloor(zoneKey, floorKey),
    onToggleGroup: (groupRowId) => toggleGroup(groupRowId),
    onToggleStorey: (floorKey) => toggleStorey(floorKey),
    onLockedAttempt: () => setStatus(lockedMessage(), "error"),
  });

  function getState() {
    return context?.getState?.() || {};
  }

  function getProject() {
    return getState().currentProject || null;
  }

  function projectKeysOf(project) {
    return [project?.name, ...(Array.isArray(project?.names) ? project.names : [])]
      .map(toProjectKey)
      .filter(Boolean);
  }

  function hasWriteAccess() {
    return getState().accessMode === "editable";
  }

  function isEditable() {
    return editingEnabled && hasWriteAccess();
  }

  function lockedMessage() {
    return hasWriteAccess() ? MESSAGES.locked : MESSAGES.readOnly;
  }

  function getSharedZones(project) {
    return projectKeysOf(project).some((key) => sharedZonesProjectKeys.has(key)) ? sharedZones : NO_SHARED_ZONES;
  }

  // Barre d'état : une erreur reste jusqu'à la saisie acceptée suivante ; ni un message
  // d'information arrivé en arrière-plan ni « Enregistrement… » ne la remplacent.
  function setStatus(text, tone = "info") {
    errorShown = Boolean(text) && tone === "error";
    savingShown = Boolean(text) && tone === "saving";
    table.setStatus(text, tone);
  }

  function info(text) {
    if (errorShown) return;
    // D'autres écritures attendent encore et la file traîne : « Enregistrement… » reste affiché.
    if (savingDue && queuedWrites > 1) {
      setStatus(MESSAGES.saving, "saving");
      return;
    }
    setStatus(text, "info");
  }

  // Une action acceptée efface le message précédent ; si la file traîne depuis plus d'une
  // seconde, « Enregistrement… » reste affiché jusqu'à ce qu'elle soit vide.
  function clearStatus() {
    if (savingDue && queuedWrites) setStatus(MESSAGES.saving, "saving");
    else setStatus("", "info");
  }

  function fail(label, error, dropped = []) {
    console.error(label, error);
    const message = describeWriteError(error);
    setStatus(
      dropped.length > 1 ? `${message} Les saisies suivantes sur les mêmes lignes sont annulées aussi.` : message,
      "error"
    );
  }

  // Ce qui se calcule à partir des lignes est gardé tant que ses sources sont les mêmes (voir
  // remember) : replier une zone, filtrer, ou enchaîner plusieurs calculs dans une même action ne
  // rebâtit rien. La règle qui le permet : `rows`, `pendingOps` et `sharedZones` ne sont jamais
  // modifiés sur place — chaque changement en fait une nouvelle liste — et aucun calcul ne modifie
  // les lignes ni les sections qu'il reçoit.
  const shownRowsOf = remember((readRows, ops) => {
    if (!ops.length) return readRows;
    const overlay = new Map();
    const removed = new Set();
    ops.forEach((op) => {
      op.changes.forEach((fields, rowId) => overlay.set(rowId, { ...overlay.get(rowId), ...fields }));
      op.removals.forEach((rowId) => removed.add(rowId));
    });
    return readRows
      .filter((row) => !removed.has(Number(row?.[TASK_COLUMNS.id])))
      .map((row) => {
        const fields = overlay.get(Number(row?.[TASK_COLUMNS.id]));
        return fields ? { ...row, ...fields } : row;
      });
  });
  const sectionsOf = remember((shownRows, zones) => buildSections({ rows: shownRows, sharedZones: zones }));
  const filteredSectionsOf = remember((all, filter) => filterSections(all, filter));
  const endLimitsOf = remember((shownRows, starts) => controlTaskEndLimits({ syntheseRows: shownRows, formworkStarts: starts }));
  const controlTasksOf = remember((shownRows) => readControlTasks(shownRows));
  const floorLinksOf = remember((shownRows) => readFloorLinks(shownRows));
  const cycleModesOf = remember((shownSections) => cycleModes(shownSections));
  const lineNumbersFor = remember((all, shownLayout) => lineNumbersOf(all, { layout: shownLayout, skipZoneLines }));

  // Lignes lues dans Grist, avec par-dessus les opérations pas encore enregistrées : une
  // relecture pendant une écriture ne fait ni réapparaître une ancienne valeur, ni revenir
  // une ligne en cours de suppression.
  function displayedRows() {
    return shownRowsOf(rows, pendingOps);
  }

  // Lignes de `list` avec, par-dessus, des champs par ligne : une nouvelle liste (voir shownRowsOf).
  function withFields(list, fieldsById) {
    if (!fieldsById?.size) return list;
    return list.map((row) => {
      const fields = fieldsById.get(Number(row?.[TASK_COLUMNS.id]));
      return fields ? { ...row, ...fields } : row;
    });
  }

  function render() {
    if (!active) return;
    const project = getProject();
    const shownRows = project ? displayedRows() : [];
    const all = project ? allSections() : [];
    sections = filteredSectionsOf(all, zoneFilter);
    // La tâche contrôlée de chaque étage (cochée, sinon le plan de réservations du cycle 3)
    // porte sa limite de fin, le début du plan de coffrage de son étage : le tableau et le
    // Gantt la signalent quand elle la dépasse, et son menu dit si elle est contrôlée. Chaque
    // étage porte son lien Structure, que son emblème montre. Chaque cycle porte son mode, escalier
    // ou parallèle, lu dans les liens : son menu propose l'autre.
    let lines = buildRowModel(sections, {
      collapsedZoneKeys,
      collapsedFloorKeys,
      collapsedGroupKeys,
      collapsedStoreyKeys,
      layout,
    });
    lines = applyEndLimits(lines, endLimitsOf(shownRows, formworkStarts));
    lines = applyControlTasks(lines, controlTasksOf(shownRows));
    lines = applyFloorLinks(lines, floorLinksOf(shownRows));
    lines = applyCycleModes(lines, cycleModesOf(sections));
    // Numéros de ligne sur tout le projet, tout déplié, dans l'ordre de l'affichage courant : replier
    // ou filtrer une zone ne les change pas.
    lines = applyLineNumbers(lines, lineNumbersFor(all, layout));
    let emptyMessage = "";
    if (!project) emptyMessage = MESSAGES.noProject;
    else if (!loaded) emptyMessage = MESSAGES.loading;
    else if (readError) emptyMessage = MESSAGES.readFailed;
    else if (!lines.length) emptyMessage = MESSAGES.noZone;
    table.render(lines, {
      editable: isEditable(),
      emptyMessage,
      canAddFloor: floorColumn !== false && templateColumns !== false,
      canAddCycle: templateColumns !== false,
      canOrder: orderColumn === true,
      canMoveCycles: orderColumn === true && templateColumns === true,
      canSetCycleMode: templateColumns === true,
      canEditLink: templateColumns === true,
      // Ligne étage : ni ajout de zone ni suppression dans des zones masquées.
      zoneFiltered: Boolean(zoneFilter),
      today: now(),
    });
  }

  // Les coffrages se lisent à l'ouverture de la vue, au changement de projet et quand
  // Planning_Projet change (refreshFormworkStarts) — pas à chaque relecture des tâches.
  // Illisibles, ils ne bloquent rien : les tâches s'affichent sans limite.
  async function loadStarts() {
    if (!active || typeof loadFormworkStarts !== "function") return;
    const token = ++startsToken;
    let next = [];
    try {
      if (getProject()) next = await loadFormworkStarts();
    } catch (error) {
      if (token !== startsToken) return;
      console.error("Lecture des coffrages de Structure impossible :", error);
      return;
    }
    if (token !== startsToken || !active) return;
    const starts = Array.isArray(next) ? next : [];
    // Relus sans avoir bougé (chaque saisie du tableau les fait relire) : rien à recalculer ni à redessiner.
    if (sameValue(formworkStarts, starts)) return;
    formworkStarts = starts;
    render();
  }

  async function load({ forceRefresh = false } = {}) {
    if (!active) return;
    const token = ++loadToken;
    const project = getProject();
    const nextProjectKey = project ? toProjectKey(project.name) : "";
    if (nextProjectKey !== projectKey) {
      projectKey = nextProjectKey;
      collapsedZoneKeys.clear();
      collapsedFloorKeys.clear();
      collapsedGroupKeys.clear();
      collapsedStoreyKeys.clear();
      floorColumn = null;
      templateColumns = null;
      structureLinkColumn = null;
      formworkCheckColumn = null;
      orderColumn = null;
      rows = [];
      formworkStarts = [];
      startsDue = true;
      planRows = null;
      planToken += 1;
      loaded = false;
      readError = false;
      render();
    }
    if (startsDue) {
      startsDue = false;
      void loadStarts();
    }
    if (!project) {
      render();
      return;
    }
    let nextRows;
    const savedAtStart = savedWrites;
    try {
      nextRows = await context.fetchContextRows(
        PLANNING_TABLE,
        forceRefresh ? { forceRefresh: true } : {}
      );
    } catch (error) {
      if (token !== loadToken || !active) return;
      console.error("Lecture des tâches Synthese impossible :", error);
      if (loaded) {
        setStatus(MESSAGES.readFailed, "error");
        return;
      }
      readError = true;
      loaded = true;
      render();
      return;
    }
    if (token !== loadToken || !active) return;
    // Une écriture du tableau a été enregistrée pendant cette lecture : partie avant elle, elle
    // rapporterait l'ancien état, et l'afficherait une fois l'écriture sortie de pendingOps. Elle est
    // jetée, et refaite hors cache.
    if (savedAtStart !== savedWrites) {
      await load({ forceRefresh: true });
      return;
    }
    rows = Array.isArray(nextRows) ? nextRows : [];
    floorColumn = detectFloorColumn(rows);
    templateColumns = detectTemplateColumns(rows);
    structureLinkColumn = detectStructureLinkColumn(rows);
    formworkCheckColumn = detectFormworkCheckColumn(rows);
    orderColumn = detectOrderColumn(rows);
    readError = false;
    loaded = true;
    render();
    void loadPlanRows();
  }

  // Liste de plans lue après les tâches, sans retarder leur affichage (cache partagé du contexte). Une
  // réponse d'un autre projet ou dépassée est ignorée.
  async function loadPlanRows() {
    const token = ++planToken;
    let next;
    try {
      next = await context.fetchContextRows(PLAN_LIST_TABLE);
    } catch (error) {
      if (token !== planToken) return;
      console.error("Liste de plans illisible : la liste des indices propose la suite normale.", error);
      planRows = null;
      return;
    }
    if (token !== planToken || !active) return;
    planRows = Array.isArray(next) ? next : [];
  }

  // Relue hors cache juste avant d'écrire un indice ; null si illisible (l'indice est alors écrit sans
  // recalcul de l'état réalisé).
  async function readFreshPlanRows() {
    try {
      const fresh = await context.fetchContextRows(PLAN_LIST_TABLE, { forceRefresh: true });
      return Array.isArray(fresh) ? fresh : [];
    } catch (error) {
      console.error("Liste de plans illisible : indice écrit sans recalcul de l'état réalisé.", error);
      return null;
    }
  }

  function findSection(zoneKey) {
    return sections.find((section) => section.zoneKey === zoneKey) || null;
  }

  function findTask(taskId) {
    for (const section of sections) {
      const task = section.tasks.find((candidate) => candidate.id === taskId);
      if (task) return task;
    }
    return null;
  }

  function allTasks() {
    return sections.flatMap((section) => section.tasks);
  }

  function findRow(rowId) {
    return rows.find((row) => Number(row?.[TASK_COLUMNS.id]) === rowId) || null;
  }

  // Revérifié au moment d'écrire : « Editer » ou le service ont pu changer pendant
  // la saisie.
  async function write(actions) {
    if (!isEditable()) {
      const error = new Error(lockedMessage());
      error.userMessage = lockedMessage();
      throw error;
    }
    return docApi.applyUserActions(actions);
  }

  // Contexte d'une écriture, mémorisé quand elle est demandée et revérifié quand vient son
  // tour : une écriture en attente ne part jamais dans un autre projet ou service.
  function captureContext() {
    const state = getState();
    return { service: toText(state.selectedService), projectKey: toProjectKey(state.currentProject?.name) };
  }

  function assertSameContext(expected) {
    const current = captureContext();
    if (current.service === expected.service && current.projectKey === expected.projectKey) return;
    const error = new Error(MESSAGES.contextChanged);
    error.userMessage = MESSAGES.contextChanged;
    throw error;
  }

  // « Enregistrement… » quand la file est occupée depuis plus d'une seconde.
  function startSavingTimer() {
    timers.clearTimeout(savingTimer);
    savingTimer = timers.setTimeout(() => {
      savingTimer = null;
      savingDue = true;
      if (queuedWrites && !errorShown) setStatus(MESSAGES.saving, "saving");
    }, SAVING_DELAY_MS);
  }

  function stopSavingIndicator() {
    timers.clearTimeout(savingTimer);
    savingTimer = null;
    savingDue = false;
    if (savingShown) setStatus("", "info");
  }

  // Les écritures partent une à une, dans l'ordre des demandes : une saisie peut s'appuyer
  // sur la précédente, encore en route vers Grist. Sans écriture en cours, elle part tout
  // de suite.
  function enqueue(job) {
    const run = queuedWrites ? writeQueue.then(job) : job();
    queuedWrites += 1;
    if (queuedWrites === 1) startSavingTimer();
    writeQueue = run.then(() => {}, () => {}).then(() => {
      queuedWrites -= 1;
      if (!queuedWrites) stopSavingIndicator();
    });
    return run;
  }

  // Une opération : ce qu'elle change à l'affichage en attendant Grist (valeurs par ligne,
  // lignes retirées), ses actions Grist — ou `perform`, quand l'écriture se fait en plusieurs
  // temps — et le contexte où elle a été demandée.
  function createOp({ changes = new Map(), removals = [], actions = [], perform = null }) {
    return { changes, removals: new Set(removals), actions, perform, context: captureContext() };
  }

  // Échec : l'opération est retirée, et avec elle les suivantes qui touchent les mêmes
  // lignes (elles avaient été calculées à partir de ce qu'elle affichait).
  function dropFrom(op) {
    const from = pendingOps.indexOf(op);
    const touched = new Set([...op.changes.keys(), ...op.removals]);
    const dropped = [op];
    pendingOps.slice(from + 1).forEach((candidate) => {
      const rowIds = [...candidate.changes.keys(), ...candidate.removals];
      if (!rowIds.some((rowId) => touched.has(rowId))) return;
      dropped.push(candidate);
      rowIds.forEach((rowId) => touched.add(rowId));
    });
    pendingOps = pendingOps.filter((candidate) => !dropped.includes(candidate));
    return dropped;
  }

  // Une opération est affichée tout de suite puis écrite dans la file. Réussie, les lignes
  // lues prennent ses valeurs en attendant la relecture ; échouée, elle disparaît de
  // l'affichage, avec les suivantes qui en dépendaient.
  function submit(op, { onSuccess, onFailure } = {}) {
    pendingOps = [...pendingOps, op];
    render();
    return enqueue(async () => {
      if (!pendingOps.includes(op)) return;
      let result;
      try {
        assertSameContext(op.context);
        result = op.perform ? await op.perform() : await write(op.actions);
      } catch (error) {
        const dropped = dropFrom(op);
        render();
        onFailure?.(error, dropped);
        return;
      }
      savedWrites += 1;
      rows = withFields(rows, op.changes);
      if (op.removals.size) rows = rows.filter((row) => !op.removals.has(Number(row?.[TASK_COLUMNS.id])));
      pendingOps = pendingOps.filter((candidate) => candidate !== op);
      onSuccess?.(result);
    });
  }

  function refuseLocked() {
    setStatus(lockedMessage(), "error");
    render();
  }

  // Saisie : affichée tout de suite, enregistrée ensuite en arrière-plan, dans l'ordre. Une
  // date ou une durée changée entraîne les tâches liées en aval, dans la même écriture. Le
  // tableau passe aussitôt à la cellule suivante : rien de ce qui est tapé entre-temps n'est
  // perdu.
  function handleEdit(taskId, field, rawValue) {
    if (!isEditable()) {
      refuseLocked();
      return;
    }
    const task = findTask(taskId);
    if (!task || !findRow(taskId)) return;
    // Toutes les tâches du projet, sans le filtre de zone : un lien peut viser une tâche d'une zone
    // masquée, et l'aval peut s'y trouver.
    const everyTask = allSections().flatMap((section) => section.tasks);
    // Son prédécesseur : une tâche qui finit avec lui (lien fin → fin) garde la Fin du lien.
    const predecessor = task.link ? everyTask.find((candidate) => candidate.id === task.link.predId) || null : null;
    const result = applyTaskEdit(task, field, rawValue, { today: now(), predecessor });
    if (!result.ok) {
      setStatus(result.error, "error");
      render();
      return;
    }
    if (!Object.keys(result.fields).length) {
      render();
      return;
    }
    if (field === "indice") {
      handleIndiceEdit(task, result.task.indice);
      return;
    }
    // Une ancienne SIGNATURE renommée garde sa place en fin d'étage : sa Nature s'écrit avec le nom.
    const fields = field === "name" && templateColumns === true
      ? { ...result.fields, ...floorEndRenameFields(task) }
      : result.fields;
    const changes = new Map([[taskId, fields]]);
    let actions = [["UpdateRecord", PLANNING_TABLE, taskId, fields]];
    if (DATE_FIELDS.has(field)) {
      const updates = cascadeFrom(result.task, everyTask);
      if (updates.length) {
        const fieldsList = updates.map(dateFieldsOf);
        updates.forEach((update, index) => changes.set(update.id, fieldsList[index]));
        actions.push(["BulkUpdateRecord", PLANNING_TABLE, updates.map((update) => update.id), toColumns(fieldsList)]);
      }
      // Un cycle en parallèle dont une durée change garde sa tâche la plus longue comme tâche pilote
      // (voir planParallelRealign) : tout part dans la même écriture.
      const realign = parallelRealignOf(changes);
      if (realign.size) actions = buildUpdateActions(mergeChanges(changes, realign));
    }
    clearStatus();
    void submit(createOp({ changes, actions }), {
      onFailure: (error, dropped) => fail("Modification de la tâche impossible :", error, dropped),
    });
  }

  // Tâches du même plan (même N°) dans l'étage de `task`, dans sa zone, dans l'ordre d'affichage (cycles
  // et sous-cycles compris). Sans N°, ou hors d'un étage : la tâche seule.
  function samePlanTasks(task) {
    const key = planNumberKey(task.id2);
    const section = key && task.floorKey ? allSections().find((candidate) => candidate.zoneKey === task.zoneKey) : null;
    const floor = section ? findFloor(section, task.floorKey) : null;
    if (!floor) return [task];
    return floorTasksInOrder(floor.items).filter((candidate) => planNumberKey(candidate.id2) === key);
  }

  // Liste de la cellule Indice d'une tâche : au-dessus de l'indice du cycle précédent du même plan, les
  // indices du plan (avec leur date) et la suite normale (voir indiceChoices). null pour une tâche inconnue.
  function getIndiceChoices(taskId) {
    const task = findTask(taskId);
    if (!task) return null;
    const minimumExclusive = previousIndice(samePlanTasks(task), taskId);
    return {
      minimumExclusive,
      choices: indiceChoices({ current: task.indice, minimumExclusive, planIndices: planIndicesOf(task.id2, planRows) }),
    };
  }

  // Indice choisi (liste ou « Autre… », déjà validé par applyTaskEdit) : les cycles suivants du même plan
  // dans l'étage sont relevés au besoin (voir alignFollowingIndices), et l'état réalisé de chaque tâche
  // changée (Realise / Date_Realise) est recalculé sur la liste de plans relue juste avant l'écriture,
  // pour que sa couleur soit juste aussitôt. Une seule écriture. En attendant Grist, l'affichage suit la
  // liste lue avec les tâches.
  function handleIndiceEdit(task, value) {
    const plan = alignFollowingIndices(samePlanTasks(task), task.id, value);
    if (!plan.ok) {
      setStatus(plan.error, "error");
      render();
      return;
    }
    const shown = displayedRows();
    const before = new Map([...plan.changes.keys()].map((rowId) => [
      rowId,
      shown.find((row) => Number(row?.[TASK_COLUMNS.id]) === rowId) || null,
    ]));
    // Champs écrits pour chaque tâche changée : son indice et, d'après `documentRows`, son état réalisé
    // s'il change (aucun recalcul sans liste lisible).
    const fieldsWith = (documentRows) => {
      const fieldsById = new Map();
      plan.changes.forEach((indice, rowId) => {
        const fields = { [TASK_COLUMNS.indice]: indice };
        const row = before.get(rowId);
        const realise = documentRows && row && taskLink
          ? taskLink.computeLinkedTaskUpdate({ ...row, ...fields }, documentRows)
          : null;
        fieldsById.set(rowId, realise ? { ...fields, ...realise } : fields);
      });
      return fieldsById;
    };
    const changes = fieldsWith(planRows);
    const aligned = [...plan.changes].filter(([rowId]) => rowId !== task.id).map(([, indice]) => indice);
    clearStatus();
    const op = createOp({
      changes,
      perform: async () => {
        // Sans N°, aucun document à relire.
        const documentRows = planNumberKey(task.id2) ? await readFreshPlanRows() : null;
        assertSameContext(op.context);
        const written = fieldsWith(documentRows);
        await write(buildUpdateActions(written));
        return written;
      },
    });
    void submit(op, {
      onSuccess: (written) => {
        // Ce qui a été écrit fait foi : un état réalisé affiché d'après la liste lue au chargement mais
        // recalculé autrement (ou pas recalculé, liste illisible) reprend la valeur écrite, ou celle d'avant.
        const settled = new Map();
        written.forEach((fields, rowId) => {
          if (!("Realise" in fields) && !("Realise" in changes.get(rowId))) return;
          const source = "Realise" in fields ? fields : before.get(rowId) || {};
          settled.set(rowId, { Realise: source.Realise ?? null, Date_Realise: source.Date_Realise ?? null });
        });
        if (settled.size) {
          rows = withFields(rows, settled);
          render();
        }
        if (aligned.length) info(`Indices des cycles suivants alignés (${aligned.join(", ")}).`);
      },
      onFailure: (error, dropped) => fail("Modification de la tâche impossible :", error, dropped),
    });
  }

  // « Modifier le lien… » (clic droit sur une tâche) : la fenêtre montre son lien, les tâches de sa
  // zone (avec leur numéro de ligne) et l'aperçu des dates ; « Valider » passe par handleLinkChange.
  let linkDialog = null;
  let linkTaskId = null;
  // Projet pour lequel la fenêtre a été ouverte : elle se ferme s'il change.
  let linkProject = "";
  function handleEditLink(taskId) {
    if (!isEditable()) {
      refuseLocked();
      return;
    }
    if (templateColumns !== true) {
      setStatus(MESSAGES.noTaskLinkColumn, "error");
      return;
    }
    const all = allSections();
    // Numéros du même affichage que le tableau : la colonne Lien et la fenêtre se répondent.
    const choices = linkChoices({ sections: all, taskId, numbering: lineNumbersOf(all, { layout, skipZoneLines }) });
    if (!choices) return;
    linkDialog ||= createLinkDialog({ onSubmit: (link) => handleLinkChange(linkTaskId, link) });
    linkTaskId = taskId;
    linkProject = toText(getProject()?.name);
    linkDialog.open({
      ...choices,
      preview: (link) => previewLink({ sections: allSections(), taskId, link }),
    });
  }

  // Lien choisi (`link` : { predId, type, lag }, null pour plus de lien) : le lien, les dates qu'il
  // donne à la tâche et celles de l'aval (zones masquées comprises), dans la même écriture. Écrit tel
  // quel : aucun recalage des cycles en parallèle (un cycle dont on change un lien peut devenir
  // mélangé).
  function handleLinkChange(taskId, link) {
    if (!isEditable()) {
      refuseLocked();
      return;
    }
    if (templateColumns !== true) {
      setStatus(MESSAGES.noTaskLinkColumn, "error");
      render();
      return;
    }
    const all = allSections();
    const result = planLinkChange({ sections: all, taskId, link });
    if (!result.ok) {
      setStatus(result.error, "error");
      render();
      return;
    }
    if (!Object.keys(result.fields).length) {
      render();
      return;
    }
    const changes = new Map([[taskId, result.fields]]);
    // L'aval sur tout le projet, zones masquées comprises.
    cascadeFrom(result.task, all.flatMap((section) => section.tasks)).forEach((update) => changes.set(update.id, dateFieldsOf(update)));
    clearStatus();
    void submit(createOp({ changes, actions: buildUpdateActions(changes) }), {
      onFailure: (error, dropped) => fail("Modification du lien impossible :", error, dropped),
    });
  }

  function findFloor(section, floorKey) {
    return section?.floors.find((floor) => floor.key === floorKey) || null;
  }

  // Second temps d'un ajout dont la tâche du dessous doit suivre la nouvelle : la tâche (son id
  // d'abord), puis le lien de la tâche du dessous et les dates qui suivent. Si ce second temps
  // échoue, la tâche créée est retirée : rien de bancal ne reste dans Grist.
  async function addThenFollow(op, plan, addActions, before) {
    const added = await write(addActions);
    const newId = Number(added?.retValues?.[0]);
    if (!Number.isInteger(newId) || newId <= 0) return { newId: null, followChanges: new Map() };
    try {
      assertSameContext(op.context);
      const followChanges = plan.follow
        ? planInsertFollowUp({
          sections: allSections(),
          newTask: { ...plan.task, id: newId },
          successorId: plan.follow.successorId,
          lag: plan.follow.lag,
        })
        : new Map();
      mergeChanges(followChanges, parallelRealignAfterAdd(before, plan, newId, followChanges));
      if (followChanges.size) await write(buildUpdateActions(followChanges));
      return { newId, followChanges };
    } catch (error) {
      let cleanupFailed = false;
      try {
        // Annulation de notre propre écriture : directement par docApi, comme pour un étage.
        await docApi.applyUserActions([["RemoveRecord", PLANNING_TABLE, newId]]);
      } catch (cleanupError) {
        console.error("Tâche incomplète non retirée :", cleanupError);
        cleanupFailed = true;
      }
      const failure = new Error(MESSAGES.insertFailed, { cause: error });
      failure.userMessage = cleanupFailed
        ? MESSAGES.insertCleanupFailed
        : describeWriteError(error) === MESSAGES.contextChanged
          ? MESSAGES.contextChanged
          : MESSAGES.insertFailed;
      throw failure;
    }
  }

  // Une tâche ajoutée (`plan` de planTaskInsert, d'id `newId`, puis `followChanges`) : les champs qui
  // gardent en parallèle les cycles qui l'étaient avant l'ajout (`before` : les sections d'alors).
  function parallelRealignAfterAdd(before, plan, newId, followChanges = new Map()) {
    if (templateColumns !== true) return new Map();
    const changes = mergeChanges(new Map(plan.changes), followChanges);
    // La ligne ajoutée, une fois (Grist a pu déjà la renvoyer).
    const others = displayedRows().filter((row) => Number(row?.[TASK_COLUMNS.id]) !== newId);
    const after = [...others, { [TASK_COLUMNS.id]: newId, ...plan.fields }].map((row) => {
      const fields = changes.get(Number(row?.[TASK_COLUMNS.id]));
      return fields ? { ...row, ...fields } : row;
    });
    return planParallelRealign({ before, rows: after, canLink: true });
  }

  // Un id qu'aucune ligne n'a encore, le temps d'évaluer un ajout.
  function nextFreeRowId() {
    return displayedRows().reduce((max, row) => Math.max(max, Number(row?.[TASK_COLUMNS.id]) || 0), 0) + 1;
  }

  // Nouvelle tâche dans un conteneur : un groupe (cycle ou sous-groupe), un étage, ou le
  // niveau zone ; juste sous la tâche cliquée (`afterTaskId`) avec la colonne Ordre, sinon à la
  // fin. Avec Ordre et Lien, elle suit la tâche du dessus (voir planTaskInsert) ; dans un cycle en
  // parallèle, elle finit avec sa tâche pilote, ou en devient la tâche pilote.
  // Avec `meeting` : une réunion du modèle (« REUNION + DIFFUSION SYT », Nature Reunion, 0 jour), même
  // place et même lien ; son nom n'est pas ouvert en saisie. Il faut la colonne Nature.
  function handleAddTask(zoneKey, floorKey = "", groupRowId = null, afterTaskId = null, { meeting = false } = {}) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    if (meeting && templateColumns === false) {
      setStatus(MESSAGES.noMeetingColumns, "error");
      return Promise.resolve();
    }
    const project = getProject();
    const group = groupRowId ? findGroup(sections, groupRowId) : null;
    if (groupRowId && !group) return Promise.resolve();
    const section = findSection(group ? group.zoneKey : zoneKey);
    const wantedFloorKey = group ? group.floorKey : floorKey;
    const floor = wantedFloorKey ? findFloor(section, wantedFloorKey) : null;
    if (!project || !section || (wantedFloorKey && !floor)) return Promise.resolve();
    const all = allSections();
    const plan = planTaskInsert({
      sections: all,
      container: { zoneKey: section.zoneKey, floorKey: floor ? floor.key : "", groupRowId: group ? group.rowId : null },
      afterTaskId,
      canOrder: orderColumn === true,
      canLink: templateColumns === true,
      // Dans un cycle en parallèle (ou pris dans un cycle en parallèle), la nouvelle tâche finit avec
      // sa tâche pilote.
      finishWith: group ? parallelPilot(all, group.rowId) : null,
      today: now(),
      projectName: project.name,
      meeting,
    });
    if (!plan) return Promise.resolve();
    const { fields } = plan;
    const where = group ? `« ${group.name} »` : floor ? `l'étage « ${floor.name} »` : `« ${section.label} »`;
    const clicked = plan.atEnd ? findTask(afterTaskId) : null;
    const added = meeting ? "Réunion ajoutée" : "Tâche ajoutée";
    const addedText = clicked
      ? `${added} à la fin de ${where} : la colonne « Ordre » (Texte) manque dans Planning_Projet pour la placer sous « ${clicked.name} ».`
      : `${added} dans ${where}.`;
    const addActions = [["AddRecord", PLANNING_TABLE, null, fields], ...buildUpdateActions(plan.changes)];
    clearStatus();
    // En deux temps si la tâche du dessous doit la suivre, ou si un cycle en parallèle doit être
    // rebâti autour d'elle (elle en devient la tâche pilote) : les liens vers elle attendent son id.
    const twoSteps = Boolean(plan.follow) || parallelRealignAfterAdd(all, plan, nextFreeRowId()).size > 0;
    const op = createOp({
      changes: plan.changes,
      ...(twoSteps ? { perform: () => addThenFollow(op, plan, addActions, all) } : { actions: addActions }),
    });
    return submit(op, {
      onSuccess: (result) => {
        const newId = Number(twoSteps ? result?.newId : result?.retValues?.[0]);
        const hasId = Number.isInteger(newId) && newId > 0;
        if (hasId && !findRow(newId)) rows = [...rows, { id: newId, ...fields }];
        rows = withFields(rows, result?.followChanges);
        collapsedZoneKeys.delete(section.zoneKey);
        if (floor) collapsedFloorKeys.delete(floorCollapseKey(section.zoneKey, floor.key));
        // Affichage par étage : la ligne étage qui reçoit (« Sans étage » au niveau zone).
        collapsedStoreyKeys.delete(storeyCollapseKey(floor ? floor.key : ""));
        for (let container = group; container; container = container.parentGroup) {
          collapsedGroupKeys.delete(groupCollapseKey(container.rowId));
        }
        render();
        if (hasId && !meeting) table.startEditing(newId, "name");
        info(addedText);
      },
      onFailure: (error, dropped) => fail(meeting ? "Ajout de la réunion impossible :" : "Ajout de la tâche impossible :", error, dropped),
    });
  }

  // Nouveau cycle à la fin d'un étage, ou sous-cycle à la fin d'un cycle : une seule écriture
  // (la ligne et, avec la colonne Ordre, les rangs du conteneur). Le nom passe aussitôt en saisie.
  function handleAddCycle(zoneKey, floorKey = "", parentGroupRowId = null) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    if (templateColumns === false) {
      setStatus(MESSAGES.noCycleColumns, "error");
      return Promise.resolve();
    }
    const project = getProject();
    if (!project) return Promise.resolve();
    const plan = planCycleInsert({
      sections: allSections(),
      zoneKey,
      floorKey,
      parentGroupRowId,
      canOrder: orderColumn === true,
      projectName: project.name,
    });
    if (!plan) return Promise.resolve();
    const { fields, parent, floor } = plan;
    clearStatus();
    return submit(createOp({
      changes: plan.changes,
      actions: [["AddRecord", PLANNING_TABLE, null, fields], ...buildUpdateActions(plan.changes)],
    }), {
      onSuccess: (result) => {
        const newId = Number(result?.retValues?.[0]);
        const hasId = Number.isInteger(newId) && newId > 0;
        if (hasId && !findRow(newId)) rows = [...rows, { id: newId, ...fields }];
        // Grist réutilise les ids : un ancien repli ne doit pas s'appliquer au nouveau cycle.
        if (hasId) collapsedGroupKeys.delete(groupCollapseKey(newId));
        collapsedZoneKeys.delete(zoneKey);
        collapsedFloorKeys.delete(floorCollapseKey(zoneKey, floor.key));
        collapsedStoreyKeys.delete(storeyCollapseKey(floor.key));
        for (let container = parent; container; container = container.parentGroup) {
          collapsedGroupKeys.delete(groupCollapseKey(container.rowId));
        }
        render();
        if (hasId) table.startEditingGroup(newId);
        info(parent ? `Sous-cycle ajouté dans « ${parent.name} ».` : `Cycle ajouté dans l'étage « ${floor.name} ».`);
      },
      onFailure: (error, dropped) => {
        if (describeWriteError(error) === MESSAGES.noTemplateColumns) {
          templateColumns = false;
          render();
          setStatus(MESSAGES.noCycleColumns, "error");
          return;
        }
        fail("Ajout du cycle impossible :", error, dropped);
      },
    });
  }

  function handleDeleteTask(taskId) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    const task = findTask(taskId);
    if (!task || !findRow(taskId)) return Promise.resolve();
    if (!confirm(`Supprimer la tâche « ${task.name} » ?`)) return Promise.resolve();
    // Avec Lien : la chaîne se referme à sa place, les liens qui la désignaient sont effacés, et un
    // cycle en parallèle le reste.
    const changes = withParallelRealign(
      planTaskRemoval({ sections: allSections(), taskId, canLink: templateColumns === true }),
      [taskId]
    );
    clearStatus();
    return submit(createOp({
      changes,
      removals: [taskId],
      actions: [["RemoveRecord", PLANNING_TABLE, taskId], ...buildUpdateActions(changes)],
    }), {
      onSuccess: () => info(`Tâche « ${task.name} » supprimée.`),
      onFailure: (error, dropped) => fail("Suppression de la tâche impossible :", error, dropped),
    });
  }

  // Colonnes qu'exige un étage créé d'après le modèle : refus expliqué si l'une manque.
  function refuseFloorTemplate() {
    if (floorColumn === false) {
      setStatus(MESSAGES.noFloorColumn, "error");
      return true;
    }
    if (templateColumns === false) {
      setStatus(MESSAGES.noTemplateColumns, "error");
      return true;
    }
    return false;
  }

  // « Ajouter un étage » sur une zone : un étage « Nouvel étage » (ou « Nouvel étage 2 »…) dont le
  // nom passe aussitôt en saisie. Par étage, le nom est libre dans tout le projet, pour que le nouvel
  // étage arrive seul sur sa ligne étage, où s'ouvre la saisie.
  function handleAddFloor(zoneKey) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    if (refuseFloorTemplate()) return Promise.resolve();
    const project = getProject();
    const section = findSection(zoneKey);
    if (!project || !section || section.zoneKey === NO_ZONE_KEY) return Promise.resolve();
    const name = nextFloorName(layout === LAYOUT_FLOOR ? allSections().flatMap((each) => each.floors) : section.floors);
    return addFloorFromTemplate(project, [section], name, (floorKey) => {
      if (layout === LAYOUT_FLOOR) table.startEditingStorey(floorKey);
      else table.startEditingFloor(section.zoneKey, floorKey);
      info(`Étage ajouté dans « ${section.label} ».`);
    });
  }

  // « Ajouter un étage… » (clic droit, affichage par étage) : la fenêtre propose le nom et les zones
  // du projet à cocher (la zone cliquée l'est d'avance) ; « Créer » passe par handleCreateStorey.
  let floorDialog = null;
  // Projet pour lequel la fenêtre a été ouverte : elle se ferme s'il change.
  let floorProject = "";
  function refuseStoreyAdd() {
    if (!isEditable()) {
      refuseLocked();
      return true;
    }
    if (zoneFilter) {
      setStatus(MESSAGES.storeyAddFiltered, "error");
      return true;
    }
    return refuseFloorTemplate();
  }

  function namedSections() {
    return allSections().filter((section) => section.zoneKey !== NO_ZONE_KEY);
  }

  function handleAddStorey(zoneKey = "") {
    if (refuseStoreyAdd()) return Promise.resolve();
    const project = getProject();
    if (!project) return Promise.resolve();
    // Sans zone nommée, la fenêtre s'ouvre quand même : on y crée la première.
    floorDialog ||= createFloorDialog({
      onSubmit: ({ name, zoneKeys, newZones }) => handleCreateStorey(name, zoneKeys, newZones),
    });
    floorProject = toText(project.name);
    floorDialog.open({
      // Nom libre dans tout le projet, « Sans zone » compris : ses étages ont aussi leur ligne étage.
      name: nextFloorName(allSections().flatMap((section) => section.floors)),
      zones: namedSections().map((section) => ({ zoneKey: section.zoneKey, label: section.label })),
      checked: zoneKey ? [zoneKey] : [],
      takenZones: (name) => zonesWithFloorName(allSections(), name),
      checkZoneName: (raw) => checkNewZoneName(raw, { sections: allSections() }),
      validate: (name, zoneKeys, newZones) => validateNewStorey(name, zoneKeys, { sections: allSections(), newZones }),
    });
    return Promise.resolve();
  }

  // « Créer » : l'étage d'après le modèle dans chaque zone cochée et dans chaque nouvelle zone (avec
  // sa ligne vide qui la garde), tout ou rien. Tout est revérifié sur les zones d'à présent (la
  // fenêtre a pu rester ouverte pendant un changement).
  function handleCreateStorey(name, zoneKeys, newZones = []) {
    if (refuseStoreyAdd()) return Promise.resolve();
    const project = getProject();
    if (!project) return Promise.resolve();
    const result = validateNewStorey(name, zoneKeys, { sections: allSections(), newZones });
    if (!result.ok) {
      setStatus(result.error, "error");
      return Promise.resolve();
    }
    const existing = namedSections().filter((section) => result.zoneKeys.includes(section.zoneKey));
    const created = result.newZones.map(({ zoneKey, label }) => ({ zoneKey, zoneName: label, label, floors: [] }));
    const anchors = created.map(({ zoneName }) => buildZoneAnchorRow({ zoneName, projectName: project.name }));
    const total = existing.length + created.length;
    return addFloorFromTemplate(project, [...existing, ...created], result.name, () => {
      if (total === 1) {
        info(created.length
          ? `Zone « ${created[0].label} » créée, avec l'étage « ${result.name} ».`
          : `Étage « ${result.name} » ajouté dans « ${existing[0].label} ».`);
        return;
      }
      const fresh = created.length
        ? `, dont ${created.length} nouvelle${created.length > 1 ? "s" : ""}`
        : "";
      info(`Étage « ${result.name} » ajouté dans ${total} zones${fresh}.`);
    }, { anchors });
  }

  // « Ajouter « R+1 » dans « Zone 3 » » sur une ligne étage (affichage par étage) : l'étage du même
  // nom, d'après le modèle, dans une zone qui ne l'a pas. Jamais dans une zone masquée par le filtre.
  function handleAddZoneToFloor(floorKey, zoneKey) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    if (zoneFilter) {
      setStatus(MESSAGES.storeyAddZoneFiltered, "error");
      return Promise.resolve();
    }
    if (!zoneKey) {
      setStatus(MESSAGES.storeyInAllZones, "error");
      return Promise.resolve();
    }
    if (refuseFloorTemplate()) return Promise.resolve();
    const project = getProject();
    const all = allSections();
    const entries = storeyFloorsOf(all, floorKey);
    const section = all.find((candidate) => candidate.zoneKey === zoneKey) || null;
    if (!project || !entries.length || !section || section.zoneKey === NO_ZONE_KEY) return Promise.resolve();
    if (findFloor(section, floorKey)) return Promise.resolve();
    // Le nom de la ligne étage : celui de sa première zone.
    const name = entries[0].floor.name;
    return addFloorFromTemplate(project, [section], name, () => {
      info(`Étage « ${name} » ajouté dans « ${section.label} ».`);
    });
  }

  // Nouvel étage `name` d'après le modèle, dans chacune des zones `sections` : leurs lignes (celles du modèle, plus la ligne
  // étage) en une écriture, puis Parent et Lien de chaque zone une fois les ids connus. Tout ou rien : si le second
  // temps échoue, toutes les lignes créées sont retirées, rien de bancal ne reste dans Grist. Réussi :
  // l'étage est déplié (zones, étages de zone, ligne étage), puis `onAdded(floorKey)`. `anchors` : lignes
  // vides des zones créées avec l'étage, ajoutées en fin d'écriture (sans Parent ni Lien).
  function addFloorFromTemplate(project, sections, name, onAdded, { anchors = [] } = {}) {
    // Le modèle est lu une fois par opération, pour toutes les zones.
    const { template, invalid } = getFloorTemplate();
    const perSection = sections.map((section) => (
      buildFloorFromTemplate({
        floorName: name,
        zoneName: section.zoneName,
        projectName: project.name,
        template,
        withFormworkCheck: formworkCheckColumn === true,
      })
    ));
    // Les lignes vides des nouvelles zones suivent toutes les lignes du modèle, dans la même écriture.
    const newRows = [...perSection.flat(), ...anchors.map((anchor) => completeZoneAnchorRow(anchor, perSection[0]?.[0]))];
    clearStatus();
    // `op` est référencé depuis `perform` (fermeture) : le second temps de l'écriture doit
    // revérifier le contexte capturé au premier (submit ne le revérifie qu'une fois, avant
    // `perform`).
    const op = createOp({
      perform: async () => {
        const added = await write([buildBulkAddAction(newRows)]);
        const ids = Array.isArray(added?.retValues?.[0]) ? added.retValues[0].map(Number) : [];
        try {
          assertSameContext(op.context);
          // Les ids rendus se répartissent entre les zones selon le nombre de lignes de chacune.
          let offset = 0;
          const links = perSection.map((sectionRows) => {
            const own = buildTemplateLinks(ids.slice(offset, offset + sectionRows.length), template);
            offset += sectionRows.length;
            return own;
          });
          await write(links.map((own) => own.action));
          const linkFields = new Map();
          links.forEach((own) => own.fieldsById.forEach((fields, id) => linkFields.set(id, fields)));
          return { ids, linkFields };
        } catch (error) {
          const created = ids.filter((id) => Number.isInteger(id) && id > 0);
          let cleanupFailed = false;
          if (created.length) {
            try {
              // Annulation de notre propre écriture : directement par docApi, pas par write(),
              // pour qu'un « Editer » désactivé entre les deux temps ne la bloque pas aussi.
              await docApi.applyUserActions([["BulkRemoveRecord", PLANNING_TABLE, created]]);
            } catch (cleanupError) {
              console.error("Lignes de l'étage incomplet non retirées :", cleanupError);
              cleanupFailed = true;
            }
          }
          const message = describeWriteError(error);
          const failure = new Error(MESSAGES.templateFailed, { cause: error });
          failure.userMessage = cleanupFailed
            ? floorCleanupFailedMessage(name)
            : message === MESSAGES.contextChanged
              ? MESSAGES.contextChanged
              : message === MESSAGES.noTemplateColumns
                ? MESSAGES.noTemplateColumns
                : MESSAGES.templateFailed;
          throw failure;
        }
      },
    });
    return submit(op, {
      onSuccess: ({ ids, linkFields }) => {
        const known = new Set(rows.map((row) => Number(row?.[TASK_COLUMNS.id])));
        // Une relecture partagée a pu arriver entre les deux temps de l'écriture : les 26
        // lignes sont alors déjà dans `rows`, sans Parent ni Lien — à compléter, pas à ignorer.
        rows = rows.map((row) => {
          const fields = linkFields.get(Number(row?.[TASK_COLUMNS.id]));
          return fields ? { ...row, ...fields } : row;
        });
        const added = newRows
          .map((fields, index) => ({ id: ids[index], ...fields, ...(linkFields.get(ids[index]) || {}) }))
          .filter((row) => !known.has(row.id));
        rows = [...rows, ...added];
        const floorKey = floorKeyOf(name);
        // Grist réutilise les ids : un ancien repli (étage ou cycle supprimé) ne doit pas
        // s'appliquer au nouvel étage. Le nouvel étage est aussi déplié d'après la spec.
        sections.forEach(({ zoneKey }) => {
          collapsedZoneKeys.delete(zoneKey);
          collapsedFloorKeys.delete(floorCollapseKey(zoneKey, floorKey));
        });
        collapsedStoreyKeys.delete(storeyCollapseKey(floorKey));
        ids.forEach((id) => collapsedGroupKeys.delete(groupCollapseKey(id)));
        render();
        onAdded(floorKey);
        if (invalid) info("Modèle d'étage du projet illisible : étage créé avec le modèle d'origine.");
      },
      onFailure: (error, dropped) => {
        const message = describeWriteError(error);
        if (message === MESSAGES.noFloorColumn) floorColumn = false;
        if (message === MESSAGES.noTemplateColumns) templateColumns = false;
        render();
        fail("Ajout de l'étage impossible :", error, dropped);
      },
    });
  }

  // Renommer : la ligne-étage et le Groupe de ses tâches changent ensemble, affichés tout de
  // suite comme une saisie.
  function handleRenameFloor(zoneKey, floorKey, rawValue) {
    if (!isEditable()) {
      refuseLocked();
      return;
    }
    const section = findSection(zoneKey);
    const floor = findFloor(section, floorKey);
    if (!floor) return;
    const result = validateFloorName(rawValue, { floors: section.floors, currentKey: floor.key });
    if (!result.ok) {
      setStatus(result.error, "error");
      render();
      return;
    }
    if (result.name === floor.name) {
      render();
      return;
    }
    const changes = buildFloorRenameChanges(floor, result.name);
    // Le repli suit l'étage sous son nouveau nom.
    if (collapsedFloorKeys.delete(floorCollapseKey(zoneKey, floor.key))) {
      collapsedFloorKeys.add(floorCollapseKey(zoneKey, result.key));
    }
    clearStatus();
    void submit(createOp({ changes, actions: buildFloorRenameActions(floor, result.name) }), {
      onFailure: (error, dropped) => fail("Renommage de l'étage impossible :", error, dropped),
    });
  }

  // Renommer une ligne étage (affichage par étage) : l'étage dans toutes les zones du projet qui
  // l'ont, filtre de zone ou non (sinon il se couperait en deux lignes une fois le filtre retiré).
  // Une seule écriture ; le nom est vérifié dans chacune de ses zones.
  function handleRenameStorey(floorKey, rawValue) {
    if (!isEditable()) {
      refuseLocked();
      return;
    }
    const all = allSections();
    const entries = storeyFloorsOf(all, floorKey);
    if (!entries.length) return;
    const result = validateStoreyRename(rawValue, { sections: all, floorKey });
    if (!result.ok) {
      setStatus(result.error, "error");
      render();
      return;
    }
    if (entries.every(({ floor }) => floor.name === result.name)) {
      render();
      return;
    }
    const { changes, actions } = buildStoreyRename(entries, result.name);
    // Les replis suivent l'étage sous son nouveau nom : la ligne étage et l'étage de chaque zone.
    if (collapsedStoreyKeys.delete(storeyCollapseKey(floorKey))) {
      collapsedStoreyKeys.add(storeyCollapseKey(result.key));
    }
    entries.forEach(({ section }) => {
      if (collapsedFloorKeys.delete(floorCollapseKey(section.zoneKey, floorKey))) {
        collapsedFloorKeys.add(floorCollapseKey(section.zoneKey, result.key));
      }
    });
    clearStatus();
    void submit(createOp({ changes, actions }), {
      onSuccess: () => info(`Étage renommé dans ${zoneCountText(entries.length)}.`),
      onFailure: (error, dropped) => fail("Renommage de l'étage impossible :", error, dropped),
    });
  }

  function handleDeleteFloor(zoneKey, floorKey) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    const section = findSection(zoneKey);
    const floor = findFloor(section, floorKey);
    if (!floor) return Promise.resolve();
    // Par étage, l'étage se répète dans plusieurs zones : la question nomme la zone.
    const question = layout === LAYOUT_FLOOR
      ? buildFloorDeleteQuestion(floor, { zoneLabel: section.label })
      : buildFloorDeleteQuestion(floor);
    if (!confirm(question)) return Promise.resolve();
    const removals = floorRemovalIds(floor);
    // Avec Lien : les liens des autres tâches vers les lignes supprimées sont effacés.
    const changes = planOrphanLinks({ sections: allSections(), removedIds: removals, canLink: templateColumns === true });
    clearStatus();
    return submit(createOp({
      changes,
      removals,
      actions: [...buildFloorDeleteActions(floor), ...buildUpdateActions(changes)],
    }), {
      onSuccess: () => {
        // Grist réutilise les ids : sans ce nettoyage, un étage recréé plus tard avec les
        // mêmes ids retrouverait les replis de celui-ci.
        collapsedFloorKeys.delete(floorCollapseKey(zoneKey, floor.key));
        floor.groups.forEach((group) => collapsedGroupKeys.delete(groupCollapseKey(group.rowId)));
        info(`Étage « ${floor.name} » supprimé.`);
      },
      onFailure: (error, dropped) => fail("Suppression de l'étage impossible :", error, dropped),
    });
  }

  // « Supprimer l'étage » sur une ligne étage (affichage par étage) : l'étage dans toutes ses
  // zones, en une seule écriture, après confirmation. Jamais pendant un filtre de zone : rien ne
  // se supprime dans une zone qu'on ne voit pas.
  function handleDeleteStorey(floorKey) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    if (zoneFilter) {
      setStatus(MESSAGES.storeyDeleteFiltered, "error");
      return Promise.resolve();
    }
    const all = allSections();
    const entries = storeyFloorsOf(all, floorKey);
    if (!entries.length) return Promise.resolve();
    const { name } = entries[0].floor;
    const taskCount = entries.reduce((count, { floor }) => count + floor.tasks.length, 0);
    if (!confirm(buildStoreyDeleteQuestion({ name, zoneCount: entries.length, taskCount }))) return Promise.resolve();
    const removals = storeyRemovalIds(entries);
    // Avec Lien : les liens des autres tâches vers les lignes supprimées sont effacés.
    const changes = planOrphanLinks({ sections: all, removedIds: removals, canLink: templateColumns === true });
    clearStatus();
    return submit(createOp({
      changes,
      removals,
      actions: [["BulkRemoveRecord", PLANNING_TABLE, removals], ...buildUpdateActions(changes)],
    }), {
      onSuccess: () => {
        // Grist réutilise les ids, et un étage recréé sous ce nom ne doit pas naître replié.
        collapsedStoreyKeys.delete(storeyCollapseKey(floorKey));
        entries.forEach(({ section, floor }) => {
          collapsedFloorKeys.delete(floorCollapseKey(section.zoneKey, floor.key));
          floor.groups.forEach((group) => collapsedGroupKeys.delete(groupCollapseKey(group.rowId)));
        });
        info(`Étage « ${name} » supprimé dans ${zoneCountText(entries.length)}.`);
      },
      onFailure: (error, dropped) => fail("Suppression de l'étage impossible :", error, dropped),
    });
  }

  // Renommer un cycle ou un sous-groupe : sa ligne seulement (ses tâches pointent vers son id).
  function handleRenameGroup(groupRowId, rawValue) {
    if (!isEditable()) {
      refuseLocked();
      return;
    }
    const group = findGroup(sections, groupRowId);
    if (!group) return;
    const result = validateGroupName(rawValue);
    if (!result.ok) {
      setStatus(result.error, "error");
      render();
      return;
    }
    if (result.name === group.name) {
      render();
      return;
    }
    clearStatus();
    void submit(createOp({
      changes: new Map([[group.rowId, { [TASK_COLUMNS.name]: result.name }]]),
      actions: [buildGroupRenameAction(group, result.name)],
    }), {
      onFailure: (error, dropped) => fail("Renommage impossible :", error, dropped),
    });
  }

  // Supprimer un cycle ou un sous-groupe : sa ligne et tout son contenu, après confirmation.
  function handleDeleteGroup(groupRowId) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    const group = findGroup(sections, groupRowId);
    if (!group) return Promise.resolve();
    if (!confirm(buildGroupDeleteQuestion(group))) return Promise.resolve();
    const removals = groupRemovalIds(group);
    // Avec Lien : la chaîne se referme à la place du cycle, les liens vers ses lignes sont effacés,
    // et un cycle en parallèle le reste.
    const changes = withParallelRealign(
      planCycleRemoval({ sections: allSections(), groupRowId, canLink: templateColumns === true }),
      removals
    );
    clearStatus();
    return submit(createOp({
      changes,
      removals,
      actions: [...buildGroupDeleteActions(group), ...buildUpdateActions(changes)],
    }), {
      onSuccess: () => {
        // Même raison que pour un étage supprimé : les ids réutilisés ne doivent pas hériter
        // d'un repli du cycle ou sous-groupe supprimé.
        collapsedGroupKeys.delete(groupCollapseKey(group.rowId));
        descendantGroups(group).forEach((child) => collapsedGroupKeys.delete(groupCollapseKey(child.rowId)));
        info(`« ${group.name} » supprimé.`);
      },
      onFailure: (error, dropped) => fail("Suppression impossible :", error, dropped),
    });
  }

  // Glisser-déposer : la tâche change de conteneur et / ou de place (colonne Ordre) ; avec Ordre
  // et Lien, la chaîne se referme à l'ancienne place et se renoue à la nouvelle, et les dates
  // suivent (voir planTaskMove) ; glissée dans un cycle en parallèle, elle finit avec sa tâche
  // pilote. Le conteneur visé est déplié.
  function handleMoveTask(taskId, target) {
    if (!isEditable()) {
      refuseLocked();
      return;
    }
    const task = findTask(taskId);
    if (!task || !findRow(taskId) || !target) return;
    const changes = withParallelRealign(planTaskMove({
      sections: allSections(),
      taskId,
      target,
      canOrder: orderColumn === true,
      canLink: templateColumns === true,
    }));
    if (!changes.size) return;
    collapsedZoneKeys.delete(target.zoneKey);
    if (target.floorKey) collapsedFloorKeys.delete(floorCollapseKey(target.zoneKey, target.floorKey));
    collapsedStoreyKeys.delete(storeyCollapseKey(target.floorKey || ""));
    for (let container = findGroup(sections, target.groupRowId); container; container = container.parentGroup) {
      collapsedGroupKeys.delete(groupCollapseKey(container.rowId));
    }
    clearStatus();
    void submit(createOp({ changes, actions: buildUpdateActions(changes) }), {
      onFailure: (error, dropped) => fail("Déplacement de la tâche impossible :", error, dropped),
    });
  }

  // Glisser-déposer d'un cycle ou d'un sous-cycle : une seule écriture (Parent, Nature, rangs et, avec
  // Lien, chaîne et dates : voir planCycleMove ; un cycle en parallèle le reste). Le conteneur
  // d'arrivée et ses parents sont dépliés.
  function handleMoveCycle(groupRowId, target) {
    if (!isEditable()) {
      refuseLocked();
      return;
    }
    if (orderColumn !== true || templateColumns !== true || !target) return;
    const changes = withParallelRealign(planCycleMove({
      sections: allSections(),
      groupRowId,
      target,
      canLink: templateColumns === true,
    }));
    if (!changes.size) return;
    collapsedZoneKeys.delete(target.zoneKey);
    if (target.floorKey) collapsedFloorKeys.delete(floorCollapseKey(target.zoneKey, target.floorKey));
    collapsedStoreyKeys.delete(storeyCollapseKey(target.floorKey || ""));
    for (let container = findGroup(sections, target.groupRowId); container; container = container.parentGroup) {
      collapsedGroupKeys.delete(groupCollapseKey(container.rowId));
    }
    clearStatus();
    void submit(createOp({ changes, actions: buildUpdateActions(changes) }), {
      onFailure: (error, dropped) => fail("Déplacement du cycle impossible :", error, dropped),
    });
  }

  // Passer un cycle en escalier ou en parallèle : une seule écriture, les liens de son contenu et de
  // la tâche qui le suit, et les dates qui en découlent (voir planCycleMode). Un lien qui fermerait
  // une boucle n'est pas posé : le message dit alors, d'après le mode relu, que le cycle n'a changé
  // qu'en partie, ou pas.
  function handleSetCycleMode(groupRowId, mode) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    const group = findGroup(sections, groupRowId);
    if (templateColumns !== true || !group) return Promise.resolve();
    const changes = planCycleMode({ sections: allSections(), groupRowId, mode, canLink: true });
    // Un cycle qui l'englobe et se lit alors en parallèle garde sa tâche la plus longue comme tâche
    // pilote : même écriture.
    if (changes.size) mergeChanges(changes, planParentsParallel({ rows: rowsAfter(changes), groupRowId }));
    const modeLabel = mode === "series" ? "en escalier" : "en parallèle";
    // Le mode tel qu'affiché, écritures en attente comprises.
    const reached = () => cycleModes(sections).get(groupRowId) === mode;
    clearStatus();
    if (!changes.size) {
      info(reached()
        ? `« ${group.name} » est déjà ${modeLabel}.`
        : `« ${group.name} » n'a pas pu passer ${modeLabel}.`);
      return Promise.resolve();
    }
    return submit(createOp({ changes, actions: buildUpdateActions(changes) }), {
      onSuccess: () => info(reached()
        ? `« ${group.name} » passé ${modeLabel}.`
        : `« ${group.name} » n'est passé qu'en partie ${modeLabel}.`),
      onFailure: (error, dropped) => fail("Changement de mode du cycle impossible :", error, dropped),
    });
  }

  // Menu d'une tâche d'étage : la choisir comme tâche contrôlée par rapport au coffrage — les
  // autres tâches cochées de l'étage sont décochées dans la même écriture — ou la décocher,
  // ce qui rend à l'étage son choix par défaut.
  function handleSetFormworkCheck(taskId, checked) {
    if (!isEditable()) {
      refuseLocked();
      return Promise.resolve();
    }
    const task = findTask(taskId);
    if (!task || !findRow(taskId) || !task.floorKey) return Promise.resolve();
    if (formworkCheckColumn === false) {
      setStatus(MESSAGES.noCheckColumn, "error");
      return Promise.resolve();
    }
    const controls = readControlTasks(displayedRows());
    const current = controls.get(taskId);
    const floorLabel = `l'étage « ${task.groupName} »`;
    if (checked && current && !current.chosen) {
      clearStatus();
      info(`« ${task.name} » est déjà la tâche contrôlée de ${floorLabel}, par défaut.`);
      return Promise.resolve();
    }
    if (Boolean(checked) === Boolean(current?.chosen)) return Promise.resolve();
    const column = TASK_COLUMNS.formworkCheck;
    const changes = new Map();
    if (checked) {
      controls.forEach((entry, otherId) => {
        const sameFloor = entry.zoneKey === task.zoneKey && entry.floorKey === task.floorKey;
        if (entry.chosen && sameFloor) changes.set(otherId, { [column]: false });
      });
    }
    changes.set(taskId, { [column]: Boolean(checked) });
    const rowIds = [...changes.keys()];
    clearStatus();
    return submit(createOp({
      changes,
      actions: [["BulkUpdateRecord", PLANNING_TABLE, rowIds, { [column]: rowIds.map((rowId) => changes.get(rowId)[column]) }]],
    }), {
      onSuccess: () => info(checked
        ? `« ${task.name} » est maintenant la tâche contrôlée par rapport au coffrage de ${floorLabel}.`
        : `L'étage « ${task.groupName} » revient à sa tâche contrôlée par défaut.`),
      onFailure: (error, dropped) => {
        if (describeWriteError(error) === MESSAGES.noCheckColumn) formworkCheckColumn = false;
        fail("Choix de la tâche contrôlée impossible :", error, dropped);
      },
    });
  }

  // Les lignes affichées une fois une opération faite (champs par ligne, lignes retirées).
  function rowsAfter(changes, removals = []) {
    const removed = new Set(removals);
    return displayedRows()
      .filter((row) => !removed.has(Number(row?.[TASK_COLUMNS.id])))
      .map((row) => {
        const fields = changes.get(Number(row?.[TASK_COLUMNS.id]));
        return fields ? { ...row, ...fields } : row;
      });
  }

  // Les champs qui, avec Lien, gardent en parallèle chaque cycle qui l'était, après une opération
  // (champs par ligne, lignes retirées) : voir planParallelRealign.
  function parallelRealignOf(changes, removals = []) {
    if (templateColumns !== true || (!changes.size && !removals.length)) return new Map();
    return planParallelRealign({ before: allSections(), rows: rowsAfter(changes, removals), canLink: true });
  }

  // Une opération complétée pour que chaque cycle qui était en parallèle le reste : tout part dans la
  // même écriture.
  function withParallelRealign(changes, removals = []) {
    return mergeChanges(changes, parallelRealignOf(changes, removals));
  }

  // Toutes les zones du projet, sans le filtre du bandeau : la fenêtre « Lien Structure » les
  // montre toutes.
  function allSections() {
    const project = getProject();
    return project ? sectionsOf(displayedRows(), getSharedZones(project)) : [];
  }

  // Fenêtre « Lien Structure » : mémorise le coffrage d'un étage (formworkNumber : son N° ;
  // "" : délier ; absent : inchangé) et / ou pose une date de diffusion sur le début de l'étage
  // (date). Une seule opération : le lien et les dates s'écrivent ensemble, ou pas du tout. La
  // réponse arrive quand Grist a répondu.
  function applyStructureLink({ zoneKey, floorKey, formworkNumber, date } = {}) {
    const refusal = (error) => Promise.resolve({ ok: false, error });
    if (!isEditable()) return refusal(lockedMessage());
    const linking = formworkNumber !== undefined;
    if (linking && structureLinkColumn === false) return refusal(MESSAGES.noLinkColumn);
    const all = allSections();
    const floor = findFloor(all.find((section) => section.zoneKey === zoneKey) || null, floorKey);
    if (!floor) return refusal(MESSAGES.floorGone);
    const changes = new Map();
    const actions = [];
    if (linking) {
      if (!floor.rowIds.length) return refusal(MESSAGES.noFloorRow);
      const number = toText(formworkNumber);
      const shown = displayedRows();
      const rowIds = floor.rowIds.filter((rowId) => {
        const row = shown.find((candidate) => Number(candidate?.[TASK_COLUMNS.id]) === rowId);
        return toText(row?.[TASK_COLUMNS.structureLink]) !== number;
      });
      if (rowIds.length) {
        rowIds.forEach((rowId) => changes.set(rowId, { [TASK_COLUMNS.structureLink]: number }));
        actions.push(["BulkUpdateRecord", PLANNING_TABLE, rowIds, { [TASK_COLUMNS.structureLink]: rowIds.map(() => number) }]);
      }
    }
    if (date != null) {
      const { anchor } = findFloorStart(floor.tasks);
      if (!anchor) return refusal(MESSAGES.noPlanTask);
      const moved = moveTaskStart(anchor, date);
      if (!moved.ok) return refusal(MESSAGES.badIssueDate);
      if (Object.keys(moved.fields).length) {
        changes.set(anchor.id, moved.fields);
        actions.push(["UpdateRecord", PLANNING_TABLE, anchor.id, moved.fields]);
      }
      // Même si l'ancre ne bouge pas : un fond de plan retouché à la main est recalé sur elle.
      const updates = cascadeFrom(moved.task, all.flatMap((section) => section.tasks));
      if (updates.length) {
        const fieldsList = updates.map(dateFieldsOf);
        updates.forEach((update, index) => changes.set(update.id, fieldsList[index]));
        actions.push(["BulkUpdateRecord", PLANNING_TABLE, updates.map((update) => update.id), toColumns(fieldsList)]);
      }
    }
    if (!actions.length) return Promise.resolve({ ok: true });
    clearStatus();
    // Une opération écartée par l'échec d'une précédente n'appelle aucun des deux retours.
    let outcome = { ok: false, error: describeWriteError(null) };
    return submit(createOp({ changes, actions }), {
      onSuccess: () => {
        outcome = { ok: true };
      },
      onFailure: (error, dropped) => {
        const message = describeWriteError(error);
        if (message === MESSAGES.noLinkColumn) structureLinkColumn = false;
        fail("Lien Structure impossible :", error, dropped);
        outcome = { ok: false, error: message };
      },
    }).then(() => outcome);
  }

  // Onglet « Tâche contrôlée » de la fenêtre « Paramètre » : la tâche `key` (voir
  // controlTaskChoices) devient la tâche contrôlée par rapport au coffrage de chaque étage du
  // projet qui l'a — toutes zones, avec ou sans filtre du bandeau — en une seule écriture ; les
  // autres tâches cochées de ces étages sont décochées. Un étage qui n'a pas cette tâche n'est pas
  // modifié. La réponse arrive quand Grist a répondu : { ok: true, change, current, missing }
  // (libellés des étages changés, déjà à jour, sans la tâche) ou { ok: false, error }.
  function applyControlTask({ key } = {}) {
    const refusal = (error) => Promise.resolve({ ok: false, error });
    if (!isEditable()) return refusal(lockedMessage());
    if (!loaded || readError) return refusal(MESSAGES.controlNotReady);
    if (formworkCheckColumn === false) return refusal(MESSAGES.noCheckColumn);
    const plan = planControlTask({ sections: allSections(), rows: displayedRows(), key });
    if (!plan.found) return refusal(MESSAGES.controlTaskGone);
    const report = { change: plan.change, current: plan.current, missing: plan.missing };
    if (!plan.changes.size) return Promise.resolve({ ok: true, ...report });
    const column = TASK_COLUMNS.formworkCheck;
    const rowIds = [...plan.changes.keys()];
    clearStatus();
    // Une opération écartée par l'échec d'une précédente n'appelle aucun des deux retours.
    let outcome = { ok: false, error: describeWriteError(null) };
    return submit(createOp({
      changes: plan.changes,
      actions: [["BulkUpdateRecord", PLANNING_TABLE, rowIds, { [column]: rowIds.map((rowId) => plan.changes.get(rowId)[column]) }]],
    }), {
      onSuccess: () => {
        outcome = { ok: true, ...report };
        info(`Tâche contrôlée par rapport au coffrage changée dans ${floorCountText(plan.change.length)}.`);
      },
      onFailure: (error, dropped) => {
        const message = describeWriteError(error);
        if (message === MESSAGES.noCheckColumn) formworkCheckColumn = false;
        fail("Changement de la tâche contrôlée impossible :", error, dropped);
        outcome = { ok: false, error: message };
      },
    }).then(() => outcome);
  }

  function toggleZone(zoneKey) {
    if (collapsedZoneKeys.has(zoneKey)) collapsedZoneKeys.delete(zoneKey);
    else collapsedZoneKeys.add(zoneKey);
    render();
  }

  function toggleFloor(zoneKey, floorKey) {
    const key = floorCollapseKey(zoneKey, floorKey);
    if (collapsedFloorKeys.has(key)) collapsedFloorKeys.delete(key);
    else collapsedFloorKeys.add(key);
    render();
  }

  function toggleGroup(groupRowId) {
    const key = groupCollapseKey(groupRowId);
    if (collapsedGroupKeys.has(key)) collapsedGroupKeys.delete(key);
    else collapsedGroupKeys.add(key);
    render();
  }

  // Ligne étage (affichage par étage) ; `floorKey` vide : le bloc « Sans étage ».
  function toggleStorey(floorKey) {
    const key = storeyCollapseKey(floorKey);
    if (collapsedStoreyKeys.has(key)) collapsedStoreyKeys.delete(key);
    else collapsedStoreyKeys.add(key);
    render();
  }

  function bind() {
    if (bound) return;
    bound = true;
    // Les changements de Planning_Projet arrivent par la surveillance de main.js
    // (options de signal du relais, sans sondage), qui appelle refresh().
    context?.subscribe?.(() => {
      // Projet changé : la fenêtre de lien montrait l'ancien.
      if (linkDialog && toText(getProject()?.name) !== linkProject) linkDialog.close();
      if (floorDialog && toText(getProject()?.name) !== floorProject) floorDialog.close();
      void load();
    });
    context?.watchProjectZones?.((zones, meta = {}) => {
      sharedZones = Array.isArray(zones) ? zones : [];
      sharedZonesProjectKeys = new Set(
        (Array.isArray(meta.projectNames) ? meta.projectNames : []).map(toProjectKey).filter(Boolean)
      );
      render();
    });
  }

  return {
    setActive(nextActive) {
      const wasActive = active;
      active = Boolean(nextActive);
      if (!active) {
        loadToken += 1;
        linkDialog?.close();
        floorDialog?.close();
        return;
      }
      bind();
      if (!wasActive) {
        // Le planning Structure a pu changer pendant que la vue était fermée.
        startsDue = true;
        void load();
      }
    },
    setEditingEnabled(enabled) {
      editingEnabled = Boolean(enabled);
      // Tableau verrouillé : la fenêtre de lien se ferme.
      if (!editingEnabled) {
        linkDialog?.close();
        floorDialog?.close();
      }
      render();
    },
    setZoneFilter(zoneName) {
      const next = toText(zoneName);
      if (next === zoneFilter) return;
      zoneFilter = next;
      render();
    },
    // Affichage du projet : "floor" (par étage), toute autre valeur par zone. Les clés de repli n'ont
    // pas le même sens d'un affichage à l'autre : tout est déplié au changement. La fenêtre de lien
    // montrait les numéros de ligne de l'ancien affichage : elle se ferme.
    setLayout(nextLayout) {
      const next = nextLayout === LAYOUT_FLOOR ? LAYOUT_FLOOR : LAYOUT_ZONE;
      if (next === layout) return;
      layout = next;
      linkDialog?.close();
      floorDialog?.close();
      collapsedZoneKeys.clear();
      collapsedFloorKeys.clear();
      collapsedGroupKeys.clear();
      collapsedStoreyKeys.clear();
      render();
    },
    // Bouton « Par étage » : enregistre le mode dans Projets2 (saveLayout) avec les droits de toute
    // modification du tableau. Vrai si l'affichage demandé est (ou devient) celui du projet.
    async changeLayout(nextLayout) {
      const next = nextLayout === LAYOUT_FLOOR ? LAYOUT_FLOOR : LAYOUT_ZONE;
      if (layoutSaving) return false;
      if (!isEditable()) {
        setStatus(lockedMessage(), "error");
        return false;
      }
      if (next === layout) return true;
      if (typeof saveLayout !== "function") return false;
      layoutSaving = true;
      try {
        await saveLayout(next);
        clearStatus();
        return true;
      } catch (error) {
        console.error("Mode d'affichage non enregistré", error);
        setStatus(error?.userMessage || MESSAGES.layoutFailed, "error");
        return false;
      } finally {
        layoutSaving = false;
      }
    },
    // Appelée par la surveillance de Planning_Projet de main.js, qui vient de relire
    // la table : le cache partagé est frais, inutile de forcer une nouvelle lecture.
    refresh({ forceRefresh = false } = {}) {
      return load({ forceRefresh });
    },
    // Résolue quand la file d'écriture est vide : chaque opération demandée jusque-là est écrite, ou
    // a échoué. Une opération ajoutée pendant l'attente est attendue aussi. La fenêtre « Paramètre »
    // s'en sert avant de lire ses lignes en mémoire.
    async whenIdle() {
      while (queuedWrites) await writeQueue;
    },
    // Appelée par la même surveillance : un coffrage déplacé dans le planning Structure
    // déplace la limite de fin du plan de réservations. Le tableau n'écrit que des lignes
    // Synthese : un changement signalé pendant une de ses écritures vient de lui, les
    // coffrages n'ont pas bougé — pas de relecture.
    refreshFormworkStarts() {
      return queuedWrites ? Promise.resolve() : loadStarts();
    },
    // Ce que la fenêtre « Lien Structure » lit du tableau : les lignes telles qu'affichées
    // (écritures en attente comprises) et ce qui permet, ou non, d'y écrire.
    getStructureLinkSource() {
      const editable = isEditable();
      return {
        ready: loaded && !readError,
        rows: displayedRows(),
        editable,
        lockedMessage: editable ? "" : lockedMessage(),
        linkColumn: structureLinkColumn,
      };
    },
    applyStructureLink,
    // Ce que l'onglet « Tâche contrôlée » de la fenêtre « Paramètre » lit du tableau : les tâches
    // de tous les étages du projet telles qu'affichées (écritures en attente comprises, sans le
    // filtre de zone), ce que choisir chacune changerait, et ce qui empêche d'écrire
    // (`blockedMessage` : tableau verrouillé ou colonne Controle_Coffrage absente ; "" sinon).
    getControlTaskSource() {
      let blockedMessage = "";
      if (!isEditable()) blockedMessage = lockedMessage();
      else if (formworkCheckColumn === false) blockedMessage = MESSAGES.noCheckColumn;
      return {
        ready: loaded && !readError,
        blockedMessage,
        ...controlTaskChoices({ sections: allSections(), rows: displayedRows() }),
      };
    },
    applyControlTask,
  };
}
