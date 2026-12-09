const test = require("node:test");
const assert = require("node:assert/strict");
const dashboard = require("../dashboard-core.js");

// 2026-01-01 et 2026-02-01 en secondes, comme Grist renvoie une colonne Date.
const JAN_2026 = 1767225600;
const FEB_2026 = 1769904000;
// 1900-01-01 : la valeur « vide » des dates de References2.
const SENTINEL = -2208988800;

const PROJECTS = [
  { id: 10, Numero_de_projet: "100", Nom_de_projet: "Alpha" },
  { id: 11, Numero_de_projet: "100", Nom_de_projet: "Alpha Alias" },
  { id: 20, Numero_de_projet: "200", Nom_de_projet: "Beta" },
];
const NO_DATA = {
  projects: PROJECTS,
  references: [],
  listePlan: [],
  planning: [],
  budget: [],
  projectTeam: [],
  timeSegments: [],
  timeReal: [],
};
// Écrites à la main : une liste tirée du code testé laisserait passer une liste vide.
const FEATURE_KEYS = [
  "inputData",
  "planIndices",
  "planningBuild",
  "msProjectLink",
  "budget",
  "forecast",
];
const build = (tables = {}) => dashboard.buildDashboardRows({ ...NO_DATA, ...tables });
const cell = (rows, number, key) => rows.find((row) => row.number === number).cells[key];

// Ligne References2 telle que la création de projet la pose : en attente, rien de saisi.
let nextId = 1;
const reference = (NomProjet, fields = {}) => ({
  id: nextId++,
  NomProjet,
  NumeroDocument: "001",
  NomDocument: "Plan A",
  Type_document: "COFFRAGE",
  Zone: "",
  Emetteur: "Architecte",
  Reference: "_",
  Indice: "-",
  Recu: SENTINEL,
  DescriptionObservations: "EN ATTENTE",
  DateLimite: SENTINEL,
  DureeLimite: "",
  Retard: 0,
  Bloquant: false,
  Archive: false,
  Remarque: "",
  Service: "Structure",
  ...fields,
});
const plan = (Nom_projet, NumeroDocument, fields = {}) => ({
  id: nextId++,
  Nom_projet,
  NumeroDocument,
  Type_document: "COFFRAGE",
  Designation: `Plan ${NumeroDocument}`,
  Zone: "",
  Indice: null,
  DateDiffusion: null,
  Service: "Structure",
  ...fields,
});
const planningDoc = (NomProjet, Type_doc, Zone, Groupe, fields = {}) => ({
  id: nextId++,
  NomProjet,
  ID2: "001",
  Taches: "Plan",
  Type_doc,
  Zone,
  Groupe,
  Ligne_planning: "",
  Nom_XML: "",
  Service: "Structure",
  ...fields,
});
const budgetLine = (NumeroProjet, Amount, fields = {}) => ({
  id: nextId++,
  NumeroProjet,
  Chapter: "01-Analyse Dossier-Organisation",
  Amount,
  Service: "Structure",
  ...fields,
});
const teamMember = (NumeroProjet, Name, fields = {}) => ({
  id: nextId++,
  NumeroProjet,
  Name,
  Role: "Projeteur",
  Daily_Rate: 0,
  Service: "Structure",
  ...fields,
});
const segment = (NumeroProjet, Name, Effectif, fields = {}) => ({
  id: nextId++,
  NumeroProjet,
  Name,
  Mois: JAN_2026,
  Effectif,
  Allocation_Days: 21,
  Service: "Structure",
  ...fields,
});

// Pointage réel d'une personne sur un projet, pour un mois.
const realTime = (NumeroProjet, Name, Mois, Allocation_Days = 5, fields = {}) => ({
  id: nextId++,
  NumeroProjet,
  Name,
  Mois,
  Allocation_Days,
  ID_Collaborateur: "",
  Service: "Structure",
  ...fields,
});
// Le 1er du mois à minuit, heure locale, en secondes : ce que la gestion des
// dépenses écrit dans TimeSegment.Mois.
const monthStart = (year, month) => Math.floor(new Date(year, month - 1, 1).getTime() / 1000);

test("les fonctions sortent dans l'ordre demandé", () => {
  assert.deepEqual(dashboard.FEATURES.map((feature) => feature.label), [
    "Données d'entrée",
    "Indices liste de plans",
    "Construction planning",
    "Liaison MS Project",
    "Budget",
    "Planning prévisionnel",
  ]);
});

test("un projet à plusieurs noms donne une seule ligne, triée par numéro", () => {
  const rows = build({
    projects: [PROJECTS[2], PROJECTS[0], PROJECTS[1]],
  });
  assert.deepEqual(rows.map((row) => row.number), ["100", "200"]);
  assert.equal(rows[0].name, "Alpha");
  assert.deepEqual(rows[0].names, ["Alpha", "Alpha Alias"]);
});

test("un projet sans aucune donnée est « non utilisé » sur chaque fonction", () => {
  const rows = build();
  for (const key of FEATURE_KEYS) {
    assert.deepEqual(cell(rows, "200", key), { status: "none", done: 0, total: 0 }, key);
  }
});

test("chaque colonne annoncée a sa case sur chaque projet", () => {
  assert.deepEqual(dashboard.FEATURES.map((feature) => feature.key), FEATURE_KEYS);
  assert.deepEqual(Object.keys(build()[0].cells), FEATURE_KEYS);
});

test("données d'entrée : une référence compte dès qu'elle est reçue ou a une échéance", () => {
  const cases = [
    ["date de réception", { Recu: JAN_2026 }, 1],
    ["référence saisie", { Reference: "NDC-12" }, 1],
    ["durée limite", { DureeLimite: "3" }, 1],
    ["durée limite de zéro semaine", { DureeLimite: "0" }, 1],
    ["date limite", { DateLimite: FEB_2026 }, 1],
    ["date limite en texte", { DateLimite: "2026-02-01" }, 1],
    ["ligne en attente, telle que créée", {}, 0],
    ["dates « vides » écrites en texte", { Recu: "1900-01-01", DateLimite: "01/01/1900" }, 0],
    ["dates absentes", { Recu: null, DateLimite: "" }, 0],
    ["tiret à la place de la référence", { Reference: "-" }, 0],
  ];
  for (const [label, fields, done] of cases) {
    const rows = build({ references: [reference("Alpha", fields)] });
    assert.deepEqual(
      cell(rows, "100", "inputData"),
      { status: done ? "complete" : "none", done, total: 1 },
      label
    );
  }
});

test("données d'entrée : seules les références Structure non archivées du projet comptent", () => {
  const rows = build({
    references: [
      reference("Alpha", { Recu: JAN_2026 }),
      reference("Alpha Alias", { Recu: JAN_2026 }),
      reference("  alpha ", {}),
      reference("Alpha", { Recu: JAN_2026, Archive: true }),
      reference("Alpha", { Recu: JAN_2026, Service: "Synthese" }),
      reference("Projet inconnu", { Recu: JAN_2026 }),
      reference("Beta", {}),
    ],
  });
  assert.deepEqual(cell(rows, "100", "inputData"), { status: "complete", done: 2, total: 3 });
  assert.deepEqual(cell(rows, "200", "inputData"), { status: "none", done: 0, total: 1 });
});

test("données d'entrée : seules les références des documents de coffrage comptent", () => {
  const rows = build({
    references: [
      reference("Alpha", { Type_document: "COFFRAGE" }),
      reference("Alpha", { Type_document: "Coffrage niveau 2" }),
      reference("Alpha", { Type_document: "ARMATURES", Recu: JAN_2026 }),
      reference("Alpha", { Type_document: "NDC", Recu: JAN_2026 }),
      reference("Alpha", { Type_document: "", Recu: JAN_2026 }),
    ],
  });
  assert.deepEqual(cell(rows, "100", "inputData"), { status: "none", done: 0, total: 2 });
});

test("la moitié renseignée suffit pour le vert, sauf pour le budget qui doit être complet", () => {
  // Pour chaque fonction : `done` éléments renseignés sur `total`.
  const fixtures = {
    inputData: (done, total) => ({
      references: Array.from({ length: total }, (_, i) => (
        reference("Alpha", i < done ? { Recu: JAN_2026 } : {})
      )),
    }),
    planIndices: (done, total) => ({
      listePlan: Array.from({ length: total }, (_, i) => (
        plan("Alpha", String(i + 1), i < done ? { Indice: "0", DateDiffusion: JAN_2026 } : {})
      )),
    }),
    planningBuild: (done, total) => ({
      planning: [
        planningDoc("Alpha", "COFFRAGE", "Z1", "1"),
        ...Array.from({ length: total }, (_, i) => (
          planningDoc("Alpha", "ARMATURES", "Z1", i < done ? "1" : "")
        )),
      ],
    }),
    msProjectLink: (done, total) => ({
      planning: Array.from({ length: total }, (_, i) => (
        planningDoc("Alpha", "NDC", "Z1", "", { Ligne_planning: i < done ? "12" : "" })
      )),
    }),
    budget: (done, total) => ({
      budget: Array.from({ length: total }, (_, i) => budgetLine("100", i < done ? 100 : 0)),
    }),
  };
  const cases = [
    ["inputData", 1, 2, "complete"],
    ["inputData", 1, 3, "partial"],
    ["planIndices", 1, 2, "complete"],
    ["planIndices", 1, 3, "partial"],
    ["planningBuild", 1, 2, "complete"],
    ["planningBuild", 1, 3, "partial"],
    ["msProjectLink", 1, 2, "complete"],
    ["msProjectLink", 1, 3, "partial"],
    ["budget", 1, 2, "partial"],
    ["budget", 3, 4, "partial"],
    ["budget", 2, 2, "complete"],
  ];
  for (const [key, done, total, status] of cases) {
    const rows = build(fixtures[key](done, total));
    assert.deepEqual(cell(rows, "100", key), { status, done, total }, `${key} ${done}/${total}`);
  }
});

test("une colonne projet qui contient l'identifiant de la ligne Projets2 est reconnue", () => {
  const rows = build({
    references: [reference(11, { Recu: JAN_2026 })],
    listePlan: [plan(20, "001", { Indice: "0", DateDiffusion: JAN_2026 })],
  });
  assert.deepEqual(cell(rows, "100", "inputData"), { status: "complete", done: 1, total: 1 });
  assert.deepEqual(cell(rows, "200", "planIndices"), { status: "complete", done: 1, total: 1 });
});

test("indices : un plan compte dès qu'un de ses indices a une date, « Prev 0 » compris", () => {
  const rows = build({
    listePlan: [
      plan("Alpha", "001", { Indice: "0", DateDiffusion: JAN_2026 }),
      plan("Alpha", "001", { Indice: "A", DateDiffusion: FEB_2026 }),
      plan("Alpha", "002", { Indice: "Prev 0", DateDiffusion: JAN_2026 }),
      plan("Alpha", "003"),
      plan("Alpha", "004", { Indice: "0", DateDiffusion: null }),
      plan("Alpha", "005", { Indice: "", DateDiffusion: JAN_2026 }),
    ],
  });
  assert.deepEqual(cell(rows, "100", "planIndices"), { status: "partial", done: 2, total: 5 });
});

test("indices : le même numéro dans deux zones fait deux plans", () => {
  const rows = build({
    listePlan: [
      plan("Alpha", "001", { Zone: "Bâtiment A", Indice: "0", DateDiffusion: JAN_2026 }),
      plan("Alpha", "001", { Zone: "Bâtiment B" }),
    ],
  });
  assert.deepEqual(cell(rows, "100", "planIndices"), { status: "complete", done: 1, total: 2 });
});

test("construction : une armature est liée quand un coffrage partage sa zone et son groupe", () => {
  const rows = build({
    planning: [
      planningDoc("Alpha", "COFFRAGE", "Z1", "1"),
      planningDoc("Alpha", "ARMATURES", "Z1", "1"),
      planningDoc("Alpha", "ARMATURES", "Z1", ""),
      planningDoc("Alpha", "ARMATURES", "Z2", "1"),
      planningDoc("Alpha", "NDC", "Z1", ""),
      planningDoc("Alpha", "", "Z1", "", { ID2: "", Taches: "" }),
    ],
  });
  assert.deepEqual(cell(rows, "100", "planningBuild"), { status: "partial", done: 1, total: 3 });
});

test("construction : « Sans zone » et une zone vide désignent la même zone", () => {
  const rows = build({
    planning: [
      planningDoc("Alpha", "COFFRAGE", "", "2"),
      planningDoc("Alpha", "ARMATURES", "Sans zone", "2"),
    ],
  });
  assert.deepEqual(cell(rows, "100", "planningBuild"), { status: "complete", done: 1, total: 1 });
});

test("construction : un projet sans plan d'armatures n'a rien à lier", () => {
  const rows = build({ planning: [planningDoc("Alpha", "COFFRAGE", "Z1", "1")] });
  assert.deepEqual(cell(rows, "100", "planningBuild"), { status: "none", done: 0, total: 0 });
});

test("MS Project : le coffrage d'un groupe à armatures n'est pas attendu, ses armatures portent le lien", () => {
  const rows = build({
    planning: [
      planningDoc("Alpha", "COFFRAGE", "Z1", "1"),
      planningDoc("Alpha", "ARMATURES", "Z1", "1", { Ligne_planning: "45" }),
      planningDoc("Alpha", "COFFRAGE", "Z1", "2", { Ligne_planning: "0" }),
      planningDoc("Alpha", "NDC", "Z1", "", { Ligne_planning: 12 }),
      planningDoc("Alpha", "", "Z1", "", { ID2: "", Taches: "" }),
      // Ancien segment de synthèse, que le planning Structure n'affiche pas non plus.
      planningDoc("Alpha", "Synthese", "Z1", ""),
    ],
  });
  assert.deepEqual(cell(rows, "100", "msProjectLink"), { status: "complete", done: 2, total: 3 });
});

test("MS Project : sans zone, le coffrage garde son propre lien même avec des armatures", () => {
  const rows = build({
    planning: [
      planningDoc("Alpha", "COFFRAGE", "", "3"),
      planningDoc("Alpha", "ARMATURES", "", "3", { Ligne_planning: "77" }),
    ],
  });
  assert.deepEqual(cell(rows, "100", "msProjectLink"), { status: "complete", done: 1, total: 2 });
});

test("budget : un chapitre compte quand il a un montant", () => {
  const rows = build({
    budget: [
      budgetLine("100", 1000),
      budgetLine("100", "1 234,5"),
      budgetLine("100", 0),
      budgetLine("100", null),
      budgetLine("200", 500),
      budgetLine(" 2 00 ", 250),
    ],
  });
  assert.deepEqual(cell(rows, "100", "budget"), { status: "partial", done: 2, total: 4 });
  assert.deepEqual(cell(rows, "200", "budget"), { status: "complete", done: 2, total: 2 });
});

test("prévisionnel : chaque mois pointé par une personne doit avoir de la charge prévue pour elle", () => {
  const rows = build({
    timeReal: [
      realTime("100", "Bob Durand", "2026-01"),
      realTime("100", "Bob Durand", "02/2026"),
      realTime(100, "Chloé Petit", monthStart(2026, 1)),
      realTime("100", "Chloé Petit", "2026-02", 0),
      realTime("100", "Dan Roy", "2026-01-15"),
      realTime("100", "Eve Noir", "2026-01"),
      realTime("200", "Bob Durand", "2026-03"),
      realTime("100", "Bob Durand", "2026-03", 5, { Service: "Synthese" }),
    ],
    timeSegments: [
      segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 1) }),
      segment("100", "chloe petit", "1,5", { Mois: "2026-01" }),
      segment("100", "Chloé Petit", 3, { Mois: monthStart(2026, 3) }),
      segment("100", "Dan Roy", 4, { Mois: monthStart(2026, 2) }),
      segment("100", "Eve Noir", "", { Mois: monthStart(2026, 1) }),
      segment("200", "Eve Noir", 2, { Mois: monthStart(2026, 1) }),
    ],
  });
  // Pointés : Bob janvier et février, Chloé janvier, Dan janvier, Eve janvier.
  // Prévus pour le même mois : Bob janvier, Chloé janvier.
  assert.deepEqual(cell(rows, "100", "forecast"), { status: "partial", done: 2, total: 5 });
});

test("prévisionnel : un seul mois prévu sur plusieurs mois pointés laisse la case orange", () => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];
  const rows = build({
    timeReal: months.map((month) => realTime("100", "Bob Durand", month)),
    timeSegments: [segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 1) })],
  });
  assert.deepEqual(cell(rows, "100", "forecast"), { status: "partial", done: 1, total: 6 });
});

test("prévisionnel : la moitié des mois pointés couverts suffit pour le vert", () => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04"];
  const rows = build({
    timeReal: months.map((month) => realTime("100", "Bob Durand", month)),
    timeSegments: [
      segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 1) }),
      segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 2) }),
    ],
  });
  assert.deepEqual(cell(rows, "100", "forecast"), { status: "complete", done: 2, total: 4 });
});

test("prévisionnel : du pointage sans aucune charge prévue donne une case rouge", () => {
  const rows = build({
    projectTeam: [teamMember("100", "Bob Durand")],
    timeReal: [realTime("100", "Bob Durand", "2026-01"), realTime("100", "Bob Durand", "2026-02")],
  });
  assert.deepEqual(cell(rows, "100", "forecast"), { status: "none", done: 0, total: 2 });
});

test("prévisionnel : un segment sans mois se lit sur son ancienne date de début", () => {
  const rows = build({
    timeReal: [realTime("100", "Bob Durand", "2026-01")],
    timeSegments: [segment("100", "Bob Durand", 2, { Mois: null, Start_At: monthStart(2026, 1) })],
  });
  assert.deepEqual(cell(rows, "100", "forecast"), { status: "complete", done: 1, total: 1 });
});

test("prévisionnel, sans aucun pointage : la case compte les personnes de l'équipe qui ont de la charge", () => {
  const rows = build({
    projectTeam: [
      teamMember("100", "Chloé Petit"),
      teamMember("100", "Bob Durand"),
      teamMember("100", "Dan Roy"),
      teamMember("100", "Eve Noir"),
    ],
    timeSegments: [
      segment(100, "chloe  petit", "2,5"),
      segment("200", "Bob Durand", 3),
      segment("100", "Bob Durand", ""),
      segment("100", "Dan Roy", 4, { Segment_Type: "Réel" }),
      segment("100", "Eve Noir", 1, { Segment_Type: "Prévisionnel" }),
      segment("100", "Personne Hors Equipe", 5),
    ],
  });
  assert.deepEqual(
    cell(rows, "100", "forecast"),
    { status: "complete", done: 2, total: 4, unit: "personnes planifiées" }
  );
});

test("prévisionnel, sans aucun pointage : une personne inscrite deux fois dans l'équipe ne compte qu'une fois", () => {
  const rows = build({
    projectTeam: [teamMember("100", "Bob Durand"), teamMember("100", "bob durand")],
    timeSegments: [segment("100", "Bob Durand", 2)],
  });
  assert.deepEqual(
    cell(rows, "100", "forecast"),
    { status: "complete", done: 1, total: 1, unit: "personnes planifiées" }
  );
});

test("une ligne sans service appartient à Structure, une ligne d'un autre service est ignorée", () => {
  const rows = build({
    budget: [
      budgetLine("100", 10, { Service: "" }),
      budgetLine("100", 10, { Service: "Synthèse" }),
      budgetLine("100", 10, { Service: "Topographie" }),
    ],
  });
  assert.deepEqual(cell(rows, "100", "budget"), { status: "complete", done: 1, total: 1 });
});

test("les tables sont acceptées au format colonnes renvoyé par Grist", () => {
  const rows = dashboard.buildDashboardRows({
    ...NO_DATA,
    projects: { id: [10], Numero_de_projet: ["100"], Nom_de_projet: ["Alpha"] },
    budget: {
      id: [1, 2],
      NumeroProjet: ["100", "100"],
      Chapter: ["01", "02"],
      Amount: [10, 0],
      Service: ["Structure", "Structure"],
    },
  });
  assert.deepEqual(rows.map((row) => row.number), ["100"]);
  assert.deepEqual(cell(rows, "100", "budget"), { status: "partial", done: 1, total: 2 });
});

test("la recherche trouve un projet par son numéro ou par l'un de ses noms", () => {
  const rows = build();
  const numbers = (query) => dashboard.filterDashboardRows(rows, query).map((row) => row.number);
  assert.deepEqual(numbers(""), ["100", "200"]);
  assert.deepEqual(numbers("  "), ["100", "200"]);
  assert.deepEqual(numbers("20"), ["200"]);
  assert.deepEqual(numbers("ALIAS"), ["100"]);
  assert.deepEqual(numbers("béta"), ["200"]);
  assert.deepEqual(numbers("gamma"), []);
});

test("une case affiche son compte et son unité, ou dit qu'il n'y a rien à compter", () => {
  const budget = dashboard.FEATURES.find((feature) => feature.key === "budget");
  const partial = dashboard.describeCell(budget, { status: "partial", done: 2, total: 4 });
  assert.equal(partial.count, "2 / 4");
  assert.equal(partial.caption, "chapitres chiffrés");
  assert.equal(partial.statusLabel, "En partie");

  const empty = dashboard.describeCell(budget, { status: "none", done: 0, total: 0 });
  assert.equal(empty.count, "—");
  assert.equal(empty.caption, "Aucun budget");
  assert.equal(empty.statusLabel, "Pas utilisée");

  const complete = dashboard.describeCell(budget, { status: "complete", done: 4, total: 4 });
  assert.equal(complete.count, "4 / 4");
  assert.equal(complete.statusLabel, "Utilisée");
});

test("une case qui compte autre chose que sa colonne affiche sa propre unité", () => {
  const forecast = dashboard.FEATURES.find((feature) => feature.key === "forecast");
  const byPeople = dashboard.describeCell(
    forecast,
    { status: "partial", done: 1, total: 4, unit: "personnes planifiées" }
  );
  assert.equal(byPeople.caption, "personnes planifiées");
  const byMonths = dashboard.describeCell(forecast, { status: "partial", done: 1, total: 4 });
  assert.equal(byMonths.caption, forecast.unit);
  assert.notEqual(forecast.unit, "personnes planifiées");
});

test("l'aide d'une case rappelle son état et la règle de sa colonne", () => {
  const budget = dashboard.FEATURES.find((feature) => feature.key === "budget");
  const { hint } = dashboard.describeCell(budget, { status: "partial", done: 2, total: 4 });
  assert.match(hint, /En partie/);
  assert.ok(hint.includes(budget.rule));
});

test("l'aide d'une case dit à partir de quand sa colonne passe au vert", () => {
  const hintOf = (key) => dashboard.describeCell(
    dashboard.FEATURES.find((feature) => feature.key === key),
    { status: "partial", done: 1, total: 4 }
  ).hint;
  for (const key of ["inputData", "planIndices", "planningBuild", "msProjectLink"]) {
    assert.match(hintOf(key), /50 %/, key);
  }
  assert.doesNotMatch(hintOf("budget"), /50 %/);
  assert.match(hintOf("budget"), /tout/);
});

test("le compteur de projets signale une recherche qui masque des projets", () => {
  assert.equal(dashboard.describeProjectCount(12, 12), "12 projets");
  assert.equal(dashboard.describeProjectCount(1, 1), "1 projet");
  assert.equal(dashboard.describeProjectCount(3, 12), "3 / 12 projets");
  assert.equal(dashboard.describeProjectCount(0, 12), "0 / 12 projets");
  assert.equal(dashboard.describeProjectCount(0, 0), "Aucun projet");
});

// Faux document Grist : il rend les tables demandées et note l'ordre des lectures.
const createDocApi = (team, { failing = "" } = {}) => {
  const calls = [];
  const tables = {
    Team: team,
    Projets2: PROJECTS,
    References2: [reference("Alpha", { Recu: JAN_2026 })],
    ListePlan_NDC_COF: [plan("Alpha", "001", { Indice: "0", DateDiffusion: JAN_2026 })],
    Planning_Projet: [
      planningDoc("Alpha", "COFFRAGE", "Z1", "1"),
      planningDoc("Alpha", "ARMATURES", "Z1", "1", { Ligne_planning: "45" }),
    ],
    Budget: [budgetLine("100", 1000)],
    ProjectTeam: [teamMember("100", "Bob Durand")],
    TimeSegment: [segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 1) })],
    TimeReal: [realTime("100", "Bob Durand", "2026-01")],
  };
  return {
    calls,
    async fetchTable(name) {
      calls.push(name);
      if (name === failing) throw new Error("Access not granted");
      if (!(name in tables)) throw new Error(`Table inconnue : ${name}`);
      return tables[name];
    },
  };
};
const teamRow = (fields) => ({
  id: 1,
  Prenom: "Dan",
  Nom: "Roy",
  PrenomNom: "Dan Roy",
  Email: "dan@x.com",
  Service: "Structure",
  Role: "Ingénieur",
  Admin: false,
  Moi: false,
  ...fields,
});

test("un administrateur reçoit le tableau calculé sur les tables du document", async () => {
  const docApi = createDocApi([teamRow({ Admin: true, Moi: true })]);
  const { rows } = await dashboard.loadDashboard(docApi);
  assert.ok(docApi.calls.includes("TimeReal"), "le pointage réel doit être lu");
  assert.deepEqual(cell(rows, "100", "forecast"), { status: "complete", done: 1, total: 1 });
  assert.deepEqual(rows.map((row) => row.number), ["100", "200"]);
  for (const key of FEATURE_KEYS) {
    assert.equal(cell(rows, "100", key).status, "complete", key);
    assert.equal(cell(rows, "200", key).status, "none", key);
  }
});

test("un non-administrateur est refusé avant toute lecture des données des projets", async () => {
  const docApi = createDocApi([teamRow({ Admin: false, Moi: true })]);
  await assert.rejects(dashboard.loadDashboard(docApi), { code: "not-admin" });
  assert.deepEqual(docApi.calls, ["Team"]);
});

test("seule la case Admin de Team ouvre le tableau, pas un rôle ou une autre colonne", async () => {
  const lookalikes = [
    { Role: "admin" },
    { IsAdmin: true },
    { Administrateur: true },
  ];
  for (const fields of lookalikes) {
    const docApi = createDocApi([teamRow({ Admin: false, Moi: true, ...fields })]);
    await assert.rejects(dashboard.loadDashboard(docApi), { code: "not-admin" }, JSON.stringify(fields));
    assert.deepEqual(docApi.calls, ["Team"], JSON.stringify(fields));
  }
});

const refusal = async (team, options) => {
  try {
    await dashboard.loadDashboard(createDocApi(team, options));
  } catch (error) {
    return error;
  }
  throw new Error("le chargement aurait dû être refusé");
};

test("un refus dit quelle ligne de Team a été reconnue et ce que vaut sa case Admin", async () => {
  const error = await refusal([
    teamRow({ id: 1, Moi: ["C"], Admin: true, PrenomNom: "Alice Martin", Email: "alice@x.com" }),
    teamRow({ id: 2, Moi: true, Admin: false }),
  ]);
  assert.equal(error.code, "not-admin");
  assert.match(error.message, /Dan Roy/);
  assert.match(error.message, /dan@x\.com/);
  assert.match(error.message, /n'est pas cochée/);
  assert.doesNotMatch(error.message, /Alice/);
});

test("un refus cite la valeur lue quand la case Admin ne contient pas un oui ou un non", async () => {
  const error = await refusal([teamRow({ Moi: true, Admin: "VRAI" })]);
  assert.equal(error.code, "not-admin");
  assert.match(error.message, /VRAI/);
});

test("un refus signale que la colonne Moi est lisible sur plusieurs lignes", async () => {
  const error = await refusal([
    teamRow({ id: 1, Moi: true, Admin: false }),
    teamRow({ id: 2, Moi: true, Admin: true, PrenomNom: "Alice Martin", Email: "alice@x.com" }),
    teamRow({ id: 3, Moi: true, Admin: false, PrenomNom: "Bob Durand", Email: "bob@x.com" }),
  ]);
  assert.equal(error.code, "not-admin");
  assert.match(error.message, /3 lignes/);
});

test("un profil non reconnu dit combien de lignes de Team ont été lues", async () => {
  const error = await refusal([
    teamRow({ id: 1, Moi: ["C"] }),
    teamRow({ id: 2, Moi: false }),
  ]);
  assert.equal(error.code, "unidentified");
  assert.match(error.message, /2 lignes/);
});

test("une table illisible est nommée, avec la raison donnée par Grist", async () => {
  const admin = [teamRow({ Admin: true, Moi: true })];
  const budget = await refusal(admin, { failing: "Budget" });
  assert.equal(budget.code, "load-failed");
  assert.match(budget.message, /Budget/);
  assert.match(budget.message, /Access not granted/);

  const team = await refusal(admin, { failing: "Team" });
  assert.equal(team.code, "load-failed");
  assert.match(team.message, /Team/);
});

test("chaque refus porte un titre qui dit de quel problème il s'agit", async () => {
  const titles = new Set([
    (await refusal([teamRow({ Admin: false, Moi: true })])).title,
    (await refusal([teamRow({ Admin: true, Moi: false })])).title,
    (await refusal([teamRow({ Admin: true, Moi: true })], { failing: "Budget" })).title,
  ]);
  assert.equal(titles.size, 3);
  assert.ok([...titles].every((title) => typeof title === "string" && title.length > 0));
});

test("un utilisateur absent de Team est refusé avant toute lecture des données des projets", async () => {
  const docApi = createDocApi([teamRow({ Admin: true, Moi: false })]);
  await assert.rejects(dashboard.loadDashboard(docApi), { code: "unidentified" });
  assert.deepEqual(docApi.calls, ["Team"]);
});
