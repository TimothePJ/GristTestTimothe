// Fenêtre de lignes du planning Structure : branchement dans la page (ce que vis-timeline
// reçoit, le suivi du défilement, les lignes vides et leur hauteur, ce qui a besoin du planning
// entier). Le comportement lui-même est éprouvé dans planningRowWindow.test.mjs et
// planningDataSetSync.test.mjs ; l'écran, dans un vrai navigateur.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const timeline = await readFile(new URL("../assets/js/ui/timeline.js", import.meta.url), "utf8");
const css = await readFile(new URL("../assets/css/styles.css", import.meta.url), "utf8");

const between = (start, end) => timeline.slice(timeline.indexOf(start), timeline.indexOf(end, timeline.indexOf(start) + start.length));

test("vis-timeline ne reçoit que la bande calculée par la fenêtre de lignes", () => {
  assert.match(timeline, /from "\.\/planningRowWindow\.js"/);
  assert.match(timeline, /from "\.\/planningDataSetSync\.js"/);
  assert.match(timeline, /planRowBand\(/);
  assert.match(timeline, /buildRowWindow\(/);
  // Aucun autre chemin ne donne des lignes ou des barres à vis-timeline.
  assert.equal((timeline.match(/syncRowsAndBars\(/g) || []).length, 1);
  assert.doesNotMatch(timeline, /(groupsDataSet|itemsDataSet)\.(update|add)\(/);
  assert.doesNotMatch(timeline, /function syncTimelineDataSet\(/);
});

test("les lignes sont rangées comme vis-timeline les range, par une seule fonction", () => {
  assert.match(timeline, /groupOrder: comparePlanningGroups/);
  assert.match(timeline, /\.sort\(\(a, b\) => comparePlanningGroups\(a\.group, b\.group\)\)/);
  assert.match(timeline, /canWindowRows\(/);
});

test("une ligne vide n'a pas de cellules", () => {
  assert.match(timeline, /groupTemplate: \(group\) =>\s*group\?\.isRowSpacer \? buildPlanningRowSpacerElement\(\) : buildGroupLabelElement\(group\)/);
});

test("la bande suit le défilement du tableau, de la page et la taille de la zone", () => {
  const bind = between("function bindRowWindow(", "\n}\n");
  assert.match(bind, /getPlanningScrollWrapper\(\)/);
  assert.match(bind, /addEventListener\("scroll", followViewportRows, \{ passive: true \}\)/);
  assert.match(bind, /window\.addEventListener\("scroll", followViewportRows, \{ passive: true \}\)/);
  assert.match(bind, /window\.addEventListener\("resize", followViewportRows\)/);
  // Retour de la vue Synthèse : la zone retrouve sa hauteur sans défilement.
  assert.match(bind, /new ResizeObserver\(/);
});

test("après un saut, la bande décalée est dessinée et décorée dans la même image", () => {
  const follow = between("function followViewportRows(", "\n}\n");
  assert.match(follow, /const jumped =\s/);
  // Saut : tout de suite. Défilement suivi : au début de l'image (rappel d'image), pour que le
  // redessin de vis-timeline tombe à l'image suivante.
  assert.match(follow, /if \(jumped\) \{[^}]*shiftRowWindow\(\{ jumped: true \}\);/);
  assert.match(follow, /pendingRowShift = requestAnimationFrame\(/);
  const shift = between("function shiftRowWindow(", "\n}\n");
  assert.match(shift, /syncRowWindow\(\{ shifting: true, jumped \}\)/);
  const sync = between("function syncRowWindow(", "\n}\n");
  assert.match(sync, /shifting \? withItemSetRedrawsHeld\(runRowWindowSync\) : runRowWindowSync\(\)/);
  assert.match(
    sync,
    /if \(changed && shifting && jumped\) \{\s*redrawTimelineNow\(\);\s*syncRenderedTimelineItems\(getTimelineContainer\(\)\);\s*\}/
  );
  // Défilement suivi : vis-timeline ajoute les lignes arrivées en fin de liste et ne les range
  // qu'à son redessin ; elles sont rangées tout de suite (seules elles bougent), sans quoi les
  // lignes visibles sautaient d'une dizaine de lignes pendant une image en remontant. Le
  // redessin complet, lui, attend l'image suivante.
  assert.match(sync, /else if \(changed && shifting\) \{\s*orderRowsNow\(\);\s*\}/);
  const order = between("function orderRowsNow(", "\n}\n");
  assert.match(order, /itemSet\?\._orderGroups/);
  assert.doesNotMatch(sync, /redrawNow/);
});

test("les lignes sont rangées sans tout détacher à chaque changement de bande", () => {
  assert.match(timeline, /from "\.\/planningGroupOrder\.js"/);
  const creation = between("timelineInstance = new window.vis.Timeline(", "timelineInstance.initialFitDone = true;");
  assert.match(creation, /installInPlaceGroupOrdering\(timelineInstance, \{ isPinned: isPinnedRowElement \}\)/);
  // Une ligne qui contient le champ en cours de saisie, ou la ligne glissée, ne bouge jamais :
  // déplacée, la saisie s'enregistrait d'elle-même (saut de la barre de défilement par-dessus).
  const pinned = between("function isPinnedRowElement(", "\n}\n");
  assert.match(pinned, /document\.activeElement/);
  assert.match(pinned, /element\.contains\(active\)/);
  assert.match(pinned, /activePlanningDraggedRowEl/);
});

test("les synchronisations passent une à une, et une erreur fait refaire la bande", () => {
  assert.match(timeline, /createSerialSync\(applyRowWindow\)/);
  assert.match(timeline, /catch \(error\) \{\s*(\/\/[^\n]*\s*)*rowBand = null;\s*throw error;/);
});

test("les armatures liées d'un coffrage se cherchent dans tout le planning, pas dans la page", () => {
  const collect = between("function collectLinkedArmatureRowIdsForCoffrage(", "\n}\n");
  assert.match(collect, /allGroups\.forEach\(/);
  assert.doesNotMatch(collect, /groupsDataSet/);
  // Une armature hors de l'écran figure quand même dans l'image du glisser.
  const elements = between("function collectLinkedArmatureRowElements(", "\n}\n");
  assert.match(elements, /buildGroupLabelElement\(/);
});

test("la ligne glissée reste dans la page jusqu'au lâcher, puis la bande se recale", () => {
  const start = between("function handlePlanningNativeDragStart(", "\n}\n");
  assert.match(start, /keptDraggedGroupId = /);
  assert.match(start, /activePlanningDraggedRowIds = new Set\(/);
  assert.match(timeline, /appliedKeepIndex = keptRowIndex\(\);/);
  assert.match(timeline, /keepIndex: appliedKeepIndex/);
  const clear = between("function clearPlanningRowDraggingState(", "\n}\n");
  assert.match(clear, /keptDraggedGroupId = "";\s*releaseKeptRow\(\);/);
});

test("une armature liée qui entre dans la page pendant le glisser y arrive estompée", () => {
  const label = between("function buildGroupLabelElement(", "\nfunction getTimelineContainer(");
  assert.match(label, /activePlanningDraggedRowIds\.has\(/);
  assert.match(label, /classList\.add\("is-dragging-row"\)/);
});

test("une ligne dont une durée est en cours de saisie reste dans la page, comme avant", () => {
  // La saisie reste ouverte quand on fait défiler sa ligne hors de l'écran : rien ne change
  // pour l'utilisateur.
  const kept = between("function keptRowIndex(", "\n}\n");
  assert.match(kept, /keptDraggedGroupId \|\| editedDurationGroupId\(\)/);
  const edited = between("function editedDurationGroupId(", "\n}\n");
  assert.match(edited, /activeDurationEditor\?\.cellEl/);
  assert.match(edited, /dataset\.planningGroupId/);
  // Saisie terminée : la bande se recale.
  const start = between("function startDurationCellEditing(", "\nfunction bindDurationCellEditing(");
  assert.match(start, /const finalize = \(\) => \{[^}]*activeDurationEditor = null;[^}]*\}\s*releaseKeptRow\(\);/);
  assert.doesNotMatch(timeline, /editorWasInPage/);
});

test("une barre sélectionnée le reste quand sa ligne sort de la page puis revient", () => {
  // vis-timeline oublie la sélection d'une barre qu'on lui retire, sans le signaler.
  assert.match(timeline, /selectedItemIds = Array\.isArray\(properties\.items\) \? \[\.\.\.properties\.items\] : \[\];/);
  const passe = between("function applyRowWindow(", "\n}\n");
  assert.ok(passe.indexOf("syncRowsAndBars(") < passe.indexOf("restoreItemSelection()"));
  const restore = between("function restoreItemSelection(", "\n}\n");
  // Une barre disparue du planning (relecture, autre projet) est oubliée pour de bon.
  assert.match(restore, /itemFingerprintById\.has\(/);
  assert.match(restore, /timelineInstance\.setSelection\(/);
  const forget = between("function forgetRowWindowPlanning(", "\n}\n");
  assert.match(forget, /selectedItemIds = \[\];/);
});

test("vider le planning oublie aussi la fenêtre de lignes", () => {
  const clear = between("export function clearPlanningTimeline(", "\n}\n");
  assert.match(clear, /forgetRowWindowPlanning\(\)/);
});

test("la hauteur d'une ligne vide est une variable posée sur ses seuls éléments", () => {
  const rule = new RegExp(
    "#planningTimeline \\.vis-labelset \\.vis-label\\.planning-row-spacer,\\s*" +
      "#planningTimeline \\.vis-foreground \\.vis-group\\.planning-row-spacer,\\s*" +
      "#planningTimeline \\.vis-background \\.vis-group\\.planning-row-spacer\\s*\\{" +
      "\\s*height: var\\(--planning-row-spacer-height, 0px\\) !important;" +
      "\\s*min-height: 0 !important;"
  );
  assert.match(css, rule);
  // Sur le conteneur du planning, chaque changement recalculait le style de toute la frise
  // (11 à 18 ms par décalage de bande) ; sur les lignes vides, 0,2 ms.
  const apply = between("function applyRowSpacerHeights(", "\n}\n");
  assert.match(apply, /setProperty\("--planning-row-spacer-height"/);
  assert.doesNotMatch(apply, /container\.style\.setProperty/);
  assert.doesNotMatch(timeline, /--planning-row-spacer-(top|middle|bottom)/);
  // Posée après la mise à jour des données : les éléments d'une ligne vide arrivée y sont.
  const passe = between("function applyRowWindow(", "\n}\n");
  assert.ok(passe.indexOf("syncRowsAndBars(") < passe.indexOf("applyRowSpacerHeights("));
  // Les lignes entrent et sortent pendant le défilement : pas de recalage du défilement sur elles.
  // (La règle de base, pas seulement celle du planning intégré à Synchro.)
  assert.match(css, /\n#timelineWrapper \{[^}]*overflow-anchor: none;/);
});
