'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'AjouterDocuments.js'), 'utf8');

// Élément factice : toute propriété inconnue est une fonction sans effet.
function fakeElement(extra = {}) {
  const listeners = {};
  const base = {
    value: '',
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    children: [],
    listeners,
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener() {},
    ...extra,
  };
  return new Proxy(base, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === 'symbol' || key === 'then') return undefined;
      return () => undefined;
    },
    set(target, key, value) { target[key] = value; return true; },
  });
}

function setup() {
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, fakeElement());
    return elements.get(id);
  };
  const state = { available: true, opened: [], showModal: 0, fetches: 0, alerts: 0 };
  get('projectDropdown').value = 'Projet X';
  get('lp-add-docs-dialog').showModal = () => { state.showModal += 1; };
  const document = {
    readyState: 'complete',
    getElementById: get,
    querySelector: () => fakeElement(),
    querySelectorAll: () => [],
    createElement: () => fakeElement(),
    addEventListener() {},
  };
  const sandbox = {
    document,
    console,
    alert: () => { state.alerts += 1; },
    setTimeout, clearTimeout,
    Promise,
    HTMLInputElement: class {}, HTMLElement: class {}, HTMLSelectElement: class {}, HTMLTextAreaElement: class {},
    grist: { docApi: { fetchTable: async () => { state.fetches += 1; return {}; } } },
    GristSyntheseDocumentPlanDialog: {
      isAvailable: () => state.available,
      openIfAvailable: ({ project }) => {
        if (!state.available) return false;
        state.opened.push(project);
        return true;
      },
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox);
  state.fetches = 0;
  return { state, get };
}

const fire = (el, type) => (el.listeners[type] || []).forEach((fn) => fn({}));

test('Synthèse : le bouton ouvre la fenêtre du planning, pas l ancienne', () => {
  const { state, get } = setup();
  fire(get('btn-ajouter-docs'), 'click');
  assert.deepEqual(state.opened, ['Projet X']);
  assert.equal(state.showModal, 0);
});

test('Structure : le même bouton ouvre l ancienne fenêtre', () => {
  const { state, get } = setup();
  state.available = false;
  fire(get('btn-ajouter-docs'), 'click');
  assert.deepEqual(state.opened, []);
  assert.equal(state.showModal, 1);
});

test('Synthèse : pointerdown ne lance pas le pré-chargement', () => {
  const { state, get } = setup();
  fire(get('btn-ajouter-docs'), 'pointerdown');
  assert.equal(state.fetches, 0);
});

test('Synthèse : le changement de projet ne lance pas le pré-chargement', () => {
  const { state, get } = setup();
  fire(get('projectDropdown'), 'change');
  assert.equal(state.fetches, 0);
});

test('Structure : pointerdown lance le pré-chargement', () => {
  const { state, get } = setup();
  state.available = false;
  fire(get('btn-ajouter-docs'), 'pointerdown');
  assert.ok(state.fetches > 0);
});
