import test from "node:test";
import assert from "node:assert/strict";

import { FakeElement as BaseElement } from "./helpers/fakeDom.mjs";

class FakeElement extends BaseElement {
  constructor(tag, className) {
    super(tag, className);
    const base = this.classList;
    this.classList = {
      ...base,
      toggle: (name, force) => ((force === undefined ? !this.classes.has(name) : force)
        ? this.classes.add(name) : this.classes.delete(name)),
    };
    this.hidden = false;
    this.value = "";
    this.style = { setProperty: (name, value) => { this.style[name] = value; } };
  }

  append(...nodes) {
    nodes.forEach((node) => this.appendChild(node));
  }
}

// Une tâche Synthèse reliée à un document diffusé : le tableau affiche « A ✓ » (coche en CSS),
// la synchronisation écrit Realise / Date_Realise sans autre ligne de planning.
const gristCalls = { applied: [] };
const listePlan = { missing: false, project: "HOTEL DIEU" };
globalThis.document = Object.assign(new FakeElement("#document"), {
  createElement: (tag) => new FakeElement(tag),
  activeElement: null,
});
globalThis.Element = FakeElement;
globalThis.window = {
  location: { search: "" },
  localStorage: { getItem: () => null, setItem() {} },
  addEventListener() {},
  clearTimeout() {},
  setTimeout: () => 0,
  innerWidth: 1200,
  grist: {
    docApi: {
      fetchTable: async (name) => {
        if (name !== "ListePlan_NDC_COF" || listePlan.missing) throw new Error(`table inconnue ${name}`);
        return {
          id: [1],
          Nom_projet: [listePlan.project],
          Service: ["Synthese"],
          NumeroDocument: ["2001"],
          Indice: ["a"],
          DateDiffusion: ["2026-12-16"],
        };
      },
      applyUserActions: async (actions) => { gristCalls.applied.push(...actions); return []; },
    },
  },
};

const { buildRowModel, buildSections } = await import("../assets/js/services/syntheseTaskModel.js");
const { createSyntheseTaskTable, cellText } = await import("../assets/js/ui/syntheseTaskTable.js");
const { synchronizePlanningDerivedData } = await import("../assets/js/services/planningSyncCoordinator.js");

const taskRow = (fields = {}) => ({
  id: 7,
  NomProjet: "HOTEL DIEU",
  Service: "Synthese",
  Taches: "PLAN DE SYNTHESE SS1",
  Type_doc: "",
  Zone: "Zone 1",
  Groupe: "SS1",
  Etage: false,
  ID2: "2001",
  Indice: "A",
  Diff_coffrage: "2026-01-05",
  Diff_armature: "2026-01-06",
  Duree_1: 2,
  Realise: 100,
  Date_Realise: "2026-12-16",
  ...fields,
});

function taskLineOf(row) {
  const lines = buildRowModel(buildSections({ rows: [row] }));
  return lines.find((line) => line.kind === "task");
}

function findAll(node, predicate, found = []) {
  node.children.forEach((child) => {
    if (predicate(child)) found.push(child);
    findAll(child, predicate, found);
  });
  return found;
}

test("la ligne de tâche porte done et doneDate d'après Realise et Date_Realise", () => {
  const line = taskLineOf(taskRow());
  assert.equal(line.done, true);
  assert.equal(line.doneDate.getFullYear(), 2026);
  assert.equal(line.doneDate.getMonth(), 11);
  assert.equal(line.doneDate.getDate(), 16);
  const open = taskLineOf(taskRow({ Realise: 0, Date_Realise: null }));
  assert.equal(open.done, false);
  assert.equal(open.doneDate, null);
});

test("la cellule Indice d'une tâche réalisée a is-done et le titre « Diffusé le … » ; le texte reste l'indice", () => {
  const line = taskLineOf(taskRow());
  assert.equal(cellText(line, "indice"), "A");
  const host = new FakeElement("div");
  const table = createSyntheseTaskTable(host, {});
  table.render([line], { editable: true });
  const cell = findAll(host, (el) => el.classes.has("stt-cell--indice") && el.dataset.field === "indice")[0];
  assert.ok(cell, "cellule Indice rendue");
  assert.equal(cell.classList.contains("is-done"), true);
  // Fin prévue en janvier : l'écart de retard s'ajoute à la date.
  assert.match(cell.title, /^Diffusé le 16\/12\/2026 · \d+ j de retard$/);
  assert.equal(cell.textContent, "A");
});

test("une tâche non réalisée n'a ni is-done ni titre", () => {
  const line = taskLineOf(taskRow({ Realise: 0, Date_Realise: null }));
  const host = new FakeElement("div");
  createSyntheseTaskTable(host, {}).render([line], { editable: true });
  const cell = findAll(host, (el) => el.classes.has("stt-cell--indice") && el.dataset.field === "indice")[0];
  assert.equal(cell.classList.contains("is-done"), false);
  assert.ok(!cell.title);
});

test("la synchronisation écrit Realise / Date_Realise d'une tâche reliée, sans autre ligne de planning", async () => {
  gristCalls.applied.length = 0;
  const result = await synchronizePlanningDerivedData({
    planningRows: [taskRow({ Realise: 0, Date_Realise: null })],
    selectedProject: "HOTEL DIEU",
    projectAvancementConfigs: [],
    realisationTargetLookup: new Map(),
  });
  assert.equal(result.updatedCount, 1);
  assert.deepEqual(gristCalls.applied, [
    ["UpdateRecord", "Planning_Projet", 7, { Realise: 100, Date_Realise: "2026-12-16" }],
  ]);
});

const runSync = (row, projectAvancementConfigs = []) => synchronizePlanningDerivedData({
  planningRows: [row],
  selectedProject: "HOTEL DIEU",
  projectAvancementConfigs,
  realisationTargetLookup: new Map(),
});

test("ListePlan illisible : une tâche réalisée n'est pas remise à zéro et rien n'est écrit", async () => {
  gristCalls.applied.length = 0;
  listePlan.missing = true;
  try {
    const result = await runSync(taskRow());
    assert.equal(result.updatedCount, 0);
    assert.deepEqual(gristCalls.applied, []);
  } finally {
    listePlan.missing = false;
  }
});

test("Nom_projet de ListePlan donné comme identifiant de référence : la tâche est réalisée", async () => {
  gristCalls.applied.length = 0;
  listePlan.project = 12;
  try {
    const result = await runSync(
      taskRow({ Realise: 0, Date_Realise: null }),
      [{ projectId: "12", projectName: "HOTEL DIEU" }]
    );
    assert.equal(result.updatedCount, 1);
    assert.deepEqual(gristCalls.applied, [
      ["UpdateRecord", "Planning_Projet", 7, { Realise: 100, Date_Realise: "2026-12-16" }],
    ]);
  } finally {
    listePlan.project = "HOTEL DIEU";
  }
});

test("une tâche déjà à jour : aucune écriture", async () => {
  gristCalls.applied.length = 0;
  const result = await runSync(taskRow());
  assert.equal(result.updatedCount, 0);
  assert.deepEqual(gristCalls.applied, []);
});

test("coche de l'indice réalisé : écart en marge (l'espace de tête disparaît dans une cellule flex)", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../assets/css/styles.css", import.meta.url), "utf8");
  const rule = /\.stt-cell--indice\.is-done::after\s*\{([^}]*)\}/.exec(css);
  assert.ok(rule, "règle ::after de la cellule Indice réalisée");
  assert.match(rule[1], /content:\s*"✓";/);
  assert.match(rule[1], /margin-left:\s*\.3em;/);
  assert.match(rule[1], /color:\s*#15803d;/);
});

test("cellule Indice : tâche diffusée en retard → is-tone-late-done, titre avec l'écart, coche conservée", () => {
  const line = taskLineOf(taskRow({ Date_Realise: "2026-12-16" }));
  const host = new FakeElement("div");
  createSyntheseTaskTable(host, {}).render([line], { editable: true, today: new Date(2026, 11, 18) });
  const cell = findAll(host, (el) => el.classes.has("stt-cell--indice") && el.dataset.field === "indice")[0];
  assert.equal(cell.classList.contains("is-tone-late-done"), true);
  assert.equal(cell.classList.contains("is-done"), true);
  assert.match(cell.title, /^Diffusé le 16\/12\/2026 · \d+ j de retard$/);
});

test("cellule Indice : tâche non diffusée dont la fin est passée → is-tone-overdue", () => {
  const line = taskLineOf(taskRow({ Realise: 0, Date_Realise: null }));
  const host = new FakeElement("div");
  createSyntheseTaskTable(host, {}).render([line], { editable: true, today: new Date(2026, 11, 18) });
  const cell = findAll(host, (el) => el.classes.has("stt-cell--indice") && el.dataset.field === "indice")[0];
  assert.equal(cell.classList.contains("is-tone-overdue"), true);
  assert.equal(cell.classList.contains("is-done"), false);
  assert.match(cell.title, /^Pas encore diffusé · \d+ j de retard$/);
});

test("couleurs de l'Indice : vert, orange, rouge ; trait de diffusion en retard orange", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../assets/css/styles.css", import.meta.url), "utf8");
  const color = (selector) => new RegExp(`${selector.replace(/[.]/g, "\\.")}\\s*\\{[^}]*color:\\s*(#[0-9a-f]{6})`).exec(css)?.[1];
  assert.equal(color(".stt-cell--indice.is-tone-on-time"), "#2e7d32");
  assert.equal(color(".stt-cell--indice.is-tone-late-done"), "#b45309");
  assert.equal(color(".stt-cell--indice.is-tone-overdue"), "#c00000");
  assert.equal(color(".stg-diffusion.is-late"), "#b45309");
});
