# Synthèse (Planning Projet) : couleurs de la colonne Indice et liste d'indices alignée par cycle — conception courte

Date : 2026-12-18. Validée par l'utilisateur (« Vas y go ») sur la proposition faite en conversation.

## Intention

Dans le tableau Synthèse du Planning Projet, l'utilisateur veut voir d'un coup d'œil l'état de chaque
indice relié à un document : à l'heure, rendu en retard, ou en retard et toujours pas rendu. Il veut aussi
choisir dans une liste à quel indice du plan une tâche est reliée, sans faute de frappe, et que les indices
des cycles suivants du même plan s'alignent : « si au cycle 1 je mets l'indice B, au cycle 2 ça s'aligne en
changeant forcément les derniers, car l'indice du cycle d'après doit forcément être supérieur ».

## Objectifs

1. **Couleur de la cellule Indice** (tâches qui ont un indice) :
   - vert : diffusée au plus tard le jour de fin prévu ;
   - orange : diffusée après la fin prévue ;
   - rouge : pas diffusée, et la fin prévue est dépassée (aujourd'hui après le jour de fin) ;
   - aucune couleur : pas diffusée et pas encore due, ou tâche sans fin prévue et pas diffusée.
   Info-bulle : « Diffusé le jj/mm/aaaa · à l'heure » / « · N j d'avance » / « · N j de retard » (mêmes
   textes que le trait du Gantt) ; rouge : « Pas encore diffusé · N j de retard ».
2. **Trait du Gantt aux mêmes couleurs** : une diffusion en retard donne un trait orange (plus rouge) ; le
   rouge est réservé à « en retard et pas fait » (qui n'a pas de trait).
3. **Liste d'indices** : en mode « Editer », la cellule Indice d'une tâche s'édite par une liste déroulante
   qui propose les indices du plan (N° de la tâche) : ceux qui existent dans la liste de plans, avec leur
   date (« 0 — diffusé le 15/12/2026 », « B — pas encore »), plus la suite normale des indices ; « Autre… »
   permet de taper un indice absent.
4. **Alignement des cycles** : pour un même plan (même N°) dans un même étage, les indices des tâches, dans
   l'ordre des cycles, doivent être strictement croissants. Choisir un indice pour une tâche relève, si
   besoin, les tâches suivantes du même plan : chacune prend le plus petit indice supérieur à celui de la
   précédente quand le sien ne l'est pas déjà ; celles déjà au-dessus ne bougent pas.

## Non-objectifs

- Changer le N° (document) par une liste ; changer la règle « première date de l'indice → tâche réalisée ».
- Aligner entre étages différents ou entre plans différents.
- Colorer les lignes de résumé.

## Approches

- **Retenue** : une liste déroulante native dans la cellule (même éditeur en place que les autres cellules du
  tableau), un module pur d'ordre des indices dans le Planning Projet, et l'alignement écrit dans le même
  envoi que l'indice choisi.
- Écartée : saisie libre (existante) — fautes de frappe, pas d'alignement.
- Écartée : fenêtre séparée pour choisir l'indice — plus lente pour un seul choix.

## Décisions (choix du concepteur, signalés à l'utilisateur)

- **Ordre des indices** : « Prev 0 » < « 0 » < 1 < 2 … < « A » < « B » … < « Z » < « AA » < « AB » …
  (comparaison sans casse) ; indice suivant : « 0 » → « A », un nombre n > 0 → n + 1, une lettre → la
  suivante (« Z » → « AA »), « Prev 0 » → « 0 ».
- **La liste n'offre que des indices supérieurs à celui de la tâche précédente du même plan** dans l'étage :
  on ne peut pas descendre sous le cycle d'avant (« Autre… » refuse aussi : « L'indice doit être supérieur
  à celui du cycle précédent (A). »). Les cycles précédents ne changent jamais.
- **Suite proposée** : les indices du plan trouvés dans la liste de plans au-dessus du minimum, plus les cinq
  indices suivant le minimum, dans l'ordre ; l'indice actuel de la tâche toujours présent.
- **Une seule écriture** : l'indice choisi, les indices relevés, et pour chaque tâche changée son état
  réalisé recalculé (`Realise` / `Date_Realise`, règle existante `computeLinkedTaskUpdate` sur les lignes
  de la liste de plans), pour que la couleur soit juste tout de suite.
- **Ordre des cycles** : l'ordre d'affichage des tâches de l'étage (cycles et sous-cycles compris).
- **Tâche sans N°** : la liste propose la suite normale (pas de liste de plans à lire), sans alignement.
- **Retard rouge** compté en jours calendaires jusqu'à aujourd'hui, comme le trait.
- **Couleurs** : vert `#2e7d32`, orange `#b45309`, rouge `#c00000` (texte de la cellule ; la coche « ✓ »
  existante reste).

## Contraintes

Aucune colonne Grist nouvelle ; aucun commit ; fichiers du Planning Projet en LF ; version `?v=` du
Planning Projet relevée ; mode lecture / « Editer » inchangé ; services autres que Synthèse inchangés ;
suites de tests vertes.
