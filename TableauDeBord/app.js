// Page du tableau de bord : elle pose à l'écran ce que dashboard-core.js a
// calculé. Les règles et les textes des cases sont là-bas, sous tests.
(function initTableauDeBord(window) {
  "use strict";

  const document = window.document;
  const core = window.GristServiceContextCore;
  const dashboard = window.TableauDeBordCore;

  const state = {
    rows: [],
    renderedSignature: "",
    loading: false,
    reloadRequested: false,
  };

  const dom = {
    status: document.getElementById("status"),
    workspace: document.getElementById("workspace"),
    fatalPanel: document.getElementById("fatal-panel"),
    fatalTitle: document.getElementById("fatal-title"),
    fatalMessage: document.getElementById("fatal-message"),
    search: document.getElementById("project-search"),
    projectCount: document.getElementById("project-count"),
    updatedAt: document.getElementById("updated-at"),
    refreshButton: document.getElementById("refresh-button"),
    head: document.getElementById("dashboard-head"),
    body: document.getElementById("dashboard-body"),
    emptyMessage: document.getElementById("empty-message"),
  };

  function element(tagName, className, textContent) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (textContent != null) node.textContent = textContent;
    return node;
  }

  function setStatus(message, type = "") {
    dom.status.textContent = message;
    dom.status.className = `status${type ? ` is-${type}` : ""}`;
  }

  // Un refus vide aussi le tableau : un administrateur qui perd ses droits ne
  // garde pas à l'écran les chiffres de la lecture précédente.
  function fail(title, message) {
    state.rows = [];
    state.renderedSignature = "";
    dom.body.replaceChildren();
    setStatus("Bloqué", "error");
    dom.workspace.hidden = true;
    dom.fatalPanel.hidden = false;
    dom.fatalTitle.textContent = title;
    dom.fatalMessage.textContent = message;
  }

  function renderHead() {
    const projectHeader = element("th", "project-column", "Projet");
    projectHeader.scope = "col";
    const featureHeaders = dashboard.FEATURES.map((feature) => {
      const header = element("th", "", feature.label);
      header.scope = "col";
      header.title = feature.rule;
      return header;
    });
    dom.head.replaceChildren(projectHeader, ...featureHeaders);
  }

  function createProjectCell(row) {
    const header = element("th", "project-column");
    header.scope = "row";
    // Les autres noms du projet restent consultables au survol.
    header.title = row.names.join("\n");
    header.append(
      element("span", "project-number", row.number),
      element("span", "project-name", row.name)
    );
    return header;
  }

  // Une ligne de détail sous la note : un compte seul, ou un nom suivi de sa
  // valeur (« Indices », « 4 / 8 » ; « Intégré », « Fait »).
  function createCellLine(line) {
    const node = element("span", `cell-line${line.label ? " has-label" : ""}`);
    if (line.label) node.append(element("span", "cell-line-label", line.label));
    node.append(element("span", `cell-line-value${line.tone ? ` is-${line.tone}` : ""}`, line.value));
    return node;
  }

  function createFeatureCell(feature, cell) {
    const view = dashboard.describeCell(feature, cell);
    const node = element("td", `cell is-level-${view.level}${view.note ? " has-note" : ""}`);
    node.title = view.hint;
    node.append(element("span", "visually-hidden", `${view.statusLabel} : `));
    if (view.note) node.append(element("span", "cell-note", view.note));
    node.append(...view.lines.map(createCellLine));
    return node;
  }

  function renderBody() {
    const visibleRows = dashboard.filterDashboardRows(state.rows, dom.search.value);
    dom.body.replaceChildren(...visibleRows.map((row) => {
      const line = element("tr");
      line.append(
        createProjectCell(row),
        ...dashboard.FEATURES.map((feature) => createFeatureCell(feature, row.cells[feature.key]))
      );
      return line;
    }));
    dom.emptyMessage.hidden = visibleRows.length > 0 || state.rows.length === 0;
    dom.projectCount.textContent = dashboard.describeProjectCount(
      visibleRows.length,
      state.rows.length
    );
  }

  // Relire est bon marché, redessiner ne l'est pas : tant que rien n'a changé,
  // le tableau ne bouge pas et la position de lecture est conservée. Une
  // demande arrivée pendant une lecture est rejouée à la fin de celle-ci.
  async function refresh() {
    if (state.loading) {
      state.reloadRequested = true;
      return;
    }
    state.loading = true;
    dom.refreshButton.disabled = true;
    try {
      const { rows } = await dashboard.loadDashboard(window.grist.docApi);
      const signature = JSON.stringify(rows);
      if (signature !== state.renderedSignature || dom.workspace.hidden) {
        state.rows = rows;
        state.renderedSignature = signature;
        renderBody();
      }
      dom.workspace.hidden = false;
      dom.fatalPanel.hidden = true;
      setStatus("Administrateur", "ready");
      dom.updatedAt.textContent = `Mis à jour à ${new Date().toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
      })}`;
    } catch (error) {
      console.error("Chargement du tableau de bord impossible :", error);
      // Un refus prévu porte son titre et son explication ; tout autre échec
      // est une panne, affichée avec son détail pour pouvoir être signalée.
      if (error?.title) {
        fail(error.title, error.message);
      } else {
        fail(
          "Chargement impossible",
          `Les données n'ont pas pu être chargées. Détail : ${error?.message || error}`
        );
      }
    } finally {
      state.loading = false;
      dom.refreshButton.disabled = false;
      if (state.reloadRequested) {
        state.reloadRequested = false;
        refresh();
      }
    }
  }

  function bindEvents() {
    dom.search.addEventListener("input", renderBody);
    dom.refreshButton.addEventListener("click", refresh);
    window.addEventListener("focus", refresh);
    // Même signal que les autres widgets : quand l'un d'eux modifie une table
    // que ce tableau lit, il se met à jour sans attendre un retour de focus.
    const watchedTables = Object.values(dashboard.TABLES);
    window.addEventListener("storage", (event) => {
      if (event.key !== core.DATA_CHANGED_STORAGE_KEY) return;
      const changedTables = core.parseDataChangeSignal(event.newValue);
      if (changedTables.some((tableName) => watchedTables.includes(tableName))) refresh();
    });
  }

  function bootstrap() {
    if (!core || !dashboard || !window.grist?.docApi) {
      fail("Chargement impossible", "L'API Grist ou le module commun est indisponible.");
      return;
    }
    window.grist.ready?.({ requiredAccess: "full" });
    renderHead();
    bindEvents();
    refresh();
  }

  bootstrap();
})(window);
