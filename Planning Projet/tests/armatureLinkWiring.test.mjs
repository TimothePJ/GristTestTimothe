import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const css = await readFile(new URL("../assets/css/styles.css", import.meta.url), "utf8");
const mainJs = await readFile(new URL("../assets/js/main.js", import.meta.url), "utf8");
const gristService = await readFile(new URL("../assets/js/services/gristService.js", import.meta.url), "utf8");

function functionBody(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} introuvable`);
  const next = source.indexOf("\nfunction ", start + 1);
  const nextAsync = source.indexOf("\nasync function ", start + 1);
  const nextExport = source.indexOf("\nexport ", start + 1);
  const ends = [next, nextAsync, nextExport].filter((index) => index > 0);
  return source.slice(start, ends.length ? Math.min(...ends) : undefined);
}

test("le bouton « Lier armatures » suit « Durées » dans le bandeau et s'ouvre en lecture seule", () => {
  const toolbar = html.slice(html.indexOf('<div class="filters">'), html.indexOf('<div class="zoom-buttons"'));
  const button = /<button\s+id="armatureLinkToggle"[\s\S]*?<\/button>/.exec(toolbar)?.[0];
  assert.ok(button, "bouton absent du bandeau");
  assert.ok(toolbar.indexOf('id="durationDefaultsToggle"') < toolbar.indexOf('id="armatureLinkToggle"'));
  assert.match(button, /type="button"/);
  assert.match(button, />Lier armatures<\/button>$/);
  // Regarder les liens n'est pas les modifier : la fenêtre gère elle-même la lecture seule.
  assert.match(button, /data-service-context-navigation/);
});

test("le bouton n'apparaît que sur la frise Structure / Topographie", () => {
  const hidden = /([^{}]+)\{\s*display:\s*none\s*!important;\s*\}/g;
  const selectors = [...css.matchAll(hidden)]
    .map((match) => match[1])
    .filter((selector) => selector.includes("#armatureLinkToggle"))
    .join(",");
  ["body.is-synthese-space", "body.is-global-space", "body.planning-sync-embedded"].forEach((scope) => {
    assert.ok(selectors.includes(`${scope} #armatureLinkToggle`), `${scope} devrait masquer le bouton`);
  });
});

test("la fenêtre a tous les éléments que le contrôleur attend", () => {
  const dialog = /<dialog id="armatureLinkDialog"[\s\S]*?<\/dialog>/.exec(html)?.[0];
  assert.ok(dialog, "fenêtre absente");
  [
    "armatureLinkTitle",
    "armatureLinkCloseBtn",
    "armatureLinkAutoBtn",
    "armatureLinkResetBtn",
    "armatureLinkFilter",
    "armatureLinkZone",
    "armatureLinkStatus",
    "armatureLinkBody",
    "armatureLinkSummary",
    "armatureLinkSaveBtn",
  ].forEach((id) => {
    assert.ok(dialog.includes(`id="${id}"`), `${id} absent`);
    assert.ok(mainJs.includes(`getElementById("${id}")`), `${id} non branché`);
  });
});

test("main.js : branché au démarrage, lit le planning, écrit par gristService puis recharge le planning", () => {
  assert.match(mainJs, /import \{ createArmatureLinkDialog \} from "\.\/ui\/armatureLinkDialog\.js";/);
  assert.match(functionBody(mainJs, "bootstrap"), /bindArmatureLinkDialog\(\);/);
  const bind = functionBody(mainJs, "bindArmatureLinkDialog");
  assert.match(bind, /EMBEDDED_PLANNING_SYNC_MODE/);
  assert.match(bind, /loadRows: \(\) => fetchPlanningRows\(\)/);
  assert.match(bind, /applyArmatureFormworkLinks\(changes\)/);
  assert.match(bind, /refreshPlanning\(\{[\s\S]*sync: true,[\s\S]*forceLoad: true,[\s\S]*forceSync: true/);
  assert.match(bind, /getProjectName: \(\) => state\.selectedProject/);
  assert.match(bind, /getInitialZone: \(\) => state\.selectedZone/);
  assert.match(bind, /SYNTHESE_SERVICE_NAME[\s\S]*forceClose\(\)/);
  assert.match(bind, /closeIfStale\(\)/);
  const editState = functionBody(mainJs, "armatureLinkEditState");
  assert.match(editState, /accessMode !== "editable"/);
  assert.match(editState, /isPlanningEditingUnlocked\(\)/);
});

test("gristService : l'écriture reprend les suites du glisser (zones, dates limites, signal MS Project)", () => {
  assert.match(gristService, /import \{ buildArmatureLinkActions \} from "\.\/armatureLinkModel\.js";/);
  const body = functionBody(gristService, "applyArmatureFormworkLinks");
  assert.match(body, /fetchTableRows\(table\.sourceTable\)/);
  assert.match(body, /buildArmatureLinkActions\(rows, changes/);
  assert.match(body, /buildExternalZoneSyncActionsForPlanningChanges\(zoneChanges\)/);
  assert.match(body, /captureReferenceDateLimiteSyncContext\(/);
  assert.match(body, /applyUserActionsInChunks\(actions\)/);
  assert.match(body, /emitPlanningLinksChangeSignal\(\)/);
  assert.match(body, /syncReferenceDateLimitesFromContext\(/);
});
