// Import d'un planning pour un projet : ce que deviennent les liens de Planning Projet, les
// écritures envoyées à Grist, et ce que la fenêtre d'import annonce avant de valider.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "assets", "js", "services", "importPlan.js")
).href;

const load = () => import(moduleUrl);

// Les nombres sont écrits à la française : l'espace des milliers n'est pas une espace simple.
const plain = (text) => String(text).replace(/\s/g, " ");

/* ---------- Liens de Planning Projet ---------- */

const COLUMNS = { lineColumn: "Ligne_planning", xmlColumn: "Nom_XML" };

function planningRow(overrides = {}) {
  return { id: 1, Ligne_planning: "42", Nom_XML: "PLG-330", ...overrides };
}

function transfer(rows, { uniqueNumbers = ["42"], replacedNames = ["PLG-330"], newName = "PLG-331" } = {}) {
  return load().then(({ planLinkTransfer }) => planLinkTransfer(rows, {
    ...COLUMNS,
    uniqueNumbers,
    replacedNames,
    newName,
  }));
}

const ids = (rows) => rows.map((row) => row.id);

test("un lien dont la tâche existe encore dans le nouveau planning est conservé et suit son nom", async () => {
  const plan = await transfer([planningRow()]);

  assert.deepEqual(ids(plan.kept), [1]);
  assert.deepEqual(ids(plan.renamed), [1]);
  assert.deepEqual(plan.lost, []);
});

test("un numéro unique écrit en nombre dans Planning Projet désigne la même tâche", async () => {
  const plan = await transfer([planningRow({ Ligne_planning: 42 })], { uniqueNumbers: ["42"] });

  assert.deepEqual(ids(plan.kept), [1]);
});

test("un lien dont la tâche n'existe plus dans le nouveau planning est perdu", async () => {
  const plan = await transfer([planningRow({ Ligne_planning: "7" })]);

  assert.deepEqual(plan.kept, []);
  assert.deepEqual(ids(plan.lost), [1]);
});

test("un lien qui porte déjà le nom du nouveau planning est conservé sans être renommé", async () => {
  const plan = await transfer([planningRow({ Nom_XML: "PLG-331" })]);

  assert.deepEqual(ids(plan.kept), [1]);
  assert.deepEqual(plan.renamed, []);
});

test("un document relié à un autre planning, ou sans lien, n'est pas concerné", async () => {
  const plan = await transfer([
    planningRow({ id: 1, Nom_XML: "Planning d'un autre projet" }),
    planningRow({ id: 2, Ligne_planning: "" }),
    planningRow({ id: 3, Ligne_planning: null }),
  ]);

  assert.deepEqual(plan.kept, []);
  assert.deepEqual(plan.lost, []);
});

/* ---------- Écritures ---------- */

const TABLES = {
  msTable: "MsProject",
  namesTable: "MsProjectNom",
  planningTable: "Planning_Projet",
  nameColumn: "Nom",
  projectColumn: "Projet",
  lineColumn: "Ligne_planning",
  xmlColumn: "Nom_XML",
};

const RECORDS = [
  { Numero_Unique: "1", Nom_Tache: "Fondations", Nom: "PLG-331" },
  { Numero_Unique: "2", Nom_Tache: "Radier", Nom: "PLG-331" },
];

function actionsFor(overrides = {}) {
  return load().then(({ buildImportActions }) => buildImportActions({
    ...TABLES,
    records: RECORDS,
    newName: "PLG-331",
    projectRef: 3,
    ...overrides,
  }));
}

test("premier planning d'un projet : les tâches partent en une action et le catalogue reçoit le planning", async () => {
  const actions = await actionsFor();

  assert.deepEqual(actions, [
    ["BulkAddRecord", "MsProject", [null, null], {
      Numero_Unique: ["1", "2"],
      Nom_Tache: ["Fondations", "Radier"],
      Nom: ["PLG-331", "PLG-331"],
    }],
    ["AddRecord", "MsProjectNom", null, { Nom: "PLG-331", Projet: 3 }],
  ]);
});

test("remplacement : les anciennes tâches sont retirées et la ligne du catalogue est réécrite, pas doublée", async () => {
  const actions = await actionsFor({ removedTaskIds: [10, 11], replacedCatalogRowIds: [1] });

  assert.deepEqual(actions.map((action) => action.slice(0, 3)), [
    ["BulkRemoveRecord", "MsProject", [10, 11]],
    ["BulkAddRecord", "MsProject", [null, null]],
    ["UpdateRecord", "MsProjectNom", 1],
  ]);
  assert.deepEqual(actions[2][3], { Nom: "PLG-331", Projet: 3 });
});

test("un projet qui avait deux lignes au catalogue n'en garde qu'une", async () => {
  const actions = await actionsFor({ replacedCatalogRowIds: [1, 4, 6] });

  assert.deepEqual(actions.filter((action) => action[1] === "MsProjectNom"), [
    ["UpdateRecord", "MsProjectNom", 1, { Nom: "PLG-331", Projet: 3 }],
    ["BulkRemoveRecord", "MsProjectNom", [4, 6]],
  ]);
});

test("les liens conservés prennent le nouveau nom, les liens perdus sont retirés", async () => {
  const actions = await actionsFor({ renamedLinkRowIds: [1, 2], lostLinkRowIds: [5] });

  assert.deepEqual(actions.filter((action) => action[1] === "Planning_Projet"), [
    ["BulkUpdateRecord", "Planning_Projet", [1, 2], { Nom_XML: ["PLG-331", "PLG-331"] }],
    ["BulkUpdateRecord", "Planning_Projet", [5], { Ligne_planning: [null], Nom_XML: [null] }],
  ]);
});

test("les tâches d'un planning sont écrites avant ses liens", async () => {
  const actions = await actionsFor({ renamedLinkRowIds: [1] });

  const tables = actions.map((action) => action[1]);
  assert.ok(tables.indexOf("MsProject") < tables.indexOf("Planning_Projet"));
});

/* ---------- Fenêtre d'import ---------- */

const link = (number, name) => ({ rowId: Number(number), number, name, zone: "Zone A", typeDoc: "ARMATURES", service: "Structure" });

function preview(overrides = {}) {
  return load().then(({ describeImportPreview }) => describeImportPreview({
    fileName: "PLG-331",
    taskCount: 954,
    replaced: [{ name: "PLG-330" }],
    replacedTaskCount: 928,
    links: { kept: [link("3201", "FONDATIONS"), link("3202", "LONGRINES")], lost: [link("3204", "RSO")] },
    ...overrides,
  }));
}

test("remplacement : la fenêtre met l'ancien planning face au nouveau", async () => {
  const view = await preview();

  assert.equal(view.mode, "replace");
  assert.deepEqual(view.current, { name: "PLG-330", meta: "928 tâches" });
  assert.deepEqual(view.next, { name: "PLG-331", meta: "954 tâches" });
  assert.equal(view.confirmLabel, "Remplacer");
  assert.equal(view.canConfirm, true);
});

test("la fenêtre annonce combien de liens sont conservés et combien sont perdus", async () => {
  const view = await preview();

  assert.equal(view.linksLine, "3 documents reliés : 2 conservés, 1 dont la tâche n'existe plus");
  assert.deepEqual(view.lost, [{ label: "3204 — RSO", meta: "Zone A · ARMATURES · Structure" }]);
  assert.equal(view.lostSummary, "Voir le document");
  assert.match(view.note, /garde ses dates/);
});

test("tous les liens conservés : rien n'est annoncé comme perdu", async () => {
  const view = await preview({ links: { kept: [link("3201", "FONDATIONS")], lost: [] } });

  assert.equal(view.linksLine, "1 document relié : 1 conservé");
  assert.deepEqual(view.lost, []);
  assert.equal(view.note, "");
});

test("aucun lien conservé : la fenêtre le dit sans compter zéro", async () => {
  const one = await preview({ links: { kept: [], lost: [link("3204", "RSO")] } });
  const several = await preview({
    links: { kept: [], lost: [link("3204", "RSO"), link("3205", "R+1")] },
  });

  assert.equal(one.linksLine, "1 document relié : sa tâche n'existe plus dans le nouveau planning");
  assert.equal(
    several.linksLine,
    "2 documents reliés : leurs tâches n'existent plus dans le nouveau planning"
  );
});

test("un planning auquel rien n'est relié le dit", async () => {
  const view = await preview({ links: { kept: [], lost: [] } });

  assert.equal(view.linksLine, "Aucun document de Planning Projet n'est relié à ce planning.");
});

test("premier planning d'un projet : rien à remplacer, le bouton importe", async () => {
  const view = await preview({ replaced: [], replacedTaskCount: 0, links: { kept: [], lost: [] } });

  assert.equal(view.mode, "add");
  assert.equal(view.current, null);
  assert.equal(view.confirmLabel, "Importer");
  assert.equal(view.linksLine, "");
  assert.equal(view.canConfirm, true);
});

test("les grands nombres sont écrits à la française", async () => {
  const view = await preview({ taskCount: 1613, replacedTaskCount: 1 });

  assert.equal(plain(view.next.meta), "1 613 tâches");
  assert.equal(view.current.meta, "1 tâche");
});

test("un fichier du nom du planning d'un autre projet bloque l'import et dit pourquoi", async () => {
  const view = await preview({ conflict: { name: "PLG-331", project: { name: "VENTADOUR" } } });

  assert.equal(view.mode, "conflict");
  assert.equal(view.canConfirm, false);
  assert.match(view.blockedReason, /VENTADOUR/);
});

test("le conflit avec un projet hors de mes droits ne nomme pas ce projet", async () => {
  const view = await preview({ conflict: { name: "PLG-331", project: null } });

  assert.equal(view.canConfirm, false);
  assert.match(view.blockedReason, /autre projet/);
});

/* ---------- Message de fin ---------- */

test("le message de fin résume ce que l'import a changé", async () => {
  const { describeImportResult } = await load();

  const message = describeImportResult({
    projectName: "ERA QUAI D'ORSAY",
    importedCount: 954,
    deletedCount: 928,
    linksKeptCount: 105,
    linksLostCount: 4,
    planningSyncUpdatedCount: 12,
    planningSyncReferenceUpdatedCount: 3,
  });

  assert.equal(
    plain(message),
    "Planning importé pour ERA QUAI D'ORSAY : 954 tâches (928 remplacées), 105 liens conservés, " +
      "4 liens retirés, 12 documents recalés dans Planning Projet, 3 données d'entrée recalées."
  );
});

test("le message de fin d'un premier import ne parle ni de remplacement ni de liens", async () => {
  const { describeImportResult } = await load();

  const message = describeImportResult({ projectName: "VENTADOUR", importedCount: 1 });

  assert.equal(message, "Planning importé pour VENTADOUR : 1 tâche.");
});

test("des dates de Planning Projet non recalées sont signalées, l'import restant fait", async () => {
  const { describeImportResult } = await load();

  const message = describeImportResult({
    projectName: "VENTADOUR",
    importedCount: 10,
    planningSyncError: "écriture refusée",
  });

  assert.match(message, /^Planning importé pour VENTADOUR : 10 tâches\./);
  assert.match(message, /dates de Planning Projet n'ont pas pu être recalées : écriture refusée/);
});

test("des données d'entrée refusées sont signalées", async () => {
  const { describeImportResult } = await load();

  const message = describeImportResult({
    projectName: "VENTADOUR",
    importedCount: 10,
    planningSyncUpdatedCount: 2,
    planningSyncReferenceFailed: true,
  });

  assert.match(message, /données d'entrée non recalées \(écriture refusée\)/);
});
