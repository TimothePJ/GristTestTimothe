import {
  clamp,
  formatNumber,
  getMonthKeyFromDate,
  parseMonthKey,
  parseOptionalNumberInput,
  toFiniteNumber,
  toMonthKey,
} from "./utils/format.js";
import { APP_CONFIG } from "./config.js";
import { getSelectedProject, setState, state } from "./state.js";
import {
  addWorkerToProject,
  createTimeSegment,
  createProjectWithBudget,
  fetchProjectsForDropdown,
  fetchProjectDataTables,
  getActiveService,
  initGrist,
  isSameProjectData,
  removeProjectWorker,
  removeTimeSegment,
  saveBudgetChanges,
  updateTimeSegment,
  updateProjectAvancementConfig,
  updateWorkerDailyRate,
  resolveTimeOutTableId,
} from "./services/gristService.js";
import {
  buildExpenseData,
  getProjectDateBounds,
  getProjectAverageAnchorDate,
  getEarliestProjectMonth,
  getProjectFirstAnchorDate,
  getProjectBudgetTotal,
} from "./services/projectService.js";
import { assertDomRefs, getDomRefs } from "./ui/dom.js";
import {
  clearSpendingChartControls,
  destroyChart,
  getSpendingChartBarsFromTop,
  renderSpendingChartControls,
  renderSpendingChart,
  setSpendingChartBarsFromTop,
} from "./ui/chart.js";
import {
  clearChargePlanSelectionPreview,
  clearChargePlanTimeline,
  computeChargePlanSelectionFromSlotIndexes,
  getChargePlanSlotIndexAtClientX,
  getChargePlanTrackSlots,
  hasOpenChargePlanOverlay,
  hideChargePlanContextMenu,
  hideChargePlanDatePicker,
  renderChargePlanTimeline,
  setChargePlanFeedback,
  showChargePlanDatePicker,
  showChargePlanContextMenu,
} from "./ui/chargeTimeline.js";
import {
  clearRealWorkedDaysTable,
  renderRealWorkedDaysTable,
} from "./ui/realWorkedDaysTable.js";
import {
  getExpenseGraphDisplayMode,
  getTeamManagementSummaryDisplayMode,
  getTeamManagementSummaryGroupedByRole,
  setExpenseGraphDisplayMode,
  setTeamManagementSummaryDisplayMode,
  setTeamManagementSummaryGroupedByRole,
} from "./ui/expenseTimeline.js";
import { clearKpi, renderKpi } from "./ui/kpi.js";
import {
  clearAvancementDashboard,
  renderAvancementDashboard,
} from "./ui/avancementDashboard.js";
import {
  clearPlanningManagement,
  renderPlanningManagement,
} from "./ui/planningManagement.js";
import {
  renderProjectOptions,
  renderWorkerOptions,
} from "./ui/selectors.js";
import {
  clearProjectSummary,
  closeModal,
  openModal,
  renderBudgetPreview,
  renderEditBudgetLines,
  renderProjectSummary,
  toggleElement,
} from "./ui/summary.js";
import { clearTables, renderTables } from "./ui/tables.js";
import {
  getSegmentEffectiveDays,
  parseRawDateTime,
} from "./utils/timeSegments.js";
import {
  getMonthAvailableDays,
  getMonthBounds,
  getMonthBusinessDays,
  toGristMonthValue,
} from "./utils/monthSegments.js";
// Retard en jours ouvres : meme decompte que la colonne Retards de Planning Projet.
import { countPlanningLateWorkingDays } from "./utils/planningRetard.js";
// Noyau pur de la barre de charge mensuelle de la fenetre segment. Module
// VENDORISE : copie identique octet pour octet dans planning-synchro,
// verrouillee par shared/tests/vendored-charge-modules-parity.test.cjs.
import { computeMonthLoad, formatLoadProjectEntries } from "./utils/monthLoad.js";
import {
  CHARGE_PLAN_SAVE_STALL_MESSAGE,
  computeMonthSlotGeometry,
  createChargePlanEditSession,
  createChargePlanSaveLock,
  resolveChargePlanClickIntent,
  resolveClickedMonthKey,
  validateEffectifInput,
} from "./utils/chargePlanSegmentForm.js";
import {
  describeManagerGate,
  filterManagedProjectRows,
  resolveManagerGate,
} from "./utils/managerAccess.js";
import { createManagerGateController } from "./utils/managerGateController.js";
import {
  buildAvancementProjectFilter,
  normalizeIdentifier as normalizeAvancementIdentifier,
} from "./utils/avancementBilling.js";
import {
  buildProjectRowsSignature,
  buildSectionSignatures,
} from "./utils/sectionSignatures.js";
import { createDeferredFirstAnimationPlugin } from "./ui/chartAnimationStart.js";

// Une seule ecriture de segment a la fois : cf. createChargePlanSaveLock.
// `onStall` : l'ecriture n'a jamais rendu la main, on rend la fenetre fermable
// et on l'explique, mais Enregistrer reste desactive (le verrou, lui, tient).
const chargePlanSaveLock = createChargePlanSaveLock({
  onStall: () => {
    setEditChargePlanFeedback(CHARGE_PLAN_SAVE_STALL_MESSAGE);
    applyChargePlanSaveLockToUi();
  },
});
// Session de saisie courante de la fenetre segment : une ecriture partie avant
// la derniere ouverture/fermeture n'a plus le droit de la piloter.
const chargePlanEditSession = createChargePlanEditSession();

let dom = null;
let chargePlanPan = null;
let chargePlanVisibleDateTimer = null;
let chargePlanViewportRestoreFrame = null;
let suppressChargePlanScrollEvents = false;
let chargePlanScrollSyncFrame = null;
let pendingChargePlanScrollSync = null;
let chargePlanWheelZoomFrame = null;
let pendingChargePlanWheelRequest = null;
let renderedChargePlanRangeStartDate = "";
let chargePlanRangeStartDate = "";
let chargePlanSegmentEditModeEnabled = false;
let editingBudgetLineIndex = null;
// Photo du budget au moment ou la modale a ete ouverte. L'enregistrement supprime
// toutes les lignes puis recree celles de la modale : si le budget a bouge entre
// temps, ecrire ecraserait la modification d'autrui sans que personne ne le voie.
let editingBudgetBaseline = null;
let editingChargePlanSegment = null;
let planningManagementHover = null;
let planningManagementMonthKey = getMonthKeyFromDate(new Date());
let planningManagementMonthPickerOpen = false;
let planningManagementMonthPickerViewYear = new Date().getFullYear();
let chargePlanSyncApiReady = false;
// Lignes de la table Projets mises en cache au démarrage (chargement léger).
// Les 8 autres tables ne sont chargées qu'après sélection d'un projet.
let cachedProjectRows = null;
let expenseDataReady = false;
let expenseDataLoadingPromise = null;
let expenseDataLoadGeneration = 0;
let expenseDataRefreshBound = false;
let expenseDataRefreshUnsubscribers = [];
let expenseDataRefreshBindToken = 0;
// Dernier resultat de fetchProjectDataTables : un rafraichissement cible en
// reprend les tables que les surveillances n'ont pas annoncees modifiees.
let lastProjectDataTables = null;
// Surveillance de T_Avancement, filtree sur le projet affiche : reposee quand il
// change (cf. bindAvancementRefresh).
let avancementRefreshStop = null;
let avancementRefreshKey = null;
// Empreinte des donnees que chaque section a dessinees (cf. renderApp et
// utils/sectionSignatures.js).
const renderedSectionSignatures = new Map();
let chartAnimationStartInstalled = false;
let managerGateRefreshBound = false;
let expenseServiceRefreshBound = false;
let projectActivationRefreshPromise = null;
let suppressChargePlanSyncEvents = false;
let chargePlanSyncSuppressionToken = 0;
let suppressChargePlanProjectChangeEvents = false;
let chargePlanProjectChangeSuppressionToken = 0;
let chargePlanSyncAlignmentTimer = null;
let lastChargePlanSyncViewportSignature = "";
const chargePlanSyncListeners = new Set();
const chargePlanProjectChangeListeners = new Set();
let chargePlanViewportSettledWaiters = [];
let nextOptimisticTimeSegmentId = -1;
let deferredProjectViewsTimer = null;
let deferredProjectViewsFrame = null;
let deferredProjectViewsProjectId = null;
const budgetLineDragState = {
  sourceIndex: null,
  targetIndex: null,
  position: "after",
};
const chargePlanViewport = {
  scrollRatio: 0,
  leftDayOffset: null,
  pendingLeftDayOffset: null,
};
let pendingChargePlanFocusDate = "";
let pendingChargePlanFocusAlign = "center";
let chargePlanDatePickerView = null;
const PARIS_TIMEZONE = "Europe/Paris";
const DAY_IN_MS = 86400000;
const CHARGE_PLAN_DAY_SPAN_SNAP_EPSILON = 0.02;
const EMBEDDED_MODE =
  typeof window !== "undefined"
    ? String(new URLSearchParams(window.location.search).get("embedded") || "").trim()
    : "";
const EMBEDDED_PLANNING_SYNC_MODE =
  EMBEDDED_MODE === "planning-sync";
const EMBEDDED_SPENDING_CHART_MODE = EMBEDDED_MODE === "spending-chart-sync";
const EMBEDDED_OVERVIEW_MODE = EMBEDDED_MODE === "overview-sync";
const CHARGE_PLAN_SYNC_TRACE_LABEL = EMBEDDED_SPENDING_CHART_MODE
  ? "depenses-chart"
  : EMBEDDED_OVERVIEW_MODE
  ? "depenses-overview"
  : EMBEDDED_PLANNING_SYNC_MODE
  ? "gestion-depenses2"
  : "gestion-depenses2-standalone";

function readSharedProjectSelection() {
  try {
    return String(localStorage.getItem(APP_CONFIG.sharedProjectStorageKey) || "").trim();
  } catch (_error) {
    return "";
  }
}

function saveSharedProjectSelection(projectName = "", projectId = null) {
  const normalizedProject = String(projectName || "").trim();
  if (!normalizedProject) return Promise.resolve(null);
  return window.GristServiceContext.selectProject({
    projectId,
    projectName: normalizedProject,
  }).catch(() => null);
}

function normalizeSharedProjectKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function findProjectBySharedSelection(projects = [], projectSelection = "") {
  const selectionKey = normalizeSharedProjectKey(projectSelection);
  if (!selectionKey) return null;

  return (projects || []).find((project) =>
    [
      project?.name,
      project?.projectNumber,
      `${project?.projectNumber || ""} - ${project?.name || ""}`,
    ].some((candidate) => normalizeSharedProjectKey(candidate) === selectionKey)
  ) || null;
}

let chargePlanSyncTraceSequence = 0;
let lastPlanningAlertsPopupSignature = "";
let planningAlertsArrivalTimer = null;

function roundChargePlanTraceNumber(value, digits = 2) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return null;
  }

  const precision = 10 ** digits;
  return Math.round(numericValue * precision) / precision;
}

function summarizeChargePlanViewportForTrace(viewport = {}) {
  if (!viewport || typeof viewport !== "object") {
    return null;
  }

  return {
    mode: String(viewport.mode || "").trim(),
    anchorDate: String(viewport.anchorDate || "").trim(),
    firstVisibleDate: String(viewport.firstVisibleDate || viewport.rangeStartDate || "").trim(),
    rangeEndDate: String(viewport.rangeEndDate || "").trim(),
    visibleDays: roundChargePlanTraceNumber(viewport.visibleDays, 4),
    leftDayOffset: roundChargePlanTraceNumber(viewport.leftDayOffset, 6),
    exactVisibleDays: roundChargePlanTraceNumber(viewport.exactVisibleDays, 6),
    windowStartMs: roundChargePlanTraceNumber(viewport.windowStartMs, 0),
    windowEndMs: roundChargePlanTraceNumber(viewport.windowEndMs, 0),
  };
}

function traceChargePlanSync(event, details = {}) {
  chargePlanSyncTraceSequence += 1;
  console.info(`[sync-trace][${CHARGE_PLAN_SYNC_TRACE_LABEL}][${chargePlanSyncTraceSequence}] ${event}`, details);
}

function toDateInputValue(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTodayDateValueInTimeZone(timeZone = PARIS_TIMEZONE) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value || "";
  const month = parts.find((part) => part.type === "month")?.value || "";
  const day = parts.find((part) => part.type === "day")?.value || "";

  if (!year || !month || !day) {
    return toDateInputValue(new Date());
  }

  return `${year}-${month}-${day}`;
}

function formatPlanningAlertDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleDateString("fr-FR");
}

function getPlanningAlertEndDate(task = {}) {
  return task?.endAt instanceof Date && !Number.isNaN(task.endAt.getTime())
    ? task.endAt
    : null;
}

function buildPlanningDelayAlerts(project = null) {
  const tasks = Array.isArray(project?.planningTasks) ? project.planningTasks : [];

  return tasks
    .map((task) => {
      const realisationPct = toFiniteNumber(task?.realisationPct, 0);
      if (realisationPct >= 100) {
        return null;
      }

      const endDate = getPlanningAlertEndDate(task);
      const computedDelayDays = endDate ? countPlanningLateWorkingDays(endDate, new Date()) : 0;
      const retardsDays = Math.max(
        0,
        Math.round(toFiniteNumber(task?.retardsDays, 0))
      );
      const delayDays = Math.max(retardsDays, computedDelayDays);
      if (delayDays <= 0) {
        return null;
      }

      const label = [task?.taskCode, task?.name]
        .map((value) => String(value || "").trim())
        .filter(Boolean)
        .join(" - ") || "Plan";
      const formattedEndDate = formatPlanningAlertDate(endDate);

      return {
        label,
        days: delayDays,
        endDate,
        message: formattedEndDate
          ? `${label} : ${delayDays} jour(s) de retard. Fin prevue le ${formattedEndDate}.`
          : `${label} : ${delayDays} jour(s) de retard.`,
      };
    })
    .filter(Boolean)
    .sort((left, right) => {
      const delayDelta = (right?.days || 0) - (left?.days || 0);
      if (delayDelta !== 0) {
        return delayDelta;
      }

      const leftEndTime = left?.endDate instanceof Date ? left.endDate.getTime() : Number.MAX_SAFE_INTEGER;
      const rightEndTime = right?.endDate instanceof Date ? right.endDate.getTime() : Number.MAX_SAFE_INTEGER;
      return leftEndTime - rightEndTime;
    });
}

function closePlanningAlertsPopup() {
  if (!dom?.planningAlertsModal) {
    return;
  }

  closeModal(dom.planningAlertsModal);
  dom.planningAlertsModal.setAttribute("aria-hidden", "true");
}

function shouldShowLocalPlanningAlerts() {
  return !(
    EMBEDDED_PLANNING_SYNC_MODE ||
    EMBEDDED_SPENDING_CHART_MODE ||
    EMBEDDED_OVERVIEW_MODE
  );
}

function showPlanningAlertsPopup({ force = false } = {}) {
  if (!shouldShowLocalPlanningAlerts()) {
    return false;
  }

  const selectedProject = getSelectedProject();
  if (!selectedProject) {
    lastPlanningAlertsPopupSignature = "";
    closePlanningAlertsPopup();
    return false;
  }

  const alerts = buildPlanningDelayAlerts(selectedProject);
  if (!alerts.length) {
    lastPlanningAlertsPopupSignature = "";
    closePlanningAlertsPopup();
    return false;
  }

  const signature = JSON.stringify({
    projectId: selectedProject.id,
    alerts: alerts.map((alert) => ({
      label: alert.label,
      days: alert.days,
      endDate: alert.endDate instanceof Date ? alert.endDate.toISOString() : "",
    })),
  });

  if (!force && signature === lastPlanningAlertsPopupSignature) {
    return false;
  }

  lastPlanningAlertsPopupSignature = signature;

  if (dom.planningAlertsSummary) {
    const projectLabel = String(selectedProject.name || selectedProject.projectNumber || "").trim();
    dom.planningAlertsSummary.textContent =
      `${alerts.length} plan(s) non realise(s) en retard${projectLabel ? ` - ${projectLabel}` : ""}.`;
  }

  if (dom.planningAlertsList) {
    dom.planningAlertsList.replaceChildren();
    alerts.forEach((alert) => {
      const itemEl = document.createElement("article");
      itemEl.className = "planning-alerts-item";

      const contentEl = document.createElement("div");

      const titleEl = document.createElement("p");
      titleEl.className = "planning-alerts-item-title";
      titleEl.textContent = alert.label;
      contentEl.appendChild(titleEl);

      const messageEl = document.createElement("p");
      messageEl.className = "planning-alerts-item-message";
      messageEl.textContent = alert.message;
      contentEl.appendChild(messageEl);

      const badgeEl = document.createElement("span");
      badgeEl.className = "planning-alerts-item-badge";
      badgeEl.textContent = `${alert.days} j`;

      itemEl.append(contentEl, badgeEl);
      dom.planningAlertsList.appendChild(itemEl);
    });
  }

  dom.planningAlertsModal.setAttribute("aria-hidden", "false");
  openModal(dom.planningAlertsModal);
  dom.planningAlertsCloseBtn?.focus();
  return true;
}

function schedulePlanningAlertsPopupOnArrival() {
  if (!shouldShowLocalPlanningAlerts()) {
    return;
  }

  if (planningAlertsArrivalTimer != null) {
    window.clearTimeout(planningAlertsArrivalTimer);
  }

  planningAlertsArrivalTimer = window.setTimeout(() => {
    planningAlertsArrivalTimer = null;
    showPlanningAlertsPopup({ force: true });
  }, 0);
}

// L'alerte des retards s'ouvre a deux moments seulement : a l'arrivee sur le
// widget (ici) et au changement de projet (handleProjectSelectionChange).
// Revenir sur le widget depuis une autre fenetre ou un autre ecran (focus) ne la
// rouvre plus. Un widget charge dans un onglet en arriere-plan attend d'etre
// montre, une seule fois, pour que l'alerte d'arrivee soit vue.
function schedulePlanningAlertsPopupOnFirstVisibility() {
  if (typeof document === "undefined" || document.visibilityState !== "hidden") {
    schedulePlanningAlertsPopupOnArrival();
    return;
  }

  const handleFirstVisibility = () => {
    if (document.visibilityState === "hidden") {
      return;
    }
    document.removeEventListener("visibilitychange", handleFirstVisibility);
    schedulePlanningAlertsPopupOnArrival();
  };
  document.addEventListener("visibilitychange", handleFirstVisibility);
}

function applyEmbeddedPlanningSyncMode() {
  if (typeof document === "undefined") {
    return;
  }

  if (EMBEDDED_OVERVIEW_MODE) {
    document.body.classList.add("overview-sync-embedded");

    const selectorsToHide = [
      ".header",
      ".avancement-dashboard-section",
      ".plan-management-section",
      "#charge-plan-board",
      "#expense-board",
      "#real-charge-board",
      "#real-expense-board",
      "#spending-chart-shell",
    ];

    selectorsToHide.forEach((selector) => {
      document.querySelectorAll(selector).forEach((element) => {
        if (element instanceof HTMLElement) {
          element.hidden = true;
          element.style.display = "none";
        }
      });
    });

    [
      "charge-plan-board",
      "expense-board",
      "real-charge-board",
      "real-expense-board",
      "spending-chart-shell",
    ].forEach((id) => {
      const boardEl = document.getElementById(id);
      const headerEl = boardEl?.previousElementSibling;
      if (headerEl instanceof HTMLElement && headerEl.classList.contains("table-header")) {
        headerEl.hidden = true;
        headerEl.style.display = "none";
      }
    });

    return;
  }

  if (EMBEDDED_SPENDING_CHART_MODE) {
    document.body.classList.add("spending-chart-sync-embedded");

    const selectorsToHide = [
      ".header",
      ".avancement-dashboard-section",
      ".project-header",
      ".kpi-report",
      ".plan-management-section",
      ".team-management-section",
      "#charge-plan-board",
      "#expense-board",
      "#real-charge-board",
      "#real-expense-board",
    ];

    selectorsToHide.forEach((selector) => {
      document.querySelectorAll(selector).forEach((element) => {
        if (element instanceof HTMLElement) {
          element.hidden = true;
          element.style.display = "none";
        }
      });
    });

    document.querySelectorAll(".table-header").forEach((element) => {
      if (element instanceof HTMLElement) {
        element.hidden = true;
        element.style.display = "none";
      }
    });

    if (dom?.spendingChartShell instanceof HTMLElement) {
      dom.spendingChartShell.hidden = false;
      dom.spendingChartShell.style.display = "";
    }

    const chartHeaderEl = dom?.spendingChartShell?.previousElementSibling;
    if (chartHeaderEl instanceof HTMLElement && chartHeaderEl.classList.contains("table-header")) {
      chartHeaderEl.hidden = false;
      chartHeaderEl.style.display = "";
    }

    return;
  }

  if (!EMBEDDED_PLANNING_SYNC_MODE) {
    return;
  }

  document.body.classList.add("planning-sync-embedded");

  const selectorsToHide = [
    ".header",
    ".avancement-dashboard-section",
    ".project-header",
    ".kpi-report",
    ".plan-management-section",
    ".team-management-section",
    "#expense-board",
    "#real-charge-board",
    "#real-expense-board",
    "#spending-chart-shell",
  ];

  selectorsToHide.forEach((selector) => {
    document.querySelectorAll(selector).forEach((element) => {
      if (element instanceof HTMLElement) {
        element.hidden = true;
        element.style.display = "none";
      }
    });
  });

  ["expense-board", "real-charge-board", "real-expense-board", "spending-chart-shell"].forEach(
    (id) => {
      const boardEl = document.getElementById(id);
      const headerEl = boardEl?.previousElementSibling;
      if (headerEl instanceof HTMLElement && headerEl.classList.contains("table-header")) {
        headerEl.hidden = true;
        headerEl.style.display = "none";
      }
    }
  );
}

function beginChargePlanSyncSuppression() {
  suppressChargePlanSyncEvents = true;
  chargePlanSyncSuppressionToken += 1;
  return chargePlanSyncSuppressionToken;
}

function beginChargePlanProjectChangeSuppression() {
  suppressChargePlanProjectChangeEvents = true;
  chargePlanProjectChangeSuppressionToken += 1;
  return chargePlanProjectChangeSuppressionToken;
}

function hasPendingChargePlanInternalWork() {
  return (
    chargePlanViewportRestoreFrame != null ||
    chargePlanVisibleDateTimer != null ||
    chargePlanScrollSyncFrame != null ||
    chargePlanWheelZoomFrame != null ||
    chargePlanSyncAlignmentTimer != null
  );
}

function resolveChargePlanViewportSettled(viewport = getChargePlanSyncViewport()) {
  const waiters = chargePlanViewportSettledWaiters;
  chargePlanViewportSettledWaiters = [];
  waiters.forEach((resolve) => {
    resolve(viewport);
  });
}

function waitForChargePlanViewportSettled() {
  if (!suppressChargePlanSyncEvents && !hasPendingChargePlanInternalWork()) {
    return Promise.resolve(getChargePlanSyncViewport());
  }

  return new Promise((resolve) => {
    chargePlanViewportSettledWaiters.push(resolve);
  });
}

function finishChargePlanSyncSuppression(token, attempt = 0) {
  if (token !== chargePlanSyncSuppressionToken) {
    return;
  }

  const hasPendingInternalWork = hasPendingChargePlanInternalWork();

  if (hasPendingInternalWork && attempt < 16) {
    setTimeout(() => {
      finishChargePlanSyncSuppression(token, attempt + 1);
    }, 24);
    return;
  }

  requestAnimationFrame(() => {
    if (token !== chargePlanSyncSuppressionToken) {
      return;
    }
    suppressChargePlanSyncEvents = false;
    requestAnimationFrame(() => {
      if (token !== chargePlanSyncSuppressionToken) {
        return;
      }
      resolveChargePlanViewportSettled(getChargePlanSyncViewport());
    });
  });
}

function finishChargePlanProjectChangeSuppression(token) {
  if (token !== chargePlanProjectChangeSuppressionToken) {
    return;
  }

  requestAnimationFrame(() => {
    if (token !== chargePlanProjectChangeSuppressionToken) {
      return;
    }

    suppressChargePlanProjectChangeEvents = false;
  });
}

function emitChargePlanSyncProjectChange(reason = "") {
  if (suppressChargePlanProjectChangeEvents) {
    traceChargePlanSync("project-change-suppressed", {
      reason,
      projectKey: getChargePlanSyncProjectKey(),
    });
    return;
  }

  const projectKey = getChargePlanSyncProjectKey();
  if (!projectKey) {
    return;
  }

  traceChargePlanSync("project-change", {
    reason,
    projectKey,
  });

  const payload = {
    app: "gestion-depenses2",
    projectKey,
    meta: { reason },
  };

  chargePlanProjectChangeListeners.forEach((listener) => {
    listener(payload);
  });
}

function clearChargePlanSyncAlignmentTimer() {
  if (chargePlanSyncAlignmentTimer == null) {
    return;
  }

  clearTimeout(chargePlanSyncAlignmentTimer);
  chargePlanSyncAlignmentTimer = null;
}

function ensureChargePlanSyncAlignedDate(targetDateValue, attempt = 0) {
  const normalizedTargetDate = normalizeChargePlanDateValue(targetDateValue);
  if (!normalizedTargetDate) {
    clearChargePlanSyncAlignmentTimer();
    return;
  }

  clearChargePlanSyncAlignmentTimer();
  chargePlanSyncAlignmentTimer = setTimeout(() => {
    chargePlanSyncAlignmentTimer = null;

    const currentFirstVisibleDate =
      normalizeChargePlanDateValue(
        getChargePlanViewportEdgeDate(getChargePlanScrollElement(dom?.chargePlanBoard || null), "left")
      ) || "";

    if (currentFirstVisibleDate === normalizedTargetDate) {
      traceChargePlanSync("align-date-skip-already-aligned", {
        attempt,
        targetDateValue: normalizedTargetDate,
        currentFirstVisibleDate,
      });
      return;
    }

    traceChargePlanSync("align-date-retry", {
      attempt,
      targetDateValue: normalizedTargetDate,
      currentFirstVisibleDate,
    });
    setPendingChargePlanFocus(normalizedTargetDate, "left");
    restoreChargePlanViewport(dom?.chargePlanBoard || null);

    if (attempt < 12) {
      ensureChargePlanSyncAlignedDate(normalizedTargetDate, attempt + 1);
    }
  }, attempt === 0 ? 0 : 36);
}

function ensureChargePlanSyncAlignedViewport(targetViewport = {}, attempt = 0) {
  const normalizedTargetDate = normalizeChargePlanDateValue(
    targetViewport.referenceDateValue ||
      targetViewport.firstVisibleDate ||
      targetViewport.rangeStartDate
  );
  const targetLeftDayOffset = parseChargePlanExactNumber(targetViewport.leftDayOffset);
  const targetWindowStartMs = parseChargePlanExactNumber(targetViewport.windowStartMs);
  const targetWindowEndMs = parseChargePlanExactNumber(targetViewport.windowEndMs);

  if (
    !normalizedTargetDate &&
    !Number.isFinite(targetLeftDayOffset) &&
    !Number.isFinite(targetWindowStartMs)
  ) {
    clearChargePlanSyncAlignmentTimer();
    return;
  }

  clearChargePlanSyncAlignmentTimer();
  chargePlanSyncAlignmentTimer = setTimeout(() => {
    chargePlanSyncAlignmentTimer = null;

    const currentViewport = getChargePlanSyncViewport();
    const currentWindowStartMs = parseChargePlanExactNumber(currentViewport?.windowStartMs);
    const currentWindowEndMs = parseChargePlanExactNumber(currentViewport?.windowEndMs);
    const currentLeftDayOffset = parseChargePlanExactNumber(currentViewport?.leftDayOffset);
    const startAligned = Number.isFinite(targetWindowStartMs)
      ? Number.isFinite(currentWindowStartMs) &&
        Math.abs(currentWindowStartMs - targetWindowStartMs) <= DAY_IN_MS / 400
      : Number.isFinite(targetLeftDayOffset)
      ? Number.isFinite(currentLeftDayOffset) &&
        Math.abs(currentLeftDayOffset - targetLeftDayOffset) <= 0.01
      : true;
    const endAligned = Number.isFinite(targetWindowEndMs)
      ? Number.isFinite(currentWindowEndMs) &&
        Math.abs(currentWindowEndMs - targetWindowEndMs) <= DAY_IN_MS / 400
      : true;

    if (startAligned && endAligned) {
      traceChargePlanSync("align-viewport-skip-already-aligned", {
        attempt,
        targetViewport: summarizeChargePlanViewportForTrace(targetViewport),
        currentViewport: summarizeChargePlanViewportForTrace(currentViewport),
      });
      return;
    }

    traceChargePlanSync("align-viewport-retry", {
      attempt,
      targetViewport: summarizeChargePlanViewportForTrace(targetViewport),
      currentViewport: summarizeChargePlanViewportForTrace(currentViewport),
      startAligned,
      endAligned,
    });
    if (Number.isFinite(targetLeftDayOffset)) {
      setPendingChargePlanLeftDayOffset(targetLeftDayOffset);
    } else if (normalizedTargetDate) {
      setPendingChargePlanFocus(normalizedTargetDate, "left");
    }

    restoreChargePlanViewport(dom?.chargePlanBoard || null);

    if (attempt < 12) {
      ensureChargePlanSyncAlignedViewport(targetViewport, attempt + 1);
    }
  }, attempt === 0 ? 0 : 36);
}

function normalizeChargePlanDateValue(rawValue) {
  const normalizedValue = String(rawValue || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(normalizedValue) ? normalizedValue : "";
}

function getChargePlanMonthStartDateValue(rawValue) {
  const normalizedDateValue = normalizeChargePlanDateValue(rawValue);
  if (!normalizedDateValue) {
    return "";
  }

  const date = new Date(`${normalizedDateValue}T12:00:00`);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return toDateInputValue(new Date(date.getFullYear(), date.getMonth(), 1, 12));
}

function shiftChargePlanRangeStartDate(rawValue, monthDelta = 0) {
  const monthStartDateValue = getChargePlanMonthStartDateValue(rawValue);
  if (!monthStartDateValue) {
    return "";
  }

  const date = new Date(`${monthStartDateValue}T12:00:00`);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  date.setMonth(date.getMonth() + monthDelta);
  return toDateInputValue(new Date(date.getFullYear(), date.getMonth(), 1, 12));
}

function getChargePlanWindowStartDate(rawValue, visibleDays = state.chargePlanVisibleDays) {
  const monthStartDateValue = getChargePlanMonthStartDateValue(rawValue);
  if (!monthStartDateValue) {
    return "";
  }

  const monthOffset = -Math.floor(
    getChargePlanRenderedMonthSpan(rawValue, visibleDays) / 2
  );
  return shiftChargePlanRangeStartDate(monthStartDateValue, monthOffset);
}

function getChargePlanRenderedMonthSpan(
  dateValue = state.chargePlanAnchorDate,
  visibleDays = state.chargePlanVisibleDays
) {
  const { monthVisibleDays, minVisibleDays, maxVisibleDays } =
    getChargePlanVisibleDaysBounds(dateValue);
  const normalizedVisibleDays = clamp(
    Number(visibleDays) || APP_CONFIG.chargeTimeline.defaultVisibleDays,
    minVisibleDays,
    maxVisibleDays
  );
  const visibleMonthsEstimate = Math.max(
    1,
    Math.ceil(normalizedVisibleDays / Math.max(monthVisibleDays, 1))
  );

  return clamp(
    visibleMonthsEstimate + APP_CONFIG.chargeTimeline.minRenderedMonthSpan,
    APP_CONFIG.chargeTimeline.minRenderedMonthSpan,
    Math.min(
      APP_CONFIG.chargeTimeline.visibleMonthSpan,
      APP_CONFIG.chargeTimeline.maxRenderedMonthSpan
    )
  );
}

function setChargePlanRangeStartDate(rawValue, visibleDays = state.chargePlanVisibleDays) {
  chargePlanRangeStartDate = getChargePlanWindowStartDate(rawValue, visibleDays);
}

function getChargePlanRangeStartDate() {
  const normalizedRangeStartDate = getChargePlanMonthStartDateValue(chargePlanRangeStartDate);
  if (normalizedRangeStartDate) {
    return normalizedRangeStartDate;
  }

  const fallbackRangeStartDate = getChargePlanWindowStartDate(state.chargePlanAnchorDate);
  chargePlanRangeStartDate = fallbackRangeStartDate;
  return fallbackRangeStartDate;
}

function getChargePlanVirtualScrollEdgeThreshold(totalDays, visibleDaySpan) {
  const numericTotalDays = Number(totalDays);
  const numericVisibleDaySpan = Number(visibleDaySpan);
  if (!Number.isFinite(numericTotalDays) || numericTotalDays <= 0) {
    return 0;
  }

  const configuredMinEdgeDays = Number(APP_CONFIG.chargeTimeline.virtualScrollMinEdgeDays);
  const configuredVisibleDaysFactor = Number(APP_CONFIG.chargeTimeline.virtualScrollVisibleDaysFactor);
  const configuredMaxEdgeRatio = Number(APP_CONFIG.chargeTimeline.virtualScrollMaxEdgeRatio);
  const minEdgeDays =
    Number.isFinite(configuredMinEdgeDays) && configuredMinEdgeDays > 0
      ? configuredMinEdgeDays
      : 90;
  const visibleDaysFactor =
    Number.isFinite(configuredVisibleDaysFactor) && configuredVisibleDaysFactor > 0
      ? configuredVisibleDaysFactor
      : 1.5;
  const maxEdgeRatio =
    Number.isFinite(configuredMaxEdgeRatio) && configuredMaxEdgeRatio > 0
      ? configuredMaxEdgeRatio
      : 0.25;
  const desiredEdgeDays = Math.max(
    minEdgeDays,
    (Number.isFinite(numericVisibleDaySpan) && numericVisibleDaySpan > 0
      ? numericVisibleDaySpan
      : getCurrentChargePlanVisibleDays()) * visibleDaysFactor
  );
  const maxEdgeDays = Math.max(1, numericTotalDays * Math.min(maxEdgeRatio, 0.45));

  return Math.min(desiredEdgeDays, maxEdgeDays);
}

function getChargePlanFixedColumnsWidthEstimate(boardEl = dom?.chargePlanBoard || null) {
  if (!(boardEl instanceof HTMLElement)) {
    return 150 + 100;
  }

  const styles = window.getComputedStyle(boardEl);
  const nameWidth = parseFloat(styles.getPropertyValue("--charge-plan-name-col-width"));
  const totalWidth = parseFloat(styles.getPropertyValue("--charge-plan-total-col-width"));

  return (
    (Number.isFinite(nameWidth) ? nameWidth : 150) +
    (Number.isFinite(totalWidth) ? totalWidth : 100)
  );
}

function getEmbeddedPlanningReferenceVisibleWidth(boardEl = dom?.chargePlanBoard || null) {
  if (!(boardEl instanceof HTMLElement) || typeof window === "undefined") {
    return 0;
  }

  const rootStyles = window.getComputedStyle(document.documentElement);
  const bodyStyles =
    document.body instanceof HTMLElement ? window.getComputedStyle(document.body) : null;
  const boardStyles = window.getComputedStyle(boardEl);
  const rawValue =
    boardStyles.getPropertyValue("--sync-planning-reference-visible-width") ||
    bodyStyles?.getPropertyValue("--sync-planning-reference-visible-width") ||
    rootStyles.getPropertyValue("--sync-planning-reference-visible-width") ||
    "0";
  const width = parseFloat(rawValue);

  return Number.isFinite(width) && width > 0 ? width : 0;
}

function getChargePlanTimelineViewportGeometry(scrollEl = getChargePlanScrollElement()) {
  const boardEl =
    scrollEl instanceof Element
      ? getTimelineBoardFromElement(scrollEl)
      : dom?.chargePlanBoard || null;
  const fixedColumnsWidth = getChargePlanFixedColumnsWidthEstimate(boardEl);
  const isEmbeddedPlanningSync =
    typeof document !== "undefined" &&
    document.body instanceof HTMLElement &&
    document.body.classList.contains("planning-sync-embedded");
  const embeddedReferenceVisibleWidth = getEmbeddedPlanningReferenceVisibleWidth(boardEl);
  const scrollClientLeft = Math.max(Number(scrollEl?.clientLeft || 0), 0);
  const actualViewportWidth = Math.max(
    Math.max(scrollEl?.clientWidth || 0, 0) - fixedColumnsWidth,
    0
  );
  const viewportWidth = Math.max(
    280,
    actualViewportWidth > 0
      ? actualViewportWidth
      : isEmbeddedPlanningSync && embeddedReferenceVisibleWidth > 0
      ? embeddedReferenceVisibleWidth
      : actualViewportWidth
  );

  return {
    clientLeft: fixedColumnsWidth + scrollClientLeft,
    viewportWidth,
  };
}

function snapChargePlanVisibleDaySpan(daySpan) {
  const numericDaySpan = Number(daySpan);
  if (!Number.isFinite(numericDaySpan) || numericDaySpan <= 0) {
    return Number.NaN;
  }

  const roundedDaySpan = Math.round(numericDaySpan);
  if (Math.abs(numericDaySpan - roundedDaySpan) <= CHARGE_PLAN_DAY_SPAN_SNAP_EPSILON) {
    return roundedDaySpan;
  }

  return numericDaySpan;
}

function estimateChargePlanDisplayedDate(rangeStartDate, visibleDays) {
  const normalizedRangeStartDate = normalizeChargePlanDateValue(rangeStartDate);
  const rangeStartDateObject = parseChargePlanDateValue(normalizedRangeStartDate);
  const rangeStartDayNumber = getChargePlanUtcDayNumber(rangeStartDateObject);
  if (!normalizedRangeStartDate || rangeStartDayNumber == null) {
    return "";
  }

  if (pendingChargePlanFocusDate) {
    if (pendingChargePlanFocusAlign === "left") {
      return pendingChargePlanFocusDate;
    }

    const focusDate = parseChargePlanDateValue(pendingChargePlanFocusDate);
    const focusDayNumber = getChargePlanUtcDayNumber(focusDate);
    if (focusDayNumber != null) {
      let leftDayOffset = focusDayNumber - rangeStartDayNumber;
      if (pendingChargePlanFocusAlign === "center") {
        leftDayOffset -= visibleDays / 2;
      } else if (pendingChargePlanFocusAlign === "right") {
        leftDayOffset -= visibleDays - 1;
      }

      return getChargePlanDateValueFromUtcDayNumber(
        rangeStartDayNumber + Math.max(0, Math.floor(leftDayOffset))
      );
    }
  }

  if (Number.isFinite(chargePlanViewport.pendingLeftDayOffset)) {
    return getChargePlanDateValueFromUtcDayNumber(
      rangeStartDayNumber +
        Math.max(0, Math.floor(Number(chargePlanViewport.pendingLeftDayOffset)))
    );
  }

  return normalizeChargePlanDateValue(state.chargePlanAnchorDate);
}

function cloneBudgetLines(lines) {
  return JSON.parse(JSON.stringify(lines || []));
}

function moveBudgetLine(lines, fromIndex, toIndex) {
  const nextLines = Array.isArray(lines) ? [...lines] : [];
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= nextLines.length ||
    toIndex > nextLines.length
  ) {
    return nextLines;
  }

  const [movedLine] = nextLines.splice(fromIndex, 1);
  if (!movedLine) {
    return nextLines;
  }

  nextLines.splice(toIndex, 0, movedLine);
  return nextLines;
}

function clearBudgetLineDropIndicators() {
  if (!(dom?.editBudgetLinesContainer instanceof HTMLElement)) {
    return;
  }

  dom.editBudgetLinesContainer
    .querySelectorAll(".budget-edit-row")
    .forEach((rowEl) => {
      rowEl.classList.remove(
        "is-dragging",
        "is-drop-target-before",
        "is-drop-target-after"
      );
    });
}

function resetBudgetLineDragState() {
  budgetLineDragState.sourceIndex = null;
  budgetLineDragState.targetIndex = null;
  budgetLineDragState.position = "after";
  clearBudgetLineDropIndicators();
}

function syncBudgetLineEditorUi() {
  if (!(dom?.addEditBudgetLineBtn instanceof HTMLButtonElement)) {
    return;
  }

  dom.addEditBudgetLineBtn.textContent = Number.isInteger(editingBudgetLineIndex)
    ? "Enregistrer la modification"
    : "Ajouter";
}

function resetBudgetLineEditor() {
  editingBudgetLineIndex = null;
  if (dom?.editBudgetChapterInput instanceof HTMLInputElement) {
    dom.editBudgetChapterInput.value = "";
  }
  if (dom?.editBudgetAmountInput instanceof HTMLInputElement) {
    dom.editBudgetAmountInput.value = "";
  }
  syncBudgetLineEditorUi();
}

function startBudgetLineEditor(index) {
  const line = state.editingBudgetLines[index];
  if (!line) {
    resetBudgetLineEditor();
    renderEditingBudgetLines();
    return;
  }

  editingBudgetLineIndex = index;
  dom.editBudgetChapterInput.value = line.chapter || "";
  dom.editBudgetAmountInput.value = String(line.amount ?? "");
  syncBudgetLineEditorUi();
  renderEditingBudgetLines();
  dom.editBudgetChapterInput.focus();
  dom.editBudgetChapterInput.select();
}

function renderEditingBudgetLines() {
  renderEditBudgetLines(
    dom.editBudgetLinesContainer,
    state.editingBudgetLines,
    editingBudgetLineIndex
  );
  resetBudgetLineDragState();
}

function getBudgetEditRowFromEventTarget(target) {
  return target instanceof Element
    ? target.closest(".budget-edit-row")
    : null;
}

function updateBudgetLineDropIndicators() {
  clearBudgetLineDropIndicators();

  if (!(dom?.editBudgetLinesContainer instanceof HTMLElement)) {
    return;
  }

  const { sourceIndex, targetIndex, position } = budgetLineDragState;
  if (Number.isInteger(sourceIndex)) {
    const sourceRow = dom.editBudgetLinesContainer.querySelector(
      `.budget-edit-row[data-index="${sourceIndex}"]`
    );
    sourceRow?.classList.add("is-dragging");
  }

  if (!Number.isInteger(targetIndex)) {
    return;
  }

  const targetRow = dom.editBudgetLinesContainer.querySelector(
    `.budget-edit-row[data-index="${targetIndex}"]`
  );

  if (!targetRow) {
    return;
  }

  targetRow.classList.add(
    position === "before" ? "is-drop-target-before" : "is-drop-target-after"
  );
}

function commitBudgetLineDrop() {
  const { sourceIndex, targetIndex, position } = budgetLineDragState;
  if (!Number.isInteger(sourceIndex) || !Number.isInteger(targetIndex)) {
    resetBudgetLineDragState();
    return;
  }

  let destinationIndex = targetIndex + (position === "after" ? 1 : 0);
  if (destinationIndex > sourceIndex) {
    destinationIndex -= 1;
  }

  if (destinationIndex === sourceIndex) {
    resetBudgetLineDragState();
    return;
  }

  setState({
    editingBudgetLines: moveBudgetLine(
      state.editingBudgetLines,
      sourceIndex,
      destinationIndex
    ),
  });
  resetBudgetLineEditor();
  renderEditingBudgetLines();
}

function getTimelineBoards() {
  return [dom?.chargePlanBoard].filter((boardEl) => {
    if (!(boardEl instanceof HTMLElement)) {
      return false;
    }

    if (boardEl.hidden) {
      return false;
    }

    const computedStyle = window.getComputedStyle(boardEl);
    return computedStyle.display !== "none" && computedStyle.visibility !== "hidden";
  });
}

function getTimelineBoardFromElement(element) {
  if (!(element instanceof Element)) {
    return null;
  }

  return element.closest("#charge-plan-board, #real-charge-board");
}

function getTimelineKind(boardEl) {
  return boardEl?.dataset?.timelineBoardKind === "real" ? "real" : "previsionnel";
}

function getTimelineSegmentField(boardEl) {
  return getTimelineKind(boardEl) === "real" ? "realSegments" : "segments";
}

function getTimelineSegmentType(boardEl) {
  return getTimelineKind(boardEl) === "real" ? "reel" : "previsionnel";
}

function isChargePlanSegmentEditLockApplicable(boardEl) {
  return (
    boardEl instanceof HTMLElement &&
    boardEl === dom?.chargePlanBoard &&
    getTimelineKind(boardEl) === "previsionnel"
  );
}

function isChargePlanSegmentEditModeLocked(boardEl) {
  return (
    isChargePlanSegmentEditLockApplicable(boardEl) &&
    !chargePlanSegmentEditModeEnabled
  );
}

function showChargePlanEditLockedFeedback(boardEl) {
  if (boardEl instanceof HTMLElement) {
    setChargePlanFeedback(boardEl, "Cliquez sur Editer pour modifier le planning.");
  }
}

function setEditChargePlanFeedback(message = "") {
  if (!(dom?.editSegmentFeedback instanceof HTMLElement)) {
    return;
  }

  const text = String(message || "").trim();
  dom.editSegmentFeedback.textContent = text;
  dom.editSegmentFeedback.hidden = !text;
}

function formatChargePlanMonthLabel(monthKey) {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) {
    return "";
  }

  const monthLabel = APP_CONFIG.months[parsed.monthNumber - 1] || "";
  const capitalizedLabel = monthLabel
    ? `${monthLabel.charAt(0).toUpperCase()}${monthLabel.slice(1)}`
    : "";
  return `${capitalizedLabel} ${parsed.year}`.trim();
}

function formatEditSegmentDayValue(value) {
  const formatted = formatNumber(value);
  return `${formatted.endsWith(",00") ? formatted.slice(0, -3) : formatted} j`;
}

function normalizeOptionalEffectifDays(value) {
  if (value == null || value === "") {
    return null;
  }

  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return null;
  }

  return Math.max(0, numericValue);
}

function setEditChargePlanMetricValue(element, value = null) {
  if (!(element instanceof HTMLElement)) {
    return;
  }

  element.textContent = value == null ? "--" : formatEditSegmentDayValue(value);
}

function setEditChargePlanContextLabels(monthKey = "", workerName = "") {
  if (dom?.editSegmentMonthLabel instanceof HTMLElement) {
    dom.editSegmentMonthLabel.textContent = formatChargePlanMonthLabel(monthKey);
  }
  if (dom?.editSegmentWorkerLabel instanceof HTMLElement) {
    dom.editSegmentWorkerLabel.textContent = String(workerName || "").trim();
  }
}

// Toutes les lignes TimeSegment, tous projets et tous services confondus. La
// barre de charge raisonne sur la PERSONNE : lui passer les seuls segments du
// projet affiche lui ferait montrer une disponibilite qui n'existe pas.
function getAllTimeSegmentRows() {
  return Array.isArray(state.allTimeSegmentRows) ? state.allTimeSegmentRows : [];
}

// Legende de la barre de charge mensuelle, dans les termes de la specification.
// Meme texte que planning-synchro (formatMonthLoadMessage) : la meme charge doit
// se lire a l'identique dans les deux widgets.
function formatChargePlanMonthLoadMessage(load) {
  if (load?.state === "overload") {
    return `SURCHARGE : ${formatEditSegmentDayValue(load.overloadDays)} de trop`;
  }
  if (load?.state === "balanced") {
    return "charge complete";
  }
  return `il reste ${formatEditSegmentDayValue(load?.remainingDays)} avant 100 %`;
}

// Barre de charge du mois : charge TOTALE de la personne sur le mois de la
// fenetre, tous projets et tous services confondus, saisie en cours comprise.
// Numero de projet -> nom lisible, depuis le catalogue deja charge par ce
// widget. Rend "" quand le numero est inconnu : cas NORMAL, pas une anomalie —
// le catalogue ne porte que les projets visibles par cet utilisateur, alors que
// la charge d'une personne se compte tous projets confondus. L'appelant retombe
// alors sur le numero nu, cf. formatLoadProjectEntries.
function resolveChargePlanProjectName(projectNumber) {
  const requested = String(projectNumber || "").trim();
  if (!requested) return "";
  const found = (state.projects || []).find(
    (project) => String(project?.projectNumber || "").trim() === requested
  );
  return found ? String(found.name || "").trim() : "";
}

// Liste « Deja engage ce mois-ci » : le detail par projet du chiffre porte par
// la barre. Construite par API DOM et non par innerHTML — les noms de projet
// viennent de Grist, donc d'une saisie utilisateur ; textContent ferme la
// question de l'echappement au lieu de la deplacer dans un helper.
function renderChargePlanLoadProjects(byProject) {
  if (!dom || !(dom.editSegmentLoadProjects instanceof HTMLElement)) {
    return;
  }

  const entries = formatLoadProjectEntries(byProject, resolveChargePlanProjectName);
  // Mois libre : on masque la section au lieu de laisser un titre sans liste.
  dom.editSegmentLoadProjects.hidden = entries.length === 0;

  if (!(dom.editSegmentLoadProjectsList instanceof HTMLElement)) {
    return;
  }
  dom.editSegmentLoadProjectsList.replaceChildren(
    ...entries.map((entry) => {
      const item = document.createElement("li");
      item.className = "segment-edit-load-project";

      const name = document.createElement("span");
      name.className = "segment-edit-load-project-name";
      name.textContent = entry.label;

      const days = document.createElement("strong");
      days.className = "segment-edit-load-project-days";
      days.textContent = formatEditSegmentDayValue(entry.days);

      item.append(name, days);
      return item;
    })
  );
}

// Le calcul est entierement porte par utils/monthLoad.js : on ne fait ici que
// le nourrir et le rendre.
function renderEditChargePlanMonthLoadBar() {
  const loadEl = dom?.editSegmentLoad;
  if (!(loadEl instanceof HTMLElement)) {
    return null;
  }

  const monthKey = editingChargePlanSegment?.monthKey || "";

  // Fenetre fermee ou mois illisible : rien a montrer. On efface au lieu de
  // laisser les chiffres de la session precedente a l'ecran.
  if (!getMonthBounds(monthKey)) {
    loadEl.hidden = true;
    loadEl.classList.remove("is-partial");
    loadEl.classList.remove("is-balanced");
    loadEl.classList.remove("is-overload");
    if (dom.editSegmentLoadFill instanceof HTMLElement) {
      dom.editSegmentLoadFill.style.width = "0%";
      // Barre vide : le plancher `min-width` du CSS ferait sinon apparaitre une
      // pastille de 14 px alors qu'il n'y a rien a montrer.
      dom.editSegmentLoadFill.hidden = true;
    }
    if (dom.editSegmentLoadDays instanceof HTMLElement) {
      dom.editSegmentLoadDays.textContent = "--";
    }
    if (dom.editSegmentLoadMessage instanceof HTMLElement) {
      dom.editSegmentLoadMessage.textContent = "";
    }
    if (dom.editSegmentLoadTrack instanceof HTMLElement) {
      dom.editSegmentLoadTrack.setAttribute("aria-valuenow", "0");
    }
    renderChargePlanLoadProjects([]);
    return null;
  }

  const load = computeMonthLoad({
    monthKey,
    personName: editingChargePlanSegment?.worker?.name,
    allSegmentRows: getAllTimeSegmentRows(),
    columns: APP_CONFIG.grist.columns.timeSegment,
    absenceSet:
      editingChargePlanSegment?.absenceSet instanceof Set
        ? editingChargePlanSegment.absenceSet
        : null,
    // EDITION : sans cet id, l'effectif deja stocke du segment ouvert
    // s'ajouterait a ce que l'utilisateur tape et le mois serait compte deux
    // fois. CREATION : aucune ligne n'existe encore, il n'y a rien a ecarter.
    excludeSegmentId: editingChargePlanSegment?.segment?.id ?? null,
    draftEffectif:
      dom.editSegmentEffectifInput instanceof HTMLInputElement
        ? dom.editSegmentEffectifInput.value
        : null,
  });

  // `ratio` est deja borne par le module ; ce clamp-ci garantit qu'une barre en
  // surcharge SATURE a 100 % au lieu de deborder de son conteneur.
  const fillPercent = Math.min(1, Math.max(0, load.ratio)) * 100;

  loadEl.hidden = false;
  loadEl.classList.toggle("is-partial", load.state === "partial");
  loadEl.classList.toggle("is-balanced", load.state === "balanced");
  loadEl.classList.toggle("is-overload", load.state === "overload");

  if (dom.editSegmentLoadFill instanceof HTMLElement) {
    dom.editSegmentLoadFill.style.width = `${fillPercent}%`;
    // Voir la regle `.segment-edit-load-fill[hidden]` : le plancher de largeur
    // ne doit pas ressusciter le remplissage a 0 j.
    dom.editSegmentLoadFill.hidden = fillPercent <= 0;
  }
  if (dom.editSegmentLoadDays instanceof HTMLElement) {
    dom.editSegmentLoadDays.textContent = `${formatEditSegmentDayValue(
      load.totalDays
    )} / ${formatEditSegmentDayValue(load.availableDays)}`;
  }
  if (dom.editSegmentLoadMessage instanceof HTMLElement) {
    dom.editSegmentLoadMessage.textContent = formatChargePlanMonthLoadMessage(load);
  }
  if (dom.editSegmentLoadTrack instanceof HTMLElement) {
    dom.editSegmentLoadTrack.setAttribute(
      "aria-valuenow",
      String(Math.round(fillPercent))
    );
  }
  renderChargePlanLoadProjects(load.byProject);

  return load;
}

// Le mois de la fenetre ne se saisit plus : il vient du clic. Ne restent derives
// que les jours disponibles du mois, le signalement « au-dela du disponible » et
// la barre de charge mensuelle.
function syncEditChargePlanDerivedValues() {
  if (!dom) {
    return;
  }

  const monthKey = editingChargePlanSegment?.monthKey || "";

  if (!getMonthBounds(monthKey)) {
    if (dom.editSegmentEffectifInput instanceof HTMLInputElement) {
      dom.editSegmentEffectifInput.removeAttribute("max");
      dom.editSegmentEffectifInput.classList.remove("is-over-available");
    }
    setEditChargePlanMetricValue(dom.editSegmentCalculatedDays, null);
    renderEditChargePlanMonthLoadBar();
    return;
  }

  const absenceSet =
    editingChargePlanSegment?.absenceSet instanceof Set
      ? editingChargePlanSegment.absenceSet
      : new Set();
  const availableDays = getMonthAvailableDays(monthKey, absenceSet);

  if (dom.editSegmentEffectifInput instanceof HTMLInputElement) {
    dom.editSegmentEffectifInput.max = String(getMonthBusinessDays(monthKey));
    const effectifValue = Number(dom.editSegmentEffectifInput.value);
    const isOverAvailable =
      dom.editSegmentEffectifInput.value !== "" &&
      Number.isFinite(effectifValue) &&
      effectifValue > availableDays;
    dom.editSegmentEffectifInput.classList.toggle(
      "is-over-available",
      isOverAvailable
    );
  }

  setEditChargePlanMetricValue(dom.editSegmentCalculatedDays, availableDays);
  renderEditChargePlanMonthLoadBar();
}

function formatEditSegmentInputValue(value) {
  if (value == null || value === "") {
    return "";
  }

  const numericValue = Number(value);
  if (!Number.isFinite(numericValue) || numericValue < 0) {
    return "";
  }

  return numericValue
    .toFixed(2)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*?)0+$/, "$1");
}

// Une seule source de verite pour l'etat visuel des deux boutons : Enregistrer
// suit le VERROU (donc reste desactive apres expiration du delai de garde,
// l'ecriture etant toujours en vol), Annuler suit la GARDE DE FERMETURE (donc
// redevient cliquable a l'expiration, sinon la fenetre serait indefermable).
function applyChargePlanSaveLockToUi() {
  const isSaving = chargePlanSaveLock.isSaving();
  const blocksClose = chargePlanSaveLock.blocksClose();

  // Le verrou vient d'etre rendu : le message « l'enregistrement ne repond pas »
  // est devenu faux alors que le formulaire redevient utilisable. On ne retire
  // QUE ce message-la — jamais une erreur de validation, jamais la saisie d'une
  // autre session (ce serait le defaut B a l'envers).
  if (
    !chargePlanSaveLock.isStalled() &&
    dom?.editSegmentFeedback instanceof HTMLElement &&
    dom.editSegmentFeedback.textContent === CHARGE_PLAN_SAVE_STALL_MESSAGE
  ) {
    setEditChargePlanFeedback("");
  }

  if (dom?.saveEditSegmentBtn instanceof HTMLButtonElement) {
    dom.saveEditSegmentBtn.disabled = isSaving;
  }
  if (dom?.cancelEditSegmentBtn instanceof HTMLButtonElement) {
    dom.cancelEditSegmentBtn.disabled = blocksClose;
  }
  // Signalement visuel de l'etat, comme dans planning-synchro : sans lui,
  // l'ecriture bloquee ne se lirait que sur un bouton grise par defaut.
  if (dom?.editSegmentModal instanceof HTMLElement) {
    dom.editSegmentModal.classList.toggle("is-submitting", blocksClose);
    dom.editSegmentModal.classList.toggle("is-stalled", isSaving && !blocksClose);
  }
}

function resetEditChargePlanForm() {
  // Une ecriture est partie : fermer maintenant laisserait croire que rien n'a
  // ete enregistre. La sauvegarde referme la fenetre elle-meme quand elle rend.
  // Passe le delai de garde la fermeture redevient possible : sans ca, une
  // promesse qui ne se regle jamais rendrait la fenetre indefermable a vie.
  if (chargePlanSaveLock.blocksClose()) {
    return;
  }

  // Fermer clot la session de saisie : ce qui se reglera apres n'a plus rien a
  // fermer ni aucun message a afficher ici.
  chargePlanEditSession.renew();

  // La barre provisoire vit dans la piste memorisee par editingChargePlanSegment :
  // il faut l'effacer AVANT de perdre la reference, sinon elle reste a l'ecran.
  clearProvisionalChargePlanBar(editingChargePlanSegment?.trackEl);
  editingChargePlanSegment = null;

  if (dom?.editSegmentEffectifInput instanceof HTMLInputElement) {
    dom.editSegmentEffectifInput.value = "";
  }

  applyChargePlanSaveLockToUi();
  setEditChargePlanContextLabels("", "");
  syncEditChargePlanDerivedValues();
  setEditChargePlanFeedback("");
  closeModal(dom?.editSegmentModal);
}

function findChargePlanSegmentContext(segmentId, boardEl) {
  const normalizedSegmentId = Number(segmentId);
  const selectedProject = getSelectedProject();
  if (!Number.isInteger(normalizedSegmentId) || !selectedProject) {
    return null;
  }

  const segmentField = getTimelineSegmentField(boardEl);
  for (const worker of selectedProject.workers || []) {
    const segment = (worker?.[segmentField] || []).find(
      (currentSegment) => Number(currentSegment?.id) === normalizedSegmentId
    );
    if (segment) {
      return {
        projectId: Number(selectedProject.id),
        boardEl,
        worker,
        segment,
        segmentField,
      };
    }
  }

  return null;
}

async function deleteChargePlanSegment(segmentContext, boardEl = null) {
  if (!segmentContext?.segment) {
    return false;
  }

  if (isChargePlanSegmentEditModeLocked(boardEl)) {
    showChargePlanEditLockedFeedback(boardEl);
    return false;
  }

  const previousSegment = cloneChargePlanSegment(segmentContext.segment);
  removeChargePlanSegmentLocally({
    projectId: segmentContext.projectId,
    workerId: segmentContext.worker?.id,
    segmentType: previousSegment.segmentType,
    segmentId: previousSegment.id,
  });

  try {
    await removeTimeSegment(previousSegment.id);
    return true;
  } catch (error) {
    addChargePlanSegmentLocally({
      projectId: segmentContext.projectId,
      workerId: segmentContext.worker?.id,
      segment: previousSegment,
    });
    if (boardEl instanceof HTMLElement) {
      setChargePlanFeedback(boardEl, "La suppression du segment a echoue.");
    }
    console.error("Erreur suppression segment plan de charge :", error);
    return false;
  }
}

// Geometrie du mois dans une piste rendue, deduite des creneaux demi-journee
// reellement affiches (le calcul lui-meme est pur, cf. chargePlanSegmentForm).
function getChargePlanMonthGeometry(trackEl, monthKey) {
  if (!(trackEl instanceof HTMLElement)) {
    return null;
  }

  return computeMonthSlotGeometry(getChargePlanTrackSlots(trackEl), monthKey);
}

// Barre provisoire : l'apercu de selection existant, cale sur le mois entier et
// hachure (classe is-provisional). Rien n'est ecrit en base tant que la fenetre
// n'est pas validee — c'est purement visuel.
function showProvisionalChargePlanBar(trackEl, monthKey) {
  const geometry = getChargePlanMonthGeometry(trackEl, monthKey);
  if (!geometry) return;

  const previewEl = trackEl.querySelector(".charge-plan-selection-preview");
  const labelEl = previewEl?.querySelector(".charge-plan-selection-label");
  if (!(previewEl instanceof HTMLElement)) return;

  previewEl.hidden = false;
  previewEl.classList.add("is-provisional");
  previewEl.style.left = `${geometry.leftPx}px`;
  previewEl.style.width = `${geometry.widthPx}px`;
  if (labelEl instanceof HTMLElement) labelEl.textContent = "";
}

function clearProvisionalChargePlanBar(trackEl) {
  const previewEl = trackEl?.querySelector(".charge-plan-selection-preview");
  if (previewEl instanceof HTMLElement) previewEl.classList.remove("is-provisional");
  clearChargePlanSelectionPreview(trackEl);
}

function openEditChargePlanModal(segmentId, boardEl) {
  // Une ecriture est en cours : ne pas ecraser son contexte sous ses pieds.
  // Apres expiration du delai de garde on laisse rouvrir : mieux vaut rafficher
  // le message d'ecriture bloquee que laisser le clic sans aucune reponse.
  if (chargePlanSaveLock.blocksClose()) {
    return;
  }

  if (isChargePlanSegmentEditModeLocked(boardEl)) {
    showChargePlanEditLockedFeedback(boardEl);
    return;
  }

  const segmentContext = findChargePlanSegmentContext(segmentId, boardEl);
  if (!segmentContext) {
    return;
  }

  const monthKey = String(segmentContext.segment?.monthKey || "");
  if (!getMonthBounds(monthKey)) {
    return;
  }

  // Nouvelle session : une ecriture encore en vol ne parle plus de ce mois.
  chargePlanEditSession.renew();
  editingChargePlanSegment = segmentContext;
  const workerAbsenceSet = segmentContext.worker?.absenceSet;
  editingChargePlanSegment.absenceSet =
    workerAbsenceSet instanceof Set ? workerAbsenceSet : new Set();
  editingChargePlanSegment.monthKey = monthKey;
  dom.editSegmentEffectifInput.value = formatEditSegmentInputValue(
    segmentContext.segment?.effectifDays
  );
  setEditChargePlanContextLabels(monthKey, segmentContext.worker?.name);
  syncEditChargePlanDerivedValues();
  setEditChargePlanFeedback(
    chargePlanSaveLock.isStalled() ? CHARGE_PLAN_SAVE_STALL_MESSAGE : ""
  );
  applyChargePlanSaveLockToUi();
  openModal(dom.editSegmentModal);
}

// Creation : on affiche une barre provisoire et on n'ecrit RIEN tant que
// l'utilisateur n'a pas valide la fenetre (cf. spec §6). Annuler ne laisse
// aucune ligne derriere lui.
function openCreateChargePlanModal({ workerId, monthKey, boardEl, trackEl }) {
  // Meme garde qu'a l'edition : tant que l'ecriture precedente n'a pas rendu la
  // main (et n'a pas depasse son delai de garde), on ne rouvre pas la fenetre.
  if (chargePlanSaveLock.blocksClose()) return;

  const worker = getSelectedProjectWorker(workerId);
  if (!worker) return;

  // Nouvelle session : une ecriture encore en vol ne parle plus de ce mois.
  chargePlanEditSession.renew();
  editingChargePlanSegment = {
    projectId: Number(getSelectedProject()?.id),
    boardEl,
    trackEl,
    worker,
    segment: null,
    monthKey,
    segmentField: getTimelineSegmentField(boardEl),
    absenceSet: worker.absenceSet instanceof Set ? worker.absenceSet : new Set(),
  };

  showProvisionalChargePlanBar(trackEl, monthKey);
  dom.editSegmentEffectifInput.value = "";
  setEditChargePlanContextLabels(monthKey, worker.name);
  syncEditChargePlanDerivedValues();
  setEditChargePlanFeedback(
    chargePlanSaveLock.isStalled() ? CHARGE_PLAN_SAVE_STALL_MESSAGE : ""
  );
  applyChargePlanSaveLockToUi();
  openModal(dom.editSegmentModal);
}

async function saveEditedChargePlanSegment() {
  if (!editingChargePlanSegment) {
    return;
  }

  // Deuxieme clic pendant que le premier ecrit encore : sortir ici est ce qui
  // empeche un second AddRecord sur le meme (projet, personne, mois). Reste vrai
  // apres expiration du delai de garde : l'ecriture est toujours en vol.
  if (chargePlanSaveLock.isSaving()) {
    if (chargePlanSaveLock.isStalled()) {
      setEditChargePlanFeedback(CHARGE_PLAN_SAVE_STALL_MESSAGE);
    }
    return;
  }

  if (isChargePlanSegmentEditModeLocked(editingChargePlanSegment.boardEl)) {
    setEditChargePlanFeedback("Cliquez sur Editer pour modifier le planning.");
    return;
  }

  const monthKey = String(editingChargePlanSegment.monthKey || "");
  if (!getMonthBounds(monthKey)) {
    setEditChargePlanFeedback("Mois introuvable pour ce segment.");
    return;
  }

  // Effectif obligatoire : c'est la seule donnee saisie, elle ne peut pas etre
  // vide ni nulle. Le mois, lui, vient du clic.
  const rawEffectifInput = parseOptionalNumberInput(dom.editSegmentEffectifInput.value);
  const validation = validateEffectifInput(rawEffectifInput);
  if (!validation.ok) {
    setEditChargePlanFeedback(validation.message);
    return;
  }

  // CONTRAT PARTAGE PAR LES DEUX PLANNINGS : la valeur saisie est stockee BRUTE.
  // Le depassement des jours ouvres est « rouge non bloquant » (spec §2), pas une
  // saisie a corriger : un ecretage silencieux ici stockait 22 la ou
  // planning-synchro stockait 99, si bien que la meme saisie donnait deux lignes
  // Grist differentes et deux lectures RH differentes dans Gestion-User. Le
  // plafond ne vit qu'a la LECTURE (getSegmentEffectiveDays), jamais en base.
  const effectif = validation.effectif;
  const isCreation = !editingChargePlanSegment.segment;
  const boardEl = editingChargePlanSegment.boardEl;

  // Verrou pris AVANT le premier await, relache dans le finally. `acquire()`
  // arme au passage le delai de garde : si la promesse Grist ne se regle jamais,
  // ce finally n'arrivera pas et c'est lui qui rendra la fenetre fermable.
  if (!chargePlanSaveLock.acquire()) {
    return;
  }
  // Jeton de la session pour laquelle cette ecriture part : apres expiration du
  // delai de garde, la fenetre a pu etre fermee puis rouverte sur un autre mois
  // avant que la promesse ne se regle.
  const submitToken = chargePlanEditSession.current();
  applyChargePlanSaveLockToUi();

  let succeeded = false;
  try {
    succeeded = isCreation
      ? await createChargePlanSegment({
          workerId: editingChargePlanSegment.worker?.id,
          monthKey,
          effectif,
          segmentType: getTimelineSegmentType(boardEl),
          boardEl,
        })
      : await updateChargePlanSegmentSelection(
          editingChargePlanSegment,
          { monthKey, effectif },
          boardEl
        );
  } finally {
    chargePlanSaveLock.release(); // desarme aussi le delai de garde
    applyChargePlanSaveLockToUi();
  }

  // Resolution tardive d'une session abandonnee : le verrou vient d'etre rendu
  // (ci-dessus), mais on ne ferme rien de force et on n'ecrase aucun message de
  // la saisie en cours.
  if (!chargePlanEditSession.owns(submitToken)) {
    return;
  }

  if (!succeeded) {
    setEditChargePlanFeedback(
      isCreation
        ? "La creation du segment a echoue."
        : "La mise a jour du segment a echoue."
    );
    return;
  }

  resetEditChargePlanForm();
}

function isChargePlanWheelZoomZone(target) {
  if (!(target instanceof Element)) {
    return false;
  }

  return Boolean(
    target.closest(".charge-plan-header-day-strip") ||
      target.closest(".charge-plan-header-month-title") ||
      target.closest(".charge-plan-day-tick")
  );
}

function syncStateToProjectStart(project) {
  const firstAnchor = getProjectFirstAnchorDate(project);
  if (firstAnchor?.dateValue) {
    const anchorDate = firstAnchor.dateValue;
    setPendingChargePlanFocus(anchorDate, "left");
    setChargePlanRangeStartDate(anchorDate);
    setState({
      selectedYear: firstAnchor.year,
      selectedMonth: firstAnchor.monthIndex,
      chargePlanAnchorDate: anchorDate,
    });
    return;
  }

  const averageAnchor = getProjectAverageAnchorDate(project);
  if (averageAnchor?.dateValue) {
    const anchorDate = averageAnchor.dateValue;
    setPendingChargePlanFocus(anchorDate, "center");
    setChargePlanRangeStartDate(anchorDate);
    setState({
      selectedYear: averageAnchor.year,
      selectedMonth: averageAnchor.monthIndex,
      chargePlanAnchorDate: anchorDate,
    });
    return;
  }

  const earliestMonth = getEarliestProjectMonth(project);
  if (earliestMonth) {
    const anchorDate = `${earliestMonth.year}-${String(
      earliestMonth.monthIndex + 1
    ).padStart(2, "0")}-01`;
    setPendingChargePlanFocus(anchorDate, "left");
    setChargePlanRangeStartDate(anchorDate);
    setState({
      selectedYear: earliestMonth.year,
      selectedMonth: earliestMonth.monthIndex,
      chargePlanAnchorDate: anchorDate,
    });
    return;
  }

  const now = new Date();
  const anchorDate = getTodayDateValueInTimeZone();
  setPendingChargePlanFocus(anchorDate, "left");
  setChargePlanRangeStartDate(anchorDate);
  setState({
    selectedYear: now.getFullYear(),
    selectedMonth: now.getMonth(),
    chargePlanAnchorDate: anchorDate,
  });
}

async function saveProjectAvancementConfig(project, serializedConfig) {
  if (!project?.id) {
    throw new Error("Projet invalide pour la sauvegarde de l'avancement.");
  }

  await updateProjectAvancementConfig(project.id, serializedConfig);
  project.avancementConfigRaw = serializedConfig;
}

// Conteneurs a defilement propre du widget (cf. assets/css/styles.css).
// `.charge-plan-scroll` et `.expense-graph-scroll` sont volontairement absentes :
// elles disposent deja de leur propre restitution de position horizontale.
const SCROLLABLE_PANE_SELECTORS = [
  ".avancement-side-panel",
  ".expense-graph-legend",
  ".expense-plan-scroll",
  ".real-worked-table-shell",
];

function captureAppScroll() {
  const scroller = document.scrollingElement || document.documentElement;
  const documentTop = scroller ? scroller.scrollTop : 0;
  const panePositions = SCROLLABLE_PANE_SELECTORS.map((selector) => [
    selector,
    [...document.querySelectorAll(selector)].map((pane) => ({
      top: pane.scrollTop,
      left: pane.scrollLeft,
    })),
  ]);

  return () => {
    const restore = () => {
      if (scroller) scroller.scrollTop = documentTop;
      panePositions.forEach(([selector, positions]) => {
        // Le rendu recree une partie de ces panneaux : on les retrouve par selecteur.
        const panes = document.querySelectorAll(selector);
        positions.forEach((position, index) => {
          const pane = panes[index];
          if (!(pane instanceof HTMLElement)) return;
          pane.scrollTop = position.top;
          pane.scrollLeft = position.left;
        });
      });
    };
    // Une fois tout de suite, une fois apres la mise en page : les graphiques
    // et les images ne fixent leur hauteur qu'une frame plus tard.
    restore();
    requestAnimationFrame(restore);
  };
}

// A utiliser quand le projet affiche ne change pas : l'ecran est reconstruit sur
// place, l'utilisateur doit rester ou il en etait.
function renderAppPreservingScroll() {
  const restoreScroll = captureAppScroll();
  renderApp();
  restoreScroll();
}

// Dernier projet reellement peint a l'ecran. `state.selectedProjectId` est deja
// mis a jour avant le rechargement des donnees : il ne dit pas ce que
// l'utilisateur a sous les yeux, donc il ne permet pas de distinguer un
// changement de projet d'une simple relecture.
let lastRenderedProjectId = null;

// `onlyChangedSections` : rafraichissement d'un projet deja affiche (cf.
// performLoadData). Seules les sections dont les donnees ont change sont
// redessinees ; les autres, graphiques compris, restent telles quelles. Sans
// l'option, tout est redessine.
function renderApp({ onlyChangedSections = false } = {}) {
  // Un rendu differe programme par une mise a jour locale serait annule juste
  // en dessous : sa section est alors redessinee d'office.
  const deferredRenderWasPending =
    deferredProjectViewsFrame != null || deferredProjectViewsTimer != null;
  cancelDeferredProjectViewsRender();
  const gate = getManagerGate();
  renderManagerGate(gate);
  renderProjectOptions(dom.projectSelect, state.projects, gate.open ? state.selectedProjectId : null);
  const selectedProject = gate.open ? getSelectedProject() : null;
  lastRenderedProjectId = selectedProject?.id ?? null;
  if (
    editingChargePlanSegment &&
    (!selectedProject || Number(selectedProject.id) !== editingChargePlanSegment.projectId)
  ) {
    resetEditChargePlanForm();
  }
  renderWorkerOptions(
    dom.workerNameSelect,
    state.teamMembers,
    selectedProject,
    getActiveService()
  );
  dom.saveWorkerBtn.disabled = dom.workerNameSelect.disabled || !selectedProject;
  renderBudgetPreview(dom.budgetLinesContainer, state.newProjectBudgetLines);

  if (!selectedProject) {
    renderedSectionSignatures.clear();
    chargePlanSegmentEditModeEnabled = false;
    cancelDeferredProjectViewsRender();
    clearProjectSummary(dom);
    clearKpi(dom);
    clearAvancementDashboard(dom.avancementDashboardSection);
    clearChargePlanTimeline(dom);
    clearRealWorkedDaysTable(dom.realChargeBoard);
    clearPlanningManagement(dom.planManagementBoard);
    clearTables(dom);
    clearSpendingChartControls(dom.spendingChartControls);
    state.spendingChart = destroyChart(state.spendingChart);
    return;
  }

  const signatures = buildSectionSignatures(selectedProject, {
    allTimeSegmentRows: getAllTimeSegmentRows(),
    activeService: getActiveService(),
  });
  const shouldRender = (section) =>
    !onlyChangedSections || renderedSectionSignatures.get(section) !== signatures[section];
  const markRendered = (section) => {
    renderedSectionSignatures.set(section, signatures[section]);
  };

  if (shouldRender("summary")) {
    renderProjectSummary(dom, selectedProject, getProjectBudgetTotal(selectedProject));
    markRendered("summary");
  }
  if (shouldRender("avancement")) {
    renderAvancementDashboard(dom.avancementDashboardSection, selectedProject, {
      onSave: saveProjectAvancementConfig,
    });
    markRendered("avancement");
  }
  if (shouldRender("charge")) {
    renderChargePlanSection(selectedProject);
    markRendered("charge");
  }
  if (shouldRender("planning")) {
    renderPlanningManagementSection(selectedProject);
    markRendered("planning");
  }
  if (deferredRenderWasPending || shouldRender("deferred")) {
    renderDeferredProjectViews(selectedProject);
    markRendered("deferred");
  }
}

function renderDeferredProjectViews(selectedProject = getSelectedProject()) {
  if (!selectedProject) {
    clearTables(dom);
    clearSpendingChartControls(dom.spendingChartControls);
    clearKpi(dom);
    state.spendingChart = destroyChart(state.spendingChart);
    return;
  }

  const rateDraft = captureDailyRateDraft(dom.teamManagementRates, selectedProject);
  renderTables(dom, selectedProject, {
    selectedYear: state.selectedYear,
    selectedMonth: state.selectedMonth,
    monthSpan: state.monthSpan,
  });
  restoreDailyRateDraft(dom.teamManagementRates, rateDraft);
  renderSpendingChartControls(dom.spendingChartControls);
  renderKpi(dom, selectedProject);
  state.spendingChart = renderSpendingChart(
    dom.spendingChartCanvas,
    state.spendingChart,
    selectedProject,
    {
      selectedYear: state.selectedYear,
      selectedMonth: state.selectedMonth,
      monthSpan: state.monthSpan,
    }
  );
}

function cancelDeferredProjectViewsRender() {
  if (deferredProjectViewsFrame != null) {
    cancelAnimationFrame(deferredProjectViewsFrame);
    deferredProjectViewsFrame = null;
  }

  if (deferredProjectViewsTimer != null) {
    clearTimeout(deferredProjectViewsTimer);
    deferredProjectViewsTimer = null;
  }

  deferredProjectViewsProjectId = null;
}

function scheduleDeferredProjectViewsRender(projectId = getSelectedProject()?.id ?? null) {
  cancelDeferredProjectViewsRender();
  deferredProjectViewsProjectId = Number.isInteger(Number(projectId))
    ? Number(projectId)
    : null;

  deferredProjectViewsFrame = requestAnimationFrame(() => {
    deferredProjectViewsFrame = null;
    deferredProjectViewsTimer = setTimeout(() => {
      deferredProjectViewsTimer = null;
      const selectedProject = getSelectedProject();
      if (!selectedProject) {
        return;
      }

      if (
        Number.isInteger(deferredProjectViewsProjectId) &&
        Number(selectedProject.id) !== deferredProjectViewsProjectId
      ) {
        return;
      }

      renderDeferredProjectViews(selectedProject);
      deferredProjectViewsProjectId = null;
    }, 0);
  });
}

function renderPlanningManagementSection(selectedProject = getSelectedProject()) {
  if (!selectedProject) {
    planningManagementMonthPickerOpen = false;
    clearPlanningManagement(dom.planManagementBoard);
    return;
  }

  renderPlanningManagement(dom.planManagementBoard, selectedProject, planningManagementMonthKey, {
    monthPickerOpen: planningManagementMonthPickerOpen,
    monthPickerViewYear: planningManagementMonthPickerViewYear,
  });
}

function shiftPlanningManagementMonth(monthKey, deltaMonths = 0) {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) {
    return getMonthKeyFromDate(new Date());
  }

  const cursor = new Date(parsed.year, parsed.monthNumber - 1, 1, 12, 0, 0, 0);
  cursor.setMonth(cursor.getMonth() + deltaMonths);
  return toMonthKey(cursor.getFullYear(), cursor.getMonth() + 1);
}

function syncPlanningManagementMonthPickerViewYear(monthKey = planningManagementMonthKey) {
  const parsed = parseMonthKey(monthKey);
  planningManagementMonthPickerViewYear = parsed?.year || new Date().getFullYear();
}

function handlePlanningManagementControlClick(event) {
  const target = event.target;
  if (!(target instanceof HTMLButtonElement)) return;

  if (target.classList.contains("planning-management-month-trigger")) {
    if (!planningManagementMonthPickerOpen) {
      syncPlanningManagementMonthPickerViewYear();
    }

    planningManagementMonthPickerOpen = !planningManagementMonthPickerOpen;
    renderPlanningManagementSection();
    return;
  }

  if (target.classList.contains("planning-management-month-picker-nav-btn")) {
    const yearDelta = Number(target.dataset.monthPickerYearDelta);
    if (!Number.isInteger(yearDelta)) {
      return;
    }

    planningManagementMonthPickerOpen = true;
    planningManagementMonthPickerViewYear += yearDelta;
    renderPlanningManagementSection();
    return;
  }

  if (target.classList.contains("planning-management-month-picker-month-btn")) {
    const normalizedMonthKey = parseMonthKey(target.dataset.monthValue)
      ? String(target.dataset.monthValue).trim()
      : "";
    if (!normalizedMonthKey) {
      return;
    }

    planningManagementMonthKey = normalizedMonthKey;
    planningManagementMonthPickerOpen = false;
    syncPlanningManagementMonthPickerViewYear(normalizedMonthKey);
    renderPlanningManagementSection();
    return;
  }

  if (!target.classList.contains("planning-management-nav-btn")) return;

  const monthDelta = Number(target.dataset.monthDelta);
  if (!Number.isInteger(monthDelta)) {
    return;
  }

  planningManagementMonthKey = shiftPlanningManagementMonth(
    planningManagementMonthKey,
    monthDelta
  );
  planningManagementMonthPickerOpen = false;
  syncPlanningManagementMonthPickerViewYear(planningManagementMonthKey);
  renderPlanningManagementSection();
}

function handlePlanningManagementControlChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (!target.classList.contains("planning-management-month-input")) return;

  const normalizedMonthKey = parseMonthKey(target.value)
    ? String(target.value).trim()
    : "";
  if (!normalizedMonthKey || normalizedMonthKey === planningManagementMonthKey) {
    return;
  }

  planningManagementMonthKey = normalizedMonthKey;
  planningManagementMonthPickerOpen = false;
  syncPlanningManagementMonthPickerViewYear(planningManagementMonthKey);
  renderPlanningManagementSection();
}

function clearPlanningManagementHover() {
  if (!planningManagementHover) {
    return;
  }

  planningManagementHover = null;
  renderPlanningManagementSection();
}

function getPlanningBoardLabel(boardEl) {
  if (!(boardEl instanceof HTMLElement)) {
    return "";
  }

  return boardEl === dom?.realChargeBoard ? "Reel" : "Previsionnel";
}

function updatePlanningManagementHoverFromSegment(segmentEl, boardEl) {
  if (!(segmentEl instanceof HTMLElement)) {
    clearPlanningManagementHover();
    return;
  }

  const startAtMs = Number(segmentEl.dataset.startAtMs);
  const endAtMs = Number(segmentEl.dataset.endAtMs);
  const workerId = Number(segmentEl.dataset.workerId);
  if (!Number.isFinite(startAtMs) || !Number.isFinite(endAtMs)) {
    clearPlanningManagementHover();
    return;
  }

  const startAt = new Date(startAtMs);
  const endAt = new Date(endAtMs);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    clearPlanningManagementHover();
    return;
  }

  const worker = getSelectedProjectWorker(workerId);
  const nextHover = {
    segmentId: Number(segmentEl.dataset.segmentId),
    workerId,
    workerName: worker?.name || "",
    boardLabel: getPlanningBoardLabel(boardEl),
    startAt,
    endAt,
  };

  const currentHover = planningManagementHover;
  if (
    currentHover &&
    currentHover.segmentId === nextHover.segmentId &&
    currentHover.workerId === nextHover.workerId &&
    currentHover.startAt?.getTime?.() === nextHover.startAt.getTime() &&
    currentHover.endAt?.getTime?.() === nextHover.endAt.getTime() &&
    currentHover.boardLabel === nextHover.boardLabel
  ) {
    return;
  }

  planningManagementHover = nextHover;
  renderPlanningManagementSection();
}

function renderChargePlanSection(selectedProject = getSelectedProject()) {
  if (!selectedProject) {
    renderedChargePlanRangeStartDate = "";
    setChargePlanRangeStartDate("");
    clearChargePlanTimeline(dom);
    clearRealWorkedDaysTable(dom.realChargeBoard);
    return;
  }

  if (!renderedChargePlanRangeStartDate) {
    const initialVisibleDate = normalizeChargePlanDateValue(state.chargePlanAnchorDate);
    if (initialVisibleDate && !pendingChargePlanFocusDate) {
      setPendingChargePlanFocus(initialVisibleDate, "left");
    }
  }

  const rangeStartDate = getChargePlanRangeStartDate();
  renderedChargePlanRangeStartDate = rangeStartDate;
  const derivedZoomState = getChargePlanZoomStateFromVisibleDays(
    state.chargePlanVisibleDays
  );
  const displayedDateValue =
    estimateChargePlanDisplayedDate(
      rangeStartDate,
      derivedZoomState.chargePlanVisibleDays
    ) ||
    normalizeChargePlanDateValue(getChargePlanDatePickerValue()) ||
    normalizeChargePlanDateValue(getChargePlanViewportEdgeDate(getChargePlanScrollElement(), "left")) ||
    normalizeChargePlanDateValue(state.chargePlanAnchorDate);
  const renderedMonthSpan = getChargePlanRenderedMonthSpan(
    displayedDateValue,
    derivedZoomState.chargePlanVisibleDays
  );

  renderChargePlanTimeline(
    dom,
    selectedProject,
    {
      selectedYear: state.selectedYear,
      selectedMonth: state.selectedMonth,
      monthSpan: state.monthSpan,
      chargePlanZoomMode: derivedZoomState.chargePlanZoomMode,
      chargePlanZoomScale: derivedZoomState.chargePlanZoomScale,
      chargePlanVisibleDays: derivedZoomState.chargePlanVisibleDays,
      chargePlanAnchorDate: state.chargePlanAnchorDate,
      chargePlanDisplayedDate: displayedDateValue,
      chargePlanRangeStartDate: rangeStartDate,
      chargePlanRenderedMonthSpan: renderedMonthSpan,
    },
    {
      showEditToggle: true,
      editModeEnabled: chargePlanSegmentEditModeEnabled,
      // Surcharge d'une personne : elle se compte tous projets confondus, le
      // timeline ne peut pas la deduire des seuls workers du projet affiche.
      allTimeSegmentRows: getAllTimeSegmentRows(),
      timeSegmentColumns: APP_CONFIG.grist.columns.timeSegment,
    }
  );
  const realChargeBoardVisible =
    dom?.realChargeBoard instanceof HTMLElement &&
    !dom.realChargeBoard.hidden &&
    window.getComputedStyle(dom.realChargeBoard).display !== "none";

  if (realChargeBoardVisible) {
    renderRealWorkedDaysTable(dom.realChargeBoard, selectedProject);
  } else {
    clearRealWorkedDaysTable(dom.realChargeBoard);
  }

  restoreChargePlanViewport(dom?.chargePlanBoard || null);
}

function normalizePlanningSyncProjectKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function findProjectByPlanningSyncKey(projectKey) {
  const normalizedProjectKey = normalizePlanningSyncProjectKey(projectKey);
  if (!normalizedProjectKey) {
    return null;
  }

  return (
    state.projects.find((project) => {
      const nameKey = normalizePlanningSyncProjectKey(project?.name);
      const numberKey = normalizePlanningSyncProjectKey(project?.projectNumber);
      return normalizedProjectKey === nameKey || normalizedProjectKey === numberKey;
    }) || null
  );
}

function setSelectedProjectForPlanningSync(projectKey = "") {
  const nextProject = findProjectByPlanningSyncKey(projectKey);
  if (!nextProject) {
    traceChargePlanSync("set-project-miss", {
      projectKey: String(projectKey || "").trim(),
    });
    return Promise.resolve(false);
  }

  traceChargePlanSync("set-project", {
    projectKey: String(projectKey || "").trim(),
    projectId: nextProject.id,
    projectName: String(nextProject.name || "").trim(),
  });
  const projectChangeSuppressionToken = beginChargePlanProjectChangeSuppression();
  const suppressionToken = beginChargePlanSyncSuppression();
  const settledPromise = waitForChargePlanViewportSettled();
  try {
    clearChargePlanWheelZoomFrame();
    clearChargePlanScrollSyncFrame();
    clearChargePlanVisibleDateTimer();
    clearChargePlanSyncAlignmentTimer();
    planningManagementHover = null;
    setState({
      selectedProjectId: nextProject.id,
    });
    saveSharedProjectSelection(nextProject.name || nextProject.projectNumber || "", nextProject.id);
    syncStateToProjectStart(nextProject);
    renderApp();
  } finally {
    finishChargePlanSyncSuppression(suppressionToken);
    finishChargePlanProjectChangeSuppression(projectChangeSuppressionToken);
  }
  return settledPromise.then(() => true);
}

function applyChargePlanSyncViewport(viewport = {}) {
  const suppressionToken = beginChargePlanSyncSuppression();
  const settledPromise = waitForChargePlanViewportSettled();

  try {
    const exactViewport = getChargePlanSharedExactViewport(viewport);
    const nextVisibleDays = Number.isFinite(exactViewport?.visibleDays)
      ? Number(exactViewport.visibleDays)
      : Number(viewport.visibleDays);
    const nextMode = String(viewport.mode || "").trim();
    const nextDateValue =
      normalizeChargePlanDateValue(viewport.firstVisibleDate) ||
      normalizeChargePlanDateValue(viewport.anchorDate) ||
      normalizeChargePlanDateValue(viewport.rangeStartDate) ||
      getChargePlanDateValueFromTimestampMs(viewport.windowStartMs) ||
      normalizeChargePlanDateValue(exactViewport?.referenceDateValue);

    traceChargePlanSync("apply-viewport-request", {
      viewport: summarizeChargePlanViewportForTrace(viewport),
      exactViewport: summarizeChargePlanViewportForTrace(exactViewport),
      nextMode,
      nextVisibleDays: roundChargePlanTraceNumber(nextVisibleDays, 4),
      nextDateValue,
    });

    if (
      nextMode &&
      Object.prototype.hasOwnProperty.call(APP_CONFIG.chargeTimeline.zoomModes, nextMode)
    ) {
      setState({
        chargePlanZoomMode: nextMode,
      });
    }

    if (Number.isFinite(nextVisibleDays) && nextVisibleDays > 0) {
      const derivedZoomState = getChargePlanZoomStateFromVisibleDays(nextVisibleDays);
      setState(derivedZoomState);
    }

    if (nextDateValue) {
      const targetDate = new Date(`${nextDateValue}T12:00:00`);
      if (!Number.isNaN(targetDate.getTime())) {
        clearChargePlanWheelZoomFrame();
        clearChargePlanVisibleDateTimer();
        if (Number.isFinite(exactViewport?.leftDayOffset)) {
          setPendingChargePlanLeftDayOffset(exactViewport.leftDayOffset);
        } else {
          setPendingChargePlanFocus(nextDateValue, "left");
        }
        setChargePlanRangeStartDate(nextDateValue);
        setState({
          selectedYear: targetDate.getFullYear(),
          selectedMonth: targetDate.getMonth(),
          chargePlanAnchorDate: nextDateValue,
        });
      }
    }

    renderChargePlanSection();
    traceChargePlanSync("apply-viewport-rendered", {
      currentViewport: summarizeChargePlanViewportForTrace(getChargePlanSyncViewport()),
    });
    if (exactViewport) {
      traceChargePlanSync("apply-viewport-align-exact", {
        exactViewport: summarizeChargePlanViewportForTrace(exactViewport),
      });
      ensureChargePlanSyncAlignedViewport(exactViewport);
    } else if (nextDateValue) {
      traceChargePlanSync("apply-viewport-align-date", {
        nextDateValue,
      });
      ensureChargePlanSyncAlignedDate(nextDateValue);
    }
  } finally {
    finishChargePlanSyncSuppression(suppressionToken);
  }

  return settledPromise;
}

// Chargement léger au démarrage : uniquement la table Projets pour peupler le sélecteur.
// Les 8 autres tables sont chargées par loadData() après sélection d'un projet.
async function initProjectDropdown() {
  // La porte lit les droits calculés par le runtime : il doit avoir fini.
  await window.GristServiceContext?.whenReady?.();
  // Projets2 illisible : la porte est évaluée quand même, sinon la page resterait
  // vide et sourde à tout changement de contexte jusqu'au rechargement. L'erreur
  // est relancée ensuite pour que bootstrap la journalise.
  let projectRowsFailure = null;
  try {
    cachedProjectRows = await fetchProjectsForDropdown();
  } catch (error) {
    projectRowsFailure = { error };
  }
  const gate = evaluateManagerGate();
  managerGateController.markReady();
  if (!gate.open) {
    showClosedManagerGate(gate);
    if (projectRowsFailure) throw projectRowsFailure.error;
    return;
  }
  if (projectRowsFailure) throw projectRowsFailure.error;
  const emptyTables = {
    projectRows: filterManagedProjectRows(cachedProjectRows, gate),
    budgetRows: [], listePlanRows: [], planningProjectRows: [],
    projectTeamRows: [], timesheetRows: [], timeSegmentRows: [],
    timeRealRows: [], teamRows: [],
    // Facturation T_Avancement vide tant que les donnees ne sont pas lues : la
    // saisie manuelle Projets2 ne doit plus jamais apparaitre dans ce widget.
    avancementRows: [], serviceRows: [],
  };
  const { projects } = buildExpenseData(emptyTables);
  setState({ projects });
  window.__depenses2Projects = projects;

  // Restaurer la sélection partagée sans charger les données métier
  let selectedProject = null;
  try {
    const sharedId = Number(localStorage.getItem('grist.selected-project-id'));
    if (sharedId > 0) selectedProject = projects.find((p) => p.id === sharedId) || null;
  } catch (_e) {}
  if (!selectedProject) {
    selectedProject = findProjectBySharedSelection(projects, readSharedProjectSelection());
  }

  if (selectedProject) {
    setState({ selectedProjectId: selectedProject.id });
    saveSharedProjectSelection(
      selectedProject.name || selectedProject.projectNumber || "",
      selectedProject.id
    );
    syncStateToProjectStart(selectedProject);
    // Charger les données maintenant qu'un projet est connu
    await loadData({ preferredProjectNumber: selectedProject.projectNumber });
  } else {
    setState({ selectedProjectId: null });
    renderApp(); // affiche l'état vide avec le sélecteur peuplé
  }
}

function loadData(options = {}) {
  const loadGeneration = ++expenseDataLoadGeneration;
  const loadPromise = performLoadData(options, loadGeneration);
  expenseDataLoadingPromise = loadPromise;
  return loadPromise.finally(() => {
    if (expenseDataLoadingPromise === loadPromise) {
      expenseDataLoadingPromise = null;
    }
  });
}

// Apres une ecriture faite dans ce widget : seules les tables ecrites sont
// relues, et seules les sections qui en dependent sont redessinees. Relire les
// onze tables rejouait toutes les animations pour un budget ou une personne.
function reloadAfterLocalWrite(changedTables) {
  return loadData({
    preferredProjectNumber: getSelectedProject()?.projectNumber || "",
    changedTables,
  });
}

// `changedTables` : tables annoncees modifiees par les surveillances ou par une
// ecriture faite ici. Ce rafraichissement cible ne relit qu'elles et ne redessine
// que les sections touchees. Une vraie modification de Projets2 (noms et numeros
// de projet, qui servent de cles de filtre) relit et redessine tout ; une
// relecture qui ne differe que par les colonnes de signal *_Sync, reecrites a
// chaque ecriture de n'importe quel widget, reste ciblee.
async function performLoadData(
  { preferredProjectNumber = "", refreshProjects = false, changedTables = null } = {},
  loadGeneration = expenseDataLoadGeneration
) {
  expenseDataReady = false;
  let projectRowsChanged = false;
  // Rafraîchir la liste de projets uniquement si demandé explicitement (ex: création/suppression)
  if (refreshProjects || !cachedProjectRows) {
    let projectRows;
    try {
      projectRows = await fetchProjectsForDropdown();
    } catch (error) {
      if (loadGeneration !== expenseDataLoadGeneration) return false;
      throw error;
    }
    if (loadGeneration !== expenseDataLoadGeneration) return false;
    projectRowsChanged =
      !cachedProjectRows ||
      buildProjectRowsSignature(projectRows) !== buildProjectRowsSignature(cachedProjectRows);
    cachedProjectRows = projectRows;
  }
  // Porte relue à chaque chargement, avant toute table de données.
  const gate = evaluateManagerGate();
  if (!gate.open) {
    showClosedManagerGate(gate);
    return false;
  }
  const targeted = Array.isArray(changedTables) && !projectRowsChanged;
  // La facturation T_Avancement n'est lue que pour le projet affiche.
  const avancementProjectNumber =
    preferredProjectNumber ||
    (state.projects || []).find((project) => project.id === state.selectedProjectId)
      ?.projectNumber ||
    "";
  // Charger les tables de données (hors Projets)
  let dataTables;
  try {
    dataTables = await fetchProjectDataTables({
      avancementProjectNumber,
      previousTables: targeted ? lastProjectDataTables : null,
      changedTables: targeted ? changedTables : null,
    });
  } catch (error) {
    if (loadGeneration !== expenseDataLoadGeneration) return false;
    throw error;
  }
  if (loadGeneration !== expenseDataLoadGeneration) return false;
  // Rien de neuf dans les tables relues, meme projet affiche : rien a recalculer
  // ni a redessiner. C'est le cas de la surveillance qui se reveille apres un
  // changement de projet sur les donnees que ce changement vient de charger :
  // ce calcul inutile tombait en plein dans les animations des graphiques.
  if (
    targeted &&
    isSameProjectData(dataTables, lastProjectDataTables) &&
    lastRenderedProjectId != null &&
    state.selectedProjectId === lastRenderedProjectId &&
    (!preferredProjectNumber || getSelectedProject()?.projectNumber === preferredProjectNumber)
  ) {
    expenseDataReady = true;
    return true;
  }
  lastProjectDataTables = dataTables;
  const tables = { projectRows: filterManagedProjectRows(cachedProjectRows, gate), ...dataTables };
  const { projects, teamMembers, allTimeSegmentRows } = buildExpenseData(tables);
  planningManagementHover = null;

  setState({
    projects,
    teamMembers,
    // Necessaire a la barre de charge de la fenetre segment : elle additionne
    // les jours de la personne sur TOUS les projets, pas seulement l'affiche.
    allTimeSegmentRows,
  });
  window.__depenses2Projects = projects; // exposé pour le listener storage (fallback nom)

  let selectedProject =
    projects.find((project) => project.id === state.selectedProjectId) || null;

  if (preferredProjectNumber) {
    const preferredProject =
      projects.find((project) => project.projectNumber === preferredProjectNumber) || null;
    if (preferredProject) {
      // Le rafraîchissement déclenché par une donnée passe ici avec le projet déjà
      // affiché. syncStateToProjectStart réancre la timeline sur le début du projet :
      // appelée à chaque relecture, elle ramenait le Prévisionnel - Pointage à sa
      // date de départ alors que l'utilisateur consultait un autre mois. On réancre
      // seulement quand le projet affiché change réellement — la même règle que
      // celle déjà appliquée plus bas au défilement vertical.
      const isProjectChange = preferredProject.id !== lastRenderedProjectId;
      setState({ selectedProjectId: preferredProject.id });
      selectedProject = preferredProject;
      if (isProjectChange) syncStateToProjectStart(preferredProject);
    }
  } else {
    // Priorité : résolution par ID canonique
    let sharedProject = null;
    try {
      const sharedIdStr = localStorage.getItem('grist.selected-project-id');
      const sharedId = sharedIdStr ? Number(sharedIdStr) : null;
      if (sharedId) sharedProject = projects.find((p) => p.id === sharedId) || null;
    } catch (_e) {}
    // Fallback : résolution par nom
    if (!sharedProject) {
      sharedProject = findProjectBySharedSelection(projects, readSharedProjectSelection());
    }
    if (sharedProject && (!selectedProject || selectedProject.id !== sharedProject.id)) {
      setState({ selectedProjectId: sharedProject.id });
      selectedProject = sharedProject;
      syncStateToProjectStart(sharedProject);
    }
  }

  if (!selectedProject && projects.length > 0) {
    setState({ selectedProjectId: projects[0].id });
    selectedProject = projects[0];
    syncStateToProjectStart(selectedProject);
  } else if (!selectedProject) {
    setChargePlanRangeStartDate("");
    setState({ selectedProjectId: null });
  }

  // Une relecture des donnees sur le projet deja affiche ne doit pas renvoyer
  // l'utilisateur en haut de page ; un changement de projet, si : on repart du haut.
  const restoreScroll =
    selectedProject?.id != null && selectedProject.id === lastRenderedProjectId
      ? captureAppScroll()
      : null;
  // Conserver aussi l'ID canonique. Le relais le lit pour porter chaque
  // modification sur la bonne ligne Projets2, y compris apres un rafraichissement
  // automatique qui a reconstruit le selecteur.
  saveSharedProjectSelection(
    selectedProject?.name || selectedProject?.projectNumber || "",
    selectedProject?.id ?? null
  );
  // Meme projet qu'au dernier rendu : seules les sections dont les donnees ont
  // change sont redessinees. Un changement de projet redessine tout.
  const onlyChangedSections =
    targeted && selectedProject?.id != null && selectedProject.id === lastRenderedProjectId;
  renderApp({ onlyChangedSections });
  restoreScroll?.();
  expenseDataReady = true;
  bindAvancementRefresh(selectedProject?.projectNumber || "");
  // La facturation lue est celle d'avancementProjectNumber. Si le projet
  // finalement affiche est un autre (projet demande introuvable), on la relit
  // pour lui ; le second passage tombe juste et ne relance rien.
  if (
    avancementProjectNumber &&
    selectedProject &&
    normalizeAvancementIdentifier(selectedProject.projectNumber) !==
      normalizeAvancementIdentifier(avancementProjectNumber)
  ) {
    void loadData({ preferredProjectNumber: selectedProject.projectNumber }).catch((error) => {
      console.error("Erreur relecture de la facturation gestion-depenses2 :", error);
    });
  }
  return true;
}

function bindExpenseServiceRefresh() {
  if (expenseServiceRefreshBound) return;
  const serviceContext = window.GristServiceContext;
  if (typeof serviceContext?.onServiceChange !== "function") return;

  expenseServiceRefreshBound = true;
  serviceContext.onServiceChange(() => {
    if (!cachedProjectRows) return;
    const preferredProjectNumber = getSelectedProject()?.projectNumber || "";
    void loadData({ preferredProjectNumber }).catch((error) => {
      console.error("Erreur actualisation service gestion-depenses2 :", error);
    });
  });
}

// Le suivi des dépenses agrège huit tables, toutes alimentées par d'autres
// widgets : budget, plans, planning, équipe projet, temps prévus et réalisés.
// Une saisie faite ailleurs doit se voir ici sans rechargement de page.
function bindExpenseDataRefresh() {
  if (expenseDataRefreshBound) return;
  const serviceContext = window.GristServiceContext;
  if (typeof serviceContext?.watchContextTables !== "function") return;

  const tables = APP_CONFIG.grist.tables;
  expenseDataRefreshBound = true;
  // La résolution des absences peut revenir après la fermeture de la porte : le
  // jeton dit si cette pose est toujours la bonne.
  const bindToken = ++expenseDataRefreshBindToken;
  // La liste doit couvrir TOUT ce que fetchProjectDataTables relit, sinon une
  // section se redessine avec des données que personne n'a rafraîchies. Il y
  // manquait l'annuaire — d'où « Gestion - Equipe » figée — et les absences, que
  // le plan de charge déduit des jours travaillés.
  // Les absences n'ont pas le même identifiant selon les documents, et le réveil
  // compare les noms au caractère près : on enregistre donc l'identifiant résolu.
  void resolveTimeOutTableId().then((timeOutTableId) => {
    if (bindToken !== expenseDataRefreshBindToken) return;
    expenseDataRefreshUnsubscribers.push(serviceContext.watchContextTables(
      [timeOutTableId],
      ({ tables: changedTables }) => {
        if (!cachedProjectRows) return;
        const preferredProjectNumber = getSelectedProject()?.projectNumber || "";
        void loadData({ preferredProjectNumber, changedTables }).catch((error) => {
          console.error("Erreur actualisation des absences gestion-depenses2 :", error);
        });
      },
      {
        nativeSignalFilter: window.ProjectMutationSyncRelay?.acceptNativeSignalForCurrentProject,
        projectScopedSignals: true,
        acceptAnyNativeTableSignal: true,
      }
    ));
  }).catch(() => {
    // Document sans table d'absences : rien à surveiller.
  });
  // Synchronisation sans minuterie, comme Avancement : le flux Grist reveille la
  // table qui porte la section, les mutations du runtime annoncent exactement les
  // tables touchees aux autres fenetres, et le focus effectue une revalidation
  // conditionnelle. Les watchers ci-dessous ne relisent donc que sur evenement.
  expenseDataRefreshUnsubscribers.push(serviceContext.watchContextTables(
    [
      tables.projects,
      tables.budget,
      tables.listePlan,
      tables.planningProject,
      tables.projectTeam,
      tables.timeSegment,
      tables.timeReal,
      tables.team,
      // T_Avancement (facturation du graphique) a sa propre surveillance, filtree
      // sur le projet affiche : cf. bindAvancementRefresh.
      tables.services,
    ],
    ({ tables: changedTables }) => {
      // Avant la première sélection il n'y a rien à redessiner.
      if (!cachedProjectRows) return;
      const preferredProjectNumber = getSelectedProject()?.projectNumber || "";
      // La liste des projets est mise en cache et n'est relue que sur demande
      // explicite : sans ce drapeau, le widget se redessinerait avec les anciennes
      // lignes projet et écraserait l'écran par un état périmé.
      const refreshProjects = changedTables.includes(tables.projects);
      // Seules les tables annoncees sont relues, et seules les sections dont les
      // donnees changent sont redessinees (cf. performLoadData).
      void loadData({ preferredProjectNumber, refreshProjects, changedTables }).catch((error) => {
        console.error("Erreur actualisation des données gestion-depenses2 :", error);
      });
    },
    {
      nativeSignalFilter: window.ProjectMutationSyncRelay?.acceptNativeSignalForCurrentProject,
      projectScopedSignals: true,
      acceptAnyNativeTableSignal: true,
    }
  ));
}

// Porte fermée, plus aucune table de données ne doit être relue en arrière-plan.
// Une fonction d'arrêt qui lève n'empêche pas d'arrêter les autres, et la liste
// est toujours vidée : une réouverture repose des surveillances à neuf.
function unbindExpenseDataRefresh() {
  if (!expenseDataRefreshBound) return;
  expenseDataRefreshBound = false;
  expenseDataRefreshBindToken += 1;
  stopAvancementRefresh();
  const stops = expenseDataRefreshUnsubscribers;
  expenseDataRefreshUnsubscribers = [];
  stops.forEach((stopWatching) => {
    try {
      stopWatching();
    } catch (error) {
      console.error("Erreur arrêt d'une surveillance gestion-depenses2 :", error);
    }
  });
}

function stopAvancementRefresh() {
  const stopWatching = avancementRefreshStop;
  avancementRefreshStop = null;
  avancementRefreshKey = null;
  if (typeof stopWatching !== "function") return;
  try {
    stopWatching();
  } catch (error) {
    console.error("Erreur arrêt de la surveillance T_Avancement gestion-depenses2 :", error);
  }
}

// T_Avancement grossit a chaque import BaseDRTO, et le widget n'en montre que
// l'affaire du projet affiche. Sa surveillance relit donc ces seules lignes, avec
// le meme filtre que la lecture du widget (meme cle de cache : une seule requete).
// Le filtre depend du projet : la surveillance est reposee quand il change, et
// n'existe que porte ouverte.
function bindAvancementRefresh(projectNumber = "") {
  if (!expenseDataRefreshBound) return;
  const serviceContext = window.GristServiceContext;
  if (typeof serviceContext?.watchContextTables !== "function") return;
  const restFilter = buildAvancementProjectFilter(projectNumber);
  if (!restFilter) {
    stopAvancementRefresh();
    return;
  }
  const key = JSON.stringify(restFilter);
  if (avancementRefreshStop && key === avancementRefreshKey) return;
  stopAvancementRefresh();

  const tables = APP_CONFIG.grist.tables;
  avancementRefreshKey = key;
  avancementRefreshStop = serviceContext.watchContextTables(
    [tables.avancement],
    ({ tables: changedTables }) => {
      if (!cachedProjectRows) return;
      const preferredProjectNumber = getSelectedProject()?.projectNumber || "";
      void loadData({ preferredProjectNumber, changedTables }).catch((error) => {
        console.error("Erreur actualisation de la facturation gestion-depenses2 :", error);
      });
    },
    {
      nativeSignalFilter: window.ProjectMutationSyncRelay?.acceptNativeSignalForCurrentProject,
      projectScopedSignals: true,
      acceptAnyNativeTableSignal: true,
      tableRestFilters: { [tables.avancement]: restFilter },
    }
  );
}

// La porte : le suivi des dépenses est réservé aux admins et aux responsables du
// projet. Les surveillances de tables n'existent que porte ouverte.
const managerGateController = createManagerGateController({
  readContextState: () => window.GristServiceContext?.getState?.() ?? null,
  onOpen: () => bindExpenseDataRefresh(),
  onClose: () => unbindExpenseDataRefresh(),
  onClosedByContext: (gate) => showClosedManagerGate(gate),
  onReopen: (gate) => {
    void reopenManagerGate(gate);
  },
});

// Réouverture décidée par la porte. Si le chargement échoue, l'écran ne doit pas
// garder le refus : la porte oublie son empreinte (la prochaine notification
// agira de nouveau) et le rendu montre la porte réelle.
function reopenManagerGate(gate) {
  return loadData({
    preferredProjectNumber: gate.currentProject?.number || "",
    refreshProjects: true,
  }).catch((error) => {
    console.error("Erreur réouverture gestion-depenses2 :", error);
    managerGateController.invalidate();
    renderApp();
  });
}

// Pour le rendu : la porte telle qu'elle est, sans rien mémoriser ni poser.
function getManagerGate() {
  return resolveManagerGate(window.GristServiceContext?.getState?.() ?? null);
}

// Pour les chargements : la porte vue devient la référence et pose ou retire
// les surveillances.
function evaluateManagerGate() {
  return managerGateController.evaluate();
}

// Attribut ET style en ligne : une feuille de style en cache ne doit pas pouvoir
// laisser voir le contenu.
function setGateHidden(element, hidden) {
  element.hidden = hidden;
  element.style.display = hidden ? "none" : "";
}

// Le sélecteur de service du runtime (et son « Modification autorisée ») n'a
// pas de sens à côté du panneau. Sa feuille injectée impose display:grid
// !important : seul un style en ligne important le masque. Cherché à chaque
// rendu : c'est le runtime qui le crée, il peut ne pas exister encore.
function setServiceContextControlHidden(hidden) {
  const control = document.getElementById("grist-service-context-control");
  if (!control) return;
  if (hidden) control.style.setProperty("display", "none", "important");
  else control.style.removeProperty("display");
}

function renderManagerGate(gate) {
  const { title, message } = describeManagerGate(gate);
  dom.managerAccessGateTitle.textContent = title;
  dom.managerAccessGateMessage.textContent = message;
  setGateHidden(dom.managerAccessGate, gate.open);
  setGateHidden(dom.mainContainer, !gate.open);
  // Un responsable d'autres projets garde la liste pour choisir l'un des siens.
  setGateHidden(dom.projectSelection, !gate.open && gate.managedNumbers.length === 0);
  setServiceContextControlHidden(!gate.open);
  if (gate.open) return;
  // Aucune fenêtre ne reste ouverte sur des données que la porte cache.
  if (!dom.editBudgetModal.hidden) resetEditBudgetForm();
  if (editingChargePlanSegment) resetEditChargePlanForm();
  // resetEditChargePlanForm garde la fenêtre segment ouverte pendant un
  // enregistrement ; elle est hors du bloc principal : la porte la ferme.
  closeModal(dom.editSegmentModal);
  closePlanningAlertsPopup();
}

// Porte fermée : le panneau d'abord (contenu masqué), puis le chargement en
// cours perd le droit d'afficher, la liste ne garde que les projets gérés, rien
// n'est sélectionné ni chargé. Si la suite levait, rien d'ancien ne resterait visible.
function showClosedManagerGate(gate) {
  // D'abord ce qui ne peut pas échouer : un chargement en cours ne doit plus rien
  // afficher, même si la fermeture des fenêtres ci-dessous levait une erreur.
  expenseDataLoadGeneration += 1;
  expenseDataReady = false;
  renderManagerGate(gate);
  const { projects } = buildExpenseData({
    projectRows: filterManagedProjectRows(cachedProjectRows || [], gate),
    budgetRows: [], listePlanRows: [], planningProjectRows: [],
    projectTeamRows: [], timesheetRows: [], timeSegmentRows: [],
    timeRealRows: [], teamRows: [], avancementRows: [], serviceRows: [],
  });
  setState({ projects, teamMembers: [], allTimeSegmentRows: [], selectedProjectId: null });
  window.__depenses2Projects = projects;
  renderApp();
}

// Le runtime prévient de tout changement de contexte : projet choisi ici ou
// ailleurs, droits relus, service changé. La porte décide s'il faut agir.
function bindManagerGateRefresh() {
  if (managerGateRefreshBound) return;
  const serviceContext = window.GristServiceContext;
  if (typeof serviceContext?.subscribe !== "function") return;
  managerGateRefreshBound = true;
  serviceContext.subscribe(() => managerGateController.handleContextChange());
}

// Un simple focus ne doit jamais bloquer une mise a jour distante de Gestion -
// Equipe. Si l'utilisateur a vraiment commence a modifier un taux, on redessine
// quand meme toute la section avec les nouvelles lignes puis on restitue seulement
// son brouillon dans le champ correspondant.
export function captureDailyRateDraft(boardEl, project) {
  const activeInput = document.activeElement;
  if (
    !(activeInput instanceof HTMLInputElement) ||
    !activeInput.classList.contains("daily-rate") ||
    !(boardEl instanceof HTMLElement) ||
    !boardEl.contains(activeInput)
  ) {
    return null;
  }

  const workerId = Number(activeInput.dataset.workerId);
  const worker = (project?.workers || []).find(
    (currentWorker) => Number(currentWorker?.id) === workerId
  );
  if (!worker) return null;

  // Comparer a la valeur qui etait peinte avant la notification, pas au nouvel
  // etat du projet : sinon un taux modifie a distance serait pris pour un brouillon
  // local et l'ancienne valeur resterait visible jusqu'au clic suivant.
  const persistedValue = String(activeInput.dataset.persistedRate || "");
  if (activeInput.value === persistedValue) return null;
  return {
    workerId,
    value: activeInput.value,
    selectionStart: activeInput.selectionStart,
    selectionEnd: activeInput.selectionEnd,
  };
}

export function restoreDailyRateDraft(boardEl, draft) {
  if (!(boardEl instanceof HTMLElement) || !draft) return false;
  const input = Array.from(boardEl.querySelectorAll("input.daily-rate")).find(
    (candidate) => Number(candidate?.dataset?.workerId) === Number(draft.workerId)
  );
  if (!(input instanceof HTMLInputElement)) return false;
  input.value = draft.value;
  input.focus({ preventScroll: true });
  if (
    Number.isInteger(draft.selectionStart) &&
    Number.isInteger(draft.selectionEnd) &&
    typeof input.setSelectionRange === "function"
  ) {
    try {
      input.setSelectionRange(draft.selectionStart, draft.selectionEnd);
    } catch (_error) {
      // Certains navigateurs ne permettent pas la selection sur input number.
    }
  }
  return true;
}

function resetNewProjectForm() {
  dom.projectNameInput.value = "";
  dom.projectNumberInput.value = "";
  dom.budgetChapterInput.value = "";
  dom.budgetAmountInput.value = "";
  setState({ newProjectBudgetLines: [] });
  renderBudgetPreview(dom.budgetLinesContainer, state.newProjectBudgetLines);
  toggleElement(dom.addProjectForm, false);
}

function setEditBudgetFeedback(message = "") {
  if (!(dom?.editBudgetFeedback instanceof HTMLElement)) {
    return;
  }

  const text = String(message || "").trim();
  dom.editBudgetFeedback.textContent = text;
  dom.editBudgetFeedback.hidden = !text;
}

// Deux budgets sont identiques si ce sont les memes lignes, dans le meme ordre,
// avec le meme chapitre et le meme montant, sur le meme projet.
function describeBudgetLines(project) {
  return JSON.stringify({
    projectId: project?.id ?? null,
    lines: (project?.budgetLines || []).map((line) => [line?.id ?? null, line?.chapter ?? "", line?.amount ?? null]),
  });
}

function resetEditBudgetForm() {
  editingBudgetBaseline = null;
  setEditBudgetFeedback("");
  dom.editBudgetLinesContainer.innerHTML = "";
  resetBudgetLineEditor();
  setState({ editingBudgetLines: [] });
  resetBudgetLineDragState();
  closeModal(dom.editBudgetModal);
}

async function handleProjectSave() {
  const name = dom.projectNameInput.value.trim();
  const projectNumber = dom.projectNumberInput.value.trim();

  if (!name || !projectNumber || !state.newProjectBudgetLines.length) {
    return;
  }

  await createProjectWithBudget({
    name,
    projectNumber,
    budgetLines: state.newProjectBudgetLines,
  });

  resetNewProjectForm();
  await loadData({ preferredProjectNumber: projectNumber, refreshProjects: true });
  emitChargePlanSyncProjectChange("project-create");
}

async function handleWorkerSave() {
  const selectedProject = getSelectedProject();
  if (!selectedProject) return;

  const selectedTeamMemberId = Number(dom.workerNameSelect.value);
  const selectedTeamMember =
    state.teamMembers.find((member) => member.id === selectedTeamMemberId) || null;

  if (!selectedTeamMember) {
    return;
  }

  await addWorkerToProject(selectedProject, selectedTeamMember);
  toggleElement(dom.addWorkerForm, false);
  await reloadAfterLocalWrite([APP_CONFIG.grist.tables.projectTeam]);
}

function getNextOptimisticTimeSegmentId() {
  const optimisticId = nextOptimisticTimeSegmentId;
  nextOptimisticTimeSegmentId -= 1;
  return optimisticId;
}

function isRealChargePlanSegmentType(segmentType = "") {
  const normalizedType = String(segmentType || "")
    .trim()
    .toLowerCase();
  return normalizedType === "reel" || normalizedType === "real";
}

function getChargePlanSegmentStateKeys(segmentType = "") {
  if (isRealChargePlanSegmentType(segmentType)) {
    return {
      segmentField: "realSegments",
      daysField: "workedDays",
    };
  }

  return {
    segmentField: "segments",
    daysField: "provisionalDays",
  };
}

function mergeChargePlanMonthlyDays(target, monthKey, value) {
  target[monthKey] =
    Math.round((toFiniteNumber(target[monthKey], 0) + toFiniteNumber(value, 0)) * 100) / 100;
}

// Un segment = un mois : le total mensuel se pose directement, exactement comme
// le fait projectService.js au chargement. Toute ventilation au prorata a
// disparu avec getSegmentAllocationByMonth.
function buildChargePlanDaysByMonthFromSegments(segments = []) {
  return (segments || []).reduce((daysByMonth, segment) => {
    const monthKey = String(segment?.monthKey || "");
    if (!monthKey) {
      return daysByMonth;
    }

    mergeChargePlanMonthlyDays(daysByMonth, monthKey, getSegmentEffectiveDays(segment));
    return daysByMonth;
  }, {});
}

function sortChargePlanSegments(segments = []) {
  return [...segments].sort((left, right) => {
    const leftTime = parseRawDateTime(left?.startAt)?.getTime?.() ?? 0;
    const rightTime = parseRawDateTime(right?.startAt)?.getTime?.() ?? 0;

    if (leftTime !== rightTime) {
      return leftTime - rightTime;
    }

    return Number(left?.id || 0) - Number(right?.id || 0);
  });
}

// Le mois est la verite du segment : startAt/endAt s'en deduisent, jamais
// l'inverse. Un clone qui perdrait `monthKey` sortirait le segment de tous les
// totaux mensuels (getSegmentEffectiveDays renvoie 0 sans mois).
function cloneChargePlanSegment(segment, overrides = {}) {
  const nextMonthKey = String(
    (Object.prototype.hasOwnProperty.call(overrides, "monthKey")
      ? overrides.monthKey
      : segment?.monthKey) || ""
  );
  const bounds = getMonthBounds(nextMonthKey);

  return {
    ...segment,
    ...overrides,
    monthKey: nextMonthKey,
    startAt: bounds ? bounds.startAt : parseRawDateTime(segment?.startAt),
    endAt: bounds ? bounds.endAt : parseRawDateTime(segment?.endAt),
    // Denormalise : jamais relu, garde la grille Grist lisible.
    allocationDays: getMonthBusinessDays(nextMonthKey),
    effectifDays: normalizeOptionalEffectifDays(
      Object.prototype.hasOwnProperty.call(overrides, "effectifDays")
        ? overrides.effectifDays
        : segment?.effectifDays
    ),
  };
}

function buildOptimisticChargePlanSegment({
  segmentId,
  workerId,
  monthKey,
  effectif,
  segmentType = "previsionnel",
  label = "",
}) {
  const bounds = getMonthBounds(monthKey);
  if (!bounds) {
    return null;
  }

  return {
    id: Number(segmentId),
    projectTeamLink: Number(workerId),
    monthKey: String(monthKey),
    startAt: bounds.startAt,
    endAt: bounds.endAt,
    segmentType,
    allocationDays: getMonthBusinessDays(monthKey),
    effectifDays: normalizeOptionalEffectifDays(effectif),
    label: String(label || ""),
    isPendingSync: Number(segmentId) <= 0,
  };
}

function rebuildWorkerChargePlanState(worker, segmentType, nextSegmentsInput) {
  const { segmentField, daysField } = getChargePlanSegmentStateKeys(segmentType);
  const nextSegments = sortChargePlanSegments(nextSegmentsInput);
  const nextWorker = {
    ...worker,
    [segmentField]: nextSegments,
  };

  // Seul le previsionnel se modifie depuis ce widget. Les segments TimeReal ne
  // portent pas de `monthKey` : recalculer workedDays a partir d'eux remettrait
  // le mois a zero jusqu'au prochain rechargement.
  if (daysField !== "provisionalDays") {
    return nextWorker;
  }

  nextWorker.provisionalDays = buildChargePlanDaysByMonthFromSegments(nextSegments);
  return nextWorker;
}

function updateProjectWorkerLocally(projectId, workerId, updater) {
  const normalizedProjectId = Number(projectId);
  const normalizedWorkerId = Number(workerId);
  let didUpdate = false;

  const nextProjects = state.projects.map((project) => {
    if (Number(project?.id) !== normalizedProjectId) {
      return project;
    }

    let workerChanged = false;
    const nextWorkers = (project?.workers || []).map((worker) => {
      if (Number(worker?.id) !== normalizedWorkerId) {
        return worker;
      }

      const nextWorker = updater(worker);
      if (!nextWorker || nextWorker === worker) {
        return worker;
      }

      workerChanged = true;
      return nextWorker;
    });

    if (!workerChanged) {
      return project;
    }

    didUpdate = true;
    return {
      ...project,
      workers: nextWorkers,
    };
  });

  if (!didUpdate) {
    return false;
  }

  setState({ projects: nextProjects });
  const selectedProject = getSelectedProject();
  if (selectedProject) {
    renderChargePlanSection(selectedProject);
    scheduleDeferredProjectViewsRender(selectedProject.id);
  }
  return true;
}

// --- cache brut des lignes TimeSegment ---------------------------------------
//
// `state.allTimeSegmentRows` est la copie BRUTE de la table, alimentee par
// performLoadData. C'est elle que lit la barre de charge de la fenetre segment
// (computeMonthLoad raisonne sur la PERSONNE, tous projets confondus). Les
// mutations optimistes ne touchaient, elles, que
// state.projects[].workers[].segments : la barre lisait donc un cache perime
// jusqu'au prochain rechargement. Creation et modification s'en tiraient PAR
// CHANCE (la ligne ecrite etait absente du cache ET exclue par
// excludeSegmentId, les deux erreurs s'annulaient) ; la SUPPRESSION, non.

// « 42 » (dataset DOM) et 42 (retour Grist) designent la meme ligne.
function isSameTimeSegmentRowId(left, right) {
  if (left == null || left === "" || right == null || right === "") return false;
  if (String(left).trim() === String(right).trim()) return true;

  const leftNumber = Number(left);
  const rightNumber = Number(right);
  return (
    Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber === rightNumber
  );
}

// Ligne synthetique equivalente a ce que Grist renverra au prochain fetch.
// Seules les colonnes REELLEMENT relues sont posees : mois, personne et
// effectif pour computeMonthLoad, plus le numero de projet et les jours ouvres
// pour que la ligne soit indiscernable d'une vraie.
function buildTimeSegmentRowFromSegment({ projectId, workerId, segment }) {
  if (!segment) return null;

  const columns = APP_CONFIG.grist.columns.timeSegment;
  const monthValue = toGristMonthValue(segment.monthKey);
  if (monthValue == null) return null;

  const project =
    state.projects.find((item) => Number(item?.id) === Number(projectId)) || null;
  const worker =
    (project?.workers || []).find((item) => Number(item?.id) === Number(workerId)) || null;

  return {
    id: Number(segment.id),
    [columns.id]: Number(segment.id),
    [columns.projectNumber]: project?.projectNumber ?? "",
    [columns.name]: worker?.name ?? "",
    [columns.mois]: monthValue,
    [columns.allocationDays]: getMonthBusinessDays(segment.monthKey),
    [columns.effectif]: segment.effectifDays,
  };
}

// UPSERT : une modification (mois ou effectif) doit ECRASER la ligne existante,
// une creation l'ajouter. Sans cela le meme segment figurerait deux fois dans le
// cache et la barre compterait sa charge en double.
function addTimeSegmentRowLocally({ projectId, workerId, segment }) {
  const row = buildTimeSegmentRowFromSegment({ projectId, workerId, segment });
  if (!row) return;

  const columns = APP_CONFIG.grist.columns.timeSegment;
  const currentRows = getAllTimeSegmentRows();
  let didReplace = false;
  const nextRows = currentRows.map((currentRow) => {
    if (!isSameTimeSegmentRowId(currentRow?.[columns.id] ?? currentRow?.id, row.id)) {
      return currentRow;
    }
    didReplace = true;
    return row;
  });

  setState({ allTimeSegmentRows: didReplace ? nextRows : [...currentRows, row] });
}

function removeTimeSegmentRowLocally(segmentId) {
  const columns = APP_CONFIG.grist.columns.timeSegment;
  const currentRows = getAllTimeSegmentRows();
  const nextRows = currentRows.filter(
    (row) => !isSameTimeSegmentRowId(row?.[columns.id] ?? row?.id, segmentId)
  );
  if (nextRows.length === currentRows.length) return;

  setState({ allTimeSegmentRows: nextRows });
}

// Grist a rendu son id : sans cette reprise, rouvrir le segment tout juste cree
// n'ecarterait plus sa propre ligne du cache (excludeSegmentId ne mordrait pas)
// et la barre compterait la saisie deux fois.
function replaceTimeSegmentRowIdLocally(currentSegmentId, persistedSegmentId) {
  const columns = APP_CONFIG.grist.columns.timeSegment;
  const currentRows = getAllTimeSegmentRows();
  let didReplace = false;
  const nextRows = currentRows.map((row) => {
    if (!isSameTimeSegmentRowId(row?.[columns.id] ?? row?.id, currentSegmentId)) {
      return row;
    }
    didReplace = true;
    return {
      ...row,
      id: Number(persistedSegmentId),
      [columns.id]: Number(persistedSegmentId),
    };
  });
  if (!didReplace) return;

  setState({ allTimeSegmentRows: nextRows });
}

function replaceChargePlanSegmentLocally({ projectId, workerId, segment }) {
  if (!segment) {
    return false;
  }

  const didUpdate = updateProjectWorkerLocally(projectId, workerId, (worker) => {
    const { segmentField } = getChargePlanSegmentStateKeys(segment.segmentType);
    const currentSegments = Array.isArray(worker?.[segmentField]) ? worker[segmentField] : [];
    let didReplace = false;
    const nextSegments = currentSegments.map((currentSegment) => {
      if (Number(currentSegment?.id) !== Number(segment.id)) {
        return currentSegment;
      }

      didReplace = true;
      return cloneChargePlanSegment(segment);
    });

    if (!didReplace) {
      return worker;
    }

    return rebuildWorkerChargePlanState(worker, segment.segmentType, nextSegments);
  });

  if (didUpdate && !isRealChargePlanSegmentType(segment.segmentType)) {
    addTimeSegmentRowLocally({ projectId, workerId, segment });
  }
  return didUpdate;
}

function replaceChargePlanSegmentIdLocally({
  projectId,
  workerId,
  segmentType,
  currentSegmentId,
  persistedSegmentId,
}) {
  const didUpdate = updateProjectWorkerLocally(projectId, workerId, (worker) => {
    const { segmentField } = getChargePlanSegmentStateKeys(segmentType);
    const currentSegments = Array.isArray(worker?.[segmentField]) ? worker[segmentField] : [];
    let didReplace = false;
    const nextSegments = currentSegments.map((segment) => {
      if (Number(segment?.id) !== Number(currentSegmentId)) {
        return segment;
      }

      didReplace = true;
      return {
        ...segment,
        id: Number(persistedSegmentId),
        isPendingSync: false,
      };
    });

    if (!didReplace) {
      return worker;
    }

    return rebuildWorkerChargePlanState(worker, segmentType, nextSegments);
  });

  if (didUpdate && !isRealChargePlanSegmentType(segmentType)) {
    replaceTimeSegmentRowIdLocally(currentSegmentId, persistedSegmentId);
  }
  return didUpdate;
}

function addChargePlanSegmentLocally({ projectId, workerId, segment }) {
  if (!segment) {
    return false;
  }

  const didUpdate = updateProjectWorkerLocally(projectId, workerId, (worker) => {
    const { segmentField } = getChargePlanSegmentStateKeys(segment.segmentType);
    const currentSegments = Array.isArray(worker?.[segmentField]) ? worker[segmentField] : [];
    return rebuildWorkerChargePlanState(worker, segment.segmentType, [
      ...currentSegments,
      segment,
    ]);
  });

  if (didUpdate && !isRealChargePlanSegmentType(segment.segmentType)) {
    addTimeSegmentRowLocally({ projectId, workerId, segment });
  }
  return didUpdate;
}

function removeChargePlanSegmentLocally({
  projectId,
  workerId,
  segmentType,
  segmentId,
}) {
  const didUpdate = updateProjectWorkerLocally(projectId, workerId, (worker) => {
    const { segmentField } = getChargePlanSegmentStateKeys(segmentType);
    const currentSegments = Array.isArray(worker?.[segmentField]) ? worker[segmentField] : [];
    const nextSegments = currentSegments.filter(
      (segment) => Number(segment?.id) !== Number(segmentId)
    );

    if (nextSegments.length === currentSegments.length) {
      return worker;
    }

    return rebuildWorkerChargePlanState(worker, segmentType, nextSegments);
  });

  if (didUpdate && !isRealChargePlanSegmentType(segmentType)) {
    removeTimeSegmentRowLocally(segmentId);
  }
  return didUpdate;
}

async function createChargePlanSegment({
  workerId,
  monthKey,
  effectif,
  segmentType = "previsionnel",
  boardEl = null,
}) {
  if (isChargePlanSegmentEditModeLocked(boardEl)) {
    showChargePlanEditLockedFeedback(boardEl);
    return false;
  }

  // `effectif` est garanti > 0 par validateEffectifInput en amont : sans ce
  // garde-fou, createTimeSegment ecrirait Effectif: 0 sans rien signaler.
  if (!getMonthBounds(monthKey) || !Number.isFinite(effectif) || effectif <= 0) {
    return false;
  }

  const selectedProject = getSelectedProject();
  if (!selectedProject) {
    return false;
  }

  const selectedWorker = (selectedProject.workers || []).find((worker) => {
    return Number(worker?.id) === Number(workerId);
  });
  if (!selectedWorker) {
    return false;
  }

  const optimisticSegment = buildOptimisticChargePlanSegment({
    segmentId: getNextOptimisticTimeSegmentId(),
    workerId,
    monthKey,
    effectif,
    segmentType,
    label: "",
  });
  if (!optimisticSegment) {
    return false;
  }

  addChargePlanSegmentLocally({
    projectId: selectedProject.id,
    workerId,
    segment: optimisticSegment,
  });

  try {
    const createdSegmentId = Number(
      await createTimeSegment({
        projectNumber: selectedProject.projectNumber,
        name: selectedWorker.name,
        monthKey,
        effectif,
        label: "",
      })
    );

    if (Number.isInteger(createdSegmentId) && createdSegmentId > 0) {
      replaceChargePlanSegmentIdLocally({
        projectId: selectedProject.id,
        workerId,
        segmentType,
        currentSegmentId: optimisticSegment.id,
        persistedSegmentId: createdSegmentId,
      });
      return true;
    }

    console.warn("Impossible de recuperer l'id Grist du nouveau segment.", {
      projectId: selectedProject.id,
      workerId,
      optimisticSegmentId: optimisticSegment.id,
    });
    void loadData({ preferredProjectNumber: selectedProject.projectNumber }).catch((error) => {
      console.warn("Echec du rechargement de secours apres creation de segment.", error);
    });
    return true;
  } catch (error) {
    removeChargePlanSegmentLocally({
      projectId: selectedProject.id,
      workerId,
      segmentType,
      segmentId: optimisticSegment.id,
    });
    if (boardEl instanceof HTMLElement) {
      setChargePlanFeedback(boardEl, "La creation du segment a echoue.");
    }
    console.error("Erreur creation segment plan de charge :", error);
    return false;
  }
}

// Le mois et l'effectif sont les deux seules choses modifiables. Le controle de
// chevauchement a disparu : l'unicite (NumeroProjet, Name, Mois) le remplace, et
// un clic sur un mois deja occupe ouvre l'edition au lieu de creer un doublon.
async function updateChargePlanSegmentSelection(segmentContext, { monthKey, effectif }, boardEl = null) {
  if (isChargePlanSegmentEditModeLocked(boardEl)) {
    showChargePlanEditLockedFeedback(boardEl);
    return false;
  }

  if (
    !segmentContext?.segment ||
    !getMonthBounds(monthKey) ||
    !Number.isFinite(effectif) ||
    effectif <= 0
  ) {
    return false;
  }

  const previousSegment = cloneChargePlanSegment(segmentContext.segment);
  const segmentProject = state.projects.find(
    (project) => Number(project?.id) === Number(segmentContext.projectId)
  );
  const nextSegment = cloneChargePlanSegment(segmentContext.segment, {
    monthKey,
    effectifDays: effectif,
    isPendingSync: false,
  });

  replaceChargePlanSegmentLocally({
    projectId: segmentContext.projectId,
    workerId: segmentContext.worker?.id,
    segment: nextSegment,
  });

  try {
    await updateTimeSegment({
      segmentId: previousSegment.id,
      projectNumber: segmentProject?.projectNumber,
      name: segmentContext.worker?.name,
      monthKey,
      effectif,
    });
    return true;
  } catch (error) {
    replaceChargePlanSegmentLocally({
      projectId: segmentContext.projectId,
      workerId: segmentContext.worker?.id,
      segment: previousSegment,
    });
    if (boardEl instanceof HTMLElement) {
      setChargePlanFeedback(boardEl, "La mise a jour du segment a echoue.");
    }
    console.error("Erreur mise a jour segment plan de charge :", error);
    return false;
  }
}

function getSelectedProjectWorker(workerId) {
  const selectedProject = getSelectedProject();
  if (!selectedProject) return null;

  return (
    selectedProject.workers.find((currentWorker) => currentWorker.id === workerId) || null
  );
}

function getChargePlanScrollElement(boardEl = dom?.chargePlanBoard || null) {
  return boardEl?.querySelector(".charge-plan-scroll") || null;
}

function getChargePlanHeaderTrack(scrollEl = getChargePlanScrollElement()) {
  return scrollEl?.querySelector(".charge-plan-header-track") || null;
}

// Formateur cree une fois : la date affichee change a presque chaque image d'un
// defilement rapide, et toLocaleDateString en reconstruisait un a chaque appel.
const CHARGE_PLAN_DATE_LABEL_FORMAT = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function formatChargePlanDateLabel(dateValue) {
  const date = new Date(`${String(dateValue || "").trim()}T12:00:00`);
  if (Number.isNaN(date.getTime())) {
    return String(dateValue || "").trim();
  }

  return CHARGE_PLAN_DATE_LABEL_FORMAT.format(date);
}

function updateChargePlanDateTrigger(dateValue, boardEl = dom?.chargePlanBoard || null) {
  if (!(boardEl instanceof HTMLElement)) {
    getTimelineBoards().forEach((timelineBoardEl) => {
      updateChargePlanDateTrigger(dateValue, timelineBoardEl);
    });
    return;
  }

  const { triggerEl, popoverEl } = getChargePlanDatePickerElements(boardEl);
  if (!(triggerEl instanceof HTMLButtonElement)) {
    return;
  }

  const normalizedDateValue = String(dateValue || "").trim();
  if (triggerEl.dataset.dateValue === normalizedDateValue) {
    return;
  }

  triggerEl.dataset.dateValue = normalizedDateValue;

  const valueEl = triggerEl.querySelector(".charge-plan-date-trigger-value");
  if (valueEl instanceof HTMLElement) {
    valueEl.textContent = formatChargePlanDateLabel(normalizedDateValue);
  }

  if (popoverEl instanceof HTMLElement) {
    popoverEl.dataset.selectedDate = normalizedDateValue;
  }
}

function captureChargePlanViewport(
  scrollEl = getChargePlanScrollElement(),
  leftDayOffset = null
) {
  if (!(scrollEl instanceof HTMLElement)) return;

  const maxScrollLeft = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
  chargePlanViewport.scrollRatio =
    maxScrollLeft > 0 ? scrollEl.scrollLeft / maxScrollLeft : 0;
  chargePlanViewport.leftDayOffset = Number.isFinite(leftDayOffset)
    ? Number(leftDayOffset)
    : getChargePlanViewportLeftDayOffset(scrollEl);
}

function syncChargePlanScrollAcrossBoards(sourceScrollEl, sourceLeftDayOffset = null) {
  if (!(sourceScrollEl instanceof HTMLElement)) {
    return;
  }

  if (suppressChargePlanScrollEvents) {
    return;
  }

  const maxScrollLeft = Math.max(0, sourceScrollEl.scrollWidth - sourceScrollEl.clientWidth);
  const sourceRatio = maxScrollLeft > 0 ? sourceScrollEl.scrollLeft / maxScrollLeft : 0;
  const resolvedSourceLeftDayOffset = Number.isFinite(sourceLeftDayOffset)
    ? Number(sourceLeftDayOffset)
    : getChargePlanViewportLeftDayOffset(sourceScrollEl);

  suppressChargePlanScrollEvents = true;
  getTimelineBoards().forEach((boardEl) => {
    const targetScrollEl = getChargePlanScrollElement(boardEl);
    if (!(targetScrollEl instanceof HTMLElement) || targetScrollEl === sourceScrollEl) {
      return;
    }

    const targetMetrics = getChargePlanTimelineMetrics(targetScrollEl);
    const targetGeometry = getChargePlanTimelineViewportGeometry(targetScrollEl);
    const targetMaxScrollLeft = Math.max(
      0,
      targetScrollEl.scrollWidth - targetScrollEl.clientWidth
    );

    if (Number.isFinite(resolvedSourceLeftDayOffset) && targetMetrics) {
      const absoluteOffset =
        targetMetrics.trackLeft +
        clamp(
          Number(resolvedSourceLeftDayOffset),
          0,
          Math.max(targetMetrics.totalDays, 0)
        ) *
          targetMetrics.dayWidth;
      targetScrollEl.scrollLeft = clamp(
        absoluteOffset - targetGeometry.clientLeft,
        0,
        targetMaxScrollLeft
      );
      return;
    }

    targetScrollEl.scrollLeft = targetMaxScrollLeft * sourceRatio;
  });
  requestAnimationFrame(() => {
    suppressChargePlanScrollEvents = false;
  });
}

function getElementContentLeft(element, scrollEl) {
  if (!(element instanceof HTMLElement) || !(scrollEl instanceof HTMLElement)) {
    return 0;
  }

  const elementRect = element.getBoundingClientRect();
  const scrollRect = scrollEl.getBoundingClientRect();
  const offset = scrollEl.scrollLeft + (elementRect.left - scrollRect.left);

  return Number.isFinite(offset) ? offset : 0;
}

function parseChargePlanDateValue(rawValue) {
  const normalizedDateValue = normalizeChargePlanDateValue(rawValue);
  if (!normalizedDateValue) {
    return null;
  }

  const date = new Date(`${normalizedDateValue}T12:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getChargePlanLocalDayStartMs(rawValue) {
  const normalizedDateValue = normalizeChargePlanDateValue(rawValue);
  if (!normalizedDateValue) {
    return null;
  }

  const [year, month, day] = normalizedDateValue.split("-").map(Number);
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

function getChargePlanDateValueFromTimestampMs(timestampMs) {
  const numericTimestamp = timestampMs == null ? Number.NaN : Number(timestampMs);
  if (!Number.isFinite(numericTimestamp)) {
    return "";
  }

  const date = new Date(numericTimestamp);
  return Number.isNaN(date.getTime()) ? "" : toDateInputValue(date);
}

function parseChargePlanExactNumber(value) {
  if (value == null || value === "") {
    return Number.NaN;
  }

  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : Number.NaN;
}

function getChargePlanUtcDayNumber(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return null;
  }

  return Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
  );
}

function getChargePlanDateValueFromUtcDayNumber(dayNumber) {
  if (!Number.isFinite(dayNumber)) {
    return "";
  }

  const utcDate = new Date(dayNumber * 86400000);
  if (Number.isNaN(utcDate.getTime())) {
    return "";
  }

  return toDateInputValue(
    new Date(
      utcDate.getUTCFullYear(),
      utcDate.getUTCMonth(),
      utcDate.getUTCDate(),
      12
    )
  );
}

function getChargePlanDateValueFromDayOffset(metrics, dayOffset, rounding = "floor") {
  if (!metrics || !Number.isFinite(dayOffset)) {
    return "";
  }

  const normalizedDayOffset =
    rounding === "round" ? Math.round(dayOffset) : Math.floor(dayOffset);
  const clampedDayOffset = clamp(
    normalizedDayOffset,
    0,
    Math.max(metrics.totalDays - 1, 0)
  );

  return getChargePlanDateValueFromUtcDayNumber(
    metrics.rangeStartDayNumber + clampedDayOffset
  );
}

function getChargePlanTimelineMetrics(scrollEl = getChargePlanScrollElement()) {
  if (!(scrollEl instanceof HTMLElement)) {
    return null;
  }

  const headerTrack = getChargePlanHeaderTrack(scrollEl);
  if (!(headerTrack instanceof HTMLElement)) {
    return null;
  }

  const trackWidth = Math.max(
    Number(headerTrack.dataset.timelineWidth) || 0,
    headerTrack.scrollWidth || 0,
    headerTrack.offsetWidth || 0
  );
  const totalDays = Math.max(Number(headerTrack.dataset.totalDays) || 0, 0);
  const rangeStartDate = parseChargePlanDateValue(headerTrack.dataset.rangeStartDate);
  const rangeStartDayNumber = getChargePlanUtcDayNumber(rangeStartDate);

  if (!trackWidth || !totalDays || rangeStartDayNumber == null) {
    return null;
  }

  return {
    trackLeft: getElementContentLeft(headerTrack, scrollEl),
    trackWidth,
    totalDays,
    dayWidth: trackWidth / totalDays,
    rangeStartDayNumber,
  };
}

function getChargePlanDayOffsetAtContentOffset(scrollEl, contentOffset) {
  const metrics = getChargePlanTimelineMetrics(scrollEl);
  if (!metrics) {
    return null;
  }

  const relativeOffset = clamp(
    contentOffset - metrics.trackLeft,
    0,
    metrics.trackWidth
  );

  return {
    metrics,
    dayOffset: relativeOffset / Math.max(metrics.dayWidth, 0.0001),
  };
}

function getChargePlanDateValueAtContentOffset(
  scrollEl,
  contentOffset,
  rounding = "floor"
) {
  const measurement = getChargePlanDayOffsetAtContentOffset(scrollEl, contentOffset);
  if (!measurement) {
    return "";
  }

  const { metrics, dayOffset } = measurement;
  const clampedDayIndex = clamp(
    rounding === "round" ? Math.round(dayOffset) : Math.floor(dayOffset),
    0,
    Math.max(metrics.totalDays - 1, 0)
  );

  return getChargePlanDateValueFromUtcDayNumber(
    metrics.rangeStartDayNumber + clampedDayIndex
  );
}

function clearChargePlanPendingViewportAnchor() {
  chargePlanViewport.pendingLeftDayOffset = null;
}

function setPendingChargePlanLeftDayOffset(dayOffset) {
  clearChargePlanPendingViewportAnchor();
  if (Number.isFinite(dayOffset)) {
    chargePlanViewport.pendingLeftDayOffset = Number(dayOffset);
  }
}

function setPendingChargePlanFocus(dateValue, align = "left") {
  clearChargePlanPendingViewportAnchor();
  pendingChargePlanFocusDate = normalizeChargePlanDateValue(dateValue);
  pendingChargePlanFocusAlign = align;
}

function getChargePlanViewportAnchorRatio(
  scrollEl = getChargePlanScrollElement(),
  clientX = null
) {
  if (!(scrollEl instanceof HTMLElement)) {
    return 0;
  }

  if (clientX == null) {
    return 0;
  }

  const rect = scrollEl.getBoundingClientRect();
  const geometry = getChargePlanTimelineViewportGeometry(scrollEl);
  const localOffset = clamp(
    clientX - rect.left - geometry.clientLeft,
    0,
    geometry.viewportWidth
  );

  return geometry.viewportWidth > 0 ? localOffset / geometry.viewportWidth : 0;
}

function getChargePlanViewportLeftDayOffset(scrollEl = getChargePlanScrollElement()) {
  if (!(scrollEl instanceof HTMLElement)) {
    return null;
  }

  const geometry = getChargePlanTimelineViewportGeometry(scrollEl);
  const leftContentOffset = scrollEl.scrollLeft + geometry.clientLeft;
  const measurement = getChargePlanDayOffsetAtContentOffset(scrollEl, leftContentOffset);
  return measurement ? measurement.dayOffset : null;
}

function getChargePlanViewportWindow(scrollEl = getChargePlanScrollElement()) {
  if (!(scrollEl instanceof HTMLElement)) {
    return null;
  }

  const metrics = getChargePlanTimelineMetrics(scrollEl);
  if (!metrics) {
    return null;
  }

  const geometry = getChargePlanTimelineViewportGeometry(scrollEl);
  const leftContentOffset = scrollEl.scrollLeft + geometry.clientLeft;
  const leftMeasurement = getChargePlanDayOffsetAtContentOffset(scrollEl, leftContentOffset);
  if (!leftMeasurement) {
    return null;
  }

  const visibleDaySpan = snapChargePlanVisibleDaySpan(
    geometry.viewportWidth / Math.max(metrics.dayWidth, 0.0001)
  );
  const leftDayOffset = leftMeasurement.dayOffset;
  const rightDayOffset = clamp(
    leftDayOffset + visibleDaySpan,
    0,
    Math.max(metrics.totalDays, 0)
  );
  const contentStartDate = getChargePlanDateValueFromUtcDayNumber(metrics.rangeStartDayNumber);
  const contentStartMs = getChargePlanLocalDayStartMs(contentStartDate);

  return {
    leftDayOffset,
    rightDayOffset,
    visibleDaySpan,
    contentStartDate,
    contentStartMs,
    windowStartMs:
      Number.isFinite(contentStartMs) ? contentStartMs + leftDayOffset * DAY_IN_MS : null,
    windowEndMs:
      Number.isFinite(contentStartMs) ? contentStartMs + rightDayOffset * DAY_IN_MS : null,
  };
}

function getChargePlanSharedExactViewport(viewport = {}) {
  const windowStartMs = parseChargePlanExactNumber(viewport.windowStartMs);
  const windowEndMs = parseChargePlanExactNumber(viewport.windowEndMs);
  if (!Number.isFinite(windowStartMs) || !Number.isFinite(windowEndMs) || windowEndMs <= windowStartMs) {
    return null;
  }

  const referenceDateValue =
    normalizeChargePlanDateValue(viewport.firstVisibleDate) ||
    normalizeChargePlanDateValue(viewport.rangeStartDate) ||
    getChargePlanDateValueFromTimestampMs(windowStartMs);
  const rangeStartDate = getChargePlanWindowStartDate(referenceDateValue);
  const rangeStartMs = getChargePlanLocalDayStartMs(rangeStartDate);
  if (!referenceDateValue || !Number.isFinite(rangeStartMs)) {
    return null;
  }

  const exactVisibleDays = snapChargePlanVisibleDaySpan(
    (windowEndMs - windowStartMs) / DAY_IN_MS
  );
  const { minVisibleDays, maxVisibleDays } = getChargePlanVisibleDaysBounds(referenceDateValue);
  const visibleDays = clamp(exactVisibleDays, minVisibleDays, maxVisibleDays);
  const leftDayOffset = (windowStartMs - rangeStartMs) / DAY_IN_MS;

  return {
    referenceDateValue,
    rangeStartDate,
    rangeStartMs,
    leftDayOffset,
    rightDayOffset: leftDayOffset + visibleDays,
    visibleDays,
    exactVisibleDays,
    windowStartMs,
    windowEndMs:
      Number.isFinite(rangeStartMs)
        ? rangeStartMs + (leftDayOffset + visibleDays) * DAY_IN_MS
        : windowEndMs,
  };
}

function getChargePlanNextLeftDayOffset(
  scrollEl,
  nextVisibleDays,
  anchorRatio = 0
) {
  const currentLeftDayOffset = getChargePlanViewportLeftDayOffset(scrollEl);
  if (!Number.isFinite(currentLeftDayOffset)) {
    return null;
  }

  const currentVisibleDays = getCurrentChargePlanVisibleDays();
  const normalizedAnchorRatio = clamp(anchorRatio, 0, 1);
  const metrics = getChargePlanTimelineMetrics(scrollEl);

  return clamp(
    currentLeftDayOffset +
      normalizedAnchorRatio * currentVisibleDays -
      normalizedAnchorRatio * Math.max(nextVisibleDays, 1),
    0,
    Math.max((metrics?.totalDays || 1) - 1, 0)
  );
}

function restoreChargePlanViewport(boardEl = dom?.chargePlanBoard || null, attempt = 0) {
  const scrollEl = getChargePlanScrollElement(boardEl);
  if (!(scrollEl instanceof HTMLElement)) return;

  if (chargePlanViewportRestoreFrame != null) {
    cancelAnimationFrame(chargePlanViewportRestoreFrame);
    chargePlanViewportRestoreFrame = null;
  }

  suppressChargePlanScrollEvents = true;
  const performRestore = () => {
    const maxScrollLeft = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
    const metrics = getChargePlanTimelineMetrics(scrollEl);
    const geometry = getChargePlanTimelineViewportGeometry(scrollEl);
    let nextScrollLeft = null;

    if (pendingChargePlanFocusDate) {
      const targetDate = parseChargePlanDateValue(pendingChargePlanFocusDate);
      const targetDayNumber = getChargePlanUtcDayNumber(targetDate);
      if (!metrics && attempt < 8) {
        return false;
      }

      if (metrics && targetDayNumber != null) {
        const dayOffset = clamp(
          targetDayNumber - metrics.rangeStartDayNumber,
          0,
          Math.max(metrics.totalDays - 1, 0)
        );
        const tickOffset = metrics.trackLeft + dayOffset * metrics.dayWidth;
        nextScrollLeft =
          tickOffset -
          geometry.clientLeft -
          geometry.viewportWidth / 2 +
          metrics.dayWidth / 2;

        if (pendingChargePlanFocusAlign === "left") {
          nextScrollLeft = tickOffset - geometry.clientLeft;
        } else if (pendingChargePlanFocusAlign === "right") {
          nextScrollLeft =
            tickOffset - geometry.clientLeft - geometry.viewportWidth + metrics.dayWidth;
        }

        clearChargePlanPendingViewportAnchor();
        pendingChargePlanFocusDate = "";
        pendingChargePlanFocusAlign = "center";
      } else {
        pendingChargePlanFocusDate = "";
        pendingChargePlanFocusAlign = "center";
      }
    }

    if (
      nextScrollLeft == null &&
      Number.isFinite(chargePlanViewport.pendingLeftDayOffset) &&
      metrics
    ) {
      const absoluteOffset =
        metrics.trackLeft +
        clamp(
          Number(chargePlanViewport.pendingLeftDayOffset),
          0,
          Math.max(metrics.totalDays, 0)
        ) *
          metrics.dayWidth;
      nextScrollLeft = absoluteOffset - geometry.clientLeft;
      clearChargePlanPendingViewportAnchor();
    }

    if (
      nextScrollLeft == null &&
      Number.isFinite(chargePlanViewport.leftDayOffset) &&
      metrics
    ) {
      const absoluteOffset =
        metrics.trackLeft +
        clamp(
          Number(chargePlanViewport.leftDayOffset),
          0,
          Math.max(metrics.totalDays, 0)
        ) *
          metrics.dayWidth;
      nextScrollLeft = absoluteOffset - geometry.clientLeft;
    }

    if (nextScrollLeft == null && metrics) {
      const anchorDate = parseChargePlanDateValue(state.chargePlanAnchorDate);
      const anchorDayNumber = getChargePlanUtcDayNumber(anchorDate);

      if (anchorDayNumber != null) {
        const dayOffset = clamp(
          anchorDayNumber - metrics.rangeStartDayNumber,
          0,
          Math.max(metrics.totalDays - 1, 0)
        );
        nextScrollLeft =
          metrics.trackLeft + dayOffset * metrics.dayWidth - geometry.clientLeft;
      }
    }

    if (nextScrollLeft == null) {
      nextScrollLeft = chargePlanViewport.scrollRatio * maxScrollLeft;
    }

    scrollEl.scrollLeft = clamp(nextScrollLeft, 0, maxScrollLeft);

    const leftDayOffset = getChargePlanViewportLeftDayOffset(scrollEl);
    captureChargePlanViewport(scrollEl, leftDayOffset);
    syncChargePlanVisibleDate(scrollEl, { persist: true }, boardEl);
    if (chargePlanPan) {
      chargePlanPan.scrollEl = scrollEl;
      chargePlanPan.startClientX = chargePlanPan.lastClientX;
      chargePlanPan.startScrollLeft = scrollEl.scrollLeft;
      scrollEl.classList.add("is-panning");
    }

    chargePlanViewportRestoreFrame = requestAnimationFrame(() => {
      suppressChargePlanScrollEvents = false;
      chargePlanViewportRestoreFrame = null;
    });
    return true;
  };

  if (performRestore()) {
    return;
  }

  chargePlanViewportRestoreFrame = requestAnimationFrame(() => {
    chargePlanViewportRestoreFrame = null;
    restoreChargePlanViewport(boardEl, attempt + 1);
  });
}

function getChargePlanViewportEdgeDate(scrollEl, side = "left") {
  if (!(scrollEl instanceof HTMLElement)) return "";
  const geometry = getChargePlanTimelineViewportGeometry(scrollEl);

  return getChargePlanDateValueAtContentOffset(
    scrollEl,
    side === "right"
      ? scrollEl.scrollLeft + geometry.clientLeft + geometry.viewportWidth - 1
      : scrollEl.scrollLeft + geometry.clientLeft,
    "floor"
  );
}

function shiftIsoDateValue(dateValue, dayDelta = 0) {
  const normalizedDateValue = normalizeChargePlanDateValue(dateValue);
  if (!normalizedDateValue) {
    return "";
  }

  const date = new Date(`${normalizedDateValue}T12:00:00`);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  date.setDate(date.getDate() + Number(dayDelta || 0));
  return toDateInputValue(date);
}

function getChargePlanInclusiveDaySpan(startDateValue, endDateValue) {
  const normalizedStartDate = normalizeChargePlanDateValue(startDateValue);
  const normalizedEndDate = normalizeChargePlanDateValue(endDateValue);
  if (!normalizedStartDate || !normalizedEndDate) {
    return 0;
  }

  const startDate = new Date(`${normalizedStartDate}T12:00:00`);
  const endDate = new Date(`${normalizedEndDate}T12:00:00`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
    return 0;
  }

  return Math.round((endDate.getTime() - startDate.getTime()) / 86400000) + 1;
}

function getChargePlanSyncProjectKey() {
  const selectedProject = getSelectedProject();
  if (!selectedProject) {
    return "";
  }

  return String(selectedProject.name || selectedProject.projectNumber || "").trim();
}

function getChargePlanSyncViewportSignature(viewport = {}) {
  const mode = String(viewport.mode || "").trim();
  const firstVisibleDate = String(viewport.firstVisibleDate || viewport.rangeStartDate || "").trim();
  const visibleDays = Number(viewport.visibleDays);
  const windowStartMs = parseChargePlanExactNumber(viewport.windowStartMs);
  const windowEndMs = parseChargePlanExactNumber(viewport.windowEndMs);
  const leftDayOffset = parseChargePlanExactNumber(viewport.leftDayOffset);

  return [
    mode,
    firstVisibleDate,
    Number.isFinite(visibleDays) ? visibleDays.toFixed(4) : "",
    Number.isFinite(windowStartMs) ? Math.round(windowStartMs) : "",
    Number.isFinite(windowEndMs) ? Math.round(windowEndMs) : "",
    Number.isFinite(leftDayOffset) ? leftDayOffset.toFixed(6) : "",
  ].join("|");
}

function getChargePlanSyncViewport() {
  const scrollEl = getChargePlanScrollElement(dom?.chargePlanBoard || null);
  const exactViewport = getChargePlanViewportWindow(scrollEl);
  const firstVisibleDate =
    normalizeChargePlanDateValue(getChargePlanDateValueFromTimestampMs(exactViewport?.windowStartMs)) ||
    normalizeChargePlanDateValue(getChargePlanViewportEdgeDate(scrollEl, "left")) ||
    normalizeChargePlanDateValue(state.chargePlanAnchorDate) ||
    normalizeChargePlanDateValue(getChargePlanRangeStartDate());
  const lastVisibleDate =
    normalizeChargePlanDateValue(
      getChargePlanDateValueFromTimestampMs(
        Number.isFinite(exactViewport?.windowEndMs) ? exactViewport.windowEndMs - 1 : null
      )
    ) ||
    normalizeChargePlanDateValue(getChargePlanViewportEdgeDate(scrollEl, "right")) ||
    shiftIsoDateValue(
      firstVisibleDate,
      Math.max(0, Math.round(getCurrentChargePlanVisibleDays()) - 1)
    );
  const visibleDays = Math.max(
    1,
    getChargePlanInclusiveDaySpan(firstVisibleDate, lastVisibleDate) ||
      Math.round(getCurrentChargePlanVisibleDays())
  );

  const contentStartDate =
    normalizeChargePlanDateValue(getChargePlanRangeStartDate()) || firstVisibleDate;
  const rangeStartDate = firstVisibleDate;
  const rangeEndDate = lastVisibleDate || shiftIsoDateValue(firstVisibleDate, visibleDays - 1);

  return {
    mode: String(state.chargePlanZoomMode || "month").trim() || "month",
    anchorDate: normalizeChargePlanDateValue(state.chargePlanAnchorDate) || firstVisibleDate,
    firstVisibleDate,
    visibleDays,
    rangeStartDate,
    rangeEndDate,
    contentStartDate,
    contentStartMs:
      Number.isFinite(exactViewport?.contentStartMs)
        ? Number(exactViewport.contentStartMs)
        : getChargePlanLocalDayStartMs(contentStartDate),
    leftDayOffset: Number.isFinite(exactViewport?.leftDayOffset)
      ? Number(exactViewport.leftDayOffset)
      : getChargePlanViewportLeftDayOffset(scrollEl),
    rightDayOffset: Number.isFinite(exactViewport?.rightDayOffset)
      ? Number(exactViewport.rightDayOffset)
      : null,
    exactVisibleDays: Number.isFinite(exactViewport?.visibleDaySpan)
      ? Number(exactViewport.visibleDaySpan)
      : null,
    windowStartMs:
      Number.isFinite(exactViewport?.windowStartMs) ? Number(exactViewport.windowStartMs) : null,
    windowEndMs:
      Number.isFinite(exactViewport?.windowEndMs) ? Number(exactViewport.windowEndMs) : null,
  };
}

function emitChargePlanSyncViewportChange(reason = "") {
  if (suppressChargePlanSyncEvents) {
    traceChargePlanSync("emit-suppressed", {
      reason,
      currentViewport: summarizeChargePlanViewportForTrace(getChargePlanSyncViewport()),
    });
    return;
  }

  const projectKey = getChargePlanSyncProjectKey();
  const viewport = getChargePlanSyncViewport();
  const viewportSignature = [
    projectKey,
    getChargePlanSyncViewportSignature(viewport),
  ].join("|");

  if (viewportSignature === lastChargePlanSyncViewportSignature) {
    traceChargePlanSync("emit-skipped-duplicate", {
      reason,
      projectKey,
      viewportSignature,
      viewport: summarizeChargePlanViewportForTrace(viewport),
    });
    return;
  }

  lastChargePlanSyncViewportSignature = viewportSignature;
  traceChargePlanSync("emit", {
    reason,
    projectKey,
    viewportSignature,
    viewport: summarizeChargePlanViewportForTrace(viewport),
  });

  const payload = {
    app: "gestion-depenses2",
    projectKey,
    viewport,
    meta: { reason },
  };

  chargePlanSyncListeners.forEach((listener) => {
    listener(payload);
  });
}

function syncChargePlanVisibleDate(
  scrollEl = getChargePlanScrollElement(),
  options = {},
  boardEl = dom?.chargePlanBoard || null
) {
  if (!(scrollEl instanceof HTMLElement)) {
    return "";
  }

  const firstVisibleDate = getChargePlanViewportEdgeDate(scrollEl, "left");
  if (!firstVisibleDate) {
    return "";
  }

  updateChargePlanDateTrigger(firstVisibleDate);

  if (options.persist) {
    if (firstVisibleDate !== String(state.chargePlanAnchorDate || "").trim()) {
      setState({ chargePlanAnchorDate: firstVisibleDate });
    }

    emitChargePlanSyncViewportChange("scroll");
  }

  return firstVisibleDate;
}

function clearChargePlanVisibleDateTimer() {
  if (chargePlanVisibleDateTimer == null) {
    return;
  }

  clearTimeout(chargePlanVisibleDateTimer);
  chargePlanVisibleDateTimer = null;
}

function clearChargePlanScrollSyncFrame() {
  if (chargePlanScrollSyncFrame == null) {
    pendingChargePlanScrollSync = null;
    return;
  }

  cancelAnimationFrame(chargePlanScrollSyncFrame);
  chargePlanScrollSyncFrame = null;
  pendingChargePlanScrollSync = null;
}

function scheduleChargePlanScrollSync(
  sourceScrollEl,
  boardEl = getTimelineBoardFromElement(sourceScrollEl),
  options = {}
) {
  if (!(sourceScrollEl instanceof HTMLElement)) {
    return;
  }

  pendingChargePlanScrollSync = {
    sourceScrollEl,
    boardEl,
    persistVisibleDate:
      Boolean(options.persistVisibleDate) ||
      Boolean(pendingChargePlanScrollSync?.persistVisibleDate),
  };

  if (chargePlanScrollSyncFrame != null) {
    return;
  }

  chargePlanScrollSyncFrame = requestAnimationFrame(() => {
    chargePlanScrollSyncFrame = null;

    const pendingSync = pendingChargePlanScrollSync;
    pendingChargePlanScrollSync = null;
    if (!(pendingSync?.sourceScrollEl instanceof HTMLElement)) {
      return;
    }

    const leftDayOffset = getChargePlanViewportLeftDayOffset(
      pendingSync.sourceScrollEl
    );

    captureChargePlanViewport(pendingSync.sourceScrollEl, leftDayOffset);
    syncChargePlanScrollAcrossBoards(
      pendingSync.sourceScrollEl,
      leftDayOffset
    );
    syncChargePlanVisibleDate(
      pendingSync.sourceScrollEl,
      { persist: Boolean(pendingSync.persistVisibleDate) },
      pendingSync.boardEl
    );
    maybeRebaseChargePlanVirtualTimeline(
      pendingSync.sourceScrollEl,
      pendingSync.boardEl
    );
  });
}

function clearChargePlanWheelZoomFrame() {
  if (chargePlanWheelZoomFrame == null) {
    pendingChargePlanWheelRequest = null;
    return;
  }

  cancelAnimationFrame(chargePlanWheelZoomFrame);
  chargePlanWheelZoomFrame = null;
  pendingChargePlanWheelRequest = null;
}

function scheduleChargePlanVisibleDateSync(
  scrollEl = getChargePlanScrollElement(),
  boardEl = dom?.chargePlanBoard || null
) {
  if (!(scrollEl instanceof HTMLElement)) {
    return;
  }

  clearChargePlanVisibleDateTimer();
  chargePlanVisibleDateTimer = setTimeout(() => {
    chargePlanVisibleDateTimer = null;
    syncChargePlanVisibleDate(scrollEl, { persist: true }, boardEl);
  }, 140);
}

function maybeRebaseChargePlanVirtualTimeline(
  sourceScrollEl = getChargePlanScrollElement(),
  boardEl = dom?.chargePlanBoard || null
) {
  if (!(sourceScrollEl instanceof HTMLElement)) {
    return false;
  }

  if (!(boardEl instanceof HTMLElement) || boardEl !== dom?.chargePlanBoard) {
    return false;
  }

  // Rebaser redessine toute la frise : la barre provisoire de la fenetre
  // ouverte disparaitrait et sa piste deviendrait orpheline.
  if (editingChargePlanSegment) {
    return false;
  }

  const metrics = getChargePlanTimelineMetrics(sourceScrollEl);
  const viewportWindow = getChargePlanViewportWindow(sourceScrollEl);
  if (!metrics || !viewportWindow) {
    return false;
  }

  const visibleDaySpan = Number(viewportWindow.visibleDaySpan);
  const leftDayOffset = Number(viewportWindow.leftDayOffset);
  const rightDayOffset = Number(viewportWindow.rightDayOffset);
  const edgeThresholdDays = getChargePlanVirtualScrollEdgeThreshold(
    metrics.totalDays,
    visibleDaySpan
  );
  if (
    !Number.isFinite(edgeThresholdDays) ||
    edgeThresholdDays <= 0 ||
    !Number.isFinite(leftDayOffset) ||
    !Number.isFinite(rightDayOffset)
  ) {
    return false;
  }

  const nearStart = leftDayOffset <= edgeThresholdDays;
  const nearEnd = metrics.totalDays - rightDayOffset <= edgeThresholdDays;
  if (!nearStart && !nearEnd) {
    return false;
  }

  const firstVisibleDate =
    normalizeChargePlanDateValue(
      getChargePlanDateValueFromTimestampMs(viewportWindow.windowStartMs)
    ) ||
    normalizeChargePlanDateValue(getChargePlanViewportEdgeDate(sourceScrollEl, "left"));
  if (!firstVisibleDate) {
    return false;
  }

  const nextRangeStartDate = getChargePlanWindowStartDate(
    firstVisibleDate,
    Number.isFinite(visibleDaySpan) && visibleDaySpan > 0
      ? visibleDaySpan
      : state.chargePlanVisibleDays
  );
  const currentRangeStartDate = normalizeChargePlanDateValue(getChargePlanRangeStartDate());
  if (!nextRangeStartDate || nextRangeStartDate === currentRangeStartDate) {
    return false;
  }

  if (Number.isNaN(new Date(`${firstVisibleDate}T12:00:00`).getTime())) {
    return false;
  }

  clearChargePlanVisibleDateTimer();
  setPendingChargePlanFocus(firstVisibleDate, "left");
  setChargePlanRangeStartDate(
    firstVisibleDate,
    Number.isFinite(visibleDaySpan) && visibleDaySpan > 0
      ? visibleDaySpan
      : state.chargePlanVisibleDays
  );
  setState({
    chargePlanAnchorDate: firstVisibleDate,
  });
  renderChargePlanSection();

  return true;
}

function getChargePlanZoomAnchorDate() {
  const normalizedDateValue = normalizeChargePlanDateValue(state.chargePlanAnchorDate);
  const anchorDate = normalizedDateValue
    ? new Date(`${normalizedDateValue}T12:00:00`)
    : new Date();

  return Number.isNaN(anchorDate.getTime()) ? new Date() : anchorDate;
}

function getChargePlanReferenceMonthDayCountForDate(dateValue = "") {
  const normalizedDateValue = normalizeChargePlanDateValue(dateValue);
  const anchorDate = normalizedDateValue
    ? new Date(`${normalizedDateValue}T12:00:00`)
    : getChargePlanZoomAnchorDate();

  if (Number.isNaN(anchorDate.getTime())) {
    return getChargePlanReferenceMonthDayCount();
  }

  return new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0).getDate();
}

function getChargePlanReferenceMonthDayCount() {
  return getChargePlanReferenceMonthDayCountForDate();
}

function getChargePlanVisibleDaysBounds(dateValue = "") {
  const configuredReferenceMonthDays = Number(
    APP_CONFIG.chargeTimeline.referenceMonthDays
  );
  const monthVisibleDays =
    Number.isFinite(configuredReferenceMonthDays) && configuredReferenceMonthDays > 0
      ? configuredReferenceMonthDays
      : getChargePlanReferenceMonthDayCountForDate(dateValue);
  const maxVisibleDays = Math.max(
    monthVisibleDays,
    monthVisibleDays * Math.max(1, APP_CONFIG.chargeTimeline.yearMaxVisibleMonths || 14)
  );

  return {
    monthVisibleDays,
    minVisibleDays: APP_CONFIG.chargeTimeline.minVisibleDays,
    maxVisibleDays,
    yearThreshold: monthVisibleDays * 10,
  };
}

function getChargePlanZoomModeForVisibleDays(nextVisibleDays) {
  const { monthVisibleDays, minVisibleDays, maxVisibleDays, yearThreshold } =
    getChargePlanVisibleDaysBounds();
  const visibleDays = clamp(nextVisibleDays, minVisibleDays, maxVisibleDays);

  let derivedMode = "month";
  if (visibleDays < monthVisibleDays) {
    derivedMode = "week";
  } else if (visibleDays >= yearThreshold) {
    derivedMode = "year";
  }

  return derivedMode;
}

function getChargePlanZoomScaleForVisibleDays(nextVisibleDays, zoomMode) {
  const { monthVisibleDays, minVisibleDays, maxVisibleDays } =
    getChargePlanVisibleDaysBounds();
  const visibleDays = clamp(nextVisibleDays, minVisibleDays, maxVisibleDays);

  if (zoomMode === "week") {
    return clamp(
      7 / Math.max(visibleDays, 1),
      APP_CONFIG.chargeTimeline.minZoomScale,
      APP_CONFIG.chargeTimeline.maxZoomScale
    );
  }

  if (zoomMode === "year") {
    return clamp(
      365 / Math.max(visibleDays, 1),
      APP_CONFIG.chargeTimeline.minZoomScale,
      APP_CONFIG.chargeTimeline.maxZoomScale
    );
  }

  return clamp(
    monthVisibleDays / Math.max(visibleDays, 1),
    APP_CONFIG.chargeTimeline.minZoomScale,
    APP_CONFIG.chargeTimeline.maxZoomScale
  );
}

function getChargePlanZoomStateFromVisibleDays(nextVisibleDays) {
  const { minVisibleDays, maxVisibleDays } = getChargePlanVisibleDaysBounds();
  const visibleDays = clamp(nextVisibleDays, minVisibleDays, maxVisibleDays);
  const derivedMode = getChargePlanZoomModeForVisibleDays(visibleDays);
  const derivedScale = getChargePlanZoomScaleForVisibleDays(
    visibleDays,
    derivedMode
  );

  return {
    chargePlanZoomMode: derivedMode,
    chargePlanZoomScale: derivedScale,
    chargePlanVisibleDays: visibleDays,
  };
}

function getCurrentChargePlanVisibleDays() {
  const { minVisibleDays, maxVisibleDays } = getChargePlanVisibleDaysBounds();
  return clamp(
    Number(state.chargePlanVisibleDays) || APP_CONFIG.chargeTimeline.defaultVisibleDays,
    minVisibleDays,
    maxVisibleDays
  );
}

function buildChargePlanZoomStatePatch(nextVisibleDays, options = {}) {
  const derivedZoomState = getChargePlanZoomStateFromVisibleDays(nextVisibleDays);
  if (!derivedZoomState) {
    return null;
  }

  const boardEl = options.boardEl || dom?.chargePlanBoard || null;
  const scrollEl = getChargePlanScrollElement(boardEl);
  let nextLeftDayOffset = null;

  if (scrollEl) {
    const anchorRatio =
      options.anchorClientX != null
        ? getChargePlanViewportAnchorRatio(scrollEl, options.anchorClientX)
        : 0;
    nextLeftDayOffset = getChargePlanNextLeftDayOffset(
      scrollEl,
      derivedZoomState.chargePlanVisibleDays,
      anchorRatio
    );
  }

  return {
    derivedZoomState,
    nextLeftDayOffset,
  };
}

function applyChargePlanVisibleDays(nextVisibleDays, options = {}) {
  const zoomStatePatch = buildChargePlanZoomStatePatch(nextVisibleDays, options);
  if (!zoomStatePatch) {
    return;
  }
  const { derivedZoomState, nextLeftDayOffset } = zoomStatePatch;

  if (
    derivedZoomState.chargePlanZoomMode === state.chargePlanZoomMode &&
    Math.abs(derivedZoomState.chargePlanZoomScale - state.chargePlanZoomScale) < 0.001 &&
    Math.abs(derivedZoomState.chargePlanVisibleDays - state.chargePlanVisibleDays) < 0.01
  ) {
    return;
  }

  if (Number.isFinite(nextLeftDayOffset)) {
    setPendingChargePlanLeftDayOffset(nextLeftDayOffset);
  } else {
    clearChargePlanPendingViewportAnchor();
  }

  setState(derivedZoomState);
  renderChargePlanSection();
  emitChargePlanSyncViewportChange("zoom");
}

function getChargePlanTargetVisibleDaysForMode(nextMode) {
  const { monthVisibleDays, maxVisibleDays } = getChargePlanVisibleDaysBounds();

  if (nextMode === "week") {
    return 7;
  }

  if (nextMode === "year") {
    return Math.min(maxVisibleDays, monthVisibleDays * 12);
  }

  return monthVisibleDays;
}

function setChargePlanZoomMode(nextMode, options = {}) {
  if (!Object.prototype.hasOwnProperty.call(APP_CONFIG.chargeTimeline.zoomModes, nextMode)) {
    return;
  }

  applyChargePlanVisibleDays(
    getChargePlanTargetVisibleDaysForMode(nextMode),
    options
  );
}

function adjustChargePlanZoomByFactor(factor, options = {}) {
  const safeFactor = Number(factor);
  if (!Number.isFinite(safeFactor) || safeFactor <= 0) {
    return;
  }

  applyChargePlanVisibleDays(getCurrentChargePlanVisibleDays() * safeFactor, options);
}

function normalizeChargePlanWheelDelta(deltaY, deltaMode = 0) {
  const numericDelta = Number(deltaY);
  if (!Number.isFinite(numericDelta)) {
    return 0;
  }

  if (deltaMode === 1) {
    return numericDelta * 16;
  }

  if (deltaMode === 2) {
    return numericDelta * 120;
  }

  return numericDelta;
}

function getChargePlanWheelStepDays(currentVisibleDays) {
  const stepRatio = Number(APP_CONFIG.chargeTimeline.wheelZoomStepRatio) || 0.12;
  const minStepDays = Number(APP_CONFIG.chargeTimeline.wheelZoomMinStepDays) || 1;
  const maxStepDays = Number(APP_CONFIG.chargeTimeline.wheelZoomMaxStepDays) || 21;

  return clamp(currentVisibleDays * stepRatio, minStepDays, maxStepDays);
}

function scheduleChargePlanWheelZoom(boardEl, clientX, deltaY, deltaMode = 0) {
  const normalizedDelta = normalizeChargePlanWheelDelta(deltaY, deltaMode);
  if (!Number.isFinite(normalizedDelta) || normalizedDelta === 0) {
    return;
  }

  pendingChargePlanWheelRequest = {
    boardEl,
    clientX,
    delta: clamp(
      normalizedDelta,
      -APP_CONFIG.chargeTimeline.wheelZoomMaxDeltaPerFrame,
      APP_CONFIG.chargeTimeline.wheelZoomMaxDeltaPerFrame
    ),
  };

  if (chargePlanWheelZoomFrame != null) {
    return;
  }

  const flushWheelZoom = () => {
    if (chargePlanViewportRestoreFrame != null || suppressChargePlanScrollEvents) {
      chargePlanWheelZoomFrame = requestAnimationFrame(flushWheelZoom);
      return;
    }

    chargePlanWheelZoomFrame = null;

    const request = pendingChargePlanWheelRequest;
    pendingChargePlanWheelRequest = null;
    if (!request) {
      return;
    }

    const currentVisibleDays = getCurrentChargePlanVisibleDays();
    const stepDays = getChargePlanWheelStepDays(currentVisibleDays);
    const nextVisibleDays =
      currentVisibleDays + Math.sign(request.delta) * stepDays;

    applyChargePlanVisibleDays(nextVisibleDays, {
      boardEl: request.boardEl || null,
      anchorClientX: request.clientX,
    });

    if (pendingChargePlanWheelRequest) {
      chargePlanWheelZoomFrame = requestAnimationFrame(flushWheelZoom);
    }
  };

  if (chargePlanViewportRestoreFrame == null && !suppressChargePlanScrollEvents) {
    flushWheelZoom();
    return;
  }

  chargePlanWheelZoomFrame = requestAnimationFrame(flushWheelZoom);
}

function navigateChargePlanToDate(rawDateValue) {
  const dateValue = normalizeChargePlanDateValue(rawDateValue);
  if (!dateValue) {
    return;
  }

  const targetDate = new Date(`${dateValue}T12:00:00`);
  if (Number.isNaN(targetDate.getTime())) {
    return;
  }

  setPendingChargePlanFocus(dateValue, "left");
  clearChargePlanWheelZoomFrame();
  clearChargePlanVisibleDateTimer();
  setChargePlanRangeStartDate(dateValue);
  setState({
    selectedYear: targetDate.getFullYear(),
    selectedMonth: targetDate.getMonth(),
    chargePlanAnchorDate: dateValue,
  });
  renderChargePlanSection();
  emitChargePlanSyncViewportChange("navigate");
}

function getChargePlanDatePickerElements(boardEl = dom?.chargePlanBoard || null) {
  return {
    shellEl: boardEl?.querySelector(".charge-plan-date-picker-shell") || null,
    triggerEl: boardEl?.querySelector(".charge-plan-date-trigger") || null,
    popoverEl: boardEl?.querySelector(".charge-plan-date-popover") || null,
  };
}

function getChargePlanDatePickerValue(boardEl = dom?.chargePlanBoard || null) {
  const { triggerEl } = getChargePlanDatePickerElements(boardEl);
  return String(triggerEl?.dataset?.dateValue || state.chargePlanAnchorDate || "").trim();
}

function syncChargePlanDatePickerView(dateValue = getChargePlanDatePickerValue()) {
  const pickerDate = new Date(`${String(dateValue || "").trim()}T12:00:00`);
  if (Number.isNaN(pickerDate.getTime())) {
    const now = new Date();
    chargePlanDatePickerView = {
      year: now.getFullYear(),
      month: now.getMonth(),
    };
    return chargePlanDatePickerView;
  }

  chargePlanDatePickerView = {
    year: pickerDate.getFullYear(),
    month: pickerDate.getMonth(),
  };
  return chargePlanDatePickerView;
}

function isChargePlanDatePickerOpen(boardEl = dom?.chargePlanBoard || null) {
  const { popoverEl } = getChargePlanDatePickerElements(boardEl);
  return popoverEl instanceof HTMLElement && !popoverEl.hidden;
}

function closeChargePlanDatePicker(boardEl = null) {
  if (boardEl instanceof HTMLElement) {
    hideChargePlanDatePicker(boardEl);
    return;
  }

  getTimelineBoards().forEach((timelineBoardEl) => {
    hideChargePlanDatePicker(timelineBoardEl);
  });
}

function openChargePlanDatePicker(boardEl = dom?.chargePlanBoard || null) {
  if (!(boardEl instanceof HTMLElement)) return;

  const selectedDateValue = getChargePlanDatePickerValue(boardEl);
  const view = chargePlanDatePickerView || syncChargePlanDatePickerView(selectedDateValue);
  showChargePlanDatePicker(boardEl, {
    selectedDateValue,
    visibleYear: view.year,
    visibleMonth: view.month,
  });
}

function trySetPointerCapture(target, pointerId) {
  if (!(target instanceof Element) || !Number.isInteger(pointerId)) {
    return;
  }

  if (typeof target.setPointerCapture !== "function") {
    return;
  }

  try {
    target.setPointerCapture(pointerId);
  } catch (_error) {
    // Ignore browsers that reject pointer capture on this element.
  }
}

function tryReleasePointerCapture(target, pointerId) {
  if (!(target instanceof Element) || !Number.isInteger(pointerId)) {
    return;
  }

  if (typeof target.releasePointerCapture !== "function") {
    return;
  }

  try {
    target.releasePointerCapture(pointerId);
  } catch (_error) {
    // Ignore browsers that already released the pointer capture.
  }
}

function closeChargePlanContextMenu(boardEl = null) {
  if (boardEl instanceof HTMLElement) {
    hideChargePlanContextMenu(boardEl);
    return;
  }

  getTimelineBoards().forEach((timelineBoardEl) => {
    hideChargePlanContextMenu(timelineBoardEl);
  });
}

async function handleProjectSelectionChange() {
  const selectedValue = String(dom.projectSelect.value || "").trim();
  const selectedProjectId = selectedValue ? Number(selectedValue) : null;
  clearChargePlanWheelZoomFrame();
  clearChargePlanVisibleDateTimer();
  chargePlanSegmentEditModeEnabled = false;
  planningManagementHover = null;
  setState({
    selectedProjectId: Number.isInteger(selectedProjectId) ? selectedProjectId : null,
  });

  const selectedProject = getSelectedProject();
  if (selectedProject) {
    saveSharedProjectSelection(
      selectedProject.name || selectedProject.projectNumber || "",
      selectedProject.id
    );
    syncStateToProjectStart(selectedProject);
    // Charger les 8 tables de données pour le projet sélectionné
    await loadData({ preferredProjectNumber: selectedProject.projectNumber });
  } else {
    saveSharedProjectSelection("");
    renderApp();
  }
  schedulePlanningAlertsPopupOnArrival();
  emitChargePlanSyncProjectChange("project-change");
  if (!EMBEDDED_OVERVIEW_MODE) {
    emitChargePlanSyncViewportChange("project-change");
  }
}

function findSharedProjectForActivation() {
  let sharedProjectId = null;
  try {
    const rawId = localStorage.getItem("grist.selected-project-id");
    const parsedId = Number(rawId);
    if (Number.isInteger(parsedId) && parsedId > 0) {
      sharedProjectId = parsedId;
    }
  } catch (_error) {}

  if (sharedProjectId != null) {
    const projectById = state.projects.find((project) => project.id === sharedProjectId);
    if (projectById) return projectById;
  }

  return findProjectBySharedSelection(state.projects, readSharedProjectSelection());
}

function reconcileProjectOnWidgetActivation() {
  if (projectActivationRefreshPromise) return projectActivationRefreshPromise;

  projectActivationRefreshPromise = (async () => {
    if (!dom || !state.projects.length) return false;
    // Porte fermée, la liste ne contient que les projets gérés : la recherche par
    // nom y trouverait un homonyme et changerait le projet de tous les widgets.
    if (!getManagerGate().open) return false;

    const sharedProject = findSharedProjectForActivation();
    if (!sharedProject) return false;

    if (state.selectedProjectId !== sharedProject.id) {
      dom.projectSelect.value = String(sharedProject.id);
      await handleProjectSelectionChange();
      return true;
    }

    if (!expenseDataReady && expenseDataLoadingPromise) {
      await expenseDataLoadingPromise;
    }

    if (!expenseDataReady) {
      await loadData({ preferredProjectNumber: sharedProject.projectNumber });
      return true;
    }

    if (dom.projectSelect.value !== String(sharedProject.id)) {
      renderAppPreservingScroll();
    }
    return true;
  })().catch((error) => {
    console.warn("Impossible de restaurer les donnees du projet actif :", error);
    return false;
  }).finally(() => {
    projectActivationRefreshPromise = null;
  });

  return projectActivationRefreshPromise;
}

async function handleTableInputChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;

  const selectedProject = getSelectedProject();
  if (!selectedProject) return;

  if (target.classList.contains("daily-rate")) {
    const workerId = Number(target.dataset.workerId);
    const worker =
      selectedProject.workers.find((currentWorker) => currentWorker.id === workerId) || null;
    if (!worker) return;

    const dailyRate = parseOptionalNumberInput(target.value) ?? 0;
    worker.dailyRate = dailyRate;
    await updateWorkerDailyRate(worker.id, dailyRate);
    renderAppPreservingScroll();
  }
}

function handleExpenseGraphControlChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (!target.classList.contains("expense-graph-unit-toggle-input")) return;

  const graphKind = target.dataset.graphKind === "real" ? "real" : "provisional";
  const nextDisplayMode = target.checked ? "days" : "currency";

  if (getExpenseGraphDisplayMode(graphKind) === nextDisplayMode) {
    return;
  }

  setExpenseGraphDisplayMode(graphKind, nextDisplayMode);

  const selectedProject = getSelectedProject();
  if (!selectedProject) {
    return;
  }

  renderTables(dom, selectedProject, {
    selectedYear: state.selectedYear,
    selectedMonth: state.selectedMonth,
    monthSpan: state.monthSpan,
  });
}

function handleSpendingChartControlChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (!target.classList.contains("spending-chart-bars-toggle-input")) return;

  const nextBarsFromTop = target.checked;
  if (getSpendingChartBarsFromTop() === nextBarsFromTop) {
    return;
  }

  setSpendingChartBarsFromTop(nextBarsFromTop);

  const selectedProject = getSelectedProject();
  if (!selectedProject) {
    return;
  }

  const viewState = {
    selectedYear: state.selectedYear,
    selectedMonth: state.selectedMonth,
    monthSpan: state.monthSpan,
  };

  renderSpendingChartControls(dom.spendingChartControls);
  state.spendingChart = renderSpendingChart(
    dom.spendingChartCanvas,
    state.spendingChart,
    selectedProject,
    viewState
  );
}

function handleTeamManagementSummaryToggleChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;

  if (target.classList.contains("team-summary-group-toggle-input")) {
    const nextGroupedState = target.checked;
    if (getTeamManagementSummaryGroupedByRole() === nextGroupedState) {
      return;
    }

    setTeamManagementSummaryGroupedByRole(nextGroupedState);
  } else if (target.classList.contains("team-summary-display-toggle-input")) {
    const nextDisplayMode = target.checked ? "days" : "currency";
    if (getTeamManagementSummaryDisplayMode() === nextDisplayMode) {
      return;
    }

    setTeamManagementSummaryDisplayMode(nextDisplayMode);
  } else {
    return;
  }

  const selectedProject = getSelectedProject();
  if (!selectedProject) {
    return;
  }

  renderTables(dom, selectedProject, {
    selectedYear: state.selectedYear,
    selectedMonth: state.selectedMonth,
    monthSpan: state.monthSpan,
  });
}

async function handleDeleteWorker(event) {
  const target = event.target;
  if (!(target instanceof HTMLButtonElement)) return;
  if (!target.classList.contains("delete-worker-btn")) return;

  const workerId = Number(target.dataset.workerId);
  if (!Number.isInteger(workerId)) return;

  await removeProjectWorker(workerId);
  // La personne part avec ses segments previsionnels et ses jours reels.
  const tables = APP_CONFIG.grist.tables;
  await reloadAfterLocalWrite([tables.projectTeam, tables.timeSegment, tables.timeReal]);
}

function handleChargePlanEditModeToggle(event) {
  const target =
    event.target instanceof Element
      ? event.target.closest(".charge-plan-edit-mode-toggle")
      : null;
  if (!(target instanceof HTMLButtonElement)) return;

  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(event.target);
  if (!isChargePlanSegmentEditLockApplicable(boardEl)) return;

  event.preventDefault();
  event.stopPropagation();

  chargePlanSegmentEditModeEnabled = !chargePlanSegmentEditModeEnabled;
  hideChargePlanContextMenu(boardEl);
  closeChargePlanDatePicker(boardEl);
  clearChargePlanWheelZoomFrame();

  if (!chargePlanSegmentEditModeEnabled && editingChargePlanSegment?.boardEl === boardEl) {
    resetEditChargePlanForm();
  }

  renderChargePlanSection();
}

async function handleChargePlanContextAction(event) {
  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(event.target);
  const actionButton = event.target instanceof Element
    ? event.target.closest(".charge-plan-context-action")
    : null;
  if (!(actionButton instanceof HTMLButtonElement)) return;

  event.preventDefault();
  event.stopPropagation();

  const action = actionButton.dataset.action || "";
  const menuEl = actionButton.closest(".charge-plan-context-menu");
  const segmentId = Number(
    actionButton.dataset.segmentId || menuEl?.dataset.segmentId
  );
  if (boardEl instanceof HTMLElement) {
    hideChargePlanContextMenu(boardEl);
  }

  if (!Number.isInteger(segmentId)) {
    return;
  }

  if (isChargePlanSegmentEditModeLocked(boardEl)) {
    showChargePlanEditLockedFeedback(boardEl);
    return;
  }

  if (action === "edit-segment") {
    openEditChargePlanModal(segmentId, boardEl);
    return;
  }

  if (action !== "delete-segment") {
    return;
  }

  if (boardEl instanceof HTMLElement) {
    setChargePlanFeedback(boardEl, "");
  }
  const segmentContext = findChargePlanSegmentContext(segmentId, boardEl);
  await deleteChargePlanSegment(segmentContext, boardEl);
}

function openChargePlanContextMenuForSegment(
  boardEl,
  segmentEl,
  { clientX, clientY } = {}
) {
  if (!(boardEl instanceof HTMLElement)) {
    return false;
  }

  if (isChargePlanSegmentEditModeLocked(boardEl)) {
    hideChargePlanContextMenu(boardEl);
    showChargePlanEditLockedFeedback(boardEl);
    return false;
  }

  if (!(segmentEl instanceof HTMLElement)) {
    hideChargePlanContextMenu(boardEl);
    return false;
  }

  const segmentId = Number(segmentEl.dataset.segmentId);
  if (!Number.isInteger(segmentId) || segmentId <= 0) {
    hideChargePlanContextMenu(boardEl);
    return false;
  }

  const segmentRect = segmentEl.getBoundingClientRect();
  const resolvedClientX = Number.isFinite(clientX)
    ? clientX
    : segmentRect.left + segmentRect.width / 2;
  const resolvedClientY = Number.isFinite(clientY)
    ? clientY
    : segmentRect.top + segmentRect.height / 2;

  setChargePlanFeedback(boardEl, "");
  showChargePlanContextMenu(boardEl, {
    clientX: resolvedClientX,
    clientY: resolvedClientY,
    segmentId,
  });
  return true;
}

function handleChargePlanContextMenu(event) {
  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(event.target);
  if (!(boardEl instanceof HTMLElement)) return;
  if (!(event.target instanceof Element)) return;

  const segmentEl = event.target.closest(".charge-plan-segment-bar");
  if (!(segmentEl instanceof HTMLElement)) {
    hideChargePlanContextMenu(boardEl);
    return;
  }

  event.preventDefault();
  if (isChargePlanSegmentEditModeLocked(boardEl)) {
    hideChargePlanContextMenu(boardEl);
    showChargePlanEditLockedFeedback(boardEl);
    return;
  }

  openChargePlanContextMenuForSegment(boardEl, segmentEl, {
    clientX: event.clientX,
    clientY: event.clientY,
  });
}

// Surlignage du mois survole : depuis la disparition du glisser-creer, c'est ce
// qui rend visible l'unite de creation (un clic = un mois entier).
function updateChargePlanMonthHover(trackEl, clientX) {
  const hoverEl = trackEl?.querySelector(".charge-plan-month-hover");
  if (!(hoverEl instanceof HTMLElement)) return;

  const offsetX = clientX - trackEl.getBoundingClientRect().left;
  const currentLeft = Number(hoverEl.dataset.leftPx);
  const currentWidth = Number(hoverEl.dataset.widthPx);
  // Toujours dans le mois deja surligne : on ne rebalaye pas les creneaux, ce
  // handler passe a chaque mouvement de souris.
  if (
    !hoverEl.hidden &&
    Number.isFinite(currentLeft) &&
    Number.isFinite(currentWidth) &&
    offsetX >= currentLeft &&
    offsetX < currentLeft + currentWidth
  ) {
    return;
  }

  const slotIndex = getChargePlanSlotIndexAtClientX(trackEl, clientX);
  const monthKey = resolveClickedMonthKey(
    computeChargePlanSelectionFromSlotIndexes(trackEl, slotIndex, slotIndex)
  );
  const geometry = monthKey ? getChargePlanMonthGeometry(trackEl, monthKey) : null;
  if (!geometry) {
    hoverEl.hidden = true;
    return;
  }

  hoverEl.hidden = false;
  hoverEl.style.left = `${geometry.leftPx}px`;
  hoverEl.style.width = `${geometry.widthPx}px`;
  hoverEl.dataset.leftPx = String(geometry.leftPx);
  hoverEl.dataset.widthPx = String(geometry.widthPx);
}

function clearChargePlanMonthHover(boardEl, exceptTrackEl = null) {
  if (!(boardEl instanceof HTMLElement)) return;

  boardEl.querySelectorAll(".charge-plan-month-hover").forEach((hoverEl) => {
    if (!(hoverEl instanceof HTMLElement)) return;
    if (exceptTrackEl && hoverEl.parentElement === exceptTrackEl) return;
    hoverEl.hidden = true;
  });
}

function handleChargePlanTrackHover(event) {
  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(event.target);
  if (!(boardEl instanceof HTMLElement)) return;
  if (!(event.target instanceof Element)) return;

  const trackEl = event.target.closest(".charge-plan-track");
  const isHoverable =
    trackEl instanceof HTMLElement &&
    !trackEl.classList.contains("charge-plan-track--readonly") &&
    !chargePlanPan &&
    !editingChargePlanSegment &&
    !isChargePlanSegmentEditModeLocked(boardEl);

  clearChargePlanMonthHover(boardEl, isHoverable ? trackEl : null);
  if (isHoverable) {
    updateChargePlanMonthHover(trackEl, event.clientX);
  }
}

function handleChargePlanSegmentMouseOver(event) {
  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(event.target);
  if (!(boardEl instanceof HTMLElement)) return;
  if (!(event.target instanceof Element)) return;

  const segmentEl = event.target.closest(".charge-plan-segment-bar");
  if (!(segmentEl instanceof HTMLElement)) {
    return;
  }

  const relatedTarget =
    event.relatedTarget instanceof Node ? event.relatedTarget : null;
  if (relatedTarget && segmentEl.contains(relatedTarget)) {
    return;
  }

  updatePlanningManagementHoverFromSegment(segmentEl, boardEl);
}

function handleChargePlanSegmentMouseOut(event) {
  if (!(event.target instanceof Element)) return;

  const segmentEl = event.target.closest(".charge-plan-segment-bar");
  if (!(segmentEl instanceof HTMLElement)) {
    return;
  }

  const relatedTarget =
    event.relatedTarget instanceof Node ? event.relatedTarget : null;
  if (relatedTarget && segmentEl.contains(relatedTarget)) {
    return;
  }

  clearPlanningManagementHover();
}

function handleChargePlanHeaderWheel(event) {
  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(event.target);
  if (!(boardEl instanceof HTMLElement)) return;
  if (!(event.target instanceof Element)) return;
  if (!isChargePlanWheelZoomZone(event.target)) return;

  const headerTrack = event.target.closest(".charge-plan-header-track");
  if (!(headerTrack instanceof HTMLElement)) return;
  if (chargePlanPan) return;
  event.preventDefault();

  hideChargePlanContextMenu(boardEl);
  closeChargePlanDatePicker(boardEl);
  scheduleChargePlanWheelZoom(boardEl, event.clientX, event.deltaY, event.deltaMode);
}

function handleChargePlanZoomButtonClick(event) {
  const target = event.target;
  if (!(target instanceof HTMLButtonElement)) return;
  if (!target.classList.contains("charge-plan-zoom-btn")) return;

  const nextZoomMode = target.dataset.chargePlanZoom || "";
  if (!nextZoomMode) {
    return;
  }

  closeChargePlanContextMenu();
  closeChargePlanDatePicker();
  clearChargePlanWheelZoomFrame();
  setChargePlanZoomMode(nextZoomMode);
}

function handleChargePlanDateControls(event) {
  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(event.target);
  if (!(boardEl instanceof HTMLElement)) return;
  const target = event.target;
  if (!(target instanceof Element)) return;

  const todayButton = target.closest(".charge-plan-date-jump-btn");
  if (todayButton instanceof HTMLButtonElement) {
    event.stopPropagation();
    closeChargePlanContextMenu();
    closeChargePlanDatePicker();
    clearChargePlanWheelZoomFrame();
    navigateChargePlanToDate(getTodayDateValueInTimeZone());
    return;
  }

  const dateTrigger = target.closest(".charge-plan-date-trigger");
  if (dateTrigger instanceof HTMLButtonElement) {
    event.stopPropagation();
    closeChargePlanContextMenu();

    if (isChargePlanDatePickerOpen(boardEl)) {
      closeChargePlanDatePicker(boardEl);
      return;
    }

    syncChargePlanDatePickerView(dateTrigger.dataset.dateValue || state.chargePlanAnchorDate);
    closeChargePlanDatePicker();
    openChargePlanDatePicker(boardEl);
    return;
  }

  const datePickerNav = target.closest(".charge-plan-date-picker-nav");
  if (datePickerNav instanceof HTMLButtonElement) {
    event.stopPropagation();
    closeChargePlanContextMenu();

    const monthDelta = Number(datePickerNav.dataset.monthDelta);
    if (!Number.isInteger(monthDelta)) {
      return;
    }

    const currentView = chargePlanDatePickerView || syncChargePlanDatePickerView();
    const nextMonthDate = new Date(currentView.year, currentView.month, 1, 12);
    nextMonthDate.setMonth(nextMonthDate.getMonth() + monthDelta);
    chargePlanDatePickerView = {
      year: nextMonthDate.getFullYear(),
      month: nextMonthDate.getMonth(),
    };
    openChargePlanDatePicker(boardEl);
    return;
  }

  const monthSelect = target.closest(".charge-plan-date-picker-month-select");
  if (monthSelect instanceof HTMLSelectElement) {
    event.stopPropagation();
    return;
  }

  const yearSelect = target.closest(".charge-plan-date-picker-year-select");
  if (yearSelect instanceof HTMLSelectElement) {
    event.stopPropagation();
    return;
  }

  closeChargePlanContextMenu();
  const dayButton = target.closest(".charge-plan-date-picker-day");
  if (!(dayButton instanceof HTMLButtonElement)) {
    return;
  }

  event.stopPropagation();

  const dateValue = String(dayButton.dataset.dateValue || "").trim();
  if (!dateValue) {
    return;
  }

  const selectedDate = new Date(`${dateValue}T12:00:00`);
  if (!Number.isNaN(selectedDate.getTime())) {
    chargePlanDatePickerView = {
      year: selectedDate.getFullYear(),
      month: selectedDate.getMonth(),
    };
  }

  closeChargePlanDatePicker();
  navigateChargePlanToDate(dateValue);
}

function handleChargePlanDatePickerChange(event) {
  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(event.target);
  if (!(boardEl instanceof HTMLElement)) return;
  const target = event.target;
  if (!(target instanceof Element)) return;

  const monthSelect = target.closest(".charge-plan-date-picker-month-select");
  const yearSelect = target.closest(".charge-plan-date-picker-year-select");
  if (
    !(monthSelect instanceof HTMLSelectElement) &&
    !(yearSelect instanceof HTMLSelectElement)
  ) {
    return;
  }

  const currentView = chargePlanDatePickerView || syncChargePlanDatePickerView();
  const nextMonth =
    monthSelect instanceof HTMLSelectElement
      ? Number(monthSelect.value)
      : currentView.month;
  const nextYear =
    yearSelect instanceof HTMLSelectElement
      ? Number(yearSelect.value)
      : currentView.year;

  if (!Number.isInteger(nextMonth) || !Number.isInteger(nextYear)) {
    return;
  }

  chargePlanDatePickerView = {
    year: nextYear,
    month: nextMonth,
  };
  openChargePlanDatePicker(boardEl);
}

function handleChargePlanPointerDown(event) {
  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(event.target);
  if (!(boardEl instanceof HTMLElement)) return;
  if (!(event.target instanceof Element)) return;
  if (event.button !== 0) return;
  clearChargePlanWheelZoomFrame();
  if (event.target.closest(".charge-plan-context-menu")) return;
  if (event.target.closest(".charge-plan-date-picker-shell")) {
    hideChargePlanContextMenu(boardEl);
    return;
  }

  const headerTrack = event.target.closest(".charge-plan-header-track");
  if (headerTrack instanceof HTMLElement) {
    const scrollEl = headerTrack.closest(".charge-plan-scroll");
    if (!(scrollEl instanceof HTMLElement)) return;

    event.preventDefault();
    hideChargePlanContextMenu(boardEl);
    closeChargePlanDatePicker(boardEl);
    chargePlanPan = {
      boardEl,
      scrollEl,
      startClientX: event.clientX,
      startScrollLeft: scrollEl.scrollLeft,
      lastClientX: event.clientX,
      pointerId: event.pointerId,
    };
    trySetPointerCapture(scrollEl, event.pointerId);
    scrollEl.classList.add("is-panning");
    return;
  }

  const trackEl = event.target.closest(".charge-plan-track");
  const segmentEl = event.target.closest(".charge-plan-segment-bar");
  if (isChargePlanSegmentEditModeLocked(boardEl) && (trackEl || segmentEl)) {
    event.preventDefault();
    hideChargePlanContextMenu(boardEl);
    closeChargePlanDatePicker(boardEl);
    showChargePlanEditLockedFeedback(boardEl);
    return;
  }

  hideChargePlanContextMenu(boardEl);
  closeChargePlanDatePicker(boardEl);

  if (!trackEl || trackEl.classList.contains("charge-plan-track--readonly")) return;

  event.preventDefault();
  // La fenetre va couvrir la frise : le surlignage n'aurait plus de sens et
  // resterait fige tant qu'aucun mouvement de souris ne revient sur la piste.
  clearChargePlanMonthHover(boardEl);

  const slotIndex = getChargePlanSlotIndexAtClientX(trackEl, event.clientX);
  const selection = computeChargePlanSelectionFromSlotIndexes(trackEl, slotIndex, slotIndex);
  const monthKey = resolveClickedMonthKey(selection);
  if (!monthKey) return;

  const workerId = Number(trackEl.dataset.workerId);
  if (!Number.isInteger(workerId)) return;

  setChargePlanFeedback(boardEl, "");

  // Un segment = un mois : le mois deja occupe s'edite, il ne se double pas.
  // La barre reellement sous le curseur prime sur la premiere barre du mois —
  // sinon, avec des doublons legacy empiles, on editerait toujours celle du haut.
  const monthBar = trackEl.querySelector(
    `.charge-plan-segment-bar[data-month-key="${monthKey}"]`
  );
  const intent = resolveChargePlanClickIntent({
    monthKey,
    clickedSegmentId:
      segmentEl instanceof HTMLElement ? segmentEl.dataset.segmentId : null,
    monthSegmentId: monthBar instanceof HTMLElement ? monthBar.dataset.segmentId : null,
  });

  if (intent.action === "edit") {
    openEditChargePlanModal(intent.segmentId, boardEl);
    return;
  }

  if (intent.action === "pending") {
    // Segment optimiste : son id Grist n'est pas encore connu, l'editer
    // ecrirait sur un identifiant negatif.
    setChargePlanFeedback(
      boardEl,
      "Segment en cours d'enregistrement, reessayez dans un instant."
    );
    return;
  }

  if (intent.action !== "create") return;

  openCreateChargePlanModal({ workerId, monthKey, boardEl, trackEl });
}

function handleChargePlanPointerMove(event) {
  if (chargePlanPan) {
    chargePlanPan.lastClientX = event.clientX;
    const deltaX = event.clientX - chargePlanPan.startClientX;
    chargePlanPan.scrollEl.scrollLeft = chargePlanPan.startScrollLeft - deltaX;
    scheduleChargePlanScrollSync(chargePlanPan.scrollEl, chargePlanPan.boardEl);
  }
}

async function handleChargePlanPointerUp() {
  if (!chargePlanPan) return;

  chargePlanPan.scrollEl.classList.remove("is-panning");
  tryReleasePointerCapture(chargePlanPan.scrollEl, chargePlanPan.pointerId);
  scheduleChargePlanScrollSync(chargePlanPan.scrollEl, chargePlanPan.boardEl, {
    persistVisibleDate: true,
  });
  chargePlanPan = null;
}

function handleChargePlanScroll(event) {
  const target = event.target;
  const boardEl =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : getTimelineBoardFromElement(target);
  if (!(target instanceof HTMLElement)) return;
  if (!target.classList.contains("charge-plan-scroll")) return;
  if (suppressChargePlanScrollEvents) return;

  scheduleChargePlanScrollSync(target, boardEl);
  scheduleChargePlanVisibleDateSync(target, boardEl);
}

function bindEvents() {
  dom.projectSelect.addEventListener("change", handleProjectSelectionChange);

  dom.addBudgetLineBtn.addEventListener("click", () => {
    const chapter = dom.budgetChapterInput.value.trim();
    const amount = parseOptionalNumberInput(dom.budgetAmountInput.value);
    if (!chapter || amount == null) return;

    setState({
      newProjectBudgetLines: [
        ...state.newProjectBudgetLines,
        {
          chapter,
          amount,
        },
      ],
    });

    dom.budgetChapterInput.value = "";
    dom.budgetAmountInput.value = "";
    renderBudgetPreview(dom.budgetLinesContainer, state.newProjectBudgetLines);
  });

  dom.saveProjectBtn.addEventListener("click", async () => {
    await handleProjectSave();
  });

  dom.editBudgetBtn.addEventListener("click", () => {
    const selectedProject = getSelectedProject();
    if (!selectedProject) return;

    setState({
      editingBudgetLines: cloneBudgetLines(selectedProject.budgetLines),
    });
    editingBudgetBaseline = describeBudgetLines(selectedProject);
    resetBudgetLineEditor();
    setEditBudgetFeedback("");
    renderEditingBudgetLines();
    openModal(dom.editBudgetModal);
  });

  dom.editBudgetLinesContainer.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;

    const index = Number(target.dataset.index);
    if (!Number.isInteger(index)) return;

    if (target.classList.contains("modify-budget-line-btn")) {
      if (editingBudgetLineIndex === index) {
        resetBudgetLineEditor();
        renderEditingBudgetLines();
        return;
      }

      startBudgetLineEditor(index);
      return;
    }

    if (!target.classList.contains("delete-budget-line-btn")) return;

    const nextLines = [...state.editingBudgetLines];
    nextLines.splice(index, 1);
    setState({ editingBudgetLines: nextLines });
    resetBudgetLineEditor();
    renderEditingBudgetLines();
  });

  dom.editBudgetLinesContainer.addEventListener("dragstart", (event) => {
    if (
      event.target instanceof Element &&
      event.target.closest("button")
    ) {
      event.preventDefault();
      return;
    }

    const rowEl = getBudgetEditRowFromEventTarget(event.target);
    if (!(rowEl instanceof HTMLElement) || !(event.dataTransfer instanceof DataTransfer)) {
      return;
    }

    const sourceIndex = Number(rowEl.dataset.index);
    if (!Number.isInteger(sourceIndex)) {
      return;
    }

    budgetLineDragState.sourceIndex = sourceIndex;
    budgetLineDragState.targetIndex = sourceIndex;
    budgetLineDragState.position = "after";
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(sourceIndex));
    updateBudgetLineDropIndicators();
  });

  dom.editBudgetLinesContainer.addEventListener("dragover", (event) => {
    if (!Number.isInteger(budgetLineDragState.sourceIndex)) {
      return;
    }

    event.preventDefault();

    const rowEl = getBudgetEditRowFromEventTarget(event.target);
    if (!(rowEl instanceof HTMLElement)) {
      const lastIndex = state.editingBudgetLines.length - 1;
      if (lastIndex >= 0) {
        budgetLineDragState.targetIndex = lastIndex;
        budgetLineDragState.position = "after";
        updateBudgetLineDropIndicators();
      }
      return;
    }

    const targetIndex = Number(rowEl.dataset.index);
    if (!Number.isInteger(targetIndex)) {
      return;
    }

    const rowRect = rowEl.getBoundingClientRect();
    budgetLineDragState.targetIndex = targetIndex;
    budgetLineDragState.position =
      event.clientY < rowRect.top + rowRect.height / 2 ? "before" : "after";
    updateBudgetLineDropIndicators();
  });

  dom.editBudgetLinesContainer.addEventListener("drop", (event) => {
    if (!Number.isInteger(budgetLineDragState.sourceIndex)) {
      return;
    }

    event.preventDefault();
    commitBudgetLineDrop();
  });

  dom.editBudgetLinesContainer.addEventListener("dragend", () => {
    resetBudgetLineDragState();
  });

  dom.addEditBudgetLineBtn.addEventListener("click", () => {
    const chapter = dom.editBudgetChapterInput.value.trim();
    const amount = parseOptionalNumberInput(dom.editBudgetAmountInput.value);
    if (!chapter || amount == null) return;

    if (Number.isInteger(editingBudgetLineIndex)) {
      const nextLines = [...state.editingBudgetLines];
      if (!nextLines[editingBudgetLineIndex]) {
        resetBudgetLineEditor();
        renderEditingBudgetLines();
        return;
      }

      nextLines[editingBudgetLineIndex] = {
        ...nextLines[editingBudgetLineIndex],
        chapter,
        amount,
      };

      setState({ editingBudgetLines: nextLines });
    } else {
      setState({
        editingBudgetLines: [
          ...state.editingBudgetLines,
          {
            chapter,
            amount,
          },
        ],
      });
    }

    resetBudgetLineEditor();
    renderEditingBudgetLines();
    dom.editBudgetChapterInput.focus();
  });

  dom.saveEditedBudgetBtn.addEventListener("click", async () => {
    // Un rafraichissement peut etre arrive quelques millisecondes avant le clic :
    // on le laisse finir avant de comparer, sinon la garde compare a du perime.
    if (expenseDataLoadingPromise) {
      try {
        await expenseDataLoadingPromise;
      } catch (_error) {
        // L'echec est deja signale par le chargement lui-meme.
      }
    }
    const selectedProject = getSelectedProject();
    if (!selectedProject) return;

    if (editingBudgetBaseline && describeBudgetLines(selectedProject) !== editingBudgetBaseline) {
      // Enregistrer supprimerait les lignes actuelles pour recreer une photo
      // perimee : la modification faite ailleurs disparaitrait en silence.
      setEditBudgetFeedback(
        "Le budget a été modifié ailleurs depuis l'ouverture. Les valeurs à jour sont réaffichées : vérifiez-les avant d'enregistrer."
      );
      setState({ editingBudgetLines: cloneBudgetLines(selectedProject.budgetLines) });
      editingBudgetBaseline = describeBudgetLines(selectedProject);
      resetBudgetLineEditor();
      renderEditingBudgetLines();
      return;
    }

    try {
      await saveBudgetChanges(selectedProject, state.editingBudgetLines);
    } catch (error) {
      // Sans ce filet, l'echec ne se voyait nulle part : la modale restait ouverte,
      // muette, et l'utilisateur croyait a un bouton mort.
      console.error("Enregistrement du budget impossible :", error);
      setEditBudgetFeedback(`Enregistrement impossible : ${error?.message || "erreur inconnue"}`);
      return;
    }
    resetEditBudgetForm();
    await reloadAfterLocalWrite([APP_CONFIG.grist.tables.budget]);
  });

  dom.cancelEditBudgetBtn.addEventListener("click", () => {
    resetEditBudgetForm();
  });

  dom.planningAlertsCloseBtn.addEventListener("click", () => {
    closePlanningAlertsPopup();
  });

  dom.planningAlertsModal.addEventListener("click", (event) => {
    if (event.target === dom.planningAlertsModal) {
      closePlanningAlertsPopup();
    }
  });

  dom.editBudgetModal.addEventListener("click", (event) => {
    if (event.target === dom.editBudgetModal) {
      resetEditBudgetForm();
    }
  });

  dom.saveEditSegmentBtn.addEventListener("click", () => {
    // Jeton capture ici : un rejet tardif n'a plus rien a dire de ce que
    // l'utilisateur saisit dans une fenetre entre-temps rouverte.
    const submitToken = chargePlanEditSession.current();
    saveEditedChargePlanSegment().catch((error) => {
      console.error("Erreur modification segment :", error);
      if (!chargePlanEditSession.owns(submitToken)) {
        return;
      }
      setEditChargePlanFeedback("Une erreur est survenue pendant la modification du segment.");
    });
  });

  dom.cancelEditSegmentBtn.addEventListener("click", () => {
    resetEditChargePlanForm();
  });

  dom.editSegmentModal.addEventListener("click", (event) => {
    if (event.target === dom.editSegmentModal) {
      resetEditChargePlanForm();
    }
  });

  [dom.editSegmentEffectifInput].forEach((fieldEl) => {
    // Le message d'ecriture bloquee doit survivre a la saisie : il est la seule
    // explication de l'etat, et l'utilisateur ne peut de toute facon plus valider.
    const handleEditSegmentFieldChange = () => {
      if (!chargePlanSaveLock.isStalled()) {
        setEditChargePlanFeedback("");
      }
      syncEditChargePlanDerivedValues();
    };
    fieldEl.addEventListener("input", handleEditSegmentFieldChange);
    fieldEl.addEventListener("change", handleEditSegmentFieldChange);
  });

  dom.addWorkerBtn.addEventListener("click", () => {
    const shouldShow = dom.addWorkerForm.hidden;
    toggleElement(dom.addWorkerForm, shouldShow);
  });

  dom.saveWorkerBtn.addEventListener("click", async () => {
    await handleWorkerSave();
  });

  dom.expenseBoard.addEventListener("change", handleExpenseGraphControlChange);
  dom.expenseBoard.addEventListener("change", handleTableInputChange);
  dom.realExpenseBoard.addEventListener("change", handleExpenseGraphControlChange);
  dom.spendingChartControls.addEventListener("change", handleSpendingChartControlChange);
  dom.planManagementBoard.addEventListener("click", handlePlanningManagementControlClick);
  dom.planManagementBoard.addEventListener("change", handlePlanningManagementControlChange);
  document.addEventListener("pointerdown", (event) => {
    if (!planningManagementMonthPickerOpen) {
      return;
    }

    if (!(dom?.planManagementBoard instanceof HTMLElement)) {
      planningManagementMonthPickerOpen = false;
      return;
    }

    const target = event.target;
    if (target instanceof Node && dom.planManagementBoard.contains(target)) {
      return;
    }

    planningManagementMonthPickerOpen = false;
    renderPlanningManagementSection();
  });
  dom.teamManagementRates.addEventListener("change", handleTeamManagementSummaryToggleChange);
  dom.teamManagementRates.addEventListener("change", handleTableInputChange);
  dom.teamManagementRates.addEventListener("click", handleDeleteWorker);
  const timelineBoards = [dom.chargePlanBoard];

  timelineBoards.forEach((boardEl) => {
    boardEl.addEventListener("click", handleDeleteWorker);
    boardEl.addEventListener("click", handleChargePlanEditModeToggle);
    boardEl.addEventListener("click", handleChargePlanZoomButtonClick);
    boardEl.addEventListener("click", handleChargePlanDateControls);
    boardEl.addEventListener("click", (event) => {
      handleChargePlanContextAction(event).catch((error) => {
        console.error("Erreur action menu timeline :", error);
      });
    });
    boardEl.addEventListener("change", handleChargePlanDatePickerChange);
    boardEl.addEventListener("pointerup", (event) => {
      handleChargePlanContextAction(event).catch((error) => {
        console.error("Erreur action menu timeline :", error);
      });
    });
    boardEl.addEventListener("contextmenu", handleChargePlanContextMenu);
    boardEl.addEventListener("wheel", handleChargePlanHeaderWheel, {
      passive: false,
    });
    boardEl.addEventListener("scroll", handleChargePlanScroll, true);
    boardEl.addEventListener("pointerdown", handleChargePlanPointerDown);
    boardEl.addEventListener("pointermove", handleChargePlanTrackHover);
    boardEl.addEventListener("pointerleave", () => {
      clearChargePlanMonthHover(boardEl);
    });
  });
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) {
      closeChargePlanContextMenu();
      return;
    }

    const eventPath =
      typeof event.composedPath === "function" ? event.composedPath() : [];
    const clickedInsideContextMenu =
      event.target.closest(".charge-plan-context-menu") ||
      eventPath.some(
        (node) =>
          node instanceof Element && node.classList.contains("charge-plan-context-menu")
      );
    if (clickedInsideContextMenu) {
      return;
    }

    const clickedInsideDatePicker =
      event.target.closest(".charge-plan-date-picker-shell") ||
      eventPath.some(
        (node) =>
          node instanceof Element && node.classList.contains("charge-plan-date-picker-shell")
      );
    if (clickedInsideDatePicker) {
      return;
    }

    closeChargePlanContextMenu();
    closeChargePlanDatePicker();
  });
  window.addEventListener(
    "scroll",
    () => {
      // Chaque defilement de la frise passe ici. Rien d'ouvert, rien a fermer :
      // ne pas chercher ni reecrire le menu, ni relire le style de la frise.
      if (!hasOpenChargePlanOverlay()) return;
      closeChargePlanContextMenu();
      closeChargePlanDatePicker();
    },
    true
  );
  // Retour sur le widget : seul le projet partage est reconcilie. L'alerte des
  // retards ne se rouvre pas (cf. schedulePlanningAlertsPopupOnFirstVisibility).
  window.addEventListener("pageshow", () => {
    void reconcileProjectOnWidgetActivation();
  });
  window.addEventListener("focus", () => {
    void reconcileProjectOnWidgetActivation();
  });
  window.addEventListener("pointermove", handleChargePlanPointerMove);
  window.addEventListener("pointerup", () => {
    clearChargePlanScrollSyncFrame();
    handleChargePlanPointerUp().catch((error) => {
      console.error("Erreur sauvegarde timeline :", error);
    });
  });
  window.addEventListener("pointercancel", () => {
    clearChargePlanScrollSyncFrame();
    clearChargePlanVisibleDateTimer();
    clearChargePlanWheelZoomFrame();
    if (chargePlanPan) {
      chargePlanPan.scrollEl.classList.remove("is-panning");
      tryReleasePointerCapture(chargePlanPan.scrollEl, chargePlanPan.pointerId);
      scheduleChargePlanScrollSync(chargePlanPan.scrollEl, chargePlanPan.boardEl, {
        persistVisibleDate: true,
      });
      chargePlanPan = null;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;

    if (!dom.planningAlertsModal.hidden) {
      closePlanningAlertsPopup();
      return;
    }

    // Echap ferme la fenetre du segment : rien n'est ecrit, la barre provisoire
    // s'efface avec elle.
    if (editingChargePlanSegment) {
      resetEditChargePlanForm();
      return;
    }

    if (!dom.editBudgetModal.hidden) {
      resetEditBudgetForm();
    }
  });
}

// Une seule fois, avant le premier graphique : chaque animation de Chart.js
// demarre a la premiere image libre au lieu de s'ecouler pendant le rendu
// (cf. ui/chartAnimationStart.js). L'animation elle-meme est gardee.
function installChartAnimationStart() {
  const ChartCtor = globalThis.Chart;
  if (typeof ChartCtor?.register !== "function" || chartAnimationStartInstalled) return;
  ChartCtor.register(createDeferredFirstAnimationPlugin());
  chartAnimationStartInstalled = true;
}

export async function bootstrap() {
  dom = assertDomRefs(getDomRefs());
  installChartAnimationStart();
  applyEmbeddedPlanningSyncMode();
  toggleElement(dom.addProjectForm, false);
  toggleElement(dom.addWorkerForm, false);
  closeModal(dom.editBudgetModal);
  closePlanningAlertsPopup();

  initGrist();
  bindEvents();
  bindExpenseServiceRefresh();
  bindManagerGateRefresh();
  // Chargement initial : uniquement la table Projets pour peupler le sélecteur.
  // Les 8 tables de données sont chargées par loadData() après sélection d'un projet.
  await initProjectDropdown();
  chargePlanSyncApiReady = true;
  schedulePlanningAlertsPopupOnFirstVisibility();
}

function exposeChargePlanSyncApi() {
  if (typeof window === "undefined") {
    return;
  }

  window.__gestionDepenses2PlanningSyncApi = {
    get isReady() {
      return chargePlanSyncApiReady;
    },
    listProjects() {
      return state.projects.map((project) => String(project?.name || project?.projectNumber || "").trim());
    },
    getSelectedProject() {
      return getChargePlanSyncProjectKey();
    },
    setSelectedProject(projectKey = "") {
      return setSelectedProjectForPlanningSync(projectKey);
    },
    getViewportBounds(viewport = {}) {
      const referenceDateValue =
        normalizeChargePlanDateValue(viewport.firstVisibleDate) ||
        normalizeChargePlanDateValue(viewport.anchorDate) ||
        normalizeChargePlanDateValue(viewport.rangeStartDate) ||
        "";
      return getChargePlanVisibleDaysBounds(referenceDateValue);
    },
    getProjectDateBounds() {
      const selectedProject = getSelectedProject();
      return selectedProject ? getProjectDateBounds(selectedProject) : null;
    },
    getViewport() {
      return getChargePlanSyncViewport();
    },
    applyViewport(viewport = {}) {
      return applyChargePlanSyncViewport(viewport);
    },
    nudgeViewportByPixels(pixelDelta = 0) {
      const scrollEl = getChargePlanScrollElement(dom?.chargePlanBoard || null);
      const delta = Number(pixelDelta);
      if (!(scrollEl instanceof HTMLElement) || !Number.isFinite(delta) || Math.abs(delta) < 0.1) {
        return false;
      }

      const suppressionToken = beginChargePlanSyncSuppression();
      suppressChargePlanScrollEvents = true;

      try {
        const maxScrollLeft = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
        scrollEl.scrollLeft = clamp(scrollEl.scrollLeft + delta, 0, maxScrollLeft);
        const leftDayOffset = getChargePlanViewportLeftDayOffset(scrollEl);
        captureChargePlanViewport(scrollEl, leftDayOffset);
        syncChargePlanVisibleDate(scrollEl, { persist: false }, dom?.chargePlanBoard || null);
      } finally {
        requestAnimationFrame(() => {
          suppressChargePlanScrollEvents = false;
          finishChargePlanSyncSuppression(suppressionToken);
        });
      }

      return true;
    },
    subscribeViewportChange(listener) {
      if (typeof listener !== "function") {
        return () => {};
      }

      chargePlanSyncListeners.add(listener);
      return () => {
        chargePlanSyncListeners.delete(listener);
      };
    },
    subscribeProjectChange(listener) {
      if (typeof listener !== "function") {
        return () => {};
      }

      chargePlanProjectChangeListeners.add(listener);
      return () => {
        chargePlanProjectChangeListeners.delete(listener);
      };
    },
  };
}

exposeChargePlanSyncApi();

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    bootstrap().catch((error) => {
      console.error("Erreur initialisation gestion-depenses2 :", error);
    });
  });
}

// Synchronisation inter-widgets : réagit quand un autre widget change le projet sélectionné
(function () {
  if (window.__lpStorageSyncAdded_gestionDepenses2) return;
  window.__lpStorageSyncAdded_gestionDepenses2 = true;
  window.addEventListener('storage', function (event) {
    var dropdown = document.getElementById('project-select');
    if (!dropdown) return;
    // Priorité : synchronisation par ID canonique (les options ont value=ID dans ce widget)
    if (event.key === 'grist.selected-project-id' && event.newValue) {
      var idStr = String(event.newValue).trim();
      var match = Array.from(dropdown.options).find(function (o) { return String(o.value) === idStr; });
      if (match && dropdown.value !== match.value) {
        dropdown.value = match.value;
        dropdown.dispatchEvent(new Event('change'));
      }
      return;
    }
    // Compatibilité : synchronisation par nom — tenter de retrouver l'ID dans l'état interne
    if (event.key !== 'grist.selected-project' || !event.newValue) return;
    // Si grist.selected-project-id est déjà défini, la synchro ID aura déjà été traitée.
    try {
      if (localStorage.getItem('grist.selected-project-id')) return;
    } catch (_e) {}
    // Résoudre le nom via findProjectBySharedSelection si disponible
    if (typeof findProjectBySharedSelection === 'function' && Array.isArray(window.__depenses2Projects)) {
      var found = findProjectBySharedSelection(window.__depenses2Projects, String(event.newValue).trim());
      if (found) {
        var match = Array.from(dropdown.options).find(function (o) { return String(o.value) === String(found.id); });
        if (match && dropdown.value !== match.value) {
          dropdown.value = match.value;
          dropdown.dispatchEvent(new Event('change'));
        }
      }
    }
  });
})();
