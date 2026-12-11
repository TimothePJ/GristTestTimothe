// Export Excel de la liste de plans : transforme les lignes ListePlan d'un projet en un modèle
// de classeur — un onglet par type de document, chacun avec ses bandeaux de zone, ses documents
// et une colonne par indice (sauf si l'on exporte sans les indices), comme les tableaux de
// l'écran (affichage.js). Module pur : aucune
// dépendance au DOM ni à ExcelJS ; listePlanExcelWriter.js en fait le classeur.

// Mêmes valeurs qu'affichage.js (INDICES, PREV_INDICE_VALUE, PREV_INDICE_LABEL) ; un test vérifie
// qu'elles ne divergent pas.
export const LISTE_PLAN_INDICES = Object.freeze(["0", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]);
export const PREV_INDICE_VALUE = "Prev 0";
export const PREV_INDICE_LABEL = "0 Prev";

// Mêmes libellés que l'en-tête des tableaux de l'écran.
export const LISTE_PLAN_DOCUMENT_COLUMNS = Object.freeze([
  { key: "numero", header: "N° Document", kind: "code", width: 14, align: "left" },
  { key: "designation", header: "Désignation", kind: "text", width: 52, align: "left" },
].map((column) => Object.freeze(column)));

export const LISTE_PLAN_INDICE_COLUMN_WIDTH = 12;

// Même lecture qu'affichage.js (normalizeText) : une colonne Référence arrive en objet.
function toText(value) {
  if (value == null) return "";
  if (typeof value === "object") {
    for (const key of ["details", "display", "label", "name"]) {
      if (typeof value[key] === "string") return value[key].trim();
    }
  }
  return String(value).trim();
}

function identityText(value) {
  return toText(value).replace(/\s+/g, " ").toLocaleLowerCase("fr");
}

function normalizeIndice(value) {
  return toText(value).toUpperCase();
}

function isPrevIndice(value) {
  return normalizeIndice(value) === normalizeIndice(PREV_INDICE_VALUE);
}

// Même tri que l'écran (compareNormalizedText) : ordre français, nombres compris.
function compareText(left, right, { blankLast = false } = {}) {
  const a = toText(left);
  const b = toText(right);
  if (blankLast && !a && b) return 1;
  if (blankLast && a && !b) return -1;
  return a.localeCompare(b, "fr", { sensitivity: "base", numeric: true });
}

// N° Document : un entier simple devient un nombre (Excel ne signale pas de « nombre stocké en
// texte ») ; un zéro de tête ou une lettre gardent le texte tel quel.
function toCodeValue(value) {
  const text = toText(value);
  if (!text) return null;
  return /^(?:0|[1-9]\d{0,14})$/.test(text) ? Number(text) : text;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatFrenchDate(date) {
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function formatIsoDay(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function plural(count, singular, pluralForm) {
  return `${count} ${count > 1 ? pluralForm : singular}`;
}

// Nom de fichier lisible sous Windows : « / \ : | » deviennent un tiret, « * ? " < > » et les
// caractères de contrôle disparaissent.
function cleanFileNamePart(value) {
  return toText(value)
    .replace(/[\\/:|]/g, "-")
    .replace(/[*?"<>]|\p{Cc}/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
}

// Nom d'onglet Excel : 31 caractères au plus, sans « \ / ? * [ ] : », sans apostrophe au bord,
// unique sans tenir compte de la casse ; « History » est réservé par Excel.
function cleanSheetName(value) {
  const cleaned = toText(value)
    .replace(/[\\/?*[\]:]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^'+|'+$/g, "")
    .trim();
  return (cleaned || "Sans type").slice(0, 31).trim();
}

function uniqueSheetName(base, takenKeys) {
  let name = base;
  let counter = 2;
  while (takenKeys.has(name.toLocaleLowerCase("fr")) || name.toLocaleLowerCase("fr") === "history") {
    const suffix = ` (${counter})`;
    name = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
    counter += 1;
  }
  takenKeys.add(name.toLocaleLowerCase("fr"));
  return name;
}

// Un document de l'écran : même N°, désignation, type, zone et service (renderPlanTableSection).
function groupDocuments(rows) {
  const documents = new Map();
  rows.forEach((row) => {
    const zone = toText(row?.Zone);
    const key = [
      row?.NumeroDocument,
      row?.Designation,
      row?.Type_document,
      zone,
      row?.Service,
    ].map(identityText).join("___");
    if (!documents.has(key)) {
      documents.set(key, {
        numero: row?.NumeroDocument,
        designation: row?.Designation,
        zone,
        lignes: new Map(),
      });
    }
    const indiceKey = isPrevIndice(row?.Indice) ? PREV_INDICE_VALUE : normalizeIndice(row?.Indice);
    if (!indiceKey) return;
    const lignes = documents.get(key).lignes;
    if (!lignes.has(indiceKey)) lignes.set(indiceKey, []);
    lignes.get(indiceKey).push(row);
  });
  return [...documents.values()];
}

// Colonnes d'indice d'un onglet : de « 0 » au dernier indice utilisé par un document du type,
// comme l'écran, sans la colonne vide de saisie qui suit ; « 0 Prev » seulement s'il sert.
function indicesForDocuments(documents) {
  let lastIndex = 0;
  let hasPrev = false;
  documents.forEach((doc) => {
    doc.lignes.forEach((lines, indice) => {
      if (!lines.length) return;
      if (indice === PREV_INDICE_VALUE) {
        hasPrev = true;
        return;
      }
      lastIndex = Math.max(lastIndex, LISTE_PLAN_INDICES.indexOf(indice));
    });
  });
  return [
    ...(hasPrev ? [PREV_INDICE_VALUE] : []),
    ...LISTE_PLAN_INDICES.slice(0, lastIndex + 1),
  ];
}

// Même alerte que l'écran : une case vide avant le dernier indice renseigné du document.
function missingIndicesOf(doc) {
  const positions = [...doc.lignes.entries()]
    .filter(([, lines]) => lines.length > 0)
    .map(([indice]) => LISTE_PLAN_INDICES.indexOf(indice))
    .filter((index) => index >= 0);
  if (!positions.length) return new Set();
  const last = Math.max(...positions);
  const missing = new Set();
  for (let index = 0; index < last; index += 1) {
    const indice = LISTE_PLAN_INDICES[index];
    if (!(doc.lignes.get(indice)?.length > 0)) missing.add(indice);
  }
  return missing;
}

function buildIndiceCell(lines, isMissing, toCalendarDate) {
  if (lines.length > 1) {
    const dates = lines.map((line) => {
      const date = toCalendarDate(line?.DateDiffusion);
      return date ? formatFrenchDate(date) : "(sans date)";
    });
    return {
      value: dates.join("\n"),
      state: "conflict",
      lineCount: dates.length,
      note: "Plusieurs dates pour cet indice : à corriger dans la liste de plans.",
    };
  }
  if (lines.length === 1) {
    const date = toCalendarDate(lines[0]?.DateDiffusion);
    return { value: date ? new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) : null };
  }
  if (isMissing) {
    return {
      value: null,
      state: "missing",
      note: "Date manquante : un indice plus récent est renseigné.",
    };
  }
  return { value: null };
}

function compareDocuments(left, right) {
  return compareText(left.numero, right.numero)
    || compareText(left.designation, right.designation)
    || compareText(left.zone, right.zone, { blankLast: true });
}

function buildDocumentRow(doc, indices, toCalendarDate, counters) {
  const missing = missingIndicesOf(doc);
  const indiceCells = indices.map((indice) => {
    const cell = buildIndiceCell(doc.lignes.get(indice) || [], missing.has(indice), toCalendarDate);
    if (cell.state === "missing") counters.missing += 1;
    if (cell.state === "conflict") counters.conflict += 1;
    return cell;
  });
  return {
    kind: "document",
    cells: [
      { value: toCodeValue(doc.numero) },
      { value: toText(doc.designation) || null },
      ...indiceCells,
    ],
  };
}

// Sans les indices, l'onglet ne garde que N° et Désignation : plus de dates, donc plus de case
// rouge ni d'alerte.
function buildSheet(typeLabel, rows, toCalendarDate, takenSheetNames, includeIndices) {
  const documents = groupDocuments(rows);
  const indices = includeIndices ? indicesForDocuments(documents) : [];
  const columns = [
    ...LISTE_PLAN_DOCUMENT_COLUMNS,
    ...indices.map((indice) => Object.freeze({
      key: `indice:${indice}`,
      header: indice === PREV_INDICE_VALUE ? PREV_INDICE_LABEL : indice,
      kind: "date",
      width: LISTE_PLAN_INDICE_COLUMN_WIDTH,
      align: "center",
    })),
  ];

  const counters = { missing: 0, conflict: 0 };
  const sheetRows = [];
  let zoneCount = 0;
  const hasNamedZone = documents.some((doc) => doc.zone);
  if (hasNamedZone) {
    const zones = [...new Set(documents.map((doc) => doc.zone))]
      .sort((left, right) => compareText(left, right, { blankLast: true }));
    zones.forEach((zone) => {
      zoneCount += 1;
      sheetRows.push({ kind: "zone", label: zone || "Sans zone" });
      documents
        .filter((doc) => doc.zone === zone)
        .sort(compareDocuments)
        .forEach((doc) => sheetRows.push(buildDocumentRow(doc, indices, toCalendarDate, counters)));
    });
  } else {
    [...documents]
      .sort(compareDocuments)
      .forEach((doc) => sheetRows.push(buildDocumentRow(doc, indices, toCalendarDate, counters)));
  }

  return {
    name: uniqueSheetName(cleanSheetName(typeLabel), takenSheetNames),
    typeLabel,
    columns,
    rows: sheetRows,
    documentCount: documents.length,
    zoneCount,
    missingCount: counters.missing,
    conflictCount: counters.conflict,
  };
}

export function buildListePlanExportModel({
  records = [],
  projectName = "",
  projectNumber = "",
  serviceName = "",
  parseDate,
  exportedAt = new Date(),
  includeIndices = true,
} = {}) {
  if (typeof parseDate !== "function") {
    throw new Error("la lecture des dates est indisponible.");
  }
  const rowsByType = new Map();
  (Array.isArray(records) ? records : []).forEach((record) => {
    const type = toText(record?.Type_document);
    if (!type) return;
    if (!rowsByType.has(type)) rowsByType.set(type, []);
    rowsByType.get(type).push(record);
  });
  if (!rowsByType.size) {
    throw new Error("aucun plan à exporter pour ce projet.");
  }

  const takenSheetNames = new Set();
  const sheets = [...rowsByType.keys()]
    .sort((left, right) => compareText(left, right))
    .map((type) => buildSheet(type, rowsByType.get(type), parseDate, takenSheetNames, includeIndices !== false));

  const service = toText(serviceName);
  const title = service ? `Liste de plans ${service}` : "Liste de plans";
  const project = toText(projectName);
  const number = toText(projectNumber);
  const time = `${pad2(exportedAt.getHours())}:${pad2(exportedAt.getMinutes())}`;
  const fileName = [title, project, formatIsoDay(exportedAt)]
    .map(cleanFileNamePart)
    .filter(Boolean)
    .join(" - ");

  sheets.forEach((sheet) => {
    sheet.details = [
      ...(number ? [`N° de projet : ${number}`] : []),
      `Exporté le ${formatFrenchDate(exportedAt)} à ${time}`,
      [
        ...(sheet.zoneCount ? [plural(sheet.zoneCount, "zone", "zones")] : []),
        plural(sheet.documentCount, "document", "documents"),
      ].join(", "),
    ];
    const alerts = [
      ...(sheet.missingCount ? [plural(sheet.missingCount, "date manquante", "dates manquantes")] : []),
      ...(sheet.conflictCount
        ? [plural(sheet.conflictCount, "indice avec plusieurs dates", "indices avec plusieurs dates")]
        : []),
    ];
    sheet.alert = alerts.length ? `Cases rouges à corriger : ${alerts.join(", ")}` : "";
  });

  return {
    title,
    projectName: project,
    fileName: `${fileName}.xlsx`,
    exportedAt,
    sheets,
    documentCount: sheets.reduce((total, sheet) => total + sheet.documentCount, 0),
  };
}
