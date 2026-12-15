import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), "utf8");
const mainSource = read("assets/js/main.js");
const indexSource = read("index.html");
const domSource = read("assets/js/ui/dom.js");
const body = (pattern, label) => {
  const found = mainSource.match(pattern);
  assert.ok(found, `${label} introuvable`);
  return found[0];
};
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("performLoadData évalue la porte avant de lire les tables de données", () => {
  const source = body(/async function performLoadData\([\s\S]*?\n\}/, "performLoadData");
  const gateIndex = source.indexOf("evaluateManagerGate()");
  const fetchIndex = source.indexOf("fetchProjectDataTables(");
  assert.ok(gateIndex >= 0 && fetchIndex > gateIndex);
  assert.match(source, /if \(!gate\.open\) \{[\s\S]*?showClosedManagerGate\(gate\);[\s\S]*?return false;/);
  assert.match(source, /filterManagedProjectRows\(cachedProjectRows, gate\)/);
});

test("le démarrage attend le runtime et ne charge rien porte fermée", () => {
  const source = body(/async function initProjectDropdown\(\)\s*\{[\s\S]*?\n\}/, "initProjectDropdown");
  assert.match(source, /await window\.GristServiceContext\?\.whenReady\?\.\(\)/);
  const closedIndex = source.indexOf("if (!gate.open)");
  assert.ok(closedIndex > source.indexOf("evaluateManagerGate()"));
  assert.ok(source.indexOf("loadData(") > closedIndex);
  assert.match(source, /if \(!gate\.open\) \{[\s\S]*?showClosedManagerGate\(gate\);[\s\S]*?return;/);
});

test("bootstrap ne pose plus lui-même les surveillances de tables", () => {
  const source = body(/export async function bootstrap\(\)\s*\{[\s\S]*?\n\}/, "bootstrap");
  assert.doesNotMatch(source, /bindExpenseDataRefresh\(\)/);
  assert.match(source, /bindManagerGateRefresh\(\)/);
  assert.ok(source.indexOf("bindManagerGateRefresh()") < source.indexOf("initProjectDropdown()"));
});

test("les surveillances sont posées porte ouverte et retirées porte fermée", () => {
  assert.match(mainSource, /onOpen:\s*\(\)\s*=>\s*bindExpenseDataRefresh\(\)/);
  assert.match(mainSource, /onClose:\s*\(\)\s*=>\s*unbindExpenseDataRefresh\(\)/);
  assert.match(mainSource, /onClosedByContext:\s*\(gate\)\s*=>\s*showClosedManagerGate\(gate\)/);
  const unbind = body(/function unbindExpenseDataRefresh\(\)\s*\{[\s\S]*?\n\}/, "unbindExpenseDataRefresh");
  assert.match(unbind, /expenseDataRefreshBound = false/);
  const bind = body(/function bindExpenseDataRefresh\(\)\s*\{[\s\S]*?\n\}/, "bindExpenseDataRefresh");
  assert.match(bind, /bindToken !== expenseDataRefreshBindToken/);
});

test("la réouverture décidée par la porte passe par reopenManagerGate", () => {
  assert.match(mainSource, /onReopen:\s*\(gate\)\s*=>\s*\{\s*void reopenManagerGate\(gate\);\s*\}/);
});

test("fermer la porte annule le chargement en cours et vide la sélection", () => {
  const source = body(/function showClosedManagerGate\(gate\)\s*\{[\s\S]*?\n\}/, "showClosedManagerGate");
  assert.match(source, /expenseDataLoadGeneration \+= 1/);
  assert.match(source, /selectedProjectId: null/);
  assert.match(source, /teamMembers: \[\]/);
  assert.match(source, /renderApp\(\)/);
});

test("renderApp commence par la porte et ne montre aucun projet porte fermée", () => {
  const source = body(/function renderApp\([^)]*\)\s*\{[\s\S]*?\n\}/, "renderApp");
  assert.ok(source.indexOf("renderManagerGate(gate)") < source.indexOf("renderProjectOptions("));
  assert.match(source, /const selectedProject = gate\.open \? getSelectedProject\(\) : null;/);
});

test("le panneau masque le contenu par attribut et par style en ligne", () => {
  const source = body(/function renderManagerGate\(gate\)\s*\{[\s\S]*?\n\}/, "renderManagerGate");
  assert.match(source, /dom\.managerAccessGate/);
  assert.match(source, /dom\.mainContainer/);
  assert.match(mainSource, /element\.hidden = hidden;\s*\n\s*element\.style\.display = hidden \? "none" : "";/);
});

test("le runtime prévient la porte de tout changement de contexte", () => {
  const source = body(/function bindManagerGateRefresh\(\)\s*\{[\s\S]*?\n\}/, "bindManagerGateRefresh");
  assert.match(source, /\.subscribe\(/);
  assert.match(source, /handleContextChange\(\)/);
});

test("index.html porte le panneau, le conteneur et la nouvelle version", () => {
  assert.match(indexSource, /<section id="manager-access-gate"[^>]*\bhidden\b/);
  assert.match(indexSource, /id="manager-access-gate-title"/);
  assert.match(indexSource, /id="manager-access-gate-message"/);
  assert.match(indexSource, /<div class="container" id="expense-main-container">/);
  // Une même version sur les six références locales : un navigateur ne peut pas
  // garder en cache l'une d'elles d'avant le déploiement.
  const versions = [
    "assets/css/variables.css",
    "assets/css/styles.css",
    "../shared/service-context-core.js",
    "../shared/grist-service-context.js",
    "../shared/project-mutation-sync-relay.js",
    "assets/js/main.js",
  ].map((reference) => {
    const found = indexSource.match(new RegExp(`(?:src|href)="${escapeRegExp(reference)}\\?v=([^"]+)"`));
    assert.ok(found, `${reference} sans ?v=`);
    return found[1];
  });
  assert.equal(new Set(versions).size, 1, `versions différentes : ${versions.join(", ")}`);
  assert.doesNotMatch(indexSource, /20260812-sync6/);
  ["managerAccessGate", "managerAccessGateTitle", "managerAccessGateMessage", "mainContainer", "projectSelection"]
    .forEach((key) => assert.equal((domSource.match(new RegExp(`\\b${key}\\b`, "g")) || []).length, 2, key));
});
