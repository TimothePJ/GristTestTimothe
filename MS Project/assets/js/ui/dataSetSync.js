// Mise à jour des lignes et des barres données à vis-timeline.
//
// vis-timeline reconstruit ce qu'on lui renvoie : seuls les enregistrements dont le contenu a
// changé lui sont donnés (`update` ajoute ou met à jour), ceux qui ont disparu sont retirés.
// Module sans page : les jeux de données sont ceux de vis-timeline (`get`, `update`, `remove`).

// Ce qui sépare un jeu de données de la liste voulue. `fingerprints` (identifiant → empreinte
// du dernier contenu donné) est tenu à jour au passage.
function planDataSetSync(dataSet, records, fingerprints) {
  const wantedIds = new Set();
  const toUpdate = [];

  records.forEach((record) => {
    wantedIds.add(record.id);
    const fingerprint = JSON.stringify(record);
    if (fingerprints.get(record.id) === fingerprint) return;
    fingerprints.set(record.id, fingerprint);

    // `update` fusionne : les champs disparus sont renvoyés à `undefined`, pour que
    // l'enregistrement soit vraiment remplacé.
    const current = dataSet.get(record.id);
    if (!current) {
      toUpdate.push(record);
      return;
    }
    const replacement = { ...record };
    Object.keys(current).forEach((key) => {
      if (!(key in replacement)) replacement[key] = undefined;
    });
    toUpdate.push(replacement);
  });

  const toRemove = [...fingerprints.keys()].filter((id) => !wantedIds.has(id));
  toRemove.forEach((id) => fingerprints.delete(id));
  return { toUpdate, toRemove };
}

// Amène les deux jeux de données de vis-timeline aux lignes (`groups`) et aux barres (`items`)
// voulues. Renvoie vrai si quelque chose a changé.
//
// L'ordre compte. Une barre a toujours sa ligne : les barres partent avant leurs lignes et
// arrivent après. Et vis-timeline place une barre dès qu'il la reçoit, selon les lignes qu'il
// connaît à cet instant (la première ligne n'a pas la même marge que les autres) : quand les
// barres arrivent, les lignes sont donc déjà exactement celles voulues.
export function syncRowsAndBars({
  groupsDataSet,
  itemsDataSet,
  groups = [],
  items = [],
  groupFingerprints,
  itemFingerprints,
}) {
  const rows = planDataSetSync(groupsDataSet, groups, groupFingerprints);
  const bars = planDataSetSync(itemsDataSet, items, itemFingerprints);

  if (bars.toRemove.length) itemsDataSet.remove(bars.toRemove);
  if (rows.toRemove.length) groupsDataSet.remove(rows.toRemove);
  if (rows.toUpdate.length) groupsDataSet.update(rows.toUpdate);
  if (bars.toUpdate.length) itemsDataSet.update(bars.toUpdate);

  return Boolean(
    rows.toUpdate.length || rows.toRemove.length || bars.toUpdate.length || bars.toRemove.length
  );
}
