# Liens de dates entre types de document — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** en Synthèse, une date mise, changée ou supprimée sur un indice d'un document de la liste de plans est recopiée, dans les deux sens, sur le document lié de même zone, même étage, même indice ; un bouton « Paramètre » déclare les types liés.

**Architecture :** un noyau pur partagé (`shared/document-date-links-core.js`, UMD) calcule partenaires et actions depuis le registre de la codification ; un adaptateur ListeDePlan (`ListeDePlan/date-links.js`) branche ce calcul sur les écritures de date existantes et envoie les copies dans un second `applyUserActions` ; une fenêtre ListeDePlan (`ListeDePlan/date-links-dialog.js`) édite la clé `dateLinks` de la config Synthèse dans `Projets2.Codification`.

**Tech Stack :** JavaScript sans build (scripts classiques dans `ListeDePlan/index.html`, UMD pour `shared/`), Grist plugin API, tests `node:test` (Node 25).

**Spec :** `docs/superpowers/specs/2026-12-18-liens-dates-documents-design.md`

## Global Constraints

- Aucun commit, aucun `git add` : l'utilisateur teste sur localhost puis commite.
- Aucune colonne Grist nouvelle, aucune dépendance nouvelle. Stockage : clé `dateLinks` (liste de paires de noms de type) dans la config Synthèse de `Projets2.Codification`.
- Fins de ligne : `ListeDePlan/index.html` est en CRLF (nombre de CR = nombre de lignes après modification). `ListeDePlan/affichage.js` et `ListeDePlan/contextMenu.js` mélangent CRLF et LF : copier le fichier avant la première modification, puis rendre les fins de ligne avec `node .superpowers/sdd/2026-12-17-synthese-ajout-documents-fenetre/restore-endings.cjs <copie> <fichier>` ; le nombre de CR (`tr -cd '\r' < f | wc -c`) ne change que des lignes ajoutées. Nouveaux fichiers et `shared/tests/synthese-document-plan-dialog.test.cjs` en LF. Jamais `sed -i`, jamais `git stash`.
- Services autres que Synthèse : aucune différence ; aucune lecture de `Projets2` pendant une saisie de date.
- La date saisie par l'utilisateur s'écrit toujours, même si la copie échoue ou si les liens sont illisibles.
- Textes exacts : bouton « Paramètre » ; titre « Paramètres — {projet} » ; section « Liens de dates » ; aide « Une date mise sur un document est recopiée sur le document lié : même zone, même étage, même indice. » ; « + Ajouter un lien » ; « ⇄ » entre les deux listes ; « ✕ » (aria-label « Supprimer ce lien ») ; résumé « ✓ {n} paires » et « ⚠ sans document lié : {N°, N°} » ; « Recopier les {n} dates manquantes » ; « {n} indice(s) avec des dates différentes, laissés tels quels : » puis lignes « {N°} ⇄ {N°} · indice {I} : {jj/mm/aaaa} ≠ {jj/mm/aaaa} » ; « Annuler », « Enregistrer » ; raisons « Choisissez les deux types. », « Choisissez deux types différents. », « Ce lien existe déjà. » ; « Créez d'abord les documents avec « Ajouter documents ». » ; « La cellule Codification de ce projet est illisible : rien ne peut être enregistré. » ; « Lecture seule : rien ne peut être enregistré. » ; « Le réglage a été modifié ailleurs : fermez et rouvrez la fenêtre. » ; « Liens enregistrés » (+ « · {n} dates recopiées ») ; « Date recopiée sur {n} document(s) lié(s) » ; « Date supprimée aussi sur {n} document(s) lié(s) » ; suffixe « · sans document lié : {N°, N°} » (seul : « Sans document lié : {N°, N°} ») ; « Liens de dates indisponibles : date non recopiée. » ; « Date non recopiée sur le document lié : rechargez la page et recommencez. » ; « Choisissez d'abord un projet. ». Pluriel : `1 document lié` / `{n} documents liés`.
- Suites, toutes vertes à la fin de chaque tâche : `node --test shared/tests/*.test.cjs` · `node --test ListeDePlan/tests/*.test.cjs ListeDePlan/tests/*.test.mjs` · `node --test Reference2/tests/*.test.cjs` · `node --test "Planning Projet/tests/"*.test.mjs`.

## Review Focus

1. Liens illisibles ou `Projets2` inaccessible au moment d'une saisie → la date saisie s'écrit, message « Liens de dates indisponibles : date non recopiée. » (test Tâche 2).
2. Ligne du partenaire déjà supprimée ailleurs (`window.records` périmé) → le second envoi échoue, la date saisie reste écrite, message « Date non recopiée sur le document lié : … » (test Tâche 2).
3. Effacer une case déjà vide ne doit pas effacer la date du partenaire : seules les cases pour lesquelles l'écriture existante produit des actions deviennent des changements (test Tâche 2).
4. Type lié retiré de la codification → le lien reste affiché dans la fenêtre (option ajoutée à la liste), inerte à la saisie (tests Tâches 1 et 3).
5. « Toute la colonne » ou sélection Ctrl de 48 cases → une seule lecture de `Projets2` par geste, lignes indexées une fois par appel (test Tâche 2).

---

### Task 1 : noyau des liens de dates

**Files :**
- Create : `shared/document-date-links-core.js` (UMD, global `GristDocumentDateLinks`, dépend de `GristDocumentCodification` comme `shared/synthese-task-link-core.js` l. 3-13)
- Test : `shared/tests/document-date-links-core.test.cjs`

**Interfaces :**
- Consumes : `GristDocumentCodification.foldText`, `zoneKey`, `levelKey`, `setServiceCodification`, `getServiceCodification`, `registerDocuments`, `completeCodification`.
- Produces :
  - `getDateLinks(config) → Array<[string, string]>` : paires de `config.dateLinks` nettoyées (noms rognés ; paires incomplètes, de même type (`foldText`) ou en double dans un sens ou l'autre retirées).
  - `setDateLinks(config, links) → object` : copie de `config` (entrée non modifiée) avec `dateLinks = getDateLinks({ dateLinks: links })` ; liste vide → clé absente.
  - `validateDateLinks(links) → string | null` : première raison parmi « Choisissez les deux types. » (un seul côté rempli), « Choisissez deux types différents. », « Ce lien existe déjà. » ; une ligne aux deux côtés vides est ignorée.
  - `createLinkIndex(config) → { lookup(number) → { linked: boolean, partners: Array<{ number, type }>, missingTypes: string[] } }` : entrée du registre `config.documents` par `foldText(number)` ; groupes de types liés par fermeture transitive ; partenaires = autres entrées de même `zoneKey(zone)|levelKey(level)` dont le type est dans le groupe ; `missingTypes` = types du groupe (autres que le sien) sans entrée dans ce compartiment. N° absent du registre ou type non lié → `linked: false`.
  - `buildLinkedDateActions({ rows, index, changes, table, projectValue }) → { upserts, deletes, written: string[], missing: string[] }`. `rows` : `Array<{ id, number, designation, type, zone, service, indice, date }>` (lignes ListePlan du projet et du service, `date` ISO `AAAA-MM-JJ` ou null) ; `changes` : `Array<{ number, indice, date }>` (`date` null = effacement). Indices comparés rognés, espaces réduits, en majuscules. Règles de la spec « Écriture d'une date » / « Effacement » ; partenaire présent dans `changes` pour le même indice → ignoré ; doublons (N°, indice) dédoublonnés ; date déjà égale sur une seule ligne → rien. `missing` = N° sources liés avec `missingTypes` non vide ou dont un partenaire n'a aucune ligne. Lignes indexées par N° une seule fois par appel.
  - `planDateAlignment({ rows, index, table, projectValue }) → { actions, copies: number, differences: Array<{ a, b, indice, dateA, dateB }> }` : par paire non ordonnée (a < b) et indice : date d'un seul côté → copie (mêmes règles d'écriture) ; dates différentes ou plusieurs dates d'un côté → différence (dates multiples jointes par « / »), rien écrit.
  - `summarizeLink(config, [typeA, typeB]) → { pairs: number, unmatched: string[] }` : compartiments zone|niveau ayant les deux types ; N° des entrées de A ou B dont le compartiment n'a pas l'autre, triés numériquement.

- [ ] **Step 1 : tests qui échouent.** Fixture : types « PLAN DE RESEAUX », « PLAN DE RESERVATIONS », « PLAN DE TERMINAUX » ; registre `3000` RSX ZONE 1A RDB, `5000` TER ZONE 1A RDB, `3100` RSX ZONE 1A R01, `5100` TER ZONE 1A R01, `3001` RSX ZONE 2A RDB, `4000` RES ZONE 1A RDB ; `dateLinks: [["PLAN DE RESEAUX", "PLAN DE TERMINAUX"]]` ; `table = "ListePlan_NDC_COF"`, `projectValue = "HOTEL DIEU"`, service « Synthese ».
  - `getDateLinks` sur `[["PLAN DE RESEAUX","plan de terminaux "],["PLAN DE TERMINAUX","PLAN DE RESEAUX"],["X","x"],["A",""],["",""]]` → `[["PLAN DE RESEAUX","plan de terminaux"]]`.
  - `setDateLinks` garde les autres clés, ne modifie pas l'entrée ; `setDateLinks(c, [])` n'a pas de clé `dateLinks`.
  - `validateDateLinks` : `[["PLAN DE RESEAUX",""]]` → « Choisissez les deux types. » ; `[["A","a"]]` → « Choisissez deux types différents. » ; `[["A","B"],["B","A"]]` → « Ce lien existe déjà. » ; `[]` et `[["",""]]` → `null`.
  - `lookup("3000")` → partenaires `[{ number: "5000", type: "PLAN DE TERMINAUX" }]` ; `lookup("5000")` → `3000` ; `lookup("3001")` → `linked: true`, `partners: []`, `missingTypes: ["PLAN DE TERMINAUX"]` ; `lookup("4000")` et `lookup("9999")` → `linked: false` ; une entrée de zone « Zone 1A » est dans le même compartiment que « ZONE 1A ».
  - Transitif : `[[RSX, TER], [TER, RES]]` → `lookup("3000")` donne `5000` et `4000`.
  - Lien vers un type absent de `config.types` : `lookup` fonctionne quand même (le registre suffit).
  - Écriture, partenaire avec deux lignes « 0 » (ids 11, 12) → `upserts [["UpdateRecord","ListePlan_NDC_COF",11,{DateDiffusion:"2026-12-15"}]]`, `deletes [["RemoveRecord","ListePlan_NDC_COF",12]]`, `written ["5000"]`.
  - Écriture, partenaire `5000` avec seulement une ligne sans indice (id 13, désignation « HTD-PET-Z1A-RDB-SYT-EXE-TER », zone « ZONE 1A ») → `["AddRecord","ListePlan_NDC_COF",null,{NumeroDocument:"5000",Type_document:"PLAN DE TERMINAUX",Designation:"HTD-PET-Z1A-RDB-SYT-EXE-TER",Nom_projet:"HOTEL DIEU",Zone:"ZONE 1A",Indice:"A",DateDiffusion:"2026-12-15",Service:"Synthese"}]`.
  - Deux sens : un changement sur `5000` écrit sur `3000`. Prévision : changement indice « Prev 0 » met à jour la ligne partenaire d'indice « PREV 0 ».
  - Effacement : partenaire `5000` avec lignes « 0 » (id 21) et « A » (id 22) → `deletes [["RemoveRecord",…,21]]` ; partenaire avec la seule ligne « 0 » (id 21) → `upserts [["UpdateRecord",…,21,{Indice:null,DateDiffusion:null}]]`, aucun `RemoveRecord`.
  - Geste sur `3000` et `5000` au même indice → aucune action de lien. Date déjà égale → aucune action, `written []`.
  - `3001` → `missing ["3001"]`, aucune action ; `3100` dont le partenaire `5100` n'a aucune ligne → `missing ["3100"]` ; `4000` → rien, `missing []`.
  - `planDateAlignment` : `3000` « 0 » 2026-12-01 et `5000` sans « 0 » → copie (AddRecord) ; `3100` « A » 2026-12-05 et `5100` « A » 2026-12-08 → `differences [{a:"3100",b:"5100",indice:"A",dateA:"2026-12-05",dateB:"2026-12-08"}]` ; `5100` « B » 2026-12-09 et `3100` sans « B » → copie vers `3100` ; `copies: 2`.
  - `summarizeLink(config, ["PLAN DE RESEAUX","PLAN DE TERMINAUX"])` → `{ pairs: 2, unmatched: ["3001"] }`.
  - `dateLinks` survit à `setServiceCodification` + `getServiceCodification`, à `registerDocuments` et à `completeCodification`.
- [ ] **Step 2 :** `node --test shared/tests/document-date-links-core.test.cjs` → échec (module absent).
- [ ] **Step 3 : implémenter** les fonctions ci-dessus dans `shared/document-date-links-core.js`.
- [ ] **Step 4 :** le test passe, puis les quatre suites.

### Task 2 : recopie à la saisie dans la liste de plans

**Files :**
- Create : `ListeDePlan/date-links.js` (script classique, LF)
- Modify : `ListeDePlan/affichage.js` (`appliquerDateSurCellules` l. ~2061, `supprimerDatesSurCellules` l. ~2170, watcher `Projets2` l. ~20), `ListeDePlan/contextMenu.js` (suppression d'une date, l. ~1092-1135), `ListeDePlan/index.html` (CRLF)
- Test : `ListeDePlan/tests/date-links.test.cjs` (harnais vm sur le modèle de `ListeDePlan/tests/bulk-date-delete.test.cjs`)

**Interfaces :**
- Consumes : Tâche 1 (`createLinkIndex`, `buildLinkedDateActions`) ; affichage.js : `getDateCellContext(td)`, `normalizeRows`, `normalizeText`, `normalizeDocumentIdentityText`, `matchesProjectValue`, `getRecordZone`, `toGristDateValue`, `chargerProjetsMap`, `window.records` ; `GristDocumentCodification.isCodificationService`, `getServiceCodification`.
- Produces : `window.ListePlanDateLinks = { collectForCells(cells, isoDate) → Promise<null | { upserts, deletes, message }>, send(linked) → Promise<void>, toLinkRows(records, { project, projectId, service }) → rows, invalidate() → void, showMessage(text) → void }`.
  - `collectForCells` : `null` sans aucune lecture si le service des cases n'est pas Synthèse ; liens lus dans `Projets2` (ligne du projet comme `buildSyntheseNumberChangeActions`, affichage.js l. ~945) et mis en cache par `projet|service` jusqu'à `invalidate()` ; erreur de lecture → `null` après `showMessage("Liens de dates indisponibles : date non recopiée.")`. `message` suit les textes des Global Constraints.
  - `send(linked)` : un `applyUserActions` (upserts puis deletes) ; échec → `showMessage("Date non recopiée sur le document lié : rechargez la page et recommencez.")`, jamais d'exception ; succès → `showMessage(linked.message)` si non vide.
  - `showMessage` écrit dans `#dateLinksStatus` et l'efface après 6 s.

- [ ] **Step 1 : tests qui échouent** (projet HOTEL DIEU, Projets2 avec la fixture de la Tâche 1, `window.records` avec `3000` et `5000`) :
  - date sur la case `3000` « 0 » (service Synthese) → deux `applyUserActions` : d'abord celui d'avant, puis `[["UpdateRecord" ou "AddRecord" sur 5000 …]]` ; `#dateLinksStatus` = « Date recopiée sur 1 document lié ».
  - case en service « Structure » → `fetchTable("Projets2")` jamais appelé, un seul `applyUserActions`, identique à avant.
  - trois cases en un geste → `fetchTable("Projets2")` appelé une fois ; un second geste → toujours une fois ; après `ListePlanDateLinks.invalidate()` → deux.
  - `fetchTable("Projets2")` rejette → la date saisie est écrite, message « Liens de dates indisponibles : date non recopiée. ».
  - le second `applyUserActions` rejette → `appliquerDateSurCellules` ne lève pas, message « Date non recopiée sur le document lié : rechargez la page et recommencez. ».
  - effacer (date null) une case sans ligne → aucune action de lien ; effacer `3000` « 0 » → suppression côté `5000`, message « Date supprimée aussi sur 1 document lié ».
  - « Supprimer les dates » (`supprimerDatesSurCellules`) et « Supprimer » sur une date (contextMenu) sur `3000` « 0 » → suppression côté `5000`.
  - `3001` sans partenaire → message « Sans document lié : 3001 ».
- [ ] **Step 2 :** `node --test ListeDePlan/tests/date-links.test.cjs` → échec.
- [ ] **Step 3 : implémenter.** Dans les trois écritures, les changements sont les cases pour lesquelles l'écriture existante produit des actions ; `collectForCells` est appelé avant l'envoi de la date saisie, `send` juste après. Appeler `ListePlanDateLinks.invalidate()` dans le watcher `Projets2` d'affichage.js. index.html : `<script src="../shared/document-date-links-core.js"></script>` après `document-codification-core.js` ; `<script src="date-links.js" defer></script>` après `affichage.js` ; après le conteneur de `#btn-ajouter-docs`, `<div class="dropdown-container date-links-container"><span id="dateLinksStatus" class="export-status" aria-live="polite"></span></div>`.
- [ ] **Step 4 :** le test passe, les quatre suites passent, CR conformes aux Global Constraints.

### Task 3 : bouton « Paramètre » et fenêtre des liens

**Files :**
- Create : `ListeDePlan/date-links-dialog.js` (LF), `ListeDePlan/date-links-dialog.css` (LF)
- Modify : `ListeDePlan/index.html` (CRLF), `shared/tests/synthese-document-plan-dialog.test.cjs`
- Test : `ListeDePlan/tests/date-links-dialog.test.cjs` (DOM de `shared/tests/synthese-fake-dom.cjs`)

**Interfaces :**
- Consumes : Tâche 1 (`getDateLinks`, `setDateLinks`, `validateDateLinks`, `createLinkIndex`, `planDateAlignment`, `summarizeLink`) ; Tâche 2 (`ListePlanDateLinks.toLinkRows`, `invalidate`, `showMessage`) ; `GristServiceContext.getService/canEdit/onServiceChange` ; `syncPlanningProjetIndicesFromListeDePlan`.
- Produces : `createDateLinksDialog({ root }) → { open({ project }) → Promise<void>, syncButton() → void }` (exporté en Node par `module.exports`, en navigateur `root.ListePlanDateLinksDialog` et branchement de `#btn-parametre`).

- [ ] **Step 1 : tests qui échouent** (même fixture) :
  - `#btn-parametre` visible en Synthèse, caché après `onServiceChange` vers « Structure ».
  - Ouverture : titre « Paramètres — HOTEL DIEU » ; une ligne de lien aux valeurs RSX / TER ; résumé « ✓ 2 paires · ⚠ sans document lié : 3001 ».
  - Sans lien enregistré : une ligne vide, « Enregistrer » actif (rien à valider). Même type des deux côtés → « Enregistrer » désactivé, raison « Choisissez deux types différents. ».
  - Lien vers un type absent de `config.types` : option présente et sélectionnée.
  - « Recopier les 2 dates manquantes » cochée par défaut ; différence « 3100 ⇄ 5100 · indice A : 05/12/2026 ≠ 08/12/2026 ».
  - « Enregistrer » → un seul `applyUserActions` : `UpdateRecord Projets2` avec `dateLinks`, puis les actions de rattrapage ; fenêtre fermée ; `invalidate` appelé ; statut « Liens enregistrés · 2 dates recopiées ». Case décochée → seulement l'action `Projets2`, statut « Liens enregistrés ».
  - Cellule `Codification` relue différente de celle de l'ouverture → aucune écriture, « Le réglage a été modifié ailleurs : fermez et rouvrez la fenêtre. ».
  - `canEdit()` faux → « Lecture seule : rien ne peut être enregistré. », listes et « Enregistrer » désactivés. Sans codification → « Créez d'abord les documents avec « Ajouter documents ». ». Cellule illisible → message d'illisibilité.
  - « Annuler », ✕ et Échap → aucune écriture.
  - (shared) « Enregistrer le réglage » de la fenêtre « Ajouter des documents » sur une codification avec `dateLinks` → la cellule écrite garde les mêmes `dateLinks`.
- [ ] **Step 2 :** les deux fichiers de test → échec.
- [ ] **Step 3 : implémenter.** Lecture fraîche de `Projets2` et de la table ListePlan (`window.getActiveListePlanTableName?.() || "ListePlan_NDC_COF"`) par `grist.docApi.fetchTable` à l'ouverture et avant l'écriture. Types proposés : `config.types[].type`, plus les types des liens enregistrés. Résumé et rattrapage recalculés à chaque changement. Habillage de la fenêtre « Ajouter des documents » (`<dialog class="sdp-dialog ldl-dialog">`, boutons `sdp-btn`, ✕ d'id `ldl-close`), largeur ~560 px, règles propres dans `date-links-dialog.css`. index.html : `<button id="btn-parametre" type="button" data-service-context-navigation title="Lier les dates de types de document (même zone, même étage, même indice)">Paramètre</button>` avant `#dateLinksStatus`, `<link rel="stylesheet" href="date-links-dialog.css">` après celui de la fenêtre Synthèse, `<script src="date-links-dialog.js" defer></script>` après `date-links.js`. Sans projet choisi : `showMessage("Choisissez d'abord un projet.")`.
- [ ] **Step 4 :** les tests passent, les quatre suites passent, CR conformes.
