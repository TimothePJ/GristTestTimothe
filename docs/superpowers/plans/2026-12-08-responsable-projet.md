# Responsable de projet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** réserver `gestion-depenses2` aux admins et aux responsables de projet, nommés par les admins dans `gestion-acces-interservices` et stockés dans la nouvelle colonne `Team.Responsable`.

**Architecture :** la règle « qui est responsable de quoi » vit dans le noyau pur `shared/service-context-core.js`. Le runtime `shared/grist-service-context.js` l'expose pour l'utilisateur connecté (`managedProjects`). `gestion-depenses2` décide de s'ouvrir dans un module pur (`managerAccess.js`) que `main.js` consulte avant toute lecture de données. `gestion-acces-interservices` écrit la colonne.

**Tech Stack :** JavaScript natif sans bundler. Scripts classiques (UMD / IIFE) pour `shared/` et `gestion-acces-interservices/`, modules ES pour `gestion-depenses2/`. Tests `node:test` + `node:assert/strict` (Node 25).

**Spec :** `docs/superpowers/specs/2026-12-08-responsable-projet-design.md`. Lire la spec avant chaque tâche : le plan argumente à partir d'elle.

## Global Constraints

- Les chemins sont relatifs à la racine du dépôt.
- **Aucun commit.** Interdits : `git add`, `git commit`, `git stash`, `git checkout`, `git restore`, `git reset`. L'utilisateur commite lui-même. Les étapes « Commit » sont remplacées par « Vérifier `git status --short` » : seuls les fichiers de la tâche doivent y figurer.
- **Fins de ligne : garder celles de chaque fichier.** Fichiers CRLF (`gestion-depenses2/assets/js/main.js`, `gestion-depenses2/assets/js/ui/dom.js`, `gestion-depenses2/index.html`, `gestion-depenses2/assets/css/styles.css`, `gestion-acces-interservices/app.js`, `index.html`, `style.css`, `shared/tests/service-context-runtime.test.cjs`, `docs/service-access/README.md`, `MIGRATION.md`) : après modification, `tr -cd '\r' < fichier | wc -c` doit égaler `wc -l < fichier`. Fichiers LF (`shared/service-context-core.js`, `shared/grist-service-context.js`, tous les fichiers créés) : le premier nombre doit valoir 0. Ne jamais utiliser `sed -i`.
- **Ne pas modifier `shared/tests/service-context-core.test.cjs`** (fins de ligne mélangées).
- **Ne pas écrire d'échappement `\uXXXX`** dans le code : l'outil d'écriture le décode. Pour ignorer accents et casse, réutiliser `normalizePersonName` du noyau.
- Colonne : `Team.Responsable`, Texte, une ligne `NumeroProjet|NomProjet` par projet (format de `Projets_Access`). Constante : `MANAGER_COLUMN = "Responsable"`.
- Ingénieur : `normalizePersonName(Role)` contient `ingenieur`.
- Fermer en cas de doute : runtime absent, pas prêt, en erreur, utilisateur introuvable ⇒ porte fermée.
- Ne toucher ni à `Gestion-globale`, ni à `planning-synchro`, ni aux autres widgets.
- Paramètre de version de `gestion-depenses2/index.html` : `?v=20261208-resp1`.
- Textes de l'interface, exactement :
  - `gestion-depenses2` : titre « Accès réservé » ; « Votre profil utilisateur n'a pas pu être identifié. » ; « Le suivi des dépenses est réservé aux responsables de projet et aux administrateurs. » ; « Vous n'êtes pas responsable du projet {numéro} — {nom}. Choisissez l'un de vos projets dans la liste. » (apostrophes droites `'`).
  - `gestion-acces-interservices` (apostrophe typographique `’`, comme le reste de ce widget) : « ★ Responsable » ; « Admin » ; « Nommer responsable » ; « Retirer comme responsable » ; « Géré par son service » ; « — » ; « Seuls les ingénieurs peuvent être responsables. » ; « {Nom} est responsable du projet {numéro}. » ; « {Nom} n’est plus responsable du projet {numéro}. » ; « La mise à jour a échoué. Réessaie ou contacte un administrateur. » ; « Tu ne peux nommer que les ingénieurs de ton service. » ; « Crée la colonne Texte « Responsable » dans Team pour nommer des responsables. » ; « Le suivi des dépenses est réservé aux administrateurs et aux responsables nommés ici. » ; ajout à la confirmation : « Il ou elle ne sera plus responsable de ce projet. »
- Commandes de test (depuis la racine) :
  - `node --test shared/tests/*.test.cjs` — 175 tests avant ce plan ;
  - `cd gestion-depenses2 && node --test tests/*.test.mjs` — 252 tests avant ce plan ;
  - `node --test gestion-acces-interservices/tests/*.test.cjs` — nouveau.

## Review Focus

1. **Cellule `Responsable` saisie à la main dans Grist** (fins de ligne Windows, espaces, ligne sans `|`, cellule vide ou `null`) : les lignes illisibles sont ignorées, rien ne plante, les autres projets restent. Test dans la Tâche 1.
2. **Projet à plusieurs noms** : nommer écrit une ligne par nom, retirer les enlève toutes, sans toucher un numéro qui commence pareil (`2520` contre `252035`). Test dans la Tâche 1.
3. **Nomination faite par un admin pendant que `gestion-depenses2` est ouvert ailleurs** : le widget s'ouvre ou se ferme au signal, sans rechargement. Tests dans les Tâches 2 et 4.
4. **Changement de projet vers un projet non géré pendant qu'un chargement est en cours** : la réponse tardive ne doit rien afficher. Test exécuté dans la Tâche 4 (`managerGateLoad.test.mjs`).
5. **Double clic sur « Nommer responsable »** : une seule écriture. Test dans la Tâche 5.

---

### Task 1: Noyau — règle « responsable »

**Files :**
- Modify : `shared/service-context-core.js` (constantes vers la ligne 21, fonctions près de `getEffectiveProjectNumbers` ligne 702, `getProjectAssignees` ligne 832, `isAccessAssignmentMutationAction` ligne 1155, objet exporté ligne 1382)
- Create : `shared/tests/project-manager-core.test.cjs`

**Interfaces :**
- Consumes : fonctions existantes du noyau — `normalizePersonName`, `normalizeService`, `normalizeProjectNumber`, `parseProjectAccess`, `serializeProjectAccess`, `getEquivalentTeamRows`, `isAdminTeamRow`.
- Produces (toutes exportées par le noyau) :
  - `MANAGER_COLUMN: "Responsable"`
  - `isEngineerTeamRow(teamRow: object | null): boolean`
  - `getManagedProjectNumbers(teamRow: object | null, { teamRows?: object[] }): Set<string>`
  - `updateProjectManagerGrant(rawValue: any, project: { number: string, name?: string, names?: string[] }, enabled: boolean): string`
  - `canNominateProjectManager(adminTeamRow: object | null, assignee: object | null): boolean`
  - `getProjectAssignees(...)` : chaque `assignee` porte en plus `isAdmin: boolean`, `isEngineer: boolean`, `isManager: boolean`.
  - `isAccessAssignmentMutationAction(action)` : vrai aussi pour une écriture `Team` contenant `Responsable`.

- [ ] **Step 1 : écrire les tests qui échouent** dans `shared/tests/project-manager-core.test.cjs`

```js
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

test("écrire Team.Responsable est un changement d'affectation", () => {
  assert.equal(core.isAccessAssignmentMutationAction(["UpdateRecord", "Team", 1, { Responsable: "100|Alpha" }]), true);
  assert.equal(core.isAccessAssignmentMutationAction(["UpdateRecord", "Team", 1, { Projets_Access: "100|Alpha" }]), true);
  assert.equal(core.isAccessAssignmentMutationAction(["UpdateRecord", "Team", 1, { Role: "Projeteur" }]), false);
});
```

- [ ] **Step 2 : vérifier l'échec**

Run : `node --test shared/tests/project-manager-core.test.cjs`
Expected : FAIL (`core.isEngineerTeamRow is not a function`, `MANAGER_COLUMN` indéfini).

- [ ] **Step 3 : implémenter dans `shared/service-context-core.js`**

Signatures : celles du bloc Interfaces. Décisions que les tests ne fixent pas :
- `isEngineerTeamRow` : `normalizePersonName(teamRow?.Role).includes("ingenieur")`.
- `getManagedProjectNumbers` : lignes = `getEquivalentTeamRows(teamRow, teamRows)` ; si aucune n'est ingénieure, ensemble vide ; sinon union des `projectNumber` de `parseProjectAccess(row[MANAGER_COLUMN])`.
- `updateProjectManagerGrant` : numéro = `normalizeProjectNumber(project?.number)` ; sans numéro, renvoyer `serializeProjectAccess(parseProjectAccess(rawValue))`. Sinon retirer les lignes de ce numéro, puis, si `enabled`, ajouter une ligne par nom de `project.names` (ou `[project.name || ""]` si la liste est vide). Toujours finir par `serializeProjectAccess`.
- `getProjectAssignees` : dans `ensure`, calculer sur `person.teamRows` — `isAdmin` = une ligne admin, `isEngineer` = une ligne ingénieure, `isManager` = `isEngineer` et une ligne dont `Responsable` contient `expectedNumber`. Les trois drapeaux sortent dans l'objet public.
- `canNominateProjectManager` : service = `normalizeService(adminTeamRow?.Service)` ; vrai si `isAdminTeamRow(adminTeamRow)`, service non vide, `assignee.isEngineer`, non `assignee.isAdmin`, et `assignee.homeServices` contient ce service.
- `isAccessAssignmentMutationAction` : pour `Team`, vrai si les champs portent `ACCESS_COLUMN` ou `MANAGER_COLUMN`.
- Ajouter les cinq nouveaux noms à l'objet `Object.freeze({...})` exporté.

- [ ] **Step 4 : vérifier le succès**

Run : `node --test shared/tests/*.test.cjs`
Expected : PASS, 175 + 12 = 187 tests, 0 échec.

- [ ] **Step 5 : vérifier les fins de ligne et `git status`**

Run : `tr -cd '\r' < shared/service-context-core.js | wc -c ; tr -cd '\r' < shared/tests/project-manager-core.test.cjs | wc -c ; git status --short`
Expected : `0`, `0`, et seulement ces deux fichiers (plus la spec et le plan, non suivis).

---

### Task 2: Runtime — projets gérés par l'utilisateur connecté

**Files :**
- Modify : `shared/grist-service-context.js` (objet `state` ligne 18, `buildAccessIndex` ligne 144, `getPublicState` ligne 254, branche `catch` de `initialize` ligne 1192, objet `window.GristServiceContext` ligne 2536)
- Modify : `shared/tests/service-context-runtime.test.cjs` (tests ajoutés en fin de fichier — fichier CRLF)

**Interfaces :**
- Consumes : `core.getManagedProjectNumbers(teamRow, { teamRows })` (Tâche 1).
- Produces :
  - `GristServiceContext.getState()` porte en plus `managedProjects: Array<{ id, ids, number, name, names }>` (copies) et `canManageCurrentProject: boolean`.
  - `GristServiceContext.getManagedProjects(): Array<projet>` (copies).
  - `GristServiceContext.canManageProject(projectNumber?: string): boolean` — sans argument, le projet courant.
  - Règle : admin ⇒ tous les projets autorisés ; sinon projets autorisés dont le numéro est dans `getManagedProjectNumbers`. Utilisateur non reconnu ou erreur d'initialisation ⇒ liste vide.

- [ ] **Step 1 : écrire les tests qui échouent**, à la fin de `shared/tests/service-context-runtime.test.cjs`. Le harnais existant donne une ligne `Team` (Alice Martin, Structure, `Projets_Access` = projets 100 et 200) et les projets 100, 200, 300 ; `harness.tables.Team` se modifie avant `whenReady()`.

```js
const managedNumbers = (state) => state.managedProjects.map((project) => project.number);

test("un admin gère tous les projets autorisés", async () => {
  const harness = createRuntimeHarness({ admin: true });
  const state = await harness.api.whenReady();
  assert.deepEqual(managedNumbers(state), ["100", "200", "300"]);
  assert.equal(state.canManageCurrentProject, true);
  assert.equal(harness.api.canManageProject("300"), true);
});

test("un ingénieur nommé ne gère que ses projets accessibles", async () => {
  const harness = createRuntimeHarness();
  harness.tables.Team.Role = ["Ingénieur"];
  harness.tables.Team.Responsable = ["200|Beta\n300|Gamma"];
  const state = await harness.api.whenReady();
  assert.deepEqual(managedNumbers(state), ["200"]);
  assert.equal(state.currentProject.number, "100");
  assert.equal(state.canManageCurrentProject, false);
  assert.equal(harness.api.canManageProject(), false);
  assert.equal(harness.api.canManageProject("200"), true);
  assert.equal(harness.api.canManageProject("300"), false);
  await harness.api.selectProject("Beta");
  assert.equal(harness.api.getState().canManageCurrentProject, true);
  assert.deepEqual(harness.api.getManagedProjects().map((project) => project.number), ["200"]);
});

test("sans rôle ingénieur, la colonne Responsable ne donne rien", async () => {
  const harness = createRuntimeHarness();
  harness.tables.Team.Role = ["Projeteur"];
  harness.tables.Team.Responsable = ["100|Alpha"];
  const state = await harness.api.whenReady();
  assert.deepEqual(managedNumbers(state), []);
  assert.equal(harness.api.canManageProject("100"), false);
});

test("sans colonne Responsable, un non-admin ne gère aucun projet", async () => {
  const harness = createRuntimeHarness();
  harness.tables.Team.Role = ["Ingénieur"];
  const state = await harness.api.whenReady();
  assert.deepEqual(managedNumbers(state), []);
  assert.equal(state.canManageCurrentProject, false);
});

test("un utilisateur non reconnu ne gère aucun projet", async () => {
  const harness = createRuntimeHarness({ admin: true });
  harness.tables.Team.Moi = [false];
  const state = await harness.api.whenReady();
  assert.ok(state.error);
  assert.deepEqual(managedNumbers(state), []);
  assert.equal(harness.api.canManageProject("100"), false);
});

test("une nomination faite dans un autre onglet arrive par le signal d'accès", async () => {
  const harness = createRuntimeHarness();
  harness.tables.Team.Role = ["Ingénieur"];
  await harness.api.whenReady();
  const seen = [];
  harness.api.subscribe((state) => seen.push(managedNumbers(state).join(",")));
  harness.tables.Team.Responsable = ["100|Alpha"];
  harness.dispatch("storage", { key: core.ACCESS_CHANGED_STORAGE_KEY, newValue: "signal" });
  await flushAsyncWork();
  assert.deepEqual(managedNumbers(harness.api.getState()), ["100"]);
  assert.equal(seen.at(-1), "100");
});

test("les projets gérés publiés sont des copies", async () => {
  const harness = createRuntimeHarness({ admin: true });
  const state = await harness.api.whenReady();
  state.managedProjects.length = 0;
  harness.api.getManagedProjects().length = 0;
  assert.equal(harness.api.getManagedProjects().length, 3);
});
```

- [ ] **Step 2 : vérifier l'échec**

Run : `node --test shared/tests/service-context-runtime.test.cjs`
Expected : FAIL sur les 7 nouveaux tests (`state.managedProjects` indéfini), les 99 existants passent.

- [ ] **Step 3 : implémenter dans `shared/grist-service-context.js`**

- `state.managedProjects = []` à la déclaration.
- Fin de `buildAccessIndex()` : calculer la liste selon la règle du bloc Interfaces (à partir de `state.projects`, déjà filtrés).
- `getPublicState()` : ajouter `managedProjects` (via `cloneProject`) et `canManageCurrentProject`.
- Branche `catch` de `initialize()` : `state.managedProjects = []`.
- API : `getManagedProjects` et `canManageProject` (numéro normalisé par `core.normalizeProjectNumber`, défaut = projet courant ; sans projet, `false`).
- Rien d'autre ne change : aucun filtre de table, aucune garde d'écriture.

- [ ] **Step 4 : vérifier le succès**

Run : `node --test shared/tests/*.test.cjs`
Expected : PASS, 187 + 7 = 194 tests, 0 échec.

- [ ] **Step 5 : vérifier les fins de ligne et `git status`**

Run : `tr -cd '\r' < shared/grist-service-context.js | wc -c ; f=shared/tests/service-context-runtime.test.cjs ; echo "$(tr -cd '\r' < $f | wc -c) $(wc -l < $f)" ; git status --short`
Expected : `0` ; deux nombres égaux ; fichiers des Tâches 1 et 2 seulement.

---

### Task 3: `gestion-depenses2` — la porte (module pur)

**Files :**
- Create : `gestion-depenses2/assets/js/utils/managerAccess.js`
- Create : `gestion-depenses2/tests/managerAccess.test.mjs`

**Interfaces :**
- Consumes : la forme de `GristServiceContext.getState()` — `{ ready, error, teamRow, managedProjects: [{ number, name }], currentProject: { number, name } | null }` (Tâche 2). Aucun import.
- Produces (exports ES) :
  - `MANAGER_GATE_STATUS = { OPEN: "open", UNKNOWN_USER: "unknown-user", NO_MANAGED_PROJECT: "no-managed-project", PROJECT_NOT_MANAGED: "project-not-managed" }` (gelé)
  - `resolveManagerGate(contextState): { status: string, open: boolean, managedNumbers: string[], currentProject: { number: string, name: string } | null }`
  - `filterManagedProjectRows(projectRows: object[], gate, numberColumn = "Numero_de_projet"): object[]`
  - `getManagerGateSignature(gate): string`
  - `describeManagerGate(gate): { title: string, message: string }`

- [ ] **Step 1 : écrire les tests qui échouent** dans `gestion-depenses2/tests/managerAccess.test.mjs`

```js
import assert from "node:assert/strict";
import test from "node:test";
import {
  MANAGER_GATE_STATUS,
  describeManagerGate,
  filterManagedProjectRows,
  getManagerGateSignature,
  resolveManagerGate,
} from "../assets/js/utils/managerAccess.js";

const context = (patch = {}) => ({
  ready: true,
  error: null,
  teamRow: { id: 1 },
  managedProjects: [{ number: "100", name: "Alpha" }, { number: "200", name: "Beta" }],
  currentProject: { number: "100", name: "Alpha" },
  ...patch,
});

test("ouverte sur un projet géré", () => {
  const gate = resolveManagerGate(context());
  assert.equal(gate.status, MANAGER_GATE_STATUS.OPEN);
  assert.equal(gate.open, true);
  assert.deepEqual(gate.managedNumbers, ["100", "200"]);
});

test("ouverte sans projet courant quand on gère au moins un projet", () => {
  const gate = resolveManagerGate(context({ currentProject: null }));
  assert.equal(gate.open, true);
  assert.equal(gate.currentProject, null);
});

test("fermée sur un projet qu'on ne gère pas", () => {
  const gate = resolveManagerGate(context({ currentProject: { number: "300", name: "Gamma" } }));
  assert.equal(gate.status, MANAGER_GATE_STATUS.PROJECT_NOT_MANAGED);
  assert.equal(gate.open, false);
  assert.deepEqual(gate.currentProject, { number: "300", name: "Gamma" });
  assert.deepEqual(gate.managedNumbers, ["100", "200"]);
});

test("fermée quand on ne gère aucun projet", () => {
  const gate = resolveManagerGate(context({ managedProjects: [] }));
  assert.equal(gate.status, MANAGER_GATE_STATUS.NO_MANAGED_PROJECT);
  assert.equal(gate.open, false);
});

test("fermée, sans aucun projet, quand l'utilisateur n'est pas identifié", () => {
  [null, undefined, context({ ready: false }), context({ error: new Error("x") }), context({ teamRow: null })]
    .forEach((state) => {
      const gate = resolveManagerGate(state);
      assert.equal(gate.status, MANAGER_GATE_STATUS.UNKNOWN_USER);
      assert.equal(gate.open, false);
      assert.deepEqual(gate.managedNumbers, []);
    });
});

test("les numéros gérés sont nettoyés, dédoublonnés et triés", () => {
  const gate = resolveManagerGate(context({
    managedProjects: [{ number: " 200 " }, { number: "100" }, { number: "100" }, { number: "" }, null],
    currentProject: null,
  }));
  assert.deepEqual(gate.managedNumbers, ["100", "200"]);
  assert.equal(resolveManagerGate(context({ managedProjects: "100" })).status, MANAGER_GATE_STATUS.NO_MANAGED_PROJECT);
});

test("filterManagedProjectRows ne garde que les projets gérés", () => {
  const rows = [
    { id: 10, Numero_de_projet: "100" },
    { id: 11, Numero_de_projet: 100 },
    { id: 20, Numero_de_projet: " 200 " },
    { id: 30, Numero_de_projet: "300" },
  ];
  const gate = resolveManagerGate(context());
  assert.deepEqual(filterManagedProjectRows(rows, gate).map((row) => row.id), [10, 11, 20]);
  assert.deepEqual(filterManagedProjectRows(rows, resolveManagerGate(null)), []);
  assert.deepEqual(filterManagedProjectRows(null, gate), []);
  assert.deepEqual(filterManagedProjectRows([{ id: 1, Num: "200" }], gate, "Num").map((row) => row.id), [1]);
});

test("l'empreinte d'une porte ouverte ignore le projet courant mais suit la liste gérée", () => {
  const onAlpha = getManagerGateSignature(resolveManagerGate(context()));
  const onBeta = getManagerGateSignature(resolveManagerGate(context({ currentProject: { number: "200", name: "Beta" } })));
  const fewer = getManagerGateSignature(resolveManagerGate(context({ managedProjects: [{ number: "100" }] })));
  assert.equal(onAlpha, onBeta);
  assert.notEqual(onAlpha, fewer);
});

test("l'empreinte d'une porte fermée suit le projet courant", () => {
  const onGamma = getManagerGateSignature(resolveManagerGate(context({ currentProject: { number: "300", name: "Gamma" } })));
  const onDelta = getManagerGateSignature(resolveManagerGate(context({ currentProject: { number: "400", name: "Delta" } })));
  assert.notEqual(onGamma, onDelta);
  assert.notEqual(onGamma, getManagerGateSignature(resolveManagerGate(context())));
});

test("describeManagerGate donne les textes de la spec", () => {
  assert.deepEqual(describeManagerGate(resolveManagerGate(context())), { title: "", message: "" });
  assert.deepEqual(describeManagerGate(resolveManagerGate(null)), {
    title: "Accès réservé",
    message: "Votre profil utilisateur n'a pas pu être identifié.",
  });
  assert.deepEqual(describeManagerGate(resolveManagerGate(context({ managedProjects: [] }))), {
    title: "Accès réservé",
    message: "Le suivi des dépenses est réservé aux responsables de projet et aux administrateurs.",
  });
  assert.deepEqual(
    describeManagerGate(resolveManagerGate(context({ currentProject: { number: "300", name: "Gamma" } }))),
    {
      title: "Accès réservé",
      message: "Vous n'êtes pas responsable du projet 300 — Gamma. Choisissez l'un de vos projets dans la liste.",
    }
  );
  assert.equal(
    describeManagerGate(resolveManagerGate(context({ currentProject: { number: "300", name: "" } }))).message,
    "Vous n'êtes pas responsable du projet 300. Choisissez l'un de vos projets dans la liste."
  );
});
```

- [ ] **Step 2 : vérifier l'échec**

Run : `cd gestion-depenses2 && node --test tests/managerAccess.test.mjs`
Expected : FAIL (`Cannot find module … managerAccess.js`).

- [ ] **Step 3 : implémenter `gestion-depenses2/assets/js/utils/managerAccess.js`**

Module ES pur, sans import ni accès à `window`. Décisions que les tests ne fixent pas :
- Ordre d'évaluation : utilisateur non identifié, puis aucun projet géré, puis projet courant non géré, sinon ouverte.
- Numéro nettoyé = texte sans aucun espace.
- Empreinte : ouverte → `open|100,200` ; fermée → `<status>|<numéro courant ou vide>|100,200`.

- [ ] **Step 4 : vérifier le succès**

Run : `cd gestion-depenses2 && node --test tests/*.test.mjs`
Expected : PASS, 252 + 10 = 262 tests, 0 échec.

- [ ] **Step 5 : vérifier les fins de ligne et `git status`**

Run : `tr -cd '\r' < gestion-depenses2/assets/js/utils/managerAccess.js | wc -c ; tr -cd '\r' < gestion-depenses2/tests/managerAccess.test.mjs | wc -c ; git status --short`
Expected : `0`, `0`.

---

### Task 4: `gestion-depenses2` — brancher la porte

**Files :**
- Modify : `gestion-depenses2/index.html` (panneau après le bloc `.header`, identifiant du conteneur, `?v=`)
- Modify : `gestion-depenses2/assets/js/ui/dom.js`
- Modify : `gestion-depenses2/assets/js/main.js` (`renderApp` ligne 2077, `initProjectDropdown` ligne 2575, `performLoadData` ligne 2626, `bindExpenseDataRefresh` ligne 2748, `bootstrap` ligne 6079)
- Modify : `gestion-depenses2/assets/css/styles.css` (bloc ajouté après `.avancement-dashboard-section`)
- Create : `gestion-depenses2/tests/managerGateWiring.test.mjs`
- Create : `gestion-depenses2/tests/managerGateFlow.test.mjs`
- Create : `gestion-depenses2/tests/managerGateLoad.test.mjs`
- Create : `gestion-depenses2/assets/js/utils/managerGateController.js`
- Modify : `gestion-depenses2/tests/chargePlanMonthLoadBar.test.mjs` (fichier LF ; seulement le bac à sable de `mountLoadData`, ligne 386, qui exécute le vrai `performLoadData`)

**Interfaces :**
- Consumes : `resolveManagerGate`, `filterManagedProjectRows`, `getManagerGateSignature`, `describeManagerGate` (Tâche 3) ; `GristServiceContext.getState()`, `.subscribe(listener)`, `.whenReady()`, `.watchContextTables(...)` qui renvoie une fonction d'arrêt (runtime).
- Produces :
  - `createManagerGateController({ readContextState, onOpen, onClose, onClosedByContext, onReopen, schedule }): { evaluate(): gate, handleContextChange(): void, markReady(): void }` dans `managerGateController.js` — la logique d'ouverture / fermeture, testable sans DOM.
  - Dans `main.js` : `getManagerGate()`, `evaluateManagerGate()`, `showClosedManagerGate(gate)`, `renderManagerGate(gate)`, `bindManagerGateRefresh()`, `unbindExpenseDataRefresh()`.
  - Dans `index.html` : `#manager-access-gate`, `#manager-access-gate-title`, `#manager-access-gate-message`, `#expense-main-container`.

**Contrat du contrôleur** (`managerGateController.js`, module ES pur, importe seulement `managerAccess.js`) :
- `evaluate()` : lit l'état par `readContextState()`, calcule la porte, mémorise son empreinte, appelle `onOpen(gate)` si elle est ouverte ou `onClose(gate)` sinon, renvoie la porte. `onOpen` / `onClose` sont appelés à **chaque** évaluation (ils sont idempotents côté `main.js`). C'est ce que les chargements de `main.js` appellent ; ils affichent eux-mêmes le panneau.
- `markReady()` : avant cet appel, `handleContextChange()` ne fait rien.
- `handleContextChange()` (appelé à chaque notification du runtime) : si l'empreinte n'a pas changé, rien. Porte devenue **fermée** : tout de suite, de façon synchrone, `evaluate()` puis `onClosedByContext(gate)`. Porte **ouverte** avec une empreinte différente : planifier `schedule(fn)`, une seule planification en attente à la fois. Quand `fn` s'exécute : relire l'état ; si l'empreinte égale celle mémorisée (un chargement a évalué entre-temps, ou la porte est revenue à son état), ne rien faire ; sinon `evaluate()`, puis `onReopen(gate)` si elle est ouverte, `onClosedByContext(gate)` sinon.
- Options : `{ readContextState, onOpen, onClose, onClosedByContext, onReopen, schedule = (fn) => setTimeout(fn, 0) }`.

- [ ] **Step 1 : écrire les tests du contrôleur** dans `gestion-depenses2/tests/managerGateFlow.test.mjs`

```js
import assert from "node:assert/strict";
import test from "node:test";
import { createManagerGateController } from "../assets/js/utils/managerGateController.js";

const context = (patch = {}) => ({
  ready: true,
  error: null,
  teamRow: { id: 1 },
  managedProjects: [{ number: "100", name: "Alpha" }, { number: "200", name: "Beta" }],
  currentProject: { number: "100", name: "Alpha" },
  ...patch,
});

function createHarness(initialState) {
  let state = initialState;
  const calls = [];
  const scheduled = [];
  const controller = createManagerGateController({
    readContextState: () => state,
    onOpen: (gate) => calls.push(`open:${gate.managedNumbers.join(",")}`),
    onClose: (gate) => calls.push(`close:${gate.status}`),
    onClosedByContext: (gate) => calls.push(`shown:${gate.status}`),
    onReopen: (gate) => calls.push(`reopen:${gate.currentProject?.number || ""}`),
    schedule: (fn) => scheduled.push(fn),
  });
  return {
    controller,
    calls,
    setState(next) { state = next; },
    runScheduled() { scheduled.splice(0).forEach((fn) => fn()); },
    scheduledCount: () => scheduled.length,
  };
}

test("avant markReady, un changement d'état est ignoré", () => {
  const harness = createHarness(context());
  harness.controller.handleContextChange();
  assert.deepEqual(harness.calls, []);
});

test("evaluate ouvre ou ferme et renvoie la porte", () => {
  const harness = createHarness(context());
  assert.equal(harness.controller.evaluate().open, true);
  harness.setState(context({ managedProjects: [] }));
  assert.equal(harness.controller.evaluate().open, false);
  assert.deepEqual(harness.calls, ["open:100,200", "close:no-managed-project"]);
});

test("un passage à un projet non géré ferme tout de suite", () => {
  const harness = createHarness(context());
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context({ currentProject: { number: "300", name: "Gamma" } }));
  harness.controller.handleContextChange();
  assert.deepEqual(harness.calls, ["open:100,200", "close:project-not-managed", "shown:project-not-managed"]);
  assert.equal(harness.scheduledCount(), 0);
});

test("un changement entre deux projets gérés ne déclenche rien", () => {
  const harness = createHarness(context());
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context({ currentProject: { number: "200", name: "Beta" } }));
  harness.controller.handleContextChange();
  assert.deepEqual(harness.calls, ["open:100,200"]);
  assert.equal(harness.scheduledCount(), 0);
});

test("une nomination reçue par signal rouvre au tour suivant, une seule fois", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.controller.handleContextChange();
  assert.equal(harness.scheduledCount(), 1);
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["close:no-managed-project", "open:100,200", "reopen:100"]);
});

test("si un chargement a déjà évalué la porte, la réouverture planifiée ne fait rien", () => {
  const harness = createHarness(context({ currentProject: { number: "300", name: "Gamma" } }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.controller.evaluate();
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["close:project-not-managed", "open:100,200"]);
});

test("si la porte s'est refermée avant le tour suivant, elle reste fermée", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.setState(context({ managedProjects: [] }));
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["close:no-managed-project"]);
});

test("une liste gérée qui change, porte ouverte, recharge la liste des projets", () => {
  const harness = createHarness(context());
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context({ managedProjects: [{ number: "100", name: "Alpha" }] }));
  harness.controller.handleContextChange();
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["open:100,200", "open:100", "reopen:100"]);
});

test("si la porte s'est fermée autrement avant le tour suivant, le panneau est affiché", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.setState(context({ teamRow: null }));
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["close:no-managed-project", "close:unknown-user", "shown:unknown-user"]);
});

test("une nouvelle planification est possible après la précédente", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.runScheduled();
  harness.setState(context({ managedProjects: [{ number: "100", name: "Alpha" }] }));
  harness.controller.handleContextChange();
  assert.equal(harness.scheduledCount(), 1);
});
```

- [ ] **Step 2 : écrire les tests de câblage** dans `gestion-depenses2/tests/managerGateWiring.test.mjs` (sur le code source, comme `tests/teamRefresh.test.mjs`)

```js
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), "utf8");
const mainSource = read("assets/js/main.js");
const indexSource = read("index.html");
const domSource = read("assets/js/ui/dom.js");
const body = (pattern, label) => {
  const found = mainSource.match(pattern);
  assert.ok(found, `${label} introuvable`);
  return found[0];
};

test("performLoadData évalue la porte avant de lire les tables de données", () => {
  const source = body(/async function performLoadData\([\s\S]*?\n\}/, "performLoadData");
  const gateIndex = source.indexOf("evaluateManagerGate()");
  const fetchIndex = source.indexOf("fetchProjectDataTables()");
  assert.ok(gateIndex >= 0 && fetchIndex > gateIndex);
  assert.match(source, /if \(!gate\.open\) \{[\s\S]*?showClosedManagerGate\(gate\);[\s\S]*?return false;/);
  assert.match(source, /filterManagedProjectRows\(cachedProjectRows, gate\)/);
});

test("le démarrage attend le runtime et ne charge rien porte fermée", () => {
  const source = body(/async function initProjectDropdown\(\)\s*\{[\s\S]*?\n\}/, "initProjectDropdown");
  assert.match(source, /await window\.GristServiceContext\?\.whenReady\?\.\(\)/);
  const closedIndex = source.indexOf("if (!gate.open)");
  assert.ok(closedIndex > source.indexOf("evaluateManagerGate()"));
  assert.ok(source.indexOf("loadData(") > closedIndex);
  assert.match(source, /if \(!gate\.open\) \{[\s\S]*?showClosedManagerGate\(gate\);[\s\S]*?return;/);
});

test("bootstrap ne pose plus lui-même les surveillances de tables", () => {
  const source = body(/export async function bootstrap\(\)\s*\{[\s\S]*?\n\}/, "bootstrap");
  assert.doesNotMatch(source, /bindExpenseDataRefresh\(\)/);
  assert.match(source, /bindManagerGateRefresh\(\)/);
  assert.ok(source.indexOf("bindManagerGateRefresh()") < source.indexOf("initProjectDropdown()"));
});

test("les surveillances sont posées porte ouverte et retirées porte fermée", () => {
  assert.match(mainSource, /onOpen:\s*\(\)\s*=>\s*bindExpenseDataRefresh\(\)/);
  assert.match(mainSource, /onClose:\s*\(\)\s*=>\s*unbindExpenseDataRefresh\(\)/);
  assert.match(mainSource, /onClosedByContext:\s*\(gate\)\s*=>\s*showClosedManagerGate\(gate\)/);
  const unbind = body(/function unbindExpenseDataRefresh\(\)\s*\{[\s\S]*?\n\}/, "unbindExpenseDataRefresh");
  assert.match(unbind, /expenseDataRefreshBound = false/);
  const bind = body(/function bindExpenseDataRefresh\(\)\s*\{[\s\S]*?\n\}/, "bindExpenseDataRefresh");
  assert.match(bind, /bindToken !== expenseDataRefreshBindToken/);
});

test("fermer la porte annule le chargement en cours et vide la sélection", () => {
  const source = body(/function showClosedManagerGate\(gate\)\s*\{[\s\S]*?\n\}/, "showClosedManagerGate");
  assert.match(source, /expenseDataLoadGeneration \+= 1/);
  assert.match(source, /selectedProjectId: null/);
  assert.match(source, /teamMembers: \[\]/);
  assert.match(source, /renderApp\(\)/);
});

test("renderApp commence par la porte et ne montre aucun projet porte fermée", () => {
  const source = body(/function renderApp\(\)\s*\{[\s\S]*?\n\}/, "renderApp");
  assert.ok(source.indexOf("renderManagerGate(gate)") < source.indexOf("renderProjectOptions("));
  assert.match(source, /const selectedProject = gate\.open \? getSelectedProject\(\) : null;/);
});

test("le panneau masque le contenu par attribut et par style en ligne", () => {
  const source = body(/function renderManagerGate\(gate\)\s*\{[\s\S]*?\n\}/, "renderManagerGate");
  assert.match(source, /dom\.managerAccessGate/);
  assert.match(source, /dom\.mainContainer/);
  assert.match(mainSource, /element\.hidden = hidden;\s*\n\s*element\.style\.display = hidden \? "none" : "";/);
});

test("le runtime prévient la porte de tout changement de contexte", () => {
  const source = body(/function bindManagerGateRefresh\(\)\s*\{[\s\S]*?\n\}/, "bindManagerGateRefresh");
  assert.match(source, /\.subscribe\(/);
  assert.match(source, /handleContextChange\(\)/);
});

test("index.html porte le panneau, le conteneur et la nouvelle version", () => {
  assert.match(indexSource, /<section id="manager-access-gate"[^>]*\bhidden\b/);
  assert.match(indexSource, /id="manager-access-gate-title"/);
  assert.match(indexSource, /id="manager-access-gate-message"/);
  assert.match(indexSource, /<div class="container" id="expense-main-container">/);
  assert.equal((indexSource.match(/\?v=20261208-resp1/g) || []).length, 6);
  assert.doesNotMatch(indexSource, /20260812-sync6/);
  ["managerAccessGate", "managerAccessGateTitle", "managerAccessGateMessage", "mainContainer", "projectSelection"]
    .forEach((key) => assert.equal((domSource.match(new RegExp(`\\b${key}\\b`, "g")) || []).length, 2, key));
});
```

Les 6 occurrences de `?v=20261208-resp1` : `styles.css`, `variables.css`, les trois scripts `shared/` et `main.js`.

- [ ] **Step 2 bis : écrire les tests exécutés** dans `gestion-depenses2/tests/managerGateLoad.test.mjs`. Ils montent le **vrai** `performLoadData` et le **vrai** `showClosedManagerGate` de `main.js` dans un bac à sable, comme `tests/chargePlanMonthLoadBar.test.mjs` : copier telle quelle sa fonction `extractFunction` (lignes 46-74).

```js
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { APP_CONFIG } from "../assets/js/config.js";
import { buildExpenseData } from "../assets/js/services/projectService.js";
import { filterManagedProjectRows, resolveManagerGate } from "../assets/js/utils/managerAccess.js";

const source = fs.readFileSync(new URL("../assets/js/main.js", import.meta.url), "utf8");
// function extractFunction(name) { … }  ← copie de chargePlanMonthLoadBar.test.mjs

const PROJECT_ROWS = [
  { id: 1, Numero_de_projet: "100", Nom_de_projet: "Alpha" },
  { id: 2, Numero_de_projet: "200", Nom_de_projet: "Beta" },
];
const EMPTY_TABLES = {
  budgetRows: [], listePlanRows: [], planningProjectRows: [], projectTeamRows: [],
  timesheetRows: [], timeSegmentRows: [], timeRealRows: [], teamRows: [], timeOutRows: [],
};
const gateFor = (managed, current) => resolveManagerGate({
  ready: true,
  error: null,
  teamRow: { id: 1 },
  managedProjects: managed.map((number) => ({ number, name: "" })),
  currentProject: current ? { number: current, name: "" } : null,
});

function mount({ gate, onFetch = () => {} }) {
  const state = { selectedProjectId: 7, projects: [], teamMembers: ["ancien"], allTimeSegmentRows: ["ancien"] };
  const calls = { fetchProjectDataTables: 0, renderApp: 0 };
  let currentGate = gate;
  const sandbox = {
    console,
    state,
    APP_CONFIG,
    window: {},
    localStorage: { getItem: () => null },
    buildExpenseData,
    filterManagedProjectRows,
    evaluateManagerGate: () => currentGate,
    setState: (patch) => Object.assign(state, patch),
    fetchProjectsForDropdown: async () => PROJECT_ROWS,
    fetchProjectDataTables: async () => {
      calls.fetchProjectDataTables += 1;
      await onFetch(context.__api, (next) => { currentGate = next; });
      return EMPTY_TABLES;
    },
    findProjectBySharedSelection: () => null,
    readSharedProjectSelection: () => null,
    saveSharedProjectSelection: () => {},
    syncStateToProjectStart: () => {},
    setChargePlanRangeStartDate: () => {},
    captureAppScroll: () => () => {},
    renderApp: () => { calls.renderApp += 1; },
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(
    [
      "let expenseDataLoadGeneration = 0;",
      "let expenseDataReady = false;",
      "let cachedProjectRows = null;",
      "let planningManagementHover = null;",
      "let lastRenderedProjectId = null;",
      extractFunction("showClosedManagerGate"),
      extractFunction("performLoadData"),
      "globalThis.__api = { performLoadData, showClosedManagerGate };",
    ].join("\n\n"),
    context,
    { filename: "main.js (extrait porte)" }
  );
  return { api: context.__api, state, calls };
}
const numbers = (state) => Array.from(state.projects, (project) => project.projectNumber);

test("porte fermée : aucune table de données n'est lue et le panneau est affiché", async () => {
  const h = mount({ gate: gateFor([], "100") });
  assert.equal(await h.api.performLoadData({}), false);
  assert.equal(h.calls.fetchProjectDataTables, 0);
  assert.equal(h.calls.renderApp, 1);
  assert.equal(h.state.selectedProjectId, null);
  assert.deepEqual(numbers(h.state), []);
  assert.deepEqual(Array.from(h.state.teamMembers), []);
  assert.deepEqual(Array.from(h.state.allTimeSegmentRows), []);
});

test("projet non géré : la liste garde les projets gérés, rien n'est chargé", async () => {
  const h = mount({ gate: gateFor(["200"], "100") });
  assert.equal(await h.api.performLoadData({}), false);
  assert.equal(h.calls.fetchProjectDataTables, 0);
  assert.deepEqual(numbers(h.state), ["200"]);
  assert.equal(h.state.selectedProjectId, null);
});

test("porte ouverte : seuls les projets gérés entrent dans l'état", async () => {
  const h = mount({ gate: gateFor(["200"], "200") });
  h.state.selectedProjectId = null;
  assert.equal(await h.api.performLoadData({}), true);
  assert.equal(h.calls.fetchProjectDataTables, 1);
  assert.deepEqual(numbers(h.state), ["200"]);
  assert.equal(h.state.selectedProjectId, 2);
});

test("porte fermée pendant un chargement : la réponse tardive n'affiche rien", async () => {
  const closed = gateFor(["200"], "100");
  const h = mount({
    gate: gateFor(["200"], "200"),
    onFetch: (api, setGate) => {
      setGate(closed);
      api.showClosedManagerGate(closed);
    },
  });
  assert.equal(await h.api.performLoadData({}), false);
  assert.equal(h.calls.renderApp, 1);
  assert.equal(h.state.selectedProjectId, null);
  assert.deepEqual(Array.from(h.state.teamMembers), []);
});
```

Si `performLoadData` ou `showClosedManagerGate` ont besoin d'un nom que ce bac à sable ne fournit pas, c'est qu'ils en font trop : ils ne doivent utiliser que ce qui est listé ici.

- [ ] **Step 3 : vérifier l'échec**

Run : `cd gestion-depenses2 && node --test tests/managerGateFlow.test.mjs tests/managerGateWiring.test.mjs tests/managerGateLoad.test.mjs`
Expected : FAIL (module introuvable, fonctions introuvables).

- [ ] **Step 4 : implémenter `managerGateController.js`** selon le contrat ci-dessus.

- [ ] **Step 5 : `index.html` et `dom.js`**

- Juste après la fermeture du bloc `<div class="header">…</div>` :

```html
    <section id="manager-access-gate" class="manager-access-gate" role="status" aria-live="polite" hidden>
        <h2 id="manager-access-gate-title"></h2>
        <p id="manager-access-gate-message"></p>
    </section>
```

- `<div class="container">` devient `<div class="container" id="expense-main-container">`.
- Remplacer les quatre `?v=20260812-sync6` par `?v=20261208-resp1` et ajouter ce paramètre aux deux liens de feuilles de style.
- `dom.js` : cinq références — `managerAccessGate`, `managerAccessGateTitle`, `managerAccessGateMessage`, `mainContainer` (par identifiant), `projectSelection` (`document.querySelector(".project-selection")`) — dans `getDomRefs()` **et** dans `requiredKeys`.

- [ ] **Step 6 : `main.js`**

Importer `resolveManagerGate`, `filterManagedProjectRows`, `describeManagerGate` et `createManagerGateController`. Puis :

- État de module : `expenseDataRefreshUnsubscribers = []`, `expenseDataRefreshBindToken = 0`, `managerGateRefreshBound = false`.
- `managerGateController = createManagerGateController({ readContextState: () => window.GristServiceContext?.getState?.() ?? null, onOpen: () => bindExpenseDataRefresh(), onClose: () => unbindExpenseDataRefresh(), onClosedByContext: (gate) => showClosedManagerGate(gate), onReopen: (gate) => … })`. `onReopen` lance `loadData({ preferredProjectNumber: gate.currentProject?.number || "", refreshProjects: true })` et journalise l'erreur éventuelle.
- `getManagerGate()` : `resolveManagerGate` sur le même état, sans rien mémoriser (pour le rendu).
- `evaluateManagerGate()` : renvoie `managerGateController.evaluate()`.
- `bindExpenseDataRefresh()` : garder la fonction, son nom et ses deux appels `watchContextTables([` tels quels (deux tests existants lisent ce bloc). Ajouts : prendre `const bindToken = ++expenseDataRefreshBindToken;`, ranger chaque fonction d'arrêt dans `expenseDataRefreshUnsubscribers`, et dans le `.then` des absences sortir si `bindToken !== expenseDataRefreshBindToken`.
- `unbindExpenseDataRefresh()` : si posées, `expenseDataRefreshBound = false`, incrémenter le jeton, appeler puis vider les fonctions d'arrêt.
- `setGateHidden(element, hidden)` : `element.hidden = hidden;` puis `element.style.display = hidden ? "none" : "";`.
- `renderManagerGate(gate)` : textes par `describeManagerGate` ; panneau visible si fermée ; `dom.mainContainer` masqué si fermée ; `dom.projectSelection` masqué si fermée **et** `gate.managedNumbers.length === 0` ; fermée : fermer la fenêtre budget (`resetEditBudgetForm`), la fenêtre segment (`resetEditChargePlanForm` si `editingChargePlanSegment`) et les alertes (`closePlanningAlertsPopup`).
- `showClosedManagerGate(gate)` : `expenseDataLoadGeneration += 1`, `expenseDataReady = false`, reconstruire la liste des projets par `buildExpenseData` sur `filterManagedProjectRows(cachedProjectRows || [], gate)` et des tables vides, `setState({ projects, teamMembers: [], allTimeSegmentRows: [], selectedProjectId: null })`, `window.__depenses2Projects = projects`, `renderApp()`.
- `bindManagerGateRefresh()` : une seule fois ; `window.GristServiceContext?.subscribe?.(() => managerGateController.handleContextChange())`.
- `renderApp()` : après `cancelDeferredProjectViewsRender()`, `const gate = getManagerGate();`, `renderManagerGate(gate)`, puis `renderProjectOptions(dom.projectSelect, state.projects, gate.open ? state.selectedProjectId : null)` et `const selectedProject = gate.open ? getSelectedProject() : null;`. La branche existante « aucun projet » vide déjà toutes les vues.
- `initProjectDropdown()` : d'abord `await window.GristServiceContext?.whenReady?.();`, puis la lecture de `Projets2`, puis `const gate = evaluateManagerGate(); managerGateController.markReady();`. Fermée : `showClosedManagerGate(gate); return;`. Ouverte : la liste passée à `buildExpenseData` est `filterManagedProjectRows(cachedProjectRows, gate)` ; la suite est inchangée.
- `performLoadData()` : après le rafraîchissement éventuel de `cachedProjectRows` et **avant** `fetchProjectDataTables()` : `const gate = evaluateManagerGate(); if (!gate.open) { showClosedManagerGate(gate); return false; }`. Plus bas : `projectRows: filterManagedProjectRows(cachedProjectRows, gate)`.
- `bootstrap()` : remplacer l'appel `bindExpenseDataRefresh();` par `bindManagerGateRefresh();`.

- [ ] **Step 6 bis : bac à sable existant.** `tests/chargePlanMonthLoadBar.test.mjs` exécute le vrai `performLoadData` avec une liste fixe de noms (`mountLoadData`, ligne 386). Y ajouter, dans les bouchons, une porte ouverte : `evaluateManagerGate: () => ({ open: true })`, `showClosedManagerGate: () => {}`, `filterManagedProjectRows: (rows) => rows`. Ne rien changer d'autre dans ce fichier.

- [ ] **Step 7 : `styles.css`** — après le bloc `.avancement-dashboard-section`, un bloc `.manager-access-gate` reprenant exactement la carte de `.avancement-dashboard-section` (marge, bordure, rayon, fond, ombre), avec `h2` en `var(--color-primary)` et `p` en `var(--color-text-muted)`. Aucune couleur nouvelle.

- [ ] **Step 8 : vérifier le succès**

Run : `cd gestion-depenses2 && node --test tests/*.test.mjs` puis, depuis la racine, `node --test shared/tests/*.test.cjs`
Expected : PASS — 262 + 10 + 9 + 4 = 285 tests côté `gestion-depenses2`, 194 côté `shared`, 0 échec. Les tests existants `syncCoverage` et `widgets-refresh-contract` (qui lisent `bindExpenseDataRefresh` et `watchContextTables([`) restent verts.

- [ ] **Step 9 : vérifier la syntaxe, les fins de ligne et `git status`**

Run : `node --check gestion-depenses2/assets/js/main.js ; for f in gestion-depenses2/assets/js/main.js gestion-depenses2/assets/js/ui/dom.js gestion-depenses2/index.html gestion-depenses2/assets/css/styles.css ; do echo "$f $(tr -cd '\r' < "$f" | wc -c) $(wc -l < "$f")" ; done ; git status --short`
Expected : aucune erreur de syntaxe ; pour chaque fichier, deux nombres égaux.

---

### Task 5: `gestion-acces-interservices` — nommer les responsables, et la documentation

**Files :**
- Modify : `gestion-acces-interservices/app.js` (`state` ligne 5, `dom` ligne 16, `renderAssignmentRow` ligne 228, `renderAssignments` ligne 329, `removeManualAssignment` ligne 475, `loadData` ligne 530)
- Modify : `gestion-acces-interservices/index.html`, `gestion-acces-interservices/style.css`
- Create : `gestion-acces-interservices/tests/widgetHarness.cjs`, `gestion-acces-interservices/tests/app.test.cjs`
- Modify : `docs/service-access/README.md`, `docs/service-access/MIGRATION.md`

**Interfaces :**
- Consumes (Tâche 1) : `core.MANAGER_COLUMN`, `core.updateProjectManagerGrant`, `core.canNominateProjectManager`, drapeaux `isAdmin` / `isEngineer` / `isManager` de `core.getProjectAssignees`, `core.parseProjectAccess`.
- Produces : dans chaque ligne `.assignee-row`, une cellule `div.assignee-manager[data-label="Responsable"]` placée **avant** `.assignee-action` ; boutons `button.manager-add` et `button.manager-remove` ; pastilles `span.badge.manager` et `span.badge.admin` ; mention `small.manager-hint` ; tiret `span.manager-none` ; bandeau `p#manager-notice`.

**Contrat du harnais** (`tests/widgetHarness.cjs`) : exécute le vrai `app.js` dans `vm` avec un faux DOM minimal et le vrai noyau (`require("../../shared/service-context-core.js")`).

```js
// createWidgetHarness({ team, projects, projectTeam, managerColumn = true, confirm = () => true, applyUserActions = null })
//   team / projects / projectTeam : tableaux de lignes ; le harnais les sert au format colonnes de fetchTable.
//   managerColumn: false → la colonne Responsable est absente de la table Team servie.
//   applyUserActions : remplace l'écriture (pour simuler un échec ou une écriture lente).
// → {
//     ready: Promise<void>,                    // widget démarré, première liste affichée
//     writes: any[][],                         // un élément par appel à applyUserActions (son tableau d'actions)
//     row(name) → null | {
//       managerText: string,                   // texte de la cellule Responsable
//       managerButtons: Button[], actionButtons: Button[],
//     },
//     notice(): { hidden: boolean, text: string },
//     message(): string,                       // #form-message
//     fatal(): { hidden: boolean, text: string },
//     confirmMessages: string[],
//     storageItem(key): string | null,
//     flush(): Promise<void>,
//   }
// Button = { text, className, disabled, click(): Promise<void> }  // click() attend la fin du travail asynchrone
```

Les lignes écrites par le widget doivent être reflétées dans les lectures suivantes du harnais (un `UpdateRecord` met à jour la table servie).

- [ ] **Step 1 : écrire les tests qui échouent** dans `gestion-acces-interservices/tests/app.test.cjs`

```js
const test = require("node:test");
const assert = require("node:assert/strict");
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
});

test("retirer enlève le projet sans toucher aux autres", async () => {
  const harness = await start();
  await harness.row("Fred Blanc").managerButtons[0].click();
  assert.deepEqual(harness.writes, [[["UpdateRecord", "Team", 6, { Responsable: "200|Beta" }]]]);
  assert.equal(harness.message(), "Fred Blanc n’est plus responsable du projet 100.");
  assert.deepEqual(texts(harness.row("Fred Blanc").managerButtons), ["Nommer responsable"]);
  assert.equal(JSON.parse(harness.storageItem("grist.project-access-changed")).operation, "manager-remove");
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
});

test("un échec d'écriture laisse l'affichage tel quel et l'explique", async () => {
  const harness = await start({ applyUserActions: async () => { throw new Error("refus"); } });
  await harness.row("Alice Martin").managerButtons[0].click();
  assert.equal(harness.message(), "La mise à jour a échoué. Réessaie ou contacte un administrateur.");
  assert.deepEqual(texts(harness.row("Alice Martin").managerButtons), ["Nommer responsable"]);
  assert.equal(harness.storageItem("grist.project-access-changed"), null);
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
});

test("un admin sans service ne peut nommer personne", async () => {
  const team = TEAM.map((row) => (row.id === 1 ? { ...row, Service: "" } : row));
  const harness = await start({ team });
  ["Alice Martin", "Fred Blanc", "Chloé Petit"].forEach((name) => {
    assert.deepEqual(harness.row(name).managerButtons, [], name);
  });
  assert.match(harness.row("Fred Blanc").managerText, /Géré par son service/);
});

test("retirer un ajout manuel retire aussi le statut de responsable", async () => {
  const harness = await start();
  await harness.row("Chloé Petit").actionButtons[0].click();
  assert.match(harness.confirmMessages[0], /Il ou elle ne sera plus responsable de ce projet\./);
  assert.deepEqual(harness.writes, [[["UpdateRecord", "Team", 5, { Projets_Access: "", Responsable: "" }]]]);
  assert.equal(harness.row("Chloé Petit"), null);
});

test("retirer un ajout manuel garde le responsable qui reste dans l'équipe du projet", async () => {
  const team = TEAM.map((row) => (row.id === 6 ? { ...row, Projets_Access: "100|Alpha" } : row));
  const harness = await start({ team });
  await harness.row("Fred Blanc").actionButtons[0].click();
  assert.doesNotMatch(harness.confirmMessages[0], /responsable/);
  assert.deepEqual(harness.writes, [[["UpdateRecord", "Team", 6, { Projets_Access: "" }]]]);
  assert.match(harness.row("Fred Blanc").managerText, /★ Responsable/);
});

test("refuser la confirmation n'écrit rien", async () => {
  const harness = await start({ confirm: () => false });
  await harness.row("Chloé Petit").actionButtons[0].click();
  assert.deepEqual(harness.writes, []);
});
```

- [ ] **Step 2 : écrire le harnais** `tests/widgetHarness.cjs` selon le contrat. Le faux DOM couvre ce que `app.js` utilise : `getElementById`, `createElement`, `replaceChildren`, `append`, `appendChild`, `querySelectorAll("button")`, `addEventListener`, `setAttribute` / `getAttribute`, `dataset`, `className`, `textContent` (calculé depuis les enfants), `hidden`, `disabled`, `options`, `selectedOptions`, `value`, `scrollTop`, `document.scrollingElement`, `requestAnimationFrame`, `localStorage`, `Intl`. Aucune dépendance npm.

- [ ] **Step 3 : vérifier l'échec**

Run : `node --test gestion-acces-interservices/tests/*.test.cjs`
Expected : FAIL — `row(...).managerButtons` vide ou cellule absente ; le test « refuser la confirmation » peut déjà passer.

- [ ] **Step 4 : implémenter dans `app.js`**

- `state.managerColumnAvailable` et `state.adminService` ; `dom.managerNotice`.
- `loadData()` : `managerColumnAvailable = tableColumns(rawTeam).has(core.MANAGER_COLUMN)` ; après l'identification de l'admin, `adminService = core.normalizeService(state.currentAdmin.Service)`. Colonne absente : ne pas lever d'erreur.
- `renderAssignments()` : `dom.managerNotice.hidden = state.managerColumnAvailable`.
- `renderManagerCell(assignee, project)` : construit la cellule selon le tableau de la spec (« Affichage »). `peutNommer = state.managerColumnAvailable && core.canNominateProjectManager(state.currentAdmin, assignee)`. Colonne absente : pastille « Admin » pour un admin, sinon « — ». Le tiret porte le `title` « Seuls les ingénieurs peuvent être responsables. » pour un non-ingénieur. Chaque bouton est `disabled = state.busy`.
- `renderAssignmentRow` : insérer la cellule entre `details` et `action`.
- `setProjectManager(assignee, project, enabled)` : sortir si `state.busy` ; revérifier `peutNommer`, sinon message d'erreur « Tu ne peux nommer que les ingénieurs de ton service. » ; une action `UpdateRecord` par ligne de `assignee.teamRows` avec `{ [core.MANAGER_COLUMN]: core.updateProjectManagerGrant(valeur actuelle, project, enabled) }` ; `setBusy(true, …)` ; écrire ; reporter les valeurs dans les lignes locales ; `signalAssignmentsChanged(assignee.teamIds, enabled ? "manager-add" : "manager-remove")` ; message de succès ou d'échec ; `finally` : `setBusy(false)` puis `renderAssignments()`.
- `removeManualAssignment` : si la personne ne reste pas via `ProjectTeam`, que la colonne existe, et qu'une de ses lignes a le projet dans `Responsable`, ajouter aux champs **de cette ligne** `Responsable` vidé de ce projet, et ajouter à la confirmation la phrase « Il ou elle ne sera plus responsable de ce projet. » (précédée d'une espace). Reporter aussi cette valeur dans la ligne locale.

- [ ] **Step 5 : `index.html` et `style.css`**

- `index.html` : ajouter la phrase à la fin du paragraphe `.hero-copy` ; dans le panneau « Personnes affectées », entre `.panel-heading` et `#assignees-list` :

```html
          <p id="manager-notice" class="manager-notice" role="status" hidden>Crée la colonne Texte « Responsable » dans Team pour nommer des responsables.</p>
```

- `style.css` : cinquième colonne dans `.assignee-row` (`minmax(170px, 0.9fr)` avant la dernière) ; `.assignee-manager` en colonne flex, `gap: 6px`, alignée à gauche ; `.badge.manager` ambre (fond `#fff4d6`, texte `var(--warning)`) ; `.badge.admin` (fond `#e6f0fa`, texte `var(--brand-dark)`) ; `button.manager-add` contour `var(--brand)` sur fond blanc ; `button.manager-remove` contour `var(--line)` et texte `var(--muted)` ; `.manager-hint` et `.manager-none` en `var(--muted)`, 12 px ; `.manager-notice` sur le modèle de `.unresolved` (mêmes couleurs), marge basse 12 px. Dans la règle `@media (max-width: 820px)`, rien à ajouter : la cellule a un `data-label`.

- [ ] **Step 6 : vérifier le succès**

Run : `node --test gestion-acces-interservices/tests/*.test.cjs` puis `node --test shared/tests/*.test.cjs`
Expected : PASS — 10 tests ; 194 tests côté `shared` (dont `widgets-refresh-contract`, qui ignore le dossier `tests`).

- [ ] **Step 7 : documentation**

- `docs/service-access/README.md` : nouvelle section « Responsable de projet » après « Matrice d'accès » — la colonne et son format, la règle du responsable effectif (ingénieur + entrée + projet accessible), admin = tous les projets, `gestion-depenses2` réservé aux admins et aux responsables avec ses trois textes de fermeture, la nomination par les admins du même service, la limite « entrée dormante » de la spec, et le rappel que ce contrôle est côté client. Dans « Widget d'administration », ajouter la nomination à la liste et la phrase sur la colonne absente.
- `docs/service-access/MIGRATION.md` : après la section 1, une section « 1 bis. Team.Responsable » — colonne Texte à créer à la main, format, et l'avertissement « tant qu'aucun responsable n'est nommé, seuls les admins ouvrent gestion-depenses2 ». Dans « 5. Contrôles fonctionnels », ajouter quatre contrôles : non-responsable → panneau ; responsable → seulement ses projets ; projet non géré choisi ailleurs → panneau sans changement de projet ; nomination → ouverture sans rechargement.

- [ ] **Step 8 : vérifier la syntaxe, les fins de ligne et `git status`**

Run : `node --check gestion-acces-interservices/app.js ; for f in gestion-acces-interservices/app.js gestion-acces-interservices/index.html gestion-acces-interservices/style.css docs/service-access/README.md docs/service-access/MIGRATION.md ; do echo "$f $(tr -cd '\r' < "$f" | wc -c) $(wc -l < "$f")" ; done ; tr -cd '\r' < gestion-acces-interservices/tests/app.test.cjs | wc -c ; git status --short`
Expected : aucune erreur ; deux nombres égaux par fichier CRLF ; `0` pour le fichier de test.
