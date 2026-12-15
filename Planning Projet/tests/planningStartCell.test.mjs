// Cellule « Démarrage Travaux » du planning Structure : un clic y ouvre un champ date, Entrée
// (ou la sortie du champ) enregistre, Échap annule.
import test from "node:test";
import assert from "node:assert/strict";

import { FakeElement, createFakeEnvironment, dispatch } from "./helpers/fakeDom.mjs";
import {
  decorateStartCell,
  formatStartCellDate,
  openStartCellEditor,
} from "../assets/js/ui/planningStartCell.js";

// Document factice dont les champs savent prendre le focus.
function createDoc() {
  const { doc } = createFakeEnvironment();
  const createElement = doc.createElement;
  doc.createElement = (tag) => Object.assign(createElement(tag), {
    focus() {
      this.focused = true;
    },
    select() {},
  });
  return doc;
}

// Une ligne du planning dans la page, avec sa cellule « Démarrage Travaux ».
function buildCell({ iso = "2026-09-21", lignePlanning = "Manuelle" } = {}) {
  const doc = createDoc();
  const row = doc.documentElement.appendChild(new FakeElement("div", "group-row-grid"));
  const cell = row.appendChild(new FakeElement("div", "cell-demarrage editable-demarrage-cell"));
  cell.doc = doc;
  cell.dataset.rowId = "7";
  cell.dataset.demarrageIso = iso;
  cell.dataset.lignePlanning = lignePlanning;
  cell.textContent = formatStartCellDate(iso);
  return cell;
}

// Ouvre la saisie ; `saves` reçoit les demandes d'enregistrement, `closed` compte les fermetures.
function openEditor(cell, { save, confirmReplace } = {}) {
  const log = { saves: [], confirms: [], closed: 0 };
  const editor = openStartCellEditor(cell, {
    doc: cell.doc,
    save: save || (async (request) => {
      log.saves.push(request);
    }),
    confirmReplace: confirmReplace || ((lignePlanning) => {
      log.confirms.push(lignePlanning);
      return true;
    }),
    onClose: () => {
      log.closed += 1;
    },
  });
  return { editor, log, input: cell.children[0] };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test("date affichée dans la cellule : jj/mm/aaaa", () => {
  assert.equal(formatStartCellDate("2026-09-21"), "21/09/2026");
  assert.equal(formatStartCellDate(""), "");
});

test("édition active : la cellule d'une ligne qui accepte une date devient cliquable", () => {
  const cell = new FakeElement("div", "cell-demarrage");
  decorateStartCell(cell, {
    rowId: 7,
    demarrageIso: "2026-09-21",
    lignePlanningLabel: "42",
    demarrageEditable: true,
  }, { editingEnabled: true });

  assert.equal(cell.classList.contains("editable-demarrage-cell"), true);
  assert.equal(cell.dataset.rowId, "7");
  assert.equal(cell.dataset.demarrageIso, "2026-09-21");
  assert.equal(cell.dataset.lignePlanning, "42");
  assert.match(cell.title, /date de démarrage/);
});

test("planning verrouillé : la cellule n'est pas cliquable", () => {
  const cell = new FakeElement("div", "cell-demarrage");
  decorateStartCell(cell, { rowId: 7, demarrageEditable: true }, { editingEnabled: false });

  assert.equal(cell.classList.contains("editable-demarrage-cell"), false);
});

test("coffrage qui suit ses armatures : pas cliquable, l'infobulle dit où saisir la date", () => {
  const cell = new FakeElement("div", "cell-demarrage");
  decorateStartCell(
    cell,
    { rowId: 7, demarrageEditable: false, demarrageFollowsArmatures: true },
    { editingEnabled: true }
  );

  assert.equal(cell.classList.contains("editable-demarrage-cell"), false);
  assert.match(cell.title, /armature/);
});

// Un type que la frise ne sait pas dessiner (« Armature » au singulier) n'a pas de démarrage.
test("type de document non reconnu : pas cliquable, et pas d'infobulle sur les armatures", () => {
  const cell = new FakeElement("div", "cell-demarrage");
  decorateStartCell(
    cell,
    { rowId: 7, demarrageEditable: false, demarrageFollowsArmatures: false },
    { editingEnabled: true }
  );

  assert.equal(cell.classList.contains("editable-demarrage-cell"), false);
  assert.equal(cell.title, undefined);
});

test("ouverture : un champ date prend la place du texte, avec la date de la ligne", () => {
  const cell = buildCell();
  const { editor, input } = openEditor(cell);

  assert.equal(cell.classList.contains("is-editing-demarrage"), true);
  assert.equal(cell.textContent, "");
  assert.equal(input.type, "date");
  assert.equal(input.value, "2026-09-21");
  assert.equal(input.focused, true);
  assert.equal(editor.cellEl, cell);
});

test("Entrée enregistre la nouvelle date et la cellule l'affiche", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell);

  input.value = "2026-10-05";
  dispatch(input, "keydown", { key: "Enter" });
  await flush();

  assert.deepEqual(log.saves, [{ rowId: 7, startIso: "2026-10-05" }]);
  assert.equal(cell.textContent, "05/10/2026");
  assert.equal(cell.dataset.demarrageIso, "2026-10-05");
  assert.equal(cell.classList.contains("is-editing-demarrage"), false);
  assert.deepEqual(cell.children, []);
  assert.equal(log.closed, 1);
});

test("pendant l'enregistrement la cellule est grisée et le champ bloqué", async () => {
  const cell = buildCell();
  let release = () => {};
  const { input } = openEditor(cell, {
    save: () => new Promise((resolve) => {
      release = resolve;
    }),
  });

  input.value = "2026-10-05";
  dispatch(input, "keydown", { key: "Enter" });
  await flush();

  assert.equal(cell.classList.contains("is-saving-demarrage"), true);
  assert.equal(input.disabled, true);

  release();
  await flush();
  assert.equal(cell.classList.contains("is-saving-demarrage"), false);
});

test("sortir du champ enregistre aussi", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell);

  input.value = "2026-10-05";
  dispatch(input, "blur");
  await flush();

  assert.deepEqual(log.saves, [{ rowId: 7, startIso: "2026-10-05" }]);
});

test("Entrée puis sortie du champ : un seul enregistrement", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell);

  input.value = "2026-10-05";
  dispatch(input, "keydown", { key: "Enter" });
  dispatch(input, "blur");
  await flush();

  assert.equal(log.saves.length, 1);
  assert.equal(log.closed, 1);
});

test("Échap annule : la date d'avant revient, rien n'est enregistré", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell);

  input.value = "2026-10-05";
  dispatch(input, "keydown", { key: "Escape" });
  dispatch(input, "blur");
  await flush();

  assert.deepEqual(log.saves, []);
  assert.equal(cell.textContent, "21/09/2026");
  assert.equal(cell.classList.contains("is-editing-demarrage"), false);
  assert.deepEqual(cell.children, []);
  assert.equal(log.closed, 1);
});

test("date inchangée : rien n'est enregistré", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell);

  dispatch(input, "blur");
  await flush();

  assert.deepEqual(log.saves, []);
  assert.equal(cell.textContent, "21/09/2026");
  assert.equal(log.closed, 1);
});

// Le champ date rend une valeur vide tant que jour, mois et année ne sont pas tous tapés : une
// date à moitié tapée ne doit pas passer pour « retirer la date ».
test("date à moitié tapée : la saisie est abandonnée, rien n'est enregistré", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell);

  input.value = "";
  input.validity = { badInput: true };
  dispatch(input, "blur");
  await flush();

  assert.deepEqual(log.saves, []);
  assert.equal(cell.textContent, "21/09/2026");
});

test("date vidée : la demande de retrait est transmise", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell);

  input.value = "";
  dispatch(input, "keydown", { key: "Enter" });
  await flush();

  assert.deepEqual(log.saves, [{ rowId: 7, startIso: "" }]);
  assert.equal(cell.textContent, "");
});

test("ligne liée à une tâche MS Project : la saisie demande confirmation avant de remplacer le lien", async () => {
  const cell = buildCell({ lignePlanning: "42" });
  const { log, input } = openEditor(cell);

  input.value = "2026-10-05";
  dispatch(input, "keydown", { key: "Enter" });
  await flush();

  assert.deepEqual(log.confirms, ["42"]);
  assert.deepEqual(log.saves, [{ rowId: 7, startIso: "2026-10-05" }]);
});

test("confirmation refusée : le lien MS Project reste, la date d'avant revient", async () => {
  const cell = buildCell({ lignePlanning: "42" });
  const { log, input } = openEditor(cell, { confirmReplace: () => false });

  input.value = "2026-10-05";
  dispatch(input, "keydown", { key: "Enter" });
  await flush();

  assert.deepEqual(log.saves, []);
  assert.equal(cell.textContent, "21/09/2026");
  assert.equal(log.closed, 1);
});

test("ligne déjà manuelle ou sans lien : pas de confirmation", async () => {
  const manual = buildCell({ lignePlanning: "Manuelle" });
  const unlinked = buildCell({ iso: "", lignePlanning: "" });
  const first = openEditor(manual);
  const second = openEditor(unlinked);

  first.input.value = "2026-10-05";
  second.input.value = "2026-10-05";
  dispatch(first.input, "keydown", { key: "Enter" });
  dispatch(second.input, "keydown", { key: "Enter" });
  await flush();

  assert.deepEqual(first.log.confirms, []);
  assert.deepEqual(second.log.confirms, []);
  assert.equal(second.log.saves.length, 1);
});

test("enregistrement refusé : la date d'avant revient dans la cellule", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell, {
    save: async () => {
      throw new Error("refus");
    },
  });

  input.value = "2026-10-05";
  dispatch(input, "keydown", { key: "Enter" });
  await flush();

  assert.equal(cell.textContent, "21/09/2026");
  assert.equal(cell.dataset.demarrageIso, "2026-09-21");
  assert.equal(cell.classList.contains("is-editing-demarrage"), false);
  assert.equal(log.closed, 1);
});

test("annulation depuis l'extérieur (une autre saisie s'ouvre) : la cellule retrouve sa date", () => {
  const cell = buildCell();
  const { editor, log } = openEditor(cell);

  editor.cancel();

  assert.equal(cell.textContent, "21/09/2026");
  assert.deepEqual(cell.children, []);
  assert.equal(log.closed, 1);
});

// Une relecture qui redessine la ligne retire son ancienne cellule de la page ; Chrome prévient
// alors le champ qu'il perd le focus. La date en cours de frappe (« 01 » tapé pour « 15 ») ne
// doit pas être enregistrée.
test("ligne redessinée pendant la frappe : la date à moitié tapée n'est pas enregistrée", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell);

  input.value = "2026-09-01";
  cell.parentNode.remove();
  dispatch(input, "blur");
  await flush();

  assert.deepEqual(log.saves, []);
  assert.equal(log.closed, 1);
});

// Chrome prévient le champ juste AVANT de le retirer : la cellule est encore dans la page à ce
// moment-là, la décision se prend donc une fois le retrait terminé.
test("ligne redessinée : même quand le champ est prévenu avant d'être retiré", async () => {
  const cell = buildCell();
  const { log, input } = openEditor(cell);

  input.value = "2026-09-01";
  const row = cell.parentNode;
  dispatch(input, "blur");
  row.remove();
  await flush();

  assert.deepEqual(log.saves, []);
  assert.equal(log.closed, 1);
});

// Un clic dans le champ (ou sur son calendrier) ne doit pas remonter à la ligne, qui y verrait
// une sélection.
test("un clic dans le champ ne remonte pas à la ligne", () => {
  const cell = buildCell();
  const { input } = openEditor(cell);
  let stopped = false;

  dispatch(input, "click", {
    stopPropagation() {
      stopped = true;
    },
  });

  assert.equal(stopped, true);
});

test("cellule sans ligne : la saisie ne s'ouvre pas", () => {
  const cell = buildCell();
  cell.dataset.rowId = "";

  assert.equal(openStartCellEditor(cell, { doc: cell.doc, save: async () => {} }), null);
  assert.equal(cell.textContent, "21/09/2026");
});
