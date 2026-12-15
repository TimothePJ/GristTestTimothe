"use strict";

// Mode lecture seule du runtime partage : une modification de la page ne traite
// que ce qu'elle ajoute (et le controle dont le contenu change), au lieu de
// reparcourir tout le document. Les vraies fonctions sont extraites du runtime et
// executees sur un mini-DOM.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "grist-service-context.js"), "utf8");

function extractBlock(header) {
  const start = source.indexOf(header);
  assert.ok(start >= 0, `bloc introuvable : ${header}`);
  const open = start + header.length - 1;
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}" && --depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`fin introuvable : ${header}`);
}

// --- mini-DOM ------------------------------------------------------------------

class FakeHTMLElement {}
class FakeButton extends FakeHTMLElement {}

function matchesPart(element, part) {
  if (part.startsWith("#")) return element.id === part.slice(1);
  if (part.startsWith("[") && part.endsWith("]")) return element.attributes.has(part.slice(1, -1));
  return element.tagName === part.toUpperCase();
}

function makeElement(tag, { id = "", className = "", text = "", attributes = {}, children = [] } = {}) {
  const element = Object.create((tag === "button" ? FakeButton : FakeHTMLElement).prototype);
  Object.assign(element, {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id,
    className,
    title: "",
    ownText: text,
    parent: null,
    children: [],
    dataset: {},
    attributes: new Map(Object.entries(attributes)),
    disabled: false,
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; },
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
    removeAttribute(name) { this.attributes.delete(name); },
    hasAttribute(name) { return this.attributes.has(name); },
    matches(selector) { return selector.split(",").some((part) => matchesPart(this, part.trim())); },
    closest(selector) {
      for (let node = this; node; node = node.parent) if (node.matches(selector)) return node;
      return null;
    },
    querySelectorAll(selector) {
      const found = [];
      const walk = (node) => node.children.forEach((child) => {
        if (child.matches(selector)) found.push(child);
        walk(child);
      });
      walk(this);
      return found;
    },
    append(...nodes) {
      nodes.forEach((node) => {
        node.parent = this;
        this.children.push(node);
      });
      return this;
    },
  });
  // Accesseur (Object.assign en copierait seulement la valeur du moment).
  Object.defineProperty(element, "textContent", {
    get() {
      return this.ownText + this.children.map((child) => child.textContent).join("");
    },
  });
  element.append(...children);
  return element;
}

function mount(accessMode) {
  const body = makeElement("body");
  const context = vm.createContext({
    HTMLElement: FakeHTMLElement,
    HTMLButtonElement: FakeButton,
    document: { body },
    isAutomaticIntegration: true,
    getPublicState: () => ({ accessMode }),
    getCurrentAccessMode: () => accessMode,
  });
  vm.runInContext(
    [
      `const READONLY_CONTROL_SELECTOR = "button, input, select, textarea, [contenteditable]";`,
      extractBlock("  function isWriteControl(element) {"),
      extractBlock("  function applyReadonlyUiToMutations(records) {"),
      extractBlock("  function applyReadonlyUiToControl(element, accessMode, readOnly) {"),
      "globalThis.__onMutations = applyReadonlyUiToMutations;",
    ].join("\n\n"),
    context
  );
  return { body, onMutations: context.__onMutations };
}

test("l'observateur du runtime ne traite que les mutations, plus tout le document", () => {
  assert.match(source, /readonlyObserver = new MutationObserver\(applyReadonlyUiToMutations\);/);
  assert.doesNotMatch(source, /new MutationObserver\(\(\) => applyReadonlyUi\(/);
});

test("lecture seule : un bouton d'ecriture ajoute est desactive, un autre bouton non", () => {
  const { body, onMutations } = mount("readonly");
  const save = makeElement("button", { text: "Enregistrer" });
  const close = makeElement("button", { text: "Fermer" });
  const panel = makeElement("div", { children: [makeElement("span", { children: [save] }), close] });
  body.append(panel);

  onMutations([{ target: body, addedNodes: [panel] }]);

  assert.equal(save.disabled, true);
  assert.equal(save.getAttribute("aria-disabled"), "true");
  assert.equal(save.dataset.serviceContextWasDisabled, "false");
  assert.equal(save.dataset.serviceContextAccessMode, "readonly");
  assert.equal(close.disabled, false, "un bouton qui n'ecrit rien reste actif");
  assert.equal(close.dataset.serviceWriteControl, undefined);
});

test("le reste de la page n'est plus reparcouru a chaque modification", () => {
  const { body, onMutations } = mount("readonly");
  const existing = makeElement("button", { text: "Supprimer" });
  body.append(existing);
  const added = makeElement("div", { children: [makeElement("button", { text: "Ajouter" })] });
  body.append(added);

  onMutations([{ target: body, addedNodes: [added] }]);

  assert.equal(added.children[0].disabled, true, "l'ajout est traite");
  assert.equal(existing.dataset.serviceWriteControl, undefined, "l'existant n'est pas relu");
});

test("un controle dont le libelle change est retraite", () => {
  const { body, onMutations } = mount("readonly");
  const label = makeElement("span", { text: "Fermer" });
  const button = makeElement("button", { children: [label] });
  body.append(button);
  onMutations([{ target: body, addedNodes: [button] }]);
  assert.equal(button.disabled, false);

  label.ownText = "Enregistrer";
  onMutations([{ target: label, addedNodes: [{ nodeType: 3 }] }]);
  assert.equal(button.disabled, true, "devenu bouton d'ecriture : desactive");
});

test("modification autorisee : le bouton ajoute est marque sans etre desactive", () => {
  const { body, onMutations } = mount("editable");
  const save = makeElement("button", { text: "Enregistrer" });
  body.append(save);
  onMutations([{ target: body, addedNodes: [save, { nodeType: 3 }] }]);
  assert.equal(save.dataset.serviceWriteControl, "true");
  assert.equal(save.dataset.serviceContextAccessMode, "editable");
  assert.equal(save.disabled, false);
  assert.equal(save.getAttribute("aria-disabled"), null);
});
