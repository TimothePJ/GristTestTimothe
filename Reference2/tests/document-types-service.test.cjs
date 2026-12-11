'use strict';

// Liste des types proposés par Reference2 selon le service affiché : base du
// service, types saisis à la main (Projets2.TypeDoc hors Synthese), types des
// documents du service.

const test = require('node:test');
const assert = require('node:assert/strict');
const documentTypes = require('../../shared/document-types-core.js');
const { extractFunction, loadLegacyFunctions } = require('./legacy-source.cjs');

const FUNCTION_NAMES = [
  '_norm',
  'normalizeTypeDocument',
  'getReferenceDocumentTypeService',
  'getReferenceBaseDocumentTypes',
  'getReferenceDefaultDocumentType',
  'referenceServiceStoresProjectTypeDoc',
  'isDefaultDocumentType',
  'parseProjectTypeDocValue',
  'serializeProjectTypeDocValue',
  'getMatchingProjectRowIndexes',
  'collectProjectCustomDocumentTypes',
  'collectProjectDocumentTypes',
];

const PROJETS = {
  id: [7],
  Nom_de_projet: ['HOTEL DIEU'],
  Numero_de_projet: ['250001'],
  TypeDoc: ['PLAN DE RESEAUX; SUPERPOSITION'],
};

function load(service, records = []) {
  const globals = {
    window: {
      GristDocumentTypes: documentTypes,
      GristServiceContext: {
        getState: () => ({ selectedService: service }),
        getCurrentProject: () => null,
      },
    },
    records,
    projetsTableCache: PROJETS,
  };
  const legacy = loadLegacyFunctions(FUNCTION_NAMES, globals);
  // Fonction asynchrone : l'extracteur ne prend pas le mot-clé `async`.
  const buildProjectTypeDocUpdateActions = new Function(
    ...Object.keys(globals),
    ...Object.keys(legacy),
    'refreshProjectsTableCache',
    `return async ${extractFunction('buildProjectTypeDocUpdateActions')};`
  )(
    ...Object.values(globals),
    ...Object.values(legacy),
    async () => structuredClone(PROJETS)
  );
  return { ...legacy, buildProjectTypeDocUpdateActions };
}

test('en Synthese : la base Synthese puis les types des documents du service', () => {
  const legacy = load('Synthese', [
    { NomProjet: 'HOTEL DIEU', Type_document: 'plan de phasage' },
    { NomProjet: 'AUTRE PROJET', Type_document: 'CARNET' },
  ]);
  assert.deepEqual(legacy.collectProjectDocumentTypes('HOTEL DIEU'), [
    'PLAN DE RESEAUX',
    'PLAN DE RESERVATIONS',
    'PLAN DE TERMINAUX',
    'FONDS DE PLAN',
    'PLAN DE PHASAGE',
  ]);
});

test('en Synthese : un type saisi a la main dans le formulaire reste propose', () => {
  const legacy = load('Synthese');
  assert.deepEqual(legacy.collectProjectDocumentTypes('HOTEL DIEU', ['Carnet de details']).slice(-1), [
    'CARNET DE DETAILS',
  ]);
});

test('en Structure : la base Structure, sans les types de base de la Synthese rangés dans TypeDoc', () => {
  const legacy = load('Structure', [{ NomProjet: 'HOTEL DIEU', Type_document: 'COFFRAGE' }]);
  assert.deepEqual(legacy.collectProjectDocumentTypes('HOTEL DIEU'), [
    'COFFRAGE',
    'ARMATURES',
    'COUPES',
    'DÉMOLITION',
    'NDC',
    'SUPERPOSITION',
  ]);
});

test('Topographie garde la liste de Structure', () => {
  const legacy = load('Topographie');
  assert.deepEqual(legacy.collectProjectDocumentTypes('HOTEL DIEU').slice(0, 5), [
    'COFFRAGE',
    'ARMATURES',
    'COUPES',
    'DÉMOLITION',
    'NDC',
  ]);
});

test('type par defaut d un document sans type', () => {
  assert.equal(load('Structure').getReferenceDefaultDocumentType(), 'NDC');
  assert.equal(load('Synthese').getReferenceDefaultDocumentType(), 'PLAN DE RESEAUX');
});

test('en Synthese, Projets2.TypeDoc n est pas ecrit', async () => {
  const legacy = load('Synthese');
  assert.deepEqual(await legacy.buildProjectTypeDocUpdateActions('HOTEL DIEU', ['PLAN DE PHASAGE']), []);
});

test('en Structure, TypeDoc garde les types saisis et perd les types de base', async () => {
  const legacy = load('Structure');
  assert.deepEqual(await legacy.buildProjectTypeDocUpdateActions('HOTEL DIEU', ['CARNET', 'NDC']), [
    ['UpdateRecord', 'Projets2', 7, { TypeDoc: 'SUPERPOSITION; CARNET' }],
  ]);
});
