// Règles du tableau de bord : pour chaque projet et chaque fonction, combien
// d'éléments sont renseignés sur combien d'attendus. Aucun accès à la page ici,
// ce fichier se teste seul avec Node (tests/dashboard-core.test.cjs).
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
    projectTeam: core.PROJECT_TEAM_TABLE,
    timeSegments: "TimeSegment",
    timeReal: "TimeReal",
  });
  const PROJECT_DATA_TABLES = Object.freeze(
    Object.keys(TABLES).filter((name) => name !== "team")
  );

  // Les colonnes du tableau, dans l'ordre d'affichage. `unit` complète le
  // compte (« 3 / 8 plans liés »), `emptyLabel` le remplace quand il n'y a rien
  // à compter, `rule` explique la couleur au survol. `greenFrom` est la part
  // renseignée à partir de laquelle la case est verte : la moitié, ou tout.
  const FEATURES = Object.freeze([
    {
      key: "inputData",
      label: "Données d'entrée",
      unit: "références renseignées",
      emptyLabel: "Aucune référence",
      rule: "Références des documents de coffrage, hors archives, qui sont reçues ou qui ont une échéance.",
      greenFrom: 0.5,
    },
    {
      key: "planIndices",
      label: "Indices liste de plans",
      unit: "plans datés",
      emptyLabel: "Aucun plan",
      rule: "Plans de la liste qui ont au moins un indice daté, « Prev 0 » compris.",
      greenFrom: 0.5,
    },
    {
      key: "planningBuild",
      label: "Construction planning",
      unit: "armatures liées",
      emptyLabel: "Aucune armature",
      rule: "Plans d'armatures rattachés à un coffrage : même zone et même groupe.",
      greenFrom: 0.5,
    },
    {
      key: "msProjectLink",
      label: "Liaison MS Project",
      unit: "plans liés",
      emptyLabel: "Aucun plan",
      rule: "Plans du planning liés à une tâche MS Project. Le coffrage d'un groupe qui a des armatures n'est pas compté : ce sont elles qui portent le lien.",
      greenFrom: 0.5,
    },
    {
      key: "budget",
      label: "Budget",
      unit: "chapitres chiffrés",
      emptyLabel: "Aucun budget",
      rule: "Chapitres du budget qui ont un montant.",
      greenFrom: 1,
    },
    {
      key: "forecast",
      label: "Planning prévisionnel",
      unit: "mois pointés prévus",
      emptyLabel: "Ni pointage ni équipe",
      rule: "Mois pointés par chaque personne (temps réel) pour lesquels elle avait aussi de la charge prévisionnelle. Tant que le projet n'a aucun pointage, la case compte les personnes de l'équipe qui ont de la charge prévue.",
      greenFrom: 0.5,
    },
  ].map((feature) => Object.freeze(feature)));

  const text = core.toText;
  // Clé de comparaison : sans accents, sans casse, espaces réduits.
  const lookupKey = core.normalizeProjectNameKey;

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

  // Rouge quand rien n'est renseigné (ou qu'il n'y a rien à compter), vert à
  // partir du seuil de la colonne, orange entre les deux. Un compte porte sa
  // propre unité quand il ne compte pas la même chose que le reste de sa
  // colonne ; une case vide n'en a pas besoin.
  function toCell({ done, total, unit }, greenFrom) {
    let status = "partial";
    if (!total || !done) status = "none";
    else if (done >= total * greenFrom) status = "complete";
    return unit && total ? { status, done, total, unit } : { status, done, total };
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

  function countBudget({ budget }) {
    return tally(budget, (row) => toNumber(row.Amount) > 0);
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

  // Le prévisionnel se juge face au vrai pointage : chaque mois où une personne
  // a pointé sur le projet devait avoir de la charge prévue pour elle. Tant
  // qu'il n'y a aucun pointage, il reste à dire si l'équipe a de la charge.
  function countForecast({ team, segments, realTime }) {
    const forecasts = segments.filter(isForecastSegment);
    const clocked = new Set(realTime
      .filter((row) => toNumber(row.Allocation_Days) > 0)
      .map((row) => personMonthKey(personKey(row), monthKeyOf(row.Mois)))
      .filter(Boolean));
    if (clocked.size) {
      // `Mois` fait foi ; `Start_At` reste lu pour les segments d'avant le passage au mois.
      const planned = new Set(forecasts.map((row) => (
        personMonthKey(personKey(row), monthKeyOf(row.Mois) || monthKeyOf(row.Start_At))
      )));
      return tally([...clocked], (key) => planned.has(key));
    }
    const peopleOf = (rows) => new Set(rows.map(personKey).filter(Boolean));
    const plannedPeople = peopleOf(forecasts);
    return {
      ...tally([...peopleOf(team)], (person) => plannedPeople.has(person)),
      unit: "personnes planifiées",
    };
  }

  const COUNTERS = Object.freeze({
    inputData: countInputData,
    planIndices: countPlanIndices,
    planningBuild: countPlanningBuild,
    msProjectLink: countMsProjectLinks,
    budget: countBudget,
    forecast: countForecast,
  });

  // `tables` porte les tables brutes de Grist, sous les mêmes noms que TABLES.
  function buildDashboardRows(tables = {}) {
    const projects = core.groupProjectsByNumber(tables.projects);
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
      team: groupByNumber("projectTeam"),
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
        team: rowsOf("team"),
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
            toCell(COUNTERS[feature.key](data), feature.greenFrom),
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

  function describeGreenThreshold(feature) {
    return feature.greenFrom < 1
      ? `Vert à partir de ${Math.round(feature.greenFrom * 100)} %.`
      : "Vert quand tout est renseigné.";
  }

  // Ce que la page écrit dans une case : la couleur seule ne suffit pas, le
  // compte dit pourquoi la case a cette couleur.
  function describeCell(feature, cell) {
    const statusLabel = STATUS_LABELS[cell.status];
    const count = cell.total ? `${cell.done} / ${cell.total}` : "—";
    const caption = cell.total ? cell.unit || feature.unit : feature.emptyLabel;
    return {
      status: cell.status,
      statusLabel,
      count,
      caption,
      hint: `${statusLabel} — ${feature.rule} ${describeGreenThreshold(feature)}`,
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
    buildDashboardRows,
    filterDashboardRows,
    describeCell,
    describeProjectCount,
    loadDashboard,
  });
});
