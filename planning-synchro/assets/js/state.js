// Small in-memory app state + localStorage persistence for planning-synchro.
//
// `state` holds the registry of projects (fetched from Projets2), the
// currently selected project object ({id,name,number}) and the last
// canonical shared viewport applied by sync/controller.js.
//
// loadPersistedViewport()/persistViewport() are guarded for Node
// (`typeof localStorage === "undefined"`) so this module imports AND runs
// cleanly outside a browser (harmless if some future test imports it), same
// pattern as services/projectRegistry.js's readSharedSelection/
// writeSharedSelection.

import { APP_CONFIG } from "./config.js";

export const state = {
  registry: [],
  selectedProject: null,
  viewport: null,
};

// Returns the FULL persisted record `{ viewport, projectId, projectName }`
// (or `null`), NOT just the bare viewport: callers must be able to check the
// stored `projectId` so a persisted window is only ever reused for the SAME
// project it was saved from. A window that geometrically fits within a
// DIFFERENT project's bounds must not silently override that project's fresh
// ~1-year initial window (see main.js loadProject).
export function loadPersistedViewport() {
  if (typeof localStorage === "undefined") return null;

  try {
    const raw = localStorage.getItem(APP_CONFIG.storageKey);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.viewport || typeof parsed.viewport !== "object") {
      return null;
    }

    return {
      viewport: parsed.viewport,
      projectId: Number.isInteger(parsed.projectId) ? parsed.projectId : null,
      projectName: typeof parsed.projectName === "string" ? parsed.projectName : "",
    };
  } catch (error) {
    console.warn("Erreur lecture localStorage planning-synchro :", error);
    return null;
  }
}

// Persists the current viewport and, best-effort, the last selected project
// (id/name) so a future reload could reconstruct a similar state. `project`
// is optional (`{id, name}` shape, e.g. state.selectedProject).
export function persistViewport(viewport, project = null) {
  if (typeof localStorage === "undefined") return;

  try {
    const payload = {
      viewport: viewport || null,
      projectId: project && Number.isInteger(project.id) ? project.id : null,
      projectName: project && typeof project.name === "string" ? project.name : "",
    };
    localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(payload));
  } catch (error) {
    console.warn("Erreur sauvegarde localStorage planning-synchro :", error);
  }
}

// Enregistrement REGROUPE de la fenetre affichee. Le glisser et la molette
// changent la fenetre a chaque image : ecrire localStorage a chaque fois
// reveillait, a chaque image, tous les autres widgets du meme site ouverts dans
// la page Grist (evenement « storage »), qui partagent le fil d'execution de
// celui-ci — le glisser en perdait sa fluidite. Seule la derniere fenetre compte :
// elle est ecrite une fois le geste calme, ou tout de suite (flush) quand le
// projet change ou que la page se ferme.
export function createViewportPersister({
  delayMs = 400,
  persist = persistViewport,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (timerId) => clearTimeout(timerId),
} = {}) {
  let pending = null;
  let timerId = null;

  function flush() {
    if (timerId != null) {
      clearTimer(timerId);
      timerId = null;
    }
    if (!pending) return;
    const { viewport, project } = pending;
    pending = null;
    persist(viewport, project);
  }

  function schedule(viewport, project = null) {
    // Fenetre d'un AUTRE projet en attente : elle est ecrite sous son projet.
    if (pending && pending.project !== project) flush();
    pending = { viewport, project };
    if (timerId != null) clearTimer(timerId);
    timerId = setTimer(() => {
      timerId = null;
      flush();
    }, delayMs);
  }

  return { schedule, flush };
}

// --- Mode d'affichage du lissage (graphique des tâches) ---------------------------
// "raw" (non lissé) | "smoothed" (lissé) | "both" (les deux). Mémorisé dans le
// navigateur ; valeur absente ou inconnue -> "both". Même garde Node que ci-dessus.
const SMOOTHING_VIEWS = ["raw", "smoothed", "both"];
const DEFAULT_SMOOTHING_VIEW = "both";

export function loadSmoothingView() {
  if (typeof localStorage === "undefined") return DEFAULT_SMOOTHING_VIEW;
  try {
    const raw = localStorage.getItem(APP_CONFIG.smoothingViewStorageKey);
    return SMOOTHING_VIEWS.includes(raw) ? raw : DEFAULT_SMOOTHING_VIEW;
  } catch (error) {
    console.warn("Erreur lecture du mode de lissage :", error);
    return DEFAULT_SMOOTHING_VIEW;
  }
}

export function persistSmoothingView(mode) {
  if (typeof localStorage === "undefined" || !SMOOTHING_VIEWS.includes(mode)) return;
  try {
    localStorage.setItem(APP_CONFIG.smoothingViewStorageKey, mode);
  } catch (error) {
    console.warn("Erreur sauvegarde du mode de lissage :", error);
  }
}
