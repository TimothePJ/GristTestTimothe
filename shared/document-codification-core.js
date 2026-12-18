// Codification des documents de la Synthese : clés de comparaison, enveloppe JSON
// rangée par service dans Projets2.Codification, valeurs par défaut, nom, N°,
// indices et registre des documents créés. Tout est pur : rien n'est modifié en place.
(function initDocumentCodificationCore(root, factory) {
  let types = root && root.GristDocumentTypes;
  if (!types && typeof module === "object" && module.exports && typeof require === "function") {
    types = require("./document-types-core.js");
  }
  const api = factory(types);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GristDocumentCodification = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createDocumentCodificationCore(documentTypes) {
  "use strict";

  const SERVICE_KEY = "Synthese";
  // Longueur maximale d'un N° saisi (spec §5.2) ; borne aussi le nombre de chiffres du N° calculé.
  const MAX_CODE_LENGTH = 50;
  const UNREADABLE_MESSAGE = "Codification illisible dans Projets2 : corrigez ou videz la cellule.";
  const DEFAULT_TASK_PATTERNS = Object.freeze({
    "PLAN DE RESEAUX": "PLAN DE SYNTHESE RESEAUX NIV {E}",
    "PLAN DE RESERVATIONS": "PLAN DE SYNTHESE RESERVATIONS NIV {E}",
  });
  const DEFAULT_TYPE_CODES = Object.freeze({
    "PLAN DE RESEAUX": "RSX",
    "PLAN DE RESERVATIONS": "RES",
    "PLAN DE TERMINAUX": "TER",
    "FONDS DE PLAN": "FDP",
  });

  function stripAccents(value) {
    return String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "");
  }

  // Sans accents, en minuscules, espaces réduits, bords retirés.
  function computeFoldText(value) {
    return stripAccents(value).replace(/\s+/g, " ").trim().toLocaleLowerCase("fr");
  }

  // Même règle que zoneKeyOf (syntheseTaskModel.js) : bords retirés d'abord ; "" pour « Sans zone ».
  function computeZoneKey(value) {
    const text = String(value ?? "").trim();
    if (!text || text.toLocaleLowerCase("fr") === "sans zone") return "";
    return stripAccents(text).toLocaleLowerCase("fr").replace(/[^a-z0-9]+/g, "");
  }

  // Même règle que floorKeyOf : « R+1 » → « rp1 », « R-1 » → « rm1 », « R1 » → « r1 ».
  function computeLevelKey(value) {
    return stripAccents(value)
      .toLocaleLowerCase("fr")
      .replace(/\+\s*(?=\d)/g, "p")
      .replace(/[-–−]\s*(?=\d)/g, "m")
      .replace(/[^a-z0-9]+/g, "");
  }

  // Ces clés sont recalculées sur chaque ligne du planning à chaque clic de la fenêtre : le résultat
  // est gardé par texte d'entrée (la règle ne dépend que du texte). Mémoire bornée : vidée au-delà
  // de MEMO_LIMIT entrées. Une valeur qui n'est pas un texte (null, nombre…) est calculée à chaque
  // fois, avec la même conversion qu'avant.
  const MEMO_LIMIT = 5000;
  function memoizeText(compute) {
    const cache = new Map();
    return function memoized(value) {
      if (typeof value !== "string") return compute(value);
      const known = cache.get(value);
      if (known !== undefined) return known;
      const result = compute(value);
      if (cache.size >= MEMO_LIMIT) cache.clear();
      cache.set(value, result);
      return result;
    };
  }

  const foldText = memoizeText(computeFoldText);
  const zoneKey = memoizeText(computeZoneKey);
  const levelKey = memoizeText(computeLevelKey);

  function isCodificationService(service) {
    return foldText(service) === "synthese";
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  // --- Enveloppe JSON ---

  // null : cellule vide ; undefined : illisible.
  function parseEnvelope(raw) {
    const text = String(raw ?? "").trim();
    if (!text) return null;
    try {
      const parsed = JSON.parse(text);
      return isPlainObject(parsed) ? parsed : undefined;
    } catch (error) {
      return undefined;
    }
  }

  function findServiceKey(services) {
    if (!isPlainObject(services)) return null;
    return Object.keys(services).find((key) => isCodificationService(key)) ?? null;
  }

  function getServiceCodification(raw, service) {
    const envelope = parseEnvelope(raw);
    if (envelope === undefined) return { config: null, invalid: true };
    if (envelope === null || !isCodificationService(service)) return { config: null, invalid: false };
    const key = findServiceKey(envelope.services);
    const config = key !== null && isPlainObject(envelope.services[key]) ? envelope.services[key] : null;
    return { config, invalid: false };
  }

  function setServiceCodification(raw, service, config) {
    const envelope = parseEnvelope(raw);
    if (envelope === undefined) throw new Error(UNREADABLE_MESSAGE);
    const base = envelope || {};
    const services = isPlainObject(base.services) ? { ...base.services } : {};
    const key = findServiceKey(services) ?? SERVICE_KEY;
    services[key] = clone(config);
    return JSON.stringify({ ...base, v: base.v ?? 1, services });
  }

  // --- Zones et niveaux ---

  // « Z » suivi du premier mot après « ZONE » ; sinon le nom sans espaces.
  function proposeZoneCode(zoneName) {
    const name = String(zoneName ?? "").trim();
    const match = /^zone\s+([^\s(),;]+)/i.exec(name);
    if (match) return `Z${match[1].toLocaleUpperCase("fr")}`;
    return name.replace(/\s+/g, "");
  }

  function mergeNames(existing, names, key, makeEntry) {
    const list = existing.map((entry) => ({ ...entry }));
    const seen = new Set(list.map((entry) => key(entry.name)));
    (names || []).forEach((name) => {
      const text = String(name ?? "").trim();
      const id = key(text);
      if (!text || !id || seen.has(id)) return;
      seen.add(id);
      list.push(makeEntry(text));
    });
    return list;
  }

  function mergeZones(existing, names) {
    return mergeNames(existing, names, zoneKey, (name) => ({ name, code: proposeZoneCode(name) }));
  }

  function mergeLevels(existing, names) {
    return mergeNames(existing, names, levelKey, (name) => ({ name, code: name }));
  }

  // --- Valeurs par défaut ---

  function createDefaultCodification({ zones = [], levels = [], taskPatterns = [] } = {}) {
    const patterns = new Set(taskPatterns.map(foldText));
    const baseTypes = documentTypes ? documentTypes.getBaseDocumentTypes(SERVICE_KEY) : Object.keys(DEFAULT_TYPE_CODES);
    return {
      separator: "-",
      empty: "-",
      segments: [{ kind: "zone" }, { kind: "level" }, { kind: "type" }],
      zones: mergeZones([], zones),
      levels: mergeLevels([], levels),
      manualFloors: [],
      documents: [],
      types: baseTypes.map((type, index) => {
        const pattern = DEFAULT_TASK_PATTERNS[type] || "";
        const task = pattern && patterns.has(foldText(pattern)) ? pattern : "";
        return {
          type,
          code: DEFAULT_TYPE_CODES[type] || "",
          selected: Boolean(task),
          start: 1000 * (index + 1),
          levelStep: 100,
          zoneStep: 1,
          digits: 0,
          task,
          indices: ["0", "A", "B"],
          emitters: [],
        };
      }),
    };
  }

  // Ajoute à la fin les zones et niveaux du planning absents du réglage.
  function completeCodification(config, { zones = [], levels = [] } = {}) {
    const next = clone(config);
    next.zones = mergeZones(next.zones || [], zones);
    next.levels = mergeLevels(next.levels || [], levels);
    return next;
  }

  // --- Types, nom et N° ---

  function findTypeConfig(config, type) {
    const key = foldText(type);
    if (!key) return null;
    return (config.types || []).find((entry) => foldText(entry.type) === key) || null;
  }

  function codeOf(list, key, keyFn, value) {
    const id = keyFn(value);
    const entry = id ? (list || []).find((item) => keyFn(item.name) === id) : null;
    return entry ? entry.code : String(value ?? "").trim();
  }

  function formatDocumentName(config, { zone, level, type, number }) {
    const typeConfig = findTypeConfig(config, type);
    const values = {
      zone: codeOf(config.zones, zone, zoneKey, zone),
      level: codeOf(config.levels, level, levelKey, level),
      type: typeConfig ? typeConfig.code : String(type ?? "").trim(),
      number: String(number ?? "").trim(),
    };
    const empty = config.empty ?? "-";
    return (config.segments || [])
      .map((segment) => {
        const value = segment.kind === "text" ? String(segment.value ?? "") : values[segment.kind] ?? "";
        return value || empty;
      })
      .join(config.separator ?? "-");
  }

  function rankIn(list, value, keyFn) {
    const id = keyFn(value);
    if (!id) return 0;
    const index = (list || []).findIndex((item) => keyFn(item.name) === id);
    return index === -1 ? 0 : index;
  }

  // Départ + rang du niveau × pas par niveau + rang de la zone × pas par zone.
  // Le nombre de chiffres est borné à MAX_CODE_LENGTH : une faute de frappe (99999999) ne doit pas
  // construire une chaîne géante pour chaque ligne.
  function computeDocumentNumber(config, { zone, level, type }) {
    const typeConfig = findTypeConfig(config, type);
    if (!typeConfig) return "";
    const number = (Number(typeConfig.start) || 0)
      + rankIn(config.levels, level, levelKey) * (Number(typeConfig.levelStep) || 0)
      + rankIn(config.zones, zone, zoneKey) * (Number(typeConfig.zoneStep) || 0);
    return String(number).padStart(Math.min(Number(typeConfig.digits) || 0, MAX_CODE_LENGTH), "0");
  }

  // --- Indices : "" < 0 < A < … < Z (règle de getIndiceRank) ---

  function indiceRank(value) {
    const text = String(value ?? "").trim().toLocaleUpperCase("fr");
    if (!text) return 0;
    if (text === "0") return 1;
    if (/^[A-Z]$/.test(text)) return text.charCodeAt(0) - 63;
    return null;
  }

  function indiceOfRank(rank) {
    if (rank === 1) return "0";
    if (rank >= 2 && rank <= 27) return String.fromCharCode(rank + 63);
    return "";
  }

  function indiceAfter(value) {
    const rank = indiceRank(value);
    return rank === null ? "" : indiceOfRank(rank + 1);
  }

  // Suite prolongée par l'alphabet jusqu'à `count` indices (arrêt après Z).
  function proposeIndices(sequence, count) {
    const result = (sequence || []).slice(0, count);
    while (result.length < count) {
      const next = indiceAfter(result.length ? result[result.length - 1] : "");
      if (!next) break;
      result.push(next);
    }
    return result;
  }

  // Après la modification de l'indice `index`, les suivants restent strictement croissants.
  // Une entrée null (tâche sans indice) est gardée telle quelle.
  function raiseIndicesAfter(indices, index) {
    const result = [...indices];
    let previous = result[index];
    for (let i = index + 1; i < result.length; i += 1) {
      if (result[i] === null || result[i] === undefined) continue;
      const rank = indiceRank(result[i]);
      const previousRank = indiceRank(previous);
      if (rank !== null && previousRank !== null && rank <= previousRank) {
        result[i] = indiceAfter(previous);
      }
      previous = result[i];
    }
    return result;
  }

  function indiceChoicesAfter(previous) {
    const rank = indiceRank(previous);
    if (rank === null) return [];
    const choices = [];
    for (let next = rank + 1; next <= 27; next += 1) choices.push(indiceOfRank(next));
    return choices;
  }

  // --- Registre des documents créés ---

  function sameDocument(entry, target) {
    return zoneKey(entry.zone) === zoneKey(target.zone)
      && levelKey(entry.level) === levelKey(target.level)
      && foldText(entry.type) === foldText(target.type);
  }

  function findRegisteredDocument(config, { zone, level, type }) {
    const entry = (config.documents || []).find((doc) => sameDocument(doc, { zone, level, type }));
    return entry ? { number: entry.number } : null;
  }

  function registerDocuments(config, entries) {
    const next = clone(config);
    const documents = next.documents || [];
    entries.forEach((entry) => {
      const item = { zone: entry.zone, level: entry.level, type: entry.type, number: entry.number };
      const index = documents.findIndex((doc) => sameDocument(doc, item));
      if (index === -1) documents.push(item);
      else documents[index] = item;
    });
    next.documents = documents;
    return next;
  }

  function renameRegisteredNumber(config, { oldNumber, newNumber }) {
    const next = clone(config);
    next.documents = (next.documents || []).map((doc) => (
      doc.number === oldNumber ? { ...doc, number: newNumber } : doc
    ));
    return next;
  }

  function pruneRegistry(config, existingNumbers) {
    const next = clone(config);
    next.documents = (next.documents || []).filter((doc) => existingNumbers.has(doc.number));
    return next;
  }

  return Object.freeze({
    zoneKey,
    levelKey,
    foldText,
    isCodificationService,
    getServiceCodification,
    setServiceCodification,
    proposeZoneCode,
    createDefaultCodification,
    completeCodification,
    formatDocumentName,
    computeDocumentNumber,
    findTypeConfig,
    indiceRank,
    indiceAfter,
    proposeIndices,
    raiseIndicesAfter,
    indiceChoicesAfter,
    findRegisteredDocument,
    registerDocuments,
    renameRegisteredNumber,
    pruneRegistry,
  });
});
