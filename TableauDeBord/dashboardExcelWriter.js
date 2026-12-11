// Classeur Excel du tableau de bord, construit avec ExcelJS (passé en paramètre : chargé par CDN
// dans le widget, imité dans les tests). Il reçoit le modèle de dashboardExport.js et ne lit rien
// d'autre. Même mise en page que les exports du planning et de la liste de plans
// (Planning Projet/…/planningExcelWriter.js, ListeDePlan/listePlanExcelWriter.js) :
//
//   1   Tableau de bord Structure                             [logos]
//   2   Utilisation des fonctions par projet
//   3   Exporté le … · n projets · barème des notes
//   4   (espace)
//   5   N° projet | Projet | Données d'entrée | Planning … | Budget | Prévisionnel   ← les fonctions
//   6             |        | Note | Références… | Note | Indices | …               ← leurs colonnes
//   7+  une ligne par projet
//
// Les lignes 5 et 6 sont figées et répétées à l'impression. Pas de plan Excel (lignes
// repliables) : ExcelJS 4.4.0 l'écrit dans un ordre qu'Excel refuse avec l'ajustement à la page.

export const DASHBOARD_EXCEL_LAYOUT = Object.freeze({
  titleRow: 1,
  subtitleRow: 2,
  detailsRow: 3,
  spacerRow: 4,
  groupRow: 5,
  headerRow: 6,
  firstDataRow: 7,
  // Le titre, le sous-titre et les détails occupent les colonnes A à F ; les logos se rangent après.
  textBlockLastColumn: 6,
  // N° projet et Projet restent visibles quand la feuille défile sur le côté.
  frozenColumns: 2,
  logoHeightPx: 48,
  logoGapPx: 8,
});

// Les six paliers de couleur d'une case, de 0/5 à 5/5 : mêmes valeurs que style.css
// (.is-level-0 … .is-level-5), au format ARGB d'Excel. Un test vérifie qu'elles ne divergent pas.
export const DASHBOARD_LEVEL_COLORS = Object.freeze([
  { fill: "FFF0A096", text: "FF74100A" },
  { fill: "FFF8BB88", text: "FF782C04" },
  { fill: "FFFED57C", text: "FF673C00" },
  { fill: "FFE4EB86", text: "FF464B00" },
  { fill: "FFC6E9AD", text: "FF22500E" },
  { fill: "FF9FDEB6", text: "FF074A2A" },
].map((colors) => Object.freeze(colors)));

// Couleurs des exports du planning et de la liste de plans (bleu VINCI, textes, bordures).
const COLORS = Object.freeze({
  vinciBlue: "FF004990",
  white: "FFFFFFFF",
  text: "FF1F2937",
  muted: "FF595959",
  border: "FFD9D9D9",
  headerBorder: "FF7F9CC0",
});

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

function writeTextBlock(sheet, model) {
  const { titleRow, subtitleRow, detailsRow, spacerRow, textBlockLastColumn } = DASHBOARD_EXCEL_LAYOUT;
  const lines = [
    {
      row: titleRow,
      value: model.title,
      height: 28,
      font: { bold: true, size: 16, color: { argb: COLORS.vinciBlue } },
    },
    {
      row: subtitleRow,
      value: model.subtitle,
      height: 20,
      font: { bold: true, size: 12, color: { argb: COLORS.text } },
    },
    {
      row: detailsRow,
      value: model.details.join("   ·   "),
      height: 16,
      font: { size: 10, color: { argb: COLORS.muted } },
    },
  ];
  lines.forEach(({ row, value, height, font }) => {
    sheet.mergeCells(row, 1, row, textBlockLastColumn);
    const cell = sheet.getCell(row, 1);
    cell.value = value;
    cell.font = font;
    cell.alignment = { horizontal: "left", vertical: "middle" };
    sheet.getRow(row).height = height;
  });
  sheet.getRow(spacerRow).height = 6;
}

function styleHeaderCell(cell, horizontal) {
  cell.font = { bold: true, color: { argb: COLORS.white } };
  cell.fill = solidFill(COLORS.vinciBlue);
  cell.alignment = { horizontal, vertical: "middle", wrapText: true };
  cell.border = thinBorder(COLORS.headerBorder);
}

// Deux lignes d'en-tête : le nom de la fonction au-dessus de ses colonnes. Une colonne sans
// fonction (le projet) occupe les deux lignes.
function writeHeaderRows(sheet, model) {
  const { groupRow, headerRow } = DASHBOARD_EXCEL_LAYOUT;
  sheet.getRow(groupRow).height = 22;
  sheet.getRow(headerRow).height = 30;

  model.columns.forEach((column, index) => {
    const col = index + 1;
    styleHeaderCell(sheet.getCell(groupRow, col), "center");
    styleHeaderCell(sheet.getCell(headerRow, col), column.align);
    if (column.group) {
      sheet.getCell(headerRow, col).value = column.header;
      return;
    }
    sheet.mergeCells(groupRow, col, headerRow, col);
    const cell = sheet.getCell(groupRow, col);
    cell.value = column.header;
    cell.alignment = { horizontal: column.align, vertical: "middle", wrapText: true };
  });

  model.groups.forEach((group) => {
    if (group.lastColumn > group.firstColumn) {
      sheet.mergeCells(groupRow, group.firstColumn, groupRow, group.lastColumn);
    }
    const cell = sheet.getCell(groupRow, group.firstColumn);
    cell.value = group.header;
    if (group.note) cell.note = group.note;
  });
}

function writeProjectRow(sheet, rowNumber, entry, model) {
  model.columns.forEach((column, index) => {
    const source = entry.cells[index] || { value: null };
    const cell = sheet.getCell(rowNumber, index + 1);
    cell.value = source.value ?? null;
    cell.border = thinBorder(COLORS.border);
    cell.alignment = {
      horizontal: column.align,
      vertical: "middle",
      // Un nom de projet long passe à la ligne plutôt que d'être coupé par la case voisine.
      wrapText: column.kind === "text",
    };

    const level = DASHBOARD_LEVEL_COLORS[source.level];
    const color = { argb: level ? level.text : COLORS.text };
    if (level) cell.fill = solidFill(level.fill);
    if (column.kind === "note") {
      // La note reste un nombre (tri, filtre, moyenne) et s'affiche « 4/5 ».
      cell.numFmt = `0"/${model.noteMax}"`;
      cell.font = { bold: true, size: 12, color };
    } else if (column.kind === "text") {
      cell.font = { bold: true, color };
    } else {
      cell.font = { color };
    }
  });
}

// Les logos se rangent de gauche à droite après le bloc de texte, chacun au bord d'une colonne
// (ExcelJS place mal un décalage à l'intérieur d'une colonne de largeur personnalisée). Un logo
// qui dépasserait la largeur du tableau est laissé de côté.
function placeLogos(workbook, sheet, columns, logos) {
  const { textBlockLastColumn, logoHeightPx, logoGapPx } = DASHBOARD_EXCEL_LAYOUT;
  const lefts = [];
  let total = 0;
  columns.forEach((column) => {
    lefts.push(total);
    total += columnPixelWidth(column.width);
  });

  let cursor = lefts[textBlockLastColumn] ?? total;
  (Array.isArray(logos) ? logos : []).forEach((logo) => {
    if (!logo?.base64 || !(logo.width > 0) || !(logo.height > 0)) return;
    const width = Math.round(logoHeightPx * logo.width / logo.height);
    const col = lefts.findIndex((left, index) => index >= textBlockLastColumn && left >= cursor);
    if (col < 0 || lefts[col] + width > total) return;
    const imageId = workbook.addImage({ base64: logo.base64, extension: logo.extension });
    sheet.addImage(imageId, {
      tl: { col, row: 0.15 },
      ext: { width, height: logoHeightPx },
      editAs: "oneCell",
    });
    cursor = lefts[col] + width + logoGapPx;
  });
}

export function buildDashboardWorkbook(ExcelJS, model, { logos = [] } = {}) {
  const { groupRow, headerRow, firstDataRow, frozenColumns } = DASHBOARD_EXCEL_LAYOUT;
  const columns = model.columns;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Tableau de bord";
  workbook.created = model.exportedAt;

  const footerSubtitle = escapeHeaderFooterText(model.subtitle);
  const footerTitle = escapeHeaderFooterText(model.title);
  const sheet = workbook.addWorksheet(model.sheetName, {
    views: [{ state: "frozen", xSplit: frozenColumns, ySplit: headerRow, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `${groupRow}:${headerRow}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
    },
    headerFooter: {
      oddFooter: `&L${footerSubtitle}&C${footerTitle}&RPage &P / &N`,
    },
  });

  columns.forEach((column, index) => {
    sheet.getColumn(index + 1).width = column.width;
  });

  writeTextBlock(sheet, model);
  writeHeaderRows(sheet, model);
  model.rows.forEach((entry, index) => {
    writeProjectRow(sheet, firstDataRow + index, entry, model);
  });

  placeLogos(workbook, sheet, columns, logos);
  return workbook;
}
