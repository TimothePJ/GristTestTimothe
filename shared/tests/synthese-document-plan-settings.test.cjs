const test = require("node:test");
const assert = require("node:assert/strict");
const settings = require("../synthese-document-plan-settings.js");
const d = require("../synthese-document-plan-dialog.js");
const { foldText } = require("../document-codification-core.js");
const { FakeNode, createFakeDocument, textOf, installGlobals, hasClass } = require("./synthese-fake-dom.cjs");

const PATTERN = "PLAN DE SYNTHESE RESEAUX NIV {E}";
const CFG = {
  separator: "-", empty: "-",
  segments: [{ kind: "text", value: "HTD" }, { kind: "zone" }, { kind: "level" }, { kind: "type" }],
  zones: [{ name: "ZONE 1A", code: "Z1A" }, { name: "ZONE 2A", code: "Z2A" }],
  levels: [{ name: "RDB", code: "RDB" }, { name: "RDH", code: "RDH" }, { name: "R01", code: "R01" }],
  manualFloors: [], documents: [],
  types: [
    { type: "PLAN DE RESEAUX", code: "RSX", selected: true, start: 3000, levelStep: 100, zoneStep: 1, digits: 0,
      task: PATTERN, indices: ["0", "A", "B"], emitters: ["CET"] },
    { type: "PLAN DE RESERVATIONS", code: "RES", selected: false, start: 4000, levelStep: 100, zoneStep: 1, digits: 0,
      task: "", indices: ["0", "A", "B"], emitters: [] },
  ],
};
const clone = (value) => JSON.parse(JSON.stringify(value));

// --- Fonctions pures ---

test("numberingExamples : RSX 3000 / +100 / +1 → RDB·Z1A 3000, R01·Z1A 3200, RDB·Z2A 3001", () => {
  assert.deepEqual(settings.numberingExamples(CFG, CFG.types[0]), [
    { level: "RDB", zone: "Z1A", number: "3000" },
    { level: "R01", zone: "Z1A", number: "3200" },
    { level: "RDB", zone: "Z2A", number: "3001" },
  ]);
});

test("numberingExamples : seulement ceux qui existent ; codes du réglage (nom si code vide) ; chiffres min.", () => {
  const two = { ...clone(CFG), levels: [{ name: "RDB", code: "RCB" }, { name: "R01", code: "" }], zones: [{ name: "ZONE 1A", code: "Z1A" }] };
  assert.deepEqual(settings.numberingExamples(two, two.types[0]), [{ level: "RCB", zone: "Z1A", number: "3000" }], "pas de 3e niveau ni de 2e zone");
  const padded = { ...clone(CFG.types[0]), digits: 5 };
  assert.equal(settings.numberingExamples(CFG, padded)[0].number, "03000", "le type donné est utilisé, même retouché");
  const noZone = { ...clone(CFG), zones: [] };
  assert.deepEqual(settings.numberingExamples(noZone, CFG.types[0]).map((e) => [e.level, e.zone, e.number]), [["RDB", "", "3000"], ["R01", "", "3200"]]);
  assert.deepEqual(settings.numberingExamples({ ...clone(CFG), zones: [], levels: [] }, CFG.types[0]), []);
});

test("numberingExampleText : « Exemple : RDB · Z1A → 3000 · R01 · Z1A → 3200 · RDB · Z2A → 3001 »", () => {
  assert.equal(settings.numberingExampleText(settings.numberingExamples(CFG, CFG.types[0])),
    "Exemple : RDB · Z1A → 3000 · R01 · Z1A → 3200 · RDB · Z2A → 3001");
  assert.equal(settings.numberingExampleText([{ level: "RDB", zone: "", number: "3000" }]), "Exemple : RDB → 3000");
  assert.equal(settings.numberingExampleText([]), "");
});

// --- La vue, sur le faux DOM, avec des actions qui imitent la fenêtre ---

function makeView({
  config = CFG, rows = [], emitters = ["BET", "CET", "MOE"], patterns = [PATTERN], floorForm = null, mapCommands = null,
  createZone = null, createFloor = null,
} = {}) {
  const document = createFakeDocument();
  const restore = installGlobals({ document, Node: FakeNode });
  const state = { config: clone(config), rows, emitters, patterns, loaded: true, floorForm, mapCommands };
  const calls = [];
  let view = null;
  const actions = {
    setConfig(next) { calls.push(["setConfig"]); state.config = next; view.update(); },
    patchConfig(mutate) { calls.push(["patchConfig"]); const next = clone(state.config); mutate(next); state.config = next; },
    schedulePreview() { calls.push(["schedulePreview"]); },
    clearTypeIndices(type) { calls.push(["clearTypeIndices", type]); },
    createZone(name) { calls.push(["createZone", name]); return createZone ? createZone(name) : Promise.resolve(true); },
    createFloor(choice) { calls.push(["createFloor", choice]); return createFloor ? createFloor(choice) : Promise.resolve(true); },
    // Imite la fenêtre : nom connu (casse / accents) → coché ; sinon ajouté à la liste, triée, et coché.
    addEmitter(index, name) {
      calls.push(["addEmitter", index, name]);
      const label = String(name ?? "").trim();
      if (!label) return;
      const known = state.emitters.find((entry) => foldText(entry) === foldText(label));
      if (!known) state.emitters = [...state.emitters, label].sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));
      const chosen = new Set([...(state.config.types[index].emitters || []), known || label]);
      const next = clone(state.config);
      next.types[index].emitters = state.emitters.filter((entry) => chosen.has(entry));
      state.config = next;
      view.update();
    },
  };
  const ctx = {
    state,
    ui: { el: d.el, mini: d.mini },
    helpers: {
      moveSegment: d.moveSegment, moveEntry: d.moveEntry, addSegment: d.addSegment, removeSegment: d.removeSegment,
      parseIndices: d.parseIndices, readWholeNumber: d.readWholeNumber, MAX_CODE_LENGTH: d.MAX_CODE_LENGTH,
    },
    actions,
  };
  view = settings.createSettingsView(ctx);
  document.body.append(view.element);
  view.render();
  const root = view.element;
  const all = (predicate) => root.findAll(predicate);
  const byClass = (className) => all((n) => hasClass(n, className));
  const card = (name) => byClass(`sdp-card-${name}`)[0];
  const typeCard = (i) => byClass("sdp-type")[i];
  const inType = (i, className) => typeCard(i).findAll((n) => hasClass(n, className));
  const focusId = (id) => all((n) => n.getAttribute("data-focus") === id)[0];
  return { document, state, view, calls, root, all, byClass, card, typeCard, inType, focusId, restore };
}

test("vue : trois cartes et les libellés de la spec", () => {
  const v = makeView();
  try {
    assert.deepEqual(v.all((n) => n.tagName === "H4").map((n) => n.textContent), ["Nom des documents", "Zones et niveaux", "Types de document"]);
    const all = textOf(v.root);
    ["séparateur", "si vide", "L'ordre sert à la numérotation (pas par zone, pas par niveau).", "à créer par défaut", "code",
      "Numérotation", "départ", "+ par niveau", "+ par zone", "chiffres min.", "Planning", "tâche du planning", "indices",
      "un par cycle, ex. 0 A B", "Données d'entrée"].forEach((label) => assert.ok(all.includes(label), `libellé « ${label} »`));
    const add = v.byClass("sdp-add-segment")[0];
    assert.equal(add.tagName, "SELECT");
    assert.deepEqual(add.children.map((o) => o.textContent), ["+ Ajouter un élément", "Texte", "Zone", "Niveau", "Type", "Numéro"]);
    assert.deepEqual(v.inType(0, "sdp-task-pattern")[0].children.map((o) => o.textContent), ["aucune", PATTERN]);
    assert.equal(textOf(v.inType(0, "sdp-type-example")[0]), "Exemple : RDB · Z1A → 3000 · R01 · Z1A → 3200 · RDB · Z2A → 3001");
    assert.equal(textOf(v.inType(0, "sdp-emitter-count")[0]), "1 sélectionnée");
    assert.equal(textOf(v.inType(1, "sdp-emitter-count")[0]), "0 sélectionnée");
    assert.deepEqual(v.byClass("sdp-type-default").map((n) => n.checked), [true, false]);
    assert.ok(hasClass(v.typeCard(1), "sdp-type-off"));
  } finally {
    v.restore();
  }
});

test("vue : la frappe dans un code ne remplace pas le champ ; les exemples suivent tout de suite", () => {
  const v = makeView();
  try {
    const code = v.focusId("zones:0:code");
    code.focus();
    code.value = "ZX";
    code.dispatch("input");
    assert.equal(v.state.config.zones[0].code, "ZX");
    assert.deepEqual(v.calls.slice(-2).map((c) => c[0]), ["patchConfig", "schedulePreview"]);
    assert.equal(textOf(v.inType(0, "sdp-type-example")[0]), "Exemple : RDB · ZX → 3000 · R01 · ZX → 3200 · RDB · Z2A → 3001");
    const cards = ["name", "map", "types"].map(v.card);
    const typeNode = v.typeCard(0);
    v.view.update(); // recalcul différé de la fenêtre (150 ms)
    assert.equal(v.focusId("zones:0:code"), code, "même objet");
    assert.equal(v.document.activeElement, code, "focus gardé");
    assert.equal(code.value, "ZX");
    assert.deepEqual(["name", "map", "types"].map(v.card), cards);
    assert.equal(v.typeCard(0), typeNode);
  } finally {
    v.restore();
  }
});

test("vue : départ, pas et chiffres → l'exemple du type change sans reconstruire sa carte", () => {
  const v = makeView();
  try {
    const node = v.typeCard(0);
    const start = v.focusId("type:0:start");
    start.focus();
    start.value = "5000";
    start.dispatch("input");
    assert.equal(v.state.config.types[0].start, 5000);
    assert.equal(textOf(v.inType(0, "sdp-type-example")[0]), "Exemple : RDB · Z1A → 5000 · R01 · Z1A → 5200 · RDB · Z2A → 5001");
    const digits = v.focusId("type:0:digits");
    assert.equal(digits.title, "Nombre de chiffres minimal du N°");
    digits.value = "99999999";
    digits.dispatch("input");
    assert.equal(v.state.config.types[0].digits, 50, "borné à 50");
    v.view.update();
    assert.equal(v.typeCard(0), node);
    assert.equal(v.document.activeElement, start);
  } finally {
    v.restore();
  }
});

test("vue : type coché ou décoché ailleurs (onglet Documents) → la case suit, « Données d'entrée » ouverte reste ouverte", () => {
  const v = makeView();
  try {
    const details = v.inType(0, "sdp-emitters")[0];
    details.open = true;
    details.dispatch("toggle");
    const node = v.typeCard(0);
    v.state.config = clone(v.state.config);
    v.state.config.types[0].selected = false;
    v.view.update();
    assert.equal(v.typeCard(0), node, "carte gardée");
    assert.equal(v.inType(0, "sdp-type-default")[0].checked, false);
    assert.ok(hasClass(node, "sdp-type-off"));
    assert.equal(v.inType(0, "sdp-emitters")[0], details);
    assert.equal(details.open, true);
    // Carte du type reconstruite (sa liste de tâches change) : l'ouverture est gardée par type.
    v.state.config = clone(v.state.config);
    v.state.config.types[0].task = "TÂCHE HORS PLANNING";
    v.view.update();
    assert.notEqual(v.typeCard(0), node, "options changées : carte reconstruite");
    assert.equal(v.inType(0, "sdp-emitters")[0].open, true, "toujours ouverte");
    assert.equal(v.inType(1, "sdp-emitters")[0].open, false);
  } finally {
    v.restore();
  }
});

test("vue : déplacer une zone ne reconstruit que « Zones et niveaux » ; le focus suit la zone", () => {
  const v = makeView();
  try {
    const name = v.card("name");
    const nameChildren = [...name.children];
    const types = v.typeCard(0);
    const down = v.focusId("zones:0:down");
    down.focus();
    down.dispatch("click");
    assert.deepEqual(v.state.config.zones.map((z) => z.code), ["Z2A", "Z1A"]);
    assert.deepEqual(name.children, nameChildren, "carte « Nom des documents » gardée");
    assert.equal(v.typeCard(0), types, "cartes des types gardées");
    assert.equal(textOf(v.inType(0, "sdp-type-example")[0]), "Exemple : RDB · Z2A → 3000 · R01 · Z2A → 3200 · RDB · Z1A → 3001");
    assert.equal(v.document.activeElement, v.focusId("zones:1:up"), "le focus suit la zone déplacée (↓ désactivé en bas)");
    assert.equal(v.focusId("zones:1:down").disabled, true);
    // Un niveau ajouté (étage à la main) : la liste des niveaux suit.
    v.state.config = d.addManualFloor(v.state.config, { zone: "ZONE 1A", level: "R05" });
    v.view.update();
    assert.ok(textOf(v.card("map")).includes("R05"));
    assert.equal(v.typeCard(0), types);
  } finally {
    v.restore();
  }
});

test("vue : éléments du nom — ◂ ▸ déplacent, ✕ retire, « + Ajouter un élément » → Texte donne le focus à son champ", () => {
  const v = makeView();
  try {
    const right = v.focusId("segment:0:right");
    right.focus();
    right.dispatch("click");
    assert.deepEqual(v.state.config.segments.map((s) => s.kind), ["zone", "text", "level", "type"]);
    assert.equal(v.document.activeElement, v.focusId("segment:1:right"), "le focus suit l'élément");
    v.focusId("segment:3:remove").dispatch("click");
    assert.deepEqual(v.state.config.segments.map((s) => s.kind), ["zone", "text", "level"]);
    const add = v.byClass("sdp-add-segment")[0];
    add.value = "text";
    add.dispatch("change");
    assert.deepEqual(v.state.config.segments.map((s) => s.kind), ["zone", "text", "level", "text"]);
    const inputs = v.byClass("sdp-chip-input");
    assert.equal(inputs.length, 2);
    assert.equal(v.document.activeElement, inputs[1], "focus dans le champ du nouvel élément");
    assert.equal(v.byClass("sdp-add-segment")[0].value, "", "la liste revient à « + Ajouter un élément »");
    inputs[1].value = "EXE";
    inputs[1].dispatch("input");
    assert.equal(v.state.config.segments[3].value, "EXE");
    v.view.update();
    assert.equal(v.byClass("sdp-chip-input")[1], inputs[1], "taper ne reconstruit pas la carte");
  } finally {
    v.restore();
  }
});

test("vue : tâche du planning, indices et données d'entrée", () => {
  const v = makeView();
  try {
    const task = v.inType(0, "sdp-task-pattern")[0];
    task.value = "";
    task.dispatch("change");
    assert.deepEqual(v.calls.slice(-2), [["clearTypeIndices", "PLAN DE RESEAUX"], ["setConfig"]], "indices ligne par ligne oubliés, recalcul immédiat");
    assert.equal(v.state.config.types[0].task, "");
    const indices = v.inType(0, "sdp-indices")[0];
    indices.focus();
    indices.value = "0 B A";
    indices.dispatch("input");
    assert.deepEqual(v.state.config.types[0].indices, ["0", "B"]);
    assert.deepEqual(v.calls.slice(-3).map((c) => c[0]), ["clearTypeIndices", "patchConfig", "schedulePreview"]);
    v.view.update();
    assert.equal(indices.value, "0 B A", "pas réécrit pendant la frappe");
    indices.dispatch("change");
    assert.equal(indices.value, "0 B", "normalisé en quittant le champ");
    const checks = v.inType(0, "sdp-emitter-check");
    assert.deepEqual(checks.map((c) => c.checked), [false, true, false]);
    checks[2].checked = true;
    checks[2].dispatch("change");
    checks[0].checked = true;
    checks[0].dispatch("change");
    assert.deepEqual(v.state.config.types[0].emitters, ["BET", "CET", "MOE"], "dans l'ordre de la liste");
    assert.equal(textOf(v.inType(0, "sdp-emitter-count")[0]), "3 sélectionnées");
    const box = makeView({ emitters: [] });
    try {
      assert.ok(textOf(box.typeCard(0)).includes("Aucun émetteur."));
    } finally {
      box.restore();
    }
  } finally {
    v.restore();
  }
});

test("vue : exemple du nom en grand — première ligne cochée, sinon premier type coché sans zone ni niveau", () => {
  const rows = [
    { key: "a", zone: "ZONE 1A", level: "RDB", type: "PLAN DE RESEAUX", number: "3000", selected: false },
    { key: "b", zone: "ZONE 2A", level: "RDH", type: "PLAN DE RESEAUX", number: "3101", selected: true },
  ];
  const v = makeView({ rows });
  try {
    const example = v.byClass("sdp-example-value")[0];
    assert.equal(example.textContent, "HTD-Z2A-RDH-RSX");
    v.state.rows = [];
    v.view.updateExample();
    assert.equal(example.textContent, "HTD-----RSX", "zone et niveau vides : « - »");
    const separator = v.focusId("separator");
    separator.value = "_";
    separator.dispatch("input");
    assert.equal(example.textContent, "HTD_-_-_RSX", "l'exemple suit la frappe");
  } finally {
    v.restore();
  }
});

// --- F4 : nombres remis en forme en quittant le champ ---

test("vue : départ, pas et chiffres — la valeur gardée s'affiche en quittant le champ (99999999 → 50, 3000.5 → 3000)", () => {
  const v = makeView();
  try {
    const digits = v.focusId("type:0:digits");
    digits.focus();
    digits.value = "99999999";
    digits.dispatch("input");
    assert.equal(digits.value, "99999999", "pas réécrit pendant la frappe");
    digits.dispatch("change");
    assert.equal(digits.value, "50");
    assert.equal(v.state.config.types[0].digits, 50);
    const start = v.focusId("type:0:start");
    start.focus();
    start.value = "3000.5";
    start.dispatch("input");
    start.dispatch("change");
    assert.equal(start.value, "3000");
    assert.equal(v.state.config.types[0].start, 3000);
    const step = v.focusId("type:0:levelStep");
    step.value = "-5";
    step.dispatch("input");
    step.dispatch("change");
    assert.equal(step.value, "0");
    const zoneStep = v.focusId("type:1:zoneStep");
    zoneStep.value = "";
    zoneStep.dispatch("input");
    zoneStep.dispatch("change");
    assert.equal(zoneStep.value, "0");
    assert.equal(v.state.config.types[1].zoneStep, 0);
  } finally {
    v.restore();
  }
});

// --- F5 : cases nommées avec leur type ---

test("vue : « à créer par défaut » et les cases des données d'entrée disent leur type", () => {
  const v = makeView();
  try {
    assert.deepEqual(v.byClass("sdp-type-default").map((n) => n.getAttribute("aria-label")),
      ["À créer par défaut : PLAN DE RESEAUX", "À créer par défaut : PLAN DE RESERVATIONS"]);
    assert.deepEqual(v.inType(1, "sdp-emitter-check").map((n) => n.getAttribute("aria-label")),
      ["BET — données d'entrée de PLAN DE RESERVATIONS", "CET — données d'entrée de PLAN DE RESERVATIONS", "MOE — données d'entrée de PLAN DE RESERVATIONS"]);
  } finally {
    v.restore();
  }
});

// --- F6 : glisser-déposer des éléments du nom ---

test("vue : glisser un élément du nom sur un autre le déplace (dragstart → drop)", () => {
  const v = makeView();
  try {
    const store = new Map();
    const dataTransfer = {
      setData: (type, value) => store.set(type, String(value)),
      getData: (type) => (store.has(type) ? store.get(type) : ""),
    };
    const chips = v.byClass("sdp-chip");
    assert.deepEqual(v.state.config.segments.map((s) => s.kind), ["text", "zone", "level", "type"]);
    const grip = chips[0].findAll((n) => hasClass(n, "sdp-grip"))[0];
    assert.ok(grip.draggable === true || grip.hasAttribute("draggable"), "poignée déplaçable");
    grip.dispatch("dragstart", { dataTransfer });
    assert.equal(chips[2].dispatch("dragover", { dataTransfer }), false, "dragover empêché : le dépôt est permis");
    chips[2].dispatch("drop", { dataTransfer });
    assert.deepEqual(v.state.config.segments.map((s) => s.kind), ["zone", "level", "text", "type"]);
    assert.equal(v.state.config.segments[2].value, "HTD");
    assert.deepEqual(v.calls.at(-1), ["setConfig"]);
    assert.deepEqual(v.byClass("sdp-chip").map((chip) => textOf(chip.findAll((n) => hasClass(n, "sdp-chip-label"))[0]) || "texte"),
      ["Zone", "Niveau", "texte", "Type"], "la carte est redessinée dans le nouvel ordre");
    const calls = v.calls.length;
    v.byClass("sdp-chip")[1].dispatch("drop", { dataTransfer: { getData: () => "" } });
    assert.equal(v.calls.length, calls, "rien de glissé depuis la fenêtre : rien ne bouge");
  } finally {
    v.restore();
  }
});

// --- « Zones et niveaux » : « + Ajouter une zone », « + Ajouter un étage » ---

const READY = { zone: "", floor: "", note: "" };
const COLUMNS_MESSAGE = "Les colonnes « Nature », « Parent » et « Lien » (Texte) manquent dans Planning_Projet : ajoutez-les pour créer des étages.";
const READ_ONLY = "Lecture seule : création impossible.";
const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

function deferred() {
  let resolve = null;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

// Ce que rend describeFloorForm (shared/synthese-floor-creation.js) : zones nommées, nom proposé,
// zones ayant déjà l'étage, contrôle d'une nouvelle zone et validation (textes du Planning Projet).
function fakeFloorForm({ ok = true, error = "", zones = [{ zoneKey: "z1", label: "ZONE 1A" }, { zoneKey: "z2", label: "ZONE 2A" }], floors = { z1: ["R01"] } } = {}) {
  const fold = (value) => String(value ?? "").trim().toLowerCase();
  return {
    ok,
    ...(ok ? {} : { error }),
    zones,
    defaultName: "Nouvel étage",
    takenZones: (name) => new Set(zones.filter((zone) => (floors[zone.zoneKey] || []).some((floor) => fold(floor) === fold(name)) && fold(name)).map((zone) => zone.zoneKey)),
    checkZoneName(raw) {
      const label = String(raw ?? "").trim();
      if (!label) return { ok: false, error: "Donnez un nom à la zone." };
      const known = zones.find((zone) => fold(zone.label) === fold(label));
      return known ? { ok: true, existing: true, zoneKey: known.zoneKey, label: known.label } : { ok: true, existing: false, zoneKey: fold(label), label };
    },
    validate(name, zoneKeys, newZones) {
      if (!String(name ?? "").trim()) return { ok: false, error: "Le nom de l'étage ne peut pas être vide." };
      if (!zoneKeys.length && !newZones.length) return { ok: false, error: "Cochez au moins une zone." };
      return { ok: true };
    },
  };
}

const button = (v, label) => v.all((n) => n.tagName === "BUTTON" && n.textContent === label)[0];
const storeyRows = (v) => v.byClass("sdp-storey-zone").map((row) => {
  const check = row.findAll((n) => n.type === "checkbox")[0];
  const note = row.findAll((n) => hasClass(n, "sdp-storey-note"))[0];
  return {
    label: textOf(row.findAll((n) => hasClass(n, "sdp-storey-zone-name"))[0]),
    checked: check.checked,
    disabled: check.disabled,
    note: note.hidden ? "" : note.textContent,
    check,
  };
});

test("zones et niveaux : « + Ajouter une zone » sous les zones, « + Ajouter un étage » sous les niveaux (liens, pas des boutons)", () => {
  const v = makeView({ floorForm: fakeFloorForm(), mapCommands: READY });
  try {
    const zones = v.byClass("sdp-map-zones")[0];
    const levels = v.byClass("sdp-map-levels")[0];
    const addZone = v.byClass("sdp-add-zone")[0];
    const addStorey = v.byClass("sdp-add-storey")[0];
    assert.equal(addZone.textContent, "+ Ajouter une zone");
    assert.equal(addStorey.textContent, "+ Ajouter un étage");
    assert.ok(zones.contains(addZone), "sous la liste des zones");
    assert.ok(levels.contains(addStorey), "sous la liste des niveaux");
    const after = (column, node) => {
      const list = column.findAll((n) => hasClass(n, "sdp-map-list"))[0];
      const order = column.findAll(() => true);
      return order.indexOf(node) > order.indexOf(list);
    };
    assert.ok(after(zones, addZone) && after(levels, addStorey), "après la liste");
    [addZone, addStorey].forEach((node) => {
      assert.notEqual(node.tagName, "BUTTON");
      assert.ok(hasClass(node, "sdp-link"));
      assert.equal(node.getAttribute("role"), "button");
      assert.equal(node.getAttribute("aria-disabled"), "false");
      assert.equal(node.title, "");
    });
    assert.equal(v.byClass("sdp-map-note")[0].hidden, true, "rien sous la carte");
    assert.deepEqual(v.all((n) => n.tagName === "H4").map((n) => n.textContent), ["Nom des documents", "Zones et niveaux", "Types de document"]);
  } finally {
    v.restore();
  }
});

test("« + Ajouter une zone » → « Nom de la zone » + « Ajouter » ; Entrée appelle createZone ; succès → champ vidé ; nom vide → rien ; double validation ignorée", async () => {
  const pending = [];
  const v = makeView({
    floorForm: fakeFloorForm(), mapCommands: READY,
    createZone: () => { const wait = deferred(); pending.push(wait); return wait.promise; },
  });
  try {
    const link = v.byClass("sdp-add-zone")[0];
    link.dispatch("click");
    const input = v.byClass("sdp-zone-name")[0];
    assert.equal(input.placeholder ?? input.getAttribute("placeholder"), "Nom de la zone", "propriété en navigateur, attribut dans le faux DOM");
    assert.equal(input.getAttribute("aria-label"), "Nom de la zone");
    assert.equal(v.document.activeElement, input, "le focus va dans le champ");
    const add = button(v, "Ajouter");
    assert.ok(add && v.byClass("sdp-map-zones")[0].contains(add), "bouton « Ajouter » à côté du champ");
    assert.equal(v.byClass("sdp-add-zone").length, 0, "le lien laisse place au champ");
    input.value = "   ";
    input.dispatch("input");
    input.dispatch("keydown", { key: "Enter" });
    add.dispatch("click");
    assert.deepEqual(v.calls.filter((c) => c[0] === "createZone"), [], "nom vide : rien");
    input.value = "ZONE 3";
    input.dispatch("input");
    assert.equal(input.dispatch("keydown", { key: "Enter" }), false, "Entrée gardée par le champ");
    assert.deepEqual(v.calls.filter((c) => c[0] === "createZone"), [["createZone", "ZONE 3"]]);
    assert.equal(add.disabled, true, "« Ajouter » grisé pendant l'écriture");
    const close = () => v.byClass("sdp-zone-form")[0].findAll((n) => n.tagName === "BUTTON" && n.title === "Annuler")[0];
    assert.equal(close().disabled, true, "✕ grisé pendant l'écriture, comme « Annuler » du formulaire d'étage");
    close().dispatch("click");
    assert.equal(v.byClass("sdp-zone-name").length, 1, "le champ reste ouvert");
    assert.equal(v.byClass("sdp-add-storey")[0].getAttribute("aria-disabled"), "true", "l'autre commande aussi");
    input.dispatch("keydown", { key: "Enter" });
    add.dispatch("click");
    assert.equal(v.calls.filter((c) => c[0] === "createZone").length, 1, "double validation ignorée");
    pending[0].resolve(true);
    await flush();
    const after = v.byClass("sdp-zone-name")[0];
    assert.equal(after.value, "", "succès : champ vidé");
    assert.equal(v.document.activeElement, after, "prêt pour la zone suivante");
    assert.equal(button(v, "Ajouter").disabled, false);
    assert.equal(close().disabled, false, "✕ rendu après l'écriture");
    assert.equal(v.byClass("sdp-add-storey")[0].getAttribute("aria-disabled"), "false");
    after.value = "ZONE 1A";
    after.dispatch("input");
    button(v, "Ajouter").dispatch("click");
    assert.deepEqual(v.calls.filter((c) => c[0] === "createZone").at(-1), ["createZone", "ZONE 1A"], "« Ajouter » au clic");
    pending[1].resolve(false);
    await flush();
    assert.equal(v.byClass("sdp-zone-name")[0].value, "ZONE 1A", "échec : la saisie reste");
    assert.equal(button(v, "Ajouter").disabled, false);
  } finally {
    v.restore();
  }
});

test("« + Ajouter un étage » → formulaire : nom vide (proposition en grisé), zones à cocher, « déjà présent » à la frappe, « Créer l'étage » grisé avec la raison", () => {
  const v = makeView({ floorForm: fakeFloorForm(), mapCommands: READY });
  try {
    v.byClass("sdp-add-storey")[0].dispatch("click");
    const form = v.byClass("sdp-storey-form")[0];
    assert.ok(form && v.byClass("sdp-map-levels")[0].contains(form), "le formulaire s'ouvre dans la carte, sous les niveaux");
    assert.equal(v.byClass("sdp-add-storey").length, 0, "le lien laisse place au formulaire");
    const all = textOf(form);
    ["Nom de l'étage", "Zones", "Nouvelle zone", "Ajouter la zone", "Annuler", "Créer l'étage"].forEach((label) => assert.ok(all.includes(label), `libellé « ${label} »`));
    assert.equal(v.all((n) => n.tagName === "H4").length, 3, "pas de titre de carte en plus");
    const name = v.byClass("sdp-storey-name")[0];
    // Comme « Ajouter un étage… » du Planning Projet : le champ part vide, le nom proposé n'est qu'une
    // indication grisée, « Créer » attend un nom tapé.
    assert.equal(name.value, "", "champ vide");
    assert.equal(name.placeholder ?? name.getAttribute("placeholder"), "Nouvel étage", "defaultName en indication grisée");
    assert.equal(v.document.activeElement, name);
    assert.deepEqual(storeyRows(v).map(({ label, checked, disabled, note }) => [label, checked, disabled, note]),
      [["ZONE 1A", false, false, ""], ["ZONE 2A", false, false, ""]]);
    const submit = button(v, "Créer l'étage");
    assert.equal(submit.disabled, true);
    assert.equal(submit.title, "Le nom de l'étage ne peut pas être vide.", "la raison de validate");
    assert.equal(textOf(v.byClass("sdp-storey-message")[0]), "Le nom de l'étage ne peut pas être vide.", "affichée aussi dans le formulaire");
    storeyRows(v)[0].check.checked = true;
    storeyRows(v)[0].check.dispatch("change");
    assert.equal(submit.disabled, true, "une zone cochée ne suffit pas : il faut un nom tapé");
    name.value = "R05";
    name.dispatch("input");
    assert.equal(submit.disabled, false);
    assert.equal(submit.title, "");
    storeyRows(v)[0].check.checked = false;
    storeyRows(v)[0].check.dispatch("change");
    assert.equal(submit.title, "Cochez au moins une zone.");
    assert.equal(textOf(v.byClass("sdp-storey-message")[0]), "Cochez au moins une zone.");
    storeyRows(v)[0].check.checked = true;
    storeyRows(v)[0].check.dispatch("change");
    assert.equal(submit.disabled, false);
    // « R01 » existe dans ZONE 1A : grisée « déjà présent », décochée ; elle se recoche si le nom change.
    name.value = "R01";
    name.dispatch("input");
    assert.equal(v.byClass("sdp-storey-name")[0], name, "frappe sans redessin du champ");
    assert.equal(v.document.activeElement, name);
    assert.deepEqual(storeyRows(v).map(({ checked, disabled, note }) => [checked, disabled, note]),
      [[false, true, "déjà présent"], [false, false, ""]]);
    assert.ok(hasClass(v.byClass("sdp-storey-zone")[0], "sdp-storey-zone-taken"));
    assert.equal(submit.disabled, true);
    name.value = "R02";
    name.dispatch("input");
    assert.deepEqual(storeyRows(v).map(({ checked, disabled, note }) => [checked, disabled, note]),
      [[true, false, ""], [false, false, ""]], "nom libre : la zone se recoche d'elle-même");
    name.value = "";
    name.dispatch("input");
    assert.equal(submit.disabled, true);
    assert.equal(submit.title, "Le nom de l'étage ne peut pas être vide.");
  } finally {
    v.restore();
  }
});

test("« Nouvelle zone » + « Ajouter la zone » : zone cochée « nouvelle » ; zone connue cochée ; zone qui a déjà l'étage ; refus", () => {
  const v = makeView({ floorForm: fakeFloorForm(), mapCommands: READY });
  try {
    v.byClass("sdp-add-storey")[0].dispatch("click");
    const name = v.byClass("sdp-storey-name")[0];
    name.value = "R01";
    name.dispatch("input");
    const newZone = v.byClass("sdp-storey-new-zone")[0];
    const addZone = button(v, "Ajouter la zone");
    newZone.value = " Zone 3 ";
    newZone.dispatch("input");
    assert.equal(newZone.dispatch("keydown", { key: "Enter" }), false, "Entrée ajoute la zone, pas l'étage");
    assert.deepEqual(storeyRows(v).map(({ label, checked, disabled, note }) => [label, checked, disabled, note]),
      [["ZONE 1A", false, true, "déjà présent"], ["ZONE 2A", false, false, ""], ["Zone 3", true, false, "nouvelle"]]);
    assert.equal(newZone.value, "", "champ vidé");
    assert.equal(button(v, "Créer l'étage").disabled, false);
    newZone.value = "zone 2a";
    newZone.dispatch("input");
    addZone.dispatch("click");
    assert.equal(storeyRows(v)[1].checked, true, "zone connue : simplement cochée");
    assert.equal(storeyRows(v).length, 3, "pas de ligne en double");
    assert.equal(textOf(v.byClass("sdp-storey-message")[0]), "La zone « ZONE 2A » existe déjà : elle est cochée.");
    newZone.value = "ZONE 1A";
    newZone.dispatch("input");
    assert.equal(textOf(v.byClass("sdp-storey-message")[0]), "", "la frappe efface le message");
    addZone.dispatch("click");
    assert.equal(textOf(v.byClass("sdp-storey-message")[0]), "La zone « ZONE 1A » a déjà l'étage « R01 ».");
    assert.ok(hasClass(v.byClass("sdp-storey-message")[0], "sdp-storey-message-error"));
    newZone.value = "  ";
    newZone.dispatch("input");
    addZone.dispatch("click");
    assert.equal(textOf(v.byClass("sdp-storey-message")[0]), "Donnez un nom à la zone.");
    assert.equal(newZone.value, "  ", "refus : la saisie reste");
    assert.deepEqual(v.calls.filter((c) => c[0] === "createFloor"), [], "rien n'est écrit avant « Créer l'étage »");
  } finally {
    v.restore();
  }
});

test("« Créer l'étage » → « Création en cours… », createFloor({ name, zoneKeys, newZones }) une fois ; échec → formulaire gardé ; succès → fermé", async () => {
  const pending = [];
  const v = makeView({
    floorForm: fakeFloorForm(), mapCommands: READY,
    createFloor: () => { const wait = deferred(); pending.push(wait); return wait.promise; },
  });
  try {
    v.byClass("sdp-add-storey")[0].dispatch("click");
    const name = v.byClass("sdp-storey-name")[0];
    name.value = "R02 ";
    name.dispatch("input");
    storeyRows(v)[1].check.checked = true;
    storeyRows(v)[1].check.dispatch("change");
    const newZone = v.byClass("sdp-storey-new-zone")[0];
    newZone.value = " Zone 3 ";
    newZone.dispatch("keydown", { key: "Enter" });
    const submit = button(v, "Créer l'étage");
    submit.dispatch("click");
    assert.equal(submit.textContent, "Création en cours…");
    assert.equal(submit.disabled, true);
    assert.deepEqual(v.calls.filter((c) => c[0] === "createFloor"), [["createFloor", { name: "R02 ", zoneKeys: ["z2"], newZones: [" Zone 3 "] }]],
      "nom et nouvelles zones tels que saisis");
    submit.dispatch("click");
    name.dispatch("keydown", { key: "Enter" });
    assert.equal(v.calls.filter((c) => c[0] === "createFloor").length, 1, "double clic ignoré");
    assert.equal(button(v, "Annuler").disabled, true, "pas d'annulation pendant l'écriture");
    assert.equal(v.byClass("sdp-add-zone")[0].getAttribute("aria-disabled"), "true");
    pending[0].resolve(false);
    await flush();
    assert.ok(v.byClass("sdp-storey-form")[0], "échec : formulaire gardé");
    assert.equal(button(v, "Créer l'étage").textContent, "Créer l'étage");
    assert.equal(button(v, "Créer l'étage").disabled, false);
    assert.equal(v.byClass("sdp-storey-name")[0].value, "R02 ");
    assert.equal(storeyRows(v)[2].checked, true, "la nouvelle zone reste cochée");
    button(v, "Créer l'étage").dispatch("click");
    assert.equal(v.calls.filter((c) => c[0] === "createFloor").length, 2);
    pending[1].resolve(true);
    await flush();
    assert.equal(v.byClass("sdp-storey-form").length, 0, "succès : formulaire fermé");
    const link = v.byClass("sdp-add-storey")[0];
    assert.ok(link);
    assert.equal(link.getAttribute("aria-disabled"), "false");
    assert.equal(v.document.activeElement, link, "le focus revient à la commande");
    link.dispatch("click");
    assert.equal(v.byClass("sdp-storey-name")[0].value, "", "rouvert : formulaire neuf, nom vide");
    assert.deepEqual(storeyRows(v).map((row) => row.label), ["ZONE 1A", "ZONE 2A"]);
  } finally {
    v.restore();
  }
});

test("« Annuler » et Échap ferment le formulaire sans écrire (Échap ne remonte pas à la fenêtre) ; une seule saisie ouverte à la fois", () => {
  const v = makeView({ floorForm: fakeFloorForm(), mapCommands: READY });
  try {
    const escapes = [];
    v.root.addEventListener("keydown", (event) => { if (event.key === "Escape") escapes.push(event); });
    v.byClass("sdp-add-storey")[0].dispatch("click");
    button(v, "Annuler").dispatch("click");
    assert.equal(v.byClass("sdp-storey-form").length, 0);
    assert.equal(v.document.activeElement, v.byClass("sdp-add-storey")[0]);
    v.byClass("sdp-add-storey")[0].dispatch("click");
    const name = v.byClass("sdp-storey-name")[0];
    assert.equal(name.dispatch("keydown", { key: "Escape" }), false, "Échap empêché : la fenêtre reste ouverte");
    assert.equal(escapes.length, 0, "Échap ne remonte pas");
    assert.equal(v.byClass("sdp-storey-form").length, 0, "Échap ferme le formulaire");
    assert.equal(v.document.activeElement, v.byClass("sdp-add-storey")[0]);
    v.byClass("sdp-add-zone")[0].dispatch("click");
    assert.equal(v.byClass("sdp-zone-name")[0].dispatch("keydown", { key: "Escape" }), false);
    assert.equal(v.byClass("sdp-zone-name").length, 0, "Échap ferme le champ de zone");
    assert.equal(v.document.activeElement, v.byClass("sdp-add-zone")[0]);
    v.byClass("sdp-add-zone")[0].dispatch("click");
    v.byClass("sdp-add-storey")[0].dispatch("click");
    assert.equal(v.byClass("sdp-zone-name").length, 0, "ouvrir le formulaire d'étage ferme le champ de zone");
    assert.ok(v.byClass("sdp-add-zone")[0]);
    assert.equal(v.byClass("sdp-storey-form").length, 1);
    v.byClass("sdp-add-zone")[0].dispatch("click");
    assert.equal(v.byClass("sdp-storey-form").length, 0, "et inversement");
    assert.equal(v.byClass("sdp-zone-name").length, 1);
    assert.deepEqual(v.calls.filter((c) => c[0] === "createZone" || c[0] === "createFloor"), []);
  } finally {
    v.restore();
  }
});

test("commandes grisées : raison en info-bulle, clic sans effet ; describeFloorForm ok:false → « + Ajouter un étage » grisé, message sous la carte", () => {
  const v = makeView({ floorForm: fakeFloorForm({ ok: false, error: COLUMNS_MESSAGE }), mapCommands: { zone: "", floor: COLUMNS_MESSAGE, note: COLUMNS_MESSAGE } });
  try {
    const addStorey = v.byClass("sdp-add-storey")[0];
    assert.equal(addStorey.getAttribute("aria-disabled"), "true");
    assert.equal(addStorey.title, COLUMNS_MESSAGE);
    addStorey.dispatch("click");
    addStorey.dispatch("keydown", { key: "Enter" });
    assert.equal(v.byClass("sdp-storey-form").length, 0, "grisé : rien ne s'ouvre");
    const note = v.byClass("sdp-map-note")[0];
    assert.ok(v.card("map").contains(note));
    assert.equal(note.hidden, false);
    assert.equal(note.textContent, COLUMNS_MESSAGE, "le message de colonne sous la carte");
    assert.equal(v.byClass("sdp-add-zone")[0].getAttribute("aria-disabled"), "false", "la zone reste possible");
    v.byClass("sdp-add-zone")[0].dispatch("keydown", { key: "Enter" });
    assert.equal(v.byClass("sdp-zone-name").length, 1, "Entrée sur le lien l'ouvre");
  } finally {
    v.restore();
  }
  const readOnly = makeView({ floorForm: fakeFloorForm(), mapCommands: { zone: READ_ONLY, floor: READ_ONLY, note: "" } });
  try {
    ["sdp-add-zone", "sdp-add-storey"].forEach((className) => {
      const node = readOnly.byClass(className)[0];
      assert.equal(node.getAttribute("aria-disabled"), "true", className);
      assert.equal(node.title, READ_ONLY);
      node.dispatch("click");
    });
    assert.equal(readOnly.byClass("sdp-zone-name").length + readOnly.byClass("sdp-storey-form").length, 0);
    assert.equal(readOnly.byClass("sdp-map-note")[0].hidden, true);
  } finally {
    readOnly.restore();
  }
});

test("formulaire ouvert, carte reconstruite par une relecture (zone ajoutée) → saisies et focus gardés ; commande devenue impossible → formulaire fermé", () => {
  const v = makeView({ floorForm: fakeFloorForm(), mapCommands: READY });
  try {
    v.byClass("sdp-add-storey")[0].dispatch("click");
    const name = v.byClass("sdp-storey-name")[0];
    name.value = "R05";
    name.dispatch("input");
    storeyRows(v)[1].check.checked = true;
    storeyRows(v)[1].check.dispatch("change");
    const newZone = v.byClass("sdp-storey-new-zone")[0];
    newZone.value = "Zone 9";
    newZone.dispatch("keydown", { key: "Enter" });
    newZone.value = "Zo";
    newZone.dispatch("input");
    newZone.focus();
    const zones = [...fakeFloorForm().zones, { zoneKey: "z3", label: "ZONE 3" }];
    v.state.config = clone(v.state.config);
    v.state.config.zones.push({ name: "ZONE 3", code: "Z3" });
    v.state.floorForm = fakeFloorForm({ zones });
    v.view.update();
    assert.ok(textOf(v.byClass("sdp-map-zones")[0]).includes("ZONE 3"), "la carte montre la nouvelle zone");
    assert.equal(v.byClass("sdp-storey-name")[0].value, "R05");
    assert.deepEqual(storeyRows(v).map(({ label, checked, note }) => [label, checked, note]),
      [["ZONE 1A", false, ""], ["ZONE 2A", true, ""], ["ZONE 3", false, ""], ["Zone 9", true, "nouvelle"]]);
    assert.equal(v.byClass("sdp-storey-new-zone")[0].value, "Zo");
    assert.equal(v.document.activeElement, v.byClass("sdp-storey-new-zone")[0], "le focus suit le champ");
    v.state.mapCommands = { zone: READ_ONLY, floor: READ_ONLY, note: "" };
    v.view.update();
    assert.equal(v.byClass("sdp-storey-form").length, 0, "plus permis : formulaire fermé");
    assert.equal(v.byClass("sdp-add-storey")[0].getAttribute("aria-disabled"), "true");
  } finally {
    v.restore();
  }
});

test("écriture en cours ailleurs (documents) : commandes grisées avec la raison ; la saisie ouverte reste mais ne peut pas écrire ; tout revient ensuite", () => {
  const BUSY = { zone: "Création en cours…", floor: "Création en cours…", note: "", busy: true };
  const v = makeView({ floorForm: fakeFloorForm(), mapCommands: READY });
  try {
    v.byClass("sdp-add-zone")[0].dispatch("click");
    const input = v.byClass("sdp-zone-name")[0];
    input.value = "ZONE 4";
    input.dispatch("input");
    v.state.mapCommands = BUSY;
    v.view.update();
    assert.equal(v.byClass("sdp-zone-name")[0], input, "le champ de zone reste ouvert, saisie gardée");
    assert.equal(input.value, "ZONE 4");
    assert.equal(button(v, "Ajouter").disabled, true, "« Ajouter » grisé pendant l'écriture");
    input.dispatch("keydown", { key: "Enter" });
    button(v, "Ajouter").dispatch("click");
    const storey = v.byClass("sdp-add-storey")[0];
    assert.equal(storey.getAttribute("aria-disabled"), "true");
    assert.equal(storey.title, "Création en cours…");
    storey.dispatch("click");
    assert.equal(v.byClass("sdp-storey-form").length, 0, "grisé : rien ne s'ouvre");
    v.state.mapCommands = READY;
    v.view.update();
    assert.equal(button(v, "Ajouter").disabled, false, "écriture finie : « Ajouter » rendu");
    assert.equal(v.byClass("sdp-add-storey")[0].getAttribute("aria-disabled"), "false");
    v.byClass("sdp-add-storey")[0].dispatch("click");
    const name = v.byClass("sdp-storey-name")[0];
    name.value = "R05";
    name.dispatch("input");
    storeyRows(v)[1].check.checked = true;
    storeyRows(v)[1].check.dispatch("change");
    assert.equal(button(v, "Créer l'étage").disabled, false);
    v.state.mapCommands = BUSY;
    v.view.update();
    assert.equal(v.byClass("sdp-storey-form").length, 1, "le formulaire d'étage reste ouvert");
    assert.equal(v.byClass("sdp-storey-name")[0].value, "R05");
    const submit = button(v, "Créer l'étage");
    assert.equal(submit.disabled, true, "« Créer l'étage » grisé pendant l'écriture");
    assert.equal(submit.title, "Création en cours…");
    submit.dispatch("click");
    name.dispatch("keydown", { key: "Enter" });
    assert.deepEqual(v.calls.filter((c) => c[0] === "createZone" || c[0] === "createFloor"), [], "rien n'est écrit pendant l'autre écriture");
    v.state.mapCommands = READY;
    v.view.update();
    assert.equal(button(v, "Créer l'étage").disabled, false);
    assert.equal(button(v, "Créer l'étage").title, "");
  } finally {
    v.restore();
  }
});

// --- « + Ajouter une donnée d'entrée » ---

const checkedEmitters = (v, i) => v.inType(i, "sdp-emitter").map((label) => [textOf(label), label.findAll((n) => hasClass(n, "sdp-emitter-check"))[0].checked]);
const openEmitterField = (v, i) => {
  v.inType(i, "sdp-add-emitter")[0].dispatch("click");
  return v.inType(i, "sdp-emitter-name")[0];
};

test("données d'entrée : « + Ajouter une donnée d'entrée » → « Nom de la donnée d'entrée » + « Ajouter », sous la liste du type", () => {
  const v = makeView();
  try {
    const link = v.inType(0, "sdp-add-emitter")[0];
    assert.equal(link.textContent, "+ Ajouter une donnée d'entrée");
    assert.notEqual(link.tagName, "BUTTON");
    assert.equal(v.inType(1, "sdp-add-emitter").length, 1, "chaque type a la sienne");
    const input = openEmitterField(v, 0);
    assert.equal(input.getAttribute("aria-label"), "Nom de la donnée d'entrée");
    assert.equal(input.placeholder ?? input.getAttribute("placeholder"), "Nom de la donnée d'entrée");
    assert.equal(v.document.activeElement, input);
    assert.equal(v.inType(0, "sdp-add-emitter").length, 0, "le lien laisse place au champ");
    const add = v.typeCard(0).findAll((n) => n.tagName === "BUTTON" && n.textContent === "Ajouter")[0];
    assert.ok(add, "bouton « Ajouter »");
    assert.ok(v.inType(0, "sdp-emitters")[0].contains(input), "dans « Données d'entrée »");
    assert.equal(v.inType(1, "sdp-emitter-name").length, 0, "l'autre type garde son lien");
  } finally {
    v.restore();
  }
});

// Mise en page : le lien ne touche pas la bordure de la liste, et le champ et « Ajouter » sont sur une
// ligne, comme le champ de la zone.
test("données d'entrée : lien décollé de la liste, champ et « Ajouter » sur une ligne comme pour la zone", () => {
  const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "synthese-document-plan-dialog.css"), "utf8");
  assert.match(css, /\.sdp-dialog \.sdp-emitter-add\s*\{[^}]*margin-top:\s*6px;/);
  assert.match(css, /\.sdp-dialog \.sdp-map-form\.sdp-emitter-form\s*\{[^}]*flex-direction:\s*row;[^}]*align-items:\s*center;/);
  const v = makeView();
  try {
    assert.ok(hasClass(v.inType(0, "sdp-add-emitter")[0].parentNode, "sdp-emitter-add"), "le lien est dans .sdp-emitter-add");
    const form = openEmitterField(v, 0).parentNode;
    assert.ok(hasClass(form, "sdp-map-form") && hasClass(form, "sdp-emitter-form"), "formulaire .sdp-map-form.sdp-emitter-form");
    assert.ok(hasClass(form.parentNode, "sdp-emitter-add"));
  } finally {
    v.restore();
  }
});

test("données d'entrée : « Plan BET fluides » (Entrée) → dans la liste, cochée pour ce type, proposée non cochée aux autres", () => {
  const v = makeView();
  try {
    const input = openEmitterField(v, 0);
    input.value = "Plan BET fluides";
    input.dispatch("input");
    assert.equal(input.dispatch("keydown", { key: "Enter" }), false, "Entrée gardée par le champ");
    assert.deepEqual(v.calls.filter((c) => c[0] === "addEmitter"), [["addEmitter", 0, "Plan BET fluides"]]);
    assert.deepEqual(checkedEmitters(v, 0), [["BET", false], ["CET", true], ["MOE", false], ["Plan BET fluides", true]]);
    assert.deepEqual(checkedEmitters(v, 1), [["BET", false], ["CET", false], ["MOE", false], ["Plan BET fluides", false]]);
    assert.deepEqual(v.state.config.types[0].emitters, ["CET", "Plan BET fluides"]);
    assert.deepEqual(v.state.config.types[1].emitters, []);
    assert.equal(textOf(v.inType(0, "sdp-emitter-count")[0]), "2 sélectionnées");
    const after = v.inType(0, "sdp-emitter-name")[0];
    assert.equal(after.value, "", "champ vidé, prêt pour la suivante");
    assert.equal(v.document.activeElement, after);
    assert.equal(v.inType(0, "sdp-emitters")[0].open, true, "la liste reste ouverte");
    after.value = "Plan Z";
    after.dispatch("input");
    v.typeCard(0).findAll((n) => n.tagName === "BUTTON" && n.textContent === "Ajouter")[0].dispatch("click");
    assert.deepEqual(v.calls.filter((c) => c[0] === "addEmitter").at(-1), ["addEmitter", 0, "Plan Z"], "« Ajouter » au clic");
  } finally {
    v.restore();
  }
});

test("données d'entrée : nom qui ne diffère que par la casse ou les accents → l'existant est coché, pas de doublon", () => {
  const v = makeView({ emitters: ["BET", "Plan d’exécution CVC"] });
  try {
    const input = openEmitterField(v, 1);
    input.value = "plan d’exécution cvc";
    input.dispatch("input");
    input.dispatch("keydown", { key: "Enter" });
    assert.deepEqual(checkedEmitters(v, 1), [["BET", false], ["Plan d’exécution CVC", true]]);
    assert.deepEqual(v.state.emitters, ["BET", "Plan d’exécution CVC"]);
    const again = v.inType(1, "sdp-emitter-name")[0];
    again.value = "PLAN D’EXECUTION CVC";
    again.dispatch("input");
    again.dispatch("keydown", { key: "Enter" });
    assert.deepEqual(v.state.emitters, ["BET", "Plan d’exécution CVC"], "sans accents non plus");
  } finally {
    v.restore();
  }
});

test("données d'entrée : nom vide → rien ; Échap ferme le champ seulement", () => {
  const v = makeView();
  try {
    const input = openEmitterField(v, 0);
    input.value = "   ";
    input.dispatch("input");
    input.dispatch("keydown", { key: "Enter" });
    v.typeCard(0).findAll((n) => n.tagName === "BUTTON" && n.textContent === "Ajouter")[0].dispatch("click");
    assert.deepEqual(v.calls.filter((c) => c[0] === "addEmitter"), [], "nom vide : rien");
    let stopped = false;
    let prevented = false;
    input.dispatch("keydown", { key: "Escape", stopPropagation: () => { stopped = true; }, preventDefault: () => { prevented = true; } });
    assert.equal(v.inType(0, "sdp-emitter-name").length, 0, "champ fermé");
    assert.equal(v.inType(0, "sdp-add-emitter").length, 1, "le lien revient");
    assert.ok(stopped && prevented, "Échap n'atteint pas la fenêtre");
  } finally {
    v.restore();
  }
});

test("données d'entrée : saisie gardée si la liste est reconstruite pendant la frappe", () => {
  const v = makeView();
  try {
    const input = openEmitterField(v, 0);
    input.value = "Plan A";
    input.dispatch("input");
    input.focus();
    v.state.emitters = [...v.state.emitters, "ZZZ"];
    v.view.update();
    const after = v.inType(0, "sdp-emitter-name")[0];
    assert.equal(after.value, "Plan A");
    assert.equal(v.document.activeElement, after);
  } finally {
    v.restore();
  }
});

test("données d'entrée : lecture seule → lien grisé, rien ne s'ouvre ; champ ouvert fermé", () => {
  const v = makeView({ mapCommands: { zone: "", floor: "", note: "", readOnly: true } });
  try {
    const link = v.inType(0, "sdp-add-emitter")[0];
    assert.equal(link.getAttribute("aria-disabled"), "true");
    link.dispatch("click");
    assert.equal(v.inType(0, "sdp-emitter-name").length, 0);
  } finally {
    v.restore();
  }
  const w = makeView({ mapCommands: READY });
  try {
    const input = openEmitterField(w, 0);
    w.state.mapCommands = { ...READY, readOnly: true };
    w.view.update();
    assert.equal(w.inType(0, "sdp-emitter-name").length, 0, "devenue lecture seule : champ fermé");
    assert.equal(w.inType(0, "sdp-add-emitter")[0].getAttribute("aria-disabled"), "true");
    assert.ok(input);
  } finally {
    w.restore();
  }
});
