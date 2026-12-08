// La porte du widget : décide, à partir de l'état publié par le runtime partagé,
// si le suivi des dépenses peut s'ouvrir. Module pur : aucun import, ni window, ni DOM.

export const MANAGER_GATE_STATUS = Object.freeze({
  OPEN: "open",
  UNKNOWN_USER: "unknown-user",
  NO_MANAGED_PROJECT: "no-managed-project",
  PROJECT_NOT_MANAGED: "project-not-managed",
});

const TITLE = "Accès réservé";

const cleanNumber = (value) => (value === null || value === undefined ? "" : String(value).replace(/\s+/g, ""));

function collectManagedNumbers(managedProjects) {
  if (!Array.isArray(managedProjects)) return [];
  const numbers = managedProjects
    .map((project) => cleanNumber(project && project.number))
    .filter(Boolean);
  return [...new Set(numbers)].sort();
}

function closedGate(status, managedNumbers = [], currentProject = null) {
  return { status, open: false, managedNumbers, currentProject };
}

export function resolveManagerGate(contextState) {
  // Sans identité fiable, on ferme et on ne liste aucun projet.
  if (!contextState || !contextState.ready || contextState.error || !contextState.teamRow) {
    return closedGate(MANAGER_GATE_STATUS.UNKNOWN_USER);
  }
  const managedNumbers = collectManagedNumbers(contextState.managedProjects);
  const currentProject = contextState.currentProject || null;
  if (!managedNumbers.length) {
    return closedGate(MANAGER_GATE_STATUS.NO_MANAGED_PROJECT, managedNumbers, currentProject);
  }
  if (currentProject && !managedNumbers.includes(cleanNumber(currentProject.number))) {
    return closedGate(MANAGER_GATE_STATUS.PROJECT_NOT_MANAGED, managedNumbers, currentProject);
  }
  return { status: MANAGER_GATE_STATUS.OPEN, open: true, managedNumbers, currentProject };
}

// Porte fermée sur un projet non géré : la liste des projets gérés reste proposée.
// Les portes « unknown-user » et « no-managed-project » n'en portent aucun.
export function filterManagedProjectRows(projectRows, gate, numberColumn = "Numero_de_projet") {
  if (!Array.isArray(projectRows) || !gate) return [];
  const allowed = new Set(gate.managedNumbers);
  return projectRows.filter((row) => row && allowed.has(cleanNumber(row[numberColumn])));
}

// Empreinte : change seulement quand l'affichage de la porte doit changer.
// Ouverte, le projet courant n'y figure pas (changer de projet ne recharge rien).
export function getManagerGateSignature(gate) {
  const managed = gate.managedNumbers.join(",");
  if (gate.open) return `open|${managed}`;
  const current = gate.currentProject ? cleanNumber(gate.currentProject.number) : "";
  return `${gate.status}|${current}|${managed}`;
}

export function describeManagerGate(gate) {
  switch (gate.status) {
    case MANAGER_GATE_STATUS.OPEN:
      return { title: "", message: "" };
    case MANAGER_GATE_STATUS.UNKNOWN_USER:
      return { title: TITLE, message: "Votre profil utilisateur n'a pas pu être identifié." };
    case MANAGER_GATE_STATUS.NO_MANAGED_PROJECT:
      return {
        title: TITLE,
        message: "Le suivi des dépenses est réservé aux responsables de projet et aux administrateurs.",
      };
    default: {
      const project = gate.currentProject || {};
      const number = cleanNumber(project.number);
      const name = String(project.name ?? "").trim();
      const label = name ? `${number} — ${name}` : number;
      return {
        title: TITLE,
        message: `Vous n'êtes pas responsable du projet ${label}. Choisissez l'un de vos projets dans la liste.`,
      };
    }
  }
}
