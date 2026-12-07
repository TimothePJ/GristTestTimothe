// Mise à jour des lignes et des barres données à vis-timeline (planning Structure) : seul ce qui a
// changé lui est envoyé, et dans un ordre où une barre a toujours sa ligne. Repris des essais du
// widget MS Project (MS Project/tests/dataSetSync.test.cjs), même comportement attendu.
import test from "node:test";
import assert from "node:assert/strict";

const load = () => import("../assets/js/ui/planningDataSetSync.js");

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

  getIds() {
    return [...this.records.keys()];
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

const row = (number, extra = {}) => ({ id: `g-${number}`, taskLabel: `Ligne ${number}`, ...extra });
const bar = (number, extra = {}) => ({ id: `g-${number}-p`, group: `g-${number}`, ...extra });

test("au premier affichage, les lignes sont données avant leurs barres", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();

  const changed = syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });

  assert.equal(changed, true);
  assert.deepEqual(log, ["lignes.update g-1,g-2", "barres.update g-1-p,g-2-p"]);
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
  assert.deepEqual(log, ["lignes.update g-2"]);
});

test("quand la bande se déplace, les barres partent avant leurs lignes et arrivent après", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });
  log.length = 0;

  // La ligne 1 sort de la bande, la ligne 3 y entre.
  syncRowsAndBars({ ...target, groups: [row(2), row(3)], items: [bar(2), bar(3)] });

  assert.deepEqual(log, [
    "barres.remove g-1-p",
    "lignes.remove g-1",
    "lignes.update g-3",
    "barres.update g-3-p",
  ]);
  assert.deepEqual([...target.groupsDataSet.records.keys()], ["g-2", "g-3"]);
  assert.deepEqual([...target.itemsDataSet.records.keys()], ["g-2-p", "g-3-p"]);
});

test("quand une barre arrive, la liste des lignes est déjà celle voulue", async () => {
  const { syncRowsAndBars } = await load();
  const { target } = setup();
  const spacer = { id: "planning-row-spacer-top", isRowSpacer: true };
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

  assert.deepEqual(rowsSeenByBars, [["g-5", "g-1", "g-2"]]);
});

test("une ligne revenue dans la bande est redonnée", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });
  syncRowsAndBars({ ...target, groups: [row(2), row(3)], items: [bar(2), bar(3)] });
  log.length = 0;

  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });

  assert.deepEqual(log, [
    "barres.remove g-3-p",
    "lignes.remove g-3",
    "lignes.update g-1",
    "barres.update g-1-p",
  ]);
});

test("un champ disparu d'un enregistrement est effacé chez vis-timeline", async () => {
  const { syncRowsAndBars } = await load();
  const { target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1, { rowStyle: { fill: "#0070C0" } })], items: [] });

  // vis-timeline fusionne à la mise à jour : sans effacement explicite, la couleur resterait.
  syncRowsAndBars({ ...target, groups: [row(1)], items: [] });

  const stored = target.groupsDataSet.get("g-1");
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
  assert.deepEqual(log, ["lignes.update g-1", "barres.update g-1-p"]);
});

// --- Empreintes données par le planning --------------------------------------------------------

test("l'empreinte d'une ligne peut venir du planning (mode édition compris)", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  let editing = "editing:0";
  const groupFingerprintOf = (record) => `${JSON.stringify(record)}|${editing}`;
  syncRowsAndBars({ ...target, groupFingerprintOf, groups: [row(1), row(2)], items: [bar(1)] });
  log.length = 0;

  // Mêmes données, mais l'édition s'active : la ligne doit être redessinée (glisser, durées).
  editing = "editing:1";
  const changed = syncRowsAndBars({ ...target, groupFingerprintOf, groups: [row(1), row(2)], items: [bar(1)] });

  assert.equal(changed, true);
  assert.deepEqual(log, ["lignes.update g-1,g-2"]);
});

test("l'empreinte d'une barre peut venir du planning", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  const known = new Map([["g-1-p", "empreinte-1"]]);
  const itemFingerprintOf = (record) => known.get(record.id) ?? JSON.stringify(record);
  syncRowsAndBars({ ...target, itemFingerprintOf, groups: [row(1)], items: [bar(1)] });
  log.length = 0;

  // Contenu différent mais même empreinte donnée : rien n'est renvoyé.
  syncRowsAndBars({ ...target, itemFingerprintOf, groups: [row(1)], items: [bar(1, { style: "x" })] });
  assert.deepEqual(log, []);

  known.set("g-1-p", "empreinte-2");
  syncRowsAndBars({ ...target, itemFingerprintOf, groups: [row(1)], items: [bar(1, { style: "x" })] });
  assert.deepEqual(log, ["barres.update g-1-p"]);
});

// --- vis-timeline et les empreintes ne racontent plus la même chose ----------------------------

test("une ligne restée chez vis-timeline sans être voulue est retirée, même inconnue des empreintes", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });
  // Ligne et barre arrivées chez vis-timeline sans passer par les empreintes.
  target.groupsDataSet.records.set("g-9", row(9));
  target.itemsDataSet.records.set("g-9-p", bar(9));
  log.length = 0;

  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });

  assert.deepEqual(log, ["barres.remove g-9-p", "lignes.remove g-9"]);
});

test("une ligne que les empreintes croient donnée mais que vis-timeline n'a pas est redonnée", async () => {
  const { syncRowsAndBars } = await load();
  const { log, target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });
  target.groupsDataSet.records.delete("g-2");
  target.itemsDataSet.records.delete("g-2-p");
  log.length = 0;

  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });

  assert.deepEqual(log, ["lignes.update g-2", "barres.update g-2-p"]);
});

test("après un refus de vis-timeline en cours de route, la synchronisation suivante remet tout d'aplomb", async () => {
  const { syncRowsAndBars } = await load();
  const { target } = setup();
  syncRowsAndBars({ ...target, groups: [row(1), row(2)], items: [bar(1), bar(2)] });

  // La bande se déplace ; vis-timeline lève une erreur à l'arrivée des nouvelles lignes.
  const stockUpdate = target.groupsDataSet.update.bind(target.groupsDataSet);
  target.groupsDataSet.update = () => {
    throw new Error("vis-timeline en panne");
  };
  const wanted = { groups: [row(2), row(3)], items: [bar(2), bar(3)] };
  assert.throws(() => syncRowsAndBars({ ...target, ...wanted }), /vis-timeline en panne/);

  target.groupsDataSet.update = stockUpdate;
  syncRowsAndBars({ ...target, ...wanted });

  assert.deepEqual([...target.groupsDataSet.records.keys()].sort(), ["g-2", "g-3"]);
  assert.deepEqual([...target.itemsDataSet.records.keys()].sort(), ["g-2-p", "g-3-p"]);
});

// --- Une synchronisation à la fois ----------------------------------------------------------------

test("sans autre demande en cours de route, la synchronisation ne passe qu'une fois", async () => {
  const { createSerialSync } = await load();
  let passes = 0;
  const run = createSerialSync(() => {
    passes += 1;
    return true;
  });

  assert.equal(run(), true);
  assert.equal(passes, 1);
});

test("une synchronisation demandée pendant qu'une autre s'applique attend, puis est rejouée avec les données du moment", async () => {
  const { createSerialSync, syncRowsAndBars } = await load();
  const { target } = setup();
  // Ce que le planning veut montrer ; un nouvel affichage le remplace.
  let wanted = { groups: [row(1, { sortIndex: 0 }), row(2, { sortIndex: 1 })], items: [bar(1), bar(2)] };
  const run = createSerialSync(() => syncRowsAndBars({ ...target, ...wanted }));
  run();

  // La ligne 1 sort de la bande. vis-timeline la retire de la page : le champ de date qu'elle
  // portait perd la main, la date s'enregistre, et le planning est redessiné aussitôt — avec
  // un autre ordre des lignes — alors que la première synchronisation n'a pas fini.
  const nested = [];
  const stockRemove = target.groupsDataSet.remove.bind(target.groupsDataSet);
  target.groupsDataSet.remove = (ids) => {
    stockRemove(ids);
    target.groupsDataSet.remove = stockRemove;
    wanted = { groups: [row(3, { sortIndex: 0 }), row(2, { sortIndex: 1 })], items: [bar(3), bar(2)] };
    nested.push(run());
  };
  wanted = { groups: [row(2, { sortIndex: 0 }), row(3, { sortIndex: 1 })], items: [bar(2), bar(3)] };
  const changed = run();

  assert.equal(changed, true);
  // La demande arrivée en cours de route n'a rien appliqué elle-même.
  assert.deepEqual(nested, [false]);
  // vis-timeline a le dernier état voulu, pas celui de la synchronisation interrompue.
  assert.equal(target.groupsDataSet.get("g-3").sortIndex, 0);
  assert.equal(target.groupsDataSet.get("g-2").sortIndex, 1);
  assert.deepEqual([...target.groupsDataSet.records.keys()].sort(), ["g-2", "g-3"]);
});

test("une erreur ne bloque pas les synchronisations suivantes", async () => {
  const { createSerialSync } = await load();
  let fail = true;
  const run = createSerialSync(() => {
    if (fail) throw new Error("panne");
    return true;
  });

  assert.throws(() => run(), /panne/);
  fail = false;
  assert.equal(run(), true);
});

test("des demandes qui se relancent sans fin s'arrêtent", async () => {
  const { createSerialSync } = await load();
  let passes = 0;
  const run = createSerialSync(() => {
    passes += 1;
    run();
    return true;
  });

  run();

  assert.ok(passes > 1 && passes <= 10, `${passes} passes`);
});
