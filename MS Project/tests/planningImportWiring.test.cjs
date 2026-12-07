// Plannings par projet : branchement dans la page (droits, liste des projets, fenêtre d'import).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const widgetDir = path.join(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(widgetDir, ...parts), "utf8");

test("la page charge le module commun des droits en mode « contexte seul », avant le widget", () => {
  const html = read("Index.html");

  let previous = -1;
  [
    "grist-plugin-api.js",
    'mode: "context-only"',
    "../shared/service-context-core.js",
    "../shared/grist-service-context.js",
    "assets/js/main.js",
  ].forEach((marker) => {
    const index = html.indexOf(marker);
    assert.ok(index > previous, `${marker} doit être chargé dans cet ordre`);
    previous = index;
  });
});

// Les deux widgets partagent la même page : ils doivent lire les droits avec le même module,
// à la même adresse (version comprise), sans quoi le navigateur en charge deux.
test("le module commun est celui de Planning Projet, à la même adresse", () => {
  const html = read("Index.html");
  const planningHtml = fs.readFileSync(
    path.join(widgetDir, "..", "Planning Projet", "index.html"),
    "utf8"
  );

  for (const script of ["service-context-core.js", "grist-service-context.js"]) {
    const tag = html.match(new RegExp(`src="(\\.\\./shared/${script}[^"]*)"`));
    assert.ok(tag, `${script} absent de la page`);
    assert.ok(planningHtml.includes(`src="${tag[1]}"`), `adresse différente de Planning Projet : ${tag[1]}`);
    assert.ok(fs.existsSync(path.join(widgetDir, tag[1].split("?")[0])), `module introuvable : ${tag[1]}`);
  }
});

test("la liste propose des projets, et non plus des noms de fichier", () => {
  const html = read("Index.html");
  const selectors = read("assets", "js", "ui", "selectors.js");

  assert.match(html, /<label for="projectDropdown"[^>]*>Projet :<\/label>/);
  assert.match(html, /<option value="">Choisir un projet<\/option>/);
  assert.match(selectors, /option\.value = value;/);
  assert.match(selectors, /option\.textContent = label;/);
});

test("les plannings proposés sont ceux des projets de l'utilisateur", () => {
  const main = read("assets", "js", "main.js");

  assert.match(main, /readProjectAccess\(\)/);
  assert.match(main, /buildCatalog\(catalog\.rows, projectAccess\.projects\)/);
  assert.match(main, /buildPlanningOptions\(planningEntries, \{ isAdmin: projectAccess\.isAdmin \}\)/);
});

// La liste attend les droits et le catalogue : lus l'un après l'autre, l'ouverture coûte un
// aller-retour de plus avec le serveur.
test("à l'ouverture, les droits et le catalogue sont lus en même temps", () => {
  const main = read("assets", "js", "main.js");
  const bootstrap = main.slice(main.indexOf("async function bootstrap"));

  assert.match(
    bootstrap,
    /await Promise\.all\(\[\s*readProjectAccess\(\),\s*fetchPlanningCatalog\(\)/
  );
  assert.doesNotMatch(bootstrap, /await readProjectAccess\(\)/);
});

test("un changement de droits refait la liste des plannings", () => {
  const main = read("assets", "js", "main.js");

  assert.match(main, /watchProjectAccess\(/);
});

test("l'import passe par la fenêtre : fichier lu, projet choisi, puis une seule écriture", () => {
  const main = read("assets", "js", "main.js");

  assert.match(main, /readMsProjectXmlFile\(selectedFile\)/);
  assert.match(main, /openImportDialog\(\{/);
  assert.match(main, /planReplacement\(entries, \{ project, fileName: parsed\.sourceFileName \}\)/);
  assert.match(main, /previewPlanningImport\(\{ parsed, replaced: plan\.replaced \}\)/);
  assert.match(
    main,
    /importMsProjectPlanning\(\{\s*parsed,\s*projectRef: project\.id,\s*replaced: preview\.replaced,?\s*\}\)/
  );
  assert.doesNotMatch(main, /importMsProjectXmlFile|buildProjectOptions/);
});

test("le projet est proposé d'office d'après le nom du fichier", () => {
  const main = read("assets", "js", "main.js");

  assert.match(main, /guessProjectFromFileName\(parsed\.sourceFileName, projectAccess\.projects\)/);
});

test("après un remplacement, les sections repliées suivent le nouveau planning", () => {
  const main = read("assets", "js", "main.js");

  assert.match(main, /outlineState\.copy\(/);
});

test("la fenêtre d'import est une fenêtre modale, décrite par le plan d'import", () => {
  const dialog = read("assets", "js", "ui", "importDialog.js");
  const html = read("Index.html");
  const css = read("assets", "css", "importDialog.css");

  assert.match(dialog, /document\.createElement\("dialog"\)/);
  assert.match(dialog, /\.showModal\(\)/);
  assert.match(dialog, /describeImportPreview\(/);
  assert.match(html, /href="\.\/assets\/css\/importDialog\.css"/);
  assert.match(css, /\.ms-import-dialog::backdrop/);
});

test("le catalogue connaît la colonne Projet", () => {
  const config = read("assets", "js", "config.js");

  assert.match(config, /msProjectNamesTable:\s*\{[\s\S]*?project:\s*"Projet"/);
});

// Quelqu'un remplit « Projet » dans Grist, ou importe un planning depuis un autre poste : la
// liste doit suivre sans recharger la page. Seul le catalogue (une ligne par planning) est
// suivi, jamais la table des tâches.
test("un changement du catalogue refait la liste des plannings", () => {
  const main = read("assets", "js", "main.js");

  assert.match(
    main,
    /watchPlanningCatalog\(handlePlanningCatalogChange, \{\s*tableName: APP_CONFIG\.grist\.msProjectNamesTable\.sourceTable,?\s*\}\)/
  );
  const handler = main.slice(
    main.indexOf("async function handlePlanningCatalogChange"),
    main.indexOf("async function handleProjectChange")
  );
  assert.match(handler, /reloadPlanningSelector\(\{ forceRefresh: true \}\)/);
  // L'import refait lui-même la liste à la fin de son écriture.
  assert.match(handler, /if \(importInProgress\) return;/);
});

test("le suivi passe par le module commun, qui ne relit que le catalogue", () => {
  const access = read("assets", "js", "services", "projectAccess.js");

  assert.match(access, /context\.watchContextTables\(\[tableName\]/);
  assert.doesNotMatch(access, /MsProject"|msProjectTable/);
});

// Une liste refaite pendant qu'un autre planning vient d'être choisi (fin d'un import) ne
// doit pas remettre l'ancien choix : le planning affiché est lu après la lecture du catalogue.
// Et si ce planning vient d'être remplacé, l'écran suit le projet vers le nouveau.
test("la liste refaite suit le planning affiché au moment où la lecture revient", () => {
  const main = read("assets", "js", "main.js");
  const reload = main.slice(
    main.indexOf("async function reloadPlanningSelector"),
    main.indexOf("function describeEmptySelection")
  );

  assert.match(
    reload,
    /await loadPlanningOptions\(\{ forceRefresh \}\);[\s\S]*followPlanning\(state\.selectedProject, previousEntries, planningEntries\)/
  );
  assert.doesNotMatch(reload, /select = state\.selectedProject/);
  // Les sections repliées suivent le planning, comme après un import fait ici.
  assert.match(reload, /outlineState\.copy\(previousName, selectedProject\)/);
});
