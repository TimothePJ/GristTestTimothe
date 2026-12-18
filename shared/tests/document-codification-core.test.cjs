const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("../document-codification-core.js");

const HTD = {
  separator: "-", empty: "-",
  segments: [{ kind: "text", value: "HTD" }, { kind: "text", value: "PET" }, { kind: "zone" },
    { kind: "level" }, { kind: "text", value: "SYT" }, { kind: "text", value: "EXE" }, { kind: "type" }],
  zones: [{ name: "ZONE 1A (BAT A3, A4)", code: "Z1A" }, { name: "ZONE 2A (BAT C)", code: "Z2A" }],
  levels: [{ name: "RDB", code: "RCB" }, { name: "RDH", code: "RCH" }, { name: "R01", code: "R+1" }],
  manualFloors: [], documents: [],
  types: [{ type: "PLAN DE RESEAUX", code: "RSX", selected: true, start: 3000, levelStep: 100, zoneStep: 1,
    digits: 0, task: "PLAN DE SYNTHESE RESEAUX NIV {E}", indices: ["0", "A", "B"], emitters: [] }],
};

test("clés : R+1 ≠ R1, accents et casse ignorés, Sans zone vide", () => {
  assert.equal(c.levelKey("R+1"), c.levelKey("r + 1"));
  assert.notEqual(c.levelKey("R+1"), c.levelKey("R1"));
  assert.equal(c.levelKey("R-1"), "rm1");
  assert.equal(c.zoneKey("ZONE 1A (BAT A3, A4)"), c.zoneKey("zone 1a bat a3 a4"));
  assert.equal(c.zoneKey("Sans zone"), "");
});

test("nom hôtel-Dieu : HTD-PET-Z1A-R+1-SYT-EXE-RSX", () => {
  assert.equal(c.formatDocumentName(HTD, { zone: "zone 1a (bat a3, a4)", level: "R01", type: "Plan de réseaux" }),
    "HTD-PET-Z1A-R+1-SYT-EXE-RSX");
});

test("valeur vide → marque « - »", () => {
  assert.equal(c.formatDocumentName(HTD, { zone: "", level: "", type: "PLAN DE RESEAUX" }), "HTD-PET-----SYT-EXE-RSX");
});

test("N° : départ + rang niveau × pas + rang zone × pas, zéros à gauche", () => {
  assert.equal(c.computeDocumentNumber(HTD, { zone: "ZONE 1A (BAT A3, A4)", level: "R01", type: "PLAN DE RESEAUX" }), "3200");
  assert.equal(c.computeDocumentNumber(HTD, { zone: "ZONE 2A (BAT C)", level: "RDB", type: "PLAN DE RESEAUX" }), "3001");
  const padded = { ...HTD, types: [{ ...HTD.types[0], start: 0, levelStep: 100, zoneStep: 0, digits: 4 }] };
  assert.equal(c.computeDocumentNumber(padded, { zone: "ZONE 2A (BAT C)", level: "RDH", type: "PLAN DE RESEAUX" }), "0100");
});

test("codes de zone proposés", () => {
  assert.equal(c.proposeZoneCode("ZONE 1A (BAT A3, A4)"), "Z1A");
  assert.equal(c.proposeZoneCode("Zone 3B (BAT B2-B3)"), "Z3B");
  assert.equal(c.proposeZoneCode("PARKING NORD"), "PARKINGNORD");
});

test("défauts : 4 types de base, tâche trouvée seulement si le motif existe", () => {
  const d = c.createDefaultCodification({ zones: ["ZONE 1A (BAT A3, A4)"], levels: ["RDB"],
    taskPatterns: ["PLAN DE SYNTHESE RESEAUX NIV {E}"] });
  assert.deepEqual(d.types.map((t) => [t.type, t.code, t.start, t.task, t.selected]), [
    ["PLAN DE RESEAUX", "RSX", 1000, "PLAN DE SYNTHESE RESEAUX NIV {E}", true],
    ["PLAN DE RESERVATIONS", "RES", 2000, "", false],
    ["PLAN DE TERMINAUX", "TER", 3000, "", false],
    ["FONDS DE PLAN", "FDP", 4000, "", false],
  ]);
  assert.deepEqual(d.segments, [{ kind: "zone" }, { kind: "level" }, { kind: "type" }]);
  assert.deepEqual(d.zones, [{ name: "ZONE 1A (BAT A3, A4)", code: "Z1A" }]);
  assert.deepEqual(d.levels, [{ name: "RDB", code: "RDB" }]);
});

test("compléter : les manquants à la fin, l'ordre existant gardé", () => {
  const done = c.completeCodification(HTD, { zones: ["ZONE 2A (BAT C)", "ZONE 3A (BAT B3)"], levels: ["R02", "r01"] });
  assert.deepEqual(done.zones.map((z) => z.code), ["Z1A", "Z2A", "Z3A"]);
  assert.deepEqual(done.levels.map((l) => l.name), ["RDB", "RDH", "R01", "R02"]);
  assert.equal(HTD.zones.length, 2);
});

test("enveloppe : autres services et clés inconnues gardés", () => {
  const raw = JSON.stringify({ v: 1, futur: 1, services: { Structure: { a: 1 } } });
  const out = JSON.parse(c.setServiceCodification(raw, "Synthèse", HTD));
  assert.deepEqual(out.services.Structure, { a: 1 });
  assert.equal(out.futur, 1);
  assert.deepEqual(c.getServiceCodification(JSON.stringify(out), "SYNTHESE"), { config: HTD, invalid: false });
  assert.deepEqual(c.getServiceCodification("", "Synthese"), { config: null, invalid: false });
});

test("JSON illisible : lu comme invalide, enregistrement refusé", () => {
  assert.deepEqual(c.getServiceCodification("{oups", "Synthese"), { config: null, invalid: true });
  assert.throws(() => c.setServiceCodification("{oups", "Synthese", HTD), /Codification illisible/);
});

test("indices : rang, suite prolongée, montée après une modification", () => {
  assert.deepEqual(["", "0", "A", "Z", "AA"].map(c.indiceRank), [0, 1, 2, 27, null]);
  assert.deepEqual(c.proposeIndices(["0", "A", "B"], 4), ["0", "A", "B", "C"]);
  assert.deepEqual(c.proposeIndices(["0", "A", "B"], 2), ["0", "A"]);
  assert.deepEqual(c.raiseIndicesAfter(["0", "B", "B"], 1), ["0", "B", "C"]);
  assert.deepEqual(c.raiseIndicesAfter(["0", null, "A"], 0), ["0", null, "A"]);
  assert.deepEqual(c.indiceChoicesAfter("X"), ["Y", "Z"]);
  assert.equal(c.indiceAfter("Z"), "");
});

test("zoneKey : « Sans zone » reconnu après retrait des espaces, comme zoneKeyOf", () => {
  assert.equal(c.zoneKey("Sans zone  "), "");
  assert.equal(c.zoneKey("  sans zone"), "");
  assert.equal(c.zoneKey(" ZONE 1A "), c.zoneKey("ZONE 1A"));
});

test("N° : nombre de chiffres borné à 50 (pas de chaîne géante)", () => {
  const huge = { ...HTD, types: [{ ...HTD.types[0], digits: 99999999 }] };
  const number = c.computeDocumentNumber(huge, { zone: "ZONE 1A (BAT A3, A4)", level: "R01", type: "PLAN DE RESEAUX" });
  assert.ok(number.length <= 50, `longueur ${number.length}`);
  assert.equal(number, "3200".padStart(50, "0"));
});

test("registre : retrouver, ajouter, renommer, élaguer", () => {
  let cfg = c.registerDocuments(HTD, [{ zone: "ZONE 1A (BAT A3, A4)", level: "R01", type: "PLAN DE RESEAUX", number: "3200" }]);
  assert.deepEqual(c.findRegisteredDocument(cfg, { zone: "zone 1a bat a3 a4", level: "r01", type: "plan de reseaux" }), { number: "3200" });
  cfg = c.renameRegisteredNumber(cfg, { oldNumber: "3200", newNumber: "3210" });
  assert.equal(cfg.documents[0].number, "3210");
  assert.equal(c.pruneRegistry(cfg, new Set(["9999"])).documents.length, 0);
});
