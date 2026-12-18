# Synthèse : trait de diffusion, zones / étages et données d'entrée depuis « Ajouter documents » — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** dessiner la date de diffusion des tâches Synthèse dans le Gantt (vert / rouge / gris), et permettre depuis la fenêtre « Ajouter des documents » de créer une zone, un vrai étage du planning et des données d'entrée propres au projet.

**Architecture :** Tâche 1 ajoute une forme « diffusion » à la géométrie et au dessin du Gantt Synthèse du Planning Projet (les lignes de tâche portent déjà `doneDate`). Tâche 2 crée un module partagé UMD qui charge par `import()` les modules purs du Planning Projet (gabarit d'étage, validation, ancrage) et écrit zone / étage exactement comme son contrôleur. Tâches 3 et 4 ajoutent les commandes dans l'onglet Réglages de la fenêtre partagée.

**Tech Stack :** JavaScript sans build ; modules ES du Planning Projet ; scripts classiques UMD dans `shared/` chargés par `ListeDePlan/index.html` et `Reference2/index.html` ; tests `node:test` (Node 25).

**Spec :** `docs/superpowers/specs/2026-12-18-synthese-diffusion-gantt-zones-etages-design.md`

## Global Constraints

- Aucun commit, aucun `git add`, jamais `git stash` ni `sed -i` : l'utilisateur teste sur localhost puis commite.
- Aucune colonne Grist nouvelle, aucune dépendance nouvelle. Les modules du Planning Projet utilisés par la fenêtre ne sont pas modifiés par les Tâches 2-4.
- Fins de ligne : `ListeDePlan/index.html` et `Reference2/index.html` en CRLF (nombre de CR = nombre de lignes après modification) ; tous les autres fichiers touchés sont en LF (0 CR) et le restent ; nouveaux fichiers en LF. Vérifier avec `tr -cd '\r' < f | wc -c`.
- Services autres que Synthèse : aucune différence.
- Textes exacts :
  - Gantt : « Diffusé le {jj/mm/aaaa} · à l'heure » ; « Diffusé le {jj/mm/aaaa} · {n} j d'avance » ; « Diffusé le {jj/mm/aaaa} · {n} j de retard » ; sans fin prévue : « Diffusé le {jj/mm/aaaa} ».
  - Zone : « + Ajouter une zone » ; champ « Nom de la zone » ; bouton « Ajouter » ; « Zone « {nom} » créée. » ; « La zone « {nom} » existe déjà. ».
  - Étage : « + Ajouter un étage » ; champ « Nom de l'étage » ; zones à cocher, mention « déjà présent » ; « Nouvelle zone » + « Ajouter la zone » (zone ajoutée cochée, mention « nouvelle ») ; « Créer l'étage » ; « Annuler » ; « Création en cours… » ; succès : « Étage « {nom} » ajouté dans « {zone} ». », « Zone « {zone} » créée, avec l'étage « {nom} ». », « Étage « {nom} » ajouté dans {n} zones. », « Étage « {nom} » ajouté dans {n} zones, dont {k} nouvelle(s). » (« nouvelle » au singulier pour k = 1) ; erreurs de validation : celles que rendent `validateNewStorey` / `checkNewZoneName` du Planning Projet ; colonnes : « La colonne « Etage » n'existe pas dans Planning_Projet : ajoutez-la (type Booléen) pour créer des étages. », « Les colonnes « Nature », « Parent » et « Lien » (Texte) manquent dans Planning_Projet : ajoutez-les pour créer des étages. » ; échec : « L'étage n'a pas pu être créé complètement : rien n'a été gardé. Réessayez. » ; import impossible : « Création d'étage indisponible : rechargez la page. ».
  - Données d'entrée : « + Ajouter une donnée d'entrée » ; champ « Nom de la donnée d'entrée » ; bouton « Ajouter ».
- Suites, toutes vertes à la fin de chaque tâche : `node --test shared/tests/*.test.cjs` · `node --test ListeDePlan/tests/*.test.cjs ListeDePlan/tests/*.test.mjs` · `node --test Reference2/tests/*.test.cjs` · `node --test "Planning Projet/tests/"*.test.mjs`.

## Review Focus

1. Diffusion le jour même de la fin prévue → vert « à l'heure » ; le lendemain → rouge « 1 j de retard » ; avant le début de la barre → vert, trait à gauche de la barre (test Tâche 1).
2. Seconde écriture d'un étage (Parent / Lien) qui échoue → toutes les lignes ajoutées retirées, message d'échec, rien de bancal (test Tâche 2).
3. Nom d'étage déjà présent dans une zone cochée, ou nouvelle zone au nom d'une zone d'un autre service → refus / zone simplement cochée, comme le Planning Projet (test Tâche 2).
4. Modules du Planning Projet introuvables → message « Création d'étage indisponible : rechargez la page. », aucune écriture (test Tâche 2).
5. Donnée d'entrée saisie qui ne diffère d'une existante que par la casse ou les accents → l'existante est cochée, pas de doublon (test Tâche 4).

---

### Task 1 : trait de diffusion dans le Gantt Synthèse (Planning Projet)

**Files :**
- Modify : `Planning Projet/assets/js/services/syntheseGanttGeometry.js` (`buildGanttShapes`, l. ~127-197), `Planning Projet/assets/js/ui/syntheseGantt.js` (`drawShape`, l. ~207-300), `Planning Projet/assets/css/styles.css` (près de `.stg-limit`, l. ~4082), `Planning Projet/index.html` (version `?v=` de `styles.css` et `main.js` : `20261218-diffusion1`)
- Test : `Planning Projet/tests/syntheseGanttGeometry.test.mjs`, `Planning Projet/tests/syntheseGantt.test.mjs`, `Planning Projet/tests/globalGantt.test.mjs` ; mettre à jour les tests qui vérifient la version (`manualStartWiring`, `planningColumnResizeWiring`, `structureLinkWiring`, `syntheseGanttWiring`… : chercher `armatures4`)

**Interfaces :**
- Consumes : lignes de tâche de `buildRowModel` (`syntheseTaskModel.js` l. ~1196 : `kind: "task"`, `doneDate`, `start`, `end`, `isMilestone`, `key`) — déjà présentes, y compris dans la vue Global (`globalPlanningModel.js` `syntheseLines`).
- Produces : forme `{ type: "diffusion", row, key, y, x, tone: "on-time" | "late" | "neutral", title }` et la fonction pure exportée `diffusionTitle(doneDate, end) → string` dans `syntheseGanttGeometry.js`.

- [ ] **Step 1 : tests qui échouent** (`syntheseGanttGeometry.test.mjs`) :
  - tâche du 01/12/2026 au 10/12/2026, `doneDate` 10/12/2026 → une forme `diffusion`, `tone "on-time"`, `x = scale.dateToX(dayCenter(doneDate))`, `title "Diffusé le 10/12/2026 · à l'heure"` ;
  - `doneDate` 08/12 → `"on-time"`, « Diffusé le 08/12/2026 · 2 j d'avance » ; 11/12 → `"late"`, « Diffusé le 11/12/2026 · 1 j de retard » ; 25/11 (avant le début) → `"on-time"`, `x` < `x1` de la barre ;
  - jalon du 10/12 diffusé le 12/12 → `"late"`, « … · 2 j de retard » ;
  - tâche sans dates (`start`/`end` null) avec `doneDate` → `"neutral"`, « Diffusé le 10/12/2026 » ;
  - ligne de résumé (`kind: "floor"`, `"zone"`, `"group"`) avec `doneDate` → aucune forme `diffusion` ; tâche sans `doneDate` → aucune ;
  - ligne hors de `rows` (fenêtre de lignes visibles) → aucune forme ;
  - les formes `diffusion` viennent après les barres dans le tableau rendu (dessinées par-dessus).
  - `syntheseGantt.test.mjs` : le dessin d'une forme `diffusion` produit un groupe de classe `stg-diffusion is-on-time` (resp. `is-late`, `is-neutral`) contenant un trait, un petit rond et un `<title>` avec le texte.
  - `globalGantt.test.mjs` : une tâche Synthèse diffusée de la vue Global donne une forme `diffusion`.
- [ ] **Step 2 :** `node --test "Planning Projet/tests/syntheseGanttGeometry.test.mjs" "Planning Projet/tests/syntheseGantt.test.mjs" "Planning Projet/tests/globalGantt.test.mjs"` → échecs attendus.
- [ ] **Step 3 : implémenter.** Comparaison au jour (date locale) entre `doneDate` et `end` (jalon : `start`) ; écart en jours calendaires. Trait plein vertical ~2 px dépassant la barre de 3 px en haut et en bas, rond de rayon ~3 px en haut ; couleurs : vert `#2e7d32`, rouge `#c00000`, gris `#8a8a8a` (pas de pointillés : la limite `.stg-limit` est pointillée). Rien d'autre dans le Gantt ne change. Version `?v=20261218-diffusion1` dans `Planning Projet/index.html` et les tests qui la vérifient.
- [ ] **Step 4 :** les trois fichiers de test passent, puis les quatre suites ; CR à 0 sur les fichiers touchés.

### Task 2 : module partagé de création de zone et d'étage

**Files :**
- Create : `shared/synthese-floor-creation.js` (UMD, global `GristSyntheseFloorCreation`)
- Test : `shared/tests/synthese-floor-creation.test.cjs`

**Interfaces :**
- Consumes (par `import()`, sans les modifier) : `Planning Projet/assets/js/services/syntheseTaskModel.js` (`buildSections`, `detectFloorColumn`, `detectTemplateColumns`, `detectFormworkCheckColumn`, `nextFloorName`, `TASK_COLUMNS`, `PLANNING_TABLE`), `syntheseStoreys.js` (`zonesWithFloorName`, `checkNewZoneName`, `validateNewStorey`), `syntheseFloorTemplate.js` (`buildFloorFromTemplate`, `buildZoneAnchorRow`, `completeZoneAnchorRow`, `buildBulkAddAction`, `buildTemplateLinks`), `syntheseFloorParameter.js` (`floorTemplateFor`). Le contrôleur à imiter : `Planning Projet/assets/js/ui/syntheseTasksController.js` `handleAddStorey` / `handleCreateStorey` / `addFloorFromTemplate` (l. ~1030-1215).
- Produces :
  - `loadFloorTools({ importModule } = {}) → Promise<tools>` : importe les quatre modules une fois (promesse en cache ; un échec n'est pas gardé en cache). URL par défaut relative à la page : `../Planning%20Projet/assets/js/services/<module>.js` ; `importModule(url)` injectable (tests).
  - `describeFloorForm({ tools, planningRows, sharedZones, project, service }) → { ok, error?, zones: [{ zoneKey, label }], defaultName, takenZones(name) → Set, checkZoneName(raw), validate(name, zoneKeys, newZones) }` — lignes Synthèse du projet → `buildSections` ; `ok: false` avec le message de colonne quand `Etage` ou les colonnes du gabarit manquent.
  - `createZone({ tools, docApi, planningRows, sharedZones, project, service, name }) → Promise<{ ok, message }>` : nom vide → `{ ok: false, message: "" }` sans écrire ; zone connue (tous services, `checkNewZoneName` → existing) → « La zone « {label} » existe déjà. » ; sinon un `AddRecord` de `buildZoneAnchorRow` + `Service` → « Zone « {nom} » créée. ».
  - `createFloor({ tools, docApi, planningRows, sharedZones, projets2Rows, project, service, name, zoneKeys, newZones }) → Promise<{ ok, message }>` : validation `validateNewStorey` ; gabarit `floorTemplateFor(configs, project)` avec `configs` = lignes `Projets2` mappées comme `services/gristService.js` l. ~2865-2877 (`projectId`, `projectName`, `projectNumber`, `parametreRaw` = `Synthese_Parametre`) et `project = { name, id, ids, number }` ; lignes `buildFloorFromTemplate` par zone (+ `withFormworkCheck` si la colonne existe) + ancrages des nouvelles zones (`completeZoneAnchorRow`) ; `Service` posé sur chaque ligne si la table a la colonne ; écriture 1 = `buildBulkAddAction`, écriture 2 = `buildTemplateLinks` par zone avec les ids rendus (`retValues[0]`) ; échec de l'écriture 2 → `BulkRemoveRecord` des ids créés puis message d'échec ; messages de succès des Global Constraints.

- [ ] **Step 1 : tests qui échouent** — modules réels du Planning Projet importés (`importModule: (url) => import(pathToFileURL(<chemin réel>))`), faux `docApi` qui enregistre les actions et rend des ids :
  - `createFloor` « R+1 » dans une zone « ZONE 1A » (lignes du projet sans cet étage) → écriture 1 identique à `buildBulkAddAction(buildFloorFromTemplate({...}))` du Planning Projet (plus `Service: "Synthese"`), écriture 2 = `buildTemplateLinks(ids, template)` ; message « Étage « R+1 » ajouté dans « ZONE 1A ». » ;
  - gabarit propre au projet (`Projets2.Synthese_Parametre` rempli) → ses lignes, pas le gabarit par défaut ;
  - étage + nouvelle zone « ZONE 4A » → ligne d'ancrage complétée en fin d'écriture 1, message « Zone « ZONE 4A » créée, avec l'étage « R+1 ». » ; deux zones dont une nouvelle → « Étage « R+1 » ajouté dans 2 zones, dont 1 nouvelle. » ;
  - zone qui a déjà « R+1 » → `validateNewStorey` refuse, aucune écriture ;
  - écriture 2 rejetée → `BulkRemoveRecord` des ids créés, message « L'étage n'a pas pu être créé complètement : rien n'a été gardé. Réessayez. » ;
  - colonne `Etage` absente → `describeFloorForm` `ok: false` avec le message de colonne ; `createFloor` n'écrit rien ;
  - `createZone` « ZONE 4A » → un `AddRecord` `Planning_Projet` d'ancrage avec `Service` ; « zone 1a » (casse) ou une zone d'un autre service (`sharedZones`) → « La zone « ZONE 1A » existe déjà. », rien écrit ; nom vide → rien ;
  - `loadFloorTools` avec un `importModule` qui rejette → rejet ; second appel → nouvel essai (échec non gardé).
- [ ] **Step 2 :** `node --test shared/tests/synthese-floor-creation.test.cjs` → échec (module absent).
- [ ] **Step 3 : implémenter** `shared/synthese-floor-creation.js`.
- [ ] **Step 4 :** le test passe, puis les quatre suites.

### Task 3 : commandes « + Ajouter une zone » et « + Ajouter un étage » dans Réglages

**Files :**
- Modify : `shared/synthese-document-plan-settings.js` (carte « Zones et niveaux », l. ~287), `shared/synthese-document-plan-dialog.js` (actions de la vue, chargement : garder les lignes `Projets2`, zones partagées `context.fetchProjectZones` si disponible), `shared/synthese-document-plan-dialog.css`, `ListeDePlan/index.html` et `Reference2/index.html` (CRLF : `<script src="../shared/synthese-floor-creation.js"></script>` avant `synthese-document-plan-dialog.js`)
- Test : `shared/tests/synthese-document-plan-settings.test.cjs`, `shared/tests/synthese-document-plan-dialog.test.cjs`

**Interfaces :**
- Consumes : Tâche 2 (`loadFloorTools`, `describeFloorForm`, `createZone`, `createFloor`).
- Produces : actions de vue `ctx.actions.createZone(name) → Promise<void>`, `ctx.actions.createFloor({ name, zoneKeys, newZones }) → Promise<void>` ; après succès, relecture fraîche (comme `afterCreate`, `readFreshTables`) et message dans la zone de message de la fenêtre ; échec → message d'erreur, formulaire gardé.

- [ ] **Step 1 : tests qui échouent** (faux DOM `shared/tests/synthese-fake-dom.cjs`, faux `GristSyntheseFloorCreation`) :
  - la carte « Zones et niveaux » montre « + Ajouter une zone » sous les zones et « + Ajouter un étage » sous les niveaux ;
  - « + Ajouter une zone » → champ « Nom de la zone » + « Ajouter » ; Entrée ou « Ajouter » appelle `createZone` avec le nom ; succès → relecture, message « Zone « … » créée. », champ vidé ;
  - « + Ajouter un étage » → formulaire : « Nom de l'étage » prérempli par `defaultName`, zones à cocher, « déjà présent » grisé selon `takenZones(nom)` mis à jour à la frappe, « Nouvelle zone » + « Ajouter la zone » (cochée, « nouvelle »), « Créer l'étage » désactivé avec la raison de `validate` ; « Créer l'étage » → « Création en cours… » puis `createFloor`, relecture, message de succès, formulaire fermé ; « Annuler » ferme sans écrire ;
  - `describeFloorForm` `ok: false` → « + Ajouter un étage » désactivé avec le message de colonne en `title` et sous la carte ;
  - `loadFloorTools` rejette → message « Création d'étage indisponible : rechargez la page. », aucune écriture ;
  - lecture seule → les deux commandes désactivées ; un étage créé apparaît ensuite dans l'onglet Documents (lignes du planning relues).
- [ ] **Step 2 :** les deux fichiers de test → échecs attendus.
- [ ] **Step 3 : implémenter** (même habillage que la carte : liens `sdp-link`, champs `sdp-code` / `sdp-text` existants ; frappe sans redessin, comme le reste de la carte).
- [ ] **Step 4 :** tests verts, quatre suites, CR conformes (index.html : CR = lignes).

### Task 4 : données d'entrée manuelles

**Files :**
- Modify : `shared/synthese-document-plan-settings.js` (liste « Données d'entrée » d'un type, l. ~386-446), `shared/synthese-document-plan-dialog.js` (action `addEmitter`)
- Test : `shared/tests/synthese-document-plan-settings.test.cjs`

**Interfaces :**
- Produces : `ctx.actions.addEmitter(typeIndex, name) → void` : nom rogné vide → rien ; nom égal (`foldText`) à un nom de `s.emitters` → ce nom-là coché pour le type ; sinon ajouté à `s.emitters` (tri `localeCompare` fr comme au chargement) et coché pour le type (`config.types[i].emitters`), réglage marqué modifié (point « Réglages • »).

- [ ] **Step 1 : tests qui échouent** :
  - sous la liste d'un type : « + Ajouter une donnée d'entrée » → champ « Nom de la donnée d'entrée » + « Ajouter » ; « Plan BET fluides » ajouté → présent dans la liste de ce type, coché, et proposé (non coché) dans la liste des autres types ;
  - « plan d’exécution cvc » quand « Plan d’exécution CVC » existe → l'existant coché, pas de nouvelle entrée ;
  - nom vide → rien ;
  - « Enregistrer le réglage » → la cellule écrite contient le nom dans `types[i].emitters` du type ; aucune action sur la table `Emetteurs` ;
  - à « Créer », une ligne `References2` par document avec `Emetteur` = ce nom (via `buildCreationActions`, sans le modifier).
- [ ] **Step 2 :** le test → échecs attendus.
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 :** tests verts, quatre suites, CR à 0.
