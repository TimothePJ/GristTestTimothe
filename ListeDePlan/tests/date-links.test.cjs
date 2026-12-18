'use strict';

// Liens de dates (Synthèse) : une date posée, changée ou effacée dans la liste de plans est
// recopiée sur le document lié (même zone, même étage, même indice), dans un second envoi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const codificationSource = read('shared', 'document-codification-core.js');
const dateLinksCoreSource = read('shared', 'document-date-links-core.js');
const affichageSource = read('ListeDePlan', 'affichage.js');
const contextMenuSource = read('ListeDePlan', 'contextMenu.js');
const dateLinksSource = read('ListeDePlan', 'date-links.js');

const T = 'ListePlan_NDC_COF';
const PROJECT = 'HOTEL DIEU';
const RSX = 'PLAN DE RESEAUX', RES = 'PLAN DE RESERVATIONS', TER = 'PLAN DE TERMINAUX';
const ISO = '2026-12-15T00:00:00.000Z';
const UNAVAILABLE = 'Liens de dates indisponibles : date non recopiée. Rechargez la page puis utilisez « Paramètre » → « Recopier les dates manquantes ».';
const SEND_FAILED = 'Date non recopiée sur le document lié : rechargez la page puis utilisez « Paramètre » → « Recopier les dates manquantes ».';

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

// DOM minimal : ce que le rendu des tableaux, les cases de date et le menu utilisent.
class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.dataset = {};
    this.style = {};
    this.id = '';
    this.className = '';
    this.textContent = '';
    this.listeners = {};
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

  get cellIndex() {
    return this.parentElement ? this.parentElement.children.indexOf(this) : -1;
  }

  get isConnected() {
    let element = this;
    while (element.parentElement) element = element.parentElement;
    return element.isDocumentBody === true;
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  append(...items) {
    items.forEach((item) => {
      if (item instanceof FakeElement) this.appendChild(item);
      else this.textContent += String(item);
    });
  }

  remove() {
    if (!this.parentElement) return;
    const siblings = this.parentElement.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }

  addEventListener(type, listener) {
    (this.listeners[type] ||= []).push(listener);
  }

  // Sélecteurs « balise.classe.classe », « #id » et « [data-xxx] » seulement.
  matches(selector) {
    const text = String(selector);
    if (text.startsWith('#')) return this.id === text.slice(1);
    const attribute = text.match(/^\[data-([a-z-]+)\]$/);
    if (attribute) {
      const key = attribute[1].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      return this.dataset[key] !== undefined;
    }
    const [tagName, ...classNames] = text.split('.');
    const ownClasses = this.className.split(/\s+/);
    return (!tagName || this.tagName === tagName.toUpperCase()) &&
      classNames.every((name) => this.classList.contains(name) || ownClasses.includes(name));
  }

  closest(selector) {
    for (let element = this; element; element = element.parentElement) {
      if (element.matches(selector)) return element;
    }
    return null;
  }

  querySelectorAll(selector) {
    const last = String(selector).trim().split(/\s+/).pop();
    return descendants(this).filter((element) => element.matches(last));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, bottom: 0, width: 0, height: 0 };
  }
}

function descendants(element) {
  return element.children.flatMap((child) => [child, ...descendants(child)]);
}

// --- Données : projet HOTEL DIEU, registre et liens de la Synthèse ---

const doc = (number, type, zone, level) => ({ zone, level, type, number });

function codification() {
  return JSON.stringify({
    v: 1,
    services: {
      Synthese: {
        types: [{ type: RSX }, { type: RES }, { type: TER }],
        documents: [
          doc('3000', RSX, 'ZONE 1A', 'RDB'), doc('5000', TER, 'ZONE 1A', 'RDB'),
          doc('3100', RSX, 'ZONE 1A', 'R01'), doc('5100', TER, 'ZONE 1A', 'R01'),
          doc('3001', RSX, 'ZONE 2A', 'RDB'), doc('4000', RES, 'ZONE 1A', 'RDB'),
        ],
        dateLinks: [[RSX, TER]],
      },
    },
  });
}

// Une ligne ListePlan telle que script.js la range dans window.records.
function planRow(overrides = {}) {
  return {
    id: 1,
    Nom_projet: { id: 7, details: PROJECT },
    Type_document: RSX,
    NumeroDocument: '3000',
    Designation: 'HTD-PET-Z1A-RDB-SYT-EXE-RSX',
    Indice: '',
    DateDiffusion: null,
    Zone: 'ZONE 1A',
    Service: 'Synthese',
    ...overrides,
  };
}

const DOC_5000 = { NumeroDocument: '5000', Type_document: TER, Designation: 'HTD-PET-Z1A-RDB-SYT-EXE-TER' };
const DOC_3001 = { NumeroDocument: '3001', Zone: 'ZONE 2A', Designation: 'HTD-PET-Z2A-RDB-SYT-EXE-RSX' };

function sampleRows(service = 'Synthese') {
  return [
    planRow({ id: 1 }),
    planRow({ id: 2, Indice: '0', DateDiffusion: '2026-12-01' }),
    planRow({ id: 10, ...DOC_5000 }),
    planRow({ id: 11, ...DOC_5000, Indice: '0', DateDiffusion: '2026-12-01' }),
    planRow({ id: 20, ...DOC_3001 }),
  ].map((row) => ({ ...row, Service: service }));
}

async function loadPage() {
  const body = new FakeElement('body');
  body.isDocumentBody = true;
  const status = new FakeElement('span');
  status.id = 'dateLinksStatus';
  body.appendChild(status);
  const documentListeners = {};
  const document = {
    body,
    createElement: (tagName) => new FakeElement(tagName),
    addEventListener(type, listener) {
      (documentListeners[type] ||= []).push(listener);
    },
    getElementById: (id) => descendants(body).find((element) => element.id === id) || null,
    querySelectorAll: (selector) => body.querySelectorAll(selector),
  };

  const page = {
    events: [],
    appliedActions: [],
    projetsFetches: 0,
    projetsError: null,
    failApplyAt: null,
    errors: [],
    watchers: [],
    // Minuteurs notés, jamais lancés seuls : runTimers() les déclenche à la demande.
    timers: [],
    projets2: { id: [7], Nom_de_projet: [PROJECT], Codification: [codification()] },
  };
  const window = {
    GristServiceContext: { watchContextTables: (tables, callback) => page.watchers.push(callback) },
    getCurrentTeamService: async () => 'Synthese',
    scrollX: 0,
    scrollY: 0,
    innerWidth: 1200,
    records: [],
    setTimeout: (callback, ms) => page.timers.push({ callback, ms, done: false }),
    clearTimeout(id) {
      if (page.timers[id - 1]) page.timers[id - 1].done = true;
    },
  };
  const context = vm.createContext({
    console: { ...console, warn() {}, error: (...args) => page.errors.push(args) },
    document,
    window,
    alert: (message) => page.events.push(`alert:${message}`),
    grist: {
      docApi: {
        fetchTable: async (name) => {
          if (name !== 'Projets2') return { id: [] };
          page.projetsFetches += 1;
          if (page.projetsError) throw page.projetsError;
          return JSON.parse(JSON.stringify(page.projets2));
        },
        applyUserActions: async (actions) => {
          page.appliedActions.push(JSON.parse(JSON.stringify(actions)));
          page.events.push('apply');
          if (page.failApplyAt === page.appliedActions.length) throw new Error('ligne absente');
        },
      },
    },
    flatpickr: () => ({ open() {}, close() {}, destroy() {} }),
  });
  vm.runInContext(codificationSource, context, { filename: 'document-codification-core.js' });
  vm.runInContext(dateLinksCoreSource, context, { filename: 'document-date-links-core.js' });
  vm.runInContext(affichageSource, context, { filename: 'affichage.js' });
  vm.runInContext(dateLinksSource, context, { filename: 'date-links.js' });
  vm.runInContext(contextMenuSource, context, { filename: 'contextMenu.js' });
  // La synchro du planning relit trois tables : ici on note seulement son passage.
  context.__events = page.events;
  vm.runInContext(
    'syncPlanningProjetIndicesFromListeDePlan = async () => { __events.push("sync"); };' +
    'populateDropdown = () => {}; refreshListeDePlanProjectFromRecords = () => {};',
    context
  );
  // Chargement initial de la liste des projets (une lecture de Projets2) : hors des gestes testés.
  await new Promise((resolve) => setImmediate(resolve));
  page.projetsFetches = 0;

  const fire = (type, event) => {
    (documentListeners[type] || []).forEach((listener) => listener({
      preventDefault() {},
      stopPropagation() {},
      stopImmediatePropagation() {},
      ...event,
    }));
  };

  return Object.assign(page, {
    context,
    document,
    window,
    fire,
    run: (code) => vm.runInContext(code, context),
    status: () => status.textContent,
    statusIsError: () => status.classList.contains('is-error'),
    // Déclenche les minuteurs en attente (ceux d'un délai donné seulement si ms est fourni).
    runTimers(ms) {
      const due = page.timers.filter((timer) => !timer.done && (ms === undefined || timer.ms === ms));
      due.forEach((timer) => { timer.done = true; });
      due.forEach((timer) => timer.callback());
      return due.length;
    },
  });
}

function render(page, rows) {
  page.window.records = rows;
  const container = new FakeElement('div');
  container.id = 'plans-output';
  page.document.body.appendChild(container);
  page.run('renderPlanTableSection')(container, rows, PROJECT, null);
  const headers = container.querySelectorAll('th').map((th) => th.textContent);
  const bodyRows = container.querySelectorAll('tbody')[0].children;
  return {
    cell(number, header) {
      const columnIndex = headers.indexOf(header);
      assert.notEqual(columnIndex, -1, `colonne « ${header} » absente : ${headers.join(' | ')}`);
      const tr = bodyRows.find((row) => row.cells[0].textContent === number);
      assert.ok(tr, `document ${number} absent`);
      return tr.cells[columnIndex];
    },
  };
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const applyDate = (page, cells, iso) => page.run('appliquerDateSurCellules')(cells, iso);

// --- Saisie d'une date ---

test('une date sur 3000 « 0 » est recopiée sur 5000 dans un second envoi, avant la synchro', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await applyDate(page, [table.cell('3000', '0')], ISO);

  assert.deepEqual(page.appliedActions, [
    [['UpdateRecord', T, 2, { DateDiffusion: ISO }]],
    [['UpdateRecord', T, 11, { DateDiffusion: '2026-12-15' }]],
  ]);
  assert.deepEqual(page.events, ['apply', 'apply', 'sync']);
  assert.equal(page.status(), 'Date recopiée sur 1 document lié');
  assert.deepEqual(page.errors, []);
});

test('un partenaire sans cet indice reçoit une ligne copiée de la sienne', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await applyDate(page, [table.cell('3000', 'A')], ISO);

  assert.equal(page.appliedActions.length, 2);
  assert.deepEqual(page.appliedActions[1], [['AddRecord', T, null, {
    NumeroDocument: '5000',
    Type_document: TER,
    Designation: 'HTD-PET-Z1A-RDB-SYT-EXE-TER',
    Nom_projet: PROJECT,
    Zone: 'ZONE 1A',
    Indice: 'A',
    DateDiffusion: '2026-12-15',
    Service: 'Synthese',
  }]]);
});

test('une case en service « Structure » ne lit pas Projets2 et n’envoie que la date saisie', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows('Structure'));

  await applyDate(page, [table.cell('3000', '0')], ISO);

  assert.equal(page.projetsFetches, 0);
  assert.deepEqual(page.appliedActions, [[['UpdateRecord', T, 2, { DateDiffusion: ISO }]]]);
  assert.equal(page.status(), '');
  assert.deepEqual(page.errors, []);
});

test('Projets2 est lu une fois par geste puis gardé jusqu’à invalidate()', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await applyDate(page, [table.cell('3000', 'A'), table.cell('5000', 'A'), table.cell('3001', 'A')], ISO);
  assert.equal(page.projetsFetches, 1);

  await applyDate(page, [table.cell('3000', '0')], ISO);
  assert.equal(page.projetsFetches, 1);

  // invalidate() relance aussitôt, en arrière-plan, la lecture des liens déjà connus :
  // le geste suivant attend cette lecture au lieu d'en commencer une autre.
  page.run('window.ListePlanDateLinks').invalidate();
  assert.equal(page.projetsFetches, 2);
  await applyDate(page, [table.cell('3000', '0')], '2026-12-16T00:00:00.000Z');
  assert.equal(page.projetsFetches, 2);
  assert.deepEqual(page.appliedActions.at(-1), [['UpdateRecord', T, 11, { DateDiffusion: '2026-12-16' }]]);
});

test('relecture en arrière-plan qui échoue : signalée en console, pas gardée', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());
  await applyDate(page, [table.cell('3000', '0')], ISO);

  page.projetsError = new Error('réseau');
  page.run('window.ListePlanDateLinks').invalidate();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(page.projetsFetches, 2);
  assert.equal(page.errors.length, 1);
  assert.equal(page.status(), 'Date recopiée sur 1 document lié');

  page.projetsError = null;
  await applyDate(page, [table.cell('3000', '0')], '2026-12-16T00:00:00.000Z');
  assert.equal(page.projetsFetches, 3);
  assert.equal(page.status(), 'Date recopiée sur 1 document lié');
});

test('une modification de Projets2 relit les liens avant le geste suivant', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());
  await applyDate(page, [table.cell('3000', '0')], ISO);
  assert.equal(page.appliedActions.length, 2);

  // Lien retiré ailleurs : la date suivante n'est plus recopiée, sans lecture de plus au geste.
  const config = JSON.parse(page.projets2.Codification[0]);
  delete config.services.Synthese.dateLinks;
  page.projets2.Codification = [JSON.stringify(config)];
  for (const watcher of page.watchers) await watcher();
  const before = page.projetsFetches;
  await applyDate(page, [table.cell('3000', '0')], '2026-12-16T00:00:00.000Z');

  assert.equal(page.projetsFetches, before);
  assert.equal(page.appliedActions.length, 3);
  assert.deepEqual(page.appliedActions[2], [['UpdateRecord', T, 2, { DateDiffusion: '2026-12-16T00:00:00.000Z' }]]);
});

test('Projets2 illisible : la date saisie est écrite et le message le dit', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());
  page.projetsError = new Error('réseau');

  await applyDate(page, [table.cell('3000', '0')], ISO);

  assert.deepEqual(page.appliedActions, [[['UpdateRecord', T, 2, { DateDiffusion: ISO }]]]);
  assert.equal(page.status(), UNAVAILABLE);
  assert.equal(page.statusIsError(), true);
  assert.deepEqual(page.events, ['apply', 'sync']);
});

test('cellule Codification illisible : la date saisie est écrite et le message le dit', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());
  page.run('grist.docApi').fetchTable = async () => ({ id: [7], Nom_de_projet: [PROJECT], Codification: ['{pas du json'] });

  await applyDate(page, [table.cell('3000', '0')], ISO);

  assert.deepEqual(page.appliedActions, [[['UpdateRecord', T, 2, { DateDiffusion: ISO }]]]);
  assert.equal(page.status(), UNAVAILABLE);
  assert.equal(page.statusIsError(), true);
});

test('l’envoi de la copie échoue : pas d’exception, la date saisie reste, le message le dit', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());
  page.failApplyAt = 2;

  const result = await applyDate(page, [table.cell('3000', '0')], ISO);

  assert.equal(result.updatedCount, 1);
  assert.equal(page.appliedActions.length, 2);
  assert.equal(page.status(), SEND_FAILED);
  assert.equal(page.statusIsError(), true);
  assert.deepEqual(page.events, ['apply', 'apply', 'sync']);
});

test('message d’échec : en rouge et gardé malgré le minuteur ; le message suivant retire le rouge et s’efface à 6 s', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());
  page.failApplyAt = 2;

  await applyDate(page, [table.cell('3000', '0')], ISO);
  page.runTimers();
  assert.equal(page.status(), SEND_FAILED, 'pas d’effacement par le minuteur');
  assert.equal(page.statusIsError(), true);

  page.failApplyAt = null;
  await applyDate(page, [table.cell('3000', '0')], '2026-12-16T00:00:00.000Z');
  assert.equal(page.status(), 'Date recopiée sur 1 document lié');
  assert.equal(page.statusIsError(), false);
  assert.equal(page.runTimers(6000), 1, 'message normal : effacement à 6 s');
  assert.equal(page.status(), '');
});

test('lecture des liens sans réponse : au bout de 5 s la date saisie part, message d’échec, la lecture suivante repart de zéro', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());
  const docApi = page.run('grist.docApi');
  const fetchTable = docApi.fetchTable;
  let hanging = 0;
  docApi.fetchTable = (name) => {
    if (name !== 'Projets2') return fetchTable(name);
    hanging += 1;
    return new Promise(() => {});
  };

  const gesture = applyDate(page, [table.cell('3000', '0')], ISO);
  await settle();
  assert.equal(hanging, 1);
  assert.deepEqual(page.appliedActions, [], 'la date saisie attend la lecture des liens');
  assert.equal(page.runTimers(5000), 1, 'un minuteur de 5 s');
  await gesture;

  assert.deepEqual(page.appliedActions, [[['UpdateRecord', T, 2, { DateDiffusion: ISO }]]]);
  assert.deepEqual(page.events, ['apply', 'sync']);
  assert.equal(page.status(), UNAVAILABLE);
  assert.equal(page.statusIsError(), true);

  // L'entrée en cache a été retirée : le geste suivant relit Projets2.
  docApi.fetchTable = fetchTable;
  await applyDate(page, [table.cell('3000', '0')], '2026-12-16T00:00:00.000Z');
  assert.equal(page.projetsFetches, 1);
  assert.deepEqual(page.appliedActions.at(-1), [['UpdateRecord', T, 11, { DateDiffusion: '2026-12-16' }]]);
  assert.equal(page.status(), 'Date recopiée sur 1 document lié');
  assert.equal(page.statusIsError(), false);
});

test('une lecture des liens qui répond à temps annule son minuteur de 5 s', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await applyDate(page, [table.cell('3000', '0')], ISO);

  assert.equal(page.timers.filter((timer) => timer.ms === 5000).length, 1);
  assert.equal(page.runTimers(5000), 0);
  assert.equal(page.status(), 'Date recopiée sur 1 document lié');
});

test('3001 sans document lié : seule la date saisie part, le message cite le N°', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await applyDate(page, [table.cell('3001', '0')], ISO);

  assert.equal(page.appliedActions.length, 1);
  assert.equal(page.appliedActions[0][0][0], 'AddRecord');
  assert.equal(page.status(), 'Sans document lié : 3001');
});

test('recopie et document sans lien dans le même geste : message avec le suffixe', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await applyDate(page, [table.cell('3000', '0'), table.cell('3001', '0')], ISO);

  assert.equal(page.status(), 'Date recopiée sur 1 document lié · sans document lié : 3001');
});

test('plus de 5 N° sans document lié : les 5 premiers cités, puis « … et k autres »', async () => {
  const numbers = ['3001', '3002', '3003', '3004', '3005', '3006', '3007', '3008'];
  const config = JSON.parse(codification());
  config.services.Synthese.documents.push(...numbers.slice(1).map((number) => doc(number, RSX, 'ZONE 2A', 'RDB')));
  const rows = [
    ...sampleRows(),
    ...numbers.slice(1).map((number, i) => planRow({ id: 30 + i, ...DOC_3001, NumeroDocument: number })),
  ];

  const page = await loadPage();
  page.projets2.Codification = [JSON.stringify(config)];
  const table = render(page, rows);
  await applyDate(page, numbers.map((number) => table.cell(number, '0')), ISO);
  assert.equal(page.status(), 'Sans document lié : 3001, 3002, 3003, 3004, 3005 … et 3 autres');

  const other = await loadPage();
  other.projets2.Codification = [JSON.stringify(config)];
  const otherTable = render(other, rows);
  await applyDate(other, ['3000', ...numbers.slice(0, 6)].map((number) => otherTable.cell(number, '0')), ISO);
  assert.equal(other.status(), 'Date recopiée sur 1 document lié · sans document lié : 3001, 3002, 3003, 3004, 3005 … et 1 autre');
});

test('remettre la date déjà affichée ne touche pas le document lié', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());
  const same = '2026-12-01T00:00:00.000Z';

  await applyDate(page, [table.cell('3000', '0')], same);

  assert.deepEqual(page.appliedActions, [[['UpdateRecord', T, 2, { DateDiffusion: same }]]]);
  assert.equal(page.projetsFetches, 0);
  assert.equal(page.status(), '');
});

test('une date illisible n’est jamais prise pour un effacement', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await applyDate(page, [table.cell('3000', '0')], 'pas une date');

  assert.deepEqual(page.appliedActions, [[['UpdateRecord', T, 2, { DateDiffusion: 'pas une date' }]]]);
  assert.equal(page.projetsFetches, 0);
  assert.equal(page.status(), '');
});

// --- Effacement ---

test('effacer une case sans ligne ne produit aucune action ni lecture', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await applyDate(page, [table.cell('3000', 'A')], null);

  assert.deepEqual(page.appliedActions, []);
  assert.equal(page.projetsFetches, 0);
});

test('effacer 3000 « 0 » supprime aussi la date de 5000', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await applyDate(page, [table.cell('3000', '0')], null);

  assert.deepEqual(page.appliedActions, [
    [['UpdateRecord', T, 2, { DateDiffusion: null, Indice: null }]],
    [['RemoveRecord', T, 11]],
  ]);
  assert.equal(page.status(), 'Date supprimée aussi sur 1 document lié');
  assert.deepEqual(page.errors, []);
});

test('effacer une case d’indice sans date ne touche pas la date du document lié', async () => {
  const page = await loadPage();
  const rows = [
    ...sampleRows(),
    planRow({ id: 3, Indice: 'A', DateDiffusion: null }),
    planRow({ id: 12, ...DOC_5000, Indice: 'A', DateDiffusion: '2026-12-05' }),
  ];
  const table = render(page, rows);

  await applyDate(page, [table.cell('3000', 'A')], null);

  assert.deepEqual(page.appliedActions, [[['UpdateRecord', T, 3, { DateDiffusion: null }]]]);
  assert.equal(page.status(), '');
  assert.deepEqual(page.errors, []);
});

test('l’effacement suit ce que la case affiche', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());
  // window.records en retard sur l'affichage : la case montre encore sa date.
  page.window.records = sampleRows().map((row) => (row.id === 2 ? { ...row, DateDiffusion: null } : row));

  await applyDate(page, [table.cell('3000', '0')], null);

  assert.deepEqual(page.appliedActions[1], [['RemoveRecord', T, 11]]);
  assert.equal(page.status(), 'Date supprimée aussi sur 1 document lié');
});

test('effacer 3000 « 0 » et 5000 « A » ensemble laisse une ligne à 5000', async () => {
  const page = await loadPage();
  const table = render(page, [
    planRow({ id: 1 }),
    planRow({ id: 2, Indice: '0', DateDiffusion: '2026-12-01' }),
    planRow({ id: 11, ...DOC_5000, Indice: '0', DateDiffusion: '2026-12-01' }),
    planRow({ id: 12, ...DOC_5000, Indice: 'A', DateDiffusion: '2026-12-05' }),
  ]);

  await page.run('supprimerDatesSurCellules')([table.cell('3000', '0'), table.cell('5000', 'A')]);

  assert.deepEqual(page.appliedActions, [
    [['RemoveRecord', T, 2], ['RemoveRecord', T, 12]],
    [['UpdateRecord', T, 11, { Indice: null, DateDiffusion: null }]],
  ]);
  assert.equal(page.status(), 'Date supprimée aussi sur 1 document lié');
});

test('même geste avec une case de 5000 sans date mais avec sa ligne : 5000 garde une ligne', async () => {
  const page = await loadPage();
  const table = render(page, [
    planRow({ id: 1 }),
    planRow({ id: 2, Indice: '0', DateDiffusion: '2026-12-01' }),
    planRow({ id: 11, ...DOC_5000, Indice: '0', DateDiffusion: '2026-12-01' }),
    planRow({ id: 12, ...DOC_5000, Indice: 'A', DateDiffusion: null }),
  ]);

  await page.run('supprimerDatesSurCellules')([table.cell('3000', '0'), table.cell('5000', 'A')]);

  assert.deepEqual(page.appliedActions, [
    [['RemoveRecord', T, 2], ['RemoveRecord', T, 12]],
    [['UpdateRecord', T, 11, { Indice: null, DateDiffusion: null }]],
  ]);
});

test('« Supprimer les dates » sur 3000 « 0 » supprime aussi la date de 5000', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  await page.run('supprimerDatesSurCellules')([table.cell('3000', '0')]);

  assert.deepEqual(page.appliedActions, [
    [['RemoveRecord', T, 2]],
    [['RemoveRecord', T, 11]],
  ]);
  assert.deepEqual(page.events, ['apply', 'apply', 'sync']);
  assert.equal(page.status(), 'Date supprimée aussi sur 1 document lié');
});

test('« Supprimer » au clic droit sur la date de 3000 « 0 » supprime aussi celle de 5000', async () => {
  const page = await loadPage();
  const table = render(page, sampleRows());

  page.fire('contextmenu', { target: table.cell('3000', '0'), pageX: 0, pageY: 0 });
  const menu = page.document.getElementById('customContextMenu');
  const [deleteItem] = menu.children;
  assert.equal(deleteItem.textContent, 'Supprimer');
  for (const listener of deleteItem.listeners.click) await listener({ stopPropagation() {} });

  assert.deepEqual(page.appliedActions, [
    [['RemoveRecord', T, 2]],
    [['RemoveRecord', T, 11]],
  ]);
  assert.deepEqual(page.events, ['apply', 'apply', 'sync']);
  assert.equal(page.status(), 'Date supprimée aussi sur 1 document lié');
});

// --- Lignes au format du noyau ---

test('toLinkRows garde le projet et le service demandés, au format du noyau', async () => {
  const page = await loadPage();
  const seconds = Date.UTC(2026, 11, 15) / 1000;
  const rows = page.run('window.ListePlanDateLinks').toLinkRows([
    planRow({ id: 1, Indice: 'Prev 0', DateDiffusion: seconds }),
    planRow({ id: 2, Nom_projet: 7, Indice: ' A ', DateDiffusion: '2026-12-01' }),
    planRow({ id: 3, Nom_projet: 'AUTRE PROJET' }),
    planRow({ id: 4, Service: 'Structure' }),
  ], { project: PROJECT, projectId: 7, service: 'Synthèse' });

  assert.deepEqual(plain(rows), [
    {
      id: 1, number: '3000', designation: 'HTD-PET-Z1A-RDB-SYT-EXE-RSX', type: RSX,
      zone: 'ZONE 1A', service: 'Synthese', indice: 'Prev 0', date: '2026-12-15',
    },
    {
      id: 2, number: '3000', designation: 'HTD-PET-Z1A-RDB-SYT-EXE-RSX', type: RSX,
      zone: 'ZONE 1A', service: 'Synthese', indice: 'A', date: '2026-12-01',
    },
  ]);
});

// --- Page ---

// Blocs <div> enfants directs de la barre du haut (.sticky-container).
function toolbarChildren(html) {
  const toolbar = html.slice(html.indexOf('<div class="sticky-container">'), html.indexOf('<div id="plans-output">'));
  const children = [];
  let depth = 0;
  let start = -1;
  for (const match of toolbar.matchAll(/<\/?div\b[^>]*>/g)) {
    if (match[0].startsWith('</')) {
      depth -= 1;
      if (depth === 1) children.push(toolbar.slice(start, match.index + match[0].length));
    } else {
      if (depth === 1) start = match.index;
      depth += 1;
    }
  }
  return children;
}

test('le message des liens est dans le bloc « Ajouter documents » : la barre garde ses 6 colonnes', () => {
  const html = read('ListeDePlan', 'index.html');
  const children = toolbarChildren(html);

  // style.css : .sticky-container est une grille de 6 colonnes.
  assert.equal(children.length, 6);
  const container = children.find((block) => block.includes('id="btn-ajouter-docs"'));
  assert.ok(container, 'bloc de #btn-ajouter-docs absent');
  assert.match(container, /^<div class="dropdown-container">/);
  assert.match(container, /<span id="dateLinksStatus" class="export-status" aria-live="polite"><\/span>/);
  assert.equal(html.split('id="dateLinksStatus"').length, 2);
  assert.match(html, /document-codification-core\.js"><\/script>\r?\n\s*<script src="\.\.\/shared\/document-date-links-core\.js"><\/script>/);
  assert.match(html, /<script src="affichage\.js" defer><\/script>\r?\n\s*<script src="date-links\.js" defer><\/script>/);
});
