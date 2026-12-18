import test from "node:test";
import assert from "node:assert/strict";

import {
  DAY_MS,
  DIFFUSION_DOT_RADIUS_PX,
  LABEL_GAP_PX,
  MILESTONE_HALF_PX,
  buildGanttLinks,
  buildGanttShapes,
  buildNonWorkingBands,
  createTimeScale,
  diffusionTitle,
  dayCenter,
  dayEnd,
  dayStart,
  todayX,
} from "../assets/js/services/syntheseGanttGeometry.js";

const day = (year, month, date) => new Date(year, month - 1, date);
// Semaine du lun 14/09/2026 au lun 21/09/2026 sur 700 px : 100 px par jour.
const WEEK = createTimeScale({ start: day(2026, 9, 14), end: day(2026, 9, 21), width: 700 });

function line(fields = {}) {
  return {
    key: "task:0",
    kind: "task",
    name: "T",
    start: null,
    end: null,
    durationDays: null,
    isMilestone: false,
    startsWithMilestone: false,
    endsWithMilestone: false,
    collapsed: false,
    childCount: 0,
    ...fields,
  };
}

test("échelle linéaire date ↔ pixel", () => {
  assert.equal(WEEK.pxPerDay, 100);
  assert.equal(WEEK.dateToX(day(2026, 9, 14)), 0);
  assert.equal(WEEK.dateToX(day(2026, 9, 16)), 200);
  assert.equal(WEEK.xToDate(350).getTime(), day(2026, 9, 17).getTime() + DAY_MS / 2);
});

test("bornes d'une journée", () => {
  assert.equal(dayStart(new Date(2026, 8, 15, 14, 30)), day(2026, 9, 15).getTime());
  assert.equal(dayEnd(day(2026, 9, 15)), day(2026, 9, 16).getTime());
  assert.equal(dayCenter(day(2026, 9, 15)), day(2026, 9, 15).getTime() + DAY_MS / 2);
});

test("segment d'un jour = une journée, segment de plusieurs jours, largeur minimale", () => {
  const [one, three] = buildGanttShapes([
    line({ key: "task:1", name: "Un jour", start: day(2026, 9, 15), end: day(2026, 9, 15), durationDays: 1 }),
    line({ key: "task:2", name: "Trois jours", start: day(2026, 9, 15), end: day(2026, 9, 17), durationDays: 3 }),
  ], WEEK, { rowHeight: 26 });
  assert.deepEqual([one.type, one.x1, one.x2, one.y, one.row, one.label], ["taskBar", 100, 200, 0, 0, "Un jour"]);
  assert.deepEqual([three.x1, three.x2, three.y, three.row], [100, 400, 26, 1]);
  const decade = createTimeScale({ start: day(2026, 1, 1), end: day(2036, 1, 1), width: 700 });
  const [bar] = buildGanttShapes([line({ start: day(2026, 9, 15), end: day(2026, 9, 15), durationDays: 1 })], decade);
  assert.ok(bar.x2 - bar.x1 >= 2);
});

test("jalon au centre du jour avec nom et date jj/mm", () => {
  const [shape] = buildGanttShapes([
    line({ key: "task:3", name: "Réunion", start: day(2026, 9, 16), end: day(2026, 9, 16), durationDays: 0, isMilestone: true }),
  ], WEEK);
  assert.deepEqual([shape.type, shape.x, shape.label, shape.dateLabel], ["milestone", 250, "Réunion", "16/09"]);
});

test("barre de zone : bornes normales, ou centre du jalon au début et à la fin", () => {
  const zone = (fields) => line({
    kind: "zone",
    key: "zone:z",
    name: "Zone Z3A",
    start: day(2026, 9, 14),
    end: day(2026, 9, 18),
    durationDays: 5,
    ...fields,
  });
  const [plain] = buildGanttShapes([zone({})], WEEK);
  assert.deepEqual([plain.type, plain.x1, plain.x2, plain.label], ["zoneBar", 0, 500, "Zone Z3A"]);
  const [anchored] = buildGanttShapes([zone({ startsWithMilestone: true, endsWithMilestone: true })], WEEK);
  assert.deepEqual([anchored.x1, anchored.x2], [50, 450]);
});

// Review Focus 5.
test("zone repliée : sa barre reste sur sa ligne", () => {
  const shapes = buildGanttShapes([
    line({ kind: "zone", key: "zone:a", name: "Zone A", start: day(2026, 9, 14), end: day(2026, 9, 15), durationDays: 2, collapsed: true, childCount: 3 }),
    line({ kind: "zone", key: "zone:b", name: "Zone B", start: day(2026, 9, 16), end: day(2026, 9, 16), durationDays: 1 }),
  ], WEEK);
  assert.deepEqual(shapes.map((shape) => [shape.type, shape.row, shape.x1, shape.x2]), [
    ["zoneBar", 0, 0, 200],
    ["zoneBar", 1, 200, 300],
  ]);
});

test("lignes sans dates ignorées, rang conservé", () => {
  const shapes = buildGanttShapes([
    line({ key: "zone:vide", kind: "zone", name: "Vide" }),
    line({ key: "task:9", name: "Daté", start: day(2026, 9, 15), end: day(2026, 9, 15), durationDays: 1 }),
  ], WEEK);
  assert.equal(shapes.length, 1);
  assert.equal(shapes[0].row, 1);
  assert.equal(shapes[0].y, 26);
});

test("jours non travaillés : week-end et férié, rien sous 6 px par jour", () => {
  assert.deepEqual(buildNonWorkingBands(WEEK).map((band) => [band.x1, band.x2, band.holiday]), [
    [500, 600, false],
    [600, 700, false],
  ]);
  const armistice = createTimeScale({ start: day(2026, 11, 9), end: day(2026, 11, 16), width: 700 });
  assert.deepEqual(buildNonWorkingBands(armistice).map((band) => [band.x1, band.holiday]), [
    [200, true],
    [500, false],
    [600, false],
  ]);
  const year = createTimeScale({ start: day(2026, 1, 1), end: day(2027, 1, 1), width: 700 });
  assert.deepEqual(buildNonWorkingBands(year), []);
});

// Review Focus 1 : les bandes suivent les minuits locaux, même un jour de 25 h.
test("changement d'heure : chaque journée va d'un minuit local au suivant", () => {
  const scale = createTimeScale({ start: day(2026, 10, 19), end: day(2026, 10, 26), width: 700 });
  const sunday = buildNonWorkingBands(scale).at(-1);
  assert.equal(sunday.x1, scale.dateToX(day(2026, 10, 25)));
  assert.equal(sunday.x2, scale.dateToX(day(2026, 10, 26)));
  const [bar] = buildGanttShapes([line({ start: day(2026, 10, 23), end: day(2026, 10, 23), durationDays: 1 })], scale);
  assert.equal(bar.x1, scale.dateToX(day(2026, 10, 23)));
  assert.equal(bar.x2, scale.dateToX(day(2026, 10, 24)));
});

// Review Focus 2.
test("panneau de largeur nulle : aucune coordonnée invalide", () => {
  const empty = createTimeScale({ start: day(2026, 9, 14), end: day(2026, 9, 21), width: 0 });
  assert.equal(empty.pxPerDay, 0);
  const shapes = buildGanttShapes([line({ start: day(2026, 9, 15), end: day(2026, 9, 16), durationDays: 2 })], empty);
  assert.ok(shapes.every((shape) => [shape.x1, shape.x2].every(Number.isFinite)));
  assert.ok(Number.isFinite(empty.xToDate(10).getTime()));
  assert.deepEqual(buildNonWorkingBands(empty), []);
});

test("aujourd'hui dans ou hors période", () => {
  assert.equal(todayX(WEEK, new Date(2026, 8, 16, 12)), 250);
  assert.equal(todayX(WEEK, new Date(2026, 8, 30)), null);
});

test("étage : crochet du Début à la Fin, mêmes règles de jalon que la zone", () => {
  const shapes = buildGanttShapes([
    line({ kind: "floor", key: "floor:z/f", name: "PH RDB", start: day(2026, 9, 14), end: day(2026, 9, 16), durationDays: 3 }),
    line({
      kind: "floor",
      key: "floor:z/g",
      name: "PH RDH",
      start: day(2026, 9, 15),
      end: day(2026, 9, 17),
      startsWithMilestone: true,
      endsWithMilestone: true,
    }),
    line({ kind: "floor", key: "floor:z/h", name: "Vide" }),
  ], WEEK);
  assert.deepEqual(shapes.map((shape) => [shape.type, shape.row, shape.x1, shape.x2, shape.label]), [
    ["floorBracket", 0, 0, 300, "PH RDB"],
    ["floorBracket", 1, 150, 350, "PH RDH"],
  ]);
});

const groupTask = (id, start, end, fields = {}) => line({
  key: `task:${id}`,
  taskId: id,
  zoneKey: "z",
  floorKey: "f",
  start,
  end,
  durationDays: 1,
  ...fields,
});

test("flèches : vers la tâche datée juste en dessous, du même groupe seulement", () => {
  const links = buildGanttLinks([
    line({ kind: "floor", key: "floor:z/f", zoneKey: "z", floorKey: "f", start: day(2026, 9, 14), end: day(2026, 9, 18) }),
    groupTask(1, day(2026, 9, 14), day(2026, 9, 15)),
    groupTask(2, day(2026, 9, 16), day(2026, 9, 16)),
    groupTask(3, null, null),
    groupTask(4, day(2026, 9, 17), day(2026, 9, 17)),
    groupTask(5, day(2026, 9, 18), day(2026, 9, 18), { floorKey: "g" }),
    groupTask(6, day(2026, 9, 18), day(2026, 9, 18), { floorKey: "" }),
    line({ kind: "floor", key: "floor:z/g", zoneKey: "z", floorKey: "g", start: day(2026, 9, 18), end: day(2026, 9, 18) }),
    groupTask(7, day(2026, 9, 18), day(2026, 9, 18), { floorKey: "" }),
  ], WEEK);
  assert.deepEqual(links.map((link) => [link.fromRow, link.toRow]), [[1, 2]]);
});

// Convention MS Project : la flèche part du bout de la barre à mi-hauteur, va à droite jusqu'au
// début de la suivante et descend dans son coin haut gauche. Barres jointives : elle entre 5 px
// dans la suivante, pour ne pas longer les bords.
test("barres jointives : la flèche entre 5 px dans le haut de la suivante", () => {
  const [link] = buildGanttLinks([
    groupTask(1, day(2026, 9, 14), day(2026, 9, 15)),
    groupTask(2, day(2026, 9, 16), day(2026, 9, 16)),
  ], WEEK);
  assert.deepEqual(link.points, [[200, 13], [205, 13], [205, 32]]);
  assert.deepEqual(link.head, { x: 205, y: 32, direction: "down" });
});

test("détour en S quand la suivante commence avant la fin de la précédente : par l'interligne", () => {
  const [link] = buildGanttLinks([
    groupTask(1, day(2026, 9, 14), day(2026, 9, 16)),
    groupTask(2, day(2026, 9, 15), day(2026, 9, 17)),
  ], WEEK);
  assert.deepEqual(link.points, [[300, 13], [305, 13], [305, 26], [95, 26], [95, 39], [100, 39]]);
  assert.deepEqual(link.head, { x: 100, y: 39, direction: "right" });
});

test("jalons : de la pointe droite du losange à droite puis vers le bas ; arrivée sur son sommet", () => {
  const [fromMilestone] = buildGanttLinks([
    groupTask(1, day(2026, 9, 15), day(2026, 9, 15), { isMilestone: true, durationDays: 0 }),
    groupTask(2, day(2026, 9, 16), day(2026, 9, 16)),
  ], WEEK);
  assert.deepEqual(fromMilestone.points, [[156, 13], [200, 13], [200, 32]]);
  assert.deepEqual(fromMilestone.head, { x: 200, y: 32, direction: "down" });
  const [toMilestone] = buildGanttLinks([
    groupTask(1, day(2026, 9, 14), day(2026, 9, 14)),
    groupTask(2, day(2026, 9, 16), day(2026, 9, 16), { isMilestone: true, durationDays: 0 }),
  ], WEEK);
  assert.deepEqual(toMilestone.points, [[100, 13], [250, 13], [250, 33]]);
  assert.deepEqual(toMilestone.head, { x: 250, y: 33, direction: "down" });
});

// Plan de réservations du cycle 3 : sa Fin ne doit pas dépasser le jour limite (début du plan
// de coffrage de son étage).
test("limite de fin : repère à la fin du jour limite, forme signalée quand la Fin le dépasse", () => {
  const shapes = buildGanttShapes([
    line({ key: "task:1", start: day(2026, 9, 15), end: day(2026, 9, 16), durationDays: 2, endLimit: day(2026, 9, 16), isOverEndLimit: false }),
    line({ key: "task:2", start: day(2026, 9, 15), end: day(2026, 9, 17), durationDays: 3, endLimit: day(2026, 9, 16), isOverEndLimit: true }),
    line({ key: "task:3", endLimit: day(2026, 9, 17), isOverEndLimit: false }), // pas encore datée
    line({ key: "task:4", start: day(2026, 9, 15), end: day(2026, 9, 15), durationDays: 1 }), // sans limite
    line({ key: "task:5", start: day(2026, 9, 18), end: day(2026, 9, 18), durationDays: 0, isMilestone: true, endLimit: day(2026, 9, 16), isOverEndLimit: true }),
  ], WEEK, { rowHeight: 26 });
  assert.deepEqual(shapes.map((shape) => [shape.type, shape.row, shape.x ?? shape.x2, Boolean(shape.overLimit)]), [
    ["taskBar", 0, 300, false], // la barre finit le jour limite, au ras du repère : tenu
    ["taskBar", 1, 400, true],
    ["taskBar", 3, 200, false],
    ["milestone", 4, 450, true],
    ["endLimit", 0, 300, false],
    ["endLimit", 1, 300, true],
    ["endLimit", 2, 400, false],
    ["endLimit", 4, 300, true],
  ]);
  assert.deepEqual([shapes[4].key, shapes[4].y, shapes[6].y], ["task:1", 0, 52]);
});

// Trait de diffusion : le jour où l'indice du document lié a été diffusé (Date_Realise), comparé
// à la fin prévue (au début pour un jalon), au jour calendaire local.
test("diffusion : trait au centre du jour diffusé, vert à l'heure, rouge en retard, titre jj/mm/aaaa", () => {
  const task = (doneDate, fields = {}) => line({ key: "task:1", start: day(2026, 12, 1), end: day(2026, 12, 10), doneDate, ...fields });
  const diffusionOf = (l) => buildGanttShapes([l], createTimeScale({ start: day(2026, 11, 20), end: day(2026, 12, 20), width: 3000 }))
    .filter((shape) => shape.type === "diffusion");
  const scale = createTimeScale({ start: day(2026, 11, 20), end: day(2026, 12, 20), width: 3000 });
  const [onTime] = diffusionOf(task(day(2026, 12, 10)));
  assert.equal(onTime.tone, "on-time");
  assert.equal(onTime.x, scale.dateToX(dayCenter(day(2026, 12, 10))));
  assert.equal(onTime.title, "Diffusé le 10/12/2026 · à l'heure");
  assert.deepEqual([onTime.row, onTime.key, onTime.y], [0, "task:1", 0]);
  const [early] = diffusionOf(task(day(2026, 12, 8)));
  assert.deepEqual([early.tone, early.title], ["on-time", "Diffusé le 08/12/2026 · 2 j d'avance"]);
  const [late] = diffusionOf(task(new Date(2026, 11, 11, 15)));
  assert.deepEqual([late.tone, late.title], ["late", "Diffusé le 11/12/2026 · 1 j de retard"]);
  const [before] = diffusionOf(task(day(2026, 11, 25)));
  assert.equal(before.tone, "on-time");
  assert.ok(before.x < scale.dateToX(dayStart(day(2026, 12, 1))));
  const [milestone] = diffusionOf(line({ key: "task:2", start: day(2026, 12, 10), end: day(2026, 12, 10), isMilestone: true, doneDate: day(2026, 12, 12) }));
  assert.deepEqual([milestone.tone, milestone.title], ["late", "Diffusé le 12/12/2026 · 2 j de retard"]);
  const [undated] = diffusionOf(line({ key: "task:3", doneDate: day(2026, 12, 10) }));
  assert.deepEqual([undated.tone, undated.title], ["neutral", "Diffusé le 10/12/2026"]);
  assert.equal(diffusionTitle(day(2026, 12, 10), null), "Diffusé le 10/12/2026");
});

test("diffusion : seulement les tâches diffusées, dans la bande de lignes, par-dessus les barres", () => {
  const scale = createTimeScale({ start: day(2026, 11, 20), end: day(2026, 12, 20), width: 3000 });
  const lines = [
    line({ key: "task:1", start: day(2026, 12, 1), end: day(2026, 12, 10), doneDate: day(2026, 12, 9) }),
    line({ key: "task:2", start: day(2026, 12, 1), end: day(2026, 12, 10) }),
    { key: "floor:a", kind: "floor", name: "RDC", start: day(2026, 12, 1), end: day(2026, 12, 10), doneDate: day(2026, 12, 9) },
    { key: "zone:a", kind: "zone", name: "Z", start: day(2026, 12, 1), end: day(2026, 12, 10), doneDate: day(2026, 12, 9) },
    { key: "group:a", kind: "group", name: "G", start: day(2026, 12, 1), end: day(2026, 12, 10), doneDate: day(2026, 12, 9) },
    line({ key: "task:6", start: day(2026, 12, 1), end: day(2026, 12, 10), doneDate: day(2026, 12, 9) }),
  ];
  const shapes = buildGanttShapes(lines, scale);
  assert.deepEqual(shapes.filter((shape) => shape.type === "diffusion").map((shape) => shape.key), ["task:1", "task:6"]);
  const lastBar = Math.max(...shapes.map((shape, index) => (shape.type === "diffusion" ? -1 : index)));
  assert.ok(shapes.findIndex((shape) => shape.type === "diffusion") > lastBar);
  const banded = buildGanttShapes(lines, scale, { rows: { first: 1, last: 4 } });
  assert.equal(banded.some((shape) => shape.type === "diffusion"), false);
});

// Diffusion en retard : le trait tombe après la barre, là où commence son nom (ou la date d'un
// jalon). Le texte commence alors après le trait et son rond ; sinon rien ne bouge.
test("diffusion en retard : le nom de la barre et la date du jalon commencent après le trait", () => {
  const shapesOf = (fields) => buildGanttShapes([line({ key: "task:1", name: "Plans", ...fields })], WEEK);
  const of = (shapes, type) => shapes.find((shape) => shape.type === type);
  const barOf = (doneDate) => shapesOf({ start: day(2026, 9, 15), end: day(2026, 9, 16), doneDate });

  // Un jour de retard : trait au centre du 17/09 (x = 350), juste après la fin de la barre (x2 = 300).
  const late = barOf(day(2026, 9, 17));
  const tick = of(late, "diffusion");
  const bar = of(late, "taskBar");
  assert.deepEqual([tick.tone, tick.x, bar.x2], ["late", 350, 300]);
  assert.equal(bar.labelX, 350 + DIFFUSION_DOT_RADIUS_PX + LABEL_GAP_PX);
  assert.ok(bar.labelX > tick.x, "le nom commence après le trait");

  // À l'heure, en avance ou sans diffusion : pas de labelX, la barre est celle d'avant.
  [day(2026, 9, 16), day(2026, 9, 15), undefined].forEach((doneDate) => {
    const unchanged = of(barOf(doneDate), "taskBar");
    assert.equal("labelX" in unchanged, false, `diffusion ${doneDate}`);
    assert.deepEqual([unchanged.x1, unchanged.x2], [100, 300]);
  });

  // Jalon du 16/09 (x = 250) diffusé le 18/09 : la date commence après le trait (x = 450).
  const milestoneOf = (doneDate) => shapesOf({ key: "task:2", start: day(2026, 9, 16), end: day(2026, 9, 16), isMilestone: true, doneDate });
  const lateMilestone = milestoneOf(day(2026, 9, 18));
  const milestone = of(lateMilestone, "milestone");
  assert.deepEqual([milestone.x, of(lateMilestone, "diffusion").x], [250, 450]);
  assert.equal(milestone.dateLabelX, 450 + DIFFUSION_DOT_RADIUS_PX + LABEL_GAP_PX);
  assert.ok(milestone.dateLabelX > milestone.x + MILESTONE_HALF_PX + LABEL_GAP_PX, "date décalée");
  [day(2026, 9, 16), day(2026, 9, 14), undefined].forEach((doneDate) => {
    assert.equal("dateLabelX" in of(milestoneOf(doneDate), "milestone"), false, `jalon, diffusion ${doneDate}`);
  });
});
