// Glisser de la frise, pane HAUT (top/planningRenderer.js).
//
// vis-timeline redessine tout a chaque changement de fenetre : il reconstruit
// l'axe des dates et re-empile toutes les lignes. Pendant un glisser, c'etait
// l'essentiel du cout de chaque image (50 images/s au lieu de 60 sur un ecran
// a forte densite). Comme le pane bas (bottom/chargeBoard.js), on lui fait donc
// dessiner UNE FOIS une fenetre elargie d'une marge de chaque cote, a la meme
// echelle, puis le geste DECALE ce dessin (propriete CSS `translate`, rendue par
// le compositeur, sans repeindre).
//
// Fonctions pures : la geometrie se teste sans navigateur.

const DAY_MS = 24 * 3600 * 1000;

// Marge dessinee de chaque cote, en largeurs de fenetre.
export const PAN_MARGIN_SCREENS = 1;
// Le dessin est refait (centre sur la fenetre) quand elle arrive a moins de ce
// quart de fenetre du bord dessine : jamais de bande vide pendant le geste.
export const PAN_GUARD_SCREENS = 0.25;

// Fenetre elargie autour de [startMs, endMs], a l'echelle du dessin actuel
// (`pxPerMs`). La marge est un nombre ENTIER de pixels : vis mesure des largeurs
// entieres, l'echelle reste donc exactement celle du dessin d'origine.
export function buildPanBuffer({
  startMs,
  endMs,
  pxPerMs,
  rootWidthPx,
  marginScreens = PAN_MARGIN_SCREENS,
} = {}) {
  const spanMs = endMs - startMs;
  if (!(spanMs > 0) || !(pxPerMs > 0) || !(rootWidthPx > 0)) return null;
  const marginPx = Math.round(spanMs * pxPerMs * marginScreens);
  if (!(marginPx > 0)) return null;
  const marginMs = marginPx / pxPerMs;
  return {
    startMs: startMs - marginMs,
    endMs: endMs + marginMs,
    spanMs,
    marginPx,
    rootWidthPx: rootWidthPx + 2 * marginPx,
  };
}

// Le dessin elargi couvre-t-il la fenetre demandee, avec sa garde, a la meme
// largeur de fenetre ?
export function panBufferCovers(buffer, startMs, endMs, guardScreens = PAN_GUARD_SCREENS) {
  if (!buffer) return false;
  const spanMs = endMs - startMs;
  if (Math.abs(spanMs - buffer.spanMs) > 1) return false;
  const guardMs = spanMs * guardScreens;
  return startMs >= buffer.startMs + guardMs && endMs <= buffer.endMs - guardMs;
}

// Decalage horizontal (px) qui amene `requestedStartMs` au bord gauche du pane,
// d'apres ce que vis a REELLEMENT dessine (`drawn` : debut et echelle releves
// apres son dernier dessin). Nul au repos (fenetre demandee = fenetre dessinee).
export function panTranslatePx(drawn, requestedStartMs) {
  if (!drawn || !(drawn.pxPerMs > 0) || !Number.isFinite(requestedStartMs)) return 0;
  const translate = -(requestedStartMs - drawn.startMs) * drawn.pxPerMs;
  return Math.abs(translate) < 0.01 ? 0 : translate;
}

// Echelle d'un dessin vis, a partir de sa conversion temps -> pixel.
export function measureDrawnScale(toScreen, startMs) {
  if (typeof toScreen !== "function" || !Number.isFinite(startMs)) return null;
  const pxPerMs = (toScreen(new Date(startMs + DAY_MS)) - toScreen(new Date(startMs))) / DAY_MS;
  return pxPerMs > 0 ? pxPerMs : null;
}
