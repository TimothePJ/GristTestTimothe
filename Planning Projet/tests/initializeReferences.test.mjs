// « Initialiser » une ligne du planning Structure efface ses dates et sa ligne planning : la
// barre disparaît. Ses données d'entrée (References2) n'ont alors plus de début de barre dont
// dépendre : leur date limite et leur retard sont vidés dans la même écriture. Leur durée en
// semaines (DureeLimite) est gardée : elles se recalent seules quand la ligne reçoit une date.
import test from "node:test";
import assert from "node:assert/strict";

const actionBatches = [];
const signals = [];
let referenceRows = [];
let planningRows = [];
let failReferenceFetch = false;

globalThis.window = {
  grist: {
    docApi: {
      async fetchTable(tableName) {
        if (tableName === "References2") {
          if (failReferenceFetch) throw new Error("lecture refusée");
          return referenceRows;
        }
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
} = await import("../assets/js/services/gristService.js");

const PROJECT = "32 IENA";
const REFERENCE_KEY = "grist.references-data-change";
const referenceSignals = () => signals.filter((signal) => signal.key === REFERENCE_KEY);

const INITIALIZED_ROW_FIELDS = {
  Date_limite: null,
  Duree_1: 0,
  Diff_coffrage: null,
  Duree_2: 0,
  Diff_armature: null,
  Duree_3: 0,
  Demarrages_travaux: null,
  Ligne_planning: null,
  Nom_XML: null,
};

function planningRow(overrides = {}) {
  return {
    id: 1,
    NomProjet: PROJECT,
    Service: "Structure",
    ID2: "205",
    Taches: "Plancher haut S2- Coffrage",
    Type_doc: "COFFRAGE",
    Zone: "",
    Groupe: "",
    Ligne_planning: "Manuelle",
    Nom_XML: "",
    Date_limite: "2026-11-18",
    Duree_1: 2,
    Diff_coffrage: "2026-12-02",
    Duree_2: "",
    Diff_armature: "",
    Duree_3: 3,
    Demarrages_travaux: "2026-12-23",
    ...overrides,
  };
}

function referenceRow(overrides = {}) {
  return {
    id: 11,
    NomProjet: PROJECT,
    Service: "Structure",
    NumeroDocument: "205",
    NomDocument: "Plancher haut S2- Coffrage",
    Type_document: "COFFRAGE",
    Zone: "",
    Emetteur: "ARCHI",
    Reference: "IEN-PRO-FAA-Feuille - 22-10 - Plan Projet_SS2",
    Recu: "2026-08-03",
    DateLimite: "2026-11-18",
    DureeLimite: "",
    Retard: "",
    Bloquant: true,
    Archive: false,
    ...overrides,
  };
}

function reset() {
  actionBatches.length = 0;
  signals.length = 0;
  referenceRows = [];
  planningRows = [];
  failReferenceFetch = false;
  invalidateDetailsCache();
}

test("coffrage initialisé : sa donnée d'entrée bloquante perd sa date limite, dans la même écriture", async () => {
  reset();
  planningRows = [planningRow()];
  referenceRows = [referenceRow()];

  await initializePlanningRow(1);

  assert.deepEqual(actionBatches, [[
    ["UpdateRecord", "Planning_Projet", 1, INITIALIZED_ROW_FIELDS],
    ["UpdateRecord", "References2", 11, { DateLimite: "1900-01-01" }],
  ]]);
  assert.equal(referenceSignals().length, 1);
});

test("une donnée d'entrée en retard perd aussi son retard ; sa durée en semaines est gardée", async () => {
  reset();
  planningRows = [planningRow()];
  referenceRows = [referenceRow({ Recu: "", DateLimite: "2026-11-04", DureeLimite: "2", Retard: "41" })];

  await initializePlanningRow(1);

  assert.deepEqual(actionBatches[0][1], [
    "UpdateRecord", "References2", 11, { DateLimite: "1900-01-01", Retard: "" },
  ]);
});

test("toutes les données d'entrée du document sont vidées, bloquantes ou non", async () => {
  reset();
  planningRows = [planningRow()];
  referenceRows = [
    referenceRow(),
    referenceRow({ id: 12, Emetteur: "ETANCHEUR", Bloquant: false, DateLimite: "2026-11-25" }),
  ];

  await initializePlanningRow(1);

  assert.deepEqual(actionBatches[0].slice(1), [
    ["UpdateRecord", "References2", 11, { DateLimite: "1900-01-01" }],
    ["UpdateRecord", "References2", 12, { DateLimite: "1900-01-01" }],
  ]);
});

test("les données d'entrée d'un autre document ou archivées ne bougent pas", async () => {
  reset();
  planningRows = [planningRow()];
  referenceRows = [
    referenceRow({ id: 21, NumeroDocument: "210", NomDocument: "Plancher haut S1- Coffrage" }),
    referenceRow({ id: 22, NomProjet: "AUTRE PROJET" }),
    referenceRow({ id: 23, Archive: true }),
  ];

  await initializePlanningRow(1);

  assert.deepEqual(actionBatches, [[
    ["UpdateRecord", "Planning_Projet", 1, INITIALIZED_ROW_FIELDS],
  ]]);
  assert.deepEqual(referenceSignals(), []);
});

test("données d'entrée déjà sans date : seule la ligne est écrite", async () => {
  reset();
  planningRows = [planningRow()];
  referenceRows = [
    referenceRow({ DateLimite: "1900-01-01", DureeLimite: "1" }),
    // Grist rend ses dates en secondes et un retard nul en 0 : rien à réécrire non plus.
    referenceRow({ id: 12, Emetteur: "ETANCHEUR", DateLimite: -2208988800, Retard: 0 }),
  ];

  await initializePlanningRow(1);

  assert.deepEqual(actionBatches, [[
    ["UpdateRecord", "Planning_Projet", 1, INITIALIZED_ROW_FIELDS],
  ]]);
  assert.deepEqual(referenceSignals(), []);
});

test("données d'entrée illisibles : la ligne est quand même initialisée", async () => {
  reset();
  planningRows = [planningRow()];
  failReferenceFetch = true;

  await initializePlanningRow(1);

  assert.deepEqual(actionBatches, [[
    ["UpdateRecord", "Planning_Projet", 1, INITIALIZED_ROW_FIELDS],
  ]]);
});
