import test from "node:test";
import assert from "node:assert/strict";

// gristService lit `window.grist` au moment de l'appel seulement, mais son import
// exige que `window` existe.
globalThis.window = globalThis.window || { location: { search: "" } };

const {
  DURATION_DEFAULT_MODES,
  DURATION_SLOTS,
  DURATION_ZONE_ALL,
  buildDurationDefaultPlan,
  buildRawPlanningRowsById,
  countDurationDefaultUpdatesByType,
  filterDurationDefaultGroupsByZone,
  listDurationDefaultZones,
} = await import("../assets/js/services/durationDefaults.js");
const { buildTimelineDataFromPlanningRows } = await import("../assets/js/services/planningService.js");
const { APP_CONFIG } = await import("../assets/js/config.js");
const COLUMNS = APP_CONFIG.grist.planningTable.columns;
const PROJECT = "PROJET TEST";

function rawRow({ id, typeDoc = "COFFRAGE", zone = "Zone A", duree1 = null, diffCoffrage = "2026-07-15" }) {
  return {
    id,
    NomProjet: PROJECT,
    Service: "Structure",
    ID2: String(id).padStart(3, "0"),
    Taches: `Tâche ${id}`,
    Type_doc: typeDoc,
    Zone: zone,
    Groupe: "",
    Ligne_planning: "",
    Indice: "",
    Duree_1: duree1,
    Duree_2: null,
    Duree_3: null,
    Date_limite: null,
    Diff_coffrage: diffCoffrage,
    Diff_armature: null,
    Demarrages_travaux: null,
    Retards: 0,
    Realise: 0,
    Date_Realise: null,
    Date_Cloture: null,
    Remarque: "",
  };
}

// Le chemin réel du widget : lignes brutes → lignes de la frise, toutes zones.
function groupsFor(rows) {
  const timelineData = buildTimelineDataFromPlanningRows(rows, PROJECT, "", null, null);
  return (timelineData.groups || []).filter((group) => group && !group.isZoneHeader);
}

const ROWS = [
  rawRow({ id: 1, zone: "Zone B" }),
  rawRow({ id: 2, zone: "Zone A" }),
  rawRow({ id: 3, zone: "zone a", typeDoc: "COUPES" }),
  rawRow({ id: 4, zone: "" }),
];

test("listDurationDefaultZones : une entrée par zone, dans l'ordre de la frise, « Sans zone » pour les lignes sans zone", () => {
  const zones = listDurationDefaultZones(groupsFor(ROWS));
  assert.deepEqual(zones, [
    { value: "zone:zone a", label: "Zone A" },
    { value: "zone:zone b", label: "Zone B" },
    { value: "zone:", label: "Sans zone" },
  ]);
});

test("filterDurationDefaultGroupsByZone : toutes les zones, une zone (sans la casse), ou les lignes sans zone", () => {
  const groups = groupsFor(ROWS);
  const ids = (list) => list.map((group) => group.rowId).sort();
  assert.deepEqual(ids(filterDurationDefaultGroupsByZone(groups, DURATION_ZONE_ALL)), [1, 2, 3, 4]);
  assert.deepEqual(ids(filterDurationDefaultGroupsByZone(groups, "zone:zone a")), [2, 3]);
  assert.deepEqual(ids(filterDurationDefaultGroupsByZone(groups, "zone:zone b")), [1]);
  assert.deepEqual(ids(filterDurationDefaultGroupsByZone(groups, "zone:")), [4]);
  assert.deepEqual(ids(filterDurationDefaultGroupsByZone(groups, "zone:inconnue")), []);
});

test("un plan limité à une zone ne touche que ses lignes", () => {
  const groups = filterDurationDefaultGroupsByZone(groupsFor(ROWS), "zone:zone b");
  const plan = buildDurationDefaultPlan({
    groups,
    rawRowsById: buildRawPlanningRowsById(ROWS, COLUMNS),
    columns: COLUMNS,
    settingsByTypeKey: {
      COFFRAGE: {
        [DURATION_SLOTS.DEBUT_FIN]: { weeks: 2, mode: DURATION_DEFAULT_MODES.ALL },
        [DURATION_SLOTS.FIN_DEMARRAGE]: { weeks: null, mode: DURATION_DEFAULT_MODES.ALL },
      },
    },
  });
  assert.deepEqual(plan.updates.map((update) => update.id), [1]);
});

test("countDurationDefaultUpdatesByType : le nombre de lignes modifiées, par type de document", () => {
  const groups = groupsFor(ROWS);
  const counts = countDurationDefaultUpdatesByType([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 99 }], groups);
  assert.equal(counts.get("COFFRAGE"), 2);
  assert.equal(counts.get("COUPES"), 1);
  assert.equal(counts.size, 2);
});
