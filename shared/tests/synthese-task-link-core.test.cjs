const test = require("node:test");
const assert = require("node:assert/strict");
const link = require("../synthese-task-link-core.js");

const P = "HOTEL DIEU", Z = "ZONE 1A (BAT A3, A4)";
const row = (id, o) => ({ id, NomProjet: P, Service: "Synthese", Zone: Z, Type_doc: "", Etage: false, Ordre: null, Parent: "", Nature: "", ID2: "", Indice: "", Realise: 0, Date_Realise: null, ...o });
const planning = [
  row(1, { Taches: "R01", Etage: true }),
  row(2, { Taches: "CYCLE 1", Nature: "Cycle", Groupe: "R01" }),
  row(3, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Parent: "2" }),
  row(4, { Taches: "CYCLE 2", Nature: "Cycle", Groupe: "R01" }),
  row(5, { Taches: "PLAN SYT CYCLE 2", Nature: "Sous-groupe", Groupe: "R01", Parent: "4" }),
  row(6, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Parent: "5" }),
  row(7, { Taches: "Plan de synthèse réseaux niv r01", Groupe: "r01", Parent: "" }),
  row(8, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Service: "Structure" }),
  row(9, { Taches: "HTD-PET-Z1A-R+1-SYT-EXE-RSX", Type_doc: "PLAN DE RESEAUX", ID2: "3200" }),
];

test("étages et motifs", () => {
  assert.deepEqual(link.readFloors(planning, P), [{ zone: Z, level: "R01" }]);
  assert.deepEqual(link.listTaskPatterns(planning, P), ["PLAN DE SYNTHESE RESEAUX NIV {E}"]);
});

test("tâches d'un document : ordre des cycles, hors cycle à la fin, autres services et miroirs exclus", () => {
  const tasks = link.findDocumentTasks(planning, { project: P, zone: "zone 1a bat a3 a4", level: "R01", pattern: "PLAN DE SYNTHESE RESEAUX NIV {E}" });
  assert.deepEqual(tasks.map((t) => t.id), [3, 6, 7]);
});

test("Ordre du cycle prime sur l'id", () => {
  const swapped = planning.map((r) => (r.id === 2 ? { ...r, Ordre: 2 } : r.id === 4 ? { ...r, Ordre: 1 } : r));
  assert.deepEqual(link.findDocumentTasks(swapped, { project: P, zone: Z, level: "R01", pattern: "PLAN DE SYNTHESE RESEAUX NIV {E}" }).map((t) => t.id), [6, 3, 7]);
});

const doc = (Indice, DateDiffusion, o) => ({ Nom_projet: P, Service: "Synthese", NumeroDocument: "3200", Indice, DateDiffusion, ...o });
const linked = row(3, { Taches: "X", ID2: "3200", Indice: "A" });

test("indice diffusé → 100 et la première date ; secondes Grist acceptées", () => {
  assert.deepEqual(link.computeLinkedTaskUpdate(linked, [doc("A", 1797379200), doc("A", "2026-12-20"), doc("0", "2026-12-01")]),
    { Realise: 100, Date_Realise: "2026-12-16" });
});

test("déjà à jour (date stockée en secondes) → rien", () => {
  assert.equal(link.computeLinkedTaskUpdate({ ...linked, Realise: 100, Date_Realise: 1797379200 }, [doc("a", "2026-12-16")]), null);
});

test("diffusion supprimée → retour à 0 ; jamais diffusée et à 0 → rien", () => {
  assert.deepEqual(link.computeLinkedTaskUpdate({ ...linked, Realise: 100, Date_Realise: "2026-12-16" }, []), { Realise: 0, Date_Realise: null });
  assert.equal(link.computeLinkedTaskUpdate(linked, [doc("A", null), doc("A", "2026-12-16", { Service: "Structure" })]), null);
});

test("tâche non reliée ou ligne miroir → null", () => {
  assert.equal(link.computeLinkedTaskUpdate(row(3, { Taches: "X" }), [doc("A", "2026-12-16")]), null);
  assert.equal(link.computeLinkedTaskUpdate(planning[8], [doc("A", "2026-12-16")]), null);
});

test("changement de N° : seules les tâches Synthèse du projet qui portaient l'ancien N°", () => {
  const rows = [row(3, { Taches: "A", ID2: "3200" }), row(4, { Taches: "B", ID2: "3200", NomProjet: "AUTRE" }), planning[8]];
  assert.deepEqual(link.buildTaskNumberRenameAction(rows, { project: P, oldNumber: "3200", newNumber: "3210" }),
    ["BulkUpdateRecord", "Planning_Projet", [3], { ID2: ["3210"] }]);
  assert.equal(link.buildTaskNumberRenameAction(rows, { project: P, oldNumber: "9", newNumber: "10" }), null);
});

test("toIsoDate", () => {
  assert.equal(link.toIsoDate(1797379200), "2026-12-16");
  assert.equal(link.toIsoDate("2026-12-16T00:00:00Z"), "2026-12-16");
  assert.equal(link.toIsoDate(new Date(Date.UTC(2026, 11, 16))), "2026-12-16");
  assert.equal(link.toIsoDate(null), "");
  assert.equal(link.toIsoDate("n'importe quoi"), "");
});
