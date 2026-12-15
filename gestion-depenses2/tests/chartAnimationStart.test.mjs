// Les animations de Chart.js demarrent a la premiere image libre, un graphique
// par image, au lieu de s'ecouler pendant le long rendu qui cree les graphiques.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { createDeferredFirstAnimationPlugin } from "../assets/js/ui/chartAnimationStart.js";

// Images simulees : rien ne s'execute tant que le test ne joue pas une image.
function createFrames() {
  const callbacks = [];
  return {
    requestFrame: (callback) => callbacks.push(callback),
    pending: () => callbacks.length,
    play() {
      const current = callbacks.splice(0);
      current.forEach((callback) => callback());
    },
  };
}

// Ce que fait Chart.js : la creation appelle update(), qui appelle render() ; un
// plugin qui renvoie false a beforeRender annule le dessin.
function createChart(plugin, name, log) {
  const chart = {
    name,
    canvas: {},
    update() {
      log.push(`update ${name}`);
      chart.render();
    },
    render() {
      if (plugin.beforeRender(chart) === false) return;
      log.push(`dessin ${name}`);
    },
  };
  chart.update();
  return chart;
}

test("le premier dessin est retenu, puis lance a la premiere image libre", () => {
  const frames = createFrames();
  const plugin = createDeferredFirstAnimationPlugin({ requestFrame: frames.requestFrame });
  const log = [];
  createChart(plugin, "A", log);
  assert.deepEqual(log, ["update A"], "rien n'est dessine pendant le rendu");
  assert.equal(frames.pending(), 1);

  frames.play();
  assert.deepEqual(log, ["update A", "update A", "dessin A"], "l'animation repart a cette image");
  assert.equal(frames.pending(), 0);
});

test("un graphique par image, dans l'ordre de creation", () => {
  const frames = createFrames();
  const plugin = createDeferredFirstAnimationPlugin({ requestFrame: frames.requestFrame });
  const log = [];
  ["A", "B", "C"].forEach((name) => createChart(plugin, name, log));
  log.length = 0;

  frames.play();
  assert.deepEqual(log, ["update A", "dessin A"]);
  frames.play();
  assert.deepEqual(log, ["update A", "dessin A", "update B", "dessin B"]);
  frames.play();
  assert.deepEqual(log.slice(-2), ["update C", "dessin C"]);
  assert.equal(frames.pending(), 0, "file videe, plus aucune image demandee");
});

test("un graphique detruit avant son tour est saute sans perdre d'image", () => {
  const frames = createFrames();
  const plugin = createDeferredFirstAnimationPlugin({ requestFrame: frames.requestFrame });
  const log = [];
  const first = createChart(plugin, "A", log);
  createChart(plugin, "B", log);
  first.canvas = null; // ce que fait chart.destroy()
  log.length = 0;

  frames.play();
  assert.deepEqual(log, ["update B", "dessin B"]);
});

test("un graphique deja relance par le widget n'est pas relance une seconde fois", () => {
  const frames = createFrames();
  const plugin = createDeferredFirstAnimationPlugin({ requestFrame: frames.requestFrame });
  const log = [];
  const chart = createChart(plugin, "A", log);
  chart.update(); // une legende cliquee avant la premiere image, par exemple
  assert.deepEqual(log, ["update A", "update A", "dessin A"]);

  frames.play();
  assert.deepEqual(log, ["update A", "update A", "dessin A"], "la file ne le relance pas");
});

test("une fois lance, plus aucun dessin n'est retenu (redimensionnement, mise a jour)", () => {
  const frames = createFrames();
  const plugin = createDeferredFirstAnimationPlugin({ requestFrame: frames.requestFrame });
  const log = [];
  const chart = createChart(plugin, "A", log);
  frames.play();
  log.length = 0;

  chart.render();
  chart.update();
  assert.deepEqual(log, ["dessin A", "update A", "dessin A"]);
  assert.equal(frames.pending(), 0);
});

test("une erreur de mise a jour n'arrete pas la file", (t) => {
  const frames = createFrames();
  const plugin = createDeferredFirstAnimationPlugin({ requestFrame: frames.requestFrame });
  const log = [];
  const broken = createChart(plugin, "A", log);
  createChart(plugin, "B", log);
  broken.update = () => {
    throw new Error("canvas perdu");
  };
  const warn = t.mock.method(console, "warn", () => {});
  log.length = 0;

  frames.play();
  assert.equal(warn.mock.callCount(), 1);
  frames.play();
  assert.deepEqual(log, ["update B", "dessin B"]);
  broken.render();
  assert.ok(log.includes("dessin A"), "le graphique en erreur n'est plus retenu");
});

test("main.js installe le plugin une fois, avant tout rendu", () => {
  const mainSource = fs.readFileSync(new URL("../assets/js/main.js", import.meta.url), "utf8");
  assert.match(mainSource, /import \{ createDeferredFirstAnimationPlugin \} from "\.\/ui\/chartAnimationStart\.js";/);
  assert.match(mainSource, /ChartCtor\.register\(createDeferredFirstAnimationPlugin\(\)\)/);
  const bootstrap = mainSource.slice(mainSource.indexOf("export async function bootstrap()"));
  const install = bootstrap.indexOf("installChartAnimationStart();");
  assert.ok(install > 0, "bootstrap installe le plugin");
  assert.ok(install < bootstrap.indexOf("initGrist();"), "avant le premier chargement");
});
