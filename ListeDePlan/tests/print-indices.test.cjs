'use strict';

// Impression « Avec / Sans les indices » : la fenêtre « Préparer l'impression » propose le même
// choix que l'export Excel ; sans les indices, chaque tableau imprimé ne garde que le N° et la
// désignation des documents, zone par zone.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const affichageSource = fs.readFileSync(path.join(root, 'affichage.js'), 'utf8');
const scriptSource = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8').replace(/\r\n/g, '\n');

// DOM minimal : ce que le rendu des tableaux utilise.
class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.dataset = {};
    this.style = {};
    this.className = '';
    this.textContent = '';
    const classes = new Set();
    this.classList = {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name),
    };
  }

  get cells() {
    return this.children;
  }

  get childElementCount() {
    return this.children.length;
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  setAttribute() {}

  // Sélecteurs « balise.classe.classe » seulement.
  matches(selector) {
    const [tagName, ...classNames] = String(selector).split('.');
    const ownClasses = this.className.split(/\s+/);
    return (!tagName || this.tagName === tagName.toUpperCase()) &&
      classNames.every((name) => this.classList.contains(name) || ownClasses.includes(name));
  }

  querySelectorAll(selector) {
    return descendants(this).filter((element) => element.matches(selector));
  }
}

function descendants(element) {
  return element.children.flatMap((child) => [child, ...descendants(child)]);
}

function loadAffichage() {
  const document = {
    body: new FakeElement('body'),
    createElement: (tagName) => new FakeElement(tagName),
    addEventListener() {},
    getElementById() { return null; },
    querySelectorAll() { return []; },
  };
  const context = vm.createContext({
    console,
    document,
    window: {
      GristServiceContext: { watchContextTables() {} },
      scrollX: 0,
      scrollY: 0,
      innerWidth: 1200,
    },
    grist: { docApi: { fetchTable: async () => ({ id: [], Nom_de_projet: [] }) } },
    flatpickr: () => ({ open() {}, close() {}, destroy() {} }),
  });
  vm.runInContext(affichageSource, context, { filename: 'affichage.js' });
  vm.runInContext('globalThis.api = { renderPlanTableSection, renderRowsForSelectedType };', context);
  return context.api;
}

// Une ligne de ListePlan_NDC_COF telle que Grist la livre.
function planRow(overrides = {}) {
  return {
    id: 1,
    Nom_projet: 'HOTEL DIEU',
    Type_document: 'COFFRAGE',
    NumeroDocument: '1',
    Designation: 'RDC',
    Indice: '0',
    DateDiffusion: '2026-01-15',
    Zone: '',
    Service: 'Structure',
    ...overrides,
  };
}

// Les options passées par l'impression (script.js, buildPrintContainer).
const PRINT_OPTIONS = {
  datedIndicesOnly: true,
  includeNextIndiceColumn: false,
  interactive: false,
  maxIndiceColumns: 6,
};

// Indice A manquant entre 0 et B, et deux dates pour l'indice 0 du plan 2 : avec les indices,
// ces lignes donnent des colonnes et deux alertes.
const ROWS_WITH_ALERTS = [
  planRow({ id: 1, Indice: '0', DateDiffusion: '2026-01-15' }),
  planRow({ id: 2, Indice: 'B', DateDiffusion: '2026-03-01' }),
  planRow({ id: 3, NumeroDocument: '2', Designation: 'R+1', Indice: '0', DateDiffusion: '2026-02-01' }),
  planRow({ id: 4, NumeroDocument: '2', Designation: 'R+1', Indice: '0', DateDiffusion: '2026-02-03' }),
];

function headersOf(table) {
  return table.querySelectorAll('th').map((th) => th.textContent);
}

function bodyRowsOf(table) {
  return table.querySelectorAll('tbody')[0].children;
}

test('imprimé avec les indices, le tableau garde ses colonnes d’indice et ses alertes (repère)', () => {
  const api = loadAffichage();
  const container = new FakeElement('div');

  api.renderRowsForSelectedType(container, ROWS_WITH_ALERTS, 'HOTEL DIEU', 'COFFRAGE', null, null, PRINT_OPTIONS);

  const [table] = container.querySelectorAll('table');
  assert.deepEqual(headersOf(table), ['N° Document', 'Désignation', '0', 'A', 'B']);
  assert.equal(container.querySelectorAll('p.warning-message').length, 2);
});

test('imprimé sans les indices, le tableau ne garde que N° Document et Désignation, sans alerte', () => {
  const api = loadAffichage();
  const container = new FakeElement('div');

  api.renderRowsForSelectedType(container, ROWS_WITH_ALERTS, 'HOTEL DIEU', 'COFFRAGE', null, [], PRINT_OPTIONS);

  const tables = container.querySelectorAll('table');
  assert.equal(tables.length, 1);
  assert.deepEqual(headersOf(tables[0]), ['N° Document', 'Désignation']);
  const rows = bodyRowsOf(tables[0]);
  assert.deepEqual(rows.map((row) => row.cells.map((cell) => cell.textContent)), [['1', 'RDC'], ['2', 'R+1']]);
  assert.equal(container.querySelectorAll('div.warnings').length, 0);
  assert.equal(container.querySelectorAll('p.warning-message').length, 0);
});

test('imprimé sans les indices, les zones restent, chacune avec son titre et son tableau à deux colonnes', () => {
  const api = loadAffichage();
  const container = new FakeElement('div');
  const rows = [
    planRow({ id: 1, Zone: 'Zone B', NumeroDocument: '2', Designation: 'R+1' }),
    planRow({ id: 2, Zone: 'Zone A', NumeroDocument: '1', Designation: 'RDC', Indice: 'C' }),
    planRow({ id: 3, Zone: '', NumeroDocument: '9', Designation: 'Divers' }),
  ];

  api.renderRowsForSelectedType(container, rows, 'HOTEL DIEU', 'COFFRAGE', ['Zone A', 'Zone B', '__NO_ZONE__'], [], PRINT_OPTIONS);

  const zoneTitles = container.querySelectorAll('h3').map((title) => title.textContent);
  assert.equal(zoneTitles.length, 3);
  assert.match(zoneTitles[0], /Zone A/);
  assert.match(zoneTitles[1], /Zone B/);
  const tables = container.querySelectorAll('table');
  assert.equal(tables.length, 3);
  tables.forEach((table) => assert.deepEqual(headersOf(table), ['N° Document', 'Désignation']));
  assert.deepEqual(bodyRowsOf(tables[0])[0].cells.map((cell) => cell.textContent), ['1', 'RDC']);
});

// --- script.js : on charge seulement les fonctions de l'impression concernées. ---------------

// Fin du bloc ouvert par scriptSource[openIndex] (« ( » ou « { ») : délimiteurs comptés hors
// chaînes et commentaires ; ces fonctions n'ont pas d'expression régulière littérale.
function closingIndex(openIndex) {
  const open = scriptSource[openIndex];
  const close = open === '(' ? ')' : '}';
  let depth = 0;
  let quote = null;
  for (let index = openIndex; index < scriptSource.length; index += 1) {
    const char = scriptSource[index];
    const next = scriptSource[index + 1];
    if (quote) {
      if (char === '\\') index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '/' && next === '/') {
      index = scriptSource.indexOf('\n', index);
      continue;
    }
    if (char === '/' && next === '*') {
      index = scriptSource.indexOf('*/', index) + 1;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') quote = char;
    else if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error(`bloc ouvert en ${openIndex} jamais fermé`);
}

// Source d'une fonction déclarée au premier niveau de script.js. Les paramètres sont sautés
// d'abord : leurs valeurs par défaut (« { includeIndices = true } = {} ») ont des accolades.
function functionSource(name) {
  const start = scriptSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `fonction ${name} absente de script.js`);
  const paramsEnd = closingIndex(scriptSource.indexOf('(', start));
  const bodyEnd = closingIndex(scriptSource.indexOf('{', paramsEnd));
  return scriptSource.slice(start, bodyEnd + 1);
}

function loadPrintFunctions(globals = {}) {
  const context = vm.createContext({ console, ...globals });
  for (const name of ['preparePrintIndicesChoice', 'matchesCurrentPrintZones', 'buildPrintContainer']) {
    vm.runInContext(functionSource(name), context, { filename: `script.js#${name}` });
  }
  vm.runInContext('globalThis.api = { preparePrintIndicesChoice, buildPrintContainer };', context);
  return context.api;
}

// Les deux cartes « Avec / Sans les indices » de la fenêtre d'impression.
function fakePrintDialog({ withRadios = true } = {}) {
  const defaultDetail = 'Une colonne par indice diffusé (les 6 derniers) avec sa date.';
  const withDetail = { dataset: {}, textContent: defaultDetail };
  const withRadio = {
    value: 'with',
    checked: true,
    disabled: false,
    closest: (selector) => (selector === 'label'
      ? { querySelector: (inner) => (inner === '.export-option-detail' ? withDetail : null) }
      : null),
  };
  const withoutRadio = { value: 'without', checked: false, disabled: false, closest: () => null };
  const dialog = {
    querySelector(selector) {
      if (!withRadios) return null;
      if (selector === 'input[name="printIndices"][value="with"]') return withRadio;
      if (selector === 'input[name="printIndices"][value="without"]') return withoutRadio;
      return null;
    },
  };
  return { dialog, withRadio, withoutRadio, withDetail, defaultDetail };
}

test('fenêtre d’impression : « Avec les indices » est coché à la première ouverture', () => {
  const api = loadPrintFunctions();
  const { dialog, withRadio, withoutRadio } = fakePrintDialog();
  withRadio.checked = false;
  withoutRadio.checked = true;

  const confirm = api.preparePrintIndicesChoice(dialog, true);

  assert.equal(withRadio.checked, true);
  assert.equal(withoutRadio.checked, false);
  assert.equal(withRadio.disabled, false);
  assert.equal(confirm(), true);
});

test('fenêtre d’impression : « Sans les indices » confirmé est repris à l’ouverture suivante', () => {
  const api = loadPrintFunctions();
  const { dialog, withRadio, withoutRadio } = fakePrintDialog();

  const confirm = api.preparePrintIndicesChoice(dialog, true);
  withRadio.checked = false;
  withoutRadio.checked = true;
  assert.equal(confirm(), false);

  withRadio.checked = true;
  withoutRadio.checked = false;
  api.preparePrintIndicesChoice(dialog, true);
  assert.equal(withRadio.checked, false);
  assert.equal(withoutRadio.checked, true);
});

test('fenêtre d’impression : un choix annulé (jamais confirmé) n’est pas retenu', () => {
  const api = loadPrintFunctions();
  const { dialog, withRadio, withoutRadio } = fakePrintDialog();

  api.preparePrintIndicesChoice(dialog, true);
  withRadio.checked = false;
  withoutRadio.checked = true;

  api.preparePrintIndicesChoice(dialog, true);
  assert.equal(withRadio.checked, true);
  assert.equal(withoutRadio.checked, false);
});

test('fenêtre d’impression : sans indice diffusé dans le projet, seul « Sans les indices » reste possible', () => {
  const api = loadPrintFunctions();
  const { dialog, withRadio, withoutRadio, withDetail, defaultDetail } = fakePrintDialog();

  const confirm = api.preparePrintIndicesChoice(dialog, false);

  assert.equal(withRadio.disabled, true);
  assert.equal(withRadio.checked, false);
  assert.equal(withoutRadio.checked, true);
  assert.equal(withDetail.textContent, 'Aucun indice diffusé dans ce projet.');
  assert.equal(confirm(), false);

  // Ce choix forcé n'efface pas le choix de l'utilisateur : un projet avec indices repart sur
  // « Avec », la carte redevient cochable et retrouve son texte.
  api.preparePrintIndicesChoice(dialog, true);
  assert.equal(withRadio.disabled, false);
  assert.equal(withRadio.checked, true);
  assert.equal(withDetail.textContent, defaultDetail);
});

test('fenêtre d’impression sans les cartes de choix : les indices sont imprimés s’il y en a', () => {
  const api = loadPrintFunctions();
  const { dialog } = fakePrintDialog({ withRadios: false });

  assert.equal(api.preparePrintIndicesChoice(dialog, true)(), true);
  assert.equal(api.preparePrintIndicesChoice(dialog, false)(), false);
});

function loadBuildPrintContainer() {
  const renderCalls = [];
  const body = { appended: [], appendChild(child) { this.appended.push(child); return child; } };
  const document = {
    body,
    createElement: (tagName) => ({
      tagName: String(tagName).toUpperCase(),
      style: {},
      children: [],
      appendChild(child) { this.children.push(child); return child; },
    }),
  };
  const normalize = (value) => String(value ?? '').trim().toUpperCase();
  const api = loadPrintFunctions({
    document,
    window: {
      records: [
        planRow({ id: 1, Zone: 'Zone A' }),
        planRow({ id: 2, Type_document: 'ARMATURES', Zone: 'Zone A' }),
        planRow({ id: 3, Nom_projet: 'AUTRE PROJET', Zone: 'Zone A' }),
      ],
    },
    normalizeProjectName: normalize,
    normalizeTypeDocumentValue: normalize,
    getRecordProjectName: (record) => record.Nom_projet,
    matchesZoneSelection: (record, zoneValue) => record.Zone === zoneValue,
    renderRowsForSelectedType: (...args) => renderCalls.push(args),
  });
  return { api, renderCalls };
}

test('impression sans les indices : chaque type est rendu avec une liste d’indices vide', () => {
  const { api, renderCalls } = loadBuildPrintContainer();

  api.buildPrintContainer('HOTEL DIEU', ['ARMATURES', 'COFFRAGE'], ['Zone A'], { includeIndices: false });

  assert.deepEqual(renderCalls.map((call) => call[3]), ['ARMATURES', 'COFFRAGE']);
  renderCalls.forEach((call) => {
    // Tableau créé dans le contexte vm : on le recopie avant de le comparer.
    assert.ok(Array.isArray(call[5]), 'liste d’indices attendue');
    assert.deepEqual([...call[5]], []);
    assert.equal(call[6].datedIndicesOnly, true);
    assert.equal(call[6].interactive, false);
  });
});

test('impression avec les indices (choix par défaut) : le rendu choisit ses indices comme avant', () => {
  const { api, renderCalls } = loadBuildPrintContainer();

  api.buildPrintContainer('HOTEL DIEU', ['COFFRAGE'], ['Zone A'], { includeIndices: true });
  api.buildPrintContainer('HOTEL DIEU', ['COFFRAGE'], ['Zone A']);

  assert.equal(renderCalls.length, 2);
  renderCalls.forEach((call) => {
    assert.equal(call[5], null);
    assert.equal(call[6].maxIndiceColumns, 6);
  });
});

// --- index.html / style.css ------------------------------------------------------------------

function printDialogHtml() {
  const match = /<dialog id="dlg-print-options"[\s\S]*?<\/dialog>/.exec(html);
  assert.ok(match, 'fenêtre #dlg-print-options absente');
  return match[0];
}

test('la fenêtre « Préparer l’impression » commence par le choix Avec / Sans les indices', () => {
  const dialog = printDialogHtml();
  const scroll = dialog.slice(dialog.indexOf('class="print-options-scroll"'));
  const indicesAt = scroll.indexOf('name="printIndices"');
  assert.notEqual(indicesAt, -1, 'choix des indices absent de la zone défilante');
  assert.ok(indicesAt < scroll.indexOf('id="printTypeOrderList"'), 'le choix des indices doit précéder les types');

  const radios = dialog.match(/<input type="radio" name="printIndices"[^>]*>/g) || [];
  assert.deepEqual(radios, [
    '<input type="radio" name="printIndices" value="with" checked>',
    '<input type="radio" name="printIndices" value="without">',
  ]);
  // Les mêmes cartes que la fenêtre d'export Excel.
  assert.equal((dialog.match(/<label class="export-option">/g) || []).length, 2);
  assert.match(dialog, /<span class="export-option-title">Avec les indices<\/span>/);
  assert.match(dialog, /<span class="export-option-title">Sans les indices<\/span>/);
  assert.match(dialog, /Seulement le N° et la désignation des documents, zone par zone\./);
  // Les boutons ne changent pas.
  assert.match(dialog, /<button type="button" id="print-options-cancel" class="cancel-button">Annuler<\/button>/);
  assert.match(dialog, /<button type="button" id="print-options-confirm">Imprimer<\/button>/);
});

test('les cartes de choix sont habillées dans les deux fenêtres, carte grisée quand elle est désactivée', () => {
  assert.match(css, /\.print-options-dialog \.export-option \{/);
  assert.match(css, /\.print-options-dialog \.export-option:has\(input:checked\) \{/);
  assert.match(css, /\.print-options-dialog \.export-option input\[type="radio"\] \{/);
  assert.match(css, /\.print-options-dialog \.export-option:has\(input:disabled\) \{/);
  assert.doesNotMatch(css, /\.export-options-dialog \.export-option[ :{]/);
});
