// planningStartCell.js — cellule « Démarrage Travaux » du planning Structure.
//
// Un clic sur la cellule y ouvre un champ date : la date de démarrage des travaux se saisit à la
// main, sans tâche MS Project (voir services/manualStart.js). Entrée, ou la sortie du champ,
// enregistre ; Échap annule. Le module ne connaît ni Grist ni vis-timeline : la frise lui donne
// la cellule et la fonction d'enregistrement.
import { replacesMsProjectLink } from "../services/manualStart.js";

const EDITABLE_CLASS = "editable-demarrage-cell";
const EDITING_CLASS = "is-editing-demarrage";
const SAVING_CLASS = "is-saving-demarrage";

// « 2026-09-21 » → « 21/09/2026 », comme les autres dates du tableau.
export function formatStartCellDate(iso) {
  const match = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

// Pose sur la cellule ce que la saisie lira, et la rend cliquable quand le planning est en
// édition et que la ligne accepte une date à elle (`group.demarrageEditable`).
export function decorateStartCell(cell, group, { editingEnabled = false } = {}) {
  cell.dataset.rowId = String(group?.rowId ?? "");
  cell.dataset.demarrageIso = String(group?.demarrageIso ?? "");
  cell.dataset.lignePlanning = String(group?.lignePlanningLabel ?? "");
  if (!editingEnabled) return;

  if (group?.demarrageEditable) {
    cell.classList.add(EDITABLE_CLASS);
    cell.title = "Cliquer pour saisir la date de démarrage des travaux";
  } else if (group?.demarrageFollowsArmatures) {
    cell.title = "Ce coffrage suit les armatures de son groupe : la date se saisit sur une armature";
  }
}

function confirmReplaceLink(lignePlanning) {
  return window.confirm(
    `Cette ligne est liée à la tâche MS Project n° ${lignePlanning}.\n`
    + "Saisir une date à la main remplace ce lien : la ligne ne suivra plus le planning MS Project.\n\n"
    + "Continuer ?"
  );
}

// Ouvre la saisie dans la cellule. `save({ rowId, startIso })` enregistre (date vide : retirer
// la date manuelle) et rejette en cas de refus, après l'avoir affiché. `onClose` est appelé une
// fois, la saisie terminée. Rend `{ cellEl, cancel }`, comme la saisie d'une durée, ou null si
// la cellule ne désigne aucune ligne.
export function openStartCellEditor(cellEl, {
  doc = document,
  save,
  confirmReplace = confirmReplaceLink,
  onClose = () => {},
} = {}) {
  const rowId = Number(cellEl?.dataset?.rowId);
  if (!Number.isInteger(rowId) || rowId <= 0 || typeof save !== "function") return null;

  const initialIso = String(cellEl.dataset.demarrageIso || "");
  const initialText = String(cellEl.textContent || "");
  const lignePlanning = String(cellEl.dataset.lignePlanning || "");

  const input = doc.createElement("input");
  input.type = "date";
  input.className = "editable-demarrage-input";
  input.min = "2000-01-01";
  input.max = "2100-12-31";
  input.value = initialIso;

  cellEl.classList.add(EDITING_CLASS);
  cellEl.textContent = "";
  cellEl.replaceChildren(input);

  const show = (text, iso) => {
    cellEl.classList.remove(EDITING_CLASS, SAVING_CLASS);
    cellEl.replaceChildren();
    cellEl.dataset.demarrageIso = iso;
    cellEl.textContent = text;
  };
  const showInitial = () => show(initialText, initialIso);

  let closed = false;
  const cancel = () => {
    if (closed) return;
    closed = true;
    showInitial();
    onClose();
  };

  const commit = async () => {
    if (closed) return;
    // Jour, mois et année ne sont pas tous tapés : le champ rend une valeur vide, qui ne doit
    // pas passer pour « retirer la date ».
    if (input.validity?.badInput) {
      cancel();
      return;
    }
    const nextIso = String(input.value || "").trim();
    if (nextIso === initialIso) {
      cancel();
      return;
    }

    // Fermée dès maintenant : la fenêtre de confirmation et le retrait du champ font sortir du
    // champ, ce qui ne doit pas enregistrer une seconde fois.
    closed = true;
    if (nextIso && replacesMsProjectLink(lignePlanning) && !confirmReplace(lignePlanning)) {
      showInitial();
      onClose();
      return;
    }

    cellEl.classList.add(SAVING_CLASS);
    input.disabled = true;
    try {
      await save({ rowId, startIso: nextIso });
      show(formatStartCellDate(nextIso), nextIso);
    } catch (_error) {
      // Le refus a déjà été affiché par l'appelant : la cellule retrouve sa date.
      showInitial();
    } finally {
      onClose();
    }
  };

  // Un clic dans le champ (ou sur son calendrier) n'est pas un clic sur la ligne.
  input.addEventListener("click", (event) => {
    event.stopPropagation();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  });
  // Sortie du champ : enregistrer — sauf si le champ a perdu le focus parce que sa ligne vient
  // d'être redessinée (une relecture a remplacé sa cellule) : la date en cours de frappe n'a pas
  // été validée. Chrome prévient le champ juste avant de le retirer de la page, la cellule y est
  // encore à ce moment-là : la décision se prend une fois le retrait terminé.
  input.addEventListener("blur", () => {
    queueMicrotask(() => {
      if (cellEl.isConnected) commit();
      else cancel();
    });
  });

  input.focus();

  return { cellEl, cancel };
}
