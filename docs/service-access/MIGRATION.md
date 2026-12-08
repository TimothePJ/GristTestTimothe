# Préparation des données

Faire une copie du document Grist avant toute modification manuelle.

## 1. Team.Projets_Access

Créer dans `Team` une colonne ordinaire :

```text
Projets_Access
```

Type : `Text`.

Le widget d'administration vérifie sa présence et refuse de démarrer si elle
manque. Il ne crée pas la colonne automatiquement.

Une cellule peut contenir plusieurs lignes :

```text
252035|ERA QUAI D'ORSAY
222073|AUTRE PROJET
```

Les anciennes colonnes `Projets_Lecture_*` peuvent être conservées pour
historique, mais elles ne donnent plus aucun accès. Aucune migration automatique
ou suppression n'est réalisée.

## 1 bis. Team.Responsable

Créer dans `Team` une colonne ordinaire :

```text
Responsable
```

Type : `Text`.

Elle contient les projets dont la personne est responsable, au format de
`Projets_Access` : une ligne `NumeroProjet|NomProjet` par projet et par nom.
Le widget d'administration la remplit quand un administrateur nomme ou retire
un responsable. Il ne crée pas la colonne : si elle manque, il démarre quand
même et affiche un bandeau qui demande de la créer.

Mise en service :

- ordre : créer la colonne, déployer, puis nommer aussitôt les responsables,
  car tant qu'aucun responsable n'est nommé, seuls les admins ouvrent
  `gestion-depenses2` ;
- les anciens widgets `Synchro` et `synchronisation-plannings` embarquent
  `gestion-depenses2` : les non-responsables y voient aussi le panneau
  « Accès réservé » ;
- un service dont aucun administrateur n'a de `Service` valide ne peut nommer
  personne depuis la page d'affectations ;
- `Role` doit contenir « ingénieur » en entier (accents et casse indifférents) :
  une abréviation comme « Ing. » n'est pas reconnue ;
- cocher `Admin` sur **toutes** les lignes `Team` d'un administrateur : avec une
  seule ligne cochée, il n'est admin qu'avec ce compte-là.

## 2. Identité des personnes

Vérifier dans `Team` :

- des noms complets cohérents pour une même personne ;
- `PrenomNom`, ou à défaut `Prenom` et `Nom` ;
- un `Service` parmi `Structure`, `Synthese`, `Topographie` ;
- `Email` en minuscules lorsque cette colonne sert à l'identité Grist ;
- une colonne `Moi` permettant de retrouver la ligne courante.

Plusieurs lignes portant exactement le même nom complet, par exemple pour deux
emails, sont fusionnées et reçoivent toutes l'accès. Les prénoms seuls ne sont
acceptés que lorsqu'ils désignent un seul nom complet. Corriger les vrais noms
ambigus et les entrées sans correspondance signalées par le widget.

À terme, remplacer la correspondance de texte par une référence stable vers
`Team`.

## 3. Projets

Vérifier dans `Projets2` :

- `Numero_de_projet` rempli ;
- `Nom_de_projet` rempli ;
- les numéros identiques représentent un même groupe d'accès ;
- les différents noms d'un même numéro sont des alias légitimes.

Les comparaisons de numéro sont exactes : `2520` ne correspond pas à `252035`.

## 4. Données par service

Vérifier la présence d'un `Service` valide dans :

- `References2`
- `ListePlan_NDC_COF`
- `Planning_Projet`
- `Envois`
- `Budget`
- `ProjectTeam`
- `TimeSegment`
- `TimeReal`
- `Emetteurs`

Une valeur vide n'est plus traitée comme `Structure`. La colonne
`ProjectTeam.Service` reste une propriété de la ligne métier ; le droit
d'écriture de la personne dépend de `Team.Service`.

## 5. Contrôles fonctionnels

Tester au minimum :

1. une personne Structure sans affectation ne voit aucun projet ;
2. une affectation ProjectTeam ouvre le projet ;
3. une affectation Projets_Access ouvre le projet ;
4. les deux sources ne créent pas de doublon ;
5. le service personnel est modifiable ;
6. les deux autres services sont en lecture seule ;
7. une révocation manuelle fait disparaître le projet sauf présence ProjectTeam ;
8. un nom ProjectTeam ambigu ne donne aucun accès ;
9. une sélection locale révoquée est remplacée ou vidée ;
10. deux lignes du même nom complet affichent leurs deux emails et reçoivent l'accès ;
11. un administrateur voit tous les projets ;
12. `2520` ne donne jamais accès à `252035` ;
13. une personne affectée qui n'est ni admin ni responsable voit le panneau
    « Accès réservé » dans `gestion-depenses2` ;
14. un responsable ne trouve dans `gestion-depenses2` que ses projets ;
15. un responsable dont le projet courant, choisi dans un autre widget, n'est
    pas un de ses projets voit le panneau, et le projet sélectionné ne change
    pas ;
16. après une nomination, la personne nommée ouvre `gestion-depenses2` sans
    recharger la page, à son prochain retour sur le widget (passé 45 secondes
    depuis la dernière lecture de ses droits).

## 6. Sécurité

Cette migration prépare uniquement la protection JavaScript des widgets. Elle
n'ajoute aucune permission avancée Grist. La sécurité serveur fera l'objet d'une
phase séparée.
