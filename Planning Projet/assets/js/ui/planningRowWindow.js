// Fenêtre de lignes du planning Structure.
//
// vis-timeline recalcule TOUTES les lignes qu'on lui donne à chaque déplacement ou zoom de la
// période, qu'elles soient à l'écran ou non : à 800 lignes, chaque image coûtait plus de 100 ms
// et la frise saccadait. Ici on ne lui donne que les lignes proches de l'écran (la « bande »),
// entourées de lignes vides qui gardent la place de toutes les autres : le tableau garde sa
// hauteur et son défilement, mais le travail ne dépend plus que de ce que l'écran montre.
// Même principe que la fenêtre de lignes du widget MS Project (MS Project/assets/js/ui/rowWindow.js),
// plus une ligne « gardée » : celle qu'on glisse reste dans la page tant que dure le glisser.
//
// Module pur, sans page ni vis-timeline : ui/timeline.js lit la page et applique le résultat.

export const PLANNING_ROW_SPACER_IDS = Object.freeze({
  top: "planning-row-spacer-top",
  middle: "planning-row-spacer-middle",
  bottom: "planning-row-spacer-bottom",
});

// Marge la plus petite gardée de chaque côté des lignes visibles.
const MIN_OVERSCAN_ROWS = 20;
// Jusque-là, le planning est donné en entier : il est fluide tel quel.
const WINDOW_FROM_ROWS = 150;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// Lignes qui touchent la zone visible : `{ first, last }`, indices dans le planning.
// `rowsTop` : haut de la première ligne par rapport au haut de la zone visible, en pixels
// (négatif une fois le tableau défilé). Un tableau entièrement sorti de la zone visible garde sa
// ligne la plus proche comme repère. `null` s'il n'y a pas de ligne.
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
    // Une bande restée bien plus longue que nécessaire (planning donné en entier juste avant,
    // quand l'ordre de ses lignes ne se prêtait pas à la fenêtre) est resserrée.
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

// Les lignes vides ne se placent bien que si vis-timeline range les lignes dans l'ordre où on
// les a : par `sortIndex`, tous des nombres et tous différents. Sinon le planning est donné
// en entier, comme avant.
export function canWindowRows(groups = []) {
  let previous = -Infinity;
  for (const group of groups) {
    const sortIndex = group?.sortIndex;
    if (!Number.isFinite(sortIndex) || sortIndex <= previous) return false;
    previous = sortIndex;
  }
  return true;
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

function spacer(side, sortIndex) {
  return {
    id: PLANNING_ROW_SPACER_IDS[side],
    isRowSpacer: true,
    className: `planning-row-spacer planning-row-spacer-${side}`,
    sortIndex,
  };
}

// Morceaux de planning donnés : la bande, et la ligne gardée quand elle n'y touche pas.
function segmentsOf(band, keepIndex, rowCount) {
  const main = { first: band.first, last: band.last };
  if (!Number.isInteger(keepIndex) || keepIndex < 0 || keepIndex >= rowCount) return [main];
  // Dans la bande ou collée à elle : la bande s'allonge au besoin, sans ligne vide entre deux.
  if (keepIndex >= main.first - 1 && keepIndex <= main.last + 1) {
    return [{ first: Math.min(main.first, keepIndex), last: Math.max(main.last, keepIndex) }];
  }
  const kept = { first: keepIndex, last: keepIndex };
  return keepIndex < main.first ? [kept, main] : [main, kept];
}

// Ce que vis-timeline reçoit pour une bande : ses lignes et leurs barres, plus une ligne vide
// au-dessus et une au-dessous quand il reste des lignes de ce côté. `keepIndex` : une ligne à
// garder même hors de la bande (celle qu'on glisse) ; une troisième ligne vide la sépare alors
// de la bande. Les lignes du planning sont rangées par `sortIndex` croissant (voir
// canWindowRows) : chaque ligne vide reçoit un `sortIndex` qui la range à sa place. Leurs
// hauteurs (`spacerHeights`) sont celles des lignes qu'elles remplacent.
export function buildRowWindow({ groups = [], itemsByGroup = new Map(), band, keepIndex = null, rowHeight }) {
  const spacerHeights = { top: 0, middle: 0, bottom: 0 };
  if (!band || !groups.length) {
    return { groups: [], items: [], spacerHeights };
  }

  const segments = segmentsOf(band, keepIndex, groups.length);
  const first = segments[0];
  const last = segments.at(-1);
  const viewGroups = [];

  if (first.first > 0) {
    viewGroups.push(spacer("top", groups[0].sortIndex - 1));
    spacerHeights.top = first.first * rowHeight;
  }
  segments.forEach((segment, index) => {
    if (index > 0) {
      const before = groups[segments[index - 1].last].sortIndex;
      const after = groups[segment.first].sortIndex;
      viewGroups.push(spacer("middle", (before + after) / 2));
      spacerHeights.middle = (segment.first - segments[index - 1].last - 1) * rowHeight;
    }
    viewGroups.push(...groups.slice(segment.first, segment.last + 1));
  });
  const rowsBelow = groups.length - 1 - last.last;
  if (rowsBelow > 0) {
    viewGroups.push(spacer("bottom", groups[groups.length - 1].sortIndex + 1));
    spacerHeights.bottom = rowsBelow * rowHeight;
  }

  return {
    groups: viewGroups,
    items: viewGroups.flatMap((group) => (group.isRowSpacer ? [] : itemsByGroup.get(group.id) || [])),
    spacerHeights,
  };
}
