// Rapprochement plans de la liste / taches du planning dans buildExpenseData.
// Les taches sont rangees par identite obligatoire (projet, numero, type) pour ne
// comparer chaque plan qu'a celles qui peuvent lui correspondre : sur un gros
// projet, l'ancienne comparaison a toutes les taches prenait plus d'une seconde et
// figeait les animations. Ce test verifie que le resultat est celui qu'aurait
// donne la comparaison a TOUTES les taches du projet, cas delicats compris.
import test from "node:test";
import assert from "node:assert/strict";

import { buildExpenseData } from "../assets/js/services/projectService.js";
import { findBestPlanningDocumentMatches } from "../assets/js/utils/planningRealisation.js";

const projectRows = [
  { id: 1, Numero_de_projet: "100", Nom_de_projet: "Hôtel Dieu", Avancement: "[]" },
  { id: 2, Numero_de_projet: "200", Nom_de_projet: "Autre projet", Avancement: "[]" },
];

const planningProjectRows = [
  // Cas simple : une seule tache, meme zone.
  { id: 21, NomProjet: "Hôtel Dieu", Service: "Structure", ID2: "COF-01", Taches: "Voile", Type_doc: "COFFRAGE", Zone: "A", Date_Cloture: "2026-07-15" },
  // Meme numero dans deux zones : seul le plan de zone A ou B tranche.
  { id: 22, NomProjet: "Hôtel Dieu", Service: "Structure", ID2: "COF-02", Taches: "Dalle", Type_doc: "COFFRAGE", Zone: "A", Date_Cloture: "2026-07-16" },
  { id: 23, NomProjet: "Hôtel Dieu", Service: "Structure", ID2: "COF-02", Taches: "Dalle", Type_doc: "COFFRAGE", Zone: "B", Date_Cloture: null },
  // Type ecrit autrement et accents dans le numero.
  { id: 24, NomProjet: "Hôtel Dieu", Service: "Structure", ID2: "ARM-É3", Taches: "Poteau", Type_doc: "Plan d'armatures", Zone: "", Date_Cloture: "2026-08-01" },
  // Meme numero et meme type, mais dans un autre projet : jamais rapproche.
  { id: 25, NomProjet: "Autre projet", Service: "Structure", ID2: "COF-01", Taches: "Voile", Type_doc: "COFFRAGE", Zone: "A", Date_Cloture: "2026-09-01" },
  // Meme numero, autre type : jamais rapproche.
  { id: 26, NomProjet: "Hôtel Dieu", Service: "Structure", ID2: "COF-01", Taches: "Voile", Type_doc: "NDC", Zone: "A", Date_Cloture: "2026-10-01" },
  // Tache sans numero : ne peut correspondre a rien.
  { id: 27, NomProjet: "Hôtel Dieu", Service: "Structure", ID2: "", Taches: "Voile", Type_doc: "COFFRAGE", Zone: "A", Date_Cloture: "2026-11-01" },
];

const listePlanRows = [
  { id: 11, Nom_projet: "Hôtel Dieu", Service: "Structure", NumeroDocument: "COF-01", Designation: "Voile", Type_document: "COFFRAGE", Zone: "A" },
  { id: 12, Nom_projet: "Hôtel Dieu", Service: "Structure", NumeroDocument: "COF-02", Designation: "Dalle", Type_document: "COFFRAGE", Zone: "B" },
  // Zone vide face a deux zones possibles : ambigu, aucun rapprochement.
  { id: 13, Nom_projet: "Hôtel Dieu", Service: "Structure", NumeroDocument: "COF-02", Designation: "Dalle", Type_document: "COFFRAGE", Zone: "" },
  { id: 14, Nom_projet: "Hôtel Dieu", Service: "Structure", NumeroDocument: "arm é3", Designation: "Poteau", Type_document: "ARMATURES", Zone: "N1" },
  // Aucun equivalent dans le planning.
  { id: 15, Nom_projet: "Hôtel Dieu", Service: "Structure", NumeroDocument: "COF-99", Designation: "Mur", Type_document: "COFFRAGE", Zone: "A" },
  { id: 16, Nom_projet: "Autre projet", Service: "Structure", NumeroDocument: "COF-01", Designation: "Voile", Type_document: "COFFRAGE", Zone: "A" },
];

function build() {
  return buildExpenseData({
    projectRows,
    budgetRows: [],
    listePlanRows,
    planningProjectRows,
    projectTeamRows: [],
    timesheetRows: [],
    timeSegmentRows: [],
    timeRealRows: [],
    teamRows: [],
    timeOutRows: [],
  });
}

// Ce qu'aurait donne la comparaison a toutes les taches du projet.
function expectedMatch(project, record) {
  const candidates = planningProjectRows
    .filter((row) => row.NomProjet === project.name)
    .map((row) => ({
      rowId: row.id,
      source: {
        project: project.name,
        service: row.Service,
        documentNumber: row.ID2,
        typeDocument: row.Type_doc,
        zone: row.Zone,
        designation: row.Taches,
      },
    }));
  const matches = findBestPlanningDocumentMatches(
    {
      project: project.name,
      service: record.Service,
      documentNumber: record.NumeroDocument,
      typeDocument: record.Type_document,
      zone: record.Zone,
      designation: record.Designation,
    },
    candidates,
    (candidate) => candidate.source
  );
  return matches.length === 1 ? matches[0].rowId : null;
}

test("chaque plan est rapproche comme si toutes les taches du projet etaient comparees", () => {
  const { projects } = build();
  let compared = 0;
  projects.forEach((project) => {
    project.avancementRecords.forEach((record) => {
      assert.equal(
        record.PlanningRowId,
        expectedMatch(project, record),
        `${project.name} / plan ${record.id}`
      );
      compared += 1;
    });
  });
  assert.equal(compared, listePlanRows.length);
});

test("les cas delicats donnent le resultat attendu", () => {
  const { projects } = build();
  const byId = new Map(projects.flatMap((project) =>
    project.avancementRecords.map((record) => [`${project.id}:${record.id}`, record])));
  assert.equal(byId.get("1:11").PlanningRowId, 21, "meme zone");
  assert.equal(byId.get("1:11").Date_Cloture, "2026-07-15");
  assert.equal(byId.get("1:12").PlanningRowId, 23, "zone B parmi A et B");
  assert.equal(byId.get("1:13").PlanningRowId, null, "zone vide face a deux zones : ambigu");
  assert.equal(byId.get("1:14").PlanningRowId, 24, "type et accents normalises");
  assert.equal(byId.get("1:15").PlanningRowId, null, "aucun equivalent");
  assert.equal(byId.get("2:16").PlanningRowId, 25, "l'autre projet garde sa propre tache");
});
