// planningCatalog.js — à quel projet appartient chaque planning MS Project.
//
// Module pur, sans DOM ni Grist. La table MsProjectNom tient une ligne par planning importé :
// son nom (celui du fichier XML) et, dans la colonne Projet, le projet auquel il appartient.
// Un projet a un seul planning : en importer un nouveau remplace celui qu'il avait.
//
// Une ligne du catalogue, telle que le service la rend : { rowId, name, projectRef }.
// Un projet, tel que le module commun des droits le rend : { id, ids, number, name, names }.

const FRENCH_COLLATOR = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

function toText(value) {
  return value == null ? "" : String(value).trim();
}

function toKey(value) {
  return toText(value).toLocaleLowerCase("fr");
}

function projectIds(project) {
  return [project?.id, ...(Array.isArray(project?.ids) ? project.ids : [])]
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0);
}

function projectNames(project) {
  return [project?.name, ...(Array.isArray(project?.names) ? project.names : [])]
    .map(toKey)
    .filter(Boolean);
}

// Deux lignes de Projets2 du même numéro sont un seul projet : le numéro fait foi.
export function projectKey(project) {
  return toText(project?.number) || `id:${toText(project?.id)}`;
}

// Projet désigné par une cellule Projet. La colonne est une référence vers Projets2 (Grist
// rend alors l'identifiant de la ligne) ; écrite en texte, elle est lue par numéro ou par nom.
export function findProjectByReference(reference, projects = []) {
  const list = Array.isArray(projects) ? projects : [];
  if (reference == null || reference === "" || reference === 0) return null;

  if (typeof reference === "number") {
    const byId = list.find((project) => projectIds(project).includes(reference));
    if (byId) return byId;
  }

  const key = toKey(reference);
  if (!key) return null;
  return (
    list.find((project) => toKey(project?.number) === key) ||
    list.find((project) => projectNames(project).includes(key)) ||
    null
  );
}

// `projects` : les projets que l'utilisateur a le droit de voir. Un planning rattaché à un
// autre projet garde `assigned` vrai mais n'a pas de `project` lisible.
export function buildCatalog(rows = [], projects = []) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => {
      const projectRef = row?.projectRef ?? null;
      return {
        rowId: row?.rowId,
        name: toText(row?.name),
        projectRef,
        assigned: !(projectRef == null || projectRef === "" || projectRef === 0),
        project: findProjectByReference(projectRef, projects),
      };
    })
    .filter((entry) => entry.name);
}

// Choix de la liste du widget. Chacun y trouve les plannings de ses projets ; un planning
// sans projet lisible n'est montré qu'aux administrateurs, pour qu'ils puissent le rattacher.
export function buildPlanningOptions(entries = [], { isAdmin = false } = {}) {
  const visible = (Array.isArray(entries) ? entries : []).filter(
    (entry) => entry.project || isAdmin
  );
  const countByProject = new Map();
  visible.forEach((entry) => {
    if (!entry.project) return;
    const key = projectKey(entry.project);
    countByProject.set(key, (countByProject.get(key) || 0) + 1);
  });

  return visible
    .map((entry) => {
      if (!entry.project) {
        return { value: entry.name, label: `${entry.name} (sans projet)`, orphan: true };
      }
      const projectName = toText(entry.project.name) || toText(entry.project.number);
      const shared = countByProject.get(projectKey(entry.project)) > 1;
      return {
        value: entry.name,
        label: shared ? `${projectName} — ${entry.name}` : projectName,
        orphan: false,
      };
    })
    .sort((a, b) => Number(a.orphan) - Number(b.orphan) || FRENCH_COLLATOR.compare(a.label, b.label))
    .map(({ value, label }) => ({ value, label }));
}

// Message de la barre d'état tant qu'aucun planning n'est affiché. `optionCount` : nombre de
// plannings proposés ; `accessError` : pourquoi les droits n'ont pas pu être lus.
export function describeNoPlanningSelected({
  optionCount = 0,
  accessError = "",
  projectColumnMissing = false,
} = {}) {
  if (projectColumnMissing) {
    return "Ajoute la colonne « Projet » (référence vers Projets2) à la table MsProjectNom : " +
      "elle rattache chaque planning à son projet.";
  }
  if (toText(accessError)) return toText(accessError);
  return optionCount > 0
    ? "Sélectionne un projet pour charger son planning."
    : "Aucun planning MS Project n'est rattaché à tes projets.";
}

// Les fichiers de planning sont nommés d'après le projet : « 252035-DMZ-… ». Le projet dont
// le numéro ouvre le nom du fichier est proposé d'office dans la fenêtre d'import.
export function guessProjectFromFileName(fileName, projects = []) {
  const name = toText(fileName);
  if (!name) return null;

  return (Array.isArray(projects) ? projects : [])
    .filter((project) => {
      const number = toText(project?.number);
      if (!number || !name.startsWith(number)) return false;
      // « 2520351-… » est le planning d'un autre numéro que 252035.
      return !/^[\p{L}\p{N}]$/u.test(name.charAt(number.length));
    })
    .sort((a, b) => toText(b.number).length - toText(a.number).length)[0] || null;
}

// Ce qu'un import fait du catalogue : `replaced`, les plannings que le nouveau remplace (celui
// que le projet avait, et un ancien planning sans projet du même nom, qui lui est rattaché) ;
// `conflict`, le planning d'un autre projet qui porte déjà le nom du fichier — l'import est
// alors refusé, il écraserait ses tâches.
export function planReplacement(entries = [], { project, fileName } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const name = toText(fileName);
  const key = projectKey(project);
  const belongsToProject = (entry) => Boolean(entry.project) && projectKey(entry.project) === key;

  const conflict = list.find(
    (entry) => entry.name === name && entry.assigned && !belongsToProject(entry)
  ) || null;
  if (conflict) return { replaced: [], conflict };

  return {
    replaced: list.filter(
      (entry) => belongsToProject(entry) || (entry.name === name && !entry.assigned)
    ),
    conflict: null,
  };
}

// Planning à garder à l'écran quand le catalogue vient de changer. Tant qu'il y figure, c'est
// lui. S'il a été remplacé (un collègue a importé un nouvel indice), c'est le nouveau planning
// du même projet : la liste montre des projets, l'écran suit le projet. Sinon, plus rien.
export function followPlanning(selectedName, previousEntries = [], nextEntries = []) {
  const name = toText(selectedName);
  if (!name) return "";
  if (nextEntries.some((entry) => entry.name === name)) return name;

  const project = previousEntries.find((entry) => entry.name === name)?.project;
  if (!project) return "";
  const key = projectKey(project);
  const successors = nextEntries.filter((entry) => entry.project && projectKey(entry.project) === key);
  return successors.length === 1 ? successors[0].name : "";
}
