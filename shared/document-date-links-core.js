// Liens de dates entre types de document (Synthèse) : paires de types, partenaires d'un N°
// et actions Grist pour recopier une date d'un document sur ses documents liés. Tout est pur.
(function initDocumentDateLinksCore(root, factory) {
  let codification = root && root.GristDocumentCodification;
  if (!codification && typeof module === "object" && module.exports && typeof require === "function") {
    codification = require("./document-codification-core.js");
  }
  const api = factory(codification);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GristDocumentDateLinks = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createDocumentDateLinksCore(codification) {
  "use strict";

  const { zoneKey, levelKey, foldText } = codification;

  const text = (value) => String(value ?? "").trim();
  const normIndice = (value) => text(value).replace(/\s+/g, " ").toLocaleUpperCase("fr");
  const compartmentOf = (entry) => `${zoneKey(entry.zone)}|${levelKey(entry.level)}`;

  // Tri naturel : numérique si les deux N° sont des nombres, sinon alphabétique.
  function compareNumbers(a, b) {
    const x = text(a), y = text(b);
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) return Number(x) - Number(y) || x.localeCompare(y, "fr");
    return x.localeCompare(y, "fr", { numeric: true });
  }

  // --- Paires de types ---

  function getDateLinks(config) {
    const result = [];
    const seen = new Set();
    for (const pair of Array.isArray(config?.dateLinks) ? config.dateLinks : []) {
      if (!Array.isArray(pair)) continue;
      const a = text(pair[0]), b = text(pair[1]);
      const ka = foldText(a), kb = foldText(b);
      if (!ka || !kb || ka === kb) continue;
      if (seen.has(`${ka}\n${kb}`) || seen.has(`${kb}\n${ka}`)) continue;
      seen.add(`${ka}\n${kb}`);
      result.push([a, b]);
    }
    return result;
  }

  function setDateLinks(config, links) {
    const next = { ...(config || {}) };
    delete next.dateLinks;
    const clean = getDateLinks({ dateLinks: links });
    if (clean.length) next.dateLinks = clean;
    return next;
  }

  function validateDateLinks(links) {
    const seen = new Set();
    for (const pair of Array.isArray(links) ? links : []) {
      const a = text(pair?.[0]), b = text(pair?.[1]);
      if (!a && !b) continue;
      if (!a || !b) return "Choisissez les deux types.";
      const ka = foldText(a), kb = foldText(b);
      if (ka === kb) return "Choisissez deux types différents.";
      if (seen.has(`${ka}\n${kb}`) || seen.has(`${kb}\n${ka}`)) return "Ce lien existe déjà.";
      seen.add(`${ka}\n${kb}`);
    }
    return null;
  }

  // --- Partenaires d'un N° ---

  function createLinkIndex(config) {
    const pairs = getDateLinks(config);
    // Groupes de types liés (fermeture transitive) : racine -> types dans l'ordre d'apparition.
    const parent = new Map();
    const names = new Map();
    const find = (key) => {
      while (parent.get(key) !== key) key = parent.get(key);
      return key;
    };
    for (const [a, b] of pairs) {
      for (const name of [a, b]) {
        const key = foldText(name);
        if (!parent.has(key)) { parent.set(key, key); names.set(key, name); }
      }
      parent.set(find(foldText(a)), find(foldText(b)));
    }
    const groups = new Map();
    for (const key of parent.keys()) {
      const root = find(key);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(key);
    }

    const entries = (Array.isArray(config?.documents) ? config.documents : [])
      .filter((entry) => entry && text(entry.number));
    // N° -> entrées du registre. Le registre n'est jamais élagué : un N° peut y figurer plusieurs
    // fois (ancien étage « Introuvable » + nouveau) ; on ne sait alors pas quel document il désigne.
    const byNumber = new Map();
    const byCompartment = new Map();
    for (const entry of entries) {
      const key = foldText(entry.number);
      if (!byNumber.has(key)) byNumber.set(key, []);
      byNumber.get(key).push(entry);
      const compartment = compartmentOf(entry);
      if (!byCompartment.has(compartment)) byCompartment.set(compartment, []);
      byCompartment.get(compartment).push(entry);
    }
    const isAmbiguous = (entry) => byNumber.get(foldText(entry.number)).length > 1;

    function lookup(number) {
      const found = byNumber.get(foldText(number)) || [];
      // N° ambigu : lié (si l'un de ses types l'est) mais sans partenaire ; l'appelant le signale.
      if (found.length > 1) {
        return found.some((entry) => parent.has(foldText(entry.type)))
          ? { linked: true, partners: [], missingTypes: [], ambiguous: true }
          : { linked: false, partners: [], missingTypes: [] };
      }
      const entry = found[0];
      const typeKey = entry ? foldText(entry.type) : "";
      if (!entry || !parent.has(typeKey)) return { linked: false, partners: [], missingTypes: [] };
      const group = groups.get(find(typeKey));
      const candidates = (byCompartment.get(compartmentOf(entry)) || [])
        .filter((other) => other !== entry && foldText(other.type) !== typeKey && group.includes(foldText(other.type)));
      const partners = candidates
        .filter((other) => !isAmbiguous(other))
        .map((other) => ({ number: text(other.number), type: other.type }));
      // Un partenaire au N° ambigu est ignoré : son type compte comme manquant (N° source signalé).
      const present = new Set(partners.map((partner) => foldText(partner.type)));
      const blocked = new Set(candidates.filter(isAmbiguous).map((other) => foldText(other.type)));
      const missingTypes = group
        .filter((key) => key !== typeKey && (!present.has(key) || blocked.has(key)))
        .map((key) => names.get(key));
      return { linked: true, partners, missingTypes };
    }

    return { lookup, numbers: () => [...byNumber.values()].map(([entry]) => text(entry.number)) };
  }

  // --- Actions Grist ---

  function indexRows(rows) {
    const map = new Map();
    for (const row of rows || []) {
      const key = foldText(row.number);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
    return map;
  }

  // Lignes ListePlan d'un partenaire, de son type dans le registre seulement : des lignes anciennes
  // au même N° mais d'un autre type ne se mélangent pas.
  function rowsOfPartner(ctx, partner) {
    const type = foldText(partner.type);
    return (ctx.byNumber.get(foldText(partner.number)) || []).filter((row) => foldText(row.type) === type);
  }

  // Écrit ou efface (date null) l'indice d'un partenaire. Renvoie true si une action est produite.
  function writeToPartner(ctx, partner, indice, rawIndice, date) {
    const mark = `${foldText(partner.number)}\n${indice}`;
    if (ctx.done.has(mark)) return false;
    ctx.done.add(mark);
    const partnerRows = rowsOfPartner(ctx, partner);
    const same = partnerRows.filter((row) => normIndice(row.indice) === indice);
    const before = ctx.upserts.length + ctx.deletes.length;
    const remove = (row) => {
      ctx.removed.add(row.id);
      ctx.deletes.push(["RemoveRecord", ctx.table, row.id]);
    };

    if (date) {
      if (!same.length) {
        const model = partnerRows[0];
        if (!model) return false;
        ctx.upserts.push(["AddRecord", ctx.table, null, {
          NumeroDocument: partner.number,
          Type_document: model.type || partner.type,
          Designation: model.designation,
          Nom_projet: ctx.projectValue,
          Zone: model.zone,
          Indice: rawIndice,
          DateDiffusion: date,
          Service: model.service,
        }]);
      } else {
        if (same[0].date !== date) ctx.upserts.push(["UpdateRecord", ctx.table, same[0].id, { DateDiffusion: date }]);
        same.slice(1).forEach(remove);
      }
    } else if (same.length) {
      // Lignes restantes : on déduit celles déjà supprimées pour d'autres indices dans cet appel.
      const remaining = partnerRows.filter((row) => !ctx.removed.has(row.id) && !same.includes(row)).length;
      if (remaining > 0) {
        same.forEach(remove);
      } else {
        ctx.upserts.push(["UpdateRecord", ctx.table, same[0].id, { Indice: null, DateDiffusion: null }]);
        same.slice(1).forEach(remove);
      }
    }
    return ctx.upserts.length + ctx.deletes.length > before;
  }

  function newContext(rows, table, projectValue) {
    return { byNumber: indexRows(rows), table, projectValue, upserts: [], deletes: [], done: new Set(), removed: new Set() };
  }

  function buildLinkedDateActions({ rows, index, changes, table, projectValue }) {
    const ctx = newContext(rows, table, projectValue);
    const written = [];
    const missing = [];
    const seen = new Set();
    const list = [];
    for (const change of changes || []) {
      const indice = normIndice(change?.indice);
      const key = `${foldText(change?.number)}\n${indice}`;
      if (!indice || seen.has(key)) continue;
      seen.add(key);
      list.push({ number: text(change.number), indice, rawIndice: text(change.indice), date: change.date || null });
    }
    for (const change of list) {
      const found = index.lookup(change.number);
      if (!found.linked) continue;
      const noRows = found.partners.some((partner) => !rowsOfPartner(ctx, partner).length);
      if ((found.ambiguous || found.missingTypes.length || noRows) && !missing.includes(change.number)) {
        missing.push(change.number);
      }
      for (const partner of found.partners) {
        if (seen.has(`${foldText(partner.number)}\n${change.indice}`)) continue;
        if (writeToPartner(ctx, partner, change.indice, change.rawIndice, change.date) && !written.includes(partner.number)) {
          written.push(partner.number);
        }
      }
    }
    return { upserts: ctx.upserts, deletes: ctx.deletes, written, missing };
  }

  // Rattrapage : date d'un seul côté d'une paire -> copie ; dates différentes -> différence.
  function planDateAlignment({ rows, index, table, projectValue }) {
    const ctx = newContext(rows, table, projectValue);
    const differences = [];
    let copies = 0;
    const numbers = index.numbers().sort(compareNumbers);
    const datesOf = (rows, indice) => {
      const found = [];
      for (const row of rows) {
        if (normIndice(row.indice) === indice && row.date && !found.includes(row.date)) found.push(row.date);
      }
      return found;
    };
    for (let i = 0; i < numbers.length; i++) {
      const a = numbers[i];
      // N° ambigu : aucun partenaire, et il n'est le partenaire de personne (lookup).
      const partners = index.lookup(a).partners;
      for (let j = i + 1; j < numbers.length; j++) {
        const b = numbers[j];
        const partnerB = partners.find((partner) => foldText(partner.number) === foldText(b));
        if (!partnerB) continue;
        const partnerA = index.lookup(b).partners.find((partner) => foldText(partner.number) === foldText(a));
        if (!partnerA) continue;
        // Lignes de chaque côté, du type du registre seulement.
        const rowsA = rowsOfPartner(ctx, partnerA), rowsB = rowsOfPartner(ctx, partnerB);
        const indices = [];
        for (const row of [...rowsA, ...rowsB]) {
          const indice = normIndice(row.indice);
          if (indice && row.date && !indices.some((entry) => entry.indice === indice)) {
            indices.push({ indice, raw: text(row.indice) });
          }
        }
        for (const { indice, raw } of indices) {
          const datesA = datesOf(rowsA, indice), datesB = datesOf(rowsB, indice);
          if (datesA.length === 1 && !datesB.length) {
            if (writeToPartner(ctx, partnerB, indice, raw, datesA[0])) copies++;
          } else if (datesB.length === 1 && !datesA.length) {
            if (writeToPartner(ctx, partnerA, indice, raw, datesB[0])) copies++;
          } else if (datesA.length > 1 || datesB.length > 1 || (datesA.length && datesA[0] !== datesB[0])) {
            differences.push({ a, b, indice, dateA: datesA.join(" / "), dateB: datesB.join(" / ") });
          }
        }
      }
    }
    return { actions: { upserts: ctx.upserts, deletes: ctx.deletes }, copies, differences };
  }

  // Paires zone|niveau ayant les deux types, et N° des documents dont le compartiment n'a pas l'autre.
  // Un N° présent plusieurs fois dans le registre n'est jamais apparié : il compte sans document lié.
  function summarizeLink(config, [typeA, typeB]) {
    const keyA = foldText(typeA), keyB = foldText(typeB);
    const documents = Array.isArray(config?.documents) ? config.documents : [];
    const counts = new Map();
    for (const entry of documents) {
      const key = foldText(text(entry?.number));
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
    const compartments = new Map();
    const unmatched = [];
    const ambiguous = new Set();
    for (const entry of documents) {
      const type = foldText(entry?.type);
      if (type !== keyA && type !== keyB) continue;
      const number = text(entry.number);
      const numberKey = foldText(number);
      if (counts.get(numberKey) > 1) {
        if (!ambiguous.has(numberKey)) unmatched.push(number);
        ambiguous.add(numberKey);
        continue;
      }
      const key = compartmentOf(entry);
      if (!compartments.has(key)) compartments.set(key, { a: [], b: [] });
      compartments.get(key)[type === keyA ? "a" : "b"].push(number);
    }
    let pairs = 0;
    for (const { a, b } of compartments.values()) {
      if (a.length && b.length) pairs++;
      else unmatched.push(...a, ...b);
    }
    return { pairs, unmatched: unmatched.sort(compareNumbers) };
  }

  return {
    getDateLinks, setDateLinks, validateDateLinks, createLinkIndex,
    buildLinkedDateActions, planDateAlignment, summarizeLink,
  };
});
