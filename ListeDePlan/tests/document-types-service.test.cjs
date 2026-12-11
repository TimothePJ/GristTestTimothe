'use strict';

// Clic droit « Modifier le type » de ListeDePlan selon le service affiché : types
// proposés (base du service, types des documents, Projets2.TypeDoc hors Synthese)
// et réécriture de Projets2.TypeDoc après un changement de type.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const documentTypes = require('../../shared/document-types-core.js');

const contextMenuSource = fs.readFileSync(path.join(__dirname, '..', 'contextMenu.js'), 'utf8');

const LISTE_PLAN = {
  id: [1, 2],
  Nom_projet: ['HOTEL DIEU', 'HOTEL DIEU'],
  NumeroDocument: ['101', '201'],
  Designation: ['DALLE R+1', 'RESEAUX R+1'],
  Type_document: ['COFFRAGE', 'PLAN DE PHASAGE'],
  Service: ['Structure', 'Synthese'],
};
const PROJETS = {
  id: [7],
  Nom_de_projet: ['HOTEL DIEU'],
  Numero_de_projet: ['250001'],
  TypeDoc: ['SUPERPOSITION'],
};
const SCHEMA_TABLES = { id: [1, 2], tableId: ['ListePlan_NDC_COF', 'Projets2'] };
const SCHEMA_COLUMNS = {
  id: [11, 12, 13, 14, 15, 16, 21],
  parentId: [1, 1, 1, 1, 1, 1, 2],
  colId: ['Nom_projet', 'NumeroDocument', 'Designation', 'Type_document', 'Service', 'Zone', 'TypeDoc'],
  isFormula: [false, false, false, false, false, false, false],
  formula: ['', '', '', '', '', '', ''],
};

function load(service, records = []) {
  const tables = {
    _grist_Tables: SCHEMA_TABLES,
    _grist_Tables_column: SCHEMA_COLUMNS,
    ListePlan_NDC_COF: LISTE_PLAN,
    Projets2: PROJETS,
  };
  const context = vm.createContext({
    console,
    document: { addEventListener() {} },
    window: {
      GristDocumentTypes: documentTypes,
      GristServiceContext: { getState: () => ({ selectedService: service }) },
      records,
    },
    grist: {
      docApi: {
        fetchTable: async (name) => {
          if (!tables[name]) throw new Error(`table ${name} absente`);
          return structuredClone(tables[name]);
        },
      },
    },
  });
  vm.runInContext(contextMenuSource, context, { filename: 'contextMenu.js' });
  return context;
}

test('en Synthese : base Synthese et types des documents, sans Projets2.TypeDoc', async () => {
  const menu = load('Synthese', [{ Nom_projet: 'HOTEL DIEU', Type_document: 'PLAN DE PHASAGE' }]);
  assert.deepEqual([...(await menu.collectContextMenuKnownTypes('HOTEL DIEU'))], [
    'FONDS DE PLAN',
    'PLAN DE PHASAGE',
    'PLAN DE RESEAUX',
    'PLAN DE RESERVATIONS',
    'PLAN DE TERMINAUX',
  ]);
});

test('en Structure : base Structure, types des documents et Projets2.TypeDoc', async () => {
  const menu = load('Structure', [{ Nom_projet: 'HOTEL DIEU', Type_document: 'COFFRAGE' }]);
  assert.deepEqual([...(await menu.collectContextMenuKnownTypes('HOTEL DIEU'))], [
    'ARMATURES',
    'COFFRAGE',
    'COUPES',
    'DÉMOLITION',
    'NDC',
    'SUPERPOSITION',
  ]);
});

const STRUCTURE_DOCUMENT = {
  nomProjet: 'HOTEL DIEU',
  numDocument: '101',
  designation: 'DALLE R+1',
  typeDocument: 'COFFRAGE',
};
const SYNTHESE_DOCUMENT = {
  nomProjet: 'HOTEL DIEU',
  numDocument: '201',
  designation: 'RESEAUX R+1',
  typeDocument: 'PLAN DE PHASAGE',
};

test('en Structure, TypeDoc est recalcule sans les documents de la Synthese', async () => {
  const menu = load('Structure');
  const actions = await menu.buildDocumentTypeUpdateActions(STRUCTURE_DOCUMENT, 'CARNET');
  assert.deepEqual(JSON.parse(JSON.stringify(actions)), [
    ['UpdateRecord', 'ListePlan_NDC_COF', 1, { Type_document: 'CARNET' }],
    ['UpdateRecord', 'Projets2', 7, { TypeDoc: 'CARNET' }],
  ]);
});

test('en Synthese, un changement de type ne touche pas Projets2.TypeDoc', async () => {
  const menu = load('Synthese');
  const actions = await menu.buildDocumentTypeUpdateActions(SYNTHESE_DOCUMENT, 'FONDS DE PLAN');
  assert.deepEqual(JSON.parse(JSON.stringify(actions)), [
    ['UpdateRecord', 'ListePlan_NDC_COF', 2, { Type_document: 'FONDS DE PLAN' }],
  ]);
});
