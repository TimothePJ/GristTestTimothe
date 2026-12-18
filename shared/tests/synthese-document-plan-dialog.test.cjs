const test = require("node:test");
const assert = require("node:assert/strict");
// Noyau de l'aperçu enveloppé avant de charger la fenêtre (elle prend GristSyntheseDocumentPlan sur
// globalThis) : les tests comptent les calculs faits par clic.
const realPlan = require("../synthese-document-plan-core.js");
const planCalls = { buildPreview: 0, buildCreationActions: 0 };
globalThis.GristSyntheseDocumentPlan = {
  ...realPlan,
  buildPreview(...args) { planCalls.buildPreview += 1; return realPlan.buildPreview(...args); },
  buildCreationActions(...args) { planCalls.buildCreationActions += 1; return realPlan.buildCreationActions(...args); },
};
const resetPlanCalls = () => { planCalls.buildPreview = 0; planCalls.buildCreationActions = 0; };
const d = require("../synthese-document-plan-dialog.js");

const Z = "ZONE 1A (BAT A3, A4)";
const HTD = {
  separator: "-", empty: "-",
  segments: [{ kind: "text", value: "HTD" }, { kind: "text", value: "PET" }, { kind: "zone" },
    { kind: "level" }, { kind: "text", value: "SYT" }, { kind: "text", value: "EXE" }, { kind: "type" }],
  zones: [{ name: Z, code: "Z1A" }, { name: "ZONE 2A (BAT C)", code: "Z2A" }],
  levels: [{ name: "RDB", code: "RCB" }, { name: "RDH", code: "RCH" }, { name: "R01", code: "R+1" }],
  manualFloors: [], documents: [],
  types: [{ type: "PLAN DE RESEAUX", code: "RSX", selected: true, start: 3000, levelStep: 100, zoneStep: 1,
    digits: 0, task: "PLAN DE SYNTHESE RESEAUX NIV {E}", indices: ["0", "A", "B"], emitters: [] }],
};
const kinds = (cfg) => cfg.segments.map((s) => s.kind);

test("se charge sans DOM et expose open / isAvailable", () => {
  assert.equal(typeof d.open, "function");
  assert.equal(typeof d.isAvailable, "function");
  assert.equal(d.isAvailable(), false);
});

test("openIfAvailable : false hors Synthèse, true en Synthèse", () => {
  const key = "GristServiceContext";
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  const setService = (service) => Object.defineProperty(globalThis, key, {
    value: { getService: () => service }, configurable: true, writable: true,
  });
  try {
    assert.equal(typeof d.openIfAvailable, "function");
    setService("Structure");
    assert.equal(d.openIfAvailable({ project: "P" }), false);
    setService("Synthese");
    assert.equal(d.openIfAvailable({ project: "P" }), true);
  } finally {
    if (previous) Object.defineProperty(globalThis, key, previous); else delete globalThis[key];
  }
});

test("déplacer un morceau", () => {
  assert.deepEqual(d.moveSegment(HTD, 2, 0).segments.slice(0, 3).map((s) => s.kind), ["zone", "text", "text"]);
  assert.equal(HTD.segments[0].value, "HTD", "le réglage d'origine n'est pas modifié");
  assert.deepEqual(kinds(d.moveSegment(HTD, 0, 99)), kinds(HTD), "hors bornes : rien ne bouge");
});

test("ajouter et retirer un morceau", () => {
  const added = d.addSegment(HTD, "number");
  assert.deepEqual(added.segments.at(-1), { kind: "number" });
  assert.deepEqual(d.addSegment(HTD, "text", "LOT").segments.at(-1), { kind: "text", value: "LOT" });
  assert.deepEqual(d.addSegment(HTD, "text").segments.at(-1), { kind: "text", value: "" });
  const removed = d.removeSegment(HTD, 0);
  assert.equal(removed.segments.length, HTD.segments.length - 1);
  assert.equal(removed.segments[0].value, "PET");
  assert.equal(HTD.segments.length, 7);
});

test("ajouter un étage à la main ajoute le niveau s'il manque", () => {
  const cfg = d.addManualFloor(HTD, { zone: Z, level: "R05" });
  assert.deepEqual(cfg.manualFloors, [{ zone: Z, level: "R05" }]);
  assert.deepEqual(cfg.levels.at(-1), { name: "R05", code: "R05" });
  assert.deepEqual(HTD.manualFloors, []);
});

test("ajouter à la main un niveau connu, écrit autrement, ne le duplique pas", () => {
  const cfg = d.addManualFloor(HTD, { zone: Z, level: "r 01" });
  assert.equal(cfg.levels.length, HTD.levels.length);
  assert.deepEqual(cfg.manualFloors, [{ zone: Z, level: "R01" }], "le nom du niveau connu est repris");
  const twice = d.addManualFloor(cfg, { zone: "zone 1a (bat a3 a4)", level: "R01" });
  assert.equal(twice.manualFloors.length, 1);
});

test("retirer un étage ajouté à la main", () => {
  const cfg = d.removeManualFloor(d.addManualFloor(HTD, { zone: Z, level: "R05" }), { zone: Z, level: "r05" });
  assert.deepEqual(cfg.manualFloors, []);
  assert.deepEqual(cfg.levels.at(-1), { name: "R05", code: "R05" }, "le niveau reste dans la liste");
});

test("mettre B au cycle 2 monte le cycle 3 à C", () => {
  const o = d.setTaskIndice(new Map(), "k", 1, "B", ["0", "A", "B"]);
  assert.deepEqual(o.get("k").indices, ["0", "B", "C"]);
});

test("indice d'une tâche : les autres saisies de la ligne sont gardées, null = non reliée", () => {
  const start = new Map([["k", { number: "3999", selected: true }]]);
  const o = d.setTaskIndice(start, "k", 0, null, ["0", "A"]);
  assert.deepEqual(o.get("k"), { number: "3999", selected: true, indices: [null, "A"] });
  assert.equal(start.get("k").indices, undefined, "la Map d'origine n'est pas modifiée");
});

test("choix d'indice : seulement au-dessus de la dernière tâche reliée avant", () => {
  assert.deepEqual(d.taskChoices(["0", null, "B"], 0).slice(0, 2), ["0", "A"]);
  assert.deepEqual(d.taskChoices(["0", null, "B"], 2).slice(0, 2), ["A", "B"]);
  assert.deepEqual(d.taskChoices(["0", "C"], 1).slice(0, 1), ["A"]);
});

test("changer la suite d'un type efface les indices saisis de ce type seulement", () => {
  const o = new Map([
    ["z|r01|plan de reseaux", { indices: ["0", "C"], number: "1" }],
    ["z|r01|plan de reservations", { indices: ["A"] }],
  ]);
  const next = d.clearTypeIndices(o, "Plan de réseaux");
  assert.deepEqual(next.get("z|r01|plan de reseaux"), { number: "1" });
  assert.deepEqual(next.get("z|r01|plan de reservations"), { indices: ["A"] });
});

test("lire une suite d'indices tapée", () => {
  assert.deepEqual(d.parseIndices("0 a, b;C  1 AB"), ["0", "A", "B", "C"]);
  assert.deepEqual(d.parseIndices(""), []);
});

test("suite d'indices tapée : un indice pas au-dessus du précédent est ignoré", () => {
  assert.deepEqual(d.parseIndices("0 B A"), ["0", "B"]);
  assert.deepEqual(d.parseIndices("0 A A"), ["0", "A"]);
  assert.deepEqual(d.parseIndices("B 0 C"), ["B", "C"]);
});

test("nombre saisi : entier positif ou nul, borné si un maximum est donné", () => {
  assert.equal(d.readWholeNumber("99999999", 50), 50);
  assert.equal(d.readWholeNumber("12", 50), 12);
  assert.equal(d.readWholeNumber("-5"), 0);
  assert.equal(d.readWholeNumber("2.7"), 2);
  assert.equal(d.readWholeNumber("abc"), 0);
  assert.equal(d.readWholeNumber("3000"), 3000);
});

test("libellé court d'un cycle", () => {
  assert.equal(d.cycleShortLabel("CYCLE 2", 0), "C2");
  assert.equal(d.cycleShortLabel("Cycle  3 bis", 0), "C3 bis");
  assert.equal(d.cycleShortLabel("", 1), "T2");
  assert.equal(d.cycleShortLabel("PRÉPARATION", 0), "PRÉPARATION");
});

test("étages de l'aperçu : planning + étages à la main absents du planning, rangés par zone puis niveau", () => {
  const cfg = d.addManualFloor(d.addManualFloor(HTD, { zone: Z, level: "R05" }), { zone: Z, level: "R01" });
  const planningFloors = [{ zone: "ZONE 2A (BAT C)", level: "RDB" }, { zone: Z, level: "R01" }, { zone: Z, level: "RDB" }];
  const selection = new Map([["zone2abatc|rdb", false]]);
  const floors = d.listFloors(planningFloors, cfg, selection);
  assert.deepEqual(floors.map((f) => [f.zone, f.level, f.manual, f.selected]), [
    [Z, "RDB", false, true],
    [Z, "R01", false, true],
    [Z, "R05", true, true],
    ["ZONE 2A (BAT C)", "RDB", false, false],
  ]);
});

test("résumé de l'aperçu : à créer et alertes", () => {
  const rows = [
    { key: "a", selected: true, exists: false, status: "new", number: "1", name: "n" },
    { key: "b", selected: true, exists: true, status: "exists", number: "2", name: "n" },
    { key: "c", selected: false, exists: false, status: "missing", number: "3", name: "n" },
    { key: "d", selected: true, exists: false, status: "number-taken", number: "1", name: "n" },
    { key: "e", selected: true, exists: false, status: "no-task", number: "", name: "n" },
  ];
  assert.deepEqual(d.summarizePreview(rows), { toCreate: 1, warnings: 3 });
});

// Faux contexte partagé avec un cache de 30 s, comme grist-service-context.js : sans invalidation ni
// forceRefresh, fetchTable rend la copie gardée.
function cachedGrist(server) {
  const cache = new Map();
  const calls = { invalidated: [], options: [] };
  const docApi = {
    async fetchTable(name, options = {}) {
      calls.options.push([name, options]);
      if (cache.has(name) && !options.forceRefresh) return structuredClone(cache.get(name));
      cache.set(name, structuredClone(server[name]));
      return structuredClone(server[name]);
    },
  };
  const context = { invalidateCache(name) { calls.invalidated.push(name); cache.delete(name); } };
  return { docApi, context, calls };
}

test("relecture avant écriture : contourne le cache du contexte et voit le document créé entre-temps", async () => {
  const P = "HOTEL DIEU";
  const empty = { id: [], Nom_projet: [], NumeroDocument: [], Type_document: [], Zone: [], Designation: [], Service: [] };
  const planningTable = {
    id: [1, 2], NomProjet: [P, P], Service: ["Synthese", "Synthese"], Zone: [Z, Z], Groupe: ["", "R01"],
    Taches: ["R01", "PLAN DE SYNTHESE RESEAUX NIV R01"], Type_doc: ["", ""], Etage: [true, false], Nature: ["", ""],
    Parent: [0, 0], Ordre: [null, null], ID2: ["", ""], Indice: ["", ""],
  };
  const projets2 = { id: [7], Codification: [""] };
  const server = { ListePlan_NDC_COF: empty, Planning_Projet: planningTable, Projets2: projets2 };
  const { docApi, context, calls } = cachedGrist(server);
  await docApi.fetchTable("ListePlan_NDC_COF");
  await docApi.fetchTable("Planning_Projet");
  await docApi.fetchTable("Projets2");
  // Un autre utilisateur crée le N° 3200 (autre type) après l'ouverture.
  server.ListePlan_NDC_COF = { ...empty, id: [9], Nom_projet: [P], NumeroDocument: ["3200"], Type_document: ["PLAN DE RESERVATIONS"],
    Zone: [Z], Designation: ["créé ailleurs"], Service: ["Synthese"] };
  assert.deepEqual((await docApi.fetchTable("ListePlan_NDC_COF")).id, [], "le faux cache rend bien la copie périmée");

  const fresh = await d.readFreshTables(docApi, context);
  assert.deepEqual(fresh.listePlan.NumeroDocument, ["3200"]);
  assert.deepEqual(fresh.planningTable.id, [1, 2]);
  assert.deepEqual(fresh.projets2.id, [7]);
  assert.deepEqual(calls.invalidated.sort(), ["ListePlan_NDC_COF", "Planning_Projet", "Projets2"]);
  const forced = calls.options.slice(-3).map(([name, options]) => [name, options.forceRefresh, options.forceRawRefresh]);
  assert.deepEqual(forced.sort(), [["ListePlan_NDC_COF", true, true], ["Planning_Projet", true, true], ["Projets2", true, true]]);

  // Le contrôle de la fenêtre refuse alors la création.
  const plan = require("../synthese-document-plan-core.js");
  const rows = (table) => table.id.map((id, i) => Object.fromEntries(Object.keys(table).map((k) => [k, table[k][i]])));
  const preview = plan.buildPreview({
    project: P, config: HTD, floors: [{ zone: Z, level: "R01", manual: false, selected: true }],
    planningRows: rows(fresh.planningTable), documentRows: rows(fresh.listePlan), overrides: new Map(),
  });
  assert.equal(preview[0].number, "3200");
  assert.equal(preview[0].status, "number-taken");
  assert.equal(plan.canCreate(preview).ok, false);
});

test("relecture avant écriture : sans contexte partagé, simple lecture forcée", async () => {
  const server = { ListePlan_NDC_COF: { id: [1] }, Planning_Projet: { id: [2] }, Projets2: { id: [3] } };
  const { docApi } = cachedGrist(server);
  const fresh = await d.readFreshTables(docApi, null);
  assert.deepEqual([fresh.listePlan.id, fresh.planningTable.id, fresh.projets2.id], [[1], [2], [3]]);
  const only = await d.readFreshTables(docApi, null, ["Projets2"]);
  assert.deepEqual(only.projets2.id, [3]);
  assert.equal(only.listePlan, undefined);
});

test("codification du projet : première valeur non vide de ses lignes Projets2 ; modifiée ailleurs → refus", () => {
  const projets2 = { id: [7, 8, 9], Codification: ["", '{"v":1}', '{"autre":1}'] };
  assert.deepEqual(d.readProjectCodification(projets2, [7, 8]), { ids: [7, 8], raw: '{"v":1}' });
  assert.deepEqual(d.readProjectCodification(null, [7]), { ids: [], raw: "" });
  assert.equal(d.codificationConflict(projets2, [7, 8], '{"v":1}'), "");
  const changed = { ...projets2, Codification: ["", '{"v":1,"services":{}}', ""] };
  assert.equal(d.codificationConflict(changed, [7, 8], '{"v":1}'),
    "La codification a été modifiée ailleurs : fermez et rouvrez la fenêtre.");
});

test("libellés des statuts", () => {
  assert.deepEqual(
    ["new", "exists", "no-task", "number-taken", "task-linked", "missing"].map((s) => d.STATUS_LABELS[s]),
    ["Nouveau", "Existe", "Sans tâche", "⚠ N° pris", "⚠ Tâche déjà reliée", "⚠ Introuvable"],
  );
});

test("onglet par défaut : Réglages sans codification enregistrée ou illisible, sinon Documents", () => {
  const saved = JSON.stringify({ v: 1, services: { Synthese: HTD } });
  assert.equal(d.pickDefaultTab({ raw: "", service: "Synthese" }), "settings", "cellule vide");
  assert.equal(d.pickDefaultTab({ raw: saved, service: "Synthese" }), "documents");
  assert.equal(d.pickDefaultTab({ raw: saved, service: "Synthèse" }), "documents", "service écrit avec accent");
  assert.equal(d.pickDefaultTab({ raw: "{pas du json", service: "Synthese" }), "settings", "JSON illisible");
  assert.equal(d.pickDefaultTab({ raw: JSON.stringify({ v: 1, services: {} }), service: "Synthese" }), "settings", "autre service seulement");
});

test("texte de confirmation : parties à zéro omises, singuliers", () => {
  assert.equal(d.confirmationText({ documents: 92, references: 184, tasks: 230 }), "Créer 92 documents, 184 données d'entrée et relier 230 tâches ?");
  assert.equal(d.confirmationText({ documents: 1, references: 1, tasks: 1 }), "Créer 1 document, 1 donnée d'entrée et relier 1 tâche ?");
  assert.equal(d.confirmationText({ documents: 2, references: 0, tasks: 4 }), "Créer 2 documents et relier 4 tâches ?");
  assert.equal(d.confirmationText({ documents: 2, references: 4, tasks: 0 }), "Créer 2 documents et 4 données d'entrée ?");
  assert.equal(d.confirmationText({ documents: 3, references: 0, tasks: 0 }), "Créer 3 documents ?");
  assert.equal(d.confirmationText({ documents: 0, references: 0, tasks: 3 }), "Relier 3 tâches ?");
  assert.equal(d.confirmationText({ documents: 0, references: 0, tasks: 0 }), "Mettre à jour les tâches ?");
});

test("libellé du bouton principal", () => {
  assert.equal(d.createLabel({ documents: 92 }, true), "Créer 92 documents");
  assert.equal(d.createLabel({ documents: 1 }, true), "Créer 1 document");
  assert.equal(d.createLabel({ documents: 0 }, true), "Mettre à jour les tâches", "seulement des tâches à relier");
  assert.equal(d.createLabel({ documents: 0 }, false), "Créer", "rien à créer : « Créer » (désactivé), le pied dit pourquoi");
  assert.equal(d.createLabel(null, false), "Créer");
});

test("isSettingsDirty : faux au chargement, vrai après un changement, faux une fois enregistré ; registre ignoré", () => {
  const { setServiceCodification } = require("../document-codification-core.js");
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const raw = JSON.stringify({ v: 1, services: { Synthese: HTD } });
  const dirty = (cell, config) => d.isSettingsDirty({ raw: cell, service: "Synthese", config });
  assert.equal(dirty(raw, copy(HTD)), false, "juste après chargement");
  const changed = copy(HTD);
  changed.types[0].code = "RSY";
  assert.equal(dirty(raw, changed), true, "code changé");
  const saved = setServiceCodification(raw, "Synthese", changed);
  assert.equal(dirty(saved, changed), false, "après « Enregistrer »");
  const registry = [{ zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3200" }];
  assert.equal(dirty(raw, { ...copy(HTD), documents: registry }), false, "registre des documents ignoré (réglage en cours)");
  assert.equal(dirty(JSON.stringify({ v: 1, services: { Synthese: { ...HTD, documents: registry } } }), copy(HTD)), false, "registre ignoré (cellule)");
  const reordered = Object.fromEntries(Object.entries(copy(HTD)).reverse());
  assert.equal(dirty(JSON.stringify({ services: { Synthese: reordered }, v: 1 }, null, 2), copy(HTD)), false, "ordre des clés et espaces sans effet");
  assert.equal(dirty(raw, { ...copy(HTD), manualFloors: [{ zone: Z, level: "R05" }] }), true, "étage à la main : c'est un réglage");
  assert.equal(dirty("", copy(HTD)), true, "rien d'enregistré : le réglage proposé reste à enregistrer");
  assert.equal(dirty("{pas du json", copy(HTD)), false, "cellule illisible : rien ne peut être enregistré (bandeau)");
  assert.equal(dirty(raw, null), false, "pas encore chargé");
});

// --- La fenêtre elle-même, sur un faux DOM minimal (Node, sans navigateur) ---

const { FakeNode, createFakeDocument, textOf, installGlobals, hasClass } = require("./synthese-fake-dom.cjs");

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

const UI_PROJECT = "HOTEL DIEU";
const PATTERN = "PLAN DE SYNTHESE RESEAUX NIV {E}";
const CHANGED_MESSAGE = "La codification a été modifiée ailleurs : fermez et rouvrez la fenêtre.";
const SAVED = JSON.stringify({ v: 1, services: { Synthese: HTD } });

// Planning : par niveau, une ligne d'étage et deux tâches « PLAN DE SYNTHESE RESEAUX NIV <niveau> ».
function uiServer({ levels = ["R01"], codification = SAVED } = {}) {
  const P = UI_PROJECT;
  const planning = {
    id: [], NomProjet: [], Service: [], Zone: [], Groupe: [], Taches: [], Type_doc: [], Etage: [], Nature: [],
    Parent: [], Lien: [], Ordre: [], ID2: [], Indice: [],
  };
  const push = (groupe, taches, etage) => {
    planning.id.push(planning.id.length + 1);
    planning.NomProjet.push(P);
    planning.Service.push("Synthese");
    planning.Zone.push(Z);
    planning.Groupe.push(groupe);
    planning.Taches.push(taches);
    planning.Type_doc.push("");
    planning.Etage.push(etage);
    planning.Nature.push("");
    planning.Parent.push(0);
    planning.Lien.push("");
    planning.Ordre.push(null);
    planning.ID2.push("");
    planning.Indice.push("");
  };
  levels.forEach((level) => {
    push("", level, true);
    push(level, PATTERN.replace("{E}", level), false);
    push(level, PATTERN.replace("{E}", level), false);
  });
  return {
    Planning_Projet: planning,
    ListePlan_NDC_COF: { id: [], Nom_projet: [], NumeroDocument: [], Type_document: [], Zone: [], Designation: [], Service: [] },
    Projets2: { id: [7], Codification: [codification] },
  };
}

// Applique les actions écrites au faux serveur (tables au format colonnes, comme Grist) ; rend les
// retValues de Grist (id ajouté, ids ajoutés, null pour une mise à jour).
function applyToServer(server, actions) {
  return actions.map(([kind, table, ids, fields]) => {
    const data = server[table];
    const columns = Object.keys(data).filter((column) => column !== "id");
    if (kind === "UpdateRecord" || kind === "BulkUpdateRecord") {
      (kind === "UpdateRecord" ? [ids] : ids).forEach((id, n) => {
        const i = data.id.indexOf(id);
        Object.entries(fields).forEach(([column, value]) => { data[column][i] = kind === "UpdateRecord" ? value : value[n]; });
      });
      return null;
    }
    const count = kind === "AddRecord" ? 1 : ids.length;
    const added = [];
    for (let n = 0; n < count; n += 1) {
      data.id.push(Math.max(0, ...data.id) + 1);
      added.push(data.id[data.id.length - 1]);
      columns.forEach((column) => {
        const source = fields[column];
        data[column].push(source === undefined ? null : kind === "AddRecord" ? source : source[n]);
      });
    }
    return kind === "AddRecord" ? added[0] : added;
  });
}

// Faux module de création de zone et d'étage (shared/synthese-floor-creation.js) : outils prêts tout
// de suite, une zone ZONE 1A, rien d'écrit. Les tests remplacent ce qu'ils observent.
function fakeFloorCreation({ load, describe, createZone, createFloor } = {}) {
  const calls = [];
  const fold = (value) => String(value ?? "").trim().toLowerCase();
  const form = () => ({
    ok: true,
    zones: [{ zoneKey: fold(Z), label: Z }],
    defaultName: "Nouvel étage",
    takenZones: () => new Set(),
    checkZoneName: (raw) => (String(raw ?? "").trim()
      ? { ok: true, existing: false, zoneKey: fold(raw), label: String(raw).trim() }
      : { ok: false, error: "Donnez un nom à la zone." }),
    validate: (name, zoneKeys, newZones) => (!String(name ?? "").trim() ? { ok: false, error: "Le nom de l'étage ne peut pas être vide." }
      : zoneKeys.length || newZones.length ? { ok: true } : { ok: false, error: "Cochez au moins une zone." }),
  });
  return {
    calls,
    MESSAGES: { unavailable: "Création d'étage indisponible : rechargez la page." },
    loadFloorTools() {
      calls.push(["loadFloorTools"]);
      return load ? load() : Promise.resolve({ fake: true });
    },
    describeFloorForm(args) {
      calls.push(["describeFloorForm", args]);
      return describe ? describe(args) : form();
    },
    async createZone(args) {
      calls.push(["createZone", args]);
      return createZone ? createZone(args) : { ok: true, message: `Zone « ${String(args.name).trim()} » créée.` };
    },
    async createFloor(args) {
      calls.push(["createFloor", args]);
      return createFloor ? createFloor(args) : { ok: true, message: `Étage « ${String(args.name).trim()} » ajouté.` };
    },
  };
}

// writeGate : rend une promesse que chaque écriture attend avant d'être appliquée (null : tout de suite).
async function openUi(server, { canEdit = true, zones = [Z], floorCreation = fakeFloorCreation(), writeGate = null } = {}) {
  const writes = [];
  const fetches = [];
  const serviceListeners = [];
  const document = createFakeDocument();
  const docApi = {
    async fetchTable(name, options = {}) {
      fetches.push([name, options]);
      if (!(name in server)) throw new Error(`table ${name} absente`);
      return structuredClone(server[name]);
    },
    async applyUserActions(actions) {
      writes.push(actions);
      if (writeGate) await writeGate();
      return { retValues: applyToServer(server, actions) };
    },
  };
  const zoneReads = [];
  const restoreGlobals = installGlobals({
    document,
    Node: FakeNode,
    GristServiceContext: {
      getService: () => "Synthese",
      getCurrentProject: () => ({ id: 7, ids: [7], name: UI_PROJECT }),
      canEdit: () => canEdit,
      fetchProjectZones: async (options) => {
        zoneReads.push(options);
        return zones;
      },
      onServiceChange(listener) {
        serviceListeners.push(listener);
        return () => serviceListeners.splice(serviceListeners.indexOf(listener), 1);
      },
    },
    GristSyntheseFloorCreation: floorCreation,
    grist: { docApi },
    alert: () => {},
  });
  await d.open({ project: UI_PROJECT });
  const dialog = () => document.body.children[0] || null;
  const find = (predicate) => (dialog() ? dialog().findAll(predicate) : []);
  const byClass = (className) => find((node) => hasClass(node, className));
  const tab = (name) => find((node) => node.getAttribute("role") === "tab" && node.getAttribute("data-tab") === name)[0];
  return {
    writes,
    fetches,
    zoneReads,
    document,
    dialog,
    find,
    byClass,
    tab,
    button: (className) => find((node) => node.tagName === "BUTTON" && hasClass(node, className))[0],
    activeTab: () => (find((node) => node.getAttribute("role") === "tab" && node.getAttribute("aria-selected") === "true")[0] || {}).textContent,
    panel: (name) => byClass(`sdp-panel-${name}`)[0],
    message: () => (byClass("sdp-message")[0] || {}).textContent,
    openAll: () => byClass("sdp-expand-all")[0].dispatch("click"),
    pills: () => byClass("sdp-pill-text").map((node) => node.textContent),
    statuses: () => byClass("sdp-badge").map((node) => node.textContent),
    // L'utilisateur change de service dans le widget hôte.
    changeService: (selectedService) => serviceListeners.slice().forEach((listener) => listener({ selectedService }, { selectedService })),
    async restore() {
      const open = dialog();
      if (open) open.close();
      await settle();
      restoreGlobals();
    },
  };
}

const changeCodification = (server) => {
  server.Projets2 = { id: [7], Codification: [JSON.stringify({ v: 1, services: { Synthese: { ...HTD, documents: [{ zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3210" }] } } })] };
};

test("fenêtre : titre, onglets, ✕ dans l'en-tête ; codification enregistrée → onglet « Documents »", async () => {
  const ui = await openUi(uiServer());
  try {
    const header = ui.find((node) => node.tagName === "HEADER")[0];
    assert.equal(ui.find((node) => node.tagName === "H3")[0].textContent, "Ajouter des documents — HOTEL DIEU");
    assert.deepEqual(header.findAll((node) => node.getAttribute("role") === "tab").map((node) => node.textContent), ["Réglages", "Documents"]);
    assert.ok(header.contains(ui.button("sdp-btn-close")), "✕ dans l'en-tête");
    assert.equal(ui.activeTab(), "Documents");
    assert.equal(ui.tab("settings").getAttribute("aria-selected"), "false");
    assert.equal(ui.panel("documents").hidden, false);
    assert.equal(ui.panel("settings").hidden, true);
    assert.equal(ui.button("sdp-btn-create").hidden, false);
    assert.equal(ui.button("sdp-btn-save").hidden, true, "« Enregistrer le réglage » seulement dans Réglages");
    assert.equal(ui.byClass("sdp-banner")[0].hidden, true);
  } finally {
    await ui.restore();
  }
});

test("fenêtre : sans codification → onglet « Réglages » ; changer d'onglet montre / cache les panneaux", async () => {
  const ui = await openUi(uiServer({ codification: "" }));
  try {
    assert.equal(ui.activeTab(), "Réglages");
    assert.equal(ui.panel("documents").hidden, true);
    assert.equal(ui.panel("settings").hidden, false);
    assert.equal(ui.button("sdp-btn-save").hidden, false);
    assert.equal(ui.button("sdp-btn-save").textContent, "Enregistrer le réglage");
    assert.equal(ui.button("sdp-btn-create").hidden, true);
    const documentsPanel = ui.panel("documents");
    const settingsChildren = [...ui.panel("settings").children];
    ui.tab("documents").dispatch("click");
    assert.equal(ui.activeTab(), "Documents");
    assert.equal(ui.panel("documents"), documentsPanel);
    assert.equal(documentsPanel.hidden, false);
    assert.equal(ui.panel("settings").hidden, true);
    assert.deepEqual(ui.panel("settings").children, settingsChildren, "changer d'onglet ne redessine rien");
    assert.equal(ui.button("sdp-btn-create").hidden, false);
    ui.tab("settings").dispatch("keydown", { key: "Enter" });
    assert.equal(ui.activeTab(), "Réglages", "onglet au clavier");
    ui.tab("settings").focus();
    ui.tab("settings").dispatch("keydown", { key: "ArrowLeft" });
    assert.equal(ui.activeTab(), "Documents");
    assert.equal(ui.document.activeElement, ui.tab("documents"), "le focus suit l'onglet choisi");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : codification illisible → bandeau, onglet « Réglages », écriture bloquée", async () => {
  const ui = await openUi(uiServer({ codification: "{pas du json" }));
  try {
    assert.equal(ui.activeTab(), "Réglages");
    assert.equal(ui.byClass("sdp-banner")[0].hidden, false);
    assert.equal(ui.button("sdp-btn-save").disabled, true);
    ui.tab("documents").dispatch("click");
    assert.equal(ui.button("sdp-btn-create").disabled, true);
  } finally {
    await ui.restore();
  }
});

test("fenêtre : Enregistrer refuse d'écrire si la codification a été modifiée ailleurs", async () => {
  const server = uiServer();
  const ui = await openUi(server);
  try {
    assert.ok(ui.dialog(), "la fenêtre est ouverte");
    ui.tab("settings").dispatch("click");
    changeCodification(server);
    ui.button("sdp-btn-save").dispatch("click");
    await settle();
    assert.equal(ui.writes.length, 0);
    assert.equal(ui.message(), CHANGED_MESSAGE);
  } finally {
    await ui.restore();
  }
});

test("fenêtre : Enregistrer écrit quand la codification n'a pas bougé", async () => {
  const ui = await openUi(uiServer());
  try {
    ui.tab("settings").dispatch("click");
    ui.button("sdp-btn-save").dispatch("click");
    assert.equal(ui.message(), "Enregistrement…", "message pendant l'écriture");
    await settle();
    assert.equal(ui.writes.length, 1);
    assert.equal(ui.writes[0][0][1], "Projets2");
    assert.equal(ui.message(), "Réglage enregistré.");
    const code = ui.find((node) => hasClass(node, "sdp-code"))[0];
    code.value = "ZZ";
    code.dispatch("input");
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(ui.message(), "Réglages modifiés, non enregistrés", "un changement du réglage efface « Réglage enregistré. »");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : « Créer 2 documents » → confirmation dans le pied, rien n'est écrit ; « Annuler » revient", async () => {
  const ui = await openUi(uiServer({ levels: ["RDB", "R01"] }));
  try {
    const create = ui.button("sdp-btn-create");
    assert.equal(create.textContent, "Créer 2 documents");
    assert.equal(create.disabled, false);
    assert.equal(ui.byClass("sdp-summary")[0].textContent, "2 à créer · 0 problème");
    create.dispatch("click");
    await settle();
    assert.equal(ui.writes.length, 0, "aucun applyUserActions avant « Confirmer »");
    assert.equal(create.hidden, true);
    const box = ui.byClass("sdp-confirm")[0];
    assert.equal(box.hidden, false);
    assert.equal(ui.byClass("sdp-confirm-text")[0].textContent, "Créer 2 documents et relier 4 tâches ?");
    assert.equal(ui.button("sdp-btn-confirm").textContent, "Confirmer");
    assert.equal(ui.document.activeElement, ui.button("sdp-btn-confirm"));
    ui.button("sdp-btn-cancel").dispatch("click");
    assert.equal(ui.button("sdp-btn-cancel").textContent, "Annuler");
    assert.equal(box.hidden, true);
    assert.equal(create.hidden, false);
    await settle();
    assert.equal(ui.writes.length, 0);
  } finally {
    await ui.restore();
  }
});

test("fenêtre : Échap pendant la confirmation n'écrit rien et laisse la fenêtre ouverte", async () => {
  const ui = await openUi(uiServer());
  try {
    ui.button("sdp-btn-create").dispatch("click");
    assert.equal(ui.byClass("sdp-confirm")[0].hidden, false);
    assert.equal(ui.dialog().dispatch("cancel"), false, "Échap empêché : seule la confirmation est annulée");
    await settle();
    assert.ok(ui.dialog());
    assert.equal(ui.byClass("sdp-confirm")[0].hidden, true);
    assert.equal(ui.button("sdp-btn-create").hidden, false);
    assert.equal(ui.writes.length, 0);
    assert.equal(ui.dialog().dispatch("cancel"), true, "sans confirmation, Échap ferme comme avant");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : un changement dans la liste pendant la confirmation l'annule", async () => {
  const ui = await openUi(uiServer({ levels: ["RDB", "R01"] }));
  try {
    ui.button("sdp-btn-create").dispatch("click");
    assert.equal(ui.byClass("sdp-confirm")[0].hidden, false);
    const floor = ui.byClass("sdp-floor-check")[0];
    floor.checked = false;
    floor.dispatch("change");
    assert.equal(ui.byClass("sdp-confirm")[0].hidden, true);
    assert.equal(ui.button("sdp-btn-create").textContent, "Créer 1 document");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : « Confirmer » écrit une fois, relit hors cache, reste ouverte ; lignes « Existe »", async () => {
  const server = uiServer({ levels: ["RDB", "R01"] });
  const ui = await openUi(server);
  try {
    ui.openAll();
    const number = ui.byClass("sdp-number")[0];
    number.value = "3999";
    number.dispatch("change");
    await tick();
    ui.button("sdp-btn-create").dispatch("click");
    const before = ui.fetches.length;
    ui.button("sdp-btn-confirm").dispatch("click");
    assert.equal(ui.message(), "Création en cours…", "message pendant l'écriture");
    assert.equal(ui.button("sdp-btn-close").disabled, true);
    await settle();
    assert.equal(ui.writes.length, 1, "un seul applyUserActions");
    assert.deepEqual(server.ListePlan_NDC_COF.NumeroDocument, ["3999", "3200"]);
    assert.ok(ui.dialog(), "la fenêtre reste ouverte");
    assert.equal(ui.message(), "2 documents créés.");
    const reads = ui.fetches.slice(before);
    assert.equal(reads.length, 6, "relecture avant écriture puis après");
    assert.ok(reads.every(([, options]) => options.forceRefresh === true), "relectures hors cache");
    assert.deepEqual(reads.slice(3).map(([name]) => name).sort(), ["ListePlan_NDC_COF", "Planning_Projet", "Projets2"]);
    assert.deepEqual(ui.statuses(), ["Existe", "Existe"]);
    assert.deepEqual(ui.byClass("sdp-number-fixed").map((node) => node.textContent), ["3999", "3200"]);
    assert.equal(ui.button("sdp-btn-create").textContent, "Créer");
    assert.equal(ui.button("sdp-btn-create").disabled, true);
    assert.equal(ui.button("sdp-btn-close").disabled, false);
    const floor = ui.byClass("sdp-floor-check")[0];
    floor.checked = false;
    floor.dispatch("change");
    floor.checked = true;
    floor.dispatch("change");
    assert.equal(ui.message(), "Tous les documents cochés existent déjà.", "un changement efface « 2 documents créés. »");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : Confirmer refuse d'écrire si la codification a été modifiée ailleurs", async () => {
  const server = uiServer();
  const ui = await openUi(server);
  try {
    ui.button("sdp-btn-create").dispatch("click");
    changeCodification(server);
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.writes.length, 0);
    assert.equal(ui.message(), CHANGED_MESSAGE);
    assert.ok(ui.dialog(), "la fenêtre reste ouverte");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : Confirmer refuse d'écrire si les comptes ont changé entre-temps", async () => {
  const server = uiServer();
  const ui = await openUi(server);
  try {
    ui.button("sdp-btn-create").dispatch("click");
    const planning = server.Planning_Projet;
    Object.keys(planning).forEach((column) => planning[column].push(planning[column][planning[column].length - 1]));
    planning.id[planning.id.length - 1] = 99;
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.writes.length, 0);
    assert.equal(ui.message(), "Le planning ou la liste de plans a changé entre-temps : rien n'a été écrit. Vérifiez l'aperçu puis relancez « Créer ».");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : document créé ailleurs entre-temps → rien n'est écrit, la ligne à corriger est montrée", async () => {
  const server = uiServer();
  const ui = await openUi(server);
  try {
    assert.equal(ui.find((node) => node.tagName === "TR").length, 0, "groupe fermé");
    ui.button("sdp-btn-create").dispatch("click");
    server.ListePlan_NDC_COF = { id: [9], Nom_projet: [UI_PROJECT], NumeroDocument: ["3200"], Type_document: ["PLAN DE RESERVATIONS"], Zone: [Z], Designation: ["créé ailleurs"], Service: ["Synthese"] };
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.writes.length, 0);
    assert.match(ui.message(), /^Un document a été ajouté entre-temps : rien n'a été écrit\. 1 ligne\(s\) à corriger/);
    const rows = ui.find((node) => node.tagName === "TR");
    assert.equal(rows.length, 1, "son groupe est ouvert");
    assert.equal(rows[0].scrolled, 1, "et la ligne amenée à l'écran");
    assert.deepEqual(ui.statuses(), ["⚠ N° pris"]);
    assert.equal(ui.message().startsWith("Un document a été ajouté"), true);
    const check = ui.byClass("sdp-row-check")[0];
    check.checked = false;
    check.dispatch("change");
    assert.equal(ui.message(), "Aucune ligne cochée.", "un changement efface le message d'erreur");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : lecture seule → « Créer » désactivé avec sa raison", async () => {
  const ui = await openUi(uiServer(), { canEdit: false });
  try {
    assert.equal(ui.button("sdp-btn-create").disabled, true);
    assert.equal(ui.message(), "Lecture seule : création impossible.");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : rien à créer → « Créer » désactivé avec sa raison", async () => {
  const ui = await openUi(uiServer());
  try {
    const type = ui.byClass("sdp-type-check")[0];
    type.checked = false;
    type.dispatch("change");
    assert.equal(ui.button("sdp-btn-create").disabled, true);
    assert.equal(ui.button("sdp-btn-create").textContent, "Créer");
    assert.equal(ui.message(), "Rien à créer : cochez au moins un type et un étage.");
    const card = ui.find((node) => hasClass(node, "sdp-type") && hasClass(node, "sdp-type-off"));
    assert.equal(card.length, 1, "la carte du type, dans Réglages, suit la pastille");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : raisons de « Créer » désactivé — aucune ligne cochée, à corriger, tout existe déjà", async () => {
  const ui = await openUi(uiServer());
  try {
    ui.openAll();
    const check = ui.byClass("sdp-row-check")[0];
    check.checked = false;
    check.dispatch("change");
    assert.equal(ui.button("sdp-btn-create").disabled, true);
    assert.equal(ui.message(), "Aucune ligne cochée.");
    ui.byClass("sdp-row-check")[0].checked = true;
    ui.byClass("sdp-row-check")[0].dispatch("change");
    assert.equal(ui.button("sdp-btn-create").disabled, false);
    assert.equal(ui.message(), "");
    const number = ui.byClass("sdp-number")[0];
    number.value = "";
    number.dispatch("change");
    assert.equal(ui.button("sdp-btn-create").disabled, true);
    assert.equal(ui.message(), "À corriger : 1 ligne signalée ⚠ dans la liste.");
  } finally {
    await ui.restore();
  }
  const two = await openUi(uiServer({ levels: ["RDB", "R01"] }));
  try {
    two.openAll();
    two.byClass("sdp-name").forEach((name) => { name.value = ""; name.dispatch("change"); });
    assert.equal(two.message(), "À corriger : 2 lignes signalées ⚠ dans la liste.");
  } finally {
    await two.restore();
  }
});

test("fenêtre : changer la tâche suivie d'un type oublie ses indices saisis ligne par ligne", async () => {
  const ui = await openUi(uiServer());
  try {
    ui.openAll();
    assert.deepEqual(ui.pills(), ["T1 0", "T2 A"]);
    const select = ui.byClass("sdp-indice")[1];
    select.value = "B";
    select.dispatch("change");
    assert.deepEqual(ui.pills(), ["T1 0", "T2 B"]);
    const task = ui.byClass("sdp-task-pattern")[0];
    task.value = "";
    task.dispatch("change");
    assert.deepEqual(ui.pills(), []);
    task.value = PATTERN;
    task.dispatch("change");
    assert.deepEqual(ui.pills(), ["T1 0", "T2 A"], "la saisie « B » de l'ancienne tâche est oubliée");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : nombre de chiffres borné à 50 dans la saisie", async () => {
  const ui = await openUi(uiServer());
  try {
    ui.tab("settings").dispatch("click");
    const digits = ui.find((node) => node.title === "Nombre de chiffres minimal du N°")[0];
    digits.value = "99999999";
    digits.dispatch("input");
    ui.button("sdp-btn-save").dispatch("click");
    await settle();
    const written = JSON.parse(ui.writes[0][0][3].Codification);
    assert.equal(written.services.Synthese.types[0].digits, 50);
    ui.tab("documents").dispatch("click");
    ui.openAll();
    const number = ui.byClass("sdp-number")[0];
    assert.ok(number.value.length <= 50);
  } finally {
    await ui.restore();
  }
});

test("fenêtre : le ✕ porte l'id sdp-close (épargné par la lecture seule de Données d'entrée) et ferme ; Échap aussi", async () => {
  const ui = await openUi(uiServer());
  try {
    const closeButton = ui.button("sdp-btn-close");
    assert.equal(closeButton.id, "sdp-close");
    closeButton.dispatch("click");
    assert.equal(ui.dialog(), null);
  } finally {
    await ui.restore();
  }
  const esc = await openUi(uiServer());
  try {
    const dialog = esc.dialog();
    assert.equal(dialog.dispatch("cancel"), true, "Échap n'est pas bloqué hors écriture");
    dialog.close();
    assert.equal(esc.dialog(), null);
  } finally {
    await esc.restore();
  }
});

test("fenêtre : « Réglages • » et « Réglages modifiés, non enregistrés » tant que le réglage diffère ; la frappe garde le champ", async () => {
  const ui = await openUi(uiServer());
  try {
    const settingsTab = ui.tab("settings");
    assert.equal(textOf(settingsTab), "Réglages", "juste après chargement : pas de point");
    settingsTab.dispatch("click");
    assert.equal(ui.message(), "");
    const code = ui.byClass("sdp-code")[0];
    code.focus();
    code.value = "ZZ";
    code.dispatch("input");
    assert.equal(textOf(settingsTab), "Réglages •");
    assert.equal(settingsTab.getAttribute("aria-label"), "Réglages (modifiés, non enregistrés)");
    assert.equal(ui.message(), "Réglages modifiés, non enregistrés");
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(ui.byClass("sdp-code")[0], code, "la frappe ne remplace pas le champ (même objet)");
    assert.equal(ui.document.activeElement, code, "focus gardé");
    assert.equal(code.value, "ZZ");
    ui.tab("documents").dispatch("click");
    assert.equal(textOf(settingsTab), "Réglages •", "le point se voit depuis « Documents »");
    assert.notEqual(ui.message(), "Réglages modifiés, non enregistrés", "le message, seulement dans « Réglages »");
    settingsTab.dispatch("click");
    ui.button("sdp-btn-save").dispatch("click");
    await settle();
    assert.equal(ui.writes.length, 1);
    assert.equal(textOf(settingsTab), "Réglages", "enregistré : plus de point");
    assert.equal(settingsTab.getAttribute("aria-label"), "Réglages");
    assert.equal(ui.message(), "Réglage enregistré.");
    // La sélection des étages et les saisies des lignes ne sont pas des réglages.
    ui.tab("documents").dispatch("click");
    const floor = ui.byClass("sdp-floor-check")[0];
    floor.checked = false;
    floor.dispatch("change");
    assert.equal(textOf(settingsTab), "Réglages");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : « Créer » enregistre aussi le réglage → plus de point", async () => {
  const ui = await openUi(uiServer({ levels: ["RDB", "R01"] }));
  try {
    ui.tab("settings").dispatch("click");
    const code = ui.byClass("sdp-type-code")[0];
    code.value = "RSY";
    code.dispatch("input");
    assert.equal(textOf(ui.tab("settings")), "Réglages •");
    ui.tab("documents").dispatch("click");
    ui.button("sdp-btn-create").dispatch("click");
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.message(), "2 documents créés.");
    assert.equal(textOf(ui.tab("settings")), "Réglages");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : « + Ajouter un élément » → Texte ajoute un élément et donne le focus à son champ", async () => {
  const ui = await openUi(uiServer());
  try {
    ui.tab("settings").dispatch("click");
    const before = ui.byClass("sdp-chip").length;
    const add = ui.byClass("sdp-add-segment")[0];
    add.value = "text";
    add.dispatch("change");
    assert.equal(ui.byClass("sdp-chip").length, before + 1);
    const inputs = ui.byClass("sdp-chip-input");
    assert.equal(ui.document.activeElement, inputs[inputs.length - 1]);
    assert.equal(textOf(ui.tab("settings")), "Réglages •");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : « Continuer vers Documents → » (pas un bouton) change d'onglet ; seulement dans « Réglages »", async () => {
  const ui = await openUi(uiServer({ codification: "" }));
  try {
    assert.equal(ui.activeTab(), "Réglages");
    assert.equal(textOf(ui.tab("settings")), "Réglages •", "rien d'enregistré : le réglage proposé reste à enregistrer");
    assert.equal(ui.message(), "Réglage proposé, pas encore enregistré");
    const next = ui.byClass("sdp-continue")[0];
    assert.equal(textOf(next), "Continuer vers Documents →");
    assert.notEqual(next.tagName, "BUTTON");
    assert.equal(next.getAttribute("role"), "button");
    assert.equal(next.hidden, false);
    assert.equal(ui.button("sdp-btn-save").hidden, false);
    next.dispatch("click");
    assert.equal(ui.activeTab(), "Documents");
    assert.equal(next.hidden, true);
    ui.tab("settings").dispatch("click");
    next.focus();
    next.dispatch("keydown", { key: "Enter" });
    assert.equal(ui.activeTab(), "Documents");
    assert.equal(ui.document.activeElement, ui.tab("documents"), "le focus passe à l'onglet « Documents »");
  } finally {
    await ui.restore();
  }
});

test("fenêtre : type décoché ou étage ajouté dans « Documents » → « Réglages » suit sans refermer « Données d'entrée »", async () => {
  const ui = await openUi(uiServer());
  try {
    const details = ui.byClass("sdp-emitters")[0];
    details.open = true;
    details.dispatch("toggle");
    const card = ui.byClass("sdp-type")[0];
    const pill = ui.byClass("sdp-type-check")[0];
    pill.checked = false;
    pill.dispatch("change");
    assert.equal(ui.byClass("sdp-type")[0], card, "carte du type gardée");
    assert.equal(ui.byClass("sdp-type-default")[0].checked, false, "« à créer par défaut » suit");
    assert.equal(ui.byClass("sdp-emitters")[0], details);
    assert.equal(details.open, true);
    ui.byClass("sdp-floor-add-btn")[0].dispatch("click");
    const input = ui.byClass("sdp-floor-input")[0];
    input.value = "R07";
    input.dispatch("keydown", { key: "Enter" });
    assert.ok(textOf(ui.byClass("sdp-map-levels")[0]).includes("R07"), "le niveau ajouté paraît dans « Zones et niveaux »");
    assert.equal(ui.byClass("sdp-emitters")[0], details);
    assert.equal(details.open, true);
  } finally {
    await ui.restore();
  }
});

test("fenêtre : onglets et « Tout déplier » ne sont pas des boutons (la lecture seule de Données d'entrée les laisserait actifs)", async () => {
  const ui = await openUi(uiServer());
  try {
    assert.notEqual(ui.tab("documents").tagName, "BUTTON");
    assert.notEqual(ui.byClass("sdp-expand-all")[0].tagName, "BUTTON");
    assert.equal(textOf(ui.byClass("sdp-expand-all")[0]), "Tout déplier");
    assert.equal(textOf(ui.byClass("sdp-collapse-all")[0]), "Tout replier");
  } finally {
    await ui.restore();
  }
});

// --- F1 : un seul calcul par clic ---

test("fluidité : un clic = un aperçu + un calcul des actions ; « Créer » ne recalcule rien ; « Confirmer » une fois avant et une fois après l'écriture", async () => {
  const ui = await openUi(uiServer({ levels: ["RDB", "R01"] }));
  try {
    resetPlanCalls();
    const floor = ui.byClass("sdp-floor-check")[0];
    floor.checked = false;
    floor.dispatch("change");
    assert.deepEqual({ ...planCalls }, { buildPreview: 1, buildCreationActions: 1 }, "case d'étage");
    floor.checked = true;
    floor.dispatch("change");
    resetPlanCalls();
    ui.byClass("sdp-type-check")[0].checked = false;
    ui.byClass("sdp-type-check")[0].dispatch("change");
    assert.deepEqual({ ...planCalls }, { buildPreview: 1, buildCreationActions: 1 }, "pastille de type");
    ui.byClass("sdp-type-check")[0].checked = true;
    ui.byClass("sdp-type-check")[0].dispatch("change");
    resetPlanCalls();
    ui.button("sdp-btn-create").dispatch("click");
    assert.equal(ui.byClass("sdp-confirm-text")[0].textContent, "Créer 2 documents et relier 4 tâches ?");
    assert.deepEqual({ ...planCalls }, { buildPreview: 0, buildCreationActions: 0 }, "« Créer » reprend le calcul du dernier clic");
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.message(), "2 documents créés.");
    assert.deepEqual({ ...planCalls }, { buildPreview: 2, buildCreationActions: 2 }, "relecture avant l'écriture, puis après");
  } finally {
    await ui.restore();
  }
});

test("fluidité : la frappe dans « Réglages » recalcule une fois, après la pause ; « Créer » juste après la frappe calcule une fois", async () => {
  const ui = await openUi(uiServer({ levels: ["RDB", "R01"] }));
  try {
    ui.tab("settings").dispatch("click");
    resetPlanCalls();
    const code = ui.byClass("sdp-type-code")[0];
    code.value = "RSY";
    code.dispatch("input");
    code.value = "RSZ";
    code.dispatch("input");
    assert.deepEqual({ ...planCalls }, { buildPreview: 0, buildCreationActions: 0 }, "pendant la frappe : rien");
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual({ ...planCalls }, { buildPreview: 1, buildCreationActions: 1 }, "après la pause : une fois");
    code.value = "RSX";
    code.dispatch("input");
    resetPlanCalls();
    ui.tab("documents").dispatch("click");
    ui.button("sdp-btn-create").dispatch("click");
    assert.deepEqual({ ...planCalls }, { buildPreview: 1, buildCreationActions: 1 }, "aperçu en attente calculé une seule fois");
    assert.equal(ui.byClass("sdp-confirm")[0].hidden, false);
  } finally {
    await ui.restore();
  }
});

// --- F2 : point « Réglages • » seulement pour un vrai changement, jamais en lecture seule ---

const PROPOSED_MESSAGE = "Réglage proposé, pas encore enregistré";
const EDITED_MESSAGE = "Réglages modifiés, non enregistrés";

test("réglages : une zone et un niveau ajoutés par le planning à un réglage enregistré → pas de point tant que l'utilisateur ne change rien", async () => {
  // R02 et ZONE 9 absents du réglage enregistré : complétés au chargement.
  const ui = await openUi(uiServer({ levels: ["R01", "R02"] }), { zones: [Z, "ZONE 9 (BAT X)"] });
  try {
    const settingsTab = ui.tab("settings");
    assert.equal(textOf(settingsTab), "Réglages", "complété par le planning : pas de point");
    assert.equal(settingsTab.title, "");
    settingsTab.dispatch("click");
    assert.equal(ui.message(), "", "pas de « modifiés » non plus");
    assert.ok(textOf(ui.byClass("sdp-map-levels")[0]).includes("R02"), "le niveau est bien dans le réglage");
    assert.ok(textOf(ui.byClass("sdp-map-zones")[0]).includes("ZONE 9 (BAT X)"), "la zone aussi");
    const code = ui.byClass("sdp-code")[0];
    code.value = "ZZ";
    code.dispatch("input");
    assert.equal(textOf(settingsTab), "Réglages •", "changé par l'utilisateur : point");
    assert.equal(ui.message(), EDITED_MESSAGE);
    assert.equal(settingsTab.title, EDITED_MESSAGE, "l'onglet porte le même texte en info-bulle");
    assert.equal(settingsTab.getAttribute("aria-label"), "Réglages (modifiés, non enregistrés)");
  } finally {
    await ui.restore();
  }
});

test("réglages : jamais enregistré → point et « Réglage proposé, pas encore enregistré » ; plus de point après « Créer »", async () => {
  const ui = await openUi(uiServer({ codification: "" }));
  try {
    const settingsTab = ui.tab("settings");
    assert.equal(ui.activeTab(), "Réglages");
    assert.equal(textOf(settingsTab), "Réglages •");
    assert.equal(ui.message(), PROPOSED_MESSAGE);
    assert.equal(settingsTab.title, PROPOSED_MESSAGE);
    ui.tab("documents").dispatch("click");
    ui.button("sdp-btn-create").dispatch("click");
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.message(), "1 document créé.");
    assert.equal(textOf(settingsTab), "Réglages", "« Créer » a enregistré le réglage");
    assert.equal(settingsTab.title, "");
    settingsTab.dispatch("click");
    assert.notEqual(ui.message(), PROPOSED_MESSAGE);
  } finally {
    await ui.restore();
  }
});

test("réglages : jamais enregistré puis « Enregistrer le réglage » → plus de point", async () => {
  const ui = await openUi(uiServer({ codification: "" }));
  try {
    ui.button("sdp-btn-save").dispatch("click");
    await settle();
    assert.equal(ui.message(), "Réglage enregistré.");
    assert.equal(textOf(ui.tab("settings")), "Réglages");
    const code = ui.byClass("sdp-code")[0];
    code.value = "ZZ";
    code.dispatch("input");
    assert.equal(textOf(ui.tab("settings")), "Réglages •");
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(ui.message(), EDITED_MESSAGE, "enregistré une fois : un changement dit « modifiés »");
  } finally {
    await ui.restore();
  }
});

test("réglages : « Enregistrer le réglage » garde les liens de dates (dateLinks) de la codification", async () => {
  const { getServiceCodification } = require("../document-codification-core.js");
  const dateLinks = [["PLAN DE RESEAUX", "PLAN DE TERMINAUX"]];
  const server = uiServer({ codification: JSON.stringify({ v: 1, services: { Synthese: { ...HTD, dateLinks } } }) });
  const ui = await openUi(server);
  try {
    ui.tab("settings").dispatch("click");
    ui.button("sdp-btn-save").dispatch("click");
    await settle();
    assert.equal(ui.message(), "Réglage enregistré.");
    assert.equal(ui.writes.length, 1);
    assert.deepEqual(ui.writes[0].map(([kind, table]) => `${kind} ${table}`), ["UpdateRecord Projets2"]);
    const written = getServiceCodification(server.Projets2.Codification[0], "Synthese").config;
    assert.deepEqual(written.dateLinks, dateLinks, "la cellule écrite garde les mêmes liens");
  } finally {
    await ui.restore();
  }
});

test("réglages : lecture seule → jamais de point ; « Lecture seule : création impossible. » dans les deux onglets", async () => {
  const ui = await openUi(uiServer({ codification: "" }), { canEdit: false });
  try {
    const settingsTab = ui.tab("settings");
    assert.equal(ui.activeTab(), "Réglages");
    assert.equal(textOf(settingsTab), "Réglages", "rien d'enregistré, mais lecture seule : pas de point");
    assert.equal(settingsTab.title, "");
    assert.equal(ui.message(), "Lecture seule : création impossible.");
    const code = ui.byClass("sdp-code")[0];
    code.value = "ZZ";
    code.dispatch("input");
    assert.equal(textOf(settingsTab), "Réglages");
    assert.equal(ui.message(), "Lecture seule : création impossible.");
    ui.tab("documents").dispatch("click");
    assert.equal(ui.message(), "Lecture seule : création impossible.");
  } finally {
    await ui.restore();
  }
});

// --- F3 : projet sans zone ni étage Synthèse ---

test("fenêtre : projet sans zone ni étage → « Sans zone » + étage → lignes de l'aperçu, création sans ancre de zone", async () => {
  const server = uiServer({ levels: [], codification: JSON.stringify({ v: 1, services: { Synthese: { ...HTD, zones: [] } } }) });
  const ui = await openUi(server, { zones: [] });
  try {
    const lines = ui.byClass("sdp-floor-zone");
    assert.equal(lines.length, 1, "une ligne « Sans zone »");
    assert.equal(textOf(ui.byClass("sdp-floor-zone-name")[0]), "Sans zone");
    assert.equal(ui.button("sdp-btn-create").disabled, true);
    ui.byClass("sdp-floor-add-btn")[0].dispatch("click");
    const input = ui.byClass("sdp-floor-input")[0];
    input.value = "R01";
    input.dispatch("keydown", { key: "Enter" });
    ui.openAll();
    assert.deepEqual(ui.statuses(), ["Sans tâche"], "une ligne dans l'aperçu");
    assert.equal(ui.button("sdp-btn-create").textContent, "Créer 1 document");
    ui.button("sdp-btn-create").dispatch("click");
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.message(), "1 document créé.");
    const kinds = ui.writes[0].map(([kind, table]) => `${kind} ${table}`);
    assert.ok(!kinds.includes("AddRecord Planning_Projet"), "pas d'ancre de zone");
    assert.deepEqual(server.ListePlan_NDC_COF.Zone, [""]);
    assert.deepEqual(server.Planning_Projet.Zone, [""], "miroir sans zone");
  } finally {
    await ui.restore();
  }
});

// --- F7 : openIfAvailable ouvre vraiment la fenêtre en Synthèse, rien ailleurs ---

test("openIfAvailable : en Synthèse une fenêtre est ajoutée et ouverte ; en Structure rien n'est ajouté", async () => {
  const document = createFakeDocument();
  let service = "Structure";
  const server = uiServer();
  const restoreGlobals = installGlobals({
    document,
    Node: FakeNode,
    GristServiceContext: {
      getService: () => service,
      getCurrentProject: () => ({ id: 7, ids: [7], name: UI_PROJECT }),
      canEdit: () => true,
      fetchProjectZones: async () => [Z],
    },
    grist: { docApi: { fetchTable: async (name) => structuredClone(server[name]), applyUserActions: async () => {} } },
    alert: () => { throw new Error("alert inattendu"); },
  });
  try {
    assert.equal(d.openIfAvailable({ project: UI_PROJECT }), false);
    assert.equal(document.body.children.length, 0, "Structure : aucune fenêtre ajoutée");
    service = "Synthese";
    assert.equal(d.openIfAvailable({ project: UI_PROJECT }), true);
    assert.equal(document.body.children.length, 1, "Synthèse : la fenêtre est ajoutée");
    const dialog = document.body.children[0];
    assert.equal(dialog.tagName, "DIALOG");
    assert.ok(hasClass(dialog, "sdp-dialog"));
    assert.equal(dialog.open, true, "ouverte (showModal)");
    await settle();
    assert.equal(dialog.findAll((node) => node.tagName === "H3")[0].textContent, "Ajouter des documents — HOTEL DIEU");
    dialog.findAll((node) => node.id === "sdp-close")[0].dispatch("click");
    assert.equal(document.body.children.length, 0, "fermée : retirée");
  } finally {
    restoreGlobals();
  }
});

// --- F10 : focus après « Confirmer » ---

test("après « Confirmer » : le focus revient au bouton principal, ou au ✕ s'il n'y a plus rien à créer", async () => {
  const ui = await openUi(uiServer({ levels: ["RDB", "R01"] }));
  try {
    ui.button("sdp-btn-create").dispatch("click");
    assert.equal(ui.document.activeElement, ui.button("sdp-btn-confirm"));
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.message(), "2 documents créés.");
    assert.equal(ui.button("sdp-btn-create").disabled, true, "plus rien à créer");
    assert.equal(ui.document.activeElement, ui.button("sdp-btn-close"), "focus sur le ✕ (le bouton principal est désactivé)");
  } finally {
    await ui.restore();
  }
  const server = uiServer();
  const again = await openUi(server);
  try {
    again.button("sdp-btn-create").dispatch("click");
    const planning = server.Planning_Projet;
    Object.keys(planning).forEach((column) => planning[column].push(planning[column][planning[column].length - 1]));
    planning.id[planning.id.length - 1] = 99;
    again.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(again.writes.length, 0, "comptes changés : rien d'écrit");
    assert.equal(again.button("sdp-btn-create").disabled, false);
    assert.equal(again.document.activeElement, again.button("sdp-btn-create"), "focus sur « Créer » pour relancer");
  } finally {
    await again.restore();
  }
});

// --- F11 : changement de service pendant l'écriture ---

test("changement de service pendant l'écriture : la fenêtre reste jusqu'à la fin de l'écriture, puis se ferme", async () => {
  const server = uiServer({ levels: ["RDB", "R01"] });
  const ui = await openUi(server);
  try {
    ui.button("sdp-btn-create").dispatch("click");
    ui.button("sdp-btn-confirm").dispatch("click");
    assert.equal(ui.message(), "Création en cours…");
    ui.changeService("Structure");
    assert.ok(ui.dialog(), "pendant l'écriture : la fenêtre reste ouverte");
    assert.equal(ui.message(), "Création en cours…");
    await settle();
    assert.equal(ui.writes.length, 1, "l'écriture va jusqu'au bout");
    assert.deepEqual(server.ListePlan_NDC_COF.NumeroDocument, ["3000", "3200"]);
    assert.equal(ui.dialog(), null, "fermée une fois l'écriture finie");
  } finally {
    await ui.restore();
  }
  const idle = await openUi(uiServer());
  try {
    idle.changeService("Structure");
    assert.equal(idle.dialog(), null, "hors écriture : fermée tout de suite, comme avant");
  } finally {
    await idle.restore();
  }
});

// --- F12 : redessin différé de la liste annulé à la fermeture ---

test("fermeture : le redessin différé de la liste est annulé et l'écoute du document retirée", async () => {
  const ui = await openUi(uiServer({ levels: ["RDB", "R01"] }));
  try {
    ui.openAll();
    const tr = ui.find((node) => node.tagName === "TR")[0];
    const number = tr.findAll((node) => hasClass(node, "sdp-number"))[0];
    number.focus();
    number.value = "3999";
    tr.dispatch("pointerdown");
    number.dispatch("change"); // redessin différé tant que le bouton est enfoncé
    assert.equal((ui.document.listeners.pointerup || []).length, 1);
    ui.button("sdp-btn-close").dispatch("click");
    assert.equal(ui.dialog(), null);
    assert.equal((ui.document.listeners.pointerup || []).length, 0, "écoute du relâchement retirée à la fermeture");
    assert.equal((ui.document.listeners.pointercancel || []).length, 0);
  } finally {
    await ui.restore();
  }
});

// --- Réglages → « Zones et niveaux » : « + Ajouter une zone », « + Ajouter un étage » ---

const realFloorCreation = require("../synthese-floor-creation.js");
const UNAVAILABLE = "Création d'étage indisponible : rechargez la page.";
const READ_ONLY_TEXT = "Lecture seule : création impossible.";

// Les vrais modules du Planning Projet se chargent par import() : on attend qu'ils soient là.
async function waitFor(predicate, label) {
  for (let i = 0; i < 400; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`attente trop longue : ${label}`);
}

function mapUi(ui) {
  const link = (className) => ui.byClass(className)[0];
  const button = (label) => ui.find((node) => node.tagName === "BUTTON" && node.textContent === label)[0];
  return {
    addZone: () => link("sdp-add-zone"),
    addStorey: () => link("sdp-add-storey"),
    note: () => link("sdp-map-note"),
    button,
    codeOf: (name) => ui.find((node) => node.getAttribute("aria-label") === `Code de ${name}`)[0],
    ready: () => link("sdp-add-zone") && link("sdp-add-zone").getAttribute("aria-disabled") === "false",
    storeyCheck: (label) => ui.byClass("sdp-storey-zone")
      .find((row) => textOf(row.findAll((node) => hasClass(node, "sdp-storey-zone-name"))[0]) === label)
      .findAll((node) => node.type === "checkbox")[0],
    type(node, value) {
      node.value = value;
      node.dispatch("input");
    },
  };
}

test("zones : « + Ajouter une zone » (vrais modules du Planning Projet) → ligne d'ancrage, relecture hors cache, zone dans la carte avec son code proposé", async () => {
  const server = uiServer();
  const ui = await openUi(server, { floorCreation: realFloorCreation });
  const m = mapUi(ui);
  try {
    ui.tab("settings").dispatch("click");
    await waitFor(m.ready, "modules du Planning Projet chargés");
    m.addZone().dispatch("click");
    const input = ui.byClass("sdp-zone-name")[0];
    m.type(input, "ZONE 3 (BAT D)");
    const before = ui.fetches.length;
    input.dispatch("keydown", { key: "Enter" });
    assert.equal(ui.message(), "Création en cours…");
    await waitFor(() => ui.message() === "Zone « ZONE 3 (BAT D) » créée.", "message de succès");
    assert.equal(ui.writes.length, 1, "une écriture");
    const [[kind, table, , fields]] = ui.writes[0];
    assert.equal(`${kind} ${table}`, "AddRecord Planning_Projet");
    assert.equal(fields.Zone, "ZONE 3 (BAT D)");
    assert.equal(fields.NomProjet, UI_PROJECT);
    assert.equal(fields.Service, "Synthese");
    const reads = ui.fetches.slice(before);
    assert.ok(reads.every(([, options]) => options.forceRefresh === true), "lectures hors cache");
    assert.equal(reads[0][0], "Planning_Projet", "relu juste avant l'écriture");
    assert.ok(reads.slice(1).some(([name]) => name === "Planning_Projet"), "relu après l'écriture");
    assert.ok(ui.zoneReads.some((options) => options && options.forceRefresh === true), "zones partagées relues");
    assert.equal(m.codeOf("ZONE 3 (BAT D)").value, "Z3", "la zone paraît dans la carte, code proposé");
    assert.equal(ui.byClass("sdp-zone-name")[0].value, "", "champ vidé");
    assert.equal(textOf(ui.tab("settings")), "Réglages", "zone venue du planning : pas un réglage modifié");
    m.type(ui.byClass("sdp-zone-name")[0], "zone 3 (bat d)");
    ui.byClass("sdp-zone-name")[0].dispatch("keydown", { key: "Enter" });
    await waitFor(() => ui.message() === "La zone « ZONE 3 (BAT D) » existe déjà.", "zone connue");
    assert.equal(ui.writes.length, 1, "zone connue : rien écrit");
    assert.equal(ui.byClass("sdp-zone-name")[0].value, "zone 3 (bat d)", "refus : la saisie reste");
  } finally {
    await ui.restore();
  }
});

test("étages : « + Ajouter un étage » (vrais modules) → l'étage du gabarit est écrit, la carte et l'onglet Documents le montrent ; saisies en cours gardées", async () => {
  const server = uiServer({ levels: ["R01"] });
  const ui = await openUi(server, { floorCreation: realFloorCreation });
  const m = mapUi(ui);
  try {
    // Saisies en cours : un N° retouché (Documents), un code de zone non enregistré (Réglages).
    ui.openAll();
    const number = ui.byClass("sdp-number")[0];
    number.value = "3999";
    number.dispatch("change");
    ui.tab("settings").dispatch("click");
    const zoneCode = m.codeOf(Z);
    zoneCode.value = "ZZ";
    zoneCode.dispatch("input");
    await waitFor(m.ready, "modules du Planning Projet chargés");
    m.addStorey().dispatch("click");
    const name = ui.byClass("sdp-storey-name")[0];
    assert.equal(name.value, "", "champ vide, comme le Planning Projet");
    assert.equal(name.placeholder ?? name.getAttribute("placeholder"), "Nouvel étage", "nom proposé par le Planning Projet, en grisé");
    m.storeyCheck(Z).checked = true;
    m.storeyCheck(Z).dispatch("change");
    assert.equal(m.button("Créer l'étage").disabled, true, "« Créer » attend un nom tapé");
    assert.equal(m.button("Créer l'étage").title, "Le nom de l'étage ne peut pas être vide.", "raison de validateNewStorey");
    m.type(name, "R01");
    assert.equal(m.storeyCheck(Z).disabled, true, "R01 existe déjà dans la zone : « déjà présent »");
    m.type(name, "R02");
    m.storeyCheck(Z).checked = true;
    m.storeyCheck(Z).dispatch("change");
    const submit = m.button("Créer l'étage");
    assert.equal(submit.disabled, false);
    submit.dispatch("click");
    assert.equal(submit.textContent, "Création en cours…");
    assert.equal(ui.message(), "Création en cours…");
    submit.dispatch("click");
    await waitFor(() => ui.message() === `Étage « R02 » ajouté dans « ${Z} ».`, "message de succès");
    assert.deepEqual(ui.writes.map((actions) => actions.map(([kind, table]) => `${kind} ${table}`)),
      [["BulkAddRecord Planning_Projet"], ["BulkUpdateRecord Planning_Projet"]], "ajout puis Parent / Lien, une seule fois");
    const planning = server.Planning_Projet;
    const floorRow = planning.id.findIndex((_, i) => planning.Taches[i] === "R02" && planning.Etage[i] === true);
    assert.ok(floorRow >= 0, "ligne d'étage R02");
    assert.equal(planning.Zone[floorRow], Z);
    const tasks = planning.Taches.filter((taskName) => taskName === "PLAN DE SYNTHESE RESEAUX NIV R02");
    assert.ok(tasks.length > 0, "les tâches du gabarit");
    assert.equal(ui.byClass("sdp-storey-form").length, 0, "formulaire fermé");
    assert.equal(m.codeOf("R02").value, "R02", "le niveau paraît dans la carte, code proposé");
    assert.equal(m.codeOf(Z).value, "ZZ", "le code de zone non enregistré est gardé");
    assert.equal(textOf(ui.tab("settings")), "Réglages •", "toujours « modifiés, non enregistrés »");
    ui.tab("documents").dispatch("click");
    assert.deepEqual(ui.byClass("sdp-floor-check").map((check) => check.checked), [true, true], "le nouvel étage est proposé, coché");
    ui.openAll();
    const rows = ui.find((node) => node.tagName === "TR");
    const r02 = rows.find((row) => textOf(row).includes("R02"));
    assert.ok(r02, "une ligne pour R02 dans l'aperçu");
    assert.ok(r02.findAll((node) => hasClass(node, "sdp-pill-task")).length > 0, "reliée aux tâches du nouvel étage");
    assert.ok(ui.byClass("sdp-number").some((input) => input.value === "3999"), "le N° retouché est gardé");
  } finally {
    await ui.restore();
  }
});

test("étages : projet vide, réglage jamais enregistré ni changé → premier étage dans une « Nouvelle zone » (vrais modules), le réglage proposé est refait comme au chargement", async () => {
  const server = uiServer({ levels: [], codification: "" });
  const ui = await openUi(server, { zones: [], floorCreation: realFloorCreation });
  const m = mapUi(ui);
  try {
    assert.equal(ui.activeTab(), "Réglages");
    await waitFor(m.ready, "modules du Planning Projet chargés");
    assert.deepEqual(ui.byClass("sdp-type-default").map((check) => check.checked), [false, false, false, false], "aucune tâche au planning : aucun type proposé");
    m.addStorey().dispatch("click");
    assert.ok(textOf(ui.byClass("sdp-storey-form")[0]).includes("Aucune zone."));
    m.type(ui.byClass("sdp-storey-name")[0], "R+1");
    const newZone = ui.byClass("sdp-storey-new-zone")[0];
    newZone.value = "ZONE 1";
    newZone.dispatch("keydown", { key: "Enter" });
    m.button("Créer l'étage").dispatch("click");
    await waitFor(() => ui.message() === "Zone « ZONE 1 » créée, avec l'étage « R+1 ».", "message de succès");
    assert.equal(m.codeOf("ZONE 1").value, "Z1", "nouvelle zone, code proposé");
    assert.equal(m.codeOf("R+1").value, "R+1");
    assert.ok(server.Planning_Projet.Taches.includes("PLAN DE SYNTHESE RESEAUX NIV R+1"));
    assert.deepEqual(ui.byClass("sdp-task-pattern").slice(0, 2).map((select) => select.value),
      ["PLAN DE SYNTHESE RESEAUX NIV {E}", "PLAN DE SYNTHESE RESERVATIONS NIV {E}"], "les types prennent les tâches du nouvel étage");
    assert.deepEqual(ui.byClass("sdp-type-default").map((check) => check.checked), [true, true, false, false]);
    ui.tab("documents").dispatch("click");
    assert.equal(ui.button("sdp-btn-create").textContent, "Créer 2 documents", "réseaux et réservations de R+1, prêts à créer");
  } finally {
    await ui.restore();
  }
});

test("étages : relu juste avant d'écrire, le module reçoit lignes brutes, Projets2, projet, service et zones partagées ; « Création en cours… » bloque Échap, ✕ et le double clic", async () => {
  const server = uiServer();
  let release = null;
  const floorCreation = fakeFloorCreation({
    createFloor: () => new Promise((resolve) => { release = resolve; }),
  });
  const ui = await openUi(server, { floorCreation });
  const m = mapUi(ui);
  try {
    await settle();
    ui.tab("settings").dispatch("click");
    const describe = floorCreation.calls.filter(([name]) => name === "describeFloorForm").at(-1)[1];
    assert.deepEqual(describe.planningRows, server.Planning_Projet, "lignes Planning_Projet brutes (forme en colonnes)");
    assert.deepEqual(describe.project, { id: 7, ids: [7], name: UI_PROJECT });
    assert.equal(describe.service, "Synthese");
    assert.deepEqual(describe.sharedZones, [Z]);
    assert.deepEqual(describe.tools, { fake: true });
    m.addStorey().dispatch("click");
    m.type(ui.byClass("sdp-storey-name")[0], "R05");
    m.storeyCheck(Z).checked = true;
    m.storeyCheck(Z).dispatch("change");
    const newZone = ui.byClass("sdp-storey-new-zone")[0];
    newZone.value = " Zone 9 ";
    newZone.dispatch("keydown", { key: "Enter" });
    const before = ui.fetches.length;
    m.button("Créer l'étage").dispatch("click");
    await settle();
    assert.equal(m.button("Création en cours…").disabled, true);
    assert.equal(ui.message(), "Création en cours…");
    assert.equal(ui.button("sdp-btn-close").disabled, true, "✕ désactivé pendant l'écriture");
    assert.equal(ui.dialog().dispatch("cancel"), false, "Échap bloqué pendant l'écriture");
    m.button("Création en cours…").dispatch("click");
    await settle();
    const creations = floorCreation.calls.filter(([name]) => name === "createFloor");
    assert.equal(creations.length, 1, "double clic ignoré");
    const args = creations[0][1];
    assert.deepEqual(ui.fetches.slice(before).map(([name, options]) => [name, options.forceRefresh]),
      [["Planning_Projet", true], ["Projets2", true]], "relecture hors cache juste avant");
    assert.deepEqual(args.planningRows, server.Planning_Projet);
    assert.deepEqual(args.projets2Rows, server.Projets2);
    assert.deepEqual(args.project, { id: 7, ids: [7], name: UI_PROJECT });
    assert.equal(args.service, "Synthese");
    assert.deepEqual(args.sharedZones, [Z]);
    assert.deepEqual(args.tools, { fake: true });
    assert.equal(args.docApi, globalThis.grist.docApi);
    assert.deepEqual([args.name, args.zoneKeys, args.newZones], ["R05", [Z.toLowerCase()], [" Zone 9 "]]);
    release({ ok: true, message: "Étage « R05 » ajouté dans 2 zones, dont 1 nouvelle." });
    await settle();
    assert.equal(ui.message(), "Étage « R05 » ajouté dans 2 zones, dont 1 nouvelle.");
    assert.equal(ui.byClass("sdp-storey-form").length, 0);
    assert.equal(ui.button("sdp-btn-close").disabled, false);
    assert.equal(ui.dialog().dispatch("cancel"), true, "après l'écriture, Échap ferme comme avant");
  } finally {
    await ui.restore();
  }
});

test("étages : échec de l'écriture → message d'erreur, formulaire gardé, pas de relecture après", async () => {
  const failure = "L'étage n'a pas pu être créé complètement : rien n'a été gardé. Réessayez.";
  const floorCreation = fakeFloorCreation({ createFloor: () => ({ ok: false, message: failure }) });
  const ui = await openUi(uiServer(), { floorCreation });
  const m = mapUi(ui);
  try {
    await settle();
    ui.tab("settings").dispatch("click");
    m.addStorey().dispatch("click");
    m.type(ui.byClass("sdp-storey-name")[0], "R05");
    m.storeyCheck(Z).checked = true;
    m.storeyCheck(Z).dispatch("change");
    const before = ui.fetches.length;
    m.button("Créer l'étage").dispatch("click");
    await settle();
    assert.equal(ui.message(), failure);
    assert.ok(hasClass(ui.byClass("sdp-message")[0], "sdp-message-error"));
    assert.equal(ui.byClass("sdp-storey-form").length, 1, "formulaire gardé");
    assert.equal(ui.byClass("sdp-storey-name")[0].value, "R05");
    assert.equal(m.button("Créer l'étage").disabled, false);
    assert.deepEqual(ui.fetches.slice(before).map(([name]) => name), ["Planning_Projet", "Projets2"], "seulement la relecture d'avant");
  } finally {
    await ui.restore();
  }
});

test("zones et étages : modules du Planning Projet introuvables → « Création d'étage indisponible : rechargez la page. », commandes grisées, rien d'écrit", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const floorCreation = fakeFloorCreation({ load: () => Promise.reject(new Error("Failed to fetch dynamically imported module")) });
  const ui = await openUi(uiServer(), { floorCreation });
  const m = mapUi(ui);
  try {
    await settle();
    assert.equal(logged.mock.callCount(), 1, "la cause est journalisée");
    ui.tab("settings").dispatch("click");
    assert.equal(m.note().hidden, false);
    assert.equal(m.note().textContent, UNAVAILABLE);
    [m.addZone(), m.addStorey()].forEach((link) => {
      assert.equal(link.getAttribute("aria-disabled"), "true");
      assert.equal(link.title, UNAVAILABLE);
      link.dispatch("click");
    });
    assert.equal(ui.byClass("sdp-zone-name").length + ui.byClass("sdp-storey-form").length, 0);
    assert.equal(floorCreation.calls.filter(([name]) => name !== "loadFloorTools").length, 0, "rien demandé au module");
    assert.equal(floorCreation.calls.filter(([name]) => name === "loadFloorTools").length, 1, "pas de nouvel essai");
    assert.equal(ui.writes.length, 0);
  } finally {
    await ui.restore();
  }
  // Page sans le script : même message, la fenêtre fonctionne.
  const none = await openUi(uiServer(), { floorCreation: { MESSAGES: {} } });
  try {
    await settle();
    none.tab("settings").dispatch("click");
    assert.equal(mapUi(none).note().textContent, UNAVAILABLE);
    assert.equal(mapUi(none).addStorey().getAttribute("aria-disabled"), "true");
  } finally {
    await none.restore();
  }
});

test("étages : colonne manquante (describeFloorForm ok:false) → « + Ajouter un étage » grisé, message en info-bulle et sous la carte ; la zone reste possible", async () => {
  const message = "La colonne « Etage » n'existe pas dans Planning_Projet : ajoutez-la (type Booléen) pour créer des étages.";
  const floorCreation = fakeFloorCreation({
    describe: () => ({ ok: false, error: message, zones: [], defaultName: "Nouvel étage", takenZones: () => new Set(), checkZoneName: () => ({ ok: false, error: message }), validate: () => ({ ok: false, error: message }) }),
  });
  const ui = await openUi(uiServer(), { floorCreation });
  const m = mapUi(ui);
  try {
    await settle();
    ui.tab("settings").dispatch("click");
    assert.equal(m.addStorey().getAttribute("aria-disabled"), "true");
    assert.equal(m.addStorey().title, message);
    assert.equal(m.note().textContent, message);
    assert.equal(m.note().hidden, false);
    m.addStorey().dispatch("click");
    assert.equal(ui.byClass("sdp-storey-form").length, 0);
    assert.equal(m.addZone().getAttribute("aria-disabled"), "false");
    m.addZone().dispatch("click");
    m.type(ui.byClass("sdp-zone-name")[0], "ZONE 4");
    ui.byClass("sdp-zone-name")[0].dispatch("keydown", { key: "Enter" });
    await settle();
    assert.equal(floorCreation.calls.filter(([name]) => name === "createZone").length, 1);
    assert.equal(ui.message(), "Zone « ZONE 4 » créée.");
  } finally {
    await ui.restore();
  }
});

test("zones et étages : lecture seule → les deux commandes grisées, rien d'écrit", async () => {
  const floorCreation = fakeFloorCreation();
  const ui = await openUi(uiServer(), { canEdit: false, floorCreation });
  const m = mapUi(ui);
  try {
    await settle();
    ui.tab("settings").dispatch("click");
    [m.addZone(), m.addStorey()].forEach((link) => {
      assert.equal(link.getAttribute("aria-disabled"), "true");
      assert.equal(link.title, READ_ONLY_TEXT);
      link.dispatch("click");
      link.dispatch("keydown", { key: "Enter" });
    });
    assert.equal(ui.byClass("sdp-zone-name").length + ui.byClass("sdp-storey-form").length, 0);
    assert.equal(m.note().hidden, true);
    assert.equal(floorCreation.calls.filter(([name]) => name === "createZone" || name === "createFloor").length, 0);
    assert.equal(ui.writes.length, 0);
  } finally {
    await ui.restore();
  }
});

test("zones : Échap dans le champ ne ferme que le champ ; la fenêtre garde son Échap", async () => {
  const ui = await openUi(uiServer());
  const m = mapUi(ui);
  try {
    await settle();
    ui.tab("settings").dispatch("click");
    m.addZone().dispatch("click");
    const input = ui.byClass("sdp-zone-name")[0];
    assert.equal(input.dispatch("keydown", { key: "Escape" }), false, "Échap retenu par le champ");
    assert.ok(ui.dialog(), "la fenêtre reste ouverte");
    assert.equal(ui.byClass("sdp-zone-name").length, 0, "le champ est fermé");
    assert.equal(ui.dialog().dispatch("cancel"), true, "ailleurs, Échap ferme la fenêtre comme avant");
  } finally {
    await ui.restore();
  }
});

test("zones et étages : création de documents en cours → commandes grisées « Création en cours… », la saisie ouverte attend ; rendues à la fin de l'écriture", async () => {
  let hold = null;
  let release = null;
  const floorCreation = fakeFloorCreation();
  const ui = await openUi(uiServer({ levels: ["RDB", "R01"] }), { floorCreation, writeGate: () => hold });
  const m = mapUi(ui);
  try {
    await settle();
    ui.tab("settings").dispatch("click");
    m.addZone().dispatch("click");
    m.type(ui.byClass("sdp-zone-name")[0], "ZONE 4");
    // Documents : « Créer 2 documents » → « Confirmer », l'écriture reste en cours.
    hold = new Promise((resolve) => { release = resolve; });
    ui.tab("documents").dispatch("click");
    ui.button("sdp-btn-create").dispatch("click");
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.message(), "Création en cours…");
    ui.tab("settings").dispatch("click");
    assert.equal(m.addStorey().getAttribute("aria-disabled"), "true", "« + Ajouter un étage » grisé");
    assert.equal(m.addStorey().title, "Création en cours…");
    m.addStorey().dispatch("click");
    assert.equal(ui.byClass("sdp-storey-form").length, 0);
    const input = ui.byClass("sdp-zone-name")[0];
    assert.equal(input.value, "ZONE 4", "le champ de zone ouvert garde sa saisie");
    assert.equal(m.button("Ajouter").disabled, true, "« Ajouter » grisé");
    input.dispatch("keydown", { key: "Enter" });
    await settle();
    assert.equal(floorCreation.calls.filter(([name]) => name === "createZone").length, 0, "rien demandé au module pendant l'écriture");
    hold = null;
    release();
    await settle();
    assert.equal(ui.message(), "2 documents créés.");
    assert.equal(m.addStorey().getAttribute("aria-disabled"), "false", "écriture finie : commandes rendues");
    assert.equal(m.addStorey().title, "");
    assert.equal(m.button("Ajouter").disabled, false);
    ui.byClass("sdp-zone-name")[0].dispatch("keydown", { key: "Enter" });
    await settle();
    assert.equal(floorCreation.calls.filter(([name]) => name === "createZone").length, 1);
    assert.equal(ui.message(), "Zone « ZONE 4 » créée.");
  } finally {
    await ui.restore();
  }
});

test("zones et étages : « Enregistrer le réglage » en cours → commandes grisées « Enregistrement… », rendues ensuite", async () => {
  let hold = null;
  let release = null;
  const ui = await openUi(uiServer(), { writeGate: () => hold });
  const m = mapUi(ui);
  try {
    await settle();
    ui.tab("settings").dispatch("click");
    hold = new Promise((resolve) => { release = resolve; });
    ui.button("sdp-btn-save").dispatch("click");
    await settle();
    assert.equal(m.addZone().getAttribute("aria-disabled"), "true");
    assert.equal(m.addZone().title, "Enregistrement…");
    hold = null;
    release();
    await settle();
    assert.equal(ui.message(), "Réglage enregistré.");
    assert.equal(m.addZone().getAttribute("aria-disabled"), "false");
    assert.equal(m.addZone().title, "");
  } finally {
    await ui.restore();
  }
});

// --- Données d'entrée saisies à la main (« + Ajouter une donnée d'entrée ») ---

const emptyReferences = () => ({
  id: [], NomProjet: [], NomDocument: [], NumeroDocument: [], Type_document: [], Zone: [], Emetteur: [], Reference: [], Indice: [],
  Recu: [], DescriptionObservations: [], DateLimite: [], Service: [],
});

function addManualEmitter(ui, name) {
  if (ui.byClass("sdp-add-emitter")[0]) ui.byClass("sdp-add-emitter")[0].dispatch("click");
  const input = ui.byClass("sdp-emitter-name")[0];
  input.value = name;
  input.dispatch("input");
  input.dispatch("keydown", { key: "Enter" });
}

test("données d'entrée manuelles : cochée pour le type, point « Réglages • », « Enregistrer le réglage » l'écrit sans toucher Emetteurs", async () => {
  const server = uiServer();
  server.Emetteurs = { id: [1], Emetteurs: ["BET"] };
  const ui = await openUi(server);
  try {
    ui.tab("settings").dispatch("click");
    assert.equal(textOf(ui.tab("settings")), "Réglages");
    addManualEmitter(ui, "  Plan BET fluides ");
    assert.equal(textOf(ui.tab("settings")), "Réglages •", "réglage modifié");
    const labels = ui.byClass("sdp-emitter").map((node) => textOf(node));
    assert.deepEqual(labels, ["BET", "Plan BET fluides"]);
    assert.deepEqual(ui.byClass("sdp-emitter-check").map((node) => node.checked), [false, true]);
    ui.button("sdp-btn-save").dispatch("click");
    await settle();
    assert.equal(ui.message(), "Réglage enregistré.");
    assert.equal(ui.writes.length, 1);
    assert.deepEqual(ui.writes[0].map(([kind, table]) => `${kind} ${table}`), ["UpdateRecord Projets2"], "aucune action sur Emetteurs");
    const { getServiceCodification } = require("../document-codification-core.js");
    const written = getServiceCodification(server.Projets2.Codification[0], "Synthese").config;
    assert.deepEqual(written.types[0].emitters, ["Plan BET fluides"]);
    assert.equal(textOf(ui.tab("settings")), "Réglages");
  } finally {
    await ui.restore();
  }
});

test("données d'entrée manuelles : même nom à la casse / aux accents près → l'existant coché, pas de doublon", async () => {
  const server = uiServer();
  server.Emetteurs = { id: [1, 2], Emetteurs: ["BET", "Plan d’exécution CVC"] };
  const ui = await openUi(server);
  try {
    ui.tab("settings").dispatch("click");
    addManualEmitter(ui, "plan d’execution cvc");
    assert.deepEqual(ui.byClass("sdp-emitter").map((node) => textOf(node)), ["BET", "Plan d’exécution CVC"]);
    assert.deepEqual(ui.byClass("sdp-emitter-check").map((node) => node.checked), [false, true]);
    addManualEmitter(ui, "   ");
    assert.equal(ui.byClass("sdp-emitter").length, 2, "nom vide : rien");
  } finally {
    await ui.restore();
  }
});

test("données d'entrée manuelles : à « Créer », une ligne References2 par document avec Emetteur = ce nom", async () => {
  const server = uiServer({ levels: ["RDB", "R01"] });
  server.References2 = emptyReferences();
  const ui = await openUi(server);
  try {
    ui.tab("settings").dispatch("click");
    addManualEmitter(ui, "Plan BET fluides");
    ui.tab("documents").dispatch("click");
    ui.button("sdp-btn-create").dispatch("click");
    ui.button("sdp-btn-confirm").dispatch("click");
    await settle();
    assert.equal(ui.message(), "2 documents créés.");
    assert.equal(server.References2.Emetteur.length, 2, "un par document");
    assert.deepEqual([...new Set(server.References2.Emetteur)], ["Plan BET fluides"]);
    assert.deepEqual(server.References2.NumeroDocument.slice().sort(), server.ListePlan_NDC_COF.NumeroDocument.slice().sort());
  } finally {
    await ui.restore();
  }
});

test("données d'entrée manuelles : lecture seule → lien grisé", async () => {
  const ui = await openUi(uiServer(), { canEdit: false });
  try {
    ui.tab("settings").dispatch("click");
    const link = ui.byClass("sdp-add-emitter")[0];
    assert.equal(link.getAttribute("aria-disabled"), "true");
    link.dispatch("click");
    assert.equal(ui.byClass("sdp-emitter-name").length, 0);
  } finally {
    await ui.restore();
  }
});
