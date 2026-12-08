const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createWidgetHarness } = require("./widgetHarness.cjs");

const member = (id, Prenom, Nom, Email, Service, Role, extra = {}) => ({
  id, Prenom, Nom, PrenomNom: `${Prenom} ${Nom}`, Email, Service, Role,
  Admin: false, Moi: false, Projets_Access: "100|Alpha", Responsable: "", ...extra,
});
const TEAM = [
  member(1, "Dan", "Roy", "dan@x.com", "Structure", "Ingénieur", { Admin: true, Moi: true }),
  member(2, "Alice", "Martin", "alice@x.com", "Structure", "Ingénieur"),
  member(3, "Alice", "Martin", "alice@x.fr", "Structure", "Ingénieur"),
  member(4, "Bob", "Durand", "bob@x.com", "Structure", "Projeteur"),
  member(5, "Chloé", "Petit", "chloe@x.com", "Synthese", "Ingénieur", { Responsable: "100|Alpha" }),
  member(6, "Fred", "Blanc", "fred@x.com", "Structure", "Ingénieur", { Projets_Access: "", Responsable: "100|Alpha\n200|Beta" }),
];
const PROJECTS = [
  { id: 10, Numero_de_projet: "100", Nom_de_projet: "Alpha" },
  { id: 11, Numero_de_projet: "100", Nom_de_projet: "Alpha Alias" },
  { id: 20, Numero_de_projet: "200", Nom_de_projet: "Beta" },
];
const PROJECT_TEAM = [{ id: 50, NumeroProjet: "100", Name: "Fred Blanc", Role: "Ingénieur", Service: "Structure" }];
const start = async (options = {}) => {
  const harness = createWidgetHarness({ team: TEAM, projects: PROJECTS, projectTeam: PROJECT_TEAM, ...options });
  await harness.ready;
  return harness;
};
const texts = (buttons) => buttons.map((button) => button.text);
// Sans échec simulé, le widget ne doit rien journaliser : une erreur inattendue
// laisserait sinon le test réussir sur un écran périmé.
const assertNoLoggedErrors = (harness) => assert.deepEqual(harness.consoleErrors(), []);

test("la cellule Responsable suit le service et le rôle", async () => {
  const harness = await start();
  assert.deepEqual(texts(harness.row("Alice Martin").managerButtons), ["Nommer responsable"]);
  assert.doesNotMatch(harness.row("Alice Martin").managerText, /★ Responsable/);
  assert.equal(harness.row("Bob Durand").managerText, "—");
  assert.deepEqual(harness.row("Bob Durand").managerButtons, []);
  assert.match(harness.row("Chloé Petit").managerText, /★ Responsable/);
  assert.match(harness.row("Chloé Petit").managerText, /Géré par son service/);
  assert.deepEqual(harness.row("Chloé Petit").managerButtons, []);
  assert.match(harness.row("Fred Blanc").managerText, /★ Responsable/);
  assert.deepEqual(texts(harness.row("Fred Blanc").managerButtons), ["Retirer comme responsable"]);
  assert.equal(harness.row("Dan Roy").managerText, "Admin");
  assert.deepEqual(harness.row("Dan Roy").managerButtons, []);
  assert.equal(harness.notice().hidden, true);
  assertNoLoggedErrors(harness);
});

test("nommer écrit Responsable sur toutes les lignes e-mail de la personne", async () => {
  const harness = await start();
  await harness.row("Alice Martin").managerButtons[0].click();
  assert.deepEqual(harness.writes, [[
    ["UpdateRecord", "Team", 2, { Responsable: "100|Alpha\n100|Alpha Alias" }],
    ["UpdateRecord", "Team", 3, { Responsable: "100|Alpha\n100|Alpha Alias" }],
  ]]);
  assert.equal(harness.message(), "Alice Martin est responsable du projet 100.");
  assert.match(harness.row("Alice Martin").managerText, /★ Responsable/);
  assert.deepEqual(texts(harness.row("Alice Martin").managerButtons), ["Retirer comme responsable"]);
  const signal = JSON.parse(harness.storageItem("grist.project-access-changed"));
  assert.equal(signal.operation, "manager-add");
  assert.deepEqual(signal.teamIds, [2, 3]);
  assertNoLoggedErrors(harness);
});

test("retirer enlève le projet sans toucher aux autres", async () => {
  const harness = await start();
  await harness.row("Fred Blanc").managerButtons[0].click();
  assert.deepEqual(harness.writes, [[["UpdateRecord", "Team", 6, { Responsable: "200|Beta" }]]]);
  assert.equal(harness.message(), "Fred Blanc n’est plus responsable du projet 100.");
  assert.deepEqual(texts(harness.row("Fred Blanc").managerButtons), ["Nommer responsable"]);
  assert.equal(JSON.parse(harness.storageItem("grist.project-access-changed")).operation, "manager-remove");
  assertNoLoggedErrors(harness);
});

test("un double clic ne produit qu'une écriture", async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const calls = [];
  const harness = await start({ applyUserActions: async (actions) => { calls.push(actions); await pending; } });
  const button = harness.row("Alice Martin").managerButtons[0];
  const first = button.click();
  const second = button.click();
  release();
  await Promise.all([first, second]);
  assert.equal(calls.length, 1);
  assertNoLoggedErrors(harness);
});

test("un échec d'écriture laisse l'affichage tel quel et l'explique", async () => {
  const harness = await start({ applyUserActions: async () => { throw new Error("refus"); } });
  await harness.row("Alice Martin").managerButtons[0].click();
  assert.equal(harness.message(), "La mise à jour a échoué. Réessaie ou contacte un administrateur.");
  assert.deepEqual(texts(harness.row("Alice Martin").managerButtons), ["Nommer responsable"]);
  assert.equal(harness.storageItem("grist.project-access-changed"), null);
  assert.deepEqual(harness.consoleErrors(), ["Mise à jour du responsable impossible : refus"]);
});

test("sans colonne Responsable, un bandeau remplace pastilles et boutons", async () => {
  const harness = await start({ managerColumn: false });
  assert.equal(harness.fatal().hidden, true);
  assert.deepEqual(harness.notice(), {
    hidden: false,
    text: "Crée la colonne Texte « Responsable » dans Team pour nommer des responsables.",
  });
  ["Alice Martin", "Bob Durand", "Chloé Petit", "Fred Blanc"].forEach((name) => {
    assert.deepEqual(harness.row(name).managerButtons, [], name);
    assert.doesNotMatch(harness.row(name).managerText, /Responsable/, name);
  });
  assert.equal(harness.row("Dan Roy").managerText, "Admin");
  assertNoLoggedErrors(harness);
});

test("un admin sans service ne peut nommer personne", async () => {
  const team = TEAM.map((row) => (row.id === 1 ? { ...row, Service: "" } : row));
  const harness = await start({ team });
  ["Alice Martin", "Fred Blanc", "Chloé Petit"].forEach((name) => {
    assert.deepEqual(harness.row(name).managerButtons, [], name);
  });
  assert.match(harness.row("Fred Blanc").managerText, /Géré par son service/);
  assertNoLoggedErrors(harness);
});

test("retirer un ajout manuel retire aussi le statut de responsable", async () => {
  const harness = await start();
  await harness.row("Chloé Petit").actionButtons[0].click();
  assert.match(harness.confirmMessages[0], /Il ou elle ne sera plus responsable de ce projet\./);
  assert.deepEqual(harness.writes, [[["UpdateRecord", "Team", 5, { Projets_Access: "", Responsable: "" }]]]);
  assert.equal(harness.row("Chloé Petit"), null);
  assertNoLoggedErrors(harness);
});

// Une entrée Responsable dormante (personne non ingénieure, ou admin) ne fait de
// personne un responsable : la confirmation n'en parle pas, l'entrée est vidée quand même.
test("retirer un ajout manuel d'un non-ingénieur à l'entrée dormante : rien n'est annoncé, l'entrée est vidée", async () => {
  const team = TEAM.map((row) => (row.id === 4 ? { ...row, Responsable: "100|Alpha\n200|Beta" } : row));
  const harness = await start({ team });
  assert.equal(harness.row("Bob Durand").managerText, "—");
  await harness.row("Bob Durand").actionButtons[0].click();
  assert.doesNotMatch(harness.confirmMessages[0], /responsable/);
  assert.deepEqual(harness.writes, [[["UpdateRecord", "Team", 4, { Projets_Access: "", Responsable: "200|Beta" }]]]);
  assert.equal(harness.row("Bob Durand"), null);
  assertNoLoggedErrors(harness);
});

test("retirer un ajout manuel d'un admin à l'entrée dormante : rien n'est annoncé, l'entrée est vidée", async () => {
  const team = TEAM.map((row) => (row.id === 1 ? { ...row, Responsable: "100|Alpha" } : row));
  const harness = await start({ team });
  assert.equal(harness.row("Dan Roy").managerText, "Admin");
  await harness.row("Dan Roy").actionButtons[0].click();
  assert.doesNotMatch(harness.confirmMessages[0], /responsable/);
  assert.deepEqual(harness.writes, [[["UpdateRecord", "Team", 1, { Projets_Access: "", Responsable: "" }]]]);
  assertNoLoggedErrors(harness);
});

test("retirer un ajout manuel garde le responsable qui reste dans l'équipe du projet", async () => {
  const team = TEAM.map((row) => (row.id === 6 ? { ...row, Projets_Access: "100|Alpha" } : row));
  const harness = await start({ team });
  await harness.row("Fred Blanc").actionButtons[0].click();
  assert.doesNotMatch(harness.confirmMessages[0], /responsable/);
  assert.deepEqual(harness.writes, [[["UpdateRecord", "Team", 6, { Projets_Access: "" }]]]);
  assert.match(harness.row("Fred Blanc").managerText, /★ Responsable/);
  assertNoLoggedErrors(harness);
});

test("refuser la confirmation n'écrit rien", async () => {
  const harness = await start({ confirm: () => false });
  await harness.row("Chloé Petit").actionButtons[0].click();
  assert.deepEqual(harness.writes, []);
  assertNoLoggedErrors(harness);
});

// Page périmée : le bouton a été dessiné quand la règle était vraie, le clic
// arrive après une relecture qui la rend fausse. Seule la revérification dans
// l'action peut alors empêcher l'écriture.
const REFUSAL = "Tu ne peux nommer que les ingénieurs de ton service.";

test("un bouton périmé ne nomme pas quand l'admin a changé de service", async () => {
  const harness = await start();
  const stale = harness.row("Alice Martin").managerButtons[0];
  assert.equal(stale.text, "Nommer responsable");
  harness.updateRow("Team", 1, { Service: "Synthese" });
  await harness.focus();
  assert.deepEqual(harness.row("Alice Martin").managerButtons, []);
  await stale.click();
  assert.deepEqual(harness.writes, []);
  assert.equal(harness.message(), REFUSAL);
  assert.equal(harness.storageItem("grist.project-access-changed"), null);
  assertNoLoggedErrors(harness);
});

test("un bouton périmé ne nomme pas quand la colonne Responsable a disparu", async () => {
  const harness = await start();
  const stale = harness.row("Alice Martin").managerButtons[0];
  assert.equal(stale.text, "Nommer responsable");
  harness.dropColumn("Team", "Responsable");
  await harness.focus();
  assert.equal(harness.notice().hidden, false);
  await stale.click();
  assert.deepEqual(harness.writes, []);
  assert.equal(harness.message(), REFUSAL);
  assert.equal(harness.storageItem("grist.project-access-changed"), null);
  assertNoLoggedErrors(harness);
});

test("un bouton périmé ne retire pas un responsable d'un autre service", async () => {
  const harness = await start();
  const stale = harness.row("Fred Blanc").managerButtons[0];
  assert.equal(stale.text, "Retirer comme responsable");
  harness.updateRow("Team", 1, { Service: "Synthese" });
  await harness.focus();
  await stale.click();
  assert.deepEqual(harness.writes, []);
  assert.equal(harness.message(), REFUSAL);
  assert.equal(harness.storageItem("grist.project-access-changed"), null);
  assertNoLoggedErrors(harness);
});

// Une relecture sans changement visible remplace les lignes en mémoire sans
// redessiner la liste : l'action doit partir des lignes actuelles.
test("une nomination faite après un rafraîchissement s'affiche", async () => {
  const harness = await start();
  await harness.focus();
  await harness.row("Alice Martin").managerButtons[0].click();
  assert.deepEqual(harness.writes, [[
    ["UpdateRecord", "Team", 2, { Responsable: "100|Alpha\n100|Alpha Alias" }],
    ["UpdateRecord", "Team", 3, { Responsable: "100|Alpha\n100|Alpha Alias" }],
  ]]);
  assert.match(harness.row("Alice Martin").managerText, /★ Responsable/);
  assert.deepEqual(texts(harness.row("Alice Martin").managerButtons), ["Retirer comme responsable"]);
  assertNoLoggedErrors(harness);
});

test("un rafraîchissement lancé juste avant le clic n'efface pas la nomination", async () => {
  let answerWrite;
  const writeAnswered = new Promise((resolve) => { answerWrite = resolve; });
  const harness = await start({
    // L'écriture atteint le document tout de suite ; sa réponse arrive quand le test le décide.
    applyUserActions: async (actions, applyToDocument) => { applyToDocument(actions); await writeAnswered; },
  });
  const button = harness.row("Alice Martin").managerButtons[0];
  const releaseReads = harness.holdReads();
  const refreshing = harness.focus();
  const clicking = button.click();
  // La relecture, demandée avant l'écriture, répond après elle avec les lignes d'avant.
  await releaseReads();
  answerWrite();
  await Promise.all([refreshing, clicking]);
  assert.match(harness.row("Alice Martin").managerText, /★ Responsable/);
  assert.deepEqual(texts(harness.row("Alice Martin").managerButtons), ["Retirer comme responsable"]);
  const kept = harness.row("Alice Martin").managerButtons[0];
  await harness.focus();
  assert.match(harness.row("Alice Martin").managerText, /★ Responsable/);
  assert.deepEqual(texts(harness.row("Alice Martin").managerButtons), ["Retirer comme responsable"]);
  assert.equal(kept.isConnected, true, "relire les mêmes données ne redessine pas la liste");
  assertNoLoggedErrors(harness);
});

test("retirer un ajout manuel après un rafraîchissement retire la personne de la liste", async () => {
  const harness = await start();
  await harness.focus();
  await harness.row("Chloé Petit").actionButtons[0].click();
  assert.deepEqual(harness.writes, [[["UpdateRecord", "Team", 5, { Projets_Access: "", Responsable: "" }]]]);
  assert.equal(harness.row("Chloé Petit"), null);
  assertNoLoggedErrors(harness);
});

test("la valeur écrite part des lignes à jour", async () => {
  const harness = await start();
  // Gardé d'avant la relecture : celle-ci redessine la liste (l'empreinte couvre
  // toutes les lignes Team), seul ce bouton porte encore les lignes de son rendu.
  const button = harness.row("Alice Martin").managerButtons[0];
  assert.equal(button.text, "Nommer responsable");
  harness.updateRow("Team", 2, { Responsable: "200|Beta" });
  harness.updateRow("Team", 3, { Responsable: "200|Beta" });
  await harness.focus();
  await button.click();
  assert.deepEqual(harness.writes, [[
    ["UpdateRecord", "Team", 2, { Responsable: "100|Alpha\n100|Alpha Alias\n200|Beta" }],
    ["UpdateRecord", "Team", 3, { Responsable: "100|Alpha\n100|Alpha Alias\n200|Beta" }],
  ]]);
  assertNoLoggedErrors(harness);
});

// Une relecture écartée par une écriture, ou demandée pendant celle-ci, apportait
// peut-être des changements faits ailleurs : elle est refaite après l'écriture.
// Écriture qui atteint le document (sauf échec) et ne répond qu'à answer().
const heldWrite = ({ fails = false } = {}) => {
  let answer;
  const answered = new Promise((resolve) => { answer = resolve; });
  return {
    answer: () => answer(),
    applyUserActions: async (actions, applyToDocument) => {
      if (!fails) applyToDocument(actions);
      await answered;
      if (fails) throw new Error("refus");
    },
  };
};

test("un changement fait ailleurs n'est pas perdu quand une écriture écarte la relecture", async () => {
  const write = heldWrite();
  const harness = await start({ applyUserActions: write.applyUserActions });
  harness.updateRow("Team", 4, { Projets_Access: "100|Alpha\n300|Gamma" });
  const releaseReads = harness.holdReads();
  const refreshing = harness.focus();
  const clicking = harness.row("Alice Martin").managerButtons[0].click();
  // La relecture répond pendant l'écriture : elle est écartée.
  await releaseReads();
  write.answer();
  await Promise.all([refreshing, clicking]);
  await harness.row("Bob Durand").actionButtons[0].click();
  assert.deepEqual(harness.writes[1], [["UpdateRecord", "Team", 4, { Projets_Access: "300|Gamma" }]]);
  assertNoLoggedErrors(harness);
});

test("un changement fait ailleurs s'affiche après une écriture qui a écarté la relecture", async () => {
  const harness = await start();
  harness.updateRow("Team", 4, { Role: "Ingénieur" });
  const releaseReads = harness.holdReads();
  const refreshing = harness.focus();
  await harness.row("Alice Martin").managerButtons[0].click();
  // La relecture ne répond qu'une fois l'écriture finie : elle est écartée.
  await releaseReads();
  await Promise.all([refreshing, harness.flush()]);
  assert.deepEqual(texts(harness.row("Bob Durand").managerButtons), ["Nommer responsable"]);
  assertNoLoggedErrors(harness);
});

test("même rattrapage quand l'écriture échoue", async () => {
  const write = heldWrite({ fails: true });
  const harness = await start({ applyUserActions: write.applyUserActions });
  harness.updateRow("Team", 4, { Role: "Ingénieur" });
  const releaseReads = harness.holdReads();
  const refreshing = harness.focus();
  const clicking = harness.row("Alice Martin").managerButtons[0].click();
  await releaseReads();
  write.answer();
  await Promise.all([refreshing, clicking]);
  assert.equal(harness.message(), "La mise à jour a échoué. Réessaie ou contacte un administrateur.");
  assert.deepEqual(texts(harness.row("Alice Martin").managerButtons), ["Nommer responsable"]);
  assert.deepEqual(texts(harness.row("Bob Durand").managerButtons), ["Nommer responsable"]);
  assert.deepEqual(harness.consoleErrors(), ["Mise à jour du responsable impossible : refus"]);
});

test("un signal reçu pendant une écriture est rejoué après", async () => {
  const write = heldWrite();
  const harness = await start({ applyUserActions: write.applyUserActions });
  const clicking = harness.row("Alice Martin").managerButtons[0].click();
  harness.updateRow("Team", 4, { Role: "Ingénieur" });
  const refreshing = harness.focus();
  write.answer();
  await Promise.all([clicking, refreshing]);
  assert.match(harness.row("Alice Martin").managerText, /★ Responsable/);
  assert.deepEqual(texts(harness.row("Bob Durand").managerButtons), ["Nommer responsable"]);
  assertNoLoggedErrors(harness);
});

test("une écriture ordinaire ne déclenche aucune lecture de plus", async () => {
  const harness = await start();
  const readsBefore = harness.readCount();
  await harness.row("Alice Martin").managerButtons[0].click();
  assert.match(harness.row("Alice Martin").managerText, /★ Responsable/);
  assert.equal(harness.readCount(), readsBefore);
  assertNoLoggedErrors(harness);
});

// Le nouvel app.js ne doit pas pouvoir tourner avec un ancien noyau ou une
// ancienne feuille restés en cache : les trois références portent la même version.
test("index.html sert le noyau, la feuille et le script avec une même version", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const versions = ["../shared/service-context-core.js", "./style.css", "./app.js"].map((reference) => {
    const found = html.match(new RegExp(`(?:src|href)="${escapeRegExp(reference)}\\?v=([^"]+)"`));
    assert.ok(found, `${reference} sans ?v=`);
    return found[1];
  });
  assert.equal(new Set(versions).size, 1, `versions différentes : ${versions.join(", ")}`);
});
