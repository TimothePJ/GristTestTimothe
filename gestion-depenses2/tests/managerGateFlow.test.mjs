import assert from "node:assert/strict";
import test from "node:test";
import { createManagerGateController } from "../assets/js/utils/managerGateController.js";

const context = (patch = {}) => ({
  ready: true,
  error: null,
  teamRow: { id: 1 },
  managedProjects: [{ number: "100", name: "Alpha" }, { number: "200", name: "Beta" }],
  currentProject: { number: "100", name: "Alpha" },
  ...patch,
});

function createHarness(initialState, gestures = {}) {
  let state = initialState;
  const calls = [];
  const scheduled = [];
  const controller = createManagerGateController({
    readContextState: () => state,
    onOpen: (gate) => calls.push(`open:${gate.managedNumbers.join(",")}`),
    onClose: (gate) => calls.push(`close:${gate.status}`),
    onClosedByContext: (gate) => calls.push(`shown:${gate.status}`),
    onReopen: (gate) => calls.push(`reopen:${gate.currentProject?.number || ""}`),
    schedule: (fn) => scheduled.push(fn),
    ...gestures,
  });
  return {
    controller,
    calls,
    setState(next) { state = next; },
    runScheduled() { scheduled.splice(0).forEach((fn) => fn()); },
    scheduledCount: () => scheduled.length,
  };
}

test("avant markReady, un changement d'état est ignoré", () => {
  const harness = createHarness(context());
  harness.controller.handleContextChange();
  assert.deepEqual(harness.calls, []);
});

test("evaluate ouvre ou ferme et renvoie la porte", () => {
  const harness = createHarness(context());
  assert.equal(harness.controller.evaluate().open, true);
  harness.setState(context({ managedProjects: [] }));
  assert.equal(harness.controller.evaluate().open, false);
  assert.deepEqual(harness.calls, ["open:100,200", "close:no-managed-project"]);
});

test("un passage à un projet non géré ferme tout de suite", () => {
  const harness = createHarness(context());
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context({ currentProject: { number: "300", name: "Gamma" } }));
  harness.controller.handleContextChange();
  assert.deepEqual(harness.calls, ["open:100,200", "close:project-not-managed", "shown:project-not-managed"]);
  assert.equal(harness.scheduledCount(), 0);
});

test("un changement entre deux projets gérés ne déclenche rien", () => {
  const harness = createHarness(context());
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context({ currentProject: { number: "200", name: "Beta" } }));
  harness.controller.handleContextChange();
  assert.deepEqual(harness.calls, ["open:100,200"]);
  assert.equal(harness.scheduledCount(), 0);
});

test("une nomination reçue par signal rouvre au tour suivant, une seule fois", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.controller.handleContextChange();
  assert.equal(harness.scheduledCount(), 1);
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["close:no-managed-project", "open:100,200", "reopen:100"]);
});

test("si un chargement a déjà évalué la porte, la réouverture planifiée ne fait rien", () => {
  const harness = createHarness(context({ currentProject: { number: "300", name: "Gamma" } }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.controller.evaluate();
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["close:project-not-managed", "open:100,200"]);
});

test("si la porte s'est refermée avant le tour suivant, elle reste fermée", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.setState(context({ managedProjects: [] }));
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["close:no-managed-project"]);
});

test("une liste gérée qui change, porte ouverte, recharge la liste des projets", () => {
  const harness = createHarness(context());
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context({ managedProjects: [{ number: "100", name: "Alpha" }] }));
  harness.controller.handleContextChange();
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["open:100,200", "open:100", "reopen:100"]);
});

test("si la porte s'est fermée autrement avant le tour suivant, le panneau est affiché", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.setState(context({ teamRow: null }));
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["close:no-managed-project", "close:unknown-user", "shown:unknown-user"]);
});

test("une nouvelle planification est possible après la précédente", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.runScheduled();
  harness.setState(context({ managedProjects: [{ number: "100", name: "Alpha" }] }));
  harness.controller.handleContextChange();
  assert.equal(harness.scheduledCount(), 1);
});

// Une réouverture dont le chargement échoue : l'empreinte dit déjà « ouvert ».
// Sans invalidate, les notifications identiques suivantes seraient ignorées.
test("après invalidate, le même état relance la réouverture planifiée", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.setState(context());
  harness.controller.handleContextChange();
  harness.runScheduled();
  assert.deepEqual(harness.calls, ["close:no-managed-project", "open:100,200", "reopen:100"]);

  harness.controller.handleContextChange();
  assert.equal(harness.scheduledCount(), 0, "même état, empreinte mémorisée : rien");

  harness.controller.invalidate();
  harness.controller.handleContextChange();
  assert.equal(harness.scheduledCount(), 1);
  harness.runScheduled();
  assert.deepEqual(harness.calls.slice(3), ["open:100,200", "reopen:100"]);
});

test("après invalidate, une porte fermée affiche de nouveau le panneau", () => {
  const harness = createHarness(context({ managedProjects: [] }));
  harness.controller.evaluate();
  harness.controller.markReady();
  harness.controller.invalidate();
  harness.controller.handleContextChange();
  assert.deepEqual(harness.calls, ["close:no-managed-project", "close:no-managed-project", "shown:no-managed-project"]);
});

// Un geste qui lève (une fonction d'arrêt de surveillance en échec) ne doit
// empêcher ni l'affichage du panneau ni le retour de la porte.
function captureConsoleErrors(run) {
  const original = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args);
  try {
    run();
  } finally {
    console.error = original;
  }
  return errors;
}

test("onClose qui lève : le panneau est quand même affiché, rien ne remonte", () => {
  const harness = createHarness(context(), {
    onClose: () => { throw new Error("arrêt impossible"); },
  });
  harness.controller.evaluate();
  harness.controller.markReady();
  const closed = context({ currentProject: { number: "300", name: "Gamma" } });
  harness.setState(closed);
  const errors = captureConsoleErrors(() => {
    assert.doesNotThrow(() => harness.controller.handleContextChange());
  });
  assert.deepEqual(harness.calls, ["open:100,200", "shown:project-not-managed"]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].at(-1).message, "arrêt impossible");
});

test("onOpen ou onClose qui lève : evaluate renvoie quand même la porte", () => {
  const harness = createHarness(context(), {
    onOpen: () => { throw new Error("pose impossible"); },
    onClose: () => { throw new Error("arrêt impossible"); },
  });
  let opened = null;
  let closed = null;
  const errors = captureConsoleErrors(() => {
    opened = harness.controller.evaluate();
    harness.setState(context({ managedProjects: [] }));
    closed = harness.controller.evaluate();
  });
  assert.equal(opened.open, true);
  assert.equal(closed.open, false);
  assert.equal(closed.status, "no-managed-project");
  assert.equal(errors.length, 2);
});
