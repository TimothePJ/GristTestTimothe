// Règles du tableau de bord : pour chaque projet et chaque fonction, combien
// d'éléments sont renseignés sur combien d'attendus, et la note sur 5 (ou le
// fait / pas fait du budget) qui en découle. Aucun accès à la page ici, ce
// fichier se teste seul avec Node (tests/dashboard-core.test.cjs).
(function initTableauDeBordCore(root, factory) {
  const isNodeModule = typeof module === "object" && module.exports;
  const core = isNodeModule
    ? require("../shared/service-context-core.js")
    : root.GristServiceContextCore;
  const api = factory(core);
  if (isNodeModule) {
    module.exports = api;
  }
  if (root) {
    root.TableauDeBordCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createTableauDeBordCore(core) {
  "use strict";

  // Le tableau ne couvre que ce service pour l'instant.
  const SERVICE = "Structure";

  const TABLES = Object.freeze({
    team: "Team",
    projects: core.PROJECTS_TABLE,
    references: "References2",
    listePlan: "ListePlan_NDC_COF",
    planning: "Planning_Projet",
    budget: "Budget",
    timeSegments: "TimeSegment",
    timeReal: "TimeReal",
  });
  const PROJECT_DATA_TABLES = Object.freeze(
    Object.keys(TABLES).filter((name) => name !== "team")
  );

  // Les colonnes du tableau, dans l'ordre d'affichage. `rule` explique la case
  // au survol. Une colonne notée (`parts`) reçoit une note sur 5 tirée de la
  // part renseignée de ses parts ; la colonne du budget (`checks`) se lit en
  // fait / pas fait. `fullFrom` est la part renseignée au-delà de laquelle la
  // note d'une colonne est maximale, quand ce n'est pas le seuil commun.
  // Pour une part : `label` la nomme quand sa colonne en compte plusieurs,
  // `unit` complète son compte quand elle est seule (« 3 / 8 plans datés »),
  // `emptyLabel` remplace le compte quand il n'y a rien à compter, `missUnit`
  // fait écrire à part ce qui manque (« 12 mois pointés sans prévisionnel »).
  const FEATURES = Object.freeze([
    {
      key: "inputData",
      label: "Données d'entrée",
      rule: "Références du service Structure, pour les documents de coffrage uniquement et hors archives, qui sont reçues ou qui ont une échéance.",
      fullFrom: 0.5,
      parts: [
        { key: "inputData", unit: "références renseignées", emptyLabel: "Aucune référence" },
      ],
    },
    {
      key: "planning",
      label: "Planning",
      rule: "Moyenne de trois parts. Indices : plans de la liste qui ont au moins un indice daté, « Prev 0 » compris. Armatures liées : plans d'armatures rattachés à un coffrage, même zone et même groupe. MS Project : plans du planning liés à une tâche MS Project (le coffrage d'un groupe qui a des armatures n'est pas compté, ce sont elles qui portent le lien). Une part sans rien à compter vaut zéro.",
      parts: [
        { key: "planIndices", label: "Indices", emptyLabel: "aucun plan" },
        { key: "planningBuild", label: "Armatures liées", emptyLabel: "aucune armature" },
        { key: "msProjectLink", label: "MS Project", emptyLabel: "aucun plan" },
      ],
    },
    {
      key: "budget",
      label: "Budget",
      rule: "Intégré : un montant est saisi pour le projet. Ventilé : ce montant est réparti sur au moins deux chapitres.",
      checks: [
        { key: "integrated", label: "Intégré" },
        { key: "spread", label: "Ventilé" },
      ],
    },
    {
      key: "resources",
      label: "Prévisionnel",
      rule: "Charge prévisionnelle des collaborateurs. Chaque mois où une personne est prévue ou a pointé (temps réel) sur le projet compte une fois ; il est couvert quand elle a de la charge prévue ce mois-là, même s'il n'est pas encore pointé. Un mois pointé sans charge prévue fait baisser la note.",
      parts: [
        {
          key: "forecast",
          unit: "mois prévus",
          missUnit: { one: "mois pointé sans prévisionnel", many: "mois pointés sans prévisionnel" },
          emptyLabel: "Ni prévisionnel ni pointage",
        },
      ],
    },
  ].map((feature) => Object.freeze(feature)));

  const text = core.toText;
  // Clé de comparaison : sans accents, sans casse, espaces réduits.
  const lookupKey = core.normalizeProjectNameKey;

  // Projets d'essai du document, à ne pas montrer dans le tableau. Le nom
  // entier doit correspondre, sans tenir compte des accents ni de la casse.
  const HIDDEN_PROJECT_KEYS = new Set(["Test Synthese"].map(lookupKey));
  const isHiddenProject = (project) => (
    project.names.some((name) => HIDDEN_PROJECT_KEYS.has(lookupKey(name)))
  );

  // Valeurs posées à la création d'une référence, tant que rien n'est reçu.
  const PLACEHOLDER_REFERENCES = new Set(["", "_", "-"]);
  // References2 écrit le 1er janvier 1900 pour dire « pas de date ».
  const EMPTY_DATE_TEXTS = new Set(["1900-01-01", "01/01/1900"]);

  function hasRealDate(value) {
    if (value == null || value === "") return false;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return false;
      // Une colonne Date arrive en secondes ; au-delà, ce sont des millisecondes.
      const milliseconds = Math.abs(value) < 1e11 ? value * 1000 : value;
      return new Date(milliseconds).getUTCFullYear() > 1900;
    }
    const raw = text(value);
    if (!raw) return false;
    if (/^-?\d+(\.\d+)?$/.test(raw)) return hasRealDate(Number(raw));
    return !EMPTY_DATE_TEXTS.has(raw.slice(0, 10));
  }

  // Tolère les nombres saisis en texte : « 1 234,5 ».
  function toNumber(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    const raw = text(value).replace(/\s+/g, "").replace(",", ".");
    const parsed = Number(raw);
    return raw && Number.isFinite(parsed) ? parsed : 0;
  }

  const NOTE_MAX = 5;
  // Part renseignée au-delà de laquelle la note est maximale, quand la colonne
  // n'a pas son propre seuil (`fullFrom`). Ces seuils servent au calcul et ne
  // sont affichés nulle part.
  const DEFAULT_FULL_FROM = 0.6;
  // Une moyenne de fractions peut tomber un cheveu au-dessus du palier qu'elle
  // vaut exactement : 60 % pile ne doit pas passer pour « plus de 60 % ».
  const ROUNDING_SLACK = 1e-9;

  // La note maximale au-delà du seuil ; en dessous, un point par quart du seuil
  // (tranches de 15 % pour un seuil de 60 %, de 12,5 % pour un seuil de 50 %).
  function noteOf(usage, fullFrom = DEFAULT_FULL_FROM) {
    if (!(usage > ROUNDING_SLACK)) return 0;
    const steps = Array.from(
      { length: NOTE_MAX - 1 },
      (_, index) => (fullFrom * (index + 1)) / (NOTE_MAX - 1)
    );
    return 1 + steps.filter((step) => usage > step + ROUNDING_SLACK).length;
  }

  // Part renseignée d'une colonne notée : la moyenne de ses parts. Une part
  // sans rien à compter vaut zéro, la fonction n'est pas utilisée.
  function usageOf(parts) {
    if (!parts.length) return 0;
    const ratios = parts.map((part) => (part.total ? part.done / part.total : 0));
    return ratios.reduce((sum, ratio) => sum + ratio, 0) / parts.length;
  }

  // Pas utilisée à 0/5, utilisée à la note maximale, en partie entre les deux.
  function scoreCell(feature, data) {
    const parts = feature.parts.map((part) => {
      const { done, total } = COUNTERS[part.key](data);
      return { key: part.key, done, total };
    });
    const note = noteOf(usageOf(parts), feature.fullFrom);
    let status = "partial";
    if (note === 0) status = "none";
    else if (note === NOTE_MAX) status = "complete";
    return { status, note, parts };
  }

  // Pas utilisée quand rien n'est fait, utilisée quand tout l'est, en partie sinon.
  function checksCell(feature, data) {
    const results = CHECKERS[feature.key](data);
    const checks = feature.checks.map((check) => ({ key: check.key, done: results[check.key] }));
    let status = "partial";
    if (checks.every((check) => !check.done)) status = "none";
    else if (checks.every((check) => check.done)) status = "complete";
    return { status, checks };
  }

  function tally(items, isDone) {
    return { done: items.filter(isDone).length, total: items.length };
  }

  // Une ligne sans service date d'avant la séparation par service : elle
  // appartient à Structure, comme dans le reste des widgets.
  function serviceRows(raw) {
    return core.filterRawTableByService(core.tableToRows(raw), SERVICE, {
      legacyDefaultService: core.LEGACY_DEFAULT_SERVICE,
    });
  }

  function createProjectIndex(projects) {
    const numbers = new Set(projects.map((project) => project.number));
    const numberByNameKey = new Map();
    const numberByRowId = new Map();
    projects.forEach((project) => {
      project.names.forEach((name) => numberByNameKey.set(lookupKey(name), project.number));
      project.ids.forEach((id) => numberByRowId.set(id, project.number));
    });
    return {
      fromNumber(value) {
        const number = core.normalizeProjectNumber(value);
        return numbers.has(number) ? number : "";
      },
      // Un texte est le nom du projet ; un nombre est l'identifiant de sa ligne
      // Projets2, quand la colonne est une référence.
      fromName(value) {
        if (typeof value === "number") return numberByRowId.get(value) || "";
        return numberByNameKey.get(lookupKey(value)) || "";
      },
    };
  }

  function groupByProject(rows, resolveNumber) {
    const groups = new Map();
    rows.forEach((row) => {
      const number = resolveNumber(row);
      if (!number) return;
      if (!groups.has(number)) groups.set(number, []);
      groups.get(number).push(row);
    });
    return groups;
  }

  // --- Données d'entrée -----------------------------------------------------

  function isReferenceFilled(row) {
    return hasRealDate(row.Recu)
      || hasRealDate(row.DateLimite)
      || text(row.DureeLimite) !== ""
      || !PLACEHOLDER_REFERENCES.has(text(row.Reference));
  }

  // Seules les données d'entrée des documents de coffrage sont suivies.
  function countInputData({ references }) {
    const followed = references.filter((row) => (
      text(row.Type_document).toUpperCase().includes("COFFRAGE") && !core.isTruthy(row.Archive)
    ));
    return tally(followed, isReferenceFilled);
  }

  // --- Indices de la liste de plans -----------------------------------------

  // Même identité de plan que la liste de plans : numéro, désignation, type, zone.
  function planKey(row) {
    const number = lookupKey(row.NumeroDocument);
    const designation = lookupKey(row.Designation);
    if (!number && !designation) return "";
    return JSON.stringify([
      number,
      designation,
      lookupKey(row.Type_document),
      core.normalizeZoneKey(row.Zone),
    ]);
  }

  function countPlanIndices({ plans }) {
    const datedByPlan = new Map();
    plans.forEach((row) => {
      const key = planKey(row);
      if (!key) return;
      const dated = text(row.Indice) !== "" && hasRealDate(row.DateDiffusion);
      datedByPlan.set(key, datedByPlan.get(key) || dated);
    });
    return tally([...datedByPlan.values()], Boolean);
  }

  // --- Planning : construction et lien MS Project ---------------------------

  const typeOf = (row) => text(row.Type_doc).toUpperCase();
  const isCoffrage = (row) => typeOf(row).includes("COFFRAGE");
  const isArmatures = (row) => typeOf(row).includes("ARMATURE");

  // Les documents du planning Structure : ni les lignes de zone (sans type), ni
  // les anciens segments de synthèse.
  function planningDocuments(rows) {
    return rows.filter((row) => !["", "SYNTHESE"].includes(lookupKey(row.Type_doc).toUpperCase()));
  }

  // Un groupe coffrage + armatures se reconnaît à sa zone et à son numéro.
  function groupKey(row) {
    const group = lookupKey(row.Groupe);
    return group ? JSON.stringify([core.normalizeZoneKey(row.Zone), group]) : "";
  }

  function groupKeysOf(rows) {
    return new Set(rows.map(groupKey).filter(Boolean));
  }

  function countPlanningBuild({ documents }) {
    const coffrageGroups = groupKeysOf(documents.filter(isCoffrage));
    return tally(documents.filter(isArmatures), (row) => coffrageGroups.has(groupKey(row)));
  }

  function isLinkedToMsProject(row) {
    const line = text(row.Ligne_planning);
    return line !== "" && line !== "0";
  }

  // Règle du Planning Projet : dans un groupe zoné qui a des armatures, le lien
  // posé sur le coffrage est retiré, ce sont les armatures qui le portent.
  function countMsProjectLinks({ documents }) {
    const armatureGroups = groupKeysOf(documents.filter(isArmatures));
    const expected = documents.filter((row) => !(
      isCoffrage(row)
      && core.normalizeZoneKey(row.Zone) !== ""
      && armatureGroups.has(groupKey(row))
    ));
    return tally(expected, isLinkedToMsProject);
  }

  // --- Budget ---------------------------------------------------------------

  // Intégré : le projet a un montant saisi. Ventilé : ce montant est réparti
  // sur au moins deux chapitres, et non posé d'un bloc sur une seule ligne.
  function checkBudget({ budget }) {
    const fundedChapters = new Set(budget
      .filter((row) => toNumber(row.Amount) > 0)
      .map((row) => lookupKey(row.Chapter)));
    return { integrated: fundedChapters.size > 0, spread: fundedChapters.size > 1 };
  }

  // --- Planning prévisionnel ------------------------------------------------

  // Mois « AAAA-MM » d'une cellule, lu comme la gestion des dépenses : une
  // date ou un nombre (secondes, ou millisecondes au-delà de 1e11) se lit en
  // heure locale, un texte peut être « 2026-01 », « 2026-01-15 » ou « 01/2026 ».
  function monthKeyOf(value) {
    if (value == null || value === "") return "";
    if (typeof value === "number" || value instanceof Date) {
      const date = value instanceof Date ? value : new Date(value > 1e11 ? value : value * 1000);
      if (Number.isNaN(date.getTime())) return "";
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    }
    const raw = text(value);
    const iso = raw.match(/^(\d{4})-(\d{2})(?:-\d{2})?/);
    if (iso) return `${iso[1]}-${iso[2]}`;
    const french = raw.match(/^(\d{1,2})\/(\d{4})$/);
    if (french && Number(french[1]) >= 1 && Number(french[1]) <= 12) {
      return `${french[2]}-${french[1].padStart(2, "0")}`;
    }
    return raw ? monthKeyOf(new Date(raw)) : "";
  }

  // Comme dans la gestion des dépenses : un segment sans effectif vaut zéro
  // jour, et seuls les segments prévisionnels (ou sans type) comptent.
  function isForecastSegment(row) {
    const type = lookupKey(row.Segment_Type);
    return (type === "" || type === "previsionnel") && toNumber(row.Effectif) > 0;
  }

  const personKey = (row) => core.normalizePersonName(row.Name);
  // Une personne un mois donné : l'unité commune au pointage et au prévisionnel.
  const personMonthKey = (person, month) => (person && month ? JSON.stringify([person, month]) : "");

  // Le prévisionnel se juge face au vrai pointage. Chaque mois où une personne
  // est prévue ou a pointé sur le projet compte une fois ; il est couvert quand
  // elle a de la charge prévue ce mois-là. Un mois prévu pas encore pointé (un
  // mois à venir) est donc couvert, et un mois pointé sans rien de prévu fait
  // baisser la part.
  function countForecast({ segments, realTime }) {
    // `Mois` fait foi ; `Start_At` reste lu pour les segments d'avant le passage au mois.
    const planned = new Set(segments
      .filter(isForecastSegment)
      .map((row) => personMonthKey(personKey(row), monthKeyOf(row.Mois) || monthKeyOf(row.Start_At)))
      .filter(Boolean));
    const clocked = realTime
      .filter((row) => toNumber(row.Allocation_Days) > 0)
      .map((row) => personMonthKey(personKey(row), monthKeyOf(row.Mois)))
      .filter(Boolean);
    const expected = new Set([...planned, ...clocked]);
    return { done: planned.size, total: expected.size };
  }

  // Le compte de chaque part d'une colonne notée, par clé de part.
  const COUNTERS = Object.freeze({
    inputData: countInputData,
    planIndices: countPlanIndices,
    planningBuild: countPlanningBuild,
    msProjectLink: countMsProjectLinks,
    forecast: countForecast,
  });
  // Les indications fait / pas fait d'une colonne, par clé de colonne.
  const CHECKERS = Object.freeze({
    budget: checkBudget,
  });

  // `tables` porte les tables brutes de Grist, sous les mêmes noms que TABLES.
  function buildDashboardRows(tables = {}) {
    const projects = core.groupProjectsByNumber(tables.projects)
      .filter((project) => !isHiddenProject(project));
    const index = createProjectIndex(projects);
    const groupByName = (name) => groupByProject(
      serviceRows(tables[name]),
      (row) => index.fromName(row[core.PROJECT_NAME_COLUMNS[TABLES[name]]])
    );
    const groupByNumber = (name) => groupByProject(
      serviceRows(tables[name]),
      (row) => index.fromNumber(row.NumeroProjet)
    );
    const groups = {
      references: groupByName("references"),
      plans: groupByName("listePlan"),
      planning: groupByName("planning"),
      budget: groupByNumber("budget"),
      segments: groupByNumber("timeSegments"),
      realTime: groupByNumber("timeReal"),
    };

    return projects.map((project) => {
      const rowsOf = (name) => groups[name].get(project.number) || [];
      const data = {
        references: rowsOf("references"),
        plans: rowsOf("plans"),
        documents: planningDocuments(rowsOf("planning")),
        budget: rowsOf("budget"),
        segments: rowsOf("segments"),
        realTime: rowsOf("realTime"),
      };
      return {
        number: project.number,
        name: project.name || project.number,
        names: [...project.names],
        cells: Object.fromEntries(
          FEATURES.map((feature) => [
            feature.key,
            feature.checks ? checksCell(feature, data) : scoreCell(feature, data),
          ])
        ),
      };
    });
  }

  function filterDashboardRows(rows, query) {
    const needle = lookupKey(query);
    if (!needle) return rows;
    return rows.filter((row) => (
      [row.number, ...row.names].some((value) => lookupKey(value).includes(needle))
    ));
  }

  // --- Textes d'affichage ---------------------------------------------------

  const STATUS_LABELS = Object.freeze({
    complete: "Utilisée",
    partial: "En partie",
    none: "Pas utilisée",
  });

  // Une part seule dans sa colonne s'écrit avec son unité (« 4 / 20 références
  // renseignées ») ; à plusieurs, chacune est nommée (« Indices », « 4 / 8 »).
  function describePart(part, count, alone) {
    const filled = count.total ? `${count.done} / ${count.total}` : "";
    if (alone) {
      const value = filled ? `${filled} ${part.unit}` : part.emptyLabel;
      return { label: "", value, tone: "" };
    }
    return { label: part.label, value: filled || part.emptyLabel, tone: "" };
  }

  // Les lignes d'une part : son compte, puis ce qui manque quand la part le nomme.
  function describePartLines(part, count, alone) {
    const lines = [describePart(part, count, alone)];
    const missing = count.total - count.done;
    if (part.missUnit && missing > 0) {
      const unit = missing > 1 ? part.missUnit.many : part.missUnit.one;
      lines.push({ label: "", value: `${missing} ${unit}`, tone: "" });
    }
    return lines;
  }

  function describeCheck(check, done) {
    return { label: check.label, value: done ? "Fait" : "Pas fait", tone: done ? "done" : "missing" };
  }

  // La couleur d'une case : un palier par note, du rouge (0) au vert (5). Une
  // case en fait / pas fait prend sur la même échelle le rouge, l'orange ou le vert.
  const CHECKS_LEVELS = Object.freeze({ none: 0, partial: 2, complete: NOTE_MAX });

  // Ce que la page écrit dans une case : la couleur seule ne suffit pas, la
  // note (ou le fait / pas fait) et les comptes disent pourquoi elle a cette couleur.
  function describeCell(feature, cell) {
    const statusLabel = STATUS_LABELS[cell.status];
    if (feature.checks) {
      const isDone = (key) => cell.checks.some((check) => check.key === key && check.done);
      return {
        status: cell.status,
        statusLabel,
        level: CHECKS_LEVELS[cell.status],
        note: "",
        lines: feature.checks.map((check) => describeCheck(check, isDone(check.key))),
        hint: `${statusLabel} — ${feature.rule}`,
      };
    }
    const countOf = (key) => cell.parts.find((part) => part.key === key) || { done: 0, total: 0 };
    const usage = Math.round(usageOf(cell.parts) * 100);
    return {
      status: cell.status,
      statusLabel,
      level: cell.note,
      note: `${cell.note}/${NOTE_MAX}`,
      lines: feature.parts.flatMap((part) => (
        describePartLines(part, countOf(part.key), feature.parts.length === 1)
      )),
      hint: `${statusLabel}, ${usage} % d'utilisation — ${feature.rule}`,
    };
  }

  function describeProjectCount(visible, total) {
    if (!total) return "Aucun projet";
    const noun = total > 1 ? "projets" : "projet";
    return visible === total ? `${total} ${noun}` : `${visible} / ${total} ${noun}`;
  }

  // --- Chargement et contrôle d'accès ---------------------------------------

  // Un refus porte un code (pour le programme), un titre et un message (pour
  // l'écran). Le message dit ce que le widget a lu : sans cela, rien ne
  // distingue une case non cochée d'une table illisible ou d'un profil mal reconnu.
  function refusal(code, title, message) {
    const error = new Error(message);
    error.code = code;
    error.title = title;
    return error;
  }

  async function readTable(docApi, tableName) {
    try {
      return await docApi.fetchTable(tableName);
    } catch (cause) {
      const reason = text(cause?.message ?? cause);
      throw refusal(
        "load-failed",
        "Chargement impossible",
        `La table ${tableName} n'a pas pu être lue${reason ? ` : ${reason}` : ""}. `
          + "Vérifie que le widget a l'accès complet au document et que cette table existe."
      );
    }
  }

  // Administrateur, ici, veut dire une seule chose : la case « Admin » cochée
  // sur sa ligne de Team. Un rôle « admin » ou une autre colonne ne suffit pas.
  function isDashboardAdmin(teamRow) {
    return core.isTruthy(teamRow?.Admin);
  }

  function describeUncheckedAdmin(value) {
    if (Array.isArray(value) && value[0] === "C") return "est masquée par une règle d'accès";
    const shown = text(value);
    if (value === false || shown === "") return "n'est pas cochée";
    return `n'est pas cochée (valeur lue : « ${shown} »)`;
  }

  function notAdminRefusal(currentUser, teamRows) {
    const email = text(currentUser.Email);
    const person = core.getTeamDisplayName(currentUser) || `la ligne n° ${currentUser.id}`;
    const readableRows = teamRows.filter((row) => core.isTruthy(row?.Moi)).length;
    let message = "Ce tableau de bord est réservé aux administrateurs. "
      + `Tu es reconnu comme ${person}${email ? ` (${email})` : ""} et la case Admin `
      + `de cette ligne de Team ${describeUncheckedAdmin(currentUser.Admin)}.`;
    if (readableRows > 1) {
      message += ` La colonne Moi est lisible sur ${readableRows} lignes de Team : la règle `
        + "d'accès qui la réserve à chacun ne s'applique pas dans ce document, la ligne "
        + "retenue n'est donc peut-être pas la tienne.";
    }
    return refusal("not-admin", "Accès réservé aux administrateurs", message);
  }

  // L'annuaire est lu seul, d'abord : tant que l'utilisateur n'est pas reconnu
  // administrateur, aucune donnée de projet n'est demandée au document.
  async function loadDashboard(docApi) {
    const teamRows = core.tableToRows(await readTable(docApi, TABLES.team));
    const currentUser = core.findCurrentTeamRow(teamRows);
    if (!currentUser) {
      throw refusal(
        "unidentified",
        "Profil non reconnu",
        `Ton profil n'a pas été reconnu : sur les ${teamRows.length} lignes de Team lues, `
          + "aucune n'a la colonne Moi cochée et lisible pour toi."
      );
    }
    if (!isDashboardAdmin(currentUser)) {
      throw notAdminRefusal(currentUser, teamRows);
    }
    const rawTables = await Promise.all(
      PROJECT_DATA_TABLES.map((name) => readTable(docApi, TABLES[name]))
    );
    return {
      rows: buildDashboardRows(Object.fromEntries(
        PROJECT_DATA_TABLES.map((name, position) => [name, rawTables[position]])
      )),
    };
  }

  return Object.freeze({
    SERVICE,
    TABLES,
    FEATURES,
    STATUS_LABELS,
    NOTE_MAX,
    buildDashboardRows,
    filterDashboardRows,
    describeCell,
    describeProjectCount,
    loadDashboard,
  });
});
