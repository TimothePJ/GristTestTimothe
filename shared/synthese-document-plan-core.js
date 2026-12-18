// Création de documents Synthèse depuis le planning : aperçu (lignes + statuts) et
// liste d'actions Grist à écrire en un seul lot. Tout est pur : aucune lecture ni écriture Grist.
(function initSyntheseDocumentPlanCore(root, factory) {
  let codification = root && root.GristDocumentCodification;
  let taskLink = root && root.GristSyntheseTaskLink;
  if (typeof module === "object" && module.exports && typeof require === "function") {
    if (!codification) codification = require("./document-codification-core.js");
    if (!taskLink) taskLink = require("./synthese-task-link-core.js");
  }
  if (!codification) throw new Error("synthese-document-plan-core : GristDocumentCodification est introuvable.");
  if (!taskLink) throw new Error("synthese-document-plan-core : GristSyntheseTaskLink est introuvable.");
  const api = factory(codification, taskLink);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GristSyntheseDocumentPlan = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createSyntheseDocumentPlanCore(codification, taskLink) {
  "use strict";

  const {
    zoneKey, levelKey, foldText, computeDocumentNumber, formatDocumentName,
    proposeIndices, raiseIndicesAfter, registerDocuments, setServiceCodification,
  } = codification;
  const { findDocumentTasks, isSyntheseTaskRow } = taskLink;
  // Index des tâches construit une fois par aperçu ; un noyau plus ancien (cache du navigateur à
  // moitié à jour) n'a que findDocumentTasks : même résultat, recherche par recherche.
  const indexTasks = typeof taskLink.indexDocumentTasks === "function"
    ? taskLink.indexDocumentTasks
    : (planningRows, project) => ({ find: (query) => findDocumentTasks(planningRows, { ...query, project }) });
  const MAX_CODE_LENGTH = 50;
  const DEFAULT_DATE = "1900-01-01";
  const LISTEPLAN_TABLE = "ListePlan_NDC_COF";
  const PLANNING_TABLE = "Planning_Projet";
  const text = (value) => String(value ?? "").trim();

  const hasColumn = (table, name) => Boolean(table) && Object.prototype.hasOwnProperty.call(table, name);
  const setIfPresent = (table, fields, name, value) => {
    if (hasColumn(table, name)) fields[name] = value;
  };
  const projectColumn = (table) => (hasColumn(table, "NomProjet") ? "NomProjet" : hasColumn(table, "Nom_projet") ? "Nom_projet" : "NomProjet");
  const taskColumn = (table) => (hasColumn(table, "Taches") ? "Taches" : hasColumn(table, "Tache") ? "Tache" : hasColumn(table, "Designation") ? "Designation" : "Taches");

  function rowKey(zone, level, type) {
    return `${zoneKey(zone)}|${levelKey(level)}|${foldText(type)}`;
  }

  // Libellé du cycle le plus haut qui contient la tâche (vide hors cycle).
  function cycleLabelOf(task, byId) {
    let label = "";
    let current = task;
    const visited = new Set();
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      const parent = byId.get(Number(text(current.Parent)));
      if (!parent) break;
      const nature = foldText(parent.Nature);
      if (nature !== "cycle" && nature !== "sous-groupe") break;
      if (nature === "cycle") label = text(parent.Taches ?? parent.Tache);
      current = parent;
    }
    return label;
  }

  // Indices strictement croissants d'un cycle au suivant (spec §2, §6 : la fenêtre garantit l'ordre).
  // La première tâche reliée garde son indice, les suivantes montent au besoin ; null (non reliée)
  // reste null. Couvre une suite enregistrée dans le désordre et, sur une ligne « Existe », les
  // indices gardés suivis d'un indice proposé à sa place.
  function raiseTaskIndices(tasks) {
    const first = tasks.findIndex((task) => task.indice !== null && task.indice !== undefined);
    if (first === -1) return;
    const raised = raiseIndicesAfter(tasks.map((task) => task.indice), first);
    tasks.forEach((task, i) => { task.indice = raised[i]; });
  }

  function buildPreview({ project, config, floors, planningRows, documentRows, overrides } = {}) {
    const rows = [];
    const docs = documentRows || [];
    // Une seule fois : tâches Synthèse du projet (cycles compris), pas à chaque étage × type.
    const planning = (planningRows || []).filter((row) => isSyntheseTaskRow(row) && text(row.NomProjet) === text(project));
    const byId = new Map(planning.map((row) => [row.id, row]));
    const taskIndex = indexTasks(planning, project);
    const ovr = overrides || new Map();
    const docNumbers = new Set(docs.map((doc) => foldText(doc.NumeroDocument)).filter(Boolean));
    // Premier document de chaque N° (comme docs.find) et première entrée du registre de chaque
    // zone|niveau|type (comme findRegisteredDocument, dont sameDocument compare ces trois clés).
    const docByNumber = new Map();
    docs.forEach((doc) => {
      const id = foldText(doc.NumeroDocument);
      if (!docByNumber.has(id)) docByNumber.set(id, doc);
    });
    const registry = new Map();
    (config.documents || []).forEach((doc) => {
      const id = rowKey(doc.zone, doc.level, doc.type);
      if (!registry.has(id)) registry.set(id, doc);
    });
    const types = (config.types || []).filter((type) => type.selected);

    for (const floor of floors || []) {
      for (const typeConfig of types) {
        const key = rowKey(floor.zone, floor.level, typeConfig.type);
        const over = ovr.get(key) || {};
        const entry = registry.get(key);
        const registered = entry ? { number: entry.number } : null;
        const registeredPresent = Boolean(registered) && docNumbers.has(foldText(registered.number));
        // « Existe » : N° et nom sont ceux du document existant, les saisies sont ignorées.
        const overNumber = !registeredPresent && over.number !== undefined ? text(over.number) : null;
        // Un N° saisi différent de celui du registre : le document est traité comme nouveau.
        const ownRegistry = registered && (overNumber === null || foldText(overNumber) === foldText(registered.number)) ? registered : null;
        const number = overNumber !== null
          ? overNumber
          : ownRegistry ? text(ownRegistry.number) : computeDocumentNumber(config, { zone: floor.zone, level: floor.level, type: typeConfig.type });
        const exists = registeredPresent && Boolean(ownRegistry);
        let name;
        if (exists) {
          const own = docByNumber.get(foldText(number));
          name = text(own?.Designation ?? own?.NomDocument);
        } else {
          name = over.name !== undefined
            ? text(over.name)
            : formatDocumentName(config, { zone: floor.zone, level: floor.level, type: typeConfig.type, number });
        }

        const found = typeConfig.task
          ? taskIndex.find({ zone: floor.zone, level: floor.level, pattern: typeConfig.task })
          : [];
        const numberKey = foldText(number);
        const tasks = found.map((task) => {
          const id2 = text(task.ID2);
          const other = id2 && foldText(id2) !== numberKey && docNumbers.has(foldText(id2)) ? id2 : "";
          return { id: task.id, cycleLabel: cycleLabelOf(task, byId), indice: null, linkedTo: other, id2, currentIndice: text(task.Indice) };
        });
        // Positionnel : une tâche reliée ailleurs garde sa place mais reçoit null.
        const proposed = proposeIndices(typeConfig.indices, tasks.length);
        tasks.forEach((task, i) => {
          if (task.linkedTo) task.indice = null;
          else if (exists && foldText(task.id2) === numberKey) task.indice = task.currentIndice;
          else task.indice = proposed[i] ?? null;
        });
        if (Array.isArray(over.indices)) {
          tasks.forEach((task, i) => { if (i < over.indices.length) task.indice = over.indices[i]; });
        }
        raiseTaskIndices(tasks);

        let status;
        if (exists) status = "exists";
        else if (ownRegistry) status = "missing";
        else if (!tasks.length) status = "no-task";
        else if (tasks.some((task) => task.linkedTo)) status = "task-linked";
        else status = "new";
        if (!exists && numberKey && docNumbers.has(numberKey)) status = "number-taken";

        // Toutes les tâches trouvées sont reliées à un même autre document existant (par exemple un
        // étage renommé dans le planning, que le registre ne retrouve plus) : décochée au départ,
        // comme « Introuvable », pour ne pas créer un deuxième document sans le vouloir.
        const linkedElsewhere = !exists && tasks.length > 0 && tasks.every((task) => task.linkedTo)
          && new Set(tasks.map((task) => foldText(task.linkedTo))).size === 1;
        const selected = over.selected !== undefined
          ? Boolean(over.selected)
          : (status === "missing" || linkedElsewhere) ? false : Boolean(floor.selected);
        rows.push({
          key, zone: floor.zone, level: floor.level, type: typeConfig.type, number, name,
          manual: Boolean(floor.manual), status, selected, exists,
          emitters: [...(typeConfig.emitters || [])], tasks,
        });
      }
    }

    // Doublon de N° entre lignes cochées à créer.
    const counts = new Map();
    rows.filter((row) => row.selected && !row.exists && foldText(row.number)).forEach((row) => {
      const id = foldText(row.number);
      counts.set(id, (counts.get(id) || 0) + 1);
    });
    rows.forEach((row) => {
      if (row.selected && !row.exists && counts.get(foldText(row.number)) > 1) row.status = "number-taken";
    });
    return rows;
  }

  // N° ou nom vide, ou N° trop long : la création est refusée.
  function hasInvalidCode(row) {
    return !text(row.number) || !text(row.name) || text(row.number).length > MAX_CODE_LENGTH;
  }

  function canCreate(rows) {
    const blocking = (rows || []).filter((row) => row.selected && (row.status === "number-taken" || (!row.exists && hasInvalidCode(row))));
    return { ok: blocking.length === 0, blocking };
  }

  function planningZoneExists(planningTable, project, zone, service) {
    const wanted = zoneKey(zone);
    const projects = planningTable?.[projectColumn(planningTable)] || [];
    const zones = planningTable?.Zone || [];
    const services = planningTable?.Service || [];
    const size = Math.max(projects.length, zones.length, services.length);
    for (let i = 0; i < size; i += 1) {
      if (text(projects[i]) === text(project) && zoneKey(zones[i]) === wanted && foldText(services[i]) === foldText(service)) return true;
    }
    return false;
  }

  // Mêmes champs que buildPlanningZoneAnchorFields (ListeDePlan/AjouterDocuments.js).
  function anchorFields(table, project, zone, service) {
    const fields = {};
    setIfPresent(table, fields, "ID2", "");
    setIfPresent(table, fields, taskColumn(table), "");
    setIfPresent(table, fields, "Type_doc", "");
    setIfPresent(table, fields, "Prev_Indice_0", null);
    setIfPresent(table, fields, "Date_limite", null);
    setIfPresent(table, fields, "Duree_1", 0);
    setIfPresent(table, fields, "Diff_coffrage", null);
    setIfPresent(table, fields, "Duree_2", 0);
    setIfPresent(table, fields, "Diff_armature", null);
    setIfPresent(table, fields, "Duree_3", 0);
    setIfPresent(table, fields, "Demarrages_travaux", null);
    setIfPresent(table, fields, "Retards", 0);
    setIfPresent(table, fields, "Indice", "");
    setIfPresent(table, fields, "Realise", 0);
    setIfPresent(table, fields, projectColumn(table), text(project));
    setIfPresent(table, fields, "Groupe", "");
    setIfPresent(table, fields, "Zone", zone);
    setIfPresent(table, fields, "Service", service);
    return fields;
  }

  // Mêmes champs que buildPlanningDocumentAddFields ; Groupe vide (jamais COFFRAGE en Synthèse).
  function mirrorFields(table, { project, number, name, type, zone, service }) {
    const fields = {};
    setIfPresent(table, fields, projectColumn(table), text(project));
    setIfPresent(table, fields, "ID2", text(number));
    setIfPresent(table, fields, taskColumn(table), text(name));
    setIfPresent(table, fields, "Type_doc", text(type));
    setIfPresent(table, fields, "Indice", "");
    setIfPresent(table, fields, "Groupe", "");
    setIfPresent(table, fields, "Zone", text(zone));
    setIfPresent(table, fields, "Service", service);
    return fields;
  }

  function columnsOf(list, keys) {
    const columns = {};
    keys.forEach((key) => { columns[key] = list.map((item) => item[key]); });
    return columns;
  }

  function bulkAdd(table, records) {
    if (!records.length) return null;
    return ["BulkAddRecord", table, records.map(() => null), columnsOf(records, Object.keys(records[0]))];
  }

  // documentRows est encore accepté (appelants existants) mais ne sert plus depuis R13.
  function buildCreationActions({ project, service, rows, config, rawCodification, projets2RowIds, planningTable, defaultDate } = {}) {
    if (!text(service)) throw new Error("Le service est obligatoire pour créer des documents.");
    const actions = [];
    const selected = (rows || []).filter((row) => row.selected && row.status !== "number-taken" && (row.exists || !hasInvalidCode(row)));
    const created = selected.filter((row) => row.exists === false);
    const ids = projets2RowIds || [];
    if (created.length && !ids.length) {
      throw new Error("Aucune ligne Projets2 pour ce projet : la codification ne peut pas être enregistrée.");
    }

    if (ids.length) {
      // Le réglage est toujours écrit. Le registre n'est jamais élagué (R13) : une entrée au N° absent
      // reste « ⚠ Introuvable » ; recréée, son entrée est remplacée par registerDocuments.
      const next = registerDocuments(config, created.map((row) => ({ zone: row.zone, level: row.level, type: row.type, number: row.number })));
      const value = setServiceCodification(rawCodification, service, next);
      actions.push(ids.length === 1
        ? ["UpdateRecord", "Projets2", ids[0], { Codification: value }]
        : ["BulkUpdateRecord", "Projets2", ids, { Codification: ids.map(() => value) }]);
    }

    const plans = bulkAdd(LISTEPLAN_TABLE, created.map((row) => ({
      Nom_projet: text(project), NumeroDocument: row.number, Type_document: row.type,
      Zone: row.zone, Designation: row.name, Service: service,
    })));
    if (plans) actions.push(plans);

    if (created.length) {
      if (!hasColumn(planningTable, "Service")) throw new Error("La colonne Service est absente de Planning_Projet.");
      const anchored = new Set();
      created.forEach((row) => {
        const key = zoneKey(row.zone);
        if (!key || anchored.has(key) || planningZoneExists(planningTable, project, row.zone, service)) return;
        anchored.add(key);
        actions.push(["AddRecord", PLANNING_TABLE, null, anchorFields(planningTable, project, text(row.zone), service)]);
      });
      const mirrors = created.map((row) => mirrorFields(planningTable, { project, number: row.number, name: row.name, type: row.type, zone: row.zone, service }));
      const mirrorAction = bulkAdd(PLANNING_TABLE, mirrors);
      if (mirrorAction) actions.push(mirrorAction);
    }

    const references = [];
    created.forEach((row) => {
      row.emitters.forEach((emitter) => {
        references.push({
          NomProjet: text(project), NomDocument: row.name, NumeroDocument: row.number, Type_document: row.type,
          Zone: row.zone, Emetteur: emitter, Reference: "_", Indice: "-", Recu: DEFAULT_DATE,
          DescriptionObservations: "EN ATTENTE", DateLimite: defaultDate || DEFAULT_DATE, Service: service,
        });
      });
    });
    const referenceAction = bulkAdd("References2", references);
    if (referenceAction) actions.push(referenceAction);

    // Tâches : ID2 et Indice écrits seulement quand la valeur change.
    const updates = [];
    selected.forEach((row) => {
      row.tasks.forEach((task) => {
        if (task.indice === null) {
          // Tâche non reliée qui portait ce N° : on efface.
          if (foldText(task.id2) && foldText(task.id2) === foldText(row.number)) updates.push({ id: task.id, ID2: "", Indice: "" });
          return;
        }
        if (text(task.id2) === text(row.number) && text(task.currentIndice) === text(task.indice)) return;
        updates.push({ id: task.id, ID2: text(row.number), Indice: task.indice });
      });
    });
    const linkedCount = updates.filter((u) => u.Indice !== "").length;
    if (updates.length) {
      actions.push(["BulkUpdateRecord", PLANNING_TABLE, updates.map((u) => u.id), {
        ID2: updates.map((u) => u.ID2), Indice: updates.map((u) => u.Indice),
      }]);
    }

    return { actions, counts: { documents: created.length, references: references.length, tasks: linkedCount } };
  }

  return { buildPreview, canCreate, buildCreationActions };
});
