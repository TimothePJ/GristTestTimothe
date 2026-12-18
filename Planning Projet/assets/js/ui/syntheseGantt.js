// Diagramme de Gantt de la vue Synthese, dessiné en SVG dans le panneau droit du tableau
// de tâches : échelle des dates dans l'en-tête, une couche de formes alignée sur les
// lignes (même modèle de lignes, même hauteur de ligne). La période est celle du
// planning : glisser la déplace, Ctrl + molette (ou la molette sur l'échelle) zoome.
// Lecture seule : les dates se modifient dans le tableau.
import {
  DIFFUSION_DOT_RADIUS_PX,
  LABEL_GAP_PX,
  MILESTONE_HALF_PX,
  ROW_HEIGHT_PX,
  SEGMENT_INSET_PX,
  TASK_BAR_HEIGHT_PX,
  buildGanttLinks,
  buildGanttShapes,
  buildNonWorkingBands,
  buildScaleTiers,
  createTimeScale,
  currentWeekWindow,
  panWindow,
  todayX,
  wheelZoomSteps,
  zoomWindow,
} from "../services/syntheseGanttGeometry.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const SCALE_TIER_HEIGHT_PX = 16;
const LABEL_BASELINE_PX = 4;
const ZONE_BAR_TOP_PX = 7;
const ZONE_BAR_HEIGHT_PX = 5;
const ZONE_CAP_PX = 6;
const FLOOR_BRACKET_TOP_PX = 8;
const FLOOR_TICK_PX = 6;
const LIMIT_INSET_PX = 2;
// Trait de diffusion : dépasse la barre de 3 px en haut et en bas ; rond de
// DIFFUSION_DOT_RADIUS_PX (géométrie) en haut.
const DIFFUSION_OVERHANG_PX = 3;
const LINK_HEAD_PX = 4;
// Barres d'un document Structure : coins et marge du libellé de la frise Structure.
const SEGMENT_RADIUS_PX = 2;
const SEGMENT_LABEL_PAD_PX = 4;
// Flèches et barres déjà dessinées, décalées d'un bloc au lieu d'être redessinées : l'écart
// toléré avec un dessin neuf (les formes sont placées au dixième de pixel), et le décalage
// au-delà duquel le dessin est refait, les très grandes abscisses perdant en précision.
const MAX_CONTENT_DRIFT_PX = 0.05;
const MAX_CONTENT_SHIFT_PX = 100000;
// Lignes dessinées au-dessus et au-dessous de la partie visible : au moins un écran, pour que le
// défilement ne redessine qu'en sortant de cette marge.
const MIN_BAND_MARGIN_ROWS = 20;

// Pointe pleine d'une flèche, selon sa direction.
const LINK_HEADS = Object.freeze({
  down: (x, y) => [[x - LINK_HEAD_PX, y - LINK_HEAD_PX], [x + LINK_HEAD_PX, y - LINK_HEAD_PX], [x, y]],
  up: (x, y) => [[x - LINK_HEAD_PX, y + LINK_HEAD_PX], [x + LINK_HEAD_PX, y + LINK_HEAD_PX], [x, y]],
  right: (x, y) => [[x - LINK_HEAD_PX, y - LINK_HEAD_PX], [x - LINK_HEAD_PX, y + LINK_HEAD_PX], [x, y]],
  left: (x, y) => [[x + LINK_HEAD_PX, y - LINK_HEAD_PX], [x + LINK_HEAD_PX, y + LINK_HEAD_PX], [x, y]],
});

function svgElement(tag, attributes = {}, text = null) {
  const element = document.createElementNS(SVG_NS, tag);
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
  if (text != null) element.textContent = text;
  return element;
}

// Un attribut n'est réécrit que quand il change : réécrire la taille d'un <svg>, même avec la
// même valeur, fait refaire au navigateur la mise en page de tout ce qu'il contient.
function setAttributeIfChanged(element, name, value) {
  const text = String(value);
  if (element.getAttribute(name) !== text) element.setAttribute(name, text);
}

function px(value) {
  return Math.round(value * 10) / 10;
}

function toPoints(points) {
  return points.map(([x, y]) => `${px(x)},${px(y)}`).join(" ");
}

function isGanttTarget(target) {
  return target instanceof Element && Boolean(target.closest(".stt-right"));
}

export function createSyntheseGantt({ headHost, layerHost, interactionHost, rowHeight = ROW_HEIGHT_PX }, {
  getWindow = () => null,
  setWindow = () => {},
  subscribe = () => () => {},
  now = () => new Date(),
} = {}) {
  let lines = [];
  let frame = 0;
  let drag = null;
  let wheelPending = 0;
  let fallbackRange = null;
  // Échelle avec laquelle les flèches et les barres en place ont été dessinées ; null quand
  // elles sont à refaire (nouvelles lignes, panneau masqué).
  let drawnContent = null;
  // Gantt tenu (glisser d'une colonne ou du séparateur) : il garde son dessin, et retient qu'un
  // dessin a été demandé pour le faire une seule fois au relâchement.
  let held = false;
  let drawWanted = false;

  const scaleSvg = svgElement("svg", { class: "stg-scale", "aria-hidden": "true" });
  const layerSvg = svgElement("svg", { class: "stg-layer", "aria-hidden": "true" });
  // La couche en deux groupes : le fond, qui dépend de la période visible, et par-dessus les
  // flèches et les barres, qui ne dépendent que des lignes et du zoom.
  const backdropGroup = svgElement("g", { class: "stg-backdrop" });
  const contentGroup = svgElement("g", { class: "stg-content" });
  layerSvg.replaceChildren(backdropGroup, contentGroup);
  headHost.replaceChildren(scaleSvg);
  layerHost.replaceChildren(layerSvg);

  // Période du planning ; tant qu'il n'en a pas (timeline jamais créée), celle du Gantt,
  // qui part de la semaine en cours.
  function currentWindow() {
    const range = getWindow();
    const start = range?.start ? new Date(+range.start) : null;
    const end = range?.end ? new Date(+range.end) : null;
    if (start && end && end > start) return { start, end };
    return fallbackRange || currentWeekWindow(now());
  }

  // Déplacement ou zoom : le planning suit ; tant qu'il n'a pas de période, le Gantt garde
  // la sienne.
  function moveWindow(next) {
    fallbackRange = next;
    setWindow(next.start, next.end);
    schedule();
  }

  /* ---------- Dessin ---------- */

  function drawScale(scale) {
    const tiers = buildScaleTiers(scale);
    const nodes = [];
    [tiers.top, tiers.bottom].forEach((ticks, tierIndex) => {
      const top = tierIndex * SCALE_TIER_HEIGHT_PX;
      ticks.forEach((tick) => {
        nodes.push(svgElement("line", {
          class: "stg-scale-tick",
          x1: px(tick.x1),
          x2: px(tick.x1),
          y1: top,
          y2: top + SCALE_TIER_HEIGHT_PX,
        }));
        if (tick.label) {
          nodes.push(svgElement("text", {
            class: "stg-scale-text",
            x: px((tick.x1 + tick.x2) / 2),
            y: top + 12,
            "text-anchor": "middle",
          }, tick.label));
        }
      });
    });
    nodes.push(svgElement("line", {
      class: "stg-scale-tick",
      x1: 0,
      x2: px(scale.width),
      y1: SCALE_TIER_HEIGHT_PX,
      y2: SCALE_TIER_HEIGHT_PX,
    }));
    setAttributeIfChanged(scaleSvg, "width", px(scale.width));
    setAttributeIfChanged(scaleSvg, "height", SCALE_TIER_HEIGHT_PX * 2);
    scaleSvg.replaceChildren(...nodes);
  }

  // Une barre d'un document Structure (vue Global), dessinée comme dans le planning Structure :
  // fond, bord et texte de ses classes (mêmes couleurs que la frise) ; en retard, la part
  // réalisée à sa couleur, le reste à la couleur de retard, le bord de retard. Le libellé est
  // écrit dans une fenêtre de la taille de la barre, qui le coupe à son bord.
  function drawSegment(piece, rowTop) {
    const width = piece.x2 - piece.x1;
    const height = rowHeight - 2 * SEGMENT_INSET_PX;
    const box = { x: px(piece.x1), y: px(rowTop + SEGMENT_INSET_PX), width: px(width), height: px(height) };
    const group = svgElement("g", { class: `stg-seg ${piece.classes}` });
    if (piece.paint) {
      const doneWidth = (width * piece.paint.realise) / 100;
      if (doneWidth > 0) group.appendChild(svgElement("rect", { ...box, width: px(doneWidth), style: `fill: ${piece.paint.done}` }));
      group.appendChild(svgElement("rect", {
        ...box,
        x: px(piece.x1 + doneWidth),
        width: px(width - doneWidth),
        style: `fill: ${piece.paint.late}`,
      }));
      group.appendChild(svgElement("rect", {
        ...box,
        class: "stg-seg-box",
        rx: SEGMENT_RADIUS_PX,
        style: `fill: none; stroke: ${piece.paint.border}`,
      }));
    } else {
      group.appendChild(svgElement("rect", { ...box, class: "stg-seg-box", rx: SEGMENT_RADIUS_PX }));
    }
    if (piece.label) {
      // Données d'entrées : libellé centré, comme dans le planning Structure.
      const centered = piece.kind === "reference";
      const frame = svgElement("svg", { ...box });
      frame.appendChild(svgElement("text", {
        class: "stg-seg-text",
        x: centered ? px(width / 2) : SEGMENT_LABEL_PAD_PX,
        y: px(height / 2 + LABEL_BASELINE_PX),
        ...(centered ? { "text-anchor": "middle" } : {}),
        ...(piece.paint ? { style: `fill: ${piece.paint.text}` } : {}),
      }, piece.label));
      group.appendChild(frame);
    }
    return group;
  }

  function drawShape(shape) {
    const middle = shape.y + rowHeight / 2;
    const baseline = middle + LABEL_BASELINE_PX;
    // Limite de fin d'un plan de réservations : un trait pointillé sur la hauteur de sa ligne.
    if (shape.type === "endLimit") {
      return [svgElement("line", {
        class: "stg-limit",
        x1: px(shape.x),
        x2: px(shape.x),
        y1: px(shape.y + LIMIT_INSET_PX),
        y2: px(shape.y + rowHeight - LIMIT_INSET_PX),
      })];
    }
    // Diffusion : trait plein (la limite est pointillée) sur la barre, petit rond en haut, et le
    // texte de la date et de l'écart en info-bulle.
    if (shape.type === "diffusion") {
      const top = middle - TASK_BAR_HEIGHT_PX / 2 - DIFFUSION_OVERHANG_PX;
      const bottom = middle + TASK_BAR_HEIGHT_PX / 2 + DIFFUSION_OVERHANG_PX;
      const group = svgElement("g", { class: `stg-diffusion is-${shape.tone}` });
      group.append(
        svgElement("title", {}, shape.title),
        svgElement("line", { class: "stg-diffusion-line", x1: px(shape.x), x2: px(shape.x), y1: px(top), y2: px(bottom) }),
        svgElement("circle", { class: "stg-diffusion-dot", cx: px(shape.x), cy: px(top), r: DIFFUSION_DOT_RADIUS_PX }),
      );
      return [group];
    }
    if (shape.type === "segments") {
      return [
        ...shape.pieces.map((piece) => drawSegment(piece, shape.y)),
        ...(shape.label ? [svgElement("text", { class: "stg-label", x: px(shape.labelX + LABEL_GAP_PX), y: px(baseline) }, shape.label)] : []),
      ];
    }
    if (shape.type === "taskBar") {
      return [
        svgElement("rect", {
          class: shape.overLimit ? "stg-task is-over-limit" : "stg-task",
          x: px(shape.x1),
          y: px(middle - TASK_BAR_HEIGHT_PX / 2),
          width: px(shape.x2 - shape.x1),
          height: TASK_BAR_HEIGHT_PX,
        }),
        // Diffusion en retard : le nom commence après le trait (labelX de la géométrie).
        svgElement("text", { class: "stg-label", x: px(shape.labelX ?? shape.x2 + LABEL_GAP_PX), y: px(baseline) }, shape.label),
      ];
    }
    if (shape.type === "milestone") {
      const half = MILESTONE_HALF_PX;
      return [
        svgElement("polygon", {
          class: shape.overLimit ? "stg-milestone is-over-limit" : "stg-milestone",
          points: toPoints([
            [shape.x, middle - half],
            [shape.x + half, middle],
            [shape.x, middle + half],
            [shape.x - half, middle],
          ]),
        }),
        svgElement("text", {
          class: "stg-label",
          x: px(shape.x - half - LABEL_GAP_PX),
          y: px(baseline),
          "text-anchor": "end",
        }, shape.label),
        // Diffusion en retard : la date commence après le trait (dateLabelX de la géométrie).
        svgElement("text", { class: "stg-date", x: px(shape.dateLabelX ?? shape.x + half + LABEL_GAP_PX), y: px(baseline) }, shape.dateLabel),
      ];
    }
    // Étage : crochet fin, une patte vers le bas à chaque bout, nom à droite.
    if (shape.type === "floorBracket") {
      const top = shape.y + FLOOR_BRACKET_TOP_PX;
      return [
        svgElement("polyline", {
          class: shape.tone === "late" ? "stg-floor is-late" : "stg-floor",
          points: toPoints([
            [shape.x1, top + FLOOR_TICK_PX],
            [shape.x1, top],
            [shape.x2, top],
            [shape.x2, top + FLOOR_TICK_PX],
          ]),
        }),
        svgElement("text", { class: "stg-label", x: px(shape.x2 + LABEL_GAP_PX), y: px(baseline) }, shape.label),
      ];
    }
    // Barre de zone : trait noir, une pointe vers le bas à chaque extrémité.
    const top = shape.y + ZONE_BAR_TOP_PX;
    const bottom = top + ZONE_BAR_HEIGHT_PX;
    const cap = Math.min(ZONE_CAP_PX, Math.max(0, (shape.x2 - shape.x1) / 2));
    return [
      svgElement("polygon", {
        class: "stg-zone",
        points: toPoints([
          [shape.x1, top],
          [shape.x2, top],
          [shape.x2, bottom + ZONE_CAP_PX],
          [shape.x2 - cap, bottom],
          [shape.x1 + cap, bottom],
          [shape.x1, bottom + ZONE_CAP_PX],
        ]),
      }),
      svgElement("text", {
        class: "stg-label",
        x: px(shape.x1 - LABEL_GAP_PX),
        y: px(baseline),
        "text-anchor": "end",
      }, shape.label),
    ];
  }

  // Flèche entre deux tâches : trait, puis pointe pleine dans sa direction.
  function drawLink(link) {
    const { x, y, direction } = link.head;
    const head = (LINK_HEADS[direction] || LINK_HEADS.right)(x, y);
    return [
      svgElement("polyline", { class: "stg-link", points: toPoints(link.points) }),
      svgElement("polygon", { class: "stg-link-head", points: toPoints(head) }),
    ];
  }

  // Fond : jours non travaillés et trait d'aujourd'hui de la période visible.
  function drawBackdrop(scale, height) {
    const nodes = buildNonWorkingBands(scale).map((band) => svgElement("rect", {
      class: "stg-off",
      x: px(band.x1),
      y: 0,
      width: px(band.x2 - band.x1),
      height,
    }));
    const today = todayX(scale, now());
    if (today != null) {
      nodes.push(svgElement("line", { class: "stg-today", x1: px(today), x2: px(today), y1: 0, y2: height }));
    }
    backdropGroup.replaceChildren(...nodes);
  }

  // Flèches puis barres à l'échelle donnée : celles de la bande de lignes `rows`, ou de toutes les
  // lignes sans bande.
  function drawContent(scale, rows) {
    const nodes = [];
    buildGanttLinks(lines, scale, { rowHeight, rows }).forEach((link) => nodes.push(...drawLink(link)));
    buildGanttShapes(lines, scale, { rowHeight, rows }).forEach((shape) => nodes.push(...drawShape(shape)));
    contentGroup.replaceChildren(...nodes);
    drawnContent = { start: scale.start, span: scale.end - scale.start, width: scale.width, rows };
  }

  // Lignes visibles dans le conteneur défilant ({ first, last }), ou null quand sa hauteur est
  // inconnue (rien n'est alors limité).
  function visibleRows() {
    if (!lines.length) return null;
    const view = interactionHost.getBoundingClientRect();
    if (!(view.height > 0)) return null;
    const layerTop = layerHost.getBoundingClientRect().top;
    const lastRow = lines.length - 1;
    const first = Math.min(lastRow, Math.max(0, Math.floor((view.top - layerTop) / rowHeight)));
    const last = Math.min(lastRow, Math.ceil((view.bottom - layerTop) / rowHeight) - 1);
    return { first, last: Math.max(first, last) };
  }

  // Bande à dessiner autour des lignes visibles : une marge d'au moins un écran de chaque côté.
  function bandAround(visible) {
    if (!visible) return null;
    const margin = Math.max(MIN_BAND_MARGIN_ROWS, visible.last - visible.first + 1);
    return { first: Math.max(0, visible.first - margin), last: Math.min(lines.length - 1, visible.last + margin) };
  }

  // Les formes en place couvrent-elles les lignes visibles ? Toujours quand tout est dessiné.
  function coversVisible(rows, visible) {
    if (!rows) return true;
    return Boolean(visible) && visible.first >= rows.first && visible.last <= rows.last;
  }

  // Décalage qui amène les flèches et les barres en place à l'échelle donnée, ou null quand il
  // faut les redessiner. Déplacer la période sans changer le zoom décale toutes les formes
  // d'autant : il suffit alors de décaler leur groupe.
  function contentShift(scale) {
    if (!drawnContent || drawnContent.width !== scale.width) return null;
    const span = scale.end - scale.start;
    const shift = ((drawnContent.start - scale.start) * scale.width) / span;
    if (Math.abs(shift) > MAX_CONTENT_SHIFT_PX) return null;
    // Zoom changé : l'écart avec un dessin neuf grandit avec la distance au dessin d'origine.
    const drift = (Math.abs(span - drawnContent.span) * (Math.abs(shift) + scale.width)) / span;
    return drift <= MAX_CONTENT_DRIFT_PX ? shift : null;
  }

  function draw() {
    frame = 0;
    if (held) {
      drawWanted = true;
      return;
    }
    const height = lines.length * rowHeight;
    layerHost.style.height = `${height}px`;
    const width = layerHost.clientWidth;
    if (!(width > 0)) {
      scaleSvg.replaceChildren();
      backdropGroup.replaceChildren();
      contentGroup.replaceChildren();
      drawnContent = null;
      return;
    }
    const range = currentWindow();
    const scale = createTimeScale({ start: range.start, end: range.end, width });
    drawScale(scale);
    setAttributeIfChanged(layerSvg, "width", px(scale.width));
    setAttributeIfChanged(layerSvg, "height", height);
    drawBackdrop(scale, height);
    const visible = visibleRows();
    let shift = drawnContent && coversVisible(drawnContent.rows, visible) ? contentShift(scale) : null;
    if (shift == null) {
      drawContent(scale, bandAround(visible));
      shift = 0;
    }
    setAttributeIfChanged(contentGroup, "transform", `translate(${px(shift)} 0)`);
  }

  // Un seul dessin par image, quel que soit le nombre de demandes (lignes, période, taille).
  function schedule() {
    if (held) {
      drawWanted = true;
      return;
    }
    if (frame) return;
    frame = window.requestAnimationFrame(draw);
  }

  /* ---------- Glisser et zoom ---------- */

  // Évènement pour le Gantt : sur une cellule droite (ligne ou échelle), ou dans la zone vide
  // sous les lignes — le conteneur défilant lui-même — à l'aplomb de la couche, barre de
  // défilement exclue.
  function isGanttEvent(event) {
    // Trait de diffusion et son rond : seuls éléments de la couche à capter la souris (pour leur
    // info-bulle) ; ils comptent comme le fond du Gantt à cet endroit.
    if (isGanttTarget(event.target) || layerHost.contains(event.target)) return true;
    if (event.target !== interactionHost) return false;
    const rect = layerHost.getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX < rect.right;
  }

  interactionHost.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !isGanttEvent(event)) return;
    const rect = layerHost.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    event.preventDefault();
    drag = { pointerId: event.pointerId, startX: event.clientX, width: rect.width, range: currentWindow() };
    try {
      interactionHost.setPointerCapture(event.pointerId);
    } catch (_error) {
      // Pointeur déjà relâché : le glisser s'arrêtera au prochain pointerup.
    }
    interactionHost.classList.add("is-panning");
  });

  const endDrag = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    try {
      interactionHost.releasePointerCapture(event.pointerId);
    } catch (_error) {
      // Capture déjà rendue par le navigateur.
    }
    interactionHost.classList.remove("is-panning");
    drag = null;
  };

  interactionHost.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    // Bouton relâché sans pointerup (changement de fenêtre, capture refusée) : fin du glisser.
    if (!(event.buttons & 1)) {
      endDrag(event);
      return;
    }
    moveWindow(panWindow(drag.range, event.clientX - drag.startX, drag.width));
  });

  interactionHost.addEventListener("pointerup", endDrag);
  interactionHost.addEventListener("pointercancel", endDrag);
  interactionHost.addEventListener("lostpointercapture", endDrag);

  // Clic, double clic, menu contextuel... qui tombent sur un trait de diffusion (ou son rond) : l'évènement est
  // rejoué sur l'élément qu'il recouvre (cellule de la ligne), comme s'il visait le fond du Gantt.
  const FORWARDED_EVENTS = ["click", "dblclick", "contextmenu", "auxclick", "mousedown", "mouseup"];
  FORWARDED_EVENTS.forEach((type) => interactionHost.addEventListener(type, (event) => {
    if (!layerHost.contains(event.target) || event.forwardedFromDiffusion) return;
    const below = document.elementsFromPoint(event.clientX, event.clientY).find((element) => !layerHost.contains(element));
    event.stopPropagation();
    if (!below) return;
    const copy = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: event.view,
      detail: event.detail,
      screenX: event.screenX,
      screenY: event.screenY,
      clientX: event.clientX,
      clientY: event.clientY,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      button: event.button,
      buttons: event.buttons,
    });
    copy.forwardedFromDiffusion = true;
    if (!below.dispatchEvent(copy)) event.preventDefault();
  }));

  // Ctrl + molette sur le Gantt, ou molette sur l'échelle : zoom centré sous le curseur, un pas
  // x1,25 par cran. La molette seule sur les lignes garde le défilement vertical du tableau.
  interactionHost.addEventListener("wheel", (event) => {
    if (!event.deltaY || !isGanttEvent(event)) return;
    if (!event.ctrlKey && !headHost.contains(event.target)) return;
    const rect = layerHost.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    event.preventDefault();
    const { steps, pending } = wheelZoomSteps(wheelPending, event.deltaY, event.deltaMode);
    wheelPending = pending;
    if (!steps) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    let next = currentWindow();
    for (let step = 0; step < Math.abs(steps); step += 1) next = zoomWindow(next, ratio, steps < 0);
    moveWindow(next);
  }, { passive: false });

  subscribe(() => schedule());

  // Défilement du tableau : la bande dessinée n'est refaite qu'en sortant de sa marge.
  interactionHost.addEventListener("scroll", () => {
    if (!drawnContent?.rows || coversVisible(drawnContent.rows, visibleRows())) return;
    schedule();
  }, { passive: true });

  // Toute variation de largeur du panneau (séparateur, fenêtre, barre de défilement qui
  // apparaît) redessine ; les changements de hauteur, dus au dessin lui-même, sont ignorés.
  if (typeof ResizeObserver === "function") {
    let observedWidth = -1;
    new ResizeObserver((entries) => {
      const width = entries[entries.length - 1]?.contentRect?.width ?? 0;
      if (width === observedWidth) return;
      observedWidth = width;
      schedule();
    }).observe(layerHost);
  }

  return {
    render(nextLines) {
      lines = Array.isArray(nextLines) ? nextLines : [];
      drawnContent = null;
      schedule();
    },
    resize() {
      schedule();
    },
    // Glisser d'une colonne ou du séparateur : plus aucun dessin jusqu'au relâchement.
    hold() {
      held = true;
    },
    // Fin du glisser : un seul dessin, s'il en a été demandé un pendant la tenue.
    release() {
      if (!held) return;
      held = false;
      if (!drawWanted) return;
      drawWanted = false;
      schedule();
    },
  };
}
