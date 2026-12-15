// Fenêtre « Lier armatures » du planning Structure : chaque armature est rattachée à un
// coffrage par le numéro de groupe (colonne Groupe), lu dans sa zone — même zone, même numéro.
// Ce module lit les lignes Planning_Projet d'un projet, retrouve les liens existants, propose
// un coffrage pour les armatures qui n'en ont pas (d'après le niveau écrit dans les noms :
// R+1, R01, 1er ETAGE, SS1, S01, RDC bas…) et prépare les écritures Grist. Les règles
// d'écriture sont celles du glisser d'une armature sur un coffrage dans la frise
// (gristService.updatePlanningGroupZoneFromPlanningDrop). Module pur, sans DOM ni Grist.

const DEFAULT_COLUMNS = Object.freeze({
  id: "id",
  projectLink: "NomProjet",
  id2: "ID2",
  taches: "Taches",
  groupe: "Groupe",
  zone: "Zone",
  typeDoc: "Type_doc",
  lignePlanning: "Ligne_planning",
  demarragesTravaux: "Demarrages_travaux",
});

export const NO_ZONE_LABEL = "Sans zone";

// Pourquoi aucun coffrage n'est proposé (affiché à côté de l'armature).
export const NO_FORMWORK_REASONS = Object.freeze({
  noFormwork: "aucun coffrage dans la zone",
  noLevel: "niveau introuvable dans le nom",
  manyLevels: "plusieurs niveaux dans le nom",
  several: "plusieurs coffrages possibles",
});

// Mots qui ne disent rien de l'ouvrage : retirés avant de comparer deux noms.
const NAME_STOPWORDS = new Set([
  "ARM", "ARMA", "ARMATURE", "ARMATURES", "COF", "COFFRAGE", "COFFRAGES", "PLAN", "PLANS",
  "D", "DE", "DES", "DU", "LA", "LE", "LES", "L", "ET", "A", "AU", "AUX",
]);

// Mots des ouvrages de fondation (le coffrage « Fondations » les porte).
const FOUNDATION_WORDS = new Set([
  "FON", "FONDATION", "FONDATIONS", "LONGRINE", "LONGRINES", "SEMELLE", "SEMELLES",
  "RADIER", "RADIERS", "PIEUX", "MICROPIEUX", "RSO",
]);

function toText(value) {
  return value == null ? "" : String(value).trim();
}

// Majuscules sans accents ; tout ce qui n'est ni lettre, ni chiffre, ni « + » sépare les mots
// (le « _ » des noms de fichier aussi : « Z01_R01 » donne « Z01 R01 »).
function tokensOf(text) {
  return toText(text)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9+]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function ordinalOf(token) {
  const match = /^(\d{1,2})(ER|ERE|EME|E|IEME)$/.exec(token);
  return match ? Number(match[1]) : null;
}

function floorLevel(number) {
  return number === 0 ? "RDC" : `E${number}`;
}

// Le niveau, le côté du plancher (PH haut, PB bas) et les mots de fondation d'un nom.
// Niveaux : RDC, RDCB (RDC bas), RDCH (RDC haut), RDJ, E1… (R+1…), B1… (SS1…).
export function readName(text) {
  const tokens = tokensOf(text);
  const levels = [];
  let side = "";
  let foundation = false;
  const addLevel = (level) => {
    if (!levels.includes(level)) levels.push(level);
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const next = tokens[index + 1] || "";
    const afterNext = tokens[index + 2] || "";
    let match;

    if (FOUNDATION_WORDS.has(token)) foundation = true;

    if (token === "PH" || token === "PHT") side = side || "PH";
    else if (token === "PB" || token === "PBAS") side = side || "PB";
    else if (token === "PLANCHER" && next === "HAUT") side = side || "PH";
    else if (token === "PLANCHER" && next === "BAS") side = side || "PB";
    else if ((token === "DALLE" || token === "DALLES") && (next === "BASSE" || next === "BASSES")) side = side || "PB";
    else if (token === "DALLAGE") side = side || "PB";

    if ((match = /^R\+(\d{1,2})$/.exec(token))) {
      addLevel(floorLevel(Number(match[1])));
    } else if (token === "R" && (match = /^\+(\d{1,2})$/.exec(next))) {
      addLevel(floorLevel(Number(match[1])));
      index += 1;
    } else if ((match = /^R0?(\d{1,2})$/.exec(token))) {
      addLevel(floorLevel(Number(match[1])));
    } else if ((match = /^SS(\d)$/.exec(token)) || (match = /^S0?(\d)$/.exec(token))) {
      addLevel(`B${Number(match[1])}`);
    } else if (token === "RDCB" || token === "RDB") {
      addLevel("RDCB");
    } else if (token === "RDCH" || token === "RDH") {
      addLevel("RDCH");
    } else if (token === "RDC") {
      if (next === "BAS") addLevel("RDCB");
      else if (next === "HAUT") {
        addLevel("RDCH");
        // « RDC Haut et Bas » : les deux.
        if (afterNext === "ET" && tokens[index + 3] === "BAS") addLevel("RDCB");
      } else addLevel("RDC");
    } else if (token === "REZ" && next === "DE" && afterNext === "CHAUSSEE") {
      addLevel("RDC");
    } else if (token === "RDJ" || (token === "REZ" && next === "DE" && afterNext === "JARDIN")) {
      addLevel("RDJ");
    } else if (ordinalOf(token) != null && next === "ETAGE") {
      addLevel(`E${ordinalOf(token)}`);
    } else if (ordinalOf(token) != null && next === "SOUS" && afterNext === "SOL") {
      addLevel(`B${ordinalOf(token)}`);
    } else if (token === "SOUS" && next === "SOL" && /^\d$/.test(afterNext)) {
      addLevel(`B${Number(afterNext)}`);
    }
  }

  return { levels, side, foundation };
}

// Le nom sans les mots qui ne disent rien de l'ouvrage, les numéros sans zéro de tête :
// « GRUE ARM » et « GRUE - COFFRAGE » donnent « GRUE », « Escalier 01 » « ESCALIER 1 ».
export function coreName(text) {
  return tokensOf(text)
    .filter((token) => !NAME_STOPWORDS.has(token))
    .map((token) => (/^\d+$/.test(token) ? String(Number(token)) : token))
    .join(" ");
}

export function levelLabel(level) {
  if (level === "RDCB") return "RDC bas";
  if (level === "RDCH") return "RDC haut";
  if (/^E\d+$/.test(level)) return `R+${level.slice(1)}`;
  if (/^B\d+$/.test(level)) return `SS${level.slice(1)}`;
  return level;
}

function hasSingleLevel(info, level) {
  return info.levels.length === 1 && info.levels[0] === level;
}

// Côté du plancher : celui de l'armature s'il existe parmi les coffrages ; sinon, une armature
// sans côté (ou de plancher bas sans coffrage bas) va sur le plancher haut du niveau.
function pickSide(pool, armature) {
  if (pool.length <= 1) return pool;
  if (armature.side) {
    const same = pool.filter((item) => item.info.side === armature.side);
    if (same.length) return same;
  }
  const notLow = pool.filter((item) => item.info.side !== "PB");
  return notLow.length ? notLow : pool;
}

function found(item, reason) {
  return { formworkId: item.id, reason };
}

function missing(reason) {
  return { formworkId: null, reason };
}

// Le coffrage qui ressemble à l'armature, parmi ceux de sa zone ({ id, name }). Rien n'est
// proposé quand ce n'est pas sûr : la raison est rendue à la place.
export function proposeFormwork(armature, formworks = []) {
  if (!formworks.length) return missing(NO_FORMWORK_REASONS.noFormwork);
  const name = armature?.name ?? "";
  const core = coreName(name);
  const items = formworks.map((formwork) => ({
    id: formwork.id,
    core: coreName(formwork.name),
    info: readName(formwork.name),
  }));

  // 1. Même nom, aux mots « ARM », « COF »… près.
  if (core) {
    const same = items.filter((item) => item.core === core);
    if (same.length === 1) return found(same[0], "même nom");
  }

  const info = readName(name);
  // 2. Le niveau.
  if (info.levels.length > 1) return missing(NO_FORMWORK_REASONS.manyLevels);
  if (info.levels.length === 1) {
    const level = info.levels[0];
    let pool = items.filter((item) => hasSingleLevel(item.info, level));
    if (!pool.length && (level === "RDCB" || level === "RDCH")) {
      pool = items.filter((item) => hasSingleLevel(item.info, "RDC"));
    }
    if (!pool.length) return missing(`aucun coffrage ${levelLabel(level)} dans la zone`);
    pool = pickSide(pool, info);
    if (pool.length > 1 && !info.foundation) {
      const notFoundation = pool.filter((item) => !item.info.foundation);
      if (notFoundation.length) pool = notFoundation;
    }
    if (pool.length === 1) return found(pool[0], `niveau ${levelLabel(level)}`);
    return missing(NO_FORMWORK_REASONS.several);
  }

  // 3. Sans niveau : le coffrage dont tout le nom se retrouve dans celui de l'armature (le plus
  // complet s'il y en a plusieurs), puis les fondations, puis le plancher bas.
  const armatureWords = new Set(core.split(" ").filter(Boolean));
  const contained = items
    .map((item) => ({ item, words: item.core.split(" ").filter(Boolean) }))
    .filter(({ words }) => words.length && words.every((word) => armatureWords.has(word)));
  if (contained.length) {
    const longest = Math.max(...contained.map(({ words }) => words.length));
    const best = contained.filter(({ words }) => words.length === longest);
    if (best.length === 1) return found(best[0].item, "nom du coffrage dans celui de l'armature");
  }
  if (info.foundation) {
    let pool = items.filter((item) => item.info.foundation);
    if (pool.length > 1) {
      const withoutLevel = pool.filter((item) => !item.info.levels.length);
      if (withoutLevel.length) pool = withoutLevel;
    }
    if (pool.length === 1) return found(pool[0], "fondations");
    if (pool.length > 1) return missing(NO_FORMWORK_REASONS.several);
  }
  if (info.side === "PB") {
    const pool = items.filter((item) => item.info.side === "PB");
    if (pool.length === 1) return found(pool[0], "plancher bas");
    if (pool.length > 1) return missing(NO_FORMWORK_REASONS.several);
  }
  return missing(NO_FORMWORK_REASONS.noLevel);
}

// ---------------------------------------------------------------------------------------------
// Lignes Grist
// ---------------------------------------------------------------------------------------------

function columnsOf(columns = {}) {
  return { ...DEFAULT_COLUMNS, ...columns };
}

function isFormworkType(value) {
  return toText(value).toUpperCase().includes("COFFRAGE");
}

function isArmatureType(value) {
  return toText(value).toUpperCase().includes("ARMATURES");
}

// Zone telle qu'enregistrée (« Sans zone » = vide) et sa clé de comparaison.
function storedZone(value) {
  const text = toText(value);
  return text.toLocaleLowerCase("fr") === NO_ZONE_LABEL.toLocaleLowerCase("fr") ? "" : text;
}

function zoneKeyOf(value) {
  return storedZone(value).toLocaleLowerCase("fr");
}

function hasMsLine(value) {
  const text = toText(value);
  if (!text) return false;
  const number = Number(text);
  return Number.isFinite(number) ? number !== 0 : true;
}

function rowIdOf(row, col) {
  const id = Number(row?.[col.id]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

function compareNumbers(a, b) {
  return collator.compare(a.number, b.number) || collator.compare(a.name, b.name) || a.id - b.id;
}

// Armatures et coffrages du projet, par zone ; le coffrage de chaque armature (même zone, même
// numéro de groupe, comparés sans la casse), et la ligne MS Project de chaque coffrage.
export function buildArmatureLinkModel(rows = [], { projectName = "", columns } = {}) {
  const col = columnsOf(columns);
  const project = toText(projectName);
  const zones = new Map();
  const armatures = new Map();
  const formworks = new Map();

  const zoneFor = (zoneValue) => {
    const key = zoneKeyOf(zoneValue);
    if (!zones.has(key)) {
      zones.set(key, { key, label: storedZone(zoneValue) || NO_ZONE_LABEL, armatures: [], formworks: [] });
    }
    return zones.get(key);
  };

  for (const row of rows || []) {
    const id = rowIdOf(row, col);
    if (id == null || toText(row?.[col.projectLink]) !== project) continue;
    const typeDoc = row?.[col.typeDoc];
    const isFormwork = isFormworkType(typeDoc);
    if (!isFormwork && !isArmatureType(typeDoc)) continue;
    const zone = zoneFor(row?.[col.zone]);
    const item = {
      id,
      number: toText(row?.[col.id2]),
      name: toText(row?.[col.taches]),
      zoneKey: zone.key,
      zoneLabel: zone.label,
      group: toText(row?.[col.groupe]),
    };
    if (isFormwork) {
      item.label = [item.number, item.name].filter(Boolean).join(" — ");
      item.msLine = hasMsLine(row?.[col.lignePlanning]) ? toText(row?.[col.lignePlanning]) : "";
      item.armatureIds = [];
      zone.formworks.push(item);
      formworks.set(id, item);
    } else {
      item.linkedFormworkId = null;
      zone.armatures.push(item);
      armatures.set(id, item);
    }
  }

  for (const zone of zones.values()) {
    zone.armatures.sort(compareNumbers);
    zone.formworks.sort(compareNumbers);
    const byGroup = new Map();
    zone.formworks.forEach((formwork) => {
      const key = formwork.group.toLocaleLowerCase("fr");
      if (key && !byGroup.has(key)) byGroup.set(key, formwork);
    });
    zone.armatures.forEach((armature) => {
      const formwork = armature.group ? byGroup.get(armature.group.toLocaleLowerCase("fr")) : null;
      if (!formwork) return;
      armature.linkedFormworkId = formwork.id;
      formwork.armatureIds.push(armature.id);
    });
  }

  const orderedZones = [...zones.values()].sort((a, b) => {
    if (!a.key !== !b.key) return a.key ? -1 : 1;
    return collator.compare(a.label, b.label);
  });
  return { zones: orderedZones, armatures, formworks };
}

// Propositions pour les armatures sans coffrage (jamais pour un lien existant) ; pour celles où
// rien n'est sûr, la raison.
export function proposeLinks(model) {
  const proposals = new Map();
  const misses = new Map();
  for (const zone of model?.zones || []) {
    for (const armature of zone.armatures) {
      if (armature.linkedFormworkId != null) continue;
      const result = proposeFormwork(armature, zone.formworks);
      if (result.formworkId != null) proposals.set(armature.id, result);
      else misses.set(armature.id, result.reason);
    }
  }
  return { proposals, misses };
}

// ---------------------------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------------------------

function sameProject(a, b) {
  const left = toText(a);
  const right = toText(b);
  return !left || !right || left === right;
}

// Premier numéro de groupe libre dans la zone du projet, toutes lignes confondues (comme
// gristService.getNextAvailableGroupValue).
function nextFreeGroup(rows, col, { zoneKey, project, excludeIds }) {
  const used = new Set();
  rows.forEach((row) => {
    if (excludeIds.has(rowIdOf(row, col))) return;
    if (zoneKeyOf(row?.[col.zone]) !== zoneKey) return;
    if (!sameProject(row?.[col.projectLink], project)) return;
    const number = Number(toText(row?.[col.groupe]));
    if (Number.isInteger(number) && number > 0) used.add(number);
  });
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return String(candidate);
}

// Les écritures d'une série de liens { armatureId, formworkId } (formworkId null : retirer le
// lien). Mêmes règles que le glisser d'une armature sur un coffrage dans la frise :
// - l'armature prend le groupe du coffrage, et sa zone s'il est dans une autre ;
// - un coffrage sans groupe reçoit le premier numéro libre de sa zone ;
// - les coffrages du groupe perdent leur ligne MS Project et leur date de démarrage : ils suivent
//   désormais leurs armatures ;
// - retirer le lien vide le groupe de l'armature.
// Les changements s'enchaînent sur une copie des lignes : une seule mise à jour par ligne,
// seulement pour les valeurs qui changent. Renvoie aussi les changements de zone (pour la
// liste de plans et les données d'entrée).
export function buildArmatureLinkActions(rows = [], changes = [], { tableName = "Planning_Projet", columns } = {}) {
  const col = columnsOf(columns);
  const original = new Map();
  const working = [];
  for (const row of rows || []) {
    const id = rowIdOf(row, col);
    if (id == null) continue;
    original.set(id, row);
    working.push({ ...row });
  }
  const workingById = new Map(working.map((row) => [rowIdOf(row, col), row]));
  const zoneChanges = [];

  for (const change of changes || []) {
    const armature = workingById.get(Number(change?.armatureId));
    if (!armature || !isArmatureType(armature[col.typeDoc])) continue;

    if (change.formworkId == null || change.formworkId === "") {
      armature[col.groupe] = "";
      continue;
    }

    const formwork = workingById.get(Number(change.formworkId));
    if (!formwork || !isFormworkType(formwork[col.typeDoc])) continue;

    const targetZone = storedZone(formwork[col.zone]);
    const zoneKey = zoneKeyOf(targetZone);
    const project = toText(formwork[col.projectLink]) || toText(armature[col.projectLink]);
    let group = toText(formwork[col.groupe]);
    if (!group) {
      group = nextFreeGroup(working, col, {
        zoneKey,
        project,
        excludeIds: new Set([rowIdOf(armature, col), rowIdOf(formwork, col)]),
      });
      formwork[col.groupe] = group;
    }

    armature[col.groupe] = group;
    const sourceZone = storedZone(armature[col.zone]);
    if (sourceZone !== targetZone) {
      armature[col.zone] = targetZone;
      zoneChanges.push({
        projectName: toText(armature[col.projectLink]),
        numeroDocument: toText(armature[col.id2]),
        typeDocument: toText(armature[col.typeDoc]),
        designation: toText(armature[col.taches]),
        sourceZone,
        targetZone,
      });
    }

    working.forEach((row) => {
      if (!isFormworkType(row[col.typeDoc])) return;
      if (zoneKeyOf(row[col.zone]) !== zoneKey) return;
      if (toText(row[col.groupe]) !== group) return;
      if (!sameProject(row[col.projectLink], project)) return;
      if (hasMsLine(row[col.lignePlanning])) row[col.lignePlanning] = null;
      if (toText(row[col.demarragesTravaux])) row[col.demarragesTravaux] = null;
    });
  }

  const watched = [col.groupe, col.zone, col.lignePlanning, col.demarragesTravaux];
  const actions = [];
  working.forEach((row) => {
    const id = rowIdOf(row, col);
    const before = original.get(id);
    const fields = {};
    watched.forEach((column) => {
      // Valeurs comparées en texte : null, "" et une colonne absente sont la même valeur vide.
      if (toText(row[column]) !== toText(before?.[column])) fields[column] = row[column];
    });
    if (Object.keys(fields).length) actions.push(["UpdateRecord", tableName, id, fields]);
  });

  return { actions, zoneChanges };
}
