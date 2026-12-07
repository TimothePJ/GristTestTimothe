// Mise à jour des lignes et des barres données à vis-timeline : seul ce qui a changé lui est
// envoyé, et dans un ordre où une barre a toujours sa ligne.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "assets", "js", "ui", "dataSetSync.js")
).href;

const load = () => import(moduleUrl);

// Jeu de données à la manière de vis-timeline : `update` ajoute ou fusionne, `remove` retire.
// Chaque appel est noté dans `log`.
class FakeDataSet {
  constructor(name, log) {
    this.name = name;
    this.log = log;
    this.records = new Map();
  }

  get(id) {
    return this.records.get(id) ?? null;
  }

  update(records) {
    this.log.push(`${this.name}.update ${records.map((record) => record.id).join(",")}`);
    records.forEach((record) => {
      this.records.set(record.id, { ...this.records.get(record.id), ...record });
    });
  }

  remove(ids) {
    this.log.push(`${this.name}.remove ${ids.join(",")}`);
    ids.forEach((id) => this.records.delete(id));
  }
}

function setup() {
  const log = [];
  return {
    log,
    target: {
      groupsDataSet: new FakeDataSet("lignes", log),
      itemsDataSet: new FakeDataSet("barres", log),
      groupFingerprints: new Map(),
      itemFingerprints: new Map(),
    },
  };
}

const row = (number, extra = {}) => ({ id: `ms-${number}`, taskLabel: `Ligne ${number}`, ...extra });
const bar = (number, extra = {}) => ({ id: `ms-${number}-task`, group: `ms-${number}`, ...extra });

test("au premier affichage, les lignes sont données avant leurs barres", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();

  const changed = syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });

  assert.equal(changed, true);
  assert.deepEqual(log, ["lignes.update ms-1,ms-2", "barres.update ms-1-task,ms-2-task"]);
});

test("ce qui n'a pas changé n'est pas renvoyé à vis-timeline", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });
  log.length = 0;

  // Mêmes contenus, objets neufs : c'est le contenu qui compte.
  const changed = syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });

  assert.equal(changed, false);
  assert.deepEqual(log, []);
});

test("une ligne modifiée est la seule renvoyée", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });
  log.length = 0;

  const changed = syncRowsAndBars({
    ...target,
    groups: [row(1), row(2, { startLabel: "02/03/2026" })],
    items: [bar(1), bar(2)],
  });

  assert.equal(changed, true);
  assert.deepEqual(log, ["lignes.update ms-2"]);
});

test("quand la bande se déplace, les barres partent avant leurs lignes et arrivent après", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });
  log.length = 0;

  // La ligne 1 sort de la bande, la ligne 3 y entre.
  syncRowsAndBars({ ...target, groups: [row(2), row(3)], items: [bar(2), bar(3)] });

  assert.deepEqual(log, [
    "barres.remove ms-1-task",
    "lignes.remove ms-1",
    "lignes.update ms-3",
    "barres.update ms-3-task",
  ]);
  assert.deepEqual([...target.groupsDataSet.records.keys()], ["ms-2", "ms-3"]);
  assert.deepEqual([...target.itemsDataSet.records.keys()], ["ms-2-task", "ms-3-task"]);
});

test("quand une barre arrive, la liste des lignes est déjà celle voulue", async () => {
  const { syncRowsAndBars } = await load();
  const { target } = setup();
  const spacer = { id: "ms-row-spacer-top", isRowSpacer: true };
  syncRowsAndBars({ ...target, groups: [spacer, row(5), row(6)], items: [bar(5), bar(6)] });

  // vis-timeline place une barre dès qu'il la reçoit, selon les lignes qu'il connaît à cet
  // instant : la première ligne du planning n'a pas la même marge que les autres. Une ligne
  // vide encore là, ou une ligne pas encore arrivée, fausserait ce placement.
  const rowsSeenByBars = [];
  const stockUpdate = target.itemsDataSet.update.bind(target.itemsDataSet);
  target.itemsDataSet.update = (records) => {
    rowsSeenByBars.push([...target.groupsDataSet.records.keys()]);
    stockUpdate(records);
  };

  // Retour en haut du planning : la ligne vide du dessus disparaît, les lignes 1 et 2 arrivent.
  syncRowsAndBars({ ...target, groups: [row(1), row(2), row(5)], items: [bar(1), bar(2), bar(5)] });

  assert.deepEqual(rowsSeenByBars, [["ms-5", "ms-1", "ms-2"]]);
});

test("une ligne revenue dans la bande est redonnée", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });
  syncRowsAndBars({ ...target, groups: [row(2), row(3)], items: [bar(2), bar(3)] });
  log.length = 0;

  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });

  assert.deepEqual(log, [
    "barres.remove ms-3-task",
    "lignes.remove ms-3",
    "lignes.update ms-1",
    "barres.update ms-1-task",
  ]);
});

test("un champ disparu d'un enregistrement est effacé chez vis-timeline", async () => {
  const { syncRowsAndBars } = await load();
  const { target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1, { rowStyle: { fill: "#0070C0" } })], items: [] });

  // vis-timeline fusionne à la mise à jour : sans effacement explicite, la couleur resterait.
  syncRowsAndBars({ ...target, groups: [row(1)], items: [] });

  const stored = target.groupsDataSet.get("ms-1");
  assert.equal(stored.rowStyle, undefined);
  assert.equal(stored.taskLabel, "Ligne 1");
});

test("une fois les empreintes oubliées (planning vidé), tout est redonné", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1)], items: [bar(1)] });
  target.groupsDataSet.records.clear();
  target.itemsDataSet.records.clear();
  target.groupFingerprints.clear();
  target.itemFingerprints.clear();
  log.length = 0;

  const changed = syncRowsAndBars({ ...target, groups: [row(1)], items: [bar(1)] });

  assert.equal(changed, true);
  assert.deepEqual(log, ["lignes.update ms-1", "barres.update ms-1-task"]);
});
