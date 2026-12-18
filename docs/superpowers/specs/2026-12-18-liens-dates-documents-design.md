# Liens de dates entre types de document (Synthèse) — conception courte

Date : 2026-12-18 — validée par l'utilisateur (« oui go, dans les 2 sens »).

## Intention

Dans un projet Synthèse (ex. HOTEL DIEU), les plans de réseaux et les plans de terminaux d'un même
étage d'une même zone sont diffusés ensemble. Quand l'utilisateur met une date sur un indice de l'un,
la même date doit aller sur le même indice de l'autre, sans ressaisie. Un bouton « Paramètre » dans la
liste de plans permet de dire quels types sont liés.

## Objectifs

- Bouton « Paramètre » dans ListeDePlan, visible seulement en service Synthèse, qui ouvre une fenêtre
  « Paramètres — {projet} » où l'on déclare des liens « type A ⇄ type B » pour le projet en cours.
- **Deux sens** : une date mise, changée ou supprimée sur un document est recopiée sur chaque document
  lié (même zone, même étage, même indice — prévision « Prev 0 » comprise). Aucune case bloquée.
- Vraie donnée Grist : la copie est une ligne `ListePlan_NDC_COF` comme les autres (bordereau, exports,
  planning, Tableau de bord la voient), écrite dans un second envoi juste après la date saisie (un échec
  de la copie ne fait jamais échouer la date saisie ; un message le dit).
- Rattrapage à l'enregistrement d'un lien : case « Recopier les N dates manquantes ».

## Non-objectifs

- Autres services que Synthèse (ils n'ont pas de codification, donc pas de zone/étage fiables).
- Décalage de date entre les deux plans (la date est identique).
- Données d'entrée (References2) et Planning Projet : rien de neuf (la synchro existante du planning
  tourne déjà après chaque écriture de date).

## Anti-objectifs

- Écraser sans le dire une date différente déjà saisie sur le document lié lors du rattrapage.
- Faire disparaître un document lié de la liste (une suppression garde toujours une ligne vide).
- Bloquer une saisie parce que le document lié manque : la date saisie s'écrit, un message le signale.

## Approches

- **Retenue — recopie à l'écriture, dans ListeDePlan.** Toutes les écritures de date passent par
  ListeDePlan (aucun autre widget n'écrit `DateDiffusion`). Les actions sur les documents liés partent
  dans un `applyUserActions` séparé, juste après celui de la date saisie. Coût : une écriture faite
  directement dans la table Grist n'est pas recopiée ; un Ctrl+Z dans Grist n'annule que la copie.
- Écartée — formule Grist : une ligne par (document, indice) n'existe pas d'avance pour le document lié ;
  il faudrait changer la structure de la table.
- Écartée — simple affichage de la date du partenaire : bordereau, exports et planning ne la verraient pas.

## Décisions

- **Rapprochement** : par le registre `documents` de la codification Synthèse (`Projets2.Codification`,
  entrées `{zone, level, type, number}` écrites par « Ajouter documents »). Partenaires d'un N° = autres
  entrées du registre de même zone et même niveau (clés `zoneKey`/`levelKey`) dont le type est lié.
  Liens transitifs (A⇄B et B⇄C lient A, B et C). Un document absent du registre n'a pas de partenaire.
- **Stockage** : clé `dateLinks` dans la config Synthèse de `Projets2.Codification`, liste de paires de
  noms de type (`[["PLAN DE RESEAUX", "PLAN DE TERMINAUX"]]`). Aucune colonne à créer. La fenêtre
  « Ajouter des documents » garde cette clé quand elle enregistre.
- **Écriture d'une date** sur (N°, indice) : pour chaque partenaire, ses lignes de cet indice → la
  première reçoit la date, les autres sont supprimées ; aucune ligne de cet indice → ajout d'une ligne
  copiée du partenaire (N°, désignation, type, zone, projet, service) avec cet indice et cette date.
- **Effacement** (case vidée, « Supprimer » sur une date, « Supprimer les dates ») : les lignes du
  partenaire pour cet indice sont supprimées ; si le partenaire n'aurait plus aucune ligne, la première
  est gardée vidée (Indice et DateDiffusion vides), comme « Supprimer les dates » le fait déjà.
- **Date inchangée** (calendrier ouvert puis refermé sur la même date) : rien n'est recopié ; un clic
  pour regarder ne modifie jamais le document lié.
- **Partenaire déjà touché par le même geste** (sélection qui contient les deux plans) : le geste de
  l'utilisateur prime, pas de double action.
- **Message** : ligne discrète près du bouton, « Recopiée sur N document(s) lié(s) », plus
  « · sans document lié : 3502, 3602 » si un partenaire manque.
- **Rattrapage** : pour chaque paire et chaque indice, date d'un seul côté → recopiée de l'autre ; dates
  différentes des deux côtés → listées dans la fenêtre et laissées telles quelles (l'utilisateur ressaisit
  la bonne date sur le document qui a la mauvaise ; elle se recopie).
- **Fenêtre « Paramètres »** : liens « [type ▾] ⇄ [type ▾] ✕ », « + Ajouter un lien », pour chaque
  lien « ✓ N paires · ⚠ sans partenaire : 1A R+5… », case de rattrapage, « Annuler » / « Enregistrer ».
  Types proposés = types de la codification. Sans codification enregistrée : message « Créez d'abord les
  documents avec « Ajouter documents » » et rien à modifier. Même type des deux côtés ou lien en double :
  « Enregistrer » désactivé avec la raison. Lecture seule : fenêtre consultable, rien d'enregistrable.
  Cellule modifiée ailleurs depuis l'ouverture : écriture refusée avec message.
- **Hors périmètre de la recopie** : la fenêtre de résolution des dates en double (elle garde une des
  dates existantes, ce n'est pas une saisie).

## Laissé au constructeur

Noms internes, mise en page exacte de la fenêtre, durée d'affichage du message.
