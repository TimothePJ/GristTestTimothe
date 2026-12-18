const test = require("node:test");
const assert = require("node:assert/strict");
const codif = require("../document-codification-core.js");
const links = require("../document-date-links-core.js");

const T = "ListePlan_NDC_COF", P = "HOTEL DIEU";
const RSX = "PLAN DE RESEAUX", RES = "PLAN DE RESERVATIONS", TER = "PLAN DE TERMINAUX";
const doc = (number, type, zone, level) => ({ zone, level, type, number });
const config = (extra = {}) => ({
  types: [{ type: RSX }, { type: RES }, { type: TER }],
  documents: [
    doc("3000", RSX, "ZONE 1A", "RDB"), doc("5000", TER, "ZONE 1A", "RDB"),
    doc("3100", RSX, "ZONE 1A", "R01"), doc("5100", TER, "ZONE 1A", "R01"),
    doc("3001", RSX, "ZONE 2A", "RDB"), doc("4000", RES, "ZONE 1A", "RDB"),
  ],
  dateLinks: [[RSX, TER]],
  ...extra,
});
const rowOf = (id, number, o = {}) => ({
  id, number, designation: `D-${number}`, type: number.startsWith("3") ? RSX : TER,
  zone: "ZONE 1A", service: "Synthese", indice: "", date: null, ...o,
});
const call = (rows, changes, cfg = config()) => links.buildLinkedDateActions({
  rows, index: links.createLinkIndex(cfg), changes, table: T, projectValue: P,
});

test("getDateLinks nettoie les paires", () => {
  assert.deepEqual(
    links.getDateLinks({ dateLinks: [[RSX, "plan de terminaux "], [TER, RSX], ["X", "x"], ["A", ""], ["", ""]] }),
    [[RSX, "plan de terminaux"]],
  );
  assert.deepEqual(links.getDateLinks({}), []);
});

test("setDateLinks ne modifie pas l'entrée et retire la clé si vide", () => {
  const c = { documents: [1], other: 2 };
  const next = links.setDateLinks(c, [[RSX, TER]]);
  assert.deepEqual(next, { documents: [1], other: 2, dateLinks: [[RSX, TER]] });
  assert.equal("dateLinks" in c, false);
  assert.equal("dateLinks" in links.setDateLinks(config(), []), false);
});

test("validateDateLinks", () => {
  assert.equal(links.validateDateLinks([[RSX, ""]]), "Choisissez les deux types.");
  assert.equal(links.validateDateLinks([["A", "a"]]), "Choisissez deux types différents.");
  assert.equal(links.validateDateLinks([["A", "B"], ["B", "A"]]), "Ce lien existe déjà.");
  assert.equal(links.validateDateLinks([]), null);
  assert.equal(links.validateDateLinks([["", ""]]), null);
});

test("createLinkIndex : partenaires, types manquants, non liés", () => {
  const index = links.createLinkIndex(config());
  assert.deepEqual(index.lookup("3000").partners, [{ number: "5000", type: TER }]);
  assert.equal(index.lookup("5000").partners[0].number, "3000");
  assert.deepEqual(index.lookup("3001"), { linked: true, partners: [], missingTypes: [TER] });
  assert.equal(index.lookup("4000").linked, false);
  assert.equal(index.lookup("9999").linked, false);
  const zoned = config({ documents: [doc("3000", RSX, "Zone 1A", "RDB"), doc("5000", TER, "ZONE 1A", "RDB")] });
  assert.equal(links.createLinkIndex(zoned).lookup("3000").partners.length, 1);
});

test("createLinkIndex : fermeture transitive et type absent de config.types", () => {
  const index = links.createLinkIndex(config({ dateLinks: [[RSX, TER], [TER, RES]] }));
  assert.deepEqual(index.lookup("3000").partners.map((p) => p.number).sort(), ["4000", "5000"]);
  const noTypes = config({ types: [] });
  assert.equal(links.createLinkIndex(noTypes).lookup("3000").partners.length, 1);
});

test("écriture : deux lignes « 0 » -> première mise à jour, seconde supprimée", () => {
  const rows = [rowOf(1, "3000", { indice: "0" }), rowOf(11, "5000", { indice: "0" }), rowOf(12, "5000", { indice: "0" })];
  const r = call(rows, [{ number: "3000", indice: "0", date: "2026-12-15" }]);
  assert.deepEqual(r.upserts, [["UpdateRecord", T, 11, { DateDiffusion: "2026-12-15" }]]);
  assert.deepEqual(r.deletes, [["RemoveRecord", T, 12]]);
  assert.deepEqual(r.written, ["5000"]);
  assert.deepEqual(r.missing, []);
});

test("écriture : partenaire sans cet indice -> AddRecord copié", () => {
  const rows = [rowOf(1, "3000", { indice: "A" }), rowOf(13, "5000", { designation: "HTD-PET-Z1A-RDB-SYT-EXE-TER" })];
  const r = call(rows, [{ number: "3000", indice: "A", date: "2026-12-15" }]);
  assert.deepEqual(r.upserts, [["AddRecord", T, null, {
    NumeroDocument: "5000", Type_document: TER, Designation: "HTD-PET-Z1A-RDB-SYT-EXE-TER",
    Nom_projet: P, Zone: "ZONE 1A", Indice: "A", DateDiffusion: "2026-12-15", Service: "Synthese",
  }]]);
  assert.deepEqual(r.written, ["5000"]);
});

test("écriture : deux sens et prévision", () => {
  const rows = [rowOf(1, "3000", { indice: "0" }), rowOf(2, "5000", { indice: "0" })];
  const back = call(rows, [{ number: "5000", indice: "0", date: "2026-12-15" }]);
  assert.deepEqual(back.upserts, [["UpdateRecord", T, 1, { DateDiffusion: "2026-12-15" }]]);
  assert.deepEqual(back.written, ["3000"]);
  const prev = [rowOf(1, "3000", { indice: "Prev 0" }), rowOf(2, "5000", { indice: "PREV 0" })];
  const r = call(prev, [{ number: "3000", indice: "Prev 0", date: "2026-12-15" }]);
  assert.deepEqual(r.upserts, [["UpdateRecord", T, 2, { DateDiffusion: "2026-12-15" }]]);
});

test("écriture sur une ligne sans date : mise à jour de la première", () => {
  const rows = [rowOf(1, "3000", { indice: "0" }), rowOf(2, "5000", { indice: "0", date: null }), rowOf(3, "5000", { indice: "0", date: "2026-01-01" })];
  const r = call(rows, [{ number: "3000", indice: "0", date: "2026-12-15" }]);
  assert.deepEqual(r.upserts, [["UpdateRecord", T, 2, { DateDiffusion: "2026-12-15" }]]);
  assert.deepEqual(r.deletes, [["RemoveRecord", T, 3]]);
});

test("effacement", () => {
  const two = [rowOf(1, "3000", { indice: "0" }), rowOf(21, "5000", { indice: "0", date: "2026-12-15" }), rowOf(22, "5000", { indice: "A" })];
  const a = call(two, [{ number: "3000", indice: "0", date: null }]);
  assert.deepEqual(a.deletes, [["RemoveRecord", T, 21]]);
  assert.deepEqual(a.upserts, []);
  const one = [rowOf(1, "3000", { indice: "0" }), rowOf(21, "5000", { indice: "0", date: "2026-12-15" })];
  const b = call(one, [{ number: "3000", indice: "0", date: null }]);
  assert.deepEqual(b.upserts, [["UpdateRecord", T, 21, { Indice: null, DateDiffusion: null }]]);
  assert.deepEqual(b.deletes, []);
});

test("effacement de plusieurs indices : le partenaire garde une ligne vidée", () => {
  const rows = [
    rowOf(1, "3000", { indice: "0" }), rowOf(2, "3000", { indice: "A" }),
    rowOf(21, "5000", { indice: "0", date: "2026-12-15" }), rowOf(22, "5000", { indice: "A", date: "2026-12-16" }),
  ];
  const r = call(rows, [{ number: "3000", indice: "0", date: null }, { number: "3000", indice: "A", date: null }]);
  assert.deepEqual(r.deletes, [["RemoveRecord", T, 21]]);
  assert.deepEqual(r.upserts, [["UpdateRecord", T, 22, { Indice: null, DateDiffusion: null }]]);
});

test("partenaire dans le même geste, date déjà égale, doublons", () => {
  const rows = [rowOf(1, "3000", { indice: "0" }), rowOf(2, "5000", { indice: "0" })];
  const both = call(rows, [
    { number: "3000", indice: "0", date: "2026-12-15" }, { number: "5000", indice: "0", date: "2026-12-15" },
  ]);
  assert.deepEqual([both.upserts, both.deletes, both.written], [[], [], []]);
  const equal = call([rowOf(1, "3000", { indice: "0" }), rowOf(2, "5000", { indice: "0", date: "2026-12-15" })],
    [{ number: "3000", indice: "0", date: "2026-12-15" }]);
  assert.deepEqual([equal.upserts, equal.deletes, equal.written], [[], [], []]);
  const dup = call(rows, [
    { number: "3000", indice: "0", date: "2026-12-15" }, { number: "3000", indice: " 0 ", date: "2026-12-15" },
  ]);
  assert.equal(dup.upserts.length, 1);
});

test("missing", () => {
  const rows = [rowOf(1, "3000", { indice: "0" }), rowOf(2, "3001", { indice: "0" }), rowOf(3, "3100", { indice: "0" }), rowOf(4, "4000", { indice: "0", type: RES })];
  const r = call(rows, [
    { number: "3001", indice: "0", date: "2026-12-15" },
    { number: "3100", indice: "0", date: "2026-12-15" },
    { number: "4000", indice: "0", date: "2026-12-15" },
  ]);
  assert.deepEqual(r.missing, ["3001", "3100"]);
  assert.deepEqual([r.upserts, r.deletes, r.written], [[], [], []]);
  assert.deepEqual(call(rows, [{ number: "4000", indice: "0", date: "2026-12-15" }]).missing, []);
});

test("planDateAlignment", () => {
  const rows = [
    rowOf(1, "3000", { indice: "0", date: "2026-12-01" }), rowOf(2, "5000", { indice: "A" }),
    rowOf(3, "3100", { indice: "A", date: "2026-12-05" }), rowOf(4, "5100", { indice: "A", date: "2026-12-08" }),
    rowOf(5, "5100", { indice: "B", date: "2026-12-09" }), rowOf(6, "3100", { indice: "C" }),
  ];
  const r = links.planDateAlignment({ rows, index: links.createLinkIndex(config()), table: T, projectValue: P });
  assert.equal(r.copies, 2);
  assert.deepEqual(r.differences, [{ a: "3100", b: "5100", indice: "A", dateA: "2026-12-05", dateB: "2026-12-08" }]);
  const add = r.actions.upserts.filter((u) => u[0] === "AddRecord");
  assert.equal(add.length, 2);
  assert.ok(add.some((u) => u[3].NumeroDocument === "5000" && u[3].Indice === "0" && u[3].DateDiffusion === "2026-12-01"));
  assert.ok(add.some((u) => u[3].NumeroDocument === "3100" && u[3].Indice === "B" && u[3].DateDiffusion === "2026-12-09"));
});

test("summarizeLink", () => {
  assert.deepEqual(links.summarizeLink(config(), [RSX, TER]), { pairs: 2, unmatched: ["3001"] });
});

// Registre jamais élagué : 5000 y figure deux fois (ancien étage + nouveau).
const twice = () => config({ documents: [
  doc("3000", RSX, "ZONE 1A", "RDB"), doc("5000", TER, "ZONE 1A", "RDB"),
  doc("3100", RSX, "ZONE 1A", "R01"), doc("5100", TER, "ZONE 1A", "R01"),
  doc("3001", RSX, "ZONE 2A", "RDB"), doc("5000", TER, "ZONE 2A", "RDB"),
] });

test("N° présent deux fois dans le registre : ni partenaire ni écriture, signalé", () => {
  const index = links.createLinkIndex(twice());
  assert.deepEqual(index.lookup("5000"), { linked: true, partners: [], missingTypes: [], ambiguous: true });
  assert.deepEqual(index.lookup("3000").partners, []);
  assert.deepEqual(index.lookup("3001").partners, []);
  assert.deepEqual(index.lookup("3100").partners, [{ number: "5100", type: TER }]);
  const rows = [rowOf(1, "3000", { indice: "0" }), rowOf(2, "5000", { indice: "0" }), rowOf(3, "3001", { zone: "ZONE 2A" })];
  const r = call(rows, [{ number: "3000", indice: "0", date: "2026-12-15" }], twice());
  assert.deepEqual([r.upserts, r.deletes, r.written, r.missing], [[], [], [], ["3000"]]);
  const back = call(rows, [{ number: "5000", indice: "0", date: "2026-12-15" }], twice());
  assert.deepEqual([back.upserts, back.deletes, back.written, back.missing], [[], [], [], ["5000"]]);
  const cleared = call(rows, [{ number: "5000", indice: "0", date: null }], twice());
  assert.deepEqual([cleared.upserts, cleared.deletes, cleared.written], [[], [], []]);
});

test("N° présent deux fois mais d'un type sans lien : non lié, jamais signalé", () => {
  const cfg = config({ documents: [...config().documents, doc("4000", RES, "ZONE 2A", "RDB")] });
  assert.equal(links.createLinkIndex(cfg).lookup("4000").linked, false);
  const r = call([rowOf(4, "4000", { indice: "0", type: RES })], [{ number: "4000", indice: "0", date: "2026-12-15" }], cfg);
  assert.deepEqual([r.upserts, r.deletes, r.written, r.missing], [[], [], [], []]);
});

test("planDateAlignment et summarizeLink : un N° ambigu n'est ni copié ni compté comme paire", () => {
  const rows = [
    rowOf(1, "3000", { indice: "0", date: "2026-12-01" }), rowOf(2, "5000", { indice: "A" }),
    rowOf(3, "3100", { indice: "A", date: "2026-12-05" }), rowOf(4, "5100"),
    rowOf(5, "3001", { zone: "ZONE 2A", indice: "B", date: "2026-12-07" }),
  ];
  const r = links.planDateAlignment({ rows, index: links.createLinkIndex(twice()), table: T, projectValue: P });
  assert.equal(r.copies, 1);
  assert.deepEqual(r.differences, []);
  assert.deepEqual(r.actions.upserts.map((u) => u[3].NumeroDocument), ["5100"]);
  assert.deepEqual(links.summarizeLink(twice(), [RSX, TER]), { pairs: 1, unmatched: ["3000", "3001", "5000"] });
});

test("lignes du partenaire d'un autre type que celui du registre : ignorées", () => {
  // 5000 a une ancienne ligne « PLAN DE RESERVATIONS » ; le partenaire attendu est « PLAN DE TERMINAUX ».
  const old = rowOf(11, "5000", { indice: "0", type: RES, date: "2026-11-01" });
  const rows = [rowOf(1, "3000", { indice: "0", date: "2026-12-01" }), old, rowOf(12, "5000")];
  const r = call(rows, [{ number: "3000", indice: "0", date: "2026-12-15" }]);
  assert.deepEqual(r.upserts, [["AddRecord", T, null, {
    NumeroDocument: "5000", Type_document: TER, Designation: "D-5000",
    Nom_projet: P, Zone: "ZONE 1A", Indice: "0", DateDiffusion: "2026-12-15", Service: "Synthese",
  }]]);
  assert.deepEqual([r.deletes, r.written, r.missing], [[], ["5000"], []]);
  // Effacement : l'ancienne ligne n'est jamais supprimée.
  const cleared = call(rows, [{ number: "3000", indice: "0", date: null }]);
  assert.deepEqual([cleared.upserts, cleared.deletes], [[], []]);
  // Seulement des lignes d'un autre type : rien d'écrit, signalé.
  const only = call([rows[0], old], [{ number: "3000", indice: "0", date: "2026-12-15" }]);
  assert.deepEqual([only.upserts, only.deletes, only.written, only.missing], [[], [], [], ["3000"]]);
  // Rattrapage : la date de l'ancienne ligne ne compte pas, celle de 3000 est recopiée.
  const plan = links.planDateAlignment({ rows, index: links.createLinkIndex(config()), table: T, projectValue: P });
  assert.deepEqual(plan.differences, []);
  assert.equal(plan.copies, 1);
  assert.deepEqual(plan.actions.upserts[0][3].Type_document, TER);
});

test("dateLinks survit aux fonctions de codification", () => {
  const c = config();
  const raw = codif.setServiceCodification("", "Synthese", c);
  assert.deepEqual(codif.getServiceCodification(raw, "Synthese").config.dateLinks, [[RSX, TER]]);
  assert.deepEqual(codif.registerDocuments(c, [doc("6000", TER, "ZONE 3", "RDB")]).dateLinks, [[RSX, TER]]);
  assert.deepEqual(codif.completeCodification(c, { zones: ["ZONE 9"] }).dateLinks, [[RSX, TER]]);
});
