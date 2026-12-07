// Mise à jour des lignes et des barres données à vis-timeline.
//
// vis-timeline reconstruit ce qu'on lui renvoie : seuls les enregistrements dont le contenu a
// changé lui sont donnés (`update` ajoute ou met à jour), ceux qui ne sont plus voulus sont
// retirés. Module sans page : les jeux de données sont ceux de vis-timeline (`get`, `getIds`,
// `update`, `remove`).

// Ce qui sépare un jeu de données de la liste voulue. `fingerprints` (identifiant → empreinte
// du dernier contenu donné) évite de comparer les contenus un à un ; il est tenu à jour au
// passage. C'est le jeu de données lui-même qui dit ce qu'il contient : un enregistrement qui
// y manque est redonné, un enregistrement en trop est retiré, quoi qu'en disent les empreintes.
function planDataSetSync(dataSet, records, fingerprints) {
  const wantedIds = new Set();
  const toUpdate = [];

  records.forEach((record) => {
    wantedIds.add(record.id);
    const fingerprint = JSON.stringify(record);
    const current = dataSet.get(record.id);
    if (current && fingerprints.get(record.id) === fingerprint) return;
    fingerprints.set(record.id, fingerprint);

    if (!current) {
      toUpdate.push(record);
      return;
    }
    // `update` fusionne : les champs disparus sont renvoyés à `undefined`, pour que
    // l'enregistrement soit vraiment remplacé.
    const replacement = { ...record };
    Object.keys(current).forEach((key) => {
      if (!(key in replacement)) replacement[key] = undefined;
    });
    toUpdate.push(replacement);
  });

  [...fingerprints.keys()].forEach((id) => {
    if (!wantedIds.has(id)) fingerprints.delete(id);
  });
  const toRemove = dataSet.getIds().filter((id) => !wantedIds.has(id));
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

  try {
    if (bars.toRemove.length) itemsDataSet.remove(bars.toRemove);
    if (rows.toRemove.length) groupsDataSet.remove(rows.toRemove);
    if (rows.toUpdate.length) groupsDataSet.update(rows.toUpdate);
    if (bars.toUpdate.length) itemsDataSet.update(bars.toUpdate);
  } catch (error) {
    // vis-timeline a refusé une opération en cours de route : les empreintes annoncent un
    // contenu qu'il n'a pas reçu. Oubliées, elles font tout redonner à la prochaine fois.
    groupFingerprints.clear();
    itemFingerprints.clear();
    throw error;
  }

  return Boolean(
    rows.toUpdate.length || rows.toRemove.length || bars.toUpdate.length || bars.toRemove.length
  );
}

// Nombre de passes au plus pour une même demande, si chaque passe en redemandait une autre.
const MAX_SYNC_PASSES = 5;

// Une seule synchronisation à la fois. Retirer une ligne de la page peut en redemander une
// aussitôt : le champ de date que la ligne portait perd la main, la date s'enregistre et le
// planning est redessiné, alors que la première synchronisation n'a pas fini. Les deux se
// marcheraient dessus (la première finirait en écrasant le résultat de la seconde). La
// demande arrivée en cours de route attend donc la fin de celle en cours, qui rejoue alors
// `sync()` avec les données du moment. Renvoie une fonction : vrai si quelque chose a changé,
// faux pour une demande mise en attente.
export function createSerialSync(sync) {
  let running = false;
  let askedAgain = false;

  return function runSync() {
    if (running) {
      askedAgain = true;
      return false;
    }

    running = true;
    let changed = false;
    try {
      let passes = 0;
      do {
        askedAgain = false;
        passes += 1;
        changed = sync() || changed;
      } while (askedAgain && passes < MAX_SYNC_PASSES);
    } finally {
      running = false;
      askedAgain = false;
    }
    return changed;
  };
}
