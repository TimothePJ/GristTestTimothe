// Largeur réglable des colonnes du tableau : le réglage de Planning Projet (poignée sur le bord
// droit de chaque titre, double-clic = largeur par défaut, largeurs mémorisées dans le navigateur,
// jamais dans Grist), branché sur les colonnes de MS Project. Le volet gauche suit seul, sa
// largeur étant la somme des --col-* (styles.css) ; la timeline est remesurée à la fin du glisser.
// Une différence avec Planning Projet : ici toutes les colonnes restent affichées (pas de séparateur
// qui en cache), donc c'est le tableau entier, pas le bord de la colonne réglée, qui doit laisser
// sa place à la timeline.
import { bindPlanningColumnResize } from "../../../../Planning Projet/assets/js/ui/planningColumnResize.js";
import { columnCssVar, paneRoom } from "../../../../Planning Projet/assets/js/services/planningColumnWidths.js";

// Mêmes colonnes, même ordre et même titre que l'en-tête (Index.html, .ms-project-header-left) :
// la colonne `key` a le titre `.c-<key>` et la largeur `--col-<key>`.
export const MS_PROJECT_COLUMNS = Object.freeze([
  { key: "id", label: "No" },
  { key: "task", label: "Tache" },
  { key: "start", label: "Debut" },
  { key: "end", label: "Fin" },
  { key: "duration", label: "Duree" },
  { key: "team", label: "Equipe" },
  { key: "planning-link", label: "Planning Projet" },
].map((column) => Object.freeze(column)));

export const MS_PROJECT_COLUMN_WIDTHS_STORAGE_KEY = "ms-project.column-widths";

// Largeur la plus grande d'une colonne qui mesure `width` dans un tableau de `paneWidth` px : le
// tableau ne dépasse pas la fenêtre moins 320 px, ou ce qu'il occupe déjà s'il a plus (la colonne
// ne grandit plus, sans être forcée à rétrécir).
export function maxTableColumnWidth({ width, paneWidth, viewportWidth }) {
  return width + paneRoom({ paneWidth, viewportWidth }) - paneWidth;
}

// Largeurs à afficher pour les colonnes réglées (`custom`) dans une fenêtre qui peut être plus
// étroite que celle où elles ont été réglées : le tableau entier tient dans la fenêtre moins 320 px,
// les colonnes de gauche servies d'abord. Une colonne élargie ne descend pas sous sa largeur de la
// feuille de style (`defaults`), une colonne rétrécie le reste. La largeur mémorisée n'est pas touchée.
export function fitTableColumnWidths({ custom, defaults, viewportWidth, padX = 0 }) {
  // Cadre encore masqué, fenêtre sans largeur : rien à quoi ajuster.
  if (!(viewportWidth > 0)) return { ...custom };
  const room = paneRoom({ viewportWidth });
  // Largeur la plus petite que chaque colonne peut prendre ici.
  const floor = ({ key }) => (key in custom ? Math.min(custom[key], defaults[key]) : defaults[key]);
  const fitted = {};
  // Place prise par les marges et les colonnes déjà placées, à gauche.
  let used = padX * 2;
  MS_PROJECT_COLUMNS.forEach((column, index) => {
    const { key } = column;
    let width = defaults[key];
    if (key in custom) {
      const rightFloor = MS_PROJECT_COLUMNS.slice(index + 1).reduce((sum, next) => sum + floor(next), 0);
      width = Math.min(custom[key], Math.max(room - used - rightFloor, floor(column)));
      fitted[key] = width;
    }
    used += width;
  });
  return fitted;
}

// `header` : la rangée des titres ; `root` : l'élément qui porte les variables --col-*.
// `onLayoutChange()` : appelée quand des colonnes ont changé de largeur (fin d'un glisser,
// double-clic, fenêtre redimensionnée), pour que la timeline se remesure.
// Renvoie null si la page n'a pas de titres de colonnes.
export function bindMsProjectColumnWidths({
  header,
  root,
  doc = globalThis.document,
  win = globalThis.window,
  storage = null,
  onLayoutChange = () => {},
}) {
  if (!header || !root) return null;

  const readPixels = (name) => {
    const value = Number.parseFloat(win.getComputedStyle(root).getPropertyValue(name));
    return Number.isFinite(value) ? value : 0;
  };
  const viewportWidth = () => win.innerWidth || root.clientWidth || 0;
  const padX = () => readPixels("--left-pad-x");

  const resize = bindPlanningColumnResize({
    header,
    root,
    doc,
    storage,
    columns: MS_PROJECT_COLUMNS,
    storageKey: MS_PROJECT_COLUMN_WIDTHS_STORAGE_KEY,
    readWidth: (key) => readPixels(columnCssVar(key)),
    // Colonnes réglées sur un écran plus large : affichées à ce qui tient dans la fenêtre.
    fitWidths: ({ custom, defaults }) => fitTableColumnWidths({
      custom,
      defaults,
      viewportWidth: viewportWidth(),
      padX: padX(),
    }),
    // Le tableau garde au moins 320 px à la timeline, ou ce qu'il lui laisse déjà s'il prend plus.
    getMaxWidth: ({ width }) => maxTableColumnWidth({
      width,
      paneWidth: header.getBoundingClientRect().width,
      viewportWidth: viewportWidth(),
    }),
    // Pendant le glisser, seules les colonnes bougent ; la timeline est redessinée une fois, à la fin.
    onResizeEnd: ({ moved }) => {
      if (moved) onLayoutChange();
    },
  });

  // Fenêtre redimensionnée : les colonnes réglées sont réajustées à ce qui tient, une fois par
  // image ; la timeline n'est remesurée que si une largeur a changé (vis-timeline suit déjà
  // la fenêtre de lui-même).
  let refitFrame = 0;
  const readInlineWidths = () => MS_PROJECT_COLUMNS
    .map(({ key }) => root.style.getPropertyValue(columnCssVar(key)))
    .join("|");
  win.addEventListener("resize", () => {
    if (refitFrame || !resize.hasCustomWidths()) return;
    refitFrame = win.requestAnimationFrame(() => {
      refitFrame = 0;
      const before = readInlineWidths();
      resize.refit();
      if (readInlineWidths() !== before) onLayoutChange();
    });
  });

  return resize;
}
