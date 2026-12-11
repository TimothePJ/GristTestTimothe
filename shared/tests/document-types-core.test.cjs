const test = require("node:test");
const assert = require("node:assert/strict");
const types = require("../document-types-core.js");

const STRUCTURE = ["COFFRAGE", "ARMATURES", "COUPES", "DÉMOLITION", "NDC"];
const SYNTHESE = ["PLAN DE RESEAUX", "PLAN DE RESERVATIONS", "PLAN DE TERMINAUX", "FONDS DE PLAN"];

test("chaque service a sa liste de base", () => {
  assert.deepEqual(types.getBaseDocumentTypes("Structure"), STRUCTURE);
  assert.deepEqual(types.getBaseDocumentTypes("Synthese"), SYNTHESE);
});

test("le service est reconnu quelle que soit son ecriture", () => {
  assert.deepEqual(types.getBaseDocumentTypes(" Synthèse "), SYNTHESE);
  assert.deepEqual(types.getBaseDocumentTypes("SYNTHESE"), SYNTHESE);
});

test("un service sans liste propre garde celle de Structure", () => {
  assert.deepEqual(types.getBaseDocumentTypes("Topographie"), STRUCTURE);
  assert.deepEqual(types.getBaseDocumentTypes(""), STRUCTURE);
  assert.deepEqual(types.getBaseDocumentTypes(undefined), STRUCTURE);
});

test("la liste rendue est une copie", () => {
  types.getBaseDocumentTypes("Synthese").push("AUTRE");
  assert.deepEqual(types.getBaseDocumentTypes("Synthese"), SYNTHESE);
});

test("type par defaut : NDC en Structure, le premier de la liste en Synthese", () => {
  assert.equal(types.getDefaultDocumentType("Structure"), "NDC");
  assert.equal(types.getDefaultDocumentType("Topographie"), "NDC");
  assert.equal(types.getDefaultDocumentType("Synthese"), "PLAN DE RESEAUX");
});

test("un type de base d'un service n'est pas de base dans l'autre", () => {
  assert.equal(types.isBaseDocumentType("COFFRAGE", "Structure"), true);
  assert.equal(types.isBaseDocumentType("COFFRAGE", "Synthese"), false);
  assert.equal(types.isBaseDocumentType("FONDS DE PLAN", "Synthese"), true);
  assert.equal(types.isBaseDocumentType("FONDS DE PLAN", "Structure"), false);
});

test("la comparaison ignore casse, accents et espaces en trop", () => {
  assert.equal(types.isBaseDocumentType("  plan de  réseaux ", "Synthese"), true);
  assert.equal(types.isBaseDocumentType("Demolition", "Structure"), true);
  assert.equal(types.isBaseDocumentType("", "Structure"), false);
});

test("isAnyBaseDocumentType reconnait les types de base de tous les services", () => {
  assert.equal(types.isAnyBaseDocumentType("NDC"), true);
  assert.equal(types.isAnyBaseDocumentType("Plan de terminaux"), true);
  assert.equal(types.isAnyBaseDocumentType("SUPERPOSITION"), false);
});

test("Projets2.TypeDoc ne sert pas les types de Synthese", () => {
  assert.equal(types.storesCustomTypesInProject("Structure"), true);
  assert.equal(types.storesCustomTypesInProject("Topographie"), true);
  assert.equal(types.storesCustomTypesInProject(""), true);
  assert.equal(types.storesCustomTypesInProject("Synthese"), false);
  assert.equal(types.storesCustomTypesInProject("Synthèse"), false);
});

test("getDocumentTypeSortRank suit la liste du service, les autres types apres", () => {
  assert.equal(types.getDocumentTypeSortRank("Synthese", "PLAN DE RESEAUX"), 0);
  assert.equal(types.getDocumentTypeSortRank("Synthese", "FONDS DE PLAN"), 3);
  assert.equal(types.getDocumentTypeSortRank("Synthese", "COFFRAGE"), 4);
  assert.equal(types.getDocumentTypeSortRank("Structure", "démolition"), 3);
});
