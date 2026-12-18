'use strict';

// Fenêtre « Paramètres » de la liste de plans (Synthèse) : liens de dates entre types de document,
// résumé de chaque lien, rattrapage des dates manquantes et enregistrement en un seul envoi.
// Faux DOM des fenêtres Synthèse (shared/tests/synthese-fake-dom.cjs), Grist simulé.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { FakeNode, createFakeDocument, textOf, installGlobals, hasClass } = require('../../shared/tests/synthese-fake-dom.cjs');
const { getServiceCodification } = require('../../shared/document-codification-core.js');
const { createDateLinksDialog } = require('../date-links-dialog.js');

const T = 'ListePlan_NDC_COF';
const PROJECT = 'HOTEL DIEU';
const RSX = 'PLAN DE RESEAUX', RES = 'PLAN DE RESERVATIONS', TER = 'PLAN DE TERMINAUX';
const FOU = 'PLAN DE FOURREAUX';
const HELP = 'Une date mise sur un document est recopiée sur le document lié : même zone, même étage, même indice.';
const READ_ONLY = 'Lecture seule : rien ne peut être enregistré.';
const NO_CODIFICATION = 'Créez d\'abord les documents avec « Ajouter documents ».';
const INVALID = 'La cellule Codification de ce projet est illisible : rien ne peut être enregistré.';
const CHANGED = 'Le réglage a été modifié ailleurs : fermez et rouvrez la fenêtre.';

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

// --- Données : projet HOTEL DIEU, registre de la Synthèse (même fixture que date-links.test.cjs) ---

const doc = (number, type, zone, level) => ({ zone, level, type, number });
const DOCUMENTS = [
  doc('3000', RSX, 'ZONE 1A', 'RDB'), doc('5000', TER, 'ZONE 1A', 'RDB'),
  doc('3100', RSX, 'ZONE 1A', 'R01'), doc('5100', TER, 'ZONE 1A', 'R01'),
  doc('3001', RSX, 'ZONE 2A', 'RDB'), doc('4000', RES, 'ZONE 1A', 'RDB'),
];

function codification({ dateLinks = [[RSX, TER]], documents = DOCUMENTS } = {}) {
  const config = { types: [{ type: RSX }, { type: RES }, { type: TER }], documents };
  if (dateLinks) config.dateLinks = dateLinks;
  return JSON.stringify({ v: 1, services: { Synthese: config } });
}

const planRow = (id, number, type, zone, indice, date) => ({
  id, Nom_projet: PROJECT, NumeroDocument: number, Type_document: type, Designation: `HTD-${number}`,
  Zone: zone, Indice: indice, DateDiffusion: date, Service: 'Synthese',
});

// 3000 « 0 » daté, 5000 sans « 0 » ; 5000 « A » daté, 3000 sans « A » : 2 dates à recopier.
// 3100 et 5100 « A » datés différemment : une différence laissée telle quelle.
const PLAN_ROWS = [
  planRow(1, '3000', RSX, 'ZONE 1A', '0', '2026-12-01'),
  planRow(10, '5000', TER, 'ZONE 1A', '', null),
  planRow(11, '5000', TER, 'ZONE 1A', 'A', '2026-12-03'),
  planRow(20, '3100', RSX, 'ZONE 1A', 'A', '2026-12-05'),
  planRow(30, '5100', TER, 'ZONE 1A', 'A', '2026-12-08'),
  planRow(40, '3001', RSX, 'ZONE 2A', '0', '2026-12-02'),
];

// Table au format colonnes, comme Grist la renvoie.
function columns(rows) {
  const keys = Object.keys(rows[0] || { id: 0 });
  return Object.fromEntries(keys.map((key) => [key, rows.map((row) => row[key])]));
}

function createServer({ raw = codification(), rows = PLAN_ROWS } = {}) {
  return { Projets2: { id: [7], Nom_de_projet: [PROJECT], Codification: [raw] }, [T]: columns(rows) };
}

// Page ListeDePlan simulée : liste des projets, bouton « Paramètre », Grist, contexte de service et
// date-links.js (toLinkRows, invalidate, showMessage).
function createPage({ server = createServer(), service = 'Synthese', canEdit = true, project = PROJECT } = {}) {
  const document = createFakeDocument();
  document.getElementById = (id) => document.body.findAll((node) => node.id === id)[0] || null;
  const dropdown = new FakeNode('select');
  dropdown.id = 'projectDropdown';
  dropdown.value = project;
  const button = new FakeNode('button');
  button.id = 'btn-parametre';
  button.hidden = true;
  document.body.append(dropdown, button);

  const page = {
    server, service, writes: [], fetches: [], invalidatedCaches: [], statuses: [], invalidations: 0, syncs: 0,
    errors: [], linkRowOptions: [], failWrite: null, serviceListeners: [], button, document,
  };
  const restoreGlobals = installGlobals({ document });
  const root = {
    document,
    console: { error: (...args) => page.errors.push(args) },
    grist: {
      docApi: {
        async fetchTable(name, options = {}) {
          page.fetches.push([name, options]);
          if (!(name in page.server)) throw new Error(`table ${name} absente`);
          return structuredClone(page.server[name]);
        },
        async applyUserActions(actions) {
          page.writes.push(structuredClone(actions));
          if (page.failWrite) throw page.failWrite;
        },
      },
    },
    GristServiceContext: {
      getService: () => page.service,
      canEdit: () => canEdit,
      invalidateCache: (name) => page.invalidatedCaches.push(name),
      onServiceChange(listener) {
        page.serviceListeners.push(listener);
        return () => {
          const index = page.serviceListeners.indexOf(listener);
          if (index >= 0) page.serviceListeners.splice(index, 1);
        };
      },
    },
    ListePlanDateLinks: {
      toLinkRows(records, options) {
        page.linkRowOptions.push(options);
        return records
          .filter((record) => record.Service === 'Synthese' && record.Nom_projet === options.project)
          .map((record) => ({
            id: record.id, number: record.NumeroDocument, designation: record.Designation, type: record.Type_document,
            zone: record.Zone, service: record.Service, indice: record.Indice || '', date: record.DateDiffusion || null,
          }));
      },
      invalidate() { page.invalidations += 1; },
      showMessage(text) { page.statuses.push(text); },
    },
    getActiveListePlanTableName: async () => T,
    syncPlanningProjetIndicesFromListeDePlan: async () => { page.syncs += 1; },
  };
  page.api = createDateLinksDialog({ root });

  const dialog = () => document.body.findAll((node) => node.tagName === 'DIALOG')[0] || null;
  const find = (predicate) => (dialog() ? dialog().findAll(predicate) : []);
  const byClass = (name) => find((node) => hasClass(node, name));
  return Object.assign(page, {
    dialog,
    find,
    byClass,
    buttonOf: (name) => find((node) => node.tagName === 'BUTTON' && hasClass(node, name))[0],
    selects: () => find((node) => node.tagName === 'SELECT'),
    optionsOf: (select) => select.children.filter((node) => node.tagName === 'OPTION').map((node) => node.value),
    choose(select, value) {
      select.value = value;
      select.dispatch('change');
    },
    message: () => textOf(byClass('sdp-message')[0]),
    notice: () => {
      const node = byClass('ldl-notice')[0];
      return node && !node.hidden ? textOf(node) : '';
    },
    summaries: () => byClass('ldl-link-summary').map(textOf),
    copyBox: () => byClass('ldl-copy')[0],
    copyCheck: () => find((node) => node.tagName === 'INPUT' && node.type === 'checkbox')[0],
    differences: () => {
      const box = byClass('ldl-differences')[0];
      if (!box || box.hidden) return null;
      return {
        title: textOf(box.findAll((node) => hasClass(node, 'ldl-diff-title'))[0]),
        lines: box.findAll((node) => node.tagName === 'LI').map(textOf),
      };
    },
    async openWindow() {
      button.dispatch('click');
      await settle();
    },
    async save() {
      page.buttonOf('sdp-btn-save').dispatch('click');
      await settle();
    },
    changeService(selectedService) {
      page.service = selectedService;
      page.serviceListeners.slice().forEach((listener) => listener({ selectedService }, { selectedService }));
    },
    restore() {
      const open = dialog();
      if (open) open.close();
      restoreGlobals();
    },
  });
}

const kinds = (actions) => actions.map(([kind, table]) => `${kind} ${table}`);
const writtenConfig = (action) => getServiceCodification(action[3].Codification, 'Synthese').config;

// --- Bouton « Paramètre » ---

test('« Paramètre » : visible en Synthèse, caché après le passage à « Structure », revenu en Synthèse', () => {
  const page = createPage();
  try {
    assert.equal(page.button.hidden, false, 'Synthèse : visible');
    page.changeService('Structure');
    assert.equal(page.button.hidden, true, 'Structure : caché');
    page.changeService('Synthese');
    assert.equal(page.button.hidden, false);
  } finally {
    page.restore();
  }
  const other = createPage({ service: 'Structure' });
  try {
    assert.equal(other.button.hidden, true, 'ouvert en Structure : caché dès le départ');
    other.api.syncButton();
    assert.equal(other.button.hidden, true);
  } finally {
    other.restore();
  }
});

test('« Paramètre » sans projet choisi : message près du bouton, pas de fenêtre, aucune lecture', async () => {
  const page = createPage({ project: '' });
  try {
    await page.openWindow();
    assert.equal(page.dialog(), null);
    assert.deepEqual(page.statuses, ["Choisissez d'abord un projet."]);
    assert.deepEqual(page.fetches, []);
  } finally {
    page.restore();
  }
});

// --- Ouverture ---

test('ouverture : titre, lien enregistré RSX ⇄ TER et son résumé, lecture fraîche de Projets2 et de la liste', async () => {
  const page = createPage();
  try {
    await page.openWindow();
    const dialog = page.dialog();
    assert.ok(dialog, 'fenêtre ajoutée');
    assert.equal(dialog.open, true, 'ouverte (showModal)');
    assert.ok(hasClass(dialog, 'sdp-dialog') && hasClass(dialog, 'ldl-dialog'));
    assert.equal(textOf(page.find((node) => node.tagName === 'H3')[0]), 'Paramètres — HOTEL DIEU');
    assert.equal(textOf(page.find((node) => node.tagName === 'H4')[0]), 'Liens de dates');
    assert.equal(textOf(page.byClass('ldl-help')[0]), HELP);

    assert.equal(page.byClass('ldl-link').length, 1, 'une ligne de lien');
    const selects = page.selects();
    assert.deepEqual(selects.map((select) => select.value), [RSX, TER]);
    assert.deepEqual(
      selects.map((select) => select.getAttribute('aria-label')),
      ['Premier type de document', 'Second type de document'],
      'deux listes, deux libellés distincts'
    );
    assert.deepEqual(page.optionsOf(selects[0]), ['', RSX, RES, TER], 'types de la codification');
    assert.equal(textOf(page.byClass('ldl-arrow')[0]), '⇄');
    const remove = page.buttonOf('ldl-remove');
    assert.equal(textOf(remove), '✕');
    assert.equal(remove.getAttribute('aria-label'), 'Supprimer ce lien');
    assert.equal(textOf(page.buttonOf('ldl-add')), '+ Ajouter un lien');
    assert.deepEqual(page.summaries(), ['✓ 2 paires · ⚠ sans document lié : 3001']);

    const close = page.find((node) => node.id === 'ldl-close')[0];
    assert.equal(textOf(close), '✕');
    assert.equal(close.getAttribute('aria-label'), 'Fermer');
    assert.equal(textOf(page.buttonOf('sdp-btn-cancel')), 'Annuler');
    assert.equal(textOf(page.buttonOf('sdp-btn-save')), 'Enregistrer');
    assert.equal(page.buttonOf('sdp-btn-save').disabled, false);
    assert.equal(page.notice(), '');
    assert.equal(page.message(), '');

    assert.deepEqual(page.fetches.map(([name]) => name).sort(), ['Projets2', T].sort());
    page.fetches.forEach(([, options]) => assert.deepEqual(options, { forceRefresh: true, forceRawRefresh: true }));
    assert.deepEqual(page.invalidatedCaches.sort(), ['Projets2', T].sort(), 'cache du contexte vidé avant lecture');
    assert.deepEqual(page.linkRowOptions, [{ project: PROJECT, projectId: 7, service: 'Synthese' }]);
  } finally {
    page.restore();
  }
});

test('sans lien enregistré : une ligne vide et « Enregistrer » actif ; raisons quand le lien est incomplet ou en double', async () => {
  const page = createPage({ server: createServer({ raw: codification({ dateLinks: null }) }) });
  try {
    await page.openWindow();
    const save = page.buttonOf('sdp-btn-save');
    let selects = page.selects();
    assert.deepEqual(selects.map((select) => select.value), ['', '']);
    assert.equal(save.disabled, false, 'rien à valider');
    assert.equal(page.message(), '');
    assert.deepEqual(page.summaries(), ['']);

    page.choose(selects[0], RSX);
    assert.equal(save.disabled, true);
    assert.equal(page.message(), 'Choisissez les deux types.');

    page.choose(selects[1], RSX);
    assert.equal(save.disabled, true);
    assert.equal(page.message(), 'Choisissez deux types différents.');
    assert.deepEqual(page.summaries(), [''], 'pas de résumé pour un lien invalide');

    page.choose(selects[1], TER);
    assert.equal(save.disabled, false);
    assert.equal(page.message(), '');
    assert.deepEqual(page.summaries(), ['✓ 2 paires · ⚠ sans document lié : 3001']);

    page.buttonOf('ldl-add').dispatch('click');
    assert.equal(page.byClass('ldl-link').length, 2);
    selects = page.selects();
    assert.equal(page.document.activeElement, selects[2], 'le focus va au nouveau lien');
    page.choose(selects[2], TER);
    page.choose(selects[3], RSX);
    assert.equal(save.disabled, true);
    assert.equal(page.message(), 'Ce lien existe déjà.');
  } finally {
    page.restore();
  }
});

test('lien vers un type retiré de la codification : l’option reste proposée et sélectionnée', async () => {
  const page = createPage({ server: createServer({ raw: codification({ dateLinks: [[RSX, FOU]] }) }) });
  try {
    await page.openWindow();
    const [first, second] = page.selects();
    assert.deepEqual(page.optionsOf(second), ['', RSX, RES, TER, FOU]);
    assert.equal(first.value, RSX);
    assert.equal(second.value, FOU);
    assert.deepEqual(page.summaries(), ['✓ 0 paire · ⚠ sans document lié : 3000, 3001, 3100']);
  } finally {
    page.restore();
  }
});

// --- Rattrapage ---

test('rattrapage : « Recopier les 2 dates manquantes » cochée, différence listée en jj/mm/aaaa', async () => {
  const page = createPage();
  try {
    await page.openWindow();
    assert.equal(page.copyBox().hidden, false);
    assert.equal(textOf(page.copyBox()), 'Recopier les 2 dates manquantes');
    assert.equal(page.copyCheck().checked, true, 'cochée par défaut');
    assert.deepEqual(page.differences(), {
      title: '1 indice avec des dates différentes, laissé tel quel :',
      lines: ['3100 ⇄ 5100 · indice A : 05/12/2026 ≠ 08/12/2026'],
    });
  } finally {
    page.restore();
  }
});

test('rattrapage recalculé à chaque changement de lien (liens valides seulement)', async () => {
  const page = createPage();
  try {
    await page.openWindow();
    const [, second] = page.selects();
    // RSX ⇄ RES : 3000 et 4000 forment une paire, 4000 n'a aucune ligne : rien à recopier.
    page.choose(second, RES);
    assert.deepEqual(page.summaries(), ['✓ 1 paire · ⚠ sans document lié : 3001, 3100']);
    assert.equal(page.copyBox().hidden, true, 'aucune date à recopier : pas de case');
    assert.equal(page.differences(), null);
    // Lien invalide (même type) : plus aucun lien valide, rien à recopier.
    page.choose(second, RSX);
    assert.equal(page.copyBox().hidden, true);
    page.choose(second, TER);
    assert.equal(textOf(page.copyBox()), 'Recopier les 2 dates manquantes');
    assert.equal(page.differences().lines.length, 1);
  } finally {
    page.restore();
  }
});

test('plus de 10 différences : 10 lignes puis « … et 2 autres »', async () => {
  const documents = [];
  const rows = [];
  for (let i = 1; i <= 12; i += 1) {
    const level = `R${String(i).padStart(2, '0')}`;
    documents.push(doc(String(6000 + i), RSX, 'ZONE 3', level), doc(String(7000 + i), TER, 'ZONE 3', level));
    rows.push(
      planRow(100 + i, String(6000 + i), RSX, 'ZONE 3', 'A', '2026-12-01'),
      planRow(200 + i, String(7000 + i), TER, 'ZONE 3', 'A', '2026-12-02'),
    );
  }
  const page = createPage({ server: createServer({ raw: codification({ documents }), rows }) });
  try {
    await page.openWindow();
    const differences = page.differences();
    assert.equal(differences.title, '12 indices avec des dates différentes, laissés tels quels :');
    assert.equal(differences.lines.length, 11);
    assert.equal(differences.lines[0], '6001 ⇄ 7001 · indice A : 01/12/2026 ≠ 02/12/2026');
    assert.equal(differences.lines[9], '6010 ⇄ 7010 · indice A : 01/12/2026 ≠ 02/12/2026');
    assert.equal(differences.lines[10], '… et 2 autres');
    assert.equal(page.copyBox().hidden, true, 'rien à recopier');
  } finally {
    page.restore();
  }
});

// --- Enregistrer ---

test('« Enregistrer » : un seul envoi (Projets2 puis rattrapage), fenêtre fermée, liens relus, statut', async () => {
  const page = createPage();
  try {
    await page.openWindow();
    page.fetches.length = 0;
    await page.save();

    assert.equal(page.writes.length, 1, 'un seul applyUserActions');
    const [actions] = page.writes;
    assert.deepEqual(kinds(actions), ['UpdateRecord Projets2', `AddRecord ${T}`, `AddRecord ${T}`]);
    assert.equal(actions[0][2], 7);
    const config = writtenConfig(actions[0]);
    assert.deepEqual(config.dateLinks, [[RSX, TER]]);
    assert.deepEqual(config.documents, DOCUMENTS, 'registre gardé');
    assert.deepEqual(actions.slice(1), [
      ['AddRecord', T, null, {
        NumeroDocument: '5000', Type_document: TER, Designation: 'HTD-5000', Nom_projet: PROJECT,
        Zone: 'ZONE 1A', Indice: '0', DateDiffusion: '2026-12-01', Service: 'Synthese',
      }],
      ['AddRecord', T, null, {
        NumeroDocument: '3000', Type_document: RSX, Designation: 'HTD-3000', Nom_projet: PROJECT,
        Zone: 'ZONE 1A', Indice: 'A', DateDiffusion: '2026-12-03', Service: 'Synthese',
      }],
    ]);
    assert.deepEqual(page.fetches.map(([name]) => name).sort(), ['Projets2', T].sort(), 'relecture avant écriture');
    assert.equal(page.dialog(), null, 'fenêtre fermée');
    assert.equal(page.invalidations, 1);
    assert.equal(page.syncs, 1, 'dates recopiées : synchro du planning');
    assert.deepEqual(page.statuses, ['Liens enregistrés · 2 dates recopiées']);
    assert.deepEqual(page.errors, []);
  } finally {
    page.restore();
  }
});

test('case décochée : seulement l’action Projets2, statut « Liens enregistrés », pas de synchro', async () => {
  const page = createPage();
  try {
    await page.openWindow();
    const check = page.copyCheck();
    check.checked = false;
    check.dispatch('change');
    await page.save();

    assert.equal(page.writes.length, 1);
    assert.deepEqual(kinds(page.writes[0]), ['UpdateRecord Projets2']);
    assert.equal(page.dialog(), null);
    assert.equal(page.invalidations, 1);
    assert.equal(page.syncs, 0);
    assert.deepEqual(page.statuses, ['Liens enregistrés']);
  } finally {
    page.restore();
  }
});

test('lien retiré puis « Enregistrer » : la clé dateLinks disparaît de la codification', async () => {
  const page = createPage();
  try {
    await page.openWindow();
    page.buttonOf('ldl-remove').dispatch('click');
    assert.equal(page.byClass('ldl-link').length, 0);
    assert.equal(page.copyBox().hidden, true);
    assert.equal(page.buttonOf('sdp-btn-save').disabled, false);
    await page.save();

    assert.deepEqual(kinds(page.writes[0]), ['UpdateRecord Projets2']);
    const config = writtenConfig(page.writes[0][0]);
    assert.equal('dateLinks' in config, false);
    assert.deepEqual(config.documents, DOCUMENTS);
    assert.deepEqual(page.statuses, ['Liens enregistrés']);
  } finally {
    page.restore();
  }
});

test('cellule Codification modifiée ailleurs depuis l’ouverture : rien n’est écrit, message dans la fenêtre', async () => {
  const page = createPage();
  try {
    await page.openWindow();
    page.server.Projets2.Codification = [codification({ documents: [...DOCUMENTS, doc('3200', RSX, 'ZONE 1A', 'R02')] })];
    await page.save();

    assert.deepEqual(page.writes, []);
    assert.ok(page.dialog(), 'la fenêtre reste ouverte');
    assert.equal(page.message(), CHANGED);
    assert.equal(page.invalidations, 0);
    assert.deepEqual(page.statuses, []);
  } finally {
    page.restore();
  }
});

test('écriture refusée par Grist : la fenêtre reste ouverte avec l’erreur, signalée en console', async () => {
  const page = createPage();
  try {
    await page.openWindow();
    page.failWrite = new Error('accès refusé');
    await page.save();

    assert.equal(page.writes.length, 1);
    assert.ok(page.dialog(), 'la fenêtre reste ouverte');
    assert.equal(page.message(), 'Écriture impossible : accès refusé');
    assert.equal(page.errors.length, 1);
    assert.equal(page.buttonOf('sdp-btn-save').disabled, false, 'on peut réessayer');
    assert.equal(page.invalidations, 0);
    assert.deepEqual(page.statuses, []);
  } finally {
    page.restore();
  }
});

// --- Fenêtre consultable seulement ---

test('lecture seule : bandeau, listes et « Enregistrer » désactivés, rien n’est écrit', async () => {
  const page = createPage({ canEdit: false });
  try {
    await page.openWindow();
    assert.equal(page.notice(), READ_ONLY);
    assert.deepEqual(page.selects().map((select) => select.value), [RSX, TER], 'les liens restent visibles');
    page.selects().forEach((select) => assert.equal(select.disabled, true));
    assert.equal(page.buttonOf('sdp-btn-save').disabled, true);
    assert.equal(page.buttonOf('ldl-add').disabled, true);
    assert.equal(page.buttonOf('ldl-remove').disabled, true);
    assert.equal(page.copyCheck().disabled, true);
    await page.save();
    assert.deepEqual(page.writes, []);
  } finally {
    page.restore();
  }
});

test('sans codification : « Créez d’abord les documents… », rien à modifier', async () => {
  const page = createPage({ server: createServer({ raw: '' }) });
  try {
    await page.openWindow();
    assert.equal(page.notice(), NO_CODIFICATION);
    assert.deepEqual(page.selects(), []);
    assert.equal(page.buttonOf('sdp-btn-save').disabled, true);
    await page.save();
    assert.deepEqual(page.writes, []);
  } finally {
    page.restore();
  }
});

test('cellule Codification illisible : message, rien à modifier', async () => {
  const page = createPage({ server: createServer({ raw: '{pas du json' }) });
  try {
    await page.openWindow();
    assert.equal(page.notice(), INVALID);
    assert.deepEqual(page.selects(), []);
    assert.equal(page.buttonOf('sdp-btn-save').disabled, true);
  } finally {
    page.restore();
  }
});

test('« Annuler », ✕ et Échap ferment sans rien écrire', async () => {
  for (const closeWith of ['cancel-button', 'close-button', 'escape']) {
    const page = createPage();
    try {
      await page.openWindow();
      page.choose(page.selects()[1], RES);
      const dialog = page.dialog();
      if (closeWith === 'cancel-button') page.buttonOf('sdp-btn-cancel').dispatch('click');
      if (closeWith === 'close-button') page.find((node) => node.id === 'ldl-close')[0].dispatch('click');
      if (closeWith === 'escape') {
        assert.equal(dialog.dispatch('cancel'), true, 'Échap n’est pas bloqué hors écriture');
        dialog.close();
      }
      await settle();
      assert.equal(page.dialog(), null, `${closeWith} : fenêtre retirée`);
      assert.deepEqual(page.writes, [], `${closeWith} : rien d’écrit`);
      assert.deepEqual(page.statuses, []);
    } finally {
      page.restore();
    }
  }
});

test('passage à un autre service : la fenêtre se ferme sans écrire', async () => {
  const page = createPage();
  try {
    await page.openWindow();
    page.changeService('Structure');
    assert.equal(page.dialog(), null);
    assert.deepEqual(page.writes, []);
  } finally {
    page.restore();
  }
});

// --- Page ---

test('index.html : « Paramètre » dans le bloc « Ajouter documents », feuille et script de la fenêtre', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const block = html.slice(html.indexOf('<button id="btn-ajouter-docs">'), html.indexOf('<span id="dateLinksStatus"'));
  assert.match(block, /<button id="btn-parametre" type="button" data-service-context-navigation title="Lier les dates de types de document \(même zone, même étage, même indice\)" hidden>Paramètre<\/button>/);
  assert.equal(html.split('id="btn-parametre"').length, 2);
  assert.match(html, /<link rel="stylesheet" href="\.\.\/shared\/synthese-document-plan-dialog\.css">\r?\n\s*<link rel="stylesheet" href="date-links-dialog\.css">/);
  assert.match(html, /<script src="date-links\.js" defer><\/script>\r?\n\s*<script src="date-links-dialog\.js" defer><\/script>/);
});
