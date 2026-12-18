const test = require("node:test");
const assert = require("node:assert/strict");
const docs = require("../synthese-document-plan-documents.js");
const d = require("../synthese-document-plan-dialog.js");
const { zoneKey, levelKey } = require("../document-codification-core.js");
const { FakeNode, createFakeDocument, textOf, installGlobals, hasClass } = require("./synthese-fake-dom.cjs");

const Z1 = "ZONE 1A (BAT A3, A4)";
const Z2 = "ZONE 2A (BAT C)";
const CFG = {
  separator: "-", empty: "-",
  segments: [{ kind: "text", value: "HTD" }, { kind: "zone" }, { kind: "level" }, { kind: "type" }],
  zones: [{ name: Z1, code: "Z1A" }, { name: Z2, code: "Z2A" }],
  levels: [{ name: "RDB", code: "RCB" }, { name: "RDH", code: "RCH" }, { name: "R01", code: "R+1" }],
  manualFloors: [], documents: [],
  types: [
    { type: "PLAN DE RESEAUX", code: "RSX", selected: true, start: 3000, levelStep: 100, zoneStep: 1, digits: 0, task: "", indices: ["0", "A", "B"], emitters: ["CET"] },
    { type: "PLAN DE RESERVATIONS", code: "RES", selected: false, start: 5000, levelStep: 100, zoneStep: 1, digits: 0, task: "", indices: [], emitters: [] },
  ],
};
const clone = (value) => JSON.parse(JSON.stringify(value));
const keyOf = (zone, level) => `${zoneKey(zone)}|${levelKey(level)}|plan de reseaux`;

function row(zone, level, number, extra = {}) {
  return {
    key: keyOf(zone, level), zone, level, type: "PLAN DE RESEAUX", number, name: `HTD-${number}`,
    manual: false, status: "new", selected: true, exists: false, emitters: ["CET", "BET FLUIDES"],
    tasks: [
      { id: 1, cycleLabel: "CYCLE 1", indice: "0", linkedTo: "", id2: "", currentIndice: "" },
      { id: 2, cycleLabel: "CYCLE 2", indice: "A", linkedTo: "", id2: "", currentIndice: "" },
    ],
    ...extra,
  };
}

// 3 lignes Z1A et 2 lignes Z2A, données dans le désordre des zones.
const ROWS = () => [
  row(Z2, "RDB", "3001"),
  row(Z1, "RDB", "3000"),
  row(Z1, "R01", "4500"),
  row(Z2, "RDH", "3101"),
  row(Z1, "RDH", "3100"),
];

// --- Fonctions pures ---

test("groupRowsByZone : un groupe par zone, dans l'ordre des zones du réglage, avec comptes et plage de N°", () => {
  const groups = docs.groupRowsByZone(ROWS(), CFG, d.summarizePreview);
  assert.deepEqual(groups.map((g) => [g.key, g.zone, g.code]), [[zoneKey(Z1), Z1, "Z1A"], [zoneKey(Z2), Z2, "Z2A"]]);
  assert.deepEqual(groups[0].rows.map((r) => r.number), ["3000", "4500", "3100"], "ordre des lignes gardé");
  assert.deepEqual(groups.map((g) => [g.rows.length, g.toCreate, g.problems, g.range]), [[3, 3, 0, "3000–4500"], [2, 2, 0, "3001–3101"]]);
});

test("groupRowsByZone : à créer, problèmes, zone hors réglage, groupe sans ligne absent", () => {
  const rows = [
    row(Z1, "RDB", "3000", { status: "exists", exists: true }),
    row(Z1, "RDH", "3100", { status: "number-taken" }),
    row(Z1, "R01", "", { status: "new" }),
    row(Z1, "R02", "3300", { selected: false, status: "missing" }),
    row("", "RDB", "9000"),
  ];
  const groups = docs.groupRowsByZone(rows, CFG, d.summarizePreview);
  assert.deepEqual(groups.map((g) => g.key), [zoneKey(Z1), ""], "Z2A sans ligne n'a pas de groupe ; « Sans zone » à la fin");
  assert.equal(groups[0].toCreate, 0);
  assert.equal(groups[0].problems, 3, "N° pris, N° vide coché, Introuvable");
  assert.equal(groups[0].range, "3000–3300");
  assert.deepEqual([groups[1].zone, groups[1].toCreate, groups[1].range], ["", 1, "9000"]);
});

test("groupRowsByZone : comptes du résumé de la fenêtre (summarizePreview), passé en paramètre — aucune règle recopiée", () => {
  const rows = [
    row(Z1, "RDB", "3000", { status: "exists", exists: true }),
    row(Z1, "RDH", "3100", { status: "number-taken" }),
    row(Z1, "R01", "", { status: "new" }),
    row(Z1, "R02", "x".repeat(51)),
    row(Z2, "RDB", "3001", { selected: false, status: "missing" }),
    row(Z2, "RDH", "3101", { status: "task-linked" }),
    row(Z2, "R01", "3201", { name: "" }),
    row(Z2, "R02", "3301", { status: "no-task" }),
    row(Z2, "R03", "3401", { selected: false, name: "" }),
  ];
  const groups = docs.groupRowsByZone(rows, CFG, d.summarizePreview);
  const total = (field) => groups.reduce((sum, group) => sum + group[field], 0);
  assert.deepEqual({ toCreate: total("toCreate"), warnings: total("problems") }, d.summarizePreview(rows));
  const seen = [];
  const counted = docs.groupRowsByZone(rows, CFG, (list) => { seen.push(list.length); return { toCreate: 7, warnings: 1 }; });
  assert.deepEqual(seen, [4, 5], "un appel par groupe");
  assert.deepEqual(counted.map((g) => [g.toCreate, g.problems]), [[7, 1], [7, 1]]);
  assert.throws(() => docs.groupRowsByZone(rows, CFG), /summarize/);
});

test("zoneSelectionState : tout, rien ou partiel", () => {
  assert.equal(docs.zoneSelectionState([{ selected: true }, { selected: true }]), "all");
  assert.equal(docs.zoneSelectionState([{ selected: false }, { selected: false }]), "none");
  assert.equal(docs.zoneSelectionState([{ selected: true }, { selected: false }]), "some");
  assert.equal(docs.zoneSelectionState([]), "none");
});

test("defaultOpenGroups : seuls les groupes avec une ligne bloquante ou un statut d'alerte", () => {
  const zones = ["ZONE A", "ZONE B", "ZONE C", "ZONE D", "ZONE E", "ZONE F"];
  const config = { ...CFG, zones: zones.map((name) => ({ name, code: name.slice(-1) })) };
  const rows = [
    row("ZONE A", "RDB", "1"),
    row("ZONE B", "RDB", "2"), row("ZONE B", "RDH", "3", { status: "task-linked" }),
    row("ZONE C", "RDB", "4"),
    row("ZONE D", "RDB", "5", { status: "no-task" }), row("ZONE D", "RDH", "6", { status: "exists", exists: true }),
    row("ZONE E", "RDB", "7", { selected: false, status: "missing" }),
    row("ZONE F", "RDB", "8", { status: "number-taken" }),
  ];
  const groups = docs.groupRowsByZone(rows, config, d.summarizePreview);
  const open = docs.defaultOpenGroups(groups, new Set([keyOf("ZONE C", "RDB")]));
  assert.deepEqual([...open].sort(), ["zoneb", "zonec", "zonee", "zonef"]);
  assert.deepEqual([...docs.defaultOpenGroups(groups.slice(0, 1), new Set())], []);
});

test("rowSignature : stable tant que l'affichage ne change pas", () => {
  const base = row(Z1, "RDB", "3000");
  const same = docs.rowSignature(clone(base), false);
  assert.equal(docs.rowSignature(base, false), same);
  const changed = (patch, blocking = false) => docs.rowSignature({ ...clone(base), ...patch }, blocking);
  assert.notEqual(docs.rowSignature(base, true), same, "ligne bloquante");
  assert.notEqual(changed({ selected: false }), same);
  assert.notEqual(changed({ number: "3001" }), same);
  assert.notEqual(changed({ name: "autre" }), same);
  assert.notEqual(changed({ status: "exists", exists: true }), same);
  assert.notEqual(changed({ manual: true }), same);
  assert.notEqual(changed({ emitters: ["CET"] }), same);
  const tasks = clone(base.tasks);
  tasks[1].indice = "B";
  assert.notEqual(changed({ tasks }), same, "indice d'une tâche");
  const linked = clone(base.tasks);
  linked[0].linkedTo = "3100";
  assert.notEqual(changed({ tasks: linked }), same, "tâche reliée ailleurs");
});

// --- La vue, sur le faux DOM ---

const PLANNING_FLOORS = [{ zone: Z1, level: "RDB" }, { zone: Z1, level: "RDH" }, { zone: Z1, level: "R01" }, { zone: Z2, level: "RDB" }, { zone: Z2, level: "RDH" }];

function makeView({ rows = ROWS(), blocking = [], selection = [], config = CFG, planningFloors = PLANNING_FLOORS } = {}) {
  const document = createFakeDocument();
  const restore = installGlobals({ document, Node: FakeNode });
  const state = {
    config: clone(config), rows, selection: new Map(selection), blockingKeys: new Set(blocking), loaded: true,
    planningFloors: planningFloors.map((floor) => ({ ...floor })),
    overrides: new Map(), addingZone: null, openGroups: new Set(), seenGroups: new Set(),
  };
  const calls = [];
  let view = null;
  const replaceRow = (key, patch) => {
    state.rows = state.rows.map((r) => (r.key === key ? { ...r, ...patch(r) } : r));
  };
  const actions = {
    toggleType(index, checked) { calls.push(["toggleType", index, checked]); },
    setFloorSelected(key, checked) { calls.push(["setFloorSelected", key, checked]); state.selection.set(key, checked); view.update(); },
    setZoneSelected(zone, checked) { calls.push(["setZoneSelected", zone, checked]); },
    addManualFloor(floor) { calls.push(["addManualFloor", floor]); return state.floorError || ""; },
    removeManualFloor(floor) { calls.push(["removeManualFloor", floor.key]); },
    setRowSelected(key, checked) { calls.push(["setRowSelected", key, checked]); replaceRow(key, () => ({ selected: checked })); view.update(); },
    setRowsSelected(keys, checked) { calls.push(["setRowsSelected", keys, checked]); },
    setRowField(key, field, value) { calls.push(["setRowField", key, field, value]); replaceRow(key, () => ({ [field]: value })); view.update(); },
    setTaskIndice(key, index, indice, current) {
      calls.push(["setTaskIndice", key, index, indice, current]);
      replaceRow(key, (r) => ({ tasks: r.tasks.map((t, i) => (i === index ? { ...t, indice } : t)) }));
      view.update();
    },
  };
  const ctx = {
    state,
    ui: { el: d.el, mini: d.mini },
    helpers: {
      listFloors: d.listFloors, taskChoices: d.taskChoices, cycleShortLabel: d.cycleShortLabel, summarizePreview: d.summarizePreview,
      STATUS_LABELS: d.STATUS_LABELS, MAX_CODE_LENGTH: d.MAX_CODE_LENGTH,
    },
    actions,
  };
  view = docs.createDocumentsView(ctx);
  document.body.append(view.element);
  view.render();
  const root = view.element;
  const all = (predicate) => root.findAll(predicate);
  const group = (zone) => all((n) => n.tagName === "DETAILS" && n.getAttribute("data-zone") === zoneKey(zone))[0];
  const trs = (zone) => (zone ? group(zone) : root).findAll((n) => n.tagName === "TR");
  const trOf = (key) => all((n) => n.tagName === "TR" && n.getAttribute("data-key") === key)[0];
  const inRow = (key, className) => trOf(key).findAll((n) => hasClass(n, className));
  const pillTexts = (key) => inRow(key, "sdp-pill-text").map((n) => n.textContent);
  return { document, state, view, calls, root, all, group, trs, trOf, inRow, pillTexts, restore };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("vue : un groupe fermé ne construit aucune ligne ; l'ouvrir construit les siennes", () => {
  const v = makeView();
  try {
    assert.equal(v.trs().length, 0, "groupes fermés par défaut : aucune tr");
    const head = v.group(Z1).findAll((n) => n.tagName === "SUMMARY")[0];
    assert.match(textOf(head), /ZONE 1A \(BAT A3, A4\) · Z1A — 3 documents · 3 à créer · 3000–4500/);
    head.dispatch("click");
    assert.equal(v.group(Z1).open, true);
    assert.equal(v.trs(Z1).length, 3);
    assert.equal(v.trs(Z2).length, 0, "l'autre groupe reste fermé, sans ligne");
    assert.ok(v.state.openGroups.has(zoneKey(Z1)), "état d'ouverture gardé dans la session");
    head.dispatch("click");
    assert.equal(v.trs(Z1).length, 0, "refermé : ses lignes sont retirées");
    v.group(Z2).open = true;
    v.group(Z2).dispatch("toggle");
    assert.equal(v.trs(Z2).length, 2, "ouverture par le navigateur (événement toggle)");
  } finally {
    v.restore();
  }
});

test("vue : un groupe avec un problème est ouvert d'entrée ; « Tout déplier » / « Tout replier »", () => {
  const rows = ROWS();
  rows[3].status = "task-linked";
  const v = makeView({ rows });
  try {
    assert.equal(v.trs(Z1).length, 0);
    assert.equal(v.trs(Z2).length, 2);
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    assert.equal(v.trs().length, 5);
    v.all((n) => hasClass(n, "sdp-collapse-all"))[0].dispatch("click");
    assert.equal(v.trs().length, 0);
    assert.equal(v.state.openGroups.size, 0);
  } finally {
    v.restore();
  }
});

test("vue : chaque pastille d'indice est une liste native (un clic l'ouvre) : « non reliée » d'abord, puis les indices permis", () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const key = v.trs(Z1)[0].getAttribute("data-key");
    assert.deepEqual(v.pillTexts(key), ["C1 0", "C2 A"]);
    const selects = v.inRow(key, "sdp-indice");
    assert.equal(selects.length, 2, "une liste par tâche, déjà dans la pastille");
    assert.ok(selects.every((n) => n.tagName === "SELECT"));
    assert.ok(selects.every((n) => hasClass(n.parentNode, "sdp-pill-task")), "la liste est la pastille");
    assert.equal(v.all((n) => n.tagName === "BUTTON" && hasClass(n, "sdp-pill-task")).length, 0, "plus de bouton à remplacer");
    const second = selects[1];
    assert.equal(second.getAttribute("data-focus"), `${key}|task-1`);
    assert.equal(second.children[0].value, docs.NONE);
    assert.equal(second.children[0].textContent, "non reliée");
    assert.deepEqual(second.children.slice(1).map((o) => o.value), d.taskChoices(["0", "A"], 1));
    assert.equal(second.value, "A", "indice actuel choisi");
  } finally {
    v.restore();
  }
});

test("vue : changer un indice ne remplace que sa ligne ; le focus reste sur sa liste", () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const before = v.trs(Z1);
    const target = before[1].getAttribute("data-key");
    const select = v.inRow(target, "sdp-indice")[1];
    select.focus();
    select.value = "B";
    select.dispatch("change");
    assert.deepEqual(v.calls.at(-1), ["setTaskIndice", target, 1, "B", ["0", "A"]]);
    const after = v.trs(Z1);
    assert.equal(after[0], before[0], "ligne 1 : même objet");
    assert.equal(after[2], before[2], "ligne 3 : même objet");
    assert.notEqual(after[1], before[1], "ligne changée : remplacée");
    assert.deepEqual(v.pillTexts(target), ["C1 0", "C2 B"]);
    const focused = v.document.activeElement;
    assert.equal(focused.tagName, "SELECT");
    assert.equal(focused.getAttribute("data-focus"), `${target}|task-1`);
    assert.ok(after[1].contains(focused));
    const none = v.inRow(target, "sdp-indice")[0];
    none.value = docs.NONE;
    none.dispatch("change");
    assert.deepEqual(v.calls.at(-1).slice(0, 4), ["setTaskIndice", target, 0, null], "« non reliée » → null");
  } finally {
    v.restore();
  }
});

test("vue : tâche non reliée « C2 — », tâche reliée ailleurs « C2 ↗ 3100 » inactive", () => {
  const rows = ROWS();
  rows[1].tasks[1] = { ...rows[1].tasks[1], indice: null };
  rows[2].tasks[1] = { ...rows[2].tasks[1], indice: null, linkedTo: "3100" };
  const v = makeView({ rows });
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const none = v.inRow(rows[1].key, "sdp-pill-task")[1];
    assert.equal(v.pillTexts(rows[1].key)[1], "C2 —");
    assert.ok(hasClass(none, "sdp-pill-task-none"));
    assert.equal(none.findAll((n) => n.tagName === "SELECT")[0].value, docs.NONE);
    const linked = v.inRow(rows[2].key, "sdp-pill-task")[1];
    assert.equal(v.pillTexts(rows[2].key)[1], "C2 ↗ 3100");
    assert.equal(linked.title, "Déjà reliée au document 3100");
    assert.equal(linked.findAll((n) => n.tagName === "SELECT").length, 0, "pas de liste : inactive");
    assert.equal(linked.getAttribute("aria-disabled"), "true");
    // La liste porte le nom et la valeur : le texte de la pastille n'est pas lu une seconde fois.
    assert.equal(none.findAll((n) => hasClass(n, "sdp-pill-text"))[0].getAttribute("aria-hidden"), "true");
    assert.equal(linked.findAll((n) => hasClass(n, "sdp-pill-text"))[0].getAttribute("aria-hidden"), null, "reliée ailleurs : son texte est lu");
  } finally {
    v.restore();
  }
});

test("vue : le champ N° qui avait le focus le retrouve après update(), avec sa sélection", () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const key = v.trs(Z1)[0].getAttribute("data-key");
    const input = v.inRow(key, "sdp-number")[0];
    assert.equal(input.getAttribute("data-focus"), `${key}|number`);
    input.focus();
    input.setSelectionRange(1, 3);
    v.state.rows = v.state.rows.map((r) => (r.key === key ? { ...r, tasks: r.tasks.map((t) => ({ ...t, indice: "B" })) } : r));
    v.view.update();
    const next = v.inRow(key, "sdp-number")[0];
    assert.notEqual(next, input, "la ligne a changé : champ reconstruit");
    assert.equal(v.document.activeElement, next);
    assert.equal(next.getAttribute("data-focus"), `${key}|number`);
    assert.deepEqual([next.selectionStart, next.selectionEnd], [1, 3]);
  } finally {
    v.restore();
  }
});

test("vue : N° modifié puis Tab → la ligne est redessinée après le déplacement du focus, qui reste dans le nom", async () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const tr = v.trs(Z1)[0];
    const key = tr.getAttribute("data-key");
    const number = v.inRow(key, "sdp-number")[0];
    const name = v.inRow(key, "sdp-name")[0];
    number.focus();
    number.value = "3999";
    number.dispatch("change");
    assert.deepEqual(v.calls.at(-1), ["setRowField", key, "number", "3999"], "état mis à jour tout de suite");
    assert.equal(v.trs(Z1)[0], tr, "ligne pas encore remplacée : le Tab peut atteindre le champ suivant");
    name.focus();
    name.setSelectionRange(0, name.value.length);
    await tick();
    const newTr = v.trs(Z1)[0];
    assert.notEqual(newTr, tr);
    assert.equal(v.inRow(key, "sdp-number")[0].value, "3999");
    const focused = v.document.activeElement;
    assert.equal(focused.getAttribute("data-focus"), `${key}|name`);
    assert.ok(newTr.contains(focused), "le focus est dans la nouvelle ligne");
    assert.deepEqual([focused.selectionStart, focused.selectionEnd], [0, focused.value.length], "tout le texte reste sélectionné");
  } finally {
    v.restore();
  }
});

test("vue : N° modifié puis clic sur la case de la même ligne → le clic n'est pas perdu", async () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const tr = v.trs(Z1)[0];
    const key = tr.getAttribute("data-key");
    const number = v.inRow(key, "sdp-number")[0];
    const check = v.inRow(key, "sdp-row-check")[0];
    number.focus();
    number.value = "3999";
    check.dispatch("pointerdown");
    number.dispatch("change");
    await tick();
    assert.equal(v.trs(Z1)[0], tr, "bouton enfoncé : la ligne attend le clic");
    check.dispatch("pointerup");
    check.checked = false;
    check.dispatch("change");
    assert.deepEqual(v.calls.slice(-2).map((call) => call[0]), ["setRowField", "setRowSelected"]);
    await tick();
    const newTr = v.trs(Z1)[0];
    assert.notEqual(newTr, tr);
    assert.equal(v.inRow(key, "sdp-number")[0].value, "3999");
    assert.equal(v.inRow(key, "sdp-row-check")[0].checked, false);
  } finally {
    v.restore();
  }
});

// N° modifié puis clic sur une pastille d'indice de la même ligne : la liste native s'ouvre au clic ;
// remplacer la ligne à ce moment la refermerait.
function editNumberThenOpenIndice(v) {
  v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
  const tr = v.trs(Z1)[0];
  const key = tr.getAttribute("data-key");
  const number = v.inRow(key, "sdp-number")[0];
  const select = v.inRow(key, "sdp-indice")[1];
  number.focus();
  number.value = "3999";
  select.dispatch("pointerdown");
  number.dispatch("change");
  select.focus();
  select.dispatch("pointerup");
  return { tr, key, select };
}

test("vue : N° modifié puis clic sur une pastille d'indice de la même ligne → la liste reste ouverte jusqu'au choix", async () => {
  const v = makeView();
  try {
    const { tr, key, select } = editNumberThenOpenIndice(v);
    await tick();
    assert.equal(v.trs(Z1)[0], tr, "liste ouverte : la ligne n'est pas remplacée");
    assert.equal(v.document.activeElement, select);
    select.value = "B";
    select.dispatch("change");
    const newTr = v.trs(Z1)[0];
    assert.notEqual(newTr, tr, "indice choisi : la ligne est redessinée");
    assert.equal(v.inRow(key, "sdp-number")[0].value, "3999");
    assert.deepEqual(v.pillTexts(key), ["C1 0", "C2 B"]);
    assert.equal(v.document.activeElement.getAttribute("data-focus"), `${key}|task-1`);
    assert.ok(newTr.contains(v.document.activeElement));
  } finally {
    v.restore();
  }
});

test("vue : N° modifié puis liste d'indice refermée sans choix (focus parti) → la ligne est redessinée", async () => {
  const v = makeView();
  try {
    const { tr, key, select } = editNumberThenOpenIndice(v);
    await tick();
    assert.equal(v.trs(Z1)[0], tr);
    select.blur();
    await tick();
    assert.notEqual(v.trs(Z1)[0], tr, "focus parti : la ligne est redessinée");
    assert.equal(v.inRow(key, "sdp-number")[0].value, "3999");
  } finally {
    v.restore();
  }
});

test("vue : N° ligne 1 modifié puis clic dans le N° ligne 3 → focus gardé", async () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const [first, , third] = v.trs(Z1);
    const number1 = first.findAll((n) => hasClass(n, "sdp-number"))[0];
    const number3 = third.findAll((n) => hasClass(n, "sdp-number"))[0];
    number1.focus();
    number1.value = "3999";
    number3.dispatch("pointerdown");
    number1.dispatch("change");
    number3.focus();
    number3.setSelectionRange(2, 2);
    number3.dispatch("pointerup");
    await tick();
    assert.notEqual(v.trs(Z1)[0], first, "ligne 1 remplacée");
    assert.equal(v.trs(Z1)[2], third, "ligne 3 inchangée : même nœud");
    assert.equal(v.document.activeElement, number3, "le focus reste dans le N° de la ligne 3");
    assert.deepEqual([number3.selectionStart, number3.selectionEnd], [2, 2]);
  } finally {
    v.restore();
  }
});

test("vue : les lignes inchangées après une ligne changée ne sont pas réinsérées", () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const before = v.trs(Z1);
    const moved = [];
    const insertBefore = FakeNode.prototype.insertBefore;
    const append = FakeNode.prototype.append;
    FakeNode.prototype.insertBefore = function spy(node, reference) {
      if (node.parentNode) moved.push(node);
      return insertBefore.call(this, node, reference);
    };
    FakeNode.prototype.append = function spy(...nodes) {
      nodes.forEach((node) => { if (node instanceof FakeNode && node.parentNode) moved.push(node); });
      return append.apply(this, nodes);
    };
    try {
      v.state.rows = v.state.rows.map((r) => (r.key === before[0].getAttribute("data-key") ? { ...r, name: "autre" } : r));
      v.view.update();
    } finally {
      FakeNode.prototype.insertBefore = insertBefore;
      FakeNode.prototype.append = append;
    }
    const after = v.trs(Z1);
    assert.notEqual(after[0], before[0]);
    assert.deepEqual(after.slice(1), before.slice(1));
    assert.deepEqual(moved, [], "aucun nœud déjà placé n'est déplacé");
  } finally {
    v.restore();
  }
});

test("vue : bouton relâché hors de la vue → le redessin n'attend plus", async () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const tr = v.trs(Z1)[0];
    const number = tr.findAll((n) => hasClass(n, "sdp-number"))[0];
    number.focus();
    number.value = "3999";
    tr.dispatch("pointerdown");
    number.dispatch("change");
    await tick();
    assert.equal(v.trs(Z1)[0], tr, "bouton enfoncé : on attend");
    v.document.dispatch("pointerup");
    await tick();
    assert.notEqual(v.trs(Z1)[0], tr, "relâché ailleurs (document) : redessiné");
    assert.equal((v.document.listeners.pointerup || []).length, 0, "écouteurs du document retirés");
    assert.equal((v.document.listeners.pointercancel || []).length, 0);
  } finally {
    v.restore();
  }
});

test("vue : une ligne dont un champ est en cours de saisie (non validée) n'est pas remplacée", async () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const tr = v.trs(Z1)[0];
    const key = tr.getAttribute("data-key");
    const name = tr.findAll((n) => hasClass(n, "sdp-name"))[0];
    name.focus();
    name.value = "en cours de fra";
    v.state.rows = v.state.rows.map((r) => (r.key === key ? { ...r, number: "3999" } : r));
    v.view.update();
    assert.equal(v.trs(Z1)[0], tr, "saisie gardée");
    assert.equal(name.value, "en cours de fra");
    name.dispatch("change");
    assert.deepEqual(v.calls.at(-1), ["setRowField", key, "name", "en cours de fra"]);
    await tick();
    const newTr = v.trs(Z1)[0];
    assert.notEqual(newTr, tr, "validée : la ligne est redessinée");
    assert.equal(v.inRow(key, "sdp-number")[0].value, "3999");
    assert.equal(v.inRow(key, "sdp-name")[0].value, "en cours de fra");
    assert.equal(v.document.activeElement, v.inRow(key, "sdp-name")[0]);
  } finally {
    v.restore();
  }
});

test("vue : Échap dans un champ modifié rend la valeur sans fermer la fenêtre", () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const key = v.trs(Z1)[0].getAttribute("data-key");
    const name = v.inRow(key, "sdp-name")[0];
    name.value = "faute";
    assert.equal(name.dispatch("keydown", { key: "Escape" }), false);
    assert.equal(name.value, "HTD-3000");
    assert.equal(name.dispatch("keydown", { key: "Escape" }), true, "valeur inchangée : Échap ferme la fenêtre comme d'habitude");
  } finally {
    v.restore();
  }
});

test("vue : ligne « Existe » grisée, N° et nom en texte", () => {
  const rows = ROWS();
  rows[1] = { ...rows[1], exists: true, status: "exists" };
  const v = makeView({ rows });
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const tr = v.trOf(rows[1].key);
    assert.ok(hasClass(tr, "sdp-row-exists"));
    assert.equal(v.inRow(rows[1].key, "sdp-number").length, 0, "pas de champ N°");
    assert.match(textOf(tr), /3000/);
    assert.match(textOf(tr), /HTD-3000/);
    assert.equal(v.inRow(rows[1].key, "sdp-badge")[0].textContent, "Existe");
    assert.equal(v.inRow(rows[0].key, "sdp-badge")[0].textContent, "Nouveau");
    assert.match(textOf(tr), /2 données/);
    assert.match(textOf(tr), /RSX/);
  } finally {
    v.restore();
  }
});

test("vue : case de groupe → toutes ses lignes ; à moitié cochée si partiel", () => {
  const rows = ROWS();
  rows[2].selected = false;
  const v = makeView({ rows });
  try {
    const check = v.group(Z1).findAll((n) => hasClass(n, "sdp-group-check"))[0];
    assert.equal(check.checked, false);
    assert.equal(check.indeterminate, true);
    const other = v.group(Z2).findAll((n) => hasClass(n, "sdp-group-check"))[0];
    assert.deepEqual([other.checked, other.indeterminate], [true, false]);
    check.checked = true;
    check.dispatch("change");
    assert.deepEqual(v.calls.at(-1), ["setRowsSelected", [keyOf(Z1, "RDB"), keyOf(Z1, "R01"), keyOf(Z1, "RDH")], true]);
    assert.equal(v.group(Z1).open, false, "cocher la case ne déplie pas le groupe");
  } finally {
    v.restore();
  }
});

test("vue : types en pastilles, étages par zone avec « tout » à moitié coché", () => {
  const floorKey = (zone, level) => `${zoneKey(zone)}|${levelKey(level)}`;
  const v = makeView({ selection: [[floorKey(Z1, "RDH"), false]] });
  try {
    const types = v.all((n) => hasClass(n, "sdp-type-check"));
    assert.deepEqual(types.map((n) => n.checked), [true, false]);
    assert.match(textOf(v.all((n) => hasClass(n, "sdp-docs-types"))[0]), /PLAN DE RESEAUX\s*RSX/);
    types[1].checked = true;
    types[1].dispatch("change");
    assert.deepEqual(v.calls.at(-1), ["toggleType", 1, true]);

    const zones = v.all((n) => hasClass(n, "sdp-zone-all"));
    assert.deepEqual(zones.map((n) => [n.checked, n.indeterminate]), [[false, true], [true, false]]);
    zones[0].checked = true;
    zones[0].dispatch("change");
    assert.deepEqual(v.calls.at(-1), ["setZoneSelected", Z1, true]);

    const floors = v.all((n) => hasClass(n, "sdp-floor-check"));
    assert.equal(floors.length, 5);
    floors[1].focus();
    floors[1].checked = true;
    floors[1].dispatch("change");
    assert.deepEqual(v.calls.at(-1), ["setFloorSelected", floorKey(Z1, "RDH"), true]);
    const after = v.all((n) => hasClass(n, "sdp-zone-all"));
    assert.deepEqual([after[0].checked, after[0].indeterminate], [true, false]);
    assert.equal(v.document.activeElement.getAttribute("data-focus"), `floor:${floorKey(Z1, "RDH")}`, "focus gardé sur l'étage");
  } finally {
    v.restore();
  }
});

test("vue : « + étage » → saisie, Entrée ajoute, Échap annule, erreur garde la saisie", () => {
  const v = makeView();
  try {
    const line = () => v.all((n) => hasClass(n, "sdp-floor-zone") && n.getAttribute("data-zone") === zoneKey(Z1))[0];
    const addButton = () => line().findAll((n) => hasClass(n, "sdp-floor-add-btn"))[0];
    const input = () => line().findAll((n) => hasClass(n, "sdp-floor-input"))[0];
    assert.equal(addButton().textContent, "+ étage");
    addButton().dispatch("click");
    assert.ok(input(), "saisie ouverte");
    assert.equal(v.document.activeElement, input());
    assert.equal(input().getAttribute("list"), "sdp-level-list");
    assert.deepEqual(v.all((n) => n.tagName === "DATALIST")[0].children.map((o) => o.value), ["RDB", "RDH", "R01"]);
    input().dispatch("keydown", { key: "Escape" });
    assert.equal(input(), undefined, "Échap : saisie refermée");
    assert.ok(addButton());

    addButton().dispatch("click");
    v.state.floorError = "L'étage R01 existe déjà dans ZONE 1A.";
    input().value = "R01";
    input().dispatch("keydown", { key: "Enter" });
    assert.deepEqual(v.calls.at(-1), ["addManualFloor", { zone: Z1, level: "R01" }]);
    assert.equal(input().value, "R01", "en erreur : la saisie reste");

    v.state.floorError = "";
    input().value = "R05";
    input().dispatch("keydown", { key: "Enter" });
    assert.deepEqual(v.calls.at(-1), ["addManualFloor", { zone: Z1, level: "R05" }]);
    assert.equal(v.state.addingZone, null);
  } finally {
    v.restore();
  }
});

test("vue : reveal ouvre le groupe d'une ligne et la fait défiler à l'écran", () => {
  const v = makeView();
  try {
    const key = keyOf(Z2, "RDH");
    v.view.reveal([key]);
    assert.equal(v.group(Z2).open, true);
    assert.equal(v.group(Z1).open, false);
    assert.equal(v.trOf(key).scrolled, 1);
  } finally {
    v.restore();
  }
});

test("vue : aucune ligne → « Aucune ligne : cochez au moins un type et un étage. »", () => {
  const v = makeView({ rows: [] });
  try {
    const empty = v.all((n) => hasClass(n, "sdp-docs-empty"))[0];
    assert.equal(empty.hidden, false);
    assert.equal(empty.textContent, "Aucune ligne : cochez au moins un type et un étage.");
  } finally {
    v.restore();
  }
});

// --- F3 : projet sans zone ni étage Synthèse ---

test("groupFloorsByZone : sans aucune zone, une ligne « Sans zone » (clé vide) pour pouvoir ajouter un étage", () => {
  assert.deepEqual(docs.groupFloorsByZone([], { ...CFG, zones: [] }), [{ key: "", zone: "", name: "Sans zone", floors: [] }]);
  assert.deepEqual(docs.groupFloorsByZone([], null), [{ key: "", zone: "", name: "Sans zone", floors: [] }]);
  const floors = [{ zone: "", level: "R01", key: "|r01", selected: true, manual: true }];
  assert.deepEqual(docs.groupFloorsByZone(floors, { ...CFG, zones: [] }).map((z) => [z.key, z.name, z.floors.length]), [["", "Sans zone", 1]]);
  assert.deepEqual(docs.groupFloorsByZone([], CFG).map((z) => z.key), [zoneKey(Z1), zoneKey(Z2)], "avec des zones : pas de ligne « Sans zone » en plus");
});

test("vue : projet sans zone ni étage → une ligne « Sans zone » avec « + étage »", () => {
  const v = makeView({ rows: [], config: { ...CFG, zones: [], levels: [] }, planningFloors: [] });
  try {
    const lines = v.all((n) => hasClass(n, "sdp-floor-zone"));
    assert.equal(lines.length, 1);
    assert.equal(lines[0].getAttribute("data-zone"), "");
    assert.equal(textOf(lines[0].findAll((n) => hasClass(n, "sdp-floor-zone-name"))[0]), "Sans zone");
    const adder = lines[0].findAll((n) => hasClass(n, "sdp-floor-add-btn"));
    assert.equal(adder.length, 1);
    assert.equal(adder[0].textContent, "+ étage");
    adder[0].dispatch("click");
    const input = v.all((n) => hasClass(n, "sdp-floor-input"))[0];
    input.value = "R01";
    input.dispatch("keydown", { key: "Enter" });
    assert.deepEqual(v.calls.at(-1), ["addManualFloor", { zone: "", level: "R01" }]);
  } finally {
    v.restore();
  }
});

// --- F12 : dispose ---

test("vue : dispose() annule le redessin différé et retire l'écoute du document", async () => {
  const v = makeView();
  try {
    v.all((n) => hasClass(n, "sdp-expand-all"))[0].dispatch("click");
    const tr = v.trs(Z1)[0];
    const number = tr.findAll((n) => hasClass(n, "sdp-number"))[0];
    number.focus();
    number.value = "3999";
    tr.dispatch("pointerdown");
    number.dispatch("change");
    assert.equal((v.document.listeners.pointerup || []).length, 1);
    v.view.dispose();
    assert.equal((v.document.listeners.pointerup || []).length, 0);
    assert.equal((v.document.listeners.pointercancel || []).length, 0);
    v.document.dispatch("pointerup");
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(v.trs(Z1)[0], tr, "aucun redessin après dispose()");
  } finally {
    v.restore();
  }
});
