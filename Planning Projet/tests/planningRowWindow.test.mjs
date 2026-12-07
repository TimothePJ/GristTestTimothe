// Fenêtre de lignes du planning Structure : sur un gros planning, seules les lignes proches de
// l'écran sont données à vis-timeline ; des lignes vides gardent la place des autres. Le temps de
// chaque geste suit alors ce que l'écran montre, plus la taille du planning.
import test from "node:test";
import assert from "node:assert/strict";

import {
  PLANNING_ROW_SPACER_IDS,
  buildRowWindow,
  canWindowRows,
  indexItemsByGroup,
  planRowBand,
  visibleRowRange,
} from "../assets/js/ui/planningRowWindow.js";

// Planning de `count` lignes numérotées 1..count, une barre par ligne (sauf `withoutBar`, et
// deux barres pour `twoBars`).
function planning(count, { withoutBar = [], twoBars = [] } = {}) {
  const groups = [];
  const items = [];
  for (let number = 1; number <= count; number += 1) {
    groups.push({ id: `g-${number}`, sortIndex: number - 1, tachesLabel: `Ligne ${number}` });
    if (withoutBar.includes(number)) continue;
    items.push({ id: `g-${number}-p`, group: `g-${number}` });
    if (twoBars.includes(number)) items.push({ id: `g-${number}-demarrage`, group: `g-${number}` });
  }
  return { groups, items };
}

const SPACERS = new Set(Object.values(PLANNING_ROW_SPACER_IDS));
const numbersOf = (records, key = "id") => records
  .filter((record) => !SPACERS.has(record[key]))
  .map((record) => Number(String(record[key]).split("-")[1]));
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const bySortIndex = (records) => records.slice().sort((a, b) => a.sortIndex - b.sortIndex);

// --- Lignes visibles ---------------------------------------------------------------------

test("en haut du tableau, les lignes visibles sont les premières", () => {
  // Lignes qui commencent 150 px sous le haut de la zone visible, zone de 550 px : 10 lignes.
  const visible = visibleRowRange({ rowsTop: 150, viewportHeight: 550, rowHeight: 40, rowCount: 1000 });

  assert.deepEqual(visible, { first: 0, last: 9 });
});

test("après défilement, les lignes visibles suivent", () => {
  const visible = visibleRowRange({ rowsTop: -4000, viewportHeight: 400, rowHeight: 40, rowCount: 1000 });

  assert.deepEqual(visible, { first: 100, last: 109 });
});

test("une ligne à moitié visible compte", () => {
  const visible = visibleRowRange({ rowsTop: -4020, viewportHeight: 400, rowHeight: 40, rowCount: 1000 });

  assert.deepEqual(visible, { first: 100, last: 110 });
});

test("en bas du tableau, les lignes visibles s'arrêtent à la dernière", () => {
  const visible = visibleRowRange({ rowsTop: -39800, viewportHeight: 600, rowHeight: 40, rowCount: 1000 });

  assert.deepEqual(visible, { first: 995, last: 999 });
});

test("un tableau entièrement sorti de la zone visible garde une ligne de repère", () => {
  const args = { viewportHeight: 600, rowHeight: 40, rowCount: 50 };

  assert.deepEqual(visibleRowRange({ ...args, rowsTop: 900 }), { first: 0, last: 0 });
  assert.deepEqual(visibleRowRange({ ...args, rowsTop: -5000 }), { first: 49, last: 49 });
});

test("une zone sans hauteur (vue Synthèse affichée) donne la ligne du haut", () => {
  const visible = visibleRowRange({ rowsTop: -400, viewportHeight: 0, rowHeight: 40, rowCount: 100 });

  assert.deepEqual(visible, { first: 10, last: 10 });
});

test("sans ligne, il n'y a rien de visible", () => {
  assert.equal(visibleRowRange({ rowsTop: 0, viewportHeight: 600, rowHeight: 40, rowCount: 0 }), null);
  assert.equal(visibleRowRange({ rowsTop: 0, viewportHeight: 600, rowHeight: 0, rowCount: 10 }), null);
});

// --- Bande donnée à vis-timeline -----------------------------------------------------------

test("un petit planning est donné en entier", () => {
  const band = planRowBand({ visible: { first: 0, last: 9 }, rowCount: 150 });

  assert.deepEqual(band, { first: 0, last: 149 });
});

test("un petit planning déjà donné en entier garde sa bande telle quelle", () => {
  const current = { first: 0, last: 119 };
  // Le même objet : c'est à cela que le défilement reconnaît qu'il n'y a rien à refaire.
  const band = planRowBand({ visible: { first: 40, last: 69 }, rowCount: 120, current });

  assert.equal(band, current);
});

test("un gros planning ne donne que les lignes visibles et une marge d'un écran", () => {
  // 30 lignes visibles : 30 de marge de chaque côté.
  const band = planRowBand({ visible: { first: 100, last: 129 }, rowCount: 1000 });

  assert.deepEqual(band, { first: 70, last: 159 });
});

test("la marge ne descend pas sous 20 lignes", () => {
  const band = planRowBand({ visible: { first: 100, last: 104 }, rowCount: 1000 });

  assert.deepEqual(band, { first: 80, last: 124 });
});

test("la bande s'arrête aux bords du planning", () => {
  assert.deepEqual(planRowBand({ visible: { first: 0, last: 29 }, rowCount: 1000 }), { first: 0, last: 59 });
  assert.deepEqual(planRowBand({ visible: { first: 970, last: 999 }, rowCount: 1000 }), { first: 940, last: 999 });
});

test("un petit défilement garde la bande en place", () => {
  const current = { first: 70, last: 159 };
  // 10 lignes défilées : il reste 20 lignes d'avance en bas, la moitié de la marge suffit.
  const band = planRowBand({ visible: { first: 110, last: 139 }, rowCount: 1000, current });

  assert.equal(band, current);
});

test("la bande suit quand les lignes visibles approchent de son bord", () => {
  const current = { first: 70, last: 159 };
  const down = planRowBand({ visible: { first: 120, last: 149 }, rowCount: 1000, current });
  const up = planRowBand({ visible: { first: 80, last: 109 }, rowCount: 1000, current });

  assert.deepEqual(down, { first: 90, last: 179 });
  assert.deepEqual(up, { first: 50, last: 139 });
});

test("au bord du planning, la bande reste en place sans marge à garder", () => {
  const top = { first: 0, last: 59 };
  const bottom = { first: 940, last: 999 };

  assert.equal(planRowBand({ visible: { first: 0, last: 29 }, rowCount: 1000, current: top }), top);
  assert.equal(planRowBand({ visible: { first: 970, last: 999 }, rowCount: 1000, current: bottom }), bottom);
});

test("un saut loin de la bande en donne une nouvelle", () => {
  const current = { first: 70, last: 159 };
  const band = planRowBand({ visible: { first: 600, last: 629 }, rowCount: 1000, current });

  assert.deepEqual(band, { first: 570, last: 659 });
});

test("une bande bien plus longue que nécessaire est resserrée", () => {
  // Planning donné en entier juste avant (ordre des lignes impropre à la fenêtre).
  const current = { first: 0, last: 999 };
  const band = planRowBand({ visible: { first: 100, last: 129 }, rowCount: 1000, current });

  assert.deepEqual(band, { first: 70, last: 159 });
});

test("une bande qui dépasse un planning raccourci est refaite", () => {
  const current = { first: 900, last: 999 };
  const band = planRowBand({ visible: { first: 450, last: 479 }, rowCount: 500, current });

  assert.deepEqual(band, { first: 420, last: 499 });
});

test("windowFrom: Infinity donne le planning entier (ordre des lignes impropre à la fenêtre)", () => {
  const band = planRowBand({ visible: { first: 100, last: 129 }, rowCount: 1000, windowFrom: Infinity });

  assert.deepEqual(band, { first: 0, last: 999 });
});

test("sans ligne ou sans lignes visibles, pas de bande", () => {
  assert.equal(planRowBand({ visible: null, rowCount: 1000 }), null);
  assert.equal(planRowBand({ visible: { first: 0, last: 0 }, rowCount: 0 }), null);
});

// --- Planning qui se prête à la fenêtre ------------------------------------------------------

test("la fenêtre ne s'applique qu'à des lignes rangées par sortIndex, tous différents", () => {
  assert.equal(canWindowRows(planning(5).groups), true);
  assert.equal(canWindowRows([]), true);
  // vis-timeline les rangerait autrement que leur ordre ici : les lignes vides seraient mal placées.
  assert.equal(canWindowRows([{ id: "a", sortIndex: 0 }, { id: "b" }]), false);
  assert.equal(canWindowRows([{ id: "a", sortIndex: 1 }, { id: "b", sortIndex: 1 }]), false);
  assert.equal(canWindowRows([{ id: "a", sortIndex: 2 }, { id: "b", sortIndex: 1 }]), false);
  assert.equal(canWindowRows([{ id: "a", sortIndex: Number.NaN }]), false);
});

// --- Ce que vis-timeline reçoit ---------------------------------------------------------------

test("vis-timeline reçoit les lignes de la bande, leurs barres et deux lignes vides", () => {
  const { groups, items } = planning(1000, { twoBars: [100] });
  const view = buildRowWindow({
    groups,
    itemsByGroup: indexItemsByGroup(items),
    band: { first: 70, last: 159 },
    rowHeight: 40,
  });

  assert.deepEqual(numbersOf(view.groups), range(71, 160));
  assert.deepEqual(numbersOf(view.items, "group"), [...range(71, 100), 100, ...range(101, 160)]);
  assert.equal(view.groups[0].id, PLANNING_ROW_SPACER_IDS.top);
  assert.equal(view.groups.at(-1).id, PLANNING_ROW_SPACER_IDS.bottom);
  // Les 70 lignes au-dessus et les 840 au-dessous gardent leur hauteur.
  assert.deepEqual(view.spacerHeights, { top: 70 * 40, middle: 0, bottom: 840 * 40 });
});

test("les lignes vides passent avant et après toutes les lignes dans l'ordre de vis-timeline", () => {
  const { groups, items } = planning(1000);
  const view = buildRowWindow({ groups, itemsByGroup: indexItemsByGroup(items), band: { first: 70, last: 159 }, rowHeight: 40 });

  assert.deepEqual(bySortIndex(view.groups).map((group) => group.id), view.groups.map((group) => group.id));
  view.groups.filter((group) => SPACERS.has(group.id)).forEach((spacer) => {
    assert.equal(spacer.isRowSpacer, true);
    assert.match(spacer.className, /planning-row-spacer/);
  });
});

test("pas de ligne vide d'un côté sans lignes", () => {
  const { groups, items } = planning(1000);
  const atTop = buildRowWindow({ groups, itemsByGroup: indexItemsByGroup(items), band: { first: 0, last: 59 }, rowHeight: 40 });
  const atBottom = buildRowWindow({ groups, itemsByGroup: indexItemsByGroup(items), band: { first: 940, last: 999 }, rowHeight: 40 });

  assert.equal(atTop.groups[0].id, "g-1");
  assert.equal(atTop.groups.at(-1).id, PLANNING_ROW_SPACER_IDS.bottom);
  assert.deepEqual(atTop.spacerHeights, { top: 0, middle: 0, bottom: 940 * 40 });
  assert.equal(atBottom.groups[0].id, PLANNING_ROW_SPACER_IDS.top);
  assert.equal(atBottom.groups.at(-1).id, "g-1000");
  assert.deepEqual(atBottom.spacerHeights, { top: 940 * 40, middle: 0, bottom: 0 });
});

test("le planning entier ne reçoit aucune ligne vide", () => {
  const { groups, items } = planning(30, { withoutBar: [4] });
  const view = buildRowWindow({ groups, itemsByGroup: indexItemsByGroup(items), band: { first: 0, last: 29 }, rowHeight: 40 });

  assert.deepEqual(view.groups, groups);
  assert.deepEqual(view.items, items);
  assert.deepEqual(view.spacerHeights, { top: 0, middle: 0, bottom: 0 });
});

test("une ligne gardée hors de la bande (ligne glissée) reste, entre deux lignes vides", () => {
  const { groups, items } = planning(1000);
  // Ligne d'indice 10 en cours de glisser, l'écran est descendu jusqu'aux lignes 500.
  const view = buildRowWindow({
    groups,
    itemsByGroup: indexItemsByGroup(items),
    band: { first: 470, last: 559 },
    keepIndex: 10,
    rowHeight: 40,
  });

  assert.deepEqual(numbersOf(view.groups), [11, ...range(471, 560)]);
  assert.deepEqual(numbersOf(view.items, "group"), [11, ...range(471, 560)]);
  assert.deepEqual(view.groups.slice(0, 3).map((group) => group.id), [
    PLANNING_ROW_SPACER_IDS.top,
    "g-11",
    PLANNING_ROW_SPACER_IDS.middle,
  ]);
  assert.deepEqual(view.spacerHeights, { top: 10 * 40, middle: 459 * 40, bottom: 440 * 40 });
  assert.deepEqual(bySortIndex(view.groups).map((group) => group.id), view.groups.map((group) => group.id));
});

test("une ligne gardée sous la bande se place entre la bande et le bas", () => {
  const { groups, items } = planning(1000);
  const view = buildRowWindow({
    groups,
    itemsByGroup: indexItemsByGroup(items),
    band: { first: 0, last: 59 },
    keepIndex: 900,
    rowHeight: 40,
  });

  assert.deepEqual(numbersOf(view.groups), [...range(1, 60), 901]);
  assert.deepEqual(view.groups.slice(-3).map((group) => group.id), [
    PLANNING_ROW_SPACER_IDS.middle,
    "g-901",
    PLANNING_ROW_SPACER_IDS.bottom,
  ]);
  assert.deepEqual(view.spacerHeights, { top: 0, middle: 840 * 40, bottom: 99 * 40 });
  assert.deepEqual(bySortIndex(view.groups).map((group) => group.id), view.groups.map((group) => group.id));
});

test("une ligne gardée dans la bande ou collée à elle ne change rien", () => {
  const { groups, items } = planning(1000);
  const itemsByGroup = indexItemsByGroup(items);
  const plain = buildRowWindow({ groups, itemsByGroup, band: { first: 70, last: 159 }, rowHeight: 40 });

  assert.deepEqual(buildRowWindow({ groups, itemsByGroup, band: { first: 70, last: 159 }, keepIndex: 100, rowHeight: 40 }), plain);
  // Collée à la bande : pas de ligne vide de hauteur nulle entre les deux.
  const touching = buildRowWindow({ groups, itemsByGroup, band: { first: 70, last: 159 }, keepIndex: 160, rowHeight: 40 });
  assert.deepEqual(numbersOf(touching.groups), range(71, 161));
  assert.equal(touching.groups.some((group) => group.id === PLANNING_ROW_SPACER_IDS.middle), false);
  assert.deepEqual(touching.spacerHeights, { top: 70 * 40, middle: 0, bottom: 839 * 40 });
});

test("lignes vides et lignes données couvrent toujours toute la hauteur du planning", () => {
  const { groups, items } = planning(400);
  const itemsByGroup = indexItemsByGroup(items);
  for (let seed = 0; seed < 300; seed += 1) {
    const first = (seed * 37) % 400;
    const last = Math.min(399, first + ((seed * 13) % 120));
    const keepIndex = seed % 3 === 0 ? null : (seed * 101) % 400;
    const view = buildRowWindow({ groups, itemsByGroup, band: { first, last }, keepIndex, rowHeight: 40 });
    const rows = view.groups.filter((group) => !group.isRowSpacer).length;
    const { top, middle, bottom } = view.spacerHeights;

    assert.equal(top + middle + bottom + rows * 40, 400 * 40, `graine ${seed}`);
    assert.deepEqual(bySortIndex(view.groups).map((group) => group.id), view.groups.map((group) => group.id), `graine ${seed}`);
  }
});

test("sans bande, rien n'est donné", () => {
  const { groups, items } = planning(10);
  const view = buildRowWindow({ groups, itemsByGroup: indexItemsByGroup(items), band: null, rowHeight: 40 });

  assert.deepEqual(view, { groups: [], items: [], spacerHeights: { top: 0, middle: 0, bottom: 0 } });
});

test("les barres sont rangées par ligne, dans l'ordre reçu", () => {
  const index = indexItemsByGroup([
    { id: "a1", group: "a" },
    { id: "b1", group: "b" },
    { id: "a2", group: "a" },
  ]);

  assert.deepEqual(index.get("a").map((item) => item.id), ["a1", "a2"]);
  assert.deepEqual(index.get("b").map((item) => item.id), ["b1"]);
});
