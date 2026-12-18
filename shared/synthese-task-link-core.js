// Lien tâches Synthèse ↔ documents : étages, motifs de nom, tâches d'un document,
// réalisation d'une tâche reliée et suivi d'un changement de N°. Tout est pur.
(function initSyntheseTaskLinkCore(root, factory) {
  let codification = root && root.GristDocumentCodification;
  if (!codification && typeof module === "object" && module.exports && typeof require === "function") {
    codification = require("./document-codification-core.js");
  }
  const api = factory(codification);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GristSyntheseTaskLink = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createSyntheseTaskLinkCore(codification) {
  "use strict";

  const { zoneKey, levelKey, foldText } = codification;
  const PLACEHOLDER = "{E}";
  const TABLE = "Planning_Projet";

  const text = (value) => String(value ?? "").trim();
  const upper = (value) => text(value).toLocaleUpperCase("fr");
  const taskName = (row) => text(row?.Taches ?? row?.Tache);
  const sameProject = (row, project) => text(row?.NomProjet) === text(project);

  // Même règle que isSynthesePlanningTask (ListeDePlan/affichage.js) ; les étages sont exclus.
  function isSyntheseTaskRow(row) {
    return foldText(row?.Service) === "synthese"
      && !text(row?.Type_doc)
      && Boolean(taskName(row))
      && !row?.Etage;
  }

  function readFloors(planningRows, project) {
    const seen = new Set();
    const floors = [];
    for (const row of planningRows || []) {
      if (!row?.Etage || foldText(row.Service) !== "synthese" || !sameProject(row, project)) continue;
      const level = taskName(row);
      if (!level) continue;
      const key = `${zoneKey(row.Zone)}|${levelKey(level)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      floors.push({ zone: text(row.Zone), level });
    }
    return floors;
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function listTaskPatterns(planningRows, project) {
    const seen = new Set();
    const patterns = [];
    for (const row of planningRows || []) {
      if (!isSyntheseTaskRow(row) || !sameProject(row, project)) continue;
      const group = text(row.Groupe);
      const name = taskName(row);
      if (!group || !foldText(name).includes(foldText(group))) continue;
      const pattern = name.replace(new RegExp(escapeRegExp(group), "i"), PLACEHOLDER);
      if (!pattern.includes(PLACEHOLDER)) continue;
      const key = foldText(pattern);
      if (seen.has(key)) continue;
      seen.add(key);
      patterns.push(pattern);
    }
    return patterns.sort((a, b) => a.localeCompare(b, "fr"));
  }

  function readOrder(value) {
    const raw = text(value).replace(",", ".");
    if (!raw) return null;
    const number = Number(raw);
    return Number.isFinite(number) ? number : null;
  }

  function isGroupNature(row) {
    const nature = foldText(row?.Nature);
    return nature === "cycle" || nature === "sous-groupe";
  }

  // Cycle le plus haut, en remontant Parent tant que la ligne parente est un cycle ou un sous-groupe.
  function findRootCycle(row, byId) {
    let root = null;
    let current = row;
    const visited = new Set();
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      const parentId = Number(text(current.Parent));
      const parent = Number.isInteger(parentId) && parentId > 0 ? byId.get(parentId) : null;
      if (!parent || !isGroupNature(parent)) break;
      root = parent;
      current = parent;
    }
    return root;
  }

  // Index des tâches Synthèse d'un projet, construit une fois pour toute une liste de lignes : la
  // fenêtre cherche les tâches de chaque étage × type (≈ 100 recherches par clic). find() rend
  // exactement ce que findDocumentTasks rend pour les mêmes lignes ; les lignes ne doivent pas
  // changer tant que l'index sert.
  function indexDocumentTasks(planningRows, project) {
    const rows = planningRows || [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    // Tâches par « zone|niveau » (les clés n'ont que des lettres et des chiffres), dans l'ordre des lignes.
    const buckets = new Map();
    for (const row of rows) {
      if (!isSyntheseTaskRow(row) || !sameProject(row, project)) continue;
      const key = `${zoneKey(row.Zone)}|${levelKey(row.Groupe)}`;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(row); else buckets.set(key, [row]);
    }
    function find({ zone, level, pattern } = {}) {
      const candidates = buckets.get(`${zoneKey(zone)}|${levelKey(level)}`) || [];
      const parts = String(pattern ?? "").split(PLACEHOLDER);
      const matches = candidates.filter((row) => foldText(taskName(row)) === foldText(parts.join(text(row.Groupe))));
      const sortKey = (row) => {
        const cycle = findRootCycle(row, byId);
        return [
          cycle ? readOrder(cycle.Ordre) ?? Infinity : Infinity,
          cycle ? cycle.id : Infinity,
          readOrder(row.Ordre) ?? Infinity,
          row.id,
        ];
      };
      const keyed = matches.map((row) => ({ row, key: sortKey(row) }));
      keyed.sort((a, b) => {
        for (let i = 0; i < 4; i += 1) {
          if (a.key[i] !== b.key[i]) return a.key[i] < b.key[i] ? -1 : 1;
        }
        return 0;
      });
      return keyed.map((item) => item.row);
    }
    return { find };
  }

  function findDocumentTasks(planningRows, { project, zone, level, pattern } = {}) {
    return indexDocumentTasks(planningRows, project).find({ zone, level, pattern });
  }

  function toIsoDate(value) {
    if (value == null || value === "") return "";
    let date = null;
    if (value instanceof Date) {
      date = value;
    } else if (typeof value === "number") {
      date = new Date(value * 1000);
    } else {
      const raw = text(value);
      const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
      if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
      if (/^-?\d+(\.\d+)?$/.test(raw)) date = new Date(Number(raw) * 1000);
    }
    if (!date || Number.isNaN(date.getTime())) return "";
    return date.toISOString().slice(0, 10);
  }

  function computeLinkedTaskUpdate(taskRow, documentRows) {
    if (!isSyntheseTaskRow(taskRow)) return null;
    const number = foldText(taskRow.ID2);
    if (!number) return null;
    const indice = upper(taskRow.Indice);
    let first = "";
    for (const doc of documentRows || []) {
      if (foldText(doc?.Service) !== "synthese") continue;
      if (foldText(doc.NumeroDocument) !== number || upper(doc.Indice) !== indice) continue;
      const iso = toIsoDate(doc.DateDiffusion);
      if (iso && (!first || iso < first)) first = iso;
    }
    const currentDone = Number(taskRow.Realise) || 0;
    const currentDate = toIsoDate(taskRow.Date_Realise);
    if (first) {
      return currentDone === 100 && currentDate === first ? null : { Realise: 100, Date_Realise: first };
    }
    return currentDone === 0 && !currentDate ? null : { Realise: 0, Date_Realise: null };
  }

  function buildTaskNumberRenameAction(planningRows, { project, oldNumber, newNumber } = {}) {
    const oldKey = foldText(oldNumber);
    if (!oldKey || oldKey === foldText(newNumber)) return null;
    const ids = (planningRows || [])
      .filter((row) => isSyntheseTaskRow(row) && sameProject(row, project) && foldText(row.ID2) === oldKey)
      .map((row) => row.id);
    if (!ids.length) return null;
    return ["BulkUpdateRecord", TABLE, ids, { ID2: ids.map(() => text(newNumber)) }];
  }

  return {
    isSyntheseTaskRow,
    readFloors,
    listTaskPatterns,
    indexDocumentTasks,
    findDocumentTasks,
    computeLinkedTaskUpdate,
    toIsoDate,
    buildTaskNumberRenameAction,
  };
});
