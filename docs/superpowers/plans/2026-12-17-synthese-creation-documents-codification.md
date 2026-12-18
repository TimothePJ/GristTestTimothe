# Synthèse — Créer les documents depuis le planning (codification) : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** en service Synthèse, une fenêtre « Créer depuis le planning », ouverte depuis la liste de
plans ou depuis Données d'entrée, crée en une seule écriture :

- les documents ;
- leurs données d'entrée ;
- le lien entre les tâches de cycle et les indices.

Les noms et les N° sont construits avec une codification par projet (`Projets2.Codification`). Une
tâche reliée affiche « ✓ » quand son indice est diffusé.

**Architecture :**

- Trois modules UMD purs dans `shared/` :
  - la codification ;
  - le lien tâches ↔ documents ;
  - l'aperçu et les écritures.

  Ils sont testés avec Node.
- Une fenêtre partagée, avec son CSS, chargée par `ListeDePlan` et `Reference2`.
- Des branchements courts dans :
  - la synchronisation de `ListeDePlan/affichage.js` ;
  - le changement de N° de la liste de plans ;
  - trois recherches qui acceptent un type vide ;
  - `Planning Projet` : synchronisation et coche dans le tableau Synthèse.

**Tech Stack :** JavaScript sans build ; widgets Grist (`grist.docApi`). Les tests utilisent
`node:test` (Node 25) : `.cjs` pour `shared/` et `ListeDePlan/`, `.mjs` pour `Planning Projet/`.

**Spec :** `docs/superpowers/specs/2026-12-17-synthese-creation-documents-codification-design.md`
(lire en entier avant toute tâche).

## Global Constraints

- **Aucun `git add`, `commit`, `stash`, `checkout` ni `restore`.** L'utilisateur teste sur localhost et
  commite lui-même. Chaque tâche finit par un point d'arrêt, sans commit.
- **Fins de ligne : les garder telles qu'elles sont.**
  - Fichiers mixtes CRLF/LF : `ListeDePlan/affichage.js` (350 CR / 2646 lignes) et
    `ListeDePlan/contextMenu.js` (1001 / 1140).
  - Fichiers tout CRLF : `ListeDePlan/index.html` et `Reference2/index.html`.
  - Fichiers tout LF : `Reference2/js/legacy.js`, `Planning Projet/**` (sauf
    `services/gristService.js`, tout CRLF) et `shared/*`.
  - Avant d'éditer un fichier mixte, en copier un instantané dans le scratchpad. Après l'édition,
    redonner à chaque ligne inchangée sa fin d'origine ; une ligne ajoutée prend celle de la ligne
    au-dessus.
  - Compter les CR avec `tr -cd '\r' < fichier | wc -c` avant et après. Ne jamais utiliser `sed -i`
    sur un fichier qui contient des CR.
- **Écritures.**
  - Elles passent toujours par `grist.docApi.applyUserActions`. Le contexte partagé y écrase
    `Service` et n'autorise que le service d'origine.
  - La création se fait en **un seul appel** `applyUserActions`.
- **Service.** La fenêtre n'existe qu'en Synthèse : `isCodificationService(service)`. Le format est
  rangé par service (`services.Synthese`).
- **Comparaisons.**
  - Zones : `zoneKey` ; niveaux : `levelKey`. Les règles sont celles de `zoneKeyOf` / `floorKeyOf`
    dans `Planning Projet/assets/js/services/syntheseTaskModel.js:164-190`.
  - Noms de tâche et types : sans accents ni casse, espaces réduits.
- **Indices.** 0 < A < B < … < Z. Rang : "" → 0, "0" → 1, lettre → code − 63 (A = 2), autre → `null`.
  C'est la règle de `getIndiceRank` (`gestion-depenses2/assets/js/utils/planningRealisation.js:82`).
- **N°.** Texte libre de 50 caractères au plus (`MAX_CODE_LENGTH`). Un N° calculé vaut
  `start + rangNiveau × levelStep + rangZone × zoneStep`, complété par des zéros jusqu'à `digits`.
- **Textes affichés.** En français, avec les libellés exacts de la spec : « Créer depuis le planning »,
  statuts « Nouveau », « Existe », « Sans tâche », « ⚠ N° pris », « ⚠ Tâche déjà reliée »,
  « ⚠ Introuvable », bouton « Enregistrer le réglage », bouton « Créer N ».
- **Pas de nouvelle table ni de nouvelle colonne Grist.** `Projets2.Codification` (Texte) existe déjà.

## Review Focus

1. **Zone ou niveau écrit autrement** dans le planning et dans la codification : « R+1 » / « r + 1 »,
   accents, majuscules, « ZONE 1A (BAT A3, A4) » avec virgule. Ils doivent se reconnaître par
   `zoneKey` / `levelKey`. « R+1 » et « R1 » doivent rester distincts. Tests : Task 1 et Task 2.
2. **`Projets2.Codification` illisible** (JSON tapé à la main) : la fenêtre s'ouvre avec les valeurs
   par défaut, signale l'erreur et **refuse d'enregistrer** plutôt que d'écraser. Test : Task 1
   (`setServiceCodification` lève une erreur).
3. **Un document créé ailleurs entre l'ouverture et « Créer »** (autre utilisateur, autre widget) : le
   contrôle relu juste avant l'écriture le passe en « ⚠ N° pris » et rien n'est écrit. Test : Task 3.
4. **Plus de tâches que d'indices, ou tâches renommées** qui ne suivent plus le motif : l'alphabet
   continue après la suite (0, A, B, puis C), et un étage sans tâche trouvée donne « Sans tâche ».
   Tests : Task 1 et Task 3.
5. **Dates Grist en secondes ou en ISO** pour `DateDiffusion` et `Date_Realise` : la synchronisation
   n'écrit qu'une fois et ne réécrit pas la même valeur à chaque passage. Test : Task 2.

## Carte des fichiers

| Fichier | Rôle |
|---|---|
| `shared/document-codification-core.js` (créé) | Codification : clés, enveloppe JSON par service, valeurs par défaut, nom, N°, indices, registre |
| `shared/synthese-task-link-core.js` (créé) | Tâches Synthèse : étages, motifs, tâches d'un document, réalisation d'une tâche reliée, suivi d'un changement de N° |
| `shared/synthese-document-plan-core.js` (créé) | Aperçu (lignes + statuts) et actions d'écriture |
| `shared/synthese-document-plan-dialog.js` (créé) | Fenêtre : lecture Grist, affichage, saisie, écriture |
| `shared/synthese-document-plan-dialog.css` (créé) | Style de la fenêtre |
| `shared/tests/document-codification-core.test.cjs`, `synthese-task-link-core.test.cjs`, `synthese-document-plan-core.test.cjs`, `synthese-document-plan-dialog.test.cjs` (créés) | Tests |
| `ListeDePlan/index.html`, `ListeDePlan/script.js` ou `AjouterDocuments.js` | Bouton + chargement des scripts |
| `ListeDePlan/affichage.js` | Synchronisation des tâches reliées, suivi du changement de N°, garde de la synchronisation des textes |
| `ListeDePlan/contextMenu.js` | Garde de la suppression en cascade |
| `Reference2/index.html`, `Reference2/js/legacy.js` | Option « Créer depuis le planning » + garde `findPlanningIndex` |
| `Planning Projet/assets/js/services/planningSyncCoordinator.js` | Synchronisation des tâches reliées |
| `Planning Projet/assets/js/services/syntheseTaskModel.js`, `ui/syntheseTaskTable.js`, CSS Synthèse | Coche « ✓ » sur l'indice |

---

### Task 1 : Noyau de codification

**Files :**
- Create : `shared/document-codification-core.js` (UMD, sur le modèle de `shared/document-types-core.js` ;
  global `GristDocumentCodification`)
- Test : `shared/tests/document-codification-core.test.cjs`

**Interfaces :**
- Produces (toutes pures, aucune ne modifie ses arguments) :
  - `zoneKey(value) -> string` et `levelKey(value) -> string`
  - `foldText(value) -> string` (sans accents, minuscules, espaces réduits, bords retirés)
  - `isCodificationService(service) -> boolean` (vrai pour « Synthese », « Synthèse », « SYNTHESE »)
  - `getServiceCodification(raw, service) -> { config: object|null, invalid: boolean }`
  - `setServiceCodification(raw, service, config) -> string` (JSON). Lève
    `Error("Codification illisible dans Projets2 : corrigez ou videz la cellule.")` si `raw` non vide
    est illisible.
  - `proposeZoneCode(zoneName) -> string`
  - `createDefaultCodification({ zones: string[], levels: string[], taskPatterns: string[] }) -> config`
  - `completeCodification(config, { zones: string[], levels: string[] }) -> config`
  - `formatDocumentName(config, { zone, level, type, number }) -> string`
  - `computeDocumentNumber(config, { zone, level, type }) -> string`
  - `findTypeConfig(config, type) -> object|null`
  - `indiceRank(value) -> number|null`, `indiceAfter(value) -> string` ("Z" → ""),
    `proposeIndices(sequence: string[], count: number) -> string[]`,
    `raiseIndicesAfter(indices: (string|null)[], index: number) -> (string|null)[]`,
    `indiceChoicesAfter(previous: string) -> string[]`
  - `findRegisteredDocument(config, { zone, level, type }) -> { number }|null`,
    `registerDocuments(config, entries: {zone, level, type, number}[]) -> config`,
    `renameRegisteredNumber(config, { oldNumber, newNumber }) -> config`,
    `pruneRegistry(config, existingNumbers: Set<string>) -> config`

La forme de `config` est celle de la spec, §5.1. Chaque type ajoute `selected: boolean`, qui retient
les types cochés d'une ouverture à l'autre (mon choix).

- [ ] **Step 1 : écrire les tests qui échouent**

```js
const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("../document-codification-core.js");

const HTD = {
  separator: "-", empty: "-",
  segments: [{ kind: "text", value: "HTD" }, { kind: "text", value: "PET" }, { kind: "zone" },
    { kind: "level" }, { kind: "text", value: "SYT" }, { kind: "text", value: "EXE" }, { kind: "type" }],
  zones: [{ name: "ZONE 1A (BAT A3, A4)", code: "Z1A" }, { name: "ZONE 2A (BAT C)", code: "Z2A" }],
  levels: [{ name: "RDB", code: "RCB" }, { name: "RDH", code: "RCH" }, { name: "R01", code: "R+1" }],
  manualFloors: [], documents: [],
  types: [{ type: "PLAN DE RESEAUX", code: "RSX", selected: true, start: 3000, levelStep: 100, zoneStep: 1,
    digits: 0, task: "PLAN DE SYNTHESE RESEAUX NIV {E}", indices: ["0", "A", "B"], emitters: [] }],
};

test("clés : R+1 ≠ R1, accents et casse ignorés, Sans zone vide", () => {
  assert.equal(c.levelKey("R+1"), c.levelKey("r + 1"));
  assert.notEqual(c.levelKey("R+1"), c.levelKey("R1"));
  assert.equal(c.levelKey("R-1"), "rm1");
  assert.equal(c.zoneKey("ZONE 1A (BAT A3, A4)"), c.zoneKey("zone 1a bat a3 a4"));
  assert.equal(c.zoneKey("Sans zone"), "");
});

test("nom hôtel-Dieu : HTD-PET-Z1A-R+1-SYT-EXE-RSX", () => {
  assert.equal(c.formatDocumentName(HTD, { zone: "zone 1a (bat a3, a4)", level: "R01", type: "Plan de réseaux" }),
    "HTD-PET-Z1A-R+1-SYT-EXE-RSX");
});

test("valeur vide → marque « - »", () => {
  assert.equal(c.formatDocumentName(HTD, { zone: "", level: "", type: "PLAN DE RESEAUX" }), "HTD-PET-----SYT-EXE-RSX");
});

test("N° : départ + rang niveau × pas + rang zone × pas, zéros à gauche", () => {
  assert.equal(c.computeDocumentNumber(HTD, { zone: "ZONE 1A (BAT A3, A4)", level: "R01", type: "PLAN DE RESEAUX" }), "3200");
  assert.equal(c.computeDocumentNumber(HTD, { zone: "ZONE 2A (BAT C)", level: "RDB", type: "PLAN DE RESEAUX" }), "3001");
  const padded = { ...HTD, types: [{ ...HTD.types[0], start: 0, levelStep: 100, zoneStep: 0, digits: 4 }] };
  assert.equal(c.computeDocumentNumber(padded, { zone: "ZONE 2A (BAT C)", level: "RDH", type: "PLAN DE RESEAUX" }), "0100");
});

test("codes de zone proposés", () => {
  assert.equal(c.proposeZoneCode("ZONE 1A (BAT A3, A4)"), "Z1A");
  assert.equal(c.proposeZoneCode("Zone 3B (BAT B2-B3)"), "Z3B");
  assert.equal(c.proposeZoneCode("PARKING NORD"), "PARKINGNORD");
});

test("défauts : 4 types de base, tâche trouvée seulement si le motif existe", () => {
  const d = c.createDefaultCodification({ zones: ["ZONE 1A (BAT A3, A4)"], levels: ["RDB"],
    taskPatterns: ["PLAN DE SYNTHESE RESEAUX NIV {E}"] });
  assert.deepEqual(d.types.map((t) => [t.type, t.code, t.start, t.task, t.selected]), [
    ["PLAN DE RESEAUX", "RSX", 1000, "PLAN DE SYNTHESE RESEAUX NIV {E}", true],
    ["PLAN DE RESERVATIONS", "RES", 2000, "", false],
    ["PLAN DE TERMINAUX", "TER", 3000, "", false],
    ["FONDS DE PLAN", "FDP", 4000, "", false],
  ]);
  assert.deepEqual(d.segments, [{ kind: "zone" }, { kind: "level" }, { kind: "type" }]);
  assert.deepEqual(d.zones, [{ name: "ZONE 1A (BAT A3, A4)", code: "Z1A" }]);
  assert.deepEqual(d.levels, [{ name: "RDB", code: "RDB" }]);
});

test("compléter : les manquants à la fin, l'ordre existant gardé", () => {
  const done = c.completeCodification(HTD, { zones: ["ZONE 2A (BAT C)", "ZONE 3A (BAT B3)"], levels: ["R02", "r01"] });
  assert.deepEqual(done.zones.map((z) => z.code), ["Z1A", "Z2A", "Z3A"]);
  assert.deepEqual(done.levels.map((l) => l.name), ["RDB", "RDH", "R01", "R02"]);
  assert.equal(HTD.zones.length, 2);
});

test("enveloppe : autres services et clés inconnues gardés", () => {
  const raw = JSON.stringify({ v: 1, futur: 1, services: { Structure: { a: 1 } } });
  const out = JSON.parse(c.setServiceCodification(raw, "Synthèse", HTD));
  assert.deepEqual(out.services.Structure, { a: 1 });
  assert.equal(out.futur, 1);
  assert.deepEqual(c.getServiceCodification(JSON.stringify(out), "SYNTHESE"), { config: HTD, invalid: false });
  assert.deepEqual(c.getServiceCodification("", "Synthese"), { config: null, invalid: false });
});

test("JSON illisible : lu comme invalide, enregistrement refusé", () => {
  assert.deepEqual(c.getServiceCodification("{oups", "Synthese"), { config: null, invalid: true });
  assert.throws(() => c.setServiceCodification("{oups", "Synthese", HTD), /Codification illisible/);
});

test("indices : rang, suite prolongée, montée après une modification", () => {
  assert.deepEqual(["", "0", "A", "Z", "AA"].map(c.indiceRank), [0, 1, 2, 27, null]);
  assert.deepEqual(c.proposeIndices(["0", "A", "B"], 4), ["0", "A", "B", "C"]);
  assert.deepEqual(c.proposeIndices(["0", "A", "B"], 2), ["0", "A"]);
  assert.deepEqual(c.raiseIndicesAfter(["0", "B", "B"], 1), ["0", "B", "C"]);
  assert.deepEqual(c.raiseIndicesAfter(["0", null, "A"], 0), ["0", null, "A"]);
  assert.deepEqual(c.indiceChoicesAfter("X"), ["Y", "Z"]);
  assert.equal(c.indiceAfter("Z"), "");
});

test("registre : retrouver, ajouter, renommer, élaguer", () => {
  let cfg = c.registerDocuments(HTD, [{ zone: "ZONE 1A (BAT A3, A4)", level: "R01", type: "PLAN DE RESEAUX", number: "3200" }]);
  assert.deepEqual(c.findRegisteredDocument(cfg, { zone: "zone 1a bat a3 a4", level: "r01", type: "plan de reseaux" }), { number: "3200" });
  cfg = c.renameRegisteredNumber(cfg, { oldNumber: "3200", newNumber: "3210" });
  assert.equal(cfg.documents[0].number, "3210");
  assert.equal(c.pruneRegistry(cfg, new Set(["9999"])).documents.length, 0);
});
```

- [ ] **Step 2 : lancer les tests et vérifier qu'ils échouent**

Run : `node --test shared/tests/document-codification-core.test.cjs`
Expected : échec, « Cannot find module '../document-codification-core.js' ».

- [ ] **Step 3 : écrire `shared/document-codification-core.js`**

- Structure UMD identique à celle de `document-types-core.js`.
- Le module lit `root.GristDocumentTypes` s'il est présent, sinon `require("./document-types-core.js")`,
  pour la liste des types de base de la Synthèse.
- Codes par défaut : PLAN DE RESEAUX → RSX, PLAN DE RESERVATIONS → RES, PLAN DE TERMINAUX → TER,
  FONDS DE PLAN → FDP.
- Départs par défaut : 1000 × (rang + 1).
- Motifs de tâche par défaut :

  | Type | Motif |
  |---|---|
  | PLAN DE RESEAUX | « PLAN DE SYNTHESE RESEAUX NIV {E} » |
  | PLAN DE RESERVATIONS | « PLAN DE SYNTHESE RESERVATIONS NIV {E} » |

  Un motif n'est retenu que s'il figure dans `taskPatterns` (comparaison `foldText`). Sinon `task`
  vaut "", et `selected` est vrai seulement quand `task` est non vide.
- Valeurs par défaut des autres champs : `indices` `["0","A","B"]`, `levelStep` 100, `zoneStep` 1,
  `digits` 0, `emitters` `[]`.
- `proposeZoneCode` : « Z » suivi du premier mot après « ZONE » (insensible à la casse), sinon le nom
  sans espaces.

- [ ] **Step 4 : relancer les tests**

Run : `node --test shared/tests/document-codification-core.test.cjs`
Expected : tous PASS.

- [ ] **Step 5 : point d'arrêt.** Pas de commit. Vérifier que `shared/*` est resté en LF (0 CR).

---

### Task 2 : Noyau du lien tâches ↔ documents

**Files :**
- Create : `shared/synthese-task-link-core.js` (UMD ; global `GristSyntheseTaskLink`). Il utilise
  `zoneKey`, `levelKey`, `foldText` et `indiceRank` de la Task 1 (`root.GristDocumentCodification`
  ou `require`).
- Test : `shared/tests/synthese-task-link-core.test.cjs`

**Interfaces :**
- Consumes : Task 1 (`zoneKey`, `levelKey`, `foldText`).
- Produces (lignes = objets de colonnes Grist, avec `id`) :
  - `isSyntheseTaskRow(row) -> boolean` : `Service` replié = « synthese », `Type_doc` vide, `Taches`
    non vide, `Etage` faux. La règle est celle de `isSynthesePlanningTask` dans
    `ListeDePlan/affichage.js:912`.
  - `readFloors(planningRows, project) -> { zone: string, level: string }[]` : lignes `Etage` vrai du
    projet en Synthèse ; niveau = `Taches`. Sans doublon (clés), dans l'ordre des lignes.
  - `listTaskPatterns(planningRows, project) -> string[]` : pour chaque tâche Synthèse dont le nom
    contient son `Groupe` (comparaison `foldText`), le nom où ce `Groupe` est remplacé par « {E} ».
    Doublons retirés par `foldText`, le premier gardé ; triés (`localeCompare` « fr »).
  - `findDocumentTasks(planningRows, { project, zone, level, pattern }) -> row[]`. L'ordre est donné
    par la clé `[Ordre du cycle racine ?? ∞, id du cycle racine, Ordre de la tâche ?? ∞, id]`. Le cycle
    racine s'obtient en remontant `Parent` (texte = id) tant que la ligne parente a la Nature Cycle ou
    Sous-groupe. Une tâche sans cycle passe en dernier.
  - `computeLinkedTaskUpdate(taskRow, documentRows) -> object|null`. `documentRows` contient les
    lignes de la liste de plans du même projet ; l'appelant filtre le projet. La fonction garde
    `Service` Synthèse.
  - `toIsoDate(value) -> string` : nombre de secondes Grist, chaîne ISO, `Date` → « AAAA-MM-JJ », ou "".
  - `buildTaskNumberRenameAction(planningRows, { project, oldNumber, newNumber }) -> action|null` :
    un `BulkUpdateRecord` « Planning_Projet » sur `ID2`.

- [ ] **Step 1 : écrire les tests qui échouent**

```js
const test = require("node:test");
const assert = require("node:assert/strict");
const link = require("../synthese-task-link-core.js");

const P = "HOTEL DIEU", Z = "ZONE 1A (BAT A3, A4)";
const row = (id, o) => ({ id, NomProjet: P, Service: "Synthese", Zone: Z, Type_doc: "", Etage: false, Ordre: null, Parent: "", Nature: "", ID2: "", Indice: "", Realise: 0, Date_Realise: null, ...o });
const planning = [
  row(1, { Taches: "R01", Etage: true }),
  row(2, { Taches: "CYCLE 1", Nature: "Cycle", Groupe: "R01" }),
  row(3, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Parent: "2" }),
  row(4, { Taches: "CYCLE 2", Nature: "Cycle", Groupe: "R01" }),
  row(5, { Taches: "PLAN SYT CYCLE 2", Nature: "Sous-groupe", Groupe: "R01", Parent: "4" }),
  row(6, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Parent: "5" }),
  row(7, { Taches: "Plan de synthèse réseaux niv r01", Groupe: "r01", Parent: "" }),
  row(8, { Taches: "PLAN DE SYNTHESE RESEAUX NIV R01", Groupe: "R01", Service: "Structure" }),
  row(9, { Taches: "HTD-PET-Z1A-R+1-SYT-EXE-RSX", Type_doc: "PLAN DE RESEAUX", ID2: "3200" }),
];

test("étages et motifs", () => {
  assert.deepEqual(link.readFloors(planning, P), [{ zone: Z, level: "R01" }]);
  assert.deepEqual(link.listTaskPatterns(planning, P), ["PLAN DE SYNTHESE RESEAUX NIV {E}"]);
});

test("tâches d'un document : ordre des cycles, hors cycle à la fin, autres services et miroirs exclus", () => {
  const tasks = link.findDocumentTasks(planning, { project: P, zone: "zone 1a bat a3 a4", level: "R01", pattern: "PLAN DE SYNTHESE RESEAUX NIV {E}" });
  assert.deepEqual(tasks.map((t) => t.id), [3, 6, 7]);
});

test("Ordre du cycle prime sur l'id", () => {
  const swapped = planning.map((r) => (r.id === 2 ? { ...r, Ordre: 2 } : r.id === 4 ? { ...r, Ordre: 1 } : r));
  assert.deepEqual(link.findDocumentTasks(swapped, { project: P, zone: Z, level: "R01", pattern: "PLAN DE SYNTHESE RESEAUX NIV {E}" }).map((t) => t.id), [6, 3, 7]);
});

const doc = (Indice, DateDiffusion, o) => ({ Nom_projet: P, Service: "Synthese", NumeroDocument: "3200", Indice, DateDiffusion, ...o });
const linked = row(3, { Taches: "X", ID2: "3200", Indice: "A" });

test("indice diffusé → 100 et la première date ; secondes Grist acceptées", () => {
  assert.deepEqual(link.computeLinkedTaskUpdate(linked, [doc("A", 1797379200), doc("A", "2026-12-20"), doc("0", "2026-12-01")]),
    { Realise: 100, Date_Realise: "2026-12-16" });
});

test("déjà à jour (date stockée en secondes) → rien", () => {
  assert.equal(link.computeLinkedTaskUpdate({ ...linked, Realise: 100, Date_Realise: 1797379200 }, [doc("a", "2026-12-16")]), null);
});

test("diffusion supprimée → retour à 0 ; jamais diffusée et à 0 → rien", () => {
  assert.deepEqual(link.computeLinkedTaskUpdate({ ...linked, Realise: 100, Date_Realise: "2026-12-16" }, []), { Realise: 0, Date_Realise: null });
  assert.equal(link.computeLinkedTaskUpdate(linked, [doc("A", null), doc("A", "2026-12-16", { Service: "Structure" })]), null);
});

test("tâche non reliée ou ligne miroir → null", () => {
  assert.equal(link.computeLinkedTaskUpdate(row(3, { Taches: "X" }), [doc("A", "2026-12-16")]), null);
  assert.equal(link.computeLinkedTaskUpdate(planning[8], [doc("A", "2026-12-16")]), null);
});

test("changement de N° : seules les tâches Synthèse du projet qui portaient l'ancien N°", () => {
  const rows = [row(3, { Taches: "A", ID2: "3200" }), row(4, { Taches: "B", ID2: "3200", NomProjet: "AUTRE" }), planning[8]];
  assert.deepEqual(link.buildTaskNumberRenameAction(rows, { project: P, oldNumber: "3200", newNumber: "3210" }),
    ["BulkUpdateRecord", "Planning_Projet", [3], { ID2: ["3210"] }]);
  assert.equal(link.buildTaskNumberRenameAction(rows, { project: P, oldNumber: "9", newNumber: "10" }), null);
});
```

`1797379200` correspond au 16/12/2026 à 00:00 UTC (vérifié).

- [ ] **Step 2 : vérifier l'échec**

Run : `node --test shared/tests/synthese-task-link-core.test.cjs`
Expected : échec, module introuvable.

- [ ] **Step 3 : écrire `shared/synthese-task-link-core.js`**

Les signatures sont celles ci-dessus. Règles de comparaison :

- Projet : texte rogné.
- N° : `foldText`.
- Indice : en majuscules.
- `toIsoDate(nombre)` : le nombre est en secondes, au jour UTC.

- [ ] **Step 4 : relancer les tests**

Run : `node --test shared/tests/synthese-task-link-core.test.cjs`
Expected : tous PASS.

- [ ] **Step 5 : point d'arrêt** (pas de commit, fichiers en LF).

---

### Task 3 : Aperçu et actions d'écriture

**Files :**
- Create : `shared/synthese-document-plan-core.js` (UMD ; global `GristSyntheseDocumentPlan`)
- Test : `shared/tests/synthese-document-plan-core.test.cjs`

**Interfaces :**
- Consumes : Task 1 (`computeDocumentNumber`, `formatDocumentName`, `findTypeConfig`,
  `proposeIndices`, `findRegisteredDocument`, `registerDocuments`, `setServiceCodification`) et Task 2
  (`findDocumentTasks`, `isSyntheseTaskRow`).
- Produces :
  - `buildPreview({ project, config, floors, planningRows, documentRows, overrides }) -> PreviewRow[]`
    - `floors` : `{ zone, level, manual: boolean, selected: boolean }[]`.
    - `documentRows` : lignes de la liste de plans du projet, service Synthèse.
    - `overrides` : `Map<rowKey, { number?, name?, selected?, indices?: (string|null)[] }>`.
  - `PreviewRow` :
    `{ key, zone, level, type, number, name, manual, status, selected, emitters: string[], tasks: { id, cycleLabel, indice: string|null, linkedTo: string }[] }`.
    - `key` : `zoneKey|levelKey|foldText(type)`.
    - `status` : `"new" | "exists" | "no-task" | "number-taken" | "task-linked" | "missing"`.
    - `selected` vaut faux par défaut pour `missing`.
  - `canCreate(rows) -> { ok: boolean, blocking: PreviewRow[] }` : refus si une ligne cochée a le
    statut `number-taken`.
  - `buildCreationActions({ project, service, rows, config, rawCodification, projets2RowIds, planningTable, documentRows, defaultDate }) -> { actions: any[], counts: { documents, references, tasks } }`

**Règles** (spec, §6.3 et §7 à §8) :

- **Statuts.**
  - `exists` : entrée de registre trouvée et N° présent dans `documentRows`.
  - `missing` : entrée de registre trouvée, mais N° absent de `documentRows`.
  - `number-taken` : N° proposé déjà porté par une ligne de `documentRows` hors registre (tout type
    confondu), ou par une autre ligne cochée de l'aperçu.
  - `no-task` : aucune tâche trouvée, ou le type n'a pas de `task`.
  - `task-linked` : une tâche trouvée porte un `ID2` d'un **autre** document existant dans
    `documentRows`. Un `ID2` inconnu compte comme vide.
  - `new` : tous les autres cas.
- **Indices proposés.** Pour une ligne `exists`, les indices des tâches sont repris de leurs lignes.
  Sinon, c'est `proposeIndices(type.indices, tasks.length)`. Une tâche `linkedTo` un autre N° reçoit
  `indice: null` tant que l'utilisateur ne la relie pas ; `overrides.indices` fait foi.
- **Ordre des actions** (une seule liste, pour un seul `applyUserActions`) :
  1. `Projets2` : `UpdateRecord` si un seul id, sinon `BulkUpdateRecord` sur
     `projets2RowIds`, champ `Codification` =
     `setServiceCodification(rawCodification, service, registerDocuments(config, créés))`.
  2. `BulkAddRecord` sur `ListePlan_NDC_COF`, champs `Nom_projet`, `NumeroDocument`, `Type_document`,
     `Zone`, `Designation`, `Service`, pour les lignes cochées `new`, `no-task` et `missing`.
  3. Planning :
     - un `AddRecord` d'ancre de zone par zone absente de `planningTable` (mêmes champs que
       `buildPlanningZoneAnchorFields`, `ListeDePlan/AjouterDocuments.js:847-874`) ;
     - un `BulkAddRecord` des lignes miroir (mêmes champs que `buildPlanningDocumentAddFields`,
       `:940-960`, sans `Groupe` pour un type non COFFRAGE).

     Comme à l'origine, un champ n'est écrit que si la colonne existe dans `planningTable`.
  4. `BulkAddRecord` sur `References2`, une ligne par document créé × donnée d'entrée. Valeurs :
     `Reference` « _ », `Indice` « - », `Recu` `defaultDate`, `DescriptionObservations`
     « EN ATTENTE », `DateLimite` `defaultDate`, plus `NomProjet`, `NomDocument`, `NumeroDocument`,
     `Type_document`, `Zone`, `Emetteur`, `Service`.
  5. `BulkUpdateRecord` sur `Planning_Projet`, champs `ID2` et `Indice`, pour les tâches dont la
     valeur change. Une tâche passée « non reliée » qui portait ce N° reçoit `""` / `""`.

  Une liste vide ne produit pas d'action.

- [ ] **Step 1 : écrire les tests qui échouent.** Ils réutilisent `HTD` (Task 1) et le jeu `planning`
  (Task 2), recopiés dans le fichier.

```js
test("étage du planning avec 2 tâches → Nouveau, N° et nom codifiés, indices 0 et A", () => {
  const [r] = plan.buildPreview({ project: P, config: HTD, floors: [{ zone: Z, level: "R01", manual: false, selected: true }],
    planningRows: planning.slice(0, 6), documentRows: [], overrides: new Map() });
  assert.equal(r.status, "new");
  assert.equal(r.number, "3200");
  assert.equal(r.name, "HTD-PET-Z1A-R+1-SYT-EXE-RSX");
  assert.deepEqual(r.tasks.map((t) => [t.id, t.indice]), [[3, "0"], [6, "A"]]);
});

test("étage ajouté à la main → Sans tâche", () => { /* floors: [{ zone: Z, level: "R05", manual: true, selected: true }] → status "no-task", tasks [] */ });

test("N° déjà pris par un autre type → ⚠ N° pris, création refusée", () => {
  const rows = plan.buildPreview({ /* … */ documentRows: [{ NumeroDocument: "3200", Type_document: "PLAN DE RESERVATIONS", Service: "Synthese", Nom_projet: P }] });
  assert.equal(rows[0].status, "number-taken");
  assert.equal(plan.canCreate(rows).ok, false);
});

test("registre : document retrouvé malgré un nouveau départ → Existe ; N° disparu → Introuvable décoché", () => {
  // config avec documents: [{ zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3200" }] et start 5000
  // documentRows contient 3200 → status "exists", number "3200"
  // documentRows vide → status "missing", selected false
});

test("ID2 inconnu = vide ; ID2 d'un autre document existant → ⚠ Tâche déjà reliée", () => { /* … */ });

test("surcharge N° saisi → utilisé, et doublon entre deux lignes cochées détecté", () => { /* … */ });

test("plus de tâches que d'indices → l'alphabet continue", () => { /* 4 tâches, indices ["0","A","B"] → ["0","A","B","C"] */ });

test("actions : un seul lot, dans l'ordre Projets2, ListePlan, ancre, miroirs, References2, tâches", () => {
  const { actions, counts } = plan.buildCreationActions({ project: P, service: "Synthese", rows: preview,
    config: { ...HTD, types: [{ ...HTD.types[0], emitters: ["Plan d’exécution CVC", "Plan d’exécution ELE"] }] },
    rawCodification: "", projets2RowIds: [7, 8], planningTable: planningTableColumns, documentRows: [], defaultDate: "1900-01-01" });
  assert.deepEqual(actions.map((a) => [a[0], a[1]]), [
    ["BulkUpdateRecord", "Projets2"], ["BulkAddRecord", "ListePlan_NDC_COF"], ["AddRecord", "Planning_Projet"],
    ["BulkAddRecord", "Planning_Projet"], ["BulkAddRecord", "References2"], ["BulkUpdateRecord", "Planning_Projet"],
  ]);
  assert.deepEqual(counts, { documents: 1, references: 2, tasks: 2 });
  assert.deepEqual(JSON.parse(actions[0][3].Codification[0]).services.Synthese.documents,
    [{ zone: Z, level: "R01", type: "PLAN DE RESEAUX", number: "3200" }]);
});
```

Les tests marqués `/* … */` sont à écrire en entier, avec les valeurs indiquées en commentaire. Ces
valeurs sont les assertions attendues. `planningTableColumns` est une table Grist en colonnes
(`{ id: [...], NomProjet: [...], Zone: [...], Service: [...], … }`) sans ancre pour la zone Z.

- [ ] **Step 2 : vérifier l'échec**

Run : `node --test shared/tests/synthese-document-plan-core.test.cjs`
Expected : échec, module introuvable.

- [ ] **Step 3 : écrire `shared/synthese-document-plan-core.js`** selon les règles ci-dessus.

- [ ] **Step 4 : relancer les tests**

Run : `node --test shared/tests/synthese-document-plan-core.test.cjs`
Expected : tous PASS.

- [ ] **Step 5 : point d'arrêt.**

---

### Task 4 : La fenêtre partagée

**Files :**
- Create : `shared/synthese-document-plan-dialog.js` (navigateur ; global `GristSyntheseDocumentPlanDialog`)
- Create : `shared/synthese-document-plan-dialog.css`
- Test : `shared/tests/synthese-document-plan-dialog.test.cjs` (fonctions d'état seulement)

**Interfaces :**
- Consumes : Tasks 1 à 3, `window.GristServiceContext` (`getService()`, `canEdit()`,
  `getCurrentProject()`, `fetchProjectZones()`, `onServiceChange(listener)`, `subscribe(listener)`) et
  `grist.docApi` (`fetchTable`, `applyUserActions`).
- Produces :
  - `GristSyntheseDocumentPlanDialog.open({ project: string }) -> Promise<void>`
  - `GristSyntheseDocumentPlanDialog.isAvailable() -> boolean` : `isCodificationService(GristServiceContext.getService())`.
  - Fonctions d'état pures, exportées pour Node (`module.exports`) :
    - `moveSegment(config, from, to) -> config`
    - `addSegment(config, kind, value?) -> config`
    - `removeSegment(config, index) -> config`
    - `addManualFloor(config, { zone, level }) -> config` : ajoute aussi le niveau à `levels`, avec
      code = nom, s'il manque.
    - `setTaskIndice(overrides, rowKey, taskIndex, indice, currentIndices) -> overrides` : applique
      `raiseIndicesAfter`.

**Lecture à l'ouverture**, en parallèle :

| Donnée | Source |
|---|---|
| Planning | `fetchTable("Planning_Projet")` |
| Liste de plans | `fetchTable("ListePlan_NDC_COF")` |
| Données d'entrée | `fetchTable("References2")`, pour les émetteurs déjà utilisés dans le projet |
| Émetteurs | `fetchTable("Emetteurs")`, colonne `Emetteurs` |
| Réglages | `fetchTable("Projets2")`, colonne `Codification`, lignes dont l'`id` ∈ `project.ids` ∪ {`project.id`} de `getCurrentProject()` |
| Zones | `fetchProjectZones()` |

Le contexte partagé filtre déjà ces lectures par projet et par service. Filtrer en plus par projet
sur `NomProjet` / `Nom_projet`, comme `fetchEmittersData` (`ListeDePlan/AjouterDocuments.js:634`).

**Calcul du réglage de départ :**

- Réglage lu par `getServiceCodification`, sinon `createDefaultCodification(...)`.
- Puis `completeCodification` avec les zones du projet et les niveaux des étages (`readFloors`).
- Puis `pruneRegistry` avec les N° présents dans la liste de plans.

**Si le réglage est `invalid`** : un bandeau « Codification illisible dans Projets2 : corrigez ou videz
la cellule. », et les boutons d'écriture désactivés.

**Affichage**

- Une `<dialog>` créée par le script, avec les sections ① à ④ de la maquette de la spec (§6.2) et les
  libellés exacts.
- Chaque changement recalcule `buildPreview` et redessine la section ④. Pour l'hôtel-Dieu, cela fait
  environ 150 lignes : un redessin complet suffit.
- Section ③ : les étages du planning sont cochés au départ, et ceux de `manualFloors` portent « ✎ ».

**Écriture**

- « Enregistrer le réglage » : seulement l'action `Projets2` (étape 1 de la Task 3).
- « Créer N » :
  1. `canCreate`, puis confirmation `window.confirm` avec le texte « N documents, M données d'entrée,
     T tâches reliées. Créer ? ».
  2. Relire `ListePlan_NDC_COF` et `Planning_Projet`, puis recalculer `buildPreview`. Si
     `canCreate` refuse alors, afficher les lignes en « ⚠ N° pris » et ne rien écrire.
  3. `applyUserActions(actions)` en un appel, puis fermer la fenêtre.

  Les relais `ListePlan_Sync` et des données d'entrée se déclenchent seuls : ils enveloppent
  `applyUserActions`.
- Toute erreur s'affiche dans la fenêtre, et rien n'est fermé.

**Fermeture sans écrire** si le service n'est plus Synthèse (`onServiceChange`) ou si le projet change
(`subscribe`).

**CSS** : classes préfixées `sdp-`. Reprendre les couleurs et boutons des fenêtres « Ajouter
documents » existantes (`ListeDePlan/AjouterDocuments` et `.lp-*` de `ListeDePlan/style.css`), sans
couleur nouvelle.

- [ ] **Step 1 : écrire les tests des fonctions d'état**

```js
const d = require("../synthese-document-plan-dialog.js");
test("déplacer un morceau", () => { assert.deepEqual(d.moveSegment(HTD, 2, 0).segments.slice(0, 3).map((s) => s.kind), ["zone", "text", "text"]); });
test("ajouter un étage à la main ajoute le niveau s'il manque", () => {
  const cfg = d.addManualFloor(HTD, { zone: Z, level: "R05" });
  assert.deepEqual(cfg.manualFloors, [{ zone: Z, level: "R05" }]);
  assert.deepEqual(cfg.levels.at(-1), { name: "R05", code: "R05" });
});
test("mettre B au cycle 2 monte le cycle 3 à C", () => {
  const o = d.setTaskIndice(new Map(), "k", 1, "B", ["0", "A", "B"]);
  assert.deepEqual(o.get("k").indices, ["0", "B", "C"]);
});
```

Le fichier doit pouvoir se charger dans Node sans DOM : l'interface ne se construit qu'à l'appel de
`open`.

- [ ] **Step 2 : vérifier l'échec**

Run : `node --test shared/tests/synthese-document-plan-dialog.test.cjs`
Expected : échec, module introuvable.

- [ ] **Step 3 : écrire le module et le CSS.**

- [ ] **Step 4 : relancer les tests**

Run : `node --test shared/tests/synthese-document-plan-dialog.test.cjs`
Expected : PASS.

- [ ] **Step 5 : rendu réel.** Ouvrir la fenêtre dans Chrome sans interface. Utiliser un `grist`
  factice qui sert les tables du projet HOTEL DIEU, tirées des exports
  `C:\Users\timothe.petitjean\Downloads\BaseDRTO-Planning_Projet (12).csv` et `BaseDRTO-ListePlan_NDC_COF (2).csv`
  (tables Synthèse vidées). Méthode : mémoire « Headless Chrome preview ».

  Vérifier sur une capture :
  - les sections ① à ④ ;
  - l'exemple `HTD-PET-Z1A-R+1-SYT-EXE-RSX` une fois la codification réglée ;
  - les 6 zones et leurs étages.

- [ ] **Step 6 : point d'arrêt.**

---

### Task 5 : Entrée dans la liste de plans

**Files :**
- Modify : `ListeDePlan/index.html` (CRLF). Ajouter :
  - après `../shared/document-types-core.js` : `<script src="../shared/document-codification-core.js">`,
    `../shared/synthese-task-link-core.js` et `../shared/synthese-document-plan-core.js` ;
  - avant `AjouterDocuments.js` : `../shared/synthese-document-plan-dialog.js` ;
  - le lien CSS ;
  - le bouton `<button id="btn-creer-depuis-planning" hidden>Créer depuis le planning</button>`, juste
    après `#btn-ajouter-docs` (ligne 85).
- Modify : `ListeDePlan/AjouterDocuments.js` (LF), dans `init()`, vers la ligne 1489 :
  - brancher le clic : `GristSyntheseDocumentPlanDialog.open({ project: getSelectedProject() })` ;
  - n'afficher le bouton que si `GristSyntheseDocumentPlanDialog.isAvailable()`, à l'init et à chaque
    `GristServiceContext.onServiceChange`.

  Le mot « Créer » suffit au contexte partagé pour désactiver le bouton en lecture seule
  (`isWriteControl`, `shared/grist-service-context.js:1534`).
- Test : `ListeDePlan/tests/synthese-plan-button.test.cjs`.
  - Charger `AjouterDocuments.js` dans `vm`, comme `planning-retard-sync.test.cjs`, avec un mini-DOM.
  - Vérifier que le bouton est masqué en Structure, visible en Synthèse, et que le clic appelle `open`
    avec le projet choisi.

- [ ] **Step 1 : écrire le test qui échoue**

  Assertions : `hidden === true` quand `isAvailable()` rend faux, `false` sinon ;
  `open.calls[0][0].project === "HOTEL DIEU"`.

- [ ] **Step 2 : `node --test ListeDePlan/tests/synthese-plan-button.test.cjs`**

  Expected : FAIL.

- [ ] **Step 3 : faire les modifications ci-dessus.** Garder les fins de ligne (index.html tout en CRLF).

- [ ] **Step 4 : relancer le test**, puis toute la suite :
  `node --test ListeDePlan/tests/*.cjs ListeDePlan/tests/*.mjs`.

  Expected : PASS.

- [ ] **Step 5 : point d'arrêt.** Compter les CR d'`index.html` : 454 avant + les lignes ajoutées.

---

### Task 6 : Entrée dans Données d'entrée, et garde `findPlanningIndex`

**Files :**
- Modify : `Reference2/index.html` (CRLF). Charger les quatre scripts partagés et le CSS, comme en
  Task 5.
- Modify : `Reference2/js/legacy.js` (LF) :
  - **Option de la liste « Document : »** (vers la ligne 7998). Juste après l'option « Ajouter
    documents », ajouter une option `PLAN_CREATE_SPECIAL_VALUE`, libellé « Créer depuis le planning »,
    `dataset.referenceWriteOption = 'true'`, seulement si
    `GristSyntheseDocumentPlanDialog.isAvailable()`.
  - **Valeur spéciale.** Ajouter `const PLAN_CREATE_SPECIAL_VALUE = 'createFromPlanning';` à côté de
    `DOC_ADD_SPECIAL_VALUE` (ligne 2887). `isSpecialDocumentOptionValue` (3663) doit reconnaître les
    deux valeurs : les lignes 6123 et 8390 excluent ainsi la nouvelle option comme l'ancienne.
  - **Sélection de cette option.** Dans le gestionnaire `change` de `#secondColumnListbox`
    (5605-5612), quand la valeur est `PLAN_CREATE_SPECIAL_VALUE` :
    1. remettre `lastValidDocument`, comme aujourd'hui ;
    2. appeler `GristSyntheseDocumentPlanDialog.open({ project: <valeur de #firstColumnDropdown> })` à
       la place de `openUnifiedAddDocumentsDialog()`.
  - **`findPlanningIndex`** (1974-2013) : ignorer les lignes que `GristSyntheseTaskLink.isSyntheseTaskRow`
    reconnaît. Il faut reconstruire la ligne depuis les colonnes : `Service`, `Type_doc`, `Etage` et
    la colonne de tâche.
- Test : `Reference2/tests/synthese-plan-option.test.cjs`. Extraire les fonctions avec
  `loadLegacyFunctions` de `Reference2/tests/legacy-source.cjs`, comme
  `Reference2/tests/document-filter-dom.test.cjs` : `findPlanningIndex`,
  `isSpecialDocumentOptionValue`, et la fonction qui construit les options de la liste (vers 7998).

- [ ] **Step 1 : écrire les tests qui échouent**
  - En Synthèse, l'option est présente après « Ajouter documents » et porte
    `data-reference-write-option`. Elle est absente en Structure.
  - `isSpecialDocumentOptionValue("createFromPlanning") === true`, et l'appel avec
    `"addDocuments"` reste vrai.
  - `findPlanningIndex(table, P, "3200", "", "", "", "Synthese")` rend `-1` quand la seule ligne
    d'ID2 3200 est une tâche Synthèse.
  - Le même appel rend l'index de la ligne miroir d'ID2 3200 si elle existe (type vide demandé, mais
    ligne miroir de type vide : on garde le comportement actuel pour une ligne qui n'est pas une tâche).

- [ ] **Step 2 : vérifier l'échec.** `node --test Reference2/tests/synthese-plan-option.test.cjs` →
  FAIL.

- [ ] **Step 3 : faire les modifications.**

- [ ] **Step 4 : relancer le test et la suite de Reference2.**
  `node --test Reference2/tests/` → PASS.

- [ ] **Step 5 : point d'arrêt.** `legacy.js` doit rester à 0 CR.

---

### Task 7 : Liste de plans — synchronisation des tâches reliées, changement de N°, gardes

**Files :**
- Modify : `ListeDePlan/index.html`. `../shared/synthese-task-link-core.js` doit être chargé avant
  `affichage.js` : c'est déjà le cas après la Task 5, à vérifier.
- Modify : `ListeDePlan/affichage.js` (mixte : faire l'instantané d'abord) :
  1. **`syncPlanningProjetIndicesFromListeDePlan`**, ligne 978.
     - À la place de `if (isSynthesePlanningTask(p)) continue;` : si c'est une tâche Synthèse, appeler
       `GristSyntheseTaskLink.computeLinkedTaskUpdate(p, documentRows)`. `documentRows` contient les
       `listeRows` dont `normalizeProject(Nom_projet) === normalizeProject(p.NomProjet)`.
     - Si le résultat n'est pas nul, pousser `UpdateRecord` ; puis `continue`.
     - Sans le global (module absent) : `continue`, comme aujourd'hui.
  2. **Changement de N°**, gestionnaire `focusout` vers 1708-1814 (`cellIndex === 0`). Seulement si
     `isCodificationService(service)`.
     - **Avant l'écriture**, refuser avec `alert` et restaurer la cellule si un autre document de la
       liste de plans du même projet et du même service porte déjà ce N°, quel que soit son type :
       « Le N° … est déjà utilisé par un autre document de la Synthèse. »
     - **Dans le même `applyUserActions`**, ajouter :
       - `GristSyntheseTaskLink.buildTaskNumberRenameAction(planningRows, { project, oldNumber, newNumber })`,
         avec `planningRows` lu par `fetchTable("Planning_Projet")` ;
       - la mise à jour de `Projets2.Codification` sur les lignes du projet, avec
         `renameRegisteredNumber`, seulement si l'entrée existe.
  3. **Garde de la synchronisation des textes** (`buildDocumentTextSyncActions`, 689-752). Dans
     `matchesBaseContext`, rendre `false` si `GristSyntheseTaskLink.isSyntheseTaskRow(row)`.
- Modify : `ListeDePlan/contextMenu.js` (mixte, instantané d'abord). La fonction de correspondance
  vers 866-898 rend `false` d'emblée si `GristSyntheseTaskLink.isSyntheseTaskRow(row)`.
- Test : `ListeDePlan/tests/synthese-linked-tasks.test.cjs`. Reprendre le bac à sable `runSync` de
  `planning-retard-sync.test.cjs:56-87`, en chargeant aussi `shared/synthese-task-link-core.js` et
  `shared/document-codification-core.js` dans le contexte.

- [ ] **Step 1 : écrire les tests qui échouent**
  - **Tâche reliée, indice diffusé.** Une tâche Synthèse `{ ID2: "3200", Indice: "A", Taches: "PLAN…", Type_doc: "" }`
    et la ligne de la liste de plans `{ NumeroDocument: "3200", Indice: "A", DateDiffusion: "2026-12-16", Service: "Synthese" }`
    donnent un seul `UpdateRecord` `{ Realise: 100, Date_Realise: "2026-12-16" }`.
  - **Tâche Synthèse non reliée** : aucune action, comme aujourd'hui.
  - **Le test existant** « un indice rediffusé après la réalisation… » passe toujours.
  - **`buildDocumentTextSyncActions`** ne propose aucune mise à jour pour une tâche Synthèse
    d'ID2 3200, même avec un type vide demandé.

  Le changement de N° se vérifie au point d'arrêt sur localhost : le gestionnaire `focusout` est lié
  au DOM réel.

- [ ] **Step 2 : vérifier l'échec.** `node --test ListeDePlan/tests/synthese-linked-tasks.test.cjs` →
  FAIL.

- [ ] **Step 3 : faire les modifications**, puis restaurer les fins de ligne d'origine des deux
  fichiers mixtes.

- [ ] **Step 4 : `node --test ListeDePlan/tests/*.cjs ListeDePlan/tests/*.mjs`**

  Expected : tout PASS.

- [ ] **Step 5 : point d'arrêt.** Comparer les CR avec l'instantané : seules les lignes nouvelles
  ajoutent des CR, celles des lignes voisines.

---

### Task 8 : Planning Projet — synchronisation et coche « ✓ »

**Files :**
- Modify : `Planning Projet/assets/js/services/planningSyncCoordinator.js`.
  - Ajouter en tête `import "../../../../shared/document-codification-core.js";` puis
    `import "../../../../shared/synthese-task-link-core.js";`, et lire `globalThis.GristSyntheseTaskLink`.
    C'est la même façon de faire que `gestion-depenses2/assets/js/utils/planningRealisation.js:1-6`.
    Vérifier que les chemins relatifs sont justes depuis `services/`.
  - Dans `runPlanningDerivedSync`, **avant** le `return` anticipé sur `projectRows` vide, calculer pour
    chaque ligne de `planningRows` qui vérifie à la fois `NomProjet === selectedProject` et
    `isSyntheseTaskRow`. Calculer `computeLinkedTaskUpdate(row, listePlanRows du projet)`.
    `listePlanRows` vient du même `fetchListePlanRows()`, lu une seule fois.
  - Ajouter le résultat à `allUpdates` sous la forme `{ id, realise, dateRealise }`, déjà comprise par
    `buildPlanningComputedActions` via `syncPlanningDerivedValues`.
- Modify : `Planning Projet/assets/js/services/syntheseTaskModel.js`.
  - `readTask` (256-288) ajoute `done: Number(row?.Realise) >= 100` et
    `doneDate: parseGristDate(row?.Date_Realise)`.
  - `taskLine` (vers 1185-1210) recopie `done` et `doneDate`.
  - `NO_GROUP_FIELDS` reçoit `done: false, doneDate: null`.
- Modify : `Planning Projet/assets/js/ui/syntheseTaskTable.js`, rendu des cellules vers 683-698.
  - Pour `field === "indice"` avec `line.kind === "task" && line.done` : ajouter la classe
    `is-done`, et `title` = `Diffusé le ${formatDate(line.doneDate)}` quand `doneDate` existe.
  - `cellText` ne change pas : la saisie reste l'indice seul.
- Modify : `Planning Projet/assets/css/styles.css`, qui définit `.stt-cell`.
  - Ajouter `.stt-cell--indice.is-done::after { content: " ✓"; }`.
  - Couleur : celle du « réalisé » déjà utilisée dans la frise Structure, à reprendre telle quelle.
    Aucune couleur nouvelle.
- Tests : `Planning Projet/tests/syntheseLinkedTasks.test.mjs`.
  - `getProjectPlanningRows` ne change pas ; le test existant
    `planningSyncTaskRows.test.mjs` doit passer.
  - Construire une ligne de tableau (`buildRowModel` sur `buildSections`), en s'inspirant de
    `syntheseStoreyTable.test.mjs`.
  - Vérifier `line.done === true` pour une tâche à `Realise` 100, et la classe `is-done` avec son
    `title` dans le rendu de `createSyntheseTaskTable`.
  - Vérifier que `cellText(line, "indice")` vaut `"A"`.

- [ ] **Step 1 : écrire les tests qui échouent.** Assertions :
  - `line.done === true` ;
  - `cell.classList.contains("is-done")` ;
  - `cell.title === "Diffusé le 16/12/2026"` ;
  - `cellText(line, "indice") === "A"`.

- [ ] **Step 2 : vérifier l'échec.** `node --test "Planning Projet/tests/syntheseLinkedTasks.test.mjs"` →
  FAIL.

- [ ] **Step 3 : faire les modifications.**

- [ ] **Step 4 : toute la suite de Planning Projet.** `node --test "Planning Projet/tests/"*.test.mjs` →
  tout PASS.

  Aujourd'hui, environ 1 488 tests passent : signaler toute baisse.

- [ ] **Step 5 : point d'arrêt.** Les fichiers de `Planning Projet` doivent rester à 0 CR, sauf
  `gristService.js`, qui n'est pas touché.

---

### Task 9 : Vérification d'ensemble

- [ ] **Step 1 : toutes les suites.**

  ```
  node --test shared/tests/*.cjs
  node --test ListeDePlan/tests/*.cjs ListeDePlan/tests/*.mjs
  node --test Reference2/tests/
  node --test "Planning Projet/tests/"*.test.mjs
  ```

  Expected : tout PASS.

- [ ] **Step 2 : fins de ligne.** Pour chaque fichier modifié, comparer le nombre de CR avec
  l'instantané pris avant la Task 1.

- [ ] **Step 3 : couverture de la spec.** Reprendre §2 (objectifs) et §6 à §10 : chaque objectif doit
  correspondre à une tâche faite. Lister les écarts à l'utilisateur.

- [ ] **Step 4 : remise à l'utilisateur, sans commit.** Lui donner :
  - la liste des fichiers ;
  - les choix faits par le constructeur ;
  - un parcours de test sur localhost, sur une base où le projet HOTEL DIEU n'a que le planning :
    1. ouvrir la liste de plans en Synthèse ;
    2. « Créer depuis le planning » ;
    3. régler la codification de l'hôtel-Dieu ;
    4. ajouter R05 en zone 1A ;
    5. créer ;
    6. saisir une date de diffusion pour l'indice A de 3200 ;
    7. vérifier « A ✓ » dans Planning Projet.
