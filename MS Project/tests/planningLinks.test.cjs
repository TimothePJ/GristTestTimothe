// Colonne « Planning » : à quels éléments de Planning Projet chaque tâche MS Project est reliée.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "assets", "js", "services", "planningLinks.js")
).href;

const load = () => import(moduleUrl);

// Un élément de Planning Projet relié, tel que le service le rend.
function link(overrides = {}) {
  return {
    uniqueNumber: "42",
    rowId: 1,
    number: "001",
    name: "RDC",
    zone: "Zone A",
    typeDoc: "COFFRAGE",
    service: "Structure",
    ...overrides,
  };
}

test("un numéro unique écrit en texte ou en nombre désigne la même tâche", async () => {
  const { planningLinkKey } = await load();

  assert.equal(planningLinkKey("42"), planningLinkKey(42));
  assert.equal(planningLinkKey(" 42 "), planningLinkKey(42));
  assert.equal(planningLinkKey("42.0"), planningLinkKey(42));
  assert.notEqual(planningLinkKey("42"), planningLinkKey("420"));
  assert.equal(planningLinkKey(""), "");
  assert.equal(planningLinkKey(null), "");
});

test("les éléments sont regroupés par tâche MS Project", async () => {
  const { indexPlanningLinks, planningLinkKey } = await load();

  const index = indexPlanningLinks([
    link({ rowId: 1, uniqueNumber: "42" }),
    link({ rowId: 2, uniqueNumber: 7 }),
    link({ rowId: 3, uniqueNumber: "42", number: "002" }),
  ]);

  assert.deepEqual(index.get(planningLinkKey(42)).map((item) => item.rowId), [1, 3]);
  assert.deepEqual(index.get(planningLinkKey("7")).map((item) => item.rowId), [2]);
  assert.equal(index.get(planningLinkKey("8")), undefined);
});

test("un élément sans numéro unique n'est relié à aucune tâche", async () => {
  const { indexPlanningLinks } = await load();

  const index = indexPlanningLinks([link({ uniqueNumber: "" }), link({ uniqueNumber: null })]);

  assert.equal(index.size, 0);
});

test("les éléments d'une même tâche sont rangés par zone, puis par N°", async () => {
  const { indexPlanningLinks, planningLinkKey } = await load();

  const index = indexPlanningLinks([
    link({ rowId: 1, zone: "Zone B", number: "001" }),
    link({ rowId: 2, zone: "Zone A", number: "10" }),
    link({ rowId: 3, zone: "Zone A", number: "9" }),
  ]);

  assert.deepEqual(index.get(planningLinkKey("42")).map((item) => item.rowId), [3, 2, 1]);
});

test("libellé d'un élément : « N° — nom », comme dans Planning Projet", async () => {
  const { planningLinkLabel } = await load();

  assert.equal(planningLinkLabel(link()), "001 — RDC");
  assert.equal(planningLinkLabel(link({ number: "" })), "RDC");
  assert.equal(planningLinkLabel(link({ name: "" })), "001");
  assert.equal(planningLinkLabel(link({ number: 12, name: "Voile" })), "12 — Voile");
  assert.equal(planningLinkLabel(link({ number: "", name: "", rowId: 7 })), "Ligne 7");
});

test("tâche reliée à rien : cellule vide", async () => {
  const { describePlanningLinks } = await load();

  assert.deepEqual(describePlanningLinks([]), { text: "", count: 0, entries: [] });
  assert.deepEqual(describePlanningLinks(undefined), { text: "", count: 0, entries: [] });
});

test("tâche reliée à un seul élément : la cellule le nomme", async () => {
  const { describePlanningLinks } = await load();

  assert.deepEqual(describePlanningLinks([link()]), {
    text: "001 — RDC",
    count: 1,
    entries: [{ label: "001 — RDC", meta: "Zone A · COFFRAGE · Structure" }],
  });
});

test("tâche reliée à plusieurs éléments : trois points de suspension, la liste au survol", async () => {
  const { describePlanningLinks } = await load();

  const description = describePlanningLinks([
    link(),
    link({ rowId: 2, number: "002", name: "R+1", typeDoc: "ARMATURES", service: "" }),
  ]);

  assert.equal(description.text, "…");
  assert.equal(description.count, 2);
  assert.deepEqual(description.entries, [
    { label: "001 — RDC", meta: "Zone A · COFFRAGE · Structure" },
    { label: "002 — R+1", meta: "Zone A · ARMATURES" },
  ]);
});

test("infobulle : un titre qui compte les éléments, puis une ligne par élément", async () => {
  const { buildPlanningLinkTooltipHtml, describePlanningLinks } = await load();

  const one = buildPlanningLinkTooltipHtml(describePlanningLinks([link()]));
  assert.match(one, /Relié à 1 élément de Planning Projet/);
  assert.match(one, /001 — RDC/);
  assert.match(one, /Zone A · COFFRAGE · Structure/);

  const two = buildPlanningLinkTooltipHtml(
    describePlanningLinks([link(), link({ rowId: 2, number: "002", name: "R+1" })])
  );
  assert.match(two, /Relié à 2 éléments de Planning Projet/);
  assert.equal((two.match(/class="tooltip-meta-row"/g) || []).length, 2);
});

test("infobulle : le texte venu de Grist est échappé", async () => {
  const { buildPlanningLinkTooltipHtml, describePlanningLinks } = await load();

  const html = buildPlanningLinkTooltipHtml(
    describePlanningLinks([link({ name: "<b>Voile</b>", zone: "A & B" })])
  );

  assert.doesNotMatch(html, /<b>Voile<\/b>/);
  assert.match(html, /&lt;b&gt;Voile&lt;\/b&gt;/);
  assert.match(html, /A &amp; B/);
});

test("infobulle : rien à montrer pour une tâche reliée à rien", async () => {
  const { buildPlanningLinkTooltipHtml, describePlanningLinks } = await load();

  assert.equal(buildPlanningLinkTooltipHtml(describePlanningLinks([])), "");
});

/* ---------- Signal de Planning Projet : des liens viennent de changer ---------- */

function storageEvent(key, payload) {
  return { key, newValue: payload === undefined ? null : JSON.stringify(payload) };
}

test("le signal de Planning Projet porte la clé partagée par les deux widgets", async () => {
  const { PLANNING_LINKS_CHANGE_STORAGE_KEY } = await load();

  assert.equal(PLANNING_LINKS_CHANGE_STORAGE_KEY, "grist.planning-links-change");
});

test("signal pour le planning affiché : ses liens sont relus", async () => {
  const { PLANNING_LINKS_CHANGE_STORAGE_KEY: key, isPlanningLinksSignalFor } = await load();

  assert.equal(isPlanningLinksSignalFor(storageEvent(key, { xmlName: "Planning A" }), "Planning A"), true);
});

test("signal pour un autre planning : rien n'est relu", async () => {
  const { PLANNING_LINKS_CHANGE_STORAGE_KEY: key, isPlanningLinksSignalFor } = await load();

  assert.equal(isPlanningLinksSignalFor(storageEvent(key, { xmlName: "Planning B" }), "Planning A"), false);
});

test("signal sans nom de planning lisible : les liens sont relus par prudence", async () => {
  const { PLANNING_LINKS_CHANGE_STORAGE_KEY: key, isPlanningLinksSignalFor } = await load();

  assert.equal(isPlanningLinksSignalFor(storageEvent(key, { at: 1 }), "Planning A"), true);
  assert.equal(isPlanningLinksSignalFor({ key, newValue: "pas du JSON" }, "Planning A"), true);
});

test("autre clé, signal effacé ou aucun planning affiché : rien n'est relu", async () => {
  const { PLANNING_LINKS_CHANGE_STORAGE_KEY: key, isPlanningLinksSignalFor } = await load();

  assert.equal(isPlanningLinksSignalFor(storageEvent("grist.references-data-change", {}), "Planning A"), false);
  assert.equal(isPlanningLinksSignalFor(storageEvent(key), "Planning A"), false);
  assert.equal(isPlanningLinksSignalFor(storageEvent(key, { xmlName: "Planning A" }), ""), false);
  assert.equal(isPlanningLinksSignalFor(null, "Planning A"), false);
});
