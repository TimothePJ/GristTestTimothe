# Synthèse : « Ajouter documents » = la fenêtre du planning, en deux onglets

Date : 2026-12-17 · Statut : approuvé par l'utilisateur (« Vas y fais ça ») · Suite de
`2026-12-17-synthese-creation-documents-codification-design.md` (données, codification, écriture : inchangées).

## 1. Intention

- En service **Synthèse**, ajouter des documents depuis la **liste de plans** (bouton « Ajouter documents »)
  ou depuis **Données d'entrée** (option « Ajouter documents » de la liste « Document : ») ouvre
  **uniquement** la fenêtre de création depuis le planning. Plus de bouton « Créer depuis le planning »
  ni d'option « Créer depuis le planning » : une seule entrée, celle que les utilisateurs connaissent déjà.
- Les autres services gardent leurs fenêtres actuelles, sans changement.
- La fenêtre doit être **fluide** et **la plus intuitive possible** pour des utilisateurs qui ne l'ont
  jamais vue. Aujourd'hui elle affiche d'un bloc le réglage (rare, une fois par projet) et un tableau de
  92 lignes / ~250 listes d'indices (HOTEL DIEU), redessiné en entier à chaque clic (le curseur se perd
  quand on modifie un N°).

## 2. Objectifs, non-objectifs, anti-objectifs

- Objectifs : une seule entrée en Synthèse ; deux onglets « Documents » (l'usage courant) et
  « Réglages » (la codification) ; liste groupée par zone et repliable ; mises à jour ligne par ligne
  sans perte du curseur ; confirmation dans la fenêtre ; retour clair après création.
- Non-objectifs : changer ce qui est écrit dans Grist (mêmes actions, mêmes règles R1–R15 du lot
  précédent) ; les terminaux (à expliquer par l'utilisateur) ; les autres services.
- Anti-objectifs : une fenêtre plus lente qu'aujourd'hui ; perdre une donnée saisie en changeant
  d'onglet ; un utilisateur en lecture seule qui pourrait écrire.

## 3. Approches

- **Retenue — deux onglets** « Réglages » / « Documents », dans cet ordre de gauche à droite (validée par l'utilisateur sur maquette ; ordre inversé à sa demande le 2026-12-18).
- Écartée — assistant en 3 étapes : rassurant au premier usage, ralentit chaque usage suivant alors
  que le réglage change rarement.
- Écartée — page unique remise en ordre : reste un mur de 92 lignes.

## 4. Entrées (Synthèse seulement)

- Liste de plans : le clic sur « Ajouter documents » ouvre la fenêtre du planning quand le service
  courant est Synthèse (vérifié **au clic**, pas au chargement), sinon l'ancienne fenêtre. Le bouton
  `#btn-creer-depuis-planning` et `ListeDePlan/synthese-plan-button.js` disparaissent.
- Données d'entrée : une seule option « Ajouter documents » ; à sa sélection, Synthèse → fenêtre du
  planning, sinon l'ancienne fenêtre unifiée. L'option `createFromPlanning` disparaît.
- Conséquence acceptée : en Synthèse, plus d'ajout d'un document isolé hors étage ; on passe par
  « + étage ».

## 5. La fenêtre

```
┌ Ajouter des documents — HOTEL DIEU ─────── [Réglages •] [Documents] ✕ ┐
│ Types : ☑ Réseaux RSX  ☑ Réservations RES  ☐ Terminaux  ☐ Fonds de plan│
│ Étages : ZONE 1A  ☑ tout   RDB RDH R01 R02 R03 R04  + étage            │
│          ZONE 2A  ☑ tout   RDB … R06                + étage            │
│ [Tout déplier] [Tout replier]                92 à créer · 0 problème   │
│ ▾ ☑ ZONE 1A · Z1A — 14 documents · 14 à créer · 3000–4500              │
│   ☑ 3000  HTD-PET-Z1A-RCB-SYT-EXE-RSX  RSX RDB  4 données  C1 0 C2 A C3 B  Nouveau │
│ ▸ ☑ ZONE 2A · Z2A — 16 documents · 16 à créer · 3001–4701              │
│                                              [ Créer 92 documents ]   │
└────────────────────────────────────────────────────────────────────────┘
```

- **Titre** « Ajouter des documents — {projet} » ; onglets en haut à droite ; ✕ garde l'id `sdp-close`.
- **Onglet par défaut** : « Réglages » si le service n'a pas encore de codification enregistrée ou si
  elle est illisible (bandeau rouge actuel) ; sinon « Documents ». Changer d'onglet ne perd rien.
- **Documents** :
  - Types : une pastille à cocher par type (nom + code) ; c'est le réglage `selected` du type.
  - Étages : une ligne par zone, case « tout » (à moitié cochée si partiel), pastilles d'étage,
    étages ajoutés à la main ✎ avec ✕, « + étage » (saisie avec la liste des niveaux, Entrée / Échap).
  - Liste : un groupe repliable par zone ; en-tête avec case de groupe (coche/décoche ses lignes),
    nombre de documents, à créer, problèmes, plage de N°. Groupes **fermés par défaut**, sauf ceux qui
    contiennent un problème ; « Tout déplier » / « Tout replier ». Les lignes d'un groupe fermé ne
    sont pas construites.
  - Ligne : case ; N° et nom modifiables (aspect texte, champ au survol / focus, validés à Entrée ou
    en quittant le champ) ; code type ; niveau (✎) ; « N données » (liste au survol) ; tâches en
    pastilles courtes « C1 0 » — un clic ouvre la liste des indices permis, « non reliée » en premier ;
    une tâche reliée à un autre document est grisée « C2 ↗ 3100 » ; statut en badge coloré.
    Ligne « Existe » : grisée, N° et nom en texte.
  - Pied : message, résumé, bouton principal « Créer N documents » (désactivé avec la raison affichée
    s'il n'y a rien à créer ou en lecture seule).
- **Confirmation dans la fenêtre** (plus de `confirm()` du navigateur) : le pied devient « Créer 92
  documents, 184 données d'entrée et relier 230 tâches ? [Annuler] [Confirmer] ». Échap pendant la
  confirmation annule la confirmation seulement.
- **Après création** : la fenêtre reste ouverte, relit les tables hors cache, affiche « 92 documents
  créés. » ; les lignes passent à « Existe ». Les contrôles d'écriture (relecture, conflit de
  codification, comptes identiques) restent ceux d'aujourd'hui.
- **Réglages** : trois cartes.
  1. « Nom des documents » : éléments glissables (Texte, Zone, Niveau, Type, Numéro — « + Ajouter un
     élément »), séparateur, « si vide », exemple en grand.
  2. « Zones et niveaux » : nom → code, ordre ↑↓, rappel « L'ordre sert à la numérotation ».
  3. « Types de document » : une carte par type — « à créer par défaut », code ; Numérotation :
     départ, + par niveau, + par zone, chiffres min., et un exemple calculé (« RDB · Z1A → 3000 ·
     R01 · Z1A → 3200 · RDB · Z2A → 3001 ») ; Planning : tâche du planning, indices (« un par cycle,
     ex. 0 A B ») ; Données d'entrée : cases à cocher.
  - Pied : « Enregistrer le réglage », « Continuer vers Documents → ». Un point « • » sur l'onglet et
    « Réglages modifiés, non enregistrés » tant que le réglage diffère de celui enregistré (« Créer »
    l'enregistre aussi, comme aujourd'hui).

## 6. Fluidité

- Clic (case, pastille, indice) : recalcul immédiat ; frappe dans les réglages : recalcul différé
  150 ms ; la carte en cours de frappe n'est pas redessinée.
- Après recalcul, seules les lignes dont l'affichage change sont remplacées (clé de ligne +
  signature) ; le champ qui avait le focus le retrouve, avec la sélection du texte.
- Changer d'onglet ne fait que montrer / cacher un panneau.

## 7. Laissé au constructeur

Couleurs exactes des badges (dans la palette actuelle de la fenêtre), découpage interne des fichiers
de vue, libellés d'infobulles.
