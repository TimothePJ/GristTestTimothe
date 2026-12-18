// Onglet « Réglages » de la fenêtre « Ajouter des documents » (Synthèse) : la codification du service
// en trois cartes — « Nom des documents », « Zones et niveaux », « Types de document ». La vue garde
// ses nœuds : la frappe ne redessine jamais le champ où l'on tape ; un changement de structure
// (élément du nom ajouté, déplacé, retiré ; zone ou niveau déplacé ou ajouté ; liste de tâches d'un
// type) ne reconstruit que la carte touchée, et les valeurs sont recopiées en place dans les autres
// (sauf dans le champ qui a le focus). Elle lit ctx.state et écrit par ctx.actions.
// « Zones et niveaux » porte aussi « + Ajouter une zone » et « + Ajouter un étage », qui écrivent
// tout de suite dans le planning (ctx.actions.createZone / createFloor) ; leur saisie est gardée par
// la vue et survit à une reconstruction de la carte.
// numberingExamples et numberingExampleText sont pures (testées sous Node).
(function initSyntheseDocumentPlanSettings(root, factory) {
  let codification = root && root.GristDocumentCodification;
  if (typeof module === "object" && module.exports && typeof require === "function") {
    if (!codification) codification = require("./document-codification-core.js");
  }
  if (!codification) throw new Error("synthese-document-plan-settings : GristDocumentCodification est introuvable.");
  const api = factory(root, codification);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GristSyntheseDocumentPlanSettings = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createSyntheseDocumentPlanSettings(root, codification) {
  "use strict";

  const { foldText, formatDocumentName, computeDocumentNumber } = codification;
  const SEGMENT_LABELS = { text: "Texte", zone: "Zone", level: "Niveau", type: "Type", number: "Numéro" };
  const SEGMENT_CHOICES = ["text", "zone", "level", "type", "number"];
  const ORDER_HINT = "L'ordre sert à la numérotation (pas par zone, pas par niveau).";
  const INDICES_HINT = "un par cycle, ex. 0 A B";
  const DRAG_TYPE = "application/x-sdp-segment";
  // Textes de « Ajouter un étage… » du Planning Projet (ui/syntheseFloorDialog.js).
  const TAKEN_NOTE = "déjà présent";
  const NEW_NOTE = "nouvelle";
  const CREATE_STOREY_LABEL = "Créer l'étage";
  const CREATING_LABEL = "Création en cours…";
  const text = (value) => String(value ?? "").trim();
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const plural = (count, one, many) => `${count} ${count > 1 ? many : one}`;

  // --- Fonctions pures ---

  // Exemples de N° d'un type : 1er niveau / 1re zone, 3e niveau / 1re zone, 1er niveau / 2e zone,
  // ceux qui existent. Niveau et zone par leur code (leur nom si le code est vide). Le type donné
  // est celui utilisé (même retouché, absent de config.types).
  function numberingExamples(config, typeConfig) {
    const levels = (config && config.levels) || [];
    const zones = (config && config.zones) || [];
    if (!typeConfig || (!levels.length && !zones.length)) return [];
    const scoped = { ...config, types: [typeConfig] };
    const codeOf = (entry) => (entry ? text(entry.code) || text(entry.name) : "");
    return [[0, 0], [2, 0], [0, 1]]
      .filter(([l, z]) => (l === 0 || levels[l]) && (z === 0 || zones[z]))
      .map(([l, z]) => ({
        level: codeOf(levels[l]),
        zone: codeOf(zones[z]),
        number: computeDocumentNumber(scoped, {
          level: levels[l] ? levels[l].name : "", zone: zones[z] ? zones[z].name : "", type: typeConfig.type,
        }),
      }));
  }

  const exampleItem = (example) => `${[example.level, example.zone].filter(Boolean).join(" · ")} → ${example.number}`;

  // « Exemple : RDB · Z1A → 3000 · R01 · Z1A → 3200 · RDB · Z2A → 3001 ».
  function numberingExampleText(examples) {
    return examples && examples.length ? `Exemple : ${examples.map(exampleItem).join(" · ")}` : "";
  }

  // --- Vue ---

  function createSettingsView(ctx) {
    const s = ctx.state;
    const { el, mini } = ctx.ui;
    const h = ctx.helpers;
    const actions = ctx.actions;

    const cards = {
      name: { node: el("section", { className: "sdp-section sdp-card sdp-card-name" }), signature: null },
      map: { node: el("section", { className: "sdp-section sdp-card sdp-card-map" }), signature: null },
      types: { node: el("section", { className: "sdp-section sdp-card sdp-card-types" }), signature: null },
    };
    const element = el("div", { className: "sdp-settings" }, cards.name.node, cards.map.node, cards.types.node);
    const nameRefs = { texts: [], separator: null, empty: null, example: null };
    // Codes des zones et niveaux ; commandes « + Ajouter… » (liens), emplacements sous les listes
    // (lien ou saisie ouverte), message sous la carte.
    const mapRefs = { zones: [], levels: [], commands: { zone: null, storey: null }, slots: { zone: null, storey: null }, shown: {}, note: null };
    let typeEntries = [];
    const openEmitters = new Set(); // types dont « Données d'entrée » est ouvert (clé foldText)
    const emitterDrafts = new Map(); // types dont « + Ajouter une donnée d'entrée » est ouvert → saisie en cours
    let focusAfter = null; // après un déplacement : le focus suit l'élément (ids data-focus, le premier actif)

    // --- Focus ---

    const activeElement = () => (root.document ? root.document.activeElement : null);

    function findFocusable(id) {
      const nodes = element.querySelectorAll("[data-focus]");
      for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].getAttribute("data-focus") === id) return nodes[i];
      }
      return null;
    }

    function readSelection(node) {
      try {
        return typeof node.selectionStart === "number" ? { start: node.selectionStart, end: node.selectionEnd } : null;
      } catch (error) {
        return null; // champ nombre, case, liste : pas de sélection de texte
      }
    }

    // Reconstruit ; le champ qui avait le focus le retrouve (son remplaçant : même data-focus), ou
    // focusAfter s'il est donné (élément déplacé, ajouté, retiré).
    function withFocus(patch) {
      const active = activeElement();
      const inside = Boolean(active) && active !== element && element.contains(active);
      const id = inside ? active.getAttribute("data-focus") : null;
      const selection = inside ? readSelection(active) : null;
      const wanted = focusAfter;
      focusAfter = null;
      patch();
      if (wanted) {
        const next = wanted.map(findFocusable).find((node) => node && !node.disabled);
        if (next) {
          next.focus({ preventScroll: true });
          return;
        }
      }
      if (!inside || activeElement() === active || element.contains(active)) return;
      const next = id ? findFocusable(id) : null;
      if (!next) return;
      next.focus({ preventScroll: true });
      if (selection && typeof next.setSelectionRange === "function") {
        try {
          next.setSelectionRange(selection.start, selection.end);
        } catch (error) {
          // champ sans sélection de texte
        }
      }
    }

    // Valeur recopiée en place, sauf dans le champ où l'on tape.
    function setValue(node, value) {
      if (node && node !== activeElement() && node.value !== value) node.value = value;
    }

    function setText(node, value) {
      if (node && node.textContent !== value) node.textContent = value;
    }

    // --- Écritures ---

    // Frappe : réglage retouché sans redessin, exemples tout de suite, aperçu différé (150 ms).
    function typing(mutate) {
      actions.patchConfig(mutate);
      syncExamples();
      updateExample();
      actions.schedulePreview();
    }

    // Clic (case, liste) : réglage remplacé, recalcul immédiat.
    function applyNow(mutate) {
      const next = clone(s.config);
      mutate(next);
      actions.setConfig(next);
    }

    function move(ids, next) {
      focusAfter = ids;
      actions.setConfig(next);
    }

    function cardTitle(label) {
      return el("div", { className: "sdp-section-header" }, el("h4", { text: label }));
    }

    function inline(label, input, after) {
      return el("label", { className: "sdp-inline" }, label, input, after || null);
    }

    // La frappe garde un entier positif borné (le champ n'est pas réécrit pendant la frappe) ; en
    // quittant le champ, il montre la valeur gardée (« 99999999 » → « 50 », « 3000.5 » → « 3000 »).
    function numberInput(id, title, onValue, max) {
      return el("input", {
        type: "number", className: "sdp-num", min: "0", max: max === undefined ? undefined : String(max), step: "1",
        title, "data-focus": id,
        oninput: (event) => onValue(h.readWholeNumber(event.target.value, max)),
        onchange: (event) => {
          const shown = String(h.readWholeNumber(event.target.value, max));
          if (event.target.value !== shown) event.target.value = shown;
        },
      });
    }

    // --- Carte 1 : « Nom des documents » ---

    const chipSize = (value) => Math.max(3, String(value ?? "").length + 1);

    function buildChip(segment, i, count) {
      const id = (name) => `segment:${i}:${name}`;
      let input = null;
      if (segment.kind === "text") {
        input = el("input", {
          type: "text", className: "sdp-chip-input", value: segment.value ?? "", size: chipSize(segment.value),
          "aria-label": `Texte de l'élément ${i + 1}`, "data-focus": id("text"), autocomplete: "off",
          oninput: (event) => {
            event.target.size = chipSize(event.target.value);
            typing((config) => { config.segments[i].value = event.target.value; });
          },
        });
        nameRefs.texts[i] = input;
      }
      const button = (label, title, name, onClick, disabled) => {
        const node = mini(label, title, onClick, disabled);
        node.setAttribute("data-focus", id(name));
        return node;
      };
      return el("span", {
        className: `sdp-chip${input ? " sdp-chip-text" : ""}`,
        ondragover: (event) => event.preventDefault(),
        ondrop: (event) => {
          event.preventDefault();
          const raw = event.dataTransfer.getData(DRAG_TYPE);
          if (raw !== "") actions.setConfig(h.moveSegment(s.config, Number(raw), i));
        },
      },
      el("span", {
        className: "sdp-grip", text: "⋮⋮", title: "Glisser pour déplacer", draggable: true, "aria-hidden": "true",
        ondragstart: (event) => event.dataTransfer.setData(DRAG_TYPE, String(i)),
      }),
      input || el("span", { className: "sdp-chip-label", text: SEGMENT_LABELS[segment.kind] || segment.kind }),
      button("◂", "Déplacer à gauche", "left", () => move([`segment:${i - 1}:left`, `segment:${i - 1}:right`], h.moveSegment(s.config, i, i - 1)), i === 0),
      button("▸", "Déplacer à droite", "right", () => move([`segment:${i + 1}:right`, `segment:${i + 1}:left`], h.moveSegment(s.config, i, i + 1)), i === count - 1),
      button("✕", "Retirer cet élément", "remove", () => move([`segment:${Math.min(i, count - 2)}:remove`, "segment-add"], h.removeSegment(s.config, i))));
    }

    function textSetting(label, key, title) {
      const input = el("input", {
        type: "text", className: "sdp-short", size: 2, title, "data-focus": key, "aria-label": label, autocomplete: "off",
        oninput: (event) => typing((config) => { config[key] = event.target.value; }),
      });
      return { input, label: inline(label, input) };
    }

    function buildNameCard() {
      const segments = s.config.segments || [];
      nameRefs.texts = [];
      const chips = segments.map((segment, i) => buildChip(segment, i, segments.length));
      const add = el("select", {
        className: "sdp-add-segment", "aria-label": "Ajouter un élément au nom", "data-focus": "segment-add",
        onchange: (event) => {
          const kind = event.target.value;
          if (!kind) return;
          event.target.value = "";
          const count = (s.config.segments || []).length;
          move(kind === "text" ? [`segment:${count}:text`] : ["segment-add"], h.addSegment(s.config, kind));
        },
      }, el("option", { value: "", text: "+ Ajouter un élément" }), SEGMENT_CHOICES.map((kind) => el("option", { value: kind, text: SEGMENT_LABELS[kind] })));
      add.value = "";
      const separator = textSetting("séparateur", "separator", "Placé entre les éléments du nom");
      const empty = textSetting("si vide", "empty", "Mis à la place d'un élément vide (zone ou niveau absent…)");
      nameRefs.separator = separator.input;
      nameRefs.empty = empty.input;
      nameRefs.example = el("code", { className: "sdp-example-value" });
      cards.name.node.replaceChildren(
        cardTitle("Nom des documents"),
        el("div", { className: "sdp-segments" }, chips, add),
        el("div", { className: "sdp-row-line" }, separator.label, empty.label),
        el("div", { className: "sdp-name-example" }, el("span", { className: "sdp-example-label", text: "Exemple" }), nameRefs.example));
    }

    function syncNameCard() {
      (s.config.segments || []).forEach((segment, i) => {
        const input = nameRefs.texts[i];
        if (!input) return;
        setValue(input, String(segment.value ?? ""));
        input.size = chipSize(input.value);
      });
      setValue(nameRefs.separator, String(s.config.separator ?? "-"));
      setValue(nameRefs.empty, String(s.config.empty ?? "-"));
    }

    // Nom d'exemple : première ligne cochée de l'aperçu (sinon la première), sinon premier type coché
    // sans zone ni niveau.
    function updateExample() {
      if (!nameRefs.example || !s.config) return;
      const rows = s.rows || [];
      const sample = rows.find((row) => row.selected) || rows[0];
      const types = s.config.types || [];
      const firstType = types.find((type) => type.selected) || types[0];
      setText(nameRefs.example, sample
        ? formatDocumentName(s.config, { zone: sample.zone, level: sample.level, type: sample.type, number: sample.number })
        : formatDocumentName(s.config, { zone: "", level: "", type: firstType ? firstType.type : "", number: "" }));
    }

    // --- Carte 2 : « Zones et niveaux » ---

    function buildMap(title, listName) {
      const list = s.config[listName] || [];
      mapRefs[listName] = [];
      const items = list.map((entry, i) => {
        const id = (name) => `${listName}:${i}:${name}`;
        const input = el("input", {
          type: "text", className: "sdp-code", size: 7, "aria-label": `Code de ${entry.name}`, "data-focus": id("code"), autocomplete: "off",
          oninput: (event) => typing((config) => { config[listName][i].code = event.target.value; }),
        });
        mapRefs[listName][i] = input;
        const button = (label, title2, name, to, ids) => {
          const node = mini(label, title2, () => move(ids, h.moveEntry(s.config, listName, i, to)), to < 0 || to >= list.length);
          node.setAttribute("data-focus", id(name));
          return node;
        };
        return el("li", { className: "sdp-map-item" },
          el("span", { className: "sdp-map-name", text: entry.name, title: entry.name }),
          el("span", { className: "sdp-arrow", text: "→", "aria-hidden": "true" }),
          input,
          button("↑", "Monter", "up", i - 1, [`${listName}:${i - 1}:up`, `${listName}:${i - 1}:down`]),
          button("↓", "Descendre", "down", i + 1, [`${listName}:${i + 1}:down`, `${listName}:${i + 1}:up`]));
      });
      const slot = el("div", { className: "sdp-map-add" });
      mapRefs.slots[listName === "zones" ? "zone" : "storey"] = slot;
      return el("div", { className: `sdp-map sdp-map-${listName}` },
        el("div", { className: "sdp-map-title", text: title }),
        items.length ? el("ol", { className: "sdp-map-list" }, items)
          : el("div", { className: "sdp-empty", text: listName === "zones" ? "Aucune zone." : "Aucun niveau." }),
        slot);
    }

    function buildMapCard() {
      mapRefs.commands.zone = commandLink("+ Ajouter une zone", "sdp-add-zone", "map:add-zone", () => openForm("zone"));
      mapRefs.commands.storey = commandLink("+ Ajouter un étage", "sdp-add-storey", "map:add-storey", () => openForm("storey"));
      mapRefs.note = el("p", { className: "sdp-map-note", role: "status", hidden: true });
      mapRefs.shown = {};
      cards.map.node.replaceChildren(
        cardTitle("Zones et niveaux"),
        el("p", { className: "sdp-hint sdp-order-hint", text: ORDER_HINT }),
        el("div", { className: "sdp-maps" }, buildMap("Zones", "zones"), buildMap("Niveaux", "levels")),
        mapRefs.note);
      renderSlots();
    }

    function syncMapCard() {
      ["zones", "levels"].forEach((listName) => {
        (s.config[listName] || []).forEach((entry, i) => setValue(mapRefs[listName][i], String(entry.code ?? "")));
      });
      syncCommands();
      if (!storeyRefs) return;
      // Relecture (zones du projet changées) : la liste des zones du formulaire suit, cases gardées.
      if (zonesSignature() !== storeyRefs.zones) buildStoreyRows();
      syncStorey();
    }

    // --- « + Ajouter une zone », « + Ajouter un étage » ---

    // Saisie ouverte (une à la fois) : { kind: "zone", name } ou { kind: "storey", name, wanted
    // (zoneKey à cocher), added (nouvelles zones { zoneKey, label, raw }), newZone, error, info }.
    // pending : une écriture lancée d'ici est en cours.
    let form = null;
    let pending = false;
    let zoneRefs = null;
    let storeyRefs = null;

    // Commande : un lien (pas un <button>, comme « Continuer vers Documents → »), grisé avec sa
    // raison en info-bulle quand la création est impossible.
    function commandLink(label, className, focusId, onActivate) {
      const enabled = (node) => node.getAttribute("aria-disabled") !== "true";
      const node = el("span", {
        className: `sdp-link sdp-map-command ${className}`, role: "button", tabindex: "0", text: label, "data-focus": focusId,
        onclick: () => { if (enabled(node)) onActivate(); },
        onkeydown: (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          if (enabled(node)) onActivate();
        },
      });
      return node;
    }

    // Raison qui grise une commande, calculée par la fenêtre (s.mapCommands : zone, floor, note,
    // busy) ; null tant qu'elle ne l'a pas dite.
    function commandReason(kind) {
      return s.mapCommands ? String(s.mapCommands[kind === "zone" ? "zone" : "floor"] || "") : null;
    }

    // Une autre écriture de la fenêtre est en cours (documents, réglage) : passagère, la saisie
    // ouverte reste mais ne peut pas écrire.
    const otherWrite = () => Boolean(s.mapCommands && s.mapCommands.busy);

    // Commandes grisées ou non, message sous la carte ; une saisie dont la commande n'est plus
    // permise (lecture seule…) se ferme, sauf pendant une écriture passagère.
    function syncCommands() {
      const closing = form && !pending && ((commandReason(form.kind) !== "" && !otherWrite()) || (form.kind === "storey" && !s.floorForm));
      if (closing) closeForm(false);
      syncZoneForm();
      ["zone", "storey"].forEach((kind) => {
        const node = mapRefs.commands[kind];
        if (!node) return;
        const reason = commandReason(kind);
        const off = reason !== "" || pending;
        node.setAttribute("aria-disabled", off ? "true" : "false");
        node.classList.toggle("sdp-link-disabled", off);
        if (node.title !== (reason || "")) node.title = reason || "";
      });
      const note = String((s.mapCommands && s.mapCommands.note) || "");
      if (mapRefs.note) {
        setText(mapRefs.note, note);
        mapRefs.note.hidden = !note;
      }
    }

    // Sous chaque liste : la commande, ou sa saisie si elle est ouverte. Un emplacement qui montre
    // déjà la commande n'est pas retouché (elle garderait sinon mal son focus).
    function renderSlots() {
      renderZoneSlot();
      renderStoreySlot();
    }

    function showInSlot(kind, shown, node) {
      if (!mapRefs.slots[kind] || (shown === "command" && mapRefs.shown[kind] === "command")) return;
      mapRefs.shown[kind] = shown;
      mapRefs.slots[kind].replaceChildren(node);
    }

    // Échap dans une saisie : elle se ferme, pas la fenêtre (comme « + étage » de l'onglet Documents).
    function escapeCloses(event) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (!pending) closeForm(true);
    }

    function openForm(kind) {
      if (pending || commandReason(kind) !== "") return;
      if (kind === "storey" && !s.floorForm) return;
      // Comme « Ajouter un étage… » du Planning Projet : le nom proposé (« Nouvel étage »…) n'est
      // qu'une indication grisée (placeholder), le champ part vide et « Créer l'étage » attend un nom.
      form = kind === "zone"
        ? { kind, name: "" }
        : { kind, name: "", wanted: new Set(), added: [], newZone: "", error: "", info: false };
      renderSlots();
      syncCommands();
      (kind === "zone" ? zoneRefs.input : storeyRefs.name).focus();
    }

    function closeForm(focusCommand) {
      if (!form) return;
      const kind = form.kind;
      form = null;
      renderSlots();
      syncCommands();
      if (focusCommand && mapRefs.commands[kind]) mapRefs.commands[kind].focus();
    }

    // « + Ajouter une zone » : « Nom de la zone » + « Ajouter » (Entrée aussi) ; ✕ ou Échap referme.
    function renderZoneSlot() {
      if (!form || form.kind !== "zone") {
        zoneRefs = null;
        showInSlot("zone", "command", mapRefs.commands.zone);
        return;
      }
      const input = el("input", {
        type: "text", className: "sdp-map-input sdp-zone-name", value: form.name, size: 18, placeholder: "Nom de la zone",
        "aria-label": "Nom de la zone", "data-focus": "zone-form:name", autocomplete: "off",
        oninput: (event) => { form.name = event.target.value; },
        onkeydown: (event) => {
          if (event.key !== "Enter" || event.isComposing) return;
          event.preventDefault();
          submitZone();
        },
      });
      const submit = el("button", {
        type: "button", className: "sdp-form-btn sdp-form-btn-create sdp-zone-submit", text: "Ajouter",
        title: "Créer cette zone dans le planning", "data-focus": "zone-form:submit", onclick: () => submitZone(),
      });
      const cancel = mini("✕", "Annuler", () => { if (!pending) closeForm(true); });
      cancel.setAttribute("data-focus", "zone-form:cancel");
      zoneRefs = { input, submit, cancel };
      syncZoneForm();
      showInSlot("zone", "form", el("div", { className: "sdp-map-form sdp-zone-form", onkeydown: escapeCloses }, input, submit, cancel));
    }

    // « Ajouter » grisé pendant toute écriture ; ✕ pendant la sienne, comme « Annuler » de l'étage.
    function syncZoneForm() {
      if (!zoneRefs) return;
      zoneRefs.submit.disabled = pending || otherWrite();
      zoneRefs.cancel.disabled = pending;
    }

    async function submitZone() {
      if (pending || otherWrite() || !zoneRefs) return;
      const name = zoneRefs.input.value;
      if (!text(name)) {
        zoneRefs.input.focus();
        return;
      }
      pending = true;
      syncCommands();
      let created = false;
      try {
        created = Boolean(await actions.createZone(name));
      } finally {
        pending = false;
      }
      // La carte a pu être reconstruite pendant l'écriture (zone ajoutée) : zoneRefs est l'actuel.
      syncCommands();
      if (!zoneRefs || !created) return;
      form.name = "";
      zoneRefs.input.value = "";
      zoneRefs.input.focus();
    }

    // « + Ajouter un étage » : la fenêtre « Ajouter un étage… » du Planning Projet, dans la carte. Les
    // zones, les noms pris et les règles viennent de s.floorForm (describeFloorForm) ; la vue ne fait
    // que les montrer et rendre le nom et les zones choisis à actions.createFloor.
    function storeyZones() {
      const known = (s.floorForm && s.floorForm.zones) || [];
      const keys = new Set(known.map((zone) => zone.zoneKey));
      return [
        ...known.map((zone) => ({ zoneKey: zone.zoneKey, label: zone.label, isNew: false })),
        ...form.added.filter((zone) => !keys.has(zone.zoneKey)).map((zone) => ({ ...zone, isNew: true })),
      ];
    }

    function zonesSignature() {
      return JSON.stringify(storeyZones().map((zone) => [zone.zoneKey, zone.label, zone.isNew]));
    }

    // Une zone : case, nom, mention (« déjà présent », masquée tant que le nom est libre, ou « nouvelle »).
    function storeyRow(zone) {
      const input = el("input", {
        type: "checkbox", className: "sdp-storey-check", value: zone.zoneKey, "data-focus": `storey-form:zone:${zone.zoneKey}`,
        onchange: (event) => {
          if (event.target.checked) form.wanted.add(zone.zoneKey);
          else form.wanted.delete(zone.zoneKey);
          form.error = "";
          syncStorey();
        },
      });
      const note = el("span", { className: `sdp-storey-note${zone.isNew ? " sdp-storey-note-new" : ""}`, text: zone.isNew ? NEW_NOTE : TAKEN_NOTE, hidden: !zone.isNew });
      const node = el("label", { className: "sdp-check sdp-storey-zone" },
        input, el("span", { className: "sdp-storey-zone-name", text: zone.label, title: zone.label }), note);
      return { ...zone, node, input, note };
    }

    function buildStoreyRows() {
      const rows = storeyZones().map(storeyRow);
      storeyRefs.rows = rows;
      storeyRefs.zones = zonesSignature();
      storeyRefs.list.replaceChildren(...(rows.length ? rows.map((row) => row.node) : [el("span", { className: "sdp-empty", text: "Aucune zone." })]));
    }

    function renderStoreySlot() {
      if (!form || form.kind !== "storey") {
        storeyRefs = null;
        showInSlot("storey", "command", mapRefs.commands.storey);
        return;
      }
      const onEnter = (action) => (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        action();
      };
      const r = {};
      r.name = el("input", {
        type: "text", className: "sdp-map-input sdp-storey-name", id: "sdp-storey-name", value: form.name,
        placeholder: (s.floorForm && s.floorForm.defaultName) || "", "data-focus": "storey-form:name", autocomplete: "off",
        oninput: (event) => {
          form.name = event.target.value;
          form.error = "";
          syncStorey();
        },
        onkeydown: onEnter(() => submitStorey()),
      });
      r.list = el("div", { className: "sdp-storey-zones", role: "group", "aria-label": "Zones" });
      // Entrée dans « Nouvelle zone » ajoute la zone, jamais l'étage.
      r.newZone = el("input", {
        type: "text", className: "sdp-map-input sdp-storey-new-zone", id: "sdp-storey-new-zone", value: form.newZone,
        "data-focus": "storey-form:new-zone", autocomplete: "off",
        oninput: (event) => {
          form.newZone = event.target.value;
          form.error = "";
          syncStorey();
        },
        onkeydown: onEnter(() => addStoreyZone()),
      });
      r.addZone = el("button", {
        type: "button", className: "sdp-form-btn sdp-storey-add-zone", text: "Ajouter la zone", "data-focus": "storey-form:add-zone",
        onclick: () => addStoreyZone(),
      });
      r.message = el("p", { className: "sdp-storey-message", role: "status" });
      r.cancel = el("button", {
        type: "button", className: "sdp-form-btn sdp-form-btn-cancel sdp-storey-cancel", text: "Annuler", "data-focus": "storey-form:cancel",
        onclick: () => { if (!pending) closeForm(true); },
      });
      r.submit = el("button", {
        type: "button", className: "sdp-form-btn sdp-form-btn-create sdp-storey-submit", text: CREATE_STOREY_LABEL, "data-focus": "storey-form:submit",
        onclick: () => submitStorey(),
      });
      storeyRefs = r;
      buildStoreyRows();
      showInSlot("storey", "form", el("div", { className: "sdp-map-form sdp-storey-form", role: "group", "aria-label": "Ajouter un étage", onkeydown: escapeCloses },
        el("div", { className: "sdp-map-title", text: "Ajouter un étage" }),
        el("label", { className: "sdp-storey-label", htmlFor: "sdp-storey-name", text: "Nom de l'étage" }),
        r.name,
        el("div", { className: "sdp-storey-label", text: "Zones" }),
        r.list,
        el("label", { className: "sdp-storey-label", htmlFor: "sdp-storey-new-zone", text: "Nouvelle zone" }),
        el("div", { className: "sdp-storey-new" }, r.newZone, r.addZone),
        r.message,
        el("div", { className: "sdp-form-actions" }, r.cancel, r.submit)));
      syncStorey();
    }

    // Le choix du moment : zones grisées d'après le nom saisi (zonesWithFloorName), zones cochées,
    // nouvelles zones (noms tels que saisis) et la validation du Planning Projet.
    function storeyChoice() {
      const describe = s.floorForm;
      const name = storeyRefs.name.value;
      const taken = describe ? describe.takenZones(name) : new Set();
      const chosen = storeyRefs.rows.filter((row) => (row.isNew || !taken.has(row.zoneKey)) && form.wanted.has(row.zoneKey));
      const zoneKeys = chosen.filter((row) => !row.isNew).map((row) => row.zoneKey);
      const newZones = chosen.filter((row) => row.isNew).map((row) => row.raw);
      const check = describe ? describe.validate(name, zoneKeys, newZones) : { ok: false, error: "" };
      return { name, taken, zoneKeys, newZones, check: check || { ok: false, error: "" } };
    }

    // Comme refresh() du Planning Projet : une zone grisée est décochée et se recoche d'elle-même si
    // le nom change ; « Créer l'étage » grisé avec la raison de la validation, affichée aussi sous
    // les zones quand aucun autre message n'y est.
    function syncStorey() {
      if (!storeyRefs) return;
      const r = storeyRefs;
      const { taken, check } = storeyChoice();
      r.rows.forEach((row) => {
        const isTaken = !row.isNew && taken.has(row.zoneKey);
        row.input.disabled = isTaken;
        row.input.checked = !isTaken && form.wanted.has(row.zoneKey);
        row.note.hidden = !row.isNew && !isTaken;
        row.node.classList.toggle("sdp-storey-zone-taken", isTaken);
      });
      setText(r.submit, pending ? CREATING_LABEL : CREATE_STOREY_LABEL);
      // Autre écriture en cours : grisé, sa raison en info-bulle (la ligne garde celle de la validation).
      r.submit.disabled = pending || otherWrite() || !check.ok;
      const reason = !pending && !check.ok ? String(check.error || "") : "";
      const title = pending ? "" : otherWrite() ? commandReason("storey") : reason;
      if (r.submit.title !== title) r.submit.title = title;
      r.addZone.disabled = pending;
      r.cancel.disabled = pending;
      const shown = form.error ? { kind: form.info ? "info" : "error", text: form.error } : reason ? { kind: "hint", text: reason } : null;
      r.message.className = `sdp-storey-message${shown ? ` sdp-storey-message-${shown.kind}` : ""}`;
      setText(r.message, shown ? shown.text : "");
      r.message.hidden = !shown;
    }

    // « Ajouter la zone » : une zone du projet est simplement cochée (avec le motif si elle ne peut
    // l'être) ; un nom neuf donne une ligne cochée « nouvelle » ; un refus garde la saisie.
    function addStoreyZone() {
      if (!storeyRefs || !s.floorForm || pending) return;
      const r = storeyRefs;
      const raw = r.newZone.value;
      const result = s.floorForm.checkZoneName(raw) || { ok: false, error: "" };
      form.info = false;
      if (!result.ok) {
        form.error = String(result.error || "");
        syncStorey();
        return;
      }
      form.error = "";
      let row = r.rows.find((entry) => entry.zoneKey === result.zoneKey);
      if (!row) {
        form.added.push({ zoneKey: result.zoneKey, label: result.label, raw });
        row = storeyRow({ zoneKey: result.zoneKey, label: result.label, raw, isNew: true });
        if (!r.rows.length) r.list.replaceChildren();
        r.rows.push(row);
        r.list.append(row.node);
        r.zones = zonesSignature();
      }
      form.wanted.add(row.zoneKey);
      r.newZone.value = "";
      form.newZone = "";
      syncStorey();
      if (row.isNew) return;
      if (row.input.disabled) {
        form.error = `La zone « ${row.label} » a déjà l'étage « ${text(r.name.value)} ».`;
      } else {
        form.error = `La zone « ${row.label} » existe déjà : elle est cochée.`;
        form.info = true;
      }
      syncStorey();
    }

    // « Créer l'étage » (Entrée dans le nom aussi) : « Création en cours… » le temps de l'écriture,
    // un second clic est ignoré ; créé → formulaire fermé ; refusé → il reste (message de la fenêtre).
    async function submitStorey() {
      if (pending || otherWrite() || !storeyRefs || !s.floorForm) return;
      const { name, zoneKeys, newZones, check } = storeyChoice();
      if (!check.ok) {
        form.error = String(check.error || "");
        form.info = false;
        syncStorey();
        return;
      }
      pending = true;
      syncCommands();
      syncStorey();
      let created = false;
      try {
        created = Boolean(await actions.createFloor({ name, zoneKeys, newZones }));
      } finally {
        pending = false;
      }
      if (created && form && form.kind === "storey") {
        closeForm(true);
        return;
      }
      syncCommands();
      syncStorey();
    }

    // --- Carte 3 : « Types de document » ---

    // Tâches proposées : celles du planning, plus la tâche réglée si le planning ne l'a pas.
    function taskOptions(typeConfig) {
      const patterns = [...(s.patterns || [])];
      if (typeConfig.task && !patterns.some((pattern) => foldText(pattern) === foldText(typeConfig.task))) patterns.unshift(typeConfig.task);
      return patterns;
    }

    // Structure d'une carte de type : ce qui ne se recopie pas en place (options des listes).
    function typeSignature(typeConfig) {
      return JSON.stringify([typeConfig.type, taskOptions(typeConfig), s.emitters || []]);
    }

    function section(title, ...content) {
      return el("div", { className: "sdp-type-section" }, el("div", { className: "sdp-type-section-title", text: title }),
        el("div", { className: "sdp-type-section-body" }, content));
    }

    // « + Ajouter une donnée d'entrée » sous la liste d'un type : lien, ou champ « Nom de la donnée
    // d'entrée » + « Ajouter » (Entrée aussi) ; Échap ferme le champ seulement. La saisie vit dans
    // emitterDrafts : elle survit à la reconstruction de la carte (liste des émetteurs changée).
    const emittersLocked = () => Boolean(s.mapCommands && s.mapCommands.readOnly);

    function closeEmitterField(entry, focusLink) {
      emitterDrafts.delete(entry.key);
      renderEmitterAdd(entry);
      if (focusLink) entry.refs.addLink.focus();
    }

    function submitEmitter(entry, i) {
      const r = entry.refs;
      if (emittersLocked() || !r.addInput) return;
      if (!text(r.addInput.value)) {
        r.addInput.focus();
        return;
      }
      emitterDrafts.set(entry.key, "");
      actions.addEmitter(i, r.addInput.value);
      // La carte est reconstruite si la liste a changé : le champ à jour est celui de l'entrée courante.
      const current = typeEntries[i] || entry;
      if (current.refs.addInput) {
        setValue(current.refs.addInput, "");
        current.refs.addInput.focus();
      }
    }

    function renderEmitterAdd(entry) {
      const r = entry.refs;
      const i = entry.index;
      if (!emitterDrafts.has(entry.key)) {
        r.addInput = null;
        r.addButton = null;
        r.addSlot.replaceChildren(r.addLink);
        return;
      }
      r.addInput = el("input", {
        type: "text", className: "sdp-map-input sdp-emitter-name", value: emitterDrafts.get(entry.key), size: 22,
        placeholder: "Nom de la donnée d'entrée", "aria-label": "Nom de la donnée d'entrée",
        "data-focus": `type:${i}:emitter-name`, autocomplete: "off",
        oninput: (event) => { emitterDrafts.set(entry.key, event.target.value); },
        onkeydown: (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeEmitterField(entry, true);
            return;
          }
          if (event.key !== "Enter" || event.isComposing) return;
          event.preventDefault();
          submitEmitter(entry, i);
        },
      });
      r.addButton = el("button", {
        type: "button", className: "sdp-form-btn sdp-form-btn-create sdp-emitter-submit", text: "Ajouter",
        title: "Ajouter cette donnée d'entrée à la liste", "data-focus": `type:${i}:emitter-add`, onclick: () => submitEmitter(entry, i),
      });
      r.addSlot.replaceChildren(el("div", { className: "sdp-map-form sdp-emitter-form" }, r.addInput, r.addButton));
      syncEmitterAdd(entry);
    }

    function syncEmitterAdd(entry) {
      const r = entry.refs;
      const locked = emittersLocked();
      if (locked && emitterDrafts.has(entry.key)) {
        emitterDrafts.delete(entry.key);
        renderEmitterAdd(entry);
      }
      r.addLink.setAttribute("aria-disabled", locked ? "true" : "false");
      r.addLink.classList.toggle("sdp-link-disabled", locked);
      const reason = locked ? String(s.mapCommands.zone || "Lecture seule : création impossible.") : "";
      if (r.addLink.title !== reason) r.addLink.title = reason;
      if (r.addInput) r.addInput.disabled = locked;
      if (r.addButton) r.addButton.disabled = locked;
    }

    function buildType(i) {
      const typeConfig = s.config.types[i];
      const key = foldText(typeConfig.type);
      const id = (name) => `type:${i}:${name}`;
      const update = (mutate) => typing((config) => mutate(config.types[i]));
      const r = {};
      r.selected = el("input", {
        type: "checkbox", className: "sdp-type-default", "data-focus": id("selected"),
        "aria-label": `À créer par défaut : ${typeConfig.type}`,
        onchange: (event) => applyNow((config) => { config.types[i].selected = event.target.checked; }),
      });
      r.code = el("input", {
        type: "text", className: "sdp-code sdp-type-code", size: 6, "aria-label": `Code du type ${typeConfig.type}`, "data-focus": id("code"), autocomplete: "off",
        oninput: (event) => update((type) => { type.code = event.target.value; }),
      });
      r.start = numberInput(id("start"), "N° du 1er niveau de la 1re zone", (v) => update((type) => { type.start = v; }));
      r.levelStep = numberInput(id("levelStep"), "Ajouté au N° à chaque niveau, dans l'ordre des niveaux", (v) => update((type) => { type.levelStep = v; }));
      r.zoneStep = numberInput(id("zoneStep"), "Ajouté au N° à chaque zone, dans l'ordre des zones", (v) => update((type) => { type.zoneStep = v; }));
      r.digits = numberInput(id("digits"), "Nombre de chiffres minimal du N°", (v) => update((type) => { type.digits = v; }), h.MAX_CODE_LENGTH);
      r.example = el("div", { className: "sdp-type-example" });
      r.exampleText = null;
      r.task = el("select", {
        className: "sdp-task-pattern", "aria-label": `Tâche du planning : ${typeConfig.type}`, "data-focus": id("task"),
        onchange: (event) => {
          // Autre tâche suivie : les indices saisis ligne par ligne pour ce type sont oubliés (R12).
          actions.clearTypeIndices(s.config.types[i].type);
          applyNow((config) => { config.types[i].task = event.target.value; });
        },
      }, el("option", { value: "", text: "aucune" }), taskOptions(typeConfig).map((pattern) => el("option", { value: pattern, text: pattern })));
      r.indices = el("input", {
        type: "text", className: "sdp-indices", size: 10, "aria-label": `Indices de ${typeConfig.type}, un par cycle`, "data-focus": id("indices"), autocomplete: "off",
        oninput: (event) => {
          actions.clearTypeIndices(s.config.types[i].type);
          update((type) => { type.indices = h.parseIndices(event.target.value); });
        },
        onchange: (event) => { event.target.value = (s.config.types[i].indices || []).join(" "); },
      });
      const emitters = s.emitters || [];
      r.checks = emitters.map((name, k) => el("input", {
        type: "checkbox", className: "sdp-emitter-check", "data-focus": id(`emitter-${k}`),
        "aria-label": `${name} — données d'entrée de ${typeConfig.type}`,
        onchange: () => applyNow((config) => { config.types[i].emitters = emitters.filter((_, n) => r.checks[n].checked); }),
      }));
      r.count = el("span", { className: "sdp-emitter-count" });
      r.names = el("span", { className: "sdp-emitter-names" });
      r.summary = el("summary", { className: "sdp-emitters-summary" }, r.count, r.names);
      r.details = el("details", {
        className: "sdp-emitters",
        ontoggle: () => { if (r.details.open) openEmitters.add(key); else openEmitters.delete(key); },
      }, r.summary, el("div", { className: "sdp-emitter-list" }, emitters.length
        ? emitters.map((name, k) => el("label", { className: "sdp-check sdp-emitter" }, r.checks[k], name))
        : el("span", { className: "sdp-empty", text: "Aucun émetteur." })));
      if (openEmitters.has(key)) r.details.open = true;
      r.addSlot = el("div", { className: "sdp-emitter-add" });
      r.addLink = commandLink("+ Ajouter une donnée d'entrée", "sdp-add-emitter", id("add-emitter"), () => {
        if (emittersLocked()) return;
        emitterDrafts.set(key, "");
        openEmitters.add(key);
        r.details.open = true;
        renderEmitterAdd(entry);
        entry.refs.addInput.focus();
      });
      r.addInput = null;
      r.addButton = null;
      r.details.append(r.addSlot);
      const node = el("div", { className: "sdp-type", "data-type": key },
        el("div", { className: "sdp-type-head" },
          el("span", { className: "sdp-type-name", text: typeConfig.type, title: typeConfig.type }),
          inline("code", r.code),
          el("label", { className: "sdp-check sdp-type-default-label" }, r.selected, "à créer par défaut")),
        section("Numérotation",
          el("div", { className: "sdp-row-line" },
            inline("départ", r.start), inline("+ par niveau", r.levelStep), inline("+ par zone", r.zoneStep), inline("chiffres min.", r.digits)),
          r.example),
        section("Planning",
          el("div", { className: "sdp-row-line" },
            inline("tâche du planning", r.task), inline("indices", r.indices), el("span", { className: "sdp-hint", text: INDICES_HINT }))),
        section("Données d'entrée", r.details));
      const entry = { key, node, refs: r, signature: typeSignature(typeConfig), index: i };
      renderEmitterAdd(entry);
      syncType(entry, typeConfig);
      return entry;
    }

    function syncExample(entry, typeConfig) {
      const examples = numberingExamples(s.config, typeConfig);
      const value = numberingExampleText(examples);
      if (value === entry.refs.exampleText) return;
      entry.refs.exampleText = value;
      // Les exemples séparés par un « · » plus discret que celui entre niveau et zone.
      entry.refs.example.replaceChildren(...(examples.length ? [el("span", { className: "sdp-example-prefix", text: "Exemple : " }), ...examples.flatMap((example, k) => [
        k ? el("span", { className: "sdp-example-sep", text: " · " }) : null,
        el("span", { className: "sdp-example-item", text: exampleItem(example) }),
      ]).filter(Boolean)] : []));
    }

    function syncType(entry, typeConfig) {
      const r = entry.refs;
      r.selected.checked = Boolean(typeConfig.selected);
      entry.node.classList.toggle("sdp-type-off", !typeConfig.selected);
      setValue(r.code, String(typeConfig.code ?? ""));
      setValue(r.start, String(typeConfig.start ?? 0));
      setValue(r.levelStep, String(typeConfig.levelStep ?? 0));
      setValue(r.zoneStep, String(typeConfig.zoneStep ?? 0));
      setValue(r.digits, String(typeConfig.digits ?? 0));
      setValue(r.task, typeConfig.task || "");
      setValue(r.indices, (typeConfig.indices || []).join(" "));
      const chosen = new Set(typeConfig.emitters || []);
      const emitters = s.emitters || [];
      r.checks.forEach((check, k) => { check.checked = chosen.has(emitters[k]); });
      const names = emitters.filter((name) => chosen.has(name));
      setText(r.count, plural(names.length, "sélectionnée", "sélectionnées"));
      setText(r.names, names.length ? ` — ${names.join(", ")}` : "");
      r.summary.title = names.join("\n");
      syncEmitterAdd(entry);
      syncExample(entry, typeConfig);
    }

    function syncExamples() {
      const types = (s.config && s.config.types) || [];
      typeEntries.forEach((entry, i) => { if (types[i]) syncExample(entry, types[i]); });
    }

    function buildTypesCard() {
      typeEntries = (s.config.types || []).map((_, i) => buildType(i));
      cards.types.node.replaceChildren(
        cardTitle("Types de document"),
        typeEntries.length ? el("div", { className: "sdp-types" }, typeEntries.map((entry) => entry.node))
          : el("div", { className: "sdp-empty", text: "Aucun type." }));
    }

    function patchTypes() {
      (s.config.types || []).forEach((typeConfig, i) => {
        const entry = typeEntries[i];
        if (entry.signature === typeSignature(typeConfig)) {
          syncType(entry, typeConfig);
          return;
        }
        const next = buildType(i);
        if (entry.node.parentNode) entry.node.replaceWith(next.node);
        typeEntries[i] = next;
      });
    }

    // --- Mise à jour ---

    function patchAll() {
      const config = s.config;
      const nameSignature = JSON.stringify((config.segments || []).map((segment) => segment.kind));
      if (nameSignature !== cards.name.signature) {
        cards.name.signature = nameSignature;
        buildNameCard();
      }
      syncNameCard();
      const mapSignature = JSON.stringify([(config.zones || []).map((zone) => zone.name), (config.levels || []).map((level) => level.name)]);
      if (mapSignature !== cards.map.signature) {
        cards.map.signature = mapSignature;
        buildMapCard();
      }
      syncMapCard();
      const typesSignature = JSON.stringify((config.types || []).map((type) => type.type));
      if (typesSignature !== cards.types.signature) {
        cards.types.signature = typesSignature;
        buildTypesCard();
      } else {
        patchTypes();
      }
    }

    function update() {
      if (!s.config) return;
      withFocus(patchAll);
      updateExample();
    }

    function render() {
      Object.values(cards).forEach((card) => { card.signature = null; });
      typeEntries = [];
      update();
    }

    return { element, render, update, updateExample };
  }

  return {
    createSettingsView,
    numberingExamples,
    numberingExampleText,
  };
});
