import assert from "node:assert/strict";
import test from "node:test";
import {
  MANAGER_GATE_STATUS,
  describeManagerGate,
  filterManagedProjectRows,
  getManagerGateSignature,
  resolveManagerGate,
} from "../assets/js/utils/managerAccess.js";

const context = (patch = {}) => ({
  ready: true,
  error: null,
  teamRow: { id: 1 },
  managedProjects: [{ number: "100", name: "Alpha" }, { number: "200", name: "Beta" }],
  currentProject: { number: "100", name: "Alpha" },
  ...patch,
});

test("ouverte sur un projet géré", () => {
  const gate = resolveManagerGate(context());
  assert.equal(gate.status, MANAGER_GATE_STATUS.OPEN);
  assert.equal(gate.open, true);
  assert.deepEqual(gate.managedNumbers, ["100", "200"]);
});

test("ouverte sans projet courant quand on gère au moins un projet", () => {
  const gate = resolveManagerGate(context({ currentProject: null }));
  assert.equal(gate.open, true);
  assert.equal(gate.currentProject, null);
});

test("fermée sur un projet qu'on ne gère pas", () => {
  const gate = resolveManagerGate(context({ currentProject: { number: "300", name: "Gamma" } }));
  assert.equal(gate.status, MANAGER_GATE_STATUS.PROJECT_NOT_MANAGED);
  assert.equal(gate.open, false);
  assert.deepEqual(gate.currentProject, { number: "300", name: "Gamma" });
  assert.deepEqual(gate.managedNumbers, ["100", "200"]);
});

test("fermée quand on ne gère aucun projet", () => {
  const gate = resolveManagerGate(context({ managedProjects: [] }));
  assert.equal(gate.status, MANAGER_GATE_STATUS.NO_MANAGED_PROJECT);
  assert.equal(gate.open, false);
});

test("fermée, sans aucun projet, quand l'utilisateur n'est pas identifié", () => {
  [null, undefined, context({ ready: false }), context({ error: new Error("x") }), context({ teamRow: null })]
    .forEach((state) => {
      const gate = resolveManagerGate(state);
      assert.equal(gate.status, MANAGER_GATE_STATUS.UNKNOWN_USER);
      assert.equal(gate.open, false);
      assert.deepEqual(gate.managedNumbers, []);
    });
});

test("les numéros gérés sont nettoyés, dédoublonnés et triés", () => {
  const gate = resolveManagerGate(context({
    managedProjects: [{ number: " 200 " }, { number: "100" }, { number: "100" }, { number: "" }, null],
    currentProject: null,
  }));
  assert.deepEqual(gate.managedNumbers, ["100", "200"]);
  assert.equal(resolveManagerGate(context({ managedProjects: "100" })).status, MANAGER_GATE_STATUS.NO_MANAGED_PROJECT);
});

test("filterManagedProjectRows ne garde que les projets gérés", () => {
  const rows = [
    { id: 10, Numero_de_projet: "100" },
    { id: 11, Numero_de_projet: 100 },
    { id: 20, Numero_de_projet: " 200 " },
    { id: 30, Numero_de_projet: "300" },
  ];
  const gate = resolveManagerGate(context());
  assert.deepEqual(filterManagedProjectRows(rows, gate).map((row) => row.id), [10, 11, 20]);
  assert.deepEqual(filterManagedProjectRows(rows, resolveManagerGate(null)), []);
  assert.deepEqual(filterManagedProjectRows(null, gate), []);
  assert.deepEqual(filterManagedProjectRows([{ id: 1, Num: "200" }], gate, "Num").map((row) => row.id), [1]);
});

test("porte fermée sur un projet non géré : la liste des projets gérés reste proposée", () => {
  const rows = [
    { id: 10, Numero_de_projet: "100" },
    { id: 20, Numero_de_projet: "200" },
    { id: 30, Numero_de_projet: "300" },
  ];
  const gate = resolveManagerGate(context({ currentProject: { number: "300", name: "Gamma" } }));
  assert.equal(gate.open, false);
  assert.deepEqual(filterManagedProjectRows(rows, gate).map((row) => row.id), [10, 20]);
  assert.deepEqual(filterManagedProjectRows(rows, resolveManagerGate(context({ managedProjects: [] }))), []);
});

test("l'empreinte d'une porte ouverte ignore le projet courant mais suit la liste gérée", () => {
  const onAlpha = getManagerGateSignature(resolveManagerGate(context()));
  const onBeta = getManagerGateSignature(resolveManagerGate(context({ currentProject: { number: "200", name: "Beta" } })));
  const fewer = getManagerGateSignature(resolveManagerGate(context({ managedProjects: [{ number: "100" }] })));
  assert.equal(onAlpha, onBeta);
  assert.notEqual(onAlpha, fewer);
});

test("l'empreinte d'une porte fermée suit le projet courant", () => {
  const onGamma = getManagerGateSignature(resolveManagerGate(context({ currentProject: { number: "300", name: "Gamma" } })));
  const onDelta = getManagerGateSignature(resolveManagerGate(context({ currentProject: { number: "400", name: "Delta" } })));
  assert.notEqual(onGamma, onDelta);
  assert.notEqual(onGamma, getManagerGateSignature(resolveManagerGate(context())));
});

test("describeManagerGate donne les textes de la spec", () => {
  assert.deepEqual(describeManagerGate(resolveManagerGate(context())), { title: "", message: "" });
  assert.deepEqual(describeManagerGate(resolveManagerGate(null)), {
    title: "Accès réservé",
    message: "Votre profil utilisateur n'a pas pu être identifié.",
  });
  assert.deepEqual(describeManagerGate(resolveManagerGate(context({ managedProjects: [] }))), {
    title: "Accès réservé",
    message: "Le suivi des dépenses est réservé aux responsables de projet et aux administrateurs.",
  });
  assert.deepEqual(
    describeManagerGate(resolveManagerGate(context({ currentProject: { number: "300", name: "Gamma" } }))),
    {
      title: "Accès réservé",
      message: "Vous n'êtes pas responsable du projet 300 — Gamma. Choisissez l'un de vos projets dans la liste.",
    }
  );
  assert.equal(
    describeManagerGate(resolveManagerGate(context({ currentProject: { number: "300", name: "" } }))).message,
    "Vous n'êtes pas responsable du projet 300. Choisissez l'un de vos projets dans la liste."
  );
});
