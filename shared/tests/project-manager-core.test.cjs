const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../service-context-core.js");

const TEAM = [
  { id: 1, Prenom: "Alice", Nom: "Martin", PrenomNom: "Alice Martin", Email: "alice@x.com", Service: "Structure", Role: "Ingénieur", Projets_Access: "100|Alpha", Responsable: "100|Alpha\n200|Beta" },
  { id: 2, Prenom: "Alice", Nom: "Martin", PrenomNom: "Alice Martin", Email: "alice@x.fr", Service: "Structure", Role: "Ingénieur", Projets_Access: "100|Alpha", Responsable: "300|Gamma" },
  { id: 3, Prenom: "Bob", Nom: "Durand", PrenomNom: "Bob Durand", Service: "Structure", Role: "Projeteur", Projets_Access: "100|Alpha", Responsable: "100|Alpha" },
  { id: 4, Prenom: "Chloé", Nom: "Petit", PrenomNom: "Chloé Petit", Service: "Synthese", Role: "INGENIEUR synthèse", Projets_Access: "100|Alpha", Responsable: "" },
  { id: 5, Prenom: "Dan", Nom: "Roy", PrenomNom: "Dan Roy", Service: "Structure", Role: "Ingénieur", Admin: true, Projets_Access: "100|Alpha" },
  { id: 6, Prenom: "Eve", Nom: "Sans", PrenomNom: "Eve Sans", Service: "", Role: "Ingénieur", Admin: true },
];
const sorted = (set) => [...set].sort();
const assigneeOf = (name, projectNumber = "100") => core
  .getProjectAssignees(TEAM, [], projectNumber).assignees
  .find((assignee) => assignee.personName === name);

test("MANAGER_COLUMN vaut Responsable", () => {
  assert.equal(core.MANAGER_COLUMN, "Responsable");
});

test("isEngineerTeamRow ignore accents et casse", () => {
  ["Ingénieur", "INGENIEUR synthèse", "ingenieur"].forEach((Role) => {
    assert.equal(core.isEngineerTeamRow({ Role }), true, Role);
  });
  ["Projeteur", "Assistante", ""].forEach((Role) => {
    assert.equal(core.isEngineerTeamRow({ Role }), false, Role);
  });
  assert.equal(core.isEngineerTeamRow(null), false);
});

test("getManagedProjectNumbers réunit toutes les lignes e-mail de la personne", () => {
  assert.deepEqual(sorted(core.getManagedProjectNumbers(TEAM[0], { teamRows: TEAM })), ["100", "200", "300"]);
  assert.deepEqual(sorted(core.getManagedProjectNumbers(TEAM[1], { teamRows: TEAM })), ["100", "200", "300"]);
});

test("getManagedProjectNumbers est vide pour un non-ingénieur, une cellule vide ou absente", () => {
  assert.equal(core.getManagedProjectNumbers(TEAM[2], { teamRows: TEAM }).size, 0);
  assert.equal(core.getManagedProjectNumbers(TEAM[3], { teamRows: TEAM }).size, 0);
  assert.equal(core.getManagedProjectNumbers(TEAM[4], { teamRows: TEAM }).size, 0);
  assert.equal(core.getManagedProjectNumbers(null, { teamRows: TEAM }).size, 0);
  assert.equal(core.getManagedProjectNumbers(TEAM[0]).size, 2);
});

test("une cellule saisie à la main est lue sans planter", () => {
  const row = { id: 9, PrenomNom: "Zoé Test", Role: "Ingénieur", Responsable: "100|Alpha\r\n 200 | Beta \nsans separateur\n|pas de numero\n" };
  assert.deepEqual(sorted(core.getManagedProjectNumbers(row, { teamRows: [row] })), ["100", "200"]);
  assert.equal(core.getManagedProjectNumbers({ ...row, Responsable: null }, { teamRows: [] }).size, 0);
  assert.equal(core.getManagedProjectNumbers({ ...row, Responsable: 100 }, { teamRows: [] }).size, 0);
});

test("updateProjectManagerGrant ajoute une ligne par nom du projet, sans doublon", () => {
  const project = { number: "100", name: "Alpha", names: ["Alpha", "Alpha Alias"] };
  const once = core.updateProjectManagerGrant("", project, true);
  assert.equal(once, "100|Alpha\n100|Alpha Alias");
  assert.equal(core.updateProjectManagerGrant(once, project, true), once);
  assert.equal(core.updateProjectManagerGrant("200|Beta", project, true), "100|Alpha\n100|Alpha Alias\n200|Beta");
  assert.equal(core.updateProjectManagerGrant(null, { number: "7", name: "Solo" }, true), "7|Solo");
});

test("updateProjectManagerGrant retire toutes les lignes du numéro et rien d'autre", () => {
  const project = { number: "100", name: "Alpha", names: ["Alpha", "Alpha Alias"] };
  assert.equal(core.updateProjectManagerGrant("100|Alpha\n100|Alpha Alias\n200|Beta", project, false), "200|Beta");
  assert.equal(core.updateProjectManagerGrant("200|Beta", project, false), "200|Beta");
  assert.equal(
    core.updateProjectManagerGrant("2520|Court\n252035|ERA", { number: "2520", name: "Court" }, false),
    "252035|ERA"
  );
});

test("updateProjectManagerGrant ne fabrique pas de ligne sans numéro", () => {
  assert.equal(core.updateProjectManagerGrant("200|Beta", { number: "", name: "Sans numero" }, true), "200|Beta");
  assert.equal(core.updateProjectManagerGrant("200|Beta", null, true), "200|Beta");
});

test("getProjectAssignees marque admin, ingénieur et responsable", () => {
  const alice = assigneeOf("Alice Martin");
  assert.deepEqual([alice.isAdmin, alice.isEngineer, alice.isManager], [false, true, true]);
  const bob = assigneeOf("Bob Durand");
  assert.deepEqual([bob.isAdmin, bob.isEngineer, bob.isManager], [false, false, false]);
  const chloe = assigneeOf("Chloé Petit");
  assert.deepEqual([chloe.isAdmin, chloe.isEngineer, chloe.isManager], [false, true, false]);
  const dan = assigneeOf("Dan Roy");
  assert.deepEqual([dan.isAdmin, dan.isEngineer, dan.isManager], [true, true, false]);
});

test("la colonne Responsable ne donne pas accès au projet", () => {
  assert.equal(core.getProjectAssignees(TEAM, [], "300").assignees.length, 0);
});

test("canNominateProjectManager : même service, ingénieur, non admin", () => {
  const dan = TEAM[4];
  assert.equal(core.canNominateProjectManager(dan, assigneeOf("Alice Martin")), true);
  assert.equal(core.canNominateProjectManager(dan, assigneeOf("Bob Durand")), false);
  assert.equal(core.canNominateProjectManager(dan, assigneeOf("Chloé Petit")), false);
  assert.equal(core.canNominateProjectManager(dan, assigneeOf("Dan Roy")), false);
  assert.equal(core.canNominateProjectManager(TEAM[5], assigneeOf("Alice Martin")), false);
  assert.equal(core.canNominateProjectManager(TEAM[0], assigneeOf("Alice Martin")), false);
  assert.equal(core.canNominateProjectManager(dan, null), false);
  assert.equal(core.canNominateProjectManager(null, assigneeOf("Alice Martin")), false);
});

// Le runtime ne reconnaît l'admin que sur la ligne du compte connecté. Une
// personne cochée Admin sur une seule de ses lignes n'est donc admin qu'avec ce
// compte-là : la page d'affectations ne la traite en admin que si toutes ses
// lignes le sont, sinon elle reste nommable comme tout ingénieur du service.
const twoRowEngineer = (secondRowAdmin) => [
  TEAM[4],
  { id: 7, Prenom: "Gil", Nom: "Bon", PrenomNom: "Gil Bon", Email: "gil@x.com", Service: "Structure", Role: "Ingénieur", Admin: true, Projets_Access: "100|Alpha" },
  { id: 8, Prenom: "Gil", Nom: "Bon", PrenomNom: "Gil Bon", Email: "gil@x.fr", Service: "Structure", Role: "Ingénieur", Admin: secondRowAdmin, Projets_Access: "100|Alpha" },
];
const gilIn = (team) => core.getProjectAssignees(team, [], "100").assignees
  .find((assignee) => assignee.personName === "Gil Bon");

test("admin sur une seule de ses lignes : pas admin, nommable par l'admin du service", () => {
  const gil = gilIn(twoRowEngineer(false));
  assert.deepEqual(Array.from(gil.teamIds), [7, 8]);
  assert.equal(gil.isAdmin, false);
  assert.equal(gil.isEngineer, true);
  assert.equal(core.canNominateProjectManager(TEAM[4], gil), true);
});

test("admin sur toutes ses lignes : admin, pas nommable", () => {
  const gil = gilIn(twoRowEngineer(true));
  assert.deepEqual(Array.from(gil.teamIds), [7, 8]);
  assert.equal(gil.isAdmin, true);
  assert.equal(core.canNominateProjectManager(TEAM[4], gil), false);
});

test("écrire Team.Responsable est un changement d'affectation", () => {
  assert.equal(core.isAccessAssignmentMutationAction(["UpdateRecord", "Team", 1, { Responsable: "100|Alpha" }]), true);
  assert.equal(core.isAccessAssignmentMutationAction(["UpdateRecord", "Team", 1, { Projets_Access: "100|Alpha" }]), true);
  assert.equal(core.isAccessAssignmentMutationAction(["UpdateRecord", "Team", 1, { Role: "Projeteur" }]), false);
});
