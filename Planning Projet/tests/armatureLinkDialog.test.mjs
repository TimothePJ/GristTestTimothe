import test from "node:test";
import assert from "node:assert/strict";

import { createArmatureLinkDialog } from "../assets/js/ui/armatureLinkDialog.js";
import { FakeElement, createFakeEnvironment, dispatch } from "./helpers/fakeDom.mjs";

function row(id, fields) {
  return { id, NomProjet: "VENTADOUR", Service: "Structure", Ligne_planning: null, Demarrages_travaux: null, ...fields };
}

// ZONE 01 : coffrages PH R+1 (groupe 6) et PH R+2 (sans groupe, ligne MS Project 222) ;
// armature R+1 Dalles liée, R+1 Poutres et R+2 Dalles sans coffrage, une armature illisible.
// ZONE 02 : un coffrage PH R+1.
const ROWS = [
  row(1, { ID2: "0120", Taches: "PH R+1", Type_doc: "COFFRAGE", Zone: "ZONE 01", Groupe: "6" }),
  row(2, { ID2: "0122", Taches: "PH R+2", Type_doc: "COFFRAGE", Zone: "ZONE 01", Groupe: "", Ligne_planning: 222 }),
  row(3, { ID2: "0121", Taches: "PH R+1", Type_doc: "COFFRAGE", Zone: "ZONE 02", Groupe: "17" }),
  row(10, { ID2: "0134", Taches: "PH R+1- Dalles", Type_doc: "ARMATURES", Zone: "ZONE 01", Groupe: "6" }),
  row(11, { ID2: "0136", Taches: "PH R+1- Poutres", Type_doc: "ARMATURES", Zone: "ZONE 01", Groupe: "" }),
  row(12, { ID2: "0142", Taches: "PH R+2- Dalles", Type_doc: "ARMATURES", Zone: "ZONE 01", Groupe: "" }),
  row(13, { ID2: "0187", Taches: "Dalles Zone ASC 8-9 C-H", Type_doc: "ARMATURES", Zone: "ZONE 01", Groupe: "" }),
];

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function all(node, className) {
  const found = [];
  const visit = (element) => {
    if (element.classes?.has(className)) found.push(element);
    element.children.forEach(visit);
  };
  visit(node);
  return found;
}

function first(node, className) {
  return all(node, className)[0] || null;
}

// Les mêmes lignes, avec une armature dans la ZONE 02.
const ROWS_TWO_ZONES = [
  ...ROWS,
  row(14, { ID2: "0135", Taches: "PH R+1- Dalles", Type_doc: "ARMATURES", Zone: "ZONE 02", Groupe: "" }),
];

function setup({
  rows = ROWS,
  loadRows = null,
  projectName = "VENTADOUR",
  editState = { editable: true, message: "" },
  applyLinks = null,
  confirmDiscard = () => true,
  initialZone = "",
} = {}) {
  const { doc } = createFakeEnvironment();
  const project = { name: projectName };
  const dialog = new FakeElement("dialog");
  dialog.open = false;
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    dialog.open = false;
    dispatch(dialog, "close");
  };
  const elements = {
    dialog,
    title: new FakeElement("h3"),
    status: new FakeElement("p"),
    body: new FakeElement("div"),
    autoButton: new FakeElement("button"),
    resetButton: new FakeElement("button"),
    filter: new FakeElement("input"),
    zoneSelect: new FakeElement("select"),
    summary: new FakeElement("p"),
    saveButton: new FakeElement("button"),
    closeButton: new FakeElement("button"),
  };
  elements.filter.checked = false;
  const data = { rows };
  const calls = { load: 0, apply: [], saved: 0, confirm: [] };
  const controller = createArmatureLinkDialog(elements, {
    loadRows: async () => {
      calls.load += 1;
      return loadRows ? loadRows() : data.rows;
    },
    applyLinks: async (changes) => {
      calls.apply.push(changes);
      return applyLinks ? applyLinks(changes) : { ok: true };
    },
    onSaved: async () => {
      calls.saved += 1;
    },
    getProjectName: () => project.name,
    getEditState: () => editState,
    getInitialZone: () => initialZone,
    confirmDiscard: (count) => {
      calls.confirm.push(count);
      return confirmDiscard(count);
    },
    doc,
  });
  return { ...elements, controller, calls, data, project, doc };
}

const rowOf = (env, id) => all(env.body, "armature-link-row").find((element) => element.dataset.armatureId === String(id));
const selectOf = (env, id) => first(rowOf(env, id), "armature-link-select");
const stateOf = (env, id) => first(rowOf(env, id), "armature-link-state-text").textContent;
const warningOf = (env, id) => first(rowOf(env, id), "armature-link-warning")?.textContent || "";

function choose(env, id, value) {
  const select = selectOf(env, id);
  select.value = value == null ? "" : String(value);
  dispatch(select, "change");
}

test("ouverture : les armatures du projet par zone, le coffrage lié choisi, les autres vides", async () => {
  const env = setup();
  await env.controller.open();
  assert.equal(env.dialog.open, true);
  assert.equal(env.title.textContent, "Lier armatures et coffrages — VENTADOUR");
  const zones = all(env.body, "armature-link-zone");
  assert.equal(zones.length, 1, "une zone sans armature n'est pas montrée");
  assert.equal(first(zones[0], "armature-link-zone-name").textContent, "ZONE 01 · 4 armatures, 1 liée");
  assert.equal(selectOf(env, 10).value, "1");
  assert.equal(selectOf(env, 11).value, "");
  assert.equal(stateOf(env, 10), "Lié");
  assert.equal(stateOf(env, 11), "Sans coffrage");
  assert.equal(env.summary.textContent, "Aucun changement");
  assert.equal(env.saveButton.disabled, true);
  assert.equal(env.autoButton.disabled, false);
  assert.match(env.status.textContent, /Lier automatiquement/);
});

test("liste d'un choix : « aucun coffrage », les coffrages de la zone, puis ceux des autres zones à part", async () => {
  const env = setup();
  await env.controller.open();
  const select = selectOf(env, 11);
  const [none, cof1, cof2, otherZone] = select.children;
  assert.equal(none.value, "");
  assert.equal(none.textContent, "— Aucun coffrage —");
  assert.equal(cof1.value, "1");
  assert.equal(cof1.textContent, "0120 — PH R+1");
  assert.equal(cof2.value, "2");
  assert.equal(otherZone.tagName, "OPTGROUP");
  assert.equal(otherZone.label, "Autre zone : ZONE 02");
  assert.equal(otherZone.children[0].value, "3");
});

test("« Lier automatiquement » : propose pour les armatures sans coffrage, ne touche pas aux liens existants", async () => {
  const env = setup();
  await env.controller.open();
  dispatch(env.autoButton, "click");
  assert.equal(selectOf(env, 10).value, "1");
  assert.equal(selectOf(env, 11).value, "1");
  assert.equal(selectOf(env, 12).value, "2");
  assert.equal(selectOf(env, 13).value, "");
  assert.equal(stateOf(env, 10), "Lié");
  assert.equal(stateOf(env, 11), "Proposé · niveau R+1");
  assert.equal(stateOf(env, 13), "Sans coffrage · niveau introuvable dans le nom");
  assert.equal(env.summary.textContent, "2 changements à enregistrer");
  assert.equal(env.status.textContent, "2 coffrages proposés. 1 armature reste sans coffrage : la raison est indiquée sur sa ligne.");
  assert.equal(env.saveButton.disabled, false);
});

test("un coffrage qui a une ligne MS Project : on prévient qu'elle sera retirée", async () => {
  const env = setup();
  await env.controller.open();
  choose(env, 12, 2);
  assert.equal(stateOf(env, 12), "Modifié");
  assert.equal(warningOf(env, 12), "La ligne MS Project 222 du coffrage sera retirée : il suivra ses armatures.");
});

test("un coffrage d'une autre zone : l'armature changera de zone", async () => {
  const env = setup();
  await env.controller.open();
  choose(env, 11, 3);
  assert.equal(warningOf(env, 11), "L'armature passera dans la zone ZONE 02.");
});

test("changer un lien existant, le retirer, revenir au lien d'origine", async () => {
  const env = setup();
  await env.controller.open();
  choose(env, 10, "");
  assert.equal(stateOf(env, 10), "Modifié");
  assert.equal(warningOf(env, 10), "Le lien sera retiré.");
  assert.equal(env.summary.textContent, "1 changement à enregistrer");
  choose(env, 10, 1);
  assert.equal(stateOf(env, 10), "Lié");
  assert.equal(env.summary.textContent, "Aucun changement");
});

test("« Annuler les changements » remet les choix d'ouverture", async () => {
  const env = setup();
  await env.controller.open();
  dispatch(env.autoButton, "click");
  choose(env, 10, "");
  dispatch(env.resetButton, "click");
  assert.equal(selectOf(env, 10).value, "1");
  assert.equal(selectOf(env, 11).value, "");
  assert.equal(env.summary.textContent, "Aucun changement");
});

test("« Seulement les armatures sans coffrage » cache les liées non modifiées", async () => {
  const env = setup();
  await env.controller.open();
  env.filter.checked = true;
  dispatch(env.filter, "change");
  assert.equal(rowOf(env, 10).hidden, true);
  assert.equal(rowOf(env, 11).hidden, false);
  choose(env, 10, "");
  assert.equal(rowOf(env, 10).hidden, false, "une ligne modifiée reste visible");
});

test("« Enregistrer » : les changements partent ensemble, le planning se recharge, la fenêtre relit Grist", async () => {
  const env = setup();
  await env.controller.open();
  dispatch(env.autoButton, "click");
  env.data.rows = ROWS.map((item) => (item.id === 11 ? { ...item, Groupe: "6" } : item.id === 12 ? { ...item, Groupe: "1" } : item.id === 2 ? { ...item, Groupe: "1", Ligne_planning: null } : item));
  dispatch(env.saveButton, "click");
  await flush();
  await flush();
  assert.deepEqual(env.calls.apply, [[{ armatureId: 11, formworkId: 1 }, { armatureId: 12, formworkId: 2 }]]);
  assert.equal(env.calls.saved, 1);
  assert.equal(env.calls.load, 2);
  assert.equal(stateOf(env, 11), "Lié");
  assert.equal(stateOf(env, 12), "Lié");
  assert.equal(env.summary.textContent, "Aucun changement");
  assert.equal(env.status.textContent, "2 liens enregistrés.");
});

test("« Enregistrer » refusé par Grist : les choix restent, l'erreur est dite", async () => {
  const env = setup({ applyLinks: async () => ({ ok: false, error: "Refusé." }) });
  await env.controller.open();
  choose(env, 11, 1);
  dispatch(env.saveButton, "click");
  await flush();
  assert.equal(env.status.textContent, "Refusé.");
  assert.equal(env.status.classList.contains("is-error"), true);
  assert.equal(selectOf(env, 11).value, "1");
  assert.equal(env.summary.textContent, "1 changement à enregistrer");
  assert.equal(env.calls.saved, 0);
});

test("lecture seule : rien ne se modifie, la raison est dite", async () => {
  const env = setup({ editState: { editable: false, message: "Planning verrouillé : cliquez sur « Editer » pour modifier les liens." } });
  await env.controller.open();
  assert.equal(selectOf(env, 11).disabled, true);
  assert.equal(env.autoButton.disabled, true);
  assert.equal(env.saveButton.disabled, true);
  assert.equal(env.status.textContent, "Planning verrouillé : cliquez sur « Editer » pour modifier les liens.");
});

test("fermer avec des changements non enregistrés demande confirmation", async () => {
  const env = setup({ confirmDiscard: () => false });
  await env.controller.open();
  choose(env, 11, 1);
  dispatch(env.closeButton, "click");
  assert.deepEqual(env.calls.confirm, [1]);
  assert.equal(env.dialog.open, true);
  const cancel = dispatch(env.dialog, "cancel");
  assert.equal(cancel.defaultPrevented, true, "Échap ne ferme pas sans confirmation");
  assert.equal(env.dialog.open, true);
});

test("fermer sans changement ne demande rien", async () => {
  const env = setup();
  await env.controller.open();
  dispatch(env.closeButton, "click");
  assert.deepEqual(env.calls.confirm, []);
  assert.equal(env.dialog.open, false);
});

test("le projet change : la fenêtre se ferme, et rien n'est écrit pour l'ancien projet", async () => {
  const env = setup();
  await env.controller.open();
  choose(env, 11, 1);
  env.project.name = "AUTRE";
  dispatch(env.saveButton, "click");
  await flush();
  assert.deepEqual(env.calls.apply, []);
  assert.match(env.status.textContent, /Le projet a changé/);
  env.controller.closeIfStale();
  assert.equal(env.dialog.open, false);
});

// ---------------------------------------------------------------------------------------------
// Une seule zone
// ---------------------------------------------------------------------------------------------

const zoneSections = (env) => all(env.body, "armature-link-zone");
const visibleZoneNames = (env) => zoneSections(env)
  .filter((section) => !section.hidden)
  .map((section) => first(section, "armature-link-zone-name").textContent.split(" · ")[0]);

function chooseZone(env, value) {
  env.zoneSelect.value = value;
  dispatch(env.zoneSelect, "change");
}

test("liste des zones : « Toutes les zones », puis chaque zone qui a des armatures", async () => {
  const env = setup({ rows: ROWS_TWO_ZONES });
  await env.controller.open();
  assert.deepEqual(
    env.zoneSelect.children.map((option) => [option.value, option.textContent]),
    [["", "Toutes les zones"], ["zone:zone 01", "ZONE 01"], ["zone:zone 02", "ZONE 02"]]
  );
  assert.equal(env.zoneSelect.value, "");
  assert.deepEqual(visibleZoneNames(env), ["ZONE 01", "ZONE 02"]);
});

test("choisir une zone n'affiche qu'elle ; la zone du bandeau est reprise à l'ouverture", async () => {
  const env = setup({ rows: ROWS_TWO_ZONES, initialZone: "Zone 02" });
  await env.controller.open();
  assert.equal(env.zoneSelect.value, "zone:zone 02");
  assert.deepEqual(visibleZoneNames(env), ["ZONE 02"]);
  chooseZone(env, "zone:zone 01");
  assert.deepEqual(visibleZoneNames(env), ["ZONE 01"]);
  chooseZone(env, "");
  assert.deepEqual(visibleZoneNames(env), ["ZONE 01", "ZONE 02"]);
});

test("une zone choisie : « Lier automatiquement » et « Annuler » ne touchent qu'elle, « Enregistrer » écrit tout", async () => {
  const env = setup({ rows: ROWS_TWO_ZONES });
  await env.controller.open();
  chooseZone(env, "zone:zone 02");
  dispatch(env.autoButton, "click");
  assert.equal(selectOf(env, 14).value, "3");
  assert.equal(selectOf(env, 11).value, "", "la ZONE 01 n'est pas touchée");
  assert.equal(env.status.textContent, "1 coffrage proposé.");

  chooseZone(env, "zone:zone 01");
  choose(env, 11, 1);
  assert.equal(env.summary.textContent, "2 changements à enregistrer, dont 1 hors de cette zone");
  dispatch(env.resetButton, "click");
  assert.equal(selectOf(env, 11).value, "");
  assert.equal(selectOf(env, 14).value, "3", "le choix de la ZONE 02 reste");
  assert.equal(env.summary.textContent, "1 changement à enregistrer, hors de cette zone");

  dispatch(env.saveButton, "click");
  await flush();
  assert.deepEqual(env.calls.apply, [[{ armatureId: 14, formworkId: 3 }]]);
});

test("après « Enregistrer », la zone choisie reste choisie", async () => {
  const env = setup({ rows: ROWS_TWO_ZONES });
  await env.controller.open();
  chooseZone(env, "zone:zone 02");
  choose(env, 14, 3);
  dispatch(env.saveButton, "click");
  await flush();
  await flush();
  assert.equal(env.zoneSelect.value, "zone:zone 02");
  assert.deepEqual(visibleZoneNames(env), ["ZONE 02"]);
});

// ---------------------------------------------------------------------------------------------
// « Lier automatiquement » : une bascule
// ---------------------------------------------------------------------------------------------

const isPressed = (env) => env.autoButton.getAttribute("aria-pressed") === "true"
  && env.autoButton.classList.contains("is-active");

test("« Lier automatiquement » est une bascule : actif (bleu) après un clic, un second clic retire les propositions", async () => {
  const env = setup();
  await env.controller.open();
  assert.equal(env.autoButton.getAttribute("aria-pressed"), "false");
  assert.equal(env.autoButton.classList.contains("is-active"), false);
  dispatch(env.autoButton, "click");
  assert.equal(isPressed(env), true);
  dispatch(env.autoButton, "click");
  assert.equal(env.autoButton.getAttribute("aria-pressed"), "false");
  assert.equal(env.autoButton.classList.contains("is-active"), false);
  assert.equal(selectOf(env, 11).value, "");
  assert.equal(selectOf(env, 12).value, "");
  assert.equal(stateOf(env, 13), "Sans coffrage");
  assert.equal(env.summary.textContent, "Aucun changement");
  assert.equal(env.status.textContent, "Propositions automatiques retirées.");
});

test("retirer les propositions garde les choix faits à la main", async () => {
  const env = setup();
  await env.controller.open();
  dispatch(env.autoButton, "click");
  choose(env, 12, 1);
  choose(env, 10, "");
  assert.equal(isPressed(env), true, "la proposition de la ligne 11 est encore là");
  dispatch(env.autoButton, "click");
  assert.equal(selectOf(env, 11).value, "", "proposition retirée");
  assert.equal(selectOf(env, 12).value, "1", "choix à la main gardé");
  assert.equal(selectOf(env, 10).value, "", "lien retiré à la main gardé");
  assert.equal(env.summary.textContent, "2 changements à enregistrer");
});

test("le bouton suit la zone affichée", async () => {
  const env = setup({ rows: ROWS_TWO_ZONES });
  await env.controller.open();
  chooseZone(env, "zone:zone 02");
  dispatch(env.autoButton, "click");
  assert.equal(isPressed(env), true);
  chooseZone(env, "zone:zone 01");
  assert.equal(isPressed(env), false, "aucune proposition dans la ZONE 01");
  chooseZone(env, "");
  assert.equal(isPressed(env), true);
  dispatch(env.autoButton, "click");
  assert.equal(selectOf(env, 14).value, "");
  assert.equal(isPressed(env), false);
});

// ---------------------------------------------------------------------------------------------
// Sélection de plusieurs armatures (CTRL + clic), un même coffrage pour toutes
// ---------------------------------------------------------------------------------------------

function clickRow(env, id, init = {}) {
  return dispatch(first(rowOf(env, id), "armature-link-name"), "click", init);
}
const selectedIds = (env) => all(env.body, "armature-link-row")
  .filter((element) => element.classList.contains("is-selected"))
  .map((element) => Number(element.dataset.armatureId));

test("CTRL + clic sélectionne plusieurs armatures ; le coffrage choisi dans l'une s'applique à toutes", async () => {
  const env = setup();
  await env.controller.open();
  clickRow(env, 11);
  clickRow(env, 12, { ctrlKey: true });
  clickRow(env, 13, { ctrlKey: true });
  assert.deepEqual(selectedIds(env), [11, 12, 13]);
  assert.equal(env.summary.textContent, "Aucun changement · 3 armatures sélectionnées : choisissez le coffrage dans la liste de l'une d'elles.");
  choose(env, 12, 2);
  assert.equal(selectOf(env, 11).value, "2");
  assert.equal(selectOf(env, 12).value, "2");
  assert.equal(selectOf(env, 13).value, "2");
  assert.deepEqual(selectedIds(env), [], "la sélection se vide une fois appliquée");
  assert.equal(env.status.textContent, "Coffrage « 0122 — PH R+2 » choisi pour 3 armatures.");
  assert.equal(env.summary.textContent, "3 changements à enregistrer");
});

test("CTRL + clic sur une ligne sélectionnée la retire ; un clic simple ne garde qu'elle", async () => {
  const env = setup();
  await env.controller.open();
  clickRow(env, 11);
  clickRow(env, 12, { ctrlKey: true });
  clickRow(env, 12, { ctrlKey: true });
  assert.deepEqual(selectedIds(env), [11]);
  clickRow(env, 13, { metaKey: true });
  assert.deepEqual(selectedIds(env), [11, 13]);
  clickRow(env, 10);
  assert.deepEqual(selectedIds(env), [10]);
  clickRow(env, 10);
  assert.deepEqual(selectedIds(env), [], "un clic simple sur la seule ligne sélectionnée la désélectionne");
});

test("choisir dans une ligne hors de la sélection ne change qu'elle ; cliquer dans une liste ne sélectionne rien", async () => {
  const env = setup();
  await env.controller.open();
  clickRow(env, 11);
  clickRow(env, 12, { ctrlKey: true });
  dispatch(selectOf(env, 13), "click", { ctrlKey: true });
  assert.deepEqual(selectedIds(env), [11, 12]);
  choose(env, 13, 1);
  assert.equal(selectOf(env, 13).value, "1");
  assert.equal(selectOf(env, 11).value, "");
  assert.deepEqual(selectedIds(env), [11, 12]);
});

// CTRL + clic gauche enfoncé, puis la souris glisse sur d'autres lignes. Dans le navigateur, le
// relâchement est suivi d'un clic (sur la ligne de départ ou un parent commun) : il ne doit pas
// changer la sélection une seconde fois.
function ctrlDrag(env, ids, { release = true } = {}) {
  const cell = (id) => first(rowOf(env, id), "armature-link-name");
  dispatch(cell(ids[0]), "mousedown", { button: 0, ctrlKey: true });
  ids.slice(1).forEach((id) => dispatch(cell(id), "mouseover", { button: 0, ctrlKey: true }));
  if (release) {
    dispatch(env.doc, "mouseup", { button: 0 });
    dispatch(cell(ids[ids.length - 1]), "click", { ctrlKey: true });
  }
}
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 5));

test("CTRL + glisser la souris, clic gauche enfoncé, sélectionne toutes les lignes survolées", async () => {
  const env = setup();
  await env.controller.open();
  ctrlDrag(env, [11, 12, 13]);
  assert.deepEqual(selectedIds(env), [11, 12, 13]);
  assert.equal(env.summary.textContent, "Aucun changement · 3 armatures sélectionnées : choisissez le coffrage dans la liste de l'une d'elles.");
  choose(env, 13, 1);
  assert.deepEqual([11, 12, 13].map((id) => selectOf(env, id).value), ["1", "1", "1"]);
});

test("CTRL + glisser s'ajoute à la sélection ; parti d'une ligne sélectionnée, il retire les lignes survolées", async () => {
  const env = setup();
  await env.controller.open();
  clickRow(env, 10);
  ctrlDrag(env, [12, 13]);
  assert.deepEqual(selectedIds(env), [10, 12, 13]);
  await nextTask();
  ctrlDrag(env, [12, 13]);
  assert.deepEqual(selectedIds(env), [10]);
});

test("pendant le glisser, survoler la liste de coffrages d'une ligne la sélectionne aussi", async () => {
  const env = setup();
  await env.controller.open();
  dispatch(first(rowOf(env, 11), "armature-link-name"), "mousedown", { button: 0, ctrlKey: true });
  dispatch(selectOf(env, 12), "mouseover", { button: 0, ctrlKey: true });
  dispatch(env.doc, "mouseup", { button: 0 });
  assert.deepEqual(selectedIds(env), [11, 12]);
});

test("CTRL + clic sans bouger : la ligne bascule une seule fois ; un clic suivant agit normalement", async () => {
  const env = setup();
  await env.controller.open();
  ctrlDrag(env, [11]);
  assert.deepEqual(selectedIds(env), [11]);
  await nextTask();
  clickRow(env, 12, { ctrlKey: true });
  assert.deepEqual(selectedIds(env), [11, 12]);
});

test("glisser sans CTRL, ou depuis une liste, ou en lecture seule : rien n'est sélectionné", async () => {
  const env = setup();
  await env.controller.open();
  dispatch(first(rowOf(env, 11), "armature-link-name"), "mousedown", { button: 0 });
  dispatch(first(rowOf(env, 12), "armature-link-name"), "mouseover", { button: 0 });
  dispatch(env.doc, "mouseup", { button: 0 });
  assert.deepEqual(selectedIds(env), []);

  dispatch(selectOf(env, 11), "mousedown", { button: 0, ctrlKey: true });
  dispatch(first(rowOf(env, 12), "armature-link-name"), "mouseover", { button: 0, ctrlKey: true });
  dispatch(env.doc, "mouseup", { button: 0 });
  assert.deepEqual(selectedIds(env), []);

  const locked = setup({ editState: { editable: false, message: "Verrouillé." } });
  await locked.controller.open();
  ctrlDrag(locked, [11, 12]);
  assert.deepEqual(selectedIds(locked), []);
});

test("changer de zone vide la sélection ; en lecture seule, rien ne se sélectionne", async () => {
  const env = setup({ rows: ROWS_TWO_ZONES });
  await env.controller.open();
  clickRow(env, 11);
  clickRow(env, 12, { ctrlKey: true });
  chooseZone(env, "zone:zone 01");
  assert.deepEqual(selectedIds(env), []);

  const locked = setup({ editState: { editable: false, message: "Verrouillé." } });
  await locked.controller.open();
  clickRow(locked, 11);
  assert.deepEqual(selectedIds(locked), []);
});

test("sans projet, ou lecture impossible : un message, rien d'autre", async () => {
  const none = setup({ projectName: "" });
  await none.controller.open();
  assert.equal(none.status.textContent, "Choisissez d'abord un projet.");
  assert.equal(none.autoButton.disabled, true);

  const failing = setup({ loadRows: async () => { throw new Error("réseau"); } });
  const original = console.error;
  console.error = () => {};
  try {
    await failing.controller.open();
  } finally {
    console.error = original;
  }
  assert.equal(failing.status.textContent, "Les armatures et les coffrages n'ont pas pu être lus. Fermez la fenêtre puis rouvrez-la.");
});
