# Responsable de projet — conception

Date : 2026-12-08. Validé par l'utilisateur dans la conversation (bilan du 2026-12-08).

## Intention

Aujourd'hui, toute personne affectée à un projet ouvre `gestion-depenses2` et y voit le
budget, les taux journaliers, le pointage et les dépenses. L'utilisateur veut réserver ce
widget à ceux qui pilotent le projet : les administrateurs et des **responsables de
projet** nommés par les administrateurs.

## Ce que l'utilisateur a décidé

- Une nouvelle colonne `Responsable` dans la table Grist `Team`. Il la crée lui-même.
- Un responsable l'est **pour un projet donné**. Un projet peut avoir plusieurs
  responsables, une personne peut être responsable de plusieurs projets.
- Seuls les **ingénieurs** peuvent être responsables. Les admins n'ont pas besoin de
  l'être : ils gardent leur accès à tout.
- `gestion-depenses2` est ouvert aux admins et aux responsables du projet. Il est
  **totalement fermé** aux autres pour l'instant. Les trois assistantes perdent donc
  l'accès : c'est voulu.
- Plus tard, certaines parties pourront être montrées en lecture seule aux
  non-responsables. Ce n'est pas à construire maintenant.
- Les admins de chaque service nomment les responsables depuis la page des affectations
  (widget `gestion-acces-interservices`). « Admin du service X » = `Team.Admin` coché et
  `Team.Service` = X.
- `Gestion-globale` est hors périmètre : l'utilisateur l'a déjà masqué aux non-admins
  par une table porte côté Grist.

## Buts, non-buts, anti-buts

**Buts**

1. Lire `Team.Responsable` dans le noyau partagé et savoir, pour l'utilisateur connecté,
   de quels projets il est responsable.
2. Fermer `gestion-depenses2` à qui n'est ni admin ni responsable du projet affiché.
3. Permettre aux admins de nommer et de retirer des responsables dans
   `gestion-acces-interservices`.

**Non-buts**

- `Gestion-globale`, `planning-synchro`, `Gestion-User` et les autres widgets.
- La lecture seule partielle pour les non-responsables.
- Des règles d'accès côté serveur Grist.
- La création de la colonne par le code : aucun widget ne modifie le schéma.
- Changer la règle d'accès à un projet (`ProjectTeam ∪ Team.Projets_Access`).

**Anti-buts** (échec même si « ça marche »)

- Ouvrir le widget en cas de doute : utilisateur non reconnu, runtime absent, colonne
  absente ou erreur doivent **fermer**, sauf pour un admin reconnu.
- Changer le projet sélectionné des autres widgets sans geste de l'utilisateur.
- Charger les tables de données (`Budget`, `ProjectTeam`, `TimeSegment`, …) quand le
  widget est fermé.

## Approches

| Approche | Verdict |
|---|---|
| **A. Colonne texte `Team.Responsable`, format de `Projets_Access`, lue par le noyau partagé** | **Retenue.** Par projet, lisible dans Grist, format déjà lu, écrit et testé. |
| B. Case à cocher « est responsable » | Écartée : ne dit pas de quel projet. |
| C. Table dédiée (une ligne par projet + personne) | Écartée : l'utilisateur a demandé une colonne dans `Team` ; une table de plus à créer et à maintenir. |
| D. Masquer la page par les règles d'accès Grist | Écartée : tout ou rien par personne, impossible par projet. Reste possible plus tard, en complément. |

## Données

- `Team.Responsable`, type **Texte**. Une ligne par projet, au même format que
  `Team.Projets_Access` : `NumeroProjet|NomProjet`. Le numéro fait foi ; quand un numéro
  porte plusieurs noms, une ligne par nom, comme pour `Projets_Access`.
- Une personne a une ligne `Team` par adresse e-mail. Les lignes du projet concerné sont
  écrites sur **toutes** les lignes de la personne (même regroupement par nom complet
  que le reste du noyau) ; ce que chaque ligne contient pour les autres projets ne bouge
  pas.
- **Ingénieur** : `Team.Role`, sans accents ni casse, contient `ingenieur`. Une personne
  est ingénieure si l'une de ses lignes l'est.
- **Responsable effectif d'un projet** = ingénieur **et** le projet figure dans sa
  colonne `Responsable` **et** le projet lui est accessible (`ProjectTeam ∪
  Projets_Access`). Une entrée qui ne remplit pas les trois conditions est ignorée.
- **Admin** : traité comme responsable de tous les projets, sans rien écrire.
- Colonne absente ou vide : personne n'est responsable, seuls les admins ouvrent
  `gestion-depenses2`.

## Noyau partagé — `shared/service-context-core.js`

Fonctions pures, exportées, testées dans un nouveau fichier de test.

- `MANAGER_COLUMN = "Responsable"`.
- `isEngineerTeamRow(teamRow)`.
- `getManagedProjectNumbers(teamRow, { teamRows })` : ensemble des numéros de projet de
  la colonne `Responsable`, sur toutes les lignes de la personne ; vide si elle n'est pas
  ingénieure. Ne regarde ni `Admin` ni l'accès au projet : le runtime croise.
- `updateProjectManagerGrant(valeurBrute, projet, actif)` : renvoie la nouvelle valeur de
  la cellule. Actif : remplace les lignes du projet par une ligne par nom du projet.
  Inactif : retire toutes les lignes de ce numéro. Les autres projets ne bougent pas.
- `canNominateProjectManager(ligneAdmin, personneAffectée)` : vrai si la ligne est admin,
  a un service valide, et si la personne est ingénieure, non admin, du même service.
- `getProjectAssignees(...)` : chaque personne affectée reçoit en plus `isAdmin`,
  `isEngineer`, `isManager` (`isManager` = ingénieur avec le projet dans `Responsable`).
- `isAccessAssignmentMutationAction` : une écriture de `Team.Responsable` compte comme un
  changement d'affectation, au même titre que `Team.Projets_Access`.

## Runtime partagé — `shared/grist-service-context.js`

Ajouts seulement, rien ne change pour les autres widgets.

- Au calcul des droits : `managedProjects` = tous les projets autorisés pour un admin ;
  sinon les projets autorisés dont le numéro est dans `getManagedProjectNumbers`.
- État public (`getState()`) : `managedProjects` (copie) et `canManageCurrentProject`.
- API : `getManagedProjects()` et `canManageProject(numéro)`.
- En cas d'erreur d'initialisation ou d'utilisateur non reconnu : `managedProjects` vide.

**Quand une nomination prend effet.** Le signal existant `grist.project-access-changed`
passe par `localStorage` : il ne sort pas du navigateur de l'admin. Dans ce navigateur,
`gestion-depenses2` s'ouvre ou se ferme tout de suite, sans rechargement. **Sur le poste
de la personne nommée**, le changement arrive comme tous les changements de droits
aujourd'hui : au prochain retour sur le widget (le runtime relit `Team` au focus quand sa
copie a plus de 45 secondes) ou au rechargement de la page. Rien de plus n'est construit.

**Personne dont les lignes `Team` diffèrent.** Elle est ingénieure si une de ses lignes
l'est, et « du même service » que l'admin si une de ses lignes porte ce service.

Pour « admin », la règle existante du runtime ne change pas : c'est la ligne du compte
**connecté** qui compte, dans tous les widgets. Une personne dont une seule ligne est
cochée `Admin` n'est donc admin qu'avec ce compte-là. Pour ne pas la bloquer avec son
autre compte, la page d'affectations ne la traite comme admin (pastille « Admin », pas de
bouton) que si **toutes** ses lignes le sont ; sinon elle peut être nommée responsable.
La documentation demande de cocher `Admin` sur toutes les lignes d'un administrateur.
(Corrigé après la revue finale : la première rédaction disait « une de ses lignes ».)

## `gestion-depenses2`

### La porte

Module pur `assets/js/utils/managerAccess.js`, testé seul :

- `resolveManagerGate(étatDuRuntime)` renvoie un état parmi :

| État | Condition | Texte affiché |
|---|---|---|
| `open` | admin, ou projet courant dont on est responsable, ou aucun projet courant alors qu'on est responsable d'au moins un | — |
| `unknown-user` | runtime absent, pas prêt, en erreur, ou utilisateur introuvable dans `Team` | « Votre profil utilisateur n'a pas pu être identifié. » |
| `no-managed-project` | responsable d'aucun projet | « Le suivi des dépenses est réservé aux responsables de projet et aux administrateurs. » |
| `project-not-managed` | le projet courant n'est pas un de ses projets | « Vous n'êtes pas responsable du projet {numéro} — {nom}. Choisissez l'un de vos projets dans la liste. » |

Le cas « aucun projet courant » est une précaution : le runtime choisit toujours le
premier projet autorisé quand rien n'est mémorisé. Un responsable qui arrive sans
sélection peut donc voir le panneau `project-not-managed` pour ce projet par défaut ; il
choisit alors un de ses projets dans la liste.

- `filterManagedProjectRows(lignesProjets2, porte)` : ne garde que les lignes dont le
  numéro est dans les projets gérés.
- `getManagerGateSignature(porte)` : empreinte pour savoir si la porte a changé. Ouverte :
  l'état et la liste des numéros gérés. Fermée : l'état, le numéro du projet courant et
  la liste.
- `describeManagerGate(porte)` : titre « Accès réservé » et le texte du tableau.

### Ce que voit l'utilisateur

- **Admin** : rien ne change.
- **Responsable** : la liste des projets ne contient que ses projets. Dans un projet, ses
  droits sont ceux d'aujourd'hui : il modifie son service, il voit les deux autres en
  lecture seule.
- **Responsable, mais pas du projet courant** (choisi dans un autre widget) : panneau
  « Accès réservé » avec le texte `project-not-managed`. La liste reste proposée ; y
  choisir un projet l'ouvre, comme aujourd'hui (et change le projet partagé : c'est un
  geste de l'utilisateur). Le widget ne change jamais le projet partagé de lui-même.
- **Les autres** : panneau « Accès réservé », sélecteur de projet masqué.

```
┌ Gestion des Depenses de Projet ───────── [Projets ▾ Choisir un projet] ┐
└────────────────────────────────────────────────────────────────────────┘
┌ Accès réservé ─────────────────────────────────────────────────────────┐
│ Vous n'êtes pas responsable du projet 252038 — HOTEL DIEU.             │
│ Choisissez l'un de vos projets dans la liste.                          │
└────────────────────────────────────────────────────────────────────────┘
```

Porte fermée : le tableau de bord d'avancement et tout le bloc principal sont masqués par
l'attribut `hidden` posé en JavaScript (pas seulement par CSS, une feuille en cache ne
doit pas laisser voir le contenu), les vues sont vidées, aucune fenêtre modale n'est
ouvrable.

### Où la porte est évaluée dans `main.js`

1. **Démarrage** (`initProjectDropdown`) : attendre le runtime, évaluer, filtrer la liste
   des projets. Fermée : afficher le panneau et ne rien charger d'autre.
2. **Chaque chargement de données** (`performLoadData`) : évaluer **avant**
   `fetchProjectDataTables()`. Fermée : afficher le panneau, sortir.
3. **Chaque rendu** (`renderApp`) : afficher ou masquer le panneau ; fermée, vider les
   vues et sortir.
4. **Changement d'état du runtime** (`GristServiceContext.subscribe`) : si l'empreinte de
   la porte a changé. Vers fermé : immédiatement (annuler le chargement en cours,
   arrêter les surveillances, afficher le panneau). Vers ouvert : au tour suivant, et
   seulement si un chargement ne l'a pas déjà fait, recharger pour le projet courant.

Cet enchaînement (mémoriser l'empreinte, fermer tout de suite, rouvrir au tour suivant
sans doublon) est isolé dans un petit module pur,
`assets/js/utils/managerGateController.js`, testé sans DOM ; `main.js` lui fournit les
gestes (poser ou retirer les surveillances, afficher le panneau, recharger).

Les surveillances de tables (`bindExpenseDataRefresh`) lisent les tables en arrière-plan.
Elles ne sont donc posées **que lorsque la porte est ouverte** et retirées quand elle se
ferme (`watchContextTables` renvoie une fonction d'arrêt). Porte fermée, le widget ne lit
que ce que le runtime lit déjà pour calculer les droits : `Team`, `Projets2`,
`ProjectTeam`.

Les modes embarqués (`?embedded=…`, anciens widgets `Synchro`) passent par la même
porte.

### Pour la lecture seule partielle, plus tard

La décision d'accès est à un seul endroit (`resolveManagerGate` + un seul point
d'affichage). Y ajouter un état « lecture partielle » ne demandera pas de reprendre le
reste. Rien d'autre n'est préparé.

## `gestion-acces-interservices`

### Affichage

Chaque ligne de « Personnes affectées » reçoit une cellule « Responsable » :

| Personne | Contenu de la cellule |
|---|---|
| Admin | pastille « Admin » |
| Pas ingénieur | « — » |
| Ingénieur du service de l'admin, responsable | pastille « ★ Responsable » + bouton « Retirer comme responsable » |
| Ingénieur du service de l'admin, pas responsable | bouton « Nommer responsable » |
| Ingénieur d'un autre service, responsable | pastille « ★ Responsable » + mention « Géré par son service » |
| Ingénieur d'un autre service, pas responsable | mention « Géré par son service » |

```
Personnes affectées — 252038
Nom, e-mail        Service     Rattachement, rôle     Responsable                           Gestion
Ingénieur A        Structure   Ajout manuel           ★ Responsable [Retirer comme resp.]   [Retirer]
Ingénieur B        Structure   Gestion du projet      [Nommer responsable]                  Géré dans la gestion…
Ingénieur C        Synthese    Ajout manuel           ★ Responsable · Géré par son service  [Retirer]
Projeteur D        Structure   Gestion du projet      —                                     Géré dans la gestion…
```

- On ne nomme que des personnes **déjà affectées** au projet : le bouton n'existe que
  dans cette liste.
- Le service de l'admin est celui de sa ligne `Team` courante (celle où `Moi` est
  lisible). Un admin sans service valide ne voit aucun bouton.
- Phrase ajoutée sous le titre de la page : « Le suivi des dépenses est réservé aux
  administrateurs et aux responsables nommés ici. »

### Actions

- **Nommer / retirer** : une écriture `UpdateRecord` par ligne `Team` de la personne, sur
  la seule colonne `Responsable`, avec `updateProjectManagerGrant`. La règle
  `canNominateProjectManager` est revérifiée dans l'action, pas seulement à l'affichage.
  Puis le signal `grist.project-access-changed`, comme pour les affectations.
- Messages : « {Nom} est responsable du projet {numéro}. », « {Nom} n'est plus
  responsable du projet {numéro}. », « La mise à jour a échoué. Réessaie ou contacte un
  administrateur. » Pas de fenêtre de confirmation : le geste s'annule en un clic.
- **Retirer un ajout manuel** (action existante) : si la personne ne reste pas affectée
  par `ProjectTeam` et qu'elle est responsable du projet, la même écriture vide aussi son
  entrée `Responsable`, et la confirmation le dit : « … Il ou elle ne sera plus
  responsable de ce projet. » Cela vaut quel que soit le service de la personne : couper
  l'accès coupait déjà son statut effectif.

### Colonne absente

Si `Team.Responsable` n'existe pas : un bandeau « Crée la colonne Texte « Responsable »
dans Team pour nommer des responsables. », aucune pastille ni bouton de responsable, et
tout le reste de la page fonctionne comme avant. Le widget ne refuse pas de démarrer.

## Cas limites

- **Rôle changé** d'ingénieur à autre chose : l'entrée reste dans la cellule mais ne
  donne plus rien, et la page d'affectations affiche « — ».
- **Personne retirée de l'équipe du projet** dans `gestion-depenses2` : son entrée
  `Responsable` reste, sans effet tant qu'elle n'a plus accès au projet. Si elle est
  réaffectée, elle redevient responsable et réapparaît avec sa pastille, où un admin peut
  la retirer. Limite assumée : `gestion-depenses2` n'écrit pas dans `Team`.
- **Deux homonymes** dans `Team` sont déjà fusionnés par le noyau : ils partagent aussi
  le statut de responsable. Limite existante, inchangée.
- **Jour de la mise en ligne** : tant qu'aucun responsable n'est nommé, seuls les admins
  ouvrent `gestion-depenses2`.

## Sécurité

Le contrôle est fait dans le JavaScript des widgets, comme le reste des droits
projet/service. Ce n'est pas une frontière serveur : quelqu'un qui ouvre directement les
tables Grist voit toujours `Budget` et les taux. La documentation
`docs/service-access/README.md` le dit déjà pour le reste ; elle sera complétée.

## Tests

- **Noyau** — nouveau fichier `shared/tests/project-manager-core.test.cjs` : rôle
  ingénieur (accents, casse), numéros gérés sur plusieurs lignes e-mail, non-ingénieur
  ignoré, mise à jour d'une cellule (ajout idempotent, alias, retrait, autres projets
  intacts), règle de nomination (même service, autre service, admin, non-ingénieur, admin
  sans service), drapeaux de `getProjectAssignees`, écriture de `Responsable` reconnue
  comme changement d'affectation.
- **Runtime** — dans `shared/tests/service-context-runtime.test.cjs` : admin = tous les
  projets ; ingénieur nommé = ses projets seulement ; entrée sur un projet non accessible
  ignorée ; non-ingénieur = aucun ; utilisateur non reconnu = aucun.
- **Porte** — `gestion-depenses2/tests/managerAccess.test.mjs` : les quatre états, le
  filtrage des lignes, l'empreinte, les textes.
- **Enchaînement ouvrir / fermer** — `gestion-depenses2/tests/managerGateFlow.test.mjs` :
  fermeture immédiate, réouverture au tour suivant sans doublon, rien entre deux projets
  gérés, liste gérée qui change.
- **Câblage `main.js`** — `gestion-depenses2/tests/managerGateWiring.test.mjs`, sur le
  code source comme les tests voisins : la porte est évaluée avant
  `fetchProjectDataTables` ; `bootstrap` ne pose plus les surveillances directement ;
  elles sont posées et retirées par la porte ; le panneau existe dans `index.html`.
- **Page d'affectations** — `gestion-acces-interservices/tests/app.test.cjs`, le script
  réel exécuté dans un faux DOM minimal : boutons selon service et rôle, clic qui écrit
  `Responsable` sur toutes les lignes de la personne, colonne absente, retrait d'un ajout
  manuel qui vide l'entrée.
- Les suites existantes restent vertes : `shared/tests` (175) et `gestion-depenses2/tests`
  (252) au 2026-12-08.

## Fichiers touchés

| Fichier | Nature |
|---|---|
| `shared/service-context-core.js` | ajouts |
| `shared/grist-service-context.js` | ajouts |
| `shared/tests/project-manager-core.test.cjs` | nouveau |
| `shared/tests/service-context-runtime.test.cjs` | tests ajoutés |
| `gestion-depenses2/assets/js/utils/managerAccess.js`, `managerGateController.js` | nouveaux |
| `gestion-depenses2/assets/js/main.js`, `ui/dom.js`, `index.html`, `assets/css/styles.css` | porte et panneau |
| `gestion-depenses2/tests/managerAccess.test.mjs`, `managerGateFlow.test.mjs`, `managerGateWiring.test.mjs`, `managerGateLoad.test.mjs` | nouveaux |
| `gestion-depenses2/tests/chargePlanMonthLoadBar.test.mjs` | bac à sable complété (il exécute le vrai `performLoadData`) |
| `gestion-acces-interservices/app.js`, `index.html`, `style.css` | cellule, actions, bandeau |
| `gestion-acces-interservices/tests/app.test.cjs` | nouveau |
| `docs/service-access/README.md`, `MIGRATION.md` | règle et création de la colonne |

## Laissé au constructeur

- Les noms internes non cités ici, le détail du CSS (en reprenant les couleurs et les
  pastilles déjà présentes dans chaque widget), la forme exacte du faux DOM de test.
- La valeur du paramètre `?v=` des scripts de `gestion-depenses2/index.html`
  (proposition : `20261208-resp1`), à ajouter aussi aux deux liens de feuilles de style.
- L'apostrophe des messages de `gestion-acces-interservices` : typographique (`’`),
  comme le reste de ce widget.

## Contraintes du dépôt

- Aucun commit : l'utilisateur commite lui-même et teste l'arbre de travail sur
  localhost.
- Fins de ligne : garder celles de chaque fichier. `shared/tests/service-context-core.test.cjs`
  mélange CRLF et LF : ne pas le modifier, d'où le nouveau fichier de test du noyau.
- Ne pas écrire d'échappement `\uXXXX` dans le code : l'outil d'écriture le décode.
  Pour retirer les accents, réutiliser `normalizePersonName` du noyau.
