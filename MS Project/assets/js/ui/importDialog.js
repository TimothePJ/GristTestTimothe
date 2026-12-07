// importDialog.js — fenêtre d'import d'un planning MS Project.
//
// Elle demande à quel projet le planning appartient, puis montre, avant toute écriture, quel
// planning il remplace et ce que deviennent les documents de Planning Projet qui y sont
// reliés. Ce qu'elle affiche est décrit par describeImportPreview (module pur, testé à part) ;
// ici il n'y a que la page.
import { describeImportPreview } from "../services/importPlan.js";
import { projectKey } from "../services/planningCatalog.js";

const FRENCH_COLLATOR = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

const TEMPLATE = `
  <form class="ms-import-dialog__form" method="dialog">
    <header class="ms-import-dialog__header">
      <h3>Importer un planning MS Project</h3>
      <button type="button" class="ms-import-dialog__close" aria-label="Fermer">×</button>
    </header>
    <label class="ms-import-dialog__field">
      Projet
      <select class="ms-import-dialog__project" autofocus></select>
    </label>
    <div class="ms-import-dialog__swap" aria-live="polite">
      <div class="ms-import-dialog__card is-current">
        <span class="ms-import-dialog__card-label">Planning actuel</span>
        <strong class="ms-import-dialog__card-name"></strong>
        <span class="ms-import-dialog__card-meta"></span>
      </div>
      <div class="ms-import-dialog__arrow" aria-hidden="true">→</div>
      <div class="ms-import-dialog__card is-next">
        <span class="ms-import-dialog__card-label">Nouveau planning</span>
        <strong class="ms-import-dialog__card-name"></strong>
        <span class="ms-import-dialog__card-meta"></span>
      </div>
    </div>
    <p class="ms-import-dialog__links" hidden></p>
    <details class="ms-import-dialog__lost" hidden>
      <summary></summary>
      <ul></ul>
    </details>
    <p class="ms-import-dialog__note" hidden></p>
    <p class="ms-import-dialog__warning" hidden></p>
    <p class="ms-import-dialog__error" role="alert" aria-live="polite"></p>
    <footer class="ms-import-dialog__actions">
      <button type="button" class="ms-import-dialog__cancel">Annuler</button>
      <button type="submit" class="ms-import-dialog__confirm">Importer</button>
    </footer>
  </form>`;

function projectLabel(project) {
  return String(project?.name || project?.number || "").trim();
}

function setText(element, text) {
  element.textContent = text;
  element.hidden = !text;
}

function createDialog() {
  const dialog = document.createElement("dialog");
  dialog.className = "ms-import-dialog";
  dialog.innerHTML = TEMPLATE;
  document.body.appendChild(dialog);

  const find = (selector) => dialog.querySelector(selector);
  return {
    dialog,
    form: find(".ms-import-dialog__form"),
    close: find(".ms-import-dialog__close"),
    project: find(".ms-import-dialog__project"),
    swap: find(".ms-import-dialog__swap"),
    current: find(".ms-import-dialog__card.is-current"),
    currentName: find(".is-current .ms-import-dialog__card-name"),
    currentMeta: find(".is-current .ms-import-dialog__card-meta"),
    nextName: find(".is-next .ms-import-dialog__card-name"),
    nextMeta: find(".is-next .ms-import-dialog__card-meta"),
    links: find(".ms-import-dialog__links"),
    lost: find(".ms-import-dialog__lost"),
    lostSummary: find(".ms-import-dialog__lost summary"),
    lostList: find(".ms-import-dialog__lost ul"),
    note: find(".ms-import-dialog__note"),
    warning: find(".ms-import-dialog__warning"),
    error: find(".ms-import-dialog__error"),
    cancel: find(".ms-import-dialog__cancel"),
    confirm: find(".ms-import-dialog__confirm"),
  };
}

function fillProjects(select, projects) {
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Choisir un projet";
  select.replaceChildren(placeholder);

  [...projects]
    .sort((a, b) => FRENCH_COLLATOR.compare(projectLabel(a), projectLabel(b)))
    .forEach((project) => {
      const option = document.createElement("option");
      option.value = projectKey(project);
      option.textContent = projectLabel(project);
      select.appendChild(option);
    });
}

function fillLostLinks(els, view) {
  els.lost.hidden = !view.lost.length;
  els.lostSummary.textContent = view.lostSummary;
  els.lostList.replaceChildren(...view.lost.map(({ label, meta }) => {
    const item = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = label;
    item.appendChild(name);
    if (meta) item.append(` · ${meta}`);
    return item;
  }));
}

// `view` : ce que describeImportPreview rend, ou `null` tant qu'aucun projet n'est choisi.
function render(els, view, { loading = false, busy = false } = {}) {
  const hasCurrent = Boolean(view?.current);
  els.swap.classList.toggle("is-loading", loading);
  els.current.classList.toggle("is-empty", !hasCurrent);

  if (hasCurrent) {
    els.currentName.textContent = view.current.name;
    els.currentMeta.textContent = view.current.meta;
  } else {
    els.currentMeta.textContent = "";
    if (!view) els.currentName.textContent = "Choisis le projet de ce planning";
    else if (view.mode === "conflict") els.currentName.textContent = "Import impossible";
    else els.currentName.textContent = "Aucun planning pour ce projet";
  }

  setText(els.links, view?.linksLine || "");
  setText(els.note, view?.note || "");
  setText(els.warning, view?.blockedReason || "");
  fillLostLinks(els, view || { lost: [], lostSummary: "" });

  els.confirm.textContent = busy ? "Import en cours…" : (view?.confirmLabel || "Importer");
  els.confirm.disabled = busy || loading || !view?.canConfirm;
  els.project.disabled = busy;
  els.cancel.disabled = busy;
  els.close.disabled = busy;
}

// Ouvre la fenêtre et rend, quand elle se ferme, le résultat de l'import (avec le projet
// choisi) ou `null` si l'utilisateur a renoncé.
//   loadPreview(project)            : ce qui sera remplacé pour ce projet, sans rien écrire ;
//   confirmImport(project, preview) : l'import lui-même.
export function openImportDialog({
  fileName,
  taskCount,
  projects = [],
  defaultProject = null,
  loadPreview,
  confirmImport,
}) {
  const els = createDialog();
  const projectByKey = new Map(projects.map((project) => [projectKey(project), project]));
  const describe = (preview) => describeImportPreview({ fileName, taskCount, ...preview });
  const next = describe({});

  fillProjects(els.project, projects);
  els.nextName.textContent = next.next.name;
  els.nextMeta.textContent = next.next.meta;

  return new Promise((resolve) => {
    let busy = false;
    let readSequence = 0;
    let selectedProject = null;
    let preview = null;
    let view = null;

    const close = (result) => {
      els.dialog.close();
      els.dialog.remove();
      resolve(result);
    };

    // Chaque changement de projet relit ce qui serait remplacé ; une réponse arrivée après
    // un autre choix est ignorée.
    async function selectProject(project) {
      const sequence = ++readSequence;
      selectedProject = project;
      preview = null;
      view = null;
      els.error.textContent = "";
      if (!project) {
        render(els, null);
        return;
      }

      render(els, null, { loading: true });
      try {
        const loaded = await loadPreview(project);
        if (sequence !== readSequence) return;
        preview = loaded;
        view = describe(loaded);
        render(els, view);
      } catch (error) {
        if (sequence !== readSequence) return;
        render(els, null);
        els.error.textContent = `Aperçu impossible : ${error?.message || error}`;
      }
    }

    els.project.addEventListener("change", () => {
      selectProject(projectByKey.get(els.project.value) || null);
    });
    els.cancel.addEventListener("click", () => { if (!busy) close(null); });
    els.close.addEventListener("click", () => { if (!busy) close(null); });
    // Touche Échap : on ferme soi-même, et jamais pendant l'écriture.
    els.dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (!busy) close(null);
    });

    els.form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy || !selectedProject || !preview || !view?.canConfirm) return;

      busy = true;
      els.error.textContent = "";
      render(els, view, { busy: true });
      try {
        const result = await confirmImport(selectedProject, preview);
        close({ ...result, project: selectedProject });
      } catch (error) {
        busy = false;
        render(els, view);
        els.error.textContent = `Import impossible : ${error?.message || error}`;
      }
    });

    els.dialog.showModal();

    const initialProject = defaultProject ? projectByKey.get(projectKey(defaultProject)) || null : null;
    els.project.value = initialProject ? projectKey(initialProject) : "";
    selectProject(initialProject);
  });
}
