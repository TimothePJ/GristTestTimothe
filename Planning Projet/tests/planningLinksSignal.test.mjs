// Signal « liens changés » : quand Planning Projet pose ou retire le lien d'une ligne avec une
// tâche MS Project (Ligne_planning, Nom_XML), il prévient le widget MS Project de la même page,
// qui relit alors la colonne « Planning ». Le signal passe par localStorage : aucune requête.
import test from "node:test";
import assert from "node:assert/strict";

const actionBatches = [];
let planningRows = [];
const signals = [];

globalThis.window = {
  grist: {
    docApi: {
      async fetchTable(tableName) {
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
  initializePlanningRow,
  invalidateDetailsCache,
  touchesPlanningLinks,
  updatePlanningFromMsProjectDrop,
} = await import("../assets/js/services/gristService.js");

const LINKS_KEY = "grist.planning-links-change";
const linkSignals = () => signals.filter((signal) => signal.key === LINKS_KEY);

function planningRow(overrides = {}) {
  return {
    id: 1,
    NomProjet: "PROJET TEST",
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

function reset() {
  actionBatches.length = 0;
  signals.length = 0;
  planningRows = [];
  invalidateDetailsCache();
}

test("dépôt d'une tâche MS Project : le planning MS Project concerné est prévenu, après l'écriture", async () => {
  reset();
  planningRows = [planningRow()];

  await updatePlanningFromMsProjectDrop({
    rowId: 1,
    uniqueNumber: "42",
    xmlName: "Planning A",
    msStartIso: "2026-09-21",
    msEndIso: "2026-09-25",
  });

  assert.equal(actionBatches.length > 0, true);
  assert.equal(linkSignals().length, 1);
  assert.equal(linkSignals()[0].value.xmlName, "Planning A");
  assert.equal(linkSignals()[0].value.source, "planning-projet");
});

test("dépôt refusé par Grist : aucun signal", async () => {
  reset();
  planningRows = [planningRow()];
  const applyUserActions = window.grist.docApi.applyUserActions;
  window.grist.docApi.applyUserActions = async () => {
    throw new Error("refus");
  };

  try {
    await assert.rejects(updatePlanningFromMsProjectDrop({
      rowId: 1,
      uniqueNumber: "42",
      xmlName: "Planning A",
    }));
  } finally {
    window.grist.docApi.applyUserActions = applyUserActions;
  }

  assert.deepEqual(linkSignals(), []);
});

test("« Initialiser » une ligne retire son lien : MS Project est prévenu", async () => {
  reset();

  await initializePlanningRow(1);

  assert.equal(linkSignals().length, 1);
});

test("des actions qui posent ou retirent un lien sur Planning_Projet touchent les liens", () => {
  assert.equal(
    touchesPlanningLinks([["UpdateRecord", "Planning_Projet", 3, { Ligne_planning: null }]], "Planning_Projet"),
    true
  );
  assert.equal(
    touchesPlanningLinks([["UpdateRecord", "Planning_Projet", 3, { Nom_XML: "Planning A" }]], "Planning_Projet"),
    true
  );
});

test("des actions sans lien, ou sur une autre table, ne touchent pas les liens", () => {
  assert.equal(
    touchesPlanningLinks([["UpdateRecord", "Planning_Projet", 3, { Groupe: "2", Zone: "B" }]], "Planning_Projet"),
    false
  );
  assert.equal(
    touchesPlanningLinks([["UpdateRecord", "References2", 3, { Ligne_planning: null }]], "Planning_Projet"),
    false
  );
  assert.equal(touchesPlanningLinks([], "Planning_Projet"), false);
});
