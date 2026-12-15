// Rafraichissement cible : une table modifiee ailleurs ne fait relire qu'elle,
// et seules les sections dont les donnees ont change sont redessinees.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

import { APP_CONFIG } from "../assets/js/config.js";
import {
  buildProjectRowsSignature,
  buildSectionSignatures,
  SECTION_KEYS,
} from "../assets/js/utils/sectionSignatures.js";
import {
  buildAvancementProjectFilter,
  normalizeIdentifier,
} from "../assets/js/utils/avancementBilling.js";
import { isSameProjectData } from "../assets/js/services/gristService.js";

const mainSource = fs.readFileSync(new URL("../assets/js/main.js", import.meta.url), "utf8");
const serviceSource = fs.readFileSync(
  new URL("../assets/js/services/gristService.js", import.meta.url),
  "utf8"
);

// Les objets crees dans le bac a sable vm ont leur propre Object.prototype :
// on les ramene a des valeurs simples avant de les comparer.
const plain = (value) => JSON.parse(JSON.stringify(value));

function extractFunction(name, source = mainSource) {
  const plainStart = source.indexOf(`function ${name}(`);
  assert.notEqual(plainStart, -1, `${name} introuvable`);
  // Garder le mot-cle `async` d'une fonction asynchrone.
  const start = source.startsWith("async ", plainStart - 6) ? plainStart - 6 : plainStart;
  let depth = 0;
  for (let index = source.indexOf(") {", start) + 2; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}" && --depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`fin de ${name} introuvable`);
}

// --- Empreintes des sections -------------------------------------------------

function makeProject() {
  return {
    id: 7,
    name: "ERA QUAI D'ORSAY",
    projectNumber: "252035",
    avancementConfigRaw: '{"Structure":{"selections":[]}}',
    budgetLines: [{ id: 1, chapter: "04-Plan de coffrage", amount: 12000 }],
    avancementRecords: [{ id: 11, NumeroDocument: "COF-01", Indice: "A", Type_document: "COFFRAGE" }],
    planningTasks: [
      {
        id: 21,
        name: "Voile R+1",
        typeDoc: "COFFRAGE",
        realisationPct: 0,
        startAt: new Date(2026, 0, 5),
        endAt: new Date(2026, 0, 30),
        deadlineAt: new Date(2026, 0, 30),
      },
    ],
    workers: [
      {
        id: 31,
        name: "Alice Martin",
        role: "Ingenieur",
        dailyRate: 600,
        segments: [{ id: 41, monthKey: "2026-01", startAt: new Date(2026, 0, 1), effectifDays: 10 }],
        realSegments: [{ id: 51, startAt: new Date(2026, 0, 1), allocationDays: 4 }],
        provisionalDays: { "2026-01": 10 },
        workedDays: { "2026-01": 4 },
        timesheetWorkedDays: {},
        absenceSet: new Set(["2026-01-12|am", "2026-01-12|pm"]),
      },
    ],
    billedAmountByMonth: { "2026-01": 5000 },
  };
}

function changedSections(before, after, options = {}) {
  const left = buildSectionSignatures(before, options.before || options);
  const right = buildSectionSignatures(after, options.after || options);
  return SECTION_KEYS.filter((key) => left[key] !== right[key]);
}

test("les cinq sections ont chacune une empreinte", () => {
  assert.deepEqual(SECTION_KEYS, ["summary", "avancement", "charge", "planning", "deferred"]);
  const signatures = buildSectionSignatures(makeProject());
  SECTION_KEYS.forEach((key) => assert.equal(typeof signatures[key], "string", key));
  assert.equal(buildSectionSignatures(null), null);
});

test("memes donnees relues (objets neufs, absences dans un autre ordre) : rien a redessiner", () => {
  const after = makeProject();
  after.workers[0].absenceSet = new Set(["2026-01-12|pm", "2026-01-12|am"]);
  assert.deepEqual(changedSections(makeProject(), after), []);
});

test("une tache du planning change : frise et Gestion - Plan seulement", () => {
  const after = makeProject();
  after.planningTasks[0].realisationPct = 100;
  assert.deepEqual(changedSections(makeProject(), after), ["charge", "planning"]);
});

test("un plan de la liste change : avancement seulement", () => {
  const after = makeProject();
  after.avancementRecords[0].Indice = "B";
  assert.deepEqual(changedSections(makeProject(), after), ["avancement"]);
});

test("le budget change : en-tete, avancement, depenses", () => {
  const after = makeProject();
  after.budgetLines[0].amount = 15000;
  assert.deepEqual(changedSections(makeProject(), after), ["summary", "avancement", "deferred"]);
});

test("un segment previsionnel change : frise et depenses, pas l'avancement", () => {
  const after = makeProject();
  after.workers[0].segments[0].effectifDays = 12;
  after.workers[0].provisionalDays["2026-01"] = 12;
  assert.deepEqual(changedSections(makeProject(), after), ["charge", "deferred"]);
});

test("des jours pointes changent : avancement (depense reelle), frise, depenses", () => {
  const after = makeProject();
  after.workers[0].workedDays["2026-01"] = 6;
  assert.deepEqual(changedSections(makeProject(), after), ["avancement", "charge", "deferred"]);
});

test("le taux journalier change : avancement, frise, depenses", () => {
  const after = makeProject();
  after.workers[0].dailyRate = 650;
  assert.deepEqual(changedSections(makeProject(), after), ["avancement", "charge", "deferred"]);
});

test("la facturation T_Avancement change : depenses seulement (graphique)", () => {
  const after = makeProject();
  after.billedAmountByMonth["2026-02"] = 3000;
  assert.deepEqual(changedSections(makeProject(), after), ["deferred"]);
});

test("une absence change : frise et depenses", () => {
  const after = makeProject();
  after.workers[0].absenceSet = new Set(["2026-01-13|am"]);
  assert.deepEqual(changedSections(makeProject(), after), ["charge", "deferred"]);
});

test("les reglages d'avancement ou le service changent : avancement seulement", () => {
  const after = makeProject();
  after.avancementConfigRaw = '{"Structure":{"selections":[{"type":"COFFRAGE","indice":"B"}]}}';
  assert.deepEqual(changedSections(makeProject(), after), ["avancement"]);
  assert.deepEqual(
    changedSections(makeProject(), makeProject(), {
      before: { activeService: "Structure" },
      after: { activeService: "Synthese" },
    }),
    ["avancement"]
  );
});

test("la table TimeSegment complete : meme tableau = rien, nouveau tableau = frise", () => {
  const rows = [{ id: 1, Name: "Alice Martin", Mois: 1767225600, Effectif: 5 }];
  assert.deepEqual(changedSections(makeProject(), makeProject(), { allTimeSegmentRows: rows }), []);
  assert.deepEqual(
    changedSections(makeProject(), makeProject(), {
      before: { allTimeSegmentRows: rows },
      after: { allTimeSegmentRows: [...rows] },
    }),
    ["charge"]
  );
});

// --- Lecture : seules les tables annoncees sont relues -----------------------

function tableFromRows(rows) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return Object.fromEntries(keys.map((key) => [key, rows.map((row) => row[key])]));
}

async function mountService(testName, { service = "Structure", sameContent = false } = {}) {
  const requests = [];
  const context = { service };
  globalThis.GristServiceContext = { getService: () => context.service };
  globalThis.window = {
    grist: {
      docApi: {
        async fetchTable(tableName) {
          requests.push(tableName);
          // sameContent : chaque lecture rend un objet neuf au contenu identique.
          const id = sameContent ? 1 : requests.length;
          return tableFromRows([{ id, Name: `ligne ${tableName}` }]);
        },
      },
    },
  };
  const url = new URL("../assets/js/services/gristService.js", import.meta.url);
  url.searchParams.set("test", testName);
  return { api: await import(url.href), requests, context };
}

async function withGlobals(run) {
  const previous = { window: globalThis.window, GristServiceContext: globalThis.GristServiceContext };
  try {
    await run();
  } finally {
    globalThis.window = previous.window;
    globalThis.GristServiceContext = previous.GristServiceContext;
  }
}

const DATASET_KEYS = [
  "budgetRows", "listePlanRows", "planningProjectRows", "projectTeamRows",
  "timeSegmentRows", "allTimeSegmentRows", "timeRealRows", "teamRows",
  "timeOutRows", "avancementRows", "serviceRows",
];

test("Planning_Projet modifiee : elle seule est relue, le reste est repris tel quel", async () => {
  await withGlobals(async () => {
    const { api, requests } = await mountService("targeted-planning");
    const first = await api.fetchProjectDataTables({ avancementProjectNumber: "252035" });
    requests.length = 0;

    const second = await api.fetchProjectDataTables({
      avancementProjectNumber: "252035",
      previousTables: first,
      changedTables: ["Planning_Projet"],
    });

    assert.deepEqual(requests, ["Planning_Projet"]);
    DATASET_KEYS.filter((key) => key !== "planningProjectRows").forEach((key) => {
      assert.equal(second[key], first[key], `${key} repris sans relecture`);
    });
    assert.notEqual(second.planningProjectRows, first.planningProjectRows);
  });
});

test("TimeSegment modifiee : les deux lectures (projet et table complete) sont refaites", async () => {
  await withGlobals(async () => {
    const { api, requests } = await mountService("targeted-time-segment");
    const first = await api.fetchProjectDataTables({ avancementProjectNumber: "252035" });
    requests.length = 0;

    const second = await api.fetchProjectDataTables({
      avancementProjectNumber: "252035",
      previousTables: first,
      changedTables: ["TimeSegment"],
    });

    assert.deepEqual(requests, ["TimeSegment", "TimeSegment"]);
    assert.notEqual(second.timeSegmentRows, first.timeSegmentRows);
    assert.notEqual(second.allTimeSegmentRows, first.allTimeSegmentRows);
    assert.equal(second.budgetRows, first.budgetRows);
  });
});

test("relue a l'identique : le jeu de lignes precedent est garde, rien n'a change", async () => {
  await withGlobals(async () => {
    const { api, requests } = await mountService("targeted-same", { sameContent: true });
    const first = await api.fetchProjectDataTables({ avancementProjectNumber: "252035" });
    requests.length = 0;

    const second = await api.fetchProjectDataTables({
      avancementProjectNumber: "252035",
      previousTables: first,
      changedTables: ["Planning_Projet", "Budget"],
    });
    assert.deepEqual(requests.sort(), ["Budget", "Planning_Projet"], "les tables annoncees sont bien relues");
    assert.equal(second.planningProjectRows, first.planningProjectRows, "meme contenu : meme tableau");
    assert.equal(second.budgetRows, first.budgetRows);
    assert.equal(api.isSameProjectData(second, first), true);
  });
});

test("isSameProjectData : un seul jeu de lignes neuf suffit a dire que ca a change", async () => {
  await withGlobals(async () => {
    const { api } = await mountService("targeted-same-helper");
    const first = await api.fetchProjectDataTables({ avancementProjectNumber: "252035" });
    const second = await api.fetchProjectDataTables({
      avancementProjectNumber: "252035",
      previousTables: first,
      changedTables: ["Budget"],
    });
    assert.notEqual(second.budgetRows, first.budgetRows, "contenu different : nouveau tableau");
    assert.equal(api.isSameProjectData(second, first), false);
    assert.equal(api.isSameProjectData(second, null), false);
  });
});

test("absences : la table est relue quel que soit son nom dans le document", async () => {
  await withGlobals(async () => {
    const { api, requests } = await mountService("targeted-time-out");
    const first = await api.fetchProjectDataTables({ avancementProjectNumber: "252035" });
    requests.length = 0;

    const second = await api.fetchProjectDataTables({
      avancementProjectNumber: "252035",
      previousTables: first,
      changedTables: ["Time-Out"],
    });
    assert.deepEqual(requests, ["Time-Out"]);
    assert.notEqual(second.timeOutRows, first.timeOutRows);
  });
});

test("autre service, autre projet ou pas de liste de tables : tout est relu", async () => {
  await withGlobals(async () => {
    const { api, requests, context } = await mountService("targeted-guards");
    // Le premier chargement resout aussi le nom des absences et les colonnes
    // (mis en cache ensuite) : la reference est une relecture complete a chaud.
    await api.fetchProjectDataTables({ avancementProjectNumber: "252035" });
    requests.length = 0;
    const first = await api.fetchProjectDataTables({ avancementProjectNumber: "252035" });
    const fullReadCount = requests.length;
    assert.equal(fullReadCount, 11, "onze lectures pour un chargement complet");

    requests.length = 0;
    await api.fetchProjectDataTables({ avancementProjectNumber: "252035", previousTables: first });
    assert.equal(requests.length, fullReadCount, "sans changedTables : relecture complete");

    requests.length = 0;
    await api.fetchProjectDataTables({
      avancementProjectNumber: "242033",
      previousTables: first,
      changedTables: ["Budget"],
    });
    assert.equal(requests.length, fullReadCount, "autre projet : relecture complete");

    requests.length = 0;
    context.service = "Synthese";
    const otherService = await api.fetchProjectDataTables({
      avancementProjectNumber: "252035",
      previousTables: first,
      changedTables: ["Budget"],
    });
    assert.equal(requests.length, fullReadCount, "autre service : relecture complete");
    assert.equal(otherService.activeService, "Synthese");
  });
});

// --- main.js : rendu cible ---------------------------------------------------

const RENDER_SECTION_CALLS = {
  summary: "renderProjectSummary",
  avancement: "renderAvancementDashboard",
  charge: "renderChargePlanSection",
  planning: "renderPlanningManagementSection",
  deferred: "renderDeferredProjectViews",
};

function mountRenderApp() {
  const calls = [];
  const record = (name) => () => calls.push(name);
  const state = { projects: [makeProject()], selectedProjectId: 7, allTimeSegmentRows: [] };
  const sandbox = {
    state,
    dom: {
      projectSelect: {},
      workerNameSelect: { disabled: false },
      saveWorkerBtn: {},
      budgetLinesContainer: {},
      avancementDashboardSection: {},
      realChargeBoard: {},
      planManagementBoard: {},
      spendingChartControls: {},
    },
    buildSectionSignatures,
    getManagerGate: () => ({ open: true }),
    getSelectedProject: () =>
      state.projects.find((project) => project.id === state.selectedProjectId) || null,
    getAllTimeSegmentRows: () => state.allTimeSegmentRows,
    getActiveService: () => "Structure",
    getProjectBudgetTotal: () => 0,
    saveProjectAvancementConfig: () => {},
    destroyChart: () => null,
    cancelDeferredProjectViewsRender: () => {},
    resetEditChargePlanForm: () => {},
  };
  [
    "renderManagerGate", "renderProjectOptions", "renderWorkerOptions", "renderBudgetPreview",
    "clearProjectSummary", "clearKpi", "clearAvancementDashboard", "clearChargePlanTimeline",
    "clearRealWorkedDaysTable", "clearPlanningManagement", "clearTables",
    "clearSpendingChartControls",
  ].forEach((name) => {
    sandbox[name] = () => {};
  });
  Object.values(RENDER_SECTION_CALLS).forEach((name) => {
    sandbox[name] = record(name);
  });
  const context = vm.createContext(sandbox);
  vm.runInContext(
    [
      "let lastRenderedProjectId = null;",
      "let editingChargePlanSegment = null;",
      "let chargePlanSegmentEditModeEnabled = false;",
      "let deferredProjectViewsFrame = null;",
      "let deferredProjectViewsTimer = null;",
      "const renderedSectionSignatures = new Map();",
      extractFunction("renderApp"),
      "globalThis.__api = { renderApp, setPendingDeferred: () => { deferredProjectViewsTimer = 1; } };",
    ].join("\n\n"),
    context,
    { filename: "main.js (extrait renderApp)" }
  );
  return { api: context.__api, calls, state };
}

const renderedSections = (calls) =>
  Object.entries(RENDER_SECTION_CALLS)
    .filter(([, name]) => calls.includes(name))
    .map(([key]) => key);

test("rendu complet : les cinq sections sont dessinees", () => {
  const h = mountRenderApp();
  h.api.renderApp();
  assert.deepEqual(renderedSections(h.calls), SECTION_KEYS);
});

test("rendu cible sans donnee changee : aucune section n'est redessinee", () => {
  const h = mountRenderApp();
  h.api.renderApp();
  h.calls.length = 0;
  h.state.projects = [makeProject()];
  h.api.renderApp({ onlyChangedSections: true });
  assert.deepEqual(renderedSections(h.calls), []);
});

test("rendu cible apres une modification du planning : frise et Gestion - Plan seulement", () => {
  const h = mountRenderApp();
  h.api.renderApp();
  h.calls.length = 0;
  const next = makeProject();
  next.planningTasks[0].realisationPct = 100;
  h.state.projects = [next];
  h.api.renderApp({ onlyChangedSections: true });
  assert.deepEqual(renderedSections(h.calls), ["charge", "planning"]);
});

test("rendu cible : un rendu differe en attente est rejoue plutot qu'annule", () => {
  const h = mountRenderApp();
  h.api.renderApp();
  h.calls.length = 0;
  h.api.setPendingDeferred();
  h.state.projects = [makeProject()];
  h.api.renderApp({ onlyChangedSections: true });
  assert.deepEqual(renderedSections(h.calls), ["deferred"]);
});

test("sans projet, les empreintes sont oubliees : le projet suivant est dessine en entier", () => {
  const h = mountRenderApp();
  h.api.renderApp();
  h.state.selectedProjectId = null;
  h.api.renderApp();
  h.calls.length = 0;
  h.state.selectedProjectId = 7;
  h.state.projects = [makeProject()];
  h.api.renderApp({ onlyChangedSections: true });
  assert.deepEqual(renderedSections(h.calls), SECTION_KEYS);
});

// --- main.js : chargement ----------------------------------------------------

const PROJECT_ROWS = [
  { id: 1, Numero_de_projet: "100", Nom_de_projet: "Alpha", GestionDepenses_Sync: "" },
  { id: 2, Numero_de_projet: "200", Nom_de_projet: "Beta", GestionDepenses_Sync: "" },
];

// Jeux de lignes fixes : un chargement « sans rien de neuf » rend ces memes tableaux.
const FIXED_DATA_ROWS = Object.fromEntries(DATASET_KEYS.map((key) => [key, []]));

function mountLoad() {
  const state = { projects: [], selectedProjectId: null };
  const calls = { fetch: [], render: [], bindAvancement: [], loadData: [], build: 0 };
  let tablesVersion = 0;
  const sandbox = {
    projectRows: PROJECT_ROWS,
    sameData: false,
    buildProjectRowsSignature,
    isSameProjectData,
    getSelectedProject: () =>
      state.projects.find((project) => project.id === state.selectedProjectId) || null,
    console,
    state,
    window: {},
    localStorage: { getItem: () => null },
    buildExpenseData: ({ projectRows }) => (calls.build += 1, {
      projects: projectRows.map((row) => ({
        id: row.id,
        projectNumber: row.Numero_de_projet,
        name: row.Nom_de_projet,
      })),
      teamMembers: [],
      allTimeSegmentRows: [],
    }),
    evaluateManagerGate: () => ({ open: true }),
    showClosedManagerGate: () => {},
    filterManagedProjectRows: (rows) => rows,
    setState: (patch) => Object.assign(state, patch),
    fetchProjectsForDropdown: async () => sandbox.projectRows,
    fetchProjectDataTables: async (options) => {
      calls.fetch.push(options);
      tablesVersion += 1;
      const rows = sandbox.sameData
        ? FIXED_DATA_ROWS
        : Object.fromEntries(DATASET_KEYS.map((key) => [key, []]));
      return { ...rows, version: tablesVersion };
    },
    findProjectBySharedSelection: () => null,
    readSharedProjectSelection: () => null,
    saveSharedProjectSelection: () => {},
    syncStateToProjectStart: () => {},
    setChargePlanRangeStartDate: () => {},
    captureAppScroll: () => () => {},
    renderApp: (options) => {
      calls.render.push(options ?? {});
      context.__setLastRendered(state.selectedProjectId);
    },
    bindAvancementRefresh: (number) => calls.bindAvancement.push(number),
    loadData: async (options) => {
      calls.loadData.push(options);
      return true;
    },
    normalizeAvancementIdentifier: normalizeIdentifier,
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(
    [
      "let expenseDataLoadGeneration = 0;",
      "let expenseDataReady = false;",
      "let cachedProjectRows = null;",
      "let planningManagementHover = null;",
      "let lastRenderedProjectId = null;",
      "let lastProjectDataTables = null;",
      extractFunction("performLoadData"),
      "globalThis.__setLastRendered = (id) => { lastRenderedProjectId = id; };",
      "globalThis.__api = { performLoadData };",
    ].join("\n\n"),
    context,
    { filename: "main.js (extrait performLoadData)" }
  );
  return { api: context.__api, state, calls, sandbox };
}

test("chargement complet puis rafraichissement cible du meme projet", async () => {
  const h = mountLoad();
  assert.equal(await h.api.performLoadData({ preferredProjectNumber: "100" }), true);
  assert.deepEqual(plain(h.calls.fetch[0]), {
    avancementProjectNumber: "100",
    previousTables: null,
    changedTables: null,
  });
  assert.deepEqual(plain(h.calls.render[0]), { onlyChangedSections: false });
  assert.deepEqual(plain(h.calls.bindAvancement), ["100"], "T_Avancement surveillee pour ce projet");

  await h.api.performLoadData({ preferredProjectNumber: "100", changedTables: ["Budget"] });
  assert.deepEqual(plain(h.calls.fetch[1].changedTables), ["Budget"]);
  assert.equal(h.calls.fetch[1].previousTables.version, 1, "le dernier chargement est repris");
  assert.deepEqual(plain(h.calls.render[1]), { onlyChangedSections: true });
  assert.deepEqual(plain(h.calls.loadData), [], "aucune relecture de facturation");
});

test("Projets2 vraiment modifiee (nom d'un projet) : tout est relu et redessine", async () => {
  const h = mountLoad();
  await h.api.performLoadData({ preferredProjectNumber: "100" });
  h.sandbox.projectRows = PROJECT_ROWS.map((row) =>
    row.id === 2 ? { ...row, Nom_de_projet: "Beta bis" } : row
  );
  await h.api.performLoadData({
    preferredProjectNumber: "100",
    refreshProjects: true,
    changedTables: ["Projets2", "Budget"],
  });
  assert.equal(h.calls.fetch[1].previousTables, null);
  assert.equal(h.calls.fetch[1].changedTables, null);
  assert.deepEqual(plain(h.calls.render[1]), { onlyChangedSections: false });
});

// Chaque ecriture, d'ici ou d'un autre widget, reecrit une colonne *_Sync de la
// ligne Projets2 du projet. Avant, cela suffisait a tout relire et redessiner.
test("Projets2 relue avec seulement ses colonnes *_Sync changees : rafraichissement cible", async () => {
  const h = mountLoad();
  await h.api.performLoadData({ preferredProjectNumber: "100" });
  h.sandbox.projectRows = PROJECT_ROWS.map((row) =>
    row.id === 1
      ? { ...row, GestionDepenses_Sync: "1796651415554:2|Budget", PlanningProjet_Sync: "x" }
      : { ...row }
  );
  await h.api.performLoadData({
    preferredProjectNumber: "100",
    refreshProjects: true,
    changedTables: ["Projets2", "Budget"],
  });
  assert.equal(h.calls.fetch[1].previousTables.version, 1, "le dernier chargement est repris");
  assert.deepEqual(plain(h.calls.fetch[1].changedTables), ["Projets2", "Budget"]);
  assert.deepEqual(plain(h.calls.render[1]), { onlyChangedSections: true });
});

test("relecture de Projets2 demandee sans liste de tables : tout est relu", async () => {
  const h = mountLoad();
  await h.api.performLoadData({ preferredProjectNumber: "100" });
  await h.api.performLoadData({ preferredProjectNumber: "100", refreshProjects: true });
  assert.equal(h.calls.fetch[1].previousTables, null);
  assert.deepEqual(plain(h.calls.render[1]), { onlyChangedSections: false });
});

test("empreinte de Projets2 : les colonnes *_Sync sont ignorees, le reste compte", () => {
  const base = [{ id: 1, Numero_de_projet: "100", Nom_de_projet: "Alpha", Avancement: "{}" }];
  const signature = buildProjectRowsSignature(base);
  assert.equal(
    buildProjectRowsSignature([{ ...base[0], ChargePlanning_Sync: "1:1|TimeSegment" }]),
    signature,
    "une colonne de signal ajoutee ou modifiee ne compte pas"
  );
  assert.equal(
    buildProjectRowsSignature([{ Avancement: "{}", Nom_de_projet: "Alpha", Numero_de_projet: "100", id: 1 }]),
    signature,
    "l'ordre des colonnes ne compte pas"
  );
  assert.notEqual(buildProjectRowsSignature([{ ...base[0], Nom_de_projet: "Alpha 2" }]), signature);
  assert.notEqual(buildProjectRowsSignature([{ ...base[0], Avancement: '{"a":1}' }]), signature);
  assert.notEqual(buildProjectRowsSignature([...base, { id: 2 }]), signature, "projet ajoute");
  assert.notEqual(buildProjectRowsSignature([]), signature, "projet retire");
});

// --- main.js : ecritures faites dans le widget --------------------------------

test("apres une ecriture locale : seules les tables ecrites sont relues, pour le projet affiche", async () => {
  const loads = [];
  const context = vm.createContext({
    getSelectedProject: () => ({ projectNumber: "252035" }),
    loadData: async (options) => {
      loads.push(options);
      return true;
    },
  });
  vm.runInContext(
    `${extractFunction("reloadAfterLocalWrite")}\nglobalThis.__reload = reloadAfterLocalWrite;`,
    context
  );
  assert.equal(await context.__reload(["Budget"]), true);
  assert.deepEqual(plain(loads), [{ preferredProjectNumber: "252035", changedTables: ["Budget"] }]);
});

// Une table ecrite mais absente de la liste resterait perimee a l'ecran : la
// liste de chaque handler est comparee aux actions de l'ecriture qu'il appelle.
function tablesWrittenBy(functionName) {
  const body = extractFunction(functionName, serviceSource);
  return new Set(
    Array.from(
      body.matchAll(/"(?:AddRecord|UpdateRecord|RemoveRecord|BulkAddRecord|BulkUpdateRecord|BulkRemoveRecord)",\s*(?:APP_CONFIG\.grist\.)?tables\.([a-zA-Z]+)/g),
      (match) => match[1]
    )
  );
}

function tablesReloadedBy(handlerName) {
  const body = extractFunction(handlerName);
  assert.doesNotMatch(body, /\bloadData\(\s*\)/, `${handlerName} ne doit plus tout relire`);
  const call = body.match(/reloadAfterLocalWrite\(\[([^\]]*)\]\)/);
  assert.ok(call, `${handlerName} doit relire de facon ciblee`);
  return new Set(Array.from(call[1].matchAll(/tables\.([a-zA-Z]+)/g), (match) => match[1]));
}

test("chaque ecriture locale relit exactement les tables qu'elle modifie", () => {
  const cases = [
    ["handleWorkerSave", "addWorkerToProject", ["projectTeam"]],
    ["handleDeleteWorker", "removeProjectWorker", ["projectTeam", "timeSegment", "timeReal"]],
  ];
  cases.forEach(([handler, writer, expected]) => {
    assert.deepEqual([...tablesWrittenBy(writer)].sort(), [...expected].sort(), `${writer} : tables ecrites`);
    assert.deepEqual([...tablesReloadedBy(handler)].sort(), [...expected].sort(), `${handler} : tables relues`);
  });

  // Le budget s'enregistre dans un ecouteur anonyme : on lit le bloc autour de l'appel.
  assert.deepEqual([...tablesWrittenBy("saveBudgetChanges")], ["budget"]);
  const budgetBlock = mainSource.slice(
    mainSource.indexOf("await saveBudgetChanges(selectedProject"),
    mainSource.indexOf("dom.cancelEditBudgetBtn.addEventListener")
  );
  assert.match(budgetBlock, /reloadAfterLocalWrite\(\[APP_CONFIG\.grist\.tables\.budget\]\)/);
  assert.doesNotMatch(budgetBlock, /\bloadData\(\s*\)/);
});

test("rafraichissement cible sans rien de neuf : ni calcul ni rendu", async () => {
  const h = mountLoad();
  h.sandbox.sameData = true;
  await h.api.performLoadData({ preferredProjectNumber: "100" });
  assert.equal(h.calls.build, 1);
  assert.equal(h.calls.render.length, 1);

  // La surveillance qui se reveille apres un changement de projet deja charge.
  const result = await h.api.performLoadData({
    preferredProjectNumber: "100",
    changedTables: ["Budget", "Planning_Projet"],
  });
  assert.equal(result, true);
  assert.equal(h.calls.fetch.length, 2, "les tables annoncees sont relues");
  assert.equal(h.calls.build, 1, "aucun recalcul");
  assert.equal(h.calls.render.length, 1, "aucun rendu");
});

test("memes lignes mais autre projet demande : calcul et rendu", async () => {
  const h = mountLoad();
  h.sandbox.sameData = true;
  await h.api.performLoadData({ preferredProjectNumber: "100" });
  await h.api.performLoadData({ preferredProjectNumber: "200", changedTables: ["Budget"] });
  assert.equal(h.calls.build, 2);
  assert.deepEqual(plain(h.calls.render[1]), { onlyChangedSections: false });
  assert.equal(h.state.selectedProjectId, 2);
});

test("chargement complet (sans liste de tables) : toujours calcule et dessine", async () => {
  const h = mountLoad();
  h.sandbox.sameData = true;
  await h.api.performLoadData({ preferredProjectNumber: "100" });
  await h.api.performLoadData({ preferredProjectNumber: "100" });
  assert.equal(h.calls.build, 2);
  assert.equal(h.calls.render.length, 2);
});

test("changement de projet : rendu complet meme si des tables sont annoncees", async () => {
  const h = mountLoad();
  await h.api.performLoadData({ preferredProjectNumber: "100" });
  await h.api.performLoadData({ preferredProjectNumber: "200", changedTables: ["Budget"] });
  assert.deepEqual(plain(h.calls.render[1]), { onlyChangedSections: false });
  assert.equal(h.calls.fetch[1].avancementProjectNumber, "200");
});

test("projet demande introuvable : la facturation est relue pour le projet affiche", async () => {
  const h = mountLoad();
  await h.api.performLoadData({ preferredProjectNumber: "999" });
  assert.equal(h.calls.fetch[0].avancementProjectNumber, "999");
  assert.equal(h.state.selectedProjectId, 1);
  assert.deepEqual(plain(h.calls.loadData), [{ preferredProjectNumber: "100" }]);
});

// --- main.js : surveillances -------------------------------------------------

function mountWatches() {
  const watches = [];
  const sandbox = {
    console,
    APP_CONFIG,
    buildAvancementProjectFilter,
    window: {
      GristServiceContext: {
        watchContextTables: (tableNames, callback, options) => {
          const watch = { tables: Array.from(tableNames), callback, options, stops: 0 };
          watches.push(watch);
          return () => {
            watch.stops += 1;
          };
        },
      },
    },
    resolveTimeOutTableId: () => new Promise(() => {}),
    cachedProjectRows: [],
    getSelectedProject: () => ({ projectNumber: "252035" }),
    loadData: async (options) => {
      sandbox.loads.push(options);
      return true;
    },
    loads: [],
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(
    [
      "let expenseDataRefreshBound = false;",
      "let expenseDataRefreshUnsubscribers = [];",
      "let expenseDataRefreshBindToken = 0;",
      "let avancementRefreshStop = null;",
      "let avancementRefreshKey = null;",
      extractFunction("bindExpenseDataRefresh"),
      extractFunction("unbindExpenseDataRefresh"),
      extractFunction("stopAvancementRefresh"),
      extractFunction("bindAvancementRefresh"),
      "globalThis.__api = { bindExpenseDataRefresh, unbindExpenseDataRefresh, bindAvancementRefresh };",
    ].join("\n\n"),
    context,
    { filename: "main.js (extrait surveillances)" }
  );
  return { api: context.__api, watches, loads: sandbox.loads };
}

test("la surveillance principale annonce les tables modifiees au chargement", async () => {
  const h = mountWatches();
  h.api.bindExpenseDataRefresh();
  const [main] = h.watches;
  assert.ok(!main.tables.includes("T_Avancement"), "T_Avancement a sa propre surveillance filtree");
  main.callback({ tables: ["Planning_Projet"] });
  assert.deepEqual(plain(h.loads), [{
    preferredProjectNumber: "252035",
    refreshProjects: false,
    changedTables: ["Planning_Projet"],
  }]);
});

test("T_Avancement est surveillee avec le filtre du projet, reposee au changement de projet", () => {
  const h = mountWatches();
  h.api.bindAvancementRefresh("252035");
  assert.equal(h.watches.length, 0, "porte fermee : aucune surveillance");

  h.api.bindExpenseDataRefresh();
  const before = h.watches.length;
  h.api.bindAvancementRefresh("252035");
  const avancementWatch = h.watches[before];
  assert.deepEqual(plain(avancementWatch.tables), ["T_Avancement"]);
  assert.deepEqual(plain(avancementWatch.options.tableRestFilters), {
    T_Avancement: { avc_ID_Affaire: ["252035", 252035] },
  });

  h.api.bindAvancementRefresh("252035");
  assert.equal(h.watches.length, before + 1, "meme projet : rien n'est repose");

  h.api.bindAvancementRefresh("242033");
  assert.equal(avancementWatch.stops, 1, "l'ancienne surveillance est arretee");
  assert.equal(h.watches.length, before + 2);

  avancementWatch.callback({ tables: ["T_Avancement"] });
  assert.deepEqual(plain(h.loads.at(-1)), {
    preferredProjectNumber: "252035",
    changedTables: ["T_Avancement"],
  });

  h.api.unbindExpenseDataRefresh();
  assert.equal(h.watches.at(-1).stops, 1, "la porte qui se ferme l'arrete aussi");
});
