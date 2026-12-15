// Read-only vis-timeline pane for Planning Projet phases (top pane of planning-synchro).
// This is a DOM module: it uses the global `vis` (vis-timeline UMD, loaded via a
// plain <script> tag in index.html / dev/harness.html) and cannot be unit-tested
// under `node --test` (verified instead via node --check + browser harness).
//
// The vis.Timeline construction pattern (new vis.Timeline(container, itemsDataSet,
// groupsDataSet, options)) is adapted from `Planning Projet/assets/js/ui/timeline.js`
// (~lines 5677-5731). The item shape (content = short phase label, title = fallback
// plain-text tooltip) is adapted from the same file's createAggregatePhaseItem
// (~lines 4157-4182). Unlike the source app, this pane is entirely read-only and
// externally controlled: native zoom/pan/edit/select are disabled and the window is
// only ever moved via setWindow(), driven by the shared sync controller (later task).

import {
  buildPlanningItems,
  aggregatePlanningItems,
  getFirstPhaseDate,
} from "./phases.js";
import {
  PAN_GUARD_SCREENS,
  buildPanBuffer,
  panBufferCovers,
  panTranslatePx,
  measureDrawnScale,
} from "./panBuffer.js";

// Classe posee sur le conteneur pendant un glisser (et le temps que vis revienne
// a la fenetre exacte) : calques pour les elements decales, axe coupe a son
// panneau (cf. styles.css).
const PANNING_CLASS = "ps-planning--panning";
// Delai sans changement de fenetre apres lequel le dessin elargi est prepare.
const REST_BUFFER_DELAY_MS = 350;
// Elements decales pendant un glisser : contenu des lignes, grille, axe des
// dates et ligne « aujourd'hui ». Chacun est coupe par son panneau.
const PAN_TARGET_SELECTORS = [
  ".vis-panel.vis-center > .vis-content",
  ".vis-panel.vis-center > .ps-today-line",
  ".vis-panel.vis-top > .vis-time-axis",
  ".vis-panel.vis-background.vis-vertical > .vis-time-axis",
];

const DAY_MS = 24 * 3600 * 1000;
// Pixel buffer around the visible window for the item-windowing filter
// (applyWindowedItems). Large enough to keep near-off-screen items (which vis
// positions and the panes expect just outside the view), small enough to stay
// within vis-timeline's pixel threshold for positioning an out-of-window item —
// beyond it vis leaves the node unpositioned at left:0 (the stray "far-left"
// segment, most visible when zoomed out).
const WINDOW_ITEM_BUFFER_PX = 200;

const TIMELINE_OPTIONS = {
  editable: false,
  selectable: false,
  zoomable: false,
  moveable: false,
  stack: true,
  orientation: { axis: "top" },
  margin: { item: 4, axis: 4 },
  // Anchor each item's content to its own box (NOT the viewport). vis-timeline's
  // default `align:'auto'` keeps a partially/fully off-screen item's label pinned
  // at the visible edge, so a segment whose date is left of the current window
  // showed its content stuck at the far-left of the frise ("un segment au bout à
  // gauche alors qu'il devrait pas s'afficher"). 'center' makes the content
  // scroll off with its box, so out-of-window segments are simply not seen.
  align: "center",
  // vis's own current-time line is NOT used: it spans the date axis too (the user
  // wants the marker only on the rows) and it advances in real time, drifting away
  // from the past/current split (which is frozen at build time). A custom line is
  // drawn instead (updateTodayLine), inside the rows panel only and at the SAME
  // instant as the split -> always aligned, never on the frise/axis.
  showCurrentTime: false,
  // Row height +50% is driven from CSS on the LABEL (styles.css
  // `#ps-planning .vis-label .vis-inner` vertical padding): vis sizes each row
  // from the label's natural height, not the item's, so growing the label grows
  // the row (~20px -> ~30px); paneMath then measures the taller row.
  // Sticky time axis + bounded height: with `maxHeight` set and
  // `verticalScroll:true`, vis keeps the `orientation.axis:'top'` band fixed and
  // scrolls only the group/label area when content exceeds the cap; below the
  // cap it renders at content height (no blank rows). The cap in px is driven by
  // the splitter (ui/topPaneResizer.js -> setMaxHeight). horizontalScroll stays
  // off — horizontal navigation is entirely controller-driven (setWindow). The
  // initial maxHeight is a sane fallback until the resizer measures and refines.
  maxHeight: 460,
  verticalScroll: true,
  horizontalScroll: false,
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// vis-timeline (standalone build) renders an item's `title` as HTML inside its
// own `.vis-tooltip` popup (NOT as a plain `title` attribute — the item elements
// carry none). So the rich HTML built by buildPhaseTooltipHtml() /the vendored
// builder (`<div><strong>…</strong>…</div>` rows, `<b>…</b><br>…`) renders as a
// readable multi-line tooltip — exactly like Planning Projet. In the aggregate
// ("Rassembler") view this is what surfaces the FULL list of tasks composing a
// merged segment. It is passed through verbatim (no plain-text flattening).

function toVisGroups(groups) {
  return (groups || []).map((group) => {
    const label = group.label || "";
    if (group.isZoneHeader) {
      // Read-only full-width Zone header row (Planning Projet's zone-header-group);
      // left cell shows the zone name (styled via CSS on .zone-header-group).
      return {
        id: group.id,
        className: group.className || "zone-header-group",
        content: escapeHtml(label),
        title: label,
      };
    }
    // Task rows: left label = task name ONLY (single line, ellipsis via CSS) so
    // the shared-frise left column stays aligned; the record's ID2/Zone/Groupe
    // linkage rides on the group `title` (vis sanitizes injected HTML attributes,
    // so a titled <span> in content does not work). Aggregate-mode groups have no
    // titleText -> fall back to the label. `typeClass` (row-type-*) tints the left
    // label cell with the document-type colour from Planning Projet (styles.css).
    return {
      id: group.id,
      className: group.typeClass || "",
      content: escapeHtml(label),
      title: group.titleText || label,
    };
  });
}

function toVisItems(items) {
  return (items || []).map((item) => ({
    id: item.id,
    group: item.group,
    start: item.start,
    end: item.end,
    // Preserve the builder's item type (phase bands = "range", zone bands =
    // "background") and its exact className + inline style (realisation/retard
    // colours) so the bars render identically to Planning Projet.
    type: item.type || "range",
    className: item.className || "",
    style: item.style || "",
    content: escapeHtml(item.phaseLabel || ""),
    title: item.tooltip || "",
  }));
}

function startOfMinuteMs(ms) {
  return Math.floor(ms / 60000) * 60000;
}

export function createPlanningRenderer(containerEl) {
  let timeline = null;
  let groupsDataSet = null;
  let itemsDataSet = null;
  let lastRows = [];
  let lastColumns = null;
  let lastGroupCount = 0;
  let lastAggregate = false;
  let lastOptions = {};
  // Full item set (every phase/reception/démarrage/background) plus the current
  // window, so we can feed vis ONLY the items near the visible window (see
  // applyWindowedItems).
  let allItems = [];
  let lastWindowStartMs = null;
  let lastWindowEndMs = null;
  // Ids actuellement dans le DataSet vis (fenêtrage). On diffe contre cet
  // ensemble pour ne créer/détruire que les nœuds entrant/sortant de la fenêtre,
  // au lieu de tout recréer (clear()+add()) — vis re-rendait alors TOUS les
  // segments à chaque dézoom.
  let appliedItemIds = new Set();
  // Instant of the "today" marker, captured at render time and floored to the
  // MINUTE so it stays in lock-step with the past/current split (which the builder
  // computes at build time) — same minute, no real-time drift. See updateTodayLine.
  let todayInstantMs = startOfMinuteMs(Date.now());
  // Glisser (cf. panBuffer.js). `drawn` : ce que vis a REELLEMENT dessine, releve
  // apres chacun de ses dessins (debut de fenetre + echelle). `requestedStartMs` :
  // debut de la fenetre a montrer. Le decalage applique vaut toujours la
  // difference des deux : nul au repos, il compense pendant un geste ET pendant
  // l'image ou vis n'a pas encore redessine (il redessine a l'image suivante).
  // `panBuffer` : fenetre elargie demandee a vis pendant un glisser, null sinon.
  let drawn = null;
  let requestedStartMs = null;
  let requestedEndMs = null;
  let panBuffer = null;
  // Largeurs a la taille normale du pane (reference de l'echelle) : racine vis et
  // zone des barres. Mesurees quand vis montre la fenetre exacte.
  let exactRootWidthPx = 0;
  let exactCenterWidthPx = 0;

  function getPanTargets() {
    if (!(containerEl instanceof HTMLElement)) return [];
    return PAN_TARGET_SELECTORS
      .map((selector) => containerEl.querySelector(selector))
      .filter((element) => element instanceof HTMLElement);
  }

  function applyPanTranslate() {
    if (!(containerEl instanceof HTMLElement)) return;
    const translatePx = panTranslatePx(drawn, requestedStartMs);
    const value = translatePx === 0 ? "" : `${translatePx}px 0px`;
    getPanTargets().forEach((element) => {
      if (element.style.translate !== value) element.style.translate = value;
    });
    // Repos atteint : plus de calques ni d'axe coupe.
    if (!panBuffer && translatePx === 0) containerEl.classList.remove(PANNING_CLASS);
  }

  // Apres chaque dessin de vis : releve ce qui est a l'ecran, puis recale.
  function recordDrawnWindow() {
    if (!timeline) return;
    const visWindow = typeof timeline.getWindow === "function" ? timeline.getWindow() : null;
    const startMs = visWindow && visWindow.start ? new Date(visWindow.start).getTime() : NaN;
    const util = timeline.body && timeline.body.util;
    const endMs = visWindow && visWindow.end ? new Date(visWindow.end).getTime() : NaN;
    const pxPerMs = measureDrawnScale(util && util.toScreen, startMs);
    drawn = pxPerMs && endMs > startMs ? { startMs, endMs, pxPerMs } : null;
    applyPanTranslate();
  }

  // Le conteneur est-il visible et mesurable (pas la vue Graphique) ?
  function getRootWidthPx() {
    const rootEl = containerEl instanceof HTMLElement ? containerEl.querySelector(".vis-timeline") : null;
    return rootEl instanceof HTMLElement ? rootEl.offsetWidth : 0;
  }

  // Draw the red "today" line ourselves, as a child of the ROWS panel
  // (.vis-panel.vis-center) only — never over the date axis. It is positioned with
  // vis's OWN scale (`body.util.toScreen`), so it lands on the exact same pixel as
  // the items vis draws (accounting for the scroll-gutter width vis reserves) —
  // this is what fixes the "sometimes misaligned until I zoom" drift, since a DOM
  // width measurement could be stale or ignore that gutter. Re-run on every vis
  // redraw ('changed') and setWindow; hidden when today is outside the window.
  function drawTodayLine() {
    if (!timeline || !(containerEl instanceof HTMLElement)) return;
    const centerEl = containerEl.querySelector(".vis-panel.vis-center");
    if (!(centerEl instanceof HTMLElement)) return;
    let line = centerEl.querySelector(":scope > .ps-today-line");
    if (!line) {
      line = document.createElement("div");
      line.className = "ps-today-line";
      centerEl.appendChild(line);
    }

    const width = centerEl.getBoundingClientRect().width;
    let x = null;
    const util = timeline.body && timeline.body.util;
    if (util && typeof util.toScreen === "function") {
      // vis coordinate — same reference the items are drawn with.
      x = util.toScreen(new Date(todayInstantMs));
    } else {
      const spanMs = lastWindowEndMs - lastWindowStartMs;
      if (Number.isFinite(spanMs) && spanMs > 0) {
        x = ((todayInstantMs - lastWindowStartMs) / spanMs) * width;
      }
    }

    if (x == null || x < 0 || x > width) {
      line.style.display = "none";
      return;
    }
    line.style.display = "block";
    line.style.left = `${x}px`;
  }

  // Coalesce à un seul passage par frame : vis émet 'changed' plusieurs fois par
  // zoom et setWindow appelle aussi ; sans coalescing on force plusieurs reflows
  // (getBoundingClientRect) par frame. Un rAF gardé regroupe tout en un seul draw.
  let todayLineFrameId = null;
  function updateTodayLine() {
    if (typeof requestAnimationFrame !== "function") {
      drawTodayLine();
      return;
    }
    if (todayLineFrameId != null) return;
    todayLineFrameId = requestAnimationFrame(() => {
      todayLineFrameId = null;
      drawTodayLine();
    });
  }

  // Push into the vis DataSet only the items within a small PIXEL buffer of the
  // current visible window.
  // WHY: vis-timeline keeps a DOM node for an item that is far outside the window
  // but leaves it UNPOSITIONED (no transform) — it then renders at left:0, i.e. a
  // stray segment pinned at the far-left edge of the frise (a reception band
  // before its phase, or — when zoomed out — a segment whose real date is far to
  // the right). vis's "too far to position" threshold is PIXEL-based, so the
  // margin must be too: a time-proportional margin (e.g. ±1 span) grows at wide
  // zoom and, in pixels, overshoots that threshold — which is why the phantom
  // came back at max zoom. Convert a fixed pixel buffer (WINDOW_ITEM_BUFFER_PX)
  // to a time margin via the current day width, so we keep near-off-screen items
  // (which vis positions, and which the panes/tests expect just outside the view)
  // but drop anything far enough that vis would leave it unpositioned. Called on
  // render and on every setWindow (cheap: few items + one getBoundingClientRect).
  function applyWindowedItems() {
    if (!itemsDataSet) return;
    let visible = allItems;
    if (Number.isFinite(lastWindowStartMs) && Number.isFinite(lastWindowEndMs)) {
      const spanMs = Math.max(lastWindowEndMs - lastWindowStartMs, DAY_MS);
      const centerEl =
        containerEl && typeof containerEl.querySelector === "function"
          ? containerEl.querySelector(".vis-panel.vis-center")
          : null;
      const contentWidthPx = centerEl ? centerEl.getBoundingClientRect().width : 0;
      const dayWidthPx = contentWidthPx > 0 ? contentWidthPx / (spanMs / DAY_MS) : 0;
      // Fall back to a strict-intersect margin (0) before the panel is measurable.
      const marginMs = dayWidthPx > 0 ? (WINDOW_ITEM_BUFFER_PX / dayWidthPx) * DAY_MS : 0;
      const lo = lastWindowStartMs - marginMs;
      const hi = lastWindowEndMs + marginMs;
      visible = allItems.filter((item) => {
        const startMs = new Date(item.start).getTime();
        const endMs = new Date(item.end != null ? item.end : item.start).getTime();
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;
        return startMs <= hi && endMs >= lo;
      });
    }
    // Diff contre l'ensemble appliqué : ne toucher que le delta (vis ne recrée
    // alors que les nœuds entrants/sortants, pas tout le jeu d'items). Les items
    // déjà présents ne changent pas selon la fenêtre (leurs start/end/className/
    // style ne dépendent que des données), donc aucun update n'est nécessaire.
    const nextIds = new Set(visible.map((item) => item.id));
    const toRemove = [];
    appliedItemIds.forEach((existingId) => {
      if (!nextIds.has(existingId)) toRemove.push(existingId);
    });
    const toAdd = visible.filter((item) => !appliedItemIds.has(item.id));
    if (toRemove.length === 0 && toAdd.length === 0) return;
    if (toRemove.length) itemsDataSet.remove(toRemove);
    if (toAdd.length) itemsDataSet.add(toVisItems(toAdd));
    appliedItemIds = nextIds;
  }

  function ensureTimeline() {
    if (timeline) return;

    if (
      typeof window === "undefined" ||
      !window.vis ||
      !window.vis.DataSet ||
      !window.vis.Timeline
    ) {
      throw new Error("vis-timeline non chargé.");
    }

    groupsDataSet = new window.vis.DataSet([]);
    itemsDataSet = new window.vis.DataSet([]);
    timeline = new window.vis.Timeline(
      containerEl,
      itemsDataSet,
      groupsDataSet,
      TIMELINE_OPTIONS
    );
    // Re-place the today line whenever vis re-lays-out (initial settle, zoom,
    // resize, scroll-gutter appearing/disappearing) — this is what keeps it glued
    // to the split instead of drifting until the next manual zoom.
    if (typeof timeline.on === "function") {
      timeline.on("changed", updateTodayLine);
      timeline.on("changed", recordDrawnWindow);
    }
  }

  function render({
    rows,
    columns,
    aggregate,
    project = "",
    zone = "",
    targetLookup = null,
    referenceReceptionLookup = null,
  } = {}) {
    lastRows = rows || [];
    lastColumns = columns || null;
    lastAggregate = Boolean(aggregate);
    lastOptions = { project, zone, targetLookup, referenceReceptionLookup };
    // Freeze the today marker to build time (floored to the minute), so it matches
    // the past/current split the vendored builder just computed (same minute).
    todayInstantMs = startOfMinuteMs(Date.now());

    ensureTimeline();

    // Non-aggregated = exact Planning Projet rendering (vendored builder); the
    // aggregate toggle keeps the lighter type-doc grouping.
    const { groups, items } = lastAggregate
      ? aggregatePlanningItems(lastRows, lastColumns)
      : buildPlanningItems(lastRows, lastColumns, lastOptions);

    // Stacking OFF in both views: everything a group holds must stay on ONE line.
    //  - Aggregate: two same-type segments in nearby periods would otherwise be
    //    pushed onto a 2nd lane (aggregatePlanningItems already unions truly
    //    overlapping same-type phases into one bar).
    //  - Non-aggregate: a phase straddling "today" is split into a past + a
    //    current item (adjacent at the red today-line); with stacking they landed
    //    on two lanes, but they must render as ONE continuous bar whose colour
    //    changes at the red line — exactly like Planning Projet. A record's items
    //    (split phase + démarrage) never overlap in time, so one lane is enough
    //    (reception bands, the only other same-row item, were removed).
    if (timeline && typeof timeline.setOptions === "function") {
      timeline.setOptions({ stack: false });
    }

    lastGroupCount = groups.length;

    groupsDataSet.clear();
    groupsDataSet.add(toVisGroups(groups));
    // Les items "background" du builder (zone-header-fill) ne sont PAS donnés à
    // vis : un BackgroundItem prend pour `top` l'offsetTop de sa ligne lu au
    // moment de son redraw, et vis ne le recale pas quand la hauteur des lignes
    // au-dessus change ensuite -> bandes bleues décalées sur des lignes de
    // tâches. La bande de zone est peinte à la place sur la ligne elle-même
    // (`.vis-foreground .vis-group.zone-header-group`, styles.css), dont vis
    // gère la hauteur comme celle du libellé : alignée par construction.
    allItems = (items || []).filter((item) => (item.type || "range") !== "background");
    // Nouveau projet/données : vider le DataSet et l'ensemble suivi, puis laisser
    // applyWindowedItems ajouter la fenêtre courante par diff (depuis vide).
    itemsDataSet.clear();
    appliedItemIds = new Set();
    applyWindowedItems();
  }

  // `offsetDays` : fraction de jour au-dela de startDate (glisser au pixel pres,
  // sync/controller.js). vis place sa fenetre a la milliseconde, il suffit donc
  // de decaler les deux bornes d'autant.
  //
  // Dessin elargi (panBuffer.js) : au repos, vis dessine une fenetre plus large
  // que le pane, preparee sans que rien ne bouge (prepareRestBuffer) ; une
  // fenetre qu'il couvre ne demande alors aucun dessin, seulement un decalage.
  // `panning` (glisser en cours) : si la fenetre approche du bord dessine, vis
  // redessine une fenetre elargie centree sur elle. Hors glisser, une fenetre non
  // couverte (zoom, saut de date) est dessinee exactement, a la largeur normale.
  function setWindow(startDate, endDate, offsetDays = 0, { panning = false } = {}) {
    if (!timeline) return;
    const offset = Number(offsetDays);
    const offsetMs = offset > 0 && offset < 1 ? offset * DAY_MS : 0;
    const startAt = new Date(new Date(startDate + "T00:00:00").getTime() + offsetMs);
    const endAt = new Date(new Date(endDate + "T23:59:59").getTime() + offsetMs);
    const startMs = startAt.getTime();
    const endMs = endAt.getTime();
    requestedStartMs = startMs;
    requestedEndMs = endMs;
    scheduleRestBuffer();

    // Couvert par le dessin elargi : rien a redessiner. Pendant un glisser, avec
    // une garde, pour qu'aucune bande vide n'apparaisse au bord.
    if (panBufferCovers(panBuffer, startMs, endMs, panning ? PAN_GUARD_SCREENS : 0)) {
      applyPanTranslate();
      return;
    }
    // Glisser, ou deja elargi (zoom, saut de date) : nouveau dessin elargi. Sa
    // largeur ne depend pas du zoom (une largeur d'ecran de chaque cote) : vis
    // redessine sans changer de largeur, ce qui l'obligerait a tout re-mesurer.
    if ((panning || panBuffer) && drawBuffer(startMs, endMs)) return;

    if (panBuffer) {
      panBuffer = null;
      timeline.setOptions({ width: "100%" });
    }
    lastWindowStartMs = startMs;
    lastWindowEndMs = endMs;
    // Re-window the item set BEFORE moving the view so vis never briefly holds an
    // out-of-window item unpositioned at the left edge.
    applyWindowedItems();
    timeline.setWindow(startAt, endAt, { animation: false });
    updateTodayLine();
    // Jusqu'au prochain dessin de vis, le decalage garde l'ancien dessin en place.
    applyPanTranslate();
  }

  // Demande a vis une fenetre elargie centree sur [startMs, endMs], a l'echelle du
  // dessin actuel. Rend false si le pane n'est pas mesurable (vue Graphique, pas
  // encore dessine).
  function drawBuffer(startMs, endMs) {
    if (!panBuffer && !containerEl.classList.contains(PANNING_CLASS)) {
      // Pane au repos a sa largeur normale, fenetre exacte dessinee : ce sont les
      // largeurs de reference.
      exactRootWidthPx = getRootWidthPx();
      exactCenterWidthPx = drawn ? drawn.pxPerMs * (drawn.endMs - drawn.startMs) : 0;
    }
    if (!(exactRootWidthPx > 0) || !(exactCenterWidthPx > 0) || !(endMs > startMs)) return false;
    // Echelle de la fenetre demandee a la largeur normale : celle du pane bas.
    const nextBuffer = buildPanBuffer({
      startMs,
      endMs,
      pxPerMs: exactCenterWidthPx / (endMs - startMs),
      rootWidthPx: exactRootWidthPx,
    });
    if (!nextBuffer) return false;
    const widthChanged = !panBuffer || panBuffer.rootWidthPx !== nextBuffer.rootWidthPx;
    panBuffer = nextBuffer;
    containerEl.classList.add(PANNING_CLASS);
    lastWindowStartMs = nextBuffer.startMs;
    lastWindowEndMs = nextBuffer.endMs;
    applyWindowedItems();
    timeline.setWindow(new Date(nextBuffer.startMs), new Date(nextBuffer.endMs), { animation: false });
    if (widthChanged) timeline.setOptions({ width: `${nextBuffer.rootWidthPx}px` });
    updateTodayLine();
    applyPanTranslate();
    return true;
  }

  // Au repos (plus aucun changement de fenetre depuis REST_BUFFER_DELAY_MS) :
  // prepare le dessin elargi autour de la fenetre affichee, ou le recentre s'il
  // est trop pres d'un bord. Le prochain glisser n'a alors plus qu'a decaler.
  let restBufferTimer = null;
  function scheduleRestBuffer() {
    if (restBufferTimer != null) clearTimeout(restBufferTimer);
    restBufferTimer = setTimeout(prepareRestBuffer, REST_BUFFER_DELAY_MS);
  }

  function prepareRestBuffer() {
    restBufferTimer = null;
    if (!timeline || !Number.isFinite(requestedStartMs) || !Number.isFinite(requestedEndMs)) return;
    if (panBufferCovers(panBuffer, requestedStartMs, requestedEndMs, PAN_GUARD_SCREENS)) return;
    drawBuffer(requestedStartMs, requestedEndMs);
  }

  // Le pane change de largeur (fenetre du navigateur, separateur) : le dessin
  // elargi n'est plus a la bonne echelle. Retour a la fenetre exacte, a la
  // largeur normale ; le repos suivant le reprepare.
  function resetBufferOnResize() {
    if (!timeline || !panBuffer || !Number.isFinite(requestedStartMs)) return;
    panBuffer = null;
    timeline.setOptions({ width: "100%" });
    lastWindowStartMs = requestedStartMs;
    lastWindowEndMs = requestedEndMs;
    applyWindowedItems();
    timeline.setWindow(new Date(requestedStartMs), new Date(requestedEndMs), { animation: false });
    updateTodayLine();
    applyPanTranslate();
    scheduleRestBuffer();
  }

  let containerWidthPx = 0;
  const resizeObserver =
    typeof ResizeObserver === "function" && containerEl instanceof HTMLElement
      ? new ResizeObserver(() => {
        const width = containerEl.clientWidth;
        if (containerWidthPx && width && width !== containerWidthPx) resetBufferOnResize();
        containerWidthPx = width;
      })
      : null;
  if (resizeObserver) resizeObserver.observe(containerEl);

  // Reset the internal vertical scroll to the FIRST rows. vis-timeline keeps its
  // own vertical scroll offset when content exceeds maxHeight (verticalScroll);
  // on a project switch we want the top of the list, not wherever the previous
  // project was scrolled. Reset the scrollable panels' scrollTop and let vis
  // reconcile via redraw().
  function scrollToTop() {
    if (!timeline || !(containerEl instanceof HTMLElement)) return;
    const reset = () => {
      containerEl
        .querySelectorAll(".vis-panel.vis-center, .vis-panel.vis-left, .vis-panel.vis-right, .vis-vertical-scroll")
        .forEach((el) => {
          if (el instanceof HTMLElement) el.scrollTop = 0;
        });
    };
    reset();
    if (typeof timeline.redraw === "function") timeline.redraw();
    // vis can re-adjust the vertical scroll during its own post-render redraw
    // (maxHeight change, window apply), so re-assert the top on the next frames.
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        reset();
        requestAnimationFrame(reset);
      });
    }
  }

  // Cap the pane at `px` and let vis scroll internally past it (sticky axis).
  // Driven by the splitter (ui/topPaneResizer.js); setOptions triggers vis's own
  // redraw, so the drag stays visually crisp with no extra reflow call.
  function setMaxHeight(px) {
    if (timeline && Number.isFinite(px) && px > 0) {
      timeline.setOptions({ maxHeight: Math.round(px) });
    }
  }

  function setAggregate(aggregate) {
    render({ rows: lastRows, columns: lastColumns, aggregate: Boolean(aggregate), ...lastOptions });
  }

  function getFirstPhaseDateForCurrentData() {
    return getFirstPhaseDate(lastRows, lastColumns);
  }

  // Number of task rows (vis groups) currently rendered — drives the top pane's
  // visible-rows math (top/paneMath.js, ui/topPaneResizer.js).
  function getGroupCount() {
    return lastGroupCount;
  }

  function destroy() {
    if (todayLineFrameId != null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(todayLineFrameId);
      todayLineFrameId = null;
    }
    if (timeline) {
      timeline.destroy();
    }
    timeline = null;
    groupsDataSet = null;
    itemsDataSet = null;
    lastRows = [];
    lastColumns = null;
    lastGroupCount = 0;
    allItems = [];
    lastWindowStartMs = null;
    lastWindowEndMs = null;
    appliedItemIds = new Set();
    drawn = null;
    requestedStartMs = null;
    requestedEndMs = null;
    panBuffer = null;
    exactRootWidthPx = 0;
    exactCenterWidthPx = 0;
    if (restBufferTimer != null) clearTimeout(restBufferTimer);
    restBufferTimer = null;
    if (resizeObserver) resizeObserver.disconnect();
    if (containerEl instanceof HTMLElement) containerEl.classList.remove(PANNING_CLASS);
  }

  return {
    render,
    setWindow,
    setMaxHeight,
    setAggregate,
    scrollToTop,
    getFirstPhaseDate: getFirstPhaseDateForCurrentData,
    getGroupCount,
    destroy,
  };
}
