// Faux DOM minimal pour les tests de la fenêtre « Ajouter des documents » (Node, sans navigateur).
// Juste ce que la fenêtre et sa vue « Documents » utilisent : création, insertion, remplacement,
// événements (avec remontée), focus (document.activeElement), sélection de texte et sélecteurs
// simples (« tag », « .classe », « [attr] », « [attr="v"] » et leurs combinaisons).

const NON_BUBBLING = new Set(["blur", "focus", "close", "cancel", "toggle"]);

function currentDocument() {
  return globalThis.document || null;
}

// Le nœud retiré contenait le focus : comme un navigateur, le focus revient au body.
function dropFocusWithin(node) {
  const doc = currentDocument();
  if (doc && doc.activeElement && node instanceof FakeNode && node.contains(doc.activeElement)) {
    doc.activeElement = doc.body || null;
  }
}

// Retirer (ou déplacer : insertBefore, append, replaceWith d'un nœud déjà placé) fait perdre le
// focus au nœud qui le contient, comme dans un navigateur.
function detach(node) {
  if (!(node instanceof FakeNode) || !node.parentNode) return;
  dropFocusWithin(node);
  const parent = node.parentNode;
  parent.children = parent.children.filter((child) => child !== node);
  node.parentNode = null;
}

function matchSimple(node, selector) {
  const match = /^([a-zA-Z][\w-]*)?((?:\.[\w-]+)*)((?:\[[^\]]+\])*)$/.exec(selector);
  if (!match) throw new Error(`Sélecteur non pris en charge par le faux DOM : ${selector}`);
  const [, tag, classPart, attrPart] = match;
  if (tag && node.tagName !== tag.toUpperCase()) return false;
  const own = node.className.split(/\s+/).filter(Boolean);
  if (!(classPart || "").split(".").filter(Boolean).every((name) => own.includes(name))) return false;
  return [...(attrPart || "").matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].every(([, name, value]) => {
    const actual = node.getAttribute(name);
    return value === undefined ? actual !== null : actual === value;
  });
}

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.parentNode = null;
    this.className = "";
    this.textContent = "";
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.indeterminate = false;
    this.value = "";
    this.type = "";
    this.title = "";
    this.id = "";
    this.open = false;
    this.selectionStart = null;
    this.selectionEnd = null;
    this.scrolled = 0;
    const node = this;
    const names = () => new Set(node.className.split(/\s+/).filter(Boolean));
    this.classList = {
      toggle(name, force) {
        const set = names();
        const on = force === undefined ? !set.has(name) : Boolean(force);
        if (on) set.add(name); else set.delete(name);
        node.className = [...set].join(" ");
        return on;
      },
      contains: (name) => names().has(name),
      add(name) { this.toggle(name, true); },
      remove(name) { this.toggle(name, false); },
    };
  }

  setAttribute(name, value) { this.attributes[name] = String(value); }

  getAttribute(name) {
    if (Object.prototype.hasOwnProperty.call(this.attributes, name)) return this.attributes[name];
    if (name === "id") return this.id || null;
    if (name === "class") return this.className || null;
    if (name === "type") return this.type || null;
    return null;
  }

  hasAttribute(name) { return this.getAttribute(name) !== null; }

  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }

  removeEventListener(type, fn) {
    this.listeners[type] = (this.listeners[type] || []).filter((listener) => listener !== fn);
  }

  // Événement avec remontée (sauf blur, focus, close, cancel, toggle) ; renvoie false si annulé.
  dispatch(type, extra = {}) {
    let prevented = false;
    let stopped = false;
    const event = {
      type,
      target: this,
      currentTarget: this,
      defaultPrevented: false,
      preventDefault() { prevented = true; event.defaultPrevented = true; },
      stopPropagation() { stopped = true; },
      ...extra,
    };
    const bubbles = extra.bubbles !== undefined ? extra.bubbles : !NON_BUBBLING.has(type);
    let node = this;
    let top = this;
    while (node) {
      top = node;
      event.currentTarget = node;
      (node.listeners[type] || []).slice().forEach((fn) => fn(event));
      if (stopped || !bubbles) return !prevented;
      node = node.parentNode;
    }
    // Arrivé au body : l'événement atteint le document (écouteurs posés sur document).
    const doc = currentDocument();
    if (doc && doc.body === top && doc.listeners) {
      event.currentTarget = doc;
      (doc.listeners[type] || []).slice().forEach((fn) => fn(event));
    }
    return !prevented;
  }

  append(...nodes) {
    nodes.forEach((child) => {
      if (child instanceof FakeNode) {
        detach(child);
        child.parentNode = this;
      }
      this.children.push(child);
    });
  }

  appendChild(child) { this.append(child); return child; }

  insertBefore(node, reference) {
    if (reference === node) return node;
    detach(node);
    const index = reference ? this.children.indexOf(reference) : -1;
    if (index === -1) this.children.push(node); else this.children.splice(index, 0, node);
    node.parentNode = this;
    return node;
  }

  replaceWith(node) {
    const parent = this.parentNode;
    if (!parent || node === this) return;
    dropFocusWithin(this);
    detach(node);
    const index = parent.children.indexOf(this);
    parent.children[index] = node;
    node.parentNode = parent;
    this.parentNode = null;
  }

  replaceChildren(...nodes) {
    this.children.forEach((child) => {
      if (child instanceof FakeNode) {
        dropFocusWithin(child);
        child.parentNode = null;
      }
    });
    this.children = [];
    this.append(...nodes);
  }

  remove() {
    dropFocusWithin(this);
    detach(this);
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  get isConnected() {
    const doc = currentDocument();
    return Boolean(doc && doc.body && doc.body.contains(this));
  }

  showModal() { this.open = true; }

  close() {
    if (!this.open) return;
    this.open = false;
    this.dispatch("close");
  }

  focus() {
    const doc = currentDocument();
    if (!doc) return;
    const previous = doc.activeElement;
    if (previous === this) return;
    doc.activeElement = this;
    if (previous instanceof FakeNode && previous !== doc.body) previous.dispatch("blur");
  }

  blur() {
    const doc = currentDocument();
    if (doc && doc.activeElement === this) {
      doc.activeElement = doc.body || null;
      this.dispatch("blur");
    }
  }

  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  scrollIntoView() { this.scrolled += 1; }

  findAll(predicate) {
    const found = [];
    const walk = (node) => node.children.forEach((child) => {
      if (!(child instanceof FakeNode)) return;
      if (predicate(child)) found.push(child);
      walk(child);
    });
    walk(this);
    return found;
  }

  matches(selector) {
    return selector.split(",").some((part) => matchSimple(this, part.trim()));
  }

  querySelectorAll(selector) { return this.findAll((node) => node.matches(selector)); }

  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function createFakeDocument() {
  const body = new FakeNode("body");
  const listeners = {};
  return {
    body,
    activeElement: body,
    listeners,
    createElement: (tag) => new FakeNode(tag),
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((listener) => listener !== fn); },
    // Événement tombé hors de tout élément de la fenêtre (relâchement de la souris ailleurs…).
    dispatch(type, extra = {}) { body.dispatch(type, extra); },
  };
}

// Texte affiché d'un nœud : son textContent puis celui de ses enfants (chaînes comprises).
function textOf(node) {
  if (node === null || node === undefined) return "";
  if (!(node instanceof FakeNode)) return String(node);
  return `${node.textContent || ""}${node.children.map(textOf).join("")}`;
}

// Pose des globales (document, Node…) ; renvoie la fonction qui les remet comme avant.
function installGlobals(globals) {
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.entries(globals).forEach(([key, value]) => {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  });
  return () => {
    Object.entries(previous).forEach(([key, descriptor]) => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    });
  };
}

const hasClass = (node, name) => node instanceof FakeNode && node.className.split(/\s+/).includes(name);

module.exports = { FakeNode, createFakeDocument, textOf, installGlobals, hasClass };
