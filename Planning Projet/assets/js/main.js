import { APP_CONFIG } from "./config.js";
import { state, loadState, setState } from "./state.js";
import {
  initGrist,
  REFERENCE_BLOQUANT_REST_FILTER,
  fetchProjectBootstrapData,
  fetchPlanningRows,
  fetchPlanningReferenceReceptionSummaries,
  fetchListePlanRows,
  getPlanningServiceDiagnostics,
  updatePlanningDurationAndLeftDate,
  updatePlanningClosureDate,
  updatePlanningRetardJustification,
  fetchPlanningReferenceDetails,
  updatePlanningReferenceDetails,
  planPlanningMsProjectDrop,
  updatePlanningFromMsProjectDrop,
  planPlanningManualStart,
  updatePlanningManualStart,
  updatePlanningGroupZoneFromPlanningDrop,
  updatePlanningZoneFromZoneHeaderDrop,
  applyArmatureFormworkLinks,
  addPlanningZoneRow,
  renameProjectZone,
  clearProjectZone,
  initializePlanningRow,
  syncPlanningDerivedValues,
  toText,
} from "./services/gristService.js";
import {
  buildPlanningClosureIndiceOptions,
  buildProjectRealisationTargetLookup,
  buildTimelineDataFromPlanningRows,
  describePlanningClosureChoice,
  resolvePlanningClosureIndiceDate,
} from "./services/planningService.js";
import { createRealisationTargetCache } from "./services/realisationTargetCache.js";
import { createOptimisticRows } from "./services/optimisticRows.js";
import {
  runExclusivePlanningWrite,
  synchronizePlanningDerivedData,
} from "./services/planningSyncCoordinator.js";
import {
  DURATION_DEFAULT_MODES,
  DURATION_SLOTS,
  DURATION_ZONE_ALL,
  buildDurationDefaultPlan,
  buildRawPlanningRowsById,
  collectDurationDefaultTypes,
  countDurationDefaultUpdatesByType,
  describeDurationDefaultStats,
  filterDurationDefaultGroupsByZone,
  listDurationDefaultZones,
  normalizeDurationDefaultInput,
} from "./services/durationDefaults.js";
import {
  applyProjectSelection,
  initProjectSelector,
  initZoneSelector,
  updateProjectSelectorOptions,
  updateZoneSelector,
} from "./ui/selectors.js";
import {
  applyPlanningViewportState,
  renderPlanningTimeline,
  clearPlanningTimeline,
  bindTimelineToolbar,
  bindPlanningColumnWidths,
  getPlanningViewportState,
  refreshPlanningTimelineLayout,
  setPlanningZoomMode,
  movePlanningViewportByMode,
  focusPlanningDataAnchor,
  getPlanningPreferredEmbeddedHeight,
  waitForPlanningViewportSettled,
  setPlanningViewportBounds,
  setPlanningVisualAggregateMode,
  setPlanningDurationEditHandler,
  setPlanningManualStartHandler,
  setPlanningRetardJustificationHandler,
  setPlanningClosureHandler,
  setPlanningReferenceDetailsHandler,
  setPlanningMsProjectDropHandler,
  setPlanningRowDropHandler,
  setPlanningInitializeHandler,
  subscribePlanningSelectionChanges,
  subscribePlanningViewportChanges,
  getPlanningWindow,
  setPlanningWindow,
  subscribePlanningWindowChanges,
} from "./ui/timeline.js";
// ARCHIVE vue Synthese v1 (équipe sur chronologie) : désactivée, gardée pour trace.
// import {
//   refreshSyntheseView,
//   setSyntheseEditingEnabled,
//   setSyntheseViewActive,
// } from "./ui/syntheseView.js";
import { createRefreshCoalescer } from "./services/refreshCoalescer.js";
import {
  LAYOUT_FLOOR,
  LAYOUT_ZONE,
  buildLayoutModeActions,
  hasLayoutModeColumn,
  layoutForProject,
  withLayoutMode,
} from "./services/syntheseLayout.js";
import {
  ZONE_DATA_READ_FAILED,
  ZONE_DATA_TABLES,
  ZONE_RENAME_READ_FAILED,
  buildZoneLeftoverNotice,
  buildZoneNotHereMessage,
  buildZoneRefusal,
  findZoneHolders,
} from "./services/zoneGuard.js";
import { createSyntheseTaskTable } from "./ui/syntheseTaskTable.js";
import { createSyntheseTasksController } from "./ui/syntheseTasksController.js";
import { createSyntheseGantt } from "./ui/syntheseGantt.js";
import { createParameterDialog } from "./ui/syntheseParameterDialog.js";
import {
  buildParametreActions,
  floorTemplateFor,
  projectKeyOf,
  readProjectParameter,
  shouldCloseParameterDialog,
  withParametre,
} from "./services/syntheseFloorParameter.js";
import { FLOOR_TEMPLATE } from "./services/syntheseFloorTemplate.js";
import { createStructureLinkDialog } from "./ui/structureLinkDialog.js";
import { createArmatureLinkDialog } from "./ui/armatureLinkDialog.js";
import { buildFormworkStarts } from "./services/formworkStarts.js";
import { createGlobalPlanningTable } from "./ui/globalPlanningTable.js";
import { createGlobalPlanningController } from "./ui/globalPlanningController.js";
import { buildPlanningExportModel } from "./services/planningExport.js";
import { createPlanningExportAction } from "./ui/planningExportAction.js";
import { createServiceEditingMemory } from "./services/editingMemory.js";

let toolbarBound = false;
// Tableau de tâches de la vue Synthese : créé à la première activation du service.
let syntheseTasks = null;
// Fenêtre « Paramètre » (modèle d'étage du projet) : créée au démarrage, hors mode intégré.
let parameterDialog = null;
// Vue Global (planning Synthèse + Structure fusionné, en lecture seule) : créée à sa première
// ouverture.
let globalPlanning = null;
let globalSpaceActive = false;
let pendingRefreshOptions = null;
let refreshQueuePromise = null;
let resolveRefreshQueue = null;
let planningDataRefreshBound = false;
let planningServiceRefreshBound = false;
let cachedPlanningRows = null;
let cachedProjectAvancementConfigs = [];
// Indices de référence (« 100 % réalisé ») : la configuration d'avancement est tenue par
// service, la table suit donc le service affiché au lieu d'être gardée depuis le chargement.
const realisationTargets = createRealisationTargetCache({
  build: buildProjectRealisationTargetLookup,
  getService: () => window.GristServiceContext?.getService?.() || "",
});
let cachedPlanningReferenceReceptionLookup = null;
let lastAutoSyncAt = 0;
let lastAutoSyncProject = "";
let lastRenderedProject = "";
let planningLifecycleRefreshBound = false;
let planningLifecycleRefreshTimer = 0;
let addZoneModalBound = false;
let addZoneModalOpen = false;
let manageZoneModalBound = false;
let manageZoneModalOpen = false;
let planningProjectOptions = [];
let planningSyncApiReady = false;
let currentPlanningDateBounds = null;
let currentFirstRowFirstSegment = null;
let planningEditingEnabled = false;
// « Editer » retenu par service le temps de la session (voir bindPlanningServiceRefresh).
const planningEditingMemory = createServiceEditingMemory();
let planningEditToggleBound = false;
let durationDefaultsBound = false;
let durationDefaultsBusy = false;
let planningExportBound = false;
// Périmètre figé à l'ouverture de la fenêtre : lignes affichées + lignes brutes.
let durationDefaultsScope = null;
// Zone choisie dans la fenêtre « Durées » (DURATION_ZONE_ALL : toutes les zones).
let durationDefaultsZone = DURATION_ZONE_ALL;
const planningWarningListeners = new Set();
let currentPlanningWarnings = [];
let lastPlanningWarningsSignature = "";

const EMBEDDED_PLANNING_SYNC_MODE =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("embedded") === "planning-sync";
const AXIS_ONLY_EMBEDDED_MODE =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("axisOnly") === "1";
const HEADER_ONLY_EMBEDDED_MODE =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("headerOnly") === "1";
const EXTERNAL_AXIS_EMBEDDED_MODE =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("externalAxis") === "1";
const PLANNING_AUTO_SYNC_INTERVAL_MS = 60000;
const PLANNING_REFRESH_DEBOUNCE_MS = 30;
const PLANNING_LIFECYCLE_REFRESH_DELAY_MS = 50;
const PLANNING_PERF_DEBUG =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("planningDebug") === "1";

function toFiniteNumber(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function getDayStart(rawDate) {
  const nextDate = rawDate instanceof Date ? new Date(rawDate) : new Date(rawDate);
  if (Number.isNaN(nextDate.getTime())) {
    return null;
  }

  nextDate.setHours(0, 0, 0, 0);
  return nextDate;
}

function buildPlanningWarningsFromGroups(groups = []) {
  const today = getDayStart(new Date());
  if (!today) {
    return [];
  }

  return (groups || [])
    .filter((group) => group && !group.isZoneHeader)
    .map((group) => {
      const label = [String(group?.id2Label || "").trim(), String(group?.tachesLabel || "").trim()]
        .filter(Boolean)
        .join(" - ") || "Page";
      const realizeValue = toFiniteNumber(group?.realiseLabel);
      const retardDays = toFiniteNumber(group?.retardsLabel) || 0;
      const segmentEndIso = String(group?.finIso || "").trim();
      const segmentEndDate = segmentEndIso ? new Date(`${segmentEndIso}T12:00:00`) : null;
      const normalizedEndDate =
        segmentEndDate instanceof Date && !Number.isNaN(segmentEndDate.getTime())
          ? segmentEndDate
          : null;
      const isCompleted = realizeValue != null && realizeValue >= 100;

      if (isCompleted) {
        return null;
      }

      if (retardDays > 0) {
        return {
          label,
          severity: "danger",
          days: retardDays,
          segmentEndDate: segmentEndIso,
          message: `${label} : ${retardDays} jour(s) de retard.`,
        };
      }

      if (!(realizeValue != null && realizeValue < 100) || !normalizedEndDate) {
        return null;
      }

      const endDay = getDayStart(normalizedEndDate);
      if (!endDay) {
        return null;
      }

      const diffDays = Math.round((endDay.getTime() - today.getTime()) / 86400000);
      if (diffDays < 0 || diffDays >= 7) {
        return null;
      }

      return {
        label,
        severity: "warning",
        days: diffDays,
        segmentEndDate: segmentEndIso,
        message:
          diffDays === 0
            ? `${label} : fin de segment aujourd'hui.`
            : diffDays === 1
            ? `${label} : fin de segment demain.`
            : `${label} : fin de segment dans ${diffDays} jour(s).`,
      };
    })
    .filter(Boolean)
    .sort((left, right) => {
      const severityScore = (warning) => (warning?.severity === "danger" ? 0 : 1);
      const severityDelta = severityScore(left) - severityScore(right);
      if (severityDelta !== 0) {
        return severityDelta;
      }

      if (left?.severity === "danger") {
        return (right?.days || 0) - (left?.days || 0);
      }

      return (left?.days || 0) - (right?.days || 0);
    });
}

function emitPlanningWarningsChange(projectKey = "", warnings = []) {
  currentPlanningWarnings = Array.isArray(warnings) ? warnings : [];
  const nextSignature = JSON.stringify({
    projectKey: String(projectKey || "").trim(),
    warnings: currentPlanningWarnings,
  });

  if (nextSignature === lastPlanningWarningsSignature) {
    return;
  }

  lastPlanningWarningsSignature = nextSignature;
  planningWarningListeners.forEach((listener) => {
    listener({
      app: "planning-projet",
      projectKey: String(projectKey || "").trim(),
      warnings: [...currentPlanningWarnings],
    });
  });
}

function setPlanningStatus(message = "") {
  const el = document.getElementById("planningStatus");
  if (el) {
    el.textContent = message;
  }
}

function isPlanningEditingUnlocked() {
  return planningEditingEnabled && !EMBEDDED_PLANNING_SYNC_MODE && !HEADER_ONLY_EMBEDDED_MODE;
}

function updatePlanningEditToggle() {
  if (typeof document === "undefined") return;

  const btn = document.getElementById("planningEditToggle");
  if (!(btn instanceof HTMLButtonElement)) return;

  const isAvailable = !EMBEDDED_PLANNING_SYNC_MODE && !HEADER_ONLY_EMBEDDED_MODE;
  btn.hidden = !isAvailable;
  if (!isAvailable) {
    document.body?.classList.remove("planning-editing-enabled");
    document.body?.classList.add("planning-editing-locked");
    return;
  }

  const enabled = isPlanningEditingUnlocked();
  btn.textContent = "Editer";
  btn.setAttribute("aria-pressed", enabled ? "true" : "false");
  btn.title = enabled ? "Verrouiller le planning" : "Activer l'edition du planning";
  btn.classList.toggle("is-editing", enabled);
  document.body?.classList.toggle("planning-editing-enabled", enabled);
  document.body?.classList.toggle("planning-editing-locked", !enabled);
}

function setPlanningEditingEnabled(nextEnabled, { rerender = true, notify = true } = {}) {
  planningEditingEnabled =
    Boolean(nextEnabled) && !EMBEDDED_PLANNING_SYNC_MODE && !HEADER_ONLY_EMBEDDED_MODE;
  updatePlanningEditToggle();
  // ARCHIVE vue Synthese v1 : setSyntheseEditingEnabled(isPlanningEditingUnlocked());
  syntheseTasks?.setEditingEnabled(isPlanningEditingUnlocked());
  // La fenêtre « Paramètre » ouverte suit « Editer » (colonne présente ou non, état courant).
  if (parameterDialog?.isOpen()) {
    parameterDialog?.setCanEdit(canEditSyntheseParameter(
      readProjectParameter(cachedProjectAvancementConfigs, currentSyntheseProject()).column
    ));
  }

  if (notify) {
    setPlanningStatus(
      planningEditingEnabled
        ? "Edition du planning activee."
        : "Planning verrouille."
    );
  }

  if (rerender) {
    renderPlanningFromCache();
  }
}

function requirePlanningEditing(actionLabel = "modifier le planning") {
  if (isPlanningEditingUnlocked()) {
    return true;
  }

  setPlanningStatus(`Planning verrouille : clique sur Editer pour ${actionLabel}.`);
  return false;
}

function assertPlanningEditing(actionLabel = "modifier le planning") {
  if (requirePlanningEditing(actionLabel)) return;
  throw new Error("Planning verrouille.");
}

function bindPlanningEditToggle() {
  if (planningEditToggleBound) return;
  planningEditToggleBound = true;

  const btn = document.getElementById("planningEditToggle");
  if (!(btn instanceof HTMLButtonElement)) return;

  btn.addEventListener("click", () => {
    setPlanningEditingEnabled(!planningEditingEnabled, {
      rerender: true,
      notify: true,
    });
  });
  updatePlanningEditToggle();
}

function applyEmbeddedPlanningSyncMode() {
  if (!EMBEDDED_PLANNING_SYNC_MODE || typeof document === "undefined") {
    return;
  }

  document.body.classList.add("planning-sync-embedded");
  if (AXIS_ONLY_EMBEDDED_MODE) {
    document.body.classList.add("planning-sync-axis-only");
  }
  if (HEADER_ONLY_EMBEDDED_MODE) {
    document.body.classList.add("planning-sync-header-only");
  }
  if (EXTERNAL_AXIS_EMBEDDED_MODE) {
    document.body.classList.add("planning-sync-external-axis");
  }
}

function getAddZoneModalElements() {
  const root = document.getElementById("addZoneModal");
  if (!(root instanceof HTMLElement)) return null;

  return {
    root,
    closeBtn: document.getElementById("addZoneModalCloseBtn"),
    cancelBtn: document.getElementById("addZoneCancelBtn"),
    form: document.getElementById("addZoneForm"),
    projectName: document.getElementById("addZoneProjectName"),
    zoneName: document.getElementById("addZoneName"),
    hint: document.getElementById("addZoneModalHint"),
  };
}

function setAddZoneModalHint(message = "") {
  const els = getAddZoneModalElements();
  if (!els || !(els.hint instanceof HTMLElement)) return;
  els.hint.textContent = String(message ?? "").trim();
}

function closeAddZoneModal() {
  const els = getAddZoneModalElements();
  if (!els) return;

  addZoneModalOpen = false;
  els.root.classList.remove("is-open");
  els.root.setAttribute("aria-hidden", "true");
  els.root.hidden = true;
  document.body.classList.remove("is-add-zone-modal-open");
  setAddZoneModalHint("");
}

function openAddZoneModal() {
  if (!requirePlanningEditing("ajouter une zone")) return;

  const els = getAddZoneModalElements();
  if (!els) return;

  if (els.projectName instanceof HTMLInputElement) {
    els.projectName.value = state.selectedProject || "";
  }
  if (els.zoneName instanceof HTMLInputElement) {
    els.zoneName.value = "";
  }
  setAddZoneModalHint("");

  els.root.hidden = false;
  els.root.setAttribute("aria-hidden", "false");
  addZoneModalOpen = true;
  document.body.classList.add("is-add-zone-modal-open");
  requestAnimationFrame(() => {
    els.root.classList.add("is-open");
    if (els.zoneName instanceof HTMLInputElement) {
      els.zoneName.focus();
    }
  });
}

function bindAddZoneModal() {
  if (addZoneModalBound) return;
  const els = getAddZoneModalElements();
  if (!els) return;
  addZoneModalBound = true;

  els.root.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-zone-modal-close]")) {
      closeAddZoneModal();
    }
  });

  if (els.closeBtn instanceof HTMLElement) {
    els.closeBtn.addEventListener("click", () => closeAddZoneModal());
  }
  if (els.cancelBtn instanceof HTMLElement) {
    els.cancelBtn.addEventListener("click", () => closeAddZoneModal());
  }

  if (els.form instanceof HTMLFormElement) {
    els.form.addEventListener("submit", async (event) => {
      event.preventDefault();

      if (!requirePlanningEditing("ajouter une zone")) {
        return;
      }

      const projectName = state.selectedProject || "";
      const zoneValue =
        els.zoneName instanceof HTMLInputElement ? els.zoneName.value : "";
      const typedZone = toText(zoneValue);
      // Même zone qu'une zone existante (tous services) : on garde sa graphie.
      const existingZone = findExistingProjectZone(typedZone);
      const normalizedZone = existingZone || typedZone;

      if (!projectName) {
        setAddZoneModalHint("Selectionne d'abord un projet.");
        return;
      }
      if (!normalizedZone) {
        setAddZoneModalHint("Renseigne un nom de zone.");
        if (els.zoneName instanceof HTMLInputElement) {
          els.zoneName.focus();
        }
        return;
      }

      if (existingZone) {
        setAddZoneModalHint(`La zone « ${existingZone} » existe deja pour ce projet.`);
        return;
      }

      try {
        setAddZoneModalHint("");
        await addPlanningZoneRow({
          projectName,
          zoneName: normalizedZone,
        });
        closeAddZoneModal();
        await refreshPlanning({
          sync: true,
          forceLoad: true,
          forceSync: true,
          reason: "zone-add",
        });
        setPlanningStatus(`Zone ajoutee: ${normalizedZone}`);
      } catch (error) {
        setAddZoneModalHint(`Erreur: ${error.message}`);
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (!addZoneModalOpen) return;
    if (event.key !== "Escape") return;
    event.preventDefault();
    closeAddZoneModal();
  });
}

function normalizeManageZoneKey(value) {
  return toText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/[^a-z0-9]+/g, "");
}

function getManageZoneModalElements() {
  const root = document.getElementById("manageZoneModal");
  if (!(root instanceof HTMLElement)) return null;

  return {
    root,
    closeBtn: document.getElementById("manageZoneModalCloseBtn"),
    projectName: document.getElementById("manageZoneProjectName"),
    zoneSelect: document.getElementById("manageZoneSelect"),
    newName: document.getElementById("manageZoneNewName"),
    renameBtn: document.getElementById("manageZoneRenameBtn"),
    deleteBtn: document.getElementById("manageZoneDeleteBtn"),
    hint: document.getElementById("manageZoneModalHint"),
  };
}

function setManageZoneModalHint(message = "") {
  const els = getManageZoneModalElements();
  if (!els || !(els.hint instanceof HTMLElement)) return;
  els.hint.textContent = String(message ?? "").trim();
}

// Toutes les zones du projet (celles des autres services comprises, comme la liste « Zone »
// du bandeau) : le renommage / la suppression d'une zone d'un autre service est refuse ou
// explique par les handlers.
function getCurrentManageableZoneOptions() {
  const localZones = buildZoneOptionsForSelectedProject(cachedPlanningRows, state.selectedProject || "");

  const options = [];
  const seenKeys = new Set();

  for (const zone of localZones) {
    const value = toText(zone);
    if (!value) continue;

    const key = normalizeManageZoneKey(value);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    options.push(value);
  }

  return options;
}

function populateManageZoneSelect(options = [], preferredZone = "") {
  const els = getManageZoneModalElements();
  if (!els || !(els.zoneSelect instanceof HTMLSelectElement)) return "";

  els.zoneSelect.innerHTML = "";

  const preferredKey = normalizeManageZoneKey(preferredZone);
  let selectedValue = "";

  options.forEach((zone) => {
    const value = toText(zone);
    if (!value) return;

    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    els.zoneSelect.appendChild(option);

    if (!selectedValue || normalizeManageZoneKey(value) === preferredKey) {
      selectedValue = value;
    }
  });

  if (selectedValue) {
    els.zoneSelect.value = selectedValue;
  }

  if (els.newName instanceof HTMLInputElement) {
    els.newName.value = selectedValue;
  }

  return selectedValue;
}

function setManageZoneModalBusy(isBusy) {
  const els = getManageZoneModalElements();
  if (!els) return;

  [els.zoneSelect, els.newName, els.renameBtn, els.deleteBtn].forEach((el) => {
    if (el instanceof HTMLElement) {
      el.toggleAttribute("disabled", Boolean(isBusy));
    }
  });
}

function restorePlanningZoneSelection(zoneValue = state.selectedZone || "") {
  const zoneSelect = document.getElementById("zoneDropdown");
  if (!(zoneSelect instanceof HTMLSelectElement)) return;

  const normalizedZone = toText(zoneValue);
  zoneSelect.value = normalizedZone;
  if (zoneSelect.value !== normalizedZone) {
    zoneSelect.value = "";
  }
}

function closeManageZoneModal({ restoreSelection = true } = {}) {
  const els = getManageZoneModalElements();
  if (!els) return;

  manageZoneModalOpen = false;
  els.root.classList.remove("is-open");
  els.root.setAttribute("aria-hidden", "true");
  els.root.hidden = true;
  document.body.classList.remove("is-manage-zone-modal-open");
  setManageZoneModalHint("");
  setManageZoneModalBusy(false);
  if (restoreSelection) {
    restorePlanningZoneSelection();
  }
}

function openManageZoneModal() {
  if (!requirePlanningEditing("modifier les zones")) return;

  const els = getManageZoneModalElements();
  if (!els) return;

  const projectName = toText(state.selectedProject);
  const options = getCurrentManageableZoneOptions();

  if (!projectName) {
    setPlanningStatus("Selectionne d'abord un projet.");
    return;
  }
  if (!options.length) {
    setPlanningStatus("Aucune zone nommee a modifier pour ce projet.");
    return;
  }

  if (els.projectName instanceof HTMLInputElement) {
    els.projectName.value = projectName;
  }

  populateManageZoneSelect(options, state.selectedZone || "");
  setManageZoneModalHint("");
  setManageZoneModalBusy(false);

  els.root.hidden = false;
  els.root.setAttribute("aria-hidden", "false");
  manageZoneModalOpen = true;
  document.body.classList.add("is-manage-zone-modal-open");
  requestAnimationFrame(() => {
    els.root.classList.add("is-open");
    if (els.newName instanceof HTMLInputElement) {
      els.newName.focus();
      els.newName.select();
    }
  });
}

function currentServiceName() {
  return window.GristServiceContext?.getState?.()?.selectedService || "";
}

// Lit les trois tables de zones du projet, tous services confondus, et renvoie les autres
// services qui ont des données dans la zone (data) ou qui la gardent vide (empty).
// Rejette si la lecture est impossible.
async function findZoneHoldersElsewhere(zone) {
  const context = window.GristServiceContext;
  if (typeof context?.fetchProjectRows !== "function") {
    throw new Error("Lecture des autres services indisponible.");
  }
  const tables = await Promise.all(ZONE_DATA_TABLES.map((tableName) => context.fetchProjectRows(tableName)));
  const rowsByTable = Object.fromEntries(ZONE_DATA_TABLES.map((tableName, index) => [tableName, tables[index]]));
  return findZoneHolders(rowsByTable, {
    zone,
    service: currentServiceName(),
  });
}

// Garde-fou commun au renommage et a la suppression : renvoie les holders si aucun autre
// service n'a de donnees dans la zone ; sinon affiche le refus (ou l'echec de lecture)
// dans la fenetre et renvoie null.
async function checkZoneHolders(zone, { readFailedMessage, action }) {
  setManageZoneModalBusy(true);
  setManageZoneModalHint("Vérification des données des autres services…");
  let holders;
  try {
    holders = await findZoneHoldersElsewhere(zone);
  } catch (error) {
    console.error("Lecture des autres services impossible :", error);
    setManageZoneModalBusy(false);
    setManageZoneModalHint(readFailedMessage);
    return null;
  }
  setManageZoneModalBusy(false);
  if (holders.data.length) {
    setManageZoneModalHint(buildZoneRefusal(zone, holders.data, { action }));
    return null;
  }
  setManageZoneModalHint("");
  return holders;
}

function bindManageZoneModal() {
  if (manageZoneModalBound) return;
  const els = getManageZoneModalElements();
  if (!els) return;
  manageZoneModalBound = true;

  if (els.closeBtn instanceof HTMLElement) {
    els.closeBtn.addEventListener("click", () => closeManageZoneModal());
  }

  if (els.zoneSelect instanceof HTMLSelectElement) {
    els.zoneSelect.addEventListener("change", () => {
      if (els.newName instanceof HTMLInputElement) {
        els.newName.value = els.zoneSelect.value;
        els.newName.focus();
        els.newName.select();
      }
      setManageZoneModalHint("");
    });
  }

  if (els.renameBtn instanceof HTMLElement) {
    els.renameBtn.addEventListener("click", async () => {
      if (!requirePlanningEditing("modifier les zones")) {
        return;
      }

      const projectName = toText(state.selectedProject);
      const sourceZone =
        els.zoneSelect instanceof HTMLSelectElement ? toText(els.zoneSelect.value) : "";
      const targetZone =
        els.newName instanceof HTMLInputElement ? toText(els.newName.value) : "";
      const sourceKey = normalizeManageZoneKey(sourceZone);
      const targetKey = normalizeManageZoneKey(targetZone);

      if (!projectName) {
        setManageZoneModalHint("Selectionne d'abord un projet.");
        return;
      }
      if (!sourceKey) {
        setManageZoneModalHint("Selectionne une zone a renommer.");
        return;
      }
      if (!targetKey) {
        setManageZoneModalHint("Renseigne le nouveau nom de zone.");
        if (els.newName instanceof HTMLInputElement) {
          els.newName.focus();
        }
        return;
      }

      const duplicate = getCurrentManageableZoneOptions().some((zone) => {
        const key = normalizeManageZoneKey(zone);
        return key === targetKey && key !== sourceKey;
      });
      if (duplicate) {
        setManageZoneModalHint("Une zone avec ce nom existe deja pour ce projet.");
        return;
      }

      const holders = await checkZoneHolders(sourceZone, {
        readFailedMessage: ZONE_RENAME_READ_FAILED,
        action: "renommer",
      });
      if (!holders) return;

      try {
        setManageZoneModalBusy(true);
        setManageZoneModalHint("Renommage en cours...");
        const result = await renameProjectZone({
          projectName,
          sourceZone,
          targetZone,
        });
        if (result?.updated === false) {
          setManageZoneModalBusy(false);
          setManageZoneModalHint(
            buildZoneNotHereMessage({
              action: "renommer",
              zone: sourceZone,
              service: currentServiceName(),
              empty: holders.empty,
            })
          );
          return;
        }
        const keepOpen = holders.empty.length > 0;
        if (!keepOpen) closeManageZoneModal({ restoreSelection: false });
        setState({ selectedZone: targetZone });
        await refreshPlanning({
          sync: true,
          forceLoad: true,
          forceSync: true,
          reason: "zone-rename",
        });
        if (keepOpen) {
          setManageZoneModalBusy(false);
          populateManageZoneSelect(getCurrentManageableZoneOptions(), targetZone);
          setManageZoneModalHint(
            buildZoneLeftoverNotice({ action: "renommer", zone: sourceZone, targetZone, empty: holders.empty })
          );
          return;
        }
        setPlanningStatus(`Zone renommee: ${sourceZone} -> ${targetZone}.`);
      } catch (error) {
        setManageZoneModalBusy(false);
        setManageZoneModalHint(`Erreur: ${error.message}`);
      }
    });
  }

  if (els.deleteBtn instanceof HTMLElement) {
    els.deleteBtn.addEventListener("click", async () => {
      if (!requirePlanningEditing("modifier les zones")) {
        return;
      }

      const projectName = toText(state.selectedProject);
      const sourceZone =
        els.zoneSelect instanceof HTMLSelectElement ? toText(els.zoneSelect.value) : "";
      const sourceKey = normalizeManageZoneKey(sourceZone);

      if (!projectName) {
        setManageZoneModalHint("Selectionne d'abord un projet.");
        return;
      }
      if (!sourceKey) {
        setManageZoneModalHint("Selectionne une zone a supprimer.");
        return;
      }

      const holders = await checkZoneHolders(sourceZone, {
        readFailedMessage: ZONE_DATA_READ_FAILED,
        action: "supprimer",
      });
      if (!holders) return;

      const confirmed = window.confirm(
        `Supprimer la zone "${sourceZone}" ? Les documents seront conserves et passeront en Sans zone.`
      );
      if (!confirmed) return;

      try {
        setManageZoneModalBusy(true);
        setManageZoneModalHint("Suppression de la zone en cours...");
        const result = await clearProjectZone({
          projectName,
          sourceZone,
        });
        if (result?.updated === false) {
          setManageZoneModalBusy(false);
          setManageZoneModalHint(
            buildZoneNotHereMessage({
              action: "supprimer",
              zone: sourceZone,
              service: currentServiceName(),
              empty: holders.empty,
            })
          );
          return;
        }
        const keepOpen = holders.empty.length > 0;
        if (!keepOpen) closeManageZoneModal({ restoreSelection: false });
        setState({ selectedZone: "" });
        await refreshPlanning({
          sync: true,
          forceLoad: true,
          forceSync: true,
          reason: "zone-delete",
        });
        if (keepOpen) {
          setManageZoneModalBusy(false);
          populateManageZoneSelect(getCurrentManageableZoneOptions(), "");
          setManageZoneModalHint(
            buildZoneLeftoverNotice({ action: "supprimer", zone: sourceZone, empty: holders.empty })
          );
          return;
        }
        setPlanningStatus(`Zone supprimee: ${sourceZone}.`);
      } catch (error) {
        setManageZoneModalBusy(false);
        setManageZoneModalHint(`Erreur: ${error.message}`);
      }
    });
  }
}

function parseIsoDate(isoDate) {
  const text = String(isoDate ?? "").trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function formatIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function subtractWeeksFromIsoDate(isoDate, weeks) {
  const rightDate = parseIsoDate(isoDate);
  if (!rightDate) return "";

  const leftDate = new Date(rightDate);
  leftDate.setDate(leftDate.getDate() - (weeks * 7));
  return formatIsoDate(leftDate);
}

function resolvePlanningColumnName(columnKey) {
  const columns = APP_CONFIG.grist.planningTable?.columns || {};
  return String(columns[columnKey] ?? "").trim();
}

// Zones du projet créées depuis n'importe quel service (Structure, Synthese…),
// tenues à jour par le contexte partagé : une zone appartient au projet.
let sharedProjectZones = [];
let sharedProjectZonesProjectKeys = new Set();

function toSharedZoneProjectKey(projectName) {
  return toText(projectName).replace(/\s+/g, " ").toLocaleLowerCase("fr");
}

// Les zones partagées sont celles du projet du contexte : on ne les applique
// qu'au même projet, le temps que les deux sélections se rejoignent.
function getSharedZonesForSelectedProject() {
  const projectKey = toSharedZoneProjectKey(state.selectedProject);
  return projectKey && sharedProjectZonesProjectKeys.has(projectKey) ? sharedProjectZones : [];
}

function hasSharedZonesForSelectedProject() {
  return sharedProjectZonesProjectKeys.has(toSharedZoneProjectKey(state.selectedProject));
}

function mergeWithSharedZones(localZones) {
  const sharedZones = getSharedZonesForSelectedProject();
  const merge = window.GristServiceContextCore?.mergeZoneNames;
  if (typeof merge === "function") return merge(localZones, sharedZones);
  return [...new Set([...localZones, ...sharedZones])].sort((a, b) =>
    a.localeCompare(b, "fr", { sensitivity: "base", numeric: true })
  );
}

function buildZoneOptionsForSelectedProject(
  planningRows,
  selectedProject = "",
  { includeSharedZones = true } = {}
) {
  const projectName = toText(selectedProject);
  if (!projectName) return [];

  const columns = APP_CONFIG.grist.planningTable?.columns || {};
  const projectCol = columns.projectLink || columns.nomProjet;
  const zoneCol = columns.zone;
  const zoneValues = new Set();

  for (const row of planningRows || []) {
    if (toText(row?.[projectCol]) !== projectName) continue;
    const zone = toText(row?.[zoneCol]);
    if (!zone) continue;
    zoneValues.add(zone);
  }

  const localZones = [...zoneValues].sort((a, b) =>
    a.localeCompare(b, "fr", { sensitivity: "base", numeric: true })
  );
  return includeSharedZones ? mergeWithSharedZones(localZones) : localZones;
}

function findExistingProjectZone(zoneName) {
  const key = normalizeManageZoneKey(zoneName);
  if (!key) return "";
  const zones = buildZoneOptionsForSelectedProject(cachedPlanningRows, state.selectedProject || "");
  return zones.find((zone) => normalizeManageZoneKey(zone) === key) || "";
}

function bindSharedProjectZones() {
  if (EMBEDDED_PLANNING_SYNC_MODE) return;
  const watch = window.GristServiceContext?.watchProjectZones;
  if (typeof watch !== "function") return;
  watch((zones, meta = {}) => {
    sharedProjectZones = Array.isArray(zones) ? zones : [];
    sharedProjectZonesProjectKeys = new Set(
      (Array.isArray(meta.projectNames) ? meta.projectNames : [])
        .map(toSharedZoneProjectKey)
        .filter(Boolean)
    );
    const selectedProject = state.selectedProject || "";
    if (!selectedProject || !Array.isArray(cachedPlanningRows)) return;
    const zoneOptions = buildZoneOptionsForSelectedProject(cachedPlanningRows, selectedProject);
    // La zone mémorisée peut n'exister que dans un autre service : elle est
    // restaurée maintenant que ces zones sont connues, ou oubliée si elle a disparu.
    const normalizedZone = normalizeSelectedZone(zoneOptions, state.selectedZone);
    if (hasSharedZonesForSelectedProject() && normalizedZone !== (state.selectedZone || "")) {
      setState({ selectedZone: normalizedZone });
    }
    syncSyntheseTasksZoneFilter();
    updateZoneSelector(zoneOptions, {
      selectedValue: normalizedZone,
      enabled: true,
      canManageZones: getCurrentManageableZoneOptions().length > 0,
    });
    renderPlanningFromCache();
  });
}

function normalizeSelectedZone(zoneOptions, selectedZone) {
  const wantedZone = toText(selectedZone);
  if (!wantedZone) return "";

  const wantedKey = wantedZone.toLocaleLowerCase("fr");
  const exact = zoneOptions.find(
    (zone) => toText(zone).toLocaleLowerCase("fr") === wantedKey
  );

  return exact || "";
}

// Ré-affiche immédiatement le planning à partir du cache local (sans aller
// chercher les données sur Grist), pour donner un retour visuel instantané
// après une édition. La réconciliation complète arrive ensuite via
// refreshPlanning({ forceLoad: true, ... }).
function renderPlanningFromCache() {
  const selectedProject = state.selectedProject || "";
  if (!selectedProject || !Array.isArray(cachedPlanningRows)) return;

  const zoneOptions = buildZoneOptionsForSelectedProject(cachedPlanningRows, selectedProject);
  const normalizedZone = normalizeSelectedZone(zoneOptions, state.selectedZone);
  const timelineData = buildTimelineDataFromPlanningRows(
    cachedPlanningRows,
    selectedProject,
    normalizedZone,
    realisationTargets.get(),
    cachedPlanningReferenceReceptionLookup,
    getSharedZonesForSelectedProject()
  );
  if (!timelineData.rowCount) return;
  timelineData.resetViewport = false;
  timelineData.editingEnabled = isPlanningEditingUnlocked();
  renderPlanningTimeline(timelineData);
}

// Le périmètre exact de ce que l'utilisateur a sous les yeux : mêmes lignes, même
// filtrage projet et zone que le rendu. Reconstruit depuis le cache, sans lecture.
// Lignes du planning du projet : celles de la zone du bandeau, ou toutes les zones avec
// `allZones` (fenêtre « Durées », qui a son propre choix de zone). `selectedZone` reste la zone
// du bandeau dans les deux cas.
function getDisplayedPlanningGroups({ allZones = false } = {}) {
  const selectedProject = state.selectedProject || "";
  if (!selectedProject || !Array.isArray(cachedPlanningRows)) {
    return { selectedProject, selectedZone: "", groups: [] };
  }

  const zoneOptions = buildZoneOptionsForSelectedProject(cachedPlanningRows, selectedProject);
  const normalizedZone = normalizeSelectedZone(zoneOptions, state.selectedZone);
  const timelineData = buildTimelineDataFromPlanningRows(
    cachedPlanningRows,
    selectedProject,
    allZones ? "" : normalizedZone,
    realisationTargets.get(),
    cachedPlanningReferenceReceptionLookup,
    getSharedZonesForSelectedProject()
  );

  return {
    selectedProject,
    selectedZone: normalizedZone,
    groups: (timelineData?.groups || []).filter((group) => group && !group.isZoneHeader),
    // Les lignes Grist telles quelles. `group.meta` ne les remplace pas : c'est la
    // ligne normalisée pour l'affichage, aux clés camelCase et aux dates dérivées.
    rawRowsById: buildRawPlanningRowsById(
      cachedPlanningRows,
      APP_CONFIG.grist.planningTable?.columns || {}
    ),
  };
}

// Applique localement les champs modifiés sur la ligne en cache (mise à jour
// optimiste) et redessine immédiatement, avant que l'écriture Grist et la
// réconciliation complète ne se terminent.
function applyOptimisticPlanningRowUpdate(rowId, fieldUpdates) {
  if (!Array.isArray(cachedPlanningRows)) return;

  const cfg = APP_CONFIG.grist.planningTable?.columns || {};
  const targetId = Number(rowId);
  const index = cachedPlanningRows.findIndex((row) => Number(row?.[cfg.id]) === targetId);
  if (index === -1) return;

  cachedPlanningRows = cachedPlanningRows.slice();
  cachedPlanningRows[index] = { ...cachedPlanningRows[index], ...fieldUpdates };

  renderPlanningFromCache();
}

// Affichage immédiat d'une écriture en cours, avec retour arrière si elle échoue.
const optimisticPlanningRows = createOptimisticRows({
  getRows: () => cachedPlanningRows,
  setRows: (rows) => {
    cachedPlanningRows = rows;
  },
  render: renderPlanningFromCache,
  idCol: APP_CONFIG.grist.planningTable?.columns?.id || "id",
  pendingRender: () => refreshQueuePromise,
});

// Le dépôt d'une tâche MS Project se voit tout de suite : le lien et les dates sont
// calculés sur les lignes affichées, par la fonction même que l'écriture utilise. Rend le
// retour arrière.
function showMsProjectDropOptimistically(drop) {
  try {
    const { fieldsByRowId } = planPlanningMsProjectDrop(cachedPlanningRows, drop);
    return optimisticPlanningRows.show(fieldsByRowId);
  } catch (_error) {
    // Ligne absente des lignes affichées : rien à anticiper, l'écriture relit la table.
    return () => {};
  }
}

async function handleDurationCellEdit({
  rowId,
  durationWeeks,
  durationSlot,
  durationColumnKey,
  leftDateColumnKey,
  rightIsoDate,
}) {
  assertPlanningEditing("modifier les durees");

  const durationColumnName = resolvePlanningColumnName(durationColumnKey);
  if (!durationColumnName) {
    throw new Error("Colonne de durée introuvable dans la configuration.");
  }

  const leftDateColumnName = resolvePlanningColumnName(leftDateColumnKey);
  if (!leftDateColumnName) {
    throw new Error("Colonne de date de gauche introuvable dans la configuration.");
  }

  const normalizedWeeks = Number(durationWeeks);
  if (!Number.isInteger(normalizedWeeks) || normalizedWeeks < 0) {
    throw new Error("La durée doit être un nombre entier de semaines.");
  }

  const normalizedRightIsoDate = String(rightIsoDate ?? "").trim();
  if (!parseIsoDate(normalizedRightIsoDate)) {
    throw new Error("Date de référence à droite introuvable.");
  }

  const leftIsoDate = subtractWeeksFromIsoDate(
    normalizedRightIsoDate,
    normalizedWeeks
  );
  if (!leftIsoDate) {
    throw new Error("Impossible de calculer la date de gauche.");
  }

  const slotLabel = durationSlot === "2" ? "Durée 2" : "Durée 1";
  try {
    setPlanningStatus(`Mise à jour ${slotLabel} en cours...`);

    // Mise à jour optimiste : retour visuel immédiat avant la confirmation
    // Grist, qui arrive via la réconciliation complète ci-dessous.
    applyOptimisticPlanningRowUpdate(rowId, {
      [durationColumnName]: normalizedWeeks,
      [leftDateColumnName]: leftIsoDate,
    });

    await updatePlanningDurationAndLeftDate(
      rowId,
      durationColumnName,
      normalizedWeeks,
      leftDateColumnName,
      leftIsoDate
    );

    await refreshPlanning({
      sync: true,
      forceLoad: true,
      forceSync: true,
      reason: "duration-edit",
    });
  } catch (error) {
    setPlanningStatus(
      `Erreur mise à jour ${slotLabel.toLowerCase()} : ${error.message}`
    );
    throw error;
  }
}

// La date de démarrage saisie à la main se voit tout de suite : le lien « Manuelle » et les
// dates sont calculés sur les lignes affichées, par la fonction même que l'écriture utilise.
// Rend le retour arrière.
function showManualStartOptimistically(request) {
  try {
    const { fieldsByRowId } = planPlanningManualStart(cachedPlanningRows, request);
    return optimisticPlanningRows.show(fieldsByRowId);
  } catch (_error) {
    // Saisie refusée ou ligne absente des lignes affichées : l'écriture, qui relit la table, le dira.
    return () => {};
  }
}

// Clic sur la cellule « Démarrage Travaux » : la date de démarrage des travaux est saisie à la
// main, sans tâche MS Project. La ligne porte « Manuelle » dans Ligne_planning et ses dates
// remontent de cette date, comme après le dépôt d'une tâche. Date vide : la date manuelle est retirée.
async function handleManualStartEdit({ rowId, startIso = "" } = {}) {
  assertPlanningEditing("saisir une date de démarrage");

  const request = { rowId: Number(rowId), startIso: toText(startIso) };
  let undoOptimisticStart = () => {};

  try {
    setPlanningStatus(
      request.startIso
        ? "Enregistrement de la date de démarrage..."
        : "Retrait de la date de démarrage manuelle..."
    );
    // Le planning montre la date tout de suite ; l'écriture puis la relecture la confirment.
    undoOptimisticStart = showManualStartOptimistically(request);
    await updatePlanningManualStart(request);
    await refreshPlanning({
      sync: true,
      forceLoad: true,
      forceSync: true,
      reason: "manual-start",
    });
    setPlanningStatus(
      request.startIso
        ? `Date de démarrage saisie à la main : ${request.startIso.split("-").reverse().join("/")}`
        : "Date de démarrage manuelle retirée."
    );
  } catch (error) {
    undoOptimisticStart();
    setPlanningStatus(`Date de démarrage : ${error.message}`);
    throw error;
  }
}

async function handleRetardJustificationEdit({ rowId, remarque }) {
  assertPlanningEditing("modifier les justifications");

  const recordId = Number(rowId);
  if (!Number.isInteger(recordId) || recordId <= 0) {
    throw new Error("Identifiant de ligne Planning_Projet invalide.");
  }

  try {
    setPlanningStatus("Sauvegarde de la justification du retard...");
    await updatePlanningRetardJustification(recordId, remarque);
    await refreshPlanning({ forceLoad: true, reason: "retard-justification" });
  } catch (error) {
    setPlanningStatus(`Erreur justification retard : ${error.message}`);
    throw error;
  }
}

// Indices du plan diffusés dans la liste de plans, avec leur date : ce que la réalisation
// forcée propose. Simple lecture, possible même planning verrouillé.
async function loadPlanningClosureIndiceOptions(recordId) {
  const row = (cachedPlanningRows || []).find((item) => Number(item?.id) === recordId);
  if (!row) {
    throw new Error("Ligne Planning_Projet introuvable : actualisez le planning.");
  }
  const listePlan = await fetchListePlanRows();
  if (!listePlan?.tableName) {
    throw new Error("La liste de plans (ListePlan_NDC_COF) n'a pas pu être lue. Réessayez.");
  }
  return buildPlanningClosureIndiceOptions(row, listePlan.rows, cachedProjectAvancementConfigs);
}

// Réalisation forcée. « options » : les indices proposés. « save » : l'indice choisi ; sa date
// de diffusion, relue dans la liste de plans au moment d'écrire (jamais reprise de la fenêtre),
// devient Date_Cloture. « delete » : efface Date_Cloture.
async function handlePlanningClosureAction({ action, context = {}, indice = "" } = {}) {
  const recordId = Number(context?.rowId);
  if (!Number.isInteger(recordId) || recordId <= 0) {
    throw new Error("Identifiant de ligne Planning_Projet invalide.");
  }
  if (!context?.dateClotureColumnAvailable) {
    throw new Error(
      "La réalisation forcée est indisponible : la colonne Planning_Projet.Date_Cloture est absente de cet environnement."
    );
  }
  if (action === "options") {
    const options = await loadPlanningClosureIndiceOptions(recordId);
    return { options, ...describePlanningClosureChoice(options, context.dateCloture) };
  }
  if (action !== "save" && action !== "delete") {
    throw new Error("Action de réalisation forcée invalide.");
  }
  assertPlanningEditing("modifier la réalisation du plan");

  try {
    setPlanningStatus(
      action === "delete"
        ? "Suppression de la réalisation forcée..."
        : "Sauvegarde de la réalisation forcée..."
    );
    let dateCloture = null;
    if (action === "save") {
      const choice = resolvePlanningClosureIndiceDate(
        await loadPlanningClosureIndiceOptions(recordId),
        indice
      );
      if (!choice.ok) throw new Error(choice.error);
      dateCloture = choice.dateIso;
    }
    await updatePlanningClosureDate(recordId, dateCloture);
    await refreshPlanning({
      sync: true,
      forceLoad: true,
      forceSync: true,
      reason: action === "delete" ? "forced-closure-delete" : "forced-closure-save",
    });
  } catch (error) {
    setPlanningStatus(`Erreur réalisation forcée : ${error.message}`);
    throw error;
  }
}

async function handleReferenceDetailsAction({ action, context = {}, updates = [] } = {}) {
  const recordId = Number(context?.rowId);
  if (!Number.isInteger(recordId) || recordId <= 0) {
    throw new Error("Identifiant de ligne Planning_Projet invalide.");
  }

  if (action === "load") {
    return fetchPlanningReferenceDetails(recordId);
  }

  if (action === "save") {
    assertPlanningEditing("modifier les details references");

    setPlanningStatus("Sauvegarde des détails références...");
    const result = await updatePlanningReferenceDetails(recordId, updates);
    await refreshPlanning({ forceLoad: true, reason: "reference-details-save" });
    return result;
  }

  throw new Error("Action détails références invalide.");
}

async function handlePlanningRowInitialize({ rowId }) {
  assertPlanningEditing("initialiser une ligne");

  try {
    setPlanningStatus("Initialisation de la ligne...");
    await initializePlanningRow(rowId);
    await refreshPlanning({
      sync: false,
      forceLoad: true,
      reason: "initialize-row",
    });
  } catch (err) {
    setPlanningStatus(`Erreur initialisation : ${err.message}`);
    throw err;
  }
}

async function handleMsProjectRowDrop({
  planningRowId,
  uniqueNumber,
  payload = null,
  targetTask = "",
}) {
  assertPlanningEditing("deposer un planning MS Project");

  const targetRowId = Number(planningRowId);
  if (!Number.isInteger(targetRowId) || targetRowId <= 0) {
    throw new Error("Ligne planning cible invalide.");
  }

  const normalizedUniqueNumber = toText(uniqueNumber);
  if (!normalizedUniqueNumber) {
    throw new Error("Numero unique MS Project vide.");
  }

  const taskSuffix = toText(targetTask) ? ` (${toText(targetTask)})` : "";
  const droppedStartIso = toText(payload?.startIso || "");
  const droppedEndIso = toText(payload?.endIso || "");
  const droppedXmlName = toText(payload?.xmlName || "");
  const droppedDateLabel =
    droppedStartIso && droppedEndIso
      ? `${droppedStartIso} -> ${droppedEndIso}`
      : (droppedEndIso || droppedStartIso || "");

  const drop = {
    rowId: targetRowId,
    uniqueNumber: normalizedUniqueNumber,
    xmlName: droppedXmlName,
    msStartIso: droppedStartIso,
    msEndIso: droppedEndIso,
  };
  let undoOptimisticDrop = () => {};

  try {
    const dateSuffix = droppedDateLabel ? ` | Date: ${droppedDateLabel}` : "";
    setPlanningStatus(`Mise a jour ligne planning${taskSuffix}${dateSuffix}...`);
    // Le planning montre le dépôt tout de suite ; l'écriture puis la relecture le confirment.
    undoOptimisticDrop = showMsProjectDropOptimistically(drop);
    await updatePlanningFromMsProjectDrop(drop);
    await refreshPlanning({
      sync: true,
      forceLoad: true,
      forceSync: true,
      reason: "ms-project-drop",
    });
    const appliedDateSuffix = droppedDateLabel ? ` | ${droppedDateLabel}` : "";
    setPlanningStatus(
      `Drop applique: Ligne_planning=${normalizedUniqueNumber}${taskSuffix}${appliedDateSuffix}`
    );
  } catch (error) {
    undoOptimisticDrop();
    setPlanningStatus(`Erreur drop MS Project : ${error.message}`);
    throw error;
  }
}

async function handlePlanningRowDrop({
  sourcePlanningRowId,
  targetPlanningRowId = null,
  payload = null,
  targetTask = "",
  targetGroupe = "",
  targetZone = "",
  targetZoneKey = "",
}) {
  assertPlanningEditing("deplacer une ligne");

  const sourceRowId = Number(sourcePlanningRowId);
  const destinationRowId = Number(targetPlanningRowId);
  const hasRowDestination =
    Number.isInteger(destinationRowId) && destinationRowId > 0;
  const zoneLabel = toText(targetZone);
  const zoneKey = toText(targetZoneKey);
  const linkedArmatureRowIds = Array.isArray(payload?.linkedArmatureRowIds)
    ? [...new Set(
      payload.linkedArmatureRowIds
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0 && value !== sourceRowId)
    )]
    : [];

  if (!Number.isInteger(sourceRowId) || sourceRowId <= 0) {
    throw new Error("Ligne source planning invalide.");
  }
  if (!hasRowDestination && !zoneLabel) {
    throw new Error("Cible planning invalide.");
  }
  if (hasRowDestination && sourceRowId === destinationRowId) {
    return;
  }

  const taskSuffix = toText(targetTask) ? ` (${toText(targetTask)})` : "";
  const unchangedTask = toText(payload?.task);

  try {
    if (hasRowDestination) {
      const groupeLabel = toText(targetGroupe);
      const targetLabelParts = [];
      if (groupeLabel) targetLabelParts.push(`Groupe=${groupeLabel}`);
      if (zoneLabel) targetLabelParts.push(`Zone=${zoneLabel}`);
      const targetLabel = targetLabelParts.length
        ? targetLabelParts.join(" | ")
        : "ligne cible";

      setPlanningStatus(`Deplacement ligne planning vers ${targetLabel}${taskSuffix}...`);
      const result = await updatePlanningGroupZoneFromPlanningDrop({
        sourceRowId,
        targetRowId: destinationRowId,
        linkedRowIds: linkedArmatureRowIds,
      });

      if (result?.updated) {
        await refreshPlanning({
          sync: true,
          forceLoad: true,
          forceSync: true,
          reason: "planning-row-drop",
        });
        const appliedParts = [];
        if (toText(result.groupe)) appliedParts.push(`Groupe=${toText(result.groupe)}`);
        if (toText(result.zone)) appliedParts.push(`Zone=${toText(result.zone)}`);
        if (Number(result?.linkedUpdatedCount) > 0) {
          appliedParts.push(`Armatures suiveuses=${Number(result.linkedUpdatedCount)}`);
        }
        const appliedLabel = appliedParts.length ? appliedParts.join(" | ") : targetLabel;
        setPlanningStatus(`Deplacement applique: ${appliedLabel}${taskSuffix}`);
        return;
      }

      if (unchangedTask) {
        setPlanningStatus(`Aucun changement (meme Groupe/Zone) pour ${unchangedTask}.`);
      } else {
        setPlanningStatus("Aucun changement (meme Groupe/Zone).");
      }
      return;
    }

    const zoneTargetLabel = zoneLabel || zoneKey || "zone cible";
    setPlanningStatus(`Deplacement ligne planning vers Zone=${zoneTargetLabel}${taskSuffix}...`);
    const zoneResult = await updatePlanningZoneFromZoneHeaderDrop({
      sourceRowId,
      targetZone: zoneTargetLabel,
      targetZoneKey: zoneKey,
      linkedRowIds: linkedArmatureRowIds,
    });

    if (zoneResult?.updated) {
      await refreshPlanning({
        sync: true,
        forceLoad: true,
        forceSync: true,
        reason: "planning-zone-drop",
      });
      const appliedZoneLabel = toText(zoneResult?.zone) || "Sans zone";
      const zoneGroupLabel = toText(zoneResult?.groupe);
      const linkedCount = Number(zoneResult?.linkedUpdatedCount) || 0;
      const groupSuffix = zoneGroupLabel ? ` | Groupe=${zoneGroupLabel}` : "";
      const linkedSuffix = linkedCount > 0 ? ` | Armatures suiveuses=${linkedCount}` : "";
      setPlanningStatus(
        `Deplacement applique: Zone=${appliedZoneLabel}${groupSuffix}${linkedSuffix}${taskSuffix}`
      );
      return;
    }

    if (unchangedTask) {
      setPlanningStatus(`Aucun changement (deja dans Zone=${zoneTargetLabel}) pour ${unchangedTask}.`);
    } else {
      setPlanningStatus(`Aucun changement (deja dans Zone=${zoneTargetLabel}).`);
    }
  } catch (error) {
    setPlanningStatus(`Erreur drop Planning : ${error.message}`);
    throw error;
  }
}

function mergeRefreshOptions(current = null, next = {}) {
  return {
    sync: Boolean(current?.sync || next?.sync),
    forceLoad: Boolean(current?.forceLoad || next?.forceLoad),
    forceSync: Boolean(current?.forceSync || next?.forceSync),
    reason: [current?.reason, next?.reason].filter(Boolean).join(",") || "refresh",
  };
}

function tracePlanningPerformance(label, details = {}) {
  if (!PLANNING_PERF_DEBUG) return;
  console.info(`[Planning Projet perf] ${label}`, details);
}

async function performPlanningRefresh(options = {}) {
  const startedAt = performance.now();
  const diagnosticsBefore = getPlanningServiceDiagnostics();
  let fetchDurationMs = 0;
  let syncDurationMs = 0;
  let buildDurationMs = 0;
  let renderDurationMs = 0;
  try {
    if (HEADER_ONLY_EMBEDDED_MODE) {
      return;
    }

    const selectedProject = state.selectedProject || "";
    if (!selectedProject) {
      currentPlanningDateBounds = null;
      currentFirstRowFirstSegment = null;
      cachedPlanningReferenceReceptionLookup = null;
      lastRenderedProject = "";
      clearPlanningTimeline();
      emitPlanningWarningsChange("", []);
      updateZoneSelector([], { selectedValue: "", enabled: false });
      setPlanningStatus("");
      return;
    }

    setPlanningStatus("Chargement du planning...");
    if (options.forceLoad || !Array.isArray(cachedPlanningRows)) {
      const fetchStartedAt = performance.now();
      cachedPlanningRows = await fetchPlanningRows();
      fetchDurationMs += performance.now() - fetchStartedAt;
    }

    let syncResult = { updatedCount: 0 };
    const syncDue =
      options.forceSync ||
      lastAutoSyncProject !== selectedProject ||
      !lastAutoSyncAt ||
      Date.now() - lastAutoSyncAt >= PLANNING_AUTO_SYNC_INTERVAL_MS;
    if (options.sync && syncDue) {
      const syncStartedAt = performance.now();
      try {
        syncResult = await synchronizePlanningDerivedData({
          planningRows: cachedPlanningRows,
          selectedProject,
          projectAvancementConfigs: cachedProjectAvancementConfigs,
          realisationTargetLookup: realisationTargets.get(),
        });
        lastAutoSyncAt = Date.now();
        lastAutoSyncProject = selectedProject;
        if (syncResult.updatedCount > 0) {
          const resyncStartedAt = performance.now();
          cachedPlanningRows = await fetchPlanningRows();
          fetchDurationMs += performance.now() - resyncStartedAt;
        }
      } catch (syncError) {
        console.error("Erreur synchronisation Planning Projet :", syncError);
      } finally {
        syncDurationMs += performance.now() - syncStartedAt;
      }
    }

    const planningRows = cachedPlanningRows || [];
    const referenceSummaryStartedAt = performance.now();
    // Les données d'entrées (References2) ne servent qu'aux barres de la frise : masquée par la vue
    // Synthese, dont chaque saisie relance ce chargement, elle ne les fait pas relire.
    cachedPlanningReferenceReceptionLookup = isPlanningHiddenBySyntheseSpace()
      ? new Map()
      : await fetchPlanningReferenceReceptionSummaries(planningRows);
    fetchDurationMs += performance.now() - referenceSummaryStartedAt;

    const zoneOptions = buildZoneOptionsForSelectedProject(planningRows, selectedProject);
    const normalizedZone = normalizeSelectedZone(zoneOptions, state.selectedZone);
    // Tant que les zones des autres services ne sont pas connues, une zone
    // mémorisée introuvable n'est pas oubliée : elle vient peut-être d'eux.
    if (
      normalizedZone !== (state.selectedZone || "") &&
      hasSharedZonesForSelectedProject()
    ) {
      setState({ selectedZone: normalizedZone });
    }
    syncSyntheseTasksZoneFilter();

    updateZoneSelector(zoneOptions, {
      selectedValue: normalizedZone,
      enabled: Boolean(selectedProject),
      canManageZones: getCurrentManageableZoneOptions().length > 0,
    });

    const buildStartedAt = performance.now();
    const timelineData = buildTimelineDataFromPlanningRows(
      planningRows,
      selectedProject,
      normalizedZone,
      realisationTargets.get(),
      cachedPlanningReferenceReceptionLookup,
      getSharedZonesForSelectedProject()
    );
    buildDurationMs += performance.now() - buildStartedAt;
    timelineData.resetViewport = lastRenderedProject !== selectedProject;
    timelineData.editingEnabled = isPlanningEditingUnlocked();
    lastRenderedProject = selectedProject;
    const planningWarnings = buildPlanningWarningsFromGroups(
      timelineData?.groups || []
    );
    currentPlanningDateBounds = timelineData?.dateBounds || null;
    currentFirstRowFirstSegment = timelineData?.firstRowFirstSegment || null;

    if (!timelineData.rowCount) {
      currentPlanningDateBounds = null;
      currentFirstRowFirstSegment = null;
      clearPlanningTimeline();
      emitPlanningWarningsChange(selectedProject, []);

      if (!selectedProject) {
        setPlanningStatus("");
      } else {
        setPlanningStatus("Aucune ligne trouvée dans la table de planning.");
      }
      return;
    }

    const renderStartedAt = performance.now();
    renderPlanningTimeline(timelineData);
    await waitForPlanningViewportSettled();
    renderDurationMs += performance.now() - renderStartedAt;
    emitPlanningWarningsChange(selectedProject, planningWarnings);

    if (!toolbarBound) {
      bindTimelineToolbar();
      toolbarBound = true;
    }

    const projectLabel = selectedProject
      ? `Projet : ${selectedProject}`
      : "Tous les projets";
    const zoneLabel = normalizedZone
      ? `Zone : ${normalizedZone}`
      : "Toutes les zones";

    const emptyPhaseSuffix =
      !timelineData.items || timelineData.items.length === 0
        ? " | Aucune phase exploitable"
        : "";

    setPlanningStatus(
      `${timelineData.rowCount} ligne(s) planning affichée(s) | ${projectLabel} | ${zoneLabel}${emptyPhaseSuffix}`
    );
    if (syncResult.updatedCount > 0) {
      const currentStatus = document.getElementById("planningStatus")?.textContent || "";
      setPlanningStatus(
        `${currentStatus} | Synchronisation: ${syncResult.updatedCount} ligne(s)`
      );
    }
  } catch (error) {
    console.error("Erreur refresh planning :", error);
    currentPlanningDateBounds = null;
    currentFirstRowFirstSegment = null;
    clearPlanningTimeline();
    emitPlanningWarningsChange(state.selectedProject || "", []);
    setPlanningStatus(`Erreur planning : ${error.message}`);
  } finally {
    const diagnosticsAfter = getPlanningServiceDiagnostics();
    tracePlanningPerformance("refresh", {
      reason: options.reason,
      sync: Boolean(options.sync),
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      cachedRowCount: cachedPlanningRows?.length || 0,
      fetchTableCount:
        diagnosticsAfter.fetchTableCount - diagnosticsBefore.fetchTableCount,
      fetchTableDurationMs:
        Math.round((diagnosticsAfter.fetchTableDurationMs - diagnosticsBefore.fetchTableDurationMs) * 10) / 10,
      actionBatchCount:
        diagnosticsAfter.actionBatchCount - diagnosticsBefore.actionBatchCount,
      actionCount:
        diagnosticsAfter.actionCount - diagnosticsBefore.actionCount,
      actionDurationMs:
        Math.round((diagnosticsAfter.actionDurationMs - diagnosticsBefore.actionDurationMs) * 10) / 10,
      fetchDurationMs: Math.round(fetchDurationMs * 10) / 10,
      syncDurationMs: Math.round(syncDurationMs * 10) / 10,
      buildDurationMs: Math.round(buildDurationMs * 10) / 10,
      renderDurationMs: Math.round(renderDurationMs * 10) / 10,
    });
  }
}

async function drainPlanningRefreshQueue() {
  try {
    while (pendingRefreshOptions) {
      const options = pendingRefreshOptions;
      pendingRefreshOptions = null;
      await performPlanningRefresh(options);
    }
  } finally {
    const resolve = resolveRefreshQueue;
    refreshQueuePromise = null;
    resolveRefreshQueue = null;
    resolve?.();
  }
}

function refreshPlanning(options = {}) {
  pendingRefreshOptions = mergeRefreshOptions(pendingRefreshOptions, options);
  if (!refreshQueuePromise) {
    refreshQueuePromise = new Promise((resolve) => {
      resolveRefreshQueue = resolve;
    });
    window.setTimeout(() => {
      void drainPlanningRefreshQueue();
    }, PLANNING_REFRESH_DEBOUNCE_MS);
  }
  return refreshQueuePromise;
}

function applyProjectBootstrapData({
  projectOptions = [],
  projectAvancementConfigs = [],
} = {}, {
  notify = false,
  clearInvalid = true,
  fallbackToState = false,
} = {}) {
  cachedProjectAvancementConfigs = projectAvancementConfigs;
  realisationTargets.setConfigs(cachedProjectAvancementConfigs);
  planningProjectOptions = projectOptions.map((project) => project.name);
  // Le mode d'affichage (Projets2.Mode) vient d'être relu.
  syncSyntheseLayout();
  return updateProjectSelectorOptions(projectOptions, {
    notify,
    clearInvalid,
    fallbackToState,
  });
}

// Les demandes arrivées pendant un rechargement sont regroupées : une demande plus forte (lecture
// hors cache, notification, purge d'un projet invalide) relance UN rechargement ensuite.
const requestProjectRegistryRefresh = createRefreshCoalescer(
  ({ notify, clearInvalid, forceRefresh }) => fetchProjectBootstrapData({ forceRefresh })
    .then((bootstrapData) => applyProjectBootstrapData(bootstrapData, {
      notify,
      clearInvalid,
      fallbackToState: false,
    }))
    .catch((error) => {
      console.warn("Impossible de recharger la liste des projets :", error);
      return { project: null, changed: false, missing: true };
    }),
  ["notify", "clearInvalid", "forceRefresh"],
);

function refreshProjectRegistryFromGrist({
  notify = true,
  clearInvalid = true,
  forceRefresh = false,
} = {}) {
  if (HEADER_ONLY_EMBEDDED_MODE) {
    return Promise.resolve({ project: null, changed: false, missing: false });
  }
  return requestProjectRegistryRefresh({ notify, clearInvalid, forceRefresh });
}

function bindPlanningLifecycleRefresh() {
  if (planningLifecycleRefreshBound || HEADER_ONLY_EMBEDDED_MODE) return;
  planningLifecycleRefreshBound = true;

  // Au retour sur le widget on ne recharge plus le planning : un rechargement
  // aveugle renvoie l'utilisateur en haut de la liste et relance une
  // synchronisation d'écriture alors que rien n'a forcément bougé. On se limite
  // ici à réparer un état dégradé (liste de projets vide, sélection perdue) ; si
  // la sélection a effectivement changé, le changement de projet déclenche
  // lui-même le rechargement.
  const requestIfDue = async () => {
    await refreshProjectRegistryFromGrist({
      notify: true,
      clearInvalid: true,
    });
  };

  const scheduleRequest = () => {
    if (planningLifecycleRefreshTimer) {
      window.clearTimeout(planningLifecycleRefreshTimer);
    }
    planningLifecycleRefreshTimer = window.setTimeout(() => {
      planningLifecycleRefreshTimer = 0;
      void requestIfDue();
    }, PLANNING_LIFECYCLE_REFRESH_DELAY_MS);
  };

  window.addEventListener("pageshow", scheduleRequest);
  window.addEventListener("focus", scheduleRequest);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      scheduleRequest();
    }
  });
}

/* ---------------------------------------------------------------------------
   Durées par défaut par type de document.
   Saisir la même durée sur des dizaines de lignes était le geste le plus répétitif
   du planning. Une valeur par type, un mode par type, un seul lot d'écriture.
   --------------------------------------------------------------------------- */

const DURATION_DEFAULT_SLOT_COLUMNS = Object.freeze([
  { slot: DURATION_SLOTS.DEBUT_FIN, label: "Durée 1 (sem.)" },
  { slot: DURATION_SLOTS.FIN_DEMARRAGE, label: "Durée 2 (sem.)" },
]);

function getDurationDefaultsElements() {
  const root = document.getElementById("durationDefaultsDialog");
  if (!(root instanceof HTMLElement)) return null;

  return {
    root,
    form: document.getElementById("durationDefaultsForm"),
    scope: document.getElementById("durationDefaultsScope"),
    zone: document.getElementById("durationDefaultsZone"),
    body: document.getElementById("durationDefaultsBody"),
    summary: document.getElementById("durationDefaultsSummary"),
    error: document.getElementById("durationDefaultsError"),
    closeBtn: document.getElementById("durationDefaultsCloseBtn"),
    cancelBtn: document.getElementById("durationDefaultsCancelBtn"),
    applyBtn: document.getElementById("durationDefaultsApplyBtn"),
  };
}

function setDurationDefaultsError(message = "") {
  const els = getDurationDefaultsElements();
  if (!els || !(els.error instanceof HTMLElement)) return;
  const text = String(message ?? "").trim();
  els.error.textContent = text;
  els.error.hidden = !text;
}

// Lit le formulaire tel qu'il est à l'instant : une entrée par type, chaque créneau
// portant sa valeur normalisée (null = ne rien appliquer) et son mode.
function readDurationDefaultsSettings() {
  const els = getDurationDefaultsElements();
  const settingsByTypeKey = {};
  if (!els || !(els.body instanceof HTMLElement)) return settingsByTypeKey;

  els.body.querySelectorAll("tr[data-type-key]").forEach((row) => {
    const typeKey = String(row.dataset.typeKey || "");
    if (!typeKey) return;

    const mode = row.querySelector(".planning-duration-defaults-table__mode")?.value
      === DURATION_DEFAULT_MODES.ALL
      ? DURATION_DEFAULT_MODES.ALL
      : DURATION_DEFAULT_MODES.EMPTY_ONLY;

    const settings = {};
    DURATION_DEFAULT_SLOT_COLUMNS.forEach(({ slot }) => {
      const input = row.querySelector(`input[data-slot="${slot}"]`);
      settings[slot] = {
        weeks: input ? normalizeDurationDefaultInput(input.value) : null,
        mode,
      };
    });
    settingsByTypeKey[typeKey] = settings;
  });

  return settingsByTypeKey;
}

// Aperçu vivant : l'utilisateur voit combien de lignes son réglage touche avant de
// valider quoi que ce soit. Le calcul est celui de l'écriture, pas une estimation.
// Le périmètre est celui figé à l'ouverture : reconstruire tout le modèle de la
// timeline à chaque frappe coûterait un rendu complet par caractère saisi.
function refreshDurationDefaultsPreview(scope = durationDefaultsScope) {
  const els = getDurationDefaultsElements();
  if (!els) return { updates: [], stats: {} };

  const plan = buildDurationDefaultPlan({
    groups: scope?.groups || [],
    rawRowsById: scope?.rawRowsById || null,
    columns: APP_CONFIG.grist.planningTable?.columns || {},
    settingsByTypeKey: readDurationDefaultsSettings(),
  });

  const hasInvalidInput = Boolean(
    els.body?.querySelector(".planning-duration-defaults-table__duration.is-invalid")
  );

  // Colonne « À modifier » : ce que les durées saisies changent, type par type.
  const changesByType = countDurationDefaultUpdatesByType(plan.updates, scope?.groups || []);
  els.body?.querySelectorAll("tr[data-type-key]").forEach((row) => {
    const cell = row.querySelector(".planning-duration-defaults-table__changes");
    if (!cell) return;
    const count = changesByType.get(String(row.dataset.typeKey || "")) || 0;
    cell.textContent = count ? `${count} ligne${count > 1 ? "s" : ""}` : "—";
    cell.classList.toggle("has-changes", count > 0);
  });

  if (els.summary instanceof HTMLElement) {
    els.summary.textContent = hasInvalidInput
      ? "Corrigez les durées en rouge : un nombre entier de semaines, ou rien."
      : `À appliquer : ${describeDurationDefaultStats(plan.stats)}.`;
  }
  if (els.applyBtn instanceof HTMLButtonElement) {
    els.applyBtn.disabled = durationDefaultsBusy || hasInvalidInput || !plan.updates.length;
  }

  return plan;
}

function markDurationDefaultsInputValidity(input) {
  if (!(input instanceof HTMLInputElement)) return;
  const text = String(input.value || "").trim();
  const isInvalid = Boolean(text) && normalizeDurationDefaultInput(text) == null;
  input.classList.toggle("is-invalid", isInvalid);
}

function buildDurationDefaultsRow(type) {
  const row = document.createElement("tr");
  row.dataset.typeKey = type.key;

  const typeCell = document.createElement("td");
  typeCell.className = "planning-duration-defaults-table__type";
  typeCell.textContent = type.label;

  const countCell = document.createElement("td");
  countCell.className = "planning-duration-defaults-table__count";
  countCell.textContent = `${type.rowCount} ligne${type.rowCount > 1 ? "s" : ""}`;

  row.append(typeCell, countCell);

  DURATION_DEFAULT_SLOT_COLUMNS.forEach(({ slot, label }) => {
    const cell = document.createElement("td");
    const slotStats = type.slots?.[slot];

    if (!slotStats?.supported) {
      // Ce type n'a pas ce créneau : le montrer inerte vaut mieux que de le masquer,
      // sinon la colonne semble avoir été oubliée.
      const placeholder = document.createElement("span");
      placeholder.className = "planning-duration-defaults-table__unavailable";
      placeholder.textContent = "—";
      placeholder.title = "Ce type de document n'utilise pas cette durée.";
      cell.append(placeholder);
      row.append(cell);
      return;
    }

    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "1";
    input.inputMode = "numeric";
    input.className = "planning-duration-defaults-table__duration";
    input.dataset.slot = slot;
    input.placeholder = "—";
    // Le seul repère d'un lecteur d'écran serait l'en-tête de colonne, identique pour
    // toutes les lignes : on nomme le champ avec son type de document.
    input.setAttribute("aria-label", `${label} — ${type.label}`);
    input.title = `${slotStats.emptyCount} vide(s), ${slotStats.filledCount} déjà renseignée(s)`;
    cell.append(input);
    row.append(cell);
  });

  const modeCell = document.createElement("td");
  const modeSelect = document.createElement("select");
  modeSelect.className = "planning-duration-defaults-table__mode";
  modeSelect.setAttribute("aria-label", `Appliquer à — ${type.label}`);
  [
    { value: DURATION_DEFAULT_MODES.EMPTY_ONLY, label: "Seulement les vides" },
    { value: DURATION_DEFAULT_MODES.ALL, label: "Toutes les lignes" },
  ].forEach(({ value, label }) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    modeSelect.append(option);
  });
  modeCell.append(modeSelect);
  row.append(modeCell);

  const changesCell = document.createElement("td");
  changesCell.className = "planning-duration-defaults-table__changes";
  changesCell.textContent = "—";
  row.append(changesCell);

  return row;
}

function renderDurationDefaultsBody(types) {
  const els = getDurationDefaultsElements();
  if (!els || !(els.body instanceof HTMLElement)) return;

  if (!types.length) {
    els.body.innerHTML =
      '<p class="planning-duration-defaults-dialog__empty">Aucune ligne de planning dans cette zone.</p>';
    return;
  }

  const table = document.createElement("table");
  table.className = "planning-duration-defaults-table";
  table.innerHTML = `
    <thead>
      <tr>
        <th>Type de document</th>
        <th>Concernées</th>
        <th>${DURATION_DEFAULT_SLOT_COLUMNS[0].label}</th>
        <th>${DURATION_DEFAULT_SLOT_COLUMNS[1].label}</th>
        <th>Appliquer à</th>
        <th>À modifier</th>
      </tr>
    </thead>
    <tbody></tbody>
  `;

  const tbody = table.querySelector("tbody");
  types.forEach((type) => tbody?.append(buildDurationDefaultsRow(type)));

  els.body.replaceChildren(table);
}

// Périmètre de la fenêtre « Durées » : toutes les lignes du projet, puis celles de la zone
// choisie dans la fenêtre. Une zone qui n'existe plus revient à « toutes les zones ».
function getDurationDefaultsScope(zoneValue = durationDefaultsZone) {
  const scope = getDisplayedPlanningGroups({ allZones: true });
  const zones = listDurationDefaultZones(scope.groups);
  const zone = zones.some((item) => item.value === zoneValue) ? zoneValue : DURATION_ZONE_ALL;
  return {
    ...scope,
    zones,
    zone,
    groups: filterDurationDefaultGroupsByZone(scope.groups, zone),
  };
}

// Saisies du formulaire par type (texte tel que tapé, et mode) : elles survivent à un
// changement de zone, qui redessine le tableau.
function captureDurationDefaultsInputs() {
  const els = getDurationDefaultsElements();
  const saved = new Map();
  els?.body?.querySelectorAll("tr[data-type-key]").forEach((row) => {
    const values = {};
    row.querySelectorAll("input[data-slot]").forEach((input) => {
      values[input.dataset.slot] = input.value;
    });
    saved.set(String(row.dataset.typeKey || ""), {
      values,
      mode: row.querySelector(".planning-duration-defaults-table__mode")?.value || "",
    });
  });
  return saved;
}

function restoreDurationDefaultsInputs(saved) {
  const els = getDurationDefaultsElements();
  if (!saved?.size) return;
  els?.body?.querySelectorAll("tr[data-type-key]").forEach((row) => {
    const entry = saved.get(String(row.dataset.typeKey || ""));
    if (!entry) return;
    row.querySelectorAll("input[data-slot]").forEach((input) => {
      const value = entry.values?.[input.dataset.slot];
      if (value == null) return;
      input.value = value;
      markDurationDefaultsInputValidity(input);
    });
    const mode = row.querySelector(".planning-duration-defaults-table__mode");
    if (mode && entry.mode) mode.value = entry.mode;
  });
}

// Dessine la fenêtre pour la zone choisie : liste des zones, ligne de périmètre, tableau des
// types (saisies reprises), aperçu.
function showDurationDefaultsScope(savedInputs = null) {
  const els = getDurationDefaultsElements();
  if (!els) return;
  const scope = getDurationDefaultsScope(durationDefaultsZone);
  durationDefaultsZone = scope.zone;
  durationDefaultsScope = scope;

  if (els.zone instanceof HTMLSelectElement) {
    const options = [{ value: DURATION_ZONE_ALL, label: "Toutes les zones" }, ...scope.zones];
    els.zone.replaceChildren(...options.map(({ value, label }) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      return option;
    }));
    els.zone.value = scope.zone;
  }

  const columns = APP_CONFIG.grist.planningTable?.columns || {};
  renderDurationDefaultsBody(
    collectDurationDefaultTypes(scope.groups, columns, scope.rawRowsById)
  );
  restoreDurationDefaultsInputs(savedInputs);

  if (els.scope instanceof HTMLElement) {
    const count = scope.groups.length;
    els.scope.textContent =
      `Projet ${scope.selectedProject} · ${count} ligne${count > 1 ? "s" : ""}` +
      ` ${scope.zone ? "dans cette zone" : "dans toutes les zones"}.`;
  }
  refreshDurationDefaultsPreview();
}

function openDurationDefaultsDialog() {
  if (!requirePlanningEditing("appliquer des durées par défaut")) return;

  const els = getDurationDefaultsElements();
  if (!els) return;

  const { selectedProject, selectedZone } = getDisplayedPlanningGroups();
  if (!selectedProject) {
    setPlanningStatus("Selectionne d'abord un projet.");
    return;
  }
  // La fenêtre s'ouvre sur la zone du bandeau ; elle se change ensuite dans la fenêtre.
  durationDefaultsZone = selectedZone
    ? `zone:${selectedZone.toLocaleLowerCase("fr")}`
    : DURATION_ZONE_ALL;
  setDurationDefaultsError("");
  showDurationDefaultsScope();

  if (typeof els.root.showModal === "function" && !els.root.open) {
    els.root.showModal();
  } else {
    els.root.setAttribute("open", "");
  }
}

function closeDurationDefaultsDialog() {
  const els = getDurationDefaultsElements();
  if (!els) return;
  if (typeof els.root.close === "function" && els.root.open) els.root.close();
  else els.root.removeAttribute("open");
}

function setDurationDefaultsBusy(busy) {
  durationDefaultsBusy = Boolean(busy);
  const els = getDurationDefaultsElements();
  if (!els) return;
  els.root.querySelectorAll("input, select, button").forEach((control) => {
    control.disabled = durationDefaultsBusy;
  });
  // Le rafraîchissement rétablit l'état réel du bouton Appliquer, qui dépend du
  // contenu du formulaire et pas seulement de l'occupation.
  if (!durationDefaultsBusy) refreshDurationDefaultsPreview();
}

async function applyDurationDefaults() {
  // Le planning a pu être reverrouillé pendant que la fenêtre était ouverte.
  if (!requirePlanningEditing("appliquer des durées par défaut")) {
    setDurationDefaultsError("Planning verrouillé : clique sur Editer avant d'appliquer.");
    return;
  }

  // Le périmètre est réévalué ici, pas repris de l'ouverture : le planning a pu être
  // rafraîchi entre-temps, et écrire sur des lignes périmées écraserait le travail
  // d'un autre.
  durationDefaultsScope = getDurationDefaultsScope(durationDefaultsZone);
  const plan = refreshDurationDefaultsPreview(durationDefaultsScope);
  if (!plan.updates.length) {
    setDurationDefaultsError("Aucune ligne à modifier avec ces réglages.");
    return;
  }

  setDurationDefaultsError("");
  setDurationDefaultsBusy(true);
  try {
    // Un seul lot d'actions pour toutes les lignes, et une seule capture des offsets
    // de références : le coût ne dépend pas du nombre de lignes traitées.
    setPlanningStatus("Application des durées par défaut en cours...");
    const result = await runExclusivePlanningWrite(() => syncPlanningDerivedValues({
      planningRows: cachedPlanningRows || [],
      updates: plan.updates,
    }));
    // Le verrou peut rendre la main sans avoir rien écrit : le dire, plutôt que de
    // fermer la fenêtre en laissant croire que c'est fait.
    if (result?.skippedByLock) {
      setDurationDefaultsError(
        "Une synchronisation du planning est en cours. Réessaie dans quelques secondes."
      );
      setPlanningStatus("");
      return;
    }
    closeDurationDefaultsDialog();
    await refreshPlanning({
      sync: true,
      forceLoad: true,
      forceSync: true,
      reason: "duration-defaults",
    });
    // Après le refresh seulement : performPlanningRefresh réécrit la barre de statut.
    setPlanningStatus(`Durées par défaut appliquées — ${describeDurationDefaultStats(plan.stats)}.`);
  } catch (error) {
    console.error("Erreur application des durées par défaut :", error);
    setDurationDefaultsError(`Erreur : ${error.message}`);
  } finally {
    setDurationDefaultsBusy(false);
  }
}

function bindDurationDefaultsDialog() {
  if (durationDefaultsBound || HEADER_ONLY_EMBEDDED_MODE) return;
  const els = getDurationDefaultsElements();
  if (!els) return;
  durationDefaultsBound = true;

  document.getElementById("durationDefaultsToggle")
    ?.addEventListener("click", () => openDurationDefaultsDialog());

  els.closeBtn?.addEventListener("click", () => closeDurationDefaultsDialog());
  els.cancelBtn?.addEventListener("click", () => closeDurationDefaultsDialog());

  els.body?.addEventListener("input", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement) markDurationDefaultsInputValidity(target);
    refreshDurationDefaultsPreview();
  });
  els.body?.addEventListener("change", () => refreshDurationDefaultsPreview());

  // Changer de zone redessine le tableau (lignes et comptes de la zone) en gardant les saisies.
  els.zone?.addEventListener("change", () => {
    if (durationDefaultsBusy) return;
    const saved = captureDurationDefaultsInputs();
    durationDefaultsZone = String(els.zone.value || "");
    setDurationDefaultsError("");
    showDurationDefaultsScope(saved);
  });

  if (els.form instanceof HTMLFormElement) {
    els.form.addEventListener("submit", (event) => {
      // `method="dialog"` fermerait la fenêtre avant la fin de l'écriture Grist.
      event.preventDefault();
      void applyDurationDefaults();
    });
  }

  // Échap ne doit pas fermer la fenêtre pendant l'écriture.
  els.root.addEventListener("cancel", (event) => {
    if (durationDefaultsBusy) event.preventDefault();
  });
}

// Bouton « Exporter » : tout le planning du projet choisi en fichier Excel, dans l'ordre et avec
// les valeurs de la frise. Toutes les zones, quel que soit le filtre du bandeau ; les lignes sont
// relues au moment du clic pour que le fichier montre Grist tel qu'il est.
async function collectPlanningExportModel() {
  const selectedProject = state.selectedProject || "";
  if (!selectedProject) throw new Error("choisissez d'abord un projet.");
  const planningRows = await fetchPlanningRows();
  const timelineData = buildTimelineDataFromPlanningRows(
    planningRows,
    selectedProject,
    "",
    realisationTargets.get(),
    // Les données d'entrées ne servent qu'aux barres et aux bulles, pas aux colonnes.
    null,
    getSharedZonesForSelectedProject()
  );
  const currentProject = window.GristServiceContext?.getCurrentProject?.() || null;
  return buildPlanningExportModel({
    groups: timelineData.groups,
    projectName: selectedProject,
    projectNumber: currentProject?.number || "",
    serviceName: currentServiceName(),
    exportedAt: new Date(),
  });
}

function bindPlanningExport() {
  if (planningExportBound || EMBEDDED_PLANNING_SYNC_MODE) return;
  const button = document.getElementById("planningExportBtn");
  if (!button) return;
  planningExportBound = true;
  createPlanningExportAction({
    button,
    collectModel: collectPlanningExportModel,
    setStatus: setPlanningStatus,
  });
}

// Le planning est alimenté par quatre tables, toutes éditées depuis d'autres
// widgets : le planning lui-même, la liste des projets, les références et la
// liste des plans. Une modification doit s'afficher ici sans rechargement.
function bindPlanningDataRefresh() {
  if (planningDataRefreshBound || HEADER_ONLY_EMBEDDED_MODE) return;
  const serviceContext = window.GristServiceContext;
  if (typeof serviceContext?.watchContextTables !== "function") return;

  planningDataRefreshBound = true;
  serviceContext.watchContextTables(
    ["Planning_Projet", "Projets2", "References2", "ListePlan_NDC_COF"],
    ({ tables }) => {
      // Le tableau de tâches Synthese relit Planning_Projet, que cette surveillance
      // vient de rafraîchir : pas de nouvelle lecture forcée.
      if (tables.includes("Planning_Projet")) void syntheseTasks?.refresh();
      // Un coffrage déplacé dans le planning Structure déplace la limite de fin du plan de
      // réservations de son étage.
      if (tables.includes("Planning_Projet")) void syntheseTasks?.refreshFormworkStarts();
      // Le mode d'affichage de Synthese (Projets2.Mode) est relu hors cache ; applyProjectBootstrapData
      // le transmet au tableau.
      if (tables.includes("Projets2")) {
        void refreshProjectRegistryFromGrist({ notify: false, clearInvalid: false, forceRefresh: true });
      }
      // La vue Global montre les deux services : elle relit ses tables quelle que soit la table
      // signalée (une écriture de l'autre service arrive par les colonnes de signal du projet).
      void globalPlanning?.refresh();
      void refreshPlanning({
        forceLoad: true,
        reason: `donnees-modifiees:${tables.join(",")}`,
      });
    },
    {
      nativeSignalFilter: window.ProjectMutationSyncRelay?.acceptNativeSignalForCurrentProject,
      projectScopedSignals: true,
      acceptAnyNativeTableSignal: true,
      // References2 est surveillée sur son seul sous-ensemble bloquant, le seul que la
      // timeline affiche : une ligne qui devient bloquante ou cesse de l'être entre ou
      // sort du sous-ensemble, donc les deux bascules restent détectées. Sans ce
      // filtre, la surveillance relit tout le projet à chaque signal et annule celui
      // posé sur les lectures du widget.
      tableRestFilters: { References2: REFERENCE_BLOQUANT_REST_FILTER },
    }
  );
}

function bindPlanningServiceRefresh() {
  if (planningServiceRefreshBound || HEADER_ONLY_EMBEDDED_MODE) return;
  const serviceContext = window.GristServiceContext;
  if (typeof serviceContext?.onServiceChange !== "function") return;

  planningServiceRefreshBound = true;
  serviceContext.onServiceChange((_context, change = {}) => {
    // « Editer » est retenu par service : en revenant sur un service, on retrouve l'état qu'on
    // y avait laissé ; un service jamais édité s'ouvre verrouillé. La vue Global, en lecture
    // seule, garde « Editer » verrouillé et ne touche pas à ce qui est retenu.
    if (!globalSpaceActive) {
      const nextEnabled = planningEditingMemory.switchService(
        change.previousService,
        change.selectedService,
        planningEditingEnabled
      );
      if (nextEnabled !== planningEditingEnabled) {
        setPlanningEditingEnabled(nextEnabled, { rerender: false, notify: false });
      }
    }
    void refreshPlanning({
      forceLoad: true,
      reason: "service-change",
    });
  });
}

// ---------- ARCHIVE vue Synthese v1 ----------
// Désactivée : la vue Synthese est refaite autrement. Code gardé pour trace.
//
// // Le service Synthese a sa propre vue sous le bandeau (l'équipe du projet sur
// // une chronologie) : on masque le planning, la zone et les durées par défaut.
// const SYNTHESE_SERVICE = "Synthese";
// let syntheseViewActive = false;
//
// function applySyntheseView(selectedService) {
//   const isSynthese = selectedService === SYNTHESE_SERVICE;
//   const wasSynthese = syntheseViewActive;
//   syntheseViewActive = isSynthese;
//   document.body.classList.toggle("is-synthese-service", isSynthese);
//   const syntheseView = document.getElementById("syntheseView");
//   if (syntheseView) syntheseView.hidden = !isSynthese;
//   if (isSynthese) {
//     setSyntheseViewActive(true);
//   } else if (wasSynthese) {
//     setSyntheseViewActive(false);
//     // Le planning était masqué : vis-timeline doit recalculer ses dimensions.
//     requestAnimationFrame(() => refreshPlanningTimelineLayout());
//   }
// }
//
// function bindSyntheseView() {
//   if (EMBEDDED_PLANNING_SYNC_MODE) return;
//   const serviceContext = window.GristServiceContext;
//   if (typeof serviceContext?.subscribe !== "function") return;
//   setSyntheseEditingEnabled(isPlanningEditingUnlocked());
//   // Le contexte notifie aussi les changements de projet : l'équipe se recharge.
//   serviceContext.subscribe((context) => applySyntheseView(context?.selectedService));
//   // Team et Time-Out alimentent les absences, Planning_Projet les tâches.
//   serviceContext.watchContextTables?.(
//     ["ProjectTeam", "Team", "Time-Out", "Planning_Projet"],
//     () => refreshSyntheseView()
//   );
// }

// Service Synthese : le planning laisse la place à un espace vide sous le
// bandeau, en attendant la nouvelle vue.
const SYNTHESE_SERVICE_NAME = "Synthese";
let syntheseSpaceActive = false;

// Le planning Structure est masqué par le tableau de tâches : la vue Synthese est affichée, et le
// service du contexte partagé — celui dont les lignes sont lues — est bien Synthese. Au changement de
// service, le planning est rechargé en entier (bindPlanningServiceRefresh).
function isPlanningHiddenBySyntheseSpace() {
  return syntheseSpaceActive && currentServiceName() === SYNTHESE_SERVICE_NAME;
}

// Le Gantt du tableau de tâches suit la période du planning (boutons Semaine / Mois /
// Année, plage de dates du bandeau) et la modifie quand on le fait glisser ou zoomer.
function createSyntheseGanttForTable(hosts) {
  return createSyntheseGantt(hosts, {
    getWindow: getPlanningWindow,
    setWindow: (start, end) => setPlanningWindow(start, end, { byUser: true }),
    subscribe: subscribePlanningWindowChanges,
  });
}

function getSyntheseTasks() {
  if (syntheseTasks) return syntheseTasks;
  const host = document.getElementById("syntheseSpace");
  const context = window.GristServiceContext;
  const docApi = window.grist?.docApi;
  if (!host || !context || !docApi) return null;
  syntheseTasks = createSyntheseTasksController({
    context,
    docApi,
    createTable: (callbacks) => createSyntheseTaskTable(host, callbacks, { createGantt: createSyntheseGanttForTable }),
    // Début du plan de coffrage de chaque coffrage, d'après le planning Structure du projet :
    // la limite de fin du plan de réservations du cycle 3 de l'étage qui lui est lié.
    loadFormworkStarts: async () => buildFormworkStarts(await context.fetchProjectRows("Planning_Projet")),
    saveLayout: (layout) => saveSyntheseLayout(layout),
    // Modèle d'étage du projet (colonne Projets2.Synthese_Parametre), sinon le modèle d'origine.
    getFloorTemplate: () => floorTemplateFor(cachedProjectAvancementConfigs, currentSyntheseProject()),
  });
  syntheseTasks.setEditingEnabled(isPlanningEditingUnlocked());
  syntheseTasks.setZoneFilter(state.selectedZone || "");
  syncSyntheseLayout();
  return syntheseTasks;
}

// Affichage du tableau Synthese : par zone (défaut) ou par étage, selon Projets2.Mode du projet courant.
function syncSyntheseLayout() {
  const project = currentSyntheseProject();
  const layout = layoutForProject(cachedProjectAvancementConfigs, project);
  syntheseTasks?.setLayout(layout);
  updateSyntheseLayoutToggle(layout, hasLayoutModeColumn(cachedProjectAvancementConfigs, project));
}

// Bouton « Par étage » : visible si la colonne Mode existe pour le projet, enfoncé en affichage par étage.
// Les deux titres gardent « enregistré » : le contexte partagé grise les boutons d'écriture en lecture seule.
function updateSyntheseLayoutToggle(layout, available) {
  const button = document.getElementById("syntheseLayoutToggle");
  if (!button) return;
  const pressed = layout === LAYOUT_FLOOR;
  button.hidden = !available || EMBEDDED_PLANNING_SYNC_MODE;
  button.setAttribute("aria-pressed", pressed ? "true" : "false");
  button.classList.toggle("is-active", pressed);
  button.title = pressed
    ? "Revenir à l'affichage par zone (réglage du projet, enregistré dans Projets2)"
    : "Afficher la Synthèse par étage, les zones à l'intérieur (réglage du projet, enregistré dans Projets2)";
}

// Écrit le mode dans toutes les lignes Projets2 du projet (une seule action Grist), puis applique
// l'affichage sans attendre la surveillance et relit la liste des projets hors cache.
async function saveSyntheseLayout(layout) {
  const project = window.GristServiceContext?.getState?.()?.currentProject || null;
  const { sourceTable, columns } = APP_CONFIG.grist.projectsTable;
  const actions = buildLayoutModeActions(cachedProjectAvancementConfigs, project, layout, {
    table: sourceTable,
    column: columns.mode,
  });
  if (!actions.length) throw new Error("Aucune ligne Projets2 pour le projet courant.");
  await window.grist.docApi.applyUserActions(actions);
  // Le cache courant, pas une copie d'avant l'attente : un rechargement du registre a pu passer.
  cachedProjectAvancementConfigs = withLayoutMode(cachedProjectAvancementConfigs, project, layout);
  syncSyntheseLayout();
  void refreshProjectRegistryFromGrist({ notify: false, clearInvalid: false, forceRefresh: true });
}

// Projet courant du contexte partagé (nom), ou null.
function currentSyntheseProject() {
  return window.GristServiceContext?.getState?.()?.currentProject || null;
}

// Droit de modifier le modèle : « Editer » actif, document modifiable et colonne présente.
function canEditSyntheseParameter(columnPresent) {
  return Boolean(
    isPlanningEditingUnlocked()
    && window.GristServiceContext?.getState?.()?.accessMode === "editable"
    && columnPresent
  );
}

// Fenêtre « Paramètre » : le modèle d'étage du projet (colonne Projets2.Synthese_Parametre, JSON),
// édité dans un tableau de tâches à part. Elle relit Projets2 hors cache à l'ouverture, écrit
// toutes les lignes du projet en une action, et se ferme sans confirmation si le projet ou le
// service change.
function bindSyntheseParameterDialog() {
  if (EMBEDDED_PLANNING_SYNC_MODE) return;
  const serviceContext = window.GristServiceContext;
  const button = document.getElementById("syntheseParametreToggle");
  if (!button || !serviceContext) return;
  // Projet (objet du contexte partagé) et sa clé au moment de l'ouverture : l'enregistrement vise
  // celui-là, jamais le projet courant s'il a changé entre-temps.
  let openedProject = null;
  let openedKey = "";
  parameterDialog = createParameterDialog({
    onSave: async (text) => {
      // Le message lisible (userMessage) est celui que la fenêtre affiche.
      const refuse = (message) => Object.assign(new Error(message), { userMessage: message });
      if (!canEditSyntheseParameter(true)) {
        throw refuse("Modification impossible : activez « Editer » dans un service modifiable.");
      }
      if (projectKeyOf(currentSyntheseProject()) !== openedKey) {
        throw refuse("Le projet a changé : fermez la fenêtre et rouvrez-la.");
      }
      const { sourceTable, columns } = APP_CONFIG.grist.projectsTable;
      const actions = buildParametreActions(cachedProjectAvancementConfigs, openedProject, text, {
        table: sourceTable,
        column: columns.syntheseParametre,
      });
      if (!actions.length) throw refuse("Aucune ligne Projets2 pour le projet courant.");
      await window.grist.docApi.applyUserActions(actions);
      // Le cache courant, pas une copie d'avant l'attente : un rechargement du registre a pu passer.
      cachedProjectAvancementConfigs = withParametre(cachedProjectAvancementConfigs, openedProject, text);
      void refreshProjectRegistryFromGrist({ notify: false, clearInvalid: false, forceRefresh: true });
    },
    // Onglet « Tâche contrôlée » : il lit les étages du tableau de tâches et écrit par lui (mêmes
    // droits, même file d'écriture, projet et service revérifiés au moment d'écrire).
    getControlSource: () => syntheseTasks?.getControlTaskSource() || null,
    applyControlTask: (request) => (syntheseTasks
      ? syntheseTasks.applyControlTask(request)
      : Promise.resolve({ ok: false, error: "Les étages ne sont pas encore chargés : fermez la fenêtre puis rouvrez-la." })),
  });
  serviceContext.subscribe?.((context) => {
    if (!parameterDialog?.isOpen()) return;
    if (shouldCloseParameterDialog({
      selectedService: context?.selectedService,
      currentKey: projectKeyOf(currentSyntheseProject()),
      openedKey,
      service: SYNTHESE_SERVICE_NAME,
    })) {
      parameterDialog.close();
    }
  });
  button.addEventListener("click", async () => {
    const project = currentSyntheseProject();
    if (!project) return;
    try {
      // Hors cache : la fenêtre ne doit pas montrer un modèle plus ancien que celui de Grist.
      await refreshProjectRegistryFromGrist({ notify: false, clearInvalid: false, forceRefresh: true });
      // Le projet a changé pendant la relecture : la fenêtre ne s'ouvre pas sur l'ancien.
      if (projectKeyOf(currentSyntheseProject()) !== projectKeyOf(project)) return;
      const read = readProjectParameter(cachedProjectAvancementConfigs, project);
      openedProject = project;
      openedKey = projectKeyOf(project);
      parameterDialog.open({
        projectName: project.name || project.number || "",
        items: read.items || FLOOR_TEMPLATE,
        invalid: read.invalid,
        canEdit: canEditSyntheseParameter(read.column),
        columnMissing: !read.column,
      });
    } catch (error) {
      console.error("Fenêtre Paramètre : ouverture impossible :", error);
      setPlanningStatus("Ouverture du modèle d'étage impossible : réessayez dans un instant.");
    }
  });
}

function bindSyntheseLayoutToggle() {
  if (EMBEDDED_PLANNING_SYNC_MODE) return;
  const button = document.getElementById("syntheseLayoutToggle");
  if (!button) return;
  button.addEventListener("click", () => {
    const tasks = getSyntheseTasks();
    if (!tasks) return;
    const project = window.GristServiceContext?.getState?.()?.currentProject || null;
    const current = layoutForProject(cachedProjectAvancementConfigs, project);
    void tasks.changeLayout(current === LAYOUT_FLOOR ? LAYOUT_ZONE : LAYOUT_FLOOR);
  });
}

function syncSyntheseTasksZoneFilter() {
  syntheseTasks?.setZoneFilter(state.selectedZone || "");
  // La vue Global suit le même filtre de zone.
  globalPlanning?.setZoneFilter(state.selectedZone || "");
}

function applySyntheseSpace(selectedService) {
  const isSynthese = selectedService === SYNTHESE_SERVICE_NAME;
  if (isSynthese === syntheseSpaceActive) return;
  syntheseSpaceActive = isSynthese;
  document.body.classList.toggle("is-synthese-space", isSynthese);
  const space = document.getElementById("syntheseSpace");
  if (space) space.hidden = !isSynthese;
  if (isSynthese) {
    getSyntheseTasks()?.setActive(true);
  } else {
    syntheseTasks?.setActive(false);
  }
  if (!isSynthese) {
    // Le planning était masqué : vis-timeline doit recalculer ses dimensions.
    requestAnimationFrame(() => refreshPlanningTimelineLayout());
  }
}

function bindSyntheseSpace() {
  if (EMBEDDED_PLANNING_SYNC_MODE) return;
  const serviceContext = window.GristServiceContext;
  if (typeof serviceContext?.subscribe !== "function") return;
  serviceContext.subscribe((context) => {
    applySyntheseSpace(context?.selectedService);
    syncSyntheseLayout();
  });
}

// Bouton « Lien Structure » de la vue Synthese : une fenêtre montre, zone par zone, les étages
// de Synthese en face des coffrages de Structure ; on y glisse un coffrage sur un étage pour
// les lier et, si l'étage n'a encore aucune date, reprendre sa date prévisionnelle « 0 Prev »
// (un étage dont une tâche est datée ne la reprend que par son bouton « Mettre à jour »). Les
// coffrages et la liste de plans sont lus pour le projet, tous services confondus ; les étages
// et toute écriture passent par le tableau de tâches.
function bindStructureLinkDialog() {
  if (EMBEDDED_PLANNING_SYNC_MODE) return;
  const serviceContext = window.GristServiceContext;
  const dialog = document.getElementById("structureLinkDialog");
  if (!dialog || typeof serviceContext?.fetchProjectRows !== "function") return;
  const structureLinkDialog = createStructureLinkDialog({
    dialog,
    title: document.getElementById("structureLinkTitle"),
    status: document.getElementById("structureLinkStatus"),
    body: document.getElementById("structureLinkBody"),
    closeButton: document.getElementById("structureLinkCloseBtn"),
  }, {
    loadRows: async () => {
      const [projectRows, planRows] = await Promise.all([
        serviceContext.fetchProjectRows("Planning_Projet"),
        serviceContext.fetchProjectRows("ListePlan_NDC_COF"),
      ]);
      return { projectRows, planRows };
    },
    getSource: () => syntheseTasks?.getStructureLinkSource() || null,
    applyLink: (request) => (syntheseTasks
      ? syntheseTasks.applyStructureLink(request)
      : Promise.resolve({ ok: false, error: "Les étages ne sont pas encore chargés : fermez la fenêtre puis rouvrez-la." })),
    getProjectName: () => serviceContext.getCurrentProject?.()?.name || "",
  });
  // Projet ou service changé (ici, dans un autre widget ou un autre onglet) : la fenêtre
  // montrait l'ancien — elle se ferme plutôt que de laisser écrire à côté.
  serviceContext.subscribe?.((context) => {
    if (context?.selectedService !== SYNTHESE_SERVICE_NAME) structureLinkDialog.close();
    else structureLinkDialog.closeIfStale();
  });
  document.getElementById("structureLinkToggle")
    ?.addEventListener("click", () => {
      void structureLinkDialog.open();
    });
}

// Bouton « Lier armatures » de la frise Structure : une fenêtre montre, zone par zone, chaque
// armature du projet et son coffrage (même zone, même numéro de groupe). « Lier
// automatiquement » propose un coffrage aux armatures qui n'en ont pas, d'après les noms ; les
// liens existants ne changent qu'à la main. « Enregistrer » écrit tout en une fois, avec les
// règles du glisser d'une armature sur un coffrage, puis le planning se recharge.
function armatureLinkEditState() {
  if (window.GristServiceContext?.getState?.()?.accessMode !== "editable") {
    return { editable: false, message: "Document en lecture seule : les liens ne peuvent pas être modifiés." };
  }
  if (!isPlanningEditingUnlocked()) {
    return { editable: false, message: "Planning verrouillé : cliquez sur « Editer » pour modifier les liens." };
  }
  return { editable: true, message: "" };
}

function bindArmatureLinkDialog() {
  if (EMBEDDED_PLANNING_SYNC_MODE || HEADER_ONLY_EMBEDDED_MODE) return;
  const dialog = document.getElementById("armatureLinkDialog");
  const button = document.getElementById("armatureLinkToggle");
  if (!dialog || !button) return;
  const armatureLinkDialog = createArmatureLinkDialog({
    dialog,
    title: document.getElementById("armatureLinkTitle"),
    status: document.getElementById("armatureLinkStatus"),
    body: document.getElementById("armatureLinkBody"),
    autoButton: document.getElementById("armatureLinkAutoBtn"),
    resetButton: document.getElementById("armatureLinkResetBtn"),
    filter: document.getElementById("armatureLinkFilter"),
    zoneSelect: document.getElementById("armatureLinkZone"),
    summary: document.getElementById("armatureLinkSummary"),
    saveButton: document.getElementById("armatureLinkSaveBtn"),
    closeButton: document.getElementById("armatureLinkCloseBtn"),
  }, {
    loadRows: () => fetchPlanningRows(),
    applyLinks: async (changes) => {
      await applyArmatureFormworkLinks(changes);
      return { ok: true };
    },
    onSaved: () => refreshPlanning({
      sync: true,
      forceLoad: true,
      forceSync: true,
      reason: "armature-link",
    }),
    getProjectName: () => state.selectedProject || "",
    getEditState: armatureLinkEditState,
    // La fenêtre s'ouvre sur la zone choisie dans le bandeau.
    getInitialZone: () => state.selectedZone || "",
    confirmDiscard: (count) => window.confirm(
      `${count} changement${count > 1 ? "s" : ""} non enregistré${count > 1 ? "s" : ""} : fermer quand même ?`
    ),
  });
  // Projet changé, ou passage à la Synthèse : la fenêtre montrait l'ancien — elle se ferme
  // plutôt que de laisser écrire à côté.
  window.GristServiceContext?.subscribe?.((context) => {
    if (context?.selectedService === SYNTHESE_SERVICE_NAME) armatureLinkDialog.forceClose();
    else armatureLinkDialog.closeIfStale();
  });
  button.addEventListener("click", () => {
    void armatureLinkDialog.open();
  });
}

// Vue Global : le planning Synthèse et le planning Structure du projet dans un même tableau,
// en lecture seule. Le bouton « Global » du bandeau l'affiche à la place du planning du service
// choisi ; ses deux tables sont lues pour le projet, tous services confondus.
function getGlobalPlanning() {
  if (globalPlanning) return globalPlanning;
  const host = document.getElementById("globalSpace");
  const context = window.GristServiceContext;
  if (!host || typeof context?.fetchProjectRows !== "function") return null;
  globalPlanning = createGlobalPlanningController({
    context,
    createTable: (callbacks) => createGlobalPlanningTable(host, callbacks, { createGantt: createSyntheseGanttForTable }),
    loadRows: async () => {
      const [projectRows, planRows] = await Promise.all([
        context.fetchProjectRows("Planning_Projet"),
        context.fetchProjectRows("ListePlan_NDC_COF"),
      ]);
      // Barres Structure dessinées comme dans le planning Structure : ses indices de référence
      // (ceux du service Structure, quel que soit le service affiché) et ses données d'entrées.
      const targetLookup = buildProjectRealisationTargetLookup(cachedProjectAvancementConfigs, "Structure");
      const referenceLookup = await fetchPlanningReferenceReceptionSummaries(projectRows).catch((error) => {
        console.error("Données d'entrées du planning global illisibles :", error);
        return new Map();
      });
      return { projectRows, planRows, targetLookup, referenceLookup };
    },
  });
  globalPlanning.setZoneFilter(state.selectedZone || "");
  return globalPlanning;
}

function applyGlobalSpace(nextActive) {
  const active = Boolean(nextActive);
  const button = document.getElementById("globalViewToggle");
  if (button) {
    button.setAttribute("aria-pressed", active ? "true" : "false");
    button.classList.toggle("is-active", active);
    button.title = active
      ? "Revenir au planning du service"
      : "Voir ensemble le planning Synthèse et le planning Structure, en lecture seule";
  }
  if (active === globalSpaceActive) return;
  globalSpaceActive = active;
  document.body.classList.toggle("is-global-space", active);
  const space = document.getElementById("globalSpace");
  if (space) space.hidden = !active;
  if (active) {
    // La vue Global ne modifie rien : « Editer » repasse à l'état verrouillé.
    if (planningEditingEnabled) setPlanningEditingEnabled(false, { rerender: true, notify: false });
    getGlobalPlanning()?.setActive(true);
  } else {
    globalPlanning?.setActive(false);
    // Le planning était masqué : vis-timeline doit recalculer ses dimensions.
    requestAnimationFrame(() => refreshPlanningTimelineLayout());
  }
}

function bindGlobalSpace() {
  if (EMBEDDED_PLANNING_SYNC_MODE) return;
  document.getElementById("globalViewToggle")?.addEventListener("click", () => {
    const next = !globalSpaceActive;
    setState({ globalView: next });
    applyGlobalSpace(next);
  });
  // Le choix de la dernière session est repris.
  applyGlobalSpace(state.globalView);
}

async function handleProjectChange(currentState) {
  console.log("Projet sélectionné :", currentState.selectedProject || "(aucun)");
  // La zone du bandeau vient d'être remise à zéro : le tableau de tâches la suit tout de
  // suite, sans garder celle de l'ancien projet.
  syncSyntheseTasksZoneFilter();
  await refreshPlanning({ sync: true, forceLoad: true, reason: "project-change" });
}

async function handleZoneChange(currentState) {
  console.log("Zone sélectionnée :", currentState.selectedZone || "(toutes)");
  syncSyntheseTasksZoneFilter();
  await refreshPlanning({ reason: "zone-change" });
}

async function bootstrap() {
  try {
    applyEmbeddedPlanningSyncMode();
    loadState();
    bindPlanningEditToggle();
    // Largeurs de colonnes mémorisées : posées avant le chargement, pour que l'en-tête ne saute pas.
    bindPlanningColumnWidths();

    initGrist();
    if (HEADER_ONLY_EMBEDDED_MODE) {
      renderPlanningTimeline({ groups: [], items: [], editingEnabled: false });
      bindTimelineToolbar();
      toolbarBound = true;
      await waitForPlanningViewportSettled();
      planningSyncApiReady = true;
      return;
    }

    // ARCHIVE vue Synthese v1 : bindSyntheseView();
    bindSyntheseSpace();
    bindStructureLinkDialog();
    bindGlobalSpace();
    bindSyntheseLayoutToggle();
    bindSyntheseParameterDialog();
    bindSharedProjectZones();
    bindAddZoneModal();
    bindManageZoneModal();
    bindDurationDefaultsDialog();
    bindPlanningExport();
    bindArmatureLinkDialog();
    setPlanningDurationEditHandler(handleDurationCellEdit);
    setPlanningManualStartHandler(handleManualStartEdit);
    setPlanningRetardJustificationHandler(handleRetardJustificationEdit);
    setPlanningClosureHandler(handlePlanningClosureAction);
    if (!EMBEDDED_PLANNING_SYNC_MODE) {
      setPlanningReferenceDetailsHandler(handleReferenceDetailsAction);
    }
    setPlanningMsProjectDropHandler(handleMsProjectRowDrop);
    setPlanningRowDropHandler(handlePlanningRowDrop);
    setPlanningInitializeHandler(handlePlanningRowInitialize);
    const {
      projectOptions,
      projectAvancementConfigs,
    } = await fetchProjectBootstrapData();
    cachedProjectAvancementConfigs = projectAvancementConfigs;
    // Le tableau Synthese a pu naître avant cette lecture (notification du contexte partagé), avec
    // l'affichage par zone faute de configurations : son mode (Projets2.Mode) suit maintenant.
    syncSyntheseLayout();
    realisationTargets.setConfigs(cachedProjectAvancementConfigs);
    planningProjectOptions = projectOptions.map((project) => project.name);

    initZoneSelector({
      onChange: handleZoneChange,
      onAddZone: () => {
        if (!requirePlanningEditing("ajouter une zone")) return;
        openAddZoneModal();
      },
      onManageZone: () => {
        if (!requirePlanningEditing("modifier les zones")) return;
        openManageZoneModal();
      },
    });

    initProjectSelector(projectOptions, {
      onChange: handleProjectChange,
      onMissingProject: () =>
        refreshProjectRegistryFromGrist({
          notify: true,
          clearInvalid: true,
        }),
      emitInitialChange: false,
    });
    bindPlanningLifecycleRefresh();
    bindPlanningServiceRefresh();
    bindPlanningDataRefresh();

    await refreshPlanning({
      sync: true,
      forceLoad: true,
      reason: "bootstrap",
    });
    planningSyncApiReady = true;
  } catch (error) {
    console.error("Erreur d'initialisation :", error);

    const project = document.getElementById("projectDropdown");
    if (project) {
      project.disabled = true;
      project.innerHTML = `<option value="">Erreur chargement projet</option>`;
    }
    const zone = document.getElementById("zoneDropdown");
    if (zone) {
      zone.disabled = true;
      zone.innerHTML = `<option value="">Toutes les zones</option>`;
    }

    setPlanningStatus(`Erreur initialisation : ${error.message}`);
  }
}

function exposePlanningSyncApi() {
  if (typeof window === "undefined") {
    return;
  }

  window.__planningProjetSyncApi = {
    get isReady() {
      return planningSyncApiReady;
    },
    listProjects() {
      return [...planningProjectOptions];
    },
    getSelectedProject() {
      return state.selectedProject || "";
    },
    async setSelectedProject(projectName = "") {
      const normalizedProject = toText(projectName);
      if (HEADER_ONLY_EMBEDDED_MODE) {
        setState({
          selectedProject: normalizedProject,
          selectedZone: "",
        });
      } else {
        let selectionResult = applyProjectSelection(normalizedProject, {
          notify: false,
          persist: true,
          clearInvalid: !normalizedProject,
        });
        if (selectionResult.missing) {
          await refreshProjectRegistryFromGrist({
            notify: false,
            clearInvalid: false,
          });
          selectionResult = applyProjectSelection(normalizedProject, {
            notify: false,
            persist: true,
            clearInvalid: false,
          });
        }
        if (normalizedProject && !selectionResult.project) {
          return false;
        }
      }

      const zoneSelect = document.getElementById("zoneDropdown");
      if (zoneSelect instanceof HTMLSelectElement) {
        zoneSelect.value = "";
      }

      await refreshPlanning({
        sync: !HEADER_ONLY_EMBEDDED_MODE,
        forceLoad: !HEADER_ONLY_EMBEDDED_MODE,
        reason: "sync-api-project-change",
      });
      await waitForPlanningViewportSettled();
      return Boolean(normalizedProject);
    },
    getViewport() {
      return getPlanningViewportState();
    },
    refreshLayout() {
      return refreshPlanningTimelineLayout();
    },
    getProjectDateBounds() {
      return currentPlanningDateBounds ? { ...currentPlanningDateBounds } : null;
    },
    getFirstRowFirstSegment() {
      return currentFirstRowFirstSegment ? { ...currentFirstRowFirstSegment } : null;
    },
    setViewportBounds(bounds = {}) {
      setPlanningViewportBounds(bounds);
    },
    setVisualAggregateMode(enabled = false) {
      return setPlanningVisualAggregateMode(enabled);
    },
    getPreferredEmbeddedHeight() {
      return getPlanningPreferredEmbeddedHeight();
    },
    setZoomMode(mode, anchorDate = "") {
      return setPlanningZoomMode(mode, anchorDate);
    },
    moveViewportByMode(direction = 1) {
      return movePlanningViewportByMode(direction);
    },
    focusDataAnchor() {
      return focusPlanningDataAnchor();
    },
    async applyViewport(viewport = {}) {
      return await Promise.resolve(applyPlanningViewportState(viewport));
    },
    subscribeViewportChange(listener) {
      return subscribePlanningViewportChanges((viewport, meta = {}) => {
        if (typeof listener === "function") {
          listener({
            app: "planning-projet",
            projectKey: state.selectedProject || "",
            viewport,
            meta,
          });
        }
      });
    },
    subscribeSelectionChange(listener) {
      return subscribePlanningSelectionChanges((selection, meta = {}) => {
        if (typeof listener === "function") {
          listener({
            app: "planning-projet",
            projectKey: state.selectedProject || "",
            selection,
            meta,
          });
        }
      });
    },
    getWarnings() {
      return [...currentPlanningWarnings];
    },
    subscribeWarningsChange(listener) {
      if (typeof listener !== "function") {
        return () => {};
      }

      planningWarningListeners.add(listener);
      return () => {
        planningWarningListeners.delete(listener);
      };
    },
  };
}

exposePlanningSyncApi();

document.addEventListener("DOMContentLoaded", bootstrap);
