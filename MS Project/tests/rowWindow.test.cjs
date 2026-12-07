// Fenêtre de lignes : sur un gros planning, seules les lignes proches de l'écran sont données
// à vis-timeline ; deux lignes vides, au-dessus et au-dessous, gardent la place des autres.
// Le temps de chaque geste suit alors ce que l'écran montre, plus la taille du planning.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "assets", "js", "ui", "rowWindow.js")
).href;

const load = () => import(moduleUrl);

// Planning de `count` lignes numérotées 1..count, une barre par ligne (sauf `withoutBar`,
// et deux barres pour `twoBars`).
function planning(count, { withoutBar = [], twoBars = [] } = {}) {
  const groups = [];
  const items = [];
  for (let number = 1; number <= count; number += 1) {
    groups.push({ id: `ms-${number}`, sortIndex: number - 1, taskLabel: `Ligne ${number}` });
    if (withoutBar.includes(number)) continue;
    items.push({ id: `ms-${number}-task`, group: `ms-${number}` });
    if (twoBars.includes(number)) items.push({ id: `ms-${number}-bis`, group: `ms-${number}` });
  }
  return { groups, items };
}

const numbersOf = (records, key = "id") => records
  .filter((record) => /^ms-\d+/.test(record[key]))
  .map((record) => Number(record[key].split("-")[1]));
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

// --- Lignes visibles ---------------------------------------------------------------------

test("en haut de page, les lignes visibles sont les premières", async () => {
  const { visibleRowRange } = await load();
  // Tableau qui commence 150 px sous le haut de la fenêtre, fenêtre de 550 px : 10 lignes.
  const visible = visibleRowRange({ rowsTop: 150, viewportHeight: 550, rowHeight: 40, rowCount: 1000 });

  assert.deepEqual(visible, { first: 0, last: 9 });
});

test("après défilement, les lignes visibles suivent la page", async () => {
  const { visibleRowRange } = await load();
  // 4 000 px défilés : la ligne d'indice 100 est en haut de la fenêtre.
  const visible = visibleRowRange({ rowsTop: -4000, viewportHeight: 400, rowHeight: 40, rowCount: 1000 });

  assert.deepEqual(visible, { first: 100, last: 109 });
});

test("une ligne à moitié visible compte", async () => {
  const { visibleRowRange } = await load();
  const visible = visibleRowRange({ rowsTop: -4020, viewportHeight: 400, rowHeight: 40, rowCount: 1000 });

  assert.deepEqual(visible, { first: 100, last: 110 });
});

test("en bas de page, les lignes visibles s'arrêtent à la dernière", async () => {
  const { visibleRowRange } = await load();
  const visible = visibleRowRange({ rowsTop: -39800, viewportHeight: 600, rowHeight: 40, rowCount: 1000 });

  assert.deepEqual(visible, { first: 995, last: 999 });
});

test("un tableau entièrement sorti de l'écran garde une ligne de repère", async () => {
  const { visibleRowRange } = await load();
  const args = { viewportHeight: 600, rowHeight: 40, rowCount: 50 };

  // Tableau plus bas que la fenêtre, puis entièrement défilé au-dessus.
  assert.deepEqual(visibleRowRange({ ...args, rowsTop: 900 }), { first: 0, last: 0 });
  assert.deepEqual(visibleRowRange({ ...args, rowsTop: -5000 }), { first: 49, last: 49 });
});

test("une fenêtre sans hauteur (cadre masqué) donne la ligne du haut", async () => {
  const { visibleRowRange } = await load();
  const visible = visibleRowRange({ rowsTop: -400, viewportHeight: 0, rowHeight: 40, rowCount: 100 });

  assert.deepEqual(visible, { first: 10, last: 10 });
});

test("sans ligne, il n'y a rien de visible", async () => {
  const { visibleRowRange } = await load();

  assert.equal(visibleRowRange({ rowsTop: 0, viewportHeight: 600, rowHeight: 40, rowCount: 0 }), null);
  assert.equal(visibleRowRange({ rowsTop: 0, viewportHeight: 600, rowHeight: 0, rowCount: 10 }), null);
});

// --- Bande donnée à vis-timeline -----------------------------------------------------------

test("un petit planning est donné en entier", async () => {
  const { planRowBand } = await load();
  const band = planRowBand({ visible: { first: 0, last: 9 }, rowCount: 120, windowFrom: 150 });

  assert.deepEqual(band, { first: 0, last: 119 });
});

test("un petit planning déjà donné en entier garde sa bande telle quelle", async () => {
  const { planRowBand } = await load();
  const current = { first: 0, last: 119 };
  // Le même objet : c'est à cela que le défilement reconnaît qu'il n'y a rien à refaire.
  const band = planRowBand({ visible: { first: 40, last: 69 }, rowCount: 120, current });

  assert.equal(band, current);
});

test("un gros planning ne donne que les lignes visibles et une marge d'un écran", async () => {
  const { planRowBand } = await load();
  // 30 lignes visibles : 30 de marge de chaque côté.
  const band = planRowBand({ visible: { first: 100, last: 129 }, rowCount: 1000 });

  assert.deepEqual(band, { first: 70, last: 159 });
});

test("la marge ne descend pas sous 20 lignes", async () => {
  const { planRowBand } = await load();
  const band = planRowBand({ visible: { first: 100, last: 104 }, rowCount: 1000 });

  assert.deepEqual(band, { first: 80, last: 124 });
});

test("la bande s'arrête aux bords du planning", async () => {
  const { planRowBand } = await load();

  assert.deepEqual(planRowBand({ visible: { first: 0, last: 29 }, rowCount: 1000 }), { first: 0, last: 59 });
  assert.deepEqual(planRowBand({ visible: { first: 970, last: 999 }, rowCount: 1000 }), { first: 940, last: 999 });
});

test("un petit défilement garde la bande en place", async () => {
  const { planRowBand } = await load();
  const current = { first: 70, last: 159 };
  // 10 lignes défilées : il reste 20 lignes d'avance en bas, la moitié de la marge suffit.
  const band = planRowBand({ visible: { first: 110, last: 139 }, rowCount: 1000, current });

  assert.equal(band, current);
});

test("la bande suit quand les lignes visibles approchent de son bord", async () => {
  const { planRowBand } = await load();
  const current = { first: 70, last: 159 };
  // Plus que 10 lignes d'avance en bas (moins de la moitié de la marge).
  const down = planRowBand({ visible: { first: 120, last: 149 }, rowCount: 1000, current });
  const up = planRowBand({ visible: { first: 80, last: 109 }, rowCount: 1000, current });

  assert.deepEqual(down, { first: 90, last: 179 });
  assert.deepEqual(up, { first: 50, last: 139 });
});

test("au bord du planning, la bande reste en place sans marge à garder", async () => {
  const { planRowBand } = await load();
  const top = { first: 0, last: 59 };
  const bottom = { first: 940, last: 999 };

  assert.equal(planRowBand({ visible: { first: 0, last: 29 }, rowCount: 1000, current: top }), top);
  assert.equal(planRowBand({ visible: { first: 970, last: 999 }, rowCount: 1000, current: bottom }), bottom);
});

test("une bande plus longue que le planning (section repliée) est refaite", async () => {
  const { planRowBand } = await load();
  const current = { first: 400, last: 489 };
  const band = planRowBand({ visible: { first: 270, last: 299 }, rowCount: 300, current });

  assert.deepEqual(band, { first: 240, last: 299 });
});

test("une bande devenue bien plus longue que nécessaire est resserrée", async () => {
  const { planRowBand } = await load();
  // Bande restée de tout le planning (impression, petit planning déplié) : 30 lignes visibles
  // n'en demandent que 90.
  const current = { first: 0, last: 999 };
  const band = planRowBand({ visible: { first: 0, last: 29 }, rowCount: 1000, current });

  assert.deepEqual(band, { first: 0, last: 59 });
});

test("une bande un peu plus longue que nécessaire reste en place", async () => {
  const { planRowBand } = await load();
  // 140 lignes pour 90 nécessaires : pas de quoi redonner des lignes à vis-timeline.
  const current = { first: 0, last: 139 };
  const band = planRowBand({ visible: { first: 0, last: 29 }, rowCount: 1000, current });

  assert.equal(band, current);
});

test("pour l'impression, tout le planning est donné, quelle que soit sa taille", async () => {
  const { planRowBand } = await load();
  const band = planRowBand({
    visible: { first: 100, last: 129 },
    rowCount: 1000,
    current: { first: 70, last: 159 },
    windowFrom: Infinity,
  });

  assert.deepEqual(band, { first: 0, last: 999 });
});

test("sans ligne, pas de bande", async () => {
  const { planRowBand } = await load();

  assert.equal(planRowBand({ visible: null, rowCount: 0 }), null);
});

// --- Ce que vis-timeline reçoit ----------------------------------------------------------------

test("la bande est entourée de deux lignes vides qui gardent la place des autres", async () => {
  const { buildRowWindow, indexItemsByGroup, ROW_SPACER_TOP_ID, ROW_SPACER_BOTTOM_ID } = await load();
  const { groups, items } = planning(100);

  const view = buildRowWindow({
    groups,
    itemsByGroup: indexItemsByGroup(items),
    band: { first: 20, last: 39 },
    rowHeight: 40,
  });

  assert.deepEqual(view.groups.map((group) => group.id), [
    ROW_SPACER_TOP_ID,
    ...range(21, 40).map((number) => `ms-${number}`),
    ROW_SPACER_BOTTOM_ID,
  ]);
  // 20 lignes au-dessus, 60 au-dessous.
  assert.equal(view.topSpacerHeight, 800);
  assert.equal(view.bottomSpacerHeight, 2400);
});

test("les lignes vides se rangent avant et après toutes les autres", async () => {
  const { buildRowWindow, indexItemsByGroup } = await load();
  const { groups, items } = planning(100);

  const view = buildRowWindow({
    groups,
    itemsByGroup: indexItemsByGroup(items),
    band: { first: 20, last: 39 },
    rowHeight: 40,
  });
  const sorted = view.groups.slice().sort((a, b) => a.sortIndex - b.sortIndex);

  assert.deepEqual(sorted.map((group) => group.id), view.groups.map((group) => group.id));
  assert.equal(view.groups[0].isRowSpacer, true);
  assert.equal(view.groups.at(-1).isRowSpacer, true);
  assert.equal(view.groups[1].isRowSpacer, undefined);
});

test("seules les barres des lignes de la bande sont données", async () => {
  const { buildRowWindow, indexItemsByGroup } = await load();
  const { groups, items } = planning(100, { withoutBar: [23], twoBars: [25] });

  const view = buildRowWindow({
    groups,
    itemsByGroup: indexItemsByGroup(items),
    band: { first: 20, last: 25 },
    rowHeight: 40,
  });

  assert.deepEqual(view.items.map((item) => item.id), [
    "ms-21-task", "ms-22-task", "ms-24-task", "ms-25-task", "ms-25-bis", "ms-26-task",
  ]);
});

test("une bande qui touche un bord n'a pas de ligne vide de ce côté", async () => {
  const { buildRowWindow, indexItemsByGroup, ROW_SPACER_TOP_ID, ROW_SPACER_BOTTOM_ID } = await load();
  const { groups, items } = planning(50);
  const itemsByGroup = indexItemsByGroup(items);

  const atTop = buildRowWindow({ groups, itemsByGroup, band: { first: 0, last: 9 }, rowHeight: 40 });
  const atBottom = buildRowWindow({ groups, itemsByGroup, band: { first: 40, last: 49 }, rowHeight: 40 });
  const whole = buildRowWindow({ groups, itemsByGroup, band: { first: 0, last: 49 }, rowHeight: 40 });

  assert.deepEqual(atTop.groups.map((group) => group.id).filter((id) => !/^ms-\d/.test(id)), [ROW_SPACER_BOTTOM_ID]);
  assert.equal(atTop.topSpacerHeight, 0);
  assert.deepEqual(atBottom.groups.map((group) => group.id).filter((id) => !/^ms-\d/.test(id)), [ROW_SPACER_TOP_ID]);
  assert.equal(atBottom.bottomSpacerHeight, 0);
  // Planning donné en entier : exactement les lignes et les barres d'origine.
  assert.deepEqual(whole.groups, groups);
  assert.deepEqual(whole.items, items);
});

test("la hauteur totale ne dépend pas de la bande", async () => {
  const { buildRowWindow, indexItemsByGroup } = await load();
  const { groups, items } = planning(300);
  const itemsByGroup = indexItemsByGroup(items);

  for (const band of [{ first: 0, last: 59 }, { first: 100, last: 189 }, { first: 240, last: 299 }]) {
    const view = buildRowWindow({ groups, itemsByGroup, band, rowHeight: 40 });
    const rows = numbersOf(view.groups).length;

    assert.equal(view.topSpacerHeight + rows * 40 + view.bottomSpacerHeight, 300 * 40);
  }
});

test("sans ligne, vis-timeline ne reçoit rien", async () => {
  const { buildRowWindow, indexItemsByGroup } = await load();

  const view = buildRowWindow({ groups: [], itemsByGroup: indexItemsByGroup([]), band: null, rowHeight: 40 });

  assert.deepEqual(view, { groups: [], items: [], topSpacerHeight: 0, bottomSpacerHeight: 0 });
});
