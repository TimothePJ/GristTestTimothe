// manualStart.js — date de démarrage des travaux saisie à la main (planning Structure).
//
// Module pur, sans DOM ni Grist. Une ligne reçoit d'ordinaire son démarrage d'une tâche MS
// Project déposée dessus : Ligne_planning porte alors le numéro unique de la tâche. Saisie à la
// main, la ligne porte « Manuelle » à la place. Tout ce qui lit Ligne_planning tient déjà une
// valeur non vide pour un lien (frise, retards, tableau de bord) : la ligne manuelle se comporte
// donc comme une ligne liée, et le widget MS Project, qui ne suit que ses numéros, n'y touche pas.

export const MANUAL_PLANNING_LINE = "Manuelle";

// Bornes d'une date saisie, comme dans le tableau de Synthèse : le champ date du navigateur
// rend « 0026-09-21 » quand l'année est tapée sur deux chiffres.
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

function toText(value) {
  return value == null ? "" : String(value).trim();
}

export function isManualPlanningLine(value) {
  return toText(value).toLocaleLowerCase("fr") === MANUAL_PLANNING_LINE.toLocaleLowerCase("fr");
}

// La ligne porte-t-elle le lien d'une tâche MS Project, que la date manuelle va remplacer ?
// Même lecture du lien que le reste du planning : une valeur autre que vide ou 0.
export function replacesMsProjectLink(lignePlanning) {
  const text = toText(lignePlanning);
  if (!text || isManualPlanningLine(text)) return false;
  const number = Number(text);
  return Number.isFinite(number) ? number !== 0 : true;
}

// Lecture de la saisie : `{ ok: true, iso }` (« AAAA-MM-JJ », ou vide pour retirer la date
// manuelle), sinon `{ ok: false, error }` avec le message à montrer.
export function readManualStartInput(value) {
  const text = toText(value);
  if (!text) return { ok: true, iso: "" };

  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return { ok: false, error: "Date de démarrage invalide." };

  // L'année d'abord : `new Date(26, …)` lirait 1926.
  const [year, month, day] = match.slice(1).map(Number);
  if (year < MIN_YEAR || year > MAX_YEAR) {
    return { ok: false, error: `La date de démarrage doit être comprise entre ${MIN_YEAR} et ${MAX_YEAR}.` };
  }
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) {
    return { ok: false, error: "Date de démarrage invalide." };
  }
  return { ok: true, iso: text };
}
