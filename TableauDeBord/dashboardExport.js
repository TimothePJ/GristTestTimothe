// Export Excel du tableau de bord : transforme les lignes de l'écran (buildDashboardRows de
// dashboard-core.js) en un modèle de feuille — en-tête du fichier, colonnes regroupées par
// fonction, une ligne par projet. Module pur : aucune dépendance au DOM ni à ExcelJS ;
// dashboardExcelWriter.js en fait le classeur.
//
// Les règles restent dans dashboard-core.js, passé en paramètre (`core`) : le fichier dit
// exactement ce que l'écran affiche, dans les mêmes couleurs.

export const DASHBOARD_EXPORT_SUBTITLE = "Utilisation des fonctions par projet";

export const DASHBOARD_EXPORT_PROJECT_COLUMNS = Object.freeze([
  { key: "number", header: "N° projet", kind: "code", width: 12, align: "left" },
  { key: "name", header: "Projet", kind: "text", width: 46, align: "left" },
].map((column) => Object.freeze(column)));

// Largeurs des colonnes d'une fonction : la note, le détail d'une part quand la fonction en
// compte plusieurs, le détail quand elle est seule (son en-tête et son unité sont plus longs),
// une indication fait / pas fait.
const NOTE_COLUMN_WIDTH = 8;
const PART_COLUMN_WIDTH = 15;
const SINGLE_PART_COLUMN_WIDTH = 25;
const CHECK_COLUMN_WIDTH = 11;

function toText(value) {
  return String(value ?? "").trim();
}

function capitalize(text) {
  const value = toText(text);
  return value ? value[0].toLocaleUpperCase("fr") + value.slice(1) : "";
}

// N° de projet : un entier simple devient un nombre (Excel ne signale pas de « nombre stocké en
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

// Les colonnes d'une fonction : sa note puis le détail de chacune de ses parts, ou ses
// indications fait / pas fait.
function featureColumns(feature) {
  const group = feature.label;
  if (feature.checks) {
    return feature.checks.map((check) => ({
      key: `${feature.key}.${check.key}`,
      group,
      header: check.label,
      kind: "check",
      width: CHECK_COLUMN_WIDTH,
      align: "center",
    }));
  }
  const alone = feature.parts.length === 1;
  return [
    {
      key: `${feature.key}.note`,
      group,
      header: "Note",
      kind: "note",
      width: NOTE_COLUMN_WIDTH,
      align: "center",
    },
    ...feature.parts.map((part) => ({
      key: `${feature.key}.${part.key}`,
      group,
      header: part.label || capitalize(part.unit),
      kind: "count",
      width: alone ? SINGLE_PART_COLUMN_WIDTH : PART_COLUMN_WIDTH,
      align: "center",
    })),
  ];
}

// Le compte d'une part, comme à l'écran : « 4 / 20 », ou ce qui manque quand il n'y a rien à
// compter. L'unité est dans l'en-tête de la colonne.
function countText(part, count) {
  if (!count?.total) return capitalize(part.emptyLabel);
  return `${count.done} / ${count.total}`;
}

// Les cases d'une fonction pour un projet. Toutes portent le palier de couleur de la case de
// l'écran : le fichier se lit du même coup d'œil.
function featureCells(feature, cell, core) {
  const { level } = core.describeCell(feature, cell);
  if (feature.checks) {
    return feature.checks.map((check) => {
      const done = cell.checks.some((entry) => entry.key === check.key && entry.done);
      return { value: done ? "Fait" : "Pas fait", level };
    });
  }
  return [
    { value: cell.note, level },
    ...feature.parts.map((part) => ({
      value: countText(part, cell.parts.find((entry) => entry.key === part.key)),
      level,
    })),
  ];
}

// Les fonctions occupent chacune un bloc de colonnes voisines (numéros de colonne à partir de 1).
// `note` est la règle de la fonction, celle que l'écran montre au survol : elle devient le
// commentaire de l'en-tête, pour que le fichier dise ce qu'il compte.
function featureGroups(features, firstFeatureColumn) {
  let nextColumn = firstFeatureColumn;
  return features.map((feature) => {
    const firstColumn = nextColumn;
    nextColumn += featureColumns(feature).length;
    return {
      header: feature.label,
      note: feature.rule,
      firstColumn,
      lastColumn: nextColumn - 1,
    };
  });
}

export function buildDashboardExportModel({
  rows = [],
  core,
  exportedAt = new Date(),
} = {}) {
  const features = core.FEATURES;
  const projects = Array.isArray(rows) ? rows : [];
  const columns = [
    ...DASHBOARD_EXPORT_PROJECT_COLUMNS,
    ...features.flatMap((feature) => featureColumns(feature)),
  ];

  const title = `Tableau de bord ${toText(core.SERVICE)}`.trim();
  const time = `${pad2(exportedAt.getHours())}:${pad2(exportedAt.getMinutes())}`;
  const details = [
    `Exporté le ${formatFrenchDate(exportedAt)} à ${time}`,
    plural(projects.length, "projet", "projets"),
    toText(core.NOTE_SCALE_HINT).replace(/\.$/, ""),
  ];
  const fileName = [title, formatIsoDay(exportedAt)].map(cleanFileNamePart).filter(Boolean).join(" - ");

  return {
    title,
    subtitle: DASHBOARD_EXPORT_SUBTITLE,
    details,
    sheetName: "Tableau de bord",
    fileName: `${fileName}.xlsx`,
    exportedAt,
    noteMax: core.NOTE_MAX,
    columns,
    groups: featureGroups(features, DASHBOARD_EXPORT_PROJECT_COLUMNS.length + 1),
    rows: projects.map((project) => ({
      cells: [
        { value: toCodeValue(project.number) },
        { value: toText(project.name) || null },
        ...features.flatMap((feature) => featureCells(feature, project.cells[feature.key], core)),
      ],
    })),
    projectCount: projects.length,
  };
}
