// Création d'une zone et d'un étage Synthèse depuis la fenêtre « Ajouter des documents » (Réglages →
// « Zones et niveaux »). Un étage créé ici doit être exactement celui de « Ajouter un étage… » du
// Planning Projet : rien n'est recopié, les modules purs du Planning Projet sont importés tels quels
// (import() dynamique) et les écritures suivent son contrôleur (syntheseTasksController.js,
// handleCreateStorey / addFloorFromTemplate) : ajout des lignes, puis Parent / Lien avec les ids
// rendus, et annulation si ce second temps échoue. Aucun DOM : la fenêtre affiche les messages rendus.
(function initSyntheseFloorCreation(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GristSyntheseFloorCreation = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createSyntheseFloorCreation() {
  "use strict";

  // Dossier des modules du Planning Projet, relatif à la page (ListeDePlan/index.html,
  // Reference2/index.html) comme au fichier de ce module (shared/) : même profondeur, même résultat.
  const MODULES_BASE = "../Planning%20Projet/assets/js/services/";

  // Ce que chaque module doit fournir : un nom absent (renommé là-bas) rend la création indisponible.
  const REQUIRED_EXPORTS = Object.freeze({
    syntheseTaskModel: [
      "PLANNING_TABLE", "TASK_COLUMNS", "NO_ZONE_KEY", "buildSections", "detectFloorColumn",
      "detectTemplateColumns", "detectFormworkCheckColumn", "nextFloorName",
    ],
    syntheseStoreys: ["zonesWithFloorName", "checkNewZoneName", "validateNewStorey"],
    syntheseFloorTemplate: [
      "buildFloorFromTemplate", "buildZoneAnchorRow", "completeZoneAnchorRow", "buildBulkAddAction", "buildTemplateLinks",
    ],
    syntheseFloorParameter: ["floorTemplateFor"],
  });
  const TOOL_NAMES = Object.freeze(Object.values(REQUIRED_EXPORTS).flat());

  // Textes du contrôleur du Planning Projet (MESSAGES, describeWriteError, floorCleanupFailedMessage),
  // repris mot pour mot, plus celui de l'import impossible.
  const MESSAGES = Object.freeze({
    unavailable: "Création d'étage indisponible : rechargez la page.",
    noFloorColumn: "La colonne « Etage » n'existe pas dans Planning_Projet : ajoutez-la (type Booléen) pour créer des étages.",
    noTemplateColumns: "Les colonnes « Nature », « Parent » et « Lien » (Texte) manquent dans Planning_Projet : ajoutez-les pour créer des étages.",
    templateFailed: "L'étage n'a pas pu être créé complètement : rien n'a été gardé. Réessayez.",
    invalidTemplate: "Modèle d'étage du projet illisible : étage créé avec le modèle d'origine.",
    readOnly: "Ce service est en lecture seule pour vous : rien n'a été enregistré.",
    contextChanged: "Le projet ou le service a changé pendant l'enregistrement : recommencez.",
    writeFailed: "L'enregistrement dans Grist a échoué. Réessayez.",
  });

  const SERVICE_COLUMN = "Service";
  const DEFAULT_SERVICE = "Synthese";

  const text = (value) => (value == null ? "" : String(value).trim());
  // Comparaison de services : sans accents, casse ni ponctuation (« Synthèse » = « synthese »).
  const foldService = (value) => text(value)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("fr")
    .replace(/[^a-z0-9]+/g, "");
  const hasOwn = (object, key) => object != null && Object.prototype.hasOwnProperty.call(object, key);

  function refusal(message) {
    return { ok: false, message };
  }

  // Seul cas où l'étage ne peut ni être créé ni être annulé (texte du contrôleur du Planning Projet).
  function cleanupFailedMessage(name) {
    return `L'étage n'a pas pu être créé complètement et ses lignes n'ont pas pu être retirées : supprimez l'étage « ${name} » à la main.`;
  }

  // Message d'un refus de Grist, comme describeWriteError du contrôleur (cas utiles à la création).
  function describeWriteError(error) {
    if (error && error.userMessage) return error.userMessage;
    const message = String((error && error.message) || "");
    if (/lecture seule|read.?only/i.test(message)) return MESSAGES.readOnly;
    if (/a changé pendant/i.test(message)) return MESSAGES.contextChanged;
    if (/\bEtage\b/.test(message)) return MESSAGES.noFloorColumn;
    if (/\b(Nature|Parent|Lien)\b/.test(message)) return MESSAGES.noTemplateColumns;
    return MESSAGES.writeFailed;
  }

  // --- Chargement des modules du Planning Projet ---

  // import() écrit ici : en navigateur (script classique) comme en Node (require), le chemin relatif se
  // résout depuis ce fichier, dans le dossier frère du Planning Projet.
  const defaultImport = (url) => import(url);
  // Une promesse par fonction d'import : le chargement n'a lieu qu'une fois ; un échec est oublié.
  const loads = new WeakMap();

  function toolsFrom(modules) {
    const tools = {};
    Object.keys(REQUIRED_EXPORTS).forEach((name, index) => {
      const namespace = modules[index] || {};
      REQUIRED_EXPORTS[name].forEach((exported) => {
        if (namespace[exported] === undefined) throw new Error(`${name}.js ne fournit plus « ${exported} ».`);
        tools[exported] = namespace[exported];
      });
    });
    return Object.freeze(tools);
  }

  // Les quatre modules, une fois. Rejet : Error(MESSAGES.unavailable), la cause d'origine dans `cause`.
  function loadFloorTools({ importModule } = {}) {
    const load = typeof importModule === "function" ? importModule : defaultImport;
    const cached = loads.get(load);
    if (cached) return cached;
    const promise = Promise.all(Object.keys(REQUIRED_EXPORTS).map((name) => (
      Promise.resolve().then(() => load(`${MODULES_BASE}${name}.js`))
    )))
      .then(toolsFrom)
      .catch((error) => {
        if (loads.get(load) === promise) loads.delete(load);
        const failure = new Error(MESSAGES.unavailable);
        failure.cause = error;
        failure.userMessage = MESSAGES.unavailable;
        throw failure;
      });
    loads.set(load, promise);
    return promise;
  }

  function hasTools(tools) {
    return Boolean(tools) && TOOL_NAMES.every((name) => tools[name] !== undefined);
  }

  // --- Lecture des lignes ---

  // Lignes d'une table : liste d'objets, ou forme en colonnes de fetchTable ({ id: [...], Col: [...] }).
  function toRows(source) {
    if (Array.isArray(source)) return source;
    if (!source || typeof source !== "object" || !Array.isArray(source.id)) return [];
    const keys = Object.keys(source);
    return source.id.map((id, index) => {
      const entry = { id };
      keys.forEach((key) => { entry[key] = Array.isArray(source[key]) ? source[key][index] : undefined; });
      return entry;
    });
  }

  // Projet : { name, id, ids, number } (getCurrentProject du contexte partagé), ou son seul nom.
  function projectInfo(project) {
    if (project && typeof project === "object") return { ...project, name: text(project.name) };
    return { name: text(project) };
  }

  // Une ligne Planning_Projet du projet : par son nom (ou un de ses noms), ou par id si NomProjet est
  // une référence.
  function belongsTo(entry, project) {
    const value = entry && entry.NomProjet;
    if (typeof value === "number") {
      return [...(Array.isArray(project.ids) ? project.ids : []), project.id].some((id) => Number(id) === value);
    }
    const names = [project.name, ...(Array.isArray(project.names) ? project.names : [])].map(text).filter(Boolean);
    return names.includes(text(value));
  }

  // Lignes Projets2 → configurations, comme buildProjectAvancementConfigsFromRows du Planning Projet
  // (services/gristService.js) : floorTemplateFor y lit Synthese_Parametre.
  function projectConfigsOf(projets2Rows) {
    return toRows(projets2Rows).map((entry) => ({
      projectId: text(entry && entry.id),
      projectName: text(entry && entry.Nom_de_projet),
      projectNumber: text(entry && entry.Numero_de_projet),
      parametreRaw: entry ? entry.Synthese_Parametre : undefined,
    }));
  }

  // floorTemplateFor reconnaît le projet par ses ids Projets2 ou son numéro (projectRows du Planning
  // Projet) : un projet donné par son seul nom reprend les ids des lignes Projets2 de ce nom.
  function templateProjectOf(info, configs) {
    const identified = info.id != null || (Array.isArray(info.ids) && info.ids.length > 0) || text(info.number) !== "";
    if (identified) return info;
    return { ...info, ids: configs.filter((config) => config.projectName === info.name).map((config) => config.projectId) };
  }

  // État du projet vu comme le Planning Projet : sections = buildSections des lignes Synthèse du projet,
  // avec les zones des autres services (sharedZones, et celles des lignes lues). `allRows` : toutes les
  // lignes lues, pour savoir quelles colonnes la table possède (une colonne est celle de toute la table).
  function readState(tools, planningRows, sharedZones, project, service) {
    const allRows = toRows(planningRows);
    const projectRows = allRows.filter((entry) => belongsTo(entry, project));
    const wanted = foldService(service || DEFAULT_SERVICE);
    const serviceRows = projectRows.filter((entry) => foldService(entry[SERVICE_COLUMN]) === wanted);
    const zones = [
      ...(Array.isArray(sharedZones) ? sharedZones : []),
      ...projectRows.map((entry) => entry.Zone),
    ];
    const sections = tools.buildSections({ rows: serviceRows, sharedZones: zones });
    return { allRows, sections };
  }

  // Les colonnes qu'exige un étage d'après le modèle (refuseFloorTemplate du contrôleur) : "" si rien ne
  // manque (ou si aucune ligne ne permet de le savoir).
  function missingColumnsMessage(tools, allRows) {
    if (tools.detectFloorColumn(allRows) === false) return MESSAGES.noFloorColumn;
    if (tools.detectTemplateColumns(allRows) === false) return MESSAGES.noTemplateColumns;
    return "";
  }

  // Colonnes connues de Planning_Projet : celles de la forme en colonnes (même sans ligne), ou celles
  // des lignes reçues ; null quand rien ne permet de le savoir (aucune ligne).
  function knownColumns(planningRows) {
    if (planningRows && !Array.isArray(planningRows) && typeof planningRows === "object" && Array.isArray(planningRows.id)) {
      return new Set(Object.keys(planningRows));
    }
    const rows = toRows(planningRows);
    if (!rows.length) return null;
    const names = new Set();
    rows.forEach((entry) => Object.keys(entry || {}).forEach((name) => names.add(name)));
    return names;
  }

  // Seulement les champs des colonnes connues (comme anchorFields de la fenêtre) ; tout quand les
  // colonnes sont inconnues.
  function onlyKnownColumns(fields, columns) {
    if (!columns) return fields;
    return Object.fromEntries(Object.entries(fields).filter(([name]) => columns.has(name)));
  }

  // Service posé sur chaque ligne écrite, sauf si la table n'a certainement pas la colonne.
  function serviceWriter(allRows, service) {
    const absent = allRows.length > 0 && !allRows.some((entry) => hasOwn(entry, SERVICE_COLUMN));
    const value = text(service) || DEFAULT_SERVICE;
    return (entry) => (absent ? entry : { ...entry, [SERVICE_COLUMN]: value });
  }

  function namedSections(tools, sections) {
    return sections.filter((section) => section.zoneKey !== tools.NO_ZONE_KEY);
  }

  // --- Formulaire « + Ajouter un étage » ---

  // Ce que le formulaire montre et vérifie, comme handleAddStorey du contrôleur : zones nommées du
  // projet, nom proposé, zones ayant déjà l'étage (Set de zoneKey), contrôle d'une nouvelle zone et
  // validation complète. ok false + error : création impossible (colonne manquante, modules absents).
  function describeFloorForm({ tools, planningRows, sharedZones, project, service } = {}) {
    if (!hasTools(tools)) {
      const refused = () => ({ ok: false, error: MESSAGES.unavailable });
      return {
        ok: false, error: MESSAGES.unavailable, zones: [], defaultName: "",
        takenZones: () => new Set(), checkZoneName: refused, validate: refused,
      };
    }
    const { allRows, sections } = readState(tools, planningRows, sharedZones, projectInfo(project), service);
    const error = missingColumnsMessage(tools, allRows);
    return {
      ok: !error,
      ...(error ? { error } : {}),
      zones: namedSections(tools, sections).map((section) => ({ zoneKey: section.zoneKey, label: section.label })),
      // Nom libre dans tout le projet, « Sans zone » compris.
      defaultName: tools.nextFloorName(sections.flatMap((section) => section.floors)),
      takenZones: (name) => tools.zonesWithFloorName(sections, name),
      checkZoneName: (raw) => tools.checkNewZoneName(raw, { sections }),
      validate: (name, zoneKeys, newZones) => tools.validateNewStorey(name, zoneKeys, { sections, newZones }),
    };
  }

  // --- « + Ajouter une zone » ---

  // Une ligne d'ancrage Synthèse (buildZoneAnchorRow + Service) ; zone déjà connue du projet, tous
  // services : message, rien écrit. Rend { ok, message }, jamais un rejet. Seules les colonnes que la
  // table possède sont écrites (« Ajouter une zone » du Planning Projet n'écrit ni Etage ni Nature :
  // une zone ne les exige pas).
  async function createZone({ tools, docApi, planningRows, sharedZones, project, service, name } = {}) {
    if (!text(name)) return refusal("");
    if (!hasTools(tools)) return refusal(MESSAGES.unavailable);
    const info = projectInfo(project);
    if (!info.name) return refusal("");
    const { allRows, sections } = readState(tools, planningRows, sharedZones, info, service);
    const check = tools.checkNewZoneName(name, { sections });
    if (!check.ok) return refusal(check.error);
    if (check.existing) return refusal(`La zone « ${check.label} » existe déjà.`);
    const anchor = serviceWriter(allRows, service)(tools.buildZoneAnchorRow({ zoneName: check.label, projectName: info.name }));
    const fields = onlyKnownColumns(anchor, knownColumns(planningRows));
    try {
      await docApi.applyUserActions([["AddRecord", tools.PLANNING_TABLE, null, fields]]);
    } catch (error) {
      console.error("Ajout de la zone impossible :", error);
      return refusal(describeWriteError(error));
    }
    return { ok: true, message: `Zone « ${check.label} » créée.` };
  }

  // --- « Créer l'étage » ---

  function successMessage(name, existing, created) {
    const total = existing.length + created.length;
    if (total === 1) {
      return created.length
        ? `Zone « ${created[0].label} » créée, avec l'étage « ${name} ».`
        : `Étage « ${name} » ajouté dans « ${existing[0].label} ».`;
    }
    const fresh = created.length ? `, dont ${created.length} nouvelle${created.length > 1 ? "s" : ""}` : "";
    return `Étage « ${name} » ajouté dans ${total} zones${fresh}.`;
  }

  // L'étage `name` d'après le modèle du projet dans les zones cochées (`zoneKeys`) et les nouvelles zones
  // (`newZones`, noms saisis), comme handleCreateStorey + addFloorFromTemplate : tout revérifié sur les
  // lignes reçues (relues juste avant), une écriture des lignes (lignes d'ancrage des nouvelles zones à
  // la fin), puis Parent / Lien par zone avec les ids rendus. Si ce second temps échoue, toutes les
  // lignes créées sont retirées. Rend { ok, message }, jamais un rejet.
  async function createFloor({
    tools, docApi, planningRows, sharedZones, projets2Rows, project, service, name, zoneKeys = [], newZones = [],
  } = {}) {
    if (!hasTools(tools)) return refusal(MESSAGES.unavailable);
    const info = projectInfo(project);
    if (!info.name) return refusal("");
    const { allRows, sections } = readState(tools, planningRows, sharedZones, info, service);
    const missing = missingColumnsMessage(tools, allRows);
    if (missing) return refusal(missing);
    const result = tools.validateNewStorey(name, zoneKeys, { sections, newZones });
    if (!result.ok) return refusal(result.error);

    const existing = namedSections(tools, sections).filter((section) => result.zoneKeys.includes(section.zoneKey));
    const created = result.newZones.map(({ zoneKey, label }) => ({ zoneKey, zoneName: label, label, floors: [] }));
    const anchors = created.map(({ zoneName }) => tools.buildZoneAnchorRow({ zoneName, projectName: info.name }));
    // Le modèle est lu une fois pour toutes les zones.
    const configs = projectConfigsOf(projets2Rows);
    const { template, invalid } = tools.floorTemplateFor(configs, templateProjectOf(info, configs));
    const withFormworkCheck = tools.detectFormworkCheckColumn(allRows) === true;
    const perSection = [...existing, ...created].map((section) => tools.buildFloorFromTemplate({
      floorName: result.name,
      zoneName: section.zoneName,
      projectName: info.name,
      template,
      withFormworkCheck,
    }));
    const withService = serviceWriter(allRows, service);
    // Les lignes vides des nouvelles zones suivent toutes les lignes du modèle, dans la même écriture.
    const newRows = [
      ...perSection.flat(),
      ...anchors.map((anchor) => tools.completeZoneAnchorRow(anchor, perSection[0] && perSection[0][0])),
    ].map(withService);

    let ids;
    try {
      const added = await docApi.applyUserActions([tools.buildBulkAddAction(newRows)]);
      const returned = added && added.retValues && added.retValues[0];
      ids = Array.isArray(returned) ? returned.map(Number) : [];
    } catch (error) {
      console.error("Ajout de l'étage impossible :", error);
      return refusal(describeWriteError(error));
    }

    try {
      // Les ids rendus se répartissent entre les zones selon le nombre de lignes de chacune.
      let offset = 0;
      const links = perSection.map((sectionRows) => {
        const own = tools.buildTemplateLinks(ids.slice(offset, offset + sectionRows.length), template);
        offset += sectionRows.length;
        return own;
      });
      await docApi.applyUserActions(links.map((own) => own.action));
    } catch (error) {
      console.error("Ajout de l'étage impossible :", error);
      const createdIds = ids.filter((id) => Number.isInteger(id) && id > 0);
      if (createdIds.length) {
        try {
          await docApi.applyUserActions([["BulkRemoveRecord", tools.PLANNING_TABLE, createdIds]]);
        } catch (cleanupError) {
          console.error("Lignes de l'étage incomplet non retirées :", cleanupError);
          return refusal(cleanupFailedMessage(result.name));
        }
      }
      return refusal(describeWriteError(error) === MESSAGES.noTemplateColumns ? MESSAGES.noTemplateColumns : MESSAGES.templateFailed);
    }

    const message = successMessage(result.name, existing, created);
    return { ok: true, message: invalid ? `${message} ${MESSAGES.invalidTemplate}` : message };
  }

  return Object.freeze({
    MESSAGES,
    MODULES_BASE,
    loadFloorTools,
    describeFloorForm,
    createZone,
    createFloor,
  });
});
