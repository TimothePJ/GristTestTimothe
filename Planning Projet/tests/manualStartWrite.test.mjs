// Date de démarrage des travaux saisie à la main sur une ligne du planning Structure : ce qui
// est écrit dans Planning_Projet (« Manuelle » dans Ligne_planning + dates), puis dans
// References2. Mêmes dates et mêmes règles de groupe que le dépôt d'une tâche MS Project.
import test from "node:test";
import assert from "node:assert/strict";

const fetchCalls = [];
const actionBatches = [];
const signals = [];
let referenceRows = [];
let planningRows = [];

globalThis.window = {
  grist: {
    docApi: {
      async fetchTable(tableName, options) {
        fetchCalls.push({ tableName, options });
        if (tableName === "References2") return referenceRows;
        if (tableName === "Planning_Projet") return planningRows;
        return [];
      },
      async applyUserActions(actions) {
        actionBatches.push(structuredClone(actions));
        return { retValues: [] };
      },
    },
  },
  localStorage: {
    setItem(key, value) {
      signals.push({ key, value: JSON.parse(value) });
    },
  },
};

const {
  invalidateDetailsCache,
  planPlanningManualStart,
  updatePlanningManualStart,
} = await import("../assets/js/services/gristService.js");

const PROJECT = "PROJET TEST";
const START = "2026-09-21";
const LINKS_KEY = "grist.planning-links-change";
const linkSignals = () => signals.filter((signal) => signal.key === LINKS_KEY);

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

function referenceRow(overrides = {}) {
  return {
    id: 11,
    NomProjet: PROJECT,
    Service: "Structure",
    NumeroDocument: "001",
    NomDocument: "RDC",
    Type_document: "COFFRAGE",
    Zone: "Zone A",
    Emetteur: "BET",
    Reference: "R-1",
    Recu: "2026-08-10",
    DateLimite: "2026-06-17",
    DureeLimite: "2",
    Retard: "54",
    Bloquant: true,
    Archive: false,
    ...overrides,
  };
}

function reset() {
  fetchCalls.length = 0;
  actionBatches.length = 0;
  signals.length = 0;
  referenceRows = [];
  planningRows = [];
  invalidateDetailsCache();
}

test("coffrage sans armature : « Manuelle » est posé et les dates remontent depuis la date saisie", async () => {
  reset();
  planningRows = [planningRow()];

  await updatePlanningManualStart({ rowId: 1, startIso: START });

  assert.deepEqual(actionBatches, [[
    ["UpdateRecord", "Planning_Projet", 1, {
      Ligne_planning: "Manuelle",
      Nom_XML: "",
      Demarrages_travaux: "2026-09-21",
      Date_limite: "2026-08-17",
      Diff_coffrage: "2026-08-31",
    }],
  ]]);
});

test("note de calcul : même calcul que le coffrage, et la ligne quitte son groupe", async () => {
  reset();
  planningRows = [planningRow({ Type_doc: "NDC", Groupe: "3" })];

  await updatePlanningManualStart({ rowId: 1, startIso: START });

  assert.deepEqual(actionBatches, [[
    ["UpdateRecord", "Planning_Projet", 1, {
      Ligne_planning: "Manuelle",
      Nom_XML: "",
      Demarrages_travaux: "2026-09-21",
      Date_limite: "2026-08-17",
      Diff_coffrage: "2026-08-31",
      Groupe: "",
    }],
  ]]);
});

test("armatures : ses dates remontent de la date saisie et le coffrage du groupe perd son lien", async () => {
  reset();
  planningRows = [
    planningRow({ Groupe: "1", Ligne_planning: "7", Nom_XML: "Ancien", Demarrages_travaux: "2026-05-04" }),
    planningRow({ id: 2, ID2: "002", Type_doc: "ARMATURES", Groupe: "1", Duree_2: 4, Duree_3: 1 }),
  ];

  await updatePlanningManualStart({ rowId: 2, startIso: START });

  assert.deepEqual(actionBatches, [[
    ["UpdateRecord", "Planning_Projet", 2, {
      Ligne_planning: "Manuelle",
      Nom_XML: "",
      Demarrages_travaux: "2026-09-21",
      Diff_coffrage: "2026-08-17",
      Diff_armature: "2026-09-14",
    }],
    ["UpdateRecord", "Planning_Projet", 1, {
      Ligne_planning: null,
      Nom_XML: null,
      Demarrages_travaux: null,
    }],
  ]]);
});

test("coffrage d'un groupe qui a des armatures : la date est refusée, rien n'est écrit", async () => {
  reset();
  planningRows = [
    planningRow({ Groupe: "1" }),
    planningRow({ id: 2, ID2: "002", Type_doc: "ARMATURES", Groupe: "1" }),
  ];

  await assert.rejects(
    updatePlanningManualStart({ rowId: 1, startIso: START }),
    /suit les armatures de son groupe/
  );
  assert.deepEqual(actionBatches, []);
});

// « Armature » au singulier : la règle de dates ne lui donne pas de démarrage (la date tapée
// partirait dans Date_limite). La ligne ne doit pas devenir « Manuelle » avec une mauvaise date.
test("type de document que le planning ne reconnaît pas : la date est refusée, rien n'est écrit", async () => {
  reset();
  planningRows = [planningRow({ Type_doc: "Armature", Demarrages_travaux: "2026-01-05" })];

  await assert.rejects(
    updatePlanningManualStart({ rowId: 1, startIso: START }),
    /Type de document non reconnu.*Armature/
  );
  assert.deepEqual(actionBatches, []);
});

test("une ligne liée à MS Project devient manuelle : le nom du planning est vidé", async () => {
  reset();
  planningRows = [planningRow({
    Ligne_planning: "42",
    Nom_XML: "Planning A",
    Demarrages_travaux: "2026-06-01",
  })];

  await updatePlanningManualStart({ rowId: 1, startIso: START });

  const fields = actionBatches[0][0][3];
  assert.equal(fields.Ligne_planning, "Manuelle");
  assert.equal(fields.Nom_XML, "");
  assert.equal(fields.Demarrages_travaux, "2026-09-21");
});

test("changer la date d'une ligne déjà manuelle recalcule ses dates", async () => {
  reset();
  planningRows = [planningRow({
    Ligne_planning: "Manuelle",
    Demarrages_travaux: "2026-09-21",
    Date_limite: "2026-08-17",
    Diff_coffrage: "2026-08-31",
  })];

  await updatePlanningManualStart({ rowId: 1, startIso: "2026-10-05" });

  assert.deepEqual(actionBatches, [[
    ["UpdateRecord", "Planning_Projet", 1, {
      Ligne_planning: "Manuelle",
      Nom_XML: "",
      Demarrages_travaux: "2026-10-05",
      Date_limite: "2026-08-31",
      Diff_coffrage: "2026-09-14",
    }],
  ]]);
});

test("date vidée sur une ligne manuelle : le lien et le démarrage sont retirés, la barre reste", async () => {
  reset();
  planningRows = [planningRow({
    Ligne_planning: "Manuelle",
    Demarrages_travaux: "2026-09-21",
    Date_limite: "2026-08-17",
    Diff_coffrage: "2026-08-31",
  })];

  const result = await updatePlanningManualStart({ rowId: 1, startIso: "" });

  assert.deepEqual(actionBatches, [[
    ["UpdateRecord", "Planning_Projet", 1, {
      Ligne_planning: null,
      Nom_XML: null,
      Demarrages_travaux: null,
    }],
  ]]);
  assert.equal(result.updatedCount, 1);
});

// La cellule ne retire que ce qu'elle a posé : le lien d'une tâche MS Project se retire par
// « Initialiser », pas en vidant la date.
test("date vidée sur une ligne liée à MS Project ou sans lien : refusée, rien n'est écrit", async () => {
  reset();
  planningRows = [
    planningRow({ Ligne_planning: "42", Nom_XML: "Planning A", Demarrages_travaux: "2026-06-01" }),
    planningRow({ id: 2, ID2: "002" }),
  ];

  await assert.rejects(
    updatePlanningManualStart({ rowId: 1, startIso: "" }),
    /pas d'une saisie manuelle.*Initialiser/
  );
  await assert.rejects(
    updatePlanningManualStart({ rowId: 2, startIso: "" }),
    /pas d'une saisie manuelle/
  );
  assert.deepEqual(actionBatches, []);
});

test("une date invalide est refusée avant toute lecture", async () => {
  reset();
  planningRows = [planningRow()];

  await assert.rejects(updatePlanningManualStart({ rowId: 1, startIso: "0026-09-21" }), /2000/);
  await assert.rejects(updatePlanningManualStart({ rowId: 1, startIso: "2026-02-30" }), /invalide/);
  assert.deepEqual(fetchCalls, []);
  assert.deepEqual(actionBatches, []);
});

test("les données d'entrée de la ligne gardent leur écart en semaines avec le début de sa barre", async () => {
  reset();
  planningRows = [planningRow()];
  referenceRows = [referenceRow()];

  const result = await updatePlanningManualStart({ rowId: 1, startIso: START });

  // Début de barre : 2026-07-01 → 2026-08-17. La référence reste 2 semaines avant, et son
  // retard est recompté jusqu'à sa réception (2026-08-10).
  assert.deepEqual(actionBatches[1], [
    ["UpdateRecord", "References2", 11, { DateLimite: "2026-08-03", Retard: "7" }],
  ]);
  assert.equal(result.referenceDateLimiteUpdatedCount, 1);
});

// Le widget MS Project de la même page relit sa colonne « Planning » quand un de ses liens est
// retiré. Une ligne manuelle n'est liée à aucune de ses tâches : sans lien MS retiré, pas de signal.
test("le lien MS Project remplacé est signalé au widget MS Project, avec le nom de son planning", async () => {
  reset();
  planningRows = [planningRow({ Ligne_planning: "42", Nom_XML: "Planning A" })];

  await updatePlanningManualStart({ rowId: 1, startIso: START });

  assert.equal(linkSignals().length, 1);
  assert.equal(linkSignals()[0].value.source, "planning-projet");
  assert.equal(linkSignals()[0].value.xmlName, "Planning A");
});

test("le lien MS Project que perd le coffrage du groupe est signalé lui aussi", async () => {
  reset();
  planningRows = [
    planningRow({ Groupe: "1", Ligne_planning: "7", Nom_XML: "Ancien", Demarrages_travaux: "2026-05-04" }),
    planningRow({ id: 2, ID2: "002", Type_doc: "ARMATURES", Groupe: "1", Duree_2: 4, Duree_3: 1 }),
  ];

  await updatePlanningManualStart({ rowId: 2, startIso: START });

  assert.equal(linkSignals().length, 1);
  assert.equal(linkSignals()[0].value.xmlName, "Ancien");
});

test("aucun lien MS Project touché : pas de signal", async () => {
  reset();
  planningRows = [planningRow()];
  await updatePlanningManualStart({ rowId: 1, startIso: START });

  planningRows = [planningRow({ Ligne_planning: "Manuelle", Demarrages_travaux: START })];
  await updatePlanningManualStart({ rowId: 1, startIso: "2026-10-05" });
  await updatePlanningManualStart({ rowId: 1, startIso: "" });

  assert.deepEqual(linkSignals(), []);
});

// La date s'affiche avant d'être écrite : ce que le planning montre tout de suite doit être
// exactement ce que l'écriture enverra.
test("la saisie se calcule sans lecture ni écriture, ligne par ligne", () => {
  reset();
  const rows = [
    planningRow({ Groupe: "1", Ligne_planning: "7", Nom_XML: "Ancien", Demarrages_travaux: "2026-05-04" }),
    planningRow({ id: 2, ID2: "002", Type_doc: "ARMATURES", Groupe: "1", Duree_2: 4, Duree_3: 1 }),
  ];

  const plan = planPlanningManualStart(rows, { rowId: 2, startIso: START });

  assert.deepEqual(plan.fieldsByRowId, new Map([
    [2, {
      Ligne_planning: "Manuelle",
      Nom_XML: "",
      Demarrages_travaux: "2026-09-21",
      Diff_coffrage: "2026-08-17",
      Diff_armature: "2026-09-14",
    }],
    [1, { Ligne_planning: null, Nom_XML: null, Demarrages_travaux: null }],
  ]));
  assert.deepEqual(fetchCalls, []);
  assert.deepEqual(actionBatches, []);
});

test("le calcul de la saisie refuse une ligne absente", () => {
  assert.throws(
    () => planPlanningManualStart([planningRow()], { rowId: 99, startIso: START }),
    /Ligne Planning_Projet introuvable/
  );
  assert.throws(
    () => planPlanningManualStart([planningRow()], { rowId: 99, startIso: "" }),
    /Ligne Planning_Projet introuvable/
  );
});
