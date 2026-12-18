const test = require("node:test");
const assert = require("node:assert/strict");
const plan = require("../synthese-document-plan-core.js");

const P = "HOTEL DIEU", Z = "ZONE 1A (BAT A3, A4)";
const PATTERN = "PLAN DE SYNTHESE RESEAUX NIV {E}";
const HTD = {
  separator: "-", empty: "-",
  segments: [{ kind: "text", value: "HTD" }, { kind: "text", value: "PET" }, { kind: "zone" },
    { kind: "level" }, { kind: "text", value: "SYT" }, { kind: "text", value: "EXE" }, { kind: "type" }],
  zones: [{ name: Z, code: "Z1A" }, { name: "ZONE 2A (BAT C)", code: "Z2A" }],
  levels: [{ name: "RDB", code: "RCB" }, { name: "RDH", code: "RCH" }, { name: "R01", code: "R+1" }, { name: "R02", code: "R+2" }],
  manualFloors: [], documents: [],
  types: [{ type: "PLAN DE RESEAUX", code: "RSX", selected: true, start: 3000, levelStep: 100, zoneStep: 1,
    digits: 0, task: PATTERN, indices: ["0", "A", "B"], emitters: [] }],
};
const row = (id, o) => ({ id, NomProjet: P, Service: "Synthese", Zone: Z, Type_doc: "", Etage: false, Ordre: null, Parent: "", Nature: "", ID2: "", Indice: "", Realise: 0, Date_Realise: null, ...o });
const planning = [
  row(1, { Taches: "R01", Etage: true }),
  row(2, { Taches: "CYCLE 1", Nature: "Cycle", Groupe: "R01" }),
  row(3, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Parent: "2" }),
  row(4, { Taches: "CYCLE 2", Nature: "Cycle", Groupe: "R01" }),
  row(5, { Taches: "PLAN SYT CYCLE 2", Nature: "Sous-groupe", Groupe: "R01", Parent: "4" }),
  row(6, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Parent: "5" }),
  row(7, { Taches: "Plan de synthèse réseaux niv r01", Groupe: "r01", Parent: "" }),
];
const floorR01 = [{ zone: Z, level: "R01", manual: false, selected: true }];
const build = (extra) => plan.buildPreview({ project: P, config: HTD, floors: floorR01, planningRows: planning.slice(0, 6), documentRows: [], overrides: new Map(), ...extra });
const doc = (number, type, o) => ({ NumeroDocument: number, Type_document: type, Service: "Synthese", Nom_projet: P, ...o });

test("étage du planning avec 2 tâches → Nouveau, N° et nom codifiés, indices 0 et A", () => {
  const [r] = build();
  assert.equal(r.status, "new");
  assert.equal(r.number, "3200");
  assert.equal(r.name, "HTD-PET-Z1A-R+1-SYT-EXE-RSX");
  assert.deepEqual(r.tasks.map((t) => [t.id, t.indice]), [[3, "0"], [6, "A"]]);
  assert.equal(r.exists, false);
  assert.equal(r.key, "zone1abata3a4|r01|plan de reseaux");
});

test("étage ajouté à la main → Sans tâche", () => {
  const [r] = build({ floors: [{ zone: Z, level: "R05", manual: true, selected: true }] });
  assert.equal(r.status, "no-task");
  assert.deepEqual(r.tasks, []);
});

test("N° déjà pris par un autre type → ⚠ N° pris, création refusée", () => {
  const rows = build({ documentRows: [doc("3200", "PLAN DE RESERVATIONS")] });
  assert.equal(rows[0].status, "number-taken");
  assert.equal(plan.canCreate(rows).ok, false);
  assert.equal(plan.canCreate(rows).blocking.length, 1);
});

test("registre : document retrouvé malgré un nouveau départ → Existe ; N° disparu → Introuvable décoché", () => {
  const config = { ...HTD, documents: [{ zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3200" }],
    types: [{ ...HTD.types[0], start: 5000 }] };
  const [exists] = build({ config, documentRows: [doc("3200", "PLAN DE RESEAUX")] });
  assert.equal(exists.status, "exists");
  assert.equal(exists.number, "3200");
  const [missing] = build({ config, documentRows: [] });
  assert.equal(missing.status, "missing");
  assert.equal(missing.number, "3200");
  assert.equal(missing.selected, false);
});

test("ID2 inconnu = vide ; ID2 d'un autre document existant → ⚠ Tâche déjà reliée", () => {
  const unknown = planning.slice(0, 6).map((r) => (r.id === 3 ? { ...r, ID2: "9999" } : r));
  const [a] = build({ planningRows: unknown });
  assert.equal(a.status, "new");
  assert.deepEqual(a.tasks.map((t) => [t.linkedTo, t.indice]), [["", "0"], ["", "A"]]);
  const linked = planning.slice(0, 6).map((r) => (r.id === 6 ? { ...r, ID2: "4000" } : r));
  const [b] = build({ planningRows: linked, documentRows: [doc("4000", "PLAN DE RESERVATIONS")] });
  assert.equal(b.status, "task-linked");
  assert.deepEqual(b.tasks.map((t) => [t.id, t.linkedTo, t.indice]), [[3, "", "0"], [6, "4000", null]]);
});

test("surcharge N° saisi → utilisé, et doublon entre deux lignes cochées détecté", () => {
  const [one] = build({ overrides: new Map([["zone1abata3a4|r01|plan de reseaux", { number: "3999" }]]) });
  assert.equal(one.number, "3999");
  assert.equal(one.status, "new");
  const floors = [...floorR01, { zone: Z, level: "R02", manual: true, selected: true }];
  const overrides = new Map([
    ["zone1abata3a4|r01|plan de reseaux", { number: "3999" }],
    ["zone1abata3a4|r02|plan de reseaux", { number: "3999" }],
  ]);
  const rows = build({ floors, overrides });
  assert.deepEqual(rows.map((r) => r.status), ["number-taken", "number-taken"]);
  assert.equal(plan.canCreate(rows).ok, false);
});

test("plus de tâches que d'indices → l'alphabet continue", () => {
  const four = [1, 2, 3, 4].map((id) => row(id, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01" }));
  const [r] = build({ planningRows: four });
  assert.deepEqual(r.tasks.map((t) => t.indice), ["0", "A", "B", "C"]);
});

const planningTableColumns = {
  id: [1], NomProjet: [P], Zone: ["AUTRE ZONE"], Service: ["Synthese"], Taches: [""], Type_doc: [""],
  ID2: [""], Indice: [""], Groupe: [""],
};
const common = (rows, extra) => ({
  project: P, service: "Synthese", rows, rawCodification: "", projets2RowIds: [7, 8],
  planningTable: planningTableColumns, documentRows: [], defaultDate: "1900-01-01",
  config: { ...HTD, types: [{ ...HTD.types[0], emitters: ["Plan d’exécution CVC", "Plan d’exécution ELE"] }] }, ...extra,
});

test("actions : un seul lot, dans l'ordre Projets2, ListePlan, ancre, miroirs, References2, tâches", () => {
  const config = common([]).config;
  const preview = build({ config });
  const { actions, counts } = plan.buildCreationActions(common(preview));
  assert.deepEqual(actions.map((a) => [a[0], a[1]]), [
    ["BulkUpdateRecord", "Projets2"], ["BulkAddRecord", "ListePlan_NDC_COF"], ["AddRecord", "Planning_Projet"],
    ["BulkAddRecord", "Planning_Projet"], ["BulkAddRecord", "References2"], ["BulkUpdateRecord", "Planning_Projet"],
  ]);
  assert.deepEqual(counts, { documents: 1, references: 2, tasks: 2 });
  assert.deepEqual(JSON.parse(actions[0][3].Codification[0]).services.Synthese.documents,
    [{ zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3200" }]);
  assert.equal(actions[3][3].Groupe[0], "");
  assert.equal(actions[3][3].ID2[0], "3200");
  assert.deepEqual(actions[5], ["BulkUpdateRecord", "Planning_Projet", [3, 6], { ID2: ["3200", "3200"], Indice: ["0", "A"] }]);
});

test("un seul id Projets2 → UpdateRecord ; aucune ancre si la zone existe", () => {
  const preview = build();
  const table = { ...planningTableColumns, Zone: [Z] };
  const { actions } = plan.buildCreationActions(common(preview, { projets2RowIds: [7], planningTable: table }));
  assert.equal(actions[0][0], "UpdateRecord");
  assert.equal(actions.filter((a) => a[0] === "AddRecord").length, 0);
});

test("R1 : tâche reliée ailleurs mais document nouveau → ligne ListePlan créée, tâche étrangère laissée", () => {
  const linked = planning.slice(0, 6).map((r) => (r.id === 6 ? { ...r, ID2: "4000", Indice: "A" } : r));
  const documentRows = [doc("4000", "PLAN DE RESERVATIONS")];
  const preview = build({ planningRows: linked, documentRows });
  assert.equal(preview[0].status, "task-linked");
  const { actions, counts } = plan.buildCreationActions(common(preview, { documentRows }));
  assert.ok(actions.some((a) => a[0] === "BulkAddRecord" && a[1] === "ListePlan_NDC_COF"));
  assert.equal(counts.documents, 1);
  const update = actions.find((a) => a[0] === "BulkUpdateRecord" && a[1] === "Planning_Projet");
  assert.deepEqual(update[2], [3]);
});

test("ligne N° pris ou décochée ou Existe → aucune écriture", () => {
  const taken = build({ documentRows: [doc("3200", "PLAN DE RESERVATIONS")] });
  assert.deepEqual(plan.buildCreationActions(common(taken)).actions.map((a) => a[1]), ["Projets2"]);
  const off = build({ overrides: new Map([["zone1abata3a4|r01|plan de reseaux", { selected: false }]]) });
  assert.deepEqual(plan.buildCreationActions(common(off)).counts, { documents: 0, references: 0, tasks: 0 });
});

// --- Fix round 1 ---
const KEY = "zone1abata3a4|r01|plan de reseaux";
const registered = { ...HTD, documents: [{ zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3200" }] };
const existingDoc = doc("3200", "PLAN DE RESEAUX", { Designation: "NOM EXISTANT" });

test("Créer avec seulement une ligne Existe → Projets2 écrit, réglage édité conservé", () => {
  const config = { ...registered, separator: "_" };
  const preview = build({ config, documentRows: [existingDoc] });
  assert.equal(preview[0].status, "exists");
  const { actions, counts } = plan.buildCreationActions(common(preview, { config, documentRows: [existingDoc] }));
  assert.equal(actions[0][1], "Projets2");
  assert.equal(JSON.parse(actions[0][3].Codification[0]).services.Synthese.separator, "_");
  assert.equal(counts.documents, 0);
});

test("tâche reliée ailleurs : reliée via overrides.indices écrite, intacte non écrite", () => {
  const linked = planning.slice(0, 6).map((r) => (r.id === 6 ? { ...r, ID2: "4000", Indice: "A" } : r));
  const documentRows = [doc("4000", "PLAN DE RESERVATIONS")];
  const untouched = build({ planningRows: linked, documentRows });
  assert.deepEqual(plan.buildCreationActions(common(untouched, { documentRows })).actions.at(-1)[2], [3]);
  const relinked = build({ planningRows: linked, documentRows, overrides: new Map([[KEY, { indices: ["0", "B"] }]]) });
  const last = plan.buildCreationActions(common(relinked, { documentRows })).actions.at(-1);
  assert.deepEqual(last, ["BulkUpdateRecord", "Planning_Projet", [3, 6], { ID2: ["3200", "3200"], Indice: ["0", "B"] }]);
});

test("Existe : tâche libre → indice proposé (pas vide) ; tâche déjà à ce N° garde son indice ; pas de réécriture", () => {
  const rows = planning.slice(0, 6).map((r) => (r.id === 3 ? { ...r, ID2: "3200", Indice: "0" } : r));
  const preview = build({ planningRows: rows, config: registered, documentRows: [existingDoc] });
  assert.deepEqual(preview[0].tasks.map((t) => [t.id, t.indice]), [[3, "0"], [6, "A"]]);
  const { actions, counts } = plan.buildCreationActions(common(preview, { config: registered, documentRows: [existingDoc] }));
  assert.deepEqual(actions.at(-1), ["BulkUpdateRecord", "Planning_Projet", [6], { ID2: ["3200"], Indice: ["A"] }]);
  assert.equal(counts.tasks, 1);
  const done = rows.map((r) => (r.id === 6 ? { ...r, ID2: "3200", Indice: "A" } : r));
  const p2 = build({ planningRows: done, config: registered, documentRows: [existingDoc] });
  assert.equal(plan.buildCreationActions(common(p2, { config: registered, documentRows: [existingDoc] })).actions.at(-1)[1], "Projets2");
});

test("Existe : N° et nom saisis ignorés, nom = Designation du document existant", () => {
  const overrides = new Map([[KEY, { number: "9", name: "AUTRE" }]]);
  const [r] = build({ config: registered, documentRows: [existingDoc], overrides });
  assert.equal(r.status, "exists");
  assert.equal(r.number, "3200");
  assert.equal(r.name, "NOM EXISTANT");
});

test("canCreate bloque N° vide, nom vide, N° de 51 caractères", () => {
  const bad = (o) => plan.canCreate(build({ overrides: new Map([[KEY, o]]) }));
  assert.equal(bad({ number: "" }).ok, false);
  assert.equal(bad({ name: "  " }).ok, false);
  assert.equal(bad({ number: "1".repeat(51) }).ok, false);
  assert.equal(bad({ number: "1".repeat(50) }).ok, true);
});

// R13 : le registre n'est jamais élagué automatiquement (pas de doublon d'un document au N° changé ailleurs).
const r13Config = { ...HTD, documents: [
  { zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3200" },
  { zone: Z, level: "R02", type: "PLAN DE RESEAUX", number: "3300" }] };
const r13Floors = [...floorR01, { zone: Z, level: "R02", manual: true, selected: true }, { zone: Z, level: "R03", manual: true, selected: true }];
const r13Docs = [doc("3300", "PLAN DE RESEAUX", { Designation: "X" })];
const writtenRegistry = (actions) => JSON.parse(actions[0][3].Codification[0]).services.Synthese.documents;

test("R13 : Introuvable décoché ; après Créer ou Enregistrer, l'entrée au N° absent est gardée", () => {
  const preview = build({ config: r13Config, floors: r13Floors, documentRows: r13Docs });
  assert.deepEqual(preview.map((r) => [r.status, r.selected]), [["missing", false], ["exists", true], ["no-task", true]]);
  const created = plan.buildCreationActions(common(preview, { config: r13Config, documentRows: r13Docs }));
  assert.deepEqual(writtenRegistry(created.actions).map((d) => d.number).sort(), ["3000", "3200", "3300"]);
  const saved = plan.buildCreationActions(common([], { config: r13Config, documentRows: r13Docs }));
  assert.deepEqual(writtenRegistry(saved.actions).map((d) => d.number).sort(), ["3200", "3300"]);
});

test("R13 : ligne Introuvable cochée puis créée → une seule entrée pour zone × niveau × type, au N° créé", () => {
  const r01 = (documents) => documents.filter((d) => d.level === "R01");
  const ticked = build({ config: r13Config, floors: r13Floors, documentRows: r13Docs, overrides: new Map([[KEY, { selected: true }]]) });
  const same = plan.buildCreationActions(common(ticked, { config: r13Config, documentRows: r13Docs }));
  assert.equal(same.counts.documents, 2);
  assert.deepEqual(r01(writtenRegistry(same.actions)), [{ zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3200" }]);
  const renumbered = build({ config: r13Config, floors: r13Floors, documentRows: r13Docs, overrides: new Map([[KEY, { selected: true, number: "3250" }]]) });
  const next = plan.buildCreationActions(common(renumbered, { config: r13Config, documentRows: r13Docs }));
  assert.deepEqual(r01(writtenRegistry(next.actions)), [{ zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3250" }]);
});

test("valeurs écrites : ListePlan, ancre, miroir, References2 ; DateLimite par défaut", () => {
  const preview = build({ config: common([]).config });
  const { actions } = plan.buildCreationActions(common(preview, { defaultDate: "" }));
  const col = (a, name) => a[3][name][0];
  const lp = actions.find((a) => a[1] === "ListePlan_NDC_COF");
  assert.deepEqual(["Nom_projet", "NumeroDocument", "Type_document", "Zone", "Designation", "Service"].map((n) => col(lp, n)),
    [P, "3200", "PLAN DE RESEAUX", Z, "HTD-PET-Z1A-R+1-SYT-EXE-RSX", "Synthese"]);
  const anchor = actions.find((a) => a[0] === "AddRecord");
  assert.equal(anchor[3].Zone, Z);
  assert.equal(anchor[3].Service, "Synthese");
  assert.equal(anchor[3].Taches, "");
  assert.equal(anchor[3].NomProjet, P);
  const mirror = actions.find((a) => a[0] === "BulkAddRecord" && a[1] === "Planning_Projet");
  assert.deepEqual(["NomProjet", "ID2", "Taches", "Type_doc", "Zone", "Service", "Groupe"].map((n) => col(mirror, n)),
    [P, "3200", "HTD-PET-Z1A-R+1-SYT-EXE-RSX", "PLAN DE RESEAUX", Z, "Synthese", ""]);
  const refs = common(preview);
  const ref = plan.buildCreationActions(refs).actions.find((a) => a[1] === "References2");
  assert.equal(col(ref, "Recu"), "1900-01-01");
  assert.equal(col(ref, "DateLimite"), "1900-01-01");
  const ref2 = plan.buildCreationActions(common(preview, { defaultDate: "2026-01-05" })).actions.find((a) => a[1] === "References2");
  assert.deepEqual(["Recu", "DateLimite", "Reference", "Indice", "DescriptionObservations", "Emetteur"].map((n) => col(ref2, n)),
    ["1900-01-01", "2026-01-05", "_", "-", "EN ATTENTE", "Plan d’exécution CVC"]);
});

test("§7.3 : tâche passée non reliée qui portait ce N° → ID2 et Indice vidés, non comptée", () => {
  const rows = planning.slice(0, 6).map((r) => (r.id === 6 ? { ...r, ID2: "3200", Indice: "A" } : r));
  const preview = build({ planningRows: rows, overrides: new Map([[KEY, { indices: ["0", null] }]]) });
  const { actions, counts } = plan.buildCreationActions(common(preview));
  assert.deepEqual(actions.at(-1), ["BulkUpdateRecord", "Planning_Projet", [3, 6], { ID2: ["3200", ""], Indice: ["0", ""] }]);
  assert.equal(counts.tasks, 1);
});

// --- Revue finale ---
const threeTasks = [1, 2, 3].map((id) => row(id, { Taches: PATTERN.replace("{E}", "R01"), Groupe: "R01" }));
const withIndices = (indices) => ({ ...HTD, types: [{ ...HTD.types[0], indices }] });

test("indices toujours croissants : suite « 0 B A » → 0, B, C ; « 0 A A » → 0, A, B", () => {
  const [a] = build({ planningRows: threeTasks, config: withIndices(["0", "B", "A"]) });
  assert.deepEqual(a.tasks.map((t) => t.indice), ["0", "B", "C"]);
  const [b] = build({ planningRows: threeTasks, config: withIndices(["0", "A", "A"]) });
  assert.deepEqual(b.tasks.map((t) => t.indice), ["0", "A", "B"]);
});

test("indices croissants : la première tâche reliée est gardée, une non reliée reste null", () => {
  const overrides = new Map([[KEY, { indices: [null, "B", "A"] }]]);
  const [r] = build({ planningRows: threeTasks, overrides });
  assert.deepEqual(r.tasks.map((t) => t.indice), [null, "B", "C"]);
});

test("Existe : indices gardés 0, A et nouvelle tâche proposée plus bas → montée au-dessus", () => {
  const kept = threeTasks.map((r) => (r.id === 1 ? { ...r, ID2: "3200", Indice: "0" } : r.id === 2 ? { ...r, ID2: "3200", Indice: "A" } : r));
  const config = { ...registered, types: [{ ...HTD.types[0], indices: ["0", "A", "0"] }] };
  const [r] = build({ planningRows: kept, config, documentRows: [existingDoc] });
  assert.equal(r.status, "exists");
  assert.deepEqual(r.tasks.map((t) => [t.id, t.indice]), [[1, "0"], [2, "A"], [3, "B"]]);
  const { actions } = plan.buildCreationActions(common([r], { config, documentRows: [existingDoc] }));
  assert.deepEqual(actions.at(-1), ["BulkUpdateRecord", "Planning_Projet", [3], { ID2: ["3200"], Indice: ["B"] }]);
});

test("étage renommé dans le planning (R01 → R+1) : tâches toutes reliées au même document → ligne décochée, rien créé", () => {
  const config = { ...registered, levels: [...HTD.levels, { name: "R+1", code: "R+1" }] };
  const renamed = [
    row(1, { Taches: "R+1", Etage: true }),
    row(3, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R+1", Groupe: "R+1", ID2: "3200", Indice: "0" }),
    row(6, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R+1", Groupe: "R+1", ID2: "3200", Indice: "A" }),
  ];
  const floors = [{ zone: Z, level: "R+1", manual: false, selected: true }];
  const preview = build({ config, floors, planningRows: renamed, documentRows: [existingDoc] });
  assert.equal(preview[0].status, "task-linked");
  assert.equal(preview[0].selected, false);
  assert.deepEqual(preview[0].tasks.map((t) => [t.linkedTo, t.indice]), [["3200", null], ["3200", null]]);
  const { counts } = plan.buildCreationActions(common(preview, { config, documentRows: [existingDoc] }));
  assert.deepEqual(counts, { documents: 0, references: 0, tasks: 0 });
  // Cochée à la main : le document est créé (choix de l'utilisateur).
  const ticked = build({ config, floors, planningRows: renamed, documentRows: [existingDoc], overrides: new Map([["zone1abata3a4|rp1|plan de reseaux", { selected: true }]]) });
  assert.equal(ticked[0].selected, true);
  // Une seule tâche reliée ailleurs (l'autre libre) : la ligne reste cochée (R1).
  const partial = renamed.map((r) => (r.id === 3 ? { ...r, ID2: "", Indice: "" } : r));
  assert.equal(build({ config, floors, planningRows: partial, documentRows: [existingDoc] })[0].selected, true);
});

test("gardes : service vide, Projets2 absent", () => {
  const preview = build();
  assert.throws(() => plan.buildCreationActions(common(preview, { service: "" })), /service/i);
  assert.throws(() => plan.buildCreationActions(common(preview, { projets2RowIds: [] })), /Aucune ligne Projets2/);
});
