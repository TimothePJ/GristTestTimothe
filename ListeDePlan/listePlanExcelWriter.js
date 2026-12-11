// Classeur Excel de la liste de plans, construit avec ExcelJS (passé en paramètre : chargé par CDN
// dans le widget, imité dans les tests). Il reçoit le modèle de listePlanExport.js et ne lit rien
// d'autre. Même mise en page que l'export du planning (Planning Projet/…/planningExcelWriter.js),
// un onglet par type de document :
//
//   1   Liste de plans Structure                             [logos]
//   2   Projet : …
//   3   Type de document : COFFRAGE
//   4   N° de projet · Exporté le … · n zones, n documents
//   5   (espace, ou les cases rouges à corriger)
//   6   N° Document | Désignation | 0 | A | B …          ← figée, répétée à l'impression
//   7+  bandeau de zone, puis ses documents

export const LISTE_PLAN_EXCEL_LAYOUT = Object.freeze({
  titleRow: 1,
  projectRow: 2,
  typeRow: 3,
  detailsRow: 4,
  alertRow: 5,
  headerRow: 6,
  firstDataRow: 7,
  // Le texte occupe N° Document et Désignation ; les logos se rangent après.
  textBlockLastColumn: 2,
  frozenColumns: 2,
  logoHeightPx: 48,
  logoGapPx: 8,
  // Largeur des colonnes vides qui portent les logos : celle d'une colonne d'indice, même dans
  // un export sans les indices.
  logoColumnWidth: 12,
  // Au-delà, le tableau passe en paysage (largeur des colonnes en pixels).
  portraitMaxWidthPx: 900,
});

// Couleurs de l'export du planning (bleu VINCI, bandeaux de zone) et rouge des cases à corriger
// de l'écran (affichage.css : .missing-date-error, .multi-date-error), au format ARGB d'Excel.
const COLORS = Object.freeze({
  vinciBlue: "FF004990",
  white: "FFFFFFFF",
  text: "FF1F2937",
  muted: "FF595959",
  border: "FFD9D9D9",
  headerBorder: "FF7F9CC0",
  zoneFill: "FFE8F2FF",
  zoneText: "FF1D4F91",
  zoneBorder: "FFC6DBFF",
  alert: "FFED1B2D",
});

const DATE_FORMAT = "dd/mm/yyyy";

function solidFill(argb) {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function thinBorder(argb) {
  const side = { style: "thin", color: { argb } };
  return { top: side, left: side, bottom: side, right: side };
}

// Largeur d'une colonne Excel en pixels (police par défaut, chiffre de 7 px).
function columnPixelWidth(width) {
  return Math.trunc(width * 7 + 5);
}

// « & » introduit un code de mise en page dans les en-têtes et pieds de page Excel.
function escapeHeaderFooterText(text) {
  return String(text ?? "").replace(/&/g, "&&");
}

function writeTextBlock(sheet, model, sheetModel) {
  const {
    titleRow, projectRow, typeRow, detailsRow, alertRow, textBlockLastColumn,
  } = LISTE_PLAN_EXCEL_LAYOUT;
  const lines = [
    {
      row: titleRow,
      value: model.title,
      height: 28,
      font: { bold: true, size: 16, color: { argb: COLORS.vinciBlue } },
    },
    {
      row: projectRow,
      value: model.projectName ? `Projet : ${model.projectName}` : "Projet",
      height: 20,
      font: { bold: true, size: 12, color: { argb: COLORS.text } },
    },
    {
      row: typeRow,
      value: `Type de document : ${sheetModel.typeLabel}`,
      height: 20,
      font: { bold: true, size: 12, color: { argb: COLORS.vinciBlue } },
    },
    {
      row: detailsRow,
      value: (sheetModel.details || []).join("   ·   "),
      height: 16,
      font: { size: 10, color: { argb: COLORS.muted } },
    },
  ];
  if (sheetModel.alert) {
    lines.push({
      row: alertRow,
      value: sheetModel.alert,
      height: 18,
      font: { bold: true, size: 10, color: { argb: COLORS.alert } },
    });
  } else {
    sheet.getRow(alertRow).height = 6;
  }
  lines.forEach(({ row, value, height, font }) => {
    sheet.mergeCells(row, 1, row, textBlockLastColumn);
    const cell = sheet.getCell(row, 1);
    cell.value = value;
    cell.font = font;
    cell.alignment = { horizontal: "left", vertical: "middle" };
    sheet.getRow(row).height = height;
  });
}

function writeHeaderRow(sheet, columns) {
  const { headerRow } = LISTE_PLAN_EXCEL_LAYOUT;
  sheet.getRow(headerRow).height = 30;
  columns.forEach((column, index) => {
    const cell = sheet.getCell(headerRow, index + 1);
    cell.value = column.header;
    cell.font = { bold: true, color: { argb: COLORS.white } };
    cell.fill = solidFill(COLORS.vinciBlue);
    cell.alignment = { horizontal: column.align, vertical: "middle", wrapText: true };
    cell.border = thinBorder(COLORS.headerBorder);
  });
}

function writeZoneRow(sheet, rowNumber, entry, columnCount) {
  const zoneSide = { style: "thin", color: { argb: COLORS.zoneBorder } };
  for (let col = 1; col <= columnCount; col += 1) {
    const cell = sheet.getCell(rowNumber, col);
    cell.fill = solidFill(COLORS.zoneFill);
    cell.border = { top: zoneSide, bottom: zoneSide };
  }
  sheet.mergeCells(rowNumber, 1, rowNumber, columnCount);
  const cell = sheet.getCell(rowNumber, 1);
  cell.value = entry.label;
  cell.font = { bold: true, size: 11, color: { argb: COLORS.zoneText } };
  cell.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
  sheet.getRow(rowNumber).height = 20;
}

function writeDocumentRow(sheet, rowNumber, entry, columns) {
  let lineCount = 1;
  columns.forEach((column, index) => {
    const source = entry.cells[index] || { value: null };
    const cell = sheet.getCell(rowNumber, index + 1);
    cell.value = source.value ?? null;
    if (source.note) cell.note = source.note;
    if (column.kind === "date") cell.numFmt = DATE_FORMAT;
    cell.border = thinBorder(COLORS.border);
    cell.alignment = { horizontal: column.align, vertical: "middle" };
    cell.font = { color: { argb: COLORS.text } };
    if (source.state === "missing" || source.state === "conflict") {
      cell.fill = solidFill(COLORS.alert);
      cell.font = { bold: true, color: { argb: COLORS.white } };
    }
    if (source.state === "conflict") {
      cell.alignment = { horizontal: column.align, vertical: "middle", wrapText: true };
      lineCount = Math.max(lineCount, source.lineCount || 1);
    }
  });
  if (lineCount > 1) sheet.getRow(rowNumber).height = 15 * lineCount;
}

// Les logos se rangent de gauche à droite après le texte, chacun au bord d'une colonne (ExcelJS
// place mal un décalage à l'intérieur d'une colonne de largeur personnalisée). Un tableau étroit
// (peu d'indices) reçoit des colonnes vides de la largeur des indices pour les porter.
function placeLogos(workbook, sheet, columns, logos, imageIds) {
  const {
    textBlockLastColumn, logoHeightPx, logoGapPx, logoColumnWidth: fallbackWidth,
  } = LISTE_PLAN_EXCEL_LAYOUT;
  const widthOf = (index) => columns[index]?.width ?? fallbackWidth;

  let cursor = 0;
  let col = textBlockLastColumn; // index 0 de la colonne C
  let left = 0;
  let logosRight = 0;
  (Array.isArray(logos) ? logos : []).forEach((logo, logoIndex) => {
    if (!logo?.base64 || !(logo.width > 0) || !(logo.height > 0)) return;
    while (left < cursor) {
      left += columnPixelWidth(widthOf(col));
      col += 1;
    }
    const width = Math.round(logoHeightPx * logo.width / logo.height);
    if (!imageIds.has(logoIndex)) {
      imageIds.set(logoIndex, workbook.addImage({ base64: logo.base64, extension: logo.extension }));
    }
    sheet.addImage(imageIds.get(logoIndex), {
      tl: { col, row: 0.15 },
      ext: { width, height: logoHeightPx },
      editAs: "oneCell",
    });
    logosRight = left + width;
    cursor = logosRight + logoGapPx;
  });

  // Les colonnes vides sous les logos prennent une largeur connue, celle du calcul.
  while (left < logosRight) {
    left += columnPixelWidth(widthOf(col));
    col += 1;
  }
  for (let index = columns.length; index < col; index += 1) {
    sheet.getColumn(index + 1).width = fallbackWidth;
  }
}

function addSheet(workbook, model, sheetModel, logos, imageIds) {
  const { headerRow, firstDataRow, frozenColumns, portraitMaxWidthPx } = LISTE_PLAN_EXCEL_LAYOUT;
  const columns = sheetModel.columns;
  const tableWidthPx = columns.reduce((total, column) => total + columnPixelWidth(column.width), 0);

  const footerProject = escapeHeaderFooterText(model.projectName);
  const footerTitle = escapeHeaderFooterText(`${model.title} — ${sheetModel.typeLabel}`);
  const sheet = workbook.addWorksheet(sheetModel.name, {
    views: [{ state: "frozen", xSplit: frozenColumns, ySplit: headerRow, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: tableWidthPx > portraitMaxWidthPx ? "landscape" : "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `${headerRow}:${headerRow}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
    },
    // Pas de code de taille de police (« &8 ») : un nom de projet commençant par un chiffre
    // serait lu comme une taille.
    headerFooter: {
      oddFooter: `&L${footerProject}&C${footerTitle}&RPage &P / &N`,
    },
  });

  columns.forEach((column, index) => {
    sheet.getColumn(index + 1).width = column.width;
  });

  writeTextBlock(sheet, model, sheetModel);
  writeHeaderRow(sheet, columns);

  sheetModel.rows.forEach((entry, index) => {
    const rowNumber = firstDataRow + index;
    if (entry.kind === "zone") writeZoneRow(sheet, rowNumber, entry, columns.length);
    else writeDocumentRow(sheet, rowNumber, entry, columns);
  });

  placeLogos(workbook, sheet, columns, logos, imageIds);
  return sheet;
}

export function buildListePlanWorkbook(ExcelJS, model, { logos = [] } = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Liste de plans";
  workbook.created = model.exportedAt;
  // Une image par logo dans le classeur, posée sur chaque onglet.
  const imageIds = new Map();
  model.sheets.forEach((sheetModel) => {
    addSheet(workbook, model, sheetModel, logos, imageIds);
  });
  return workbook;
}
