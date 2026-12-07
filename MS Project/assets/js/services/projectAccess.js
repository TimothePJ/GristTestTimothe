// projectAccess.js — à quels projets l'utilisateur a droit.
//
// La règle est celle de tous les widgets : elle vit dans le module commun
// (shared/grist-service-context.js), qui lit Team, ProjectTeam et Projets2. MS Project le
// charge en mode « contexte seul » : il y lit les droits, sans que ses propres lectures et
// écritures soient modifiées. C'est aussi par lui que le widget suit son catalogue de
// plannings, pour que la liste reste à jour sans recharger la page.

const MISSING_CONTEXT_ERROR = "Module des droits par projet introuvable : aucun planning ne peut être affiché.";

function defaultContext() {
  return typeof window !== "undefined" ? window.GristServiceContext : null;
}

function toAccess(state) {
  const error = state?.error;
  return {
    projects: Array.isArray(state?.allowedProjects) ? state.allowedProjects : [],
    isAdmin: Boolean(state?.isAdmin),
    error: error ? String(error.message || error) : "",
  };
}

function accessSignature(access) {
  const numbers = access.projects.map((project) => `${project?.number ?? ""}#${project?.id ?? ""}`);
  return `${access.isAdmin ? "admin" : "user"}|${numbers.sort().join(",")}|${access.error}`;
}

// { projects, isAdmin, error } : sans module commun, ou si l'utilisateur est inconnu de la
// table Team, il n'a aucun projet — donc aucun planning.
export async function readProjectAccess(context = defaultContext()) {
  if (typeof context?.whenReady !== "function") {
    return { projects: [], isAdmin: false, error: MISSING_CONTEXT_ERROR };
  }
  try {
    const snapshot = await context.whenReady();
    return toAccess(typeof context.getState === "function" ? context.getState() : snapshot);
  } catch (error) {
    return { projects: [], isAdmin: false, error: String(error?.message || error) };
  }
}

// Prévient quand les droits changent (affectation à un projet, rôle d'administrateur).
// `initial` : les droits déjà pris en compte, pour ne pas les annoncer une seconde fois.
export function watchProjectAccess(listener, { context = defaultContext(), initial = null } = {}) {
  if (typeof context?.subscribe !== "function" || typeof listener !== "function") return () => {};
  let signature = initial ? accessSignature(initial) : null;
  return context.subscribe((state) => {
    const access = toAccess(state);
    const nextSignature = accessSignature(access);
    if (nextSignature === signature) return;
    signature = nextSignature;
    listener(access);
  });
}

// Prévient quand le catalogue des plannings change : « Projet » rempli dans Grist, planning
// importé depuis un autre poste. C'est le module commun qui relit la table (au retour sur la
// page, ou sur un signal de Grist) et qui ne prévient que si son contenu a changé. Seul le
// catalogue est suivi — une ligne par planning —, jamais la table des tâches.
//
// Grist ne signale que les changements de la table sur laquelle le widget est posé, souvent
// celle des tâches. Un import fait ailleurs la modifie : tout signal fait donc relire le
// catalogue, quelle que soit cette table.
export function watchPlanningCatalog(listener, { context = defaultContext(), tableName = "" } = {}) {
  if (
    typeof context?.watchContextTables !== "function" ||
    typeof listener !== "function" ||
    !tableName
  ) {
    return () => {};
  }
  const stop = context.watchContextTables([tableName], () => listener(), {
    acceptAnyNativeTableSignal: true,
  });
  return typeof stop === "function" ? stop : () => {};
}
