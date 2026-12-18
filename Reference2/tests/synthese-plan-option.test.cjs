'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLegacyFunctions } = require('./legacy-source.cjs');

function load(extra = {}) {
  return loadLegacyFunctions(
    [
      '_norm',
      'isSpecialDocumentOptionValue',
      'populateSecondColumnListbox',
      'openAddDocumentsForService',
      'hasPlanningColumn',
      'getPlanningProjectColumn',
      'getPlanningTaskColumn',
      'normalizeServiceMatchKey',
      'normalizeZoneValue',
      'normalizeZoneMatchKey',
      'findPlanningIndex',
    ],
    {
      DOC_ADD_SPECIAL_VALUE: 'addDocuments',
      window: {},
      document: {
        createElement() {
          return { style: {}, dataset: {} };
        },
      },
      ...extra,
    }
  );
}

const taskLink = {
  isSyntheseTaskRow: (row) =>
    String(row.Service).toLowerCase() === 'synthese' && !row.Type_doc && Boolean(row.Taches) && !row.Etage,
};

function planningTable(rows) {
  const keys = ['NomProjet', 'ID2', 'Type_doc', 'Zone', 'Taches', 'Service', 'Etage'];
  const table = {};
  keys.forEach((key) => { table[key] = rows.map((row) => row[key] ?? ''); });
  return table;
}

function buildOptions(available) {
  const fragment = { children: [], appendChild(node) { this.children.push(node); } };
  const listbox = { value: '', options: [], replaceChildren(f) { this.options = f.children; } };
  const fn = load({
    GristSyntheseDocumentPlanDialog: { isAvailable: () => available },
    document: {
      createElement() { return { style: {}, dataset: {}, appendChild() {} }; },
      createDocumentFragment() { return fragment; },
      getElementById: (id) => (id === 'secondColumnListbox' ? listbox : null),
    },
    DOC_SELECT_PLACEHOLDER_TEXT: 'Document',
    getCurrentSelectedType: () => '',
    selectedSecondValue: '',
    lastValidDocument: '',
    collectProjectDocumentEntries: () => [],
    projectHasStructuredZones: () => false,
    collectProjectDocumentTypes: () => [],
    normalizeTypeDocument: (v) => v,
    setReferenceControlDisabledReason() {},
    enforceDocPlaceholderText() {},
    parseDocValue: () => ({}),
    parseNumeroForStorage: (v) => v,
    refreshDocumentDependentUi() {},
  });
  try { fn.populateSecondColumnListbox('P'); } catch (_e) { /* la fin de la fonction dépend du DOM */ }
  return fragment.children.filter((n) => n.value && n.value !== '');
}

test('Synthese et Structure : une seule option spéciale « Ajouter documents »', () => {
  [true, false].forEach((available) => {
    const options = buildOptions(available);
    assert.deepEqual(options.map((o) => o.value), ['addDocuments']);
    assert.equal(options[0].text, 'Ajouter documents');
  });
});

test('isSpecialDocumentOptionValue : seule addDocuments', () => {
  const { isSpecialDocumentOptionValue } = load();
  assert.equal(isSpecialDocumentOptionValue('createFromPlanning'), false);
  assert.equal(isSpecialDocumentOptionValue('addDocuments'), true);
  assert.equal(isSpecialDocumentOptionValue('autre'), false);
});

function routing(available) {
  const calls = [];
  const fn = load({
    GristSyntheseDocumentPlanDialog: {
      openIfAvailable: (arg) => { calls.push(['plan', arg.project]); return available; },
    },
    openUnifiedAddDocumentsDialog: () => calls.push(['classique']),
    document: { getElementById: () => ({ value: '  Projet X ' }) },
  });
  fn.openAddDocumentsForService();
  return calls;
}

test('Synthese : « Ajouter documents » ouvre la fenêtre du planning', () => {
  assert.deepEqual(routing(true), [['plan', 'Projet X']]);
});

test('Structure : « Ajouter documents » ouvre l ancienne fenêtre', () => {
  assert.deepEqual(routing(false), [['plan', 'Projet X'], ['classique']]);
});

test('findPlanningIndex ignore une tâche Synthese', () => {
  const table = planningTable([{ NomProjet: 'P', ID2: '3200', Taches: 'Tâche', Service: 'Synthese' }]);
  const { findPlanningIndex } = load({ GristSyntheseTaskLink: taskLink });
  assert.equal(findPlanningIndex(table, 'P', '3200', '', '', '', 'Synthese'), -1);
});

test('findPlanningIndex garde la ligne miroir qui n est pas une tâche', () => {
  const table = planningTable([
    { NomProjet: 'P', ID2: '3200', Taches: 'Tâche', Service: 'Synthese' },
    { NomProjet: 'P', ID2: '3200', Taches: '', Service: 'Synthese' },
  ]);
  const { findPlanningIndex } = load({ GristSyntheseTaskLink: taskLink });
  assert.equal(findPlanningIndex(table, 'P', '3200', '', '', '', 'Synthese'), 1);
});

test('findPlanningIndex sans GristSyntheseTaskLink : comportement actuel', () => {
  const table = planningTable([{ NomProjet: 'P', ID2: '3200', Taches: 'Tâche', Service: 'Synthese' }]);
  const { findPlanningIndex } = load();
  assert.equal(findPlanningIndex(table, 'P', '3200', '', '', '', 'Synthese'), 0);
});

test('lecture seule : le ✕ de la fenêtre du planning (id sdp-close) n est pas désactivé', () => {
  const closeButton = { id: 'sdp-close', textContent: '✕' };
  const saveButton = { id: '', textContent: 'Enregistrer le réglage' };
  const document = {
    querySelectorAll(selector) {
      return selector === 'dialog button' ? [closeButton, saveButton] : [];
    },
    getElementById() {
      return null;
    },
  };
  const { getReferenceWriteElements } = loadLegacyFunctions(['getReferenceWriteElements'], { document });
  const elements = getReferenceWriteElements();
  assert.equal(elements.includes(closeButton), false);
  assert.equal(elements.includes(saveButton), true);
});

test('cache à moitié à jour : fenêtre du planning sans openIfAvailable → l ancienne fenêtre, sans erreur', () => {
  const calls = [];
  const fn = load({
    GristSyntheseDocumentPlanDialog: { open: () => calls.push(['open']), isAvailable: () => true },
    openUnifiedAddDocumentsDialog: () => calls.push(['classique']),
    document: { getElementById: () => ({ value: 'Projet X' }) },
  });
  assert.doesNotThrow(() => fn.openAddDocumentsForService());
  assert.deepEqual(calls, [['classique']]);
});
