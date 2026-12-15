// Glisser de la frise, pane haut : vis dessine une fenetre elargie (preparee au
// repos) et le geste la decale, au lieu de faire tout redessiner a vis a chaque
// image. Geometrie pure, puis branchement dans le renderer et le controleur.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  PAN_GUARD_SCREENS,
  PAN_MARGIN_SCREENS,
  buildPanBuffer,
  measureDrawnScale,
  panBufferCovers,
  panTranslatePx,
} from "../assets/js/top/panBuffer.js";

const DAY_MS = 24 * 3600 * 1000;
const START = new Date(2026, 0, 10).getTime();
const SPAN = 31 * DAY_MS - 1000; // fenetre « Mois » : du jour J 00:00 au jour J+30 23:59:59
const CENTER_PX = 1113;
const ROOT_PX = 1335;

function monthBuffer(start = START, span = SPAN) {
  return buildPanBuffer({
    startMs: start,
    endMs: start + span,
    pxPerMs: CENTER_PX / span,
    rootWidthPx: ROOT_PX,
  });
}

test("fenetre elargie : une largeur d'ecran de chaque cote, en pixels entiers", () => {
  const buffer = monthBuffer();
  assert.equal(PAN_MARGIN_SCREENS, 1);
  assert.equal(buffer.marginPx, CENTER_PX);
  assert.equal(buffer.rootWidthPx, ROOT_PX + 2 * CENTER_PX);
  assert.ok(Math.abs(buffer.startMs - (START - SPAN)) < 1);
  assert.ok(Math.abs(buffer.endMs - (START + 2 * SPAN)) < 1);
});

test("l'echelle du dessin elargi est exactement celle du pane (donc du pane bas)", () => {
  const pxPerMs = 1100.4 / SPAN; // largeur non entiere : la marge est arrondie
  const buffer = buildPanBuffer({ startMs: START, endMs: START + SPAN, pxPerMs, rootWidthPx: ROOT_PX });
  const centerWidth = 1100.4 + 2 * buffer.marginPx;
  const drawnScale = centerWidth / (buffer.endMs - buffer.startMs);
  assert.ok(Math.abs(drawnScale - pxPerMs) / pxPerMs < 1e-12);
});

test("la largeur du dessin elargi ne depend pas du zoom : vis n'a pas a tout re-mesurer", () => {
  const widths = [7, 31, 365].map((days) => {
    const span = days * DAY_MS - 1000;
    return buildPanBuffer({ startMs: START, endMs: START + span, pxPerMs: CENTER_PX / span, rootWidthPx: ROOT_PX })
      .rootWidthPx;
  });
  assert.deepEqual(widths, [widths[0], widths[0], widths[0]]);
});

test("pas de dessin elargi sans mesure", () => {
  assert.equal(buildPanBuffer({ startMs: START, endMs: START + SPAN, pxPerMs: 0, rootWidthPx: ROOT_PX }), null);
  assert.equal(buildPanBuffer({ startMs: START, endMs: START + SPAN, pxPerMs: 1, rootWidthPx: 0 }), null);
  assert.equal(buildPanBuffer({ startMs: START, endMs: START, pxPerMs: 1, rootWidthPx: ROOT_PX }), null);
});

test("couverture : garde pendant un glisser, bord exact au repos, meme largeur de fenetre", () => {
  const buffer = monthBuffer();
  const at = (shiftScreens) => [START + shiftScreens * SPAN, START + shiftScreens * SPAN + SPAN];
  assert.equal(panBufferCovers(buffer, ...at(0)), true);
  assert.equal(panBufferCovers(buffer, ...at(0.7)), true);
  assert.equal(panBufferCovers(buffer, ...at(0.8)), false, "trop pres du bord pendant un glisser");
  assert.equal(panBufferCovers(buffer, ...at(0.8), 0), true, "au repos, tout ce qui est dessine compte");
  assert.equal(panBufferCovers(buffer, ...at(1.01), 0), false);
  assert.equal(panBufferCovers(buffer, ...at(-0.7)), true);
  assert.equal(panBufferCovers(buffer, START, START + SPAN / 2, 0), false, "zoom : autre largeur");
  assert.equal(panBufferCovers(null, ...at(0)), false);
  assert.equal(PAN_GUARD_SCREENS, 0.25);
});

test("decalage : nul au repos, compense exactement l'ecart avec ce que vis a dessine", () => {
  const pxPerMs = CENTER_PX / SPAN;
  const drawn = { startMs: START - SPAN, endMs: START + 2 * SPAN, pxPerMs };
  assert.equal(panTranslatePx({ startMs: START, pxPerMs }, START), 0, "fenetre dessinee = fenetre demandee");
  assert.ok(Math.abs(panTranslatePx(drawn, START) + CENTER_PX) < 1e-6, "au repos sur le dessin elargi");
  const twoDays = 2 * DAY_MS;
  assert.ok(Math.abs(panTranslatePx(drawn, START + twoDays) + CENTER_PX + twoDays * pxPerMs) < 1e-6);
  assert.equal(panTranslatePx(null, START), 0);
  assert.equal(panTranslatePx(drawn, NaN), 0);
});

test("echelle d'un dessin vis relevee par sa conversion temps -> pixel", () => {
  const pxPerMs = CENTER_PX / SPAN;
  const toScreen = (date) => 3 + (date.getTime() - START) * pxPerMs;
  assert.ok(Math.abs(measureDrawnScale(toScreen, START) - pxPerMs) < 1e-15);
  assert.equal(measureDrawnScale(null, START), null);
  assert.equal(measureDrawnScale(() => 0, START), null);
});

// --- branchement ----------------------------------------------------------------

const renderer = fs.readFileSync(new URL("../assets/js/top/planningRenderer.js", import.meta.url), "utf8");
const controller = fs.readFileSync(new URL("../assets/js/sync/controller.js", import.meta.url), "utf8");
const styles = fs.readFileSync(new URL("../assets/css/styles.css", import.meta.url), "utf8");

test("le controleur dit au pane haut quand un glisser est en cours", () => {
  assert.match(
    controller,
    /planningRenderer\.setWindow\(next\.firstVisibleDate, next\.rangeEndDate, next\.offsetDays, \{ panning \}\)/
  );
});

test("le pane haut releve chaque dessin de vis et decale par `translate`", () => {
  assert.match(renderer, /timeline\.on\("changed", recordDrawnWindow\)/);
  assert.match(renderer, /element\.style\.translate = value/);
  // vis pose son propre `transform` (defilement vertical) sur le contenu des lignes :
  // le decalage ne doit jamais l'ecraser.
  assert.doesNotMatch(renderer, /\.style\.transform\s*=/);
  assert.match(renderer, /function setWindow\(startDate, endDate, offsetDays = 0, \{ panning = false \} = \{\}\)/);
  assert.match(renderer, /scheduleRestBuffer\(\);/, "dessin elargi prepare au repos");
  assert.match(renderer, /new ResizeObserver/, "remis a la largeur normale si le pane change de largeur");
});

test("pendant un glisser, l'axe decale est coupe a son panneau", () => {
  assert.match(styles, /#ps-planning\.ps-planning--panning \.vis-panel\.vis-top \{\s*overflow: hidden;/);
});

test("les mesures de secours du controleur ne lisent que la partie visible du pane haut", () => {
  assert.match(controller, /function measureVisibleRect\(element\)/);
  assert.doesNotMatch(controller, /\.vis-panel\.vis-center`\);\s*if \(el\) return el\.getBoundingClientRect\(\)\.width;/);
});
