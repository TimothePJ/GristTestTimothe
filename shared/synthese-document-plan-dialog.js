// Fenêtre « Ajouter des documents » (Synthèse) : lecture Grist, deux onglets « Documents » (vue
// synthese-document-plan-documents.js) et « Réglages » (vue synthese-document-plan-settings.js),
// confirmation dans la fenêtre et écriture en un seul appel. La fenêtre garde l'état, lit, écrit et
// tient la coque (onglets, pied) ; les vues dessinent à partir d'un objet ctx = { state, ui, helpers,
// actions }. Les fonctions d'état sont pures (testées sous Node) ; l'interface ne se construit qu'à
// l'appel de open(). Zones et étages du planning se créent par synthese-floor-creation.js
// (GristSyntheseFloorCreation, cherché à l'ouverture : sans lui, la fenêtre marche sans ces deux
// commandes).
(function initSyntheseDocumentPlanDialog(root, factory) {
  let codification = root && root.GristDocumentCodification;
  let taskLink = root && root.GristSyntheseTaskLink;
  let plan = root && root.GristSyntheseDocumentPlan;
  let documentsView = root && root.GristSyntheseDocumentPlanDocuments;
  let settingsView = root && root.GristSyntheseDocumentPlanSettings;
  if (typeof module === "object" && module.exports && typeof require === "function") {
    if (!codification) codification = require("./document-codification-core.js");
    if (!taskLink) taskLink = require("./synthese-task-link-core.js");
    if (!plan) plan = require("./synthese-document-plan-core.js");
    if (!documentsView) documentsView = require("./synthese-document-plan-documents.js");
    if (!settingsView) settingsView = require("./synthese-document-plan-settings.js");
  }
  if (!codification || !taskLink || !plan) {
    throw new Error("synthese-document-plan-dialog : noyaux partagés introuvables (codification, tâches, aperçu).");
  }
  if (!documentsView) {
    throw new Error("synthese-document-plan-dialog : vue « Documents » introuvable (synthese-document-plan-documents.js).");
  }
  if (!settingsView) {
    throw new Error("synthese-document-plan-dialog : vue « Réglages » introuvable (synthese-document-plan-settings.js).");
  }
  const api = factory(root, codification, taskLink, plan, documentsView, settingsView);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GristSyntheseDocumentPlanDialog = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createSyntheseDocumentPlanDialog(root, codification, taskLink, plan, documentsView, settingsView) {
  "use strict";

  const {
    zoneKey, levelKey, foldText, indiceChoicesAfter, raiseIndicesAfter, indiceRank, isCodificationService,
    getServiceCodification, setServiceCodification, createDefaultCodification, completeCodification,
  } = codification;
  const { readFloors, listTaskPatterns } = taskLink;
  const { buildPreview, canCreate, buildCreationActions } = plan;

  const TITLE = "Ajouter des documents";
  const INVALID_MESSAGE = "Codification illisible dans Projets2 : corrigez ou videz la cellule.";
  const NO_PROJETS2_MESSAGE = "Aucune ligne Projets2 pour ce projet : la codification ne peut pas être enregistrée.";
  const CODIFICATION_CHANGED_MESSAGE = "La codification a été modifiée ailleurs : fermez et rouvrez la fenêtre.";
  const READ_ONLY_MESSAGE = "Lecture seule : création impossible.";
  const NOTHING_TO_CREATE_MESSAGE = "Rien à créer : cochez au moins un type et un étage.";
  const NOTHING_CHECKED_MESSAGE = "Aucune ligne cochée.";
  const ALL_EXIST_MESSAGE = "Tous les documents cochés existent déjà.";
  const LOADING_MESSAGE = "Chargement…";
  const CREATING_MESSAGE = "Création en cours…";
  const SAVING_MESSAGE = "Enregistrement…";
  const DIRTY_MESSAGE = "Réglages modifiés, non enregistrés";
  const PROPOSED_MESSAGE = "Réglage proposé, pas encore enregistré";
  const SETTINGS_LABEL = "Réglages";
  const DIRTY_SETTINGS_LABEL = "Réglages (modifiés, non enregistrés)";
  const PROPOSED_SETTINGS_LABEL = "Réglages (réglage proposé, pas encore enregistré)";
  const FLOOR_UNAVAILABLE_MESSAGE = "Création d'étage indisponible : rechargez la page.";
  const NO_PROJECT_MESSAGE = "Choisissez d'abord un projet.";
  const FRESH_TABLES = Object.freeze(["Planning_Projet", "ListePlan_NDC_COF", "Projets2"]);
  const STATUS_LABELS = Object.freeze({
    new: "Nouveau",
    exists: "Existe",
    "no-task": "Sans tâche",
    "number-taken": "⚠ N° pris",
    "task-linked": "⚠ Tâche déjà reliée",
    missing: "⚠ Introuvable",
  });
  const WARNING_STATUSES = new Set(["number-taken", "task-linked", "missing"]);
  const MAX_CODE_LENGTH = 50;
  const PREVIEW_DELAY_MS = 150;

  const text = (value) => String(value ?? "").trim();
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const floorKey = (zone, level) => `${zoneKey(zone)}|${levelKey(level)}`;

  // --- Fonctions d'état pures ---

  function moveItem(list, from, to) {
    const items = [...(list || [])];
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
    const [item] = items.splice(from, 1);
    items.splice(to, 0, item);
    return items;
  }

  function moveSegment(config, from, to) {
    const next = clone(config);
    next.segments = moveItem(next.segments, from, to);
    return next;
  }

  // Ordre des zones ou des niveaux (listName : "zones" | "levels").
  function moveEntry(config, listName, from, to) {
    const next = clone(config);
    next[listName] = moveItem(next[listName], from, to);
    return next;
  }

  function addSegment(config, kind, value) {
    const next = clone(config);
    const segment = kind === "text" ? { kind, value: String(value ?? "") } : { kind };
    next.segments = [...(next.segments || []), segment];
    return next;
  }

  function removeSegment(config, index) {
    const next = clone(config);
    next.segments = (next.segments || []).filter((_, i) => i !== index);
    return next;
  }

  // Étage ajouté à la main ; son niveau s'ajoute à la liste (code = nom) s'il manque.
  function addManualFloor(config, { zone, level } = {}) {
    const next = clone(config);
    const name = text(level);
    if (!levelKey(name)) return next;
    next.levels = [...(next.levels || [])];
    const known = next.levels.find((entry) => levelKey(entry.name) === levelKey(name));
    if (!known) next.levels.push({ name, code: name });
    const levelName = known ? known.name : name;
    next.manualFloors = [...(next.manualFloors || [])];
    if (!next.manualFloors.some((floor) => floorKey(floor.zone, floor.level) === floorKey(zone, levelName))) {
      next.manualFloors.push({ zone: text(zone), level: levelName });
    }
    return next;
  }

  function removeManualFloor(config, { zone, level } = {}) {
    const next = clone(config);
    const key = floorKey(zone, level);
    next.manualFloors = (next.manualFloors || []).filter((floor) => floorKey(floor.zone, floor.level) !== key);
    return next;
  }

  function setRowOverride(overrides, key, patch) {
    const next = new Map(overrides);
    next.set(key, { ...(overrides.get(key) || {}), ...patch });
    return next;
  }

  // Indice d'une tâche (null = non reliée) ; les suivantes restent croissantes.
  function setTaskIndice(overrides, rowKey, taskIndex, indice, currentIndices) {
    const indices = [...(currentIndices || [])];
    indices[taskIndex] = indice;
    return setRowOverride(overrides, rowKey, { indices: raiseIndicesAfter(indices, taskIndex) });
  }

  // Indices proposés : strictement au-dessus de la dernière tâche reliée qui précède.
  function taskChoices(indices, index) {
    let previous = "";
    for (let i = index - 1; i >= 0; i -= 1) {
      if (indices[i] !== null && indices[i] !== undefined) {
        previous = indices[i];
        break;
      }
    }
    return indiceChoicesAfter(previous);
  }

  // La suite d'un type change : ses indices saisis ligne par ligne sont oubliés.
  function clearTypeIndices(overrides, type) {
    const wanted = foldText(type);
    const next = new Map();
    overrides.forEach((value, key) => {
      if (key.split("|").slice(2).join("|") !== wanted || !value || !("indices" in value)) {
        next.set(key, value);
        return;
      }
      const { indices, ...rest } = value;
      if (Object.keys(rest).length) next.set(key, rest);
    });
    return next;
  }

  // Suite tapée : un indice qui n'est pas strictement au-dessus du précédent gardé est ignoré
  // (« 0 B A » → 0, B), pour que la suite reste croissante.
  function parseIndices(value) {
    const result = [];
    String(value ?? "").split(/[\s,;]+/).forEach((raw) => {
      const token = raw.trim().toLocaleUpperCase("fr");
      const rank = token ? indiceRank(token) : null;
      if (rank === null) return;
      if (result.length && rank <= indiceRank(result[result.length - 1])) return;
      result.push(token);
    });
    return result;
  }

  // Nombre saisi : entier positif ou nul, borné par max s'il est donné.
  function readWholeNumber(value, max = Infinity) {
    return Math.min(max, Math.max(0, Math.floor(Number(value) || 0)));
  }

  // « CYCLE 2 » → « C2 » ; une tâche hors cycle → « T<rang> ».
  function cycleShortLabel(label, index) {
    const name = text(label);
    if (!name) return `T${index + 1}`;
    const match = /^cycle\s*(.+)$/i.exec(name);
    return match ? `C${match[1].replace(/\s+/g, " ")}` : name;
  }

  function rankOf(list, keyFn) {
    const ranks = new Map();
    (list || []).forEach((entry, i) => {
      const key = keyFn(entry.name);
      if (key && !ranks.has(key)) ranks.set(key, i);
    });
    return (value) => (ranks.has(keyFn(value)) ? ranks.get(keyFn(value)) : Infinity);
  }

  // Étages de l'aperçu : planning, puis étages à la main absents du planning (✎), par zone puis niveau.
  function listFloors(planningFloors, config, selection) {
    const seen = new Set();
    const floors = [];
    const push = (floor, manual) => {
      const key = floorKey(floor.zone, floor.level);
      if (seen.has(key)) return;
      seen.add(key);
      floors.push({ zone: text(floor.zone), level: text(floor.level), manual, key });
    };
    (planningFloors || []).forEach((floor) => push(floor, false));
    (config.manualFloors || []).forEach((floor) => push(floor, true));
    const zoneRank = rankOf(config.zones, zoneKey);
    const levelRank = rankOf(config.levels, levelKey);
    return floors
      .map((floor, i) => ({ floor, i, z: zoneRank(floor.zone), l: levelRank(floor.level) }))
      .sort((a, b) => (a.z - b.z) || (a.l - b.l) || (a.i - b.i))
      .map(({ floor }) => ({
        ...floor,
        selected: selection && selection.has(floor.key) ? Boolean(selection.get(floor.key)) : true,
      }));
  }

  function hasInvalidCode(row) {
    const number = text(row.number);
    return !number || !text(row.name) || number.length > MAX_CODE_LENGTH;
  }

  function isBlocking(row) {
    return Boolean(row.selected) && (row.status === "number-taken" || (!row.exists && hasInvalidCode(row)));
  }

  function summarizePreview(rows) {
    let toCreate = 0;
    let warnings = 0;
    (rows || []).forEach((row) => {
      if (row.selected && !row.exists && row.status !== "number-taken" && !hasInvalidCode(row)) toCreate += 1;
      if (WARNING_STATUSES.has(row.status) || isBlocking(row)) warnings += 1;
    });
    return { toCreate, warnings };
  }

  const plural = (count, one, many) => `${count} ${count > 1 ? many : one}`;

  // Onglet à l'ouverture : « Réglages » tant que le service n'a pas de codification lisible enregistrée.
  function pickDefaultTab({ raw, service } = {}) {
    const read = getServiceCodification(raw, service);
    return !read.invalid && read.config ? "documents" : "settings";
  }

  // « Créer 92 documents, 184 données d'entrée et relier 230 tâches ? » ; les parties à zéro sont omises.
  function confirmationText(counts) {
    const { documents = 0, references = 0, tasks = 0 } = counts || {};
    const created = [];
    if (documents) created.push(plural(documents, "document", "documents"));
    if (references) created.push(plural(references, "donnée d'entrée", "données d'entrée"));
    const linked = tasks ? plural(tasks, "tâche", "tâches") : "";
    if (created.length && linked) return `Créer ${created.join(", ")} et relier ${linked} ?`;
    if (created.length) return `Créer ${created.join(" et ")} ?`;
    if (linked) return `Relier ${linked} ?`;
    return "Mettre à jour les tâches ?";
  }

  // Bouton principal : « Créer N documents », ou « Mettre à jour les tâches » s'il n'y a que des tâches ;
  // rien à écrire : « Créer » (désactivé), le pied dit pourquoi.
  function createLabel(counts, hasWork) {
    const documents = (counts && counts.documents) || 0;
    if (documents) return `Créer ${plural(documents, "document", "documents")}`;
    return hasWork ? "Mettre à jour les tâches" : "Créer";
  }

  function summaryText(summary) {
    const { toCreate = 0, warnings = 0 } = summary || {};
    return `${toCreate} à créer · ${plural(warnings, "problème", "problèmes")}`;
  }

  // JSON aux clés triées : même texte pour deux valeurs égales, quel que soit l'ordre des clés.
  function canonicalJson(value) {
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
    if (value && typeof value === "object") {
      return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
    }
    return JSON.stringify(value) ?? "null";
  }

  // Cellule Codification sans les registres des documents (ils changent à la création et au
  // renommage d'un N° : ce ne sont pas des réglages de l'utilisateur).
  function settingsOf(json) {
    const envelope = JSON.parse(json);
    const services = envelope && envelope.services;
    if (services && typeof services === "object") {
      Object.values(services).forEach((config) => { if (config && typeof config === "object") delete config.documents; });
    }
    return canonicalJson(envelope);
  }

  // Le réglage en cours diffère-t-il de celui enregistré ? On compare ce qu'« Enregistrer » écrirait
  // (setServiceCodification) à la cellule, registre ignoré. Rien d'enregistré : oui (le réglage
  // proposé reste à enregistrer). Cellule illisible : non (rien ne peut être enregistré, le bandeau
  // le dit déjà).
  function isSettingsDirty({ raw, service, config } = {}) {
    if (!config) return false;
    let next;
    try {
      next = setServiceCodification(raw, service, config);
    } catch (error) {
      return false;
    }
    const saved = text(raw);
    return !saved || settingsOf(next) !== settingsOf(saved);
  }

  // --- Lecture des tables Grist (format colonnes) ---

  function tableToRows(table) {
    if (!table || !Array.isArray(table.id)) return [];
    const keys = Object.keys(table);
    return table.id.map((id, i) => {
      const row = { id };
      keys.forEach((key) => { row[key] = table[key][i]; });
      return row;
    });
  }

  // Nom du projet, ou id de Projets2 quand la colonne est une référence.
  function isProjectValue(value, name, ids) {
    if (typeof value === "number") return ids.includes(value);
    return text(value) === text(name);
  }

  // Relecture avant écriture, vraiment depuis Grist : le contexte partagé garde ces tables 30 s
  // (cache du contexte + copie brute). On vide son cache, puis on force la lecture.
  async function readFreshTables(docApi, context, names = FRESH_TABLES) {
    if (context && typeof context.invalidateCache === "function") names.forEach((name) => context.invalidateCache(name));
    const options = { forceRefresh: true, forceRawRefresh: true };
    const tables = await Promise.all(names.map((name) => docApi.fetchTable(name, options)));
    const byName = new Map(names.map((name, i) => [name, tables[i]]));
    return { planningTable: byName.get("Planning_Projet"), listePlan: byName.get("ListePlan_NDC_COF"), projets2: byName.get("Projets2") };
  }

  // Lignes Projets2 du projet et sa codification brute : la première valeur non vide (spec §3).
  function readProjectCodification(projets2Table, projectIds) {
    const rows = tableToRows(projets2Table).filter((row) => (projectIds || []).includes(row.id));
    return { ids: rows.map((row) => row.id), raw: text((rows.find((row) => text(row.Codification)) || {}).Codification) };
  }

  // Avant d'écrire : la codification relue doit être celle de l'ouverture (ou du dernier
  // enregistrement). Sinon l'écriture écraserait, par exemple, un N° renommé entre-temps dans la
  // liste de plans (registre mis à jour) : message d'erreur, rien n'est écrit.
  function codificationConflict(projets2Table, projectIds, raw) {
    return readProjectCodification(projets2Table, projectIds).raw === text(raw) ? "" : CODIFICATION_CHANGED_MESSAGE;
  }

  function projectSignature(project) {
    return project ? text(project.number) || text(project.name) || String(project.id ?? "") : "";
  }

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    Object.entries(props || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key === "className") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else if (key in node && key !== "list") node[key] = value;
      else node.setAttribute(key, value === true ? "" : value);
    });
    children.flat(Infinity).forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      node.append(child instanceof Node ? child : String(child));
    });
    return node;
  }

  function mini(label, title, onClick, disabled) {
    return el("button", { type: "button", className: "sdp-mini", text: label, title, disabled: Boolean(disabled), onclick: onClick });
  }

  // --- Fenêtre ---

  let current = null;

  function getContext() {
    return root && root.GristServiceContext ? root.GristServiceContext : null;
  }

  // Création de zone et d'étage (shared/synthese-floor-creation.js), cherchée à chaque ouverture ;
  // sous Node, chargée à la demande si la page ne l'a pas posée.
  function getFloorCreation() {
    if (root && root.GristSyntheseFloorCreation) return root.GristSyntheseFloorCreation;
    if (typeof module === "object" && module.exports && typeof require === "function") {
      try {
        return require("./synthese-floor-creation.js");
      } catch (error) {
        return null;
      }
    }
    return null;
  }

  function isAvailable() {
    const context = getContext();
    return Boolean(context) && isCodificationService(context.getService());
  }

  function createSession(context, docApi, project) {
    const projectInfo = context.getCurrentProject ? context.getCurrentProject() : null;
    const signature = projectSignature(projectInfo);
    const projectIds = [...(projectInfo?.ids || []), projectInfo?.id].filter((id) => Number.isInteger(id) && id > 0);
    const service = context.getService();
    const floorCreation = getFloorCreation();
    // Projet donné au module de création : celui du contexte (ids Projets2, numéro : gabarit d'étage du
    // projet) s'il est bien celui de la fenêtre, sinon son seul nom.
    const floorProject = projectInfo && text(projectInfo.name) === text(project) ? projectInfo : project;
    // État de la session, lu par les vues (ctx.state). addingZone, openGroups, seenGroups : affichage de
    // l'onglet « Documents », gardé ici pour survivre aux mises à jour. dirty : réglage non enregistré.
    // sharedZones : zones du projet, tous services ; floorTools / floorUnavailable : modules du Planning
    // Projet chargés ou introuvables ; floorForm : describeFloorForm sur les lignes lues ;
    // mapCommands : raison qui grise « + Ajouter une zone » / « + Ajouter un étage » ("" : permis),
    // message sous la carte, busy (une autre écriture de la fenêtre est en cours).
    const s = {
      config: null, invalid: false, raw: "", projets2Ids: [], planningTable: null, planningRows: [],
      documentRows: [], planningFloors: [], patterns: [], emitters: [], selection: new Map(),
      overrides: new Map(), rows: [], blocking: [], blockingKeys: new Set(), loaded: false, busy: false,
      message: null, planError: "", addingZone: null, dirty: false, dirtyText: "",
      tab: "documents", tabChosen: false, confirming: null, openGroups: new Set(), seenGroups: new Set(),
      summary: { toCreate: 0, warnings: 0 }, plan: null, busyText: "",
      sharedZones: [], floorTools: null, floorUnavailable: "", floorForm: null, mapCommands: null,
    };
    let closed = false;
    let timer = 0;
    let lastPlan = null; // { result, error } : calcul des actions du dernier recompute
    // Réglage changé par l'utilisateur depuis le dernier enregistrement (pas par le chargement : les
    // zones et niveaux ajoutés par le planning partent avec le prochain « Créer »).
    let edited = false;
    let savedRead = { raw: null, saved: false }; // le service a-t-il une codification enregistrée ?
    let closeAfterWrite = false; // service ou projet changé pendant une écriture
    const unsubscribers = [];

    const parts = {
      banner: el("div", { className: "sdp-banner", hidden: true, text: INVALID_MESSAGE }),
      message: el("div", { className: "sdp-message", role: "status" }),
      summary: el("span", { className: "sdp-summary" }),
      confirmText: el("span", { className: "sdp-confirm-text" }),
      // « • » de l'onglet « Réglages » : là tant que le réglage n'est pas enregistré.
      dot: el("span", { className: "sdp-tab-dot", "aria-hidden": "true", text: " •" }),
    };
    const saveButton = el("button", { type: "button", className: "sdp-btn sdp-btn-save", text: "Enregistrer le réglage", disabled: true, onclick: () => save() });
    // Pas un <button> : la lecture seule de Données d'entrée désactive les boutons des fenêtres, et
    // changer d'onglet n'écrit rien.
    const continueLink = el("span", {
      className: "sdp-link sdp-continue", role: "button", tabindex: "0", text: "Continuer vers Documents →",
      title: "Passer à l'onglet « Documents » (le réglage reste tel quel)",
      onclick: () => chooseTab("documents"),
      onkeydown: (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        chooseTab("documents");
      },
    });
    const createButton = el("button", { type: "button", className: "sdp-btn sdp-btn-create", text: createLabel(null, false), disabled: true, onclick: () => create() });
    const cancelButton = el("button", { type: "button", className: "sdp-btn sdp-btn-cancel", text: "Annuler", onclick: () => cancelConfirmation(true) });
    const confirmButton = el("button", { type: "button", className: "sdp-btn sdp-btn-confirm", text: "Confirmer", onclick: () => confirmCreate() });
    const confirmBox = el("div", { className: "sdp-confirm", hidden: true }, parts.confirmText, cancelButton, confirmButton);
    // id « sdp-close » : la lecture seule de Données d'entrée (getReferenceWriteElements) épargne
    // les boutons dont l'id ou le texte dit « close » ; le ✕ reste ainsi utilisable.
    const closeButton = el("button", { type: "button", id: "sdp-close", className: "sdp-btn sdp-btn-close", text: "✕", title: "Fermer sans écrire", "aria-label": "Fermer", onclick: () => close() });

    // Onglets : pas des <button>, que la lecture seule de Données d'entrée désactiverait ; changer
    // d'onglet n'écrit rien et ne fait que montrer / cacher un panneau.
    // Ordre de lecture = ordre d'usage : on règle d'abord, on crée ensuite.
    const TABS = [["settings", "Réglages"], ["documents", "Documents"]];
    const tabs = {};
    TABS.forEach(([name, label], i) => {
      const other = TABS[1 - i][0];
      tabs[name] = el("div", {
        className: "sdp-tab", role: "tab", id: `sdp-tab-${name}`, "data-tab": name, "aria-controls": `sdp-panel-${name}`,
        "aria-selected": "false", tabindex: "-1", text: label,
        onclick: () => chooseTab(name),
        onkeydown: (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            chooseTab(name);
          } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            chooseTab(other); // le focus suit (goTo)
          }
        },
      });
    });
    const panels = {
      documents: el("div", { className: "sdp-panel sdp-panel-documents", id: "sdp-panel-documents", role: "tabpanel", "aria-labelledby": "sdp-tab-documents" }),
      settings: el("div", { className: "sdp-panel sdp-panel-settings", id: "sdp-panel-settings", role: "tabpanel", "aria-labelledby": "sdp-tab-settings", hidden: true }),
    };
    const dialog = el("dialog", { className: "sdp-dialog", "aria-label": `${TITLE} — ${project}` },
      el("div", { className: "sdp-shell" },
        el("header", { className: "sdp-header" },
          el("h3", { text: `${TITLE} — ${project}` }),
          el("div", { className: "sdp-tabs", role: "tablist", "aria-label": "Onglets" }, TABS.map(([name]) => tabs[name])),
          closeButton),
        parts.banner,
        el("div", { className: "sdp-body" }, panels.settings, panels.documents),
        el("footer", { className: "sdp-footer" }, parts.message, parts.summary, confirmBox, saveButton, continueLink, createButton)));
    // Échap : bloqué pendant l'écriture ; pendant la confirmation, n'annule que la confirmation.
    dialog.addEventListener("cancel", (event) => {
      if (s.busy) {
        event.preventDefault();
      } else if (s.confirming) {
        event.preventDefault();
        cancelConfirmation(true);
      }
    });
    dialog.addEventListener("close", () => close());

    const isReadOnly = () => Boolean(context.canEdit) && !context.canEdit();
    const canWrite = () => s.loaded && !s.invalid && !s.busy && !closed && !isReadOnly();
    // Réglage remplacé : recalcul immédiat, les vues ne redessinent que ce qui a changé.
    const setConfig = (next) => { s.config = next; edited = true; refresh(); };
    // Réglage retouché pendant la frappe : rien n'est redessiné (l'aperçu suit par schedulePreview),
    // seuls le point de l'onglet et le message « non enregistrés » suivent tout de suite.
    const patchConfig = (mutate) => {
      const next = clone(s.config);
      mutate(next);
      s.config = next;
      edited = true;
      renderFooter();
    };
    const schedulePreview = () => {
      root.clearTimeout(timer);
      timer = root.setTimeout(() => { timer = 0; refresh(); }, PREVIEW_DELAY_MS);
    };
    const flushPreview = () => {
      if (!timer) return;
      root.clearTimeout(timer);
      timer = 0;
      refresh();
    };

    // Actions des vues : chacune change l'état, recalcule l'aperçu puis met les vues à jour.
    const actions = {
      toggleType(index, checked) {
        if (!s.config || !(s.config.types || [])[index]) return;
        patchConfig((config) => { config.types[index].selected = Boolean(checked); });
        refresh();
      },
      setFloorSelected(key, checked) {
        s.selection.set(key, Boolean(checked));
        refresh();
      },
      setZoneSelected(zone, checked) {
        if (!s.config) return;
        const wanted = zoneKey(zone);
        listFloors(s.planningFloors, s.config, s.selection).forEach((floor) => {
          if (zoneKey(floor.zone) === wanted) s.selection.set(floor.key, Boolean(checked));
        });
        refresh();
      },
      // Renvoie le message d'erreur (sans rien redessiner) ou "" une fois l'étage ajouté.
      addManualFloor({ zone, level } = {}) {
        const name = text(level);
        if (!name || !s.config) return "";
        if (listFloors(s.planningFloors, s.config, s.selection).some((floor) => floor.key === floorKey(zone, name))) {
          const message = `L'étage ${name} existe déjà dans ${text(zone) || "Sans zone"}.`;
          setMessage("error", message);
          return message;
        }
        s.message = null;
        s.config = addManualFloor(s.config, { zone, level: name });
        edited = true;
        refresh();
        return "";
      },
      removeManualFloor(floor) {
        if (!s.config || !floor) return;
        s.selection.delete(floor.key);
        s.config = removeManualFloor(s.config, floor);
        edited = true;
        refresh();
      },
      setRowSelected(key, checked) {
        s.overrides = setRowOverride(s.overrides, key, { selected: Boolean(checked) });
        refresh();
      },
      setRowsSelected(keys, checked) {
        const next = new Map(s.overrides);
        (keys || []).forEach((key) => next.set(key, { ...(next.get(key) || {}), selected: Boolean(checked) }));
        s.overrides = next;
        refresh();
      },
      setRowField(key, field, value) {
        if (field !== "number" && field !== "name") return;
        s.overrides = setRowOverride(s.overrides, key, { [field]: value });
        refresh();
      },
      setTaskIndice(rowKey, taskIndex, indice, currentIndices) {
        s.overrides = setTaskIndice(s.overrides, rowKey, taskIndex, indice, currentIndices);
        refresh();
      },
      // Pour l'onglet « Réglages » : réglage remplacé (recalcul immédiat) ou retouché (sans redessin,
      // aperçu différé), indices ligne par ligne d'un type oubliés (sa suite change, R12),
      // enregistrement, changement d'onglet.
      setConfig,
      patchConfig,
      schedulePreview,
      clearTypeIndices(type) {
        s.overrides = clearTypeIndices(s.overrides, type);
      },
      // « + Ajouter une donnée d'entrée » d'un type : un nom connu (casse / accents près) est simplement
      // coché ; un nom neuf rejoint la liste offerte à tous les types (triée) et est coché pour ce type.
      // Rien n'est écrit : le nom vit dans le réglage (types[].emitters) jusqu'à « Enregistrer le réglage ».
      addEmitter(typeIndex, name) {
        const label = text(name);
        if (!label || isReadOnly() || !s.config || !(s.config.types || [])[typeIndex]) return;
        const known = (s.emitters || []).find((entry) => foldText(entry) === foldText(label));
        const chosen = known || label;
        if (!known) s.emitters = [...s.emitters, chosen].sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));
        const next = clone(s.config);
        const picked = new Set([...(next.types[typeIndex].emitters || []), chosen]);
        next.types[typeIndex].emitters = s.emitters.filter((entry) => picked.has(entry));
        setConfig(next);
      },
      save: () => save(),
      goTo: (tab) => goTo(tab),
      // « Zones et niveaux » : écrivent tout de suite dans Planning_Projet (pas à « Enregistrer le
      // réglage »). Rendent true une fois la zone ou l'étage créé et la fenêtre relue ; un refus
      // laisse son message dans le pied et rend false.
      createZone: (name) => writePlanning(["Planning_Projet"], (fresh) => floorCreation.createZone({
        tools: s.floorTools, docApi, planningRows: fresh.planningTable, sharedZones: s.sharedZones,
        project: floorProject, service, name,
      })),
      createFloor: ({ name, zoneKeys = [], newZones = [] } = {}) => writePlanning(["Planning_Projet", "Projets2"], (fresh) => floorCreation.createFloor({
        tools: s.floorTools, docApi, planningRows: fresh.planningTable, sharedZones: s.sharedZones,
        projets2Rows: fresh.projets2, project: floorProject, service, name, zoneKeys, newZones,
      })),
    };

    const ctx = {
      state: s,
      ui: { el, mini },
      helpers: {
        listFloors, taskChoices, cycleShortLabel, summarizePreview, STATUS_LABELS, MAX_CODE_LENGTH,
        moveSegment, moveEntry, addSegment, removeSegment, parseIndices, readWholeNumber,
      },
      actions,
    };
    const views = {
      documents: documentsView.createDocumentsView(ctx),
      settings: settingsView.createSettingsView(ctx),
    };
    panels.documents.append(views.documents.element);
    panels.settings.append(views.settings.element);

    function setText(node, value) {
      if (node.textContent !== value) node.textContent = value;
    }

    function setMessage(kind, value) {
      s.message = value ? { kind, text: value } : null;
      renderMessage();
    }

    // Message du pied quand il n'y en a pas d'autre : lecture seule d'abord (les deux onglets) ;
    // « Réglages » → « Réglage proposé, pas encore enregistré » ou « Réglages modifiés, non
    // enregistrés » ; « Documents » → pourquoi « Créer » est désactivé (le bandeau dit déjà « illisible »).
    function footerReason() {
      if (s.confirming || s.busy || closed) return null;
      if (isReadOnly()) return { kind: "info", text: READ_ONLY_MESSAGE };
      if (s.tab === "settings") return s.dirty ? { kind: "dirty", text: s.dirtyText } : null;
      if (!s.loaded) return { kind: "info", text: LOADING_MESSAGE };
      if (s.invalid || (s.plan && s.plan.hasWork)) return null;
      if (!s.rows.length) return { kind: "info", text: NOTHING_TO_CREATE_MESSAGE };
      if (!s.rows.some((row) => row.selected)) return { kind: "info", text: NOTHING_CHECKED_MESSAGE };
      const blocking = s.blockingKeys.size;
      if (blocking) {
        const lines = blocking > 1 ? `${blocking} lignes signalées` : "1 ligne signalée";
        return { kind: "info", text: `À corriger : ${lines} ⚠ dans la liste.` };
      }
      return { kind: "info", text: ALL_EXIST_MESSAGE };
    }

    function renderMessage() {
      const writing = s.busy && s.busyText ? { kind: "info", text: s.busyText } : null;
      const message = writing || s.message || (s.planError ? { kind: "error", text: s.planError } : null) || footerReason();
      parts.message.className = `sdp-message${message ? ` sdp-message-${message.kind}` : ""}`;
      setText(parts.message, message ? message.text : "");
    }

    function hasSavedCodification() {
      if (savedRead.raw !== s.raw) {
        const read = getServiceCodification(s.raw, service);
        savedRead = { raw: s.raw, saved: !read.invalid && Boolean(read.config) };
      }
      return savedRead.saved;
    }

    // « Réglages • » : le réglage diffère de celui enregistré (registre mis à part) ET l'utilisateur
    // l'a changé, ou rien n'a jamais été enregistré pour le service (réglage proposé). Jamais en
    // lecture seule (rien ne peut être enregistré). Le point est seul dans son span ; l'onglet porte
    // le texte du pied en info-bulle et dans son nom lu. La comparaison (JSON) n'est faite que si le
    // point peut paraître : pas à chaque clic de la liste quand rien n'a été changé.
    function renderDirty() {
      const eligible = s.loaded && !s.invalid && !isReadOnly();
      const proposed = eligible && !hasSavedCodification();
      s.dirty = eligible && (edited || proposed) && isSettingsDirty({ raw: s.raw, service, config: s.config });
      s.dirtyText = !s.dirty ? "" : proposed ? PROPOSED_MESSAGE : DIRTY_MESSAGE;
      const shown = parts.dot.parentNode === tabs.settings;
      if (s.dirty && !shown) tabs.settings.append(parts.dot);
      else if (!s.dirty && shown) parts.dot.remove();
      tabs.settings.setAttribute("aria-label", !s.dirty ? SETTINGS_LABEL : proposed ? PROPOSED_SETTINGS_LABEL : DIRTY_SETTINGS_LABEL);
      if (tabs.settings.title !== s.dirtyText) tabs.settings.title = s.dirtyText;
    }

    // Pied : « Documents » → résumé + « Créer N documents » (ou la confirmation) ; « Réglages » →
    // « Enregistrer le réglage » + « Continuer vers Documents → ». Pendant l'écriture, boutons et ✕
    // désactivés.
    function renderFooter() {
      const onDocuments = s.tab === "documents";
      const confirming = Boolean(s.confirming);
      const hasWork = Boolean(s.plan && s.plan.hasWork);
      renderDirty();
      parts.summary.hidden = !onDocuments || !s.loaded || confirming;
      setText(parts.summary, summaryText(s.summary));
      createButton.hidden = !onDocuments || confirming;
      setText(createButton, createLabel(s.plan && s.plan.counts, hasWork));
      createButton.disabled = !canWrite() || !hasWork;
      saveButton.hidden = onDocuments;
      saveButton.disabled = !canWrite();
      continueLink.hidden = onDocuments;
      confirmBox.hidden = !confirming;
      setText(parts.confirmText, confirming ? confirmationText(s.confirming.counts) : "");
      cancelButton.disabled = s.busy;
      confirmButton.disabled = s.busy;
      closeButton.disabled = s.busy;
      renderMessage();
    }

    function goTo(tab) {
      if (!tabs[tab]) return;
      if (tab === "documents") flushPreview();
      s.tab = tab;
      s.confirming = null;
      const focused = root.document ? root.document.activeElement : null;
      TABS.forEach(([name]) => {
        const on = name === tab;
        tabs[name].setAttribute("aria-selected", on ? "true" : "false");
        tabs[name].setAttribute("tabindex", on ? "0" : "-1");
        tabs[name].classList.toggle("sdp-tab-active", on);
        panels[name].hidden = !on;
      });
      // Le focus était sur un onglet (focus d'ouverture de la fenêtre) ou sur « Continuer vers
      // Documents → », caché ensuite : il passe à l'onglet choisi.
      const onTab = TABS.some(([name]) => tabs[name] === focused);
      if (focused && focused !== tabs[tab] && (onTab || focused === continueLink)) tabs[tab].focus();
      renderFooter();
    }

    // Choix de l'utilisateur : l'onglet par défaut ne le remplace plus à la fin du chargement.
    function chooseTab(tab) {
      s.tabChosen = true;
      goTo(tab);
    }

    function commonArgs(rows) {
      return {
        project, service, rows, config: s.config, rawCodification: s.raw, projets2RowIds: s.projets2Ids,
        planningTable: s.planningTable, documentRows: s.documentRows, defaultDate: "",
      };
    }

    // Aperçu : lignes, blocages, résumé et comptes à écrire. Une ligne par étage coché × type coché
    // (spec §6.2) : un étage décoché n'a pas de ligne, même si sa ligne avait été cochée à la main.
    // Un seul aperçu et un seul calcul des actions par changement : « Créer » et « Confirmer »
    // reprennent ceux-ci (lastPlan) au lieu de les refaire.
    function recompute() {
      try {
        s.rows = buildPreview({
          project, config: s.config, floors: listFloors(s.planningFloors, s.config, s.selection).filter((floor) => floor.selected),
          planningRows: s.planningRows, documentRows: s.documentRows, overrides: s.overrides,
        });
      } catch (error) {
        s.rows = [];
        s.message = { kind: "error", text: `Aperçu impossible : ${error && error.message ? error.message : error}` };
      }
      s.blocking = canCreate(s.rows).blocking;
      s.blockingKeys = new Set(s.blocking.map((row) => row.key));
      s.summary = summarizePreview(s.rows);
      s.plan = null;
      s.planError = "";
      lastPlan = null;
      try {
        const result = buildCreationActions(commonArgs(s.rows));
        lastPlan = { result, error: null };
        s.plan = { counts: result.counts, hasWork: result.actions.some((action) => action[1] !== "Projets2") };
      } catch (error) {
        lastPlan = { result: null, error };
        s.planError = s.invalid ? "" : error.message;
      }
    }

    // Après chaque changement : recalcul, puis les vues ne redessinent que ce qui a changé (full : tout,
    // au chargement) ; « Réglages » met aussi à jour son exemple. Un recalcul différé en attente
    // devient inutile. Un changement annule la confirmation et efface le message précédent (« 92
    // documents créés. », « … à corriger … ») : la raison du moment reparaît. Les écritures posent
    // leur message après leur recalcul.
    function refresh(full) {
      if (!s.config) return;
      if (timer) {
        root.clearTimeout(timer);
        timer = 0;
      }
      s.confirming = null;
      s.message = null;
      recompute();
      syncMapCommands();
      Object.values(views).forEach((view) => { if (full) view.render(); else view.update(); });
      renderFooter();
    }

    // Le formulaire d'étage est calculé sur les lignes Planning_Projet lues, brutes et complètes : à
    // refaire à chaque lecture.
    function applyPlanning(table) {
      s.planningTable = table || {};
      s.planningRows = tableToRows(table).filter((row) => text(row.NomProjet) === text(project));
      describeFloors();
    }

    // Ce que le planning donne au réglage : étages, motifs de tâches, zones et niveaux (avec leur code
    // proposé). keepConfig : le réglage en cours (saisies non enregistrées comprises) est gardé et
    // seulement complété ; sinon il est refait depuis la cellule et les valeurs par défaut, comme au
    // chargement. Zones : celles du projet (tous services), celles de ses lignes (une zone tout juste
    // créée n'a qu'une ligne d'ancrage, sans étage), puis celles des étages.
    function applyPlanningModel(keepConfig) {
      s.planningFloors = readFloors(s.planningRows, project);
      s.patterns = listTaskPatterns(s.planningRows, project);
      const levels = s.planningFloors.map((floor) => floor.level);
      const zoneNames = [...s.sharedZones, ...s.planningRows.map((row) => row.Zone), ...s.planningFloors.map((floor) => floor.zone)];
      if (keepConfig && s.config) {
        s.config = completeCodification(s.config, { zones: zoneNames, levels });
        return;
      }
      const read = getServiceCodification(s.raw, service);
      const defaults = createDefaultCodification({ zones: zoneNames, levels, taskPatterns: s.patterns });
      s.config = completeCodification(read.config ? { ...defaults, ...read.config } : defaults, { zones: zoneNames, levels });
    }

    // Zones partagées du projet (fetchProjectZones) ; illisibles : les dernières connues.
    function readSharedZones(options) {
      if (typeof context.fetchProjectZones !== "function") return Promise.resolve(s.sharedZones);
      return Promise.resolve()
        .then(() => context.fetchProjectZones(options))
        .then((zones) => (Array.isArray(zones) ? zones : s.sharedZones), () => s.sharedZones);
    }

    // --- Zones et étages (Réglages → « Zones et niveaux ») ---

    // Modules du Planning Projet, chargés sans retarder la fenêtre : les deux commandes attendent
    // (« Chargement… »), puis suivent. Échec : « Création d'étage indisponible : rechargez la page. »,
    // sans nouvel essai (le navigateur garde l'échec de l'import pour la page).
    function loadFloorTools() {
      if (!floorCreation || typeof floorCreation.loadFloorTools !== "function") {
        s.floorUnavailable = FLOOR_UNAVAILABLE_MESSAGE;
        return;
      }
      Promise.resolve()
        .then(() => floorCreation.loadFloorTools())
        .then((tools) => {
          if (closed) return;
          s.floorTools = tools;
          describeFloors();
          updateMapCommands();
        }, (error) => {
          if (closed) return;
          if (root && root.console) root.console.error("Création d'étage indisponible :", error);
          s.floorUnavailable = FLOOR_UNAVAILABLE_MESSAGE;
          updateMapCommands();
        });
    }

    function describeFloors() {
      if (!s.floorTools || s.floorUnavailable) {
        s.floorForm = null;
        return;
      }
      try {
        s.floorForm = floorCreation.describeFloorForm({
          tools: s.floorTools, planningRows: s.planningTable, sharedZones: s.sharedZones, project: floorProject, service,
        });
      } catch (error) {
        if (root && root.console) root.console.error("Création d'étage indisponible :", error);
        s.floorForm = null;
        s.floorUnavailable = FLOOR_UNAVAILABLE_MESSAGE;
      }
    }

    // Ce qui empêche d'écrire une zone ou un étage, seule source des commandes grisées et des actions :
    // { reason } ("" : permis), note (message sous la carte), busy (une autre écriture de la fenêtre,
    // passagère). Sans projet, lecture seule, modules introuvables, pas encore prêts, écriture en cours.
    function planningWriteBlock() {
      if (!text(project)) return { reason: NO_PROJECT_MESSAGE };
      if (isReadOnly()) return { reason: READ_ONLY_MESSAGE };
      if (s.floorUnavailable) return { reason: s.floorUnavailable, note: s.floorUnavailable };
      if (closed || !s.loaded || !s.floorTools || !s.floorForm) return { reason: LOADING_MESSAGE };
      if (s.busy) return { reason: s.busyText || CREATING_MESSAGE, busy: true };
      return { reason: "" };
    }

    // Raison qui grise chaque commande et message sous la carte ; « + Ajouter un étage » seul : colonne
    // manquante (message gardé sous la carte pendant une écriture).
    function syncMapCommands() {
      const block = planningWriteBlock();
      const described = !block.reason || block.busy;
      const floorError = described && !s.floorForm.ok ? text(s.floorForm.error) || FLOOR_UNAVAILABLE_MESSAGE : "";
      s.mapCommands = {
        zone: block.reason, floor: block.reason || floorError, note: block.note || floorError, busy: Boolean(block.busy),
        readOnly: isReadOnly(),
      };
    }

    function updateMapCommands() {
      syncMapCommands();
      if (s.config && !closed) views.settings.update();
    }

    function canWritePlanning() {
      return planningWriteBlock().reason === "";
    }

    // Zone ou étage : relecture hors cache juste avant (le module revérifie tout sur ces lignes),
    // écriture par le module partagé (il rend { ok, message }, sans jamais rejeter), puis relecture de
    // la fenêtre et message. Rend true une fois créé.
    async function writePlanning(tables, write) {
      if (!canWritePlanning()) return false;
      let created = false;
      await runWrite(CREATING_MESSAGE, async () => {
        const fresh = await readFreshTables(docApi, context, tables);
        if (closed) return;
        const result = await write(fresh);
        if (closed) return;
        if (!result || !result.ok) {
          if (result && result.message) setMessage("error", result.message);
          return;
        }
        created = true;
        await afterPlanningWrite(result.message);
      });
      return created && !closed;
    }

    // Après une zone ou un étage : relecture hors cache du planning, de la liste de plans et des zones
    // partagées, puis ce que le chargement en tire (étages, motifs, zones et niveaux complétés avec leur
    // code proposé) ; le réglage en cours, les saisies des lignes et la sélection des étages sont gardés.
    async function afterPlanningWrite(message) {
      let note = "";
      try {
        const [fresh, zones] = await Promise.all([
          readFreshTables(docApi, context, ["Planning_Projet", "ListePlan_NDC_COF"]),
          readSharedZones({ forceRefresh: true }),
        ]);
        if (closed) return;
        s.sharedZones = zones;
        applyPlanning(fresh.planningTable);
        applyDocuments(fresh.listePlan);
        // Jamais enregistré ni changé : refait comme au chargement (les types prennent les tâches du
        // nouvel étage) ; sinon complété seulement.
        applyPlanningModel(edited || hasSavedCodification());
      } catch (error) {
        note = ` Relecture impossible : ${error && error.message ? error.message : error}`;
      }
      if (closed) return;
      refresh();
      setMessage("info", `${message}${note}`);
    }

    function applyDocuments(table) {
      s.documentRows = tableToRows(table).filter((row) => (
        isProjectValue(row.Nom_projet ?? row.NomProjet, project, projectIds) && isCodificationService(row.Service)
      ));
    }

    // Création refusée : message, et les groupes des lignes à corriger s'ouvrent sur la première.
    function showBlocking(blocking, afterReread) {
      const list = blocking.slice(0, 6).map((row) => `${text(row.number) || "(N° vide)"} ${row.level}`).join(", ");
      const intro = afterReread ? "Un document a été ajouté entre-temps : rien n'a été écrit. " : "";
      setMessage("error", `${intro}${blocking.length} ligne(s) à corriger (« ⚠ N° pris », N° vide ou de plus de 50 caractères, nom vide) : ${list}${blocking.length > 6 ? "…" : ""}`);
      views.documents.reveal(blocking.map((row) => row.key));
    }

    // Pendant l'écriture, « + Ajouter une zone » / « + Ajouter un étage » sont grisés avec busyText,
    // puis rendus.
    async function runWrite(busyText, task) {
      s.busy = true;
      s.busyText = busyText;
      s.confirming = null;
      renderFooter();
      updateMapCommands();
      try {
        await task();
      } catch (error) {
        setMessage("error", `Écriture impossible : ${error && error.message ? error.message : error}`);
      } finally {
        s.busy = false;
        s.busyText = "";
        if (closeAfterWrite) close();
        else if (!closed) {
          renderFooter();
          updateMapCommands();
        }
      }
    }

    async function save() {
      flushPreview();
      if (!canWrite()) return;
      if (!s.projets2Ids.length) { setMessage("error", NO_PROJETS2_MESSAGE); return; }
      await runWrite(SAVING_MESSAGE, async () => {
        // Relecture hors cache : la codification a pu changer ailleurs depuis l'ouverture.
        const { projets2 } = await readFreshTables(docApi, context, ["Projets2"]);
        if (closed) return;
        const conflict = codificationConflict(projets2, projectIds, s.raw);
        if (conflict) { setMessage("error", conflict); return; }
        const { actions: written } = buildCreationActions(commonArgs([]));
        await docApi.applyUserActions(written);
        const fields = written[0][3].Codification;
        s.raw = Array.isArray(fields) ? fields[0] : fields;
        edited = false;
        setMessage("info", "Réglage enregistré.");
      });
    }

    // Le calcul du dernier changement ; l'erreur qu'il a levée est relancée telle quelle.
    function currentPlan() {
      if (!lastPlan) recompute();
      if (lastPlan.error) throw lastPlan.error;
      return lastPlan.result;
    }

    // « Créer » : contrôles, puis confirmation dans le pied (rien n'est écrit avant « Confirmer »).
    // Les lignes et les comptes sont ceux du dernier recalcul (flushPreview fait celui en attente).
    function create() {
      flushPreview();
      if (!canWrite()) return;
      if (s.blocking.length) { showBlocking(s.blocking, false); return; }
      let first;
      try {
        first = currentPlan();
      } catch (error) {
        setMessage("error", error.message);
        return;
      }
      s.message = null;
      s.confirming = { counts: first.counts };
      renderFooter();
      confirmButton.focus();
    }

    function cancelConfirmation(focusCreate) {
      if (!s.confirming) return;
      s.confirming = null;
      renderFooter();
      if (focusCreate) createButton.focus();
    }

    // La confirmation, qui avait le focus, est cachée : le focus revient au bouton principal, ou au ✕
    // quand celui-ci est désactivé (plus rien à créer).
    function focusMainButton() {
      if (closed) return;
      (createButton.hidden || createButton.disabled ? closeButton : createButton).focus();
    }

    async function confirmCreate() {
      const pending = s.confirming;
      if (!pending) return;
      s.confirming = null;
      if (!canWrite()) { renderFooter(); focusMainButton(); return; }
      await confirmWrite(pending);
      focusMainButton();
    }

    async function confirmWrite(pending) {
      await runWrite(CREATING_MESSAGE, async () => {
        // Relecture juste avant l'écriture, hors cache : un document a pu être créé ailleurs, ou la
        // codification modifiée (N° renommé dans la liste de plans).
        const { planningTable, listePlan, projets2 } = await readFreshTables(docApi, context);
        if (closed) return;
        const conflict = codificationConflict(projets2, projectIds, s.raw);
        if (conflict) { setMessage("error", conflict); return; }
        applyPlanning(planningTable);
        applyDocuments(listePlan);
        refresh();
        if (s.blocking.length) { showBlocking(s.blocking, true); return; }
        const result = currentPlan();
        if (JSON.stringify(result.counts) !== JSON.stringify(pending.counts)) {
          setMessage("error", "Le planning ou la liste de plans a changé entre-temps : rien n'a été écrit. Vérifiez l'aperçu puis relancez « Créer ».");
          return;
        }
        // Lignes écrites (mêmes règles que buildCreationActions) : elles existent ensuite.
        const written = s.rows
          .filter((row) => row.selected && row.status !== "number-taken" && (row.exists || !hasInvalidCode(row)))
          .map((row) => row.key);
        await docApi.applyUserActions(result.actions);
        await afterCreate(result, written);
      });
    }

    // Codification écrite ou relue : on garde le réglage en cours avec le registre des documents
    // (les documents créés y sont : leurs lignes passent à « Existe »).
    function adoptCodification(raw) {
      s.raw = text(raw);
      edited = false;
      const read = getServiceCodification(s.raw, service);
      s.invalid = read.invalid;
      parts.banner.hidden = !s.invalid;
      if (read.config) s.config = { ...s.config, documents: clone(read.config.documents || []) };
    }

    // Après l'écriture, la fenêtre reste ouverte : relecture hors cache, saisies des lignes écrites
    // oubliées, message « N documents créés. ».
    async function afterCreate(result, writtenKeys) {
      const created = result.counts.documents;
      const head = result.actions[0];
      if (head && head[1] === "Projets2") {
        const fields = head[3].Codification;
        adoptCodification(Array.isArray(fields) ? fields[0] : fields);
      }
      let note = "";
      try {
        const fresh = await readFreshTables(docApi, context);
        if (closed) return;
        applyPlanning(fresh.planningTable);
        applyDocuments(fresh.listePlan);
        const cell = readProjectCodification(fresh.projets2, projectIds);
        if (cell.ids.length) s.projets2Ids = cell.ids;
        adoptCodification(cell.raw);
      } catch (error) {
        note = ` Relecture impossible : ${error && error.message ? error.message : error}`;
      }
      if (closed) return;
      const overrides = new Map(s.overrides);
      writtenKeys.forEach((key) => overrides.delete(key));
      s.overrides = overrides;
      refresh();
      setMessage("info", `${created ? `${plural(created, "document créé", "documents créés")}.` : "Tâches mises à jour."}${note}`);
    }

    async function load() {
      setMessage("info", LOADING_MESSAGE);
      loadFloorTools();
      try {
        const [planningTable, listePlan, references, emetteurs, projets2, zones] = await Promise.all([
          docApi.fetchTable("Planning_Projet"),
          docApi.fetchTable("ListePlan_NDC_COF"),
          docApi.fetchTable("References2").catch(() => null),
          docApi.fetchTable("Emetteurs").catch(() => null),
          docApi.fetchTable("Projets2"),
          readSharedZones(),
        ]);
        if (closed) return;
        s.sharedZones = zones;
        applyPlanning(planningTable);
        applyDocuments(listePlan);
        const cell = readProjectCodification(projets2, projectIds);
        s.projets2Ids = cell.ids;
        s.raw = cell.raw;
        s.invalid = getServiceCodification(s.raw, service).invalid;
        applyPlanningModel(false);
        const used = tableToRows(references).filter((row) => text(row.NomProjet) === text(project)).map((row) => row.Emetteur);
        const names = [...(emetteurs?.Emetteurs || []), ...used, ...(s.config.types || []).flatMap((type) => type.emitters || [])];
        s.emitters = [...new Set(names.map(text).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));
        s.loaded = true;
        s.message = null;
        if (!s.tabChosen) s.tab = pickDefaultTab({ raw: s.raw, service });
        parts.banner.hidden = !s.invalid;
        refresh(true);
        goTo(s.tab);
      } catch (error) {
        setMessage("error", `Lecture impossible : ${error && error.message ? error.message : error}`);
      }
    }

    function close() {
      if (closed) return;
      closed = true;
      root.clearTimeout(timer);
      Object.values(views).forEach((view) => { if (typeof view.dispose === "function") view.dispose(); });
      unsubscribers.forEach((unsubscribe) => { if (typeof unsubscribe === "function") unsubscribe(); });
      if (dialog.open) dialog.close();
      dialog.remove();
      if (current && current.dialog === dialog) current = null;
    }

    // Fermeture sans écrire si le service ou le projet change. Pendant une écriture, la fenêtre attend
    // qu'elle soit finie (elle va jusqu'au bout, « Création en cours… » reste affiché), puis se ferme.
    function closeForContextChange() {
      if (s.busy) closeAfterWrite = true;
      else close();
    }
    if (context.onServiceChange) {
      unsubscribers.push(context.onServiceChange((state, change) => {
        if (!isCodificationService(change ? change.selectedService : state?.selectedService)) closeForContextChange();
      }));
    }
    if (context.subscribe) {
      unsubscribers.push(context.subscribe((state) => {
        if (!state || state.ready === false) return;
        if (!isCodificationService(state.selectedService) || projectSignature(state.currentProject) !== signature) closeForContextChange();
      }));
    }

    goTo(s.tab);
    return { dialog, load, close, isClosed: () => closed };
  }

  async function open({ project } = {}) {
    const context = getContext();
    const docApi = root && root.grist ? root.grist.docApi : null;
    if (!context || !docApi || !isCodificationService(context.getService())) return;
    const name = text(project) || text(context.getCurrentProject?.()?.name);
    if (!name) {
      root.alert("Choisissez d'abord un projet.");
      return;
    }
    if (current) current.close();
    const session = createSession(context, docApi, name);
    if (session.isClosed()) return;
    current = session;
    document.body.appendChild(session.dialog);
    session.dialog.showModal();
    await session.load();
  }

  // Point d'entrée des boutons « Ajouter documents » : ouvre la fenêtre du planning en Synthèse
  // et renvoie true ; ailleurs ne fait rien et renvoie false (l'appelant ouvre sa fenêtre).
  function openIfAvailable({ project } = {}) {
    if (!isAvailable()) return false;
    open({ project }).catch((error) => {
      if (root && root.console) root.console.error(error);
    });
    return true;
  }

  return {
    open,
    openIfAvailable,
    isAvailable,
    STATUS_LABELS,
    moveSegment,
    moveEntry,
    addSegment,
    removeSegment,
    addManualFloor,
    removeManualFloor,
    setRowOverride,
    setTaskIndice,
    taskChoices,
    clearTypeIndices,
    parseIndices,
    readWholeNumber,
    cycleShortLabel,
    listFloors,
    summarizePreview,
    readFreshTables,
    readProjectCodification,
    codificationConflict,
    pickDefaultTab,
    confirmationText,
    createLabel,
    isSettingsDirty,
    MAX_CODE_LENGTH,
    // Constructeurs DOM passés aux vues (ctx.ui) ; exportés pour les tests des vues.
    el,
    mini,
  };
});
