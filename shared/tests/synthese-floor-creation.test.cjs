// Création d'une zone et d'un étage Synthèse depuis la fenêtre « Ajouter des documents » : le module
// partagé importe les modules du Planning Projet (les vrais, ici) et écrit comme son contrôleur.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const creation = require("../synthese-floor-creation.js");

const SERVICES = path.join(__dirname, "..", "..", "Planning Projet", "assets", "js", "services");
const importReal = (url) => import(pathToFileURL(path.join(SERVICES, path.basename(url))).href);

const P = "HOTEL DIEU";
const PROJECT = { name: P, id: 7, ids: [7], number: "1234" };
const SERVICE = "Synthese";

const MSG = {
  noFloorColumn: "La colonne « Etage » n'existe pas dans Planning_Projet : ajoutez-la (type Booléen) pour créer des étages.",
  noTemplateColumns: "Les colonnes « Nature », « Parent » et « Lien » (Texte) manquent dans Planning_Projet : ajoutez-les pour créer des étages.",
  templateFailed: "L'étage n'a pas pu être créé complètement : rien n'a été gardé. Réessayez.",
  unavailable: "Création d'étage indisponible : rechargez la page.",
};

// Ligne brute de Planning_Projet (forme de la fenêtre : toutes les colonnes sur chaque ligne).
const row = (id, o) => ({
  id, NomProjet: P, Service: SERVICE, Zone: "ZONE 1A", Groupe: "", Taches: "", Type_doc: "", ID2: "", Indice: "",
  Etage: false, Nature: "", Parent: "", Lien: "", Duree_1: 0, Ordre: null, ...o,
});
const PLANNING = [
  row(1, { Taches: "R01", Etage: true }),
  row(2, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01" }),
  row(3, { Zone: "ZONE 2B", Taches: "R+1", Etage: true }),
  row(4, { Zone: "ZONE 2B", Taches: "PLAN DE SYNTHESE RESEAUX NIV R+1", Groupe: "R+1" }),
  // Zone d'un autre service, portée seulement par une ligne Structure du projet.
  row(5, { Zone: "ZONE 3C", Service: "Structure", Taches: "Coffrage R01" }),
  // Autre projet : ni ses zones ni ses étages.
  row(6, { NomProjet: "AUTRE", Zone: "ZONE 9Z", Taches: "R+2", Etage: true }),
];
// Zones du projet tous services (fetchProjectZones) : ZONE 5E vient d'une autre table.
const SHARED_ZONES = ["ZONE 1A", "ZONE 2B", "ZONE 5E"];
const PROJETS2 = [
  { id: 7, Nom_de_projet: P, Numero_de_projet: "1234", Synthese_Parametre: "" },
  { id: 8, Nom_de_projet: "AUTRE", Numero_de_projet: "999", Synthese_Parametre: "" },
];

let tools;
let model;
let floorTemplate;
let parameter;

before(async () => {
  tools = await creation.loadFloorTools({ importModule: importReal });
  model = await importReal("syntheseTaskModel.js");
  floorTemplate = await importReal("syntheseFloorTemplate.js");
  parameter = await importReal("syntheseFloorParameter.js");
});

// Faux Grist : applique les actions à une copie des lignes et rend les ids comme Grist.
function fakeGrist(initialRows = PLANNING, { reject = () => null } = {}) {
  const rows = initialRows.map((entry) => ({ ...entry }));
  let nextId = Math.max(0, ...rows.map((entry) => entry.id)) + 1;
  const calls = [];
  const apply = ([kind, table, ids, fields]) => {
    assert.equal(table, "Planning_Projet");
    if (kind === "AddRecord") {
      const id = nextId++;
      rows.push({ id, ...fields });
      return id;
    }
    if (kind === "BulkAddRecord") {
      const created = ids.map(() => nextId++);
      created.forEach((id, index) => {
        const entry = { id };
        Object.entries(fields).forEach(([name, values]) => { entry[name] = values[index]; });
        rows.push(entry);
      });
      return created;
    }
    if (kind === "BulkUpdateRecord") {
      ids.forEach((id, index) => {
        const target = rows.find((entry) => entry.id === id);
        Object.entries(fields).forEach(([name, values]) => { target[name] = values[index]; });
      });
      return null;
    }
    if (kind === "BulkRemoveRecord") {
      ids.forEach((id) => rows.splice(rows.findIndex((entry) => entry.id === id), 1));
      return null;
    }
    throw new Error(`Action inattendue ${kind}`);
  };
  return {
    rows,
    calls,
    async applyUserActions(actions) {
      calls.push(actions);
      const refusal = reject(actions, calls.length);
      if (refusal) throw refusal;
      return { actionNum: calls.length, retValues: actions.map(apply) };
    },
  };
}

const withService = (rows) => rows.map((entry) => ({ ...entry, Service: SERVICE }));
const range = (from, count) => Array.from({ length: count }, (_, index) => from + index);
const base = (extra = {}) => ({
  tools, planningRows: PLANNING, sharedZones: SHARED_ZONES, projets2Rows: PROJETS2, project: PROJECT, service: SERVICE, ...extra,
});
const silence = (t) => t.mock.method(console, "error", () => {});

// --- Chargement des modules du Planning Projet ---

test("loadFloorTools sans importModule : chemin relatif par défaut, les vrais modules du Planning Projet", async () => {
  const loaded = await creation.loadFloorTools();
  // Les fonctions mêmes du Planning Projet (pas une copie) : un renommage là-bas fait échouer ce test.
  assert.equal(loaded.buildSections, model.buildSections);
  assert.equal(loaded.buildFloorFromTemplate, floorTemplate.buildFloorFromTemplate);
  assert.equal(loaded.floorTemplateFor, parameter.floorTemplateFor);
  assert.equal(loaded.PLANNING_TABLE, "Planning_Projet");
  assert.equal(await creation.loadFloorTools(), loaded, "promesse gardée : un seul chargement");
});

test("loadFloorTools : les quatre URL relatives à la page, chargées une fois", async () => {
  const urls = [];
  const importModule = (url) => { urls.push(url); return importReal(url); };
  const first = await creation.loadFloorTools({ importModule });
  const second = await creation.loadFloorTools({ importModule });
  assert.equal(first, second);
  assert.deepEqual(urls.sort(), [
    "../Planning%20Projet/assets/js/services/syntheseFloorParameter.js",
    "../Planning%20Projet/assets/js/services/syntheseFloorTemplate.js",
    "../Planning%20Projet/assets/js/services/syntheseStoreys.js",
    "../Planning%20Projet/assets/js/services/syntheseTaskModel.js",
  ]);
});

test("loadFloorTools : import rejeté → rejet « indisponible », échec non gardé (second appel = nouvel essai)", async () => {
  let attempts = 0;
  const importModule = (url) => {
    attempts += 1;
    return attempts <= 4 ? Promise.reject(new Error("404")) : importReal(url);
  };
  await assert.rejects(creation.loadFloorTools({ importModule }), (error) => {
    assert.equal(error.message, MSG.unavailable);
    return true;
  });
  const loaded = await creation.loadFloorTools({ importModule });
  assert.equal(loaded.buildSections, model.buildSections);
  assert.equal(attempts, 8);
});

test("loadFloorTools : une fonction renommée dans le Planning Projet → rejet « indisponible »", async () => {
  const importModule = async (url) => {
    const real = await importReal(url);
    if (!url.endsWith("syntheseStoreys.js")) return real;
    const { validateNewStorey, ...rest } = real;
    return rest;
  };
  await assert.rejects(creation.loadFloorTools({ importModule }), { message: MSG.unavailable });
});

test("sans outils (import impossible) : message « indisponible », rien n'est écrit", async () => {
  const grist = fakeGrist();
  const floor = await creation.createFloor(base({ tools: null, docApi: grist, name: "R+1", zoneKeys: ["zone1a"] }));
  assert.deepEqual(floor, { ok: false, message: MSG.unavailable });
  const zone = await creation.createZone(base({ tools: null, docApi: grist, name: "ZONE 4A" }));
  assert.deepEqual(zone, { ok: false, message: MSG.unavailable });
  const form = creation.describeFloorForm(base({ tools: null }));
  assert.equal(form.ok, false);
  assert.equal(form.error, MSG.unavailable);
  assert.equal(grist.calls.length, 0);
});

// --- Formulaire ---

test("describeFloorForm : zones du projet tous services, nom proposé, zones prises, contrôles du Planning Projet", () => {
  const form = creation.describeFloorForm(base());
  assert.equal(form.ok, true);
  assert.deepEqual(form.zones, [
    { zoneKey: "zone1a", label: "ZONE 1A" },
    { zoneKey: "zone2b", label: "ZONE 2B" },
    { zoneKey: "zone3c", label: "ZONE 3C" },
    { zoneKey: "zone5e", label: "ZONE 5E" },
  ]);
  assert.equal(form.defaultName, "Nouvel étage");
  assert.deepEqual([...form.takenZones("r+1")], ["zone2b"]);
  assert.deepEqual([...form.takenZones("R+2")], [], "l'étage d'un autre projet ne compte pas");
  assert.deepEqual(form.checkZoneName("zone 1a"), { ok: true, existing: true, zoneKey: "zone1a", label: "ZONE 1A" });
  assert.deepEqual(form.checkZoneName("Zone 4A"), { ok: true, existing: false, zoneKey: "zone4a", label: "Zone 4A" });
  assert.deepEqual(form.validate("R+1", ["zone2b"], []), { ok: false, error: "Dans « ZONE 2B » : Un étage « R+1 » existe déjà dans cette zone." });
  assert.deepEqual(form.validate("R+1", ["zone1a"], ["ZONE 4A"]), {
    ok: true, name: "R+1", key: "rp1", zoneKeys: ["zone1a"], newZones: [{ zoneKey: "zone4a", label: "ZONE 4A" }],
  });
});

test("describeFloorForm : colonne Etage absente → ok false avec le message de colonne ; createFloor n'écrit rien", async () => {
  const rows = PLANNING.map(({ Etage, ...rest }) => rest);
  const form = creation.describeFloorForm(base({ planningRows: rows }));
  assert.equal(form.ok, false);
  assert.equal(form.error, MSG.noFloorColumn);
  const grist = fakeGrist(rows);
  const result = await creation.createFloor(base({ planningRows: rows, docApi: grist, name: "R+1", zoneKeys: ["zone1a"] }));
  assert.deepEqual(result, { ok: false, message: MSG.noFloorColumn });
  assert.equal(grist.calls.length, 0);
});

test("describeFloorForm : colonnes du modèle absentes → ok false avec le message Nature / Parent / Lien", async () => {
  const rows = PLANNING.map(({ Lien, ...rest }) => rest);
  const form = creation.describeFloorForm(base({ planningRows: rows }));
  assert.equal(form.ok, false);
  assert.equal(form.error, MSG.noTemplateColumns);
  const grist = fakeGrist(rows);
  const result = await creation.createFloor(base({ planningRows: rows, docApi: grist, name: "R+1", zoneKeys: ["zone1a"] }));
  assert.deepEqual(result, { ok: false, message: MSG.noTemplateColumns });
  assert.equal(grist.calls.length, 0);
});

// --- Étage ---

test("createFloor « R+1 » dans « ZONE 1A » : les deux écritures du Planning Projet, Service posé", async () => {
  const grist = fakeGrist();
  const result = await creation.createFloor(base({ docApi: grist, name: "R+1", zoneKeys: ["zone1a"], newZones: [] }));
  assert.deepEqual(result, { ok: true, message: "Étage « R+1 » ajouté dans « ZONE 1A »." });
  const built = floorTemplate.buildFloorFromTemplate({
    floorName: "R+1", zoneName: "ZONE 1A", projectName: P, template: floorTemplate.FLOOR_TEMPLATE, withFormworkCheck: false,
  });
  assert.equal(built.length, 26);
  assert.equal(grist.calls.length, 2);
  assert.deepEqual(grist.calls[0], [floorTemplate.buildBulkAddAction(withService(built))]);
  const ids = range(7, 26);
  assert.deepEqual(grist.calls[1], [floorTemplate.buildTemplateLinks(ids, floorTemplate.FLOOR_TEMPLATE).action]);
});

test("createFloor : l'étage écrit est un vrai étage du planning (relu comme l'affichage par étage)", async () => {
  const grist = fakeGrist();
  await creation.createFloor(base({ docApi: grist, name: "R+1", zoneKeys: ["zone1a"] }));
  const synthese = grist.rows.filter((entry) => entry.NomProjet === P && entry.Service === SERVICE);
  const sections = model.buildSections({ rows: synthese, sharedZones: SHARED_ZONES });
  const zone = sections.find((section) => section.zoneKey === "zone1a");
  const floor = zone.floors.find((candidate) => candidate.key === "rp1");
  assert.ok(floor, "l'étage R+1 est dans ZONE 1A");
  assert.equal(floor.rowIds.length, 1);
  assert.deepEqual(
    floor.groups.map((group) => group.name).sort(),
    ["CYCLE 1", "CYCLE 2", "CYCLE 3", "PLAN SYT CYCLE 2", "PLAN SYT CYCLE 3"],
    "trois cycles et deux sous-groupes"
  );
  assert.ok(floor.tasks.some((task) => task.name === "FOND DE PLAN DE SYNTHESE NIV R+1" && task.link));
  const storeys = await importReal("syntheseStoreys.js");
  assert.deepEqual([...storeys.zonesWithFloorName(sections, "R+1")].sort(), ["zone1a", "zone2b"]);
});

test("createFloor : gabarit propre au projet (Projets2.Synthese_Parametre) → ses lignes, pas le gabarit par défaut", async () => {
  const items = [
    { code: "C1", name: "CYCLE A", nature: "Cycle" },
    { code: "T1", name: "PLAN {E}", parent: "C1", days: 3 },
    { code: "T2", name: "VISA {E}", parent: "C1", link: "T1 FD+2", days: 1 },
  ];
  const text = parameter.serializeFloorTemplate(items);
  const projets2 = [{ ...PROJETS2[0], Synthese_Parametre: text }, PROJETS2[1]];
  const grist = fakeGrist();
  const result = await creation.createFloor(base({ docApi: grist, projets2Rows: projets2, name: "R+1", zoneKeys: ["zone1a"] }));
  assert.equal(result.ok, true);
  const template = parameter.parseFloorTemplate(text);
  const built = floorTemplate.buildFloorFromTemplate({ floorName: "R+1", zoneName: "ZONE 1A", projectName: P, template });
  assert.equal(built.length, 4);
  assert.deepEqual(grist.calls[0], [floorTemplate.buildBulkAddAction(withService(built))]);
  assert.deepEqual(grist.calls[0][0][3].Taches, ["R+1", "CYCLE A", "PLAN R+1", "VISA R+1"]);
  assert.deepEqual(grist.calls[1], [floorTemplate.buildTemplateLinks(range(7, 4), template).action]);
});

test("createFloor : projet donné par son seul nom → son gabarit retrouvé par les lignes Projets2 de ce nom", async () => {
  const text = parameter.serializeFloorTemplate([{ code: "T1", name: "PLAN {E}" }]);
  const projets2 = [{ ...PROJETS2[0], Synthese_Parametre: text }, PROJETS2[1]];
  const grist = fakeGrist();
  const result = await creation.createFloor(base({ docApi: grist, project: P, projets2Rows: projets2, name: "R+1", zoneKeys: ["zone1a"] }));
  assert.equal(result.ok, true);
  assert.deepEqual(grist.calls[0][0][3].Taches, ["R+1", "PLAN R+1"]);
});

test("createFloor : le gabarit d'un autre projet ne s'applique pas", async () => {
  const text = parameter.serializeFloorTemplate([{ code: "T1", name: "AUTRE {E}" }]);
  const projets2 = [PROJETS2[0], { ...PROJETS2[1], Synthese_Parametre: text }];
  const grist = fakeGrist();
  await creation.createFloor(base({ docApi: grist, projets2Rows: projets2, name: "R+1", zoneKeys: ["zone1a"] }));
  assert.equal(grist.calls[0][0][2].length, 26);
});

test("createFloor : gabarit illisible → gabarit d'origine, remarque du Planning Projet ajoutée au message", async () => {
  const projets2 = [{ ...PROJETS2[0], Synthese_Parametre: "{pas du json" }, PROJETS2[1]];
  const grist = fakeGrist();
  const result = await creation.createFloor(base({ docApi: grist, projets2Rows: projets2, name: "R+1", zoneKeys: ["zone1a"] }));
  assert.deepEqual(result, {
    ok: true,
    message: "Étage « R+1 » ajouté dans « ZONE 1A ». Modèle d'étage du projet illisible : étage créé avec le modèle d'origine.",
  });
  assert.equal(grist.calls[0][0][2].length, 26);
});

test("createFloor : colonne Controle_Coffrage présente → contrôle du gabarit écrit (withFormworkCheck)", async () => {
  const rows = PLANNING.map((entry) => ({ ...entry, Controle_Coffrage: false }));
  const items = [
    { code: "C1", name: "CYCLE A", nature: "Cycle" },
    { code: "T1", name: "PLAN {E}", parent: "C1", days: 3, control: true },
  ];
  const text = parameter.serializeFloorTemplate(items);
  const projets2 = [{ ...PROJETS2[0], Synthese_Parametre: text }];
  const grist = fakeGrist(rows);
  await creation.createFloor(base({ planningRows: rows, docApi: grist, projets2Rows: projets2, name: "R+1", zoneKeys: ["zone1a"] }));
  const template = parameter.parseFloorTemplate(text);
  const built = floorTemplate.buildFloorFromTemplate({ floorName: "R+1", zoneName: "ZONE 1A", projectName: P, template, withFormworkCheck: true });
  assert.deepEqual(grist.calls[0], [floorTemplate.buildBulkAddAction(withService(built))]);
  assert.deepEqual(grist.calls[0][0][3].Controle_Coffrage, [false, false, true]);
});

test("createFloor : étage + nouvelle zone « ZONE 4A » → ligne d'ancrage complétée en fin d'écriture 1", async () => {
  const grist = fakeGrist();
  const result = await creation.createFloor(base({ docApi: grist, name: "R+1", zoneKeys: [], newZones: ["ZONE 4A"] }));
  assert.deepEqual(result, { ok: true, message: "Zone « ZONE 4A » créée, avec l'étage « R+1 »." });
  const built = floorTemplate.buildFloorFromTemplate({ floorName: "R+1", zoneName: "ZONE 4A", projectName: P, template: floorTemplate.FLOOR_TEMPLATE });
  const anchor = floorTemplate.completeZoneAnchorRow(floorTemplate.buildZoneAnchorRow({ zoneName: "ZONE 4A", projectName: P }), built[0]);
  assert.deepEqual(grist.calls[0], [floorTemplate.buildBulkAddAction(withService([...built, anchor]))]);
  // Parent / Lien : les 26 lignes du modèle seulement, pas la ligne d'ancrage (id 33).
  assert.deepEqual(grist.calls[1], [floorTemplate.buildTemplateLinks(range(7, 26), floorTemplate.FLOOR_TEMPLATE).action]);
  assert.equal(grist.rows.find((entry) => entry.id === 33).Taches, "");
});

test("createFloor : deux zones dont une nouvelle → « … dans 2 zones, dont 1 nouvelle. », liens par zone", async () => {
  const grist = fakeGrist();
  const result = await creation.createFloor(base({ docApi: grist, name: "R+1", zoneKeys: ["zone1a"], newZones: ["ZONE 4A"] }));
  assert.deepEqual(result, { ok: true, message: "Étage « R+1 » ajouté dans 2 zones, dont 1 nouvelle." });
  const t = floorTemplate.FLOOR_TEMPLATE;
  const zone1a = floorTemplate.buildFloorFromTemplate({ floorName: "R+1", zoneName: "ZONE 1A", projectName: P, template: t });
  const zone4a = floorTemplate.buildFloorFromTemplate({ floorName: "R+1", zoneName: "ZONE 4A", projectName: P, template: t });
  const anchor = floorTemplate.completeZoneAnchorRow(floorTemplate.buildZoneAnchorRow({ zoneName: "ZONE 4A", projectName: P }), zone1a[0]);
  assert.deepEqual(grist.calls[0], [floorTemplate.buildBulkAddAction(withService([...zone1a, ...zone4a, anchor]))]);
  assert.deepEqual(grist.calls[1], [
    floorTemplate.buildTemplateLinks(range(7, 26), t).action,
    floorTemplate.buildTemplateLinks(range(33, 26), t).action,
  ]);
});

test("createFloor : deux zones existantes → « … dans 2 zones. » ; deux nouvelles → « dont 2 nouvelles »", async () => {
  const two = await creation.createFloor(base({ docApi: fakeGrist(), name: "R+3", zoneKeys: ["zone2b", "zone1a"] }));
  assert.deepEqual(two, { ok: true, message: "Étage « R+3 » ajouté dans 2 zones." });
  const fresh = await creation.createFloor(base({ docApi: fakeGrist(), name: "R+3", zoneKeys: ["zone1a"], newZones: ["ZONE 4A", "ZONE 6F"] }));
  assert.deepEqual(fresh, { ok: true, message: "Étage « R+3 » ajouté dans 3 zones, dont 2 nouvelles." });
});

test("createFloor : « nouvelle » zone déjà connue (casse, autre service) → simplement cochée, sans ligne d'ancrage", async () => {
  const grist = fakeGrist();
  const result = await creation.createFloor(base({ docApi: grist, name: "R+1", zoneKeys: [], newZones: ["zone 1a"] }));
  assert.deepEqual(result, { ok: true, message: "Étage « R+1 » ajouté dans « ZONE 1A »." });
  assert.equal(grist.calls[0][0][2].length, 26);
  const other = fakeGrist();
  const shared = await creation.createFloor(base({ docApi: other, name: "R+1", zoneKeys: [], newZones: ["Zone 5e"] }));
  assert.deepEqual(shared, { ok: true, message: "Étage « R+1 » ajouté dans « ZONE 5E »." });
  assert.equal(other.calls[0][0][2].length, 26);
  assert.ok(other.calls[0][0][3].Zone.every((zone) => zone === "ZONE 5E"));
});

test("createFloor : zone qui a déjà « R+1 » → refus de validateNewStorey, aucune écriture", async () => {
  const grist = fakeGrist();
  const result = await creation.createFloor(base({ docApi: grist, name: "r+1", zoneKeys: ["zone1a", "zone2b"] }));
  assert.deepEqual(result, { ok: false, message: "Dans « ZONE 2B » : Un étage « R+1 » existe déjà dans cette zone." });
  const none = await creation.createFloor(base({ docApi: grist, name: "R+1", zoneKeys: [] }));
  assert.deepEqual(none, { ok: false, message: "Cochez au moins une zone." });
  const empty = await creation.createFloor(base({ docApi: grist, name: "  ", zoneKeys: ["zone1a"] }));
  assert.deepEqual(empty, { ok: false, message: "Le nom de l'étage ne peut pas être vide." });
  assert.equal(grist.calls.length, 0);
});

test("createFloor : écriture 2 rejetée → BulkRemoveRecord des ids créés (ancrage compris), rien de bancal", async (t) => {
  silence(t);
  const grist = fakeGrist(PLANNING, { reject: (_actions, call) => (call === 2 ? new Error("Refus Grist") : null) });
  const result = await creation.createFloor(base({ docApi: grist, name: "R+1", zoneKeys: ["zone1a"], newZones: ["ZONE 4A"] }));
  assert.deepEqual(result, { ok: false, message: MSG.templateFailed });
  assert.equal(grist.calls.length, 3);
  assert.deepEqual(grist.calls[2], [["BulkRemoveRecord", "Planning_Projet", range(7, 53)]]);
  assert.deepEqual(grist.rows, PLANNING);
});

test("createFloor : écriture 2 refusée pour Parent / Lien → lignes retirées, message de colonnes du Planning Projet", async (t) => {
  silence(t);
  const grist = fakeGrist(PLANNING, { reject: (_actions, call) => (call === 2 ? new Error("Invalid column \"Lien\"") : null) });
  const result = await creation.createFloor(base({ docApi: grist, name: "R+1", zoneKeys: ["zone1a"] }));
  assert.deepEqual(result, { ok: false, message: MSG.noTemplateColumns });
  assert.deepEqual(grist.rows, PLANNING);
});

test("createFloor : nettoyage impossible → message du Planning Projet « supprimez l'étage … à la main »", async (t) => {
  silence(t);
  const grist = fakeGrist(PLANNING, { reject: (_actions, call) => (call >= 2 ? new Error("Refus Grist") : null) });
  const result = await creation.createFloor(base({ docApi: grist, name: "R+1", zoneKeys: ["zone1a"] }));
  assert.deepEqual(result, {
    ok: false,
    message: "L'étage n'a pas pu être créé complètement et ses lignes n'ont pas pu être retirées : supprimez l'étage « R+1 » à la main.",
  });
  assert.equal(grist.calls.length, 3);
});

test("createFloor : écriture 1 refusée → message d'erreur, rien d'autre n'est tenté", async (t) => {
  silence(t);
  const readOnly = fakeGrist(PLANNING, { reject: () => new Error("No write access (read-only)") });
  assert.deepEqual(
    await creation.createFloor(base({ docApi: readOnly, name: "R+1", zoneKeys: ["zone1a"] })),
    { ok: false, message: "Ce service est en lecture seule pour vous : rien n'a été enregistré." }
  );
  assert.equal(readOnly.calls.length, 1);
  const other = fakeGrist(PLANNING, { reject: () => new Error("boom") });
  assert.deepEqual(
    await creation.createFloor(base({ docApi: other, name: "R+1", zoneKeys: ["zone1a"] })),
    { ok: false, message: "L'enregistrement dans Grist a échoué. Réessayez." }
  );
  assert.equal(other.calls.length, 1);
});

// --- Zone ---

test("createZone « ZONE 4A » → un AddRecord d'ancrage Planning_Projet avec Service", async () => {
  const grist = fakeGrist();
  const result = await creation.createZone(base({ docApi: grist, name: "  ZONE 4A " }));
  assert.deepEqual(result, { ok: true, message: "Zone « ZONE 4A » créée." });
  const anchor = floorTemplate.buildZoneAnchorRow({ zoneName: "ZONE 4A", projectName: P });
  assert.deepEqual(grist.calls, [[["AddRecord", "Planning_Projet", null, { ...anchor, Service: SERVICE }]]]);
  // La zone existe ensuite pour le planning Synthèse (ligne vide, jamais une tâche).
  const synthese = grist.rows.filter((entry) => entry.NomProjet === P && entry.Service === SERVICE);
  const sections = model.buildSections({ rows: synthese });
  assert.ok(sections.some((section) => section.zoneKey === "zone4a" && section.tasks.length === 0));
});

test("createZone : zone connue (casse, autre service, autre table) → « existe déjà », rien écrit ; nom vide → rien", async () => {
  const grist = fakeGrist();
  assert.deepEqual(await creation.createZone(base({ docApi: grist, name: "zone 1a" })), { ok: false, message: "La zone « ZONE 1A » existe déjà." });
  assert.deepEqual(await creation.createZone(base({ docApi: grist, name: "Zone 5E" })), { ok: false, message: "La zone « ZONE 5E » existe déjà." });
  assert.deepEqual(await creation.createZone(base({ docApi: grist, name: "zone-3c" })), { ok: false, message: "La zone « ZONE 3C » existe déjà." });
  assert.deepEqual(await creation.createZone(base({ docApi: grist, name: "   " })), { ok: false, message: "" });
  assert.deepEqual(await creation.createZone(base({ docApi: grist, name: "Sans zone" })), { ok: false, message: "« Sans zone » est réservé : choisissez un autre nom." });
  assert.equal(grist.calls.length, 0);
});

// Ligne d'ancrage : seulement les colonnes que la table possède (comme anchorFields de la fenêtre et
// « Ajouter une zone » du Planning Projet, qui n'écrivent ni Etage ni Nature).
test("createZone : table sans Etage ni Nature → AddRecord sans ces colonnes, zone créée", async () => {
  const rows = PLANNING.map(({ Etage, Nature, ...rest }) => rest);
  const grist = fakeGrist(rows);
  const result = await creation.createZone(base({ planningRows: rows, docApi: grist, name: "ZONE 4A" }));
  assert.deepEqual(result, { ok: true, message: "Zone « ZONE 4A » créée." });
  const { Etage, Nature, ...kept } = floorTemplate.buildZoneAnchorRow({ zoneName: "ZONE 4A", projectName: P });
  assert.deepEqual(grist.calls, [[["AddRecord", "Planning_Projet", null, { ...kept, Service: SERVICE }]]]);
  const synthese = grist.rows.filter((entry) => entry.NomProjet === P && entry.Service === SERVICE);
  assert.ok(model.buildSections({ rows: synthese }).some((section) => section.zoneKey === "zone4a"), "la zone existe");
});

test("createZone : lignes en colonnes (fetchTable), même vide → seulement les colonnes de la table", async () => {
  const columns = (names, rows) => Object.fromEntries(names.map((name) => [name, rows.map((entry) => entry[name])]));
  const names = Object.keys(PLANNING[0]).filter((name) => name !== "Etage" && name !== "Nature" && name !== "Duree_1");
  const anchor = floorTemplate.buildZoneAnchorRow({ zoneName: "ZONE 4A", projectName: P });
  const { Etage, Nature, Duree_1, ...kept } = anchor;

  const filled = fakeGrist();
  await creation.createZone(base({ planningRows: columns(names, PLANNING), docApi: filled, name: "ZONE 4A" }));
  assert.deepEqual(filled.calls[0][0][3], { ...kept, Service: SERVICE });

  // Table vide mais colonnes connues : même règle ; sans colonne Service, pas de Service.
  const empty = fakeGrist([]);
  await creation.createZone(base({ planningRows: columns(names.filter((name) => name !== "Service"), []), docApi: empty, name: "ZONE 4A" }));
  assert.deepEqual(empty.calls[0][0][3], kept);

  // Table complète en colonnes : ligne d'ancrage inchangée.
  const full = fakeGrist();
  await creation.createZone(base({ planningRows: columns(Object.keys(PLANNING[0]), PLANNING), docApi: full, name: "ZONE 4A" }));
  assert.deepEqual(full.calls[0][0][3], { ...anchor, Service: SERVICE });
});

test("createZone : écriture refusée → message d'erreur", async (t) => {
  silence(t);
  const grist = fakeGrist(PLANNING, { reject: () => new Error("boom") });
  assert.deepEqual(
    await creation.createZone(base({ docApi: grist, name: "ZONE 4A" })),
    { ok: false, message: "L'enregistrement dans Grist a échoué. Réessayez." }
  );
});

test("lignes en colonnes (fetchTable) acceptées pour Planning_Projet et Projets2", async () => {
  const columns = (rows) => Object.fromEntries(Object.keys(rows[0]).map((key) => [key, rows.map((entry) => entry[key])]));
  const form = creation.describeFloorForm(base({ planningRows: columns(PLANNING) }));
  assert.deepEqual(form.zones.map((zone) => zone.zoneKey), ["zone1a", "zone2b", "zone3c", "zone5e"]);
  const text = parameter.serializeFloorTemplate([{ code: "T1", name: "PLAN {E}" }]);
  const grist = fakeGrist();
  await creation.createFloor(base({
    docApi: grist, planningRows: columns(PLANNING), projets2Rows: columns([{ ...PROJETS2[0], Synthese_Parametre: text }, PROJETS2[1]]),
    name: "R+1", zoneKeys: ["zone1a"],
  }));
  assert.deepEqual(grist.calls[0][0][3].Taches, ["R+1", "PLAN R+1"]);
});
