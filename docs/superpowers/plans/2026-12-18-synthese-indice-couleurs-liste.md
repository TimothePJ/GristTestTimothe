# Couleurs de la colonne Indice et liste d'indices alignée — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** colorer la cellule Indice des tâches Synthèse (vert / orange / rouge) et la rendre éditable par une liste d'indices du plan qui aligne les cycles suivants.

**Architecture :** un module pur `Planning Projet/assets/js/services/syntheseIndices.js` (ordre des indices, état d'un indice, choix proposés, alignement) ; le tableau (`ui/syntheseTaskTable.js`) colore la cellule et ouvre une liste native ; le contrôleur (`ui/syntheseTasksController.js`) fournit les choix et écrit indice + alignement + état réalisé en un envoi.

**Tech Stack :** modules ES du Planning Projet, tests `node:test` (`.mjs`).

**Spec :** `docs/superpowers/specs/2026-12-18-synthese-indice-couleurs-liste-design.md`

## Global Constraints

- Aucun commit, aucun `git add`, jamais `git stash` ni `sed -i`. Aucune colonne Grist nouvelle.
- Fichiers touchés en LF (0 CR) ; version `?v=` de `Planning Projet/index.html` (`styles.css`, `main.js`) relevée à `20261218-indices1`, et les tests qui vérifient la version mis à jour (`git grep -n diffusion2 -- "Planning Projet"`).
- Textes exacts :
  - info-bulle de la cellule Indice : « Diffusé le {jj/mm/aaaa} · à l'heure », « Diffusé le {jj/mm/aaaa} · {n} j d'avance », « Diffusé le {jj/mm/aaaa} · {n} j de retard », « Diffusé le {jj/mm/aaaa} » (sans fin prévue), « Pas encore diffusé · {n} j de retard » ;
  - liste : « {indice} — diffusé le {jj/mm/aaaa} », « {indice} — pas encore », « Autre… » ;
  - refus : « L'indice doit être supérieur à celui du cycle précédent ({indice}). » ;
  - après alignement : « Indices des cycles suivants alignés ({indice}, {indice}). ».
- Couleurs : vert `#2e7d32`, orange `#b45309`, rouge `#c00000` ; trait du Gantt en retard : orange `#b45309` (au lieu de `#c00000`).
- Services autres que Synthèse et mode lecture : inchangés.
- Suites vertes à la fin de chaque tâche : `node --test shared/tests/*.test.cjs` · `node --test ListeDePlan/tests/*.test.cjs ListeDePlan/tests/*.test.mjs` · `node --test Reference2/tests/*.test.cjs` · `node --test "Planning Projet/tests/"*.test.mjs`.

## Review Focus

1. Tâche suivante du même plan déjà au-dessus → elle ne bouge pas (test Tâche 2).
2. « Autre… » avec un indice inférieur ou égal à celui du cycle précédent → refus, rien écrit (test Tâche 2).
3. Même N° dans un autre étage ou une autre zone → jamais touché par l'alignement (test Tâche 2).
4. Aujourd'hui = jour de fin, pas diffusée → pas rouge ; lendemain → rouge « 1 j de retard » (test Tâche 1).
5. Tâche sans N° → liste de la suite normale, aucun alignement (test Tâche 2).

---

### Task 1 : couleurs de la cellule Indice et trait orange

**Files :**
- Create : `Planning Projet/assets/js/services/syntheseIndices.js`
- Modify : `Planning Projet/assets/js/ui/syntheseTaskTable.js` (cellule Indice ~l. 700-705), `Planning Projet/assets/css/styles.css` (`.stt-cell--indice…` ~l. 3461 ; `.stg-diffusion.is-late` ~l. 4106), `Planning Projet/assets/js/ui/syntheseTasksController.js` si `today` doit être passé au tableau, `Planning Projet/index.html` (version)
- Test : `Planning Projet/tests/syntheseIndices.test.mjs` (nouveau) et le test du tableau existant qui rend les cellules

**Interfaces :**
- Produces : `indiceStatus(line, today) → { tone: "on-time" | "late-done" | "overdue" | null, title: string }` dans `syntheseIndices.js` — `line` = ligne de tâche du modèle (`kind`, `indice`, `done`, `doneDate`, `end`, `start`, `isMilestone`). Les textes « Diffusé le … » réutilisent `diffusionTitle` de `services/syntheseGanttGeometry.js` (pas de seconde copie). Le tableau pose sur la cellule la classe `is-tone-on-time` / `is-tone-late-done` / `is-tone-overdue` et le `title`.

- [ ] **Step 1 : tests qui échouent** (`syntheseIndices.test.mjs`) : fin 10/12/2026 ; diffusée le 10/12 → `on-time`, « Diffusé le 10/12/2026 · à l'heure » ; le 08/12 → `on-time`, « … · 2 j d'avance » ; le 12/12 → `late-done`, « … · 2 j de retard » ; non diffusée, aujourd'hui 10/12 → `null` ; aujourd'hui 11/12 → `overdue`, « Pas encore diffusé · 1 j de retard » ; non diffusée sans fin → `null` ; diffusée sans fin → `null` (ton) avec « Diffusé le … » ; tâche sans indice → `null` sans titre ; ligne de résumé → `null`. Jalon : sa date fait office de fin. Test du tableau : une tâche `late-done` a la classe `is-tone-late-done` et le titre ; la coche « ✓ » (`is-done`) reste.
- [ ] **Step 2 :** `node --test "Planning Projet/tests/syntheseIndices.test.mjs"` → échec.
- [ ] **Step 3 : implémenter.** `today` : celui du contrôleur (`now()`), passé au tableau comme les autres données de rendu. CSS : couleur du texte de la cellule ; `.stg-diffusion.is-late` passe à l'orange.
- [ ] **Step 4 :** tests verts, quatre suites, CR à 0, version relevée.

### Task 2 : liste d'indices et alignement des cycles

**Files :**
- Modify : `Planning Projet/assets/js/services/syntheseIndices.js`, `Planning Projet/assets/js/ui/syntheseTaskTable.js` (`createInput` ~l. 872, `openEditor` ~l. 927), `Planning Projet/assets/js/ui/syntheseTasksController.js` (`handleEdit` ~l. 671 ; chargement des lignes de la liste de plans du projet)
- Test : `Planning Projet/tests/syntheseIndices.test.mjs`, tests du contrôleur et du tableau existants (`syntheseTasksController*.test.mjs`, `syntheseTaskTable*.test.mjs` : suivre leur style)

**Interfaces :**
- Consumes : Tâche 1 (`syntheseIndices.js`) ; `computeLinkedTaskUpdate(taskRow, documentRows)` de `globalThis.GristSyntheseTaskLink` (comme `services/planningSyncCoordinator.js` l. ~19 et ~165).
- Produces (purs, `syntheseIndices.js`) :
  - `compareIndices(a, b) → number` et `nextIndice(value) → string` (ordre et suite de la spec : « Prev 0 » < « 0 » < 1 < 2 … < « A » … « Z » < « AA » ; « 0 » → « A », n → n + 1, « Z » → « AA », « Prev 0 » → « 0 »).
  - `indiceChoices({ current, minimumExclusive, planIndices }) → [{ value, label }]` : indices du plan (`planIndices` = `[{ indice, date }]` tirés de la liste de plans pour ce N°, date ISO ou null) strictement au-dessus de `minimumExclusive` (null = aucun minimum), plus les 5 indices suivant le minimum (à partir de « 0 » sans minimum), l'indice actuel toujours présent, triés, sans doublon ; libellés « X — diffusé le jj/mm/aaaa » ou « X — pas encore ».
  - `alignFollowingIndices(tasksInOrder, taskId, value) → { ok, error?, changes: Map<taskId, indice> }` : `tasksInOrder` = tâches du même N° dans le même étage (même zone), dans l'ordre d'affichage ; refus si `value` ≤ indice de la tâche précédente (texte de refus des Global Constraints) ; sinon `changes` = la tâche choisie + chaque suivante dont l'indice n'est pas déjà supérieur au précédent (elle prend `nextIndice(précédent)`).
- Contrôleur : `getIndiceChoices(taskId) → { choices, minimumExclusive } | null` (passé au tableau) ; `handleEdit(taskId, "indice", value)` utilise `alignFollowingIndices` ; une seule écriture `UpdateRecord`/`BulkUpdateRecord` `Indice` des tâches changées + `Realise` / `Date_Realise` recalculés par `computeLinkedTaskUpdate` sur les lignes de la liste de plans du projet (lues fraîches avant l'écriture) ; message d'information si d'autres tâches ont été alignées. Tâche sans N° : liste de la suite normale, valeur écrite seule.
- Tableau : pour `indice`, un `<select>` natif (classe `stt-input`) à la place du champ texte, sur les choix du contrôleur ; choisir une valeur valide la saisie (comme Entrée) ; « Autre… » remplace la liste par le champ texte actuel (même validation au commit) ; Échap annule ; Tab / Maj+Tab comme les autres champs.

- [ ] **Step 1 : tests qui échouent** :
  - `compareIndices` / `nextIndice` sur les exemples de la spec ;
  - `indiceChoices` : minimum « A », plan avec 0 (15/12), A (16/12), C (sans date) → « C — pas encore », puis B, D, E… sans 0 ni A ; actuel « B » présent ;
  - `alignFollowingIndices` : cycles 0 / A / B, choisir « B » au cycle 1 → `{1: B, 2: C, 3: D}` ; cycles 0 / A / F, choisir « B » au cycle 1 → `{1: B, 2: C}` (F reste) ; choisir « 0 » au cycle 2 alors que le cycle 1 est « 0 » → refus « L'indice doit être supérieur à celui du cycle précédent (0). » ;
  - contrôleur : édition d'indice → un seul envoi contenant les `Indice` alignés et `Realise` / `Date_Realise` ; même N° dans un autre étage non touché ; tâche sans N° → seule sa ligne ; message « Indices des cycles suivants alignés (C, D). » ;
  - tableau : la cellule Indice ouvre un `<select>` avec les choix, « Autre… » bascule en texte, choisir valide.
- [ ] **Step 2 :** tests → échecs attendus.
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 :** tests verts, quatre suites, CR à 0.
