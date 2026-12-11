// Bouton « Exporter » du tableau de bord : télécharge en Excel le tableau de tous les projets
// (quelle que soit la recherche en cours). Le chargement d'ExcelJS, les logos et le
// téléchargement sont ceux de l'export de Planning Projet, pour un fichier de même allure.
//
// Les règles viennent de dashboard-core.js (script classique chargé avant ce module, exposé dans
// window.TableauDeBordCore) : le fichier dit exactement ce que l'écran affiche.

import { createPlanningExportAction } from "../Planning Projet/assets/js/ui/planningExportAction.js";
import { buildDashboardExportModel } from "./dashboardExport.js";
import { buildDashboardWorkbook } from "./dashboardExcelWriter.js";

const STATUS_CLEAR_DELAY_MS = 8000;

// Les tables sont relues au clic : le fichier porte les données du moment, et le contrôle
// d'accès (case Admin de Team) est refait avant de lire quoi que ce soit.
export async function collectDashboardExportModel({
  windowRef = globalThis.window,
  now = () => new Date(),
} = {}) {
  const core = windowRef?.TableauDeBordCore;
  const docApi = windowRef?.grist?.docApi;
  if (!core || !docApi) throw new Error("le tableau de bord n'est pas prêt.");

  const { rows } = await core.loadDashboard(docApi);
  if (!rows.length) throw new Error("aucun projet à exporter.");
  return buildDashboardExportModel({ rows, core, exportedAt: now() });
}

export function createDashboardExportStatus(element, {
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

export function bindDashboardExport({
  windowRef = globalThis.window,
  documentRef = globalThis.document,
  createAction = createPlanningExportAction,
} = {}) {
  const button = documentRef?.getElementById("export-button");
  if (!button || button.dataset.exportBound === "true") return null;
  button.dataset.exportBound = "true";
  return createAction({
    button,
    collectModel: () => collectDashboardExportModel({ windowRef }),
    setStatus: createDashboardExportStatus(documentRef.getElementById("export-status")),
    buildWorkbook: buildDashboardWorkbook,
  });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => bindDashboardExport(), { once: true });
  } else {
    bindDashboardExport();
  }
}
