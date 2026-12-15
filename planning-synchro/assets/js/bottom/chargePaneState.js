// Etat du pane bas : QUOI afficher, et sur QUELLE periode.
//
// Ces deux decisions vivaient dans le `if (bounds) / else` de
// main.js::loadProject, donc dependaient de l'existence d'une ligne TimeSegment.
// C'etait le mauvais critere : un projet dont personne n'avait encore pose de
// segment se rendait ENTIEREMENT VIDE — les membres de ProjectTeam etaient jetes
// (`workers: []`), donc aucune piste a cliquer, donc aucun moyen de creer le
// premier segment depuis planning-synchro. Il fallait passer par
// gestion-depenses2 pour amorcer, apres quoi tout le monde apparaissait d'un
// coup. Les regles ci-dessous se prononcent sur ce qu'il y a REELLEMENT a
// montrer : des personnes, des lignes de planning.
//
// Extraire ces regles ici plutot que de les laisser en ligne dans main.js sert
// aussi a les rendre UNIQUES : loadProject (chargement initial) et
// renderChargeFromLocalRows (rafraichissement apres ecriture) divergeaient
// justement sur ce point, le second affichant deja les personnes que le premier
// jetait.
//
// Module PUR : aucun DOM, aucun appel Grist. Testable sous `node --test`.

import { normalizeIsoDate } from "../viewport/normalize.js";

// Etendue MINIMALE de la frise, en annees de part et d'autre d'aujourd'hui
// (2026-12-15). Les bornes se refermaient sur les seules donnees du projet :
// FNV (planning sans aucune date, segments de novembre a fevrier) enfermait
// l'utilisateur dans 4 mois, impossible d'aller poser un segment en octobre ou
// en mars. Quelles que soient les donnees, on peut desormais aller au moins de
// deux ans avant aujourd'hui a deux ans apres ; des donnees plus lointaines
// elargissent encore, comme avant.
const MIN_NAVIGATION_YEARS = 2;

function todayIsoDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// Union de deux bornes { startDate, endDate } ISO (l'une ou l'autre peut etre
// nulle). Les dates ISO se comparent lexicographiquement : min des debuts / max
// des fins est une simple comparaison de chaines.
export function unionDateBounds(a, b) {
  if (!a) return b || null;
  if (!b) return a || null;
  return {
    startDate: a.startDate < b.startDate ? a.startDate : b.startDate,
    endDate: a.endDate > b.endDate ? a.endDate : b.endDate,
  };
}

// Meme jour, `years` annees plus tot ou plus tard. Un 29 fevrier sans equivalent
// retombe sur le dernier jour du mois (le 28), jamais sur le 1er mars.
function shiftIsoDateByYears(isoDate, years) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const targetYear = year + years;
  const lastDayOfMonth = new Date(targetYear, month, 0).getDate();
  return [
    String(targetYear).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(Math.min(day, lastDayOfMonth)).padStart(2, "0"),
  ].join("-");
}

// Etendue minimale de la frise : aujourd'hui moins deux ans -> plus deux ans.
// `todayIso` est INJECTE pour que la regle soit testable ; une valeur illisible
// retombe sur l'horloge reelle, jamais sur des bornes vides (elles empecheraient
// tout deplacement dans la frise).
export function buildMinimumNavigationBounds(todayIso) {
  const today = normalizeIsoDate(todayIso) || todayIsoDate();
  return {
    startDate: shiftIsoDateByYears(today, -MIN_NAVIGATION_YEARS),
    endDate: shiftIsoDateByYears(today, MIN_NAVIGATION_YEARS),
  };
}

// Bornes de la frise partagee : l'union du previsionnel (TimeSegment), des
// phases du planning et de l'etendue minimale autour d'aujourd'hui. Un projet
// sans aucune date (ni segment, ni phase) n'a donc plus besoin de repli : le
// minimum lui ouvre deja deux ans de part et d'autre d'aujourd'hui.
export function resolveChargeBounds({ segmentBounds, planBounds, todayIso } = {}) {
  return unionDateBounds(
    unionDateBounds(segmentBounds || null, planBounds || null),
    buildMinimumNavigationBounds(todayIso)
  );
}

// Ce que le pane bas montre :
//   showBoard        — rendre la grille (pistes, Total, Charge) ;
//   showEmptyMessage — afficher « Aucun previsionnel pour ce projet. ».
//
// Le message parle des PERSONNES, pas des segments : une equipe sans aucun
// segment a bien quelque chose a montrer (ses pistes vides, pretes a recevoir un
// premier segment), et le message y serait un contresens.
//
// Sans personne mais avec un planning, la grille reste rendue : c'est elle qui
// porte la ligne Charge, dont le bouton est le SEUL point d'entree de la fenetre
// d'assignation des charges de reference — exactement le cas ou l'on veut definir
// les charges AVANT d'avoir pose le moindre previsionnel.
//
// CHARGE DESACTIVEE (2026-11-10) : la ligne Charge et son bouton sont mis de
// cote, une grille sans personne n'aurait plus rien a montrer (une ligne Total a
// 0 j) : elle est masquee, seul le message s'affiche. Pour reactiver :
// decommenter les deux lignes marquees ci-dessous et supprimer
// `showBoard: hasWorkers,`.
export function resolveChargePaneVisibility({ workerCount, planningRowCount } = {}) {
  const hasWorkers = Number(workerCount) > 0;
  // const hasPlanningRows = Number(planningRowCount) > 0;

  return {
    // showBoard: hasWorkers || hasPlanningRows,
    showBoard: hasWorkers,
    showEmptyMessage: !hasWorkers,
  };
}

// Date sur laquelle ouvrir la fenetre initiale, GARANTIE dans les bornes.
//
// buildInitialProjectViewport applique une garde « ne jamais depasser la fin des
// bornes » : une ancre posee au-dela rabat la fenetre a UN SEUL JOUR. Le cas
// n'est pas theorique — `firstPlanningDate` vient de buildRowPhases (le modele
// simplifie) alors que les bornes viennent du builder vendorise, qui ECARTE
// certaines lignes (Type_doc vide, par exemple) tout en laissant buildRowPhases
// emettre leur jalon de demarrage. On peut donc parfaitement avoir une date de
// planning sans les bornes qui vont avec.
//
// Ordre de preference : la premiere date de planning, puis aujourd'hui, puis le
// debut des bornes. Les deux premieres ne sont retenues que si elles tombent
// DANS les bornes ; un projet entierement dans le futur s'ouvre donc au debut de
// ses bornes, comme avant.
export function resolveViewportAnchorDate({ firstPlanningDate, bounds, todayIso } = {}) {
  const startDate = normalizeIsoDate(bounds?.startDate);
  const endDate = normalizeIsoDate(bounds?.endDate);
  const isInsideBounds = (value) => (
    Boolean(value) && (!startDate || value >= startDate) && (!endDate || value <= endDate)
  );

  const preferred = [
    normalizeIsoDate(firstPlanningDate),
    normalizeIsoDate(todayIso) || todayIsoDate(),
  ];

  return preferred.find(isInsideBounds) || startDate || "";
}
