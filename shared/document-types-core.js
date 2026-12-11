// Types de document proposés par service (listes déroulantes de Reference2,
// ListeDePlan, creation-projet). Chaque service a sa liste de base ; le champ
// reste libre : un type hors liste peut toujours être saisi.
//
// Projets2.TypeDoc (types saisis à la main, par projet) est commun à tous les
// services : seule la Synthese ne s'en sert pas, sinon ses types apparaîtraient
// en Structure et inversement. En Synthese, un type saisi à la main reste
// proposé tant qu'un document du service l'utilise.
(function initDocumentTypesCore(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GristDocumentTypes = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createDocumentTypesCore() {
  "use strict";

  const BASE_DOCUMENT_TYPES = Object.freeze({
    Structure: Object.freeze(["COFFRAGE", "ARMATURES", "COUPES", "DÉMOLITION", "NDC"]),
    Synthese: Object.freeze([
      "PLAN DE RESEAUX",
      "PLAN DE RESERVATIONS",
      "PLAN DE TERMINAUX",
      "FONDS DE PLAN",
    ]),
  });
  // Type donné à un document ajouté sans type.
  const DEFAULT_DOCUMENT_TYPE = Object.freeze({
    Structure: "NDC",
    Synthese: "PLAN DE RESEAUX",
  });

  function foldText(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleUpperCase("fr");
  }

  // Topographie et tout service inconnu gardent la liste de Structure.
  function resolveServiceList(service) {
    return foldText(service) === "SYNTHESE" ? "Synthese" : "Structure";
  }

  function getBaseDocumentTypes(service) {
    return [...BASE_DOCUMENT_TYPES[resolveServiceList(service)]];
  }

  function getDefaultDocumentType(service) {
    return DEFAULT_DOCUMENT_TYPE[resolveServiceList(service)];
  }

  function isBaseDocumentType(type, service) {
    const key = foldText(type);
    if (!key) return false;
    return BASE_DOCUMENT_TYPES[resolveServiceList(service)].some((base) => foldText(base) === key);
  }

  // Sert à ne jamais ranger un type de base, de quelque service, dans Projets2.TypeDoc.
  function isAnyBaseDocumentType(type) {
    return Object.keys(BASE_DOCUMENT_TYPES).some((service) => isBaseDocumentType(type, service));
  }

  function storesCustomTypesInProject(service) {
    return resolveServiceList(service) !== "Synthese";
  }

  function getDocumentTypeSortRank(service, type) {
    const list = BASE_DOCUMENT_TYPES[resolveServiceList(service)];
    const key = foldText(type);
    const index = list.findIndex((base) => foldText(base) === key);
    return index === -1 ? list.length : index;
  }

  return Object.freeze({
    BASE_DOCUMENT_TYPES,
    getBaseDocumentTypes,
    getDefaultDocumentType,
    isBaseDocumentType,
    isAnyBaseDocumentType,
    storesCustomTypesInProject,
    getDocumentTypeSortRank,
  });
});
