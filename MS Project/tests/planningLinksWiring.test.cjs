// Colonne « Planning » : branchement dans la page (lecture, signal, cellule, en-tête, grille).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (...parts) => fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8");

test("les liens sont lus en même temps que les tâches, sans attendre l'un l'autre", () => {
  const main = read("assets", "js", "main.js");

  assert.match(main, /Promise\.all\(\[\s*fetchMsProjectRows\(requestedProject\),\s*readPlanningLinks\(requestedProject\)/);
  assert.match(main, /fetchPlanningLinks\(/);
});

test("le planning affiché reçoit ses liens, y compris quand il est redessiné depuis le cache", () => {
  const main = read("assets", "js", "main.js");

  assert.match(
    main,
    /buildTimelineDataFromMsProjectRows\([^)]*\{[^}]*planningLinks:\s*cachedPlanningLinks/
  );
});

test("le signal de Planning Projet fait relire les liens du planning affiché", () => {
  const main = read("assets", "js", "main.js");

  assert.match(main, /addEventListener\("storage"/);
  assert.match(main, /isPlanningLinksSignalFor\(event,\s*state\.selectedProject\)/);
});

test("chaque ligne a sa cellule « Planning », dont l'infobulle liste les éléments reliés", () => {
  const timeline = read("assets", "js", "ui", "timeline.js");

  assert.match(timeline, /className = "cell-planning-link"/);
  assert.match(timeline, /buildPlanningLinkTooltipHtml\(/);
});

test("l'en-tête a la colonne « Planning Projet », après Equipe", () => {
  const html = read("Index.html");

  assert.match(
    html,
    /class="hcol c-team">Equipe<\/div>\s*<div class="hcol c-planning-link">Planning Projet<\/div>/
  );
});

test("toutes les grilles du tableau ont la colonne, et la largeur du tableau la compte", () => {
  const css = read("assets", "css", "styles.css");
  const service = read("assets", "js", "services", "msProjectService.js");

  const grids = [...css.matchAll(/grid-template-columns:\s*var\(--col-id\)[^;]*;/g)].map((m) => m[0]);
  assert.equal(grids.length, 3);
  // Variable nommée comme le titre (.c-planning-link), pour le réglage de largeur.
  grids.forEach((grid) => assert.match(grid, /var\(--col-team\) var\(--col-planning-link\)/));
  assert.match(css, /--left-grid-width: calc\([^;]*\+ var\(--col-team\) \+ var\(--col-planning-link\)\)/);
  assert.equal((css.match(/--col-planning-link: \d+px;/g) || []).length, 2, ":root et écran étroit");
  assert.match(service, /var\(--col-team\) var\(--col-planning-link\)/);
});
