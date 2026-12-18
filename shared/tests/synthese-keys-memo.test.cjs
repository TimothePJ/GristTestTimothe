// Fluidité de la fenêtre « Ajouter des documents » : clés gardées en mémoire et index des tâches.
// Les résultats doivent être exactement ceux des règles d'origine (recopiées ici comme référence).
const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("../document-codification-core.js");
const link = require("../synthese-task-link-core.js");

// --- Règles d'origine, sans mémoire ---

const stripAccents = (value) => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "");
const reference = {
  foldText: (value) => stripAccents(value).replace(/\s+/g, " ").trim().toLocaleLowerCase("fr"),
  zoneKey(value) {
    const text = String(value ?? "").trim();
    if (!text || text.toLocaleLowerCase("fr") === "sans zone") return "";
    return stripAccents(text).toLocaleLowerCase("fr").replace(/[^a-z0-9]+/g, "");
  },
  levelKey: (value) => stripAccents(value)
    .toLocaleLowerCase("fr")
    .replace(/\+\s*(?=\d)/g, "p")
    .replace(/[-–−]\s*(?=\d)/g, "m")
    .replace(/[^a-z0-9]+/g, ""),
};

const TRICKY = [
  "", " ", "\t\n", "Sans zone", " sans ZONE ", "SANS  ZONE", "Sans zóne", "ZONE 1A (BAT A3, A4)", "zone 1a bat a3 a4",
  "Zone 2A (Bât C)", "ÉTAGE  R+1", "R+1", "r + 1", "R1", "R-1", "R - 1", "R–2", "R−3", "RDC", "Rez-de-chaussée",
  "PLAN DE SYNTHÈSE RÉSEAUX NIV {E}", "Plan de synthese reseaux niv R01", "Synthèse", "SYNTHESE", " synthese ",
  "étage", " R01 ", "Œuvre", "ß", "İ", "😀 zone", "a|b", "0", "-0", "NaN",
  null, undefined, 0, 1, -1, 3.5, NaN, true, false, ["R", 1], { toString: () => "R+2" },
];

test("clés gardées en mémoire : mêmes résultats que les règles d'origine (accents, espaces, casse, null, nombres…)", () => {
  for (const name of ["foldText", "zoneKey", "levelKey"]) {
    for (let pass = 0; pass < 2; pass += 1) {
      TRICKY.forEach((value) => {
        assert.equal(c[name](value), reference[name](value), `${name}(${String(value)}) — passage ${pass + 1}`);
      });
    }
  }
});

test("clés gardées en mémoire : au-delà de la borne (mémoire vidée), les résultats restent justes", () => {
  for (let i = 0; i < 12000; i += 1) {
    const value = `Zone ${i} R+${i % 7} Étage`;
    assert.equal(c.zoneKey(value), reference.zoneKey(value));
    assert.equal(c.levelKey(value), reference.levelKey(value));
    assert.equal(c.foldText(value), reference.foldText(value));
  }
  TRICKY.forEach((value) => {
    assert.equal(c.zoneKey(value), reference.zoneKey(value));
    assert.equal(c.levelKey(value), reference.levelKey(value));
    assert.equal(c.foldText(value), reference.foldText(value));
  });
});

test("clés gardées en mémoire : un texte déjà vu n'est pas recalculé", () => {
  const original = String.prototype.normalize;
  let calls = 0;
  // eslint-disable-next-line no-extend-native
  String.prototype.normalize = function counted(...args) { calls += 1; return original.apply(this, args); };
  try {
    const value = `ZONE MÉMOIRE ${Date.now()}`;
    c.zoneKey(value);
    c.levelKey(value);
    c.foldText(value);
    const first = calls;
    assert.ok(first > 0);
    for (let i = 0; i < 50; i += 1) {
      c.zoneKey(value);
      c.levelKey(value);
      c.foldText(value);
    }
    assert.equal(calls, first, "aucun nouveau calcul pour un texte déjà vu");
  } finally {
    String.prototype.normalize = original; // eslint-disable-line no-extend-native
  }
});

// --- Index des tâches : mêmes tâches, même ordre que findDocumentTasks d'origine ---

const PLACEHOLDER = "{E}";
const text = (value) => String(value ?? "").trim();
const taskName = (row) => text(row?.Taches ?? row?.Tache);
function referenceFind(planningRows, { project, zone, level, pattern } = {}) {
  const isTask = (row) => reference.foldText(row?.Service) === "synthese" && !text(row?.Type_doc) && Boolean(taskName(row)) && !row?.Etage;
  const rows = planningRows || [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const readOrder = (value) => {
    const raw = text(value).replace(",", ".");
    if (!raw) return null;
    const number = Number(raw);
    return Number.isFinite(number) ? number : null;
  };
  const rootCycle = (row) => {
    let root = null;
    let current = row;
    const visited = new Set();
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      const parentId = Number(text(current.Parent));
      const parent = Number.isInteger(parentId) && parentId > 0 ? byId.get(parentId) : null;
      const nature = parent ? reference.foldText(parent.Nature) : "";
      if (!parent || (nature !== "cycle" && nature !== "sous-groupe")) break;
      root = parent;
      current = parent;
    }
    return root;
  };
  const matches = rows.filter((row) => isTask(row) && text(row.NomProjet) === text(project)
    && reference.zoneKey(row.Zone) === reference.zoneKey(zone) && reference.levelKey(row.Groupe) === reference.levelKey(level)
    && reference.foldText(taskName(row)) === reference.foldText(String(pattern ?? "").split(PLACEHOLDER).join(text(row.Groupe))));
  const key = (row) => {
    const cycle = rootCycle(row);
    return [cycle ? readOrder(cycle.Ordre) ?? Infinity : Infinity, cycle ? cycle.id : Infinity, readOrder(row.Ordre) ?? Infinity, row.id];
  };
  return matches.map((row) => ({ row, key: key(row) })).sort((a, b) => {
    for (let i = 0; i < 4; i += 1) if (a.key[i] !== b.key[i]) return a.key[i] < b.key[i] ? -1 : 1;
    return 0;
  }).map((item) => item.row);
}

const P = "HOTEL DIEU";
const Z = "ZONE 1A (BAT A3, A4)";
const row = (id, o) => ({ id, NomProjet: P, Service: "Synthese", Zone: Z, Type_doc: "", Etage: false, Ordre: null, Parent: "", Nature: "", ID2: "", Indice: "", ...o });
const PLANNING = [
  row(1, { Taches: "R01", Etage: true }),
  row(2, { Taches: "CYCLE 1", Nature: "Cycle", Groupe: "R01", Ordre: "2" }),
  row(3, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Parent: "2" }),
  row(4, { Taches: "CYCLE 2", Nature: "Cycle", Groupe: "R01", Ordre: "1,5" }),
  row(5, { Taches: "PLAN SYT CYCLE 2", Nature: "Sous-groupe", Groupe: "R01", Parent: "4" }),
  row(6, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Parent: "5", Ordre: "3" }),
  row(7, { Taches: "Plan de synthèse réseaux niv r01", Groupe: "r01", Parent: "" }),
  row(8, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Service: "Structure" }),
  row(9, { Taches: "HTD-PET-Z1A-R+1-SYT-EXE-RSX", Type_doc: "PLAN DE RESEAUX", ID2: "3200" }),
  row(10, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R+1", Groupe: "R+1", Zone: "zone 1a bat a3 a4" }),
  row(11, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Zone: "" }),
  row(12, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Zone: "Sans zone", Ordre: "1" }),
  row(13, { Taches: "PLAN DE SYNTHESE RESERVATIONS NIV R01", Groupe: "R01", Parent: "13" }),
  row(14, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", NomProjet: "AUTRE" }),
  row(15, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Ordre: "0", Parent: "99" }),
  row(16, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Etage: true }),
];

test("index des tâches : chaque recherche rend ce que rendait findDocumentTasks (étages, zones, motifs, projets)", () => {
  const zones = [Z, "zone 1a bat a3 a4", "", "Sans zone", "AUTRE ZONE", null];
  const levels = ["R01", "r 01", "R+1", "R1", "", undefined];
  const patterns = ["PLAN DE SYNTHESE RESEAUX NIV {E}", "PLAN DE SYNTHESE RESERVATIONS NIV {E}", "{E}", "", null, "PLAN DE SYNTHESE RESEAUX NIV R01"];
  for (const project of [P, "AUTRE", ""]) {
    const index = link.indexDocumentTasks(PLANNING, project);
    zones.forEach((zone) => levels.forEach((level) => patterns.forEach((pattern) => {
      const expected = referenceFind(PLANNING, { project, zone, level, pattern }).map((r) => r.id);
      assert.deepEqual(index.find({ zone, level, pattern }).map((r) => r.id), expected, `${project} / ${zone} / ${level} / ${pattern}`);
      assert.deepEqual(link.findDocumentTasks(PLANNING, { project, zone, level, pattern }).map((r) => r.id), expected);
    })));
  }
  assert.deepEqual(link.indexDocumentTasks(PLANNING, P).find({ zone: Z, level: "R01", pattern: "PLAN DE SYNTHESE RESEAUX NIV {E}" }).map((r) => r.id),
    [6, 3, 15, 7], "cycle 2 (Ordre 1,5) puis cycle 1, puis hors cycle par Ordre puis id");
  assert.deepEqual(link.indexDocumentTasks(null, P).find({ zone: Z, level: "R01", pattern: "{E}" }), []);
});
