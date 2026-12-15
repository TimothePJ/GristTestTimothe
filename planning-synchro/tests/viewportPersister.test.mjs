// La fenetre affichee est enregistree une fois le geste calme, pas a chaque image :
// chaque ecriture localStorage reveillait tous les autres widgets du site ouverts
// dans la page Grist (evenement « storage »), qui partagent le fil d'execution.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { createViewportPersister } from "../assets/js/state.js";

function createClock() {
  const timers = new Map();
  let nextId = 1;
  return {
    setTimer: (callback, ms) => {
      const id = nextId++;
      timers.set(id, { callback, ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    pending: () => timers.size,
    fire() {
      const current = [...timers.entries()];
      timers.clear();
      current.forEach(([, { callback }]) => callback());
    },
  };
}

function mount() {
  const clock = createClock();
  const written = [];
  const persister = createViewportPersister({
    persist: (viewport, project) => written.push({ viewport, project }),
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  return { clock, written, persister };
}

const PROJECT_A = { id: 1, name: "A" };
const PROJECT_B = { id: 2, name: "B" };

test("un glisser de 180 images n'ecrit qu'une fois, la derniere fenetre", () => {
  const { clock, written, persister } = mount();
  for (let frame = 0; frame < 180; frame += 1) {
    persister.schedule({ firstVisibleDate: `2026-01-${String((frame % 28) + 1).padStart(2, "0")}` }, PROJECT_A);
  }
  assert.equal(written.length, 0, "rien pendant le geste");
  assert.equal(clock.pending(), 1, "un seul minuteur, relance a chaque image");
  clock.fire();
  assert.equal(written.length, 1);
  assert.deepEqual(written[0], { viewport: { firstVisibleDate: "2026-01-12" }, project: PROJECT_A });
});

test("changement de projet : la fenetre en attente est ecrite sous son propre projet", () => {
  const { clock, written, persister } = mount();
  persister.schedule({ firstVisibleDate: "2026-03-01" }, PROJECT_A);
  persister.schedule({ firstVisibleDate: "2026-09-01" }, PROJECT_B);
  assert.deepEqual(written, [{ viewport: { firstVisibleDate: "2026-03-01" }, project: PROJECT_A }]);
  clock.fire();
  assert.deepEqual(written.at(-1), { viewport: { firstVisibleDate: "2026-09-01" }, project: PROJECT_B });
});

test("flush (page qui part) ecrit tout de suite, une seule fois", () => {
  const { clock, written, persister } = mount();
  persister.schedule({ firstVisibleDate: "2026-04-01" }, PROJECT_A);
  persister.flush();
  persister.flush();
  assert.equal(written.length, 1);
  assert.equal(clock.pending(), 0, "le minuteur est annule");
  clock.fire();
  assert.equal(written.length, 1);
});

test("main.js enregistre la fenetre par le regroupement et le vide a la fermeture", () => {
  const source = fs.readFileSync(new URL("../assets/js/main.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bpersistViewport\(appliedViewport/, "plus d'ecriture a chaque image");
  assert.match(source, /viewportPersister\.schedule\(appliedViewport, project\)/);
  assert.match(source, /addEventListener\("pagehide", \(\) => viewportPersister\.flush\(\)\)/);
  assert.match(source, /visibilityState === "hidden"\) viewportPersister\.flush\(\)/);
});
