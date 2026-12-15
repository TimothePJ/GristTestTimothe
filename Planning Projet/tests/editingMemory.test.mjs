// « Editer » retenu par service, le temps de la session : en revenant sur un service, on
// retrouve l'état qu'on y avait laissé ; un service jamais édité s'ouvre verrouillé.
import test from "node:test";
import assert from "node:assert/strict";

import { createServiceEditingMemory } from "../assets/js/services/editingMemory.js";

test("Editer actif en Structure : verrouillé en Synthese, de nouveau actif au retour en Structure", () => {
  const memory = createServiceEditingMemory();
  assert.equal(memory.switchService("Structure", "Synthese", true), false);
  assert.equal(memory.switchService("Synthese", "Structure", false), true);
});

test("et inversement : Editer actif en Synthese est retrouvé en y revenant", () => {
  const memory = createServiceEditingMemory();
  assert.equal(memory.switchService("Synthese", "Structure", true), false);
  assert.equal(memory.switchService("Structure", "Synthese", false), true);
});

test("chaque service garde son propre état", () => {
  const memory = createServiceEditingMemory();
  assert.equal(memory.switchService("Structure", "Synthese", true), false);
  assert.equal(memory.switchService("Synthese", "Methodes", true), false);
  assert.equal(memory.switchService("Methodes", "Structure", false), true);
  assert.equal(memory.switchService("Structure", "Synthese", false), true);
  assert.equal(memory.switchService("Synthese", "Methodes", true), false);
});

test("Editer relâché avant de partir : le service se retrouve verrouillé au retour", () => {
  const memory = createServiceEditingMemory();
  memory.switchService("Structure", "Synthese", true);
  memory.switchService("Synthese", "Structure", false);
  assert.equal(memory.switchService("Structure", "Synthese", false), false);
  assert.equal(memory.switchService("Synthese", "Structure", false), false);
});
