import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

import {
  LISTE_PLAN_INDICES,
  PREV_INDICE_LABEL,
  PREV_INDICE_VALUE,
  buildListePlanExportModel,
} from "../listePlanExport.js";
import { LISTE_PLAN_EXCEL_LAYOUT, buildListePlanWorkbook } from "../listePlanExcelWriter.js";
import {
  askListePlanExportOptions,
  bindListePlanExport,
  collectListePlanExportModel,
  createListePlanStatus,
} from "../listePlanExportButton.js";
import { createFakeExcelJs } from "../../Planning Projet/tests/helpers/fakeExcelJs.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const widgetDir = path.join(here, "..");
const affichageSource = readFileSync(path.join(widgetDir, "affichage.js"), "utf8");

function extractFunction(source, name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `${name} introuvable`);
  const braceStart = source.indexOf("{", start);
  let depth = 0;
  for (let index = braceStart; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`fin de ${name} introuvable`);
}

// Le vrai lecteur de dates de l'écran (affichage.js), celui que le bouton passe au modèle.
const affichageContext = vm.createContext({ Date, Number, String });
vm.runInContext(extractFunction(affichageSource, "parsePlanningSyncDate"), affichageContext);
const parseDate = (value) => affichageContext.parsePlanningSyncDate(value);

const EXPORTED_AT = new Date(2026, 11, 9, 14, 5);

function row(fields) {
  return {
    Nom_projet: "HOTEL DIEU",
    Service: "Structure",
    Zone: "",
    Indice: null,
    DateDiffusion: null,
    ...fields,
  };
}

function model(records, overrides = {}) {
  return buildListePlanExportModel({
    records,
    projectName: "HOTEL DIEU",
    projectNumber: "25-0123",
    serviceName: "Structure",
    parseDate,
    exportedAt: EXPORTED_AT,
    ...overrides,
  });
}

function utcDay(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day));
}

function gristSeconds(year, month, day) {
  return Date.UTC(year, month - 1, day) / 1000;
}

function headers(sheet) {
  return sheet.columns.map((column) => column.header);
}

function documentRows(sheet) {
  return sheet.rows.filter((entry) => entry.kind === "document");
}

// --- Modèle -------------------------------------------------------------------------------

test("les indices et le libellé de prévision sont ceux de l'écran (affichage.js)", () => {
  const context = vm.createContext({});
  const constants = ["INDICES", "PREV_INDICE_VALUE", "PREV_INDICE_LABEL"].map((name) => {
    const match = new RegExp(`^const ${name} = (.+);\\s*$`, "m").exec(affichageSource);
    assert.ok(match, `${name} introuvable dans affichage.js`);
    return vm.runInContext(`(${match[1]})`, context);
  });
  assert.deepEqual([...LISTE_PLAN_INDICES], [...constants[0]]);
  assert.equal(PREV_INDICE_VALUE, constants[1]);
  assert.equal(PREV_INDICE_LABEL, constants[2]);
});

test("un onglet par type de document, dans l'ordre de l'écran, sans les lignes sans type", () => {
  const result = model([
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "NDC" }),
    row({ NumeroDocument: "2", Designation: "R+1", Type_document: "ARMATURES" }),
    row({ NumeroDocument: "3", Designation: "R+2", Type_document: "COFFRAGE" }),
    row({ NumeroDocument: "4", Designation: "Sans type", Type_document: "" }),
  ]);
  assert.deepEqual(result.sheets.map((sheet) => sheet.typeLabel), ["ARMATURES", "COFFRAGE", "NDC"]);
  assert.deepEqual(result.sheets.map((sheet) => sheet.name), ["ARMATURES", "COFFRAGE", "NDC"]);
  assert.equal(result.documentCount, 3);
  assert.equal(result.title, "Liste de plans Structure");
  assert.equal(result.projectName, "HOTEL DIEU");
  assert.equal(result.fileName, "Liste de plans Structure - HOTEL DIEU - 2026-12-09.xlsx");
});

test("sans service, le titre reste « Liste de plans » ; un projet vide est refusé", () => {
  const result = model([row({ NumeroDocument: "1", Designation: "RDC", Type_document: "NDC" })], {
    serviceName: "",
  });
  assert.equal(result.title, "Liste de plans");
  assert.equal(result.fileName, "Liste de plans - HOTEL DIEU - 2026-12-09.xlsx");
  assert.throws(() => model([]), /aucun plan à exporter/);
  assert.throws(() => model([row({ NumeroDocument: "1", Type_document: " " })]), /aucun plan à exporter/);
  assert.throws(
    () => buildListePlanExportModel({ records: [], parseDate: null }),
    /lecture des dates/
  );
});

test("colonnes : N°, Désignation, puis de l'indice 0 au dernier indice utilisé, sans colonne de saisie", () => {
  const result = model([
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "0", DateDiffusion: gristSeconds(2026, 3, 2) }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "B", DateDiffusion: gristSeconds(2026, 4, 2) }),
    row({ NumeroDocument: "2", Designation: "R+1", Type_document: "NDC" }),
  ]);
  const [coffrage, ndc] = result.sheets;
  assert.deepEqual(headers(coffrage), ["N° Document", "Désignation", "0", "A", "B"]);
  assert.deepEqual(coffrage.columns.slice(2).map((column) => column.kind), ["date", "date", "date"]);
  // Un type sans aucune diffusion garde la colonne de l'indice 0.
  assert.deepEqual(headers(ndc), ["N° Document", "Désignation", "0"]);
});

test("la colonne « 0 Prev » n'apparaît que si une prévision existe, en premier", () => {
  const result = model([
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "Prev 0", DateDiffusion: "2026-02-01" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "A", DateDiffusion: "2026-03-01" }),
  ]);
  const [sheet] = result.sheets;
  assert.deepEqual(headers(sheet), ["N° Document", "Désignation", "0 Prev", "0", "A"]);
  const [document] = documentRows(sheet);
  assert.deepEqual(document.cells[2].value, utcDay(2026, 2, 1));
  assert.deepEqual(document.cells[4].value, utcDay(2026, 3, 1));
  // La prévision n'est pas un indice diffusé : pas d'alerte sur l'indice 0 à cause d'elle,
  // mais l'indice A daté rend l'indice 0 manquant, comme à l'écran.
  assert.equal(document.cells[3].state, "missing");
});

test("bandeaux de zone triés, « Sans zone » en dernier, documents triés par numéro", () => {
  const result = model([
    row({ NumeroDocument: "10", Designation: "R+10", Type_document: "COFFRAGE", Zone: "Zone B" }),
    row({ NumeroDocument: "2", Designation: "R+2", Type_document: "COFFRAGE", Zone: "Zone B" }),
    row({ NumeroDocument: "5", Designation: "Toiture", Type_document: "COFFRAGE", Zone: "" }),
    row({ NumeroDocument: "7", Designation: "SS1", Type_document: "COFFRAGE", Zone: "Zone A" }),
  ]);
  const [sheet] = result.sheets;
  assert.deepEqual(
    sheet.rows.map((entry) => (entry.kind === "zone" ? `# ${entry.label}` : entry.cells[0].value)),
    ["# Zone A", 7, "# Zone B", 2, 10, "# Sans zone", 5]
  );
  assert.equal(sheet.zoneCount, 3);
  assert.equal(sheet.documentCount, 4);
});

test("sans zone nommée, pas de bandeau ; un numéro à zéro de tête reste du texte", () => {
  const result = model([
    row({ NumeroDocument: "002", Designation: "R+2", Type_document: "NDC" }),
    row({ NumeroDocument: "001", Designation: "R+1", Type_document: "NDC" }),
  ]);
  const [sheet] = result.sheets;
  assert.deepEqual(sheet.rows.map((entry) => entry.kind), ["document", "document"]);
  assert.deepEqual(sheet.rows.map((entry) => entry.cells[0].value), ["001", "002"]);
  assert.equal(sheet.zoneCount, 0);
  assert.deepEqual(sheet.details, [
    "N° de projet : 25-0123",
    "Exporté le 09/12/2026 à 14:05",
    "2 documents",
  ]);
  assert.equal(sheet.alert, "");
});

test("un même document regroupe ses indices ; les dates Grist deviennent des jours Excel", () => {
  const result = model([
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "0", DateDiffusion: gristSeconds(2026, 1, 15) }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "A", DateDiffusion: "2026-02-20T00:00:00.000Z" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "B", DateDiffusion: null }),
  ]);
  const [sheet] = result.sheets;
  const documents = documentRows(sheet);
  assert.equal(documents.length, 1);
  const cells = documents[0].cells;
  assert.equal(cells[1].value, "RDC");
  assert.deepEqual(cells[2].value, utcDay(2026, 1, 15));
  assert.deepEqual(cells[3].value, utcDay(2026, 2, 20));
  // Indice B présent sans date : case vide, pas une alerte.
  assert.equal(cells[4].value, null);
  assert.equal(cells[4].state, undefined);
});

test("dates multiples et dates manquantes : mêmes alertes que l'écran, comptées dans l'onglet", () => {
  const result = model([
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "0", DateDiffusion: "2026-01-15" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "0", DateDiffusion: "2026-01-20" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Indice: "C", DateDiffusion: "2026-03-01" }),
  ]);
  const [sheet] = result.sheets;
  const [document] = documentRows(sheet);
  const [, , zero, a, b, c] = document.cells;
  assert.equal(zero.state, "conflict");
  assert.equal(zero.value, "15/01/2026\n20/01/2026");
  assert.equal(zero.lineCount, 2);
  assert.match(zero.note, /Plusieurs dates/);
  assert.equal(a.state, "missing");
  assert.equal(b.state, "missing");
  assert.match(a.note, /Date manquante/);
  assert.deepEqual(c.value, utcDay(2026, 3, 1));
  assert.equal(sheet.missingCount, 2);
  assert.equal(sheet.conflictCount, 1);
  assert.equal(
    sheet.alert,
    "Cases rouges à corriger : 2 dates manquantes, 1 indice avec plusieurs dates"
  );
});

test("des documents de même numéro mais de zone ou de service différents restent distincts", () => {
  const result = model([
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "NDC", Zone: "A", Indice: "0", DateDiffusion: "2026-01-01" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "NDC", Zone: "B", Indice: "0", DateDiffusion: "2026-01-02" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "NDC", Zone: "B", Service: "Synthese", Indice: "0", DateDiffusion: "2026-01-03" }),
  ]);
  const [sheet] = result.sheets;
  assert.equal(sheet.documentCount, 3);
  assert.ok(documentRows(sheet).every((entry) => entry.cells[2].state === undefined));
});

test("noms d'onglet lisibles par Excel : caractères interdits, 31 caractères, sans doublon", () => {
  const longType = "PLANS DE RESERVATIONS ET DE TREMIES NIVEAU";
  const result = model([
    row({ NumeroDocument: "1", Designation: "a", Type_document: "COUPES/DETAILS" }),
    row({ NumeroDocument: "2", Designation: "b", Type_document: `${longType} 1` }),
    row({ NumeroDocument: "3", Designation: "c", Type_document: `${longType} 2` }),
    row({ NumeroDocument: "4", Designation: "d", Type_document: "History" }),
  ]);
  const names = result.sheets.map((sheet) => sheet.name);
  assert.deepEqual(names, [
    "COUPES-DETAILS",
    "History (2)",
    "PLANS DE RESERVATIONS ET DE TRE",
    "PLANS DE RESERVATIONS ET DE (2)",
  ]);
  assert.ok(names.every((name) => name.length <= 31));
});

test("le nom de fichier retire les caractères refusés par Windows", () => {
  const result = model([row({ NumeroDocument: "1", Designation: "a", Type_document: "NDC" })], {
    projectName: "LOTS A/B : \"phase 2\"",
  });
  assert.equal(result.fileName, "Liste de plans Structure - LOTS A-B - phase 2 - 2026-12-09.xlsx");
});

test("sans les indices : N° et Désignation seulement, mêmes zones et documents, aucune alerte", () => {
  const records = [
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Zone: "Zone A", Indice: "0", DateDiffusion: "2026-01-15" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Zone: "Zone A", Indice: "0", DateDiffusion: "2026-01-20" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Zone: "Zone A", Indice: "B", DateDiffusion: "2026-03-01" }),
    row({ NumeroDocument: "2", Designation: "R+1", Type_document: "COFFRAGE", Zone: "", Indice: PREV_INDICE_VALUE }),
  ];
  const withIndices = model(records);
  const without = model(records, { includeIndices: false });
  const [sheet] = without.sheets;
  assert.deepEqual(headers(sheet), ["N° Document", "Désignation"]);
  assert.deepEqual(sheet.rows.map((entry) => (entry.kind === "zone"
    ? `zone:${entry.label}`
    : entry.cells.map((cell) => cell.value).join("|"))), ["zone:Zone A", "1|RDC", "zone:Sans zone", "2|R+1"]);
  assert.equal(sheet.missingCount, 0);
  assert.equal(sheet.conflictCount, 0);
  assert.equal(sheet.alert, "");
  assert.deepEqual(sheet.details, withIndices.sheets[0].details);
  assert.equal(without.documentCount, withIndices.documentCount);
  assert.equal(without.fileName, withIndices.fileName);
  // Par défaut, les indices restent.
  assert.match(withIndices.sheets[0].alert, /Cases rouges/);
  assert.deepEqual(headers(withIndices.sheets[0]), ["N° Document", "Désignation", PREV_INDICE_LABEL, "0", "A", "B"]);
});

// --- Classeur -------------------------------------------------------------------------------

const LOGOS = [
  { base64: "VINCI", extension: "jpeg", width: 2057, height: 745 },
  { base64: "BLOC", extension: "png", width: 683, height: 270 },
  { base64: "DRTO", extension: "png", width: 799, height: 923 },
];

function sampleModel() {
  return model([
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Zone: "Zone A", Indice: "0", DateDiffusion: "2026-01-15" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Zone: "Zone A", Indice: "0", DateDiffusion: "2026-01-20" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Zone: "Zone A", Indice: "B", DateDiffusion: "2026-03-01" }),
    row({ NumeroDocument: "2", Designation: "R+1", Type_document: "NDC", Indice: "0", DateDiffusion: "2026-02-01" }),
  ], { projectName: "R&D TOWER" });
}

test("un onglet par type, en-tête figé avec N° et Désignation, pied de page échappé", () => {
  const workbook = buildListePlanWorkbook(createFakeExcelJs(), sampleModel(), { logos: [] });
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ["COFFRAGE", "NDC"]);
  const [sheet] = workbook.worksheets;
  assert.deepEqual(sheet.views, [
    { state: "frozen", xSplit: 2, ySplit: LISTE_PLAN_EXCEL_LAYOUT.headerRow, showGridLines: false },
  ]);
  assert.equal(sheet.pageSetup.printTitlesRow, "6:6");
  assert.equal(sheet.pageSetup.fitToWidth, 1);
  assert.equal(sheet.pageSetup.orientation, "portrait");
  assert.equal(
    sheet.headerFooter.oddFooter,
    "&LR&&D TOWER&CListe de plans Structure — COFFRAGE&RPage &P / &N"
  );
  assert.equal(workbook.creator, "Liste de plans");
});

test("bloc de texte : titre, projet, type, détails et alerte, fusionnés sur N° et Désignation", () => {
  const workbook = buildListePlanWorkbook(createFakeExcelJs(), sampleModel(), { logos: [] });
  const [coffrage, ndc] = workbook.worksheets;
  assert.equal(coffrage.getCell(1, 1).value, "Liste de plans Structure");
  assert.equal(coffrage.getCell(2, 1).value, "Projet : R&D TOWER");
  assert.equal(coffrage.getCell(3, 1).value, "Type de document : COFFRAGE");
  assert.equal(
    coffrage.getCell(4, 1).value,
    "N° de projet : 25-0123   ·   Exporté le 09/12/2026 à 14:05   ·   1 zone, 1 document"
  );
  assert.equal(
    coffrage.getCell(5, 1).value,
    "Cases rouges à corriger : 1 date manquante, 1 indice avec plusieurs dates"
  );
  assert.equal(coffrage.getCell(5, 1).font.color.argb, "FFED1B2D");
  for (const rowNumber of [1, 2, 3, 4, 5]) {
    assert.ok(coffrage.merges.some(([top, left, bottom, right]) =>
      top === rowNumber && left === 1 && bottom === rowNumber && right === 2));
  }
  // Pas d'alerte : la ligne 5 reste un simple espace.
  assert.equal(ndc.getCell(5, 1).value, null);
  assert.equal(ndc.getRow(5).height, 6);
});

test("ligne d'en-tête bleu VINCI, bandeau de zone sur toute la largeur", () => {
  const workbook = buildListePlanWorkbook(createFakeExcelJs(), sampleModel(), { logos: [] });
  const [sheet] = workbook.worksheets;
  assert.deepEqual(sheet.rowValues(6, 5), ["N° Document", "Désignation", "0", "A", "B"]);
  assert.equal(sheet.getCell(6, 3).fill.fgColor.argb, "FF004990");
  assert.equal(sheet.getCell(6, 3).font.color.argb, "FFFFFFFF");
  assert.equal(sheet.getCell(7, 1).value, "Zone A");
  assert.equal(sheet.getCell(7, 1).fill.fgColor.argb, "FFE8F2FF");
  assert.ok(sheet.merges.some(([top, left, bottom, right]) =>
    top === 7 && left === 1 && bottom === 7 && right === 5));
  assert.deepEqual([1, 2, 3, 4, 5].map((col) => sheet.getColumn(col).width), [14, 52, 12, 12, 12]);
});

test("documents : dates au format jour, cases à corriger en rouge avec une note", () => {
  const workbook = buildListePlanWorkbook(createFakeExcelJs(), sampleModel(), { logos: [] });
  const [coffrage, ndc] = workbook.worksheets;
  const conflict = coffrage.getCell(8, 3);
  assert.equal(conflict.value, "15/01/2026\n20/01/2026");
  assert.equal(conflict.fill.fgColor.argb, "FFED1B2D");
  assert.equal(conflict.alignment.wrapText, true);
  assert.match(conflict.note, /Plusieurs dates/);
  assert.equal(coffrage.getRow(8).height, 30);
  const missing = coffrage.getCell(8, 4);
  assert.equal(missing.value, null);
  assert.equal(missing.fill.fgColor.argb, "FFED1B2D");
  assert.match(missing.note, /Date manquante/);
  const dated = coffrage.getCell(8, 5);
  assert.deepEqual(dated.value, utcDay(2026, 3, 1));
  assert.equal(dated.numFmt, "dd/mm/yyyy");
  assert.equal(dated.fill, undefined);
  assert.equal(ndc.getCell(7, 1).value, 2);
  assert.equal(ndc.getCell(7, 2).value, "R+1");
});

test("un tableau large passe en paysage", () => {
  const records = LISTE_PLAN_INDICES.slice(0, 9).map((indice) => row({
    NumeroDocument: "1",
    Designation: "RDC",
    Type_document: "COFFRAGE",
    Indice: indice,
    DateDiffusion: "2026-01-01",
  }));
  const workbook = buildListePlanWorkbook(createFakeExcelJs(), model(records), { logos: [] });
  assert.equal(workbook.worksheets[0].pageSetup.orientation, "landscape");
});

test("logos après N° et Désignation, au bord des colonnes, une image par logo pour tous les onglets", () => {
  const workbook = buildListePlanWorkbook(createFakeExcelJs(), sampleModel(), { logos: LOGOS });
  assert.equal(workbook.media.length, 3);
  const [coffrage, ndc] = workbook.worksheets;
  // Colonnes d'indice de 89 px : VINCI (133 px) en C, le bloc (121 px) en E, DRTO (42 px) en G.
  assert.deepEqual(coffrage.images.map((image) => [image.imageId, image.range.tl.col]), [
    [0, 2],
    [1, 4],
    [2, 6],
  ]);
  assert.deepEqual(coffrage.images[0].range.ext, { width: 133, height: 48 });
  assert.deepEqual(ndc.images.map((image) => image.imageId), [0, 1, 2]);
  // Le tableau COFFRAGE s'arrête en E : F et G, sous les logos, prennent la largeur des indices.
  assert.equal(coffrage.getColumn(6).width, 12);
  assert.equal(coffrage.getColumn(7).width, 12);
  assert.equal(coffrage.getColumn(8).width, undefined);
});

test("classeur sans les indices : deux colonnes, logos sur des colonnes de la largeur d'un indice", () => {
  const withoutIndices = model([
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Zone: "Zone A", Indice: "0", DateDiffusion: "2026-01-15" }),
    row({ NumeroDocument: "1", Designation: "RDC", Type_document: "COFFRAGE", Zone: "Zone A", Indice: "A", DateDiffusion: "2026-01-20" }),
  ], { includeIndices: false });
  const workbook = buildListePlanWorkbook(createFakeExcelJs(), withoutIndices, { logos: LOGOS });
  const [sheet] = workbook.worksheets;
  assert.deepEqual(sheet.rowValues(6, 2), ["N° Document", "Désignation"]);
  assert.equal(sheet.getCell(6, 3).value, null);
  assert.equal(sheet.getCell(7, 1).value, "Zone A");
  assert.ok(sheet.merges.some(([top, left, bottom, right]) =>
    top === 7 && left === 1 && bottom === 7 && right === 2));
  assert.equal(sheet.getCell(8, 1).value, 1);
  assert.equal(sheet.getCell(8, 2).value, "RDC");
  assert.equal(sheet.getCell(8, 3).value, null);
  assert.equal(sheet.getRow(5).height, 6);
  assert.equal(sheet.pageSetup.orientation, "portrait");
  // Mêmes places de logos qu'avec des colonnes d'indice : C, E, G ; C à G larges de 12.
  assert.deepEqual(sheet.images.map((image) => image.range.tl.col), [2, 4, 6]);
  assert.deepEqual([3, 4, 5, 6, 7].map((col) => sheet.getColumn(col).width), [12, 12, 12, 12, 12]);
  assert.equal(sheet.getColumn(8).width, undefined);
});

test("un logo illisible est laissé de côté sans décaler les autres", () => {
  const workbook = buildListePlanWorkbook(createFakeExcelJs(), sampleModel(), {
    logos: [LOGOS[0], { base64: "", width: 10, height: 10 }, LOGOS[2]],
  });
  const [sheet] = workbook.worksheets;
  assert.deepEqual(sheet.images.map((image) => image.range.tl.col), [2, 4]);
});

// --- Bouton -------------------------------------------------------------------------------

function fakeWindow(overrides = {}) {
  const projectByRecord = (record) => (typeof record.Nom_projet === "object"
    ? record.Nom_projet.details
    : record.Nom_projet);
  return {
    records: [
      row({ NumeroDocument: "1", Designation: "RDC", Type_document: "NDC" }),
      row({ Nom_projet: { id: 7, details: "HOTEL DIEU" }, NumeroDocument: "2", Designation: "R+1", Type_document: "NDC" }),
      row({ Nom_projet: "AUTRE", NumeroDocument: "9", Designation: "X", Type_document: "NDC" }),
    ],
    normalizeText: (value) => String(value ?? "").trim(),
    getRecordProjectName: projectByRecord,
    parsePlanningSyncDate: parseDate,
    GristServiceContext: {
      getCurrentProject: () => ({ name: "HOTEL DIEU", names: [], number: "25-0123" }),
      getState: () => ({ selectedService: "Structure" }),
    },
    ...overrides,
  };
}

function fakeDocument(elements = {}) {
  return { getElementById: (id) => elements[id] ?? null };
}

test("le bouton exporte le projet choisi, avec son numéro et le service affiché", () => {
  const result = collectListePlanExportModel({
    windowRef: fakeWindow(),
    documentRef: fakeDocument({ projectDropdown: { value: " HOTEL DIEU " } }),
    now: () => EXPORTED_AT,
  });
  assert.equal(result.projectName, "HOTEL DIEU");
  assert.equal(result.title, "Liste de plans Structure");
  assert.equal(result.documentCount, 2);
  assert.deepEqual(result.sheets[0].details[0], "N° de projet : 25-0123");
});

test("le numéro de projet du contexte n'est repris que s'il s'agit du même projet", () => {
  const windowRef = fakeWindow({
    GristServiceContext: {
      getCurrentProject: () => ({ name: "AUTRE", names: [], number: "99" }),
      getState: () => ({}),
    },
  });
  const result = collectListePlanExportModel({
    windowRef,
    documentRef: fakeDocument({ projectDropdown: { value: "HOTEL DIEU" } }),
    now: () => EXPORTED_AT,
  });
  assert.equal(result.title, "Liste de plans");
  assert.deepEqual(result.sheets[0].details, ["Exporté le 09/12/2026 à 14:05", "2 documents"]);
});

test("sans projet choisi ou avant le chargement de la page, l'export explique pourquoi", () => {
  assert.throws(() => collectListePlanExportModel({
    windowRef: fakeWindow(),
    documentRef: fakeDocument({ projectDropdown: { value: "" } }),
  }), /choisis d'abord un projet/);
  assert.throws(() => collectListePlanExportModel({
    windowRef: fakeWindow({ getRecordProjectName: undefined }),
    documentRef: fakeDocument({ projectDropdown: { value: "HOTEL DIEU" } }),
  }), /n'est pas prête/);
});

function fakeStatusElement() {
  const classes = new Set();
  return {
    textContent: "",
    classes,
    classList: {
      toggle(name, force) {
        if (force) classes.add(name);
        else classes.delete(name);
      },
    },
  };
}

test("message d'export : un succès s'efface, une erreur reste en rouge", () => {
  const element = fakeStatusElement();
  const timers = [];
  const setStatus = createListePlanStatus(element, {
    setTimeoutRef: (callback, delay) => {
      timers.push({ callback, delay });
      return timers.length;
    },
    clearTimeoutRef: () => {},
  });
  setStatus("Export Excel téléchargé : fichier.xlsx");
  assert.equal(element.textContent, "Export Excel téléchargé : fichier.xlsx");
  assert.equal(element.classes.has("is-error"), false);
  assert.equal(timers.length, 1);
  timers[0].callback();
  assert.equal(element.textContent, "");

  setStatus("Export Excel impossible : choisis d'abord un projet.");
  assert.equal(element.classes.has("is-error"), true);
  assert.equal(timers.length, 1);
});

test("le bouton est branché une seule fois, sur l'export de Planning Projet avec le classeur de la liste", () => {
  const button = { dataset: {} };
  const calls = [];
  const documentRef = fakeDocument({ "btn-export": button, exportStatus: fakeStatusElement() });
  const createAction = (options) => {
    calls.push(options);
    return { run: async () => {} };
  };
  assert.ok(bindListePlanExport({ windowRef: fakeWindow(), documentRef, createAction }));
  assert.equal(bindListePlanExport({ windowRef: fakeWindow(), documentRef, createAction }), null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].button, button);
  assert.equal(calls[0].buildWorkbook, buildListePlanWorkbook);
  assert.equal(typeof calls[0].collectModel, "function");
  assert.equal(typeof calls[0].chooseOptions, "function");
  assert.equal(typeof calls[0].setStatus, "function");
});

// Une fenêtre <dialog> réduite à ce que la fenêtre d'export utilise. Comme le vrai navigateur,
// close() sans valeur (Échap) laisse returnValue tel quel.
function fakeExportDialog() {
  const closeListeners = new Set();
  const cancelListeners = new Set();
  const radios = {
    with: { value: "with", focused: false, focus() { this.focused = true; } },
    without: { value: "without", focused: false, focus() { this.focused = true; } },
  };
  let checked = "with";
  const cancelButton = {
    addEventListener: (type, listener) => cancelListeners.add(listener),
    removeEventListener: (type, listener) => cancelListeners.delete(listener),
    click: () => [...cancelListeners].forEach((listener) => listener()),
  };
  return {
    open: false,
    returnValue: "",
    openCount: 0,
    radios,
    cancelButton,
    listenerCount: () => closeListeners.size + cancelListeners.size,
    showModal() {
      this.open = true;
      this.openCount += 1;
    },
    close(value) {
      if (!this.open) return;
      this.open = false;
      if (value !== undefined) this.returnValue = value;
      [...closeListeners].forEach((listener) => listener());
    },
    addEventListener: (type, listener) => {
      if (type === "close") closeListeners.add(listener);
    },
    removeEventListener: (type, listener) => {
      if (type === "close") closeListeners.delete(listener);
    },
    querySelector(selector) {
      if (selector === "#export-options-cancel") return cancelButton;
      if (selector === 'input[name="exportIndices"]:checked') return radios[checked];
      return null;
    },
    check(value) {
      checked = value;
    },
    // « Exporter » : bouton d'envoi du formulaire method="dialog", de valeur « export ».
    submit() {
      this.close("export");
    },
  };
}

test("fenêtre d'export : « Exporter » rend le choix coché, avec les indices par défaut", async () => {
  const dialog = fakeExportDialog();
  const first = askListePlanExportOptions(dialog);
  assert.equal(dialog.open, true);
  assert.equal(dialog.radios.with.focused, true);
  dialog.submit();
  assert.deepEqual(await first, { includeIndices: true });

  const second = askListePlanExportOptions(dialog);
  dialog.check("without");
  dialog.submit();
  assert.deepEqual(await second, { includeIndices: false });
  assert.equal(dialog.listenerCount(), 0);
});

test("fenêtre d'export : « Annuler » et Échap n'exportent rien, même après un export", async () => {
  const dialog = fakeExportDialog();
  const exported = askListePlanExportOptions(dialog);
  dialog.submit();
  await exported;

  const cancelled = askListePlanExportOptions(dialog);
  dialog.cancelButton.click();
  assert.equal(dialog.open, false);
  assert.equal(await cancelled, null);

  // Échap ferme sans valeur : celle du dernier export ne doit pas resservir.
  dialog.returnValue = "export";
  const escaped = askListePlanExportOptions(dialog);
  dialog.close();
  assert.equal(await escaped, null);
  assert.equal(dialog.listenerCount(), 0);
});

test("sans fenêtre utilisable, l'export garde les indices", async () => {
  assert.deepEqual(await askListePlanExportOptions(null), { includeIndices: true });
  assert.deepEqual(await askListePlanExportOptions({}), { includeIndices: true });
});

test("le bouton pose la question seulement si un projet est choisi, puis exporte selon la réponse", async () => {
  const projectDropdown = { value: "HOTEL DIEU" };
  const exportDialog = { id: "dlg-export-options" };
  const documentRef = fakeDocument({
    "btn-export": { dataset: {} },
    exportStatus: fakeStatusElement(),
    "dlg-export-options": exportDialog,
    projectDropdown,
  });
  const asked = [];
  let options;
  bindListePlanExport({
    windowRef: fakeWindow(),
    documentRef,
    createAction: (received) => {
      options = received;
      return { run: async () => {} };
    },
    askOptions: async (dialog) => {
      asked.push(dialog);
      return { includeIndices: false };
    },
  });
  assert.deepEqual(await options.chooseOptions(), { includeIndices: false });
  assert.deepEqual(asked, [exportDialog]);

  const withoutIndices = await options.collectModel({ includeIndices: false });
  assert.deepEqual(headers(withoutIndices.sheets[0]), ["N° Document", "Désignation"]);
  const withIndices = await options.collectModel({});
  assert.deepEqual(headers(withIndices.sheets[0]), ["N° Document", "Désignation", "0"]);

  // Sans projet : pas de question, l'export dit tout de suite pourquoi il ne part pas.
  projectDropdown.value = " ";
  assert.deepEqual(await options.chooseOptions(), {});
  assert.equal(asked.length, 1);
  await assert.rejects(options.collectModel({}), /choisis d'abord un projet/);
});

// --- Page ---------------------------------------------------------------------------------

test("la page porte le bouton « Exporter » à côté d'« Imprimer » et charge le module", () => {
  const html = readFileSync(path.join(widgetDir, "index.html"), "utf8");
  const toolbar = html.slice(html.indexOf('<div class="sticky-container">'), html.indexOf('<div id="plans-output">'));
  const button = /<button\s+id="btn-export"[\s\S]*?>Exporter<\/button>/.exec(toolbar);
  assert.ok(button, "bouton #btn-export absent de la barre du haut");
  assert.match(button[0], /type="button"/);
  // Lecture seule : l'export reste actif (grist-service-context.js épargne cet attribut).
  assert.match(button[0], /data-service-context-navigation/);
  assert.ok(toolbar.indexOf('id="btn-print"') < toolbar.indexOf('id="btn-export"'));
  assert.match(toolbar, /<span id="exportStatus" class="export-status" aria-live="polite"><\/span>/);
  assert.match(html, /<script type="module" src="listePlanExportButton\.js"><\/script>/);
});

test("la page porte la fenêtre d'export : avec / sans les indices, « Exporter » valide", () => {
  const html = readFileSync(path.join(widgetDir, "index.html"), "utf8");
  const match = /<dialog id="dlg-export-options"[\s\S]*?<\/dialog>/.exec(html);
  assert.ok(match, "fenêtre #dlg-export-options absente");
  const dialog = match[0];
  assert.match(dialog, /<form method="dialog"/);
  const radios = [...dialog.matchAll(/<input type="radio" name="exportIndices" value="(\w+)"( checked)?>/g)]
    .map(([, value, checked]) => `${value}${checked ? "*" : ""}`);
  assert.deepEqual(radios, ["with*", "without"]);
  // Le seul bouton d'envoi est « Exporter » : Entrée exporte, « Annuler » ne fait que fermer.
  const submits = [...dialog.matchAll(/<button type="submit"[^>]*>([^<]+)<\/button>/g)].map((m) => m[0]);
  assert.equal(submits.length, 1);
  assert.match(submits[0], /id="export-options-confirm" value="export">Exporter</);
  assert.match(dialog, /<button type="button" id="export-options-cancel" class="cancel-button">Annuler<\/button>/);
});

test("le module de Planning Projet réutilisé existe à l'adresse importée", () => {
  const source = readFileSync(path.join(widgetDir, "listePlanExportButton.js"), "utf8");
  const match = /from "(\.\.\/Planning Projet\/[^"]+)"/.exec(source);
  assert.ok(match);
  assert.ok(existsSync(path.join(widgetDir, match[1])));
});

test("la barre du haut compte six colonnes et le bouton reprend le style d'« Imprimer »", () => {
  const css = readFileSync(path.join(widgetDir, "style.css"), "utf8");
  assert.match(css, /grid-template-columns: 285px 350px 350px auto auto auto;/);
  assert.match(css, /grid-template-columns: minmax\(220px, 1fr\) minmax\(260px, 1\.2fr\) minmax\(260px, 1\.2fr\) auto auto auto;/);
  assert.match(css, /#btn-print,\n#btn-export \{\n  height: 38px;/);
});
