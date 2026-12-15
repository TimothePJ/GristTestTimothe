// « Editer » est retenu par service : changer de service (Structure → Synthese, Synthese →
// Structure ou tout autre) prend l'état laissé sur le nouveau service (verrouillé s'il n'y a
// jamais été activé), et le retrouve au retour. La vue Global, en lecture seule, n'y touche pas.
// Le planning du nouveau service se recharge ensuite, déjà dans le bon état.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const mainJs = await readFile(new URL("../assets/js/main.js", import.meta.url), "utf8");

function sliceBetween(source, startToken, endToken) {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  assert.ok(start >= 0 && end > start, `bornes introuvables : ${startToken} → ${endToken}`);
  return source.slice(start, end);
}

test("changement de service : l'état d'« Editer » du nouveau service est repris avant le rechargement", () => {
  const bind = sliceBetween(mainJs, "function bindPlanningServiceRefresh(", "// ---------- ARCHIVE vue Synthese v1");
  const listener = sliceBetween(bind, "serviceContext.onServiceChange(", "});\n}");
  assert.match(listener, /^serviceContext\.onServiceChange\(\(_context, change = \{\}\) => \{/);
  assert.match(listener, /if \(!globalSpaceActive\) \{/);
  assert.match(
    listener,
    /planningEditingMemory\.switchService\(\s*change\.previousService,\s*change\.selectedService,\s*planningEditingEnabled\s*\)/
  );
  assert.match(
    listener,
    /setPlanningEditingEnabled\(nextEnabled, \{ rerender: false, notify: false \}\);/
  );
  assert.ok(
    listener.indexOf("switchService(") < listener.indexOf("void refreshPlanning({"),
    "le planning du nouveau service se recharge déjà dans le bon état"
  );
});

test("la mémoire par service est créée une fois, avec l'état d'« Editer »", () => {
  assert.match(mainJs, /import \{ createServiceEditingMemory \} from "\.\/services\/editingMemory\.js";/);
  const declaration = mainJs.indexOf("const planningEditingMemory = createServiceEditingMemory();");
  assert.ok(declaration > 0 && declaration < mainJs.indexOf("function setPlanningEditingEnabled("));
});

test("le changement d'état passe par setPlanningEditingEnabled : bouton, classes du body et tâches Synthese suivent", () => {
  const editing = sliceBetween(mainJs, "function setPlanningEditingEnabled(", "function requirePlanningEditing(");
  assert.match(editing, /updatePlanningEditToggle\(\);/);
  assert.match(editing, /syntheseTasks\?\.setEditingEnabled\(isPlanningEditingUnlocked\(\)\);/);
});
