// Ordre des lignes du planning Structure dans la page.
//
// vis-timeline range ses lignes (ses « groupes ») ainsi : dès que la liste change, il détache
// toutes les lignes de la page puis les rattache une à une dans l'ordre. Avec la fenêtre de
// lignes (planningRowWindow.js), la liste change à chaque décalage de la bande pendant le
// défilement : toutes les lignes de la bande étaient détachées et rattachées, et le navigateur
// devait toutes les recalculer.
//
// Ici la méthode de rangement de notre planning est remplacée par une autre qui arrive au
// même ordre final en ne déplaçant que les lignes mal placées. Reprise telle quelle du widget
// MS Project (MS Project/assets/js/ui/groupOrder.js).
//
// Cela s'appuie sur des pièces internes de vis-timeline (8.5.6). Si une autre version est
// bâtie autrement, ou au moindre imprévu, la méthode d'origine reprend la main.

// Partie d'une ligne → zone de la page qui la contient.
const ZONE_BY_PART = {
  label: "labelSet",
  foreground: "foreground",
  background: "background",
  axis: "axis",
};

function sameIds(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

// Éléments d'une zone, dans l'ordre voulu. `null` si une ligne n'a pas la forme attendue.
function collectZoneElements(itemSet, groupIds, part) {
  const elements = [];
  for (const id of groupIds) {
    const element = itemSet.groups[id]?.dom?.[part];
    if (!element) return null;
    elements.push(element);
  }
  return elements;
}

// Première ligne présente dans la zone, et les éléments qui ne sont pas des lignes mais se
// trouvent après elle (un élément ajouté dans la zone des fonds après les lignes, par
// exemple). Les éléments placés avant les lignes n'ont pas à bouger.
function scanZone(container, rows) {
  let firstRow = null;
  const strangersAmongRows = [];
  for (let node = container.firstChild; node; node = node.nextSibling) {
    if (rows.has(node)) {
      firstRow = firstRow || node;
    } else if (firstRow) {
      strangersAmongRows.push(node);
    }
  }
  return { firstRow, strangersAmongRows };
}

// Met les lignes d'une zone dans l'ordre voulu, pour arriver à la même page que la méthode
// d'origine : d'abord ce qui n'est pas une ligne, puis les lignes dans l'ordre. Une ligne
// déjà à sa place n'est pas touchée ; une autre est insérée devant la suivante.
function placeInOrder(container, elements, isPinned) {
  const pinnedIndex = elements.findIndex((element) => isPinned(element));
  if (pinnedIndex >= 0) {
    placeAroundPinned(container, elements, pinnedIndex);
    return;
  }

  const { firstRow, strangersAmongRows } = scanZone(container, new Set(elements));
  strangersAmongRows.forEach((stranger) => container.insertBefore(stranger, firstRow));

  let next = firstRow;
  for (const element of elements) {
    if (element === next) {
      next = next.nextSibling;
    } else {
      container.insertBefore(element, next);
    }
  }
}

// Même page finale, sans jamais déplacer la ligne épinglée : déplacer un élément qui contient le
// champ en cours de saisie lui fait perdre la main (la saisie s'enregistrerait), et déplacer la
// ligne en cours de glisser ferait perdre la fin du glisser. Les lignes qui la suivent sont
// rangées après elle, celles qui la précèdent avant elle, puis ce qui n'est pas une ligne passe
// devant toutes, comme le fait la méthode d'origine.
function placeAroundPinned(container, elements, pinnedIndex) {
  const pinned = elements[pinnedIndex];
  let next = pinned.nextSibling;
  for (const element of elements.slice(pinnedIndex + 1)) {
    if (element === next) {
      next = next.nextSibling;
    } else {
      container.insertBefore(element, next);
    }
  }

  let cursor = pinned;
  for (const element of elements.slice(0, pinnedIndex).reverse()) {
    if (cursor.previousSibling !== element) container.insertBefore(element, cursor);
    cursor = element;
  }

  const rows = new Set(elements);
  const firstRow = elements[0];
  for (let node = firstRow.nextSibling; node; ) {
    const following = node.nextSibling;
    if (!rows.has(node)) container.insertBefore(node, firstRow);
    node = following;
  }
}

// Remplace, sur ce planning seulement, le rangement des lignes de vis-timeline.
// `isPinned(élément)` : vrai pour un élément de ligne qui ne doit pas être déplacé (champ en
// cours de saisie, ligne en cours de glisser).
// Renvoie `false` sans rien modifier si vis-timeline n'a pas la forme attendue.
export function installInPlaceGroupOrdering(timeline, { isPinned = () => false } = {}) {
  const itemSet = timeline?.itemSet;
  const stockOrderGroups = itemSet?._orderGroups;
  const hasExpectedShape =
    typeof stockOrderGroups === "function" &&
    typeof itemSet._orderNestedGroups === "function" &&
    Array.isArray(itemSet.groupIds) &&
    itemSet.groups &&
    Object.values(ZONE_BY_PART).every((zone) => typeof itemSet.dom?.[zone]?.insertBefore === "function");
  if (!hasExpectedShape) return false;

  function giveBackToVis(reason) {
    console.warn("Rangement des lignes rendu à vis-timeline :", reason);
    itemSet._orderGroups = stockOrderGroups;
    return stockOrderGroups.call(itemSet);
  }

  itemSet._orderGroups = function orderGroupsInPlace() {
    if (!this.groupsData) return false;

    try {
      const groupIds = this._orderNestedGroups(
        this.groupsData.getIds({ order: this.options.groupOrder })
      );
      if (sameIds(groupIds, this.groupIds)) return false;

      // Tout est vérifié avant le premier déplacement.
      const zones = [];
      for (const [part, zone] of Object.entries(ZONE_BY_PART)) {
        const elements = collectZoneElements(this, groupIds, part);
        if (!elements) return giveBackToVis(`ligne sans élément « ${part} »`);
        zones.push({ container: this.dom[zone], elements });
      }

      zones.forEach(({ container, elements }) => placeInOrder(container, elements, isPinned));
      this.groupIds = groupIds;
      return true;
    } catch (error) {
      return giveBackToVis(error);
    }
  };

  return true;
}
