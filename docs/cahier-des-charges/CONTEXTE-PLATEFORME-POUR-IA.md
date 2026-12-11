# Description détaillée de la plateforme existante — contexte pour un cahier des charges

## 0. À lire en premier

### 0.1 Ce que contient ce document et pourquoi
Ce document décrit en détail une plateforme qui existe et sert déjà dans un bureau d'études de construction. Je vais te demander de rédiger un cahier des charges pour des **ajouts** à cette plateforme ; ils sont décrits à la fin (chapitre 10).

Ce document te sert à comprendre l'existant : ce que les utilisateurs voient, ce qu'ils font, et ce que l'outil fait pour eux. Il ne demande rien par lui-même.

Il est volontairement très détaillé : libellés exacts des boutons entre « », messages, règles de calcul. Ainsi, quand un ajout touche un écran, tu sais précisément ce qui s'y trouve déjà, et tu peux t'y raccorder sans contredire l'existant.

### 0.2 Règles de rédaction du cahier des charges
1. **Lecteurs.** Ce sont des personnes du bureau d'études, non informaticiennes : chargés d'études, projeteurs, ingénieurs, responsables d'affaire, direction. Décris tout de leur point de vue : ce qu'elles voient, ce qu'elles font, ce que l'outil répond. N'emploie aucun terme technique (pas de « base de données », « table », « colonne de la base », « widget », « API », « code »).
2. **Partir de l'existant.** Réutilise le vocabulaire, les noms d'écrans et les libellés de ce document. Un ajout qui modifie un écran existant dit ce qui change par rapport à ce qui est décrit ici.
3. **Ne pas redécrire.** Ne reprends de l'existant que ce qu'il faut pour comprendre les ajouts. Le cahier des charges porte sur les ajouts.
4. **Ne rien inventer.** S'il manque une information, écris « à préciser ». Les mentions « (à vérifier) » de ce document signalent des points incertains : ne t'appuie pas dessus comme sur un fait.
5. **Fonctions désactivées.** Les fonctions listées sous « Fonctions présentes mais désactivées » n'existent pas pour l'utilisateur. Ne les présente pas comme disponibles.
6. **Libellés.** Certains libellés sont écrits sans accents à l'écran (« Editer », « Annee », « Depenses »…) : c'est l'état actuel, recopié fidèlement. Ce n'est pas une faute de ce document.

### 0.3 Plan du document
1. Le métier et le vocabulaire
2. Vue d'ensemble : les écrans et l'enchaînement du travail
3. Les règles communes à tous les écrans (projet, service, droits)
4. Le suivi des documents : Références projet, En attente, Liste de plans, Bordereau
5. Planning Projet : vue Structure / Topographie, vue Global, vue Synthèse
6. Le planning travaux (MS Project) et le plan de charge (Planning + Plan de charge)
7. L'économie et l'avancement : Gestion des dépenses, Gestion globale, Avancement des plans, Tableau de bord
8. Les personnes et l'administration : congés, taux d'occupation, création de projet, gestion de l'équipe, affectations
9. Ce qui circule entre les écrans
10. Ce que je veux ajouter

## 1. Le métier et le vocabulaire

### 1.1 Le métier
Le bureau d'études produit, pour chaque projet de construction, des **documents d'études** : plans de coffrage, plans d'armature, notes de calcul (NDC), plans de démolition, fonds de plan, coupes et détails. Chaque document :
- appartient à une **zone** du bâtiment ;
- passe par des **indices** successifs (0, A, B, C…), chacun diffusé à une date.

Pour produire un plan, il faut des **données d'entrée** fournies par d'autres intervenants : architecte, géomètre, bureau de contrôle, bureaux d'études techniques, entreprise. Certaines sont **bloquantes** : sans elles, le plan ne peut pas être produit. Leur date limite et leur retard sont suivis de près.

Les plans produits sont envoyés aux destinataires avec des **bordereaux de transmission** numérotés.

Le planning d'études doit rester cohérent avec le **planning des travaux** du chantier, que le service Méthodes établit sous Microsoft Project.

Il faut aussi piloter :
- l'**économie** du projet : budget par chapitre, dépenses prévues et réelles, facturation ;
- les **ressources** : qui travaille sur quel projet, combien de jours, quand, et avec quelles absences.

La plateforme couvre trois **services** du bureau d'études :
- **Structure** : plans de coffrage, d'armature, notes de calcul… ;
- **Synthèse** : synthèse des réseaux et réservations, étage par étage ;
- **Topographie**.

Elle a d'abord été construite pour Structure, puis étendue aux autres services.

### 1.2 Ce qu'elle remplace
Avant la plateforme, tout se faisait dans des fichiers Excel, qui posaient deux problèmes :
- des macros qui cassaient avec le temps ;
- des copies de fichiers que plus personne ne tenait à jour.

La plateforme est un **document partagé en ligne** (outil Grist), découpé en plusieurs écrans spécialisés. Une information y est saisie une seule fois, et se retrouve dans tous les écrans qui en ont besoin.

### 1.3 Vocabulaire

| Terme | Sens dans la plateforme |
|---|---|
| Projet | Un chantier suivi par le bureau d'études. Il a un **nom** et un **numéro**, et dépend d'une **DOP** (direction opérationnelle : « DOP 1 », « DOP 2 »…, ou « Sans DOP »). |
| Service | Structure, Synthese ou Topographie. Chaque donnée appartient à un service. On ne modifie que celles de son propre service. |
| Zone | Une partie du bâtiment (« Zone 1 », « BAT B »…). Les zones d'un projet sont communes à tous les services. « Sans zone » regroupe ce qui n'a pas de zone. |
| Étage / niveau | Pour Synthèse, un niveau d'une zone (« SS1 », « RDC », « R+1 »), avec son propre planning de tâches. Dans « Références projet », le mot « étage » désigne aussi un document. |
| Document / plan | Un livrable d'études. Il a un **N°**, une **désignation**, un **type** (COFFRAGE, ARMATURES, NDC, COUPES, DÉMOLITION, ou un type libre) et une zone. |
| Groupe / bloc | Un coffrage et ses armatures, dans la même zone. Ils se suivent dans le planning. |
| Indice | La version d'un plan : 0, puis A, B, C… Le **rang** d'un indice vaut 1 pour « 0 », 2 pour A, 3 pour B, etc. |
| Indice cible / visé | L'indice qui veut dire « plan terminé » pour un type de document. Par défaut A pour le coffrage, 0 pour les autres types. Il se règle par projet et par service. |
| « 0 Prev » | La date **prévue** de diffusion de l'indice 0. Ce n'est pas une diffusion. |
| Diffusion | L'émission d'un indice d'un plan, à une date. |
| Réalisation forcée | Déclarer qu'un plan est terminé à une date donnée, même s'il n'a pas atteint son indice cible. C'est réversible. |
| Donnée d'entrée / référence | Un élément reçu d'un émetteur pour un document : émetteur, référence, indice, date de réception, remarque (« Conservatoire » / « Officiel »), caractère bloquant, durée limite en semaines, date limite, retard. Une ligne « EN ATTENTE » est une donnée attendue mais pas encore reçue. |
| Émetteur | L'intervenant qui fournit une donnée d'entrée (architecte, BET…). |
| Bordereau | Une liste numérotée de plans envoyés, avec date et nombre d'exemplaires. Une fois marqué « Envoyé », il est figé. |
| Planning travaux / MS Project | Le planning de chantier du service Méthodes, importé depuis un fichier Microsoft Project. |
| Démarrage travaux | La date de début des travaux d'un élément, reprise du planning travaux. |
| Retard | Pour les plans : en jours ouvrés, entre l'échéance et aujourd'hui (ou la date de réalisation). Pour les données d'entrée : en jours calendaires, entre la date limite et la réception (ou aujourd'hui). |
| Jours ouvrés | Du lundi au vendredi, hors jours fériés français de métropole. |
| Plan de charge (prévisionnel) | Les jours prévus pour chaque personne, mois par mois, sur un projet et un service. |
| Pointage réel | Les jours réellement travaillés, par personne et par mois. |
| Taux journalier | Le coût d'une journée d'une personne sur un projet. Dépense = jours × taux. |
| Responsable de projet | Un ingénieur nommé pour un projet, qui a accès à l'économie de ce projet. |
| Administrateur | Une personne dont la case « Admin » est cochée dans l'annuaire. Elle voit tous les projets et accède aux écrans d'administration. |
| Lissage | Pour un projet, un nombre maximum de plans à produire par mois. L'outil calcule un planning cible qui avance les plans en trop. |

## 2. Vue d'ensemble : les écrans et l'enchaînement du travail

### 2.1 Liste des écrans

| Famille | Écran (titre affiché) | En une phrase |
|---|---|---|
| Créer et administrer | « Créer un nouveau projet » (Création de projet) | Assistant en 5 étapes : projet, budget, équipe, documents, émetteurs. |
| | « Gestion Équipe » | Annuaire des personnes, liste des DOP, renommage ou renumérotation d'un projet. |
| | « Affectations projets » | Qui a accès à quel projet, et qui en est responsable. |
| Suivre les documents | « Références projet » | Données d'entrée de chaque document, avec dates limites et retards ; création de documents. |
| | « En attente » | Camembert de ce qui est reçu, en attente, ou en attente bloquante. |
| | « Sélection Plans » (Liste de plans) | Liste des plans, dates de diffusion par indice, impression PDF, export Excel. |
| | « Bordereau de transmission » | Composer, figer et imprimer les bordereaux d'envoi. |
| Planifier | « Planning Projet » | Planning de production : frise Structure / Topographie, vue Synthèse (étages, cycles, Gantt), vue Global. |
| | « MS Project » | Planning travaux importé, relié au Planning Projet. |
| | « Planning + Plan de charge » | Planning en haut, charge des personnes en bas ; graphique et lissage des pics. |
| Suivre l'économie | « Gestion des Depenses de Projet » | Budget, équipe, charge, pointage, dépenses, facturation, alertes ; réservé aux responsables et administrateurs. |
| | « Gestion globale » | Les mêmes chiffres, cumulés sur plusieurs projets, filtrés par DOP. |
| | « Avancement des Plans » | Avancement par type de document, valeur faite, indice moyen. |
| | « Tableau de bord » | Pour les administrateurs : quels projets utilisent quelles fonctions (vert / orange / rouge). |
| Les personnes | « Time-Out — Congés & absences » | Absences à la demi-journée, sur un planning d'équipe. |
| | « Gestion Utilisateurs » (taux d'occupation) | Pourcentage de charge de chaque personne, semaine par semaine. |

### 2.2 L'enchaînement du travail, côté utilisateur
1. **Créer le projet.** Dans « Créer un nouveau projet » : nom, numéro, DOP, lignes de budget, équipe, liste des documents, émetteurs attendus. L'outil crée d'un coup :
   - le projet ;
   - ses lignes de budget ;
   - son équipe, qui ouvre l'accès au projet ;
   - les documents dans la liste de plans et dans le planning ;
   - une donnée d'entrée « EN ATTENTE » par document et par émetteur.
2. **Donner les accès.** Dans « Affectations projets », l'administrateur ajoute des personnes au projet et nomme le ou les responsables.
3. **Suivre les données d'entrée.** Dans « Références projet », on enregistre ce qui arrive des émetteurs. L'outil calcule les dates limites à partir du planning, ainsi que les retards. « En attente » montre ce qui manque.
4. **Planifier la production.**
   - Structure : dans « Planning Projet », on règle les durées de chaque document et on relie les documents au planning travaux importé dans « MS Project ». Les dates en découlent : diffusion du coffrage, des armatures, date limite des données d'entrée.
   - Synthèse : on construit le planning étage par étage, à partir d'un modèle d'étage, et on relie chaque étage au coffrage correspondant de Structure.
5. **Diffuser les plans.** Dans « Liste de plans », on saisit la date de diffusion de chaque indice. L'outil en déduit l'indice atteint, le pourcentage de réalisation et le retard, et les reporte dans le planning. On envoie les plans avec « Bordereau de transmission ».
6. **Prévoir la charge.** Dans « Planning + Plan de charge » ou dans « Gestion des dépenses », on saisit les jours prévus par personne et par mois, face aux échéances des plans. On peut lisser les pics de plans.
7. **Suivre l'économie.** Dans « Gestion des dépenses », on suit le budget, les dépenses prévues et réelles, la facturation et les alertes de retard. « Gestion globale » cumule plusieurs projets.
8. **Suivre les personnes.** Chacun pose ses absences dans « Congés et absences ». « Gestion Utilisateurs » montre le taux d'occupation de chacun.
9. **Piloter l'usage.** Le « Tableau de bord » montre aux administrateurs quels projets utilisent vraiment chaque fonction.

## 3. Les règles communes à tous les écrans

### 3.1 Rôle et utilisateurs
Ces règles valent pour tout le personnel du bureau d'études. Elles fixent trois choses :
- les projets que chacun voit ;
- le service dans lequel chacun peut modifier ;
- la façon dont l'outil reconnaît la personne connectée.

Il y a trois services : « Structure », « Synthese » (écrit sans accent dans les listes) et « Topographie ». Un autre nom de service saisi dans l'annuaire n'est pas reconnu.

### 3.2 Ce qu'on voit : le sélecteur projet / service
**La liste « Projet ».** Les écrans qui travaillent par projet et par service ont chacun une liste « Projet » en haut. Elle ne contient que les projets auxquels la personne a accès, classés par numéro. Ces écrans sont :
- données d'entrée, documents en attente, liste de plans, bordereaux ;
- planning, avancement, plan de charge ;
- suivi des dépenses, vues globales ;
- « Gestion Utilisateurs ».

**Le bloc « Service : ».** À droite de la liste « Projet », un encadré blanc contient :
- l'étiquette « Service : » ;
- une liste à trois choix : « Structure », « Synthese », « Topographie » ;
- une pastille d'état, parmi :
  - « Chargement… » (grise) pendant le calcul des droits ;
  - « Modification autorisée » (verte) quand on regarde son propre service ;
  - « Lecture seule » (orange) quand on regarde un autre service ;
  - « Aucun accès à ce projet » (rouge) quand aucun projet autorisé n'est sélectionné ; à sa place peut aussi s'afficher un message d'erreur en rouge.

La liste des services est grisée pendant le chargement, et quand aucun service n'est disponible.

**En lecture seule :**
- les boutons d'écriture sont grisés, avec un curseur d'interdiction. Ce sont ceux dont le libellé évoque une écriture : ajouter, créer, modifier, enregistrer, supprimer, retirer, archiver, valider, confirmer… ;
- les autres listes déroulantes prennent une teinte beige-orangé.

Quatre écrans n'ont pas ce bloc « Service : » : « Congés et absences », « Création de projet », « Gestion Équipe » et « Affectations projets ».

### 3.3 Ce qu'on peut faire
- Changer de projet dans la liste de l'écran.
- Changer de service dans le bloc « Service : ».

### 3.4 Règles automatiques
**Le choix suit d'un écran à l'autre.**
- Le projet et le service choisis sont mémorisés par le navigateur.
- Les autres écrans ouverts sur le même poste les reprennent : tout de suite s'ils sont affichés côte à côte, sinon à leur ouverture.
- Ce choix ne passe ni à un autre poste ni à un autre utilisateur.
- À la première utilisation, le service proposé est celui de la personne dans l'annuaire.
- Si le projet mémorisé n'est plus autorisé, l'outil le remplace par le premier projet autorisé, ou vide la sélection.

**Qui voit quels projets.** Une personne voit un projet dès qu'une des deux sources suivantes l'y affecte. Les deux sources se cumulent, sans doublon.
- **L'équipe du projet**, saisie à la création du projet ou dans le suivi des dépenses. Le nom saisi est rapproché de l'annuaire dans cet ordre :
  1. le nom complet ;
  2. le prénom suivi du nom ;
  3. le prénom seul, s'il est unique.

  Les accents, les majuscules et la ponctuation sont ignorés. Un nom ambigu ou inconnu ne donne aucun accès.
- **L'ajout manuel**, fait dans « Affectations projets ».

Autres règles :
- Le numéro de projet doit correspondre exactement : « 2520 » n'ouvre jamais « 252035 ».
- Une personne sans affectation ne voit aucun projet.
- Une personne peut avoir plusieurs lignes dans l'annuaire (même nom complet, plusieurs adresses e-mail). Ces lignes comptent comme une seule personne, et l'accès vaut pour tous ses comptes.

**Modifier son service, consulter les autres.**
- Sur un projet autorisé, on ne modifie que le service inscrit sur sa ligne d'annuaire.
- Les deux autres services sont consultables en lecture seule.
- Dans les écrans concernés, ce qu'on crée reçoit automatiquement le projet et le service choisis.

**Administrateurs.**
- Un administrateur est une personne dont la case « Admin » est cochée sur sa ligne d'annuaire, ou dont le rôle est « admin ».
- Il voit tous les projets. Comme tout le monde, il ne modifie que son service et consulte les autres.
- Une ligne d'annuaire sans service reconnu ne donne accès à aucun projet, même à un administrateur.

**Responsables de projet.**
- L'écran de suivi des dépenses est réservé aux administrateurs et aux responsables nommés dans « Affectations projets ».
- Un responsable doit être ingénieur, nommé pour ce projet, et affecté au projet.
- Il n'y voit que ses projets.

**Reconnaissance de la personne connectée.**
- Chaque ligne de l'annuaire porte une case « Moi », cochée partout.
- Grist ne laisse lire cette case que sur la ligne dont l'adresse e-mail est exactement celle de la connexion. C'est ainsi que l'outil sait qui est connecté.
- Il faut donc se connecter avec l'adresse exacte de l'annuaire, et cocher « Moi » pour chaque nouveau membre.

**Mise à jour des autres écrans.**
- Une modification faite dans un écran prévient les autres écrans ouverts dans le même navigateur, qui se rafraîchissent sans rechargement.
- La modification d'un collègue apparaît :
  - aussitôt sur la table principale de l'écran ;
  - pour le reste, au retour sur l'écran, avec quelques dizaines de secondes de délai au plus.
- Un changement de droits s'applique aussitôt dans le navigateur de l'administrateur. Chez la personne concernée, il s'applique au retour sur l'écran (si ses droits ont été lus il y a plus de 45 secondes) ou au rechargement.
- Il n'y a aucun rafraîchissement périodique.

### 3.5 Refus et messages
**Personne non reconnue :**
- écrans par projet : pastille rouge (le message cite la case « Moi »), aucun projet, tout en lecture seule ;
- suivi des dépenses : « Votre profil utilisateur n'a pas pu être identifié. » ;
- congés : « Vous n'êtes pas reconnu — accès au planning refusé. »

**Personne sans affectation :** la liste de projets est vide, avec la pastille « Aucun accès à ce projet ».

**Écritures bloquées :**
- « Le service … est accessible en lecture seule. »
- « Aucun projet autorisé n'est sélectionné. »
- « Le projet ou le service a changé pendant l'écriture. Veuillez recommencer. »

**Suivi des dépenses, panneau « Accès réservé » :**
- « Le suivi des dépenses est réservé aux responsables de projet et aux administrateurs. »
- « Vous n'êtes pas responsable du projet {numéro} — {nom}. Choisissez l'un de vos projets dans la liste. »

**Limite assumée :** ces protections sont assurées par les écrans eux-mêmes. Une personne qui ouvre directement les tableaux Grist n'est pas bloquée, sauf pour les congés, qui sont protégés par Grist.

### 3.6 Liens
- Les affectations se règlent dans « Affectations projets » et dans l'équipe du projet.
- L'annuaire se tient dans « Gestion Équipe ».

## 4. Le suivi des documents

### 4.1 Références projet (suivi des données d'entrée)

#### À quoi il sert
Cet écran tient, document par document (un plan, aussi appelé « étage » dans cet écran), la liste des données d'entrée attendues ou reçues de chaque émetteur (architecte, bureau d'études technique…). Pour chacune, il donne :
- la référence reçue et son indice ;
- la date de réception et la remarque ;
- son caractère bloquant ;
- la date limite et le retard.

C'est aussi l'un des écrans où l'on crée les documents d'un projet. Il sert aux chargés d'études, aux projeteurs et aux responsables d'affaire. C'est la brique la plus ancienne de la plateforme, utilisée depuis plus d'un an.

#### Ce qu'on voit
**Barre de filtres**, fixe en haut de l'écran :
- « Projet : » : les projets autorisés, sous la forme « numéro - nom » ;
- « Document : » : invite « Sélectionner un étage » ;
- « Type : » : « Tous les types » par défaut ;
- « Zone : » : « Toutes les zones » par défaut ;
- la case « Masquer les archives », cochée par défaut.

**Liste « Document » :**
- Elle ne propose que les documents du projet qui ont déjà au moins une donnée d'entrée, filtrés par type et par zone. Chaque document s'affiche « N° Nom ».
- Sans type choisi, elle est regroupée par type, dans l'ordre COFFRAGE, ARMATURES, COUPES, DÉMOLITION, NDC, puis les autres types.
- Dans chaque type, les documents sont regroupés par zone, avec des séparateurs « --- Zone --- » (« Sans zone » en dernier), puis triés par numéro et par nom.
- La dernière entrée, en gras, est « Ajouter documents ».

**Le tableau.** Il n'apparaît qu'une fois un projet et un document choisis.
- Colonnes : « ID », « Emetteur », « Reference », « Indice », « Recu », « DescriptionObservations », « Remarque », « Durée limite (sem.) », « Date limite calculée », « Retard », « Bloquant », « Archive ».
- Les lignes sont triées par émetteur. Quand plusieurs lignes consécutives ont le même émetteur, sa cellule est fusionnée.
- Les dates sont au format JJ/MM/AAAA, avec « - » si rien n'est reçu.
- « Retard » est un nombre de jours en rouge, vide s'il n'y a pas de retard.
- « Bloquant » et « Archive » affichent ✓.
- Au survol, « Date limite calculée » explique le calcul : « Départ planning JJ/MM/AAAA − N sem. ».

**Autres éléments :**
- Un clic droit surligne la ligne et sa cellule émetteur (fond bleu clair, liseré rouge).
- Les confirmations s'affichent environ 4,5 secondes dans un bandeau en bas à droite, en ambre s'il y a un avertissement.
- En lecture seule, tous les contrôles d'écriture sont désactivés.

#### Ce qu'on peut faire
**Clic droit sur une ligne :** « Ajouter une ligne », « Modifier », « Archiver » (« Désarchiver » si la ligne est archivée), « Supprimer ».
- Archiver demande « Êtes-vous sûr de vouloir archiver cette ligne ? » (ou « désarchiver »).
- Supprimer demande une confirmation, puis un mot de passe : « Veuillez entrer le mot de passe pour supprimer cette ligne : ». Erreur : « Mot de passe incorrect. Suppression annulée. »

**Clic direct dans une cellule :**
- dans « Bloquant », il coche ou décoche (infobulle « Cliquer pour cocher / décocher »). La date limite et le retard sont recalculés aussitôt. Décocher conserve la durée ;
- dans « Archive », il archive ou désarchive, sans confirmation (infobulle « Cliquer pour archiver / désarchiver »).

**Fenêtre « Ajouter une référence »** (sous-titre « Renseignez la référence à ajouter au document sélectionné. »). Un bandeau rappelle le contexte : Projet / Document / Zone / Type.

*Section Identification :*
- « Émetteur * » propose les émetteurs par défaut et ceux déjà utilisés sur le projet. L'émetteur de la ligne cliquée est prérempli.
- « Référence * » propose « _ » et les références déjà reçues de cet émetteur sur le projet.
  - Choisir une référence existante recopie son indice, sa description, sa remarque, sa date de réception, son caractère bloquant et sa durée.
  - Choisir « _ » prépare une ligne en attente : Indice « - », Description « EN ATTENTE », Remarque « Officiel », date de réception vide.
- Le bouton « Select File » ouvre un sélecteur de fichier. Seul le nom du fichier est utilisé :
  - le nom, sans son extension, devient la référence ;
  - la date de dernière modification du fichier devient la « Date reçue » ;
  - la description passe à « Pris en compte » si elle était vide ou valait « EN ATTENTE » ;
  - un message affiche « Fichier : … · Référence : … · Reçu : … », et un lien « Retirer » annule la sélection.
- « Indice * ».

*Section Réception et informations :*
- « Date reçue » (« Laissez vide si la référence n'a pas encore été reçue. ») ;
- la case « Bloquant » (« Cochez pour fixer une durée limite de réception. »). La cocher fait apparaître « Durée limite (semaines) », préremplie avec la durée déjà utilisée sur ce document. La décocher vide ce champ ;
- « Description * » ;
- « Remarque * » : « Conservatoire » ou « Officiel ».

*Section Documents concernés :* la case « Ajouter également sur d'autres documents » ouvre la liste des documents du projet, regroupés par type puis par zone, avec :
- un champ « Rechercher un document » (« Numéro ou nom… ») : tous les mots doivent être présents, dans n'importe quel ordre, sans tenir compte des accents ;
- des filtres « Type document » et « Zone », avec compteur, qui ne proposent que des valeurs non vides ;
- « Tout sélectionner (filtrés) » et « Tout désélectionner » ;
- un récapitulatif : « N documents concernés. » suivi de « Aucun doublon détecté. », « X doublons seront ignorés. » ou « Complétez l'émetteur, la référence et l'indice pour vérifier les doublons. ». Le bouton devient « Ajouter sur N documents ».

Les champs obligatoires sont contrôlés sous chaque champ (« L'émetteur est obligatoire. », etc.). Pour la durée : « Saisissez un nombre entier positif ou nul. »

**Fenêtre « Modifier la référence »** (« Vérifiez les informations de la ligne avant de les enregistrer. ») :
- Les champs sont les mêmes qu'à l'ajout.
- « Enregistrer » reste grisé tant que rien n'a changé (infobulle « Aucune modification à enregistrer »).
- La case « Modifier également sur d'autres documents » liste les lignes identiques sur les autres documents du projet et du service.
  - Sont identiques les lignes qui ont le même émetteur, la même référence, le même indice, la même date reçue, la même durée, le même caractère bloquant et la même description ; la remarque n'est pas comparée.
  - Les mêmes filtres et boutons sont proposés, avec un compteur « N autres sélectionnées ». Les boutons deviennent « Enregistrer sur N lignes » et « Supprimer N lignes ».
  - Sans ligne identique : « Aucune ligne identique trouvée sur les autres documents. »
- Le bouton « Supprimer » liste les documents concernés (« Supprimer définitivement N lignes ? … Aucune ligne non cochée ne sera supprimée. »), puis demande le mot de passe.

**Créer des documents.** On choisit « Ajouter documents » dans la liste « Document », ce qui ouvre la fenêtre « Ajouter documents ».
- La section « Documents à créer » a un bouton « + Ajouter », qui ouvre « Ajouter des documents » avec deux onglets :
  - **Manuel** : « Zone : », « Type de document : », « Nom du document : », « N°Document : ». On crée un document, ou plusieurs d'un coup en séparant les noms et les numéros par des virgules. Entrée passe au champ suivant ; sur le numéro, elle ajoute.
  - **Avec motif** :
    - « Préfixe : » et « Suffixe (optionnel) : » ;
    - une plage numérique « De : » / « À : » avec « Padding (chiffres) » (aucun, 2 ou 3 chiffres), ou la case « Ordre alphabétique » pour une plage de lettres ;
    - un bloc « N°Document » : « Début : », « Pas : », « Padding : » (3 ou 4 chiffres) ;
    - un tableau « Aperçu : » qui montre les 10 premiers documents (N°Document / Nom Document / Type / Zone) ;
    - le bouton « Ajouter les documents ».
- Les documents à créer s'affichent en étiquettes, regroupées par type puis par zone, chacune supprimable par « × ».
- Viennent ensuite :
  - « Durée limite réception données par défaut (semaines) : » ;
  - « Données d'entrée : » : la liste des émetteurs à cocher, avec « Tout sélectionner », et des lignes libres « Autre émetteur... » (une nouvelle ligne apparaît dès qu'on coche la dernière).
- Boutons « Ajouter » / « Annuler ».

**Boutons en bas de l'écran** (un projet et un document doivent être choisis, sinon « Veuillez sélectionner un projet et un document. ») :
- « Copier Tableau » : copie le tableau en texte (« Données du tableau copiées dans le presse-papier ! »). Les colonnes réellement copiées sont à vérifier.
- « Copier Tableau Image » : copie une image du tableau, sans les colonnes Date limite calculée, Bloquant et Archive (à vérifier).
- « Télécharger Tableau » : enregistre une image « Projet_Document.png », avec les mêmes colonnes retirées.

#### Règles automatiques
**Date limite.** Elle vaut la date de départ du document dans Planning Projet, moins la durée limite en semaines.
- Le départ est le début de la barre du document ; pour les ARMATURES, c'est la date de diffusion du coffrage.
- Une ligne bloquante sans durée compte 0 semaine : sa date limite est le départ lui-même.
- Une ligne qui a une durée est traitée comme bloquante, même si la case n'est pas cochée.

**Retard.** C'est le nombre de jours **calendaires** entre la date limite et la date de réception, ou aujourd'hui si rien n'est reçu. Il n'est affiché que s'il est positif.

**Recalage.**
- À l'ouverture d'un document, puis chaque nuit à minuit si l'écran reste ouvert, les dates limites sont recalées sur le planning (si l'utilisateur a le droit d'écrire), et les retards sont recalculés et enregistrés.
- Une date déjà calculée n'est jamais effacée parce que le planning est momentanément introuvable.
- Quand une barre est déplacée dans Planning Projet ou dans MS Project, les dates limites suivent en gardant le même écart en semaines.

**Doublons.**
- Un doublon est une ligne avec les mêmes projet, document, type, zone, émetteur, référence, indice et service.
- À l'ajout, il est ignoré : « Cette référence existe déjà sur le document. Aucune ligne ajoutée. »
- À la modification, il est refusé : « Une référence identique existe déjà sur … »

**Modification concurrente.** Si une ligne a changé ailleurs entre l'ouverture de la fenêtre et l'enregistrement, rien n'est écrit : « La ligne N a changé depuis l'ouverture de la fenêtre. Aucune écriture n'a été effectuée. »

**Créer des documents ajoute, pour chacun :**
- une ligne dans la Liste de plans, sans date ;
- une ligne dans Planning Projet, sans dates, avec une ligne d'en-tête si la zone est nouvelle ;
- une ligne « EN ATTENTE » par émetteur coché (Référence « _ », Indice « - », non reçue, bloquante si une durée par défaut est saisie) ;
- le nouveau type dans la liste des types du projet.

Le dernier document créé devient le document sélectionné.

#### Refus et messages
- « Veuillez sélectionner un projet avant d'ajouter des documents. »
- « Veuillez sélectionner au moins un émetteur. »
- « Veuillez renseigner au moins un nom de document. », « Veuillez renseigner un type de document. », « Veuillez renseigner un numéro pour chaque document. »
- « Erreur: "De" doit être inférieur ou égal à "À". »
- « Le numero de document "X" est saisi plusieurs fois pour le type "Y". » et « Le numero de document "X" existe deja pour le type "Y" dans ce projet. » : un numéro est unique par type, dans un projet et un service.
- « La duree limite par defaut doit etre un nombre entier de semaines. »

#### Liens
- Le projet choisi est partagé avec les autres écrans du même poste.
- La date limite dépend de Planning Projet.
- Les documents créés ici apparaissent dans la Liste de plans et dans Planning Projet.
- Chaque modification prévient les autres écrans, qui se rafraîchissent.
- L'écran « En attente » lit ces lignes.

### 4.2 En attente (ce qui manque pour produire)

#### À quoi il sert
C'est un écran de consultation, sans aucune écriture. Il montre, pour un projet, la part des données d'entrée reçues, en attente, et en attente bloquantes. Il sert aux chargés d'études et au pilotage.

#### Ce qu'on voit
**Filtres :**
- « Projet : » (« Choisir un projet », puis « numéro - nom ») ;
- « Document : » (« Tous », puis les documents « N° Nom » ; si deux documents ont le même numéro et le même nom, « - TYPE / Zone » est ajouté) ;
- « Type de doc : » (« Tous les types ») ;
- « Zone : » (« Toutes les zones »).

Changer de type remet la zone et le document à « tous » ; changer de zone remet le document à « Tous ».

**Carte graphique :**
- Titre : « SUIVI INDICE - projet - document (ou « Tous documents ») - type - zone ».
- Un camembert à trois parts, avec le pourcentage dans chaque part :
  - « Sans indice (non bloquant) » en bleu foncé ;
  - « Sans indice (bloquant) » en rouge ;
  - « Avec indice » en gris.
- Une légende cliquable.
- Un panneau de chiffres : « Total lignes », puis chaque catégorie avec son nombre et son pourcentage, et l'aide « Clique sur une couleur pour filtrer la liste. ».
- Sans projet : « Choisir un projet ». Sans ligne : « Aucune ligne sur ce projet/document. »

**Tableau de détail :**
- Titre : « Toutes lignes - … », ou « Avec indice - … », « Sans indice (bloquant) - … », « Sans indice (non bloquant) - … ».
- Colonnes : « Émetteur », « Référence », « Indice », « Reçu », « Observation », « Bloquant » (✓).
- Avec « Tous » les documents, les lignes sont regroupées sous des bandeaux de document « N° Nom - TYPE / Zone (x sur y) ».
- Les cellules émetteur identiques qui se suivent sont fusionnées.
- En pied de tableau : « N ligne(s). ».

#### Ce qu'on peut faire
- Un clic sur une part, ou sur un élément de la légende, filtre le tableau. Un second clic sur la même part retire le filtre.
- Un clic sur une ligne la sélectionne dans la vue de données associée (à vérifier).

#### Règles automatiques
- « Avec indice » veut dire : indice renseigné, et différent de « - » et de « _ ». Les lignes créées « EN ATTENTE » (indice « - ») comptent donc comme « Sans indice ».
- Les lignes archivées sont toujours exclues.
- L'écran suit, sans rechargement, les changements faits dans « Références projet » et le projet choisi ailleurs.

### 4.3 Liste de plans

#### À quoi il sert
Cet écran tient la liste des plans du projet. Pour chaque plan, il donne la date de diffusion de chaque indice (0, A, B…) et la date prévisionnelle de l'indice 0. On en tire le PDF de la liste de plans et un classeur Excel. Il sert aux projeteurs, aux chargés d'études et au secrétariat technique.

#### Ce qu'on voit
**Barre de filtres :**
- « Projet : » (« Choisir un projet », puis « numéro - nom ») ;
- « Type document : » : un menu à cases avec « Tous les types » et une case par type. Son libellé affiche « Tous les types », le type seul, « N types selectionnes » ou « Aucun type » ;
- « Zone : » : « Toutes les zones », les zones (« Sans zone » pour les plans sans zone), puis, après un séparateur, « Modifier Zone » ;
- les boutons « Ajouter documents », « Imprimer » et « Exporter ».

**Regroupement des plans :**
- d'abord par type : un bandeau bleu dégradé, qui se replie ou se déplie avec ▼/▶ ;
- puis par zone, si le type a au moins une zone nommée : un sous-bandeau bleu clair, lui aussi repliable. « Sans zone » vient en dernier.

**Tableau de chaque groupe :**
- Colonnes : « N° Document », « Désignation », « 0 Prev », « 0 », « A », … jusqu'au dernier indice utilisé, puis une colonne vide pour l'indice suivant.
- Les plans sont triés par numéro puis par désignation. Les dates sont au format JJ/MM/AAAA.
- « 0 Prev » est la date prévisionnelle de l'indice 0 : ce n'est pas une diffusion.

**Alertes en rouge** au-dessus du tableau, avec les cases fautives sur fond rouge :
- « Des dates multiples sont trouvées pour certains documents pour la même indice, veuillez corriger en cliquant dessus. »
- « Des dates sont manquantes, veuillez les remplir. » (case vide avant le dernier indice daté du plan).

Sans résultat : « Aucun plan trouve pour cette selection. »

#### Ce qu'on peut faire
**Saisir les dates :**
- **Clic sur une case de date :** un calendrier en français s'ouvre, et la date choisie est enregistrée. Sur une case vide, cela crée la diffusion de cet indice.
- **Clic sur une case rouge « dates multiples » :** une fenêtre « Choisir la date correcte: » propose les dates en boutons radio, avec « Confirmer » (les autres lignes sont supprimées) et « Annuler ».
- **Clic sur l'en-tête d'un indice :** la fenêtre « Remplir toute la colonne X » propose un calendrier et « Annuler ». La date choisie est appliquée à tout le tableau du groupe.
- **Glisser verticalement** dans une même colonne d'un même tableau : les cases passent en bleu clair. Au relâchement s'ouvre « Remplir N case(s) de la colonne X ».
- **Ctrl+clic** (Cmd sur Mac) ajoute ou retire des cases, dans n'importe quelle colonne ; Ctrl+glisser ajoute une plage.
  - Relâcher Ctrl, ou cliquer une case déjà sélectionnée, ouvre « Remplir N case(s) selectionnees ».
  - Échap vide la sélection.
  - La fenêtre se replace d'elle-même pour rester dans l'écran.
- Appliquer une date à une case en double garde la première ligne et supprime les autres.

**Modifier un plan dans sa cellule.** « N° Document » et « Désignation » se modifient directement. L'enregistrement se fait à la sortie de la cellule, et la modification est recopiée dans les données d'entrée et dans Planning Projet.
- Refus : « Le numero et le nom du document ne peuvent pas etre vides. », ou numéro déjà utilisé pour ce type.
- En cas d'échec, la cellule passe en rouge foncé et l'ancienne valeur revient.

**Clic droit :**
- **Sur « N° Document » ou « Désignation » :** « Modifier Type Document » et « Supprimer ».
  - « Modifier Type Document » ouvre une fenêtre qui affiche le document, « Type actuel : … » et un champ « Nouveau type » avec suggestions. Boutons « Annuler » / « Modifier » ; Entrée valide.
  - Refus : « Le type de document est obligatoire. », « Le nouveau type est identique au type actuel. », « Le numero de document "X" existe deja avec le type "Y". », « Le document a changé depuis l'ouverture du menu. Recharge la Liste de Plan. »
  - « Supprimer » ouvre « Supprimer le document » : « Es-tu sûr de vouloir supprimer le document N - Nom ? », avec « Annuler » / « Supprimer ». La suppression retire toutes les lignes du document dans la liste, ses données d'entrée et sa ligne de planning.
- **Sur une case de date :** « Supprimer » efface cette diffusion, sans confirmation. Si c'était la seule ligne du plan, l'effet sur la présence du plan dans la liste est à vérifier.
- **Sur une case d'une sélection de plusieurs cases** (Ctrl ou glisser) : « Supprimer les dates (N cases) ». Le document reste dans la liste ; sa première ligne est vidée.

**Gérer les zones.** « Modifier Zone » n'apparaît que si le projet a des zones nommées pour le service de l'utilisateur. La fenêtre contient « Projet » (lecture seule), « Zone », « Nouveau nom » (prérempli), les boutons « Supprimer la zone » et « Renommer », et une croix « x » (Échap ne la ferme pas).
- **Renommer :** le nouveau nom est recopié dans la liste de plans, les données d'entrée et le planning, pour les lignes du service de l'utilisateur.
  - Refus : « Une zone avec ce nom existe deja pour ce projet. »
  - Confirmation, à côté du filtre : « Zone renommee: A -> B. »
- **Supprimer la zone :** confirmation « Supprimer la zone "X" ? Les documents seront conserves et passeront en Sans zone. ». La ligne d'en-tête de la zone est retirée du planning. Confirmation : « Zone supprimee: X. »
- Autres messages : « Selectionne d'abord un projet. », « Aucune zone nommee a modifier pour ce projet. », « Selectionne une zone a renommer. », « Renseigne le nouveau nom de zone. », « Erreur: … ».

**« Ajouter documents ».** C'est le même assistant que dans « Références projet » (onglets « Manuel » et « Avec motif », aperçu, étiquettes supprimables), avec ces différences :
- le champ par défaut est « Date Limite réception données par défaut : », une date choisie dans un calendrier et non un nombre de semaines ;
- « Données d'entrée : » propose les émetteurs à cocher avec « Tout sélectionner », sans ligne libre (à vérifier) ;
- les lignes « EN ATTENTE » créées ne sont pas marquées bloquantes ;
- messages propres à cet écran : « Veuillez renseigner un nom de document. », « … un numéro de document. », « La plage de valeurs est vide. ».

Les contrôles d'unicité sont identiques.

**« Imprimer ».** La fenêtre « Préparer l'impression » (« Coche ce qu'il faut imprimer, glisse pour changer l'ordre. ») a deux listes, « Types de document » et « Zones ». On y coche les éléments et on les réordonne en les glissant par leur poignée « :: ». Elles sont précochées selon les filtres en cours. Boutons « Annuler » / « Imprimer ».
- Refus : « Selectionnez au moins un type de document a imprimer. », « Selectionnez au moins une zone a imprimer. », « Veuillez selectionner un projet avant d'imprimer. », « Aucun plan a imprimer. », « Aucun indice a imprimer. »
- Le PDF est en A4 portrait :
  - trois logos en en-tête, puis « Projet : … » ;
  - les titres de type et de zone, dans l'ordre choisi ;
  - des tableaux qui ne montrent que les indices diffusés (les 6 derniers au plus), sans « 0 Prev » ni colonne vide ;
  - « Page i / n » en bas de page.
- Le fichier s'appelle « Projet - Plans.pdf ».
- Après l'impression, le filtre de types de l'écran reprend la sélection faite pour l'impression.

**« Exporter ».** Le bouton télécharge tout le projet en Excel, tous types et toutes zones, quel que soit le filtre.
- Pendant l'export, le bouton affiche « Export… ». Ensuite, un message dit « Export Excel téléchargé : fichier » ou « Export Excel impossible : … » (par exemple « choisis d'abord un projet. »).
- Le classeur a un onglet par type. Chaque onglet contient :
  - le titre « Liste de plans Service », « Projet : », « Type de document : » ;
  - « N° de projet », « Exporté le … à … », et le nombre de zones et de documents ;
  - le cas échéant, « Cases rouges à corriger : N dates manquantes, N indices avec plusieurs dates » ;
  - une ligne d'en-tête bleue figée et répétée à l'impression, des bandeaux de zone et des cases rouges ;
  - des logos, et un pied de page « projet / titre — type / Page n » ;
  - « 0 Prev », seulement s'il est utilisé.
- Le fichier s'appelle « Liste de plans Service - Projet - AAAA-MM-JJ.xlsx ».

#### Règles automatiques
**Mise à jour du planning.** Après chaque saisie ou suppression de date, chaque document de Planning Projet (hors tâches Synthèse) est mis à jour :
- **indice** = le plus haut indice diffusé et daté (« 0 Prev » est ignoré) ;
- **% réalisé** = rang de l'indice ÷ rang de l'indice cible du type, réglé par projet (par défaut A pour le coffrage, 0 sinon) ; 100 % si une réalisation forcée est saisie ;
- **date de réalisation** = première diffusion qui atteint l'indice cible, ou date de réalisation forcée ;
- **retard** en jours ouvrés (hors week-ends et jours fériés français), compté de l'échéance du document jusqu'à aujourd'hui, ou jusqu'à la date de réalisation si le document est fait. La règle est la même que dans Planning Projet.

**Effacer des dates.** Effacer la dernière date d'un plan vide aussi son indice. Une date « 0 Prev » seule ne conserve pas d'indice.

**Changer le type d'un document.**
- Le nouveau type est reporté dans les données d'entrée, le planning et la liste des types du projet.
- Dans le planning, un passage vers ou depuis ARMATURES décale les dates pour que la barre reste en place.
- Le groupe de planning est vidé si le nouveau type n'est ni coffrage ni armatures.

**« 0 Prev ».** Il n'entre ni dans les alertes, ni dans l'avancement, ni dans l'impression, ni dans les bordereaux. Pour les coffrages, il est repris par la fenêtre « Lien Structure » de la vue Synthèse de Planning Projet.

#### Page annexe « Avancement des Plans »
C'est une page séparée.
- Filtre : « Projet : ».
- Graphique « Avancement » en barres horizontales empilées : « Avancé » / « Non avancé » par type, plus une barre « Total ».
- Tableau avec les colonnes « Type de document », « Plans à l'indice », « Plans sans l'indice », « Nombre total », « Pourcentage plans », « Devis », « Pourcentage devis », et une ligne « Total ».
- Un bloc « Indice moyen » par type.

**Règles :**
- Un plan est « avancé » s'il a une diffusion à l'indice 0. Une ligne « COFFRAGE - Indice A » est ajoutée pour les coffrages à l'indice A. « 0 Prev » est ignoré.
- Messages : « Veuillez sélectionner un projet. », « Aucune donnée pour ce projet. »
- Les montants de devis viennent d'une source peut-être supprimée : la page pourrait ne plus s'afficher (à vérifier).

#### Liens
- Le projet choisi est partagé avec les autres écrans.
- Les documents créés ici le sont aussi dans les données d'entrée et dans Planning Projet.
- Les indices, le réalisé et les retards sont transmis à Planning Projet.
- Les changements de zone et de type sont reportés dans les autres écrans.
- L'écran « Bordereau » lit les diffusions saisies ici.

### 4.4 Bordereau de transmission

#### À quoi il sert
Cet écran sert à composer les bordereaux numérotés d'envoi de plans à des tiers, à les marquer envoyés et à éditer leur PDF. Il sert au secrétariat technique et aux projeteurs.

#### Ce qu'on voit
**En-tête :**
- « Projet : » (« numéro - nom ») ;
- « Ref : », le numéro du bordereau, avec ▲ (suivant) et ▼ (précédent, grisé à 1). Seuls les chiffres sont acceptés, à partir de 1 ;
- « Date : » ;
- le bouton « Préparer Mail », la case « Envoyé : », et les boutons « Ajouter des éléments » et « Générer le bordereau ».

**Tableau :** colonnes « N° Plan », « Indice », « Type document », « Désignation », « Date de diffusion » (non imprimée) et « Nbr exemplaires » (avec un bouton « Remplir »), puis un bouton « Supprimer » par ligne. Tableau vide : « Choisir un projet » ou « Aucun element sur ce bordereau ».

#### Ce qu'on peut faire
**Changer de numéro.** On passe d'un bordereau existant à l'autre, ou on en ouvre un nouveau, vide et sans date.

**Date.** La modifier la réécrit sur toutes les lignes du bordereau. Elle est obligatoire avant d'ajouter des éléments : « Veuillez entrer une date valide avant d'ajouter un élément. »

**Fenêtre « Ajouter des éléments »** (sous-titre « Projet - Bordereau n°X ») :
- La liste est groupée par type puis par zone. Chaque document y figure à son dernier indice (N°, Indice, Désignation), avec l'état « Ajouter », ou « Deja present » grisé.
- « Sélectionner les diffusions du JJ/MM/AAAA » prend, pour chaque document, l'indice diffusé à la date du bordereau, et précoche ces diffusions. Messages : « Aucun document diffusé le … », « Tous les documents diffusés le … sont déjà présents. »
- « Tout sélectionner » coche tous les documents encore absents.
- Un clic coche ou décoche un élément ; glisser sur la liste coche ou décoche en série.
- Le statut affiche « N éléments sélectionnés » ou « Clique ou glisse sur les éléments à ajouter. ».
- Boutons « Ajouter la sélection », « Annuler » et « x ».

**Dans le tableau :**
- **N° Plan.** Une liste déroulante, qui n'affiche que le numéro une fois fermée, et « N° - Type - Nom » à l'ouverture. Changer de plan reprend le dernier indice, le type et la désignation du plan choisi. Vider la case efface la ligne.
- **Type document.** Il est verrouillé. On ne peut le choisir que sur d'anciennes lignes sans type :
  - fond jaune si plusieurs types correspondent (infobulle « Plusieurs types correspondent a ce numero : selection obligatoire. ») ;
  - fond rouge avec « Type introuvable » si aucun type ne correspond ;
  - un doublon est refusé : « Ce numero de plan et ce type de document sont deja presents dans ce bordereau. »
- **Nbr exemplaires.** La liste propose « --- » et les valeurs déjà utilisées sur le projet. Un double-clic permet une saisie libre (Entrée valide, Échap annule). Un clic sur l'en-tête ou sur « Remplir » demande « Nbr exemplaires a appliquer a toutes les lignes : ».
- **Supprimer** retire la ligne, sans confirmation.

**Case « Envoyé » :**
- Elle est grisée tant que le bordereau est vide. Refus : « Ajoute au moins un élément avant de marquer 'Envoyé'. », « Complete le type de document de toutes les lignes avant de marquer le bordereau 'Envoye'. »
- Cochée, elle gèle le bordereau : la date, l'ajout, les listes et les suppressions sont désactivés (« Bordereau marqué 'Envoyé' : modification impossible. »).
- La décocher dégèle le bordereau.

**« Générer le bordereau »** (possible même si le bordereau est envoyé). Le PDF, en A4, comporte :
- trois logos ;
- « BORDEREAU DE TRANSMISSION », « Date: », « Projet: », « Ref: » ;
- un tableau « N° Plan / Indice / Type document / Désignation / Nbr Exemplaires », de 15 lignes par page ;
- sur la dernière page : « Nous vous en souhaitons bonne réception et restons à votre disposition. » et « DRTO » ;
- « Page i / n ».

Le fichier s'appelle « Projet - Bordereau n°X.pdf ». Refus : « Veuillez sélectionner un projet pour générer le bordereau. », « Complete le type de document de toutes les lignes avant de generer le PDF. »

#### Règles automatiques
- Un document est identifié par son numéro de plan et son type.
- Le « dernier indice » est le plus élevé, dans l'ordre 0 < A < B…
- Sont exclus d'office de l'ajout :
  - les dates « 0 Prev », qui ne partent jamais sur un bordereau ;
  - les plans sans indice ;
  - un document dont le dernier indice figure déjà sur un bordereau du projet marqué « Envoyé » (« Tous les derniers indices de ce projet ont déjà été envoyés. ») ;
  - un document déjà présent dans le bordereau en cours.
- Le type des anciennes lignes est complété automatiquement quand un seul type correspond.

#### Liens
- L'écran lit les diffusions de la Liste de plans.
- Le projet choisi est partagé avec les autres écrans.
- L'écran se met à jour quand la liste de plans ou les envois changent.

### 4.5 Fonctions présentes mais désactivées
- **Références projet :** les fenêtres « Ajouter un nouveau document », « Ajouter Plusieurs document » et « Ajouter un nouveau projet » existent, mais rien à l'écran ne les ouvre. L'ajout d'une ligne à partir de fichiers n'est pas accessible non plus.
- **Liste de plans :**
  - les fenêtres « Ajouter un document » et « Ajouter un document (Référence) » ne s'ouvrent jamais ;
  - la ligne d'ajout en bas de tableau n'est plus affichée ;
  - l'ancienne impression sans fenêtre d'options a été remplacée ;
  - la vue Gantt n'est chargée par aucune page.
- **Bordereau :** « Préparer Mail » n'a aucune action. Le verrouillage du projet et du numéro quand le bordereau est envoyé est désactivé.

## 5. Planning Projet : le planning de production des documents

C'est l'écran le plus riche de la plateforme. Il a trois façons d'afficher :
- la **frise** des services Structure et Topographie (la même pour les deux) ;
- la **vue propre au service Synthèse** (partie 5.B) ;
- la **vue « Global »**, qui réunit Synthèse et Structure en lecture seule (fin de la partie 5.A).

### 5.A Vue Structure / Topographie et vue Global

#### Rôle et accès
Planning Projet est le planning de production documentaire d'un projet. Pour chaque document (coffrage, armatures, note de calcul, coupes, démolition, type libre), il suit la chaîne réception des données d'entrée → diffusion du plan → démarrage des travaux. Il montre aussi l'avancement (indice atteint et pourcentage de réalisation) et le retard. Il sert aux chargés d'études et aux responsables d'affaire.

On ne crée pas de documents dans cet écran. Une ligne de document apparaît quand le document est créé dans un autre écran : liste de plans, références ou création de projet (à vérifier). Ici, on ne crée que des zones.

#### Barre d'outils commune
De gauche à droite :
- **« Projet : »** — liste « Choisir un projet », entrées « N° - Nom ». Seuls les projets où la personne est affectée sont proposés ; un administrateur les voit tous. Le choix est partagé avec les autres écrans ouverts, dans les deux sens.
- **« Zone : »** — la liste contient :
  - « Toutes les zones » ;
  - toutes les zones du projet, **y compris celles créées par les autres services** ;
  - après un séparateur, « Ajouter Zone » et « Modifier Zone » (ce dernier seulement s'il existe des zones).

  La zone choisie est retenue d'une session à l'autre. Elle filtre la frise et la vue Global.
- **« Global »** — bascule vers la vue Global (le bouton est bleu quand il est enfoncé). Bulles d'aide : « Voir ensemble le planning Synthèse et le planning Structure, en lecture seule », puis « Revenir au planning du service ». Le choix est retenu d'une session à l'autre.
- **« Editer »** — déverrouille ou verrouille la modification.
  - Le planning est **verrouillé par défaut**.
  - Une fois enfoncé, le bouton devient bleu plein (bulle « Verrouiller le planning »).
  - Messages en bas de l'écran : « Edition du planning activee. » / « Planning verrouille. »
- **« Lien Structure », « Par étage », « Paramètre »** — visibles seulement dans le service Synthèse (partie 5.B).
- **« Durées »** (« Renseigner les durées par défaut, par type de document ») — uniquement sur la frise Structure/Topographie.
- **« Exporter »** (« Télécharger tout le planning du projet (toutes les zones) au format Excel ») — uniquement sur la frise Structure/Topographie.
- **Le bouton d'échelle**, à droite. Il affiche l'échelle en cours : « Semaine », « Mois » ou « Année ».
  - Un clic passe à l'échelle suivante (Semaine → Mois → Année → Semaine).
  - La période se cale alors sur la semaine (lundi à dimanche), le mois ou l'année civile qui contient **le milieu des dates du projet**, ou aujourd'hui s'il n'y a aucune date.
  - Quand on zoome à la souris, le libellé suit l'étendue visible : « Semaine » sous environ 15 jours, « Mois » sous environ 105 jours, « Année » au-delà.
- **Le texte de la période affichée**, par exemple « 1 décembre 2026 - 31 décembre 2026 ». Il se raccourcit si la place manque ; la bulle donne le texte complet.
- **« Service : »**, tout à droite, avec sa pastille d'état (voir chapitre 3). La liste est grisée s'il y a moins de deux services.

Il n'y a **pas** de boutons « < », « Aujourd'hui », « > » : ils ont été retirés. On navigue en faisant glisser la frise et avec le bouton d'échelle.

#### Ce qui change selon les droits
On ne modifie que **dans son propre service**, sur un projet où l'on est affecté. Dans un autre service, la pastille indique « Lecture seule ».

En lecture seule :
- « Editer » est grisé ;
- les boutons qui ajoutent, modifient, suppriment ou enregistrent sont grisés, y compris dans les fenêtres ;
- les listes prennent une teinte orangée ;
- « Global », « Exporter », le bouton d'échelle, le choix du projet et le choix du service restent utilisables ;
- une écriture tentée malgré tout est refusée avec le message « Le service X est accessible en lecture seule. »

Cas limite (à vérifier) : si « Editer » était actif avant de passer dans un service en lecture seule, le bouton n'est pas remis à zéro, mais les écritures sont refusées.

Quand le planning est verrouillé (« Editer » non actif) :
- pas de glisser-déposer, pas de menu clic droit ;
- les durées ne sont pas modifiables ;
- « Ajouter Zone », « Modifier Zone » et « Durées » répondent « Planning verrouille : clique sur Editer pour ajouter une zone. » (ou « … pour modifier les zones. », « … pour appliquer des durées par défaut. »).

Le réalisé et le retard affichés sont **recalculés à l'affichage**, même en lecture seule. Les valeurs enregistrées ne sont réécrites que depuis un service modifiable.

#### Vue Structure / Topographie : le volet gauche
Il y a une ligne par document **qui a un type de document**. Les lignes et les barres sont regroupées sous des **bandeaux de zone** (texte bleu foncé en gras) :
- les zones sont triées par nom ;
- « Sans zone » est toujours présente, en dernier ;
- une zone créée par un autre service a son bandeau, même vide.

**Ordre des lignes dans une zone** (il est toujours calculé, on ne peut pas le choisir) :
1. D'abord les **blocs « coffrage + ses armatures »**. Un bloc réunit les documents de même zone et de même numéro de groupe (ce numéro n'est pas affiché). Les blocs vont du plus ancien au plus récent selon leur date de début. Dans un bloc, le coffrage vient en premier, puis les armatures triées par date de démarrage des travaux.
2. Ensuite les autres documents, par date de début, puis par ligne planning, Id, type et nom.

**Colonnes** (libellés exacts) :

| Colonne | Contenu |
|---|---|
| « Id » | Le n° du document. |
| « Tâches » | La désignation ; le survol montre le nom complet. |
| « Ligne planning » | Le n° unique de la tâche MS Project liée (vide ou 0 = pas de lien). |
| « Début » | Bulle : « Date limite de réception des données d'entrées ». C'est le début de la barre. |
| « Durée » (1re) | Les semaines entre Début et Fin. |
| « Fin » | La date de diffusion visée (fin de la barre). |
| « Durée » (2e) | Les semaines entre Fin et Démarrage. |
| « Démarrage Travaux » | La date de démarrage des travaux. |
| « Indice » | Le dernier indice diffusé. |
| « Realisation (En %) » | De 0 à 100, en vert gras à 100. En cas de réalisation forcée : « 100 % — réalisation forcée le JJ/MM/AAAA » sur fond vert pâle (bulle « Réalisé manuellement le … »). |
| « Retard (j) » | Un entier positif, sinon vide ; en rouge gras. Un retard justifié passe en orange souligné de pointillés, et la bulle affiche la justification. Une justification sans retard s'affiche en brun. |

Le type de document n'a pas de colonne. On le lit à la **couleur de fond de la ligne** (coffrage jaune pâle, note de calcul lavande, coupes vert d'eau, démolition rose pâle, type libre violet pâle, armatures sans couleur) et au libellé de la barre.

Pour un **coffrage non lié à MS Project**, les cellules Démarrage et 2e Durée restent vides. Pour les armatures et les autres types, elles sont renseignées.

**Largeurs :**
- Chaque titre de colonne a une poignée sur son bord droit. On la glisse pour changer la largeur ; un double-clic rend la largeur d'origine. Les largeurs sont retenues par le navigateur.
- Une barre verticale entre le tableau et la frise règle la largeur du volet. Bulle : « Glisser pour agrandir ou réduire le tableau ; double-clic : toutes les colonnes ». Les flèches gauche/droite, Début et Fin fonctionnent aussi au clavier. La frise garde toujours une largeur minimale.

#### La frise
- L'**axe des dates** reste figé en haut.
- Un **trait vertical rouge** marque le moment présent.
- Glisser horizontalement déplace la période. La molette fait défiler les lignes et/ou zoome (à vérifier).

**Barres par type :**

| Type | Libellé de la barre | Début → Fin de la barre | Couleur |
|---|---|---|---|
| Coffrage | « Coffrage » | Début → Fin | jaune |
| Armatures | « Armature » | diffusion du coffrage → diffusion des armatures | gris clair |
| Note de calcul | « NDC » | Début → Fin | lavande |
| Coupes | « COUPES » | Début → Fin | vert, bord vert |
| Démolition | « DÉMOLITION » | Début → Fin | rose, bord rouge |
| Type libre | nom du type | Début → Fin | violet, bord violet |

**État d'avancement sur les barres :**
- Chaque barre est **coupée à l'instant présent** : la partie passée est plus foncée.
- Un document réalisé à 100 % a une **bordure verte**.
- Un document **en retard et non réalisé** change de couleur. La part déjà réalisée (en %) garde la couleur normale ; le reste prend la couleur de retard :
  - rouge rosé pour un coffrage ;
  - rouge très pâle pour une armature ;
  - rose pour une note de calcul ;
  - jaune pour les coupes, la démolition et les types libres.
- Si Début et Fin tombent le même jour, une barre d'un jour n'est dessinée que si le démarrage est postérieur. Sinon, il n'y a pas de barre.

**Marque « démarrage des travaux » :** un petit pavé vert d'un jour, sans texte, à la date de démarrage. Elle apparaît pour tous les types, sauf pour un coffrage non lié à MS Project.

**Marque « Données d'entrées » :** un pavé d'un jour, libellé « Données d'entrées », placé à la première date limite des données d'entrée **bloquantes** du document.
- Couleur : vert si toutes sont reçues, rouge si aucune ne l'est, orange dans les autres cas.
- Bulle : le nom de la tâche, « Données d'entrées bloquantes », « Première date limite : … », « n recue(s) / m manquante(s) », puis une ligne par donnée : « Émetteur - Référence : Recu / Manquant - recu le … (date) ».

**Bulles des barres :** elles apparaissent au survol, ou pendant 5 secondes après un clic. Elles donnent le nom de la tâche, le type (« Coffrage »…), « Date limite : … » et « Diff coffrage : … ». Pour une armature : « Diff coffrage » et « Diff armature ». Pour la marque de démarrage : « Debut des travaux / Date : … ». Les dates sont au format AAAA-MM-JJ.

#### Règles automatiques
**Indice.** C'est le plus haut indice diffusé dans la liste de plans pour ce document. Le rapprochement se fait par projet, n° et type, puis par service, zone et désignation quand ils sont connus. Un rapprochement ambigu n'est pas retenu.

**Réalisé (%).** Il vaut le rang de l'indice atteint divisé par le rang de l'indice cible, avec les rangs « 0 » = 1, A = 2, B = 3…
- L'indice cible dépend du type de document. Il se règle par projet et par service dans l'écran « Avancement des plans ». À défaut : A pour un coffrage, 0 pour les autres types.
- Exemple : cible B et indice A donnent 67 %.
- Une réalisation forcée vaut 100 %.

**Date de réalisation.** C'est la date de la **première** diffusion qui atteint l'indice cible. Une diffusion plus tardive d'un indice supérieur ne la déplace pas. En cas de réalisation forcée, c'est la date forcée.

**Échéance d'un document.** C'est la fin de sa barre :
- pour une armature, la diffusion des armatures ;
- pour un coffrage lié à MS Project, le démarrage moins la 2e durée ;
- sinon, la date de Fin.

**Retard (j).** C'est le nombre de **jours ouvrés** (samedis, dimanches et jours fériés français exclus) entre l'échéance et aujourd'hui, aujourd'hui compris.
- Un document rendu le jour de l'échéance ou avant a 0 jour de retard.
- Exemple : une Fin le vendredi et aujourd'hui lundi donnent 1 jour de retard.
- Une fois le document réalisé, le retard est **figé** à la date de réalisation.

**Coffrage d'un bloc qui contient des armatures.**
- Sa Fin est alignée sur la plus ancienne date de début de ses armatures, et son Début vaut Fin − 1re durée.
- Il ne peut pas rester lié à MS Project : son lien et son démarrage sont effacés.

**Données d'entrée qui suivent la barre.** Quand le Début d'une barre bouge (changement de durée, dépôt d'une tâche MS Project, changement de bloc), les dates limites de ses données d'entrée se décalent en gardant le même écart en semaines, et leurs retards sont recalculés.

**Recalcul enregistré.** L'indice, le réalisé, la date de réalisation, le retard et les dates des coffrages de bloc sont recalculés et enregistrés à l'ouverture, au changement de projet, et après chaque modification faite ici. Hors modification, ce recalcul a lieu au plus une fois par minute.

**Mise à jour de l'affichage.** La frise se met à jour d'elle-même quand le planning, les projets, les données d'entrée ou la liste de plans changent dans un autre écran. Revenir sur l'écran ne recharge pas la frise et ne la ramène pas en haut.

**À l'ouverture d'un projet,** la période couvre toutes ses dates, avec une marge d'une semaine. Un rafraîchissement garde la période et la position de défilement.

#### Actions en mode « Editer »
**Modifier une durée dans sa cellule.**
- Les deux colonnes « Durée » sont cliquables (bulle « Cliquer pour modifier la durée ») quand la date qui sert d'ancrage existe : la Fin pour la 1re durée, le Démarrage pour la 2e.
- On saisit un nombre entier de semaines (0 ou plus). Entrée ou la sortie du champ valident ; Échap annule. Une saisie invalide est ignorée.
- La date de droite reste fixe, et la date de gauche est recalculée :
  - 1re durée : Début = Fin − n semaines ;
  - 2e durée : Fin = Démarrage − n semaines, puis le Début est recalculé avec la 1re durée.
- Pour une armature, les deux durées s'appliquent à ses propres dates de début et de fin.
- Pour un coffrage, la 2e durée n'est modifiable que s'il est lié à MS Project.
- Messages : « Mise à jour Durée 1 en cours... » ; en cas d'échec, « Erreur mise à jour durée 1 : … », et la valeur d'origine revient.

**Glisser-déposer une ligne** (on ne peut pas partir d'une cellule de durée).
- Pendant le glisser :
  - la ligne visée s'entoure de vert (d'orange pour un coffrage), avec un trait d'insertion ;
  - ce trait est seulement indicatif : l'ordre des lignes reste automatique ;
  - la frise défile seule près des bords.
- **Dépôt sur une autre ligne :** le document prend la zone et le groupe de la ligne visée.
  - Un coffrage reçoit un **nouveau numéro de groupe libre** si la ligne visée n'a pas de groupe, si elle est dans une autre zone, ou si son groupe a déjà un coffrage.
  - Une armature déposée sur un coffrage sans groupe crée un groupe commun aux deux.
  - Le coffrage d'un bloc qui reçoit des armatures perd son lien MS Project et son démarrage.
- **Dépôt sur un bandeau de zone** (surligné en bleu) : le document change de zone. Un coffrage y reçoit un groupe libre ; les autres types perdent leur groupe.
- **Armatures suiveuses :** quand on glisse un coffrage, les armatures de son bloc partent avec lui, et l'image glissée les montre.
- Un changement de zone est répercuté sur le même document dans la liste de plans et dans les données d'entrée.
- Messages :
  - « Deplacement ligne planning vers Groupe=… | Zone=… (tâche)... »
  - « Deplacement applique: Groupe=… | Zone=… | Armatures suiveuses=n (tâche) »
  - « Aucun changement (meme Groupe/Zone) pour … »
  - « Aucun changement (deja dans Zone=…) … »
  - « Erreur drop Planning : … »

**Déposer une tâche MS Project.** On glisse une tâche depuis l'écran MS Project ouvert à côté, et on la dépose sur une ligne.
- Pendant le survol, la ligne devient bleue et la cellule « Ligne planning » est surlignée. Le résultat s'affiche aussitôt, et s'annule si l'enregistrement échoue.
- La ligne reçoit le n° unique de la tâche (« Ligne planning ») et le nom du planning MS Project (non affiché).
- **Dates :**
  - démarrage = début de la tâche ;
  - Fin = démarrage − 2e durée ;
  - Début = Fin − 1re durée (pour une armature, sur ses propres dates) ;
  - si une durée manque, les dates de la tâche MS Project servent quand la ligne n'a pas de date ;
  - un document sans type prend directement Début = début de la tâche et Fin = fin de la tâche.
- **Exceptions :**
  - un coffrage dont le bloc contient des armatures ne garde pas le lien ;
  - un dépôt sur une armature retire le lien des coffrages de son bloc ;
  - une note de calcul, des coupes, une démolition ou un type libre perd son groupe.
- Messages : « Mise a jour ligne planning (tâche) | Date: début -> fin... », puis « Drop applique: » avec le n° et les dates, ou « Erreur drop MS Project : … ».
- L'écran MS Project met à jour aussitôt sa colonne « Planning Projet ».

**Menu clic droit sur une ligne** (en mode « Editer » uniquement) :
- « Justifier le retard » ;
- « Détails » ;
- « Forcer la réalisation du plan… », qui devient « Modifier la réalisation forcée… » si une réalisation est déjà forcée :
  - pendant la recherche des indices, l'entrée est grisée avec « (recherche des indices…) » ;
  - elle reste grisée, avec « Réalisation forcée impossible : aucun indice diffusé », si aucun indice n'a été diffusé ;
- « Supprimer la réalisation forcée » (seulement s'il y en a une) ;
- « Réalisation forcée indisponible (colonne absente) » (grisée, quand le document n'est pas préparé pour cette fonction) ;
- « Initialiser ».

Échap, ou un clic ailleurs, ferme le menu.

#### Fenêtres de la frise
**« Justifier le retard »**
- Contenu : « Id - Tâche » et un champ « Justification » (texte libre).
- Boutons : « Enregistrer », « Effacer » (vide la justification), « Annuler ».
- La justification apparaît en bulle sur le retard. Elle rend le retard orange dans la vue Global, et devient un commentaire dans l'export Excel.
- Erreur : « Erreur justification retard : … »

**« Détails »** — les données d'entrée liées au document. Elles viennent de l'écran « Références projet » : même projet, même n°, même type, même désignation, et même zone ou sans zone. Les données archivées sont exclues.

Colonnes :

| Colonne | Contenu |
|---|---|
| « Données d'entrées » | L'émetteur. |
| « Reference » | La référence. |
| « Bloquant » | Case à cocher. Une case dans l'en-tête permet de « Tout sélectionner / désélectionner ». |
| « Durée limite (sem.) » | Saisie. L'en-tête a un champ « — » et un bouton « ⤵ » (« Appliquer cette durée à toutes les lignes »). |
| « Date limite calculée » | Non modifiable : Début de la barre − n semaines (pour une armature, sa propre date de début). Une donnée bloquante sans durée prend le Début lui-même. Bulle : « Calcul automatique depuis la duree en semaines. » ou « Date du segment introuvable. » |
| « Retards » | En **jours calendaires**, entre la date limite et la date de réception (ou aujourd'hui si rien n'est reçu) ; en rouge. |

- Les valeurs modifiées sont mises en évidence avant l'enregistrement ; une saisie invalide est signalée.
- Boutons : « Enregistrer », « Annuler », « × ».
- Messages : « Chargement... », « Aucune référence liée. », « Erreur : … ».
- Erreurs d'enregistrement : « Erreur détails références : … », par exemple « La duree doit etre un nombre entier de semaines. » ou « La date limite doit etre un nombre entier de semaines avant le debut du segment. »
- La fenêtre se met à jour si les données d'entrée changent dans un autre écran, sans écraser une saisie en cours.

**« Forcer la réalisation du plan » / « Modifier la réalisation forcée »** — pour déclarer terminé un plan validé avant d'avoir atteint son indice cible.
- En tête : « Numéro », « Désignation », « Type documentaire », « Zone » (si elle est renseignée), « Indice actuel », « Avancement actuel ».
- Avertissement : le plan sera considéré comme terminé à 100 %, à la date de diffusion de l'indice choisi.
- Liste obligatoire « Indice de réalisation » :
  - chaque indice déjà diffusé y figure une fois, avec sa première date (« B — diffusé le JJ/MM/AAAA »), du plus bas au plus haut ;
  - les dates futures sont exclues ;
  - l'indice présélectionné est celui qui correspond à la réalisation actuelle, sinon le plus haut.
- Note possible : « Réalisation forcée actuelle : le … (date saisie à la main, sans indice). »
- Refus :
  - « Aucun indice de ce plan n'a été diffusé dans la liste de plans : la réalisation ne peut pas être forcée. »
  - « Choisissez l'indice auquel le plan a été réalisé. »
  - « L'indice X n'est pas diffusé dans la liste de plans pour ce plan. »
  - « L'indice X est diffusé le …, une date future : la réalisation ne peut pas être forcée. »
- Boutons : « Annuler », « Enregistrer ».
- **Supprimer la réalisation forcée** demande une confirmation : « Supprimer la réalisation forcée de ce plan ? Son avancement sera de nouveau calculé selon son indice cible. » L'action est réversible.

**« Initialiser »**
- Confirmation : « Initialiser cette ligne ? Les dates et la ligne planning seront effacées, les durées seront mises à 0. »
- Le lien MS Project est retiré.
- En cas d'échec : « Erreur initialisation : … »

#### Zones
**« Ajouter une zone »** (depuis la liste Zone)
- Champs : « Projet » (non modifiable) et « Nom de zone » (exemple affiché « Ex: G2 / Zone Nord », 80 caractères au plus).
- Boutons : « Annuler », « Creer la zone », « x ». Échap ou un clic sur le fond ferment la fenêtre.
- Refus :
  - « Selectionne d'abord un projet. »
  - « Renseigne un nom de zone. »
  - « La zone « X » existe deja pour ce projet. » (la comparaison ignore majuscules, accents et ponctuation, et couvre les zones des autres services).
- Succès : « Zone ajoutee: X ». La zone apparaît comme un bandeau vide.

**« Modifier Zone »**
- Champs : « Projet », « Zone » (liste), « Nouveau nom » (exemple « Ex: Zone B »).
- Boutons : « Supprimer la zone » (rouge), « Renommer », « x ».
- Les deux actions ne touchent que les lignes **du service courant** : planning, données d'entrée et liste de plans.
- Elles sont **refusées si un autre service a des données dans la zone** : « Impossible de renommer la zone « X » : le service Synthese y a des données (3 lignes). », ou une variante qui liste plusieurs services.
  - Pendant la vérification : « Vérification des données des autres services… »
  - Si cette lecture échoue : « La zone n'a pas été renommée (ou supprimée) : les données des autres services n'ont pas pu être lues. Réessayez. »
- **Renommer :**
  - refus : « Selectionne une zone a renommer. », « Renseigne le nouveau nom de zone. », « Une zone avec ce nom existe deja pour ce projet. » ;
  - pendant l'opération : « Renommage en cours... » ; succès : « Zone renommee: A -> B. »
- **Supprimer :**
  - confirmation : « Supprimer la zone "X" ? Les documents seront conserves et passeront en Sans zone. » ;
  - pendant l'opération : « Suppression de la zone en cours... » ; succès : « Zone supprimee: X. »
- Zone sans aucune ligne dans ce service : « La zone « X » n'a aucune ligne dans le service … : rien n'a été renommé/supprimé. Elle vient du service … »
- Si d'autres services gardent la zone (vide), la fenêtre reste ouverte avec par exemple : « Zone « X » supprimée dans ce service. Le service … la garde (vide) : supprimez-la aussi depuis ce service. »

#### « Durées par défaut » (bouton « Durées »)
- **Périmètre :** une ligne de rappel indique « Projet … · zone … / toutes les zones · N lignes affichées. ». Seules les lignes affichées sont concernées, filtre de zone compris.
- **Tableau**, une ligne par type de document présent :

| Colonne | Contenu |
|---|---|
| « Type de document » | Le type. |
| « Concernées » | Le nombre de lignes. |
| « Durée 1 (sem.) » et « Durée 2 (sem.) » | « — » grisé, avec la bulle « Ce type de document n'utilise pas cette durée. », quand le type ne s'en sert pas. La bulle d'un champ indique « x vide(s), y déjà renseignée(s) ». |
| « Appliquer à » | « Seulement les vides » (une durée à 0 compte comme vide) ou « Toutes les lignes ». |

- **Aperçu en direct**, par exemple : « À appliquer : 12 durées sur 8 lignes · 3 déjà renseignées · 1 sans date de référence · 2 déjà à cette valeur ». Une saisie invalide affiche « Corrigez les durées en rouge : un nombre entier de semaines, ou rien. »
- **« Appliquer »** est grisé s'il n'y a rien à faire. Les dates sont recalculées comme pour une saisie en cellule.
- Messages :
  - « Aucune ligne à modifier avec ces réglages. »
  - « Une synchronisation du planning est en cours. Réessaie dans quelques secondes. »
  - « Planning verrouillé : clique sur Editer avant d'appliquer. »
  - « Durées par défaut appliquées — … »
  - « Aucune ligne de planning dans la sélection courante. »

#### Barre d'état (bas de la frise)
- « N ligne(s) planning affichée(s) | Projet : … | Zone : … (ou Toutes les zones) », avec parfois « | Aucune phase exploitable » et « | Synchronisation: n ligne(s) ».
- Autres messages : « Chargement du planning... », « Aucune ligne trouvée dans la table de planning. », « Erreur planning : … »

#### Export Excel (« Exporter »)
**Contenu :**
- Pendant l'export, le bouton affiche « Export… ».
- Le fichier contient **toutes les zones** du projet, quel que soit le filtre, relues au moment du clic, pour le service affiché. Il ne contient que le tableau, pas les barres.
- Nom du fichier : « Planning Structure - <Projet> - AAAA-MM-JJ.xlsx » (ou « Planning Topographie »). Il a un seul onglet, du même nom que le titre.

**Mise en forme :**
- Ligne 1 : le titre « Planning Structure », en bleu VINCI.
- Ligne 2 : « Projet : … ».
- Ligne 3 : « N° de projet : … · Exporté le JJ/MM/AAAA à HH:MM · n zones, n lignes ».
- Trois logos en haut à droite : VINCI Construction, le bloc délégation, DRTO.
- Ligne 5 : les en-têtes de l'écran, en blanc sur bleu. Elle est figée et répétée à l'impression. Le titre « Début » porte en commentaire « Date limite de réception des données d'entrées ».
- Les bandeaux de zone sont en bleu pâle, y compris « Sans zone ».
- Les lignes sont colorées comme à l'écran. Les dates sont de vraies dates (jj/mm/aaaa) ; Id et Ligne planning sont des nombres quand ils sont entiers.
- Un 100 % est en vert. Une réalisation forcée est écrite en toutes lettres sur fond vert. Un retard est en rouge gras, ou en orange s'il est justifié, avec la justification en commentaire.
- Mise en page : A4 paysage, ajustée à la largeur. Pied de page : projet, titre, « Page n / N ».

**Messages :** « Export Excel téléchargé : … » ou « Export Excel impossible : … », par exemple « la bibliothèque Excel n'a pas pu être chargée (connexion internet ?). » L'export demande une connexion internet.

#### Vue « Global »
**Rôle.** Voir sur une même page le planning Synthèse et le planning Structure du projet, avec les contrôles de cohérence entre les deux, **sans rien pouvoir modifier**. La vue est accessible quel que soit le service choisi, même en lecture seule.

**Ce qui disparaît en mode Global :** la frise et sa barre d'état, « Editer » (le planning repasse en verrouillé), « Lien Structure », « Par étage », « Paramètre », « Durées », « Exporter », et « Ajouter Zone » / « Modifier Zone » dans la liste Zone. Le filtre de zone reste appliqué.

**Le tableau.** Les colonnes sont « Nom », « N° », « Indice », « Durée », « Début », « Fin », « État », avec un Gantt à droite.
- La Durée s'écrit « n sem. » pour Structure et « n jour(s) » pour Synthèse.
- Les dates s'écrivent « Lun 05/10/26 ».

**Arborescence.** Des triangles ▸/▾ replient et déplient les lignes. Par défaut, les zones sont dépliées et tout le reste est replié. Les zones sont triées par nom, « Sans zone » en dernier. Dans chaque zone, dans cet ordre :
1. les **niveaux liés**, par exemple « RDC, R+1 ⇄ 3032 — Nom du coffrage » (fond bleu-gris). Ils contiennent les lignes « Synthèse · <étage> » avec leur contenu Synthèse, puis la ligne du coffrage avec ses armatures ;
2. les coffrages sans étage lié, avec « n armature(s) » ;
3. les étages Synthèse non liés, ou liés à un coffrage d'une autre zone ;
4. les tâches Synthèse hors étage ;
5. les autres documents Structure regroupés par type (« NDC », « COUPES », « DÉMOLITION », ou le nom d'un type libre), avec « n document(s) ».

**Couleurs.** La zone (nom souligné en gras), l'étage, le cycle, la réunion et le démarrage gardent les couleurs de la vue Synthèse ; les documents gardent celles du tableau Structure.

**Le Gantt.**
- Les barres Structure sont identiques à celles de la frise : phases, couleurs de retard, marques « Données d'entrées » et démarrage.
- Un coffrage ou un groupe de type replié montre une seule barre couvrant toute la section, aux couleurs du type, avec un bord vert si tout est réalisé.
- La période suit le bouton d'échelle et les dates du bandeau. Glisser déplace la période ; Ctrl + molette, ou la molette sur l'échelle, zoome.
- Les jours non travaillés et le trait d'aujourd'hui sont affichés.

**Colonne « État ».** Elle affiche des pastilles colorées, la plus grave en premier ; la bulle donne l'explication complète.
- **Rouge :** « retard n j », « n retard(s) Synthèse », « Synthèse en retard de n j », « coffrage X introuvable », « n retard(s) Structure », « n armature(s) en retard ». La **Fin** de la tâche fautive est en rouge gras.
- **Orange :** « retard n j (justifié) », « à mettre à jour : 0 Prev le … », « n à mettre à jour ».
- **Vert :** « ✓ cohérent ».
- **Gris :** « terminé », « terminé (retard n j) », « non lié à un coffrage », « non vérifiable », « ✓ cohérent (n contrôle(s) non vérifiable(s)) », « lié au coffrage X (zone) ».

**Contrôles faits pour chaque étage lié à un coffrage** (retards comptés en jours ouvrés) :
1. La tâche contrôlée de l'étage doit finir au plus tard le jour du Début du plan de coffrage lié. Bulle : « Fin trop tardive : à finir au plus tard le … (début du plan de coffrage X dans le planning Structure). »
2. Le jalon de démarrage de l'étage ne doit pas tomber après le plus ancien démarrage des travaux du coffrage et de ses armatures : « Démarrage prévu après le démarrage des travaux de Structure (…). »
3. La tâche « FOND DE PLAN DE SYNTHESE » doit démarrer à la date « 0 Prev » du coffrage, prise dans la liste de plans. Sinon, l'étage est « à mettre à jour » (le cas d'un 0 Prev tombant un week-end est à vérifier).

**Autres règles :**
- Un coffrage lié qui n'existe plus est signalé « coffrage X introuvable ».
- Les contrôles impossibles sont listés « Non vérifiable : … », par exemple « pas de tâche contrôlée dans l'étage », « le coffrage X n'a pas de date 0 Prev », « pas de tâche « FOND DE PLAN DE SYNTHESE » dans l'étage ».
- Un document Structure non terminé est en retard selon la même règle que la colonne « Retard (j) ». S'il est justifié, la pastille est orange et la bulle affiche « Retard justifié : … ».

**Barre du bas :**
- Les compteurs : « n étage(s) lié(s) · n non lié(s) · n retard(s) Synthèse · n à mettre à jour · n retard(s) Structure », avec « · n coffrage(s) introuvable(s) » s'il y en a.
- Le bouton **« Liés seulement »** (bleu quand il est actif) ne garde que les étages liés et leur coffrage.
- Le bouton **« Alertes seulement »** (rouge quand il est actif) ne garde que les lignes en alerte et ce qui les contient, tout déplié.
- Les deux boutons se cumulent. Il n'y a pas de bouton « Actualiser ».
- Le séparateur entre le tableau et le Gantt se glisse, ou se règle avec les flèches du clavier. Sa position est retenue, avec un minimum d'environ 660 px pour le tableau.

**Messages :**
- « Choisissez un projet pour afficher son planning global. »
- « Chargement du planning global… »
- « Aucune ligne de planning pour ce projet. » (ou « … dans cette zone. »)
- « Aucune alerte sur ce projet. »
- « Aucun étage de Synthèse lié à un coffrage sur ce projet. »
- « Aucune alerte sur les éléments liés de ce projet. »
- « Le planning global n'a pas pu être lu. Rouvrez la vue Global pour réessayer. »
- en rouge dans la barre : « La dernière relecture a échoué : les dates affichées peuvent être anciennes. »

La vue se relit seule à chaque modification de l'un ou l'autre service, et au changement de projet. Un changement de service ne la recharge pas.

#### Liens avec les autres écrans
- **Liste de plans :**
  - elle fournit les indices diffusés (donc l'indice, le réalisé, la date de réalisation et le retard), les indices proposés pour la réalisation forcée, et la date « 0 Prev » des coffrages ;
  - elle reçoit les changements de zone ;
  - elle calcule sa propre colonne de retard avec la même règle.
- **Références projet (données d'entrée) :**
  - elles fournissent la marque « Données d'entrées » et le contenu de la fenêtre « Détails » ;
  - elles reçoivent les dates limites recalculées, les cases « Bloquant », les durées limites et les changements de zone.
- **MS Project :**
  - on glisse ses tâches sur les lignes du planning ;
  - l'import et la modification de dates dans MS Project appliquent la même règle de dates aux lignes liées ;
  - sa colonne « Planning Projet » reflète les liens créés ici.
- **Projets :** ils fournissent la liste des projets et l'indice cible par service. Les zones sont partagées entre services.
- **Alertes :** les alertes du planning (retard, ou fin de barre dans moins de 7 jours sans être à 100 %) alimentent la fenêtre « Alertes planning » du suivi des dépenses (lien exact à vérifier).

#### Désactivé dans le code (vue Structure)
- Les boutons « < », « Aujourd'hui » et « > » ont été retirés.
- Un mode « agrégé » de la frise n'est utilisé que quand elle est intégrée à un autre écran ; il n'a pas de bouton ici.

### 5.B Vue du service Synthèse

Les renvois « § n » de cette partie désignent ses propres sous-parties (§ 1 à § 22).

#### § 1. À quoi sert la vue Synthèse et qui l'utilise
Quand on choisit le service « Synthese » dans la liste « Service : » du bandeau, la frise des documents Structure disparaît. À sa place s'affiche un planning construit comme celui que le service Synthèse tenait dans Microsoft Project :
- un tableau de tâches à gauche ;
- un diagramme de Gantt à droite, aligné ligne pour ligne sur le tableau.

Le planning est organisé par zone, puis par étage, puis par cycle.

**Qui l'utilise.** Les personnes du service Synthèse, qui le modifient. Les autres services le consultent sans pouvoir le modifier (§ 21).

**Ce qu'on y fait.** On planifie, étage par étage :
- le fond de plan de synthèse ;
- les réceptions des rendus des corps d'état techniques ;
- les plans de synthèse (réseaux, réservations, terminaux) ;
- les réunions et les visas ;
- la signature et le démarrage du gros œuvre.

On y relie aussi chaque étage au plan de coffrage correspondant de Structure.

**Ce qui ne sort pas de la vue.** Les tâches de Synthèse n'apparaissent ni dans la frise Structure ni dans les autres écrans, et elles ne comptent pas dans l'avancement des documents.

#### § 2. Le bandeau en vue Synthèse
De gauche à droite :
- **« Projet : »** et **« Zone : »**. La liste Zone propose « Toutes les zones », les zones du projet, puis « Ajouter Zone » et « Modifier Zone ».
- **« Global »** : affiche le planning commun Synthèse + Structure, en lecture seule (partie 5.A).
- **« Editer »** : déverrouille la modification. Il est verrouillé à chaque ouverture. Infobulles : « Activer l'edition du planning », puis « Verrouiller le planning ».
- **« Lien Structure »** : uniquement dans la vue Synthèse (§ 20).
- **« Par étage »** : bouton à deux positions, visible seulement si le projet dispose de ce réglage (§ 15).
- **« Paramètre »** : uniquement dans la vue Synthèse (§ 17).
- **Le bouton d'échelle** (« Semaine » → « Mois » → « Année » → « Semaine »), suivi du texte de la période affichée.
- **La liste « Service : »** et sa pastille « Modification autorisée » ou « Lecture seule ».

Les boutons « Durées » et « Exporter » du planning Structure sont masqués dans la vue Synthèse. En vue Global, « Editer », « Lien Structure », « Par étage » et « Paramètre » disparaissent, et « Editer » repasse en verrouillé.

#### § 3. Le tableau : colonnes

| Colonne (titre affiché) | Contenu |
|---|---|
| (sans titre ; infobulle « N° de ligne ») | Le numéro de la ligne, compté sur tout le projet comme si tout était déplié. Replier ou filtrer une zone ne change pas les numéros. Les zones, étages et cycles ont aussi un numéro. |
| Nom de la tâche | Le nom de la ligne, avec un triangle de repli ▸/▾ sur les zones, étages et cycles. Le nom complet s'affiche au survol. |
| N° | Texte libre, sur les tâches seulement. |
| Indice | Texte libre, sur les tâches seulement. |
| Durée | En jours ouvrés : « 5 jours », « 1 jour », « 0 jour ». Une durée inconnue s'affiche « — ». |
| Début / Fin | Sous la forme « Lun 05/01/26 ». Une tâche sans date affiche « — ». |
| Lien | La tâche que suit celle-ci : son numéro de ligne, le type de lien et le décalage, par exemple « 45FD », « 46FD+5 » ou « 12FF-1 ». « ? » si la tâche suivie n'a plus de ligne. Cette colonne se consulte, on ne la saisit pas. |

**Récapitulatifs.** Sur les zones, étages et cycles, Durée, Début et Fin sont calculés à partir de toutes les tâches qu'ils contiennent, et ne se modifient pas. Ces cellules restent vides si aucune tâche contenue n'est datée. Le calcul suit la règle de Microsoft Project : un jalon qui suit une tâche (lien fin → début) compte son jour, alors qu'un jalon libre placé en dernier ne compte pas le sien.

**Repères à côté du nom d'une tâche** (petits dessins expliqués au survol) :
- Trois traits pour le mode de la tâche, selon son lien. Infobulles :
  - « En escalier : commence après la tâche qu'elle suit » ;
  - « En parallèle : finit en même temps que la tâche qu'elle suit » ;
  - « Commence en même temps que la tâche qu'elle suit ».

  L'infobulle rappelle le lien, par exemple « (lien 13FD) ».
- Un repère de tâche contrôlée : « Tâche contrôlée par rapport au coffrage. » ou « … (par défaut). », suivi de la limite quand elle est connue. Ce repère devient rouge en cas de dépassement.

**Emblème d'étage.** Deux maillons s'affichent à côté du nom de chaque étage :
- verts : « Étage lié au coffrage 3021 de Structure. » ;
- rouges : « Étage non lié à un coffrage de Structure. »

**Largeurs.**
- On élargit une colonne en glissant la poignée au bord droit de son en-tête ; un double-clic sur la poignée rend la largeur par défaut.
- Le séparateur entre le tableau et le Gantt se glisse à la souris, ou se règle au clavier avec ← et →.
- Ces largeurs sont retenues sur le poste.

**Messages à la place du tableau :**
- « Choisissez un projet pour afficher ses tâches. »
- « Chargement des tâches… »
- « Aucune zone pour ce projet. Ajoutez-en une avec la liste « Zone » du bandeau (« Ajouter une zone »). »
- « Les tâches du projet n'ont pas pu être lues. Elles seront relues au prochain changement. »

#### § 4. Organisation des lignes et couleurs (affichage par zone, par défaut)
**Zones.**
- Toutes les zones du projet sont affichées, y compris celles créées par d'autres services, triées par nom.
- Une zone « Sans zone » s'ajoute à la fin si des tâches n'ont pas de zone ; elle ne contient jamais d'étage.
- Ligne de zone : fond vert, texte gras souligné, plus grand.

**Dans une zone :** d'abord les tâches hors étage, puis les étages.
- Les étages sont triés par date (début, puis fin, puis nom) ; ceux sans date viennent en dernier.
- Ligne d'étage : orange clair, gras.

**Dans un étage :** ses tâches et ses cycles, dans l'ordre choisi par l'utilisateur, ou à défaut dans l'ordre de création (celui du modèle).
- Un cycle placé directement dans l'étage : bande grise, gras.
- Un sous-cycle : gras, sans bande.
- Chaque niveau est décalé d'un cran vers la droite, sans limite de profondeur.

**Couleurs des tâches :**
- réunion : bleu clair ;
- démarrage du gros œuvre : rouge clair (rosé) ;
- autres tâches, signature comprise : sans fond.

**Repli.**
- On replie ou déplie avec le triangle, même en lecture seule.
- Le repli n'est pas enregistré : tout est déplié au changement de projet ou d'affichage.
- Ce qu'on vient d'ajouter ou de déplacer déplie automatiquement ce qui le contient.

**Filtre de zone.** Choisir une zone dans le bandeau n'affiche que celle-ci. Les recalculs de dates continuent pourtant de toucher les zones masquées.

**Mise à jour.** Le tableau suit les changements faits ailleurs (par une autre personne, ou dans un autre écran) sans rechargement.

#### § 5. Le diagramme de Gantt
Le Gantt se consulte : on ne déplace pas les barres, les dates se modifient dans le tableau.

**Échelle.** Deux bandeaux de dates :
- Semaine : « janv. 2026 · S2 » / « lun 5 » ;
- Mois : « janvier 2026 » / numéros des jours ou « S2 » ;
- Année : « 2026 » / mois abrégés.

**Fond.**
- Les week-ends et les jours fériés sont en gris clair, quand le zoom le permet.
- Un trait rouge vertical marque aujourd'hui.

**Formes.**
- **Tâche :** barre turquoise à bord plus foncé, du début du premier jour à la fin du dernier, avec le nom écrit à droite.
- **Jalon (durée 0) :** losange bleu-vert, avec le nom à gauche et la date « jj/mm » à droite. Un jalon qui suit une tâche en fin → début se place à la fin de la journée, comme dans Microsoft Project ; sinon, au milieu de son jour.
- **Zone :** barre noire avec une pointe vers le bas à chaque bout, le nom à gauche.
- **Étage, cycle et sous-cycle :** fin crochet noir avec une patte à chaque bout, le nom à droite.

**Flèches de lien.** Elles ont la couleur du bord des barres et suivent la convention de Microsoft Project :
- fin → début : du bout du prédécesseur vers le début du successeur ;
- début → début : par la gauche ;
- fin → fin : par la droite, jusqu'à la fin du successeur.

Une flèche peut traverser plusieurs lignes. Dans un groupe où aucune tâche n'a de lien, une flèche est quand même dessinée entre deux tâches datées consécutives. Une ligne repliée ou non datée n'a pas de flèche.

**Limite de la tâche contrôlée.**
- Un trait rouge pointillé vertical, sur la ligne de cette tâche, marque la fin du dernier jour permis. Il s'affiche même si la tâche n'est pas datée.
- Si la tâche dépasse la limite, sa barre devient rose à bord rouge, ou son losange devient rouge.

**Navigation.**
- Glisser à la souris dans le Gantt déplace la période.
- Ctrl + molette, ou la molette sur l'échelle des dates, zoome sous le curseur (de 2 jours à 10 ans).
- La molette seule fait défiler les lignes.
- Le bouton d'échelle du bandeau change la période. Cette période est partagée avec la frise du planning Structure.

#### § 6. Modifier dans le tableau : saisie et règles des dates
Pour modifier, il faut que « Editer » soit activé et avoir le droit de modifier ce service. Un clic sur une cellule modifiable ouvre la saisie. Sont modifiables : le nom, le N°, l'Indice, la Durée, le Début et la Fin d'une tâche, et le nom d'un étage ou d'un cycle.

**Clavier :**
- Entrée ou F2 ouvre la saisie ; Entrée valide ; Échap annule.
- Tab et Maj+Tab valident puis passent à la cellule suivante ou précédente de la tâche (Nom → N° → Indice → Durée → Début → Fin).
- Quitter la cellule valide la saisie.
- Dans la Durée, ↑ et ↓ (ou les boutons ▲▼) ajoutent ou retirent un jour, de 0 à 9999. Sur une cellule Durée sélectionnée, ↑ et ↓ ouvrent directement la saisie avec la valeur changée.
- Les dates se choisissent dans un calendrier.

**Règles :**
- **Jours ouvrés :** du lundi au vendredi, sans les 11 jours fériés de métropole (1er janvier, lundi de Pâques, 1er mai, 8 mai, Ascension, lundi de Pentecôte, 14 juillet, 15 août, 1er novembre, 11 novembre, 25 décembre).
  - Un Début saisi sur un jour non ouvré avance au jour ouvré suivant.
  - Une Fin saisie sur un jour non ouvré recule au jour ouvré précédent.
- **Durée acceptée :** « 5 », « 5j », « 5 j » ou « 5 jours ». 0 fait un jalon.
- **Durée changée sur une tâche datée, sans lien :** le Début est gardé, la Fin suit. Avec 0, la tâche devient un jalon au Début.
- **Durée changée sur une tâche qui suit une autre tâche datée** (lien fin → début ou début → début) : la tâche se replace aux dates que lui donne son lien, comme dans Microsoft Project. Un Début déplacé à la main revient à sa place. Pour garder un écart, il faut un décalage dans le lien (« +n »).
- **Durée changée sur une tâche sans date :** la durée est seulement retenue.
- **Début ou Fin changé :** l'autre date est gardée et la Durée est recalculée. Si la date saisie dépasse l'autre date, la tâche se décale en gardant sa Durée. Un jalon se déplace simplement.
- **Date saisie sur une tâche sans date :** sa durée prévue donne l'autre date. Avec une durée 0, c'est un jalon ; avec une durée inconnue, une tâche d'un jour.
- **Tâche qui finit avec une autre (lien fin → fin) :**
  - sa Fin reste celle du lien ;
  - changer sa Durée avance ou recule son Début ;
  - un Début saisi change la Durée ;
  - la Fin ne se saisit pas : « « X » finit avec « Y » (lien FF) : changez sa durée, ou la fin de « Y ». » Le même message s'affiche pour la date d'un jalon lié de cette façon ;
  - un Début après la Fin est refusé : « Le début ne peut pas être après la fin : « X » finit avec « Y » (lien FF). »
- **Date saisie sur une tâche liée :** la tâche garde la date saisie, même si elle contredit son lien.
- **Recalcul en cascade :**
  - chaque changement de date ou de durée recale, de proche en proche et jusqu'au bout, toutes les tâches qui en dépendent, dans toutes les zones ;
  - ce qui précède ne bouge jamais ;
  - une tâche qui suit une tâche non datée ne bouge pas.
- **Cycle en parallèle :** si une durée change dans un cycle en parallèle, le cycle se réorganise autour de sa tâche la plus longue (§ 14).

**Refus (message dans la barre du bas) :**
- « Le nom de la tâche ne peut pas être vide. » et « … est limité à 200 caractères. »
- « Le N° est limité à 50 caractères. » et « L'indice est limité à 50 caractères. »
- « La durée doit être un nombre entier de jours, de 0 (jalon) à 9999. »
- « Date invalide. » et « Date invalide : choisissez une date entre 2000 et 2100. »
- « Le début ne peut pas être après la fin. » et « La fin ne peut pas être avant le début. »
- Pour un étage : « Le nom de l'étage ne peut pas être vide. », « Le nom de l'étage doit contenir au moins une lettre ou un chiffre. », « Un étage « X » existe déjà dans cette zone. » Les accents, majuscules et ponctuation ne comptent pas, sauf le signe devant un chiffre : « R+1 » et « R-1 » sont deux étages différents.
- Pour un cycle : « Le nom ne peut pas être vide. » Deux cycles peuvent porter le même nom.

#### § 7. Les liens entre tâches
Une tâche suit au plus une autre tâche, son prédécesseur. Il y a trois types de lien :
- **FD (fin → début) :** la tâche commence le jour ouvré qui suit la Fin du prédécesseur. Un jalon se pose le jour même de cette Fin.
- **DD (début → début) :** la tâche commence le jour où commence le prédécesseur.
- **FF (fin → fin) :** la tâche finit le jour où finit le prédécesseur ; son Début se calcule à rebours.

Un décalage peut s'ajouter, en « +n » ou « -n » jours ouvrés (exemple : « FD+5 »).

Les liens viennent :
- du modèle d'étage ;
- de l'enchaînement automatique quand on ajoute, déplace ou supprime une tâche ou un cycle ;
- de la fenêtre « Modifier le lien… ».

#### § 8. La fenêtre « Modifier le lien… »
On l'ouvre par un clic droit sur une tâche.
- **Titre :** « Lien de « nom » ».
- **Recherche :** « Rechercher une tâche (nom ou n° de ligne) ». Entrée choisit la première tâche trouvée, sans valider la fenêtre.
- **« Suit la tâche : »** :
  - on choisit « Aucune (sans lien) » ou une tâche de la même zone ;
  - les tâches sont rangées sous leurs étages et cycles, avec leur numéro de ligne et leurs dates (« Lun 05/01/26 → Mar 06/01/26 » ou « sans dates ») ;
  - sont grisées la tâche elle-même (« elle-même ») et les tâches qui en dépendent (« dépend d'elle ») ;
  - le lien actuel est déjà coché. S'il vise une autre zone, cette tâche apparaît sous « Autres zones ».
- **« Type » :** « Fin → début », « Début → début » ou « Fin → fin ».
- **« Décalage … jours ouvrés » :** un nombre entier, éventuellement négatif.
- **Aperçu avant validation :** « Nouvelles dates : … → … », « Lien inchangé. », « Sans lien : la tâche garde ses dates. », « La tâche à suivre n'a pas de dates : seul le lien sera enregistré. », ou le motif d'un refus.
- **Boutons :** « Annuler » et « Valider ». Échap ferme sans rien changer.
- **Refus :**
  - « Le décalage doit être un nombre entier de jours ouvrés. »
  - « Le décalage est limité à 9999 jours ouvrés. »
  - « Une tâche ne peut pas se suivre elle-même. »
  - « La tâche à suivre n'existe plus. »
  - « Ce lien ferait une boucle : « A » dépend déjà de « B ». »
- **À la validation :**
  - la tâche prend les dates que lui donne le lien, en gardant sa durée, puis tout ce qui en dépend se recale ;
  - revalider le même lien remet en place une tâche qui s'en était écartée ;
  - un lien posé ici n'est pas réorganisé ensuite : un cycle en parallèle peut ainsi devenir « mélangé ».

#### § 9. Le menu du clic droit (libellés exacts)
Le menu s'ouvre par un clic droit, par la touche Menu ou par Maj+F10. On s'y déplace avec ↑ et ↓, et Échap le ferme. Sans « Editer », ou en lecture seule, le menu ne s'ouvre pas et un message l'explique (§ 21). Une entrée grisée reste cliquable : le clic explique pourquoi l'action est impossible.

| Ligne cliquée | Entrées, dans l'ordre |
|---|---|
| Zone (affichage par zone) | Ajouter une tâche · Ajouter une réunion · Ajouter un étage (absent sur « Sans zone ») |
| Étage | Ajouter une tâche · Ajouter une réunion · Ajouter un cycle · Supprimer l'étage |
| Cycle / sous-cycle | Ajouter une tâche · Ajouter une réunion · Ajouter un sous-cycle · Passer en escalier et/ou Passer en parallèle (§ 14) · Supprimer le cycle / Supprimer le sous-cycle |
| Tâche | Ajouter une tâche · Ajouter une réunion · Modifier le lien… · (tâche d'étage seulement) Contrôler par rapport au coffrage, ou Ne plus contrôler par rapport au coffrage, ou « Contrôlée par rapport au coffrage (par défaut) » grisée · Supprimer la tâche |
| Ligne étage (affichage par étage) | Ajouter un étage… · Ajouter « R+1 » dans « Zone 3 » (une entrée par zone qui n'a pas cet étage ; sinon « Ajouter une zone », grisée) · Supprimer l'étage |
| Zone sous un étage (affichage par étage) | Ajouter une tâche · Ajouter une réunion · Ajouter un cycle · Supprimer l'étage dans cette zone |
| « Sans étage » | Ajouter un étage… |
| Zone de « Sans étage » | Ajouter une tâche · Ajouter une réunion · Ajouter un étage… |

#### § 10. Ajouter, supprimer, renommer
**« Ajouter une tâche »**
- Crée « Nouvelle tâche », d'une durée d'un jour, et ouvre aussitôt la saisie de son nom.
- **Emplacement :** juste sous la tâche cliquée. Depuis un cycle ou un étage, elle va à la fin de son contenu, toujours au-dessus de la fin d'étage fixe (§ 12).
- **Enchaînement :**
  - elle suit en fin → début la tâche du dessus, dont elle prend les dates ; elle reste sans date si la tâche du dessus n'en a pas ;
  - la tâche du dessous, si elle suivait la tâche du dessus, suit désormais la nouvelle, en gardant son décalage, et les dates se recalent ;
  - sans tâche au-dessus, elle commence le jour ouvré qui suit la dernière Fin de son groupe, ou demain (jour ouvré) si rien n'est daté ;
  - dans un cycle en parallèle, elle finit avec la tâche pilote.
- Message : « Tâche ajoutée dans « … ». »

**« Ajouter une réunion »**
- Même emplacement et même lien qu'une tâche.
- Crée « REUNION + DIFFUSION SYT », un jalon de 0 jour sur une ligne bleue. Le nom ne s'ouvre pas en saisie.
- Message : « Réunion ajoutée dans « … ». »

**« Ajouter un cycle » / « Ajouter un sous-cycle »**
- Crée « Nouveau cycle » à la fin de l'étage (au-dessus de SIGNATURE), ou « Nouveau sous-cycle » à la fin du cycle cliqué. Le nom s'ouvre en saisie.
- Le cycle est vide et sans lien.
- Messages : « Cycle ajouté dans l'étage « SS1 ». » et « Sous-cycle ajouté dans « CYCLE 2 ». »

**« Ajouter un étage »** (depuis une zone, en affichage par zone)
- Crée un étage complet d'après le modèle du projet (§ 11 et § 17), nommé « Nouvel étage », puis « Nouvel étage 2 »… Le nom s'ouvre en saisie.
- Message : « Étage ajouté dans « Zone 1 ». »
- La création se fait entièrement ou pas du tout : « L'étage n'a pas pu être créé complètement : rien n'a été gardé. Réessayez. »

**Renommer un étage**
- Toutes les lignes de l'étage suivent le nouveau nom.
- Si l'étage portait encore son nom par défaut, ce nom est remplacé partout dans les noms de ses tâches et cycles.
- Sinon, seuls « NIV ancien nom » et « GO ancien nom » sont remplacés dans les noms des tâches.

**Supprimer** (toujours après confirmation)
- **Une tâche :** « Supprimer la tâche « X » ? ». La chaîne se referme : la tâche du dessous suit ce que suivait la tâche supprimée. Message : « Tâche « X » supprimée. »
- **Un cycle :** « Supprimer « CYCLE 2 », son sous-cycle et ses 6 tâches ? ». Le cycle part avec tout son contenu, et la chaîne se referme. Message : « « CYCLE 2 » supprimé. »
- **Un étage :** « Supprimer l'étage « SS1 » et ses 22 tâches ? ». Les liens qui visaient ses lignes sont effacés. Message : « Étage « SS1 » supprimé. »

#### § 11. Le modèle d'étage par défaut
« {E} » est remplacé par le nom de l'étage. Toutes les tâches arrivent sans date et avec une durée de 0 jour : on saisit ensuite les durées.

La dernière colonne donne les durées de la capture Microsoft Project de référence. Elles ne sont pas pré-remplies, sauf si le projet a son propre modèle (§ 17). Les repères 0 à 19 servent seulement à lire le tableau.

| Rep. | Ligne | Place | Lien | Durée (capture) |
|---|---|---|---|---|
| 0 | RECEPTION ARCH/TOPO/STR | étage | — | 0 |
| – | CYCLE 1 | étage | | |
| 1 | FOND DE PLAN DE SYNTHESE NIV {E} | CYCLE 1 | DD sur 0 | 2 |
| 2 | DIFFUSION FDS Indice 0 | CYCLE 1 | FD sur 1 | 0 |
| 3 | RECEPTION RENDU CET RESEAUX (GED) | CYCLE 1 | FD sur 2 | 10 |
| 4 | VISA Indice 0 | CYCLE 1 | FD sur 3 | 10 |
| 5 | PLAN DE SYNTHESE RESEAUX NIV {E} | CYCLE 1 | FD sur 3 | 5 |
| 6 | REUNION + DIFFUSION SYT RSX Indice 0 (réunion) | CYCLE 1 | FD sur 5 | 0 |
| – | CYCLE 2 | étage | | |
| 7 | RECEPTION RENDU CET RSX RESA TER | CYCLE 2 | FD sur 6 | 5 |
| – | PLAN SYT CYCLE 2 (sous-cycle) | CYCLE 2 | | |
| 8 | PLAN DE SYNTHESE RESEAUX NIV {E} | PLAN SYT CYCLE 2 | FD sur 7 | 5 |
| 9 | PLAN DE SYNTHESE RESERVATIONS NIV {E} | PLAN SYT CYCLE 2 | FF sur 8 | 2 |
| 10 | PLAN DE SYNTHESE TERMINAUX NIV {E} | PLAN SYT CYCLE 2 | FF sur 8 | 2 |
| 11 | REUNION + DIFFUSION SYT (réunion) | CYCLE 2 | FD sur 8 | 0 |
| – | CYCLE 3 | étage | | |
| 12 | RECEPTION RENDU CET RSX RESA TER | CYCLE 3 | FD sur 11 | 5 |
| 13 | VISA Indice A | CYCLE 3 | FD sur 12 | 10 |
| – | PLAN SYT CYCLE 3 (sous-cycle) | CYCLE 3 | | |
| 14 | PLAN DE SYNTHESE RESEAUX NIV {E} | PLAN SYT CYCLE 3 | FD sur 12 | 5 |
| 15 | PLAN DE SYNTHESE RESERVATIONS NIV {E} | PLAN SYT CYCLE 3 | FF sur 14 | 2 |
| 16 | PLAN DE SYNTHESE TERMINAUX NIV {E} | PLAN SYT CYCLE 3 | FF sur 14 | 2 |
| 17 | REUNION + DIFFUSION SYT (réunion) | CYCLE 3 | FD sur 14 | 0 |
| 18 | SIGNATURE PLANS SYNTHESE | fin d'étage fixe | FD+5 sur 17 | 0 |
| 19 | DEMARRAGE GO {E} (date prévisionnelle) (rouge) | fin d'étage fixe | FD sur 18 | 0 |

L'étage compte 26 lignes, ligne d'étage comprise.

**Exemple de contrôle.** Avec les durées de la capture et la réception au vendredi 02/01/26, on obtient :
- cycle 1 : 22 jours (02/01 → 02/02) ;
- cycle 2 : 10 jours (27/01 → 09/02), dont PLAN SYT CYCLE 2 : 5 jours ;
- cycle 3 : 15 jours (10/02 → 02/03) ;
- étage : 42 jours ;
- SIGNATURE et DEMARRAGE GO : le 02/03/26.

#### § 12. La fin d'étage fixe
- SIGNATURE PLANS SYNTHESE puis DEMARRAGE GO sont toujours les deux dernières lignes de l'étage, hors de tout cycle, et sans poignée de glisser.
- Ce qu'on ajoute ou dépose en fin d'étage arrive juste au-dessus de SIGNATURE. C'est le cas d'un nouveau cycle, et aussi de « Ajouter une tâche » lancé depuis ces deux lignes.
- La SIGNATURE suit alors la nouvelle dernière tâche, 5 jours ouvrés après elle ; DEMARRAGE GO suit le même jour.
- Les étages créés avant cette règle s'affichent de la même façon ; leur SIGNATURE est reconnue à son nom.

#### § 13. Ordre libre et glisser-déposer
**Déplacer une tâche.**
- En mode « Editer », une poignée ⠿ apparaît au survol d'une tâche. On la glisse vers une autre place, un autre cycle, un autre étage ou une autre zone.
- Une copie de la ligne suit le pointeur, avec une légende :
  - « Placer avant « X » » ;
  - « Placer après « X » » ;
  - « Déplacer dans « CYCLE 2 » » ;
  - « Déplacer à la fin de « … » » ;
  - « Déplacer à la fin du niveau de la zone « Zone 1 » ».
- Un trait montre l'emplacement d'arrivée. Il commence au retrait du niveau visé, ce qui distingue « après la dernière tâche de CYCLE 1 » de « avant CYCLE 2 ». Une destination « à la fin de » est surlignée.
- En affichage par étage, la légende nomme la zone. Sur une ligne étage, elle dit « Visez une zone de l'étage ».
- La moitié haute d'une ligne vise « avant », la moitié basse « après ». Sur un cycle, la moitié haute vise « avant le cycle » et la moitié basse « à la fin du cycle ».
- La liste défile seule près des bords. Échap annule. Lâcher hors des lignes, ou au même endroit, ne fait rien.
- **Enchaînement après un déplacement :**
  - à l'ancienne place, la chaîne se referme ;
  - à la nouvelle place, la tâche suit la tâche du dessus en fin → début, et la tâche du dessous la suit si elle suivait celle du dessus (décalage gardé) ;
  - les dates se recalent ;
  - aucun déplacement ne crée de boucle.

**Déplacer un cycle.** Un cycle se glisse aussi par sa poignée, avec tout son contenu. Il ne sort jamais de son étage, et ne peut pas aller en lui-même ni dans l'un de ses sous-cycles.

**Règle du bloc.** Le cycle bouge comme un bloc de tâches, et le lien d'entrée appartient à la place, pas au bloc :
- à l'ancienne place, la tâche du dessous reprend le lien d'entrée du bloc ;
- à la nouvelle place, la première tâche du bloc suit la tâche du dessus. Si l'ancien occupant de cette place avait un autre type de lien (par exemple DD sur la réception), le bloc le reprend tel quel ;
- la tâche du dessous suit la tâche de sortie du bloc : celle que suivait la tâche du dessous, ou à défaut celle qui finit le plus tard.

Exemple : CYCLE 2 placé au-dessus de CYCLE 1 prend le lien DD sur la réception, et le FOND DE PLAN suit la fin de CYCLE 2. L'étage est alors signalé « à mettre à jour » vis-à-vis de Structure.

#### § 14. Cycles imbriqués, escalier, parallèle et tâche pilote
Les cycles s'imbriquent sans limite : cycle dans un étage, sous-cycle dans un cycle, etc. Les sous-cycles « PLAN SYT CYCLE n » du modèle sont des sous-cycles ordinaires.

**Mode d'un cycle.** L'outil le déduit des liens ; aucun réglage n'est enregistré. Le menu propose l'autre mode :
- cycle en escalier → « Passer en parallèle » ;
- cycle en parallèle → « Passer en escalier » ;
- cycle « mélangé » → les deux entrées ;
- moins de deux éléments → aucune entrée.

**Escalier.**
- Chaque élément direct du cycle commence après la sortie du précédent (fin → début).
- Un sous-cycle compte pour un bloc et garde son propre mode.
- Le lien d'entrée du cycle passe au premier élément. La tâche qui suit le cycle suit le dernier élément, avec son décalage.

**Parallèle.**
- Toutes les tâches du cycle, à toute profondeur, finissent le même jour que la tâche pilote (fin → fin, sans décalage), comme les réservations et terminaux d'un « PLAN SYT ».
- Les sous-cycles sont eux aussi reconstruits en parallèle.
- **La tâche pilote est la plus longue.** À égalité, l'outil garde la pilote actuelle, sinon la première.
- Seule la tâche pilote suit la tâche d'avant le cycle. Aucune tâche ne commence donc avant la fin de la tâche d'avant.
- La tâche qui suit le cycle suit celle qui finit le plus tard.

**Messages :**
- « « CYCLE 2 » passé en parallèle. »
- « … est déjà en escalier. »
- « … n'a pas pu passer en parallèle. »
- « … n'est passé qu'en partie en parallèle. »

**Maintien du parallèle.** Après un ajout, un glisser, une suppression ou un changement de durée, un cycle en parallèle le reste, autour de sa tâche la plus longue. Une tâche ajoutée ou déposée dedans finit avec la tâche pilote, et devient la pilote si elle est la plus longue.

#### § 15. Affichage « Par étage » ou par zone
**Le bouton.**
- « Par étage » est un réglage du projet, partagé par tous. Enfoncé, il affiche le planning par étage ; relâché, par zone.
- Il demande « Editer » et le droit de modifier ; il est grisé en lecture seule.
- Infobulles : « Afficher la Synthèse par étage, les zones à l'intérieur… » ou « Revenir à l'affichage par zone… ».
- En cas d'échec, l'affichage ne change pas et un message le dit.

**L'affichage par étage.**
- En tête, une ligne par étage, toutes zones confondues : orange, plus grande, triée par date. Son récapitulatif couvre toutes ses zones.
- Sous chaque étage, une ligne verte par zone qui a cet étage, puis le contenu de l'étage dans cette zone.
- En bas, un bloc « Sans étage » liste chaque zone avec ses tâches hors étage.

**Actions propres à cet affichage.**
- **Renommer la ligne d'un étage** le renomme dans toutes ses zones. Le nom est vérifié dans chaque zone (« Dans « Zone 2 » : … »). Message : « Étage renommé dans 3 zones. » Les lignes de zone placées sous un étage ne se renomment pas.
- **Supprimer l'étage :**
  - question : « Supprimer l'étage « R+1 » dans 3 zones et ses 60 tâches ? » ;
  - pour une seule zone : « Supprimer l'étage « R+1 » de « Zone 1 » et ses 20 tâches ? » ;
  - message : « Étage « R+1 » supprimé dans 3 zones. »
- **Ajouter un étage à une zone :** l'entrée « Ajouter « R+1 » dans « Zone 3 » » crée l'étage d'après le modèle. Message : « Étage « R+1 » ajouté dans « Zone 3 ». »
- **Avec un filtre de zone,** ces actions sont grisées, avec l'un de ces messages :
  - « Retirez le filtre de zone pour ajouter un étage. »
  - « … pour ajouter une zone à cet étage. »
  - « … pour supprimer l'étage dans toutes ses zones. »
  - « Toutes les zones du projet ont déjà cet étage. »

#### § 16. La fenêtre « Ajouter un étage » (affichage par étage)
**Champs :**
- **« Nom de l'étage »** : vide, avec une suggestion grisée (« Nouvel étage »).
- **« Zones »** : une case à cocher par zone. La zone cliquée est déjà cochée. Les zones qui ont déjà un étage de ce nom sont grisées et marquées « déjà présent ».
- **« Nouvelle zone »** et le bouton **« Ajouter la zone »** (Entrée fait de même) : la nouvelle zone s'ajoute cochée, marquée « nouvelle ».

**Messages du champ « Nouvelle zone » :**
- « La zone « X » existe déjà : elle est cochée. »
- « La zone « X » a déjà l'étage « Y ». »
- « Donnez un nom à la zone. »
- « « Sans zone » est réservé : choisissez un autre nom. »
- « Le nom de la zone doit contenir au moins une lettre ou un chiffre. »

**Boutons « Annuler » et « Créer ».**
- « Créer » reste grisé tant qu'aucun nom n'est saisi ou qu'aucune zone n'est cochée.
- Refus : « Cochez au moins une zone. », « Une zone cochée n'existe plus : rouvrez la fenêtre. »
- L'étage est créé dans toutes les zones cochées, entièrement ou pas du tout, en même temps que les nouvelles zones.
- Messages : « Zone « X » créée, avec l'étage « Y ». » et « Étage « Y » ajouté dans 3 zones, dont 1 nouvelle. »

#### § 17. La fenêtre « Paramètre », onglet « Modèle d'étage »
Infobulle du bouton : « Modèle d'étage du projet (cycles, tâches, liens et durées d'un nouvel étage) et tâche contrôlée des étages déjà créés ». Tout le monde peut l'ouvrir pour consulter.

**Contenu de la fenêtre.**
- **Titre :** « Paramètre — modèle d'étage · Projet ».
- **Onglets :** « Modèle d'étage » et « Tâche contrôlée ».
- **Texte d'aide :** « Un nouvel étage de ce projet reçoit ces lignes, ces liens et ces durées. {E} est remplacé par le nom de l'étage. Les étages déjà créés ne changent pas. »
- **Le tableau :** le même que celui de la vue, sur un seul étage nommé « Étage type », sans ligne de zone, sans Début, sans Fin et sans Gantt.
  - Les noms gardent « {E} ».
  - La Durée de chaque tâche est sa durée par défaut.
  - Tous les gestes du tableau sont disponibles : renommer, N°, Indice, Durée, glisser, « Modifier le lien… », « Passer en escalier / en parallèle », « Contrôler par rapport au coffrage », supprimer.
  - La ligne « Étage type » ne se renomme pas. Son menu propose seulement « Ajouter une tâche », « Ajouter une réunion » et « Ajouter un cycle ».

**Boutons.**
- « Revenir au modèle d'origine » : remet le modèle par défaut, sans l'enregistrer.
- « Annuler ».
- « Enregistrer » : rien n'est écrit avant ce clic. Le modèle vaut alors pour tout le projet, mais seulement pour les étages créés ensuite, quelle que soit la façon de les créer.
- On ferme par ×, Échap ou « Annuler ». S'il y a des modifications en cours : « Abandonner les modifications du modèle ? ». La fenêtre se ferme sans question si le projet ou le service change.

**Avertissements (sans blocage) :**
- « Sans tâche « FOND DE PLAN DE SYNTHESE… », « Lien Structure » ne pourra pas poser la date 0 Prev. »
- « Sans tâche cochée « Contrôler par rapport au coffrage » et sans « PLAN DE SYNTHESE RESERVATIONS… » dans un cycle « CYCLE 3 », aucune tâche n'est contrôlée par défaut. »
- « Sans tâche de Nature « Demarrage », la vue Global ne comparera pas le démarrage à celui de Structure. »

**Autres messages :**
- « Le modèle doit garder au moins une tâche. »
- « Le modèle enregistré est illisible : modèle d'origine affiché. » Un étage créé dans ce cas utilise le modèle d'origine : « Modèle d'étage du projet illisible : étage créé avec le modèle d'origine. »
- « Lecture seule : il faut « Editer » actif et le droit de changer la Synthese pour modifier ce modèle. »
- Si le projet n'est pas encore préparé pour enregistrer un modèle, un message le dit et « Enregistrer » reste grisé.

**Limite connue :** pour le tout premier étage d'un projet qui n'a encore aucune ligne Synthèse, la tâche cochée « Contrôler » dans le modèle n'est pas reprise.

#### § 18. Onglet « Tâche contrôlée »
**Aide affichée :** « Choisissez la tâche contrôlée par rapport au coffrage des étages déjà créés. « Appliquer aux étages » la coche tout de suite dans chaque étage qui a cette tâche, au même nom et dans le même cycle ; un étage qui ne l'a pas n'est pas modifié. {E} remplace le nom de l'étage. Pour les étages à venir, cochez la tâche dans l'onglet « Modèle d'étage ». »

**La liste.** Elle présente les tâches de tous les étages du projet, rangées sous leurs cycles.
- « La même tâche » veut dire : même nom (le nom de l'étage remplacé par {E}), dans les mêmes cycles, sans tenir compte des majuscules, des accents ni des espaces. Deux tâches de même nom dans un cycle se distinguent par « (2) ».
- Chaque ligne indique « N étages sur M » (mis en évidence s'il en manque) et « contrôlée dans N étages ».

**Avant d'appliquer :**
- « « X » deviendra la tâche contrôlée de 5 étages ; elle l'est déjà dans 2 étages. »
- « Rien à changer : … »
- « 1 étage n'a pas cette tâche et ne sera pas modifié : R+1 (Zone 1). »

**Boutons « Fermer » et « Appliquer aux étages ».** L'écriture est immédiate, dans toutes les zones (filtre ou non), sans passer par « Enregistrer ».
- Résultat : « « X » est maintenant la tâche contrôlée de … » et « … non modifiés, la tâche n'y existe pas : … ».
- Message dans la barre du bas : « Tâche contrôlée par rapport au coffrage changée dans N étages. »

**Messages d'attente :** « Ce projet n'a pas encore d'étage. » ; « Les étages du projet ne sont pas encore chargés : fermez la fenêtre puis rouvrez-la. »

#### § 19. La tâche contrôlée et sa limite
**Choix de la tâche.**
- Par défaut, dans chaque étage, c'est la tâche dont le nom commence par « PLAN DE SYNTHESE RESERVATIONS », rangée dans un cycle nommé « CYCLE 3 ».
- Pour en choisir une autre : clic droit, puis « Contrôler par rapport au coffrage ». Les autres tâches cochées du même étage sont décochées. Message : « « X » est maintenant la tâche contrôlée par rapport au coffrage de l'étage « SS1 ». »
- Pour revenir au choix par défaut : « Ne plus contrôler par rapport au coffrage ». Message : « L'étage « SS1 » revient à sa tâche contrôlée par défaut. »
- Sur la tâche par défaut, l'entrée est grisée et répond au clic : « « X » est déjà la tâche contrôlée de l'étage « SS1 », par défaut. »

**La limite.**
- La tâche doit finir au plus tard le jour où Structure commence le plan de coffrage lié à l'étage, c'est-à-dire à la date de la colonne « Début » du planning Structure.
- Il n'y a pas de limite si l'étage n'est pas lié, ou si ce coffrage n'a pas de date de début.
- Le dépassement se compte en jours ouvrés : finir le week-end qui suit la limite n'est pas un dépassement.
- Infobulle de la Fin : « À finir au plus tard le Lun 16/02/26 (début du plan de coffrage 3021 dans le planning Structure). », ou « Fin trop tardive : à finir… ».
- En cas de dépassement : Fin en rouge gras, repère rouge, barre ou losange rouge dans le Gantt. C'est un signalement, jamais un blocage.
- La limite suit d'elle-même les changements du planning Structure.

#### § 20. La fenêtre « Lien Structure »
Infobulle du bouton : « Lier, zone par zone, les étages de Synthèse aux coffrages de Structure ».

**Présentation.**
- **Titre :** « Lien Structure — Projet ».
- **Deux colonnes :** « Synthèse — étages » et « Structure — coffrage ». Il y a une rangée par zone, toutes zones de tous les services comprises.

**Côté Structure :** les plans de coffrage de la zone (« 3021 — PH 1er SOUS-SOL - COF »), triés par N°.
- Leur date « 0 Prev » est la date prévue de diffusion de l'indice 0, prise dans la Liste de plans ; s'il y en a plusieurs, la plus ancienne compte.
- Elle s'affiche « 0 Prev : Lun 27/10/25 », ou « pas de 0 Prev ».
- Les étages qu'un coffrage sert sont indiqués : « lié : RDC, R+1 ».

**Côté Synthèse :** chaque étage, avec « Fond de plan : début … » et son état :
- « Déposez un coffrage ici » (ou « Aucun coffrage lié » sans droit de modifier) ;
- « 3021 — … · à jour » : le fond de plan débute à la date 0 Prev. Une date qui tombe un week-end ou un jour férié passe au jour ouvré suivant ;
- « … · à mettre à jour : 0 Prev le … », avec un bouton « Mettre à jour » ;
- « … · en attente du 0 Prev » ;
- « … · pas de tâche « FOND DE PLAN DE SYNTHESE » dans cet étage » ;
- « Coffrage 3021 introuvable » ;
- un bouton « × » (« Délier SS1 ») sur un étage lié.

**Lier un étage.** On fait glisser un coffrage sur un étage de la même zone.
- Un étage a un seul coffrage ; un coffrage peut servir à plusieurs étages.
- Si aucune tâche de l'étage n'a encore de date, la date 0 Prev devient le début de l'étage. Elle se pose sur RECEPTION ARCH/TOPO/STR (que le FOND DE PLAN suit en DD), ou à défaut sur le FOND DE PLAN lui-même. La tâche garde sa durée, et l'étage se recale.
- **Dès qu'une tâche de l'étage est datée, le dépôt ne pose que le lien.** Les dates ne changent alors que par « Mettre à jour ».

**Messages :**
- « Faites glisser un coffrage sur un étage de la même zone. »
- « SS1 lié au coffrage 3021 : le fond de plan débute le … »
- « … L'étage a déjà des dates, elles ne sont pas changées : cliquez sur « Mettre à jour » pour reprendre le 0 Prev. »
- « … La date sera à reprendre quand le 0 Prev sera renseigné. »
- « … Aucune date posée : l'étage n'a pas de tâche « FOND DE PLAN DE SYNTHESE ». »
- « … le fond de plan débute déjà à la date du 0 Prev. »
- « SS1 n'est plus lié à un coffrage. »
- « La date 0 Prev de ce coffrage n'est pas utilisable (elle doit être entre 2000 et 2100) : corrigez-la dans la liste de plans. »
- « Le projet a changé depuis l'ouverture de cette fenêtre : fermez-la puis rouvrez-la. »

**Règles :**
- **Rien ne se fait tout seul :** quand la date 0 Prev change dans la Liste de plans, l'étage passe « à mettre à jour », mais ses dates ne bougent pas sans clic.
- Pendant un enregistrement (« Enregistrement… »), aucun autre geste n'est accepté.
- Un N° de coffrage est cherché d'abord dans la zone de l'étage, puis dans le reste du projet.
- La fenêtre se ferme si le projet ou le service change. Sans « Editer », elle se consulte seulement.

#### § 21. Enregistrement, erreurs, droits
**Enregistrement.**
- Toute modification s'affiche tout de suite et s'enregistre en arrière-plan, dans l'ordre des saisies.
- Si l'enregistrement dure plus d'une seconde, la barre du bas affiche « Enregistrement… ».
- Les messages d'information disparaissent après 6 secondes. Une erreur reste affichée jusqu'à la prochaine action acceptée.

**En cas d'échec,** l'écran revient à l'état réel, avec par exemple :
- « L'enregistrement dans Grist a échoué. Réessayez. » ;
- si d'autres saisies portaient sur les mêmes lignes : « … Les saisies suivantes sur les mêmes lignes sont annulées aussi. » ;
- « Le projet ou le service a changé avant l'enregistrement : recommencez. » ;
- « La tâche n'a pas pu être ajoutée complètement : elle a été retirée. Réessayez. »

Si le document n'est pas préparé pour une fonction (étages, cycles, réunions, liens, lien Structure, tâche contrôlée), l'entrée correspondante est grisée, et un message nomme le réglage manquant à faire créer.

**Droits.**
- On ne modifie que dans son propre service, sur ses projets, avec « Editer » activé.
- Sinon, on consulte seulement : le tableau, le Gantt, le repli, la fenêtre « Lien Structure » et la fenêtre « Paramètre ». « Editer » et « Par étage » sont grisés, et la pastille indique « Lecture seule ».
- Un clic ou un clic droit qui tente une modification affiche « Activez « Editer » dans le bandeau pour modifier les tâches. » ou « Ce service est en lecture seule pour vous : les tâches ne sont pas modifiables. »

#### § 22. Liens avec les autres écrans
- **Zones :** communes à tous les services. On les crée par « Ajouter Zone » et on les modifie par « Modifier Zone ».
  - Une zone ne peut pas être créée deux fois : « La zone « X » existe deja pour ce projet. »
  - Sa suppression est refusée si un autre service y a des données : « Impossible de supprimer la zone « X » : le service Structure y a des données (12 lignes). »
- **Planning Structure :** il fournit les plans de coffrage et leur colonne « Début », qui donne la limite de la tâche contrôlée. Les tâches de Synthèse n'y apparaissent jamais.
- **Liste de plans :** sa colonne « 0 Prev » donne la date de début du fond de plan, lors de la liaison et de « Mettre à jour ».
- **Vue Global** (bouton « Global », consultation seule) : elle réunit un étage lié et son coffrage, et contrôle trois points, chacun signalé comme « retard Synthèse » :
  - la tâche contrôlée finit au plus tard au début du plan de coffrage ;
  - DEMARRAGE GO ne tombe pas après le plus tôt des « Démarrage Travaux » du coffrage et de ses armatures ;
  - le fond de plan démarre à la date 0 Prev.

  Les retards s'y comptent en jours ouvrés. Les autres signalements possibles sont « à mettre à jour », « coffrage introuvable » et « non vérifiable ».

#### Désactivé dans le code (vue Synthèse)
L'ancienne vue Synthèse est archivée et n'est plus utilisée. Elle montrait l'équipe du projet sur une chronologie, les « Tâches non affectées », un menu Modifier / Supprimer, et une fenêtre « Nouvelle tâche » avec % achevé, Travail et Personne.

## 6. Le planning travaux et le plan de charge

### 6.1 MS Project (planning travaux importé de Microsoft Project)

#### À quoi il sert
Cet écran affiche le planning travaux d'un projet. Le service Méthodes l'établit sous Microsoft Project, puis l'exporte dans un fichier. Le bureau d'études s'en sert pour confronter son planning d'études au planning travaux. D'après la documentation existante, il est utilisé par les chargés d'études et les planificateurs.

Un projet a un seul planning travaux : importer un nouveau fichier remplace le précédent. L'écran permet aussi de relier les tâches travaux aux éléments de Planning Projet, dont les dates suivent alors celles des tâches.

#### Ce qu'on voit
**Barre d'outils**, de gauche à droite :
- **Les boutons de période.** « < » (infobulle « Periode precedente »), un bouton central et « > » (« Periode suivante »). Le libellé du bouton central change selon l'échelle :
  - en Semaine : « Aujourd'hui » si la semaine du jour est affichée, sinon la date du lundi ;
  - en Mois : « Mois année » ;
  - en Année : l'année.
- **Les zooms** « Semaine », « Mois », « Annee ».
- **Le menu « Projet : »** (« Choisir un projet » par défaut). Il affiche le nom du projet ; au survol, l'infobulle indique « Planning : <nom du fichier> ».
- **Les trois tris** « Défault » (actif au départ), « Chronologique » et « N° planning ».
- **Le bouton « Importer »**.
- **La période affichée**, en toutes lettres (« 1 janvier 2026 - 31 décembre 2026 »).

**Tableau à gauche**, colonnes dans cet ordre :

| Colonne | Contenu |
|---|---|
| « No » | Le numéro unique de la tâche dans Microsoft Project. |
| « Tache » | Le nom, en retrait selon le niveau, avec une flèche devant les sections. |
| « Debut » et « Fin » | Au format JJ/MM/AAAA. |
| « Duree » | « N j ». |
| « Equipe » | Vide après un import, car le fichier ne la fournit pas (à vérifier). |
| « Planning Projet » | Les éléments de Planning Projet reliés à la tâche. |

La ligne des titres et l'axe des dates restent collés en haut quand on fait défiler.

**Frise à droite :** une ligne par tâche, alignée sur le tableau, et un trait rouge vertical pour aujourd'hui.

La couleur des barres suit le « style de barre » donné dans Microsoft Project, dont le nom est écrit dans la barre. Une vingtaine de styles sont reconnus :

| Style | Rendu |
|---|---|
| Démolition | hachures rouges |
| Installation de chantier | jaune quadrillé |
| Main-d'œuvre temporelle | jaune pâle quadrillé |
| Sécurité | rouge pâle quadrillé |
| Terrassement | orange foncé |
| Dépollution | rose pâle |
| VRD | vert clair |
| CES | violet clair |
| Structure BA | bleu marine |
| Structure métal | violet foncé |
| RSO | brun |
| Fondations | bleu clair |
| Stabilité provisoire | cyan |
| Matériel | bleu vif |
| Préparation et Études | rayures orange |
| Chemin critique | rouge plein |
| Temporisation | deux traits verticaux, sans fond |
| Travaux divers, TSC, Finitions | teintes propres |
| style inconnu | bleu pâle |

**Cas particuliers :**
- Les tâches au style « Base style par défaut » sont dessinées autrement :
  - une section (tâche récapitulative) : une accolade noire ;
  - une tâche simple : un trait rouge terminé par un losange ;
  - une tâche sans durée : un losange rouge.
- Une tâche qui commence et finit le même jour devient un jalon en losange.
- Une tâche sans dates n'a pas de barre.

**Couleur de fond des lignes du tableau.** Elle reprend le « style de ligne » de Microsoft Project :
- Le style « Auto » colore seulement les sections, selon leur niveau :
  - niveau 2 : bleu foncé, texte blanc gras ;
  - niveau 3 : bleu clair, gras ;
  - niveaux 4, 5 et 6 : du gris au gris très clair.
- Un style « Niv_N » impose la couleur du niveau N à n'importe quelle ligne.
- Les autres styles (niveau 1, « Titre… », « HL_… ») laissent la ligne sans fond : leurs couleurs ne figurent pas dans le fichier.

**Colonne « Planning Projet » :**
- vide si aucun élément n'est relié ;
- « N° — nom », souligné en pointillé, s'il y a un seul élément ;
- « … » en gros caractères s'il y en a plusieurs.

**Barre d'état, en bas :** « N tache(s) affichee(s) | Nom : <nom du planning> », complétée par le résultat de la dernière opération.

**Infobulles :**
- sur une barre : le nom de la tâche, « Numero », « Debut », « Fin », « Duree », « Equipe », « Style » (« Non renseigne(e) » si vide) ;
- sur la cellule « Planning Projet » : « Relié à N éléments de Planning Projet », puis une ligne par élément, « N° — nom · zone · type de document · service », triée par zone puis par N°.

#### Ce qu'on peut faire
**Choisir un planning** dans « Projet : ». Ce choix n'est pas partagé avec les autres écrans, et la liste repart vide à chaque ouverture de l'écran.

**Naviguer dans la frise :**
- « Semaine », « Mois », « Annee » et le bouton central recadrent la frise sur toute l'étendue du planning (4 semaines de marge avant le début, 1 semaine après la fin, bornes arrondies à la semaine, au mois ou à l'année). Ce bouton ne recentre donc pas sur la date du jour. Le premier affichage d'un planning se fait ainsi, en Semaine.
- « < » et « > » affichent exactement la semaine, le mois ou l'année précédente ou suivante.
- La molette sur l'axe des dates zoome autour du pointeur, d'une journée à 20 ans.
- Glisser horizontalement dans la zone des barres déplace la période.

**Trier :**
- « Défault » : l'ordre des tâches dans le fichier ;
- « Chronologique » : par date de début, puis de fin, les tâches sans date à la fin ;
- « N° planning » : par numéro unique.

**Replier ou déplier une section** avec sa flèche (infobulles « Replier » / « Déplier »). Les sous-tâches disparaissent ; la période affichée ne bouge pas.
- L'arborescence n'existe qu'avec le tri « Défault » ; les autres tris affichent toutes les lignes à plat.
- Les sections repliées sont retenues par le navigateur, pour chaque planning. Elles restent repliées après l'import d'un nouvel indice du même planning.
- Un planning importé avant l'enregistrement des niveaux s'affiche à plat.

**Régler la largeur des colonnes :**
- On glisse la poignée au bord droit d'un titre (infobulle « Glisser pour changer la largeur de « … » ; double-clic : largeur par défaut »).
- Une colonne mesure au moins 36 px, et le tableau laisse toujours au moins 320 px à la frise.
- Les largeurs sont retenues par le navigateur, et réajustées si la fenêtre devient plus étroite.

**Modifier une date :**
- Un clic sur une cellule « Debut » ou « Fin » (« Cliquer pour modifier la date ») ouvre un calendrier.
- Entrée, ou la sortie du champ, valide ; Échap annule. Une date vide ou inchangée ne fait rien.
- La nouvelle date s'affiche aussitôt, avec le message « Mise a jour Debut en cours... ».
- La durée affichée n'est pas recalculée.
- Seul un changement de **début** est reporté sur les éléments reliés de Planning Projet (règles plus bas).

**Glisser une tâche vers Planning Projet.** On attrape la ligne n'importe où (sauf sur la flèche de section), et on la dépose sur une ligne de l'écran Planning Projet ouvert dans la même page.
- Pendant le glisser, une étiquette montre le numéro unique dans une pastille bleue et « Tâche (AAAA-MM-JJ -> AAAA-MM-JJ) ».
- Le dépôt relie l'élément à la tâche ; l'élément prend des dates calculées à partir de celles de la tâche.
- La colonne « Planning Projet » se met à jour d'elle-même, sans recharger l'écran.

**Importer un planning.**
1. « Importer » ouvre le choix du fichier ; seuls les fichiers exportés de Microsoft Project au format XML (.xml) sont acceptés.
2. Le fichier est d'abord lu sans rien enregistrer.
3. La fenêtre « Importer un planning MS Project » s'ouvre.

Contenu de la fenêtre :
- **« Projet »** : la liste des projets de l'utilisateur. Un projet est proposé d'office : celui dont le numéro ouvre le nom du fichier (« 252035-DMZ-… »), sinon le projet du planning affiché, sinon le seul projet de l'utilisateur.
- **Deux cartes « Planning actuel » → « Nouveau planning »**, chacune avec un nom et un nombre de tâches (« 954 tâches »). La carte de gauche peut aussi afficher « Choisis le projet de ce planning », « Aucun planning pour ce projet » ou « Import impossible ».
- **Le sort des éléments reliés de Planning Projet** : « N documents reliés : X conservés, Y dont la tâche n'existe plus », ou « Aucun document de Planning Projet n'est relié à ce planning. ».
- **Un dépliant** « Voir le document » / « Voir les N documents » : il liste les éléments qui perdront leur lien, avec la note « Ces documents gardent leurs dates mais ne seront plus reliés. ».
- **Les boutons** « Annuler » et « Importer » (« Remplacer » si un planning existant est remplacé).
  - Pendant l'enregistrement, le bouton affiche « Import en cours… » et rien ne peut être fermé.
  - En dehors de l'enregistrement, « × » et Échap ferment la fenêtre.

#### Règles automatiques
**Ce que l'import reprend du fichier**, pour chaque tâche qui a un numéro unique et un nom (la tâche récapitulative du projet, de numéro 0, est écartée) :
- le numéro unique et le nom ;
- les dates de début et de fin, au jour près, sans l'heure ;
- la durée, convertie en jours ouvrés sur la base de 37 h = 5 jours, et arrondie au centième. Les durées exprimées en mois ou en années ne sont pas converties et restent vides ;
- le niveau hiérarchique, le rang dans le fichier (qui sert au tri « Défault ») et l'indication « section » ;
- le style de ligne ;
- le style de barre : le champ « Style Gantt », ou à défaut l'ancien « Style Barre », débarrassé de son numéro en préfixe et en suffixe.

Le nom du planning est le nom du fichier sans extension. L'équipe et la sous-équipe restent vides. Rien d'autre n'est repris : ni les liens entre tâches, ni les ressources, ni l'avancement.

**Ce que l'import remplace :**
- Toutes les tâches du planning précédent du projet sont supprimées et remplacées, ainsi qu'un ancien planning sans projet qui porterait le même nom. Le planning est rattaché au projet choisi.
- Tout est enregistré en une seule fois : l'import réussit entièrement ou ne fait rien.
- Un élément de Planning Projet relié à une tâche qui existe encore dans le nouveau fichier (même numéro unique) garde son lien, qui suit le nouveau nom de fichier. Il reçoit ensuite les dates de sa tâche, selon la règle ci-dessous.
- Les autres éléments perdent leur lien, mais gardent leurs dates.

**Règle de report des dates sur un élément relié.** Elle est la même pour le dépôt, l'import et la modification d'un début. Elle utilise les durées 1, 2 et 3 de l'élément, exprimées en semaines :
- **coffrage** (et aussi note de calcul, coupes, démolition ou type libre) :
  - démarrage des travaux = début de la tâche ;
  - diffusion coffrage = démarrage − durée 3 ;
  - date limite = diffusion coffrage − durée 1 ;
- **armatures** :
  - démarrage = début de la tâche ;
  - diffusion armatures = démarrage − durée 3 ;
  - diffusion coffrage = diffusion armatures − durée 2 ;
- **élément sans type** : date limite = début de la tâche, diffusion coffrage = fin de la tâche.

Si une durée est vide, la date déjà en place est gardée. Un élément dont aucune date ne change n'est pas réécrit.

**Données d'entrée.** Quand le début d'un élément bouge, les dates limites des données d'entrée qui lui sont rattachées gardent leur écart en semaines, et leur retard est recompté. Seules les données d'entrée du même service que l'élément sont concernées. Si l'enregistrement de ces données d'entrée est refusé, les dates du planning restent enregistrées.

**Liste des plannings et droits :**
- Seuls les plannings des projets de l'utilisateur sont proposés.
- Un administrateur voit en plus les plannings sans projet, notés « (sans projet) » et placés en fin de liste.
- Si un projet a plusieurs plannings, le libellé devient « Projet — nom du fichier ».
- La liste se met à jour seule quand un planning est importé depuis un autre poste, ou quand les droits changent.
- Si un collègue remplace le planning affiché, l'écran passe au nouveau planning du même projet. Si l'utilisateur n'y a plus droit, l'écran se vide.
- Les tâches sont relues quand on choisit le planning ; elles ne se rafraîchissent pas d'elles-mêmes ensuite (à vérifier).

**Limite connue.** Pour rester fluide, l'écran ne charge réellement que les lignes proches de la zone visible. La recherche du navigateur (Ctrl+F) ne trouve donc que celles-là. À l'impression, toutes les lignes sont incluses.

#### Refus, confirmations, messages
**Avant l'import :**
- Mauvais format : « Format non supporte pour l'instant. Selectionne un fichier XML. »
- Import déjà en cours : « Import deja en cours... »
- Fichier illisible : « Erreur import XML : Le fichier XML est invalide ou illisible. ». Variantes : « Aucune tache <Task> trouvee dans le fichier XML. », « Aucune tache exploitable trouvee (UID/Name manquants). »
- Utilisateur sans projet : « Import impossible : tu n'es rattaché à aucun projet. »
- **Refus** si le nom du fichier est déjà celui du planning d'un autre projet : « Ce fichier porte le nom du planning du projet X. Renomme le fichier, ou choisis ce projet. ». Le bouton d'import est alors grisé.
- Erreurs dans la fenêtre d'import : « Aperçu impossible : … », « Import impossible : … »

**Après l'import**, un message de fin du type : « Planning importé pour <Projet> : 954 tâches (950 remplacées), 12 liens conservés, 2 liens retirés, 5 documents recalés dans Planning Projet, 3 données d'entrée recalées. ». Il peut ajouter « données d'entrée non recalées (écriture refusée) » ou « Les dates de Planning Projet n'ont pas pu être recalées : … ». Dans ces deux cas, l'import n'est pas annulé.

L'import n'a pas d'autre confirmation que le bouton « Importer » / « Remplacer » de la fenêtre.

**Après la modification d'un début**, la barre d'état ajoute :
- « | Sync Planning_Projet: N ligne(s), M donnee(s) d'entree recalee(s) » ;
- ou « dates deja a jour » ;
- ou « aucune correspondance » ;
- ou « donnees d'entree non recalees (ecriture refusee) ».

En cas d'échec : « Erreur mise a jour debut : … », et la cellule reprend son ancienne valeur.

**Écran vide :**
- « Sélectionne un projet pour charger son planning. »
- « Aucun planning MS Project n'est rattaché à tes projets. »
- Un message d'installation, si le rattachement des plannings aux projets n'est pas encore configuré.
- Planning sans tâche : « Aucune tache exploitable trouvee pour le nom selectionne. »

#### Liens avec les autres écrans
- **Planning Projet :**
  - on y dépose des tâches pour créer des liens ;
  - les dates de ses éléments reliés suivent l'import et les débuts modifiés ici ;
  - les liens posés ou retirés dans Planning Projet s'affichent en direct dans la colonne « Planning Projet », quand les deux écrans sont dans la même page ;
  - le libellé « N° — nom » est le même que dans sa fenêtre « Lien Structure ».
- **Données d'entrée** (vues dans Planning Projet et dans « Références projet ») : leurs dates limites et leurs retards sont recalés ici, et les écrans voisins ouverts dans le même navigateur sont prévenus.
- **Affectations aux projets et rôle d'administrateur** : réglés ailleurs, ils décident des plannings visibles et importables.
- **Service Méthodes** : il fournit le fichier. C'est le seul échange de la plateforme avec un autre service de l'entreprise.

### 6.2 Planning + Plan de charge

#### À quoi il sert
Cet écran montre sur une seule frise, parfaitement alignée :
- **en haut**, le planning d'études du projet, en lecture seule, ou à sa place un graphique du nombre de tâches par mois ;
- **en bas**, le plan de charge prévisionnel des personnes du projet, modifiable.

Il sert à ajuster la charge face aux échéances d'études et à lisser les pics de tâches. D'après la documentation existante, il est utilisé par les responsables d'affaire et les chefs de groupe. Les données affichées sont celles du projet choisi et du service courant.

#### Barre d'outils et navigation commune
**Projet.** « Projet : » liste les projets sous la forme « numéro - nom ».
- Le choix est partagé avec les autres écrans ouverts dans le navigateur, dans les deux sens.
- Un changement de service recharge aussi tout l'écran.
- Sans projet : « Selectionne un projet pour afficher les plannings. »

**Boutons de navigation :**
- « < » et « > » reculent ou avancent d'une largeur de fenêtre ;
- « Aujourd'hui » place aujourd'hui au bord gauche ;
- « Semaine », « Mois » (actif par défaut) et « Annee » règlent la largeur sur environ 7, 31 ou 365 jours. Le bouton actif suit aussi le zoom à la molette ;
- à droite, la période est affichée « JJ/MM/AAAA - JJ/MM/AAAA ».

**Souris :**
- glisser l'axe des dates du volet haut, ou le graphique, déplace la période au pixel près, et les deux volets suivent ;
- la molette sur l'axe, sur le graphique ou sur le volet bas zoome autour du jour pointé ;
- la molette sur les lignes du planning les fait défiler.

**Limites :**
- la fenêtre va de 7 jours à 5 ans ;
- elle ne déborde jamais l'étendue des données : le prévisionnel, les échéances du planning et les tâches avancées par le lissage ;
- sans données, la frise s'ouvre sur aujourd'hui ± 1 an.

**Ouverture d'un projet.** La fenêtre couvre environ un an. Si la dernière période utilisée sur ce projet, dans ce navigateur, tient encore dans l'étendue, elle est reprise.

#### Volet haut : le planning (lecture seule)
C'est la reproduction exacte du planning de l'écran Planning Projet ; rien n'y est modifiable.

**Lignes :**
- elles sont groupées par zone, avec une ligne d'en-tête par zone, puis rangées par ligne de planning, N°, type et nom ;
- la colonne de gauche ne montre que le nom de la tâche, sur une ligne, tronqué par « … ». Elle est teintée selon le type de document (l'armature n'est pas teintée) ;
- au survol d'un nom : le nom complet, puis « ID2 : … · Zone : … · Groupe : … ».

**Couleurs des barres par type :**

| Type | Couleur |
|---|---|
| Coffrage | jaune pâle |
| Armature | gris clair |
| NDC | mauve |
| Coupes | vert clair |
| Démolition | rose à bord rouge |
| Type personnalisé | lavande |
| « Début des travaux » | marqueur vert clair sur toute la hauteur de la ligne |

**États des barres :**
- la partie passée d'une barre est plus foncée ;
- une barre réalisée à 100 % a un bord vert ;
- une barre en retard et non réalisée prend une teinte rougeâtre ;
- une barre en retard et partiellement réalisée garde sa couleur sur la part réalisée, et rougit au-delà.

Un trait rouge vertical « aujourd'hui » traverse les lignes (il n'est pas tracé sur l'axe).

**Infobulle d'une barre :** le type, puis « Date limite » et « Diff coffrage » (coffrage, NDC, coupes, démolition, autre type), ou « Diff coffrage » et « Diff armature » (armature).

**Case « Rassembler visuellement le planning »** (décochée par défaut) :
- une seule ligne par type de document ;
- les barres de même type qui se chevauchent sont fusionnées, et leur infobulle liste toutes les tâches avec leurs dates ;
- les marqueurs de début des travaux sont retirés.

**Séparateur sous le volet haut :**
- il se glisse à la souris, ou se règle avec ↑ / ↓ quand il a le focus ;
- il règle la hauteur visible entre 5 et 16 lignes (10 par défaut) ; au-delà, le volet défile en gardant l'axe figé ;
- la hauteur est gardée pendant la session.

#### Vue « Graphique »
Le sélecteur « Planning » / « Graphique » apparaît dès que le projet a au moins une tâche dessinée. Le graphique remplace la frise du haut, à la même hauteur et sur le même axe de temps ; il suit le zoom et le déplacement.

**Ce qu'il trace :** le nombre de tâches à réaliser par période.
- Une courbe par type de document présent : Coffrage orange, Armature gris ardoise, NDC violet, Coupes vert, Démolition rouge, Autres lavande.
- Une courbe « Total », bleu foncé.
- Chaque courbe est doublée d'un pointillé « (réalisé) », qui compte les tâches réalisées à 100 %.

**Commandes :**
- « Regrouper par : Mois | Semaine ».
- Des cases à cocher, une par type présent plus une pour « Total », toutes cochées au départ. Décocher un type masque toutes ses courbes.
- Le filtre, le regroupement et la vue sont gardés au zoom et quand le même projet est rechargé. Un changement de projet ou de service les remet à zéro et ramène sur « Planning ».

**Légende** à gauche (lecture seule) :
- titre « Tâches à réaliser » ; les types décochés sont grisés ;
- elle rappelle la convention du mode affiché : « pointillé = réalisé » ; en lissé, « lissé · pointillé = réalisé » ; en « Les deux », « plein = lissé · pâle = avant lissage · pointillé = réalisé ».

**Infobulle :** le mois, ou « Semaine du JJ/MM/AAAA », puis « Coffrage: 3 », etc.

**Règle de comptage :**
- Une tâche compte dans la période où tombe son échéance, c'est-à-dire la fin de sa barre principale telle que le planning la dessine.
- Ses dates sont recalculées comme dans Planning Projet. Pour un coffrage relié au planning travaux, la diffusion vaut le démarrage − durée 3.
- Elle est « réalisée » quand son indice atteint l'indice cible du projet, ou quand sa réalisation a été forcée.
- Une ligne sans type ni dates n'est pas une tâche.
- Les tâches hors de la période visible ne sont pas comptées.

**Clic sans glisser** (moins de 4 px de mouvement) : ouvre la fenêtre « Tâches du mois ».

**Boutons propres à la vue Graphique :**
- « Afficher : Non lissé | Lissé | Les deux ». Il est visible seulement si un lissage est défini. Le choix est retenu par le navigateur ; « Les deux » par défaut.
- « Lisser… ». Il est marqué « actif » quand un lissage existe pour ce projet et ce service. Il est grisé, avec une explication, si le réglage n'est pas installé, si la lecture du projet a échoué, ou si le projet n'a « Aucune tâche à lisser ».
- La loupe « Rechercher un plan ». Elle est grisée avec « Aucun plan dans le planning de ce projet » quand il n'y a rien à chercher.

#### Fenêtre « Lissage des tâches — <Projet> · <Service> »
Sous-titre : « Fixez un nombre maximum de tâches à réaliser par mois. Les tâches en trop sont avancées dans les mois précédents, jamais retardées. »

Le lissage produit un **planning cible** : aucune date du planning n'est modifiée. Seuls les réglages sont enregistrés, par projet et par service ; le résultat est recalculé à chaque affichage.

**Champs :**
- **« Lisser à partir de »** : « Mois en cours (mois année) » par défaut, ou un mois passé, jusqu'à 5 ans avant la première échéance. Note : « Les tâches à venir, puis les tâches en retard, peuvent être avancées jusqu'à ce mois, même s'il est passé ou vide. Les tâches réalisées restent à leur place. »
- **« Maximum général (tous types) »**, en « tâches / mois ».
- **« Par type de document »** : un champ par type présent. À côté, « pic actuel N (mois) » indique le plus grand nombre de tâches d'un mois à venir, ou « pic actuel : aucune tâche à venir ».
- **« Mois particuliers »** :
  - on choisit un mois, puis « Ajouter ce mois ». Une ligne s'ajoute, avec une case Total, une case par type, « N tâches prévues » et ✕ « Retirer ce mois » ;
  - une case vide reprend la valeur valable pour tous les mois, rappelée en grisé ;
  - 0 n'est permis qu'ici : il veut dire aucune tâche (ou aucune de ce type) ce mois-là ;
  - sans mois particulier : « Aucun mois particulier : les maximums ci-dessus valent pour tous les mois. »
- **« Plan particulier »** (voir plus bas).
- **« Aperçu »**, recalculé à chaque frappe :
  - un résumé du type « 3 tâches avancées · 2 dates manuelles · aucune tâche retardée » ;
  - « ⚠ N dépassements restent », chacun avec son mois, la série, « n / max » et la raison ;
  - un tableau « Mois / Avant / Après » des mois qui changent ou qui restent en dépassement ;
  - sans maximum : « Aucun maximum défini : rien n'est lissé. »

**Boutons :**
- « Enregistrer ». S'il reste au moins un maximum, le graphique passe en « Les deux ».
- « Supprimer le lissage », avec la confirmation « Supprimer le lissage de ce service (maximums et dates manuelles) ? ».
- « Annuler », « Fermer » et Échap ferment sans rien enregistrer.

**Lecture seule.** Si le service affiché n'est pas celui de l'utilisateur, la fenêtre s'ouvre en consultation : « Lecture seule : le service affiché n'est pas votre service de rattachement. »

**Règles exactes du lissage :**
- **Tâches figées.** Une tâche réalisée, ou une tâche en retard sans mois de départ avant elle, est figée : elle garde son mois et y compte.
- **Ordre de placement.** Les autres tâches peuvent bouger. Celles à venir sont placées d'abord, celles en retard ensuite, dans la place restante.
- **Jamais plus tard.** Une tâche n'est jamais placée après son mois d'origine.
- **Jamais avant le départ.** Elle n'est jamais placée avant le mois de départ. Si le départ est le mois en cours, elle n'est pas non plus placée avant aujourd'hui.
- **Maximums respectés.** Une tâche n'est avancée que vers un mois où, après lissage, le maximum de son type et le maximum général de ce mois sont respectés. Sinon, elle reste à son mois.
- **Armature et coffrage** (même zone, même groupe) :
  - une armature ne passe jamais avant un coffrage non réalisé de son groupe ;
  - si elle doit avancer, elle entraîne le coffrage vers le mois le plus tardif où celui-ci tient, avec la note « avancé pour libérer l'armature N° … » ;
  - s'il n'y a pas de place pour le coffrage, l'armature reste.
- **Préférences**, dans cet ordre :
  1. laisser le moins de dépassements possible ;
  2. avancer le moins possible ;
  3. garder l'ordre chronologique, puis l'ordre par N°.

  Le résultat est toujours le même pour les mêmes données.
- **Date lissée.** La tâche garde son jour du mois (le 31 mai devient le 30 avril). Dans le mois en cours, une date déjà passée devient aujourd'hui.
- **Raisons des dépassements restants :** « mois en cours », « tâches réalisées », « tâches réalisées ou en retard », « plus de place avant », « coffrage sans place », « dates manuelles ».

#### Plan particulier (date imposée)
Note de la fenêtre : « Imposez la date de fin d'un plan en mode lissé. Il compte dans le maximum de son mois et les autres plans se lissent autour. L'échéance sans lissage ne change pas. »

**Imposer une date :**
- Choisir un plan dans la liste, puis « Ajouter ce plan ». Le plan reçoit sa date lissée actuelle, sans jamais passer avant la date minimale.
- Ou bien utiliser « Choisir dans la liste… ».
- Le tableau affiche « N° / Plan / Type / Échéance sans lissage / Date manuelle », avec une note du type « 2 mois plus tôt », « même mois » ou « après son armature N° … ». ✕ retire le plan.
- Sans plan particulier : « Aucun plan particulier : le lissage place chaque plan lui-même. »

**Fenêtre « Choisir les plans ».** Elle reprend les filtres de la recherche, avec une case date par plan.
- ✕ « Effacer la date manuelle » efface la date d'un plan.
- Un plan réalisé affiche « réalisé, ne bouge pas ».
- « Terminé » ferme la fenêtre ; Échap ne ferme qu'elle.
- Rien n'est enregistré avant « Enregistrer » dans la fenêtre de lissage.

**Règles :**
- La date minimale est aujourd'hui si le lissage part du mois en cours, sinon le 1er du mois de départ. Une date plus ancienne déjà enregistrée reste acceptée tant qu'on n'y touche pas.
- La date imposée peut tomber avant ou après l'échéance.
- Une armature datée entraîne ses coffrages.
- Des dates manuelles suffisent à activer le lissage, même sans maximum.
- « Supprimer le lissage » efface aussi les dates manuelles.
- « Enregistrer » n'enregistre que les plans modifiés.

#### Loupe « Rechercher un plan »
**Critères :**
- « N° du plan » et « Nom du plan » : recherchés comme « contenus », sans tenir compte des accents ni des majuscules ;
- « Zone » (« Toutes les zones ») et « Type de document » (« Tous les types ») ;
- « État » : « Tous les états », « À faire », « Réalisés », et, s'il y a un lissage, « Avancés par le lissage » et « Dates manuelles ».

Tous les critères se combinent. « Effacer la recherche » vide les champs.

**Résultats :**
- Un compteur « N plans » ou « N plans sur M ».
- La ligne « Lissage du service X : N plans avancés · N dates manuelles. », ou sans lissage « Pas de lissage pour le service X : les échéances sont celles du planning. ».
- Un tableau « N° / Plan / Type / Échéance (sans lissage) / Échéance lissée / Avancement », avec selon le cas « date manuelle », « N mois plus tôt », « avancé pour libérer l'armature … » ou « réalisation forcée le … ». Les plans réalisés sont en vert.
- Sans résultat : « Aucun plan ne correspond à cette recherche. Modifiez le N°, le nom ou les filtres. »

#### Fenêtre « Tâches du mois »
Titre : « Tâches à réaliser — <mois ou semaine du JJ/MM/AAAA> · <non lissé | lissé | les deux> ». La fenêtre est en lecture seule et de taille fixe.

**Contenu :**
- Seuls les types cochés sont listés.
- S'il y a plusieurs types, il y a une section par type, avec sa couleur et « (n) », ou « (n / max) » si un lissage existe.
- Pour chaque tâche : la date, le N°, le nom, « zone · Groupe X », le pourcentage d'avancement, et des notes éventuelles :
  - « avancée de <mois> (<date>) » ;
  - « avancé pour libérer l'armature N° … » ;
  - « date manuelle (échéance JJ/MM/AAAA) » ;
  - « réalisation forcée le … ».
- Les tâches réalisées sont en vert.
- Les dépassements sont signalés « Dépassement : n / max — raison », ou par la bannière « Dépassement du total ».
- En mode « Les deux », une section « Parties plus tôt (N) » montre les tâches avancées vers un mois antérieur (« → mois »).
- Période vide : « Aucune tâche à réaliser sur cette période. »

**Navigation :**
- les boutons « < » / « > » (« Mois précédent / suivant » ou « Semaine précédente / suivante ») et les touches ← → changent de période sans fermer la fenêtre ;
- les touches sont ignorées avec Alt, Ctrl ou Maj ;
- « Fermer » ou Échap ferment la fenêtre.

#### Volet bas : le plan de charge
**Personnes :**
- Le volet montre toutes les personnes de l'équipe du projet, même sans charge, plus toute personne qui a déjà un segment.
- Elles sont groupées par rôle : « Projeteurs » (rôle contenant « projet »), « Ingenieurs » (« ingén… »), puis « Autres », et triées par nom.
- Chaque ligne de rôle porte le total de jours du rôle et, pour chaque mois visible, une pastille des jours prévus.

**Segments : un segment = un mois entier, pour une personne.**
- La barre affiche « X j », les jours effectifs.
- Deux mois consécutifs sont décalés sur deux couloirs.
- Infobulle : « N tâche(s) Planning Projet sur cette période ».

**Ligne « Total »**, en bas, en lecture seule : par mois, la somme des jours effectifs de tous, sous forme d'une pastille proportionnelle aux jours ouvrés du mois ; le total général s'affiche à côté du nom.

**Fond des pistes :** les week-ends et les jours fériés sont grisés clair, les demi-journées d'absence plus foncé.

**Couleurs d'alerte d'une barre :**
- **rouge** si les jours saisis dépassent les jours disponibles du mois après absences (infobulle « Effectif X j > disponible après absences Y j ») ;
- sinon **ambre** si la personne est surchargée ce mois-là, tous projets et services confondus (infobulle « Surcharge : X j sur Y j disponibles ce mois, tous projets confondus »).

Un projet sans personne n'affiche que « Aucun previsionnel pour ce projet. »

#### Saisie de la charge
**Mode d'édition :**
- Le bouton « Editer » / « Verrouiller », sous les pistes, active l'édition, qui reste active après chaque enregistrement.
- Hors édition, les clics ne font rien.
- En édition, le mois survolé est surligné.

**Gestes.** On ne glisse pas, il n'y a ni poignées ni demi-journées : on clique sur le mois.
- Clic sur un **mois libre** : ouvre la fenêtre en création.
- Clic sur un **mois occupé** : ouvre le segment existant. Un même mois ne peut jamais avoir deux segments.
- **Clic droit** sur un segment : menu « Modifier » / « Supprimer le segment ». La suppression se fait **sans confirmation**. Échap, un clic ailleurs ou la sortie du mode édition ferment le menu.

**Fenêtre « Segment mensuel » :**
- Elle rappelle le mois (« Mars 2026 ») et la personne, sans qu'on puisse les modifier, avec la consigne « Saisissez les jours effectivement travaillés sur ce mois. ».
- Section « Jours Effectifs : » :
  - le champ « Jours effectifs travaillés », par pas de 0,5 ;
  - « Jours disponibles dans le mois » : les jours ouvrés du mois moins les demi-journées d'absence, recalculés à chaque frappe.
- Barre « Charge du mois — tous projets et tous services » : « X j / Y j », saisie en cours comprise. Elle est verte si la charge est exacte, ambre en surcharge, avec le message « il reste X j avant 100 % », « charge complete » ou « SURCHARGE : X j de trop ».
- Liste « Deja engage ce mois-ci » : le détail des jours par projet.
- Boutons « Enregistrer » et « Fermer » ; Échap et un clic hors de la fenêtre la ferment aussi.

**Validation :**
- La valeur est obligatoire et supérieure à 0 : « Saisissez un nombre de jours effectifs superieur a 0. »
- Elle doit être un multiple de 0,5 : « Le nombre de jours effectifs doit etre un entier ou un multiple de 0,5. »
- Elle n'est **pas plafonnée** : au-delà du disponible, le champ est signalé et la barre devient rouge, mais on peut quand même enregistrer.
- Rien n'est enregistré avant « Enregistrer ». Le segment est enregistré dans le service courant.

#### Règles automatiques (calendrier)
- **Jours ouvrés :** du lundi au vendredi, hors jours fériés de France métropolitaine (1er janvier, lundi de Pâques, 1er mai, 8 mai, Ascension, lundi de Pentecôte, 14 juillet, 15 août, 1er novembre, 11 novembre, 25 décembre).
- **Congés :** seuls les congés saisis dans « Congés et absences » des types « Congé Payé », « Congé Non Payé », « RTT » et « Congé Parental » réduisent les jours disponibles, par demi-journée (matin / après-midi).
- **Surcharge :** elle se mesure sur tous les engagements de la personne, tous projets et tous services confondus.

#### Refus, confirmations, messages
**Segments :**
- Un double envoi est bloqué.
- Enregistrement sans réponse après 30 s : « L'enregistrement ne repond pas. Fermez la fenetre et rechargez le widget pour verifier si le segment a bien ete enregistre. »
- Échecs : « Une erreur est survenue pendant l'enregistrement du segment. », « La suppression du segment a echoue. », « Cliquez sur Editer pour modifier le planning. »

**Lissage :**
- Saisies invalides, qui bloquent l'enregistrement :
  - « Entrez un nombre entier supérieur ou égal à 1, ou laissez vide. »
  - « Entrez un nombre entier, 0 compris (aucune tâche ce mois-là), ou laissez vide. »
  - « Choisissez une date à partir du JJ/MM/AAAA. »
- Échecs d'enregistrement (la saisie est gardée) :
  - « L'enregistrement du lissage a échoué. Réessayez. »
  - « Un enregistrement du lissage est déjà en cours. »
  - « Le service a changé : fermez la fenêtre et recommencez. »
- Si le réglage du lissage ou de la date imposée n'est pas encore installé dans le document, un message indique ce qui manque, et la fonction est grisée.

#### Liens avec les autres écrans
- **Planning Projet :** il fournit le volet haut, avec les mêmes calculs et les mêmes couleurs. Une modification faite dans Planning Projet apparaît ici sans recharger.
- **Gestion des dépenses :** les segments, la fenêtre « Segment mensuel », la ligne Total et la barre de charge y sont identiques. Une saisie faite d'un côté se voit de l'autre.
- **Congés et absences :** fournit les absences.
- **Équipe du projet :** fournit les personnes et leurs rôles.
- **Projet et service choisis :** communs avec les autres écrans.
- **Lissage enregistré par un collègue :** il apparaît en rouvrant ou en sélectionnant de nouveau le projet.

### 6.3 Fonctions présentes mais désactivées
- **Planning + Plan de charge :**
  - les lignes « Charge » par métier (Projeteurs / Ingénieurs, requis / planifié), leur légende, la mention « Charge lissée », le bouton « Charge » et la fenêtre « Assigner la charge de référence » sont désactivés ;
  - la bande « Données d'entrées » du volet haut est retirée.
- **MS Project :** aucune fonction désactivée relevée.

## 7. L'économie et l'avancement

### 7.1 Gestion des dépenses (un projet)

#### À quoi il sert
Cet écran sert à piloter l'économie d'un projet, pour un service donné : budget, équipe et taux journaliers, plan de charge prévisionnel, pointage réel, dépenses, facturation, avancement des plans et retards.

Il est réservé aux administrateurs et aux responsables de projet :
- un responsable est un ingénieur nommé pour un projet donné par un administrateur, dans « Affectations projets » ; le projet doit aussi lui être accessible ;
- un administrateur compte comme responsable de tous les projets ;
- un projet peut avoir plusieurs responsables, et une personne peut être responsable de plusieurs projets.

#### Accès réservé
Un panneau « Accès réservé » remplace tout le contenu dans trois cas :
- **profil non reconnu :** « Votre profil utilisateur n'a pas pu être identifié. » ;
- **responsable d'aucun projet :** « Le suivi des dépenses est réservé aux responsables de projet et aux administrateurs. ». La liste des projets et le sélecteur de service sont alors masqués ;
- **projet choisi dans un autre écran, qui n'est pas l'un de ses projets :** « Vous n'êtes pas responsable du projet {numéro} — {nom}. Choisissez l'un de vos projets dans la liste. ». La liste reste proposée, avec ses seuls projets ; en choisir un ouvre l'écran.

Quand l'accès est fermé :
- aucune donnée du projet n'est chargée ;
- toute fenêtre ouverte se ferme ;
- l'écran ne change jamais de lui-même le projet choisi dans les autres écrans.

Un responsable ne voit dans la liste que ses projets ; pour un administrateur, rien ne change. Une nomination prend effet tout de suite dans le navigateur de l'administrateur. Chez la personne nommée, elle prend effet au retour sur l'écran ou au rechargement (à vérifier).

#### En-tête, projet et service
- Titre « Gestion des Depenses de Projet », puis un bloc « Projets » avec la liste « Choisir un projet » (« numéro - nom »).
- Le projet choisi est partagé avec les autres écrans, dans les deux sens.
- Le sélecteur « Service : » porte son badge (« Modification autorisée », « Lecture seule », « Aucun accès à ce projet »). Toutes les données affichées (budget, équipe, charge, pointage, facturation) sont celles du service choisi. En lecture seule, les boutons d'écriture sont désactivés.
- La fiche du projet affiche « Numero: », le nom, « Budget total: X € », une ligne « chapitre : montant € » par ligne de budget, et le bouton « Modifier le budget ». Les montants s'écrivent « 1 234,50 € ».
- L'écran se met à jour seul quand un autre écran modifie les données qu'il affiche.

#### « Rapport KPI »
- « Budget total: X € (Assigne : Y €) » : l'assigné est le total des dépenses prévisionnelles.
- « Total depense: » : le total des dépenses réelles.
- « Reste budget: » : budget total − dépense réelle.
- « Pourcentage restant: » : reste ÷ budget × 100, avec 2 décimales (« 0,00 % » sans budget).

#### Fenêtre « Modifier le budget »
**Présentation.** Sous-titre : « Glisse les lignes pour changer leur ordre, puis enregistre. ». Chaque ligne affiche le chapitre et le montant, avec « Modifier » (qui devient « En cours ») et « Supprimer ». Les lignes se réordonnent par glisser-déposer.

**Ajouter ou modifier une ligne :**
- champs « Nouveau chapitre » et « Nouveau montant », puis « Ajouter ». Le bouton devient « Enregistrer la modification » quand une ligne est en cours de modification ;
- le champ chapitre propose 14 chapitres types : « 01-Analyse Dossier-Organisation », « 02-Reunions-Visite sur chantier », « 03-Fond de plans », « 04-Plan de coffrage », « 05-Plan de demolition », « 06-Plan d'armature », « 07-Note de calcul », « 08-Modelisation-Calcul », « 09-Etude ouvrages provisoires », « 10-DOE », « 11-Sous-traitance-Calculs », « 12-Sous-traitance-Armatures », « 13-Base », « 14-Travaux supplementaires » ;
- si le chapitre ou le montant est vide, rien ne se passe ;
- budget vide : « Aucune ligne de budget pour le moment. »

**Enregistrer ou fermer :**
- « Enregistrer » remplace le budget du projet pour le service choisi ;
- « Fermer », Échap ou un clic à côté ferment sans enregistrer ;
- supprimer une ligne ne demande pas de confirmation : la suppression n'est appliquée qu'à l'enregistrement.

**Messages :**
- si le budget a été modifié ailleurs depuis l'ouverture : « Le budget a été modifié ailleurs depuis l'ouverture. Les valeurs à jour sont réaffichées : vérifiez-les avant d'enregistrer. » ;
- en cas d'échec : « Enregistrement impossible : … »

#### « Avancement des plans » (en haut de page)
Le contenu est le même que l'écran « Avancement des plans » (7.3) : graphique, tableau, courbe d'indice moyen, panneau « Indices des graphiques », barres « Avancement dépenses » et « Avancement général ».
- Les réglages (indice visé par type, « % fait » des chapitres) sont enregistrés sur le projet, pour le service choisi.
- Messages : « Indices mis a jour. », « % fait mis a jour. », « Sauvegarde indisponible. », « Erreur lors de la sauvegarde. »
- Sans plan, le message affiché tel quel est « Aucun plan ListePlan_NDC_COF pour ce projet. »

#### « Gestion - Plan »
**Présentation.**
- Panneau « Plans du mois » et mois affiché (par défaut le mois en cours).
- Navigation : flèches ‹ ›, et un bouton du mois qui ouvre un sélecteur (année ‹ ›, 12 mois, mois en cours mis en évidence).
- « Nombre de plans », puis une liste à colonnes « Plan », « Echeance », « Realisation (En %) ».

**Contenu de la liste :** les plans de Planning Projet dont l'échéance tombe dans le mois. L'échéance est la date limite du plan, ou à défaut la fin de sa barre. Pour chaque plan :
- « code - nom » ;
- son type (ou « Type non renseigne ») ;
- éventuellement « Realise manuellement le jj/mm/aaaa » ;
- « Execution ce mois : jj/mm/aaaa au jj/mm/aaaa » (ou « non renseignee ») ;
- l'échéance (« Non renseignee » si absente) et la réalisation « X % ».

Un plan à 100 % est encadré de vert. Sans plan : « Aucun plan avec echeance en {mois année}. »

**Règle de réalisation :**
- 100 % si le plan a une date de clôture (réalisation forcée) ;
- sinon, rang de son indice ÷ rang de l'indice visé × 100, plafonné à 100. Les rangs sont : sans indice = 0, 0 = 1, A = 2, B = 3… L'indice visé par défaut est A pour le coffrage, 0 pour les autres types.

#### « Gestion - Equipe »
**Ajouter une personne.**
- « Ajouter un travailleur » ouvre une liste « Choisir un collaborateur », groupée en « Projeteurs », « Ingenieurs », « Autres ». Elle ne contient que les personnes du service choisi qui ne sont pas encore sur le projet. S'il n'y en a plus : « Tous les collaborateurs sont deja ajoutes » (liste désactivée).
- « Enregistrer » ajoute la personne avec son rôle et un taux à 0.

**Cartes des personnes.** Une carte par personne, groupée par rôle (projeteurs, puis ingénieurs, puis autres rôles, « Sans role » si vide). Chaque carte contient :
- « Previsionnel » (en € et en jours) ;
- « Reel » (en € et en jours) ;
- « Difference » = prévu − réel, en vert si positive, en rouge si négative ;
- le champ « Depense journaliere » : le taux en €/jour, par pas de 0,1. Il est enregistré dès qu'on quitte le champ (vide = 0). Une mise à jour venue d'ailleurs n'efface pas un taux en cours de saisie ;
- le bouton « Supprimer », sans confirmation. Il retire la personne du projet, et efface aussi tous ses mois prévisionnels et son pointage réel sur ce projet.

**Bloc « Synthese equipe » :**
- deux barres empilées, « Previsionnel » puis « Reel », chacune avec son total, et une légende commune (nom, « Previsionnel : … », « Reel : … ») ;
- un segment par personne, ou par rôle avec « Regrouper par role ». Une personne garde la même couleur dans les deux barres ;
- les segments sont classés par prévu décroissant, puis par réel ;
- le montant est écrit dans le segment s'il pèse au moins 10 % de la barre ; le survol donne « Nom - Previsionnel : X € » ;
- « Afficher en jours » passe des euros aux jours ; sous-titre « Par personne / Par role - En euros / En jours » ;
- sans données : « Aucune donnee previsionnelle ni reelle a afficher pour le moment. », ou, pour une seule barre, « Aucune donnee previsionnelle (reelle) a afficher pour le moment. »

#### « Previsionnel - Pointage » (le plan de charge)
**Présentation.** Une frise par personne, groupée par rôle, avec les colonnes « Nom » et « Total jours », puis la frise. Une ligne « Total » donne la charge cumulée de chaque mois (barre proportionnelle aux jours ouvrés du mois, libellé « X j »).

**Ce qu'on voit sur la frise :**
- les week-ends sont grisés ;
- les demi-journées d'absence (Congé Payé, Congé Non Payé, RTT, Congé Parental) sont ombrées plus fort ;
- une barre correspond à un mois, avec le libellé « X j ».

**Couleurs des barres :**
- bleu : cas normal ; le survol indique « N plan(s) Planning Projet sur cette periode » ;
- rouge : jours saisis supérieurs aux jours disponibles après absences ; le survol indique « Effectif X j > disponible apres absences Y j » ;
- ambre : la personne est en surcharge ce mois-là, tous projets confondus ; le survol indique « Surcharge : X j sur Y j disponibles ce mois, tous projets confondus ».

**Navigation :**
- « Vue » : « Semaine », « Mois », « Annee » ;
- la molette sur la bande des dates zoome progressivement ; glisser la bande des dates déplace la période ;
- le bouton « Date » ouvre un calendrier (mois précédent ou suivant, listes du mois et de l'année, jours) ;
- « Aujourd'hui ».

**Saisie :**
- La saisie est verrouillée par défaut. Le bouton « Editer » / « Verrouiller », sous la frise, la déverrouille. Elle se reverrouille à chaque changement de projet.
- Verrouillée, l'écran indique « Activez le mode edition pour creer, modifier ou supprimer des segments. », et un clic répond « Cliquez sur Editer pour modifier le planning. »
- Déverrouillée, il indique « Cliquez sur un mois dans une ligne pour saisir les jours effectifs de ce mois. Utilisez le clic droit sur une barre pour la modifier ou la supprimer. ». Le mois survolé est surligné.
- Un clic sur un mois vide crée une barre hachurée provisoire et ouvre la fenêtre de saisie. Un clic sur un mois déjà rempli ouvre la barre existante : il n'y a jamais deux barres pour une même personne et un même mois.
- Clic droit sur une barre : « Modifier » ou « Supprimer le segment ». La suppression est immédiate, sans confirmation ; en cas d'échec : « La suppression du segment a echoue. »
- Un clic pendant l'enregistrement d'une barre répond « Segment en cours d'enregistrement, reessayez dans un instant. »

**Fenêtre « Segment mensuel ».** Elle est identique à celle de l'écran « Planning + Plan de charge » (6.2) :
- le mois et la personne en tête, avec « Saisissez les jours effectivement travaillés sur ce mois. » ;
- la section « Jours Effectifs : », avec le champ « Jours effectifs travailles » (par demi-jour) et « Jours disponibles dans le mois » (jours ouvrés hors week-ends et jours fériés français, moins les demi-journées d'absence). Le champ passe en rouge au-delà du disponible, sans bloquer ;
- la barre « Charge du mois — tous projets et tous services », avec « X j / Y j » et un message : « il reste X j avant 100 % » (bleu pâle), « charge complete » (vert) ou « SURCHARGE : X j de trop » (ambre) ;
- la liste « Deja engage ce mois-ci » : les jours par projet (« numéro · nom »), saisie en cours comprise ;
- « Enregistrer » ; « Annuler », Échap ou un clic à côté ferment sans rien enregistrer.

Messages :
- refus : « Saisissez un nombre de jours effectifs superieur a 0. », « Le nombre de jours effectifs doit etre un entier ou un multiple de 0,5. » ;
- échecs : « La creation du segment a echoue. », « La mise a jour du segment a echoue. » ;
- après 30 secondes sans réponse : « L'enregistrement ne repond pas. Fermez la fenetre et rechargez le widget pour verifier si le segment a bien ete enregistre. »

**Plafond de calcul.** La valeur saisie est gardée telle quelle, mais les calculs de jours et de dépenses la plafonnent aux jours ouvrés du mois. Les congés ne réduisent pas ce plafond ; ils ne servent qu'aux alertes.

#### « Previsionnel - Depense » et « Depenses reelles »
- Deux histogrammes, avec une barre par personne et par mois :
  - prévu = jours prévus du mois × taux ;
  - réel = jours pointés du mois × taux.
- En tête, « Total previsionnel » / « Total reel ». L'axe est « Montant (€) », ou « Jours travailles » avec la case « Afficher en jours travailles ».
- La période va du premier au dernier mois qui a des données, avec au moins 6 mois.
- Légende « Personnes » : un clic masque ou réaffiche une personne ; « Tout afficher » / « Tout masquer ». Le survol donne le montant.
- Défilement horizontal, avec l'aide « Faites defiler horizontalement pour parcourir tous les mois. » sur le prévisionnel.

#### « Reel - Pointage »
- Un tableau en lecture seule : les années en en-tête, puis « Nom », « Total jours », un mois par colonne (au moins 6), des lignes groupées par rôle et une ligne « Total ».
- Il montre les jours réellement pointés, saisis ou importés ailleurs (provenance à vérifier).
- Vide : « Aucun jour reel travaille a afficher pour ce projet. »

#### « Graphique des depenses »
**Colonnes cumulées**, sur l'axe droit « Montant (€) » :
- « Depenses previsionnelles cumulees (€) », en gris ;
- « Depenses reelles cumulees (€) », en orange ;
- « Montant facture cumule (€) », en bleu.

**Courbes**, sur l'axe gauche « % Budget » : « Avancement previsionnel (%) », « Avancement reel (%) » et « Pourcentage facturation (%) ». Chacune vaut son cumul ÷ budget total × 100.

**Autres éléments :**
- une ligne rouge pointillée « Budget total (€) » ;
- les valeurs sont écrites sur le graphique (« 12,3% », « 45 000 € ») ;
- la case « Colonnes depuis le haut » fait pendre les colonnes depuis le haut ;
- les mois vont du premier au dernier mois qui a une dépense prévue, une dépense réelle ou une facture.

**Facturation :**
- Pour chaque mois, ce sont les montants facturés à l'avancement pour ce numéro de projet et pour le service choisi, puis cumulés.
- Ils proviennent de l'import de facturation ; les corrections y arrivent en négatif.
- Plusieurs services de facturation peuvent correspondre à un même service (par exemple deux services « Structures »). Un service de facturation sans correspondance est ignoré.
- Rien ne se saisit à la main.

#### « Alertes planning »
**Ouverture.** La fenêtre s'ouvre d'elle-même, s'il y a des alertes :
- à l'ouverture de l'écran ;
- au changement de projet ;
- à chaque retour sur l'écran.

**Contenu :**
- un résumé : « N plan(s) non realise(s) en retard - projet. » ;
- une carte par plan : « code - nom », « … : N jour(s) de retard. Fin prevue le jj/mm/aaaa. », et une pastille « N j » ;
- les plans sont triés par retard décroissant.

**Règle de retard.** Un plan est en retard s'il n'est pas réalisé à 100 %. Le retard retenu est le plus grand de deux valeurs : le retard enregistré dans Planning Projet, ou le nombre de jours ouvrés écoulés depuis la fin prévue (hors week-ends et jours fériés).

« Fermer », Échap ou un clic à côté ferment la fenêtre.

#### Liens
**D'où viennent les données :**
- les plans et les indices : la Liste de plans ;
- les dates, les clôtures et les retards : Planning Projet ;
- les absences : « Congés et absences » ;
- les personnes : l'annuaire.

**Où vont les données :**
- le budget et le plan de charge sont lus par « Gestion globale » et par le « Tableau de bord » ;
- les réglages d'avancement sont partagés avec l'écran « Avancement des plans ».

### 7.2 Gestion globale (plusieurs projets)

#### À quoi il sert
Cet écran donne une vue consolidée d'un projet, ou de plusieurs projets cumulés, pour le service choisi (« Service : »). Rien ne s'y enregistre. L'écran ne vérifie pas lui-même le rôle de la personne : il est masqué aux non-administrateurs par un réglage du document. Il ne propose que les projets et les services accessibles.

#### Ce qu'on voit
**En-tête.** Le titre « Gestion globale », une ligne d'état, et des boutons de filtre : « TOUT », « Sans DOP », puis un bouton par DOP (par défaut « DOP 1 » à « DOP 5 » ; la liste est paramétrable).

**« Projets » :**
- un compteur « 1 projet selectionne sur N » ;
- les boutons « Un projet » / « Plusieurs projets » ;
- des tuiles triées par nom, avec le nom, « numéro - DOP x » (ou « Sans DOP »), « Budget » et « Reste » (vert si ≥ 0, rouge sinon).

**« Synthese » :** « Budget total », « Assigne », « Total depense » (en rouge), « Reste budget », en « EUR ».

**« Avancement des plans » :** les mêmes barres, le même tableau et les mêmes barres de progression que l'écran « Avancement des plans ». En multi-projets, la courbe devient « … par projet ». Avec un seul projet, le panneau « Indices des graphiques » est aussi affiché.

**« Equipe » :** une « Synthese equipe » à deux barres empilées, « Previsionnel » / « Reel », comme dans « Gestion des dépenses ».

**Bandeau de période :** « Mois » / « Annee » et les dates couvertes (« jj/mm/aaaa - jj/mm/aaaa », ou « Aucune periode »).

**Graphiques :** « Previsionnel - Depense », « Depenses reelles » et « Graphique des depenses », identiques à ceux de « Gestion des dépenses ».

#### Ce qu'on peut faire
**Filtrer par DOP :**
- chaque bouton ajoute ou retire sa DOP ;
- « TOUT » coche tout, ou vide le filtre si tout est déjà coché ;
- quand tout est coché, un clic sur une DOP ne retire que celle-là.

**Choisir les projets :**
- « Un projet » : un clic sélectionne une seule tuile ; un projet est toujours sélectionné ;
- « Plusieurs projets » : un clic coche ou décoche une tuile, avec « Tout selectionner » / « Tout deselectionner ». Tout l'écran cumule alors les projets cochés.

**Options d'affichage :** cases « Regrouper par role », « Afficher en jours », « Afficher en jours travailles », « Colonnes depuis le haut », et légende « Personnes » avec « Tout afficher » / « Tout masquer ».

**Réglages temporaires :** l'indice visé et le « % fait » des chapitres sans type sont modifiables, mais ils ne valent que pendant la session et pour la sélection en cours. Ils ne sont pas enregistrés.

#### Règles
- Les calculs sont les mêmes que dans « Gestion des dépenses » :
  - prévu = jours (plafonnés aux jours ouvrés) × taux ;
  - réel = jours pointés × taux ;
  - reste = budget − réel ;
  - facturation cumulée ;
  - pourcentages rapportés au budget.
- En multi-projets :
  - une personne n'apparaît qu'une fois, avec le coût de chacun de ses projets ;
  - le budget est additionné par chapitre ;
  - chaque plan est jugé selon l'indice visé de son propre projet ;
  - un chapitre sans type prend la moyenne des « % fait », pondérée par les montants.
- Une personne pointée hors de l'équipe du projet est ajoutée en « Sans role », avec son taux sur un autre projet, ou 0.

#### Signalements
- La ligne d'état passe de « Chargement des projets... » à « N projet(s) charge(s) », suivie de diagnostics :
  - « DOP en conflit : numéro » : un même numéro de projet a plusieurs DOP, et le projet est écarté. Des doublons de même DOP sont fusionnés en « nom1 / nom2 » ;
  - « N ligne(s) sans projet correspondant » : des lignes de budget, d'équipe, de charge, de pointage, de plans ou de planning sont ignorées.
- Erreurs : « Impossible de charger les donnees Grist. », « Impossible d'actualiser les donnees (du service). », « Impossible d'actualiser les DOP. »
- États vides : « Aucun projet pour ce filtre. », « Selectionne au moins un projet pour afficher les donnees globales. »

### 7.3 Avancement des plans

#### À quoi il sert
Cet écran mesure l'avancement de la production d'un projet, en croisant les plans, les indices, le budget et les dépenses réelles. Il sert aux responsables d'affaire et à la direction. Le même contenu apparaît dans « Gestion des dépenses » et dans « Gestion globale ».

#### Ce qu'on voit
**En-tête :**
- la liste « Projet : » (« Choisir un projet », puis « numéro - nom », triés par nom), partagée avec les autres écrans, et le sélecteur « Service : » ;
- messages : « Veuillez selectionner un projet. », « Aucune donnee pour ce projet. »

**Graphique « Avancement » :** des barres horizontales empilées de 0 à 100 %, une par type de document, plus « TOTAL ».
- En bleu « Avancés », en rouge « Non avancés », avec le pourcentage écrit.
- Survol : « Avancés: 60% (12) ».
- Ordre des types : NDC, Démolition, Fond de plans, Coffrage, Coupes/Détails, Armatures, puis les autres.
- Le libellé devient « TYPE - Indice X » si l'indice visé n'est pas 0.

**Tableau :** colonnes « Type de document », « Plans avancés », « Plans non avancés », « Total », « Ventilation prix », « % fait », « Valeur faite », et une ligne « Total ».
- Le libellé d'un type reprend le ou les chapitres de budget qui lui sont rattachés.
- Les chapitres sans type de document apparaissent avec les colonnes de plans vides, et un « % fait » modifiable (0 à 100 ; Entrée valide, Échap annule).

**« Évolution de l'indice moyen par type de document » :**
- une courbe « TYPE (N plans) » par type, plus « Total » en pointillés ;
- l'axe « Indice moyen » est gradué « Aucun », 0, A, B… ;
- note : « Moyenne en fin de mois des rangs d'indice : sans indice = 0, 0 = 1, A = 2, B = 3... » ;
- sans diffusion : « Aucune date de diffusion pour ce projet. »

**Deux barres de progression :**
- « Avancement dépenses » : « Dépenses réelles » en bleu, « Budget restant » en rouge, en € ;
- « Avancement général » : « Valeur faite », « Valeur restante ».

**Panneau « Indices des graphiques » :** une liste par type pour choisir l'indice visé. Elle propose 0, A, B et les indices présents ; 0 n'est pas proposé pour le coffrage.

#### Règles
- **Plan avancé.** Un plan (numéro, désignation, type, zone, service, pris dans la Liste de plans) est « avancé » s'il a une date de clôture dans Planning Projet, ou s'il a atteint l'indice visé (par défaut A pour le coffrage, 0 pour les autres).
- **« % fait » d'un type** = plans avancés ÷ total.
- **« Ventilation prix »** = les chapitres de budget rattachés au type :
  - un chapitre est rattaché s'il s'appelle « plan de coffrage », « plan de demolition », « plan d'armature », « note de calcul » ou « coupes… », ou s'il contient le nom du type ;
  - « Fond de plans » donne une ligne à part, calculée sur les coffrages à l'indice 0.
- **« Valeur faite »** = ventilation × % fait. Le « % fait » total = valeur faite totale ÷ budget total.
- **Dépenses réelles** = jours pointés × taux journalier de la personne sur le projet.
- **Indice moyen :** à chaque fin de mois, on prend pour chaque plan le rang de son plus haut indice diffusé, puis on fait la moyenne.

#### Enregistrement et signalements
- Les indices visés et les « % fait » sont enregistrés sur le projet, pour le service choisi, et partagés avec « Gestion des dépenses ». Message : « % fait mis a jour. »
- Pour un autre service : « Service externe : consultation en lecture seule. » ; à l'enregistrement : « Ce service est accessible en lecture seule. »
- Erreurs : « Sauvegarde indisponible. », « Erreur lors de la sauvegarde. », « Projet introuvable… », et, en cas de réglage illisible, « JSON invalide dans Projets2.Avancement. Corrige ou vide la cellule. » (message affiché tel quel).

### 7.4 Tableau de bord (administrateurs)

#### À quoi il sert
Le Tableau de bord montre, pour chaque projet du service Structure (lignes sans service comprises), ce qui est renseigné dans six fonctions de la plateforme. Il permet de voir d'un coup d'œil quels projets utilisent vraiment les outils.

#### Accès
- En-tête : « Administration Grist · Service Structure », « Tableau de bord », « Pour chaque projet, ce qui est renseigné dans chaque fonction. »
- Il est réservé aux personnes dont la propre ligne d'annuaire a la case « Admin » cochée ; un rôle « admin » ne suffit pas. Aucune donnée de projet n'est lue avant cette vérification.
- Pastille d'état : « Chargement… », « Administrateur » (vert), « Bloqué » (rouge). Un refus vide la grille.
- Refus (textes affichés tels quels) :
  - « Profil non reconnu » : « Ton profil n'a pas été reconnu : sur les N lignes de Team lues, aucune n'a la colonne Moi cochée et lisible pour toi. » ;
  - « Accès réservé aux administrateurs » : « Ce tableau de bord est réservé aux administrateurs. Tu es reconnu comme {nom} ({e-mail}) et la case Admin de cette ligne de Team n'est pas cochée. ». Un complément s'ajoute si plusieurs lignes sont lisibles ;
  - « Chargement impossible » : données illisibles (« Vérifie que le widget a l'accès complet au document… ») ou autre panne (« Détail : … »).

#### Ce qu'on voit et ce qu'on fait
**La grille :**
- une ligne par numéro de projet, triée par numéro, avec le numéro et le nom (le survol montre tous les noms du projet) ;
- une colonne par fonction ;
- l'en-tête et la colonne des projets restent fixes.

**La légende :** vert « Utilisée », orange « En partie », rouge « Pas utilisée ».

**Le texte d'une case :** « fait / attendu » suivi de l'unité, ou « — » suivi d'un libellé quand il n'y a rien. Le survol d'une case donne « statut — règle + seuil » ; le survol d'un titre de colonne donne la règle.

**Les commandes :**
- « Rechercher » (« Numéro ou nom du projet », sans tenir compte des accents ni des majuscules), avec un compteur « N projets » ou « x / N projets ». Sans résultat : « Aucun projet ne correspond à la recherche. »
- « Actualiser ». L'actualisation se fait aussi au retour sur l'écran, et quand un autre écran modifie une donnée lue. L'écran affiche « Mis à jour à HH:MM ».

Le projet d'essai « Test Synthese » (nom exact, sans tenir compte des accents ni des majuscules) est masqué.

#### Règles par colonne
**Règle de couleur commune :** une case est rouge si rien n'est renseigné ou s'il n'y a rien à compter. Elle est verte à partir de 50 % (100 % pour le budget), orange entre les deux.

1. **« Données d'entrée »** (« références renseignées » ; vide : « Aucune référence ») : les références non archivées des documents de coffrage. Une référence compte si elle est reçue, ou si elle a une date limite, une durée limite, ou une référence autre que vide, « _ » ou « - ».
2. **« Indices liste de plans »** (« plans datés » ; vide : « Aucun plan ») : les plans de la Liste de plans, tous types, qui ont au moins un indice daté (« Prev 0 » compris).
3. **« Construction planning »** (« armatures liées » ; vide : « Aucune armature ») : les armatures du planning rattachées à un coffrage de même zone et de même groupe.
4. **« Liaison MS Project »** (« plans liés » ; vide : « Aucun plan ») : les plans du planning liés à une tâche MS Project. Le coffrage d'un groupe qui a des armatures n'est pas attendu.
5. **« Budget »** (« chapitres chiffrés » ; vide : « Aucun budget ») : les chapitres avec un montant supérieur à 0. Vert seulement si tous en ont un.
6. **« Planning prévisionnel »** (« mois pointés prévus » ; vide : « Ni pointage ni équipe ») :
   - on compte les couples personne × mois qui ont du pointage réel, et parmi eux ceux où la personne avait aussi une charge prévisionnelle ;
   - sans aucun pointage, on compte les personnes de l'équipe qui ont une charge prévue (« personnes planifiées »).

### 7.5 Fonctions présentes mais désactivées
- **Gestion des dépenses :**
  - un formulaire de création de projet (« Nom du projet », « Numero du projet », « Chapitre », « Montant », « Ajouter une ligne de budget », « Enregistrer ») existe, mais reste toujours masqué ;
  - un lien au survol entre une barre du plan de charge et « Gestion - Plan » est préparé, sans effet visible ;
  - l'ancien pointage par feuille de temps n'est plus utilisé.
- **Gestion globale :** rien de désactivé.

## 8. Les personnes et l'administration

### 8.1 Congés et absences (« Time-Out — Congés & absences »)

#### À quoi il sert
C'est un planning d'équipe partagé qui sert à voir qui est absent, à la demi-journée. Tous les collaborateurs l'utilisent, ainsi que les administrateurs. Il n'a ni circuit de validation, ni solde, ni commentaire.

#### Ce qu'on voit
**Barre du haut :**
- la légende des quatre types : « Congé Payé » (bleu), « Congé Non Payé » (gris), « RTT » (vert), « Congé Parental » (violet) ;
- les boutons « ‹ », « Aujourd'hui », « › » ;
- les zooms « Semaine », « Mois », « Trimestre », le zoom actif étant surligné ;
- le libellé de la période, par exemple « 1 juillet 2026 → 30 septembre 2026 ».

**Tableau :**
- en haut, le coin « Équipe », la bande des mois, puis la bande des numéros de jours : tous les jours si la place suffit, sinon les lundis seulement. Aujourd'hui est marqué d'une pastille bleue ;
- les week-ends et les jours fériés sont ombrés ;
- juste sous les dates, une ligne « Moi — Prénom Nom » (fond bleuté) reste visible quand on fait défiler. C'est une copie de sa propre ligne, et on peut la modifier ;
- les personnes sont groupées par service (« Sans service » si le service est vide). Son propre service vient en premier, puis les autres par ordre alphabétique ; dans chaque groupe, tri par nom. Une personne n'apparaît qu'une fois, même si elle a plusieurs adresses ;
- chaque absence est une barre colorée qui porte le nom de son type. Des absences qui se chevauchent s'empilent et la ligne s'agrandit ;
- pour un non-administrateur, les lignes des autres personnes sont grisées. Pour un administrateur, rien n'est grisé.

#### Ce qu'on peut faire
**Naviguer :**
- « ‹ » / « › » avancent ou reculent d'une période ;
- « Aujourd'hui » revient à la période du jour ;
- les périodes suivent le calendrier : semaine du lundi au dimanche, mois civil, trimestre civil (vue par défaut) ;
- la période affichée est retenue sur le poste.

**Créer une absence :**
1. Glisser sur une zone vide de sa propre ligne (n'importe quelle ligne pour un administrateur). Un aperçu en pointillés bleus, aimanté à la demi-journée, affiche « N j ». Ce nombre ne compte que les demi-journées ouvrées. L'aperçu passe au rouge s'il chevauche une absence existante de la même personne.
2. Au relâchement, la fenêtre « Motif de l'absence » propose les quatre types et « Annuler ». Échap ou un clic à côté annulent sans rien écrire.

Cliquer sur une barre existante ne lance pas de glisser. Échap annule un glisser en cours.

**Clic droit sur une absence** (la sienne, ou n'importe laquelle pour un administrateur) ouvre le menu « Modifier » / « Supprimer le segment » :
- « Supprimer le segment » supprime immédiatement, sans confirmation ;
- « Modifier » ouvre « Modifier l'absence », avec les champs « Début » (date), « Demi-journée » (« Matin » / « Après-midi »), « Fin », « Demi-journée » et « Type », et les boutons « Supprimer », « Fermer », « Enregistrer ».

#### Règles automatiques
- Le matin va de 8 h à 12 h, l'après-midi de 13 h à 17 h.
- Quand un administrateur pose une absence pour quelqu'un, elle est enregistrée sous l'adresse principale de cette personne.
- Une absence rattachée à une adresse inconnue de l'annuaire n'est pas affichée.
- Le planning se met à jour quand les absences ou l'annuaire changent.

#### Refus et messages
- Un glisser qui chevauche une absence, ou qui ne compte aucun jour ouvré, n'enregistre rien, sans message.
- Messages de la fenêtre de modification :
  - « Veuillez choisir une date de début et une date de fin valides. »
  - « La fin doit être strictement après le début. »
  - « Ce créneau chevauche une autre absence de cette personne. »
  - « La mise à jour a échoué. »
  - « La suppression a échoué. »
- Personne non reconnue : le tableau est masqué, seul le bandeau « Vous n'êtes pas reconnu — accès au planning refusé. » s'affiche.
- Annuaire vide : « Aucun collaborateur à afficher. »
- Grist empêche lui-même un non-administrateur de créer, modifier ou supprimer l'absence d'une autre personne.

#### Liens
- Les absences des quatre types réduisent les jours disponibles dans « Gestion Utilisateurs » et dans les plans de charge.
- Les noms et les services viennent de l'annuaire (« Gestion Équipe »).

### 8.2 Taux d'occupation (« Gestion Utilisateurs »)

#### À quoi il sert
Cet écran montre, semaine par semaine sur une année, le pourcentage de charge de chaque collaborateur, projet par projet. Il sert aux chefs de groupe et à la direction. C'est un écran de consultation : il n'enregistre rien.

#### Ce qu'on voit
**En-tête :**
- le titre « Gestion Utilisateurs » ;
- l'état « Chargement... » ou un message d'erreur ;
- à droite, le bloc « Service : » avec sa pastille (voir chapitre 3).

**Filtres :**
- « Année », entre « < » et « > ». La liste va de l'année la plus ancienne à la plus récente de la charge planifiée, avec une année de plus de chaque côté ;
- « Rôle » : « Tous les rôles », les rôles existants, « Rôle non renseigné » ;
- « DOP » : « Toutes les DOP », les valeurs des projets, « DOP non renseignée » ;
- « Projets » : un menu à cases avec « Tout sélectionner » / « Tout désélectionner ». Son libellé affiche « Tous les projets », « N projets sélectionnés » ou « Aucun projet » ;
- la case « Afficher les employés sans projet ».

**Légende :** « Charge 100 % », « Charge partielle », « Surcharge ».

**Tableau « Répartition hebdomadaire par employé et projet » :**
- un sous-titre du type « Année 2026 - N employés - M lignes projet » ;
- deux colonnes figées : « Numéro projet - Nom projet » et « Employé » (Prénom NOM) ;
- une ligne de mois (« JANVIER »…, abrégés « JAN »… pour un mois court ou à cheval sur une autre année) ;
- une colonne par semaine de l'année, titrée « Semaine » avec « jj/mm - jj/mm » (du lundi au vendredi).

**Lignes :**
- pour chaque personne, une ligne par projet (« numéro - nom », ou « numéro - Projet introuvable »), puis une ligne « Total employé » en gras ;
- une personne sans projet affiche « Aucun projet planifié », si la case correspondante est cochée ;
- les personnes sont classées par ordre alphabétique.

**Cellules :**
- elles contiennent un pourcentage entier, ou rien si la charge est nulle ;
- sur une ligne projet : fond bleu très pâle, ou orangé au-delà de 100 % ;
- sur la ligne total : vert pâle à 100 %, bleu pâle si la charge est partielle, orangé en cas de surcharge ;
- « Congé » sur fond hachuré gris : la semaine n'a aucun jour disponible (congés ou fériés) ;
- hachuré rouge encadré : des jours sont pourtant planifiés cette semaine-là. L'infobulle indique « Semaine non travaillee - X,X j planifies ».

Tableau vide : « Aucune donnée à afficher. »

#### Ce qu'on peut faire
- Changer d'année et filtrer.
- Ouvrir ou fermer le menu des projets (il se ferme quand on clique ailleurs).
- Faire défiler le tableau : l'en-tête et les colonnes figées suivent.

#### Règles automatiques
- **Calcul du pourcentage :**
  1. La charge prévisionnelle mensuelle d'une personne sur un projet, en jours, est répartie sur les semaines du mois, selon ses jours réellement disponibles (hors week-ends, jours fériés et absences des quatre types).
  2. Le pourcentage d'une semaine = jours répartis sur la semaine ÷ jours disponibles de la semaine.
  3. Il n'est pas plafonné : il peut dépasser 100 %.
- **Service :** seules les personnes du service choisi, et la charge de ce service, sont affichées. Changer de service recharge l'écran.
- **Projets :** seuls les projets autorisés à l'utilisateur sont pris en compte. Pour un non-administrateur, le « Total employé » ne comprend donc que ses projets (à vérifier).
- **Filtre projet :** décocher un projet masque sa ligne, mais sa charge reste comptée dans « Total employé ».
- **Filtre DOP :** il restreint la liste des projets et les lignes affichées.
- Le tableau se met à jour quand la charge, l'annuaire ou les projets changent.

#### Refus et messages
L'écran n'a aucune action d'enregistrement. Les erreurs de chargement s'affichent en clair dans l'en-tête et à la place du tableau.

#### Liens
- La charge vient des plans de charge, saisis dans « Planning + Plan de charge » et dans le suivi des dépenses.
- Les absences viennent de « Congés et absences ».
- Les DOP viennent de « Gestion Équipe ».

Un ancien écran, « Gestion Previsionnelle », existe encore. Pour un employé choisi, il affiche un graphique « Occupation par projet » sur une période « Semaine », « Mois » ou « Plage » (flèches « < » « > »), avec un panneau « Repartition ».

### 8.3 Création de projet (« Créer un nouveau projet »)

#### À quoi il sert
C'est un assistant en cinq étapes qui crée un projet complet. Il sert aux responsables d'affaire et à la direction d'études. On passe d'une étape à l'autre avec « Suivant → » et « ← Précédent ».

#### Étape 1 — « Détails du Projet »
- « Nom du projet » et « Numéro du projet » sont obligatoires.
- Une liste DOP propose « Sans DOP », « DOP 1 »… ; elle est alimentée par le registre des DOP.
- La touche Entrée passe du nom au numéro, puis valide l'étape.
- Les espaces en fin de nom sont retirés.

#### Étape 2 — « Lignes Budgétaires »
**Champ et cartes :**
- un champ « Budget total indicatif » ;
- quatre cartes : « Budget total indicatif » (ou « Non renseigné »), « Budget saisi », « Reste indicatif » ou « Dépassement » (en rouge), « % utilisé » (en rouge au-delà de 100 %).

**Les 14 chapitres par défaut**, pré-remplis à 0 € :
- « 01-Analyse Dossier-Organisation »
- « 02-Réunions-Visite sur chantier »
- « 03-Fond de plans »
- « 04-Plan de coffrage »
- « 05-Plan de démolition »
- « 06-Plan d'armature »
- « 07-Note de calcul »
- « 08-Modélisation-Calcul »
- « 09-Etude ouvrages provisoires »
- « 10-DOE »
- « 11-Sous-traitance-Calculs »
- « 12-Sous-traitance-Armatures »
- « 13-Base »
- « 14-Travaux supplémentaires »

**Les lignes :**
- chaque ligne affiche « chapitre: montant € (x%) », avec les boutons « Modifier » et « ✖ » ;
- en modification, le nom d'un chapitre par défaut est verrouillé (« Chapitre par défaut non modifiable »), et les boutons deviennent « Enregistrer » / « Annuler ».

**Ajouter une ligne :**
- le formulaire contient « Chapitre » (avec des propositions), « % du budget indicatif », « Montant » et le bouton « Ajouter Ligne » ;
- le pourcentage et le montant se recalculent l'un l'autre à partir du budget total indicatif ;
- une ligne en cours de saisie est ajoutée automatiquement quand on passe à l'étape suivante.

#### Étape 3 — « Sélection de l'Équipe »
- Des cases à cocher proposent les membres de l'annuaire du service de la personne connectée.
- Ils sont groupés par rôle (« Non assigné » si le rôle est vide).
- La mention « (Externe) » s'affiche à côté des externes.

#### Étape 4 — « Documents & Émetteurs »
**Le bloc « Documents du projet (étages) »** a un bouton « + Ajouter » qui ouvre la fenêtre « Ajouter des documents » (fermeture par « × »).

**Onglet « Manuel » :**
- champs « Zone : », « Type de document : », « Nom du document : », « N°Document : » et bouton « Ajouter » ;
- on peut saisir plusieurs noms et plusieurs numéros séparés par des virgules ; ils sont appariés dans l'ordre ;
- la touche Entrée enchaîne les champs.

**Onglet « Avec motif » :**
- champs Zone et Type, « Préfixe : », « Suffixe (optionnel) : », et une case « Ordre alphabétique » ;
- plage chiffrée : « De : » / « À : » (1 à 5), et « Padding (chiffres) : » avec les choix « Aucun (1, 2, 10) », « 2 chiffres (01, 02, 10) », « 3 chiffres (001, 002) » ;
- plage alphabétique : « De : » / « À : » (A à E) ;
- bloc « N°Document » : « Début : », « Pas : », « Padding : » avec les choix « 3 chiffres (001, 002) », « 4 chiffres (0001, 0002) » ;
- un tableau « Aperçu : » (« N°Document », « Nom Document », « Type », « Zone ») montre les 10 premières lignes, puis « ... » ;
- un bouton « Ajouter les documents ».

**Règles de la fenêtre :**
- le type proposé reprend « COFFRAGE », « ARMATURES », « COUPES », « DÉMOLITION », « NDC » et les types déjà utilisés ; il est mis en majuscules ;
- la fenêtre reste ouverte après chaque ajout ;
- les documents ajoutés sont listés par type puis par zone (« Sans zone » en dernier), sous forme d'étiquettes « nom [numéro] » avec « ✖ ».

**Le bloc « Données d'entrée »** propose une case à cocher par émetteur du registre.

#### Étape 5 — « Révision et Création »
- Récapitulatif :
  - « Détails du Projet » ;
  - « Lignes Budgétaires », avec la note « Les lignes à 0 € ne seront pas créées dans le budget du projet. » ;
  - « Équipe », par rôle ;
  - « Documents » (tableau « Type », « Zone », « N° document », « Document ») ;
  - « Données d'entrée ».
- Bouton « Créer le Projet ».

#### Règles automatiques
- Des zones écrites différemment (majuscules, accents) sont alignées sur la première saisie.
- Un document qui a le même numéro et le même type qu'un document déjà présent est ignoré, sans message.
- **Ce que la création produit :**
  - le projet dans le catalogue (nom, numéro, DOP) ;
  - les lignes de budget non nulles (le budget total indicatif, lui, n'est pas enregistré) ;
  - l'équipe du projet, ce qui ouvre l'accès du projet aux personnes cochées ;
  - une donnée d'entrée « EN ATTENTE » par document et par émetteur ;
  - une ligne par document dans la liste de plans ;
  - dans le planning, une ligne d'en-tête par nouvelle zone et une tâche par document. Les coffrages reçoivent un numéro de groupe.
- Tout est rattaché au service de la personne qui crée le projet. Cette personne n'est pas ajoutée d'office à l'équipe.
- Après la création, la page se recharge vide.

#### Refus et messages
**Étape 1 :** « Veuillez remplir le nom et le numéro du projet. »

**Budget :**
- « Le montant ne peut pas être négatif. »
- « Le pourcentage ne peut pas être négatif. »
- « Renseignez un budget total indicatif ou saisissez un montant. »
- « Ce chapitre existe déjà. Utilisez Modifier sur la ligne existante. »
- « Enregistrez ou annulez la ligne de budget en cours de modification. »

**Documents :**
- « Veuillez renseigner un type de document. »
- « Erreur: "De" doit être inférieur ou égal à "À". » (cette erreur s'affiche aussi en rouge dans l'aperçu) ;
- un numéro en double pour un même type apparaît en rouge (« Numero de document duplique pour le type … »).

**Passage à l'étape 5 :**
- « Sélectionne au moins 1 document (RDC, R+1, ...). »
- « Sélectionne au moins 1 émetteur. »
- « Des numeros de document sont en doublon pour un meme type »

**Au moment de créer :**
- le numéro, le nom et le type sont obligatoires pour chaque document ;
- « Le numero de document "X" existe deja pour le type "Y" dans ce projet. » ;
- la création est refusée si la personne n'est pas reconnue ou n'a pas de service (le message cite la case « Moi »).

**Résultat :** « Projet créé avec succès ! » ou « Erreur lors de la création du projet. »

**Limites :**
- L'outil ne vérifie pas si le numéro de projet existe déjà.
- La création se fait en plusieurs enregistrements successifs : un échec en cours de route peut laisser un projet incomplet.

#### Liens
- Les DOP viennent de « Gestion Équipe ».
- Le projet créé apparaît dans tous les écrans par projet, pour les personnes de son équipe et pour les administrateurs.

### 8.4 Gestion de l'équipe (« Gestion Équipe »)

#### À quoi il sert
Cet écran d'administration gère l'annuaire, le registre des DOP, et le renommage ou la renumérotation d'un projet. Il est réservé aux administrateurs. L'écran ne vérifie pas lui-même le statut d'administrateur : la réserve vient de l'organisation des pages.

#### Ce qu'on voit
L'écran a trois blocs, de haut en bas :
1. « Modification d'un projet » ;
2. « Attribution DOP projet » ;
3. le bouton « Ajouter un membre » et la table des membres.

La table des membres est groupée par « Service : … » puis par « Rôle : … » (« Non renseigné » si vide). Des flèches ▶/▼ plient et déplient les groupes. Les colonnes sont « Prénom », « Nom », « Email », « IdTrefle », et une dernière colonne qui affiche « Externe ».

#### Ce qu'on peut faire
**Gérer les membres :**
- Un clic sélectionne une ligne.
- Le clic droit propose « Ajouter un membre », et aussi « Modifier » et « Supprimer » sur une ligne de membre.
- Les fenêtres « Ajouter un nouveau membre » et « Modifier le membre » contiennent :
  - « Prénom: », « Nom: », « Email: » ;
  - « Service: » (« Structure » ou « Topographie » seulement) ;
  - « Role: » (« Projeteur » ou « Ingénieur ») ;
  - « IdTrefle: » et la case « Externe ».

  Les cinq premiers champs sont obligatoires. Les boutons sont « Ajouter » (ou « Enregistrer ») et « Annuler ».
- La suppression demande une confirmation : « Supprimer Prénom Nom ? »

**Gérer les DOP :**
- Pour attribuer une DOP : choisir un projet (affiché « Nom (numéro) - DOP X » ou « - Commun »), puis une DOP (« Commun », « DOP 1 »…), puis « Appliquer ».
- « DOP disponibles » liste le registre.
- Le champ « Ajouter une DOP » (exemple « Ex. 6 ») et son bouton « Ajouter » enrichissent le registre ; la touche Entrée fonctionne aussi.
- Aucune DOP ne peut être retirée du registre.

**Modifier un projet :**
1. Choisir le « Projet » (« numéro - nom »), puis corriger « Nom du projet » et/ou « Numéro du projet ».
2. Cliquer sur « Prévisualiser les modifications ». Pendant l'analyse, le bouton affiche « Analyse en cours... ».
3. La fenêtre « Confirmer la modification du projet » s'ouvre. Elle montre :
   - l'ancien et le nouveau nom et numéro ;
   - « N ligne(s) seront modifiées. » ;
   - un tableau « Table / Lignes modifiées » (avec les noms techniques des tableaux) ;
   - une note précisant que les colonnes de référence et les formules sont laissées à Grist.
4. Choisir « Appliquer » ou « Annuler » (Échap annule aussi).

#### Règles automatiques
**Membres :**
- L'e-mail est enregistré en minuscules, et le nom complet est composé automatiquement.
- Le formulaire ne coche ni « Moi » ni « Admin » : il faut les cocher directement dans l'annuaire.

**DOP :**
- Un registre vide est initialisé de « DOP 1 » à « DOP 5 ».
- Si l'utilisateur tape le préfixe « DOP », il est retiré.

**Renommage et renumérotation d'un projet :**
- Un nouveau nom est reporté dans le planning, les données d'entrée, la liste de plans, le planning travaux et les envois.
- Un nouveau numéro est reporté dans le budget, l'équipe du projet, la charge prévisionnelle et le pointage.
- Toute retouche du nom ou du numéro annule l'aperçu.
- Au moment d'appliquer, l'aperçu est recalculé. S'il diffère de celui affiché, rien n'est enregistré.
- Dans les autres écrans, le projet sélectionné suit le renommage.
- Les ajouts manuels et les responsables, inscrits dans l'annuaire avec le numéro du projet, ne sont pas mis à jour (à vérifier).

**Affichage :** la table se rafraîchit seule et garde sa position de défilement.

#### Refus et messages
**Membres :**
- « Impossible d'enregistrer ce membre : l'email existe deja pour … » (même message pour l'IdTrefle, ou pour les deux) ;
- des erreurs en cas d'échec de l'ajout, de la modification ou de la suppression.

**DOP :**
- « Saisis une DOP a ajouter. »
- « DOP X existe deja. »
- « DOP X ajoutee au referentiel. »
- « Selectionne un projet avant appliquer. »

**Modification d'un projet :** « Modification impossible : … », avec l'une des raisons suivantes :
- « Aucune modification à prévisualiser. » ;
- le nom ou le numéro est obligatoire ;
- « Le nom "X" est déjà utilisé par un autre projet. » (de même pour le numéro) ;
- « Le nom actuel "X" est partagé par plusieurs projets. La propagation automatique est bloquée. » (de même pour le numéro) ;
- le nom ou le numéro actuel est vide.

Puis, selon le cas :
- « Aperçu prêt : N ligne(s) à modifier. »
- « Les données liées ont changé depuis l'aperçu. Relance la prévisualisation. »
- « Projet mis à jour : N ligne(s) modifiée(s). »

#### Liens
- L'annuaire réglé ici sert partout : reconnaissance de la personne, droits, congés, création de projet, taux d'occupation.
- Les DOP servent à la création de projet et aux filtres DOP.

### 8.5 Affectations aux projets (« Affectations projets »)

#### À quoi il sert
Cet écran est réservé aux administrateurs (surtitre « Administration Grist »). Il sert à donner ou retirer l'accès à un projet, et à nommer les responsables de projet. Son texte d'introduction rappelle les droits par service, et précise que « Le suivi des dépenses est réservé aux administrateurs et aux responsables nommés ici. »

#### Ce qu'on voit
**Pastille d'état**, en haut à droite : « Chargement… », puis « Administrateur » (verte) ou « Bloqué » (rouge).

**Panneau « Choisir un projet » :**
- un champ « Rechercher » (« Numéro ou nom du projet ») ;
- un compteur (le total, ou « x/y » pendant une recherche) ;
- la liste « Projet » (« numéro — nom ») ;
- une fiche avec le numéro, le nom et « Autres libellés : … ».

**Bloc « Personnes affectées » :**
- un compteur et la phrase « N personne(s) reconnue(s) pour {numéro}. » ;
- une ligne par personne, classée par service, rôle et nom, avec :
  - le nom, et les e-mails ou « Adresse e-mail non renseignée » ;
  - le service, en pastille verte ;
  - le rattachement : « Gestion du projet » (bleu) et/ou « Ajout manuel » (violet), avec le ou les rôles ;
  - la cellule « Responsable » (détail ci-dessous) ;
  - la cellule de gestion (boutons de retrait).

**Cellule « Responsable » :**
- « Admin » pour un administrateur (toutes ses lignes d'annuaire sont cochées « Admin ») ;
- « — » pour une personne qui n'est pas ingénieur, avec l'infobulle « Seuls les ingénieurs peuvent être responsables. » ;
- « ★ Responsable » (jaune) si la personne est responsable ;
- les boutons « Nommer responsable » ou « Retirer comme responsable », pour un ingénieur du même service que l'administrateur ;
- sinon, la mention « Géré par son service ».

**Panneau dépliable « N affectation(s) à vérifier dans la gestion du projet »** (fond jaune). Il liste les noms de l'équipe du projet qui ne sont pas reconnus (« Aucun profil utilisateur correspondant. ») ou qui sont ambigus (« Nom ambigu — candidats : … »).

#### Ce qu'on peut faire
**« Ajouter des personnes » :**
- une recherche « Nom, service ou email » ;
- la liste « Personnes disponibles », sans les personnes déjà affectées, présentées « Service · Rôle — Nom ». On en sélectionne plusieurs avec Ctrl ou Cmd ;
- les personnes sans service sont visibles mais grisées ;
- une aide résume : « X personne(s) disponible(s) · Y sélectionnée(s) · Z visible(s) mais non sélectionnable(s) sans service » ;
- le bouton « Ajouter au projet ».

**Retirer une personne :**
- bouton « Retirer », ou « Retirer l'ajout manuel » si la personne est aussi dans l'équipe du projet ;
- une personne présente uniquement dans l'équipe du projet affiche « Géré dans la gestion du projet », sans bouton.

**Nommer ou retirer un responsable :** en un clic, sans confirmation.

#### Règles automatiques
- Un ajout vaut pour toutes les lignes d'annuaire de la personne, sous tous les libellés du projet.
- L'écran ne supprime jamais une personne de l'équipe du projet. Retirer un ajout manuel laisse donc l'accès si la personne figure encore dans l'équipe.
- Un retrait qui coupe l'accès retire aussi le statut de responsable.
- Un administrateur ne peut nommer responsables que les ingénieurs non administrateurs de son propre service, déjà affectés au projet. Un administrateur sans service ne peut nommer personne.
- Les autres écrans du même navigateur recalculent les droits aussitôt.
- L'écran se rafraîchit au retour, et quand l'annuaire, les projets ou l'équipe du projet changent ailleurs.

#### Refus et messages
**Confirmations de retrait :**
- « Retirer {nom} du projet {numéro} ? »
- « {nom} restera rattaché(e) depuis la gestion du projet. Retirer seulement l'ajout manuel ? »
- avec, si la personne était responsable : « Il ou elle ne sera plus responsable de ce projet. »

**Pendant l'action :** « Enregistrement… », « Révocation… »

**Succès :**
- « N personne(s) ajoutée(s). »
- « Affectation retirée. »
- « Ajout manuel retiré. Le rattachement depuis la gestion du projet reste actif. »
- « {Nom} est responsable du projet {numéro}. »
- « {Nom} n'est plus responsable du projet {numéro}. »

**Refus et échecs :**
- « Sélectionne au moins une personne. »
- « Ces personnes sont déjà affectées. »
- « Tu ne peux nommer que les ingénieurs de ton service. »
- « L'ajout a échoué. Réessaie ou contacte un administrateur. »

**Panneau « Configuration requise »**, qui bloque l'écran, avec l'un de ces messages :
- « La configuration des affectations manuelles est incomplète. Contacte un administrateur Grist. »
- « Votre profil utilisateur n'a pas pu être identifié. »
- « Ce widget est réservé aux administrateurs. »
- « Aucun projet exploitable n'a été trouvé. »
- « Les données n'ont pas pu être chargées. Réessaie ou contacte un administrateur. »

Si la colonne des responsables n'existe pas encore, un bandeau indique comment la créer ; le reste de l'écran fonctionne.

#### Liens
- Les affectations décident des projets visibles dans tous les écrans par projet.
- Les responsables nommés ici ont accès au suivi des dépenses.

### 8.6 Fonctions présentes mais désactivées
- « Gestion Utilisateurs » : l'affichage des personnes présentes dans la charge mais absentes de l'annuaire existe, mais il n'est plus alimenté et n'apparaît jamais.
- « Gestion Équipe » : des boutons « Modifier » / « Supprimer » dans une barre d'outils sont prévus mais absents de l'écran. Seul le clic droit propose ces actions.

## 9. Ce qui circule entre les écrans

Ce tableau récapitule les automatismes. Une information est saisie une seule fois ; l'outil la reporte là où elle sert.

| Quand l'utilisateur… | … l'outil fait automatiquement |
|---|---|
| crée un projet (« Créer un nouveau projet ») | Il crée le projet, son budget et son équipe (ce qui ouvre l'accès), les documents dans la liste de plans et dans le planning, et une donnée d'entrée « EN ATTENTE » par document et par émetteur. |
| crée des documents (« Références projet » ou « Liste de plans ») | Il ajoute chaque document dans la liste de plans, dans le planning, et dans les données d'entrée (une ligne « EN ATTENTE » par émetteur coché). |
| saisit ou efface une date de diffusion (« Liste de plans ») | Il recalcule l'indice atteint, le pourcentage de réalisation, la date de réalisation et le retard du document dans le planning. Le Bordereau propose ensuite le nouvel indice. |
| modifie une durée ou déplace un document (« Planning Projet ») | Il recale les dates du document, et décale d'autant les dates limites de ses données d'entrée. |
| relie une tâche du planning travaux à un document (glisser depuis « MS Project ») | Il reprend le démarrage des travaux et en déduit les dates de diffusion et la date limite. Les dates limites des données d'entrée suivent. |
| importe un nouveau planning travaux, ou change un début de tâche (« MS Project ») | Il applique la même règle à tous les documents reliés. Les liens dont la tâche n'existe plus sont retirés ; les documents gardent alors leurs dates. |
| renomme ou supprime une zone | Il reporte le changement dans le planning, la liste de plans et les données d'entrée, pour son propre service. Il refuse si un autre service a des données dans cette zone. |
| change le type d'un document (« Liste de plans ») | Il reporte le nouveau type dans les données d'entrée, le planning et la liste des types du projet. |
| renomme ou renumérote un projet (« Gestion Équipe ») | Il reporte le nouveau nom ou numéro partout, après un aperçu obligatoire. |
| lie un étage Synthèse à un coffrage (« Lien Structure ») | Il reprend la date « 0 Prev » du coffrage pour le début de l'étage, si l'étage n'a pas encore de date. Ensuite, il signale « à mettre à jour » quand les deux ne correspondent plus. |
| modifie le planning Structure | Il recalcule la limite de la tâche contrôlée de chaque étage Synthèse lié, et les alertes de la vue Global. |
| pose une absence (« Congés et absences ») | Il réduit les jours disponibles de la personne dans les plans de charge et dans « Gestion Utilisateurs ». |
| saisit une charge prévisionnelle | Il calcule les dépenses prévues (jours × taux), la synthèse de l'équipe, le taux d'occupation et les surcharges. |
| ajoute ou retire une personne d'un projet, ou nomme un responsable (« Affectations projets ») | Il ouvre ou ferme l'accès au projet dans tous les écrans, et ouvre ou ferme l'accès à « Gestion des dépenses ». |
| choisit un projet ou un service dans un écran | Il propose le même choix dans les autres écrans ouverts sur le poste. |

### Points d'attention de l'existant, utiles pour les ajouts
- **Droits.** Les règles d'accès (projets visibles, modification limitée à son service, lecture seule ailleurs) sont appliquées par les écrans. Seul l'écran des congés est aussi protégé par Grist lui-même.
- **Personne reconnue.** Une personne n'est reconnue que si elle se connecte avec l'adresse e-mail exacte de sa ligne d'annuaire, et si la case « Moi » de cette ligne est cochée.
- **Mise à jour entre postes.** Les changements faits par un collègue apparaissent sans recharger, sauf certains, qui n'apparaissent qu'au retour sur l'écran.
- **Désactivé ou retiré.** Plusieurs écrans contiennent des fonctions désactivées ou retirées (listées à la fin de chaque chapitre). Elles ne sont pas disponibles.
- **Écrans anciens.** D'anciens écrans existent encore mais ne sont plus suivis (par exemple « Gestion Previsionnelle »). Ne les prends pas comme base.

## 10. Ce que je veux ajouter

[À compléter : décrire ici chaque ajout souhaité, l'écran concerné, ce que l'utilisateur doit pouvoir faire, et pour qui.]

