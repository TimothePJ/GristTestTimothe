import test from "node:test";
import assert from "node:assert/strict";

import {
  NO_FORMWORK_REASONS,
  buildArmatureLinkActions,
  buildArmatureLinkModel,
  levelLabel,
  proposeFormwork,
  proposeLinks,
  readName,
} from "../assets/js/services/armatureLinkModel.js";

// Une ligne Planning_Projet comme la renvoie grist.docApi.fetchTable (colonnes par leur id).
function row(id, fields = {}) {
  return {
    id,
    NomProjet: "PROJET",
    ID2: "",
    Taches: "",
    Type_doc: "",
    Zone: "",
    Groupe: "",
    Service: "Structure",
    Ligne_planning: null,
    Nom_XML: "",
    Demarrages_travaux: null,
    ...fields,
  };
}

const cof = (id, name, zone, group = "", extra = {}) =>
  row(id, { ID2: String(id), Taches: name, Type_doc: "COFFRAGE", Zone: zone, Groupe: group, ...extra });
const arm = (id, name, zone, group = "", extra = {}) =>
  row(id, { ID2: String(id), Taches: name, Type_doc: "ARMATURES", Zone: zone, Groupe: group, ...extra });

// ---------------------------------------------------------------------------------------------
// Lecture du niveau dans un nom
// ---------------------------------------------------------------------------------------------

test("readName : un étage s'écrit R+1, R01, 1er ETAGE ou Pht-R+1 et donne le même niveau", () => {
  for (const name of [
    "PH R+1- Dalles",
    "PH 1er ETAGE - COF",
    "Verticaux R01",
    "Pht-R+1- Coffrage",
    "PET_HD_STR_EXE_PL_Z01_R01",
    "BAT QSO18  -  R+1  -  Poteaux/Voiles",
    "Plancher haut R+1 - Verticaux - Arm",
  ]) {
    assert.deepEqual(readName(name).levels, ["E1"], name);
  }
  assert.deepEqual(readName("PH 2eme ETAGE - DALLES").levels, ["E2"]);
  assert.deepEqual(readName("Plan PH R+10").levels, ["E10"], "R+10 n'est pas R+1");
});

test("readName : un sous-sol s'écrit SS1, S01, 1er SOUS-SOL ou Sous-Sol 1", () => {
  for (const name of [
    "PH 1er SOUS-SOL - POUTRES",
    "PBAS 1er SOUS-SOL - COF",
    "PH S01 - COF",
    "Dallage SS1",
    "PH Sous-Sol 1 : Armatures des verticaux du local CPCU",
    "PET_HD_STR_EXE_PL_Z04_SS1",
    "BAT QSP 10 - Z1  -  S01  -  Poutres",
  ]) {
    assert.deepEqual(readName(name).levels, ["B1"], name);
  }
  assert.deepEqual(readName("Plancher haut S2- Coffrage").levels, ["B2"]);
  assert.deepEqual(readName("PB SS3 - Semelles isolées").levels, ["B3"]);
});

test("readName : rez-de-chaussée, RDC bas et haut, rez-de-jardin", () => {
  assert.deepEqual(readName("PH REZ DE CHAUSSEE - VOILES").levels, ["RDC"]);
  assert.deepEqual(readName("Plancher haut RDC").levels, ["RDC"]);
  assert.deepEqual(readName("PET_HD_STR_EXE_PL_Z04_RDCB").levels, ["RDCB"]);
  assert.deepEqual(readName("Armatures des verticaux RDC Bas").levels, ["RDCB"]);
  assert.deepEqual(readName("PET_HD_STR_EXE_PL_Z02A_RDCH").levels, ["RDCH"]);
  assert.deepEqual(readName("Dalles RDC Haut").levels, ["RDCH"]);
  assert.deepEqual(readName("PH RDJ - COF").levels, ["RDJ"]);
});

test("readName : plancher haut ou bas", () => {
  assert.equal(readName("PH R+1- Dalles").side, "PH");
  assert.equal(readName("Pht-R+2- Coffrage").side, "PH");
  assert.equal(readName("Plancher haut S1- Coffrage").side, "PH");
  assert.equal(readName("PBAS 1er SOUS-SOL - COF").side, "PB");
  assert.equal(readName("PB SS2 - Dallage").side, "PB");
  assert.equal(readName("CARNEAUX + DALLES BASSES").side, "PB");
  assert.equal(readName("Dalle basse RDC").side, "PB");
  assert.equal(readName("Plancher bas S2-Fondations - Arm").side, "PB");
  assert.equal(readName("Verticaux R01").side, "");
});

test("readName : fondations, longrines, têtes de pieux, RSO", () => {
  for (const name of ["FONDATIONS", "LONGRINES", "RSO", "TËTE DE PIEUX", "PET_HD_STR_EXE_PL_Z04_FON", "Fondations Bloc1"]) {
    assert.equal(readName(name).foundation, true, name);
  }
  assert.equal(readName("PH R+1- Dalles").foundation, false);
});

test("readName : plusieurs niveaux, ou aucun", () => {
  assert.deepEqual(readName("PH R+1 / PH R+2 / PH R+3 Armatures des ouvrages divers du bâtiment B4").levels, ["E1", "E2", "E3"]);
  assert.deepEqual(readName("PH RDC Bas - PH RDC Haut : Armatures du local groupe électrogène").levels, ["RDCB", "RDCH"]);
  assert.deepEqual(readName("Tous Niveaux : Armatures de l'escalier B4").levels, []);
  assert.deepEqual(readName("Armatures de l'escalier B3-1 et de l'ascenseur 15").levels, []);
  assert.deepEqual(readName("PET-HTD-Z3B-TNX-GO-EXE-ELE-7147-0-ELEVATION REFENT N°7").levels, []);
});

test("levelLabel : le niveau écrit comme sur le chantier", () => {
  assert.equal(levelLabel("E1"), "R+1");
  assert.equal(levelLabel("B2"), "SS2");
  assert.equal(levelLabel("RDC"), "RDC");
  assert.equal(levelLabel("RDCB"), "RDC bas");
  assert.equal(levelLabel("RDCH"), "RDC haut");
  assert.equal(levelLabel("RDJ"), "RDJ");
});

// ---------------------------------------------------------------------------------------------
// Proposition d'un coffrage pour une armature (même zone)
// ---------------------------------------------------------------------------------------------

function candidates(list) {
  return list.map(([id, name]) => ({ id, name }));
}

test("proposeFormwork : ERA — même niveau, PH plutôt que PBAS, fondations, dalles basses", () => {
  const zone1 = candidates([
    [1, "FONDATIONS - COF"],
    [2, "PBAS 1er SOUS-SOL - COF"],
    [3, "PH 1er SOUS-SOL - COF"],
    [4, "PH REZ DE CHAUSSEE - COF"],
    [5, "PH 1er ETAGE - COF"],
    [6, "PH 2eme ETAGE - COF"],
  ]);
  const pick = (name) => proposeFormwork({ name }, zone1).formworkId;
  assert.equal(pick("PH 1er SOUS-SOL - POUTRES"), 3);
  assert.equal(pick("PH 1er SOUS-SOL - VOILES"), 3);
  assert.equal(pick("CARNEAUX + DALLES BASSES"), 2);
  assert.equal(pick("PH REZ DE CHAUSSEE - VOILES"), 4);
  assert.equal(pick("PH 2eme ETAGE - DALLES"), 6);
  assert.equal(pick("FONDATIONS"), 1);
  assert.equal(pick("LONGRINES"), 1);
  assert.equal(pick("RSO"), 1);
});

test("proposeFormwork : VENTADOUR — le nom du coffrage en tête, PB et PH du même niveau", () => {
  const zone = candidates([
    [10, "PB SS3"],
    [11, "PB SS2"],
    [12, "PH SS2"],
    [13, "PH SS1"],
    [14, "PH RDC"],
    [15, "PH R+1"],
  ]);
  const pick = (name) => proposeFormwork({ name }, zone).formworkId;
  assert.equal(pick("PB SS3 - Dalle - Radier"), 10);
  assert.equal(pick("PB SS3 - Semelles isolées"), 10);
  assert.equal(pick("PB SS2 - Dallage"), 11);
  assert.equal(pick("PH SS2 - Poteaux"), 12);
  assert.equal(pick("PH SS1 - Voiles"), 13);
  assert.equal(pick("PH R+1- Poutres"), 15);
});

test("proposeFormwork : FNV — « 1er ETAGE » côté coffrage, « R+1 » côté armature, dallage bas vers le PH du niveau", () => {
  const zone = candidates([
    [20, "FONDATIONS / Dallage - COF"],
    [21, "PH RDJ - COF"],
    [22, "PH RDC - COF"],
    [23, "PH 1er ETAGE - COF"],
    [24, "PH 2eme ETAGE - COF"],
  ]);
  const pick = (name) => proposeFormwork({ name }, zone).formworkId;
  assert.equal(pick("BAT QSO18 -  Fondations"), 20);
  assert.equal(pick("BAT QSO18  -  PB RDJ  -  Dallage"), 21);
  assert.equal(pick("BAT QSO18  -  RDJ  -  Poutres"), 21);
  assert.equal(pick("BAT QSO18  -  RDC  -  Planchers"), 22);
  assert.equal(pick("BAT QSO18  -  R+1  -  Poteaux/Voiles"), 23);
  assert.equal(pick("BAT QSO18  -  R+2  -  Poteaux/Voiles"), 24);
});

test("proposeFormwork : CACHAN — « R+1 » côté coffrage, « R01 » côté armature", () => {
  const zone = candidates([
    [30, "FONDATION"],
    [31, "SS1"],
    [32, "RDC"],
    [33, "R+1"],
    [34, "R+2"],
  ]);
  const pick = (name) => proposeFormwork({ name }, zone).formworkId;
  assert.equal(pick("Fondations"), 30);
  assert.equal(pick("Dallage SS1"), 31);
  assert.equal(pick("Plancher haut SS1"), 31);
  assert.equal(pick("Verticaux RDC"), 32);
  assert.equal(pick("Poutres R01"), 33);
  assert.equal(pick("Plancher haut R02"), 34);
});

test("proposeFormwork : HOTEL DIEU — codes de fichier côté coffrage, phrases côté armature", () => {
  const zone = candidates([
    [40, "PET_HD_STR_EXE_PL_Z04_RDCB"],
    [41, "PET_HD_STR_EXE_PL_Z04_RDCH"],
    [42, "PET_HD_STR_EXE_PL_Z04_R01"],
    [43, "PET_HD_STR_EXE_PL_Z04_SS1"],
    [44, "PET_HD_STR_EXE_PL_Z04_FON"],
  ]);
  const pick = (name) => proposeFormwork({ name }, zone).formworkId;
  assert.equal(pick("Armatures des verticaux RDC Bas"), 40);
  assert.equal(pick("Armatures des dalles RDC Haut"), 41);
  assert.equal(pick("Armatures des poutres du SS1"), 43);
  assert.equal(pick("Armatures des longrines et têtes de pieux"), 44);
  assert.equal(pick("Poutres R+1"), 42);
});

test("proposeFormwork : un nom identique au coffrage (sans « COF » ni « ARM ») l'emporte", () => {
  const era = candidates([
    [50, "GRUE - COFFRAGE"],
    [51, "BASE VIE - COFFRAGE"],
    [54, "FONDATIONS RAMPE - COF"],
  ]);
  assert.equal(proposeFormwork({ name: "GRUE ARM" }, era).formworkId, 50);
  assert.equal(proposeFormwork({ name: "BASE VIE ARM" }, era).formworkId, 51);
  assert.equal(proposeFormwork({ name: "GRUE ARM" }, era).reason, "même nom");

  const ventadour = candidates([[52, "Escalier 01"], [55, "Escalier 02"]]);
  assert.equal(proposeFormwork({ name: "Escalier 01" }, ventadour).formworkId, 52);

  const iena = candidates([[53, "Plan d'Escalier 1- Coffrage"], [56, "Plan d'Escalier 2- Coffrage"]]);
  assert.equal(proposeFormwork({ name: "Plan d'Escalier 1  : Armatures" }, iena).formworkId, 53);
});

test("proposeFormwork : sans niveau, le coffrage dont tout le nom se retrouve dans celui de l'armature", () => {
  const qso11 = candidates([[90, "CARNET TNX - COF"], [91, "PH RDC - COF"]]);
  assert.deepEqual(
    proposeFormwork({ name: "BAT QSO11  -  Carnet de ferraillage - TNX" }, qso11),
    { formworkId: 90, reason: "nom du coffrage dans celui de l'armature" }
  );
  const grues = candidates([[92, "Coffrage Fondations Grue G14"], [93, "Coffrage Fondations Grue G15"]]);
  assert.equal(proposeFormwork({ name: "FERRAILLAGE  GRUE G14 -  Fondations" }, grues).formworkId, 92);
  const nested = candidates([[94, "GRUE"], [95, "GRUE G14"]]);
  assert.equal(proposeFormwork({ name: "Armatures GRUE G14" }, nested).formworkId, 95, "le nom le plus complet");
});

test("proposeFormwork : rien de sûr, rien de proposé — et la raison est dite", () => {
  const zone = candidates([
    [60, "PH R+1 - COF"],
    [61, "PH R+1 bis - COF"],
    [62, "PH R+2 - COF"],
  ]);
  const ambiguous = proposeFormwork({ name: "R+1 - Poutres" }, zone);
  assert.equal(ambiguous.formworkId, null);
  assert.equal(ambiguous.reason, NO_FORMWORK_REASONS.several);

  const multi = proposeFormwork({ name: "PH R+1 / PH R+2 Armatures" }, zone);
  assert.equal(multi.formworkId, null);
  assert.equal(multi.reason, NO_FORMWORK_REASONS.manyLevels);

  const missing = proposeFormwork({ name: "R+5 - Dalles" }, zone);
  assert.equal(missing.formworkId, null);
  assert.equal(missing.reason, "aucun coffrage R+5 dans la zone");

  const unreadable = proposeFormwork({ name: "Armatures des ouvertures dans les voiles" }, zone);
  assert.equal(unreadable.formworkId, null);
  assert.equal(unreadable.reason, NO_FORMWORK_REASONS.noLevel);

  assert.equal(proposeFormwork({ name: "R+1 - Poutres" }, []).reason, NO_FORMWORK_REASONS.noFormwork);
});

test("proposeFormwork : un niveau RDC bas trouve le coffrage RDC s'il n'y a pas de RDC bas", () => {
  const zone = candidates([[70, "PH RDC - COF"], [71, "PH R+1 - COF"]]);
  assert.equal(proposeFormwork({ name: "Dalles RDC Bas" }, zone).formworkId, 70);
});

test("proposeFormwork : une armature de niveau ne va pas sur un coffrage de fondations du même niveau s'il y en a un autre", () => {
  const zone = candidates([[80, "FONDATIONS / PB S01 - COF"], [81, "PH S01 - COF"]]);
  assert.equal(proposeFormwork({ name: "S01 - Poutres" }, zone).formworkId, 81);
});

// ---------------------------------------------------------------------------------------------
// Modèle de la fenêtre : zones, armatures, coffrages, liens existants
// ---------------------------------------------------------------------------------------------

test("buildArmatureLinkModel : armatures et coffrages du projet, rangés par zone, liens existants lus (zone + groupe)", () => {
  const rows = [
    cof(1, "PH R+1", "ZONE 01", "6"),
    cof(2, "PH R+2", "ZONE 01", "7"),
    cof(3, "PH R+1", "ZONE 02", "6"),
    arm(10, "PH R+1- Dalles", "ZONE 01", "6"),
    arm(11, "PH R+2- Dalles", "zone 01", "7"),
    arm(12, "PH R+1- Dalles", "ZONE 02", ""),
    arm(13, "PH R+3- Dalles", "ZONE 01", "9"),
    arm(14, "Escalier 01", "", ""),
    arm(99, "Autre projet", "ZONE 01", "6", { NomProjet: "AUTRE" }),
    row(20, { Taches: "NDC", Type_doc: "NDC", Zone: "ZONE 01", Groupe: "6" }),
  ];
  const model = buildArmatureLinkModel(rows, { projectName: "PROJET" });

  assert.deepEqual(model.zones.map((zone) => zone.label), ["ZONE 01", "ZONE 02", "Sans zone"]);
  const zone1 = model.zones[0];
  assert.deepEqual(zone1.armatures.map((item) => item.id), [10, 11, 13]);
  assert.deepEqual(zone1.formworks.map((item) => item.id), [1, 2]);

  assert.equal(model.armatures.get(10).linkedFormworkId, 1);
  assert.equal(model.armatures.get(11).linkedFormworkId, 2, "la zone se compare sans la casse");
  assert.equal(model.armatures.get(12).linkedFormworkId, null);
  assert.equal(model.armatures.get(13).linkedFormworkId, null, "groupe 9 : aucun coffrage");
  assert.equal(model.armatures.has(99), false);
  assert.deepEqual(model.formworks.get(1).armatureIds, [10]);
  assert.equal(model.formworks.get(1).label, "1 — PH R+1");
});

test("buildArmatureLinkModel : la ligne MS Project d'un coffrage est connue (elle sera retirée s'il reçoit une armature)", () => {
  const rows = [
    cof(1, "PH R+2", "Z", "2", { Ligne_planning: 222 }),
    cof(2, "PH R+3", "Z", "3", { Ligne_planning: 0 }),
  ];
  const model = buildArmatureLinkModel(rows, { projectName: "PROJET" });
  assert.equal(model.formworks.get(1).msLine, "222");
  assert.equal(model.formworks.get(2).msLine, "");
});

test("buildArmatureLinkModel : les armatures se suivent par N° (numérique), les zones par nom, « Sans zone » à la fin", () => {
  const rows = [
    arm(1, "a", "Zone 10", "", { ID2: "0110" }),
    arm(2, "b", "Zone 10", "", { ID2: "0102" }),
    arm(3, "c", "", "", { ID2: "1" }),
    arm(4, "d", "Zone 2", "", { ID2: "9" }),
  ];
  const model = buildArmatureLinkModel(rows, { projectName: "PROJET" });
  assert.deepEqual(model.zones.map((zone) => zone.label), ["Zone 2", "Zone 10", "Sans zone"]);
  assert.deepEqual(model.zones[1].armatures.map((item) => item.number), ["0102", "0110"]);
});

test("proposeLinks : propose pour les armatures sans coffrage seulement, et dit pourquoi pour les autres", () => {
  const rows = [
    cof(1, "PH R+1", "Z", "1"),
    cof(2, "PH R+2", "Z", "2"),
    arm(10, "PH R+2- Dalles", "Z", "1"),
    arm(11, "PH R+2- Poutres", "Z", ""),
    arm(12, "Tous Niveaux : escalier", "Z", ""),
  ];
  const model = buildArmatureLinkModel(rows, { projectName: "PROJET" });
  const { proposals, misses } = proposeLinks(model);
  assert.equal(proposals.has(10), false, "un lien existant n'est jamais changé");
  assert.deepEqual(proposals.get(11), { formworkId: 2, reason: "niveau R+2" });
  assert.equal(misses.get(12), NO_FORMWORK_REASONS.noLevel);
});

// ---------------------------------------------------------------------------------------------
// Écriture : les mêmes règles que le glisser d'une armature sur un coffrage dans la frise
// ---------------------------------------------------------------------------------------------

const OPTIONS = { tableName: "Planning_Projet" };

function fieldsOf(actions, id) {
  const action = actions.find((item) => item[2] === id);
  return action ? action[3] : undefined;
}

test("buildArmatureLinkActions : l'armature prend le groupe du coffrage", () => {
  const rows = [cof(1, "PH R+1", "Z", "4"), arm(10, "PH R+1- Dalles", "Z", "")];
  const { actions, zoneChanges } = buildArmatureLinkActions(rows, [{ armatureId: 10, formworkId: 1 }], OPTIONS);
  assert.deepEqual(actions, [["UpdateRecord", "Planning_Projet", 10, { Groupe: "4" }]]);
  assert.deepEqual(zoneChanges, []);
});

test("buildArmatureLinkActions : le coffrage perd sa ligne MS Project et son démarrage, il suit ses armatures", () => {
  const rows = [
    cof(1, "PH R+1", "Z", "4", { Ligne_planning: 222, Demarrages_travaux: "2027-03-03" }),
    arm(10, "PH R+1- Dalles", "Z", ""),
  ];
  const { actions } = buildArmatureLinkActions(rows, [{ armatureId: 10, formworkId: 1 }], OPTIONS);
  assert.deepEqual(fieldsOf(actions, 1), { Ligne_planning: null, Demarrages_travaux: null });
  assert.deepEqual(fieldsOf(actions, 10), { Groupe: "4" });
});

test("buildArmatureLinkActions : un coffrage sans groupe reçoit le premier numéro libre de sa zone, partagé par ses armatures", () => {
  const rows = [
    cof(1, "GRUE - COFFRAGE", "Z", ""),
    cof(2, "PH R+1", "Z", "1"),
    row(3, { Type_doc: "NDC", Zone: "Z", Groupe: "2" }),
    cof(4, "Autre projet", "Z", "3", { NomProjet: "AUTRE" }),
    cof(5, "Autre zone", "Y", "3"),
    arm(10, "GRUE ARM", "Z", ""),
    arm(11, "GRUE ARM bis", "Z", ""),
  ];
  const { actions } = buildArmatureLinkActions(rows, [
    { armatureId: 10, formworkId: 1 },
    { armatureId: 11, formworkId: 1 },
  ], OPTIONS);
  assert.deepEqual(fieldsOf(actions, 1), { Groupe: "3" });
  assert.deepEqual(fieldsOf(actions, 10), { Groupe: "3" });
  assert.deepEqual(fieldsOf(actions, 11), { Groupe: "3" });
});

test("buildArmatureLinkActions : retirer le lien vide le groupe de l'armature", () => {
  const rows = [cof(1, "PH R+1", "Z", "4"), arm(10, "PH R+1- Dalles", "Z", "4")];
  const { actions } = buildArmatureLinkActions(rows, [{ armatureId: 10, formworkId: null }], OPTIONS);
  assert.deepEqual(actions, [["UpdateRecord", "Planning_Projet", 10, { Groupe: "" }]]);
});

test("buildArmatureLinkActions : un coffrage d'une autre zone emmène l'armature dans sa zone", () => {
  const rows = [
    cof(1, "PH S01 - COF", "QSP10 Z1 + GAL91", "50"),
    arm(10, "BAT QSP 10 - Z1 - S01 - Poutres", "QSP10", "", { ID2: "161511" }),
  ];
  const { actions, zoneChanges } = buildArmatureLinkActions(rows, [{ armatureId: 10, formworkId: 1 }], OPTIONS);
  assert.deepEqual(fieldsOf(actions, 10), { Groupe: "50", Zone: "QSP10 Z1 + GAL91" });
  assert.deepEqual(zoneChanges, [{
    projectName: "PROJET",
    numeroDocument: "161511",
    typeDocument: "ARMATURES",
    designation: "BAT QSP 10 - Z1 - S01 - Poutres",
    sourceZone: "QSP10",
    targetZone: "QSP10 Z1 + GAL91",
  }]);
});

test("buildArmatureLinkActions : rien à écrire pour un lien déjà en place ; une ligne inconnue ou qui n'est pas une armature est ignorée", () => {
  const rows = [cof(1, "PH R+1", "Z", "4"), arm(10, "PH R+1- Dalles", "Z", "4"), cof(2, "PH R+2", "Z", "5")];
  const { actions } = buildArmatureLinkActions(rows, [
    { armatureId: 10, formworkId: 1 },
    { armatureId: 99, formworkId: 1 },
    { armatureId: 2, formworkId: 1 },
    { armatureId: 10, formworkId: 77 },
  ], OPTIONS);
  assert.deepEqual(actions, []);
});

test("buildArmatureLinkActions : une seule mise à jour par ligne, même si plusieurs changements la touchent", () => {
  const rows = [
    cof(1, "PH R+1", "Z", "", { Ligne_planning: 5 }),
    arm(10, "a", "Z", ""),
    arm(11, "b", "Z", ""),
  ];
  const { actions } = buildArmatureLinkActions(rows, [
    { armatureId: 10, formworkId: 1 },
    { armatureId: 11, formworkId: 1 },
  ], OPTIONS);
  assert.equal(actions.filter((action) => action[2] === 1).length, 1);
  assert.deepEqual(fieldsOf(actions, 1), { Groupe: "1", Ligne_planning: null });
});
