const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const servicePath = path.join(
  __dirname,
  "..",
  "assets",
  "js",
  "services",
  "gristService.js"
);

const TEST_CONFIG = {
  grist: {
    msProjectTable: {
      enabled: true,
      sourceTable: "MsProject",
      columns: {
        id: "id",
        uniqueNumber: "Numero_Unique",
        indicator: "Indicateur",
        taskName: "Nom_Tache",
        sourceName: "Nom",
        duration: "Duree",
        start: "Debut",
        end: "Fin",
        team: "Equipe",
        subTeam: "Sous_Equipe",
        level: "Niveau",
        barStyle: "Style_Barre",
        rowStyle: "Style_Ligne",
        bold: "Bold",
        title: "Titre",
        effort: "Eff",
        projectLink: "NomProjet",
      },
      sourceNameCandidates: ["Nom"],
    },
    msProjectNamesTable: {
      sourceTable: "MsProjectNom",
      columns: { name: "Nom" },
    },
    planningSyncTable: { enabled: false },
  },
};

// Même configuration, synchronisation de Planning_Projet activée (celle du widget).
const SYNC_CONFIG = {
  grist: {
    ...TEST_CONFIG.grist,
    planningSyncTable: {
      enabled: true,
      sourceTable: "Planning_Projet",
      columns: {
        id: "id",
        projectLink: "NomProjet",
        linePlanning: "Ligne_planning",
        nomXml: "Nom_XML",
        demarragesTravaux: "Demarrages_travaux",
      },
      linePlanningCandidates: ["Ligne_planning", "LignePlanning"],
      nomXmlCandidates: ["Nom_XML", "NomXml"],
      demarrageCandidates: ["Demarrages_travaux", "Demarrage_travaux", "DemarrageTravaux"],
    },
  },
};

// Modules purs partagés avec Planning Projet : le service chargé par URL « data: » ne peut
// pas résoudre un chemin relatif, on lui donne leur adresse absolue.
const sharedUtilsUrl = `${pathToFileURL(
  path.join(__dirname, "..", "..", "gestion-depenses2", "assets", "js", "utils")
).href}/`;

// Modules purs du widget, voisins du service : même raison, même remède.
const serviceDirUrl = `${pathToFileURL(path.dirname(servicePath)).href}/`;

let moduleSequence = 0;

async function loadService({ grist, fetch = null, DOMParser = null, config = TEST_CONFIG }) {
  const source = fs.readFileSync(servicePath, "utf8").replace(
    'import { APP_CONFIG } from "../config.js";',
    "const APP_CONFIG = globalThis.__MS_PROJECT_TEST_CONFIG;"
  ).replaceAll(
    '"../../../../gestion-depenses2/assets/js/utils/',
    `"${sharedUtilsUrl}`
  ).replaceAll(
    'from "./',
    `from "${serviceDirUrl}`
  );
  global.__MS_PROJECT_TEST_CONFIG = config;
  global.window = { grist, fetch };
  if (DOMParser) global.DOMParser = DOMParser;
  moduleSequence += 1;
  const url = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}#${moduleSequence}`;
  return import(url);
}

// `restHiddenTables` : tables dont le jeton REST (lecture seule) ne montre aucune ligne,
// alors que le canal Grist du widget les lit — un propriétaire absent de la table Team.
function createGristHarness(
  initialTables,
  { failMsProjectMutation = false, restHiddenTables = [], failTables = [] } = {}
) {
  const tables = structuredClone(initialTables);
  const fetchCalls = [];
  const actionBatches = [];
  const restCalls = [];
  let nextId = 1000;

  const grist = {
    ready() {},
    docApi: {
      async getAccessToken() {
        return {
          baseUrl: "https://grist.invalid/api/docs/test-doc",
          token: "test-token",
          ttlMsecs: 60000,
        };
      },
      async fetchTable(tableName, options = {}) {
        fetchCalls.push({ tableName, options });
        if (!Object.prototype.hasOwnProperty.call(tables, tableName)) {
          throw new Error(`Table inconnue: ${tableName}`);
        }
        return tables[tableName];
      },
      async applyUserActions(actions) {
        actionBatches.push(structuredClone(actions));
        if (
          failMsProjectMutation &&
          actions.some((action) => action?.[1] === "MsProject")
        ) {
          throw new Error("écriture MsProject refusée");
        }
        const refusedTable = failTables.find((tableName) => actions.some((action) => action?.[1] === tableName));
        if (refusedTable) {
          throw new Error(`écriture ${refusedTable} refusée`);
        }

        const addRow = (table, fields) => {
          const id = nextId++;
          const columns = new Set([...Object.keys(table), ...Object.keys(fields), "id"]);
          const currentLength = Array.isArray(table.id) ? table.id.length : 0;
          for (const column of columns) {
            if (!Array.isArray(table[column])) {
              table[column] = Array(currentLength).fill(null);
            }
            table[column].push(column === "id" ? id : (fields[column] ?? null));
          }
        };
        const removeRow = (table, rowId) => {
          const index = table.id.indexOf(rowId);
          if (index >= 0) {
            Object.values(table).forEach((values) => {
              if (Array.isArray(values)) values.splice(index, 1);
            });
          }
        };
        const updateRow = (table, rowId, fields) => {
          const index = table.id.indexOf(rowId);
          if (index >= 0) {
            Object.entries(fields).forEach(([column, value]) => {
              if (!Array.isArray(table[column])) {
                table[column] = Array(table.id.length).fill(null);
              }
              table[column][index] = value;
            });
          }
        };
        // Champs de la ligne `position` d'une action groupée : { colonne: [valeurs] }.
        const fieldsAt = (columns, position) => Object.fromEntries(
          Object.entries(columns).map(([column, values]) => [column, values[position]])
        );

        for (const [kind, tableName, rowId, fields = {}] of actions) {
          const table = tables[tableName];
          if (!table) throw new Error(`Table inconnue: ${tableName}`);
          if (kind === "AddRecord") addRow(table, fields);
          else if (kind === "RemoveRecord") removeRow(table, rowId);
          else if (kind === "UpdateRecord") updateRow(table, rowId, fields);
          else if (kind === "BulkAddRecord") rowId.forEach((_id, position) => addRow(table, fieldsAt(fields, position)));
          else if (kind === "BulkRemoveRecord") rowId.forEach((id) => removeRow(table, id));
          else if (kind === "BulkUpdateRecord") rowId.forEach((id, position) => updateRow(table, id, fieldsAt(fields, position)));
          else throw new Error(`Action inconnue: ${kind}`);
        }
      },
    },
  };

  const fetch = async (url) => {
    const parsed = new URL(url);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const tableName = decodeURIComponent(segments.at(-2));
    const filter = JSON.parse(parsed.searchParams.get("filter") || "null");
    const limit = Number(parsed.searchParams.get("limit")) || 0;
    restCalls.push({ tableName, filter, limit, url });
    if (!Object.prototype.hasOwnProperty.call(tables, tableName)) {
      return { ok: false, status: 404, async json() { return {}; } };
    }
    if (restHiddenTables.includes(tableName)) {
      return { ok: true, status: 200, async json() { return { records: [] }; } };
    }
    const rows = [];
    const table = tables[tableName];
    const ids = Array.isArray(table.id) ? table.id : [];
    for (let index = 0; index < ids.length; index += 1) {
      if (limit && rows.length >= limit) break;
      const fields = {};
      Object.entries(table).forEach(([column, values]) => {
        if (column !== "id" && Array.isArray(values)) fields[column] = values[index];
      });
      const matches = !filter || Object.entries(filter).every(([column, values]) => (
        (Array.isArray(values) ? values : [values]).some((value) => Object.is(fields[column], value))
      ));
      if (matches) rows.push({ id: ids[index], fields });
    }
    return { ok: true, status: 200, async json() { return { records: rows }; } };
  };

  return { grist, fetch, tables, fetchCalls, restCalls, actionBatches };
}

// Balise XML factice : un texte, ou une liste de balises enfants.
const xmlNode = (localName, content) => (Array.isArray(content)
  ? { localName, textContent: "", children: content }
  : { localName, textContent: content });

// Sans argument : une seule tâche. Sinon une tâche par objet { balise: texte }, complété par
// les valeurs de cette tâche par défaut ; `nodes` y ajoute des balises à enfants.
// `projectNodes` : balises du projet lui-même (définitions de ses champs personnalisés).
function createXmlParser(taskFields = [{}], projectNodes = []) {
  const tasks = taskFields.map(({ nodes = [], ...fields }) => ({
    children: [
      ...Object.entries({
        UID: "1",
        Name: "Tâche importée",
        Start: "2026-08-10T08:00:00",
        Finish: "2026-08-11T17:00:00",
        Duration: "PT7H24M",
        Summary: "0",
        ...fields,
      }).map(([localName, textContent]) => xmlNode(localName, textContent)),
      ...nodes,
    ],
  }));
  const document = {
    documentElement: { children: projectNodes },
    querySelector() { return null; },
    getElementsByTagNameNS(_namespace, localName) {
      return localName === "Task" ? tasks : [];
    },
  };
  return class DOMParser {
    parseFromString() { return document; }
  };
}

function emptyMsProjectTable() {
  return {
    id: [],
    Numero_Unique: [],
    Indicateur: [],
    Nom_Tache: [],
    Nom: [],
    Duree: [],
    Debut: [],
    Fin: [],
    Equipe: [],
    Sous_Equipe: [],
    Niveau: [],
    Style_Barre: [],
    Style_Ligne: [],
    Style: [],
    Bold: [],
    Titre: [],
    Eff: [],
    NomProjet: [],
  };
}

// Import tel que le widget le fait : lecture du fichier, puis écriture pour un projet. Sauf
// indication contraire, le planning remplacé est celui du catalogue qui porte déjà ce nom.
async function importFile(service, file, { projectRef = 7, replaced } = {}) {
  const parsed = await service.readMsProjectXmlFile(file);
  const replacedPlannings = replaced || (await service.fetchPlanningCatalog({ forceRefresh: true }))
    .rows.filter((row) => row.name === parsed.sourceFileName);
  return service.importMsProjectPlanning({ parsed, projectRef, replaced: replacedPlannings });
}

test("le catalogue des plannings est lu dans MsProjectNom seul, avec le projet de chacun", async () => {
  const harness = createGristHarness({
    MsProjectNom: {
      id: [1, 2, 3, 4, 5],
      Nom: [" Planning B ", "", null, "Planning A", "   "],
      Projet: [4, 3, 0, 3, 0],
    },
    MsProject: {
      id: [10],
      Nom: ["Ne doit pas être lu"],
    },
  });
  const service = await loadService({ grist: harness.grist, fetch: harness.fetch });

  const catalog = await service.fetchPlanningCatalog();

  assert.deepEqual(catalog.rows, [
    { rowId: 1, name: "Planning B", projectRef: 4 },
    { rowId: 4, name: "Planning A", projectRef: 3 },
  ]);
  assert.equal(catalog.projectColumnMissing, false);
  assert.deepEqual(harness.fetchCalls.map((call) => call.tableName), ["MsProjectNom"]);
  assert.deepEqual(harness.restCalls, []);
});

test("le catalogue n'est relu que sur demande", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [1], Nom: ["Planning A"], Projet: [3] },
  });
  const service = await loadService({ grist: harness.grist, fetch: harness.fetch });

  await service.fetchPlanningCatalog();
  await service.fetchPlanningCatalog();
  assert.equal(harness.fetchCalls.length, 1, "la seconde lecture vient du cache");

  await service.fetchPlanningCatalog({ forceRefresh: true });
  assert.equal(harness.fetchCalls.length, 2);
});

test("une table MsProjectNom sans colonne Projet est signalée", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [1], Nom: ["Planning A"] },
  });
  const service = await loadService({ grist: harness.grist, fetch: harness.fetch });

  const catalog = await service.fetchPlanningCatalog();

  assert.equal(catalog.projectColumnMissing, true);
  assert.deepEqual(catalog.rows, [{ rowId: 1, name: "Planning A", projectRef: null }]);
});

test("aucun nom sélectionné ne déclenche aucune lecture de MsProject", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [1], Nom: ["Projet A"] },
    MsProject: { id: [10], Nom: ["Projet A"] },
  });
  const service = await loadService({ grist: harness.grist, fetch: harness.fetch });

  const rows = await service.fetchMsProjectRows("");

  assert.deepEqual(rows, []);
  assert.deepEqual(harness.fetchCalls, []);
  assert.deepEqual(harness.restCalls, []);
});

test("le projet sélectionné est demandé par filtre REST puis vérifié strictement localement", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [1], Nom: ["Projet A"] },
    MsProject: {
      id: [10, 11, 12],
      Nom: ["Projet A", "Projet B", " Projet A "],
      Nom_Tache: ["A", "B", "A avec espaces"],
    },
  });
  const service = await loadService({ grist: harness.grist, fetch: harness.fetch });

  const rows = await service.fetchMsProjectRows("Projet A");

  assert.deepEqual(rows.map((row) => row.id), [10]);
  assert.deepEqual(harness.fetchCalls, []);
  assert.deepEqual(harness.restCalls.map(({ tableName, filter }) => ({ tableName, filter })), [
    { tableName: "MsProject", filter: { Nom: ["Projet A"] } },
  ]);
});

test("lire le fichier ne lit ni n'écrit rien dans Grist", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [], Nom: [], Projet: [] },
    MsProject: emptyMsProjectTable(),
  });
  const service = await loadService({
    grist: harness.grist,
    fetch: harness.fetch,
    DOMParser: createXmlParser([{ UID: "1" }, { UID: "2", Name: "Seconde tâche" }]),
  });

  const parsed = await service.readMsProjectXmlFile({
    name: "Projet A.xml",
    async text() { return "<Project />"; },
  });

  assert.equal(parsed.sourceFileName, "Projet A");
  assert.deepEqual(parsed.records.map((record) => record.Numero_Unique), ["1", "2"]);
  assert.deepEqual(parsed.records.map((record) => record.Nom), ["Projet A", "Projet A"]);
  assert.deepEqual(harness.fetchCalls, []);
  assert.deepEqual(harness.restCalls, []);
  assert.deepEqual(harness.actionBatches, []);
});

test("un fichier sans tâche est refusé à la lecture", async () => {
  const harness = createGristHarness({ MsProject: emptyMsProjectTable() });
  const service = await loadService({
    grist: harness.grist,
    fetch: harness.fetch,
    DOMParser: createXmlParser([]),
  });

  await assert.rejects(
    service.readMsProjectXmlFile({ name: "Vide.xml", async text() { return "<Project />"; } }),
    /Aucune tache/
  );
});

test("un premier import écrit les tâches et le planning du projet en une seule fois", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [], Nom: [], Projet: [] },
    MsProject: emptyMsProjectTable(),
  });
  const service = await loadService({
    grist: harness.grist,
    fetch: harness.fetch,
    DOMParser: createXmlParser(),
  });
  const file = {
    name: "Projet A.xml",
    async text() { return "<Project />"; },
  };

  const result = await importFile(service, file, { projectRef: 7 });

  assert.equal(harness.actionBatches.length, 1, "une seule écriture");
  assert.deepEqual(harness.actionBatches[0].map((action) => [action[0], action[1]]), [
    ["BulkAddRecord", "MsProject"],
    ["AddRecord", "MsProjectNom"],
  ]);
  assert.deepEqual(harness.tables.MsProjectNom.Nom, ["Projet A"]);
  assert.deepEqual(harness.tables.MsProjectNom.Projet, [7]);
  assert.equal(result.importedCount, 1);
  assert.equal(result.deletedCount, 0);
});

test("réimporter le même fichier remplace ses tâches sans doubler le catalogue", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [], Nom: [], Projet: [] },
    MsProject: emptyMsProjectTable(),
  });
  const service = await loadService({
    grist: harness.grist,
    fetch: harness.fetch,
    DOMParser: createXmlParser(),
  });
  const file = {
    name: "Projet A.xml",
    async text() { return "<Project />"; },
  };

  await importFile(service, file);
  const secondResult = await importFile(service, file);

  assert.equal(secondResult.deletedCount, 1);
  assert.deepEqual(harness.tables.MsProjectNom.Nom, ["Projet A"]);
  assert.equal(harness.tables.MsProject.Nom.filter((name) => name === "Projet A").length, 1);
  assert.equal(harness.fetchCalls.some((call) => call.tableName === "MsProject"), false);
});

test("un nouvel import ne lit pas toute la table quand le filtre REST ne renvoie aucune ligne", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [], Nom: [], Projet: [] },
    MsProject: emptyMsProjectTable(),
  });
  const service = await loadService({
    grist: harness.grist,
    fetch: harness.fetch,
    DOMParser: createXmlParser(),
  });
  const file = {
    name: "Nouveau projet.xml",
    async text() { return "<Project />"; },
  };

  const result = await importFile(service, file);
  const msProjectFetches = harness.restCalls.filter(
    (call) => call.tableName === "MsProject"
  );

  assert.equal(result.importedCount, 1);
  assert.equal(msProjectFetches.length, 1);
  assert.deepEqual(msProjectFetches[0].filter, { Nom: ["Nouveau projet"] });
  assert.deepEqual(harness.tables.MsProject.Nom, ["Nouveau projet"]);
  assert.deepEqual(harness.tables.MsProjectNom.Nom, ["Nouveau projet"]);
});

test("un import sans projet est refusé avant toute écriture", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [], Nom: [], Projet: [] },
    MsProject: emptyMsProjectTable(),
  });
  const service = await loadService({
    grist: harness.grist,
    fetch: harness.fetch,
    DOMParser: createXmlParser(),
  });
  const file = { name: "Projet A.xml", async text() { return "<Project />"; } };

  await assert.rejects(importFile(service, file, { projectRef: 0 }), /projet/i);
  assert.deepEqual(harness.actionBatches, []);
});

// Le niveau est ce qui permet au widget de replier une section sur ses sous-tâches.
async function importTasks(taskFields, projectNodes = []) {
  const harness = createGristHarness({
    MsProjectNom: { id: [], Nom: [], Projet: [] },
    MsProject: emptyMsProjectTable(),
  });
  const service = await loadService({
    grist: harness.grist,
    fetch: harness.fetch,
    DOMParser: createXmlParser(taskFields, projectNodes),
  });
  await importFile(service, {
    name: "Projet A.xml",
    async text() { return "<Project />"; },
  });
  return harness.tables.MsProject;
}

test("import : le niveau hiérarchique de chaque tâche est écrit dans Niveau", async () => {
  const table = await importTasks([
    { UID: "1", Name: "Section", OutlineLevel: "1", Summary: "1" },
    { UID: "2", Name: "Sous-section", OutlineLevel: "2", Summary: "1" },
    { UID: "3", Name: "Tâche", OutlineLevel: "3" },
  ]);

  assert.deepEqual(table.Nom_Tache, ["Section", "Sous-section", "Tâche"]);
  assert.deepEqual(table.Niveau, ["1", "2", "3"]);
});

test("import : une tâche sans niveau lisible laisse Niveau vide", async () => {
  const table = await importTasks([
    { UID: "1", Name: "Sans balise" },
    { UID: "2", Name: "Niveau zéro", OutlineLevel: "0" },
    { UID: "3", Name: "Niveau illisible", OutlineLevel: "abc" },
  ]);

  assert.deepEqual(table.Niveau, ["", "", ""]);
});

// Le modèle de planning range le style de chaque ligne du tableau (sa couleur de fond dans
// MS Project) dans un champ personnalisé nommé « StyleTab ». Comme dans un vrai fichier : la
// définition du champ, sa liste de valeurs rattachée par identifiant, et la valeur d'une tâche.
const STYLE_TAB_FIELD_ID = "188744104";
const STYLE_TAB_LIST_ID = "B8172EED-519F-4D6C-B65F-5A908BD70532";
const STYLE_TAB_VALUES = { auto: "351", niv3: "357", hlRouge: "365" };

function styleTabProjectNodes(alias = "StyleTab") {
  const value = (id, parentId, label) => xmlNode("Value", [
    xmlNode("ValueID", id),
    xmlNode("ParentValueID", parentId),
    xmlNode("Value", label),
  ]);
  return [
    xmlNode("ExtendedAttributes", [
      xmlNode("ExtendedAttribute", [
        xmlNode("FieldID", STYLE_TAB_FIELD_ID),
        xmlNode("FieldName", "Code hiérarchique5"),
        xmlNode("Alias", alias),
        xmlNode("Ltuid", STYLE_TAB_LIST_ID),
      ]),
    ]),
    xmlNode("OutlineCodes", [
      xmlNode("OutlineCode", [
        xmlNode("Guid", STYLE_TAB_LIST_ID),
        xmlNode("Values", [
          value(STYLE_TAB_VALUES.auto, "0", "Auto"),
          value("354", "0", "Niv"),
          value(STYLE_TAB_VALUES.niv3, "354", "3"),
          value("364", "0", "HL"),
          value(STYLE_TAB_VALUES.hlRouge, "364", "Rouge"),
        ]),
      ]),
    ]),
  ];
}

const styleTabChoice = (valueId) => xmlNode("OutlineCode", [
  xmlNode("FieldID", STYLE_TAB_FIELD_ID),
  xmlNode("ValueID", valueId),
]);

test("import : le style de ligne de chaque tâche est écrit dans Style_Ligne", async () => {
  const table = await importTasks([
    { UID: "1", Name: "Section", nodes: [styleTabChoice(STYLE_TAB_VALUES.auto)] },
    { UID: "2", Name: "Niveau imposé", nodes: [styleTabChoice(STYLE_TAB_VALUES.niv3)] },
    { UID: "3", Name: "Surlignée", nodes: [styleTabChoice(STYLE_TAB_VALUES.hlRouge)] },
    { UID: "4", Name: "Sans style" },
  ], styleTabProjectNodes());

  assert.deepEqual(table.Nom_Tache, ["Section", "Niveau imposé", "Surlignée", "Sans style"]);
  assert.deepEqual(table.Style_Ligne, ["Auto", "Niv_3", "HL_Rouge", ""]);
});

// Le numéro du champ (Code hiérarchique5) est un emplacement libre de MS Project : un autre
// modèle de planning peut y ranger tout autre chose. Seul le nom « StyleTab » fait foi.
test("import : un planning sans champ StyleTab laisse Style_Ligne vide", async () => {
  const table = await importTasks([
    { UID: "1", Name: "Autre modèle", nodes: [styleTabChoice(STYLE_TAB_VALUES.auto)] },
  ], styleTabProjectNodes("Zone de travail"));

  assert.deepEqual(table.Style_Ligne, [""]);
});

function unreachableRestFetch(restCalls) {
  return async (url) => {
    restCalls.push(url);
    throw new TypeError("Failed to fetch");
  };
}

test("REST injoignable : la lecture d'un nom bascule sur fetchTable et garde le filtre exact", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [1], Nom: ["Projet A"] },
    MsProject: {
      id: [10, 11, 12],
      Nom: ["Projet A", "Projet B", " Projet A "],
      Nom_Tache: ["A", "B", "A avec espaces"],
    },
  });
  const restCalls = [];
  const service = await loadService({
    grist: harness.grist,
    fetch: unreachableRestFetch(restCalls),
  });

  const firstRows = await service.fetchMsProjectRows("Projet A");
  const secondRows = await service.fetchMsProjectRows("Projet B");

  assert.deepEqual(firstRows.map((row) => row.id), [10]);
  assert.deepEqual(secondRows.map((row) => row.id), [11]);
  assert.equal(restCalls.length, 1, "REST n'est plus retenté après une panne");
  assert.deepEqual(harness.fetchCalls.map((call) => call.tableName), ["MsProject", "MsProject"]);
});

test("REST injoignable : un réimport remplace les lignes du nom sans doublon", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [], Nom: [] },
    MsProject: emptyMsProjectTable(),
  });
  const service = await loadService({
    grist: harness.grist,
    fetch: unreachableRestFetch([]),
    DOMParser: createXmlParser(),
  });
  const file = {
    name: "Projet A.xml",
    async text() { return "<Project />"; },
  };

  await importFile(service, file);
  const secondResult = await importFile(service, file);

  assert.equal(secondResult.deletedCount, 1);
  assert.equal(harness.tables.MsProject.Nom.filter((name) => name === "Projet A").length, 1);
  assert.deepEqual(harness.tables.MsProjectNom.Nom, ["Projet A"]);
});

test("une écriture refusée ne laisse rien derrière elle : ni tâches, ni planning au catalogue", async () => {
  const harness = createGristHarness(
    {
      MsProjectNom: { id: [], Nom: [], Projet: [] },
      MsProject: emptyMsProjectTable(),
    },
    { failMsProjectMutation: true }
  );
  const service = await loadService({
    grist: harness.grist,
    fetch: harness.fetch,
    DOMParser: createXmlParser(),
  });
  const file = {
    name: "Projet en échec.xml",
    async text() { return "<Project />"; },
  };

  await assert.rejects(importFile(service, file), /écriture MsProject refusée/);
  assert.equal(harness.actionBatches.length, 1, "tout part dans la même écriture, refusée en bloc");
  assert.deepEqual(harness.tables.MsProject.id, []);
  assert.deepEqual(harness.tables.MsProjectNom.Nom, []);
});

/* ---------- Synchronisation de Planning_Projet (lien avec le planning Structure) ---------- */

const PROJECT = "PROJET TEST";

// Table Grist en colonnes, à partir de lignes.
function toColumns(rows) {
  const columns = new Set(["id"]);
  rows.forEach((row) => Object.keys(row).forEach((key) => columns.add(key)));
  const table = {};
  columns.forEach((column) => {
    table[column] = rows.map((row) => row[column] ?? null);
  });
  return table;
}

function msTask(overrides = {}) {
  return {
    id: 10,
    Numero_Unique: "42",
    Nom: "Planning A",
    Nom_Tache: "Coffrage RDC",
    Debut: "2026-09-21",
    Fin: "2026-09-25",
    ...overrides,
  };
}

function linkedPlanningRow(overrides = {}) {
  return {
    id: 1,
    NomProjet: PROJECT,
    ID2: "001",
    Taches: "RDC",
    Type_doc: "COFFRAGE",
    Zone: "Zone A",
    Ligne_planning: "42",
    Nom_XML: "Planning A",
    Date_limite: "2026-07-01",
    Duree_1: 2,
    Diff_coffrage: "2026-07-15",
    Duree_2: "",
    Diff_armature: "",
    Duree_3: 3,
    Demarrages_travaux: "2026-08-05",
    ...overrides,
  };
}

function referenceRow(overrides = {}) {
  return {
    id: 11,
    NomProjet: PROJECT,
    NumeroDocument: "001",
    NomDocument: "RDC",
    Type_document: "COFFRAGE",
    Zone: "Zone A",
    Recu: "2026-08-10",
    DateLimite: "2026-06-17",
    DureeLimite: "2",
    Retard: "54",
    Bloquant: true,
    ...overrides,
  };
}

// Une donnée d'entrée d'un autre document : References2 n'est pas vide, mais rien n'y
// concerne les lignes testées.
const OTHER_REFERENCE = referenceRow({ id: 90, NumeroDocument: "900", NomDocument: "Autre" });

async function loadSyncService({
  planning = [linkedPlanningRow()],
  references = [OTHER_REFERENCE],
  tasks = [msTask()],
  options = {},
  fetch = null,
  DOMParser = null,
} = {}) {
  const harness = createGristHarness({
    MsProjectNom: { id: [], Nom: [] },
    MsProject: tasks.length ? toColumns(tasks) : emptyMsProjectTable(),
    Planning_Projet: toColumns(planning),
    References2: toColumns(references),
  }, options);
  const service = await loadService({
    grist: harness.grist,
    fetch: fetch || harness.fetch,
    DOMParser,
    config: SYNC_CONFIG,
  });
  return { harness, service };
}

const restCallsOn = (harness, tableName) => harness.restCalls
  .filter((call) => call.tableName === tableName)
  .map(({ filter, limit }) => (limit ? { filter, limit } : { filter }));
const fetchCallsOn = (harness, tableName) => harness.fetchCalls
  .filter((call) => call.tableName === tableName).length;
const actionsOn = (harness, tableName) => harness.actionBatches
  .flat()
  .filter((action) => action[1] === tableName);

const MOVED_DATES = {
  Demarrages_travaux: "2026-09-21",
  Diff_coffrage: "2026-08-31",
  Date_limite: "2026-08-17",
};

test("édition du début : le coffrage lié reprend ses dates depuis le nouveau début", async () => {
  const { harness, service } = await loadSyncService();

  const result = await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  assert.deepEqual(actionsOn(harness, "Planning_Projet"), [
    ["UpdateRecord", "Planning_Projet", 1, MOVED_DATES],
  ]);
  assert.equal(result.updatedCount, 1);
  assert.equal(result.matchedCount, 1);
});

// La même règle que le dépôt dans Planning Projet et que l'import XML : avant, seul le
// démarrage bougeait pour ces types, la barre restait à ses anciennes dates.
for (const typeDoc of ["NDC", "COUPES", "DEMOLITION", "Plan de phasage"]) {
  test(`édition du début : ${typeDoc} lié voit aussi sa diffusion et sa date limite recalculées`, async () => {
    const { harness, service } = await loadSyncService({
      planning: [linkedPlanningRow({ Type_doc: typeDoc })],
    });

    await service.syncPlanningDemarrageFromMsProjectStart(
      10, "2026-09-21", "Planning A", { msRow: msTask() }
    );

    assert.deepEqual(actionsOn(harness, "Planning_Projet"), [
      ["UpdateRecord", "Planning_Projet", 1, MOVED_DATES],
    ]);
  });
}

test("édition du début : la tâche vient du widget et Planning_Projet est lu par filtre sur le numéro unique", async () => {
  const { harness, service } = await loadSyncService({
    planning: [linkedPlanningRow(), linkedPlanningRow({ id: 2, Ligne_planning: "7" })],
  });

  await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  assert.deepEqual(restCallsOn(harness, "MsProject"), [], "la tâche n'est pas relue");
  assert.deepEqual(restCallsOn(harness, "Planning_Projet"), [
    { filter: { Ligne_planning: ["42", 42] } },
  ]);
  assert.equal(fetchCallsOn(harness, "Planning_Projet"), 0, "aucune lecture de la table entière");
  assert.deepEqual(actionsOn(harness, "Planning_Projet").map((action) => action[2]), [1]);
});

test("édition du début : sans tâche fournie, elle est relue par filtre sur son nom", async () => {
  const { harness, service } = await loadSyncService();

  const result = await service.syncPlanningDemarrageFromMsProjectStart(10, "2026-09-21", "Planning A");

  assert.deepEqual(restCallsOn(harness, "MsProject"), [{ filter: { Nom: ["Planning A"] } }]);
  assert.equal(result.updatedCount, 1);
});

test("édition du début : une ligne liée à un autre fichier XML n'est pas touchée", async () => {
  const { harness, service } = await loadSyncService({
    planning: [linkedPlanningRow({ Nom_XML: "Planning B" })],
  });

  const result = await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  assert.deepEqual(harness.actionBatches, []);
  assert.equal(result.matchedCount, 0);
});

test("édition du début : une ligne déjà aux bonnes dates n'est pas réécrite", async () => {
  const { harness, service } = await loadSyncService({
    planning: [linkedPlanningRow(MOVED_DATES)],
  });

  const result = await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  assert.deepEqual(harness.actionBatches, []);
  assert.equal(result.updatedCount, 0);
  assert.equal(result.matchedCount, 1);
  assert.equal(result.skipped, false);
});

test("édition du début : seules les dates qui changent sont écrites", async () => {
  const { harness, service } = await loadSyncService({
    planning: [linkedPlanningRow({ Demarrages_travaux: "2026-09-21" })],
  });

  await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  assert.deepEqual(actionsOn(harness, "Planning_Projet"), [
    ["UpdateRecord", "Planning_Projet", 1, { Diff_coffrage: "2026-08-31", Date_limite: "2026-08-17" }],
  ]);
});

const MOVED_REFERENCE = ["UpdateRecord", "References2", 11, { DateLimite: "2026-08-03", Retard: "7" }];

test("édition du début : les données d'entrée de la ligne suivent, juste après les dates du planning", async () => {
  const { harness, service } = await loadSyncService({
    references: [referenceRow(), OTHER_REFERENCE],
  });

  const result = await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  // Début de barre : 2026-07-01 → 2026-08-17. La référence reste 2 semaines avant, et son
  // retard est recompté jusqu'à sa réception (2026-08-10).
  assert.deepEqual(harness.actionBatches, [
    [["UpdateRecord", "Planning_Projet", 1, MOVED_DATES]],
    [MOVED_REFERENCE],
  ]);
  assert.equal(result.referenceUpdatedCount, 1);
  assert.equal(result.referenceFailed, false);
  assert.deepEqual(restCallsOn(harness, "References2"), [
    { filter: { NomDocument: ["RDC"], NumeroDocument: ["001"] } },
  ]);
  assert.equal(fetchCallsOn(harness, "References2"), 0, "aucune lecture de la table entière");
});

test("édition du début : une barre dont le début ne bouge pas ne fait pas lire les données d'entrée", async () => {
  const { harness, service } = await loadSyncService({
    planning: [linkedPlanningRow({
      Type_doc: "ARMATURES",
      Duree_3: 1,
      Diff_armature: "2026-08-01",
    })],
    references: [referenceRow({ Type_document: "ARMATURES" })],
  });

  await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  // Armatures sans Durée 2 : la diffusion du coffrage (début de la barre) reste en place.
  assert.deepEqual(actionsOn(harness, "Planning_Projet"), [
    ["UpdateRecord", "Planning_Projet", 1, { Demarrages_travaux: "2026-09-21", Diff_armature: "2026-09-14" }],
  ]);
  assert.deepEqual(restCallsOn(harness, "References2"), []);
  assert.deepEqual(actionsOn(harness, "References2"), []);
});

test("jeton REST sans visibilité sur Planning_Projet : la table est relue en entier, une fois constaté", async () => {
  const { harness, service } = await loadSyncService({
    options: { restHiddenTables: ["Planning_Projet"] },
  });
  const edit = () => service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  const first = await edit();
  await edit();

  assert.equal(first.updatedCount, 1, "la ligne liée est trouvée malgré la réponse REST vide");
  assert.deepEqual(restCallsOn(harness, "Planning_Projet"), [
    { filter: { Ligne_planning: ["42", 42] } },
    { filter: null, limit: 1 },
  ], "REST n'est plus interrogé pour cette table");
  assert.equal(fetchCallsOn(harness, "Planning_Projet"), 2);
});

test("REST voit Planning_Projet mais aucune ligne liée : pas de lecture de la table entière", async () => {
  const { harness, service } = await loadSyncService({
    planning: [linkedPlanningRow({ Ligne_planning: "7" })],
  });
  const edit = () => service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  const first = await edit();
  await edit();

  assert.equal(first.matchedCount, 0);
  assert.deepEqual(restCallsOn(harness, "Planning_Projet"), [
    { filter: { Ligne_planning: ["42", 42] } },
    { filter: null, limit: 1 },
    { filter: { Ligne_planning: ["42", 42] } },
  ], "la visibilité n'est vérifiée qu'une fois");
  assert.equal(fetchCallsOn(harness, "Planning_Projet"), 0);
});

test("REST injoignable : Planning_Projet et References2 sont lus en entier, même résultat", async () => {
  const restCalls = [];
  const { harness, service } = await loadSyncService({
    references: [referenceRow(), OTHER_REFERENCE],
    fetch: unreachableRestFetch(restCalls),
  });

  await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  assert.deepEqual(harness.actionBatches, [
    [["UpdateRecord", "Planning_Projet", 1, MOVED_DATES]],
    [MOVED_REFERENCE],
  ]);
  assert.equal(fetchCallsOn(harness, "Planning_Projet"), 1);
  assert.equal(fetchCallsOn(harness, "References2"), 1);
});

// Avant, MS Project n'écrivait pas References2 : un refus sur cette table (droits, ligne
// supprimée entre la lecture et l'écriture) ne doit pas bloquer les dates du planning.
test("écriture des données d'entrée refusée : les dates du planning sont écrites, l'échec est signalé", async () => {
  const { harness, service } = await loadSyncService({
    references: [referenceRow(), OTHER_REFERENCE],
    options: { failTables: ["References2"] },
  });

  const result = await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  assert.equal(harness.tables.Planning_Projet.Date_limite[0], "2026-08-17");
  assert.equal(harness.tables.References2.DateLimite[0], "2026-06-17");
  assert.equal(result.updatedCount, 1);
  assert.equal(result.referenceUpdatedCount, 0);
  assert.equal(result.referenceFailed, true);
});

// Planning Projet ne lit que les données d'entrée du service affiché. MS Project n'a pas de
// service : il se cale sur celui de la ligne du planning qu'il déplace.
test("une donnée d'entrée d'un autre service que la ligne n'est pas déplacée", async () => {
  const { harness, service } = await loadSyncService({
    planning: [linkedPlanningRow({ Service: "Structure" })],
    references: [
      referenceRow({ Service: "Synthese" }),
      referenceRow({ id: 12, Service: "Structure" }),
      referenceRow({ id: 13, Service: "" }),
      OTHER_REFERENCE,
    ],
  });

  await service.syncPlanningDemarrageFromMsProjectStart(
    10, "2026-09-21", "Planning A", { msRow: msTask() }
  );

  assert.deepEqual(actionsOn(harness, "References2").map((action) => action[2]), [12, 13]);
});

test("REST injoignable : References2 n'est relue en entier qu'une fois tant que rien n'y est écrit", async () => {
  const { harness, service } = await loadSyncService({
    fetch: unreachableRestFetch([]),
  });
  const edit = (isoDate) => service.syncPlanningDemarrageFromMsProjectStart(
    10, isoDate, "Planning A", { msRow: msTask({ Debut: isoDate }) }
  );

  await edit("2026-09-21");
  await edit("2026-09-28");

  assert.equal(actionsOn(harness, "Planning_Projet").length, 2, "la barre a bougé deux fois");
  assert.equal(fetchCallsOn(harness, "References2"), 1);
});

test("REST injoignable : après une écriture dans References2, la table est relue", async () => {
  const { harness, service } = await loadSyncService({
    references: [referenceRow(), OTHER_REFERENCE],
    fetch: unreachableRestFetch([]),
  });
  const edit = (isoDate) => service.syncPlanningDemarrageFromMsProjectStart(
    10, isoDate, "Planning A", { msRow: msTask({ Debut: isoDate }) }
  );

  await edit("2026-09-21");
  await edit("2026-09-28");

  assert.equal(actionsOn(harness, "References2").length, 2);
  assert.equal(fetchCallsOn(harness, "References2"), 2);
});

// L'import de test contient une tâche : numéro unique 1, du 2026-08-10 au 2026-08-11.
const IMPORT_FILE = {
  name: "Projet A.xml",
  async text() { return "<Project />"; },
};
const importedPlanningRow = (overrides = {}) => linkedPlanningRow({
  Ligne_planning: "1",
  Nom_XML: "Projet A",
  Duree_1: 1,
  Duree_3: 1,
  ...overrides,
});
const IMPORTED_DATES = {
  Demarrages_travaux: "2026-08-10",
  Diff_coffrage: "2026-08-03",
  Date_limite: "2026-07-27",
};

test("import : seules les lignes dont une date change sont réécrites et comptées", async () => {
  const { harness, service } = await loadSyncService({
    planning: [
      importedPlanningRow(IMPORTED_DATES),
      importedPlanningRow({ id: 2, ID2: "002", Taches: "R+1" }),
    ],
    tasks: [],
    DOMParser: createXmlParser(),
  });

  const result = await importFile(service, IMPORT_FILE);

  assert.deepEqual(actionsOn(harness, "Planning_Projet"), [
    ["UpdateRecord", "Planning_Projet", 2, IMPORTED_DATES],
  ]);
  assert.equal(result.planningSyncUpdatedCount, 1);
  assert.equal(result.planningSyncMatchedCount, 2);
});

test("import : un réimport sans changement de date n'écrit rien dans Planning_Projet", async () => {
  const { harness, service } = await loadSyncService({
    planning: [importedPlanningRow()],
    tasks: [],
    DOMParser: createXmlParser(),
  });

  await importFile(service, IMPORT_FILE);
  const second = await importFile(service, IMPORT_FILE);

  assert.equal(actionsOn(harness, "Planning_Projet").length, 1, "une seule écriture, au premier import");
  assert.equal(second.planningSyncUpdatedCount, 0);
  assert.equal(second.planningSyncMatchedCount, 1);
});

test("import : Planning_Projet est lu par filtre sur le nom du fichier XML", async () => {
  const { harness, service } = await loadSyncService({
    planning: [
      importedPlanningRow(),
      importedPlanningRow({ id: 2, Nom_XML: "Autre fichier" }),
    ],
    tasks: [],
    DOMParser: createXmlParser(),
  });

  await importFile(service, IMPORT_FILE);

  assert.deepEqual(restCallsOn(harness, "Planning_Projet"), [
    { filter: { Nom_XML: ["Projet A"] } },
  ]);
  assert.equal(fetchCallsOn(harness, "Planning_Projet"), 0, "aucune lecture de la table entière");
  assert.deepEqual(actionsOn(harness, "Planning_Projet").map((action) => action[2]), [1]);
});

test("import : les données d'entrée des lignes déplacées suivent, juste après les dates du planning", async () => {
  const { harness, service } = await loadSyncService({
    planning: [importedPlanningRow()],
    references: [referenceRow({ Recu: "2026-07-20" }), OTHER_REFERENCE],
    tasks: [],
    DOMParser: createXmlParser(),
  });

  const result = await importFile(service, IMPORT_FILE);

  // Début de barre : 2026-07-01 → 2026-07-27. La référence reste 2 semaines avant
  // (2026-07-13) ; reçue le 2026-07-20, elle a 7 jours de retard.
  const planningBatchIndex = harness.actionBatches.findIndex(
    (batch) => batch.some((action) => action[1] === "Planning_Projet")
  );
  assert.deepEqual(harness.actionBatches.slice(planningBatchIndex), [
    [["UpdateRecord", "Planning_Projet", 1, IMPORTED_DATES]],
    [["UpdateRecord", "References2", 11, { DateLimite: "2026-07-13", Retard: "7" }]],
  ]);
  assert.equal(result.planningSyncReferenceUpdatedCount, 1);
  assert.equal(result.planningSyncReferenceFailed, false);
});

test("import : des dates refusées dans Planning_Projet n'annulent pas l'import, l'échec est rapporté", async () => {
  const { harness, service } = await loadSyncService({
    planning: [importedPlanningRow()],
    tasks: [],
    options: { failTables: ["Planning_Projet"] },
    DOMParser: createXmlParser(),
  });

  const result = await importFile(service, IMPORT_FILE);

  assert.deepEqual(harness.tables.MsProject.Nom, ["Projet A"]);
  assert.deepEqual(harness.tables.MsProjectNom.Nom, ["Projet A"]);
  assert.match(result.planningSyncError, /écriture Planning_Projet refusée/);
  assert.equal(result.planningSyncUpdatedCount, 0);
});

/* ---------- Remplacement du planning d'un projet par un nouveau fichier ---------- */

// Le projet 7 a déjà le planning « PLG-330 » (deux tâches) ; le fichier importé, « PLG-331 »,
// contient une tâche de numéro unique 1, du 2026-08-10 au 2026-08-11.
const NEW_FILE = {
  name: "PLG-331.xml",
  async text() { return "<Project />"; },
};
const OLD_PLANNING = { rowId: 1, name: "PLG-330" };
const oldPlanningRow = (overrides = {}) => importedPlanningRow({ Nom_XML: "PLG-330", ...overrides });

async function loadReplacementService({ planning = [], options = {} } = {}) {
  const harness = createGristHarness({
    MsProjectNom: { id: [1, 2], Nom: ["PLG-330", "Planning d'un autre projet"], Projet: [7, 8] },
    MsProject: toColumns([
      msTask({ id: 10, Numero_Unique: "1", Nom: "PLG-330" }),
      msTask({ id: 11, Numero_Unique: "99", Nom: "PLG-330" }),
      msTask({ id: 20, Numero_Unique: "1", Nom: "Planning d'un autre projet" }),
    ]),
    Planning_Projet: toColumns(planning),
    References2: toColumns([OTHER_REFERENCE]),
  }, options);
  const service = await loadService({
    grist: harness.grist,
    fetch: harness.fetch,
    DOMParser: createXmlParser(),
    config: SYNC_CONFIG,
  });
  return { harness, service };
}

const replaceOldPlanning = (service) => importFile(service, NEW_FILE, {
  projectRef: 7,
  replaced: [OLD_PLANNING],
});

test("remplacement : les tâches de l'ancien planning laissent la place à celles du nouveau", async () => {
  const { harness, service } = await loadReplacementService();

  const result = await replaceOldPlanning(service);

  assert.deepEqual(harness.tables.MsProject.Nom, ["Planning d'un autre projet", "PLG-331"]);
  assert.equal(result.deletedCount, 2);
  assert.equal(result.importedCount, 1);
  assert.deepEqual(result.replacedNames, ["PLG-330"]);
});

test("remplacement : le catalogue garde une seule ligne pour le projet, au nouveau nom", async () => {
  const { harness, service } = await loadReplacementService();

  await replaceOldPlanning(service);

  assert.deepEqual(harness.tables.MsProjectNom.id, [1, 2]);
  assert.deepEqual(harness.tables.MsProjectNom.Nom, ["PLG-331", "Planning d'un autre projet"]);
  assert.deepEqual(harness.tables.MsProjectNom.Projet, [7, 8]);
});

test("remplacement : un document relié à l'ancien planning suit le nouveau et reprend ses dates", async () => {
  const { harness, service } = await loadReplacementService({ planning: [oldPlanningRow()] });

  const result = await replaceOldPlanning(service);

  const planning = harness.tables.Planning_Projet;
  assert.deepEqual(planning.Nom_XML, ["PLG-331"]);
  assert.deepEqual(planning.Ligne_planning, ["1"]);
  assert.deepEqual(planning.Demarrages_travaux, [IMPORTED_DATES.Demarrages_travaux]);
  assert.deepEqual(planning.Diff_coffrage, [IMPORTED_DATES.Diff_coffrage]);
  assert.deepEqual(planning.Date_limite, [IMPORTED_DATES.Date_limite]);
  assert.equal(result.linksKeptCount, 1);
  assert.equal(result.linksLostCount, 0);
  assert.equal(result.planningSyncUpdatedCount, 1);
});

test("remplacement : un document dont la tâche a disparu perd son lien et garde ses dates", async () => {
  const { harness, service } = await loadReplacementService({
    planning: [oldPlanningRow({ Ligne_planning: "99" })],
  });

  const result = await replaceOldPlanning(service);

  const planning = harness.tables.Planning_Projet;
  assert.deepEqual(planning.Ligne_planning, [null]);
  assert.deepEqual(planning.Nom_XML, [null]);
  assert.deepEqual(planning.Demarrages_travaux, ["2026-08-05"]);
  assert.deepEqual(planning.Date_limite, ["2026-07-01"]);
  assert.equal(result.linksLostCount, 1);
  assert.equal(result.linksKeptCount, 0);
});

test("remplacement : un document relié au planning d'un autre projet n'est pas touché", async () => {
  const { harness, service } = await loadReplacementService({
    planning: [oldPlanningRow({ Nom_XML: "Planning d'un autre projet" })],
  });

  await replaceOldPlanning(service);

  assert.deepEqual(actionsOn(harness, "Planning_Projet"), []);
});

test("remplacement : tâches, catalogue et liens partent dans la même écriture", async () => {
  const { harness, service } = await loadReplacementService({
    planning: [oldPlanningRow(), oldPlanningRow({ id: 2, Ligne_planning: "99" })],
  });

  await replaceOldPlanning(service);

  assert.deepEqual(harness.actionBatches[0].map((action) => [action[0], action[1]]), [
    ["BulkRemoveRecord", "MsProject"],
    ["BulkAddRecord", "MsProject"],
    ["UpdateRecord", "MsProjectNom"],
    ["BulkUpdateRecord", "Planning_Projet"],
    ["BulkUpdateRecord", "Planning_Projet"],
  ]);
});

test("remplacement : un refus sur les liens n'importe rien, l'ancien planning reste entier", async () => {
  const { harness, service } = await loadReplacementService({
    planning: [oldPlanningRow()],
    options: { failTables: ["Planning_Projet"] },
  });

  await assert.rejects(replaceOldPlanning(service), /écriture Planning_Projet refusée/);

  assert.deepEqual(harness.tables.MsProject.Nom, ["PLG-330", "PLG-330", "Planning d'un autre projet"]);
  assert.deepEqual(harness.tables.MsProjectNom.Nom, ["PLG-330", "Planning d'un autre projet"]);
  assert.deepEqual(harness.tables.Planning_Projet.Nom_XML, ["PLG-330"]);
});

test("remplacement : Planning_Projet n'est lu qu'une fois, par filtre sur les noms des deux plannings", async () => {
  const { harness, service } = await loadReplacementService({ planning: [oldPlanningRow()] });

  await replaceOldPlanning(service);

  assert.deepEqual(restCallsOn(harness, "Planning_Projet"), [
    { filter: { Nom_XML: ["PLG-331", "PLG-330"] } },
  ]);
  assert.equal(fetchCallsOn(harness, "Planning_Projet"), 0, "aucune lecture de la table entière");
});

test("aperçu : rien n'est écrit, et il compte les tâches remplacées et les liens conservés ou perdus", async () => {
  const { harness, service } = await loadReplacementService({
    planning: [
      oldPlanningRow(),
      oldPlanningRow({ id: 2, ID2: "002", Taches: "R+1", Ligne_planning: "99" }),
    ],
  });
  const parsed = await service.readMsProjectXmlFile(NEW_FILE);

  const preview = await service.previewPlanningImport({ parsed, replaced: [OLD_PLANNING] });

  assert.equal(preview.replacedTaskCount, 2);
  assert.deepEqual(preview.links.kept.map((link) => link.rowId), [1]);
  assert.deepEqual(preview.links.lost, [{
    uniqueNumber: "99",
    rowId: 2,
    number: "002",
    name: "R+1",
    zone: "Zone A",
    typeDoc: "COFFRAGE",
    service: "",
  }]);
  assert.deepEqual(harness.actionBatches, []);
});

test("aperçu d'un premier import : aucune tâche remplacée, aucun lien", async () => {
  const { harness, service } = await loadReplacementService();
  const parsed = await service.readMsProjectXmlFile(NEW_FILE);

  const preview = await service.previewPlanningImport({ parsed, replaced: [] });

  assert.equal(preview.replacedTaskCount, 0);
  assert.deepEqual(preview.links, { kept: [], lost: [] });
  assert.deepEqual(harness.actionBatches, []);
});

test("l'édition d'une date transmet la tâche déjà affichée, sans la faire relire", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "assets", "js", "main.js"),
    "utf8"
  );

  assert.match(
    source,
    /syncPlanningDemarrageFromMsProjectStart\([^;]*\{\s*msRow:/,
    "handleDateCellEdit doit passer la ligne MS Project du cache"
  );
});

/* ---------- Colonne « Planning » : éléments de Planning Projet reliés aux tâches ---------- */

const LINKED_ELEMENT = {
  uniqueNumber: "42",
  rowId: 1,
  number: "001",
  name: "RDC",
  zone: "Zone A",
  typeDoc: "COFFRAGE",
  service: "Structure",
};

test("colonne Planning : Planning_Projet est lu par filtre sur le nom du planning", async () => {
  const { harness, service } = await loadSyncService({
    planning: [
      linkedPlanningRow({ Service: "Structure" }),
      linkedPlanningRow({ id: 2, Service: "Structure", Ligne_planning: "" }),
    ],
  });

  const links = await service.fetchPlanningLinks("Planning A");

  assert.deepEqual(links, [LINKED_ELEMENT]);
  assert.deepEqual(restCallsOn(harness, "Planning_Projet"), [
    { filter: { Nom_XML: ["Planning A"] } },
  ]);
  assert.equal(fetchCallsOn(harness, "Planning_Projet"), 0, "aucune lecture de la table entière");
  assert.deepEqual(harness.actionBatches, [], "simple lecture");
});

test("colonne Planning : un élément relié à un autre planning n'est pas rendu, même table lue en entier", async () => {
  const { harness, service } = await loadSyncService({
    planning: [
      linkedPlanningRow({ Service: "Structure" }),
      linkedPlanningRow({ id: 2, Service: "Structure", Nom_XML: "Planning B" }),
    ],
    options: { restHiddenTables: ["Planning_Projet"] },
  });

  const links = await service.fetchPlanningLinks("Planning A");

  assert.equal(fetchCallsOn(harness, "Planning_Projet"), 1, "jeton REST aveugle : table relue");
  assert.deepEqual(links, [LINKED_ELEMENT]);
});

test("colonne Planning : le nom de l'élément est lu dans Tache quand Taches n'existe pas", async () => {
  const row = linkedPlanningRow({ Service: "Structure", Tache: "Voile" });
  delete row.Taches;
  const { service } = await loadSyncService({ planning: [row] });

  const links = await service.fetchPlanningLinks("Planning A");

  assert.equal(links[0].name, "Voile");
});

test("colonne Planning : sans nom de planning, rien n'est lu", async () => {
  const { harness, service } = await loadSyncService();

  assert.deepEqual(await service.fetchPlanningLinks(""), []);
  assert.deepEqual(restCallsOn(harness, "Planning_Projet"), []);
  assert.equal(fetchCallsOn(harness, "Planning_Projet"), 0);
});

test("colonne Planning : lien avec Planning_Projet désactivé, rien n'est lu", async () => {
  const harness = createGristHarness({
    MsProjectNom: { id: [], Nom: [] },
    MsProject: emptyMsProjectTable(),
    Planning_Projet: toColumns([linkedPlanningRow()]),
  });
  const service = await loadService({ grist: harness.grist, fetch: harness.fetch });

  assert.deepEqual(await service.fetchPlanningLinks("Planning A"), []);
  assert.deepEqual(harness.restCalls, []);
  assert.deepEqual(harness.fetchCalls, []);
});
