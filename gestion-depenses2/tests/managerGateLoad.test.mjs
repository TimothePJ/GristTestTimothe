import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { APP_CONFIG } from "../assets/js/config.js";
import { buildExpenseData } from "../assets/js/services/projectService.js";
import { filterManagedProjectRows, resolveManagerGate } from "../assets/js/utils/managerAccess.js";

const source = fs.readFileSync(new URL("../assets/js/main.js", import.meta.url), "utf8");

function extractFunction(name) {
  const match = new RegExp(`(?:^|\\n)((?:async )?function ${name}\\s*\\()`).exec(source);
  assert.ok(match, `fonction introuvable dans main.js : ${name}`);
  const start = match.index + (match[0].startsWith("\n") ? 1 : 0);

  let cursor = source.indexOf("(", start);
  let parenDepth = 0;
  for (; cursor < source.length; cursor += 1) {
    if (source[cursor] === "(") parenDepth += 1;
    else if (source[cursor] === ")") {
      parenDepth -= 1;
      if (parenDepth === 0) {
        cursor += 1;
        break;
      }
    }
  }

  let index = source.indexOf("{", cursor);
  let depth = 0;
  for (; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`accolades non equilibrees pour ${name}`);
}

const PROJECT_ROWS = [
  { id: 1, Numero_de_projet: "100", Nom_de_projet: "Alpha" },
  { id: 2, Numero_de_projet: "200", Nom_de_projet: "Beta" },
];
const EMPTY_TABLES = {
  budgetRows: [], listePlanRows: [], planningProjectRows: [], projectTeamRows: [],
  timesheetRows: [], timeSegmentRows: [], timeRealRows: [], teamRows: [], timeOutRows: [],
};
const gateFor = (managed, current) => resolveManagerGate({
  ready: true,
  error: null,
  teamRow: { id: 1 },
  managedProjects: managed.map((number) => ({ number, name: "" })),
  currentProject: current ? { number: current, name: "" } : null,
});

// buildExpenseDataImpl : remplace le vrai buildExpenseData (par exemple pour lever).
function mount({ gate, onFetch = () => {}, buildExpenseDataImpl = buildExpenseData }) {
  const state = { selectedProjectId: 7, projects: [], teamMembers: ["ancien"], allTimeSegmentRows: ["ancien"] };
  const calls = { fetchProjectDataTables: 0, renderApp: 0, saveSharedProjectSelection: 0, renderManagerGate: [] };
  // Ordre des gestes de showClosedManagerGate : le panneau doit précéder tout le reste.
  const order = [];
  let currentGate = gate;
  const sandbox = {
    console,
    state,
    APP_CONFIG,
    window: {},
    localStorage: { getItem: () => null },
    buildExpenseData: (tables) => {
      order.push("buildExpenseData");
      return buildExpenseDataImpl(tables);
    },
    filterManagedProjectRows,
    evaluateManagerGate: () => currentGate,
    renderManagerGate: (shown) => {
      order.push("renderManagerGate");
      calls.renderManagerGate.push(shown);
    },
    setState: (patch) => {
      order.push("setState");
      Object.assign(state, patch);
    },
    fetchProjectsForDropdown: async () => PROJECT_ROWS,
    fetchProjectDataTables: async () => {
      calls.fetchProjectDataTables += 1;
      await onFetch(context.__api, (next) => { currentGate = next; });
      return EMPTY_TABLES;
    },
    findProjectBySharedSelection: () => null,
    readSharedProjectSelection: () => null,
    saveSharedProjectSelection: () => { calls.saveSharedProjectSelection += 1; },
    syncStateToProjectStart: () => {},
    setChargePlanRangeStartDate: () => {},
    captureAppScroll: () => () => {},
    // Rafraichissement cible et facturation par projet (cf. targetedRefresh.test.mjs).
    bindAvancementRefresh: () => {},
    loadData: async () => true,
    normalizeAvancementIdentifier: (value) => String(value ?? "").trim(),
    renderApp: () => {
      order.push("renderApp");
      calls.renderApp += 1;
    },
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
      extractFunction("showClosedManagerGate"),
      extractFunction("performLoadData"),
      "globalThis.__api = { performLoadData, showClosedManagerGate };",
    ].join("\n\n"),
    context,
    { filename: "main.js (extrait porte)" }
  );
  return { api: context.__api, state, calls, order };
}
const numbers = (state) => Array.from(state.projects, (project) => project.projectNumber);

test("porte fermée : aucune table de données n'est lue et le panneau est affiché", async () => {
  const h = mount({ gate: gateFor([], "100") });
  assert.equal(await h.api.performLoadData({}), false);
  assert.equal(h.calls.fetchProjectDataTables, 0);
  assert.equal(h.calls.renderApp, 1);
  assert.equal(h.state.selectedProjectId, null);
  assert.deepEqual(numbers(h.state), []);
  assert.deepEqual(Array.from(h.state.teamMembers), []);
  assert.deepEqual(Array.from(h.state.allTimeSegmentRows), []);
  assert.equal(h.calls.saveSharedProjectSelection, 0);
});

test("projet non géré : la liste garde les projets gérés, rien n'est chargé", async () => {
  const h = mount({ gate: gateFor(["200"], "100") });
  assert.equal(await h.api.performLoadData({}), false);
  assert.equal(h.calls.fetchProjectDataTables, 0);
  assert.deepEqual(numbers(h.state), ["200"]);
  assert.equal(h.state.selectedProjectId, null);
  assert.equal(h.calls.saveSharedProjectSelection, 0);
});

test("porte ouverte : seuls les projets gérés entrent dans l'état", async () => {
  const h = mount({ gate: gateFor(["200"], "200") });
  h.state.selectedProjectId = null;
  assert.equal(await h.api.performLoadData({}), true);
  assert.equal(h.calls.fetchProjectDataTables, 1);
  assert.deepEqual(numbers(h.state), ["200"]);
  assert.equal(h.state.selectedProjectId, 2);
});

test("porte fermée pendant un chargement : la réponse tardive n'affiche rien", async () => {
  const closed = gateFor(["200"], "100");
  const h = mount({
    gate: gateFor(["200"], "200"),
    onFetch: (api, setGate) => {
      setGate(closed);
      api.showClosedManagerGate(closed);
    },
  });
  assert.equal(await h.api.performLoadData({}), false);
  assert.equal(h.calls.renderApp, 1);
  assert.equal(h.state.selectedProjectId, null);
  assert.deepEqual(Array.from(h.state.teamMembers), []);
  assert.equal(h.calls.saveSharedProjectSelection, 0);
});

test("fermer la porte affiche le panneau avant de reconstruire la liste", () => {
  const closed = gateFor(["200"], "100");
  const h = mount({ gate: closed });
  h.api.showClosedManagerGate(closed);
  assert.deepEqual(h.order, ["renderManagerGate", "buildExpenseData", "setState", "renderApp"]);
  assert.deepEqual(h.calls.renderManagerGate, [closed]);
});

test("fermer la porte : si la reconstruction lève, le panneau est déjà affiché", () => {
  const closed = gateFor(["200"], "100");
  const h = mount({
    gate: closed,
    buildExpenseDataImpl: () => { throw new Error("reconstruction impossible"); },
  });
  assert.throws(() => h.api.showClosedManagerGate(closed), /reconstruction impossible/);
  assert.deepEqual(h.calls.renderManagerGate, [closed]);
});

test("fermer la porte sans liste de projets lue : liste vide", () => {
  const closed = gateFor(["200"], "100");
  const h = mount({ gate: closed });
  h.api.showClosedManagerGate(closed);
  assert.deepEqual(numbers(h.state), []);
  assert.equal(h.state.selectedProjectId, null);
});
