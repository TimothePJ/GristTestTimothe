import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import core from "../dashboard-core.js";
import { buildDashboardExportModel } from "../dashboardExport.js";
import {
  DASHBOARD_EXCEL_LAYOUT,
  DASHBOARD_LEVEL_COLORS,
  buildDashboardWorkbook,
} from "../dashboardExcelWriter.js";
import {
  bindDashboardExport,
  collectDashboardExportModel,
  createDashboardExportStatus,
} from "../dashboardExportButton.js";
import { createFakeExcelJs } from "../../Planning Projet/tests/helpers/fakeExcelJs.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const widgetDir = path.join(here, "..");
const read = (name) => readFileSync(path.join(widgetDir, name), "utf8");

const EXPORTED_AT = new Date(2026, 11, 11, 14, 5);
const JAN_2026 = 1767225600;

// Deux projets : le premier utilise tout, le second presque rien.
const TABLES = {
  projects: [
    { id: 10, Numero_de_projet: "241018", Nom_de_projet: "Résidence Les Tilleuls" },
    { id: 20, Numero_de_projet: "A-07", Nom_de_projet: "Pont de la Darse" },
  ],
  references: [
    { id: 1, NomProjet: "Résidence Les Tilleuls", Type_document: "COFFRAGE", Reference: "R1", Recu: JAN_2026, Service: "Structure" },
    { id: 2, NomProjet: "Résidence Les Tilleuls", Type_document: "COFFRAGE", Reference: "R2", Recu: JAN_2026, Service: "Structure" },
    { id: 3, NomProjet: "Pont de la Darse", Type_document: "COFFRAGE", Reference: "R3", Recu: JAN_2026, Service: "Structure" },
    { id: 4, NomProjet: "Pont de la Darse", Type_document: "COFFRAGE", Reference: "_", Service: "Structure" },
    { id: 5, NomProjet: "Pont de la Darse", Type_document: "COFFRAGE", Reference: "_", Service: "Structure" },
    { id: 6, NomProjet: "Pont de la Darse", Type_document: "COFFRAGE", Reference: "_", Service: "Structure" },
    { id: 7, NomProjet: "Pont de la Darse", Type_document: "COFFRAGE", Reference: "_", Service: "Structure" },
  ],
  listePlan: [
    { id: 1, Nom_projet: "Résidence Les Tilleuls", NumeroDocument: "001", Designation: "Plan 1", Type_document: "COFFRAGE", Indice: "0", DateDiffusion: JAN_2026, Service: "Structure" },
    { id: 2, Nom_projet: "Pont de la Darse", NumeroDocument: "001", Designation: "Plan 1", Type_document: "COFFRAGE", Indice: null, DateDiffusion: null, Service: "Structure" },
  ],
  planning: [
    { id: 1, NomProjet: "Résidence Les Tilleuls", Type_doc: "COFFRAGE", Zone: "Z1", Groupe: "1", Ligne_planning: "", Service: "Structure" },
    { id: 2, NomProjet: "Résidence Les Tilleuls", Type_doc: "ARMATURES", Zone: "Z1", Groupe: "1", Ligne_planning: "45", Service: "Structure" },
  ],
  budget: [
    { id: 1, NumeroProjet: "241018", Chapter: "01-Etudes", Amount: 1000, Service: "Structure" },
    { id: 2, NumeroProjet: "241018", Chapter: "02-Plans", Amount: 500, Service: "Structure" },
    { id: 3, NumeroProjet: "A-07", Chapter: "01-Etudes", Amount: 800, Service: "Structure" },
  ],
  projectTeam: [
    { id: 1, NumeroProjet: "A-07", Name: "Bob Durand", Service: "Structure" },
    { id: 2, NumeroProjet: "A-07", Name: "Chloé Petit", Service: "Structure" },
  ],
  timeSegments: [
    { id: 1, NumeroProjet: "241018", Name: "Bob Durand", Mois: "2026-01", Effectif: 2, Service: "Structure" },
    { id: 2, NumeroProjet: "A-07", Name: "Bob Durand", Mois: "2026-01", Effectif: 2, Service: "Structure" },
  ],
  timeReal: [
    { id: 1, NumeroProjet: "241018", Name: "Bob Durand", Mois: "2026-01", Allocation_Days: 4, Service: "Structure" },
  ],
};
const ROWS = core.buildDashboardRows(TABLES);
const model = (overrides = {}) => buildDashboardExportModel({
  rows: ROWS,
  core,
  exportedAt: EXPORTED_AT,
  ...overrides,
});
const columnIndex = (exportModel, key) => {
  const index = exportModel.columns.findIndex((column) => column.key === key);
  assert.notEqual(index, -1, `colonne inconnue : ${key}`);
  return index;
};
const cellOf = (exportModel, rowIndex, key) => exportModel.rows[rowIndex].cells[columnIndex(exportModel, key)];

// --- Le modèle ---------------------------------------------------------------

test("le fichier porte le nom du tableau, le service et le jour de l'export", () => {
  const exported = model();
  assert.equal(exported.title, "Tableau de bord Structure");
  assert.equal(exported.sheetName, "Tableau de bord");
  assert.equal(exported.fileName, "Tableau de bord Structure - 2026-12-11.xlsx");
  assert.equal(exported.exportedAt, EXPORTED_AT);
});

test("les détails donnent la date de l'export et le nombre de projets, sans le barème des notes", () => {
  const { details } = model();
  assert.deepEqual(details, ["Exporté le 11/12/2026 à 14:05", "2 projets"]);
  assert.equal(model({ rows: ROWS.slice(0, 1) }).details[1], "1 projet");
});

test("ni la page ni le fichier n'annoncent le pourcentage qui donne la note maximale", () => {
  assert.doesNotMatch(read("index.html"), /\d+ ?%/);
  const exported = model();
  const texts = [
    exported.title,
    exported.subtitle,
    ...exported.details,
    ...exported.columns.map((column) => column.header),
    ...exported.groups.map((group) => `${group.header} ${group.note}`),
  ];
  texts.forEach((text) => assert.doesNotMatch(text, /60 %|50 %/, text));
});

test("les colonnes suivent celles de l'écran : le projet, puis chaque fonction avec sa note et son détail", () => {
  const exported = model();
  assert.deepEqual(exported.columns.map((column) => [column.group || "", column.header]), [
    ["", "N° projet"],
    ["", "Projet"],
    ["Données d'entrée", "Note"],
    ["Données d'entrée", "Références renseignées"],
    ["Planning", "Note"],
    ["Planning", "Indices"],
    ["Planning", "Armatures liées"],
    ["Planning", "MS Project"],
    ["Budget", "Intégré"],
    ["Budget", "Ventilé"],
    ["Prévisionnel", "Note"],
    ["Prévisionnel", "Mois prévus"],
  ]);
  assert.deepEqual(
    exported.groups.map(({ header, firstColumn, lastColumn }) => ({ header, firstColumn, lastColumn })),
    [
      { header: "Données d'entrée", firstColumn: 3, lastColumn: 4 },
      { header: "Planning", firstColumn: 5, lastColumn: 8 },
      { header: "Budget", firstColumn: 9, lastColumn: 10 },
      { header: "Prévisionnel", firstColumn: 11, lastColumn: 12 },
    ]
  );
});

test("chaque fonction porte sa règle en commentaire de son en-tête", () => {
  const exported = model();
  exported.groups.forEach((group, index) => {
    assert.equal(group.note, core.FEATURES[index].rule, group.header);
  });
  // La règle des données d'entrée dit ses trois conditions.
  assert.match(exported.groups[0].note, /Structure/);
  assert.match(exported.groups[0].note, /coffrage/);
  assert.match(exported.groups[0].note, /archiv/);

  const sheet = sheetOf(exported);
  exported.groups.forEach((group) => {
    assert.equal(sheet.getCell(DASHBOARD_EXCEL_LAYOUT.groupRow, group.firstColumn).note, group.note);
  });
});

test("une ligne par projet, dans l'ordre de l'écran, quel que soit le nombre de fonctions utilisées", () => {
  const exported = model();
  assert.equal(exported.rows.length, 2);
  assert.equal(exported.projectCount, 2);
  // Un numéro entier devient un nombre ; un numéro avec une lettre reste un texte.
  assert.equal(cellOf(exported, 0, "number").value, 241018);
  assert.equal(cellOf(exported, 1, "number").value, "A-07");
  assert.equal(cellOf(exported, 0, "name").value, "Résidence Les Tilleuls");
  exported.rows.forEach((row) => assert.equal(row.cells.length, exported.columns.length));
});

test("une note est un nombre, coloré comme la case de l'écran", () => {
  const exported = model();
  assert.deepEqual(cellOf(exported, 0, "inputData.note"), { value: 5, level: 5 });
  // 1 référence renseignée sur 5 : 20 %, soit 2/5.
  assert.deepEqual(cellOf(exported, 1, "inputData.note"), { value: 2, level: 2 });
  assert.deepEqual(cellOf(exported, 1, "planning.note"), { value: 0, level: 0 });
  assert.equal(exported.noteMax, 5);
});

test("le détail d'une note reprend le compte de l'écran, dans la couleur de sa note", () => {
  const exported = model();
  assert.deepEqual(cellOf(exported, 1, "inputData.inputData"), { value: "1 / 5", level: 2 });
  assert.deepEqual(cellOf(exported, 0, "planning.planIndices"), { value: "1 / 1", level: 5 });
  assert.deepEqual(cellOf(exported, 0, "planning.planningBuild"), { value: "1 / 1", level: 5 });
  assert.deepEqual(cellOf(exported, 0, "planning.msProjectLink"), { value: "1 / 1", level: 5 });
  assert.deepEqual(cellOf(exported, 0, "resources.forecast"), { value: "1 / 1", level: 5 });
});

test("un détail sans rien à compter le dit", () => {
  const exported = model();
  assert.equal(cellOf(exported, 1, "planning.planIndices").value, "0 / 1");
  assert.equal(cellOf(exported, 1, "planning.planningBuild").value, "Aucune armature");
  assert.equal(cellOf(exported, 1, "planning.msProjectLink").value, "Aucun plan");
  // Un mois prévu, aucun pointage sur ce projet : le mois prévu est couvert.
  assert.equal(cellOf(exported, 1, "resources.forecast").value, "1 / 1");

  const withoutForecast = buildDashboardExportModel({
    rows: core.buildDashboardRows({ ...TABLES, timeSegments: [], timeReal: [] }),
    core,
    exportedAt: EXPORTED_AT,
  });
  assert.equal(cellOf(withoutForecast, 1, "resources.forecast").value, "Ni prévisionnel ni pointage");
});

test("le budget s'écrit « Fait » ou « Pas fait », dans la couleur de la case de l'écran", () => {
  const exported = model();
  assert.deepEqual(cellOf(exported, 0, "budget.integrated"), { value: "Fait", level: 5 });
  assert.deepEqual(cellOf(exported, 0, "budget.spread"), { value: "Fait", level: 5 });
  // Intégré mais pas ventilé : la case de l'écran est orange.
  assert.deepEqual(cellOf(exported, 1, "budget.integrated"), { value: "Fait", level: 2 });
  assert.deepEqual(cellOf(exported, 1, "budget.spread"), { value: "Pas fait", level: 2 });
});

// --- Le classeur -------------------------------------------------------------

const LOGOS = [
  { base64: "AAAA", extension: "jpeg", width: 2057, height: 745 },
  { base64: "BBBB", extension: "png", width: 683, height: 270 },
  { base64: "CCCC", extension: "png", width: 799, height: 923 },
];
const workbookOf = (exportModel = model(), options = { logos: LOGOS }) => (
  buildDashboardWorkbook(createFakeExcelJs(), exportModel, options)
);
const sheetOf = (...args) => workbookOf(...args).worksheets[0];

test("le classeur a un onglet, avec le titre, le sous-titre et les détails en tête", () => {
  const exported = model();
  const workbook = workbookOf(exported);
  assert.equal(workbook.worksheets.length, 1);
  const sheet = workbook.worksheets[0];
  const { titleRow, subtitleRow, detailsRow, textBlockLastColumn } = DASHBOARD_EXCEL_LAYOUT;
  assert.equal(sheet.name, "Tableau de bord");
  assert.equal(sheet.getCell(titleRow, 1).value, "Tableau de bord Structure");
  assert.equal(sheet.getCell(titleRow, 1).font.color.argb, "FF004990");
  assert.equal(sheet.getCell(subtitleRow, 1).value, exported.subtitle);
  assert.equal(sheet.getCell(detailsRow, 1).value, exported.details.join("   ·   "));
  for (const row of [titleRow, subtitleRow, detailsRow]) {
    assert.ok(
      sheet.merges.some((merge) => merge.join() === [row, 1, row, textBlockLastColumn].join()),
      `ligne ${row} fusionnée`
    );
  }
});

test("l'en-tête tient sur deux lignes bleues : les fonctions, puis leurs colonnes", () => {
  const exported = model();
  const sheet = sheetOf(exported);
  const { groupRow, headerRow } = DASHBOARD_EXCEL_LAYOUT;
  assert.equal(headerRow, groupRow + 1);

  // Les colonnes du projet occupent les deux lignes.
  assert.equal(sheet.getCell(groupRow, 1).value, "N° projet");
  assert.equal(sheet.getCell(groupRow, 2).value, "Projet");
  assert.ok(sheet.merges.some((merge) => merge.join() === [groupRow, 1, headerRow, 1].join()));
  assert.ok(sheet.merges.some((merge) => merge.join() === [groupRow, 2, headerRow, 2].join()));

  exported.groups.forEach((group) => {
    assert.equal(sheet.getCell(groupRow, group.firstColumn).value, group.header);
    assert.ok(sheet.merges.some((merge) => (
      merge.join() === [groupRow, group.firstColumn, groupRow, group.lastColumn].join()
    )), group.header);
  });
  assert.deepEqual(
    sheet.rowValues(headerRow, exported.columns.length).slice(2),
    exported.columns.slice(2).map((column) => column.header)
  );
  for (const row of [groupRow, headerRow]) {
    for (let col = 1; col <= exported.columns.length; col += 1) {
      const cell = sheet.getCell(row, col);
      assert.equal(cell.fill.fgColor.argb, "FF004990", `fond ${row}:${col}`);
      assert.equal(cell.font.color.argb, "FFFFFFFF", `texte ${row}:${col}`);
      assert.equal(cell.font.bold, true);
    }
  }
});

test("l'en-tête et les colonnes du projet restent figés, et l'en-tête se répète à l'impression", () => {
  const sheet = sheetOf();
  const { groupRow, headerRow, frozenColumns } = DASHBOARD_EXCEL_LAYOUT;
  assert.deepEqual(sheet.views, [
    { state: "frozen", xSplit: frozenColumns, ySplit: headerRow, showGridLines: false },
  ]);
  assert.equal(frozenColumns, 2);
  assert.equal(sheet.pageSetup.printTitlesRow, `${groupRow}:${headerRow}`);
  assert.equal(sheet.pageSetup.orientation, "landscape");
  assert.equal(sheet.pageSetup.fitToPage, true);
  assert.equal(sheet.pageSetup.fitToWidth, 1);
  assert.equal(sheet.pageSetup.fitToHeight, 0);
  assert.equal(sheet.pageSetup.paperSize, 9);
  assert.match(sheet.headerFooter.oddFooter, /Tableau de bord Structure/);
  assert.match(sheet.headerFooter.oddFooter, /Page &P \/ &N/);
});

test("pas de plan Excel : il casserait le fichier avec l'ajustement à la page", () => {
  const sheet = sheetOf();
  assert.equal(sheet.properties.outlineLevelRow, undefined);
  for (const row of sheet.rowMap.values()) assert.equal(row.outlineLevel, 0);
});

test("chaque projet a sa ligne, avec ses valeurs à partir de la première ligne de données", () => {
  const exported = model();
  const sheet = sheetOf(exported);
  const { firstDataRow } = DASHBOARD_EXCEL_LAYOUT;
  exported.rows.forEach((row, index) => {
    assert.deepEqual(
      sheet.rowValues(firstDataRow + index, exported.columns.length),
      row.cells.map((cell) => cell.value)
    );
  });
  exported.columns.forEach((column, index) => {
    assert.equal(sheet.getColumn(index + 1).width, column.width, column.key);
  });
});

test("une note s'affiche « 4/5 » tout en restant un nombre", () => {
  const exported = model();
  const sheet = sheetOf(exported);
  const { firstDataRow } = DASHBOARD_EXCEL_LAYOUT;
  const noteCell = sheet.getCell(firstDataRow, columnIndex(exported, "planning.note") + 1);
  assert.equal(noteCell.value, 5);
  assert.equal(noteCell.numFmt, '0"/5"');
  assert.equal(noteCell.font.bold, true);
  const countCell = sheet.getCell(firstDataRow, columnIndex(exported, "planning.planIndices") + 1);
  assert.equal(countCell.numFmt, undefined);
});

test("les cases d'une fonction prennent le fond et la couleur de texte de leur palier", () => {
  const exported = model();
  const sheet = sheetOf(exported);
  const { firstDataRow } = DASHBOARD_EXCEL_LAYOUT;
  exported.rows.forEach((row, rowIndex) => {
    row.cells.forEach((cell, index) => {
      const written = sheet.getCell(firstDataRow + rowIndex, index + 1);
      if (cell.level == null) {
        assert.equal(written.fill, undefined, `${rowIndex}:${index} sans fond`);
        return;
      }
      assert.equal(written.fill.fgColor.argb, DASHBOARD_LEVEL_COLORS[cell.level].fill);
      assert.equal(written.font.color.argb, DASHBOARD_LEVEL_COLORS[cell.level].text);
    });
  });
});

test("les six paliers du classeur sont ceux de la feuille de style de l'écran", () => {
  const css = read("style.css");
  assert.equal(DASHBOARD_LEVEL_COLORS.length, 6);
  DASHBOARD_LEVEL_COLORS.forEach((colors, level) => {
    const rule = new RegExp(`\\.is-level-${level}\\s*\\{([^}]*)\\}`).exec(css);
    assert.ok(rule, `palier ${level} introuvable dans style.css`);
    const hexOf = (name) => new RegExp(`--${name}:\\s*#([0-9a-fA-F]{6})`).exec(rule[1])[1].toUpperCase();
    assert.equal(colors.fill, `FF${hexOf("cell-bg")}`, `fond du palier ${level}`);
    assert.equal(colors.text, `FF${hexOf("cell-ink")}`, `texte du palier ${level}`);
  });
});

test("les logos se rangent à droite du titre, à la même hauteur, sans se chevaucher", () => {
  const exported = model();
  const workbook = workbookOf(exported);
  const sheet = workbook.worksheets[0];
  const { textBlockLastColumn, logoHeightPx } = DASHBOARD_EXCEL_LAYOUT;
  assert.equal(workbook.media.length, 3);
  assert.equal(sheet.images.length, 3);
  let previousCol = textBlockLastColumn - 1;
  sheet.images.forEach(({ range }, index) => {
    assert.ok(range.tl.col > previousCol, `logo ${index} après le précédent`);
    previousCol = range.tl.col;
    assert.equal(range.ext.height, logoHeightPx);
    assert.equal(range.ext.width, Math.round(logoHeightPx * LOGOS[index].width / LOGOS[index].height));
  });
});

test("le classeur se construit sans logo", () => {
  const sheet = sheetOf(model(), {});
  assert.equal(sheet.images.length, 0);
});

// --- Le bouton ---------------------------------------------------------------

const docApiOf = (team) => ({
  async fetchTable(name) {
    const tables = {
      Team: team,
      Projets2: TABLES.projects,
      References2: TABLES.references,
      ListePlan_NDC_COF: TABLES.listePlan,
      Planning_Projet: TABLES.planning,
      Budget: TABLES.budget,
      ProjectTeam: TABLES.projectTeam,
      TimeSegment: TABLES.timeSegments,
      TimeReal: TABLES.timeReal,
    };
    return tables[name];
  },
});
const ADMIN = [{ id: 1, PrenomNom: "Dan Roy", Email: "dan@x.com", Admin: true, Moi: true }];
const windowOf = (team = ADMIN) => ({ TableauDeBordCore: core, grist: { docApi: docApiOf(team) } });

test("au clic, les données sont relues dans le document et tous les projets sont exportés", async () => {
  const exported = await collectDashboardExportModel({ windowRef: windowOf(), now: () => EXPORTED_AT });
  assert.equal(exported.fileName, "Tableau de bord Structure - 2026-12-11.xlsx");
  assert.deepEqual(exported.rows, model().rows);
});

test("un utilisateur qui n'est plus administrateur ne peut pas exporter", async () => {
  const demoted = [{ ...ADMIN[0], Admin: false }];
  await assert.rejects(
    collectDashboardExportModel({ windowRef: windowOf(demoted), now: () => EXPORTED_AT }),
    /administrateurs/
  );
});

test("sans projet ou sans tableau prêt, l'export dit pourquoi il s'arrête", async () => {
  const empty = windowOf();
  empty.grist.docApi = {
    async fetchTable(name) {
      return name === "Team" ? ADMIN : [];
    },
  };
  await assert.rejects(collectDashboardExportModel({ windowRef: empty }), /aucun projet/);
  await assert.rejects(collectDashboardExportModel({ windowRef: {} }), /pas prêt/);
});

const fakeElement = (fields = {}) => {
  const classes = new Set();
  return {
    dataset: {},
    textContent: "",
    classList: {
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
      contains: (name) => classes.has(name),
    },
    ...fields,
  };
};

test("le bouton est branché une seule fois, sur l'écriture du classeur du tableau de bord", () => {
  const button = fakeElement({ textContent: "Exporter" });
  const status = fakeElement();
  const documentRef = {
    getElementById: (id) => ({ "export-button": button, "export-status": status })[id] || null,
  };
  const created = [];
  const createAction = (options) => {
    created.push(options);
    return { run: async () => ({ ok: true }) };
  };
  const action = bindDashboardExport({ windowRef: windowOf(), documentRef, createAction });
  assert.ok(action);
  assert.equal(created.length, 1);
  assert.equal(created[0].button, button);
  assert.equal(created[0].buildWorkbook, buildDashboardWorkbook);
  assert.equal(typeof created[0].collectModel, "function");
  created[0].setStatus("Export Excel téléchargé : fichier.xlsx");
  assert.equal(status.textContent, "Export Excel téléchargé : fichier.xlsx");

  assert.equal(bindDashboardExport({ windowRef: windowOf(), documentRef, createAction }), null);
  assert.equal(created.length, 1);
  assert.equal(bindDashboardExport({ documentRef: { getElementById: () => null }, createAction }), null);
});

test("un succès s'efface au bout d'un moment, une erreur reste affichée en rouge", () => {
  const element = fakeElement();
  const timers = [];
  const setStatus = createDashboardExportStatus(element, {
    setTimeoutRef: (callback) => {
      timers.push(callback);
      return timers.length;
    },
    clearTimeoutRef: () => {},
  });

  setStatus("Export Excel téléchargé : fichier.xlsx");
  assert.equal(element.classList.contains("is-error"), false);
  assert.equal(timers.length, 1);
  timers[0]();
  assert.equal(element.textContent, "");

  setStatus("Export Excel impossible : pas de réseau");
  assert.equal(element.textContent, "Export Excel impossible : pas de réseau");
  assert.equal(element.classList.contains("is-error"), true);
  assert.equal(timers.length, 1);
});

// --- La page -----------------------------------------------------------------

test("la page a son bouton « Exporter », son message et le module qui les branche", () => {
  const html = read("index.html");
  assert.match(html, /<button[^>]*id="export-button"[^>]*>Exporter<\/button>/);
  assert.match(html, /id="export-status"[^>]*aria-live="polite"/);
  assert.match(html, /<script type="module" src="\.\/dashboardExportButton\.js[^"]*"><\/script>/);
});
