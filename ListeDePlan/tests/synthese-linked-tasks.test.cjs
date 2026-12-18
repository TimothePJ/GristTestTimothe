'use strict';

// Tâches Synthèse reliées à un document : la synchro ListePlan → Planning_Projet les réalise
// d'après la liste de plans, et la synchro des textes ne les renomme pas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const affichageSource = read('ListeDePlan', 'affichage.js');
const codificationSource = read('shared', 'document-codification-core.js');
const taskLinkSource = read('shared', 'synthese-task-link-core.js');
const realisationModuleUrl = pathToFileURL(
  path.join(root, 'gestion-depenses2', 'assets', 'js', 'utils', 'planningRealisation.js')
).href;

const PROJECT = 'HOTEL TEST';

function task(overrides = {}) {
  return {
    id: 11,
    NomProjet: PROJECT,
    Service: 'Synthese',
    ID2: '3200',
    Indice: 'A',
    Taches: 'PLAN COFFRAGE R+1',
    Type_doc: '',
    Zone: 'Z1',
    Groupe: 'R+1',
    Realise: 0,
    Date_Realise: null,
    ...overrides,
  };
}

function docRow(overrides = {}) {
  return {
    Nom_projet: PROJECT,
    Service: 'Synthese',
    NumeroDocument: '3200',
    Designation: 'Plan coffrage R+1',
    Type_document: 'COFFRAGE',
    Zone: 'Z1',
    Indice: 'A',
    DateDiffusion: '2026-12-16',
    ...overrides,
  };
}

async function makeContext({ planning, listePlan }) {
  const appliedActions = [];
  const tables = {
    ListePlan_NDC_COF: listePlan || [],
    Planning_Projet: planning || [],
    Projets2: [{ id: 7, Nom_de_projet: PROJECT, Avancement: null }],
  };
  const context = vm.createContext({
    console: { ...console, warn() {}, error: console.error },
    document: { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] },
    window: { GristServiceContext: { watchContextTables() {} }, setTimeout: () => 0 },
    grist: {
      docApi: {
        fetchTable: async (name) => JSON.parse(JSON.stringify(tables[name] || [])),
        applyUserActions: async (actions) => {
          appliedActions.push(...JSON.parse(JSON.stringify(actions)));
        },
      },
    },
  });
  vm.runInContext(codificationSource, context, { filename: 'document-codification-core.js' });
  vm.runInContext(taskLinkSource, context, { filename: 'synthese-task-link-core.js' });
  vm.runInContext(affichageSource, context, { filename: 'affichage.js' });
  context.__sharedHelpers = await import(realisationModuleUrl);
  vm.runInContext(
    'loadPlanningRealisationHelpers = async () => globalThis.__sharedHelpers || getLocalPlanningRealisationHelpers();',
    context
  );
  return { context, appliedActions };
}

async function runSync(input) {
  const { context, appliedActions } = await makeContext(input);
  await vm.runInContext('syncPlanningProjetIndicesFromListeDePlan()', context);
  return appliedActions.filter((action) => action[0] === 'UpdateRecord' && action[1] === 'Planning_Projet');
}

test('une tâche Synthèse reliée à un indice diffusé est réalisée à la date de diffusion', async () => {
  const actions = await runSync({ planning: [task()], listePlan: [docRow()] });
  assert.equal(actions.length, 1);
  assert.equal(actions[0][2], 11);
  assert.deepEqual(actions[0][3], { Realise: 100, Date_Realise: '2026-12-16' });
});

test('une tâche Synthèse déjà à jour ne produit aucune action', async () => {
  const actions = await runSync({
    planning: [task({ Realise: 100, Date_Realise: '2026-12-16' })],
    listePlan: [docRow()],
  });
  assert.equal(actions.length, 0);
});

test("une tâche Synthèse non reliée à un document n'est pas modifiée", async () => {
  const actions = await runSync({ planning: [task()], listePlan: [] });
  assert.equal(actions.length, 0);
});

test("un document d'un autre projet ne réalise pas la tâche", async () => {
  const actions = await runSync({
    planning: [task()],
    listePlan: [docRow({ Nom_projet: 'AUTRE PROJET' })],
  });
  assert.equal(actions.length, 0);
});

test('buildDocumentTextSyncActions ne propose rien pour une tâche Synthèse, même avec un type vide', async () => {
  const { context } = await makeContext({ planning: [task()] });
  context.__rows = [task()];
  const actions = vm.runInContext(
    `buildDocumentTextSyncActions({
      tableName: 'Planning_Projet', rows: __rows, updateFields: { ID2: '3300' }, cellIndex: 0,
      numeroColumn: 'ID2', projectColumn: 'NomProjet', typeColumn: 'Type_doc', zoneColumn: 'Zone',
      designationColumns: ['Taches'], numDocument: '3200', designation: 'PLAN COFFRAGE R+1',
      typeDocument: '', nomProjet: ${JSON.stringify(PROJECT)}, zone: 'Z1', service: 'Synthese',
      projectId: 7, warningLabel: 'Planning_Projet'
    })`,
    context
  );
  assert.equal(actions.length, 0);
});

test('buildDocumentTextSyncActions continue de proposer la mise à jour des lignes non Synthèse', async () => {
  const { context } = await makeContext({});
  context.__rows = [task({ id: 5, Service: 'Structure', Type_doc: 'COFFRAGE', ID2: 'C101', Taches: 'Voile' })];
  const actions = vm.runInContext(
    `buildDocumentTextSyncActions({
      tableName: 'Planning_Projet', rows: __rows, updateFields: { ID2: 'C102' }, cellIndex: 0,
      numeroColumn: 'ID2', projectColumn: 'NomProjet', typeColumn: 'Type_doc', zoneColumn: 'Zone',
      designationColumns: ['Taches'], numDocument: 'C101', designation: 'Voile',
      typeDocument: 'COFFRAGE', nomProjet: ${JSON.stringify(PROJECT)}, zone: 'Z1', service: 'Structure',
      projectId: 7, warningLabel: 'Planning_Projet'
    })`,
    context
  );
  assert.equal(actions.length, 1);
});

test('buildSyntheseNumberChangeActions : conflit de N° quel que soit le type', async () => {
  const { context } = await makeContext({});
  context.__rows = [
    docRow({ NumeroDocument: '3200', Type_document: 'COFFRAGE', id: 1 }),
    docRow({ NumeroDocument: ' 3300 ', Type_document: 'ARMATURE', id: 2 }),
  ];
  const conflict = vm.runInContext(
    `findSyntheseNumberConflict(__rows, { project: ${JSON.stringify(PROJECT)}, projectId: 7, service: 'Synthese', newNumber: '3300', excludeIds: [1] })`,
    context
  );
  assert.equal(conflict, true);
  const free = vm.runInContext(
    `findSyntheseNumberConflict(__rows, { project: ${JSON.stringify(PROJECT)}, projectId: 7, service: 'Synthese', newNumber: '3200', excludeIds: [1] })`,
    context
  );
  assert.equal(free, false);
});

test('buildSyntheseNumberChangeActions : tâches renommées et registre mis à jour', async () => {
  const raw = JSON.stringify({ v: 1, services: { Synthese: { documents: [{ number: '3200', zone: 'Z1', level: 'R+1', type: 'COFFRAGE' }] } } });
  const { context } = await makeContext({});
  context.__projets = [{ id: 7, Nom_de_projet: PROJECT, Codification: raw }, { id: 8, Nom_de_projet: 'AUTRE', Codification: raw }];
  context.__planning = [task()];
  const actions = vm.runInContext(
    `buildSyntheseNumberChangeActions({ planningRows: __planning, projectRows: __projets, project: ${JSON.stringify(PROJECT)}, projectId: 7, service: 'Synthese', oldNumber: '3200', newNumber: '3300' })`,
    context
  );
  assert.equal(actions.length, 2);
  assert.equal(actions[0][0], 'BulkUpdateRecord');
  assert.equal(actions[0][1], 'Planning_Projet');
  assert.equal(actions[1][0], 'UpdateRecord');
  assert.equal(actions[1][1], 'Projets2');
  assert.equal(actions[1][2], 7);
  const written = JSON.parse(actions[1][3].Codification);
  assert.equal(written.services.Synthese.documents[0].number, '3300');
});

test('buildSyntheseNumberChangeActions : pas d\'entrée au registre, aucune action Projets2', async () => {
  const raw = JSON.stringify({ v: 1, services: { Synthese: { documents: [{ number: '9999', zone: 'Z1', level: 'R+1', type: 'COFFRAGE' }] } } });
  const { context } = await makeContext({});
  context.__projets = [{ id: 7, Nom_de_projet: PROJECT, Codification: raw }];
  const actions = vm.runInContext(
    `buildSyntheseNumberChangeActions({ planningRows: [], projectRows: __projets, project: ${JSON.stringify(PROJECT)}, projectId: 7, service: 'Synthese', oldNumber: '3200', newNumber: '3300' })`,
    context
  );
  assert.equal(actions.length, 0);
});

test('buildSyntheseNumberChangeActions : Codification illisible, aucune action Projets2', async () => {
  const { context } = await makeContext({});
  context.__projets = [{ id: 7, Nom_de_projet: PROJECT, Codification: '{pas du json' }];
  context.__planning = [task()];
  const actions = vm.runInContext(
    `buildSyntheseNumberChangeActions({ planningRows: __planning, projectRows: __projets, project: ${JSON.stringify(PROJECT)}, projectId: 7, service: 'Synthese', oldNumber: '3200', newNumber: '3300' })`,
    context
  );
  assert.equal(actions.length, 1);
  assert.equal(actions[0][1], 'Planning_Projet');
});
