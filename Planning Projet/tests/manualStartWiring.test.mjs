// Date de démarrage saisie à la main : branchement dans la page (cellule de la frise, saisie
// unique, ligne gardée à l'écran, écriture depuis main.js, style). Le comportement est éprouvé
// dans planningStartCell.test.mjs, manualStartWrite.test.mjs et manualStartDisplay.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const timeline = await read("../assets/js/ui/timeline.js");
const main = await read("../assets/js/main.js");
const css = await read("../assets/css/styles.css");
const html = await read("../index.html");

const slice = (source, start, end) => {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `introuvable : ${start}`);
  return source.slice(from, source.indexOf(end, from + start.length));
};

test("la cellule « Démarrage Travaux » de chaque ligne est préparée pour la saisie", () => {
  assert.match(timeline, /import \{[^}]*decorateStartCell[^}]*\} from "\.\/planningStartCell\.js"/);
  const label = slice(timeline, "function buildGroupLabelElement(", "\nfunction getTimelineContainer(");
  assert.match(label, /decorateStartCell\(demarrage, group, \{ editingEnabled \}\)/);
});

// Une cellule cliquable ne doit pas lancer le glisser de sa ligne, comme les cellules de durée.
test("la cellule cliquable ne fait pas glisser la ligne", () => {
  const label = slice(timeline, "function buildGroupLabelElement(", "\nfunction getTimelineContainer(");
  assert.match(
    label,
    /const isEditableCell =\s*cellEl\.classList\.contains\("editable-duration-cell"\) \|\|\s*cellEl\.classList\.contains\("editable-demarrage-cell"\);/
  );
  assert.match(label, /editingEnabled && !isEditableCell \? "true" : "false"/);
});

test("un clic sur la cellule ouvre la saisie, sauf dans le champ déjà ouvert", () => {
  const bind = slice(timeline, "function bindDemarrageCellEditing(", "\n}\n");
  assert.match(bind, /closest\("\.group-row-grid \.editable-demarrage-cell"\)/);
  // Le clic sur le calendrier du champ doit garder son effet : il n'est ni annulé ni arrêté ici.
  assert.match(bind, /if \(targetEl\.closest\("\.editable-demarrage-input"\)\) return;[\s\S]*event\.preventDefault\(\);/);
  assert.match(bind, /startDemarrageCellEditing\(cellEl\)/);
  assert.match(bind, /\}, true\);/);
  assert.match(timeline, /bindDurationCellEditing\(container\);\s*bindDemarrageCellEditing\(container\);/);
});

test("une seule saisie à la fois, et sa ligne reste dans la page pendant qu'on défile", () => {
  const start = slice(timeline, "function startDemarrageCellEditing(", "\n}\n");
  // La saisie d'une durée ouverte ailleurs est annulée ; celle-ci prend la même place, que la
  // fenêtre de lignes lit pour garder la ligne (editedDurationGroupId).
  assert.match(start, /activeDurationEditor\.cancel\(\);/);
  assert.match(start, /activeDurationEditor = editor;/);
  assert.match(start, /openStartCellEditor\(cellEl, \{/);
  assert.match(start, /save: \(request\) => manualStartHandler\(request\)/);
  assert.match(start, /onClose: \(\) => \{[^}]*activeDurationEditor = null;[^}]*\}\s*releaseKeptRow\(\);/);
});

test("l'image de la ligne glissée ne garde pas l'apparence d'une cellule cliquable", () => {
  assert.match(
    timeline,
    /querySelectorAll\("\.editable-demarrage-cell"\)[\s\S]{0,200}classList\.remove\("editable-demarrage-cell", "is-editing-demarrage", "is-saving-demarrage"\)/
  );
});

test("main.js reçoit la saisie et la branche sur la frise", () => {
  assert.match(timeline, /export function setPlanningManualStartHandler\(handler\)/);
  assert.match(main, /setPlanningManualStartHandler,/);
  assert.match(main, /setPlanningManualStartHandler\(handleManualStartEdit\);/);
});

test("la date saisie s'affiche avant son écriture, se retire si elle échoue, puis le planning est relu", () => {
  const handler = slice(main, "async function handleManualStartEdit(", "\nasync function ");
  assert.match(handler, /assertPlanningEditing\(/);

  const shown = handler.indexOf("showManualStartOptimistically(");
  const written = handler.indexOf("await updatePlanningManualStart(");
  assert.ok(shown > 0, "la date doit être affichée tout de suite");
  assert.ok(shown < written, "l'affichage précède l'écriture");
  assert.match(handler, /catch \(error\) \{\s*undoOptimisticStart\(\);/, "l'échec retire l'affichage anticipé");
  assert.match(handler, /setPlanningStatus\(`[^`]*\$\{error\.message\}`\);\s*throw error;/, "le refus est affiché");
  // Comme le dépôt MS Project : relecture, puis recalcul des valeurs dérivées (retards, coffrages).
  assert.match(handler, /refreshPlanning\(\{\s*sync: true,\s*forceLoad: true,\s*forceSync: true,/);
  assert.match(
    main,
    /function showManualStartOptimistically\([^)]*\) \{[\s\S]*?planPlanningManualStart\(cachedPlanningRows,/,
    "l'affichage se calcule sur les lignes affichées, par la fonction que l'écriture utilise"
  );
});

test("style : cellule cliquable, champ date lisible même dans une colonne étroite", () => {
  assert.match(css, /#planningTimeline \.group-row-grid \.editable-demarrage-cell \{[^}]*cursor: pointer;/);
  assert.match(css, /\.editable-demarrage-cell\.is-editing-demarrage \{[^}]*overflow: visible !important;/);
  assert.match(css, /\.editable-demarrage-cell \.editable-demarrage-input \{[^}]*min-width: 124px;/);
  assert.match(css, /\.editable-demarrage-cell\.is-saving-demarrage \{[^}]*opacity: 0\.7;/);
});

test("la page charge la nouvelle version du script et du style", () => {
  assert.ok(html.includes("main.js?v=20261215-armatures4"));
  assert.ok(html.includes("styles.css?v=20261215-armatures4"));
});
