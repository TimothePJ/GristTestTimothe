// importPlan.js — import d'un planning MS Project pour un projet.
//
// Module pur, sans DOM ni Grist. Un projet a un seul planning : le nouveau fichier remplace
// celui que le projet avait, souvent sous un autre nom (un nouvel indice du même planning).
// Les documents de Planning Projet reliés à l'ancien doivent suivre : leur lien tient au nom
// du fichier (Nom_XML) et au numéro unique de la tâche (Ligne_planning).
import { describePlanningLinks, planningLinkKey } from "./planningLinks.js";

const NUMBER_FORMAT = new Intl.NumberFormat("fr-FR");

function toText(value) {
  return value == null ? "" : String(value).trim();
}

function toRowIds(values = []) {
  return (Array.isArray(values) ? values : [])
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0);
}

// « 1 tâche », « 954 tâches » : le nom s'accorde, le nombre est écrit à la française.
function count(number, singular, plural) {
  const value = Number(number) || 0;
  return `${NUMBER_FORMAT.format(value)} ${value > 1 ? plural : singular}`;
}

// Ce que deviennent les liens de Planning Projet quand un planning en remplace d'autres.
// `planningRows` : lignes de Planning_Projet ; seules comptent celles reliées à l'un des
// plannings remplacés, ou déjà au nouveau (réimport du même fichier).
//   kept    : la tâche existe toujours dans le nouveau planning, le lien est gardé ;
//   renamed : parmi elles, celles qui portent encore l'ancien nom ;
//   lost    : la tâche n'existe plus, le lien ne mène nulle part.
export function planLinkTransfer(planningRows = [], {
  lineColumn,
  xmlColumn,
  uniqueNumbers = [],
  replacedNames = [],
  newName,
} = {}) {
  const planningName = toText(newName);
  const names = new Set([planningName, ...replacedNames.map(toText)].filter(Boolean));
  const tasks = new Set([...uniqueNumbers].map(planningLinkKey).filter(Boolean));

  const kept = [];
  const lost = [];
  (Array.isArray(planningRows) ? planningRows : []).forEach((row) => {
    const taskKey = planningLinkKey(row?.[lineColumn]);
    if (!taskKey || !names.has(toText(row?.[xmlColumn]))) return;
    (tasks.has(taskKey) ? kept : lost).push(row);
  });

  return {
    kept,
    lost,
    renamed: kept.filter((row) => toText(row?.[xmlColumn]) !== planningName),
  };
}

// Tout l'import, en une liste d'actions à envoyer d'un seul bloc : Grist l'applique en
// entier ou pas du tout, un import interrompu ne laisse pas un planning à moitié remplacé.
// `records` : les tâches à écrire, toutes avec les mêmes colonnes.
export function buildImportActions({
  msTable,
  namesTable,
  planningTable,
  nameColumn,
  projectColumn,
  lineColumn,
  xmlColumn,
  records = [],
  newName,
  projectRef,
  removedTaskIds = [],
  replacedCatalogRowIds = [],
  renamedLinkRowIds = [],
  lostLinkRowIds = [],
} = {}) {
  const actions = [];
  const taskIds = toRowIds(removedTaskIds);
  const catalogIds = toRowIds(replacedCatalogRowIds);
  const renamedIds = toRowIds(renamedLinkRowIds);
  const lostIds = toRowIds(lostLinkRowIds);

  if (taskIds.length) actions.push(["BulkRemoveRecord", msTable, taskIds]);

  if (records.length) {
    const columns = {};
    Object.keys(records[0]).forEach((column) => {
      columns[column] = records.map((record) => record[column]);
    });
    actions.push(["BulkAddRecord", msTable, records.map(() => null), columns]);
  }

  const catalogFields = { [nameColumn]: newName, [projectColumn]: projectRef };
  if (catalogIds.length) {
    actions.push(["UpdateRecord", namesTable, catalogIds[0], catalogFields]);
    if (catalogIds.length > 1) {
      actions.push(["BulkRemoveRecord", namesTable, catalogIds.slice(1)]);
    }
  } else {
    actions.push(["AddRecord", namesTable, null, catalogFields]);
  }

  if (renamedIds.length) {
    actions.push(["BulkUpdateRecord", planningTable, renamedIds, {
      [xmlColumn]: renamedIds.map(() => newName),
    }]);
  }
  if (lostIds.length) {
    actions.push(["BulkUpdateRecord", planningTable, lostIds, {
      [lineColumn]: lostIds.map(() => null),
      [xmlColumn]: lostIds.map(() => null),
    }]);
  }

  return actions;
}

function describeConflict(conflict) {
  const projectName = toText(conflict?.project?.name);
  return projectName
    ? `Ce fichier porte le nom du planning du projet ${projectName}. Renomme le fichier, ou choisis ce projet.`
    : "Ce fichier porte le nom du planning d'un autre projet. Renomme le fichier avant de l'importer.";
}

function describeLinks(keptCount, lostCount, replacing) {
  const total = keptCount + lostCount;
  if (!total) {
    return replacing ? "Aucun document de Planning Projet n'est relié à ce planning." : "";
  }
  const linked = count(total, "document relié", "documents reliés");
  if (!keptCount) {
    return total > 1
      ? `${linked} : leurs tâches n'existent plus dans le nouveau planning`
      : `${linked} : sa tâche n'existe plus dans le nouveau planning`;
  }
  const parts = [`${NUMBER_FORMAT.format(keptCount)} ${keptCount > 1 ? "conservés" : "conservé"}`];
  if (lostCount) parts.push(`${NUMBER_FORMAT.format(lostCount)} dont la tâche n'existe plus`);
  return `${linked} : ${parts.join(", ")}`;
}

// Ce que la fenêtre d'import montre pour le projet choisi, avant toute écriture.
//   replaced : plannings du catalogue que le nouveau remplace ; conflict : planning d'un
//   autre projet qui porte déjà ce nom ; links : { kept, lost }, éléments de Planning Projet.
export function describeImportPreview({
  fileName,
  taskCount = 0,
  replaced = [],
  replacedTaskCount = 0,
  links = {},
  conflict = null,
} = {}) {
  const next = { name: toText(fileName), meta: count(taskCount, "tâche", "tâches") };

  if (conflict) {
    return {
      mode: "conflict",
      current: null,
      next,
      linksLine: "",
      lost: [],
      lostSummary: "",
      note: "",
      confirmLabel: "Importer",
      canConfirm: false,
      blockedReason: describeConflict(conflict),
    };
  }

  const replacing = replaced.length > 0;
  const kept = Array.isArray(links.kept) ? links.kept : [];
  const lost = Array.isArray(links.lost) ? links.lost : [];
  let note = "";
  if (lost.length === 1) note = "Ce document garde ses dates mais ne sera plus relié.";
  else if (lost.length > 1) note = "Ces documents gardent leurs dates mais ne seront plus reliés.";

  return {
    mode: replacing ? "replace" : "add",
    current: replacing
      ? {
          name: replaced.map((planning) => toText(planning?.name)).filter(Boolean).join(" · "),
          meta: count(replacedTaskCount, "tâche", "tâches"),
        }
      : null,
    next,
    linksLine: describeLinks(kept.length, lost.length, replacing),
    lost: describePlanningLinks(lost).entries,
    lostSummary: lost.length > 1 ? `Voir les ${NUMBER_FORMAT.format(lost.length)} documents` : (lost.length ? "Voir le document" : ""),
    note,
    confirmLabel: replacing ? "Remplacer" : "Importer",
    canConfirm: true,
    blockedReason: "",
  };
}

// Message de la barre d'état une fois l'import fait.
export function describeImportResult({
  projectName = "",
  importedCount = 0,
  deletedCount = 0,
  linksKeptCount = 0,
  linksLostCount = 0,
  planningSyncUpdatedCount = 0,
  planningSyncReferenceUpdatedCount = 0,
  planningSyncReferenceFailed = false,
  planningSyncError = "",
} = {}) {
  const tasks = count(importedCount, "tâche", "tâches");
  const parts = [
    deletedCount > 0 ? `${tasks} (${count(deletedCount, "remplacée", "remplacées")})` : tasks,
  ];
  if (linksKeptCount > 0) parts.push(count(linksKeptCount, "lien conservé", "liens conservés"));
  if (linksLostCount > 0) parts.push(count(linksLostCount, "lien retiré", "liens retirés"));
  if (planningSyncUpdatedCount > 0) {
    parts.push(`${count(planningSyncUpdatedCount, "document recalé", "documents recalés")} dans Planning Projet`);
  }
  if (planningSyncReferenceFailed) {
    parts.push("données d'entrée non recalées (écriture refusée)");
  } else if (planningSyncReferenceUpdatedCount > 0) {
    parts.push(count(planningSyncReferenceUpdatedCount, "donnée d'entrée recalée", "données d'entrée recalées"));
  }

  const target = toText(projectName) ? ` pour ${toText(projectName)}` : "";
  const failure = toText(planningSyncError)
    ? ` Les dates de Planning Projet n'ont pas pu être recalées : ${toText(planningSyncError)}.`
    : "";
  return `Planning importé${target} : ${parts.join(", ")}.${failure}`;
}
