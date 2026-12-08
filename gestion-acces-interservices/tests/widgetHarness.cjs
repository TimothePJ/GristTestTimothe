"use strict";

// Exécute le vrai app.js du widget dans un faux DOM minimal, avec le vrai noyau
// partagé. Les éléments à identifiant viennent du vrai index.html : leur état
// initial (hidden, texte) est celui que le navigateur verrait.

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../../shared/service-context-core.js");

const WIDGET_DIR = path.join(__dirname, "..");
const APP_PATH = path.join(WIDGET_DIR, "app.js");
const APP_SOURCE = fs.readFileSync(APP_PATH, "utf8");
const INDEX_HTML = fs.readFileSync(path.join(WIDGET_DIR, "index.html"), "utf8");
const MAX_FLUSH_TURNS = 1000;

class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.className = "";
    this.hidden = false;
    this.disabled = false;
    this.selected = false;
    this.title = "";
    this.type = "";
    this.scrollTop = 0;
    this.dataset = {};
    this.children = [];
    this.ownText = "";
    this.rawValue = "";
    this.attributes = new Map();
    this.listeners = new Map();
  }

  get textContent() {
    return this.ownText + this.children.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this.children = [];
    this.ownText = value == null ? "" : String(value);
  }

  get options() {
    return this.children.filter((child) => child.tagName === "OPTION");
  }

  get selectedOptions() {
    return this.options.filter((option) => option.selected);
  }

  get value() {
    if (this.tagName !== "SELECT") return this.rawValue;
    return this.selectedOptions[0]?.value ?? "";
  }

  set value(next) {
    if (this.tagName !== "SELECT") {
      this.rawValue = String(next);
      return;
    }
    this.options.forEach((option) => {
      option.selected = option.value === String(next);
    });
  }

  append(...nodes) {
    nodes.forEach((node) => this.appendChild(node));
  }

  appendChild(node) {
    if (!(node instanceof FakeElement)) {
      throw new TypeError("Le faux DOM n'accepte que des éléments.");
    }
    this.children.push(node);
    return node;
  }

  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }

  dispatch(type) {
    const event = { type, target: this };
    (this.listeners.get(type) || []).forEach((listener) => listener(event));
  }

  querySelectorAll(selector) {
    if (!/^[a-z]+$/i.test(selector)) {
      throw new Error(`Sélecteur non pris en charge par le faux DOM : ${selector}`);
    }
    return descendants(this).filter((element) => element.tagName === selector.toUpperCase());
  }
}

function descendants(element) {
  return element.children.flatMap((child) => [child, ...descendants(child)]);
}

function hasClass(element, className) {
  return element.className.split(/\s+/).includes(className);
}

// Seuls les éléments à identifiant intéressent app.js. Un élément sans enfant
// garde son texte, comme le bandeau dont le widget ne fait que basculer hidden.
function elementsFromIndexHtml(html) {
  const elements = new Map();
  const startTag = /<([a-z][a-z0-9]*)\b([^>]*)>/gi;
  let match;
  while ((match = startTag.exec(html))) {
    const [, tagName, attributes] = match;
    const id = /\bid="([^"]+)"/.exec(attributes)?.[1];
    if (!id) continue;
    const element = new FakeElement(tagName);
    element.className = /\bclass="([^"]*)"/.exec(attributes)?.[1] || "";
    element.hidden = /\shidden(\s|=|$)/.test(attributes);
    const rest = html.slice(startTag.lastIndex);
    const text = /^([^<]*)<\/([a-z][a-z0-9]*)>/i.exec(rest);
    if (text && text[2].toLowerCase() === tagName.toLowerCase()) {
      element.ownText = text[1];
    }
    elements.set(id, element);
  }
  return elements;
}

// Une erreur créée dans le widget vient d'un autre royaume : instanceof Error ne
// la reconnaît pas, on lit donc son message directement.
function describeLogArgument(value) {
  return value && typeof value === "object" && "message" in value ? value.message : String(value);
}

function cloneRows(rows) {
  return JSON.parse(JSON.stringify(Array.isArray(rows) ? rows : []));
}

function createServedTable(rows, omittedColumns = []) {
  const served = cloneRows(rows);
  const columns = [...new Set(served.flatMap((row) => Object.keys(row)))]
    .filter((column) => !omittedColumns.includes(column));
  served.forEach((row) => {
    omittedColumns.forEach((column) => delete row[column]);
  });
  return { rows: served, columns };
}

function toColumnFormat(table) {
  const data = {};
  table.columns.forEach((column) => {
    data[column] = table.rows.map((row) => (row[column] === undefined ? null : row[column]));
  });
  return JSON.parse(JSON.stringify(data));
}

function createWidgetHarness({
  team,
  projects,
  projectTeam,
  managerColumn = true,
  confirm = () => true,
  applyUserActions = null,
}) {
  const tables = new Map([
    ["Team", createServedTable(team, managerColumn ? [] : [core.MANAGER_COLUMN])],
    ["Projets2", createServedTable(projects)],
    [core.PROJECT_TEAM_TABLE, createServedTable(projectTeam)],
  ]);
  const writes = [];
  const confirmMessages = [];
  const consoleErrors = [];
  const storage = new Map();
  const inFlight = new Set();
  const windowListeners = new Map();
  let heldReads = null;
  let readCount = 0;

  function track(promise) {
    inFlight.add(promise);
    const settle = () => inFlight.delete(promise);
    promise.then(settle, settle);
    return promise;
  }

  // Comme Grist : un lot d'actions s'applique en entier ou pas du tout.
  function applyToTables(actions) {
    actions.forEach(([type, tableName, rowId, fields]) => {
      const table = tables.get(tableName);
      if (type !== "UpdateRecord" || !table) {
        throw new Error(`Action non prise en charge par le harnais : ${type} ${tableName}`);
      }
      if (!table.rows.some((row) => row.id === rowId)) {
        throw new Error(`Ligne ${tableName} ${rowId} introuvable`);
      }
      Object.keys(fields).forEach((column) => {
        if (!table.columns.includes(column)) {
          throw new Error(`Colonne ${tableName}.${column} inexistante`);
        }
      });
    });
    actions.forEach(([, tableName, rowId, fields]) => {
      Object.assign(tables.get(tableName).rows.find((row) => row.id === rowId), fields);
    });
  }

  function readTable(tableName) {
    const table = tables.get(tableName);
    if (!table) throw new Error(`Table ${tableName} introuvable`);
    return toColumnFormat(table);
  }

  const elements = elementsFromIndexHtml(INDEX_HTML);
  const document = {
    scrollingElement: new FakeElement("html"),
    getElementById: (id) => elements.get(id) || null,
    createElement: (tagName) => new FakeElement(tagName),
  };
  const window = {
    GristServiceContextCore: core,
    grist: {
      ready() {},
      docApi: {
        fetchTable(tableName) {
          readCount += 1;
          if (heldReads) {
            // Réponse figée au moment de la demande, livrée quand le test la relâche.
            const answer = readTable(tableName);
            const promise = heldReads.gate.then(() => answer);
            heldReads.promises.push(promise);
            return promise;
          }
          return track(Promise.resolve().then(() => readTable(tableName)));
        },
        applyUserActions(actions) {
          writes.push(JSON.parse(JSON.stringify(actions)));
          return track(Promise.resolve().then(() => (
            applyUserActions ? applyUserActions(actions, applyToTables) : applyToTables(actions)
          )));
        },
      },
    },
    confirm(message) {
      confirmMessages.push(message);
      return confirm(message);
    },
    addEventListener(type, listener) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(listener);
    },
  };
  const localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
  };

  vm.runInNewContext(APP_SOURCE, {
    window,
    document,
    localStorage,
    requestAnimationFrame: (callback) => setImmediate(callback),
    // Chaque erreur journalisée par le widget est relevée, pas affichée : un test
    // sans échec simulé vérifie qu'il n'y en a aucune, les autres disent laquelle.
    console: {
      error: (...args) => consoleErrors.push(args.map(describeLogArgument).join(" ")),
    },
  }, { filename: APP_PATH });

  // Attend que les lectures et écritures en cours soient réglées, puis que le
  // widget ait fini le travail qu'elles déclenchent.
  async function flush() {
    for (let turn = 0; turn < MAX_FLUSH_TURNS; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      if (!inFlight.size) return;
    }
    throw new Error("Le widget attend toujours une lecture ou une écriture.");
  }

  function element(id) {
    const found = elements.get(id);
    if (!found) throw new Error(`Élément #${id} absent de index.html`);
    return found;
  }

  // Le bouton reste celui obtenu par row(), même si le widget a redessiné la
  // liste depuis : c'est le cas d'une page périmée.
  function wrapButton(button) {
    return {
      get text() { return button.textContent; },
      get className() { return button.className; },
      get disabled() { return button.disabled; },
      // Faux après un nouveau rendu de la liste : le bouton a été remplacé.
      get isConnected() { return descendants(element("assignees-list")).includes(button); },
      // Comme dans un navigateur, un bouton désactivé ne réagit pas au clic.
      async click() {
        if (button.disabled) return;
        button.dispatch("click");
        await flush();
      },
    };
  }

  function buttonsIn(cell) {
    return cell ? cell.querySelectorAll("button").map(wrapButton) : [];
  }

  function row(name) {
    const found = element("assignees-list").children.find((child) => (
      hasClass(child, "assignee-row") &&
      descendants(child).find((node) => node.tagName === "STRONG")?.textContent === name
    ));
    if (!found) return null;
    const managerCell = found.children.find((child) => hasClass(child, "assignee-manager"));
    const actionCell = found.children.find((child) => hasClass(child, "assignee-action"));
    return {
      managerText: managerCell ? managerCell.textContent : "",
      managerButtons: buttonsIn(managerCell),
      actionButtons: buttonsIn(actionCell),
    };
  }

  return {
    ready: flush(),
    writes,
    row,
    notice: () => ({
      hidden: element("manager-notice").hidden,
      text: element("manager-notice").textContent,
    }),
    message: () => element("form-message").textContent,
    fatal: () => ({
      hidden: element("fatal-panel").hidden,
      text: element("fatal-message").textContent,
    }),
    confirmMessages,
    consoleErrors: () => [...consoleErrors],
    storageItem: (key) => localStorage.getItem(key),
    readCount: () => readCount,
    flush,
    // Changements faits ailleurs dans le document : le widget ne les voit qu'en relisant.
    updateRow(tableName, rowId, fields) {
      applyToTables([["UpdateRecord", tableName, rowId, fields]]);
    },
    dropColumn(tableName, column) {
      const table = tables.get(tableName);
      if (!table) throw new Error(`Table ${tableName} introuvable`);
      table.columns = table.columns.filter((name) => name !== column);
      table.rows.forEach((row) => delete row[column]);
    },
    // Le widget relit ses tables au retour du focus sur la fenêtre. Lectures
    // retenues : focus() rend la main dès que la lecture est demandée.
    async focus() {
      (windowListeners.get("focus") || []).forEach((listener) => listener({ type: "focus" }));
      await flush();
    },
    // Les lectures demandées ensuite répondent avec le document tel qu'il était
    // à la demande, mais seulement quand le test appelle la fonction renvoyée ;
    // celle-ci attend que le widget ait traité ces réponses.
    holdReads() {
      let open;
      const held = { gate: new Promise((resolve) => { open = resolve; }), promises: [] };
      heldReads = held;
      return async () => {
        heldReads = null;
        open();
        await Promise.allSettled(held.promises);
        await new Promise((resolve) => setImmediate(resolve));
      };
    },
  };
}

module.exports = { createWidgetHarness };
