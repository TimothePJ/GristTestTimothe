// Droits par projet : MS Project les lit dans le module commun (tables Team et ProjectTeam),
// comme les autres widgets, au lieu de tenir sa propre règle.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "assets", "js", "services", "projectAccess.js")
).href;

const load = () => import(moduleUrl);

const ERA = { id: 3, ids: [3], number: "252035", name: "ERA QUAI D'ORSAY", names: ["ERA QUAI D'ORSAY"] };
const VENTADOUR = { id: 4, ids: [4], number: "262021", name: "VENTADOUR", names: ["VENTADOUR"] };

// Module commun factice : l'état qu'il publie, et ses abonnés.
function createContext(initialState) {
  let state = initialState;
  const listeners = new Set();
  return {
    async whenReady() { return state; },
    getState() { return state; },
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    publish(nextState) {
      state = nextState;
      listeners.forEach((listener) => listener(state));
    },
  };
}

test("les droits viennent du module commun : projets autorisés et rôle d'administrateur", async () => {
  const { readProjectAccess } = await load();
  const context = createContext({ allowedProjects: [ERA], isAdmin: false, error: null });

  const access = await readProjectAccess(context);

  assert.deepEqual(access, { projects: [ERA], isAdmin: false, error: "" });
});

test("un utilisateur absent de Team n'a aucun projet, et la raison est rapportée", async () => {
  const { readProjectAccess } = await load();
  const context = createContext({
    allowedProjects: [],
    isAdmin: false,
    error: new Error("Utilisateur courant introuvable dans Team (colonne Moi)."),
  });

  const access = await readProjectAccess(context);

  assert.deepEqual(access.projects, []);
  assert.equal(access.error, "Utilisateur courant introuvable dans Team (colonne Moi).");
});

test("sans module commun, personne n'a de projet", async () => {
  const { readProjectAccess } = await load();

  const access = await readProjectAccess(null);

  assert.deepEqual(access.projects, []);
  assert.equal(access.isAdmin, false);
  assert.match(access.error, /droits/);
});

test("un changement de droits prévient le widget", async () => {
  const { readProjectAccess, watchProjectAccess } = await load();
  const context = createContext({ allowedProjects: [ERA], isAdmin: false, error: null });
  const initial = await readProjectAccess(context);
  const received = [];

  watchProjectAccess((access) => received.push(access.projects.map((project) => project.name)), {
    context,
    initial,
  });
  context.publish({ allowedProjects: [ERA, VENTADOUR], isAdmin: false, error: null });

  assert.deepEqual(received, [["ERA QUAI D'ORSAY", "VENTADOUR"]]);
});

test("une relecture des droits sans changement ne prévient personne", async () => {
  const { readProjectAccess, watchProjectAccess } = await load();
  const context = createContext({ allowedProjects: [ERA], isAdmin: false, error: null });
  const initial = await readProjectAccess(context);
  let calls = 0;

  watchProjectAccess(() => { calls += 1; }, { context, initial });
  context.publish({ allowedProjects: [{ ...ERA }], isAdmin: false, error: null });

  assert.equal(calls, 0);
});

test("devenir administrateur est un changement de droits", async () => {
  const { readProjectAccess, watchProjectAccess } = await load();
  const context = createContext({ allowedProjects: [ERA], isAdmin: false, error: null });
  const initial = await readProjectAccess(context);
  const received = [];

  watchProjectAccess((access) => received.push(access.isAdmin), { context, initial });
  context.publish({ allowedProjects: [ERA], isAdmin: true, error: null });

  assert.deepEqual(received, [true]);
});

// Module commun factice : les tables qu'on lui demande de suivre, et de quoi annoncer qu'une
// d'elles a changé.
function createWatchingContext() {
  const watchers = [];
  return {
    watchers,
    watchContextTables(tableNames, callback, options = {}) {
      const watcher = { tableNames, callback, options, stopped: false };
      watchers.push(watcher);
      return () => { watcher.stopped = true; };
    },
  };
}

test("le catalogue des plannings est suivi par le module commun : un changement prévient le widget", async () => {
  const { watchPlanningCatalog } = await load();
  const context = createWatchingContext();
  let calls = 0;

  watchPlanningCatalog(() => { calls += 1; }, { context, tableName: "MsProjectNom" });

  assert.deepEqual(context.watchers.map((watcher) => watcher.tableNames), [["MsProjectNom"]]);
  assert.equal(calls, 0, "rien n'a encore changé");
  context.watchers[0].callback({ tables: ["MsProjectNom"] });
  assert.equal(calls, 1);
});

// Grist ne signale que les changements de la table sur laquelle le widget est posé (souvent
// celle des tâches). Un import fait ailleurs la modifie : c'est l'occasion de relire le
// catalogue, quelle que soit cette table.
test("tout signal de Grist fait relire le catalogue, quelle que soit la table du widget", async () => {
  const { watchPlanningCatalog } = await load();
  const context = createWatchingContext();

  watchPlanningCatalog(() => {}, { context, tableName: "MsProjectNom" });

  assert.equal(context.watchers[0].options.acceptAnyNativeTableSignal, true);
});

test("arrêter le suivi du catalogue arrête celui du module commun", async () => {
  const { watchPlanningCatalog } = await load();
  const context = createWatchingContext();

  const stop = watchPlanningCatalog(() => {}, { context, tableName: "MsProjectNom" });
  stop();

  assert.equal(context.watchers[0].stopped, true);
});

test("sans module commun ou sans nom de table, le suivi du catalogue ne fait rien", async () => {
  const { watchPlanningCatalog } = await load();
  const context = createWatchingContext();

  assert.doesNotThrow(() => watchPlanningCatalog(() => {}, { context: null, tableName: "MsProjectNom" })());
  assert.doesNotThrow(() => watchPlanningCatalog(() => {}, { context, tableName: "" })());
  assert.equal(context.watchers.length, 0);
});
