// Fenêtre de lignes d'un gros planning.
//
// vis-timeline recalcule TOUTES les lignes qu'on lui donne à chaque déplacement ou zoom de la
// période, qu'elles soient à l'écran ou non : à 1 600 lignes, chaque image coûtait plusieurs
// dizaines de millisecondes et le planning saccadait. Ici on ne lui donne que les lignes
// proches de l'écran (la « bande »), entourées de deux lignes vides qui gardent la place de
// toutes les autres : la page garde sa hauteur et son défilement, mais le travail ne dépend
// plus que de ce que l'écran montre.
//
// Module pur, sans page ni vis-timeline : ui/timeline.js lit la page et applique le résultat.

export const ROW_SPACER_TOP_ID = "ms-row-spacer-top";
export const ROW_SPACER_BOTTOM_ID = "ms-row-spacer-bottom";

// Marge la plus petite gardée de chaque côté des lignes visibles.
const MIN_OVERSCAN_ROWS = 20;
// En dessous, le planning est donné en entier : il est fluide tel quel.
const WINDOW_FROM_ROWS = 150;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// Lignes qui touchent l'écran : `{ first, last }`, indices dans le planning.
// `rowsTop` : haut de la première ligne par rapport au haut de la fenêtre, en pixels (négatif
// une fois la page défilée). Un tableau entièrement sorti de l'écran garde sa ligne la plus
// proche comme repère. `null` s'il n'y a pas de ligne.
export function visibleRowRange({ rowsTop, viewportHeight, rowHeight, rowCount }) {
  if (!(rowCount > 0) || !(rowHeight > 0)) return null;

  const lastIndex = rowCount - 1;
  const first = clamp(Math.floor(-rowsTop / rowHeight), 0, lastIndex);
  const last = clamp(Math.ceil((viewportHeight - rowsTop) / rowHeight) - 1, first, lastIndex);
  return { first, last };
}

// Lignes à donner à vis-timeline : les lignes visibles et une marge d'un écran de chaque côté
// (20 lignes au moins). `current` : la bande en place ; elle est rendue telle quelle (le même
// objet) tant que les lignes visibles gardent la moitié de la marge devant elles, pour ne pas
// changer de lignes à chaque cran de défilement. `null` s'il n'y a pas de ligne.
export function planRowBand({
  visible,
  rowCount,
  current = null,
  minOverscan = MIN_OVERSCAN_ROWS,
  windowFrom = WINDOW_FROM_ROWS,
}) {
  if (!(rowCount > 0) || !visible) return null;

  const lastIndex = rowCount - 1;
  const isWhole = (band) => band && band.first === 0 && band.last === lastIndex;
  if (rowCount <= windowFrom) {
    return isWhole(current) ? current : { first: 0, last: lastIndex };
  }

  const shown = visible.last - visible.first + 1;
  const overscan = Math.max(minOverscan, shown);
  if (current && current.last <= lastIndex) {
    const comfort = Math.ceil(overscan / 2);
    const roomAbove = current.first === 0 || visible.first - current.first >= comfort;
    const roomBelow = current.last === lastIndex || current.last - visible.last >= comfort;
    // Une bande restée bien plus longue que nécessaire (planning donné en entier pour une
    // impression, ou avant un gros dépli) est resserrée.
    const fitsNeed = current.last - current.first + 1 <= 2 * (shown + 2 * overscan);
    if (
      roomAbove && roomBelow && fitsNeed &&
      current.first <= visible.first && current.last >= visible.last
    ) {
      return current;
    }
  }

  return {
    first: Math.max(0, visible.first - overscan),
    last: Math.min(lastIndex, visible.last + overscan),
  };
}

// Barres de chaque ligne : Map identifiant de ligne → barres, dans l'ordre reçu.
export function indexItemsByGroup(items = []) {
  const index = new Map();
  items.forEach((item) => {
    if (!index.has(item.group)) index.set(item.group, []);
    index.get(item.group).push(item);
  });
  return index;
}

function spacer(id, side, sortIndex) {
  return {
    id,
    isRowSpacer: true,
    className: `ms-row-spacer ms-row-spacer-${side}`,
    sortIndex,
  };
}

// Ce que vis-timeline reçoit pour une bande : ses lignes et leurs barres, plus une ligne vide
// au-dessus et une au-dessous quand il reste des lignes de ce côté. Les lignes du planning
// sont rangées par `sortIndex` croissant à partir de 0 : les lignes vides passent avant et
// après toutes. Leur hauteur (`topSpacerHeight`, `bottomSpacerHeight`) est celle des lignes
// qu'elles remplacent.
export function buildRowWindow({ groups = [], itemsByGroup = new Map(), band, rowHeight }) {
  if (!band || !groups.length) {
    return { groups: [], items: [], topSpacerHeight: 0, bottomSpacerHeight: 0 };
  }

  const rowsAbove = band.first;
  const rowsBelow = groups.length - 1 - band.last;
  const bandGroups = groups.slice(band.first, band.last + 1);

  return {
    groups: [
      ...(rowsAbove > 0 ? [spacer(ROW_SPACER_TOP_ID, "top", -1)] : []),
      ...bandGroups,
      ...(rowsBelow > 0 ? [spacer(ROW_SPACER_BOTTOM_ID, "bottom", Number.MAX_SAFE_INTEGER)] : []),
    ],
    items: bandGroups.flatMap((group) => itemsByGroup.get(group.id) || []),
    topSpacerHeight: rowsAbove * rowHeight,
    bottomSpacerHeight: rowsBelow * rowHeight,
  };
}
