// Fenêtre « Paramètres — {projet} » de la liste de plans (Synthèse), ouverte par le bouton
// « Paramètre » : liens de dates entre types de document. Une date mise sur un document est recopiée
// sur le document lié (même zone, même étage, même indice) : règles dans
// shared/document-date-links-core.js, recopie à la saisie dans date-links.js.
// La fenêtre lit Projets2 et la liste de plans à l'ouverture et les relit avant d'écrire ; elle
// enregistre les liens (clé dateLinks de la config Synthèse de Projets2.Codification) et, si la case
// est cochée, recopie les dates manquantes, le tout en un seul envoi. Habillage de la fenêtre
// « Ajouter des documents » (classes sdp-*), règles propres dans date-links-dialog.css.
(function initListePlanDateLinksDialog(root, factory) {
  const isNode = typeof module === "object" && module && module.exports && typeof require === "function";
  let codification = root && root.GristDocumentCodification;
  let dateLinks = root && root.GristDocumentDateLinks;
  if (isNode) {
    if (!codification) codification = require("../shared/document-codification-core.js");
    if (!dateLinks) dateLinks = require("../shared/document-date-links-core.js");
  }
  const api = factory(codification, dateLinks);
  if (isNode) {
    module.exports = api;
  } else if (root) {
    root.ListePlanDateLinksDialog = api.createDateLinksDialog({ root });
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createListePlanDateLinksDialog(codification, dateLinks) {
  "use strict";

  const { foldText, isCodificationService, getServiceCodification, setServiceCodification } = codification;
  const { getDateLinks, setDateLinks, validateDateLinks, createLinkIndex, planDateAlignment, summarizeLink } = dateLinks;

  const DEFAULT_TABLE = "ListePlan_NDC_COF";
  const MAX_DIFFERENCES = 10;
  const FRESH_OPTIONS = Object.freeze({ forceRefresh: true, forceRawRefresh: true });
  const HELP_TEXT = "Une date mise sur un document est recopiée sur le document lié : même zone, même étage, même indice.";
  const NO_PROJECT_MESSAGE = "Choisissez d'abord un projet.";
  const NO_CODIFICATION_MESSAGE = "Créez d'abord les documents avec « Ajouter documents ».";
  const INVALID_MESSAGE = "La cellule Codification de ce projet est illisible : rien ne peut être enregistré.";
  const READ_ONLY_MESSAGE = "Lecture seule : rien ne peut être enregistré.";
  const CHANGED_MESSAGE = "Le réglage a été modifié ailleurs : fermez et rouvrez la fenêtre.";
  const LOADING_MESSAGE = "Chargement…";
  const SAVING_MESSAGE = "Enregistrement…";

  const text = (value) => String(value ?? "").trim();
  const identity = (value) => text(value).replace(/\s+/g, " ").toLocaleLowerCase("fr");
  const plural = (count, one, many) => `${count} ${count > 1 ? many : one}`;
  const errorText = (error) => (error && error.message ? error.message : String(error));

  // « 2026-12-05 » → « 05/12/2026 » ; plusieurs dates d'un même côté (« a / b ») une à une.
  function frenchDates(value) {
    return text(value).split(" / ").map((part) => {
      const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(part);
      return match ? `${match[3]}/${match[2]}/${match[1]}` : part;
    }).join(" / ");
  }

  function summaryText({ pairs, unmatched }) {
    const parts = [`✓ ${plural(pairs, "paire", "paires")}`];
    if (unmatched.length) parts.push(`⚠ sans document lié : ${unmatched.join(", ")}`);
    return parts.join(" · ");
  }

  const copyText = (count) => (count > 1 ? `Recopier les ${count} dates manquantes` : "Recopier la date manquante");
  const differencesTitle = (count) => (count > 1
    ? `${count} indices avec des dates différentes, laissés tels quels :`
    : "1 indice avec des dates différentes, laissé tel quel :");
  const differenceLine = ({ a, b, indice, dateA, dateB }) => `${a} ⇄ ${b} · indice ${indice} : ${frenchDates(dateA)} ≠ ${frenchDates(dateB)}`;
  const savedMessage = (copies) => (copies ? `Liens enregistrés · ${plural(copies, "date recopiée", "dates recopiées")}` : "Liens enregistrés");

  // Table Grist (format colonnes) → lignes { id, colonne: valeur }.
  function tableToRows(table) {
    if (!table || !Array.isArray(table.id)) return [];
    const keys = Object.keys(table);
    return table.id.map((id, i) => {
      const row = { id };
      keys.forEach((key) => { row[key] = table[key][i]; });
      return row;
    });
  }

  // Lignes Projets2 du projet (par nom) et sa cellule Codification : la première non vide, comme la
  // lecture des liens à la saisie (date-links.js).
  function readProjectCell(projets2, project) {
    const wanted = identity(project);
    const rows = tableToRows(projets2).filter((row) => identity(row.Nom_de_projet) === wanted);
    return {
      ids: rows.map((row) => row.id),
      projectId: rows.length ? rows[0].id : null,
      raw: text(rows.map((row) => row.Codification).find((value) => text(value))),
    };
  }

  // Types proposés : ceux de la codification, puis ceux des liens enregistrés qui n'y sont plus.
  function typeChoices(config, savedLinks) {
    const list = [];
    const seen = new Set();
    const add = (type) => {
      const name = text(type);
      const key = foldText(name);
      if (!key || seen.has(key)) return;
      seen.add(key);
      list.push(name);
    };
    (Array.isArray(config.types) ? config.types : []).forEach((entry) => add(entry && entry.type));
    savedLinks.forEach(([a, b]) => { add(a); add(b); });
    return list;
  }

  function createDateLinksDialog({ root } = {}) {
    const doc = root.document;
    const logError = (...args) => (root.console || console).error(...args);
    const getContext = () => root.GristServiceContext || null;
    const isSynthese = () => {
      const context = getContext();
      return Boolean(context && typeof context.getService === "function" && isCodificationService(context.getService()));
    };
    const showMessage = (message) => {
      if (root.ListePlanDateLinks && typeof root.ListePlanDateLinks.showMessage === "function") {
        root.ListePlanDateLinks.showMessage(message);
      }
    };
    const button = typeof doc.getElementById === "function" ? doc.getElementById("btn-parametre") : null;
    let current = null;

    function el(tag, props, ...children) {
      const node = doc.createElement(tag);
      Object.entries(props || {}).forEach(([key, value]) => {
        if (value === undefined || value === null || value === false) return;
        if (key === "className") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
        else if (key in node) node[key] = value;
        else node.setAttribute(key, value === true ? "" : value);
      });
      children.flat().forEach((child) => {
        if (child === null || child === undefined || child === false) return;
        node.append(typeof child === "object" ? child : String(child));
      });
      return node;
    }

    function setText(node, value) {
      if (node.textContent !== value) node.textContent = value;
    }

    function createSession(context, docApi, project) {
      const service = context.getService();
      // links : lignes de lien en cours d'édition ({ a, b }, noms de type, "" = non choisi).
      const s = {
        loaded: false, busy: false, raw: "", config: null, invalid: false, tableName: DEFAULT_TABLE,
        rows: [], types: [], links: [], reason: null, alignment: null, copyChecked: true, message: null,
      };
      let closed = false;
      let closeAfterWrite = false;
      let rowViews = [];
      const unsubscribers = [];
      const isReadOnly = () => typeof context.canEdit === "function" && !context.canEdit();
      // Codification lue et lisible : les liens s'affichent (modifiables sauf en lecture seule).
      const hasConfig = () => s.loaded && !s.invalid && Boolean(s.config);

      const notice = el("div", { className: "ldl-notice", role: "note", hidden: true });
      const linksList = el("div", { className: "ldl-links" });
      const addButton = el("button", { type: "button", className: "sdp-mini ldl-add", text: "+ Ajouter un lien", onclick: () => addLink() });
      const linksSection = el("section", { className: "sdp-section ldl-section", hidden: true },
        el("div", { className: "sdp-section-header" }, el("h4", { text: "Liens de dates" })),
        el("p", { className: "ldl-help", text: HELP_TEXT }),
        linksList,
        addButton);
      const copyCheck = el("input", {
        type: "checkbox", className: "ldl-copy-check", checked: true,
        onchange: () => { s.copyChecked = Boolean(copyCheck.checked); },
      });
      const copyLabel = el("span", { className: "ldl-copy-text" });
      const copyBox = el("label", { className: "sdp-check ldl-copy", hidden: true }, copyCheck, copyLabel);
      const diffTitle = el("p", { className: "ldl-diff-title" });
      const diffList = el("ul", { className: "ldl-diff-list" });
      const diffBox = el("div", { className: "ldl-differences", hidden: true }, diffTitle, diffList);
      const alignmentBox = el("div", { className: "ldl-alignment", hidden: true }, copyBox, diffBox);
      const message = el("div", { className: "sdp-message", role: "status" });
      const cancelButton = el("button", { type: "button", className: "sdp-btn sdp-btn-cancel", text: "Annuler", onclick: () => close() });
      const saveButton = el("button", { type: "button", className: "sdp-btn sdp-btn-save", text: "Enregistrer", disabled: true, onclick: () => save() });
      const closeButton = el("button", {
        type: "button", id: "ldl-close", className: "sdp-btn sdp-btn-close", text: "✕", title: "Fermer sans écrire",
        "aria-label": "Fermer", onclick: () => close(),
      });
      const title = `Paramètres — ${project}`;
      const dialog = el("dialog", { className: "sdp-dialog ldl-dialog", "aria-label": title },
        el("div", { className: "sdp-shell" },
          el("header", { className: "sdp-header" }, el("h3", { text: title }), closeButton),
          el("div", { className: "sdp-body" }, notice, linksSection, alignmentBox),
          el("footer", { className: "sdp-footer" }, message, cancelButton, saveButton)));
      // Échap : bloqué pendant l'écriture ; sinon la fenêtre se ferme sans écrire (événement close).
      dialog.addEventListener("cancel", (event) => {
        if (s.busy) event.preventDefault();
      });
      dialog.addEventListener("close", () => close());

      // Les deux listes d'une ligne ont chacune leur libellé (lecteurs d'écran).
      const TYPE_LABELS = { a: "Premier type de document", b: "Second type de document" };
      function typeSelect(link, side) {
        const select = el("select", { className: `ldl-type ldl-type-${side}`, "aria-label": TYPE_LABELS[side] },
          ["", ...s.types].map((type) => el("option", { value: type, text: type })));
        select.value = link[side];
        select.addEventListener("change", () => {
          link[side] = select.value;
          s.message = null;
          update();
        });
        return select;
      }

      // Lignes de lien redessinées (ajout, retrait, chargement) ; un choix dans une liste ne
      // redessine que les textes (update).
      function renderLinks() {
        rowViews = s.links.map((link) => {
          const selects = [typeSelect(link, "a"), typeSelect(link, "b")];
          const remove = el("button", {
            type: "button", className: "sdp-mini ldl-remove", text: "✕", title: "Supprimer ce lien",
            "aria-label": "Supprimer ce lien", onclick: () => removeLink(link),
          });
          const summary = el("div", { className: "ldl-link-summary" });
          const element = el("div", { className: "ldl-link" },
            el("div", { className: "ldl-link-line" }, selects[0], el("span", { className: "ldl-arrow", "aria-hidden": "true", text: "⇄" }), selects[1], remove),
            summary);
          return { link, element, summary, controls: [...selects, remove] };
        });
        linksList.replaceChildren(...rowViews.map((view) => view.element));
      }

      // Raison du blocage et rattrapage, avec les seuls liens valides de l'édition en cours.
      function recompute() {
        if (!hasConfig()) return;
        const pairs = s.links.map((link) => [link.a, link.b]);
        s.reason = validateDateLinks(pairs);
        const index = createLinkIndex(setDateLinks(s.config, pairs));
        s.alignment = planDateAlignment({ rows: s.rows, index, table: s.tableName, projectValue: project });
      }

      function renderAlignment() {
        const copies = hasConfig() && s.alignment ? s.alignment.copies : 0;
        const differences = hasConfig() && s.alignment ? s.alignment.differences : [];
        copyBox.hidden = !copies;
        setText(copyLabel, copies ? copyText(copies) : "");
        copyCheck.checked = s.copyChecked;
        diffBox.hidden = !differences.length;
        setText(diffTitle, differences.length ? differencesTitle(differences.length) : "");
        const lines = differences.slice(0, MAX_DIFFERENCES).map((difference) => el("li", { text: differenceLine(difference) }));
        const more = differences.length - MAX_DIFFERENCES;
        if (more > 0) lines.push(el("li", { className: "ldl-diff-more", text: `… et ${plural(more, "autre", "autres")}` }));
        diffList.replaceChildren(...lines);
        alignmentBox.hidden = copyBox.hidden && diffBox.hidden;
      }

      function noticeText() {
        if (!s.loaded) return "";
        if (s.invalid) return INVALID_MESSAGE;
        if (!s.config) return NO_CODIFICATION_MESSAGE;
        return isReadOnly() ? READ_ONLY_MESSAGE : "";
      }

      function footerMessage() {
        if (s.busy) return { kind: "info", text: SAVING_MESSAGE };
        if (s.message) return s.message;
        if (!s.loaded) return { kind: "info", text: LOADING_MESSAGE };
        if (hasConfig() && !isReadOnly() && s.reason) return { kind: "info", text: s.reason };
        return null;
      }

      function update() {
        recompute();
        render();
      }

      function render() {
        if (closed) return;
        const ready = hasConfig();
        const locked = !ready || isReadOnly() || s.busy;
        const noticeValue = noticeText();
        notice.hidden = !noticeValue;
        setText(notice, noticeValue);
        linksSection.hidden = !ready;
        rowViews.forEach((view) => {
          const { a, b } = view.link;
          setText(view.summary, a && b && foldText(a) !== foldText(b) ? summaryText(summarizeLink(s.config, [a, b])) : "");
          view.controls.forEach((control) => { control.disabled = locked; });
        });
        addButton.disabled = locked;
        copyCheck.disabled = locked;
        renderAlignment();
        saveButton.disabled = locked || Boolean(s.reason);
        cancelButton.disabled = s.busy;
        closeButton.disabled = s.busy;
        const shown = footerMessage();
        message.className = `sdp-message${shown ? ` sdp-message-${shown.kind}` : ""}`;
        setText(message, shown ? shown.text : "");
      }

      function addLink() {
        if (!hasConfig() || isReadOnly() || s.busy) return;
        s.links.push({ a: "", b: "" });
        s.message = null;
        renderLinks();
        update();
        const last = rowViews[rowViews.length - 1];
        if (last) last.controls[0].focus();
      }

      function removeLink(link) {
        if (!hasConfig() || isReadOnly() || s.busy) return;
        s.links = s.links.filter((entry) => entry !== link);
        s.message = null;
        renderLinks();
        update();
      }

      // Lecture hors cache : le contexte partagé garde les tables 30 s (cache + copie brute).
      async function readTables() {
        const names = ["Projets2", s.tableName];
        if (typeof context.invalidateCache === "function") names.forEach((name) => context.invalidateCache(name));
        const [projets2, listePlan] = await Promise.all(names.map((name) => docApi.fetchTable(name, { ...FRESH_OPTIONS })));
        return { projets2, listePlan };
      }

      const linkRowsOf = (listePlan, projectId) => root.ListePlanDateLinks.toLinkRows(tableToRows(listePlan), { project, projectId, service });

      async function load() {
        render();
        try {
          const activeTable = typeof root.getActiveListePlanTableName === "function" ? await root.getActiveListePlanTableName() : "";
          s.tableName = text(activeTable) || DEFAULT_TABLE;
          const { projets2, listePlan } = await readTables();
          if (closed) return;
          const cell = readProjectCell(projets2, project);
          s.raw = cell.raw;
          const read = getServiceCodification(s.raw, service);
          s.invalid = read.invalid;
          s.config = read.invalid ? null : read.config;
          if (s.config) {
            const saved = getDateLinks(s.config);
            s.types = typeChoices(s.config, saved);
            // Nom de type écrit comme dans la liste (une option doit porter exactement la valeur).
            const choice = (name) => s.types.find((type) => foldText(type) === foldText(name)) || name;
            s.links = saved.length ? saved.map(([a, b]) => ({ a: choice(a), b: choice(b) })) : [{ a: "", b: "" }];
            s.rows = linkRowsOf(listePlan, cell.projectId);
          }
          s.loaded = true;
          renderLinks();
          update();
        } catch (error) {
          logError("Paramètres : lecture impossible :", error);
          s.message = { kind: "error", text: `Lecture impossible : ${errorText(error)}` };
          render();
        }
      }

      async function save() {
        if (!hasConfig() || isReadOnly() || s.busy || closed || s.reason) return;
        s.busy = true;
        s.message = null;
        render();
        let done = null;
        try {
          // Relecture juste avant l'écriture : la cellule a pu changer ailleurs (N° renommé, documents
          // créés…) et les dates de la liste aussi.
          const { projets2, listePlan } = await readTables();
          if (closed) return;
          const cell = readProjectCell(projets2, project);
          if (cell.raw !== s.raw) {
            s.message = { kind: "error", text: CHANGED_MESSAGE };
            return;
          }
          const nextConfig = setDateLinks(s.config, s.links.map((link) => [link.a, link.b]));
          const value = setServiceCodification(s.raw, service, nextConfig);
          const actions = [cell.ids.length === 1
            ? ["UpdateRecord", "Projets2", cell.ids[0], { Codification: value }]
            : ["BulkUpdateRecord", "Projets2", cell.ids, { Codification: cell.ids.map(() => value) }]];
          let copies = 0;
          // La case n'est montrée (et ne compte) que s'il y avait des dates à recopier.
          if (s.copyChecked && s.alignment && s.alignment.copies) {
            const plan = planDateAlignment({
              rows: linkRowsOf(listePlan, cell.projectId), index: createLinkIndex(nextConfig),
              table: s.tableName, projectValue: project,
            });
            actions.push(...plan.actions.upserts, ...plan.actions.deletes);
            copies = plan.copies;
          }
          await docApi.applyUserActions(actions);
          done = { copies };
        } catch (error) {
          logError("Paramètres : écriture impossible :", error);
          s.message = { kind: "error", text: `Écriture impossible : ${errorText(error)}` };
        } finally {
          s.busy = false;
          if (done || closeAfterWrite) close();
          else render();
        }
        if (!done) return;
        if (root.ListePlanDateLinks && typeof root.ListePlanDateLinks.invalidate === "function") root.ListePlanDateLinks.invalidate();
        if (done.copies && typeof root.syncPlanningProjetIndicesFromListeDePlan === "function") {
          Promise.resolve(root.syncPlanningProjetIndicesFromListeDePlan()).catch((error) => {
            logError("Paramètres : synchro du planning après la recopie impossible :", error);
          });
        }
        showMessage(savedMessage(done.copies));
      }

      function close() {
        if (closed) return;
        closed = true;
        unsubscribers.forEach((unsubscribe) => { if (typeof unsubscribe === "function") unsubscribe(); });
        if (dialog.open) dialog.close();
        dialog.remove();
        if (current && current.dialog === dialog) current = null;
      }

      // Autre service que Synthèse : fermeture sans écrire (après l'écriture en cours, s'il y en a une).
      if (typeof context.onServiceChange === "function") {
        unsubscribers.push(context.onServiceChange((state, change) => {
          if (isCodificationService(change ? change.selectedService : state && state.selectedService)) return;
          if (s.busy) closeAfterWrite = true;
          else close();
        }));
      }

      return { dialog, load, close };
    }

    async function open({ project } = {}) {
      const name = text(project);
      if (!name) {
        showMessage(NO_PROJECT_MESSAGE);
        return;
      }
      const context = getContext();
      const docApi = root.grist && root.grist.docApi;
      if (!context || !docApi || !isSynthese()) return;
      if (current) current.close();
      const session = createSession(context, docApi, name);
      current = session;
      doc.body.appendChild(session.dialog);
      session.dialog.showModal();
      await session.load();
    }

    // « Paramètre » n'existe qu'en Synthèse (les autres services n'ont pas de codification).
    function syncButton() {
      if (button) button.hidden = !isSynthese();
    }

    if (button) {
      button.addEventListener("click", () => {
        const dropdown = doc.getElementById("projectDropdown");
        open({ project: dropdown ? dropdown.value : "" }).catch((error) => logError("Paramètres : ouverture impossible :", error));
      });
    }
    const context = getContext();
    if (context && typeof context.onServiceChange === "function") {
      // immediate : le service est signalé dès qu'il est connu, même s'il ne l'est pas encore ici.
      context.onServiceChange(() => syncButton(), { immediate: true });
    }
    syncButton();

    return { open, syncButton };
  }

  return { createDateLinksDialog };
});
