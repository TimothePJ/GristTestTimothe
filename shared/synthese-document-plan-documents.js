// Onglet « Documents » de la fenêtre « Ajouter des documents » (Synthèse) : types, étages par zone,
// puis la liste des documents groupée par zone, repliable. La vue ne redessine que ce qui change :
// une ligne garde son nœud tant que sa signature (tout ce qu'elle affiche) ne bouge pas, et le champ
// qui avait le focus le retrouve. Elle ne lit que ctx.state et n'écrit que par ctx.actions (sauf son
// état d'affichage : groupes ouverts, étage en cours d'ajout). Fonctions pures testées sous Node.
(function initSyntheseDocumentPlanDocuments(root, factory) {
  let codification = root && root.GristDocumentCodification;
  if (typeof module === "object" && module.exports && typeof require === "function") {
    if (!codification) codification = require("./document-codification-core.js");
  }
  if (!codification) throw new Error("synthese-document-plan-documents : GristDocumentCodification est introuvable.");
  const api = factory(root, codification);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GristSyntheseDocumentPlanDocuments = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createSyntheseDocumentPlanDocuments(root, codification) {
  "use strict";

  const { zoneKey, findTypeConfig } = codification;
  const NONE = "__none__";
  const EMPTY_TEXT = "Aucune ligne : cochez au moins un type et un étage.";
  const text = (value) => String(value ?? "").trim();
  const plural = (count, one, many) => `${count} ${count > 1 ? many : one}`;

  // --- Fonctions pures ---

  // « 3000–4500 » : plus petit et plus grand N° du groupe (ordre naturel, « 900 » avant « 1000 »).
  function numberRange(rows) {
    const numbers = rows.map((row) => text(row.number)).filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "fr", { numeric: true, sensitivity: "base" }));
    if (!numbers.length) return "";
    const first = numbers[0];
    const last = numbers[numbers.length - 1];
    return first === last ? first : `${first}–${last}`;
  }

  // Un groupe par zone qui a des lignes : zones du réglage dans leur ordre, puis les autres
  // (dont « Sans zone ») dans l'ordre d'apparition ; les lignes gardent leur ordre. Les comptes
  // viennent de summarize (summarizePreview de la fenêtre) : les règles ne sont pas recopiées ici.
  function groupRowsByZone(rows, config, summarize) {
    if (typeof summarize !== "function") throw new Error("groupRowsByZone : summarize (summarizePreview de la fenêtre) est requis.");
    const groups = [];
    const byKey = new Map();
    const add = (key, zone, code) => {
      const group = { key, zone, code, rows: [] };
      groups.push(group);
      byKey.set(key, group);
      return group;
    };
    ((config && config.zones) || []).forEach((entry) => {
      const key = zoneKey(entry.name);
      if (!byKey.has(key)) add(key, text(entry.name), text(entry.code));
    });
    (rows || []).forEach((row) => {
      const key = zoneKey(row.zone);
      const group = byKey.get(key) || add(key, text(row.zone), text(row.zone));
      group.rows.push(row);
    });
    return groups.filter((group) => group.rows.length).map((group) => {
      const { toCreate, warnings } = summarize(group.rows);
      return { ...group, toCreate, problems: warnings, range: numberRange(group.rows) };
    });
  }

  // Étages (listFloors) rangés par zone : toutes les zones du réglage, même sans étage (pour « + étage »).
  // Ni zone ni étage (projet sans zone, planning Synthèse vide) : une ligne « Sans zone », sinon il n'y
  // aurait aucun « + étage », seul moyen d'ajouter un document.
  function groupFloorsByZone(floors, config) {
    const zones = [];
    const byKey = new Map();
    const add = (key, zone) => {
      const entry = { key, zone, name: zone || "Sans zone", floors: [] };
      zones.push(entry);
      byKey.set(key, entry);
      return entry;
    };
    ((config && config.zones) || []).forEach((entry) => {
      const key = zoneKey(entry.name);
      if (!byKey.has(key)) add(key, text(entry.name));
    });
    (floors || []).forEach((floor) => {
      const key = zoneKey(floor.zone);
      (byKey.get(key) || add(key, text(floor.zone))).floors.push(floor);
    });
    if (!zones.length) add("", "");
    return zones;
  }

  function zoneSelectionState(floors) {
    const list = floors || [];
    const selected = list.filter((floor) => floor.selected).length;
    if (!selected) return "none";
    return selected === list.length ? "all" : "some";
  }

  // Groupes ouverts d'entrée : ceux qui ont une ligne bloquante ou un statut d'alerte (problems,
  // compté par groupRowsByZone avec les règles de la fenêtre).
  function defaultOpenGroups(groups, blockingKeys) {
    const blocking = blockingKeys instanceof Set ? blockingKeys : new Set(blockingKeys || []);
    return new Set((groups || [])
      .filter((group) => group.problems > 0 || (group.rows || []).some((row) => blocking.has(row.key)))
      .map((group) => group.key));
  }

  // Tout ce que la ligne affiche ; même signature = même nœud gardé.
  function rowSignature(row, blocking) {
    return JSON.stringify([
      Boolean(row.selected), String(row.number ?? ""), String(row.name ?? ""), row.status, Boolean(blocking),
      Boolean(row.exists), Boolean(row.manual), text(row.level), text(row.type), (row.emitters || []).join("\n"),
      (row.tasks || []).map((task) => [text(task.cycleLabel), task.indice ?? null, text(task.linkedTo)]),
    ]);
  }

  // Met les nœuds dans cet ordre : retire d'abord ceux qui n'y sont plus, puis n'insère que ceux qui
  // manquent. Un nœud déjà à sa place n'est jamais déplacé (le déplacer lui ferait perdre le focus).
  function placeChildren(container, nodes) {
    const wanted = new Set(nodes);
    Array.from(container.children).forEach((child) => { if (!wanted.has(child)) child.remove(); });
    nodes.forEach((node, i) => {
      const at = container.children[i];
      if (at !== node) container.insertBefore(node, at || null);
    });
  }

  // --- Vue ---

  function createDocumentsView(ctx) {
    const s = ctx.state;
    const { el, mini } = ctx.ui;
    const h = ctx.helpers;
    const actions = ctx.actions;
    if (!(s.openGroups instanceof Set)) s.openGroups = new Set();
    if (!(s.seenGroups instanceof Set)) s.seenGroups = new Set();

    // Pas des <button> : la lecture seule de Données d'entrée désactive les boutons des fenêtres,
    // et déplier / replier n'écrit rien.
    function navButton(label, className, title, onActivate) {
      return el("span", {
        className: `sdp-link ${className}`, role: "button", tabindex: "0", title, text: label,
        onclick: onActivate,
        onkeydown: (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onActivate();
        },
      });
    }

    const typesBar = el("div", { className: "sdp-docs-types" });
    const floorsBox = el("div", { className: "sdp-docs-floors" });
    const levelList = el("datalist", { id: "sdp-level-list" });
    const groupsBox = el("div", { className: "sdp-groups" });
    const empty = el("div", { className: "sdp-empty sdp-docs-empty", text: EMPTY_TEXT, hidden: true });
    const element = el("div", { className: "sdp-docs" },
      el("div", { className: "sdp-docs-filters" }, typesBar, floorsBox),
      levelList,
      el("div", { className: "sdp-docs-toolbar" },
        navButton("Tout déplier", "sdp-expand-all", "Ouvrir toutes les zones", () => setAllOpen(true)),
        navButton("Tout replier", "sdp-collapse-all", "Fermer toutes les zones", () => setAllOpen(false))),
      groupsBox,
      empty);

    let typesSignature = null;
    let levelsSignature = null;
    const floorLines = new Map(); // clé de zone → { signature, node, input }
    const groupEntries = new Map(); // clé de zone → { key, node, check, title, counts, tbody, rows, group }
    let deferDepth = 0;
    let patchTimer = 0;
    let pointerHeld = false;
    let heldWaits = 0;
    let deferredPass = false; // redessin différé en cours (schedulePatch)

    // Bouton enfoncé dans la vue : une ligne remplacée entre l'appui et le relâchement perdrait le clic.
    // Le relâchement est écouté sur tout le document (il peut avoir lieu hors de la vue), le temps de
    // l'appui seulement ; et l'attente est bornée (schedulePatch) : la garde ne peut pas rester bloquée.
    function clearHold() {
      if (!pointerHeld) return;
      pointerHeld = false;
      heldWaits = 0;
      const doc = root.document;
      if (doc && typeof doc.removeEventListener === "function") {
        doc.removeEventListener("pointerup", release, true);
        doc.removeEventListener("pointercancel", release, true);
      }
    }

    function release() {
      if (!pointerHeld) return;
      clearHold();
      if (!patchTimer) return;
      root.clearTimeout(patchTimer);
      patchTimer = 0;
      schedulePatch(0); // après le clic, qui suit le relâchement
    }

    element.addEventListener("pointerdown", () => {
      if (pointerHeld) return;
      const doc = root.document;
      if (!doc || typeof doc.addEventListener !== "function") return;
      pointerHeld = true;
      doc.addEventListener("pointerup", release, true);
      doc.addEventListener("pointercancel", release, true);
    }, true);

    // --- Focus ---

    function focusId(node) {
      return node && typeof node.getAttribute === "function" ? node.getAttribute("data-focus") : null;
    }

    function findFocusable(id) {
      const nodes = element.querySelectorAll("[data-focus]");
      for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].getAttribute("data-focus") === id) return nodes[i];
      }
      return null;
    }

    function readSelection(node) {
      try {
        if (typeof node.selectionStart !== "number") return null;
        const length = String(node.value ?? "").length;
        return { start: node.selectionStart, end: node.selectionEnd, all: length > 0 && node.selectionStart === 0 && node.selectionEnd === length };
      } catch (error) {
        return null; // case à cocher, liste : pas de sélection de texte
      }
    }

    // Redessine ; si le champ qui avait le focus l'a perdu (remplacé, ou déplacé), il le reprend — lui-même
    // s'il est encore là, sinon son remplaçant (même data-focus) — avec la sélection (tout le texte s'il
    // était tout sélectionné).
    function withFocus(patch) {
      const doc = root.document;
      const active = doc ? doc.activeElement : null;
      const inside = Boolean(active) && active !== element && element.contains(active);
      const id = inside ? focusId(active) : null;
      const selection = inside ? readSelection(active) : null;
      patch();
      if (!inside || doc.activeElement === active) return;
      const next = element.contains(active) ? active : id ? findFocusable(id) : null;
      if (!next) return;
      next.focus({ preventScroll: true });
      if (!selection || typeof next.setSelectionRange !== "function") return;
      try {
        const length = String(next.value ?? "").length;
        if (selection.all) next.setSelectionRange(0, length);
        else next.setSelectionRange(Math.min(selection.start, length), Math.min(selection.end, length));
      } catch (error) {
        // champ sans sélection de texte
      }
    }

    // --- Mise à jour ---

    function update() {
      if (deferDepth > 0) {
        schedulePatch(0);
        return;
      }
      if (patchTimer) {
        root.clearTimeout(patchTimer);
        patchTimer = 0;
      }
      heldWaits = 0;
      withFocus(patchAll);
    }

    // Redessin différé ; tant qu'un bouton est enfoncé dans la vue, on attend (1 s au plus).
    function schedulePatch(delay) {
      if (patchTimer) return;
      patchTimer = root.setTimeout(() => {
        patchTimer = 0;
        if (pointerHeld && heldWaits < 10) {
          heldWaits += 1;
          schedulePatch(100);
          return;
        }
        clearHold(); // relâchement jamais vu (1 s) : on n'attend plus
        deferredPass = true;
        try {
          withFocus(patchAll);
        } finally {
          deferredPass = false;
        }
      }, delay);
    }

    function render() {
      typesSignature = null;
      levelsSignature = null;
      floorLines.clear();
      groupEntries.clear();
      floorsBox.replaceChildren();
      groupsBox.replaceChildren();
      update();
    }

    // Saisie validée (Entrée, Tab, clic ailleurs) : l'état est recalculé tout de suite, mais la ligne
    // n'est remplacée qu'une fois le focus arrivé dans le champ suivant, pour qu'il y reste.
    function afterFocusMove(run) {
      deferDepth += 1;
      try {
        run();
      } finally {
        deferDepth -= 1;
      }
    }

    function patchAll() {
      renderTypes();
      renderFloors();
      renderGroups();
    }

    // --- Types ---

    function renderTypes() {
      const types = (s.config && s.config.types) || [];
      const signature = JSON.stringify(types.map((type) => [type.type, type.code, Boolean(type.selected)]));
      if (signature === typesSignature) return;
      typesSignature = signature;
      const pills = types.map((type, i) => el("label", { className: `sdp-pill sdp-type-pill${type.selected ? " sdp-pill-on" : ""}`, title: type.type },
        el("input", {
          type: "checkbox", className: "sdp-type-check", checked: Boolean(type.selected), "data-focus": `type:${i}`,
          onchange: (event) => actions.toggleType(i, event.target.checked),
        }),
        el("span", { className: "sdp-pill-name", text: type.type }),
        text(type.code) ? el("span", { className: "sdp-pill-code", text: text(type.code) }) : null));
      typesBar.replaceChildren(
        el("span", { className: "sdp-docs-label", text: "Types :" }),
        ...(pills.length ? pills : [el("span", { className: "sdp-empty", text: "Aucun type." })]));
    }

    // --- Étages ---

    function renderFloors() {
      if (!s.config) {
        floorLines.clear();
        floorsBox.replaceChildren();
        return;
      }
      const levels = (s.config.levels || []).map((level) => text(level.name)).filter(Boolean);
      if (levels.join("\n") !== levelsSignature) {
        levelsSignature = levels.join("\n");
        levelList.replaceChildren(...levels.map((name) => el("option", { value: name })));
      }
      const zones = groupFloorsByZone(h.listFloors(s.planningFloors, s.config, s.selection), s.config);
      const seen = new Set();
      const nodes = zones.map((zone, i) => {
        seen.add(zone.key);
        const signature = JSON.stringify([i === 0, zone.name, s.addingZone === zone.key,
          zone.floors.map((floor) => [floor.key, floor.level, floor.manual, floor.selected])]);
        const previous = floorLines.get(zone.key);
        if (previous && previous.signature === signature) return previous.node;
        const line = buildFloorLine(zone, i === 0);
        if (previous && previous.input && line.input) line.input.value = previous.input.value;
        if (previous && previous.node.parentNode === floorsBox) previous.node.replaceWith(line.node);
        floorLines.set(zone.key, { signature, ...line });
        return line.node;
      });
      [...floorLines.keys()].forEach((key) => { if (!seen.has(key)) floorLines.delete(key); });
      placeChildren(floorsBox, nodes);
    }

    function buildFloorLine(zone, first) {
      const state = zoneSelectionState(zone.floors);
      const all = el("input", {
        type: "checkbox", className: "sdp-zone-all", checked: state === "all", disabled: !zone.floors.length,
        "data-focus": `zone:${zone.key}`, "aria-label": `Tous les étages de ${zone.name}`,
        onchange: (event) => actions.setZoneSelected(zone.zone, event.target.checked),
      });
      all.indeterminate = state === "some";
      const adder = buildFloorAdder(zone);
      const node = el("div", { className: "sdp-floor-zone", "data-zone": zone.key },
        el("span", { className: "sdp-docs-label", text: first ? "Étages :" : "" }),
        el("span", { className: "sdp-floor-zone-name", text: zone.name, title: zone.name }),
        el("label", { className: "sdp-check sdp-floor-all" }, all, "tout"),
        el("div", { className: "sdp-floor-list" }, zone.floors.map(buildFloorChip), adder.node));
      return { node, input: adder.input };
    }

    function buildFloorChip(floor) {
      return el("span", { className: `sdp-pill sdp-floor${floor.selected ? " sdp-pill-on" : ""}${floor.manual ? " sdp-floor-manual" : ""}` },
        el("label", { className: "sdp-check" },
          el("input", {
            type: "checkbox", className: "sdp-floor-check", checked: floor.selected, "data-focus": `floor:${floor.key}`,
            onchange: (event) => actions.setFloorSelected(floor.key, event.target.checked),
          }),
          floor.level,
          floor.manual ? el("span", { className: "sdp-manual", text: "✎", title: "Ajouté à la main" }) : null),
        floor.manual ? mini("✕", "Retirer cet étage ajouté à la main", () => actions.removeManualFloor(floor)) : null);
    }

    // « + étage » : saisie avec la liste des niveaux ; Entrée ajoute, Échap annule.
    function buildFloorAdder(zone) {
      const id = `adder:${zone.key}`;
      if (s.addingZone !== zone.key) {
        const button = el("button", {
          type: "button", className: "sdp-mini sdp-floor-add-btn", text: "+ étage", "data-focus": id,
          title: `Ajouter un étage absent du planning à ${zone.name}`,
          onclick: () => {
            s.addingZone = zone.key;
            withFocus(renderFloors);
            const line = floorLines.get(zone.key);
            if (line && line.input) line.input.focus();
          },
        });
        return { node: button, input: null };
      }
      const input = el("input", {
        type: "text", className: "sdp-floor-input", list: "sdp-level-list", placeholder: "Niveau", size: 8, "data-focus": id,
        "aria-label": `Niveau à ajouter à ${zone.name}`, autocomplete: "off",
      });
      const cancel = () => {
        s.addingZone = null;
        withFocus(renderFloors);
      };
      const confirmFloor = () => {
        const level = text(input.value);
        if (!level) return;
        s.addingZone = null;
        // En erreur, l'action ne redessine rien et renvoie le message : la saisie reste ouverte.
        if (actions.addManualFloor({ zone: zone.zone, level })) s.addingZone = zone.key;
        withFocus(renderFloors);
      };
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          confirmFloor();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      });
      const node = el("span", { className: "sdp-floor-add" }, input, mini("OK", "Ajouter cet étage", confirmFloor), mini("✕", "Annuler", cancel));
      return { node, input };
    }

    // --- Groupes par zone ---

    function renderGroups() {
      const groups = s.config ? groupRowsByZone(s.rows, s.config, h.summarizePreview) : [];
      const fresh = groups.filter((group) => !s.seenGroups.has(group.key));
      if (fresh.length) {
        defaultOpenGroups(fresh, s.blockingKeys).forEach((key) => s.openGroups.add(key));
        fresh.forEach((group) => s.seenGroups.add(group.key));
      }
      const seen = new Set();
      const nodes = groups.map((group) => {
        seen.add(group.key);
        let entry = groupEntries.get(group.key);
        if (!entry) {
          entry = buildGroup(group);
          groupEntries.set(group.key, entry);
        }
        entry.group = group;
        refreshGroup(entry);
        return entry.node;
      });
      [...groupEntries.keys()].forEach((key) => { if (!seen.has(key)) groupEntries.delete(key); });
      placeChildren(groupsBox, nodes);
      empty.hidden = !s.loaded || groups.length > 0;
    }

    function buildGroup(group) {
      const entry = { key: group.key, rows: new Map(), group };
      const label = group.zone || "Sans zone";
      entry.check = el("input", {
        type: "checkbox", className: "sdp-group-check", "data-focus": `group:${group.key}`,
        "aria-label": `Cocher ou décocher les documents de ${label}`,
        onchange: (event) => actions.setRowsSelected(entry.group.rows.map((row) => row.key), event.target.checked),
      });
      entry.title = el("span", { className: "sdp-group-title" });
      entry.counts = el("span", { className: "sdp-group-counts" });
      // Le clic sur l'en-tête est traité ici (et non au « toggle », qui arrive plus tard) : les lignes
      // sont construites dans le même geste. La case du groupe coche sans replier.
      const summary = el("summary", {
        className: "sdp-group-head", title: `Ouvrir ou fermer ${label}`,
        onclick: (event) => {
          if (event.target === entry.check) return;
          event.preventDefault();
          setGroupOpen(entry, !s.openGroups.has(entry.key));
        },
      }, entry.check, entry.title, " ", entry.counts); // espace : lu par les lecteurs d'écran, invisible en flex
      entry.tbody = el("tbody");
      entry.node = el("details", {
        className: "sdp-group", "data-zone": group.key,
        // Ouvert ou fermé par le navigateur lui-même (recherche dans la page…) : on suit.
        ontoggle: () => {
          if (Boolean(entry.node.open) !== s.openGroups.has(entry.key)) setGroupOpen(entry, Boolean(entry.node.open));
        },
      }, summary, el("table", { className: "sdp-rows" }, entry.tbody));
      return entry;
    }

    function setGroupOpen(entry, open) {
      if (open) s.openGroups.add(entry.key); else s.openGroups.delete(entry.key);
      withFocus(() => refreshGroup(entry));
    }

    function setAllOpen(open) {
      if (open) groupEntries.forEach((entry, key) => s.openGroups.add(key));
      else s.openGroups.clear();
      withFocus(() => groupEntries.forEach(refreshGroup));
    }

    function setText(node, value) {
      if (node.textContent !== value) node.textContent = value;
    }

    function refreshGroup(entry) {
      const group = entry.group;
      const selected = group.rows.filter((row) => row.selected).length;
      entry.check.checked = selected > 0 && selected === group.rows.length;
      entry.check.indeterminate = selected > 0 && selected < group.rows.length;
      setText(entry.title, `${group.zone || "Sans zone"}${group.code && group.code !== group.zone ? ` · ${group.code}` : ""}`);
      setText(entry.counts, `— ${plural(group.rows.length, "document", "documents")} · ${group.toCreate} à créer`
        + `${group.range ? ` · ${group.range}` : ""}${group.problems ? ` · ${plural(group.problems, "problème", "problèmes")}` : ""}`);
      entry.node.classList.toggle("sdp-group-problem", group.problems > 0);
      const open = s.openGroups.has(entry.key);
      if (Boolean(entry.node.open) !== open) entry.node.open = open;
      if (open) patchRows(entry);
      else if (entry.rows.size) {
        entry.rows.clear();
        entry.tbody.replaceChildren();
      }
    }

    function typeCodeOf(row) {
      const typeConfig = findTypeConfig(s.config, row.type);
      return typeConfig ? text(typeConfig.code) || row.type : row.type;
    }

    // Champ de la ligne en cours de saisie, pas encore validé (Entrée, Tab) : la remplacer perdrait le texte.
    function isEditing(node) {
      const active = root.document ? root.document.activeElement : null;
      return Boolean(active) && node.contains(active) && typeof active.sdpValue === "string" && active.value !== active.sdpValue;
    }

    // Redessin différé (N° validé en cliquant sur une pastille d'indice de la même ligne) : la liste
    // native vient de s'ouvrir au clic, remplacer la ligne la refermerait. La ligne attend le choix
    // (son « change » redessine aussitôt) ou le départ du focus (blur → redessin différé).
    function holdsOpenList(node) {
      const active = root.document ? root.document.activeElement : null;
      if (!deferredPass || !active || active.tagName !== "SELECT" || !node.contains(active)) return false;
      if (!active.sdpWaiting) {
        active.sdpWaiting = true;
        active.addEventListener("blur", () => {
          active.sdpWaiting = false;
          schedulePatch(0);
        }, { once: true });
      }
      return true;
    }

    function patchRows(entry) {
      const blockingKeys = s.blockingKeys || new Set();
      const seen = new Set();
      const nodes = entry.group.rows.map((row) => {
        seen.add(row.key);
        const blocking = blockingKeys.has(row.key);
        const typeCode = typeCodeOf(row);
        const signature = `${rowSignature(row, blocking)}|${typeCode}`;
        const cached = entry.rows.get(row.key);
        if (cached && cached.signature === signature) return cached.node;
        // Gardée telle quelle (ancienne signature) : redessinée à la prochaine mise à jour, après validation.
        if (cached && (isEditing(cached.node) || holdsOpenList(cached.node))) return cached.node;
        const node = buildRow(row, blocking, typeCode);
        if (cached && cached.node.parentNode === entry.tbody) cached.node.replaceWith(node);
        entry.rows.set(row.key, { signature, node });
        return node;
      });
      [...entry.rows.keys()].forEach((key) => { if (!seen.has(key)) entry.rows.delete(key); });
      placeChildren(entry.tbody, nodes);
    }

    // --- Lignes ---

    function buildRow(row, blocking, typeCode) {
      const classes = ["sdp-row", `sdp-status-${row.status}`];
      if (blocking) classes.push("sdp-row-blocking");
      if (!row.selected) classes.push("sdp-row-off");
      if (row.exists) classes.push("sdp-row-exists");
      const emitters = row.emitters || [];
      return el("tr", { className: classes.join(" "), "data-key": row.key },
        el("td", { className: "sdp-cell-check" }, el("input", {
          type: "checkbox", className: "sdp-row-check", checked: Boolean(row.selected), "data-focus": `${row.key}|select`,
          "aria-label": row.exists ? "Mettre à jour les tâches de ce document" : "Créer ce document",
          onchange: (event) => actions.setRowSelected(row.key, event.target.checked),
        })),
        el("td", { className: "sdp-cell-number" }, rowField(row, "number")),
        el("td", { className: "sdp-cell-name" }, rowField(row, "name")),
        el("td", { className: "sdp-cell-type", text: typeCode, title: row.type }),
        el("td", { className: "sdp-cell-level", title: row.manual ? "Étage ajouté à la main" : row.level },
          row.level, row.manual ? el("span", { className: "sdp-manual", text: " ✎" }) : null),
        el("td", {
          className: "sdp-cell-data", text: emitters.length ? plural(emitters.length, "donnée", "données") : "—",
          title: emitters.length ? `Données d'entrée :\n${emitters.join("\n")}` : "Aucune donnée d'entrée",
        }),
        el("td", { className: "sdp-cell-tasks" }, taskPills(row)),
        el("td", { className: "sdp-cell-status" },
          el("span", { className: `sdp-badge sdp-badge-${row.status}`, text: h.STATUS_LABELS[row.status] || row.status })));
    }

    // N° et nom : texte modifiable, validé à Entrée ou en quittant le champ ; Échap rend la valeur.
    function rowField(row, key) {
      const value = String(row[key] ?? "");
      if (row.exists) {
        return el("span", { className: `sdp-fixed sdp-${key}-fixed`, text: value, title: "Document existant : se change dans la liste de plans" });
      }
      const isNumber = key === "number";
      const invalid = isNumber ? !text(value) || text(value).length > h.MAX_CODE_LENGTH : !text(value);
      const input = el("input", {
        type: "text", className: `sdp-field sdp-${key}${invalid ? " sdp-invalid" : ""}`, value, autocomplete: "off",
        "aria-label": isNumber ? "N° du document" : "Nom du document", "data-focus": `${row.key}|${key}`,
        title: invalid ? (isNumber ? "N° vide ou de plus de 50 caractères" : "Nom vide") : `${isNumber ? "N°" : "Nom"} : cliquer pour modifier, Entrée pour valider`,
        onchange: (event) => {
          event.target.sdpValue = event.target.value; // validée : plus « en cours de saisie »
          afterFocusMove(() => actions.setRowField(row.key, key, event.target.value));
        },
        onkeydown: (event) => {
          if (event.key !== "Escape" || event.target.value === event.target.sdpValue) return;
          event.preventDefault();
          event.stopPropagation();
          event.target.value = event.target.sdpValue;
        },
      });
      input.spellcheck = false;
      input.sdpValue = value;
      return input;
    }

    function taskPills(row) {
      const tasks = row.tasks || [];
      if (!tasks.length) return el("span", { className: "sdp-none", text: "—", title: "Aucune tâche du planning pour cet étage" });
      const indices = tasks.map((task) => task.indice);
      return tasks.map((task, i) => taskPill(row, task, i, indices));
    }

    // Pastille « C2 A » (« C2 — » non reliée) : une liste native (<select>) posée sur le texte de la
    // pastille, transparente ; un seul clic l'ouvre, même dans l'iframe d'un widget Grist (où
    // showPicker() est refusé). « non reliée » d'abord, puis les indices permis. Reliée à un autre
    // document : « C2 ↗ 3100 », sans liste.
    function taskPill(row, task, index, indices) {
      const short = h.cycleShortLabel(task.cycleLabel, index);
      if (task.linkedTo) {
        return el("span", { className: "sdp-pill-task sdp-pill-task-linked", "aria-disabled": "true", title: `Déjà reliée au document ${task.linkedTo}` },
          el("span", { className: "sdp-pill-text", text: `${short} ↗ ${task.linkedTo}` }));
      }
      const current = task.indice === null || task.indice === undefined ? null : task.indice;
      const label = current === null ? "—" : current || "(vide)";
      const choices = h.taskChoices(indices, index);
      const select = el("select", {
        className: "sdp-indice", "aria-label": `Indice ${short} (${task.cycleLabel || "hors cycle"})`, "data-focus": `${row.key}|task-${index}`,
        onchange: (event) => actions.setTaskIndice(row.key, index, event.target.value === NONE ? null : event.target.value, indices),
      },
      el("option", { value: NONE, text: "non reliée" }),
      current !== null && !choices.includes(current) ? el("option", { value: current, text: current || "(vide)" }) : null,
      choices.map((choice) => el("option", { value: choice, text: choice })));
      select.value = current === null ? NONE : current;
      // La liste porte le nom et la valeur : le texte de la pastille n'est pas lu une seconde fois.
      return el("span", {
        className: `sdp-pill-task${current === null ? " sdp-pill-task-none" : ""}`,
        title: `${task.cycleLabel || "Hors cycle"} : ${current === null ? "non reliée" : `indice ${label}`} — cliquer pour changer`,
      }, el("span", { className: "sdp-pill-text", text: `${short} ${label}`, "aria-hidden": "true" }), select);
    }

    // Ouvre les groupes de ces lignes et amène la première à l'écran (création refusée).
    function reveal(keys) {
      const wanted = new Set(keys || []);
      if (!wanted.size || !s.config) return;
      const groups = groupRowsByZone(s.rows, s.config, h.summarizePreview);
      groups.forEach((group) => { if (group.rows.some((row) => wanted.has(row.key))) s.openGroups.add(group.key); });
      update();
      for (const group of groups) {
        const row = group.rows.find((item) => wanted.has(item.key));
        const entry = row && groupEntries.get(group.key);
        const cached = entry && entry.rows.get(row.key);
        if (cached) {
          if (typeof cached.node.scrollIntoView === "function") cached.node.scrollIntoView({ block: "nearest" });
          return;
        }
      }
    }

    // Fenêtre fermée : plus de redessin différé en attente ni d'écoute du document.
    function dispose() {
      if (patchTimer) {
        root.clearTimeout(patchTimer);
        patchTimer = 0;
      }
      clearHold();
    }

    return { element, render, update, reveal, dispose };
  }

  return {
    createDocumentsView,
    groupRowsByZone,
    groupFloorsByZone,
    rowSignature,
    zoneSelectionState,
    defaultOpenGroups,
    NONE,
  };
});
