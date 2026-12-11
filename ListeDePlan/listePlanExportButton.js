// Bouton « Exporter » de la liste de plans : télécharge en Excel tout le projet sélectionné (tous
// les types, toutes les zones, quel que soit le filtre). Le chargement d'ExcelJS, les logos et le
// téléchargement sont ceux de l'export de Planning Projet, pour un fichier de même allure.
// Avant l'export, une fenêtre (#dlg-export-options) demande si le fichier montre les indices.
//
// Les lignes viennent de window.records et des fonctions d'affichage.js (script classique chargé
// avant ce module) : l'export lit exactement ce que le widget affiche.

import { createPlanningExportAction } from "../Planning Projet/assets/js/ui/planningExportAction.js";
import { buildListePlanExportModel } from "./listePlanExport.js";
import { buildListePlanWorkbook } from "./listePlanExcelWriter.js";

const STATUS_CLEAR_DELAY_MS = 8000;

function requireFunction(windowRef, name) {
  const fn = windowRef?.[name];
  if (typeof fn !== "function") {
    throw new Error(`la liste de plans n'est pas prête (${name} introuvable).`);
  }
  return fn;
}

// N° du projet courant du contexte partagé, s'il s'agit bien du projet choisi dans la liste.
function currentProjectNumber(windowRef, projectName, normalizeText) {
  const project = windowRef?.GristServiceContext?.getCurrentProject?.();
  if (!project) return "";
  const names = [project.name, ...(Array.isArray(project.names) ? project.names : [])]
    .map((name) => normalizeText(name));
  return names.includes(projectName) ? String(project.number ?? "").trim() : "";
}

export function collectListePlanExportModel({
  windowRef = globalThis.window,
  documentRef = globalThis.document,
  now = () => new Date(),
  includeIndices = true,
} = {}) {
  const normalizeText = requireFunction(windowRef, "normalizeText");
  const getRecordProjectName = requireFunction(windowRef, "getRecordProjectName");
  const parseDate = requireFunction(windowRef, "parsePlanningSyncDate");

  const projectName = normalizeText(documentRef?.getElementById("projectDropdown")?.value);
  if (!projectName) throw new Error("choisis d'abord un projet.");

  // Même sélection que l'écran (afficherPlansFiltres) : le projet, puis les lignes typées.
  const records = (Array.isArray(windowRef.records) ? windowRef.records : [])
    .filter((record) => getRecordProjectName(record) === projectName);

  return buildListePlanExportModel({
    records,
    projectName,
    projectNumber: currentProjectNumber(windowRef, projectName, normalizeText),
    serviceName: windowRef?.GristServiceContext?.getState?.()?.selectedService || "",
    parseDate,
    exportedAt: now(),
    includeIndices,
  });
}

// Fenêtre « Exporter en Excel » : résout { includeIndices } quand on clique « Exporter », null
// quand on annule (bouton « Annuler » ou Échap). Le choix reste coché pour l'export suivant.
// Sans fenêtre utilisable, l'export garde les indices, comme avant cette question.
export function askListePlanExportOptions(dialog) {
  if (!dialog || typeof dialog.showModal !== "function") {
    return Promise.resolve({ includeIndices: true });
  }
  return new Promise((resolve, reject) => {
    const cancelButton = dialog.querySelector("#export-options-cancel");
    const onCancelClick = () => dialog.close("cancel");
    const cleanup = () => {
      cancelButton?.removeEventListener("click", onCancelClick);
      dialog.removeEventListener("close", onClose);
    };
    function onClose() {
      cleanup();
      // « Exporter » est le bouton d'envoi du formulaire (method="dialog") : il ferme la fenêtre
      // avec sa valeur. Échap la ferme sans en changer la valeur, d'où la remise à zéro.
      if (dialog.returnValue !== "export") {
        resolve(null);
        return;
      }
      const choice = dialog.querySelector('input[name="exportIndices"]:checked')?.value;
      resolve({ includeIndices: choice !== "without" });
    }
    cancelButton?.addEventListener("click", onCancelClick);
    dialog.addEventListener("close", onClose);
    dialog.returnValue = "";
    try {
      dialog.showModal();
    } catch (error) {
      cleanup();
      reject(error);
      return;
    }
    dialog.querySelector('input[name="exportIndices"]:checked')?.focus?.();
  });
}

function hasChosenProject(documentRef) {
  return String(documentRef?.getElementById("projectDropdown")?.value ?? "").trim() !== "";
}

export function createListePlanStatus(element, {
  setTimeoutRef = globalThis.setTimeout,
  clearTimeoutRef = globalThis.clearTimeout,
} = {}) {
  let timer = null;
  return (message) => {
    if (!element) return;
    const text = String(message ?? "");
    const isError = /impossible/i.test(text);
    element.textContent = text;
    element.classList.toggle("is-error", isError);
    if (timer) clearTimeoutRef(timer);
    timer = null;
    // Un succès s'efface ; une erreur reste jusqu'au prochain export.
    if (text && !isError) {
      timer = setTimeoutRef(() => {
        element.textContent = "";
        timer = null;
      }, STATUS_CLEAR_DELAY_MS);
    }
  };
}

export function bindListePlanExport({
  windowRef = globalThis.window,
  documentRef = globalThis.document,
  createAction = createPlanningExportAction,
  askOptions = askListePlanExportOptions,
} = {}) {
  const button = documentRef?.getElementById("btn-export");
  if (!button || button.dataset.exportBound === "true") return null;
  button.dataset.exportBound = "true";
  return createAction({
    button,
    // Sans projet choisi, pas de question : l'export dit tout de suite pourquoi il ne part pas.
    chooseOptions: async () => (hasChosenProject(documentRef)
      ? askOptions(documentRef.getElementById("dlg-export-options"))
      : {}),
    collectModel: async (options) => collectListePlanExportModel({
      windowRef,
      documentRef,
      includeIndices: options?.includeIndices !== false,
    }),
    setStatus: createListePlanStatus(documentRef.getElementById("exportStatus")),
    buildWorkbook: buildListePlanWorkbook,
  });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => bindListePlanExport(), { once: true });
  } else {
    bindListePlanExport();
  }
}
