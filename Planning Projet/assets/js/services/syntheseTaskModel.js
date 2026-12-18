// Modèle du tableau de tâches de la vue Synthese (Planning Projet).
// Module pur, sans DOM ni Grist : reconnaissance des lignes-tâches, dates en jours
// ouvrés, règles de saisie, récapitulatif des zones et modèle de lignes — la liste
// ordonnée des lignes visibles, partagée entre le tableau et le Gantt.
import {
  countWorkingDays,
  endAfterWorkingDays,
  formatDays,
  formatTaskDate,
  isWorkingDay,
  parseGristDate,
  toIsoDate,
} from "./syntheseTasks.js";
import {
  computeLinkedDates,
  nextWorkingDay,
  parseLink,
  previousWorkingDay,
  startBeforeWorkingDays,
} from "./syntheseLinks.js";

// Recalage sur les jours ouvrés : défini avec les liens, exporté ici comme avant.
export { nextWorkingDay, previousWorkingDay };

export const PLANNING_TABLE = "Planning_Projet";

export const TASK_COLUMNS = Object.freeze({
  id: "id",
  project: "NomProjet",
  name: "Taches",
  typeDoc: "Type_doc",
  id2: "ID2",
  zone: "Zone",
  group: "Groupe",
  floor: "Etage",
  start: "Diff_coffrage",
  end: "Diff_armature",
  duration: "Duree_1",
  indice: "Indice",
  service: "Service",
  nature: "Nature",
  parent: "Parent",
  link: "Lien",
  structureLink: "Lien_Structure",
  formworkCheck: "Controle_Coffrage",
  order: "Ordre",
});

// Colonnes écrites par la synchronisation du planning (hors TASK_COLUMNS : ce ne sont pas des champs saisis ici).
const REALISE_COLUMN = "Realise";
const DATE_REALISE_COLUMN = "Date_Realise";

export const NEW_TASK_NAME = "Nouvelle tâche";
// « Ajouter une réunion » (clic droit) : la réunion du modèle d'étage, ligne bleue (Nature Reunion).
export const NEW_MEETING_NAME = "REUNION + DIFFUSION SYT";
export const NO_ZONE_KEY = "";
export const NO_ZONE_LABEL = "Sans zone";
export const MAX_TASK_NAME_LENGTH = 200;
export const MAX_DURATION_DAYS = 9999;

// Bornes des dates saisies : au-delà, une faute de frappe (an 9999…) ferait compter des
// millions de jours ouvrés à chaque dessin.
export const MIN_TASK_YEAR = 2000;
export const MAX_TASK_YEAR = 2100;

// N° (ID2) et Indice d'une tâche : texte libre, court.
export const MAX_CODE_LENGTH = 50;

// Colonne Nature : ce que la ligne représente dans un étage. Valeurs écrites par le widget ;
// lecture sans accents ni casse (« Réunion » = « reunion »).
export const NATURES = Object.freeze({
  cycle: "Cycle",
  subgroup: "Sous-groupe",
  meeting: "Reunion",
  kickoff: "Demarrage",
  signature: "Signature",
});
const NATURE_KEYS = new Set(["cycle", "sous-groupe", "reunion", "demarrage", "signature"]);
const GROUP_NATURE_KEYS = new Set(["cycle", "sous-groupe"]);

function toText(value) {
  return value == null ? "" : String(value).trim();
}

function plainKey(value) {
  return toText(value).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");
}

// Les mêmes textes (zone, étage, nature) reviennent sur toutes les lignes : la clé d'un texte n'est
// calculée qu'une fois. Mémoire bornée : vidée quand elle est pleine.
const MAX_KNOWN_KEYS = 5000;

function keyMemory(compute) {
  const known = new Map();
  return (value) => {
    const text = toText(value);
    const cached = known.get(text);
    if (cached !== undefined) return cached;
    if (known.size >= MAX_KNOWN_KEYS) known.clear();
    const key = compute(text);
    known.set(text, key);
    return key;
  };
}

const natureKeys = keyMemory((text) => {
  const key = plainKey(text).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return NATURE_KEYS.has(key) ? key : "";
});

export function natureKeyOf(value) {
  return natureKeys(value);
}

// Fin d'étage fixe : SIGNATURE PLANS SYNTHESE puis DEMARRAGE GO, les deux dernières lignes de leur
// étage, hors de tout cycle (leur Parent est ignoré). Reconnues par leur Nature ; une SIGNATURE des
// étages créés avant la Nature « Signature » l'est par son nom. Rang dans le bloc : 1, 2 ; 0 sinon.
const LEGACY_SIGNATURE_NAME = "signature plans synthese";
const FLOOR_END_RANKS = Object.freeze({ signature: 1, kickoff: 2 });

// Rôle d'une tâche d'étage dans la fin d'étage fixe : "signature", "kickoff", ou "".
export function floorEndOf(task) {
  if (task?.natureKey === "demarrage") return "kickoff";
  if (task?.natureKey === "signature") return "signature";
  const legacy = !task?.natureKey && plainKey(task?.name).replace(/[^a-z0-9]+/g, " ").trim() === LEGACY_SIGNATURE_NAME;
  return legacy ? "signature" : "";
}

function floorEndRank(item) {
  return item.kind === "task" ? FLOOR_END_RANKS[item.task.floorEnd] || 0 : 0;
}

// Place du bloc fixe dans le contenu d'un étage (`items`, dans l'ordre affiché) : l'indice de sa
// première ligne, ou la fin du contenu sans bloc (cycle, niveau zone). Une tâche ou un cycle ajouté
// ou déposé en fin d'étage va là, juste au-dessus de SIGNATURE.
export function floorEndStart(items = []) {
  const index = items.findIndex((item) => floorEndRank(item) > 0);
  return index < 0 ? items.length : index;
}

// Une SIGNATURE reconnue par son seul nom, renommée, ne le serait plus : avec les colonnes du modèle,
// la même écriture lui donne sa Nature et la sort du cycle qui la rangeait. Champs à ajouter, ou {}.
export function floorEndRenameFields(task) {
  if (task?.floorEnd !== "signature" || task.natureKey === "signature") return {};
  return { [TASK_COLUMNS.nature]: NATURES.signature, [TASK_COLUMNS.parent]: "" };
}

// Ligne du service Synthese (colonne Service, sans accents, casse ni espaces).
export function isSyntheseServiceRow(row) {
  return plainKey(row?.[TASK_COLUMNS.service]).replace(/[^a-z0-9]+/g, "") === "synthese";
}

function toDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function shiftDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function isSameDay(left, right) {
  if (!(left instanceof Date) || !(right instanceof Date)) return left == null && right == null;
  return left.getTime() === right.getTime();
}

// Clé de comparaison d'une zone : « ZONE 1A (BAT A3, A4) » = « zone-1a bat a3 a4 ».
// Même règle que le contexte partagé ; "" pour une zone vide ou « Sans zone ».
const zoneKeys = keyMemory((text) => {
  if (!text || text.toLocaleLowerCase("fr") === "sans zone") return NO_ZONE_KEY;
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("fr")
    .replace(/[^a-z0-9]+/g, "");
});

export function zoneKeyOf(value) {
  return zoneKeys(value);
}

// Clé de comparaison d'un étage dans sa zone : « PH RDB » = « ph-rdb » = « Ph Rdb ». Un signe
// placé devant un chiffre compte (« R+1 » au-dessus du sol, « R-1 » au-dessous) : « + » devient
// « p », « - », « – » ou « − » devient « m » ; le reste de la ponctuation disparaît.
const floorKeys = keyMemory((text) => text
  .normalize("NFD")
  .replace(/\p{M}/gu, "")
  .toLocaleLowerCase("fr")
  .replace(/\+\s*(?=\d)/g, "p")
  .replace(/[-–−]\s*(?=\d)/g, "m")
  .replace(/[^a-z0-9]+/g, ""));

export function floorKeyOf(value) {
  return floorKeys(value);
}

// Ligne propre à la vue Synthese : nommée, sans type de document. Un N° (ID2) ne fait un
// document que hors du service Synthese : une tâche Synthese garde son N° et son indice.
function isNamedPlainRow(row) {
  const id = Number(row?.[TASK_COLUMNS.id]);
  return Number.isInteger(id) && id > 0 &&
    Boolean(toText(row?.[TASK_COLUMNS.name])) &&
    !toText(row?.[TASK_COLUMNS.typeDoc]) &&
    (!toText(row?.[TASK_COLUMNS.id2]) || isSyntheseServiceRow(row));
}

// Colonne Etage : booléen Grist, ou le texte « true » si la colonne est du texte.
export function isFloorValue(value) {
  return value === true || toText(value).toLocaleLowerCase("fr") === "true";
}

// Un étage est une ligne Synthese marquée Etage ; un groupe (cycle ou sous-groupe), une ligne
// Synthese de Nature Cycle ou Sous-groupe ; une tâche, toute autre ligne Synthese.
export function isFloorRow(row) {
  return isNamedPlainRow(row) && isFloorValue(row?.[TASK_COLUMNS.floor]);
}

export function isGroupRow(row) {
  return isNamedPlainRow(row) && !isFloorValue(row?.[TASK_COLUMNS.floor]) &&
    GROUP_NATURE_KEYS.has(natureKeyOf(row?.[TASK_COLUMNS.nature]));
}

export function isTaskRow(row) {
  return isNamedPlainRow(row) && !isFloorValue(row?.[TASK_COLUMNS.floor]) && !isGroupRow(row);
}

// Tâches, étages et groupes : le planning Structure et son recalcul les ignorent.
export function isSyntheseRow(row) {
  return isNamedPlainRow(row);
}

function isStoredMilestone(value) {
  return value !== "" && value != null && Number(value) === 0;
}

// Colonne Parent : id (texte) du cycle ou du sous-groupe qui contient la ligne.
function readParentId(row) {
  const id = Number(toText(row?.[TASK_COLUMNS.parent]));
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Durée prévue d'une tâche sans dates : Duree_1 (0 = jalon prévu) ; vide ou illisible → null.
function readPlannedDays(value) {
  if (value == null || toText(value) === "") return null;
  const days = Number(value);
  return Number.isInteger(days) && days >= 0 && days <= MAX_DURATION_DAYS ? days : null;
}

// Colonne Ordre (texte ou nombre) : le rang d'une tâche ou d'un groupe dans son conteneur, lu
// comme un nombre (« 10 » vient après « 9 ») ; vide ou illisible → null.
export function readOrder(value) {
  const text = toText(value).replace(",", ".");
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

// Les dates font foi pour la Durée ; Duree_1 sert à reconnaître un jalon (0 jour) d'une
// tâche d'un jour, qui ont toutes deux Début = Fin, et donne la durée prévue d'une tâche
// sans dates (modèle d'étage).
export function readTask(row) {
  const id = Number(row?.[TASK_COLUMNS.id]);
  const zoneName = toText(row?.[TASK_COLUMNS.zone]);
  let start = parseGristDate(row?.[TASK_COLUMNS.start]);
  let end = parseGristDate(row?.[TASK_COLUMNS.end]);
  if (start && end && end < start) [start, end] = [end, start];
  const hasDates = Boolean(start && end);
  const isMilestone = hasDates && isSameDay(start, end) &&
    isStoredMilestone(row?.[TASK_COLUMNS.duration]);
  const link = parseLink(row?.[TASK_COLUMNS.link]);
  return {
    id,
    name: toText(row?.[TASK_COLUMNS.name]),
    zoneName,
    zoneKey: zoneKeyOf(zoneName),
    groupName: toText(row?.[TASK_COLUMNS.group]),
    floorKey: floorKeyOf(row?.[TASK_COLUMNS.group]),
    start,
    end,
    durationDays: hasDates
      ? (isMilestone ? 0 : countWorkingDays(start, end))
      : readPlannedDays(row?.[TASK_COLUMNS.duration]),
    isMilestone,
    natureKey: natureKeyOf(row?.[TASK_COLUMNS.nature]),
    parentId: readParentId(row),
    // Groupe effectif (cycle ou sous-groupe), posé par buildSections.
    groupRowId: null,
    link: link && link.predId !== id ? link : null,
    id2: toText(row?.[TASK_COLUMNS.id2]),
    indice: toText(row?.[TASK_COLUMNS.indice]),
    order: readOrder(row?.[TASK_COLUMNS.order]),
    // Tâche reliée à un document diffusé (écrite par la synchronisation du planning).
    done: Number(row?.[REALISE_COLUMN]) >= 100,
    doneDate: parseGristDate(row?.[DATE_REALISE_COLUMN]),
  };
}

export function formatDuration(days) {
  return days == null ? "—" : formatDays(days);
}

export function formatDate(date) {
  return date instanceof Date ? formatTaskDate(date) : "—";
}

function refuse(error) {
  return { ok: false, error };
}

function accept(task, fields) {
  return { ok: true, task, fields };
}

// Colonnes de dates d'une tâche datée (Début, Fin, Durée), pour une écriture.
export function dateFieldsOf(task) {
  return {
    [TASK_COLUMNS.start]: toIsoDate(task.start),
    [TASK_COLUMNS.end]: toIsoDate(task.end),
    [TASK_COLUMNS.duration]: task.isMilestone ? 0 : task.durationDays,
  };
}

function withDates(task, start, end, isMilestone) {
  const durationDays = isMilestone ? 0 : countWorkingDays(start, end);
  const next = { ...task, start, end, durationDays, isMilestone };
  const unchanged = isSameDay(task.start, start) && isSameDay(task.end, end) &&
    task.isMilestone === isMilestone;
  return accept(next, unchanged ? {} : dateFieldsOf(next));
}

// Flèche ↑ / ↓ (ou bouton ▲▼) dans la saisie de la Durée : ±1 jour à partir du nombre qui
// commence la saisie (0 s'il n'y en a pas), de 0 (jalon) à MAX_DURATION_DAYS.
export function stepDurationText(text, step) {
  const match = /^\s*(\d+)/.exec(String(text ?? ""));
  const days = match ? Number(match[1]) : 0;
  return String(Math.min(MAX_DURATION_DAYS, Math.max(0, days + step)));
}

// Le prédécesseur daté dont la tâche suit la Fin (lien fin → fin), ou null : sa Fin est alors celle
// que lui donne le lien.
function finishLeader(task, predecessor) {
  const link = task?.link;
  if (link?.type !== "FF" || predecessor?.id !== link.predId) return null;
  return hasDates(predecessor) ? predecessor : null;
}

// Le prédécesseur daté dont la tâche suit la Fin ou le Début (lien fin → début ou début → début), ou
// null : la Durée saisie garde alors la tâche à la place que lui donne ce lien.
function startLeader(task, predecessor) {
  const link = task?.link;
  if ((link?.type !== "FD" && link?.type !== "DD") || predecessor?.id !== link.predId) return null;
  return hasDates(predecessor) ? predecessor : null;
}

// Saisie d'une Durée ou d'une date sur une tâche qui finit avec son prédécesseur : la Fin reste celle
// du lien. La Durée fait reculer ou avancer le Début ; un Début saisi change la Durée (refusé après
// la Fin) ; la Fin, et la date d'un jalon, ne se saisissent pas.
function applyFinishTiedEdit(task, field, value, leader) {
  const tied = `« ${task.name} » finit avec « ${leader.name} » (lien FF)`;
  if (field === "duration") {
    const dates = computeLinkedDates(leader, task.link, value);
    return withDates(task, dates.start, dates.end, dates.isMilestone);
  }
  if (field === "end" || task.isMilestone) return refuse(`${tied} : changez sa durée, ou la fin de « ${leader.name} ».`);
  const { end } = computeLinkedDates(leader, task.link, 1);
  const start = nextWorkingDay(value);
  if (start > end) return refuse(`Le début ne peut pas être après la fin : ${tied}.`);
  return withDates(task, start, end, false);
}

// Applique une saisie du tableau à une tâche. Renvoie la tâche recalculée et les
// seules colonnes Grist à écrire ({} si rien ne change), ou le motif du refus.
// Durée → la Fin suit (une tâche liée en fin → début ou début → début reste à la place de son
// lien : voir startLeader) ; Début ou Fin → la Durée suit, sauf si la date saisie croise
// l'autre : la tâche se décale alors en gardant sa Durée ; un jalon se déplace. Une tâche
// qui finit avec son prédécesseur (`predecessor`, lien fin → fin) garde la Fin du lien : voir
// applyFinishTiedEdit.
export function applyTaskEdit(task, field, rawValue, { today = new Date(), predecessor = null } = {}) {
  const leader = finishLeader(task, predecessor);
  if (field === "id2" || field === "indice") {
    const value = toText(rawValue);
    if (value.length > MAX_CODE_LENGTH) {
      return refuse(field === "id2"
        ? `Le N° est limité à ${MAX_CODE_LENGTH} caractères.`
        : `L'indice est limité à ${MAX_CODE_LENGTH} caractères.`);
    }
    const column = field === "id2" ? TASK_COLUMNS.id2 : TASK_COLUMNS.indice;
    return accept({ ...task, [field]: value }, value === toText(task[field]) ? {} : { [column]: value });
  }

  if (field === "name") {
    const name = toText(rawValue);
    if (!name) return refuse("Le nom de la tâche ne peut pas être vide.");
    if (name.length > MAX_TASK_NAME_LENGTH) {
      return refuse(`Le nom de la tâche est limité à ${MAX_TASK_NAME_LENGTH} caractères.`);
    }
    return accept({ ...task, name }, name === task.name ? {} : { [TASK_COLUMNS.name]: name });
  }

  if (field === "duration") {
    // « 5 », « 5j », « 5 j » ou « 5 jours », comme dans MS Project.
    const match = /^(\d+)\s*(?:j|jours?)?$/i.exec(toText(rawValue));
    if (!match || Number(match[1]) > MAX_DURATION_DAYS) {
      return refuse(`La durée doit être un nombre entier de jours, de 0 (jalon) à ${MAX_DURATION_DAYS}.`);
    }
    const days = Number(match[1]);
    if (leader) return applyFinishTiedEdit(task, field, days, leader);
    // Tâche liée en fin → début ou début → début (datée ou non) : elle est à la place que lui donne
    // son lien, comme dans MS Project. En fin → début, un jalon se pose sur la Fin du prédécesseur et
    // une tâche commence le jour ouvré qui suit : le jalon d'un étage neuf qui prend une durée avance
    // d'un jour (escalier).
    const follower = startLeader(task, predecessor);
    if (follower) {
      const dates = computeLinkedDates(follower, task.link, days);
      return withDates(task, dates.start, dates.end, dates.isMilestone);
    }
    // Tâche sans aucune date : la durée est seulement mémorisée ; les dates viendront d'une
    // date saisie ou d'un lien.
    if (!task.start && !task.end) {
      return accept({ ...task, durationDays: days }, days === task.durationDays ? {} : { [TASK_COLUMNS.duration]: days });
    }
    const start = task.start || nextWorkingDay(today);
    if (days === 0) return withDates(task, start, start, true);
    return withDates(task, start, endAfterWorkingDays(start, days), false);
  }

  if (field === "start" || field === "end") {
    const date = parseGristDate(rawValue);
    if (!date) return refuse("Date invalide.");
    if (date.getFullYear() < MIN_TASK_YEAR || date.getFullYear() > MAX_TASK_YEAR) {
      return refuse(`Date invalide : choisissez une date entre ${MIN_TASK_YEAR} et ${MAX_TASK_YEAR}.`);
    }
    if (leader) return applyFinishTiedEdit(task, field, date, leader);
    // Tâche sans aucune date : sa durée prévue donne l'autre date (0 : jalon ; inconnue :
    // un jour).
    if (!task.start && !task.end) {
      const planned = Number.isInteger(task.durationDays) ? task.durationDays : 1;
      if (planned === 0) {
        const moved = nextWorkingDay(date);
        return withDates(task, moved, moved, true);
      }
      if (field === "start") {
        const start = nextWorkingDay(date);
        return withDates(task, start, endAfterWorkingDays(start, planned), false);
      }
      const end = previousWorkingDay(date);
      return withDates(task, startBeforeWorkingDays(end, planned), end, false);
    }
    if (task.isMilestone) {
      const moved = nextWorkingDay(date);
      return withDates(task, moved, moved, true);
    }
    // Tâche à une seule date : la date saisie complète l'autre. Sans aucune date, la
    // tâche devient une tâche d'un jour.
    if (!task.start || !task.end) {
      const start = field === "start" ? nextWorkingDay(date) : task.start;
      const end = field === "end" ? previousWorkingDay(date) : task.end;
      if (!start || !end) {
        const only = start || end;
        return withDates(task, only, only, false);
      }
      if (start > end) {
        return refuse(field === "start"
          ? "Le début ne peut pas être après la fin."
          : "La fin ne peut pas être avant le début.");
      }
      return withDates(task, start, end, false);
    }
    // Début après la Fin, ou Fin avant le Début : la tâche se décale, même Durée.
    if (field === "start") {
      const start = nextWorkingDay(date);
      if (start > task.end) return withDates(task, start, endAfterWorkingDays(start, task.durationDays), false);
      return withDates(task, start, task.end, false);
    }
    const end = previousWorkingDay(date);
    if (end < task.start) return withDates(task, startBeforeWorkingDays(end, task.durationDays), end, false);
    return withDates(task, task.start, end, false);
  }

  return refuse("Cette colonne ne se modifie pas.");
}

// Décale une tâche pour qu'elle commence à `date` (le jour ouvré suivant si ce n'en est pas
// un) en gardant sa durée — 0 : jalon ; inconnue : un jour. Sert au lien Structure : la tâche
// suit la date d'un coffrage comme une tâche liée suit son prédécesseur, là où une saisie dans
// « Début » allonge ou raccourcit la tâche. Même réponse qu'applyTaskEdit.
export function moveTaskStart(task, date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return refuse("Date invalide.");
  if (date.getFullYear() < MIN_TASK_YEAR || date.getFullYear() > MAX_TASK_YEAR) {
    return refuse(`Date invalide : choisissez une date entre ${MIN_TASK_YEAR} et ${MAX_TASK_YEAR}.`);
  }
  const start = nextWorkingDay(date);
  const days = Number.isInteger(task.durationDays) ? task.durationDays : 1;
  if (task.isMilestone || days === 0) return withDates(task, start, start, true);
  return withDates(task, start, endAfterWorkingDays(start, days), false);
}

// Une nouvelle tâche démarre le jour ouvré qui suit la plus tardive des Fins de son
// groupe — l'étage, ou le niveau zone — (aujourd'hui, ou le jour ouvré suivant, si le
// groupe n'a rien de daté) et dure un jour.
export function buildNewTask({ zoneName = "", groupName = "", groupTasks = [], today = new Date(), parentId = null } = {}) {
  const ends = (groupTasks || [])
    .map((groupTask) => groupTask?.end)
    .filter((end) => end instanceof Date);
  const latestEnd = ends.length ? new Date(Math.max(...ends.map((end) => end.getTime()))) : null;
  const start = latestEnd ? nextWorkingDay(shiftDays(latestEnd, 1)) : nextWorkingDay(today);
  const name = toText(zoneName);
  const group = toText(groupName);
  return {
    id: null,
    name: NEW_TASK_NAME,
    zoneName: name,
    zoneKey: zoneKeyOf(name),
    groupName: group,
    floorKey: floorKeyOf(group),
    start,
    end: start,
    durationDays: 1,
    isMilestone: false,
    parentId: Number.isInteger(parentId) && parentId > 0 ? parentId : null,
  };
}

export function buildTaskFields(task, { projectName = "" } = {}) {
  const fields = {
    [TASK_COLUMNS.name]: toText(task?.name),
    [TASK_COLUMNS.start]: task?.start instanceof Date ? toIsoDate(task.start) : null,
    [TASK_COLUMNS.end]: task?.end instanceof Date ? toIsoDate(task.end) : null,
    [TASK_COLUMNS.duration]: Number.isFinite(task?.durationDays) ? task.durationDays : 0,
    [TASK_COLUMNS.project]: toText(projectName),
    [TASK_COLUMNS.zone]: toText(task?.zoneName),
  };
  // Tâche d'un étage : le nom de l'étage dans Groupe (rien au niveau zone).
  const group = toText(task?.groupName);
  if (group) fields[TASK_COLUMNS.group] = group;
  // Tâche d'un cycle ou d'un sous-groupe : l'id du groupe dans Parent (texte).
  if (task?.parentId) fields[TASK_COLUMNS.parent] = String(task.parentId);
  return fields;
}

export const NEW_FLOOR_NAME = "Nouvel étage";

// Nom d'un étage : obligatoire, limité comme un nom de tâche, avec au moins une lettre
// ou un chiffre, unique dans sa zone (même clé qu'un autre étage = doublon ; changer
// seulement la casse ou les accents de son propre nom reste permis).
export function validateFloorName(rawValue, { floors = [], currentKey = "" } = {}) {
  const name = toText(rawValue);
  if (!name) return refuse("Le nom de l'étage ne peut pas être vide.");
  if (name.length > MAX_TASK_NAME_LENGTH) {
    return refuse(`Le nom de l'étage est limité à ${MAX_TASK_NAME_LENGTH} caractères.`);
  }
  const key = floorKeyOf(name);
  if (!key) return refuse("Le nom de l'étage doit contenir au moins une lettre ou un chiffre.");
  const other = (floors || []).find((floor) => floor.key === key && floor.key !== currentKey);
  if (other) return refuse(`Un étage « ${other.name} » existe déjà dans cette zone.`);
  return { ok: true, name, key };
}

// « Nouvel étage », puis « Nouvel étage 2 », « Nouvel étage 3 »… selon les noms pris.
export function nextFloorName(floors = []) {
  const taken = new Set((floors || []).map((floor) => floor.key));
  if (!taken.has(floorKeyOf(NEW_FLOOR_NAME))) return NEW_FLOOR_NAME;
  let index = 2;
  while (taken.has(floorKeyOf(`${NEW_FLOOR_NAME} ${index}`))) index += 1;
  return `${NEW_FLOOR_NAME} ${index}`;
}

// Colonnes d'une nouvelle ligne-étage (le Service est posé par le contexte partagé).
export function buildFloorFields({ name = "", zoneName = "", projectName = "" } = {}) {
  return {
    [TASK_COLUMNS.name]: toText(name),
    [TASK_COLUMNS.zone]: toText(zoneName),
    [TASK_COLUMNS.group]: "",
    [TASK_COLUMNS.floor]: true,
    [TASK_COLUMNS.project]: toText(projectName),
  };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Le nom d'un étage dans les noms de ses tâches (« … NIV SS1 », « DEMARRAGE GO SS1 … ») :
// « NIV » ou « GO », puis le nom exact, suivi d'un espace, d'une parenthèse ou de la fin.
export function renameFloorInTaskName(taskName, oldName, newName) {
  const text = toText(taskName);
  const previous = toText(oldName);
  if (!previous) return text;
  const pattern = new RegExp(`\\b(NIV|GO) ${escapeRegExp(previous)}(?=$|[\\s(])`, "g");
  return text.replace(pattern, (_match, prefix) => `${prefix} ${toText(newName)}`);
}

// « Nouvel étage », ou « Nouvel étage » + espace + entier ≥ 2 (ce que produit nextFloorName) : le nom
// qu'un étage garde tant que l'utilisateur ne l'a pas choisi ({E} du modèle y vaut ce nom).
export function isDefaultFloorName(name) {
  const text = toText(name);
  if (text === NEW_FLOOR_NAME) return true;
  const match = new RegExp(`^${escapeRegExp(NEW_FLOOR_NAME)} (\\d+)$`).exec(text);
  return Boolean(match) && Number(match[1]) >= 2;
}

// Nom d'une tâche ou d'un groupe d'étage renommé : étage au nom par défaut, chaque occurrence exacte de
// l'ancien nom ; sinon la règle NIV / GO d'aujourd'hui (groupes : inchangés).
function renamedMemberName(text, floor, name, isGroup) {
  const current = toText(text);
  if (isDefaultFloorName(floor?.name)) return current.split(toText(floor.name)).join(name);
  return isGroup ? current : renameFloorInTaskName(current, floor?.name, name);
}

// Renommer un étage, ligne par ligne : ses lignes-étages (nom), ses groupes (Groupe), ses
// tâches (Groupe, et le nom quand il contient « NIV / GO <ancien nom> »).
export function buildFloorRenameChanges(floor, name) {
  const changes = new Map();
  (floor?.rowIds || []).forEach((rowId) => changes.set(rowId, { [TASK_COLUMNS.name]: name }));
  (floor?.groups || []).forEach((group) => {
    const fields = { [TASK_COLUMNS.group]: name };
    const renamed = renamedMemberName(group.name, floor, name, true);
    if (renamed !== toText(group.name)) fields[TASK_COLUMNS.name] = renamed;
    changes.set(group.rowId, fields);
  });
  (floor?.tasks || []).forEach((task) => {
    const fields = { [TASK_COLUMNS.group]: name };
    const current = toText(task.name);
    const renamed = renamedMemberName(current, floor, name, false);
    if (renamed !== current) fields[TASK_COLUMNS.name] = renamed;
    changes.set(task.id, fields);
  });
  return changes;
}

// Les mêmes changements, en une seule écriture Grist.
export function buildFloorRenameActions(floor, name) {
  const actions = [];
  const rowIds = floor?.rowIds || [];
  if (rowIds.length === 1) {
    actions.push(["UpdateRecord", PLANNING_TABLE, rowIds[0], { [TASK_COLUMNS.name]: name }]);
  } else if (rowIds.length > 1) {
    actions.push(["BulkUpdateRecord", PLANNING_TABLE, [...rowIds], { [TASK_COLUMNS.name]: rowIds.map(() => name) }]);
  }
  const memberIds = [
    ...(floor?.tasks || []).map((task) => task.id),
    ...(floor?.groups || []).map((group) => group.rowId),
  ];
  if (memberIds.length) {
    actions.push(["BulkUpdateRecord", PLANNING_TABLE, memberIds, { [TASK_COLUMNS.group]: memberIds.map(() => name) }]);
  }
  const renamed = (floor?.tasks || [])
    .map((task) => [task.id, toText(task.name), renamedMemberName(task.name, floor, name, false)])
    .filter(([, current, next]) => next !== current);
  if (renamed.length) {
    actions.push(["BulkUpdateRecord", PLANNING_TABLE, renamed.map(([id]) => id), {
      [TASK_COLUMNS.name]: renamed.map(([, , next]) => next),
    }]);
  }
  const renamedGroups = (floor?.groups || [])
    .map((group) => [group.rowId, toText(group.name), renamedMemberName(group.name, floor, name, true)])
    .filter(([, current, next]) => next !== current);
  if (renamedGroups.length) {
    actions.push(["BulkUpdateRecord", PLANNING_TABLE, renamedGroups.map(([id]) => id), {
      [TASK_COLUMNS.name]: renamedGroups.map(([, , next]) => next),
    }]);
  }
  return actions;
}

// Lignes d'un étage à supprimer : ses lignes-étages, ses groupes et toutes ses tâches.
export function floorRemovalIds(floor) {
  return [
    ...(floor?.rowIds || []),
    ...(floor?.groups || []).map((group) => group.rowId),
    ...(floor?.tasks || []).map((task) => task.id),
  ];
}

// Supprimer un étage : toutes ses lignes, en une seule écriture.
export function buildFloorDeleteActions(floor) {
  const ids = floorRemovalIds(floor);
  return ids.length ? [["BulkRemoveRecord", PLANNING_TABLE, ids]] : [];
}

// `zoneLabel` (affichage par étage) précise la zone : « de « Zone 1 » » ; absent, rien ne change.
export function buildFloorDeleteQuestion(floor, { zoneLabel = "" } = {}) {
  const count = (floor?.tasks || []).length;
  const where = zoneLabel ? ` de « ${zoneLabel} »` : "";
  if (!count) return `Supprimer l'étage « ${floor.name} »${where} ?`;
  if (count === 1) return `Supprimer l'étage « ${floor.name} »${where} et sa tâche ?`;
  return `Supprimer l'étage « ${floor.name} »${where} et ses ${count} tâches ?`;
}

// Nom d'un cycle ou d'un sous-groupe : obligatoire, limité comme un nom de tâche ; les
// doublons sont permis.
export function validateGroupName(rawValue) {
  const name = toText(rawValue);
  if (!name) return refuse("Le nom ne peut pas être vide.");
  if (name.length > MAX_TASK_NAME_LENGTH) return refuse(`Le nom est limité à ${MAX_TASK_NAME_LENGTH} caractères.`);
  return { ok: true, name };
}

export function buildGroupRenameAction(group, name) {
  return ["UpdateRecord", PLANNING_TABLE, group.rowId, { [TASK_COLUMNS.name]: name }];
}

// Tous les sous-cycles d'un groupe, à toute profondeur : en profondeur d'abord, dans l'ordre
// d'affichage.
export function descendantGroups(group) {
  return (group?.groups || []).flatMap((child) => [child, ...descendantGroups(child)]);
}

// Lignes d'un groupe à supprimer : la sienne, tous ses sous-cycles et toutes ses tâches.
export function groupRemovalIds(group) {
  return [
    group.rowId,
    ...descendantGroups(group).map((child) => child.rowId),
    ...(group.tasks || []).map((task) => task.id),
  ];
}

export function buildGroupDeleteActions(group) {
  return [["BulkRemoveRecord", PLANNING_TABLE, groupRemovalIds(group)]];
}

export function buildGroupDeleteQuestion(group) {
  const subCount = descendantGroups(group).length;
  const taskCount = (group?.tasks || []).length;
  const parts = [];
  if (subCount) parts.push(subCount === 1 ? "son sous-cycle" : `ses ${subCount} sous-cycles`);
  if (taskCount) parts.push(taskCount === 1 ? "sa tâche" : `ses ${taskCount} tâches`);
  if (!parts.length) return `Supprimer « ${group.name} » ?`;
  if (parts.length === 1) return `Supprimer « ${group.name} » et ${parts[0]} ?`;
  return `Supprimer « ${group.name} », ${parts[0]} et ${parts[1]} ?`;
}

// Conteneur d'une ligne de tâche : son groupe, son étage, ou le niveau zone de sa zone (même
// format que la clé de la ligne d'en-tête du conteneur).
export function containerKeyOf(line) {
  if (line?.groupRowId) return `group:${line.groupRowId}`;
  return line?.floorKey ? `floor:${line.zoneKey}/${line.floorKey}` : `zone:${line?.zoneKey ?? ""}`;
}

// En mode étage, un étage se répète par zone : le libellé de la cible nomme aussi la zone.
export function floorLayoutZoneSuffix(line) {
  return line?.layout === "floor" ? ` (« ${line.zoneName || NO_ZONE_LABEL} »)` : "";
}

// Cible d'un dépôt d'après la ligne visée : ligne de groupe ou tâche d'un groupe → ce groupe ;
// ligne d'étage ou tâche directe d'un étage → cet étage ; ligne de zone ou tâche du niveau
// zone → niveau zone de cette zone.
export function resolveDropTarget(line) {
  if (!line || !["zone", "floor", "group", "task"].includes(line.kind)) return null;
  if (line.groupRowId) {
    return {
      key: `group:${line.groupRowId}`,
      zoneKey: line.zoneKey,
      zoneName: line.zoneName,
      floorKey: line.floorKey,
      floorName: line.floorName,
      groupRowId: line.groupRowId,
      label: `Déplacer dans « ${line.groupLabel} »`,
    };
  }
  if (line.kind === "floor" || (line.kind === "task" && line.floorKey)) {
    return {
      key: `floor:${line.zoneKey}/${line.floorKey}`,
      zoneKey: line.zoneKey,
      zoneName: line.zoneName,
      floorKey: line.floorKey,
      floorName: line.floorName,
      label: `Déplacer dans « ${line.floorName} »${floorLayoutZoneSuffix(line)}`,
    };
  }
  return {
    key: `zone:${line.zoneKey}`,
    zoneKey: line.zoneKey,
    zoneName: line.zoneName,
    floorKey: "",
    floorName: "",
    label: `Déplacer au niveau de la zone « ${line.zoneName || NO_ZONE_LABEL} »`,
  };
}

// Colonnes à écrire pour déplacer une tâche vers une cible : seulement ce qui change, rien si
// la cible est son conteneur actuel (dans « Sans zone », la tâche est au niveau zone même si
// son Groupe nomme un étage). Parent suit le groupe visé (vide hors groupe).
export function buildMoveFields(task, target) {
  if (!task || !target) return {};
  const currentFloorKey = task.zoneKey === NO_ZONE_KEY ? "" : task.floorKey;
  const currentGroup = task.groupRowId ?? null;
  const targetGroup = target.groupRowId ?? null;
  if (target.zoneKey === task.zoneKey && target.floorKey === currentFloorKey && targetGroup === currentGroup) return {};
  const fields = {};
  if (target.zoneKey !== task.zoneKey) fields[TASK_COLUMNS.zone] = toText(target.zoneName);
  const group = target.floorKey ? toText(target.floorName) : "";
  if (group !== task.groupName) fields[TASK_COLUMNS.group] = group;
  const parent = targetGroup ? String(targetGroup) : "";
  if (parent !== (task.parentId ? String(task.parentId) : "")) fields[TASK_COLUMNS.parent] = parent;
  return fields;
}

// La colonne Etage existe-t-elle ? Réponse d'après les lignes lues dans Grist : null si
// aucune ligne ne permet de le savoir.
export function detectFloorColumn(rows = []) {
  if (!rows?.length) return null;
  return rows.some((row) => row != null && Object.prototype.hasOwnProperty.call(row, TASK_COLUMNS.floor));
}

// Les colonnes Nature, Parent et Lien existent-elles ? Comme pour Etage : null si aucune
// ligne ne permet de le savoir.
export function detectTemplateColumns(rows = []) {
  if (!rows?.length) return null;
  return [TASK_COLUMNS.nature, TASK_COLUMNS.parent, TASK_COLUMNS.link].every((column) => (
    rows.some((row) => row != null && Object.prototype.hasOwnProperty.call(row, column))
  ));
}

// La colonne Lien_Structure existe-t-elle ? Comme pour Etage : null si aucune ligne ne permet
// de le savoir.
export function detectStructureLinkColumn(rows = []) {
  if (!rows?.length) return null;
  return rows.some((row) => row != null && Object.prototype.hasOwnProperty.call(row, TASK_COLUMNS.structureLink));
}

// La colonne Controle_Coffrage (tâche contrôlée par rapport au coffrage, choisie à la main)
// existe-t-elle ? Comme pour Etage : null si aucune ligne ne permet de le savoir.
export function detectFormworkCheckColumn(rows = []) {
  if (!rows?.length) return null;
  return rows.some((row) => row != null && Object.prototype.hasOwnProperty.call(row, TASK_COLUMNS.formworkCheck));
}

// La colonne Ordre (rang libre des tâches) existe-t-elle ? Comme pour Etage : null si aucune
// ligne ne permet de le savoir.
export function detectOrderColumn(rows = []) {
  if (!rows?.length) return null;
  return rows.some((row) => row != null && Object.prototype.hasOwnProperty.call(row, TASK_COLUMNS.order));
}

function hasDates(task) {
  return task?.start instanceof Date && task?.end instanceof Date;
}

// Récapitulatif d'une zone, règle MS Project : une tâche occupe ses jours du Début
// à la Fin ; un jalon libre n'occupe que l'instant du début de son jour (placé en
// dernier, il ne compte pas son propre jour) ; un jalon lié en FD se place en fin
// de journée.
export function summarizeTasks(tasks) {
  const dated = (tasks || []).filter(hasDates);
  if (!dated.length) return null;
  const start = new Date(Math.min(...dated.map((task) => task.start.getTime())));
  let last = null;
  dated.forEach((task) => {
    // Un jalon lié en fin → début suit une tâche : il se place en fin de journée et compte
    // son jour, comme dans MS Project ; un jalon libre reste au début de son jour.
    const endsAtDayStart = Boolean(task.isMilestone) && task.link?.type !== "FD";
    if (
      !last ||
      task.end > last.end ||
      (isSameDay(task.end, last.end) && last.endsAtDayStart && !endsAtDayStart)
    ) {
      last = { end: task.end, endsAtDayStart };
    }
  });
  const counted = countWorkingDays(start, last.end) -
    (last.endsAtDayStart && isWorkingDay(last.end) ? 1 : 0);
  // Le Gantt fait partir (ou s'arrêter) la barre de zone au centre du losange quand la
  // zone commence (ou finit) par un jalon.
  const startsWithMilestone = dated
    .filter((task) => isSameDay(task.start, start))
    .every((task) => task.isMilestone);
  return {
    start,
    end: last.end,
    durationDays: Math.max(0, counted),
    startsWithMilestone,
    endsWithMilestone: last.endsAtDayStart,
  };
}

// Les règles de tri sont préparées une fois : `localeCompare` les reconstruit à chaque comparaison,
// ce qui prenait un tiers du calcul des sections.
const NAME_COLLATOR = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

function compareNames(left, right) {
  return NAME_COLLATOR.compare(left, right);
}

function compareTasks(left, right) {
  const leftDated = hasDates(left);
  const rightDated = hasDates(right);
  if (leftDated !== rightDated) return leftDated ? -1 : 1;
  if (leftDated) {
    const byStart = left.start - right.start;
    if (byStart) return byStart;
    const byEnd = left.end - right.end;
    if (byEnd) return byEnd;
  }
  return compareNames(left.name, right.name) || left.id - right.id;
}

// Un étage d'une zone, lu depuis sa ligne-étage.
function readFloor(row) {
  const name = toText(row?.[TASK_COLUMNS.name]);
  const zoneName = toText(row?.[TASK_COLUMNS.zone]);
  return {
    rowId: Number(row?.[TASK_COLUMNS.id]),
    name,
    zoneKey: zoneKeyOf(zoneName),
    floorKey: floorKeyOf(name),
  };
}

// Un cycle ou un sous-groupe, lu depuis sa ligne.
function readGroup(row) {
  const floorName = toText(row?.[TASK_COLUMNS.group]);
  const zoneName = toText(row?.[TASK_COLUMNS.zone]);
  return {
    rowId: Number(row?.[TASK_COLUMNS.id]),
    name: toText(row?.[TASK_COLUMNS.name]),
    natureKey: natureKeyOf(row?.[TASK_COLUMNS.nature]),
    parentId: readParentId(row),
    zoneKey: zoneKeyOf(zoneName),
    floorKey: floorKeyOf(floorName),
    floorName,
    order: readOrder(row?.[TASK_COLUMNS.order]),
  };
}

function itemRowId(item) {
  return item.kind === "task" ? item.task.id : item.group.rowId;
}

// Rang d'un élément de conteneur (tâche ou groupe), ou null.
function itemOrder(item) {
  if (item.kind === "task") return item.task.order ?? null;
  if (item.kind === "group") return item.group.order ?? null;
  return null;
}

// Contenu d'un conteneur : d'abord les éléments rangés (colonne Ordre), par rang puis par id ;
// ensuite les autres, dans l'ordre par défaut du conteneur (`fallback`).
export function compareRanked(left, right, fallback) {
  const leftOrder = itemOrder(left);
  const rightOrder = itemOrder(right);
  if ((leftOrder == null) !== (rightOrder == null)) return leftOrder == null ? 1 : -1;
  if (leftOrder != null) return leftOrder - rightOrder || itemRowId(left) - itemRowId(right);
  return fallback(left, right);
}

// Contenu d'un étage, par rang (colonne Ordre) puis dans l'ordre de création (ordre du
// modèle) : ses tâches et ses cycles ; dans un cycle, ses tâches et ses sous-cycles, à toute
// profondeur. Le conteneur d'un cycle est le cycle de l'étage que désigne son Parent ; un
// Parent étranger à l'étage, illisible ou égal à la ligne elle-même range le cycle directement
// dans l'étage, et dans une boucle de Parent le cycle de plus petit id passe dans l'étage. La
// profondeur (1 = directement dans l'étage) vient de la place réelle, jamais de la valeur
// stockée dans Nature. Récapitulatif d'un groupe : toutes ses tâches, sous-cycles compris.
function placeFloorContent(floor) {
  const groupsById = new Map(floor.groups.map((group) => [group.rowId, group]));
  floor.groups.forEach((group) => {
    const parent = groupsById.get(group.parentId) || null;
    group.parentGroup = parent === group ? null : parent;
  });
  // Boucle : en remontant les parents, le cycle se retrouve lui-même. Parcours par id
  // croissant : le plus petit de la boucle est coupé en premier, ce qui la défait.
  [...floor.groups].sort((left, right) => left.rowId - right.rowId).forEach((group) => {
    const seen = new Set();
    for (let up = group.parentGroup; up && !seen.has(up); up = up.parentGroup) {
      if (up === group) {
        group.parentGroup = null;
        return;
      }
      seen.add(up);
    }
  });
  const depthOf = (group) => 1 + (group.parentGroup ? depthOf(group.parentGroup) : 0);
  floor.groups.forEach((group) => {
    group.depth = depthOf(group);
    (group.parentGroup ? group.parentGroup.items : floor.items).push({ kind: "group", group });
  });
  floor.tasks.forEach((task) => {
    const floorEnd = floorEndOf(task);
    if (floorEnd) task.floorEnd = floorEnd;
    // Fin d'étage fixe : directement dans l'étage, quel que soit son Parent.
    const group = floorEnd ? null : groupsById.get(task.parentId) || null;
    task.groupRowId = group ? group.rowId : null;
    (group ? group.items : floor.items).push({ kind: "task", task });
    for (let container = group; container; container = container.parentGroup) container.tasks.push(task);
  });
  const byRowId = (left, right) => itemRowId(left) - itemRowId(right);
  const byRank = (left, right) => compareRanked(left, right, byRowId);
  // La fin d'étage fixe en dernier, SIGNATURE puis DEMARRAGE GO, quels que soient les rangs.
  floor.items.sort((left, right) => floorEndRank(left) - floorEndRank(right) || byRank(left, right));
  floor.groups.forEach((group) => {
    group.items.sort(byRank);
    // Sous-cycles directs, dans l'ordre d'affichage.
    group.groups = group.items.filter((item) => item.kind === "group").map((item) => item.group);
    group.summary = summarizeTasks(group.tasks);
  });
  floor.summary = summarizeTasks(floor.tasks);
}

// Le groupe (cycle ou sous-groupe) d'id rowId dans les sections, ou null.
export function findGroup(sections = [], rowId) {
  for (const section of sections || []) {
    for (const floor of section.floors || []) {
      const group = (floor.groups || []).find((candidate) => candidate.rowId === rowId);
      if (group) return group;
    }
  }
  return null;
}

function itemBounds(item) {
  if (item.kind === "floor") {
    return { start: item.floor.summary?.start ?? null, end: item.floor.summary?.end ?? null, name: item.floor.name };
  }
  return { start: item.task.start, end: item.task.end, name: item.task.name };
}

// Niveau zone : les tâches hors étage en haut, puis les étages. Tâches : rangées d'abord
// (colonne Ordre), puis par date ; étages : par date. Par date : début, puis fin, puis nom ; le
// non daté à la fin.
function compareItems(left, right) {
  if (left.kind !== right.kind) return left.kind === "task" ? -1 : 1;
  return left.kind === "task" ? compareRanked(left, right, compareByDates) : compareByDates(left, right);
}

function compareByDates(left, right) {
  const a = itemBounds(left);
  const b = itemBounds(right);
  const aDated = a.start instanceof Date && a.end instanceof Date;
  const bDated = b.start instanceof Date && b.end instanceof Date;
  if (aDated !== bDated) return aDated ? -1 : 1;
  if (aDated) {
    const byStart = a.start - b.start;
    if (byStart) return byStart;
    const byEnd = a.end - b.end;
    if (byEnd) return byEnd;
  }
  const byName = compareNames(a.name, b.name);
  if (byName) return byName;
  return left.kind === "task" ? left.task.id - right.task.id : 0;
}

// Sections du tableau : une par zone du projet (celles des lignes lues et celles des
// autres services), triées par nom, puis « Sans zone » si des tâches n'ont pas de zone.
// Chaque section porte toutes ses tâches (récapitulatif de zone), ses étages (lignes-étages
// et noms trouvés dans le Groupe des tâches et des groupes), chacun avec son contenu ; son
// niveau zone : tâches hors étage en haut, puis étages. Le contenu de chaque conteneur vient
// d'abord par rang (colonne Ordre), puis dans l'ordre par défaut : création dans un étage, un
// cycle ou un sous-groupe, date au niveau zone. Pas d'étage dans « Sans zone ». Un filtre de
// zone n'en garde qu'une.
export function buildSections({ rows = [], sharedZones = [], zoneFilter = "" } = {}) {
  const zoneNames = new Map();
  const rememberZone = (value) => {
    const name = toText(value);
    const key = zoneKeyOf(name);
    if (key && !zoneNames.has(key)) zoneNames.set(key, name);
  };
  rows.forEach((row) => rememberZone(row?.[TASK_COLUMNS.zone]));
  (sharedZones || []).forEach(rememberZone);

  const tasksByZone = new Map();
  rows.filter(isTaskRow).map(readTask).forEach((task) => {
    if (!tasksByZone.has(task.zoneKey)) tasksByZone.set(task.zoneKey, []);
    tasksByZone.get(task.zoneKey).push(task);
  });

  const floorRowsByZone = new Map();
  rows.filter(isFloorRow).map(readFloor).forEach((floorRow) => {
    if (floorRow.zoneKey === NO_ZONE_KEY || !floorRow.floorKey) return;
    if (!floorRowsByZone.has(floorRow.zoneKey)) floorRowsByZone.set(floorRow.zoneKey, []);
    floorRowsByZone.get(floorRow.zoneKey).push(floorRow);
  });

  const groupRowsByZone = new Map();
  rows.filter(isGroupRow).map(readGroup).forEach((group) => {
    if (group.zoneKey === NO_ZONE_KEY || !group.floorKey) return;
    if (!groupRowsByZone.has(group.zoneKey)) groupRowsByZone.set(group.zoneKey, []);
    groupRowsByZone.get(group.zoneKey).push(group);
  });

  const toSection = (zoneKey, zoneName) => {
    const tasks = (tasksByZone.get(zoneKey) || []).slice().sort(compareTasks);
    const floors = new Map();
    const floorFor = (key, name) => {
      if (!floors.has(key)) floors.set(key, { key, name, rowIds: [], tasks: [], groups: [], items: [], summary: null });
      return floors.get(key);
    };
    (floorRowsByZone.get(zoneKey) || []).forEach((floorRow) => {
      floorFor(floorRow.floorKey, floorRow.name).rowIds.push(floorRow.rowId);
    });
    (groupRowsByZone.get(zoneKey) || []).forEach((group) => {
      const floor = floorFor(group.floorKey, group.floorName);
      floor.groups.push({
        ...group,
        zoneName,
        floorName: floor.name,
        parentGroup: null,
        depth: 1,
        items: [],
        tasks: [],
        groups: [],
        summary: null,
      });
    });
    const items = [];
    tasks.forEach((task) => {
      if (zoneKey !== NO_ZONE_KEY && task.floorKey) floorFor(task.floorKey, task.groupName).tasks.push(task);
      else items.push({ kind: "task", task });
    });
    floors.forEach((floor) => {
      placeFloorContent(floor);
      items.push({ kind: "floor", floor });
    });
    items.sort(compareItems);
    return {
      zoneKey,
      zoneName,
      label: zoneName || NO_ZONE_LABEL,
      tasks,
      summary: summarizeTasks(tasks),
      floors: items.filter((item) => item.kind === "floor").map((item) => item.floor),
      items,
    };
  };

  const sections = [...zoneNames.entries()]
    .sort((left, right) => compareNames(left[1], right[1]))
    .map(([zoneKey, zoneName]) => toSection(zoneKey, zoneName));
  if (tasksByZone.has(NO_ZONE_KEY)) sections.push(toSection(NO_ZONE_KEY, ""));

  return filterSections(sections, zoneFilter);
}

// Les sections d'un filtre de zone, tirées des sections de tout le projet : la seule section de
// cette zone — les mêmes objets, sans copie — ou, pour une zone qu'aucune ligne ne porte, une section
// vide à son nom. Sans filtre : les sections telles quelles.
export function filterSections(sections, zoneFilter = "") {
  const filterKey = zoneKeyOf(zoneFilter);
  if (!filterKey) return sections;
  const filtered = sections.filter((section) => section.zoneKey === filterKey);
  if (filtered.length) return filtered;
  const zoneName = toText(zoneFilter);
  return [{ zoneKey: filterKey, zoneName, label: zoneName || NO_ZONE_LABEL, tasks: [], summary: null, floors: [], items: [] }];
}

// Clé de repli d'un étage (un même nom d'étage peut exister dans deux zones).
export function floorCollapseKey(zoneKey, floorKey) {
  return `${zoneKey}/${floorKey}`;
}

// Clé de repli d'un cycle ou d'un sous-groupe.
export function groupCollapseKey(rowId) {
  return `group:${rowId}`;
}

// Libellé du bloc des éléments hors étage, en mode « étage d'abord ».
export const NO_FLOOR_LABEL = "Sans étage";

// Clé de repli d'une ligne étage (mode étage d'abord) ; « Sans étage » : "storey:".
export function storeyCollapseKey(floorKey) {
  return `storey:${floorKey}`;
}

function summaryFields(summary) {
  return {
    start: summary?.start ?? null,
    end: summary?.end ?? null,
    durationDays: summary?.durationDays ?? null,
    isMilestone: false,
    startsWithMilestone: Boolean(summary?.startsWithMilestone),
    endsWithMilestone: Boolean(summary?.endsWithMilestone),
  };
}

// Champs propres aux tâches et aux groupes, vides sur les lignes de zone et d'étage.
const NO_GROUP_FIELDS = Object.freeze({
  groupRowId: null, groupLabel: "", nature: "", link: null, id2: "", indice: "", done: false, doneDate: null,
  cyclePath: Object.freeze([]),
});

// Le modèle de lignes : exactement ce qui est affiché, dans l'ordre, une entrée par ligne —
// la zone (niveau 0), puis son niveau zone : tâches hors étage (1) et étages (1) ; dans un
// étage, ses tâches et ses cycles (2) ; dans un cycle, ses tâches et ses sous-cycles (3), sans
// limite de profondeur : chaque cycle ajoute un niveau. Toute ligne porte `cyclePath` : les ids
// des cycles qui la contiennent, du plus extérieur au plus intérieur (sa propre ligne comprise
// pour un cycle). Le tableau le dessine ; le Gantt dessine la même liste, à la même hauteur de
// ligne.
export function buildRowModel(sections = [], {
  collapsedZoneKeys = new Set(),
  collapsedFloorKeys = new Set(),
  collapsedGroupKeys = new Set(),
  collapsedStoreyKeys = new Set(),
  layout = "zone",
} = {}) {
  const lines = [];
  const taskLine = (section, task, floor, group, level, cyclePath) => ({
    key: `task:${task.id}`,
    kind: "task",
    level,
    zoneKey: section.zoneKey,
    zoneName: section.zoneName,
    floorKey: floor ? floor.key : "",
    floorName: floor ? floor.name : "",
    floorRowIds: [],
    groupRowId: group ? group.rowId : null,
    groupLabel: group ? group.name : "",
    nature: task.natureKey || "",
    link: task.link || null,
    id2: task.id2 || "",
    indice: task.indice || "",
    done: Boolean(task.done),
    doneDate: task.doneDate || null,
    taskId: task.id,
    name: task.name,
    start: task.start,
    end: task.end,
    durationDays: task.durationDays,
    isMilestone: task.isMilestone,
    startsWithMilestone: false,
    endsWithMilestone: false,
    collapsed: false,
    childCount: 0,
    cyclePath,
  });
  const pushItems = (section, floor, group, items, level, path) => {
    // Fin d'étage fixe : chaque ligne du bloc nomme sa première (SIGNATURE), la place que vise un dépôt.
    const leadItem = group ? null : items[floorEndStart(items)] || null;
    const floorEndLead = leadItem ? { taskId: leadItem.task.id, name: leadItem.task.name } : null;
    items.forEach((item) => {
      if (item.kind === "task") {
        const line = taskLine(section, item.task, floor, group, level, path);
        lines.push(item.task.floorEnd ? { ...line, floorEnd: item.task.floorEnd, floorEndLead } : line);
        return;
      }
      const child = item.group;
      const childPath = [...path, child.rowId];
      const collapsed = collapsedGroupKeys.has(groupCollapseKey(child.rowId));
      lines.push({
        key: `group:${child.rowId}`,
        kind: "group",
        level,
        zoneKey: section.zoneKey,
        zoneName: section.zoneName,
        floorKey: floor.key,
        floorName: floor.name,
        floorRowIds: [],
        groupRowId: child.rowId,
        groupLabel: child.name,
        // Nature d'après la place réelle, jamais d'après la valeur stockée.
        nature: child.depth === 1 ? "cycle" : "sous-groupe",
        depth: child.depth,
        parentGroupRowId: child.parentGroup ? child.parentGroup.rowId : null,
        cyclePath: childPath,
        link: null,
        id2: "",
        indice: "",
        taskId: null,
        name: child.name,
        ...summaryFields(child.summary),
        collapsed,
        childCount: child.items.length,
      });
      if (!collapsed) pushItems(section, floor, child, child.items, level + 1, childPath);
    });
  };
  if (layout === "floor") return buildFloorFirstLines();
  sections.forEach((section) => {
    const collapsed = collapsedZoneKeys.has(section.zoneKey);
    lines.push({
      key: `zone:${section.zoneKey}`,
      kind: "zone",
      level: 0,
      zoneKey: section.zoneKey,
      zoneName: section.zoneName,
      floorKey: "",
      floorName: "",
      floorRowIds: [],
      ...NO_GROUP_FIELDS,
      taskId: null,
      name: section.label,
      ...summaryFields(section.summary),
      collapsed,
      childCount: section.items.length,
    });
    if (collapsed) return;
    section.items.forEach((item) => {
      if (item.kind === "task") {
        lines.push(taskLine(section, item.task, null, null, 1, []));
        return;
      }
      const { floor } = item;
      const floorCollapsed = collapsedFloorKeys.has(floorCollapseKey(section.zoneKey, floor.key));
      lines.push({
        key: `floor:${section.zoneKey}/${floor.key}`,
        kind: "floor",
        level: 1,
        zoneKey: section.zoneKey,
        zoneName: section.zoneName,
        floorKey: floor.key,
        floorName: floor.name,
        floorRowIds: [...floor.rowIds],
        ...NO_GROUP_FIELDS,
        taskId: null,
        name: floor.name,
        ...summaryFields(floor.summary),
        collapsed: floorCollapsed,
        childCount: floor.items.length,
      });
      if (floorCollapsed) return;
      pushItems(section, floor, null, floor.items, 2, []);
    });
  });
  return lines;

  // Mode « étage d'abord » : étage (0) → zones qui l'ont (1) → contenu (2…), puis le bloc
  // « Sans étage » (0) → une ligne par zone (1) → ses tâches hors étage (2). Sans aucune zone, aucune
  // ligne, comme en mode zone (le tableau dit alors qu'il n'y a pas de zone).
  function buildFloorFirstLines() {
    if (!sections.length) return [];
    const storeys = new Map();
    sections.forEach((section) => {
      section.floors.forEach((floor) => {
        if (!storeys.has(floor.key)) storeys.set(floor.key, { key: floor.key, name: floor.name, entries: [], tasks: [] });
        const storey = storeys.get(floor.key);
        storey.entries.push({ section, floor });
        storey.tasks.push(...floor.tasks);
      });
    });
    const ordered = [...storeys.values()]
      .map((storey) => ({ storey, kind: "floor", floor: { name: storey.name, summary: summarizeTasks(storey.tasks) } }))
      .sort(compareByDates);
    const namedZones = sections.filter((section) => section.zoneKey !== NO_ZONE_KEY);
    const storeyLine = (key, floorKey, name, summary, zoneCount, missingZones) => ({
      key,
      kind: "storey",
      level: 0,
      zoneKey: "",
      zoneName: "",
      floorKey,
      floorName: name,
      floorRowIds: [],
      ...NO_GROUP_FIELDS,
      taskId: null,
      name,
      ...summaryFields(summary),
      collapsed: collapsedStoreyKeys.has(key),
      childCount: zoneCount,
      zoneCount,
      missingZones,
    });
    ordered.forEach(({ storey, floor: merged }) => {
      const key = storeyCollapseKey(storey.key);
      const line = storeyLine(key, storey.key, storey.name, merged.summary, storey.entries.length,
        namedZones
          .filter((section) => !storey.entries.some((entry) => entry.section === section))
          .map((section) => ({ zoneKey: section.zoneKey, zoneName: section.zoneName, label: section.label })));
      lines.push(line);
      if (line.collapsed) return;
      storey.entries.forEach(({ section, floor }) => {
        const floorCollapsed = collapsedFloorKeys.has(floorCollapseKey(section.zoneKey, floor.key));
        lines.push({
          key: `floor:${section.zoneKey}/${floor.key}`,
          kind: "floor",
          level: 1,
          zoneKey: section.zoneKey,
          zoneName: section.zoneName,
          floorKey: floor.key,
          floorName: floor.name,
          floorRowIds: [...floor.rowIds],
          ...NO_GROUP_FIELDS,
          taskId: null,
          name: section.label,
          ...summaryFields(floor.summary),
          collapsed: floorCollapsed,
          childCount: floor.items.length,
        });
        if (!floorCollapsed) pushItems(section, floor, null, floor.items, 2, []);
      });
    });
    const looseOf = (section) => section.items.filter((item) => item.kind === "task");
    const noFloor = storeyLine(storeyCollapseKey(""), "", NO_FLOOR_LABEL,
      summarizeTasks(sections.flatMap((section) => looseOf(section).map((item) => item.task))),
      sections.length, []);
    lines.push(noFloor);
    if (!noFloor.collapsed) {
      sections.forEach((section) => {
        const loose = looseOf(section);
        const collapsed = collapsedZoneKeys.has(section.zoneKey);
        lines.push({
          key: `zone:${section.zoneKey}`,
          kind: "zone",
          level: 1,
          zoneKey: section.zoneKey,
          zoneName: section.zoneName,
          floorKey: "",
          floorName: "",
          floorRowIds: [],
          ...NO_GROUP_FIELDS,
          taskId: null,
          name: section.label,
          ...summaryFields(summarizeTasks(loose.map((item) => item.task))),
          collapsed,
          childCount: loose.length,
        });
        if (!collapsed) loose.forEach((item) => lines.push(taskLine(section, item.task, null, null, 2, [])));
      });
    }
    const lookOf = { storey: "floor", floor: "zone", zone: "zone" };
    return lines.map((line) => ({ ...line, layout: "floor", look: lookOf[line.kind] || line.kind }));
  }
}
