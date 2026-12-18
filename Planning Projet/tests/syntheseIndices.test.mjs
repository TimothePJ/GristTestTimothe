import test from "node:test";
import assert from "node:assert/strict";

import { indiceStatus } from "../assets/js/services/syntheseIndices.js";

const day = (year, month, date) => new Date(year, month - 1, date);

function task(fields = {}) {
  return {
    kind: "task",
    indice: "A",
    done: false,
    doneDate: null,
    start: day(2026, 12, 8),
    end: day(2026, 12, 10),
    isMilestone: false,
    ...fields,
  };
}

test("diffusée le jour prévu : à l'heure", () => {
  const status = indiceStatus(task({ done: true, doneDate: day(2026, 12, 10) }), day(2026, 12, 18));
  assert.deepEqual(status, { tone: "on-time", title: "Diffusé le 10/12/2026 · à l'heure" });
});

test("diffusée en avance : à l'heure, avec les jours d'avance", () => {
  const status = indiceStatus(task({ done: true, doneDate: day(2026, 12, 8) }), day(2026, 12, 18));
  assert.deepEqual(status, { tone: "on-time", title: "Diffusé le 08/12/2026 · 2 j d'avance" });
});

test("diffusée en retard : late-done, avec les jours de retard", () => {
  const status = indiceStatus(task({ done: true, doneDate: day(2026, 12, 12) }), day(2026, 12, 18));
  assert.deepEqual(status, { tone: "late-done", title: "Diffusé le 12/12/2026 · 2 j de retard" });
});

test("non diffusée, aujourd'hui = jour de fin : pas en retard", () => {
  assert.deepEqual(indiceStatus(task(), day(2026, 12, 10)), { tone: null, title: "" });
  assert.deepEqual(indiceStatus(task(), day(2026, 12, 1)), { tone: null, title: "" });
});

test("non diffusée, le lendemain de la fin : overdue, 1 j de retard", () => {
  const status = indiceStatus(task(), day(2026, 12, 11));
  assert.deepEqual(status, { tone: "overdue", title: "Pas encore diffusé · 1 j de retard" });
});

test("non diffusée sans fin : aucun ton, aucun titre", () => {
  assert.deepEqual(indiceStatus(task({ end: null, start: null }), day(2026, 12, 18)), { tone: null, title: "" });
});

test("diffusée sans fin prévue : aucun ton mais « Diffusé le … »", () => {
  const status = indiceStatus(task({ end: null, start: null, done: true, doneDate: day(2026, 12, 10) }), day(2026, 12, 18));
  assert.deepEqual(status, { tone: null, title: "Diffusé le 10/12/2026" });
});

test("tâche sans indice et ligne de résumé : rien", () => {
  assert.deepEqual(indiceStatus(task({ indice: "" }), day(2026, 12, 18)), { tone: null, title: "" });
  assert.deepEqual(indiceStatus(task({ kind: "floor" }), day(2026, 12, 18)), { tone: null, title: "" });
});

test("jalon : sa date fait office de fin", () => {
  const milestone = task({ isMilestone: true, start: day(2026, 12, 10), end: day(2026, 12, 10) });
  assert.equal(indiceStatus(milestone, day(2026, 12, 11)).tone, "overdue");
  const late = task({ isMilestone: true, start: day(2026, 12, 10), end: null, done: true, doneDate: day(2026, 12, 12) });
  assert.deepEqual(indiceStatus(late, day(2026, 12, 18)), { tone: "late-done", title: "Diffusé le 12/12/2026 · 2 j de retard" });
});

test("sans « aujourd'hui », une tâche non diffusée n'a pas de ton", () => {
  assert.deepEqual(indiceStatus(task(), null), { tone: null, title: "" });
});

/* ---------- Ordre des indices, suite, liste et alignement des cycles (Tâche 2) ---------- */

const { compareIndices, nextIndice, indiceChoices, alignFollowingIndices } = await import("../assets/js/services/syntheseIndices.js");

const sign = (value) => Math.sign(value);

test("ordre des indices : Prev 0 < 0 < 1 < 2 < 10 < A < Z < AA < AB, sans casse", () => {
  const ordered = ["Prev 0", "0", "1", "2", "10", "A", "B", "Z", "AA", "AB", "BA"];
  ordered.forEach((value, index) => {
    ordered.slice(index + 1).forEach((higher) => {
      assert.equal(sign(compareIndices(value, higher)), -1, `${value} < ${higher}`);
      assert.equal(sign(compareIndices(higher, value)), 1, `${higher} > ${value}`);
    });
  });
  assert.equal(compareIndices("a", "A"), 0);
  assert.equal(compareIndices(" b ", "B"), 0);
  assert.equal(compareIndices("PREV 0", "Prev 0"), 0);
});

test("indice suivant : 0 → A, n → n + 1, lettre suivante, Z → AA, Prev 0 → 0", () => {
  assert.equal(nextIndice("0"), "A");
  assert.equal(nextIndice("1"), "2");
  assert.equal(nextIndice("9"), "10");
  assert.equal(nextIndice("A"), "B");
  assert.equal(nextIndice("b"), "C");
  assert.equal(nextIndice("Z"), "AA");
  assert.equal(nextIndice("AZ"), "BA");
  assert.equal(nextIndice("ZZ"), "AAA");
  assert.equal(nextIndice("Prev 0"), "0");
  // Le suivant est toujours au-dessus.
  ["Prev 0", "0", "7", "A", "Z", "AZ"].forEach((value) => assert.ok(compareIndices(nextIndice(value), value) > 0, value));
});

const planIndices = [
  { indice: "0", date: "2026-12-15" },
  { indice: "A", date: "2026-12-16" },
  { indice: "C", date: null },
];

test("liste : au-dessus du minimum A, les indices du plan et les cinq suivants, triés, l'actuel présent", () => {
  const choices = indiceChoices({ current: "B", minimumExclusive: "A", planIndices });
  assert.deepEqual(choices, [
    { value: "B", label: "B — pas encore" },
    { value: "C", label: "C — pas encore" },
    { value: "D", label: "D — pas encore" },
    { value: "E", label: "E — pas encore" },
    { value: "F", label: "F — pas encore" },
  ]);
});

test("liste sans minimum : la suite part de 0 ; un indice diffusé porte sa date ; Prev 0 n'est pas proposé", () => {
  const choices = indiceChoices({
    current: "",
    minimumExclusive: null,
    planIndices: [{ indice: "Prev 0", date: "2026-12-01" }, ...planIndices],
  });
  assert.deepEqual(choices.map((choice) => choice.label), [
    "0 — diffusé le 15/12/2026",
    "A — diffusé le 16/12/2026",
    "B — pas encore",
    "C — pas encore",
    "D — pas encore",
  ]);
});

test("liste : un indice du plan au-delà des cinq suivants est proposé ; l'actuel hors suite aussi ; pas de doublon", () => {
  const choices = indiceChoices({
    current: "M",
    minimumExclusive: "0",
    planIndices: [{ indice: "b", date: "2026-12-16" }, { indice: "B", date: "2026-12-14" }, { indice: "K", date: "2026-12-20" }],
  });
  assert.deepEqual(choices.map((choice) => choice.label), [
    "A — pas encore",
    "b — diffusé le 14/12/2026",
    "C — pas encore",
    "D — pas encore",
    "E — pas encore",
    "K — diffusé le 20/12/2026",
    "M — pas encore",
  ]);
});

const cycles = (...indices) => indices.map((indice, index) => ({ id: index + 1, indice }));

test("alignement : cycles 0 / A / B, B au cycle 1 → B, C, D", () => {
  const result = alignFollowingIndices(cycles("0", "A", "B"), 1, "B");
  assert.equal(result.ok, true);
  assert.deepEqual([...result.changes], [[1, "B"], [2, "C"], [3, "D"]]);
});

test("alignement : une tâche suivante déjà au-dessus ne bouge pas (0 / A / F, B au cycle 1 → B, C)", () => {
  const result = alignFollowingIndices(cycles("0", "A", "F"), 1, "B");
  assert.equal(result.ok, true);
  assert.deepEqual([...result.changes], [[1, "B"], [2, "C"]]);
});

test("alignement refusé : un indice inférieur ou égal à celui du cycle précédent", () => {
  assert.deepEqual(alignFollowingIndices(cycles("0", "A", "B"), 2, "0"), {
    ok: false,
    error: "L'indice doit être supérieur à celui du cycle précédent (0).",
    changes: new Map(),
  });
  assert.equal(alignFollowingIndices(cycles("0", "A", "B"), 3, "a").error, "L'indice doit être supérieur à celui du cycle précédent (A).");
  assert.equal(alignFollowingIndices(cycles("0", "A", "B"), 3, "C").ok, true);
});

test("alignement : une tâche sans indice est sautée, l'indice d'avant compte ; un indice effacé n'aligne rien", () => {
  const skipped = alignFollowingIndices(cycles("0", "", "A"), 3, "0");
  assert.equal(skipped.error, "L'indice doit être supérieur à celui du cycle précédent (0).");
  const raised = alignFollowingIndices(cycles("0", "", "A"), 1, "A");
  assert.deepEqual([...raised.changes], [[1, "A"], [3, "B"]]);
  const cleared = alignFollowingIndices(cycles("0", "A", "B"), 1, "");
  assert.deepEqual([...cleared.changes], [[1, ""]]);
});

test("alignement : la tâche seule (sans autre cycle du même plan) prend sa valeur", () => {
  assert.deepEqual([...alignFollowingIndices(cycles("A"), 1, "C").changes], [[1, "C"]]);
});
