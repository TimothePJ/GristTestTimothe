// Fenêtre de lignes : branchement dans la page (ce que vis-timeline reçoit, le suivi du
// défilement, les lignes vides et leur hauteur).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (...parts) => fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8");

test("vis-timeline ne reçoit que la bande calculée par la fenêtre de lignes", () => {
  const timeline = read("assets", "js", "ui", "timeline.js");

  assert.match(timeline, /from "\.\/rowWindow\.js"/);
  assert.match(timeline, /from "\.\/dataSetSync\.js"/);
  assert.match(timeline, /planRowBand\(/);
  assert.match(timeline, /buildRowWindow\(/);
  // Aucun autre chemin ne donne des lignes ou des barres à vis-timeline.
  assert.equal((timeline.match(/syncRowsAndBars\(/g) || []).length, 1);
  assert.doesNotMatch(timeline, /(groupsDataSet|itemsDataSet)\.(update|add)\(/);
});

test("la bande suit le défilement de la page et la taille de la fenêtre", () => {
  const timeline = read("assets", "js", "ui", "timeline.js");

  assert.match(timeline, /addEventListener\("scroll", followViewportRows/);
  assert.match(timeline, /addEventListener\("resize", followViewportRows/);
});

test("les synchronisations passent une à une, et une erreur fait refaire la bande", () => {
  const timeline = read("assets", "js", "ui", "timeline.js");

  assert.match(timeline, /createSerialSync\(/);
  // Après une erreur, le prochain défilement doit resynchroniser même si la bande n'a pas bougé.
  assert.match(timeline, /catch \(error\) \{\s*(\/\/[^\n]*\s*)*rowBand = null;\s*throw error;/);
});

test("une ligne en cours de glisser reste dans la page jusqu'au lâcher", () => {
  const timeline = read("assets", "js", "ui", "timeline.js");

  // Sortie de la page, elle ne ferait plus remonter la fin du glisser.
  assert.match(timeline, /if \(activeDraggedRowEl\?\.isConnected\) return;/);
  assert.match(timeline, /clearRowDraggingState\(null, "dragend"\);\s*(\/\/[^\n]*\s*)*followViewportRows\(\);/);
});

test("seule une saisie de date que ce défilement vient de sortir de la page est enregistrée", () => {
  const timeline = read("assets", "js", "ui", "timeline.js");

  assert.match(timeline, /editorWasInPage/);
});

test("à l'impression, toutes les lignes reviennent dans la page le temps d'imprimer", () => {
  const timeline = read("assets", "js", "ui", "timeline.js");

  assert.match(timeline, /addEventListener\("beforeprint"/);
  assert.match(timeline, /addEventListener\("afterprint"/);
  assert.match(timeline, /windowFrom: printingAllRows \? Infinity : undefined/);
});

test("la période affichée se cale sur toutes les barres, pas sur celles de la bande", () => {
  const timeline = read("assets", "js", "ui", "timeline.js");

  assert.match(timeline, /computeRange\(items \|\| \[\]\)/);
});

test("un gros dépli s'affiche d'un coup : vis-timeline n'en reçoit de toute façon que la bande", () => {
  const main = read("assets", "js", "main.js");

  // L'ancien dépli en deux temps (premières lignes, puis le reste) redessinait deux fois.
  assert.doesNotMatch(main, /unfoldStages|inTwoStages/);
  assert.equal(fs.existsSync(path.join(__dirname, "..", "assets", "js", "unfoldStages.js")), false);
});

test("une ligne vide n'a pas de cellules, et sa hauteur vient de la feuille de style", () => {
  const timeline = read("assets", "js", "ui", "timeline.js");
  const css = read("assets", "css", "timeline.css");

  assert.match(timeline, /isRowSpacer/);
  assert.match(timeline, /setProperty\("--ms-row-spacer-top"/);
  assert.match(timeline, /setProperty\("--ms-row-spacer-bottom"/);
  for (const side of ["top", "bottom"]) {
    // Tableau, bande des barres et fond : les trois zones gardent la même hauteur.
    for (const zone of [".vis-labelset .vis-label", ".vis-foreground .vis-group", ".vis-background .vis-group"]) {
      assert.ok(
        css.includes(`#msProjectTimeline ${zone}.ms-row-spacer-${side}`),
        `règle manquante : ${zone}.ms-row-spacer-${side}`
      );
    }
    assert.match(css, new RegExp(`height: var\\(--ms-row-spacer-${side}, 0px\\) !important`));
  }
});
