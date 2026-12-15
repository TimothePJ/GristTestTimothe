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
const FEATURE_KEYS = ["inputData", "planning", "budget", "resources"];
// Les colonnes qui reçoivent une note sur 5 ; le budget se lit en fait / pas fait.
const SCORED_KEYS = ["inputData", "planning", "resources"];
const build = (tables = {}) => dashboard.buildDashboardRows({ ...NO_DATA, ...tables });
const cell = (rows, number, key) => rows.find((row) => row.number === number).cells[key];
// Le compte d'une part (« 3 renseignés sur 8 »), quelle que soit la colonne qui la porte.
const part = (rows, number, key) => {
  const cells = Object.values(rows.find((row) => row.number === number).cells);
  const found = cells.flatMap((candidate) => candidate.parts || []).find((candidate) => candidate.key === key);
  assert.ok(found, `part inconnue : ${key}`);
  const { key: ignored, ...count } = found;
  return count;
};
// Les deux indications du budget, sous la forme { integrated, spread }.
const budgetChecks = (rows, number) => Object.fromEntries(
  cell(rows, number, "budget").checks.map((check) => [check.key, check.done])
);
const feature = (key) => dashboard.FEATURES.find((candidate) => candidate.key === key);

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
// Comme dans le document, chaque ligne de budget est un chapitre à part.
const budgetLine = (NumeroProjet, Amount, fields = {}) => ({
  id: nextId++,
  NumeroProjet,
  Chapter: `Chapitre ${nextId}`,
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
  assert.deepEqual(dashboard.FEATURES.map((column) => column.label), [
    "Données d'entrée",
    "Planning",
    "Budget",
    "Prévisionnel",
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

test("le projet d'essai « Test Synthese » n'est pas dans le tableau", () => {
  const rows = build({
    projects: [
      ...PROJECTS,
      { id: 30, Numero_de_projet: "300", Nom_de_projet: "Test Synthese" },
      { id: 31, Numero_de_projet: "301", Nom_de_projet: "  test  SYNTHÈSE " },
      // Un vrai projet dont le nom commence pareil reste affiché.
      { id: 32, Numero_de_projet: "302", Nom_de_projet: "Test Synthese Lyon" },
    ],
  });
  assert.deepEqual(rows.map((row) => row.number), ["100", "200", "302"]);
});

test("un projet sans aucune donnée est « non utilisé » sur chaque fonction", () => {
  const rows = build();
  for (const key of FEATURE_KEYS) {
    assert.equal(cell(rows, "200", key).status, "none", key);
  }
  for (const key of SCORED_KEYS) {
    assert.equal(cell(rows, "200", key).note, 0, key);
  }
  for (const key of ["inputData", "planIndices", "planningBuild", "msProjectLink", "forecast"]) {
    assert.deepEqual(part(rows, "200", key), { done: 0, total: 0 }, key);
  }
  assert.deepEqual(budgetChecks(rows, "200"), { integrated: false, spread: false });
});

test("chaque colonne annoncée a sa case sur chaque projet", () => {
  assert.deepEqual(dashboard.FEATURES.map((column) => column.key), FEATURE_KEYS);
  assert.deepEqual(Object.keys(build()[0].cells), FEATURE_KEYS);
});

test("la colonne Planning réunit les indices, les armatures liées et le lien MS Project", () => {
  const planning = cell(build(), "100", "planning");
  assert.deepEqual(planning.parts.map((entry) => entry.key), [
    "planIndices",
    "planningBuild",
    "msProjectLink",
  ]);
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
    assert.deepEqual(part(rows, "100", "inputData"), { done, total: 1 }, label);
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
  assert.deepEqual(part(rows, "100", "inputData"), { done: 2, total: 3 });
  assert.deepEqual(part(rows, "200", "inputData"), { done: 0, total: 1 });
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
  assert.deepEqual(part(rows, "100", "inputData"), { done: 0, total: 2 });
});

// `done` références de coffrage renseignées sur `total`.
const references = (done, total) => Array.from({ length: total }, (_, i) => (
  reference("Alpha", i < done ? { Recu: JAN_2026 } : {})
));
// Liste de plans : `done` plans datés sur `total`.
const plans = (done, total) => Array.from({ length: total }, (_, i) => (
  plan("Alpha", String(i + 1), i < done ? { Indice: "0", DateDiffusion: JAN_2026 } : {})
));
// Planning sans armature : `done` documents liés à MS Project sur `total`.
const linkedDocs = (done, total) => Array.from({ length: total }, (_, i) => (
  planningDoc("Alpha", "NDC", "Z1", "", { Ligne_planning: i < done ? "12" : "" })
));

// Prévisionnel : une personne pointe `total` mois, dont les `done` premiers étaient prévus.
const SCALE_MONTHS = Array.from({ length: 24 }, (_, i) => [2024 + Math.floor(i / 12), (i % 12) + 1]);
const forecastCase = (done, total) => ({
  timeReal: SCALE_MONTHS.slice(0, total).map(([year, month]) => (
    realTime("100", "Bob Durand", `${year}-${String(month).padStart(2, "0")}`)
  )),
  timeSegments: SCALE_MONTHS.slice(0, done).map(([year, month]) => (
    segment("100", "Bob Durand", 2, { Mois: monthStart(year, month) })
  )),
});

test("la note monte d'un point par tranche de 15 % et vaut 5/5 au-delà de 60 %", () => {
  const cases = [
    [0, 20, 0],
    [1, 20, 1],
    [3, 20, 1], // 15 % pile
    [4, 20, 2],
    [6, 20, 2], // 30 % pile
    [7, 20, 3],
    [9, 20, 3], // 45 % pile
    [10, 20, 4],
    [12, 20, 4], // 60 % pile : ce n'est pas encore « plus de 60 % »
    [13, 20, 5],
    [20, 20, 5],
  ];
  for (const [done, total, note] of cases) {
    const rows = build(forecastCase(done, total));
    assert.deepEqual(part(rows, "100", "forecast"), { done, total }, `${done}/${total}`);
    assert.equal(cell(rows, "100", "resources").note, note, `${done}/${total}`);
  }
});

test("données d'entrée : la note vaut 5/5 au-delà de 50 %, un point par tranche de 12,5 % en dessous", () => {
  const cases = [
    [0, 40, 0],
    [1, 40, 1],
    [5, 40, 1], // 12,5 % pile
    [6, 40, 2],
    [10, 40, 2], // 25 % pile
    [11, 40, 3],
    [15, 40, 3], // 37,5 % pile
    [16, 40, 4],
    [20, 40, 4], // 50 % pile : ce n'est pas encore « plus de 50 % »
    [21, 40, 5],
    [40, 40, 5],
  ];
  for (const [done, total, note] of cases) {
    const rows = build({ references: references(done, total) });
    assert.equal(cell(rows, "100", "inputData").note, note, `${done}/${total}`);
  }
});

test("le barème à 50 % ne vaut que pour les données d'entrée", () => {
  // Environ 55 % partout : 5/5 pour les données d'entrée, 4/5 pour le planning et le prévisionnel.
  const rows = build({
    references: references(11, 20),
    listePlan: plans(11, 20),
    planning: [
      planningDoc("Alpha", "COFFRAGE", "", "1"),
      ...Array.from({ length: 20 }, (_, i) => (
        planningDoc("Alpha", "ARMATURES", "", i < 11 ? "1" : "", { Ligne_planning: i < 11 ? "9" : "" })
      )),
    ],
    ...forecastCase(11, 20),
  });
  assert.equal(cell(rows, "100", "inputData").note, 5);
  assert.equal(cell(rows, "100", "resources").note, 4);
  assert.equal(cell(rows, "100", "planning").note, 4);
});

test("la couleur d'une case notée a un palier par note, de 0 à 5", () => {
  for (const note of [0, 1, 2, 3, 4, 5]) {
    const view = dashboard.describeCell(feature("inputData"), {
      status: "partial",
      note,
      parts: [{ key: "inputData", done: note, total: 5 }],
    });
    assert.equal(view.level, note, `note ${note}`);
  }
});

test("la case du budget prend le rouge, l'orange ou le vert de la même échelle", () => {
  const levelOf = (status, integrated, spread) => dashboard.describeCell(feature("budget"), {
    status,
    checks: [{ key: "integrated", done: integrated }, { key: "spread", done: spread }],
  }).level;
  assert.equal(levelOf("none", false, false), 0);
  assert.equal(levelOf("partial", true, false), 2);
  assert.equal(levelOf("complete", true, true), 5);
});

test("l'état suit la note : pas utilisée à 0/5, utilisée à 5/5, en partie entre les deux", () => {
  const statusOf = (done) => (
    cell(build({ references: references(done, 20) }), "100", "inputData").status
  );
  assert.equal(statusOf(0), "none");
  assert.equal(statusOf(1), "partial");
  assert.equal(statusOf(10), "partial");
  assert.equal(statusOf(11), "complete");
});

test("planning : la note vient de la moyenne des trois parts", () => {
  const rows = build({
    listePlan: plans(2, 2),
    planning: [
      planningDoc("Alpha", "COFFRAGE", "Z1", "1"),
      planningDoc("Alpha", "ARMATURES", "Z1", "1", { Ligne_planning: "45" }),
      planningDoc("Alpha", "ARMATURES", "Z1", ""),
    ],
  });
  // Indices 2/2, armatures liées 1/2, MS Project 1/2 : 67 % en moyenne.
  assert.deepEqual(part(rows, "100", "planIndices"), { done: 2, total: 2 });
  assert.deepEqual(part(rows, "100", "planningBuild"), { done: 1, total: 2 });
  assert.deepEqual(part(rows, "100", "msProjectLink"), { done: 1, total: 2 });
  assert.equal(cell(rows, "100", "planning").note, 5);
  assert.equal(cell(rows, "100", "planning").status, "complete");
});

test("planning : une part sans rien à compter vaut zéro dans la moyenne", () => {
  // Une liste de plans entièrement datée, mais aucun document dans le planning : un tiers.
  const rows = build({ listePlan: plans(4, 4) });
  assert.equal(cell(rows, "100", "planning").note, 3);
  assert.equal(cell(rows, "100", "planning").status, "partial");
});

test("planning : une moyenne de 60 % pile reste à 4/5", () => {
  // 100 %, 0 % et 80 % : un arrondi de calcul ne doit pas faire passer la moyenne au-dessus de 60 %.
  const rows = build({ listePlan: plans(5, 5), planning: linkedDocs(4, 5) });
  assert.equal(cell(rows, "100", "planning").note, 4);
});

test("planning : une moyenne de 15 % pile reste à 1/5", () => {
  // 45 %, 0 % et 0 %.
  const rows = build({ listePlan: plans(9, 20) });
  assert.equal(cell(rows, "100", "planning").note, 1);
});

test("une colonne projet qui contient l'identifiant de la ligne Projets2 est reconnue", () => {
  const rows = build({
    references: [reference(11, { Recu: JAN_2026 })],
    listePlan: [plan(20, "001", { Indice: "0", DateDiffusion: JAN_2026 })],
  });
  assert.deepEqual(part(rows, "100", "inputData"), { done: 1, total: 1 });
  assert.deepEqual(part(rows, "200", "planIndices"), { done: 1, total: 1 });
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
  assert.deepEqual(part(rows, "100", "planIndices"), { done: 2, total: 5 });
});

test("indices : le même numéro dans deux zones fait deux plans", () => {
  const rows = build({
    listePlan: [
      plan("Alpha", "001", { Zone: "Bâtiment A", Indice: "0", DateDiffusion: JAN_2026 }),
      plan("Alpha", "001", { Zone: "Bâtiment B" }),
    ],
  });
  assert.deepEqual(part(rows, "100", "planIndices"), { done: 1, total: 2 });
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
  assert.deepEqual(part(rows, "100", "planningBuild"), { done: 1, total: 3 });
});

test("construction : « Sans zone » et une zone vide désignent la même zone", () => {
  const rows = build({
    planning: [
      planningDoc("Alpha", "COFFRAGE", "", "2"),
      planningDoc("Alpha", "ARMATURES", "Sans zone", "2"),
    ],
  });
  assert.deepEqual(part(rows, "100", "planningBuild"), { done: 1, total: 1 });
});

test("construction : un projet sans plan d'armatures n'a rien à lier", () => {
  const rows = build({ planning: [planningDoc("Alpha", "COFFRAGE", "Z1", "1")] });
  assert.deepEqual(part(rows, "100", "planningBuild"), { done: 0, total: 0 });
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
  assert.deepEqual(part(rows, "100", "msProjectLink"), { done: 2, total: 3 });
});

test("MS Project : sans zone, le coffrage garde son propre lien même avec des armatures", () => {
  const rows = build({
    planning: [
      planningDoc("Alpha", "COFFRAGE", "", "3"),
      planningDoc("Alpha", "ARMATURES", "", "3", { Ligne_planning: "77" }),
    ],
  });
  assert.deepEqual(part(rows, "100", "msProjectLink"), { done: 1, total: 2 });
});

// Planning Projet écrit « Manuelle » dans Ligne_planning quand la date de démarrage est saisie
// à la main, sans tâche MS Project. Décision de l'utilisateur : la ligne compte comme liée.
test("MS Project : une date de démarrage saisie à la main (« Manuelle ») compte comme liée", () => {
  const rows = build({
    planning: [
      planningDoc("Alpha", "COFFRAGE", "Z1", "", { Ligne_planning: "Manuelle" }),
      planningDoc("Alpha", "ARMATURES", "Z1", "2", { Ligne_planning: "Manuelle" }),
      planningDoc("Alpha", "NDC", "Z1", ""),
    ],
  });
  assert.deepEqual(part(rows, "100", "msProjectLink"), { done: 2, total: 3 });
});

test("budget : intégré dès qu'un montant est saisi, ventilé quand il est réparti sur au moins deux chapitres", () => {
  const cases = [
    ["aucune ligne", [], { integrated: false, spread: false }, "none"],
    [
      "des chapitres sans montant",
      [budgetLine("100", 0), budgetLine("100", null)],
      { integrated: false, spread: false },
      "none",
    ],
    [
      "tout le montant sur un seul chapitre",
      [budgetLine("100", 1000), budgetLine("100", 0)],
      { integrated: true, spread: false },
      "partial",
    ],
    [
      "deux chapitres chiffrés, dont un montant saisi en texte",
      [budgetLine("100", 1000), budgetLine("100", "1 234,5"), budgetLine("100", 0)],
      { integrated: true, spread: true },
      "complete",
    ],
    [
      "deux lignes du même chapitre",
      [
        budgetLine("100", 10, { Chapter: "01-Etudes" }),
        budgetLine("100", 20, { Chapter: " 01-études " }),
      ],
      { integrated: true, spread: false },
      "partial",
    ],
  ];
  for (const [label, budget, checks, status] of cases) {
    const rows = build({ budget });
    assert.deepEqual(budgetChecks(rows, "100"), checks, label);
    assert.equal(cell(rows, "100", "budget").status, status, label);
  }
});

test("budget : seules les lignes du projet comptent", () => {
  const rows = build({
    budget: [budgetLine("100", 1000), budgetLine("200", 500), budgetLine(" 2 00 ", 250)],
  });
  assert.deepEqual(budgetChecks(rows, "100"), { integrated: true, spread: false });
  assert.deepEqual(budgetChecks(rows, "200"), { integrated: true, spread: true });
});

test("prévisionnel : des mois prévus mais pas encore pointés comptent comme couverts", () => {
  // Le cas du projet 32 IENA : deux personnes ont du prévisionnel pour les mois à venir, et une
  // troisième a pointé un mois sans rien de prévu pour elle.
  const rows = build({
    timeReal: [realTime("100", "Zakia Ould Chikh", "09/2026", 0.7)],
    timeSegments: [
      segment("100", "Maria Fernandes", "15", { Mois: monthStart(2026, 12) }),
      segment("100", "Salim EL CHAMAA", "15", { Mois: monthStart(2026, 12) }),
      segment("100", "Salim EL CHAMAA", "14", { Mois: monthStart(2026, 11) }),
      segment("100", "Salim EL CHAMAA", "17", { Mois: monthStart(2027, 1) }),
    ],
  });
  assert.deepEqual(part(rows, "100", "forecast"), { done: 4, total: 5 });
  assert.equal(cell(rows, "100", "resources").note, 5);
  assert.equal(cell(rows, "100", "resources").status, "complete");
});

test("prévisionnel : chaque mois prévu ou pointé par une personne compte, et il est couvert quand elle a de la charge prévue", () => {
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
  // Prévus : Bob janvier, Chloé janvier et mars, Dan février.
  // Pointés sans prévisionnel : Bob février, Dan janvier, Eve janvier (son effectif est vide).
  assert.deepEqual(part(rows, "100", "forecast"), { done: 4, total: 7 });
});

test("prévisionnel : un seul mois prévu sur plusieurs mois pointés laisse la case orange", () => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];
  const rows = build({
    timeReal: months.map((month) => realTime("100", "Bob Durand", month)),
    timeSegments: [segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 1) })],
  });
  assert.deepEqual(part(rows, "100", "forecast"), { done: 1, total: 6 });
  assert.equal(cell(rows, "100", "resources").note, 2);
  assert.equal(cell(rows, "100", "resources").status, "partial");
});

test("prévisionnel : la moitié des mois pointés couverts vaut 4/5", () => {
  const months = ["2026-01", "2026-02", "2026-03", "2026-04"];
  const rows = build({
    timeReal: months.map((month) => realTime("100", "Bob Durand", month)),
    timeSegments: [
      segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 1) }),
      segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 2) }),
    ],
  });
  assert.deepEqual(part(rows, "100", "forecast"), { done: 2, total: 4 });
  assert.equal(cell(rows, "100", "resources").note, 4);
});

test("prévisionnel : du pointage sans aucune charge prévue donne une case rouge", () => {
  const rows = build({
    timeReal: [realTime("100", "Bob Durand", "2026-01"), realTime("100", "Bob Durand", "2026-02")],
  });
  assert.deepEqual(part(rows, "100", "forecast"), { done: 0, total: 2 });
  assert.equal(cell(rows, "100", "resources").note, 0);
  assert.equal(cell(rows, "100", "resources").status, "none");
});

test("prévisionnel : un mois pointé sans charge prévue compte contre la note", () => {
  const planned = ["2026-01", "2026-02", "2026-03"];
  const allPlanned = {
    timeReal: planned.map((month) => realTime("100", "Bob Durand", month)),
    timeSegments: [1, 2, 3].map((month) => (
      segment("100", "Bob Durand", 2, { Mois: monthStart(2026, month) })
    )),
  };
  const before = build(allPlanned);
  assert.deepEqual(part(before, "100", "forecast"), { done: 3, total: 3 });
  assert.equal(cell(before, "100", "resources").note, 5);

  const after = build({
    ...allPlanned,
    timeReal: [
      ...allPlanned.timeReal,
      // Bob pointe en avril, mois pour lequel rien n'était prévu.
      realTime("100", "Bob Durand", "2026-04"),
      // Zoé pointe sur le projet sans avoir le moindre prévisionnel.
      realTime("100", "Zoé Martin", "2026-01"),
    ],
  });
  assert.deepEqual(part(after, "100", "forecast"), { done: 3, total: 5 });
  // 60 % pile : la note descend à 4/5.
  assert.equal(cell(after, "100", "resources").note, 4);
});

test("prévisionnel : un mois prévu avec un effectif à zéro ne couvre pas le mois pointé", () => {
  const rows = build({
    timeReal: [realTime("100", "Bob Durand", "2026-01"), realTime("100", "Bob Durand", "2026-02")],
    timeSegments: [
      segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 1) }),
      segment("100", "Bob Durand", 0, { Mois: monthStart(2026, 2) }),
    ],
  });
  assert.deepEqual(part(rows, "100", "forecast"), { done: 1, total: 2 });
});

test("prévisionnel : un segment sans mois se lit sur son ancienne date de début", () => {
  const rows = build({
    timeReal: [realTime("100", "Bob Durand", "2026-01")],
    timeSegments: [segment("100", "Bob Durand", 2, { Mois: null, Start_At: monthStart(2026, 1) })],
  });
  assert.deepEqual(part(rows, "100", "forecast"), { done: 1, total: 1 });
});

test("prévisionnel, sans aucun pointage : les mois prévus sont tous couverts", () => {
  const rows = build({
    // L'équipe du projet n'entre pas dans le compte : seuls le prévisionnel et le pointage comptent.
    projectTeam: [teamMember("100", "Chloé Petit"), teamMember("100", "Dan Roy")],
    timeSegments: [
      segment(100, "chloe  petit", "2,5"),
      segment("100", "Eve Noir", 1, { Segment_Type: "Prévisionnel" }),
      segment("100", "Eve Noir", 3, { Mois: monthStart(2026, 2) }),
      // Ne sont pas du prévisionnel de ce projet : autre projet, effectif vide, segment réel.
      segment("200", "Bob Durand", 3),
      segment("100", "Bob Durand", ""),
      segment("100", "Dan Roy", 4, { Segment_Type: "Réel" }),
    ],
  });
  assert.deepEqual(part(rows, "100", "forecast"), { done: 3, total: 3 });
  assert.equal(cell(rows, "100", "resources").note, 5);
});

test("prévisionnel : deux lignes pour la même personne et le même mois ne comptent qu'une fois", () => {
  const rows = build({
    timeReal: [
      realTime("100", "Bob Durand", "2026-01", 2),
      realTime("100", "bob  DURAND", "01/2026", 3),
    ],
    timeSegments: [
      segment("100", "Bob Durand", 2, { Mois: monthStart(2026, 1) }),
      segment("100", "Bob DURAND", 4, { Mois: "2026-01" }),
    ],
  });
  assert.deepEqual(part(rows, "100", "forecast"), { done: 1, total: 1 });
});

test("prévisionnel : sans prévisionnel ni pointage, il n'y a rien à compter", () => {
  const rows = build({ projectTeam: [teamMember("100", "Bob Durand")] });
  assert.deepEqual(part(rows, "100", "forecast"), { done: 0, total: 0 });
  assert.equal(cell(rows, "100", "resources").status, "none");
});

test("une ligne sans service appartient à Structure, une ligne d'un autre service est ignorée", () => {
  const rows = build({
    budget: [
      budgetLine("100", 10, { Service: "" }),
      budgetLine("100", 10, { Service: "Synthèse" }),
      budgetLine("100", 10, { Service: "Topographie" }),
    ],
  });
  // Avec les lignes des autres services, le budget passerait pour ventilé.
  assert.deepEqual(budgetChecks(rows, "100"), { integrated: true, spread: false });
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
  assert.deepEqual(budgetChecks(rows, "100"), { integrated: true, spread: false });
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

test("une case notée affiche sa note sur 5 et le compte qui l'explique", () => {
  const inputData = feature("inputData");
  const describe = (status, note, done, total) => dashboard.describeCell(
    inputData,
    { status, note, parts: [{ key: "inputData", done, total }] }
  );

  const partial = describe("partial", 2, 4, 20);
  assert.equal(partial.note, "2/5");
  assert.deepEqual(partial.lines, [{ label: "", value: "4 / 20 références renseignées", tone: "" }]);
  assert.equal(partial.statusLabel, "En partie");

  const empty = describe("none", 0, 0, 0);
  assert.equal(empty.note, "0/5");
  assert.deepEqual(empty.lines, [{ label: "", value: "Aucune référence", tone: "" }]);
  assert.equal(empty.statusLabel, "Pas utilisée");

  const complete = describe("complete", 5, 20, 20);
  assert.equal(complete.note, "5/5");
  assert.equal(complete.statusLabel, "Utilisée");
});

test("la case Planning détaille ses trois parts sous sa note", () => {
  const view = dashboard.describeCell(feature("planning"), {
    status: "partial",
    note: 2,
    parts: [
      { key: "planIndices", done: 4, total: 8 },
      { key: "planningBuild", done: 0, total: 0 },
      { key: "msProjectLink", done: 1, total: 9 },
    ],
  });
  assert.equal(view.note, "2/5");
  assert.deepEqual(view.lines, [
    { label: "Indices", value: "4 / 8", tone: "" },
    { label: "Armatures liées", value: "aucune armature", tone: "" },
    { label: "MS Project", value: "1 / 9", tone: "" },
  ]);
});

test("la case du budget dit « fait » ou « pas fait » pour chaque indication, sans note", () => {
  const view = dashboard.describeCell(feature("budget"), {
    status: "partial",
    checks: [{ key: "integrated", done: true }, { key: "spread", done: false }],
  });
  assert.equal(view.note, "");
  assert.deepEqual(view.lines, [
    { label: "Intégré", value: "Fait", tone: "done" },
    { label: "Ventilé", value: "Pas fait", tone: "missing" },
  ]);
  assert.equal(view.statusLabel, "En partie");
});

test("la case Prévisionnel dit combien de mois sont prévus et combien ont été pointés sans prévisionnel", () => {
  const linesOf = (count) => dashboard.describeCell(
    feature("resources"),
    { status: "partial", note: 2, parts: [{ key: "forecast", ...count }] }
  ).lines.map((line) => line.value);

  assert.deepEqual(linesOf({ done: 4, total: 16 }), [
    "4 / 16 mois prévus",
    "12 mois pointés sans prévisionnel",
  ]);
  assert.deepEqual(linesOf({ done: 4, total: 5 }), [
    "4 / 5 mois prévus",
    "1 mois pointé sans prévisionnel",
  ]);
  // Rien à signaler quand tout est prévu.
  assert.deepEqual(linesOf({ done: 3, total: 3 }), ["3 / 3 mois prévus"]);
  assert.deepEqual(linesOf({ done: 0, total: 0 }), ["Ni prévisionnel ni pointage"]);
});

test("la règle du prévisionnel dit que les mois prévus comptent et que le pointage sans prévisionnel pénalise", () => {
  const { rule } = feature("resources");
  assert.match(rule, /prévu/);
  assert.match(rule, /pointé/);
  assert.match(rule, /baisser/);
});

test("les autres cases notées ne gagnent pas de ligne", () => {
  const view = dashboard.describeCell(feature("inputData"), {
    status: "partial",
    note: 2,
    parts: [{ key: "inputData", done: 4, total: 20 }],
  });
  assert.equal(view.lines.length, 1);
});

test("l'aide d'une case rappelle son état, sa part d'utilisation et la règle de sa colonne", () => {
  const inputData = feature("inputData");
  const { hint } = dashboard.describeCell(
    inputData,
    { status: "partial", note: 2, parts: [{ key: "inputData", done: 4, total: 20 }] }
  );
  assert.match(hint, /En partie/);
  assert.match(hint, /20 %/);
  assert.ok(hint.includes(inputData.rule));
});

test("aucune aide ne dit à partir de quel pourcentage la note est maximale", () => {
  for (const key of SCORED_KEYS) {
    const column = feature(key);
    const scored = {
      status: "partial",
      note: 1,
      parts: column.parts.map((entry) => ({ key: entry.key, done: 1, total: 10 })),
    };
    const { hint } = dashboard.describeCell(column, scored);
    assert.doesNotMatch(hint, /60 %|50 %|tranche|au-delà/, key);
    assert.ok(hint.includes(column.rule), key);
    assert.doesNotMatch(column.rule, /60 %|50 %/, key);
  }
  const budget = feature("budget");
  const { hint } = dashboard.describeCell(budget, {
    status: "none",
    checks: [{ key: "integrated", done: false }, { key: "spread", done: false }],
  });
  assert.doesNotMatch(hint, /60 %|50 %/);
  assert.ok(hint.includes(budget.rule));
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
    Budget: [budgetLine("100", 1000), budgetLine("100", 500)],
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
  assert.ok(docApi.calls.includes("TimeSegment"), "le prévisionnel doit être lu");
  assert.ok(!docApi.calls.includes("ProjectTeam"), "l'équipe du projet n'entre plus dans le calcul");
  assert.deepEqual(part(rows, "100", "forecast"), { done: 1, total: 1 });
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
