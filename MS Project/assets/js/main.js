import { APP_CONFIG } from "./config.js";
import {
  initGrist,
  fetchPlanningCatalog,
  fetchMsProjectRows,
  isMsProjectEnabled,
  getMsProjectSetupMessage,
  updateMsProjectDate,
  syncPlanningDemarrageFromMsProjectStart,
  readMsProjectXmlFile,
  previewPlanningImport,
  importMsProjectPlanning,
  getMsProjectServiceDiagnostics,
  fetchPlanningLinks,
} from "./services/gristService.js";
import { buildTimelineDataFromMsProjectRows } from "./services/msProjectService.js";
import { indexPlanningLinks, isPlanningLinksSignalFor } from "./services/planningLinks.js";
import {
  buildCatalog,
  buildPlanningOptions,
  describeNoPlanningSelected,
  followPlanning,
  guessProjectFromFileName,
  planReplacement,
} from "./services/planningCatalog.js";
import { describeImportResult } from "./services/importPlan.js";
import {
  readProjectAccess,
  watchProjectAccess,
  watchPlanningCatalog,
} from "./services/projectAccess.js";
import { createOutlineStateStore } from "./outlineState.js";
import { state, setState } from "./state.js";
import { initProjectSelector, updateProjectSelector } from "./ui/selectors.js";
import { openImportDialog } from "./ui/importDialog.js";
import {
  renderMsProjectTimeline,
  clearMsProjectTimeline,
  bindTimelineToolbar,
  setMsProjectDateEditHandler,
  setMsProjectOutlineToggleHandler,
  refreshMsProjectTimelineLayout,
} from "./ui/timeline.js";
import { bindMsProjectColumnWidths } from "./ui/columnWidths.js";

let toolbarBound = false;
let refreshInProgress = false;
let refreshPending = false;
let importButtonBound = false;
let importFileInputEl = null;
let importInProgress = false;
let sortMode = "xml-order";
let cachedMsProjectRows = null;
// Éléments de Planning Projet reliés aux tâches du planning affiché (colonne « Planning »).
let cachedPlanningLinks = new Map();
let planningLinksReadSequence = 0;
let lastRenderedProject = "";
// Projets auxquels l'utilisateur a droit (module commun) : { projects, isAdmin, error }.
let projectAccess = { projects: [], isAdmin: false, error: "" };
// Catalogue des plannings, chacun avec son projet, et ce que la liste en propose.
let planningEntries = [];
let planningOptionCount = 0;
let projectColumnMissing = false;

const MS_PROJECT_PERF_DEBUG =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("msProjectDebug") === "1";

// Dans une page intégrée, le simple accès à localStorage peut être refusé par le navigateur.
function getBrowserStorage() {
  try {
    return window.localStorage;
  } catch (error) {
    return null;
  }
}

const outlineState = createOutlineStateStore(getBrowserStorage());

function setMsProjectStatus(message = "") {
  const el = document.getElementById("msProjectStatus");
  if (el) el.textContent = message;
}

function describeDisplayedTasks(rowCount, projectName) {
  return `${rowCount} tache(s) affichee(s) | Nom : ${projectName}`;
}

// Lignes et barres à afficher pour un planning, sections repliées par l'utilisateur comprises.
function buildMsProjectTimelineData(rows, projectName, requestedSortMode) {
  return buildTimelineDataFromMsProjectRows(rows, projectName, requestedSortMode, {
    collapsedIds: outlineState.getCollapsedIds(projectName),
    planningLinks: cachedPlanningLinks,
  });
}

// Éléments de Planning Projet reliés aux tâches d'un planning. Un échec de lecture laisse la
// colonne « Planning » vide sans empêcher d'afficher le planning.
async function readPlanningLinks(projectName) {
  try {
    return indexPlanningLinks(await fetchPlanningLinks(projectName));
  } catch (error) {
    console.warn("Liens avec Planning Projet illisibles : colonne « Planning » vide.", error);
    return new Map();
  }
}

function traceMsProjectPerformance(label, details = {}) {
  if (!MS_PROJECT_PERF_DEBUG) return;
  console.info(`[MS Project perf] ${label}`, details);
}

function ensureImportFileInput() {
  if (importFileInputEl instanceof HTMLInputElement && importFileInputEl.isConnected) {
    return importFileInputEl;
  }

  const inputEl = document.createElement("input");
  inputEl.type = "file";
  inputEl.id = "msProjectImportInput";
  inputEl.accept = ".xml";
  inputEl.style.display = "none";

  inputEl.addEventListener("change", async () => {
    const selectedFile = inputEl.files?.[0] || null;
    if (!selectedFile) return;

    const fileName = String(selectedFile.name || "").toLowerCase();
    if (!fileName.endsWith(".xml")) {
      setMsProjectStatus("Format non supporte pour l'instant. Selectionne un fichier XML.");
      inputEl.value = "";
      return;
    }

    if (importInProgress) {
      setMsProjectStatus("Import deja en cours...");
      return;
    }

    importInProgress = true;
    try {
      await importPlanningFile(selectedFile);
    } catch (error) {
      console.error("Erreur import XML MS Project :", error);
      setMsProjectStatus(`Erreur import XML : ${error.message}`);
    } finally {
      importInProgress = false;
      inputEl.value = "";
    }
  });

  document.body.appendChild(inputEl);
  importFileInputEl = inputEl;
  return importFileInputEl;
}

// Plannings que la liste propose : ceux des projets auxquels l'utilisateur a droit (un
// planning sans projet n'est montré qu'aux administrateurs).
async function loadPlanningOptions({ forceRefresh = false } = {}) {
  const catalog = await fetchPlanningCatalog({ forceRefresh });
  planningEntries = buildCatalog(catalog.rows, projectAccess.projects);
  projectColumnMissing = catalog.projectColumnMissing;
  const options = buildPlanningOptions(planningEntries, { isAdmin: projectAccess.isAdmin });
  planningOptionCount = options.length;
  return options;
}

// Refait la liste et garde le planning affiché s'il y figure encore. S'il vient d'être
// remplacé (import fait depuis un autre poste), l'écran passe au nouveau planning du même
// projet ; sinon l'affichage revient à vide (droits retirés, planning supprimé). Le planning
// affiché est lu après la lecture du catalogue : il a pu changer entre-temps (fin d'un import).
async function reloadPlanningSelector({ forceRefresh = false } = {}) {
  const previousEntries = planningEntries;
  const options = await loadPlanningOptions({ forceRefresh });
  const previousName = state.selectedProject;
  const selectedProject = updateProjectSelector(
    options,
    followPlanning(state.selectedProject, previousEntries, planningEntries)
  );
  if (selectedProject === previousName) return;

  // Les sections repliées suivent le planning, comme après un import fait ici.
  if (previousName && selectedProject) outlineState.copy(previousName, selectedProject);
  setState({ selectedProject });
  await refreshMsProject();
}

function describeEmptySelection() {
  return describeNoPlanningSelected({
    optionCount: planningOptionCount,
    accessError: projectAccess.error,
    projectColumnMissing,
  });
}

// Projet proposé d'office dans la fenêtre : celui dont le numéro ouvre le nom du fichier,
// sinon celui du planning affiché, sinon le seul projet de l'utilisateur.
function suggestImportProject(parsed) {
  return (
    guessProjectFromFileName(parsed.sourceFileName, projectAccess.projects) ||
    planningEntries.find((entry) => entry.name === state.selectedProject)?.project ||
    (projectAccess.projects.length === 1 ? projectAccess.projects[0] : null)
  );
}

// Import d'un fichier XML : il est lu sans rien écrire, la fenêtre demande son projet et
// montre ce qu'il remplace, puis tout part en une seule écriture.
async function importPlanningFile(selectedFile) {
  setMsProjectStatus(`Lecture du fichier : ${selectedFile.name}`);
  const parsed = await readMsProjectXmlFile(selectedFile);

  const catalog = await fetchPlanningCatalog({ forceRefresh: true });
  if (catalog.projectColumnMissing) {
    projectColumnMissing = true;
    setMsProjectStatus(describeEmptySelection());
    return;
  }
  if (!projectAccess.projects.length) {
    setMsProjectStatus(
      projectAccess.error || "Import impossible : tu n'es rattaché à aucun projet."
    );
    return;
  }
  const entries = buildCatalog(catalog.rows, projectAccess.projects);

  setMsProjectStatus(`Import de ${parsed.sourceFileName} : choisis son projet.`);
  const result = await openImportDialog({
    fileName: parsed.sourceFileName,
    taskCount: parsed.records.length,
    projects: projectAccess.projects,
    defaultProject: suggestImportProject(parsed),
    loadPreview: async (project) => {
      const plan = planReplacement(entries, { project, fileName: parsed.sourceFileName });
      if (plan.conflict) return { conflict: plan.conflict, replaced: [] };
      const details = await previewPlanningImport({ parsed, replaced: plan.replaced });
      return { replaced: plan.replaced, ...details };
    },
    confirmImport: (project, preview) => importMsProjectPlanning({
      parsed,
      projectRef: project.id,
      replaced: preview.replaced,
    }),
  });

  if (!result) {
    setMsProjectStatus(
      state.selectedProject
        ? describeDisplayedTasks(cachedMsProjectRows?.length || 0, state.selectedProject)
        : describeEmptySelection()
    );
    return;
  }

  // Les tâches gardent leurs numéros uniques d'un indice à l'autre : les sections repliées
  // de l'ancien planning le restent sous le nouveau nom.
  result.replacedNames.forEach((name) => outlineState.copy(name, result.sourceFileName));

  const options = await loadPlanningOptions({ forceRefresh: true });
  setState({ selectedProject: updateProjectSelector(options, result.sourceFileName) });
  await refreshMsProject();
  setMsProjectStatus(describeImportResult({ ...result, projectName: result.project?.name }));
}

function openImportFileDialog() {
  const inputEl = ensureImportFileInput();
  if (!(inputEl instanceof HTMLInputElement)) {
    setMsProjectStatus("Impossible d'ouvrir le navigateur de fichier.");
    return;
  }

  // Allow selecting the same file twice in a row.
  inputEl.value = "";
  inputEl.click();
}

function bindImportButton() {
  if (importButtonBound) return;
  importButtonBound = true;

  const importBtn = document.getElementById("btn-import");
  if (!(importBtn instanceof HTMLButtonElement)) return;

  importBtn.addEventListener("click", (event) => {
    event.preventDefault();
    openImportFileDialog();
  });
}

// Capture le défilement avant un re-rendu et le restitue après : une fois tout
// de suite, une fois à la frame suivante, car vis-timeline ne repositionne ses
// panneaux qu'au redraw qu'il programme en requestAnimationFrame. Sans cela une
// simple édition de date renvoie l'utilisateur en haut du planning.
function captureMsProjectScroll() {
  const scroller = document.scrollingElement || document.documentElement;
  const panes = Array.from(
    document.querySelectorAll("#msProjectTimeline .vis-panel")
  );
  const documentTop = scroller ? scroller.scrollTop : 0;
  const paneTops = panes.map((pane) => pane.scrollTop);

  return () => {
    const restore = () => {
      if (scroller) scroller.scrollTop = documentTop;
      panes.forEach((pane, index) => {
        pane.scrollTop = paneTops[index];
      });
    };
    restore();
    requestAnimationFrame(restore);
  };
}

function resolveDateColumnName(field) {
  const columns = APP_CONFIG.grist.msProjectTable?.columns || {};
  if (field === "start") return columns.start;
  if (field === "end") return columns.end;
  return "";
}

// Ré-affiche immédiatement le planning MS Project à partir du cache local
// (sans aller chercher les données sur Grist), pour un retour visuel
// instantané après une édition. La réconciliation complète arrive ensuite
// via refreshMsProject().
function renderMsProjectFromCache({ keepWindow = false } = {}) {
  if (!Array.isArray(cachedMsProjectRows) || !state.selectedProject) return null;

  const timelineData = buildMsProjectTimelineData(
    cachedMsProjectRows,
    state.selectedProject || "",
    sortMode
  );
  if (!timelineData.rowCount) return null;

  const restoreScroll = captureMsProjectScroll();
  renderMsProjectTimeline(timelineData, { keepWindow });
  restoreScroll();
  return timelineData;
}

// Replie ou déplie une section. L'état est retenu dans le navigateur, puis le planning est
// redessiné depuis les lignes déjà chargées : pas de lecture Grist, et la période affichée
// ne bouge pas.
function handleOutlineToggle(taskId) {
  const projectName = state.selectedProject;
  if (!taskId || !projectName) return;

  outlineState.toggle(projectName, taskId);
  const timelineData = renderMsProjectFromCache({ keepWindow: true });
  if (timelineData) {
    setMsProjectStatus(describeDisplayedTasks(timelineData.rowCount, projectName));
  }
}

// Applique localement le champ modifié sur la ligne en cache (mise à jour
// optimiste) et redessine immédiatement, avant que l'écriture Grist et la
// réconciliation complète ne se terminent.
function applyOptimisticMsProjectRowUpdate(rowId, fieldUpdates) {
  if (!Array.isArray(cachedMsProjectRows)) return;

  const columns = APP_CONFIG.grist.msProjectTable?.columns || {};
  const targetId = Number(rowId);
  const index = cachedMsProjectRows.findIndex(
    (row) => Number(row?.[columns.id]) === targetId
  );
  if (index === -1) return;

  cachedMsProjectRows = cachedMsProjectRows.slice();
  cachedMsProjectRows[index] = { ...cachedMsProjectRows[index], ...fieldUpdates };

  renderMsProjectFromCache();
}

function findCachedMsProjectRow(rowId) {
  const idColumn = APP_CONFIG.grist.msProjectTable?.columns?.id || "id";
  const targetId = Number(rowId);
  return (cachedMsProjectRows || []).find((row) => Number(row?.[idColumn]) === targetId) || null;
}

// Suite d'un message de synchronisation : ce que sont devenues les données d'entrée des
// lignes déplacées. Leur écriture part après celle du planning et peut être refusée seule.
function describeReferenceSync(referenceUpdatedCount = 0, referenceFailed = false) {
  if (referenceFailed) return ", donnees d'entree non recalees (ecriture refusee)";
  return referenceUpdatedCount > 0
    ? `, ${referenceUpdatedCount} donnee(s) d'entree recalee(s)`
    : "";
}

// Une ligne liée dont aucune date ne change n'est pas réécrite : le compte ne porte que sur
// les lignes réellement modifiées.
function describePlanningSync({
  updatedCount = 0,
  matchedCount = 0,
  referenceUpdatedCount = 0,
  referenceFailed = false,
} = {}) {
  if (updatedCount > 0) {
    return `Sync Planning_Projet: ${updatedCount} ligne(s)${describeReferenceSync(referenceUpdatedCount, referenceFailed)}`;
  }
  return matchedCount > 0
    ? "Sync Planning_Projet: dates deja a jour"
    : "Sync Planning_Projet: aucune correspondance";
}

async function handleDateCellEdit({ rowId, field, isoDate }) {
  const columnName = resolveDateColumnName(field);
  if (!columnName) {
    throw new Error(`Colonne date inconnue pour le champ "${field}".`);
  }

  const fieldLabel = field === "end" ? "Fin" : "Debut";
  try {
    setMsProjectStatus(`Mise a jour ${fieldLabel} en cours...`);

    // Mise à jour optimiste : retour visuel immédiat avant la confirmation
    // Grist, qui arrive via la réconciliation complète (refreshMsProject).
    applyOptimisticMsProjectRowUpdate(rowId, { [columnName]: isoDate });

    await updateMsProjectDate(rowId, columnName, isoDate);

    let planningSyncResult = null;
    if (field === "start") {
      // La tâche est déjà en mémoire, avec sa nouvelle date : la synchronisation n'a pas à
      // la relire.
      planningSyncResult = await syncPlanningDemarrageFromMsProjectStart(
        rowId,
        isoDate,
        state.selectedProject,
        { msRow: findCachedMsProjectRow(rowId) }
      );
    }

    await refreshMsProject();

    if (planningSyncResult && !planningSyncResult.skipped) {
      const baseStatus = document.getElementById("msProjectStatus")?.textContent || "";
      setMsProjectStatus(`${baseStatus} | ${describePlanningSync(planningSyncResult)}`);
    }
  } catch (error) {
    setMsProjectStatus(`Erreur mise a jour ${fieldLabel.toLowerCase()} : ${error.message}`);
    throw error;
  }
}

async function refreshMsProject() {
  if (refreshInProgress) {
    refreshPending = true;
    return;
  }
  refreshInProgress = true;
  const requestedProject = state.selectedProject;
  const requestedSortMode = sortMode;

  const startedAt = performance.now();
  const diagnosticsBefore = getMsProjectServiceDiagnostics();
  let fetchDurationMs = 0;
  let buildDurationMs = 0;
  let renderDurationMs = 0;

  try {
    if (!isMsProjectEnabled()) {
      clearMsProjectTimeline();
      setMsProjectStatus(getMsProjectSetupMessage());
      return;
    }

    if (!requestedProject) {
      cachedMsProjectRows = [];
      cachedPlanningLinks = new Map();
      clearMsProjectTimeline();
      setMsProjectStatus(describeEmptySelection());
      return;
    }

    setMsProjectStatus("Chargement des donnees MS Project...");

    const fetchStartedAt = performance.now();
    // Les liens avec Planning Projet sont lus en même temps que les tâches.
    planningLinksReadSequence += 1;
    const [rows, planningLinks] = await Promise.all([
      fetchMsProjectRows(requestedProject),
      readPlanningLinks(requestedProject),
    ]);
    fetchDurationMs += performance.now() - fetchStartedAt;
    if (requestedProject !== state.selectedProject || requestedSortMode !== sortMode) {
      refreshPending = true;
      return;
    }
    cachedMsProjectRows = rows;
    cachedPlanningLinks = planningLinks;

    const buildStartedAt = performance.now();
    const timelineData = buildMsProjectTimelineData(
      rows,
      requestedProject,
      requestedSortMode
    );
    buildDurationMs += performance.now() - buildStartedAt;

    if (!timelineData.rowCount) {
      clearMsProjectTimeline();

      if (!requestedProject) {
        setMsProjectStatus("");
      } else {
        setMsProjectStatus("Aucune tache exploitable trouvee pour le nom selectionne.");
      }
      return;
    }

    // Le défilement n'est restitué que si l'on redessine le même projet :
    // changer de projet doit repartir du haut.
    const restoreScroll =
      requestedProject === lastRenderedProject ? captureMsProjectScroll() : null;

    const renderStartedAt = performance.now();
    renderMsProjectTimeline(timelineData);
    renderDurationMs += performance.now() - renderStartedAt;
    restoreScroll?.();
    lastRenderedProject = requestedProject;

    if (!toolbarBound) {
      bindTimelineToolbar({
        onSortChange: handleSortModeChange,
      });
      toolbarBound = true;
    }

    setMsProjectStatus(describeDisplayedTasks(timelineData.rowCount, requestedProject));
  } catch (error) {
    console.error("Erreur MS Project :", error);
    clearMsProjectTimeline();
    setMsProjectStatus(`Erreur MS Project : ${error.message}`);
  } finally {
    refreshInProgress = false;
    const diagnosticsAfter = getMsProjectServiceDiagnostics();
    traceMsProjectPerformance("refresh", {
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      fetchDurationMs: Math.round(fetchDurationMs * 10) / 10,
      buildDurationMs: Math.round(buildDurationMs * 10) / 10,
      renderDurationMs: Math.round(renderDurationMs * 10) / 10,
      fetchTableCount:
        diagnosticsAfter.fetchTableCount - diagnosticsBefore.fetchTableCount,
      fetchTableDurationMs:
        Math.round((diagnosticsAfter.fetchTableDurationMs - diagnosticsBefore.fetchTableDurationMs) * 10) / 10,
      restFetchCount:
        diagnosticsAfter.restFetchCount - diagnosticsBefore.restFetchCount,
      restFetchDurationMs:
        Math.round((diagnosticsAfter.restFetchDurationMs - diagnosticsBefore.restFetchDurationMs) * 10) / 10,
      actionBatchCount:
        diagnosticsAfter.actionBatchCount - diagnosticsBefore.actionBatchCount,
      actionCount:
        diagnosticsAfter.actionCount - diagnosticsBefore.actionCount,
      actionDurationMs:
        Math.round((diagnosticsAfter.actionDurationMs - diagnosticsBefore.actionDurationMs) * 10) / 10,
    });
    if (refreshPending) {
      refreshPending = false;
      await refreshMsProject();
    }
  }
}

// Planning Projet vient de poser ou de retirer des liens (même page) : seule la colonne
// « Planning » est relue, sans relire les tâches ni bouger la période affichée.
async function refreshPlanningLinks() {
  const projectName = state.selectedProject;
  if (!projectName) return;
  if (refreshInProgress) {
    // La relecture en cours a pu partir avant l'écriture : elle sera refaite.
    refreshPending = true;
    return;
  }
  planningLinksReadSequence += 1;
  const sequence = planningLinksReadSequence;
  const planningLinks = await readPlanningLinks(projectName);
  if (sequence !== planningLinksReadSequence || projectName !== state.selectedProject) return;
  cachedPlanningLinks = planningLinks;
  renderMsProjectFromCache({ keepWindow: true });
}

function bindPlanningLinksSignal() {
  window.addEventListener("storage", (event) => {
    if (isPlanningLinksSignalFor(event, state.selectedProject)) refreshPlanningLinks();
  });
}

// Les droits ont changé (affectation à un projet, rôle d'administrateur) : la liste est
// refaite, et un planning auquel l'utilisateur n'a plus droit quitte l'écran.
async function handleProjectAccessChange(access) {
  projectAccess = access;
  try {
    await reloadPlanningSelector();
    if (!state.selectedProject) setMsProjectStatus(describeEmptySelection());
  } catch (error) {
    console.error("Liste des plannings non actualisée :", error);
  }
}

// Le catalogue a changé (« Projet » rempli dans Grist, planning importé depuis un autre
// poste) : la liste est refaite, le planning affiché reste s'il y figure encore.
async function handlePlanningCatalogChange() {
  // L'import refait lui-même la liste à la fin de son écriture.
  if (importInProgress) return;
  try {
    await reloadPlanningSelector({ forceRefresh: true });
    if (!state.selectedProject) setMsProjectStatus(describeEmptySelection());
  } catch (error) {
    console.error("Liste des plannings non actualisée :", error);
  }
}

async function handleProjectChange(currentState) {
  console.log("Projet selectionne :", currentState.selectedProject || "(aucun)");
  await refreshMsProject();
}

async function handleSortModeChange(nextSortMode) {
  const normalizedSortMode = ["xml-order", "planning-number", "chronological"].includes(
    nextSortMode
  )
    ? nextSortMode
    : "xml-order";
  if (sortMode === normalizedSortMode) return;
  sortMode = normalizedSortMode;
  await refreshMsProject();
}

async function bootstrap() {
  try {
    // Largeurs de colonnes réglées par l'utilisateur, posées avant le premier affichage.
    bindMsProjectColumnWidths({
      header: document.querySelector(".ms-project-header-left"),
      root: document.documentElement,
      storage: getBrowserStorage(),
      onLayoutChange: refreshMsProjectTimelineLayout,
    });
    initGrist();
    setMsProjectDateEditHandler(handleDateCellEdit);
    setMsProjectOutlineToggleHandler(handleOutlineToggle);
    bindImportButton();
    bindPlanningLinksSignal();

    setState({ selectedProject: "" });

    // La liste ne propose que les plannings des projets de l'utilisateur : elle attend ses
    // droits et le catalogue, lus en même temps. Un catalogue illisible est relu juste après,
    // là où son erreur est traitée.
    const [access] = await Promise.all([
      readProjectAccess(),
      fetchPlanningCatalog().catch(() => null),
    ]);
    projectAccess = access;
    const projectOptions = await loadPlanningOptions();
    initProjectSelector(projectOptions, {
      onChange: handleProjectChange,
    });
    watchProjectAccess(handleProjectAccessChange, { initial: projectAccess });
    watchPlanningCatalog(handlePlanningCatalogChange, {
      tableName: APP_CONFIG.grist.msProjectNamesTable.sourceTable,
    });

    await refreshMsProject();

  } catch (error) {
    console.error("Erreur d'initialisation MS Project :", error);

    const project = document.getElementById("projectDropdown");
    if (project) {
      project.disabled = true;
      project.innerHTML = `<option value="">Erreur chargement projet</option>`;
    }

    setMsProjectStatus(`Erreur initialisation : ${error.message}`);
  }
}

document.addEventListener("DOMContentLoaded", bootstrap);
