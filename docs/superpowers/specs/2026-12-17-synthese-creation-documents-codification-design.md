# Synthèse — Créer les documents depuis le planning, avec une codification

Date : 17/12/2026. Widgets : `ListeDePlan` et `Reference2` (Données d'entrée), un module partagé dans
`shared/`, et la synchronisation de `ListeDePlan` / `Planning Projet`. Branche : `feature/LissageStructure`.
Rien n'est commité par l'assistant : l'utilisateur teste sur localhost puis commite.

## 1. Intention

En Synthèse, chaque projet compte des dizaines de plans : un par zone, par niveau et par type.
L'hôtel-Dieu en compte 144, avec 592 lignes de données d'entrée. Aujourd'hui, on les saisit un par un
dans la liste de plans, ou avec le « motif » de la fenêtre « Ajouter documents ». Le nom et le N° de
chaque plan sont tapés à la main, alors qu'ils suivent une règle fixe. Rien ne relie ensuite un plan
aux tâches du planning qui le produisent.

Le planning Synthèse connaît déjà les zones, les étages et les tâches de chaque cycle. On veut :

- partir du planning pour proposer tous les documents d'un coup, avec leurs données d'entrée ;
- construire leur nom et leur N° avec une **codification** propre au projet, rangée dans
  `Projets2.Codification` (colonne texte créée par l'utilisateur) ;
- relier chaque tâche de cycle à l'indice qu'elle produit. Par exemple, « PLAN DE SYNTHESE RESEAUX
  NIV RDB » du cycle 1 produit l'indice 0 du plan de réseaux de cet étage et de cette zone, celle du
  cycle 2 l'indice A, celle du cycle 3 l'indice B ;
- que la tâche passe à « réalisée » quand cet indice est diffusé dans la liste de plans.

La codification ne sert qu'à la Synthèse pour l'instant. Son format doit permettre d'ajouter un autre
service plus tard sans rien casser.

Exemple réel (hôtel-Dieu, données avant reprise) : le plan de réseaux du R+1 de la zone 1A s'appelle
`HTD-PET-Z1A-R+1-SYT-EXE-RSX` et porte le N° 3200. Ce N° se lit ainsi :

| Partie | Valeur | Signification |
|---|---|---|
| Départ du type | 3000 | réseaux |
| + 100 par niveau | + 2 × 100 | R+1 est le 3ᵉ niveau : RCB, RCH, R+1 |
| + 1 par zone | + 0 × 1 | 1A est la 1ʳᵉ zone |

Les réservations partent de 4000.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**

- Une entrée **« Créer depuis le planning »**, en service Synthèse seulement, à deux endroits :
  - dans la liste de plans, un bouton à côté de « Ajouter documents » ;
  - dans Données d'entrée, une option sous « Ajouter documents », à la fin de la liste « Document : ».
- Un réglage **Codification**, par projet et par service, enregistré dans `Projets2.Codification`. Il
  contient :
  - les morceaux du nom, dans l'ordre voulu : texte fixe, zone, niveau, type, numéro ;
  - le séparateur, et la marque d'une valeur vide (« - ») ;
  - les correspondances zone → code (ZONE 1A (BAT A3, A4) → Z1A) et niveau → code (RDB → RCB) ;
  - pour chaque type : son code, sa règle de N° (départ, pas par niveau, pas par zone), la tâche du
    planning qu'il suit, ses indices et ses données d'entrée par défaut.
- Une fenêtre qui part des étages du planning, permet d'ajouter à la main les étages absents du
  planning, montre un aperçu modifiable ligne par ligne, puis crée tout en une seule écriture : les
  documents de la liste de plans, les lignes de données d'entrée et le lien sur les tâches.
- Le lien tâche ↔ indice, proposé automatiquement (0, A, B… dans l'ordre des cycles) et modifiable,
  avec des indices toujours croissants d'un cycle au suivant.
- Rouvrir la fenêtre plus tard relie ce qui manque, par exemple un étage ajouté au planning après
  la création de ses documents. Les documents existants ne sont pas recréés.
- Une tâche reliée passe à « réalisée » quand son indice est diffusé dans la liste de plans. Son
  indice s'affiche alors avec une coche dans le tableau Synthèse (§9).
- Le N° reste libre : départ et pas au choix, N° modifiable à la main dans l'aperçu, puis dans la
  liste de plans, où le lien suit le nouveau N°.

**Non-objectifs (version 1)**

- Pas d'autre service que la Synthèse. Le format est prévu pour, mais le bouton n'apparaît qu'en
  Synthèse.
- Pas de reprise des documents existants : à l'hôtel-Dieu, l'utilisateur repart d'une sauvegarde où
  seul le planning existe.
- Les terminaux suivront une règle que l'utilisateur expliquera plus tard. En version 1, tout type
  peut être créé ; un type pour lequel aucune tâche n'est choisie est créé sans lien.
- Pas de date limite calculée pour les données d'entrée Synthèse : elles gardent la date par défaut
  d'aujourd'hui.
- Pas de dates prévues par indice dans la liste de plans.
- Pas de contrôle des indices croissants quand on modifie la colonne Indice à la main dans
  Planning Projet. La fenêtre est l'endroit qui garantit l'ordre.

**Anti-objectifs (ce qui serait un échec même si « ça marche »)**

- Créer deux fois un même document : même projet, même service, même N° et même type.
- Toucher aux tâches ou aux documents d'un autre service. Onze N° de l'hôtel-Dieu existent aussi en
  Structure (3002, 3100, 4100…).
- Changer le comportement des créations « Manuel » et « Avec motif » existantes.
- Demander une nouvelle table Grist. La seule colonne nouvelle est `Projets2.Codification`, déjà
  créée.

## 3. Contraintes

- **Widgets en JavaScript simple.**
  - `ListeDePlan` et `Reference2` chargent des scripts classiques. Le code partagé est un module
    UMD dans `shared/`, comme `shared/document-types-core.js` : il pose un global, et il est exporté
    pour Node. Il est testé en `.cjs` dans `shared/tests/`.
  - `Planning Projet` est en modules ES.
- **Écritures.**
  - Toutes passent par `grist.docApi.applyUserActions`, à travers le contexte de service partagé
    (`GristServiceContext`). Celui-ci écrase `Service` avec le service choisi et n'autorise
    l'écriture que si ce service est le service d'origine de l'utilisateur (`Team.Service`).
  - La création se fait en une seule écriture : si une partie échoue, rien n'est créé.
- **Indices.** Ordre 0 < A < B < … < Z, la règle de `getIndiceRank`
  (`gestion-depenses2/assets/js/utils/planningRealisation.js`).
- **Planning Synthèse** (`Planning_Projet`, service Synthese) :
  - Une ligne-étage a `Etage` = vrai ; son nom est dans `Taches`, sa zone dans `Zone`.
  - Une tâche d'étage a `Groupe` = nom de l'étage, la même `Zone` et `Type_doc` vide. `Parent` désigne
    son cycle ou son sous-groupe, et `Nature` vaut Cycle, Sous-groupe, Reunion, Demarrage ou Signature.
  - Dans un étage, les cycles sont rangés par la colonne `Ordre`, puis par id (`placeFloorContent`
    dans `Planning Projet/assets/js/services/syntheseTaskModel.js`).
  - Comparaison des zones et des étages : `zoneKeyOf` et `floorKeyOf` (même fichier). « R+1 » ≠ « R1 ».
- **Zones du projet** : `fetchProjectZones` du contexte partagé (les zones appartiennent au projet).
- **`Projets2`** : un projet peut avoir plusieurs lignes. On lit la première valeur non vide et on
  écrit la même valeur sur toutes ses lignes, comme `Synthese_Parametre`
  (`buildParametreActions` dans `Planning Projet/assets/js/services/syntheseFloorParameter.js`).
- **Fins de ligne mélangées.** `ListeDePlan/*.js` mélange CRLF et LF, comme `Reference2/js/legacy.js`.
  Une modification doit garder les fins de ligne d'origine.

## 4. Approches

**A. Un module partagé, chargé par les deux widgets (retenue).** Deux fichiers dans `shared/` :

- un noyau pur, sans Grist ni affichage : la codification, les N°, le choix des tâches, les indices,
  les statuts et les actions d'écriture. Il se teste avec Node.
- la fenêtre, qui affiche, lit Grist, puis appelle le noyau.

Les deux widgets ajoutent seulement un bouton et deux balises `<script>`. Une seule logique, deux
entrées.

**B. Ajouter un onglet « Depuis le planning » à chaque fenêtre « Ajouter documents ».** Écarté.
`Reference2/js/legacy.js` est déjà une copie de la création de `ListeDePlan`. Une deuxième copie
divergerait vite.

**C. Mettre la fenêtre dans Planning Projet, vue Synthèse.** Écarté. Le planning y est déjà chargé,
mais l'utilisateur a demandé la liste de plans et Données d'entrée.

**Où ranger le lien tâche ↔ indice.**

- Retenu : sur les lignes de tâche elles-mêmes, dans `ID2` (= N° du document) et `Indice`. Ces
  colonnes existent, s'affichent déjà dans le tableau Synthèse et restent en place quand on renomme
  un étage.
- Écarté : une table de liens, qui obligerait à créer une table et à la tenir à jour à chaque
  suppression de tâche.

## 5. Le réglage « Codification »

### 5.1 Format

JSON dans `Projets2.Codification`, rangé par service. Un service absent prend le réglage par défaut
(§5.4). Les clés inconnues sont gardées à l'enregistrement, pour qu'une version future ne perde rien.

```json
{
  "v": 1,
  "services": {
    "Synthese": {
      "separator": "-",
      "empty": "-",
      "segments": [
        { "kind": "text", "value": "HTD" },
        { "kind": "text", "value": "PET" },
        { "kind": "zone" },
        { "kind": "level" },
        { "kind": "text", "value": "SYT" },
        { "kind": "text", "value": "EXE" },
        { "kind": "type" }
      ],
      "zones": [
        { "name": "ZONE 1A (BAT A3, A4)", "code": "Z1A" },
        { "name": "ZONE 2A (BAT C)", "code": "Z2A" }
      ],
      "levels": [
        { "name": "RDB", "code": "RCB" },
        { "name": "RDH", "code": "RCH" },
        { "name": "R01", "code": "R+1" }
      ],
      "manualFloors": [
        { "zone": "ZONE 1A (BAT A3, A4)", "level": "R05" }
      ],
      "documents": [
        { "zone": "ZONE 1A (BAT A3, A4)", "level": "R01", "type": "PLAN DE RESEAUX", "number": "3200" }
      ],
      "types": [
        {
          "type": "PLAN DE RESEAUX",
          "code": "RSX",
          "start": 3000,
          "levelStep": 100,
          "zoneStep": 1,
          "digits": 0,
          "task": "PLAN DE SYNTHESE RESEAUX NIV {E}",
          "indices": ["0", "A", "B"],
          "emitters": ["Plan d’exécution CVC", "Plan d’exécution ELE", "Plan d’exécution PLB", "Plan d’exécution SPK"]
        }
      ]
    }
  }
}
```

**Morceaux** (`segments`) :

| `kind` | Valeur |
|---|---|
| `text` | Le texte saisi, toujours le même |
| `zone` | Le code de la zone du document |
| `level` | Le code du niveau |
| `type` | Le code du type |
| `number` | Le N° du document |

Un morceau dont la valeur est vide prend la marque `empty`. Exemple : un document sans zone ni niveau
donne `HTD-PET---…`, comme sur la capture de l'utilisateur.

**Ordre.** L'ordre des listes `zones` et `levels` compte : il donne le rang qui sert au N°. Une zone ou
un niveau trouvé dans le planning mais absent de la liste s'ajoute à la fin, avec un code proposé
(§5.4).

**Registre des documents créés** (`documents`). Chaque document créé par la fenêtre y est noté avec
sa zone, son niveau, son type et son N° final, y compris un N° modifié à la main dans l'aperçu.

- À la réouverture, la fenêtre retrouve un document par ce registre, et non en recalculant son N°.
- Changer l'ordre des niveaux, ajouter un sous-sol en tête ou changer un départ ne modifie donc que
  les N° proposés pour les nouveaux documents. Un document existant n'est jamais confondu avec celui
  d'un autre niveau.
- Une entrée dont le N° n'existe plus dans la liste de plans (document supprimé) est ignorée, puis
  retirée au prochain enregistrement.

C'est mon choix. La liste de plans n'a pas de colonne « niveau », et c'est la seule façon fiable de
savoir à quel niveau appartient un document. Taille : environ 60 caractères par document, soit
environ 9 000 caractères pour l'hôtel-Dieu.

### 5.2 Le N°

`N° = départ + rang du niveau × pas par niveau + rang de la zone × pas par zone`. Les rangs partent
de 0. Pour l'hôtel-Dieu : départ 3000, pas par niveau 100, pas par zone 1, d'où 3200 pour R+1 en
zone 1A.

**Le N° reste libre.** C'est une demande de l'utilisateur.

- Le départ et les deux pas sont des entiers positifs ou nuls, au choix, pour chaque type. Avec un pas
  à 0, la zone ou le niveau ne compte pas dans le N°.
- Un nombre de chiffres minimal peut compléter le N° par des zéros à gauche (`digits`, par exemple
  4 → 0300). Par défaut, il n'y en a pas.
- Chaque N° proposé se modifie à la main dans l'aperçu, ligne par ligne, avant la création. Un N°
  saisi est du texte libre de 50 caractères au plus (`MAX_CODE_LENGTH`).
- Le N° d'un document déjà créé se change plus tard dans la liste de plans, comme aujourd'hui. Les
  tâches reliées et le registre suivent (§7.5).

### 5.3 Le nom du document

`Designation` (liste de plans) et `NomDocument` (données d'entrée) reçoivent la codification
complète, comme à l'hôtel-Dieu aujourd'hui. Il n'y a pas de colonne « nom » séparée. Le nom reste
modifiable dans l'aperçu.

### 5.4 Valeurs par défaut (projet sans réglage)

- Morceaux : `zone`, `level`, `type`, avec le séparateur « - » et la marque vide « - ».
- Zones : les zones du projet, dans l'ordre de `fetchProjectZones`. Le code proposé est « Z » suivi du
  mot qui suit « ZONE » : « ZONE 1A (BAT A3, A4) » → « Z1A ». Sinon, c'est le nom sans espaces.
- Niveaux : les étages trouvés dans le planning, dans l'ordre où ils se présentent. Le code proposé
  est le nom de l'étage.
- Types : les quatre types de base de la Synthèse (`shared/document-types-core.js`), dans cet ordre :

  | Type | Code | Départ | Tâche suivie |
  |---|---|---|---|
  | PLAN DE RESEAUX | RSX | 1000 | « PLAN DE SYNTHESE RESEAUX NIV {E} », si cette tâche existe |
  | PLAN DE RESERVATIONS | RES | 2000 | « PLAN DE SYNTHESE RESERVATIONS NIV {E} », si cette tâche existe |
  | PLAN DE TERMINAUX | TER | 3000 | aucune |
  | FONDS DE PLAN | FDP | 4000 | aucune |

  Pour tous les types : pas par niveau 100, pas par zone 1, indices 0, A, B, C…, et aucune donnée
  d'entrée.

Ces défauts sont mon choix. L'utilisateur les corrige dans la fenêtre.

## 6. La fenêtre « Créer depuis le planning »

### 6.1 Ouverture

- L'entrée n'apparaît que si le service choisi est Synthèse.
- Elle est désactivée en lecture seule, comme les autres entrées d'ajout du widget. Dans la liste de
  plans, c'est le traitement du bouton « Ajouter documents ». Dans Données d'entrée, c'est celui de
  l'option « Ajouter documents », marquée `data-reference-write-option`
  (`Reference2/js/legacy.js`, vers la ligne 8000).
- La fenêtre porte sur le projet choisi dans le widget. Elle se ferme sans rien écrire si le projet ou
  le service change.

### 6.2 Contenu

```
┌ Créer depuis le planning — HOTEL DIEU ───────────────────────────────────────┐
│ ① Codification   [HTD] [PET] [Zone] [Niveau] [SYT] [EXE] [Type]  [+ morceau]  │
│                  séparateur [-]  valeur vide [-]                              │
│                  exemple : HTD-PET-Z1A-R+1-SYT-EXE-RSX                         │
│ ② Correspondances                                                              │
│    Zones   ZONE 1A (BAT A3, A4) → [Z1A]   ZONE 2A (BAT C) → [Z2A]  …   ↑↓     │
│    Niveaux RDB → [RCB]  RDH → [RCH]  R01 → [R+1]  …                    ↑↓     │
│    Types   ☑ PLAN DE RESEAUX  [RSX] départ [3000] +[100]/niveau +[1]/zone     │
│              tâche [PLAN DE SYNTHESE RESEAUX NIV {E} ▾]  indices [0 A B]      │
│              données d'entrée ☑CVC ☑ELE ☑PLB ☑SPK                             │
│            ☑ PLAN DE RESERVATIONS  …                                           │
│ ③ Étages   ZONE 1A : ☑RDB ☑RDH ☑R01 ☑R02 ☑R03 ☑R04 ☑R05✎  [+ étage]         │
│            ZONE 2A : …                                                         │
│ ④ Aperçu                                                    138 à créer · 6 ⚠ │
│   ☑ 3200  HTD-PET-Z1A-R+1-SYT-EXE-RSX  Z1A R01  4 DE  C1→0 C2→A C3→B  Nouveau │
│   ☑ 3500  HTD-PET-Z1A-R+4-SYT-EXE-RSX  Z1A R05  4 DE  —            Sans tâche │
│                                  [Enregistrer le réglage]  [Créer 138]  [✕]   │
└───────────────────────────────────────────────────────────────────────────────┘
```

**① Codification**

- Les morceaux s'affichent comme des étiquettes. On les range avec des flèches ou par glisser-déposer,
  on en ajoute (texte, zone, niveau, type, numéro) et on en retire.
- L'exemple se met à jour à chaque changement.

**② Correspondances**

- Zones et niveaux : on modifie le code et l'ordre.
- Types : seuls les types cochés sont créés. Pour chaque type :
  - **Tâche** : choisie dans une liste. Cette liste contient les noms de tâche trouvés dans les étages
    Synthèse du projet, où le nom de l'étage est remplacé par `{E}`, plus « aucune ».
  - **Indices** : la suite, modifiable, qui s'applique dans l'ordre des cycles.
  - **Données d'entrée** : les émetteurs de la table `Emetteurs` du service, plus ceux déjà utilisés
    dans le projet, comme dans « Ajouter documents » aujourd'hui.

**③ Étages**

- Par zone : les étages trouvés dans le planning, tous cochés au départ.
- « + étage » ajoute à une zone un étage absent du planning. On le choisit dans la liste des niveaux,
  ou on tape un nouveau niveau, qui s'ajoute alors à la liste. Un étage ajouté à la main porte la marque ✎.
- Les étages ajoutés à la main sont gardés dans `manualFloors`. Quand le planning contient ensuite cet
  étage, ils ne sont plus marqués ✎.

**④ Aperçu**

Une ligne par zone × étage coché × type coché. Dans chaque ligne, on peut modifier le N°, le nom et
les indices de chaque tâche reliée. Décocher une ligne l'exclut.

### 6.3 Statut de chaque ligne

| Statut | Quand | Ce que la création fera |
|---|---|---|
| **Nouveau** | Le registre n'a pas ce zone × niveau × type, et aucun document n'a ce N° | Crée le document, ses données d'entrée, et relie les tâches |
| **Existe** | Le registre a ce zone × niveau × type, et son N° est encore dans la liste de plans | Ne crée rien ; relie les tâches pas encore reliées ou modifiées. Le N° et le nom affichés sont ceux du document existant |
| **Sans tâche** | L'étage n'est pas dans le planning, ou le type n'a pas de tâche | Crée le document, sans lien |
| **⚠ N° pris** | Le N° proposé est déjà porté, dans le projet et le service, par un document hors registre ou d'un autre type, ou par une autre ligne de l'aperçu | Bloque la création jusqu'à correction du N° |
| **⚠ Tâche déjà reliée** | Une tâche porte déjà le N° d'un autre document existant | La laisse telle quelle, sauf si l'utilisateur choisit de la relier ici |
| **⚠ Introuvable** | Le registre a ce zone × niveau × type, mais son N° n'est plus dans la liste de plans : document supprimé, ou N° changé ailleurs que dans la liste de plans | Ligne décochée au départ, pour ne pas créer de doublon sans le vouloir. Si on la coche, elle se crée comme « Nouveau » |

Le N° d'une ligne « Existe » s'affiche sans se modifier dans la fenêtre. Il se change dans la liste de
plans (§7.5).

**Un N° par document, tous types confondus.** Une tâche ne garde que le N° (`ID2`), sans le type. Dans
la Synthèse d'un projet, un N° ne doit donc désigner qu'un seul document, quel que soit son type :
d'où la règle « ⚠ N° pris » ci-dessus. Ce contrôle est propre à la fenêtre : ailleurs, l'identité
reste N° + type. C'est mon choix.

**Tâche qui porte déjà un N°.** Le modèle d'étage (`Synthese_Parametre`) permet de donner un N° et un
indice à une tâche, et ces valeurs se recopient sur chaque étage. On peut aussi les taper à la main.

- Un `ID2` qui ne correspond à aucun document Synthèse du projet compte comme vide : la fenêtre peut
  le remplacer.
- Un `ID2` qui correspond à un document existant est respecté : statut « ⚠ Tâche déjà reliée ».

C'est mon choix.

### 6.4 Boutons

- **Enregistrer le réglage** écrit seulement `Projets2.Codification`.
- **Créer N** écrit le réglage et toutes les lignes en une seule écriture (§8), puis ferme la fenêtre.
  Avant d'écrire, une confirmation résume ce qui sera fait : « 138 documents, 552 données d'entrée,
  230 tâches reliées ».

## 7. Lien tâche ↔ indice

### 7.1 Tâches d'un document

Pour la zone Z, l'étage E et le type T, les tâches sont les lignes `Planning_Projet` qui vérifient
toutes ces conditions :

- même projet ;
- service Synthèse ;
- `Etage` faux et `Type_doc` vide ;
- `zoneKeyOf(Zone)` = `zoneKeyOf(Z)` ;
- `floorKeyOf(Groupe)` = `floorKeyOf(E)` ;
- le nom, comparé sans accents ni casse, égal à la tâche du type où `{E}` est remplacé par le nom de
  l'étage.

**Ordre des tâches.** On classe d'abord par rang du cycle de premier niveau qui contient la tâche,
dans l'ordre de la vue Synthèse : `Ordre`, puis id. À rang égal, on classe par place de la tâche dans
ce cycle. Une tâche hors cycle passe en dernier.

### 7.2 Indices proposés

La k-ième tâche reçoit le k-ième indice de la suite du type. Au-delà de la fin de la suite,
l'alphabet continue.

Exemple à l'hôtel-Dieu, où le planning a 4 cycles :

| Type | Tâches trouvées | Indices proposés |
|---|---|---|
| Réseaux | cycles 1, 2, 3 | 0, A, B |
| Réservations | cycles 3, 4 | 0, A |

Dans l'aperçu, chaque tâche a une liste d'indices qui ne propose que des valeurs plus hautes que la
tâche précédente. Exemple : si l'utilisateur met B au cycle 2, le cycle 3 passe à C s'il était à B
ou en dessous. Une tâche peut aussi être mise à « non reliée ».

### 7.3 Ce qui est écrit

Sur chaque tâche reliée : `ID2` = N° du document, `Indice` = indice. Une tâche « non reliée » qui
portait ce N° est vidée (`ID2` et `Indice` à "").

### 7.4 Relancer la fenêtre

La fenêtre recalcule tout. Les documents déjà créés passent en « Existe », retrouvés par le registre
(§5.1). Leurs tâches déjà reliées gardent leurs indices, qui s'affichent tels quels. Les tâches apparues depuis, par exemple sur un
étage d'abord ajouté à la main, sont proposées à relier.

### 7.5 Changer le N° d'un document plus tard

Dans la liste de plans, la modification de la cellule N° d'un document est déjà propagée par
`ListeDePlan/affichage.js` (`buildDocumentTextSyncActions`, vers 689-800) aux données d'entrée et à la
ligne miroir.

En Synthèse, la même écriture fait aussi deux choses :

- elle remplace l'ancien N° par le nouveau dans `ID2` des tâches Synthèse du projet qui portaient
  l'ancien N° ;
- elle met à jour l'entrée du registre (§5.1) dans `Projets2.Codification`.

Le lien et le registre restent donc justes.

Le nouveau N° doit respecter la règle « un N° par document, tous types confondus » (§6.3). Sinon, la
modification est refusée avec un message, comme les autres refus de cette cellule.

## 8. L'écriture

Une seule `applyUserActions`, dans cet ordre :

1. `Projets2.Codification` sur toutes les lignes du projet. Le réglage y est enregistré avec le
   registre complété des documents créés.
2. La liste de plans (`ListePlan_NDC_COF`) : un `BulkAddRecord` des documents « Nouveau » et « Sans
   tâche », avec les champs `Nom_projet`, `NumeroDocument`, `Type_document`, `Zone`, `Designation`,
   `Service`, sans indice. Ce sont les mêmes champs que `createDocumentsBatch`
   (`ListeDePlan/AjouterDocuments.js`).
3. `Planning_Projet` :
   - Une ligne miroir par document créé, avec les champs de `buildPlanningDocumentAddFields`
     (`ListeDePlan/AjouterDocuments.js`) : N°, nom, type, zone, service, sans date.
   - La ligne d'ancrage de zone, si elle manque, comme `buildPlanningZoneAnchorActionIfMissing`.
   - C'est ce que fait « Ajouter documents » aujourd'hui. Il faut le garder : ces lignes sont les seuls
     « documents » Synthèse du panneau de charge du planning-synchro (§10).
4. Données d'entrée (`References2`) : un `BulkAddRecord`, une ligne par document créé × donnée
   d'entrée de son type. Les champs sont ceux de `createDocumentsBatch` : `Reference` « _ »,
   `Indice` « - », `Recu` à la date par défaut, `DescriptionObservations` « EN ATTENTE », `DateLimite`
   à la date par défaut.
5. Les tâches : un `BulkUpdateRecord` de `ID2` et `Indice` (§7.3).

**Contrôles avant l'écriture**

- Les N° sont relus depuis Grist juste avant l'écriture (projet, service, N°, type), pour ne pas
  recréer un document ajouté entre-temps par quelqu'un d'autre.
- `Projets2.TypeDoc` n'est pas touché : la Synthèse ne s'en sert pas (`storesCustomTypesInProject`).

**Après l'écriture.** Les signaux de mise à jour des autres widgets partent comme après
« Ajouter documents » : `ListePlan_Sync` et le relais des données d'entrée.

## 9. Suivi de réalisation

Une tâche Synthèse reliée (avec `ID2` et `Indice`) est réalisée quand la liste de plans a, pour ce
projet et le service Synthèse, une ligne qui vérifie toutes ces conditions :

- `NumeroDocument` = `ID2` ;
- `Indice` = `Indice` de la tâche ;
- `DateDiffusion` remplie.

**Ce qui est écrit**

- Indice diffusé : la tâche reçoit `Realise` = 100 et `Date_Realise` = la date de diffusion.
- Indice plus diffusé (diffusion supprimée) : on remet `Realise` = 0 et `Date_Realise` vide.

Aucune saisie n'est écrasée : le tableau Synthèse n'a pas de colonne % réalisé, et le modèle des tâches
d'étage ne lit pas `Realise`. Ce % n'existe que pour les anciens segments `Type_doc` = SYNTHESE.

**Ce que l'on voit.** Aujourd'hui, rien dans la vue Synthèse ne montre qu'une tâche est faite :

- le tableau n'affiche ni % ni état ;
- le Gantt ne colore pas les tâches d'étage selon `Realise`.

Choix retenu, sur ma recommandation, l'utilisateur ayant dit « vas-y » :

- Dans le tableau Synthèse (`Planning Projet/assets/js/ui/syntheseTaskTable.js`), la cellule Indice
  d'une tâche dont `Realise` vaut 100 affiche l'indice suivi d'une coche (« A ✓ »).
- Au survol, la cellule affiche « Diffusé le JJ/MM/AAAA », d'après `Date_Realise`.
- La cellule reste modifiable comme aujourd'hui. La coche n'est qu'un affichage, et la valeur saisie
  reste l'indice seul.
- Pour cela, le modèle des tâches d'étage (`syntheseTaskModel.js`) lit `Realise` et `Date_Realise`.

Ce qui ne change pas :

- le Gantt ;
- les alertes de la vue Global (`globalChecks.js`, `checkFloor`), qui comparent la fin de la tâche à
  la date de coffrage.

**Ce qui ne change pas.** Les tâches Synthèse sans `ID2` gardent le comportement actuel : elles sont
ignorées par la synchronisation (`isSynthesePlanningTask`).

**Où la brancher.** La règle est une fonction pure du noyau partagé. Elle est appelée aux deux endroits
où tourne déjà la synchronisation liste de plans → planning :

- **`ListeDePlan/affichage.js`**, dans `syncPlanningProjetIndicesFromListeDePlan` (vers 917-1068).
  Elle s'y exécute quand on saisit une date de diffusion. Les tâches Synthèse y sont aujourd'hui
  écartées (vers 912-915) : les tâches reliées y prennent une branche à part.
- **`Planning Projet/assets/js/services/planningSyncCoordinator.js`** (vers 19-33 et 155-201). Elle
  s'y exécute à l'ouverture et au signal `ListePlan_Sync`. Les lignes Synthèse y sont aujourd'hui
  écartées (`isSyntheseRow`) : même chose.

Les modules ES de Planning Projet chargent le noyau UMD par un `import` de son fichier, puis lisent le
global, comme `gestion-depenses2/assets/js/utils/planningRealisation.js` le fait avec
`shared/planning-closure-core.js`.

## 10. Points vérifiés dans le code (17/12/2026)

**Lignes miroir** (lignes `Planning_Projet` de la Synthèse avec un `Type_doc`)

Le seul lecteur qui en a besoin est le **planning-synchro** :

- `bottom/documentCharge.js:95-98` les prend comme documents de la charge Synthèse ;
- `chargeAssignModal.js` aussi.

Sans elles, ce panneau serait vide. On garde donc leur création (§8, étape 3).

Les autres lecteurs n'en tirent rien en Synthèse, faute de dates :

- la synchronisation de la liste de plans : `Retards` y vaut toujours 0 ;
- le coordinateur de Planning Projet : les lignes vont dans la frise Structure, cachée en Synthèse ;
- le garde des zones : il compte aussi les documents de la liste de plans ;
- la vue Global ;
- la date limite de Reference2 : elle retombe sur la date par défaut ;
- Avancement et gestion-depenses2.

**`ID2` + `Indice` sur les tâches Synthèse**

C'est déjà prévu par le modèle (`syntheseTaskModel.js` : « une tâche Synthese garde son N° et son
indice »). Les colonnes sont modifiables dans le tableau Synthèse.

Aucune synchronisation existante ne les relie à un document : toutes demandent un type sur la ligne.
Les gardes sont dans :

- `planning-closure-core.js:222` ;
- `planningReferenceDeadlines.js:306, 397` ;
- `affichage.js:978` ;
- `planningSyncCoordinator.js:31` ;
- `documentCharge.js:96` ;
- `projectService.js:575-581` de gestion-depenses2.

**Trois recherches acceptent un document sans type**

- La suppression en cascade de `ListeDePlan/contextMenu.js`, vers 877.
- La synchronisation des textes de `ListeDePlan/affichage.js`, vers 720-730.
- `findPlanningIndex` de `Reference2/js/legacy.js`, vers 1974-2013 : avec un type vide, elle trouve une
  tâche qui porte le même `ID2` si aucun nom n'est donné.

Les deux premières demandent aussi le même nom, et un nom de tâche n'est jamais une codification. Le
risque reste faible, mais il est réel. **À faire :** ces trois recherches ignorent les tâches Synthèse,
avec la même règle que `isSynthesePlanningTask` : service Synthèse, `Type_doc` vide, `Taches` rempli.
Ainsi, une tâche reliée n'est jamais supprimée, renommée ou prise comme ancre de date limite à la
place d'un document.

**Autres créateurs de lignes miroir**

`Reference2/js/legacy.js` (vers 4329, 5816, 7432) et `creation-projet/app.js` (vers 2862) en créent
aussi. Ils ne changent pas.

## 11. Laissé au constructeur

- La disposition exacte de la fenêtre et son style, dans l'esprit des fenêtres « Ajouter documents »
  existantes.
- La façon de lire `Planning_Projet`, `Emetteurs`, `ListePlan_NDC_COF` et `Projets2` depuis chaque
  widget. On réutilise ce que le widget lit déjà quand c'est possible.
- Le découpage en fonctions du noyau partagé, et ses tests.
