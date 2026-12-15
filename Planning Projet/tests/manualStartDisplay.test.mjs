// Date de démarrage saisie à la main : ce que le planning Structure affiche. Quelles lignes
// acceptent la saisie (colonne « Démarrage Travaux »), et comment une ligne « Manuelle » se lit.
import test from "node:test";
import assert from "node:assert/strict";

import { buildTimelineDataFromPlanningRows } from "../assets/js/services/planningService.js";
import { resolvePlanningDueDate } from "../../gestion-depenses2/assets/js/utils/planningRetard.js";

const PROJECT = "PROJET TEST";

function planningRow(overrides = {}) {
  return {
    id: 1,
    NomProjet: PROJECT,
    Service: "Structure",
    ID2: "001",
    Taches: "RDC",
    Type_doc: "COFFRAGE",
    Zone: "Zone A",
    Groupe: "",
    Ligne_planning: "",
    Nom_XML: "",
    Date_limite: "2026-07-01",
    Duree_1: 2,
    Diff_coffrage: "2026-07-15",
    Duree_2: "",
    Diff_armature: "",
    Duree_3: 3,
    Demarrages_travaux: "",
    ...overrides,
  };
}

function groupsById(rows) {
  const { groups } = buildTimelineDataFromPlanningRows(rows, PROJECT);
  return new Map(groups.filter((group) => !group.isZoneHeader).map((group) => [group.rowId, group]));
}

test("un coffrage sans armature accepte une date de démarrage saisie à la main", () => {
  const groups = groupsById([planningRow()]);

  assert.equal(groups.get(1).demarrageEditable, true);
});

test("des armatures acceptent une date de démarrage, pas le coffrage de leur groupe", () => {
  const groups = groupsById([
    planningRow({ Groupe: "1" }),
    planningRow({ id: 2, ID2: "002", Type_doc: "ARMATURES", Groupe: "1", Duree_2: 4, Duree_3: 1 }),
  ]);

  assert.equal(groups.get(1).demarrageEditable, false);
  assert.equal(groups.get(1).demarrageFollowsArmatures, true);
  assert.equal(groups.get(2).demarrageEditable, true);
  assert.equal(groups.get(2).demarrageFollowsArmatures, false);
});

// « Armature » au singulier : la frise ne tient ce type ni pour des armatures ni pour un type
// libre, elle ne lui dessine pas de barre et la règle de dates ne lui donne pas de démarrage.
test("un type que la frise ne sait pas dessiner n'accepte pas de date de démarrage", () => {
  const groups = groupsById([planningRow({ Type_doc: "Armature" })]);

  assert.equal(groups.get(1).demarrageEditable, false);
  assert.equal(groups.get(1).demarrageFollowsArmatures, false);
});

test("le coffrage d'un autre groupe, ou d'une autre zone, garde sa propre date", () => {
  const groups = groupsById([
    planningRow({ Groupe: "2" }),
    planningRow({ id: 3, ID2: "003", Groupe: "1", Zone: "Zone B" }),
    planningRow({ id: 2, ID2: "002", Type_doc: "ARMATURES", Groupe: "1" }),
  ]);

  assert.equal(groups.get(1).demarrageEditable, true);
  assert.equal(groups.get(3).demarrageEditable, true);
});

// Règle du dépôt MS Project : sans zone, le coffrage garde son propre lien même si son groupe
// a des armatures. La saisie manuelle suit la même règle.
test("sans zone, le coffrage d'un groupe avec armatures accepte sa propre date", () => {
  const groups = groupsById([
    planningRow({ Zone: "", Groupe: "1" }),
    planningRow({ id: 2, ID2: "002", Zone: "", Type_doc: "ARMATURES", Groupe: "1" }),
  ]);

  assert.equal(groups.get(1).demarrageEditable, true);
});

test("note de calcul, coupes, démolition et type libre acceptent une date de démarrage", () => {
  const groups = groupsById([
    planningRow({ Type_doc: "NDC" }),
    planningRow({ id: 2, ID2: "002", Type_doc: "COUPES" }),
    planningRow({ id: 3, ID2: "003", Type_doc: "DEMOLITION" }),
    planningRow({ id: 4, ID2: "004", Type_doc: "PLAN DE REPERAGE" }),
  ]);

  [1, 2, 3, 4].forEach((rowId) => assert.equal(groups.get(rowId).demarrageEditable, true));
});

// Comportement déjà en place, sur lequel toute la saisie manuelle repose : une valeur non vide
// dans Ligne_planning est un lien, « Manuelle » compris.
test("un coffrage « Manuelle » se lit comme un coffrage lié : démarrage affiché, fin = démarrage − Durée 3", () => {
  const groups = groupsById([planningRow({
    Ligne_planning: "Manuelle",
    Demarrages_travaux: "2026-09-21",
    Date_limite: "2026-08-17",
    Diff_coffrage: "2026-08-31",
  })]);
  const group = groups.get(1);

  assert.equal(group.lignePlanningLabel, "Manuelle");
  assert.equal(group.demarrageIso, "2026-09-21");
  assert.equal(group.finIso, "2026-08-31");
  assert.equal(group.debutIso, "2026-08-17");
  assert.equal(group.dureeFinDemarrageEditable, true);
});

test("l'échéance d'un coffrage « Manuelle » est son démarrage moins Durée 3, comme un coffrage lié", () => {
  const due = resolvePlanningDueDate({
    typeDoc: "COFFRAGE",
    lignePlanning: "Manuelle",
    diffCoffrage: "2026-01-05",
    demarrage: "2026-09-21",
    duree3: 3,
  });

  assert.equal(due.getFullYear(), 2026);
  assert.equal(due.getMonth(), 7);
  assert.equal(due.getDate(), 31);
});
