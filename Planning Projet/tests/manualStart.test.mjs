// Date de démarrage des travaux saisie à la main dans le planning Structure : la ligne porte
// « Manuelle » dans Ligne_planning à la place du numéro d'une tâche MS Project.
import test from "node:test";
import assert from "node:assert/strict";

import {
  MANUAL_PLANNING_LINE,
  isManualPlanningLine,
  readManualStartInput,
  replacesMsProjectLink,
} from "../assets/js/services/manualStart.js";

test("la marque écrite dans Ligne_planning est « Manuelle »", () => {
  assert.equal(MANUAL_PLANNING_LINE, "Manuelle");
});

test("une ligne manuelle se reconnaît sans tenir compte de la casse ni des espaces", () => {
  assert.equal(isManualPlanningLine("Manuelle"), true);
  assert.equal(isManualPlanningLine("  manuelle "), true);
  assert.equal(isManualPlanningLine("MANUELLE"), true);
});

test("un numéro de tâche MS Project, un vide ou un autre texte ne sont pas une ligne manuelle", () => {
  assert.equal(isManualPlanningLine("42"), false);
  assert.equal(isManualPlanningLine(42), false);
  assert.equal(isManualPlanningLine(""), false);
  assert.equal(isManualPlanningLine(null), false);
  assert.equal(isManualPlanningLine("Manuel"), false);
});

test("saisir une date sur une ligne liée à une tâche MS Project remplace ce lien", () => {
  assert.equal(replacesMsProjectLink("42"), true);
  assert.equal(replacesMsProjectLink(42), true);
});

test("une ligne sans lien, à 0 ou déjà manuelle n'a pas de lien MS Project à remplacer", () => {
  assert.equal(replacesMsProjectLink(""), false);
  assert.equal(replacesMsProjectLink(null), false);
  assert.equal(replacesMsProjectLink("0"), false);
  assert.equal(replacesMsProjectLink("Manuelle"), false);
});

test("une date saisie est rendue au format AAAA-MM-JJ", () => {
  assert.deepEqual(readManualStartInput("2026-09-21"), { ok: true, iso: "2026-09-21" });
  assert.deepEqual(readManualStartInput(" 2026-09-21 "), { ok: true, iso: "2026-09-21" });
});

test("une saisie vide demande de retirer la date manuelle", () => {
  assert.deepEqual(readManualStartInput(""), { ok: true, iso: "" });
  assert.deepEqual(readManualStartInput(null), { ok: true, iso: "" });
});

test("une date qui n'existe pas est refusée", () => {
  assert.equal(readManualStartInput("2026-02-30").ok, false);
  assert.equal(readManualStartInput("21/09/2026").ok, false);
  assert.match(readManualStartInput("2026-02-30").error, /date/i);
});

// Le champ date du navigateur rend « 0026-09-21 » quand l'année est tapée sur deux chiffres.
test("une année hors de 2000-2100 est refusée", () => {
  assert.equal(readManualStartInput("0026-09-21").ok, false);
  assert.equal(readManualStartInput("1999-12-31").ok, false);
  assert.equal(readManualStartInput("2101-01-01").ok, false);
  assert.match(readManualStartInput("0026-09-21").error, /2000/);
  assert.deepEqual(readManualStartInput("2000-01-01"), { ok: true, iso: "2000-01-01" });
  assert.deepEqual(readManualStartInput("2100-12-31"), { ok: true, iso: "2100-12-31" });
});
