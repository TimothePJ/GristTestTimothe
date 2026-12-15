// Rendu cible de gestion-depenses2 : empreinte des donnees que lit chaque
// section de l'ecran. Un rafraichissement provoque par une table modifiee
// ailleurs ne redessine que les sections dont l'empreinte a change ; les autres,
// graphiques compris, restent telles quelles (pas d'animation rejouee, pas de
// reglage d'affichage perdu).
//
// Chaque empreinte couvre TOUT ce que sa section lit dans le projet. Trop large,
// elle redessine pour rien ; trop etroite, elle laisserait une section perimee.
// En cas de doute, elargir.
//   summary    en-tete du projet et budget (ui/summary.js)
//   avancement Avancement des plans (ui/avancementDashboard.js) : reglages,
//              plans de la liste, budget, depense reelle par personne
//   charge     Previsionnel - Pointage et Reel - Pointage (ui/chargeTimeline.js,
//              ui/realWorkedDaysTable.js) : equipe, absences, plans du planning,
//              et la table TimeSegment complete (surcharge tous projets)
//   planning   Gestion - Plan (ui/planningManagement.js)
//   deferred   Gestion - Equipe, depenses, KPI et graphique (ui/tables.js,
//              ui/kpi.js, ui/chart.js) : equipe, budget, facturation T_Avancement

export const SECTION_KEYS = Object.freeze([
  "summary",
  "avancement",
  "charge",
  "planning",
  "deferred",
]);

// Jamais present dans du JSON (JSON.stringify echappe les caracteres de
// controle) : les morceaux d'une empreinte ne peuvent pas se confondre.
const SEPARATOR = String.fromCharCode(0);

function toJson(value) {
  return JSON.stringify(value ?? null, (_key, item) => {
    // Les absences sont un Set : son ordre d'insertion ne compte pas.
    if (item instanceof Set) return [...item].map(String).sort();
    if (item instanceof Map) return [...item.entries()];
    return item;
  });
}

// La table TimeSegment complete compte des milliers de lignes : plutot que de la
// serialiser, on reconnait le tableau lui-meme. Un rafraichissement qui ne la
// relit pas garde le meme tableau ; une relecture ou une mise a jour locale en
// cree un nouveau.
const rowsTokens = new WeakMap();
let lastRowsToken = 0;

function getRowsToken(rows) {
  if (!rows || typeof rows !== "object") return "none";
  if (!rowsTokens.has(rows)) {
    lastRowsToken += 1;
    rowsTokens.set(rows, lastRowsToken);
  }
  return `rows:${rowsTokens.get(rows)}`;
}

export function buildSectionSignatures(
  project,
  { allTimeSegmentRows = null, activeService = "" } = {}
) {
  if (!project) return null;

  const workers = Array.isArray(project.workers) ? project.workers : [];
  const identity = toJson([project.id, project.name, project.projectNumber]);
  const budget = toJson(project.budgetLines || []);
  const team = toJson(workers);
  const planning = toJson(project.planningTasks || []);
  const realSpending = toJson(
    workers.map((worker) => [
      worker?.id,
      worker?.dailyRate,
      worker?.workedDays,
      worker?.workedCosts,
    ])
  );
  const join = (...parts) => parts.join(SEPARATOR);

  return {
    summary: join(identity, budget),
    avancement: join(
      identity,
      toJson(project.avancementConfigRaw),
      toJson(project.avancementRecords || []),
      budget,
      realSpending,
      toJson(activeService)
    ),
    charge: join(identity, team, planning, getRowsToken(allTimeSegmentRows)),
    planning: join(identity, planning),
    deferred: join(identity, budget, team, toJson(project.billedAmountByMonth || {})),
  };
}

// Colonnes de signal de Projets2 (GestionDepenses_Sync, PlanningProjet_Sync...).
// Le relais de modification (shared/project-mutation-sync-relay.js) en reecrit
// une sur la ligne du projet a CHAQUE ecriture, de n'importe quel widget, pour
// prevenir les autres fenetres. Elles ne portent aucune donnee affichee.
export const PROJECT_SIGNAL_COLUMN_PATTERN = /_Sync$/;

// Empreinte de Projets2 sans ses colonnes de signal. Sans cette exclusion, toute
// ecriture (un plan deplace dans Planning Projet, un budget enregistre ici)
// faisait annoncer « Projets2 modifiee » : le widget relisait et redessinait
// alors tout, au lieu des seules sections touchees.
export function buildProjectRowsSignature(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return toJson(
    list.map((row) =>
      Object.keys(row || {})
        .filter((key) => !PROJECT_SIGNAL_COLUMN_PATTERN.test(key))
        .sort()
        .map((key) => [key, row[key]])
    )
  );
}
