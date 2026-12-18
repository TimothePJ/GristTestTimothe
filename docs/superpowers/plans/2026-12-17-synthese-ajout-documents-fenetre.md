# Synthèse « Ajouter documents » en deux onglets — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** en Synthèse, « Ajouter documents » (liste de plans, Données d'entrée) ouvre seulement la fenêtre du planning, refaite en deux onglets fluides « Documents » / « Réglages ».

**Architecture :** la fenêtre partagée `shared/synthese-document-plan-dialog.js` garde l'état, la lecture, l'écriture et la coque (onglets, pied, confirmation) ; deux modules de vue UMD (`synthese-document-plan-documents.js`, `synthese-document-plan-settings.js`) dessinent chaque onglet à partir d'un objet `ctx` fourni par la coque. Les noyaux purs (codification, tâches, aperçu) ne changent pas : les actions écrites sont identiques.

**Tech Stack :** JS sans build, scripts classiques + UMD, `node:test` (Node 25), DOM factice dans les tests.

**Spec :** `docs/superpowers/specs/2026-12-17-synthese-ajout-documents-fenetre-design.md` (et, pour les données, `docs/superpowers/specs/2026-12-17-synthese-creation-documents-codification-design.md`).

## Global Constraints

- Textes d'interface en français, exactement ceux de la spec §5 (titre « Ajouter des documents — {projet} », onglets « Documents » / « Réglages », « Créer N documents », « Confirmer », « Annuler », « Tout déplier », « Tout replier », « + étage », « + Ajouter un élément », « si vide », « Enregistrer le réglage », « Continuer vers Documents → », « Réglages modifiés, non enregistrés », « N documents créés. »).
- Aucun commit, aucun `git add` : l'utilisateur teste puis commite.
- Fins de ligne : `ListeDePlan/index.html` et `Reference2/index.html` sont en CRLF (nombre de CR = nombre de lignes après modification) ; `shared/tests/service-context-runtime.test.cjs` en CRLF ; `Reference2/js/legacy.js`, `ListeDePlan/AjouterDocuments.js` et les fichiers `shared/synthese-document-plan-*` en LF. Vérifier avec `tr -cd '\r' < f | wc -c`.
- `shared/document-codification-core.js`, `shared/synthese-task-link-core.js`, `shared/synthese-document-plan-core.js` : comportement inchangé ; pour un même état, `buildCreationActions` produit les mêmes actions qu'avant.
- Services autres que Synthèse : aucune différence visible.
- Le ✕ garde l'id `sdp-close` (la lecture seule de Données d'entrée épargne close / annuler / fermer).
- Pas de nouvelle dépendance ; pas de `confirm()` / `alert()` du navigateur dans la fenêtre (le message « Choisissez d'abord un projet. » d'`open` peut rester).
- Suites : `node --test shared/tests/` · `node --test ListeDePlan/tests/` · `node --test Reference2/tests/*.test.cjs` · `node --test "Planning Projet/tests/"*.test.mjs` — toutes vertes à la fin de chaque tâche.

## Review Focus

- Modifier un N° puis Tab : le curseur arrive dans le champ suivant et y reste (remplacement ligne par ligne + restauration du focus).
- Taille HOTEL DIEU (92 lignes, 6 zones) : un clic sur un étage ou un indice ne reconstruit que les lignes changées ; un groupe fermé ne construit aucune ligne.
- Codification jamais enregistrée → ouverture sur « Réglages » ; enregistrée → « Documents » ; illisible → bandeau + « Réglages », écriture bloquée.
- « Créer » → confirmation dans la fenêtre ; Échap pendant la confirmation n'annule que la confirmation ; après succès, relecture hors cache et lignes « Existe ».
- Service changé de Synthèse vers Structure, page ouverte : « Ajouter documents » rouvre l'ancienne fenêtre (choix fait au clic).

---

### Task 1 : Une seule entrée « Ajouter documents » en Synthèse

**Files :**
- Modify : `shared/synthese-document-plan-dialog.js` (ajout `openIfAvailable`)
- Modify : `ListeDePlan/AjouterDocuments.js` (`openDialog`, pré-chargements de `init`)
- Modify : `ListeDePlan/index.html` (retirer `<button id="btn-creer-depuis-planning" hidden>…` et `<script src="synthese-plan-button.js">`)
- Delete : `ListeDePlan/synthese-plan-button.js`, `ListeDePlan/tests/synthese-plan-button.test.cjs` (non suivis, créés au lot précédent)
- Modify : `Reference2/js/legacy.js`
- Restore : `shared/tests/service-context-runtime.test.cjs` à son état de HEAD (CRLF, 3315 CR)
- Test : `shared/tests/synthese-document-plan-dialog.test.cjs`, `ListeDePlan/tests/synthese-add-documents.test.cjs` (nouveau), `Reference2/tests/synthese-plan-option.test.cjs`

**Interfaces :**
- Produces : `GristSyntheseDocumentPlanDialog.openIfAvailable({ project }) → boolean` — `true` si `isAvailable()` (service Synthèse et contexte présent) ; lance alors `open({ project })` sans l'attendre (erreur → `console.error`). Sinon `false`, rien n'est ouvert.
- Produces (legacy.js) : `function openAddDocumentsForService()` — Synthèse : `openIfAvailable({ project: _norm(#firstColumnDropdown.value) })` ; sinon `openUnifiedAddDocumentsDialog()`.

- [ ] **Step 1 : tests qui échouent**
  - dialog : `openIfAvailable` renvoie `false` hors Synthèse sans appeler `open` ; `true` en Synthèse.
  - `ListeDePlan/tests/synthese-add-documents.test.cjs` : charge le vrai `AjouterDocuments.js` dans un `vm` (DOM factice minimal) ; clic sur `#btn-ajouter-docs` en Synthèse → `openIfAvailable` appelé avec le projet de `#projectDropdown`, `#lp-add-docs-dialog.showModal` jamais appelé ; même clic après passage en Structure (`isAvailable` → false) → `showModal` appelé. En Synthèse, `pointerdown` ne lance pas le pré-chargement (aucun `fetchTable`).
  - Reference2 : `populateSecondColumnListbox` / la construction des options ne produit qu'une option spéciale `addDocuments` (Synthèse comme Structure) ; `isSpecialDocumentOptionValue('createFromPlanning') === false` ; `openAddDocumentsForService` → fenêtre du planning en Synthèse, `openUnifiedAddDocumentsDialog` sinon ; tests `findPlanningIndex` gardés.
- [ ] **Step 2 :** lancer les trois suites concernées, constater l'échec.
- [ ] **Step 3 : implémenter.** `AjouterDocuments.js` : au début d'`openDialog`, router vers `openIfAvailable` (avant la vérification du projet : la fenêtre du planning a son propre message) ; pas de `prefetchForProject` quand `GristSyntheseDocumentPlanDialog?.isAvailable?.()` est vrai. `legacy.js` : supprimer `PLAN_CREATE_SPECIAL_VALUE`, `appendDocumentActionOptions` (revenir à l'option unique inline de HEAD), `applyReferenceWriteOptionsAccess` (revenir au `querySelector` unique de HEAD), `isSpecialDocumentOptionValue` comme à HEAD ; le gestionnaire `change` appelle `openAddDocumentsForService()`. Garder la garde Synthèse de `findPlanningIndex`. Restaurer `service-context-runtime.test.cjs` depuis HEAD et vérifier 3315 CR.
- [ ] **Step 4 :** quatre suites vertes ; CR de `ListeDePlan/index.html` = nombre de lignes.
- [ ] **Step 5 :** ne pas commiter.

### Task 2 : Coque à onglets et onglet « Documents »

**Files :**
- Create : `shared/synthese-document-plan-documents.js` (global `GristSyntheseDocumentPlanDocuments`)
- Modify : `shared/synthese-document-plan-dialog.js` (coque, onglets, pied, confirmation, après création ; ①② restent rendus dans le panneau « Réglages » tels quels pour l'instant)
- Modify : `shared/synthese-document-plan-dialog.css`
- Modify : `ListeDePlan/index.html`, `Reference2/index.html` (script du module de vue avant `synthese-document-plan-dialog.js`)
- Test : `shared/tests/synthese-document-plan-documents.test.cjs` (nouveau), `shared/tests/synthese-document-plan-dialog.test.cjs` (adapter le DOM factice et les tests de fenêtre : plus de `confirm`)

**Interfaces :**
- Consumes : état de session existant (`config`, `rows`, `selection`, `overrides`, `planningFloors`, `blockingKeys`, `busy`…) et fonctions pures existantes (`listFloors`, `taskChoices`, `setTaskIndice`, `setRowOverride`, `addManualFloor`, `removeManualFloor`, `cycleShortLabel`, `summarizePreview`, `STATUS_LABELS`).
- Produces : `GristSyntheseDocumentPlanDocuments.createDocumentsView(ctx) → { element, render(), update() }`. `ctx` = `{ state, ui: { el, mini }, helpers, actions }` ; `actions` au minimum : `toggleType(index, checked)`, `setFloorSelected(key, checked)`, `setZoneSelected(zone, checked)`, `addManualFloor({ zone, level }) → message d'erreur | ""`, `removeManualFloor(floor)`, `setRowSelected(key, checked)`, `setRowsSelected(keys, checked)`, `setRowField(key, "number"|"name", value)`, `setTaskIndice(rowKey, taskIndex, indice|null, currentIndices)`. Chaque action recalcule l'aperçu puis appelle `update()`.
- Produces (fonctions pures exportées par le module de vue, testées) : `groupRowsByZone(rows, config) → [{ key, zone, code, rows, toCreate, problems, range }]`, `rowSignature(row, blocking) → string`, `zoneSelectionState(floors) → "all"|"none"|"some"`, `defaultOpenGroups(groups, blockingKeys) → Set`.
- Produces (dialog) : `pickDefaultTab({ raw, service }) → "documents"|"settings"` (exporté, pur).

- [ ] **Step 1 : tests qui échouent** (noms et assertions) :
  - `pickDefaultTab` : cellule vide → `settings` ; codification Synthese enregistrée → `documents` ; JSON illisible → `settings`.
  - `groupRowsByZone` sur 3 lignes Z1A + 2 Z2A : 2 groupes dans l'ordre des zones du réglage, comptes et plage « 3000–4500 ».
  - `zoneSelectionState` : tout coché / rien / partiel.
  - `defaultOpenGroups` : seuls les groupes avec une ligne bloquante ou un statut d'alerte.
  - Vue (DOM factice) : un groupe fermé ne contient aucune `tr` ; ouvrir le groupe construit ses lignes ; après `setTaskIndice` sur une ligne, les autres `tr` du groupe sont **les mêmes objets** ; le champ N° qui avait le focus le retrouve après `update()` (même `data-focus` `${key}|number`).
  - Fenêtre : ouverture sans codification → onglet « Réglages » actif ; avec → « Documents » ; « Créer 92 documents » → pied de confirmation (aucun `applyUserActions`) ; « Annuler » revient ; Échap pendant la confirmation n'écrit rien et laisse la fenêtre ouverte ; « Confirmer » → un seul `applyUserActions`, relecture avec `forceRefresh`, message « N documents créés. », fenêtre toujours ouverte ; les refus existants (codification modifiée ailleurs, comptes changés) restent testés.
- [ ] **Step 2 :** lancer, constater l'échec.
- [ ] **Step 3 : implémenter** selon la spec §5–6 : en-tête (titre, onglets `role="tab"`/`aria-selected`, ✕ `sdp-close`), bandeau illisible, panneaux montrés/cachés ; onglet Documents (pastilles de types, étages par zone avec « tout » à moitié coché, « + étage », groupes `<details>` paresseux avec case de groupe, « Tout déplier / Tout replier », lignes à signature, pastilles d'indice → `<select>` au clic avec `showPicker()` si disponible, badges de statut) ; pied Documents (message, résumé, « Créer N documents » avec raison si désactivé) ; pied Réglages (« Enregistrer le réglage ») ; confirmation dans le pied ; relecture après succès via `readFreshTables`. Recalcul immédiat sur clic, différé 150 ms sur frappe (existant).
- [ ] **Step 4 :** quatre suites vertes ; CR des deux `index.html` = nombre de lignes.
- [ ] **Step 5 :** ne pas commiter.

### Task 3 : Onglet « Réglages »

**Files :**
- Create : `shared/synthese-document-plan-settings.js` (global `GristSyntheseDocumentPlanSettings`)
- Modify : `shared/synthese-document-plan-dialog.js` (le rendu ①② part dans le module ; indicateur « non enregistré »)
- Modify : `shared/synthese-document-plan-dialog.css`, `ListeDePlan/index.html`, `Reference2/index.html` (script avant la fenêtre)
- Test : `shared/tests/synthese-document-plan-settings.test.cjs` (nouveau), `shared/tests/synthese-document-plan-dialog.test.cjs`

**Interfaces :**
- Consumes : `ctx` de la Task 2, plus `actions.setConfig(next)` (redessine), `actions.patchConfig(mutate)` (sans redessin) + `actions.schedulePreview()`, `actions.goTo("documents")`, `actions.save()`.
- Produces : `GristSyntheseDocumentPlanSettings.createSettingsView(ctx) → { element, render(), updateExample() }` ; fonction pure `numberingExamples(config, typeConfig) → [{ level, zone, number }]` (3 exemples : 1er niveau/1re zone, 3e niveau/1re zone, 1er niveau/2e zone, ceux qui existent) via `computeDocumentNumber` ; fonction pure (dialog) `isSettingsDirty({ raw, service, config }) → boolean` (compare `setServiceCodification(raw, service, config)` à `raw`, en ignorant le registre `documents`).

- [ ] **Step 1 : tests qui échouent** : `numberingExamples` sur RSX 3000/+100/+1 avec niveaux RDB, RDH, R01 et zones 1A, 2A → `[RDB·Z1A 3000, R01·Z1A 3200, RDB·Z2A 3001]` ; `isSettingsDirty` faux juste après chargement, vrai après un changement de code, faux après « Enregistrer » ; vue : la frappe dans un code ne remplace pas le champ (même objet, focus gardé) ; « + Ajouter un élément » → Texte ajoute un élément et donne le focus à son champ ; onglet « Réglages • » quand modifié, sans point après enregistrement ; « Continuer vers Documents → » change d'onglet.
- [ ] **Step 2 :** lancer, constater l'échec.
- [ ] **Step 3 : implémenter** les trois cartes de la spec §5 (« Nom des documents », « Zones et niveaux », « Types de document » avec Numérotation / Planning / Données d'entrée et l'exemple calculé), libellés de la spec, pied « Enregistrer le réglage » + « Continuer vers Documents → » + « Réglages modifiés, non enregistrés ».
- [ ] **Step 4 :** quatre suites vertes ; CR des `index.html` = nombre de lignes.
- [ ] **Step 5 :** ne pas commiter.
