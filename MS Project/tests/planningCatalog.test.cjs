// Catalogue des plannings MS Project (table MsProjectNom) : à quel projet chacun appartient,
// lesquels un utilisateur voit, et lequel un import remplace.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "assets", "js", "services", "planningCatalog.js")
).href;

const load = () => import(moduleUrl);

// Projets tels que le module commun des droits les rend.
const ERA = { id: 3, ids: [3], number: "252035", name: "ERA QUAI D'ORSAY", names: ["ERA QUAI D'ORSAY"] };
const VENTADOUR = { id: 4, ids: [4], number: "262021", name: "VENTADOUR", names: ["VENTADOUR"] };
const HOTEL = { id: 5, ids: [5, 12], number: "252038", name: "HOTEL DIEU", names: ["HOTEL DIEU", "Hôtel-Dieu"] };
const ALL = [ERA, VENTADOUR, HOTEL];

const ERA_PLANNING = "252035-DMZ-ERA ORSAY-EXE-MTH-PLG-330";
const VENTADOUR_PLANNING = "262021-DMZ-VENTADOUR-EXE-MTH-PLG-331-C";
const OLD_PLANNING = "Ancien planning";

// Lignes de MsProjectNom, telles que le service les rend.
const ROWS = [
  { rowId: 1, name: ERA_PLANNING, projectRef: 3 },
  { rowId: 2, name: VENTADOUR_PLANNING, projectRef: 4 },
  { rowId: 3, name: OLD_PLANNING, projectRef: 0 },
];

test("la cellule Projet désigne un projet par sa référence, doublon du même numéro compris", async () => {
  const { findProjectByReference } = await load();

  assert.equal(findProjectByReference(3, ALL), ERA);
  assert.equal(findProjectByReference(12, ALL), HOTEL);
});

test("une colonne Projet en texte est lue par numéro ou par nom de projet", async () => {
  const { findProjectByReference } = await load();

  assert.equal(findProjectByReference("252035", ALL), ERA);
  assert.equal(findProjectByReference(" era quai d'orsay ", ALL), ERA);
  assert.equal(findProjectByReference("Hôtel-Dieu", ALL), HOTEL);
});

test("une cellule vide ou une référence inconnue ne désigne aucun projet", async () => {
  const { findProjectByReference } = await load();

  for (const reference of [0, "", null, undefined, 99, "Projet inconnu"]) {
    assert.equal(findProjectByReference(reference, ALL), null);
  }
});

test("chaque planning du catalogue connaît son projet", async () => {
  const { buildCatalog } = await load();

  const entries = buildCatalog(ROWS, ALL);

  assert.deepEqual(entries.map((entry) => [entry.name, entry.assigned, entry.project?.name ?? null]), [
    [ERA_PLANNING, true, "ERA QUAI D'ORSAY"],
    [VENTADOUR_PLANNING, true, "VENTADOUR"],
    [OLD_PLANNING, false, null],
  ]);
});

test("un utilisateur ne se voit proposer que les plannings de ses projets, sous le nom du projet", async () => {
  const { buildCatalog, buildPlanningOptions } = await load();

  const options = buildPlanningOptions(buildCatalog(ROWS, [ERA]));

  assert.deepEqual(options, [{ value: ERA_PLANNING, label: "ERA QUAI D'ORSAY" }]);
});

test("un planning sans projet n'est proposé qu'aux administrateurs", async () => {
  const { buildCatalog, buildPlanningOptions } = await load();
  const entries = buildCatalog(ROWS, ALL);

  const userOptions = buildPlanningOptions(entries);
  const adminOptions = buildPlanningOptions(entries, { isAdmin: true });

  assert.equal(userOptions.some((option) => option.value === OLD_PLANNING), false);
  assert.deepEqual(adminOptions.at(-1), { value: OLD_PLANNING, label: "Ancien planning (sans projet)" });
});

test("les plannings sont rangés par nom de projet, ceux sans projet à la fin", async () => {
  const { buildCatalog, buildPlanningOptions } = await load();

  const options = buildPlanningOptions(buildCatalog([...ROWS].reverse(), ALL), { isAdmin: true });

  assert.deepEqual(options.map((option) => option.label), [
    "ERA QUAI D'ORSAY",
    "VENTADOUR",
    "Ancien planning (sans projet)",
  ]);
});

test("deux plannings d'un même projet sont distingués par leur nom de fichier", async () => {
  const { buildCatalog, buildPlanningOptions } = await load();
  const rows = [...ROWS, { rowId: 4, name: "252035-PLG-329", projectRef: 3 }];

  const labels = buildPlanningOptions(buildCatalog(rows, [ERA])).map((option) => option.label);

  assert.deepEqual(labels, [
    "ERA QUAI D'ORSAY — 252035-DMZ-ERA ORSAY-EXE-MTH-PLG-330",
    "ERA QUAI D'ORSAY — 252035-PLG-329",
  ]);
});

test("le projet est proposé d'office quand le nom du fichier commence par son numéro", async () => {
  const { guessProjectFromFileName } = await load();

  assert.equal(guessProjectFromFileName("252035-DMZ-ERA ORSAY-EXE-MTH-PLG-331", ALL), ERA);
  assert.equal(guessProjectFromFileName("262021 planning client", ALL), VENTADOUR);
});

test("un nom de fichier qui ne commence par aucun numéro de projet ne propose rien", async () => {
  const { guessProjectFromFileName } = await load();

  assert.equal(guessProjectFromFileName("Planning objectif", ALL), null);
  // 2520351 est un autre numéro que 252035.
  assert.equal(guessProjectFromFileName("2520351-PLG", ALL), null);
  assert.equal(guessProjectFromFileName("", ALL), null);
});

test("entre deux numéros qui commencent pareil, le plus long l'emporte", async () => {
  const { guessProjectFromFileName } = await load();
  const short = { id: 8, ids: [8], number: "2520", name: "COURT", names: ["COURT"] };

  assert.equal(guessProjectFromFileName("252035-PLG", [short, ERA]), ERA);
});

test("un import remplace le planning que le projet avait déjà", async () => {
  const { buildCatalog, planReplacement } = await load();

  const plan = planReplacement(buildCatalog(ROWS, ALL), {
    project: ERA,
    fileName: "252035-DMZ-ERA ORSAY-EXE-MTH-PLG-331",
  });

  assert.deepEqual(plan.replaced.map((entry) => entry.rowId), [1]);
  assert.equal(plan.conflict, null);
});

test("un projet sans planning ne remplace rien", async () => {
  const { buildCatalog, planReplacement } = await load();

  const plan = planReplacement(buildCatalog(ROWS, ALL), { project: HOTEL, fileName: "252038-PLG" });

  assert.deepEqual(plan.replaced, []);
  assert.equal(plan.conflict, null);
});

test("réimporter le même fichier pour le même projet remplace son planning, sans conflit", async () => {
  const { buildCatalog, planReplacement } = await load();

  const plan = planReplacement(buildCatalog(ROWS, ALL), { project: ERA, fileName: ERA_PLANNING });

  assert.deepEqual(plan.replaced.map((entry) => entry.rowId), [1]);
  assert.equal(plan.conflict, null);
});

test("un ancien planning sans projet, du même nom que le fichier, est rattaché au projet", async () => {
  const { buildCatalog, planReplacement } = await load();

  const plan = planReplacement(buildCatalog(ROWS, ALL), { project: HOTEL, fileName: OLD_PLANNING });

  assert.deepEqual(plan.replaced.map((entry) => entry.rowId), [3]);
  assert.equal(plan.conflict, null);
});

test("un fichier du nom du planning d'un autre projet est refusé", async () => {
  const { buildCatalog, planReplacement } = await load();

  const plan = planReplacement(buildCatalog(ROWS, ALL), { project: HOTEL, fileName: ERA_PLANNING });

  assert.equal(plan.conflict.rowId, 1);
  assert.equal(plan.conflict.project, ERA);
  assert.deepEqual(plan.replaced, []);
});

test("le conflit vaut aussi pour le planning d'un projet hors de mes droits", async () => {
  const { buildCatalog, planReplacement } = await load();

  // L'utilisateur n'a que HOTEL DIEU : le planning d'ERA existe, sans projet lisible pour lui.
  const plan = planReplacement(buildCatalog(ROWS, [HOTEL]), { project: HOTEL, fileName: ERA_PLANNING });

  assert.equal(plan.conflict.rowId, 1);
  assert.equal(plan.conflict.project, null);
});

test("sans planning choisi, le widget invite à choisir un projet", async () => {
  const { describeNoPlanningSelected } = await load();

  assert.equal(
    describeNoPlanningSelected({ optionCount: 2 }),
    "Sélectionne un projet pour charger son planning."
  );
});

test("aucun planning visible : le widget dit pourquoi", async () => {
  const { describeNoPlanningSelected } = await load();

  assert.equal(
    describeNoPlanningSelected({ optionCount: 0 }),
    "Aucun planning MS Project n'est rattaché à tes projets."
  );
  assert.equal(
    describeNoPlanningSelected({ optionCount: 0, accessError: "Utilisateur courant introuvable dans Team." }),
    "Utilisateur courant introuvable dans Team."
  );
});

test("la colonne Projet manquante est signalée avant tout le reste", async () => {
  const { describeNoPlanningSelected } = await load();

  const message = describeNoPlanningSelected({
    optionCount: 3,
    accessError: "autre souci",
    projectColumnMissing: true,
  });

  assert.match(message, /colonne « Projet »/);
  assert.match(message, /MsProjectNom/);
});

// La liste montre des projets : quand le catalogue change sous les yeux de l'utilisateur
// (un collègue importe un nouvel indice), l'écran suit le projet, pas le nom du fichier.
const NEW_ERA_PLANNING = "252035-DMZ-ERA ORSAY-EXE-MTH-PLG-331";

test("le planning affiché reste choisi tant qu'il figure au catalogue", async () => {
  const { buildCatalog, followPlanning } = await load();
  const entries = buildCatalog(ROWS, ALL);

  assert.equal(followPlanning(ERA_PLANNING, entries, entries), ERA_PLANNING);
});

test("un planning remplacé par un collègue : l'écran passe au nouveau planning du projet", async () => {
  const { buildCatalog, followPlanning } = await load();
  const before = buildCatalog(ROWS, ALL);
  const after = buildCatalog(
    [{ rowId: 1, name: NEW_ERA_PLANNING, projectRef: 3 }, ROWS[1], ROWS[2]],
    ALL
  );

  assert.equal(followPlanning(ERA_PLANNING, before, after), NEW_ERA_PLANNING);
});

test("un projet qui n'a plus de planning : plus rien n'est choisi", async () => {
  const { buildCatalog, followPlanning } = await load();
  const before = buildCatalog(ROWS, ALL);
  const after = buildCatalog([ROWS[1], ROWS[2]], ALL);

  assert.equal(followPlanning(ERA_PLANNING, before, after), "");
});

test("un planning sans projet qui disparaît n'est remplacé par aucun autre", async () => {
  const { buildCatalog, followPlanning } = await load();
  const before = buildCatalog(ROWS, ALL);
  const after = buildCatalog([ROWS[0], ROWS[1], { rowId: 9, name: "Autre ancien", projectRef: 0 }], ALL);

  assert.equal(followPlanning(OLD_PLANNING, before, after), "");
});

test("deux plannings pour le projet : on ne devine pas lequel suivre", async () => {
  const { buildCatalog, followPlanning } = await load();
  const before = buildCatalog(ROWS, ALL);
  const after = buildCatalog(
    [
      { rowId: 1, name: NEW_ERA_PLANNING, projectRef: 3 },
      { rowId: 7, name: "252035-variante", projectRef: 3 },
    ],
    ALL
  );

  assert.equal(followPlanning(ERA_PLANNING, before, after), "");
});

test("sans planning affiché, il n'y a rien à suivre", async () => {
  const { buildCatalog, followPlanning } = await load();
  const entries = buildCatalog(ROWS, ALL);

  assert.equal(followPlanning("", entries, entries), "");
  assert.equal(followPlanning("Inconnu", entries, entries), "");
});
