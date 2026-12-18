# Synthèse : trait de diffusion dans le Gantt, zones / étages et données d'entrée depuis « Ajouter documents » — conception

Date : 2026-12-18. Validée dans la conversation (« Vas y », avec la précision sur les étages ci-dessous).

## 1. Intention

L'utilisateur prépare et suit les documents de Synthèse (plans de réseaux, réservations, terminaux)
étage par étage. Il veut :

- **voir dans le Gantt du Planning Projet (service Synthèse) quand chaque document a été diffusé**, et
  d'un coup d'œil s'il l'a été à l'heure : « un petit trait dans le diagramme de Gantt où on verrait
  quand ça a été réalisé, vert si c'est dans les temps / en avance, rouge si c'est en retard » ;
- **tout préparer depuis la fenêtre « Ajouter des documents »** sans repasser par le planning : créer
  une zone du projet et des étages depuis l'onglet Réglages → « Zones et niveaux », et ajouter des données
  d'entrée (émetteurs) qui n'existent pas encore, pour ce projet seulement, comme le permet la fenêtre du
  service Structure ;
- un étage créé ainsi doit être un vrai étage du planning : « quand je retourne dans le planning projet des
  synthèses, je retrouve l'étage si je suis en mode par étage et je peux rajouter les tableaux dans les zones
  directement dedans ».

## 2. Ce qui existe

- La date d'un indice saisie dans la liste de plans arrive déjà sur la tâche Synthèse reliée (même N° en
  `ID2`, même `Indice`) : `Realise = 100` et `Date_Realise` = première date de diffusion de cet indice
  (`shared/synthese-task-link-core.js` `computeLinkedTaskUpdate`, appelé par
  `Planning Projet/assets/js/services/planningSyncCoordinator.js` à chaque rafraîchissement du Planning
  Projet, qui surveille `ListePlan_NDC_COF`). Le modèle de tâche la lit (`doneDate`,
  `services/syntheseTaskModel.js`) ; le tableau l'affiche (« A ✓ », info-bulle « Diffusé le … ») ; **le Gantt
  ne la dessine pas** (`ui/syntheseGantt.js`, `services/syntheseGanttGeometry.js`).
- Seules les tâches reliées à un document (documents créés par « Ajouter documents » quand le type a une
  tâche associée) ont une date de diffusion.
- Le Gantt dessine déjà un repère vertical : la limite de fin du plan de réservations (`endLimit`, trait
  rouge pointillé `.stg-limit`).
- Planning Projet crée un étage avec « Ajouter un étage… » (`ui/syntheseFloorDialog.js` + contrôleur
  `ui/syntheseTasksController.js` `addFloorFromTemplate`) : le gabarit du projet
  (`Projets2.Synthese_Parametre`, sinon le gabarit par défaut) dans chaque zone cochée, des lignes d'ancrage
  pour les nouvelles zones, en deux écritures (ajout, puis `Parent`/`Lien` avec les ids rendus) et
  annulation si la seconde échoue. Les fonctions de construction sont pures, dans des modules ES
  (`services/syntheseFloorTemplate.js`, `services/syntheseFloorParameter.js`).
- Une zone n'est pas une table : elle existe par les lignes qui la portent ; « Ajouter une zone » écrit une
  ligne d'ancrage vide dans `Planning_Projet` (`buildZoneAnchorRow` ; même forme que `anchorFields` de
  `shared/synthese-document-plan-core.js`). Les zones sont partagées entre services
  (`fetchProjectZones`).
- La fenêtre « Ajouter des documents » (Synthèse, `shared/synthese-document-plan-*.js`) :
  - onglet Réglages, carte « Zones et niveaux » : codes et ordre des zones et niveaux venus du planning,
    rien à ajouter ;
  - onglet Documents, « + étage » : un niveau pour nommer des documents (`config.manualFloors`), sans
    aucune tâche ;
  - données d'entrée d'un type = table `Emetteurs` + émetteurs déjà utilisés dans `References2` pour ce
    projet + ceux de la config ; cochés par type (`config.types[i].emitters`).

## 3. Objectifs

1. **Trait de diffusion** dans le Gantt Synthèse du Planning Projet, pour chaque tâche qui a une date de
   diffusion :
   - vert si la diffusion tombe au plus tard le jour de fin prévu de la tâche, rouge si elle tombe après ;
   - neutre (gris) si la tâche n'a pas de fin prévue ;
   - info-bulle : « Diffusé le jj/mm/aaaa · à l'heure », « · N j d'avance » ou « · N j de retard ».
2. **Créer une zone** depuis Réglages → « Zones et niveaux » : « + Ajouter une zone » écrit une ligne
   d'ancrage Synthèse dans `Planning_Projet` ; la zone apparaît partout, comme avec le Planning Projet.
3. **Créer un étage** depuis la même carte : « + Ajouter un étage » ouvre un petit formulaire dans la carte
   (nom de l'étage ; zones du projet à cocher, grisées « déjà présent » quand l'étage y existe ;
   « Nouvelle zone » ; « Créer l'étage »). Le résultat est exactement celui de « Ajouter un étage… » du
   Planning Projet : même gabarit, mêmes lignes, mêmes liens, tout ou rien.
4. **Données d'entrée manuelles** : dans chaque type, sous la liste « Données d'entrée », « + Ajouter une
   donnée d'entrée » ajoute un nom absent de la liste, coché pour ce type, enregistré avec le réglage du
   projet ; il sert à la création (`References2`) et n'est jamais écrit dans la table `Emetteurs`.

## 4. Non-objectifs

- Changer la règle « date de diffusion → tâche réalisée » (première date de l'indice, inchangée).
- Trait sur les lignes de résumé (zone, étage, cycle, sous-groupe) ou pour des tâches non reliées à un
  document.
- Renommer ou supprimer une zone ou un étage depuis la fenêtre.
- Données d'entrée ajoutées aux documents déjà créés.
- Changer le « + étage » de l'onglet Documents (niveau sans tâches) — voir § 8.

## 5. Anti-objectifs

- Un trait que l'on confond avec la limite rouge pointillée du plan de réservations.
- Un étage créé depuis la fenêtre différent de celui du Planning Projet (autres lignes, autres liens) : le
  code de construction n'est pas recopié.
- Un étage à moitié créé (lignes sans `Parent`/`Lien`) laissé dans la base.
- Une donnée d'entrée manuelle qui apparaît dans un autre projet.
- Un Gantt moins fluide : le trait suit le même découpage des lignes visibles que les barres.

## 6. Approches

- **Création d'étage — retenue : réutiliser les modules du Planning Projet par `import()` dynamique** depuis
  la fenêtre (chemin relatif `../Planning Projet/assets/js/services/…`, même origine). Une seule source pour
  le gabarit et les liens. Coût : la fenêtre dépend de fichiers du Planning Projet (un renommage là-bas la
  casse ; un test le surveille).
  - Écartée : déplacer ces fonctions dans `shared/` en UMD et réécrire le Planning Projet autour — risque
    de régression sur un gros widget pour un gain nul pour l'utilisateur.
  - Écartée : réécrire la construction dans `shared/` — deux codes qui divergeront.
- **Trait — retenu : un repère dessiné par le Gantt** (nouvelle forme à côté de `endLimit`).
  - Écartée : colorer la barre elle-même — l'utilisateur a demandé un trait, et la couleur de barre sert
    déjà au dépassement de limite.
- **Données d'entrée — retenu : dans la config du projet** (`config.types[i].emitters`, cellule
  `Projets2.Codification`), comme les autres réglages de la fenêtre.
  - Écartée : la table `Emetteurs` — elle est commune à tous les projets.

## 7. Décisions

### 7.1 Trait de diffusion (Planning Projet)

- Source : `doneDate` du modèle de tâche (lu de `Date_Realise`), pour les lignes de tâche (barre ou jalon)
  seulement.
- Forme : un trait vertical plein au centre du jour de diffusion, dépassant un peu la hauteur de la barre,
  surmonté d'un petit rond ; épaisseur ~2 px. Vert / rouge / gris selon § 3.1. Dessiné au-dessus de la barre.
- Fin prévue = la même que la barre : `end` du modèle de tâche, dernier jour inclus (la barre va jusqu'à
  `dayEnd(end)`) ; un jalon : sa date. Vert si le jour de `doneDate` ≤ le jour de `end`, rouge sinon.
  Nombre de jours de l'info-bulle = écart en jours calendaires entre ces deux jours, comme les retards
  Synthèse de la vue Global — choix du concepteur, pour qu'un même retard ait le même nombre partout.
- Position : à sa date, comme les barres ; avant le début de la barre → à gauche de la barre ; hors de la
  période affichée → simplement pas visible (pas de report au bord).
- Partout où le Gantt Synthèse dessine les tâches : affichage par zone, « Par étage » et vue Global (ses
  lignes de tâche viennent du même modèle de tâche, `globalPlanningModel.js` → `syntheseLines` ; le
  constructeur s'assure que `doneDate` passe jusqu'aux lignes).
- Aucune colonne nouvelle, aucune écriture.

### 7.2 Zones et étages (fenêtre « Ajouter des documents », onglet Réglages)

- Carte « Zones et niveaux » : sous la liste des zones, « + Ajouter une zone » (champ + « Ajouter ») ; sous
  la liste des niveaux, « + Ajouter un étage » (formulaire du § 3.3). Ces actions écrivent tout de suite,
  sans attendre « Enregistrer le réglage ».
- Zone : nom vide → rien ; nom d'une zone déjà connue du projet, tous services (`zoneKey`) → message, rien
  écrit ; sinon une ligne d'ancrage Synthèse (mêmes champs que « Ajouter une zone » du Planning Projet).
- Étage : mêmes règles et messages que « Ajouter un étage… » du Planning Projet (nom requis ; au moins une
  zone ; zone déjà dotée de l'étage grisée ; nouvelle zone qui existe déjà → simplement cochée) ; mêmes
  colonnes requises (`Etage` et colonnes du gabarit ; contrôle coffrage seulement si la colonne existe) ;
  sinon bouton grisé avec la raison. Écriture en deux temps avec annulation, comme le contrôleur du
  Planning Projet.
- Après une création : relecture fraîche des tables ; la zone / l'étage apparaissent dans la carte (code
  proposé) et dans l'onglet Documents (l'étage avec ses tâches, donc les documents créés ensuite s'y
  relient).
- Modules du Planning Projet : chargés par `import()` relatif à la page (espace encodé `%20`). Tous les
  widgets sont des dossiers du même dépôt servis ensemble (GitHub Pages `main`, `/test/`,
  `/TestStructure/`, localhost) — la liste de plans et les Données d'entrée chargent déjà `../shared/`.
  Import impossible → la commande affiche « Création d'étage indisponible : rechargez la page. » et
  n'écrit rien. Un test Node importe ces modules par le même chemin relatif (un renommage dans le
  Planning Projet le fait échouer).
- Données d'entrée des fonctions pures : `buildFloorFromTemplate({ floorName, zoneName, projectName,
  template, withFormworkCheck })`, `buildTemplateLinks(ids, template)`, `buildZoneAnchorRow` /
  `completeZoneAnchorRow` ; gabarit par `floorTemplateFor(configs, project)` avec `configs` construits
  depuis les lignes `Projets2` comme `services/gristService.js` (~l. 2875 : `parametreRaw`…). Aucun état
  du Planning Projet n'est nécessaire, sauf les étages déjà présents par zone (pour « déjà présent »), lus
  dans `Planning_Projet` que la fenêtre lit déjà. Les écritures passent par `applyUserActions` comme la
  création de documents de la fenêtre, qui écrit déjà des lignes `Planning_Projet`.
- Lecture seule : ces commandes sont grisées (même règle que le reste de la fenêtre). Un refus de Grist
  sur `Planning_Projet` s'affiche en message d'erreur ; rien n'est laissé à moitié (annulation).
- Dans le Planning Projet, rien à construire : l'étage apparaît en « Par étage » et « Ajouter « R+1 » dans
  « Zone » » (existant) le pose dans d'autres zones — à vérifier par un test qui lit les lignes écrites
  comme le fait l'affichage par étage.
- Liste de plans **et** Données d'entrée (la fenêtre est la même dans les deux widgets).

### 7.3 Données d'entrée manuelles

- Sous chaque liste « Données d'entrée » d'un type : « + Ajouter une donnée d'entrée » (champ + « Ajouter »,
  Entrée valide). Nom vide → rien ; nom déjà dans la liste (`foldText`) → il est coché pour ce type ; sinon il
  rejoint la liste (proposée aussi aux autres types de ce projet) et est coché pour ce type.
- Enregistré avec le réglage (« Enregistrer le réglage », ou à « Créer » qui écrit toujours le réglage), donc
  propre au projet. Utilisé pour `References2` à la création, comme les autres.

## 8. Choix du concepteur, à valider par l'utilisateur

- Le « + étage » de l'onglet Documents reste tel quel (niveau sans tâches, pour un document d'un étage
  absent du planning). Deux « + étage » aux effets différents peuvent prêter à confusion : son libellé
  pourrait devenir « + niveau sans tâches » si l'utilisateur le souhaite.
- Jours calendaires dans l'info-bulle (cohérence avec la vue Global).
- Zone et étage écrits immédiatement (pas à « Enregistrer le réglage ») : ce sont des données du planning,
  pas des réglages de nommage.

## 9. Contraintes

- Aucune colonne Grist nouvelle ; aucune dépendance nouvelle ; aucun commit (l'utilisateur commite).
- Fins de ligne : préserver celles de chaque fichier (plusieurs fichiers mélangent CRLF/LF ; les
  `index.html` de ListeDePlan et Reference2 sont en CRLF).
- Services autres que Synthèse : aucune différence.
- Suites de tests vertes : shared, ListeDePlan, Reference2, Planning Projet.

## 10. Laissé au constructeur

Mise en page exacte du formulaire d'étage dans la carte, couleurs précises (palette existante), noms
internes, chargement et mise en cache des modules du Planning Projet, textes des nouveaux messages d'état
quand le Planning Projet n'en fournit pas.
