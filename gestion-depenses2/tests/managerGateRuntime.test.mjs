// Porte du suivi des dépenses : les comportements EXÉCUTÉS.
//
// managerGateWiring.test.mjs lit le texte de main.js ; ici on lance le vrai code.
// Même technique que chargePlanMonthLoadBar.test.mjs : `main.js` n'est pas
// importable sous Node, on extrait le TEXTE RÉEL des fonctions et on l'exécute
// dans un `vm`. Les dépendances pures (resolveManagerGate, describeManagerGate,
// filterManagedProjectRows, buildExpenseData) sont les vraies ; seuls le runtime,
// le DOM et l'état sont bouchonnés. Si une fonction disparaît, l'extraction échoue.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { APP_CONFIG } from "../assets/js/config.js";
import { buildExpenseData } from "../assets/js/services/projectService.js";
import {
  describeManagerGate,
  filterManagedProjectRows,
  resolveManagerGate,
} from "../assets/js/utils/managerAccess.js";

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

function run(sandbox, parts) {
  const context = vm.createContext(sandbox);
  vm.runInContext(parts.join("\n\n"), context, { filename: "main.js (extrait porte)" });
  return context.__api;
}

const gateFor = (managed, current) => resolveManagerGate({
  ready: true,
  error: null,
  teamRow: { id: 1 },
  managedProjects: managed.map((number) => ({ number, name: "" })),
  currentProject: current ? { number: current, name: "" } : null,
});
// Laisse passer les `.then` en attente (résolution des absences).
const flush = () => new Promise((resolve) => setImmediate(resolve));

// --- 1 et 2 : les surveillances suivent la porte -----------------------------

// failingStops : rangs des surveillances dont la fonction d'arrêt lève.
function mountWatches({ failingStops = [] } = {}) {
  const watches = [];
  const timeOutLookups = [];
  const errors = [];
  const sandbox = {
    // Les échecs simulés sont journalisés : on les relève au lieu de les afficher.
    console: failingStops.length ? { error: (...args) => errors.push(args) } : console,
    APP_CONFIG,
    window: {
      GristServiceContext: {
        // Chaque surveillance reçoit sa propre fonction d'arrêt espionne.
        watchContextTables: (tableNames) => {
          const watch = { tables: Array.from(tableNames), stops: 0 };
          const rank = watches.length;
          watches.push(watch);
          return () => {
            watch.stops += 1;
            if (failingStops.includes(rank)) throw new Error(`arrêt ${rank} impossible`);
          };
        },
      },
    },
    // Identifiant de la table des absences : promesse résolue à la main.
    resolveTimeOutTableId: () => new Promise((resolve) => { timeOutLookups.push(resolve); }),
    cachedProjectRows: null,
    getSelectedProject: () => null,
    loadData: async () => true,
  };
  const api = run(sandbox, [
    "let expenseDataRefreshBound = false;",
    "let expenseDataRefreshUnsubscribers = [];",
    "let expenseDataRefreshBindToken = 0;",
    "let avancementRefreshStop = null;",
    "let avancementRefreshKey = null;",
    extractFunction("bindExpenseDataRefresh"),
    extractFunction("unbindExpenseDataRefresh"),
    extractFunction("stopAvancementRefresh"),
    "globalThis.__api = { bindExpenseDataRefresh, unbindExpenseDataRefresh };",
  ]);
  return { api, watches, timeOutLookups, errors };
}
const stopCounts = (watches) => watches.map((watch) => watch.stops);

test("les surveillances suivent la porte : posées une fois, toutes arrêtées, reposées à neuf", async () => {
  const h = mountWatches();
  h.api.bindExpenseDataRefresh();
  assert.equal(h.watches.length, 1, "la surveillance principale est posée tout de suite");
  assert.ok(h.watches[0].tables.includes(APP_CONFIG.grist.tables.budget));
  assert.ok(h.watches[0].tables.includes(APP_CONFIG.grist.tables.timeSegment));

  h.api.bindExpenseDataRefresh();
  assert.equal(h.watches.length, 1, "poser deux fois ne double rien");
  assert.equal(h.timeOutLookups.length, 1);

  h.timeOutLookups[0]("Time_Out");
  await flush();
  assert.equal(h.watches.length, 2, "les absences sont surveillées une fois leur table résolue");
  assert.deepEqual(h.watches[1].tables, ["Time_Out"]);

  h.api.unbindExpenseDataRefresh();
  assert.deepEqual(stopCounts(h.watches), [1, 1], "chaque surveillance est arrêtée une fois");
  h.api.unbindExpenseDataRefresh();
  assert.deepEqual(stopCounts(h.watches), [1, 1], "retirer deux fois n'arrête rien de plus");

  h.api.bindExpenseDataRefresh();
  assert.equal(h.watches.length, 3, "rouvrir pose une nouvelle surveillance principale");
  h.timeOutLookups[1]("Time_Out");
  await flush();
  assert.equal(h.watches.length, 4);
  assert.deepEqual(stopCounts(h.watches), [1, 1, 0, 0]);
});

test("absences résolues après la fermeture : plus aucune surveillance n'est posée", async () => {
  const h = mountWatches();
  h.api.bindExpenseDataRefresh();
  h.api.unbindExpenseDataRefresh();
  assert.equal(h.watches[0].stops, 1, "la surveillance principale est arrêtée");

  h.timeOutLookups[0]("Time_Out");
  await flush();
  assert.equal(h.watches.length, 1, "rien n'est posé après la fermeture");
});

test("fermer puis rouvrir vite : l'ancienne résolution des absences ne double pas la surveillance", async () => {
  const h = mountWatches();
  h.api.bindExpenseDataRefresh();
  h.api.unbindExpenseDataRefresh();
  h.api.bindExpenseDataRefresh();

  h.timeOutLookups[0]("Time_Out");
  await flush();
  assert.equal(h.watches.length, 2, "la résolution de la pose fermée est ignorée");

  h.timeOutLookups[1]("Time_Out");
  await flush();
  assert.equal(h.watches.length, 3);
  assert.deepEqual(h.watches[2].tables, ["Time_Out"]);
  assert.deepEqual(stopCounts(h.watches), [1, 0, 0]);
});

test("une fonction d'arrêt qui lève n'empêche pas d'arrêter les autres ni de reposer à neuf", async () => {
  // Rang 0 : la surveillance principale, posée et arrêtée la première.
  const h = mountWatches({ failingStops: [0] });
  h.api.bindExpenseDataRefresh();
  h.timeOutLookups[0]("Time_Out");
  await flush();
  assert.equal(h.watches.length, 2);

  assert.doesNotThrow(() => h.api.unbindExpenseDataRefresh());
  assert.deepEqual(stopCounts(h.watches), [1, 1], "l'arrêt des absences a eu lieu malgré l'échec");
  assert.equal(h.errors.length, 1);
  assert.equal(h.errors[0].at(-1).message, "arrêt 0 impossible");

  h.api.unbindExpenseDataRefresh();
  assert.deepEqual(stopCounts(h.watches), [1, 1], "la liste a été vidée");

  h.api.bindExpenseDataRefresh();
  assert.equal(h.watches.length, 3, "une nouvelle surveillance principale est posée");
  h.timeOutLookups[1]("Time_Out");
  await flush();
  assert.equal(h.watches.length, 4);
  assert.deepEqual(stopCounts(h.watches), [1, 1, 0, 0]);
});

// --- 3 : le panneau -----------------------------------------------------------

const element = (hidden) => ({ hidden, style: { display: hidden ? "none" : "" } });

function assertShown(el, label) {
  assert.equal(el.hidden, false, `${label} : attribut hidden`);
  assert.equal(el.style.display, "", `${label} : style en ligne`);
}

function assertHidden(el, label) {
  assert.equal(el.hidden, true, `${label} : attribut hidden`);
  assert.equal(el.style.display, "none", `${label} : style en ligne`);
}

// Style en ligne minimal : garde la valeur ET la priorité de chaque propriété.
function inlineStyle() {
  const properties = new Map();
  return {
    properties,
    setProperty: (name, value, priority = "") => properties.set(name, { value, priority }),
    removeProperty: (name) => { properties.delete(name); },
  };
}

// serviceControl : l'élément que le runtime monte dans l'en-tête (ou null s'il
// ne l'a pas encore créé).
function mountPanel({ startClosed = false, budgetOpen = false, editingSegment = null, serviceControl = null } = {}) {
  const calls = { resetEditBudgetForm: 0, resetEditChargePlanForm: 0, closePlanningAlertsPopup: 0 };
  const closedModals = [];
  const lookups = [];
  const dom = {
    managerAccessGate: element(!startClosed),
    managerAccessGateTitle: { textContent: startClosed ? "ancien titre" : "" },
    managerAccessGateMessage: { textContent: startClosed ? "ancien message" : "" },
    mainContainer: element(startClosed),
    projectSelection: element(startClosed),
    editBudgetModal: { hidden: !budgetOpen },
    editSegmentModal: { id: "edit-segment-modal" },
  };
  const sandbox = {
    dom,
    document: {
      getElementById: (id) => {
        lookups.push(id);
        return id === "grist-service-context-control" ? serviceControl : null;
      },
    },
    describeManagerGate,
    editingChargePlanSegment: editingSegment,
    closeModal: (modal) => { closedModals.push(modal); },
    resetEditBudgetForm: () => { calls.resetEditBudgetForm += 1; },
    resetEditChargePlanForm: () => { calls.resetEditChargePlanForm += 1; },
    closePlanningAlertsPopup: () => { calls.closePlanningAlertsPopup += 1; },
  };
  const api = run(sandbox, [
    extractFunction("setGateHidden"),
    extractFunction("setServiceContextControlHidden"),
    extractFunction("renderManagerGate"),
    "globalThis.__api = { renderManagerGate };",
  ]);
  return { render: api.renderManagerGate, dom, calls, closedModals, lookups };
}

test("panneau, aucun projet géré : contenu et sélecteur masqués", () => {
  const h = mountPanel();
  h.render(gateFor([], "100"));
  assertShown(h.dom.managerAccessGate, "panneau");
  assert.equal(h.dom.managerAccessGateTitle.textContent, "Accès réservé");
  assert.equal(
    h.dom.managerAccessGateMessage.textContent,
    "Le suivi des dépenses est réservé aux responsables de projet et aux administrateurs."
  );
  assertHidden(h.dom.mainContainer, "bloc principal");
  assertHidden(h.dom.projectSelection, "sélecteur de projet");
});

test("panneau, projet non géré : contenu masqué, sélecteur proposé", () => {
  const h = mountPanel();
  h.render(gateFor(["200"], "100"));
  assertShown(h.dom.managerAccessGate, "panneau");
  assert.equal(
    h.dom.managerAccessGateMessage.textContent,
    "Vous n'êtes pas responsable du projet 100. Choisissez l'un de vos projets dans la liste."
  );
  assertHidden(h.dom.mainContainer, "bloc principal");
  assertShown(h.dom.projectSelection, "sélecteur de projet");
});

test("panneau, porte ouverte : panneau masqué et vidé, contenu et sélecteur visibles", () => {
  const h = mountPanel({ startClosed: true, budgetOpen: true, editingSegment: { projectId: 2 } });
  h.render(gateFor(["200"], "200"));
  assertHidden(h.dom.managerAccessGate, "panneau");
  assert.equal(h.dom.managerAccessGateTitle.textContent, "");
  assert.equal(h.dom.managerAccessGateMessage.textContent, "");
  assertShown(h.dom.mainContainer, "bloc principal");
  assertShown(h.dom.projectSelection, "sélecteur de projet");
  assert.deepEqual(h.calls, { resetEditBudgetForm: 0, resetEditChargePlanForm: 0, closePlanningAlertsPopup: 0 });
});

test("porte fermée : les fenêtres ouvertes sont refermées", () => {
  const h = mountPanel({ budgetOpen: true, editingSegment: { projectId: 2 } });
  h.render(gateFor(["200"], "100"));
  assert.deepEqual(h.calls, { resetEditBudgetForm: 1, resetEditChargePlanForm: 1, closePlanningAlertsPopup: 1 });
});

test("porte fermée sans fenêtre ouverte : rien n'est réinitialisé", () => {
  const h = mountPanel();
  h.render(gateFor([], "100"));
  assert.equal(h.calls.resetEditBudgetForm, 0);
  assert.equal(h.calls.resetEditChargePlanForm, 0);
});

// resetEditChargePlanForm ne ferme pas la fenêtre segment pendant un
// enregistrement : la porte la ferme elle-même, sans condition.
test("porte fermée : la fenêtre segment est fermée même sans segment en cours", () => {
  const h = mountPanel();
  h.render(gateFor(["200"], "100"));
  assert.deepEqual(h.closedModals, [h.dom.editSegmentModal]);
});

test("porte ouverte : la fenêtre segment n'est pas touchée", () => {
  const h = mountPanel({ startClosed: true });
  h.render(gateFor(["200"], "200"));
  assert.deepEqual(h.closedModals, []);
});

test("le sélecteur de service du runtime est masqué porte fermée, rendu porte ouverte", () => {
  const control = { style: inlineStyle() };
  const h = mountPanel({ serviceControl: control });
  h.render(gateFor([], "100"));
  assert.deepEqual(control.style.properties.get("display"), { value: "none", priority: "important" });
  h.render(gateFor(["200"], "200"));
  assert.equal(control.style.properties.has("display"), false);
  assert.ok(h.lookups.every((id) => id === "grist-service-context-control"));
  assert.equal(h.lookups.length, 2, "cherché à chaque rendu");
});

test("sélecteur de service pas encore créé : aucun rendu ne lève", () => {
  const h = mountPanel();
  assert.doesNotThrow(() => h.render(gateFor([], "100")));
  assert.doesNotThrow(() => h.render(gateFor(["200"], "200")));
});

// --- 4 : le démarrage ---------------------------------------------------------

const PROJECT_ROWS = [
  { id: 1, Numero_de_projet: "100", Nom_de_projet: "Alpha" },
  { id: 2, Numero_de_projet: "200", Nom_de_projet: "Beta" },
];

// fetchError : la lecture de Projets2 échoue avec cette erreur.
function mountStartup({ gate, sharedProjectId = null, fetchError = null }) {
  const order = [];
  const calls = {
    showClosedManagerGate: [],
    loadData: 0,
    fetchProjectDataTables: 0,
    saveSharedProjectSelection: 0,
    markReady: 0,
    renderApp: 0,
  };
  const state = { selectedProjectId: null, projects: [] };
  const sandbox = {
    console,
    state,
    window: {
      GristServiceContext: {
        // Noté à la résolution : prouve que le démarrage attend le runtime.
        whenReady: () => new Promise((resolve) => {
          setImmediate(() => { order.push("whenReady"); resolve(); });
        }),
      },
    },
    localStorage: { getItem: () => sharedProjectId },
    buildExpenseData,
    filterManagedProjectRows,
    setState: (patch) => Object.assign(state, patch),
    fetchProjectsForDropdown: async () => {
      order.push("fetchProjectsForDropdown");
      if (fetchError) throw fetchError;
      return PROJECT_ROWS;
    },
    fetchProjectDataTables: async () => { calls.fetchProjectDataTables += 1; return {}; },
    evaluateManagerGate: () => { order.push("evaluateManagerGate"); return gate; },
    managerGateController: { markReady: () => { order.push("markReady"); calls.markReady += 1; } },
    showClosedManagerGate: (shown) => { order.push("showClosedManagerGate"); calls.showClosedManagerGate.push(shown); },
    loadData: async () => { calls.loadData += 1; return true; },
    findProjectBySharedSelection: () => null,
    readSharedProjectSelection: () => "",
    saveSharedProjectSelection: () => { calls.saveSharedProjectSelection += 1; },
    syncStateToProjectStart: () => {},
    renderApp: () => { order.push("renderApp"); calls.renderApp += 1; },
  };
  const api = run(sandbox, [
    "let cachedProjectRows = null;",
    extractFunction("initProjectDropdown"),
    "globalThis.__api = { initProjectDropdown };",
  ]);
  return { start: api.initProjectDropdown, state, calls, order };
}

test("démarrage porte fermée : le panneau, et rien n'est chargé ni sélectionné", async () => {
  // Projet partagé mémorisé = 200, géré : sans la sortie anticipée, le démarrage
  // le sélectionnerait et chargerait ses données.
  const closed = gateFor(["200"], "100");
  const h = mountStartup({ gate: closed, sharedProjectId: "2" });
  await h.start();
  assert.deepEqual(h.order, [
    "whenReady",
    "fetchProjectsForDropdown",
    "evaluateManagerGate",
    "markReady",
    "showClosedManagerGate",
  ]);
  assert.equal(h.calls.showClosedManagerGate.length, 1);
  assert.equal(h.calls.showClosedManagerGate[0], closed);
  assert.equal(h.calls.markReady, 1);
  assert.equal(h.calls.loadData, 0);
  assert.equal(h.calls.fetchProjectDataTables, 0);
  assert.equal(h.calls.saveSharedProjectSelection, 0);
});

test("démarrage porte ouverte : la liste ne contient que les projets gérés", async () => {
  const h = mountStartup({ gate: gateFor(["200"], "200") });
  await h.start();
  assert.deepEqual(Array.from(h.state.projects, (project) => project.projectNumber), ["200"]);
  assert.equal(h.calls.showClosedManagerGate.length, 0);
  assert.equal(h.calls.markReady, 1);
});

// Projets2 illisible : sans évaluation de la porte, la page resterait vide et
// sourde à tout changement de contexte jusqu'au rechargement.
test("démarrage, lecture de Projets2 en échec, porte fermée : panneau, porte prête, erreur relancée", async () => {
  const readError = new Error("Projets2 illisible");
  const closed = gateFor([], "100");
  const h = mountStartup({ gate: closed, fetchError: readError });
  await assert.rejects(h.start(), (error) => error === readError);
  assert.deepEqual(h.order, [
    "whenReady",
    "fetchProjectsForDropdown",
    "evaluateManagerGate",
    "markReady",
    "showClosedManagerGate",
  ]);
  assert.equal(h.calls.showClosedManagerGate.length, 1);
  assert.equal(h.calls.showClosedManagerGate[0], closed);
  assert.equal(h.calls.markReady, 1);
  assert.equal(h.calls.loadData, 0);
  assert.equal(h.calls.fetchProjectDataTables, 0);
  assert.equal(h.calls.renderApp, 0);
});

test("démarrage, lecture de Projets2 en échec, porte ouverte : porte prête, rien chargé, erreur relancée", async () => {
  const readError = new Error("Projets2 illisible");
  const h = mountStartup({ gate: gateFor(["200"], "200"), fetchError: readError });
  await assert.rejects(h.start(), (error) => error === readError);
  assert.equal(h.calls.markReady, 1);
  assert.equal(h.calls.showClosedManagerGate.length, 0);
  assert.equal(h.calls.loadData, 0);
  assert.equal(h.calls.fetchProjectDataTables, 0);
  assert.equal(h.calls.saveSharedProjectSelection, 0);
});

// --- 5 : le focus ne change pas le projet partagé porte fermée --------------

// Porte fermée « projet non géré » : la liste ne contient que les projets gérés.
// Le projet partagé (id 1, numéro 100, non géré) porte le même nom affiché que
// le projet géré 200 : la recherche par nom le retrouverait.
function mountActivation(gate) {
  const calls = { handleProjectSelectionChange: 0, loadData: 0, renderAppPreservingScroll: 0 };
  const dom = { projectSelect: { value: "" } };
  const state = {
    projects: [{ id: 2, name: "Alpha", projectNumber: "200" }],
    selectedProjectId: null,
  };
  const storage = new Map([
    ["grist.selected-project-id", "1"],
    [APP_CONFIG.sharedProjectStorageKey, "Alpha"],
  ]);
  const sandbox = {
    console,
    APP_CONFIG,
    dom,
    state,
    localStorage: { getItem: (key) => (storage.has(key) ? storage.get(key) : null) },
    getManagerGate: () => gate,
    handleProjectSelectionChange: async () => { calls.handleProjectSelectionChange += 1; },
    loadData: async () => { calls.loadData += 1; return true; },
    renderAppPreservingScroll: () => { calls.renderAppPreservingScroll += 1; },
  };
  const api = run(sandbox, [
    "let projectActivationRefreshPromise = null;",
    "let expenseDataReady = false;",
    "let expenseDataLoadingPromise = null;",
    extractFunction("readSharedProjectSelection"),
    extractFunction("normalizeSharedProjectKey"),
    extractFunction("findProjectBySharedSelection"),
    extractFunction("findSharedProjectForActivation"),
    extractFunction("reconcileProjectOnWidgetActivation"),
    "globalThis.__api = { reconcileProjectOnWidgetActivation, findSharedProjectForActivation };",
  ]);
  return { api, dom, calls };
}

test("focus porte fermée : le projet partagé n'est pas remplacé par un homonyme géré", async () => {
  const h = mountActivation(gateFor(["200"], "100"));
  assert.equal(h.api.findSharedProjectForActivation()?.id, 2, "sans la porte, l'homonyme serait choisi");
  assert.equal(await h.api.reconcileProjectOnWidgetActivation(), false);
  assert.equal(h.calls.handleProjectSelectionChange, 0);
  assert.equal(h.dom.projectSelect.value, "");
  assert.equal(h.calls.loadData, 0);
});

test("focus porte ouverte : le projet partagé est réconcilié comme avant", async () => {
  const h = mountActivation(gateFor(["200"], "200"));
  assert.equal(await h.api.reconcileProjectOnWidgetActivation(), true);
  assert.equal(h.calls.handleProjectSelectionChange, 1);
  assert.equal(h.dom.projectSelect.value, "2");
});

// --- 5 bis : une réouverture dont le chargement échoue -----------------------

function mountReopen({ loadError = null } = {}) {
  const order = [];
  const loads = [];
  const sandbox = {
    console: { error: (...args) => order.push(["console.error", args.at(-1)]) },
    loadData: async (options) => {
      loads.push(options);
      order.push("loadData");
      if (loadError) throw loadError;
      return true;
    },
    managerGateController: { invalidate: () => order.push("invalidate") },
    renderApp: () => order.push("renderApp"),
  };
  const api = run(sandbox, [
    extractFunction("reopenManagerGate"),
    "globalThis.__api = { reopenManagerGate };",
  ]);
  return { reopen: api.reopenManagerGate, order, loads };
}

test("réouverture en échec : la porte oublie son empreinte et l'écran est redessiné", async () => {
  const loadError = new Error("lecture impossible");
  const h = mountReopen({ loadError });
  await h.reopen(gateFor(["200"], "200"));
  assert.deepEqual(h.loads.map((options) => ({ ...options })), [{ preferredProjectNumber: "200", refreshProjects: true }]);
  assert.deepEqual(h.order, ["loadData", ["console.error", loadError], "invalidate", "renderApp"]);
});

test("réouverture réussie : ni invalidate ni rendu de plus", async () => {
  const h = mountReopen();
  await h.reopen(gateFor(["200"], "200"));
  assert.deepEqual(h.order, ["loadData"]);
});

// --- 6 : l'abonnement au runtime ---------------------------------------------

function mountSubscription(serviceContext) {
  const calls = { handleContextChange: 0 };
  const sandbox = {
    window: { GristServiceContext: serviceContext },
    managerGateController: { handleContextChange: () => { calls.handleContextChange += 1; } },
  };
  const api = run(sandbox, [
    "let managerGateRefreshBound = false;",
    extractFunction("bindManagerGateRefresh"),
    "globalThis.__api = { bindManagerGateRefresh };",
  ]);
  return { bind: api.bindManagerGateRefresh, calls };
}

test("la porte s'abonne une seule fois au runtime et transmet chaque changement", () => {
  const listeners = [];
  const h = mountSubscription({ subscribe: (listener) => { listeners.push(listener); return () => {}; } });
  h.bind();
  h.bind();
  assert.equal(listeners.length, 1, "un seul abonnement");
  assert.equal(h.calls.handleContextChange, 0);
  listeners[0]({ ready: true });
  assert.equal(h.calls.handleContextChange, 1);
});

test("sans runtime, l'abonnement ne lève pas d'erreur", () => {
  const h = mountSubscription(undefined);
  assert.doesNotThrow(() => h.bind());
  assert.equal(h.calls.handleContextChange, 0);
});
