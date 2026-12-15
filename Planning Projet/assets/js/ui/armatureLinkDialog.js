// Fenêtre « Lier armatures » du planning Structure : zone par zone, chaque armature du projet
// et son coffrage, choisi dans une liste. « Lier automatiquement » remplit les armatures sans
// coffrage d'après les noms (armatureLinkModel) ; un lien existant n'est jamais changé par la
// proposition, seulement à la main. « Lier automatiquement » est une bascule : actif (bleu)
// tant que des propositions sont en place dans la zone affichée, un second clic les retire.
// CTRL + clic, ou CTRL + glisser la souris clic gauche enfoncé, sélectionne plusieurs lignes : le
// coffrage choisi dans la liste de l'une d'elles s'applique à toutes. Une zone peut être choisie : seule elle est montrée, et
// « Lier automatiquement » / « Annuler les changements » ne touchent qu'elle. Rien n'est écrit
// avant « Enregistrer » : tous les changements en attente partent alors ensemble, puis la
// fenêtre relit Grist. Ses dépendances sont injectées (éléments, lecture, écriture, droits,
// nom du projet, zone du bandeau) : doublures en test.
import {
  buildArmatureLinkModel,
  proposeLinks,
} from "../services/armatureLinkModel.js";

const TITLE = "Lier armatures et coffrages";
const MESSAGES = Object.freeze({
  noProject: "Choisissez d'abord un projet.",
  loading: "Chargement…",
  readFailed: "Les armatures et les coffrages n'ont pas pu être lus. Fermez la fenêtre puis rouvrez-la.",
  noArmature: "Aucune armature dans ce projet.",
  hint: "« Lier automatiquement » propose un coffrage pour chaque armature qui n'en a pas ; les liens déjà faits ne changent pas. CTRL + clic (ou CTRL + glisser) sur plusieurs lignes : le coffrage choisi dans l'une s'applique à toutes. Puis « Enregistrer ».",
  withdrawn: "Propositions automatiques retirées.",
  autoOn: "Proposer un coffrage aux armatures qui n'en ont pas",
  autoOff: "Retirer les propositions automatiques de cette zone",
  locked: "Activez « Editer » pour modifier les liens.",
  projectChanged: "Le projet a changé depuis l'ouverture de cette fenêtre : fermez-la puis rouvrez-la.",
  saving: "Enregistrement…",
  writeFailed: "L'enregistrement dans Grist a échoué. Réessayez.",
  reloadFailed: "Les liens sont enregistrés, mais la fenêtre n'a pas pu être relue : fermez-la puis rouvrez-la.",
  noProposal: "Aucune proposition : les noms des armatures sans coffrage ne permettent pas de trouver le leur. Choisissez-le dans la liste.",
  nothingToPropose: "Toutes les armatures ont déjà un coffrage.",
  none: "— Aucun coffrage —",
  allZones: "Toutes les zones",
  linked: "Lié",
  free: "Sans coffrage",
  changed: "Modifié",
  proposed: "Proposé",
  unlink: "Le lien sera retiré.",
});

function toText(value) {
  return value == null ? "" : String(value).trim();
}

function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count > 1 ? pluralForm : singular}`;
}

function createElement(doc, tag, className, text) {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

// L'élément portant la classe, à partir de la cible d'un évènement (un nœud de texte n'a pas
// de closest : on part de son parent).
function closestOf(target, className) {
  const element = typeof target?.closest === "function" ? target : target?.parentElement;
  return element?.closest?.(`.${className}`) || null;
}

function idOf(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function createArmatureLinkDialog({
  dialog,
  title,
  status,
  body,
  autoButton,
  resetButton,
  filter,
  zoneSelect = null,
  summary,
  saveButton,
  closeButton,
}, {
  loadRows,
  applyLinks = async () => ({ ok: false, error: MESSAGES.writeFailed }),
  onSaved = async () => {},
  getProjectName = () => "",
  getEditState = () => ({ editable: false, message: "" }),
  getInitialZone = () => "",
  confirmDiscard = () => true,
  doc = document,
} = {}) {
  // Jeton de lecture : une réponse arrivée après une fermeture ou une réouverture est ignorée.
  let loadToken = 0;
  let openedProject = "";
  let model = null;
  let editable = false;
  let busy = false;
  // Choix en attente : armature → coffrage (null : aucun), seulement ceux qui changent le lien.
  const choices = new Map();
  // Choix venus de « Lier automatiquement » (raison), et raisons des armatures restées seules.
  const proposed = new Map();
  const misses = new Map();
  // Éléments d'une ligne, par armature.
  let rowElements = new Map();
  let zoneElements = [];
  // Zone choisie (clé de zone du modèle), null : toutes les zones.
  let zoneKey = null;
  // Armatures sélectionnées (CTRL + clic, CTRL + glisser).
  const selection = new Set();
  // CTRL + glisser en cours : ajoute ou retire (selon la ligne de départ) les lignes survolées.
  let dragSelect = null;
  // Le clic qui suit le relâchement d'un CTRL + glisser est ignoré : la ligne de départ a déjà
  // basculé à l'appui.
  let swallowClick = false;

  function setStatus(text, tone = "info") {
    status.textContent = text;
    status.hidden = !text;
    if (tone === "error") status.classList.add("is-error");
    else status.classList.remove("is-error");
  }

  function currentChoice(armature) {
    return choices.has(armature.id) ? choices.get(armature.id) : armature.linkedFormworkId;
  }

  // Des propositions automatiques sont-elles en place dans la zone affichée ?
  function autoActive() {
    return [...proposed.keys()].some(inZone);
  }

  function updateControls() {
    const canWrite = Boolean(model) && editable && !busy;
    autoButton.disabled = !canWrite;
    const active = autoActive();
    autoButton.setAttribute("aria-pressed", active ? "true" : "false");
    if (active) autoButton.classList.add("is-active");
    else autoButton.classList.remove("is-active");
    autoButton.title = active ? MESSAGES.autoOff : MESSAGES.autoOn;
    resetButton.disabled = busy || !choices.size;
    saveButton.disabled = !canWrite || !choices.size;
    rowElements.forEach(({ select }) => {
      select.disabled = !canWrite;
    });
    updateSummary();
  }

  // Pied de la fenêtre : les changements en attente, puis la sélection. La sélection s'annonce
  // ici plutôt qu'en haut : un message qui change de hauteur au-dessus du tableau le ferait
  // bouger sous la souris pendant un CTRL + glisser.
  function updateSummary() {
    const count = choices.size;
    const outside = [...choices.keys()].filter((armatureId) => !inZone(armatureId)).length;
    let text = count ? `${plural(count, "changement")} à enregistrer` : "Aucun changement";
    if (outside && outside === count) text += ", hors de cette zone";
    else if (outside) text += `, dont ${outside} hors de cette zone`;
    if (selection.size > 1) {
      text += ` · ${selection.size} armatures sélectionnées : choisissez le coffrage dans la liste de l'une d'elles.`;
    }
    summary.textContent = text;
  }

  // L'armature est-elle dans la zone choisie (toujours vrai sans zone choisie) ?
  function inZone(armatureId) {
    if (zoneKey == null) return true;
    return model?.armatures.get(armatureId)?.zoneKey === zoneKey;
  }

  // Liste des zones : « Toutes les zones », puis chaque zone qui a des armatures. La valeur d'une
  // zone est préfixée : la clé de « Sans zone » est vide, comme celle de « Toutes les zones ».
  function fillZoneSelect() {
    if (!zoneSelect) return;
    const options = [createElement(doc, "option", "", MESSAGES.allZones)];
    options[0].value = "";
    (model?.zones || []).forEach((zone) => {
      if (!zone.armatures.length) return;
      const option = createElement(doc, "option", "", zone.label);
      option.value = `zone:${zone.key}`;
      options.push(option);
    });
    zoneSelect.replaceChildren(...options);
    zoneSelect.value = zoneKey == null ? "" : `zone:${zoneKey}`;
  }

  // Une zone existe-t-elle (avec des armatures) sous cette clé ?
  function hasZone(key) {
    return (model?.zones || []).some((zone) => zone.key === key && zone.armatures.length);
  }

  // L'état d'une ligne : lié, sans coffrage (et pourquoi), proposé, modifié ; et ce que
  // l'enregistrement fera de plus (ligne MS Project retirée, changement de zone, lien retiré).
  function updateRow(armatureId) {
    const elements = rowElements.get(armatureId);
    const armature = model?.armatures.get(armatureId);
    if (!elements || !armature) return;
    const choice = currentChoice(armature);
    const changed = choices.has(armatureId);
    const proposal = proposed.get(armatureId);
    let state;
    let tone;
    if (changed && proposal && proposal.formworkId === choice) {
      state = `${MESSAGES.proposed} · ${proposal.reason}`;
      tone = "is-proposed";
    } else if (changed) {
      state = MESSAGES.changed;
      tone = "is-changed";
    } else if (choice != null) {
      state = MESSAGES.linked;
      tone = "is-linked";
    } else {
      const reason = misses.get(armatureId);
      state = reason ? `${MESSAGES.free} · ${reason}` : MESSAGES.free;
      tone = "is-free";
    }
    elements.row.classList.remove("is-proposed", "is-changed", "is-linked", "is-free");
    elements.row.classList.add(tone);
    elements.stateText.textContent = state;

    let warning = "";
    if (changed && choice == null) {
      warning = MESSAGES.unlink;
    } else if (changed) {
      const formwork = model.formworks.get(choice);
      if (formwork && formwork.zoneKey !== armature.zoneKey) {
        warning = `L'armature passera dans la zone ${formwork.zoneLabel}.`;
      } else if (formwork?.msLine) {
        warning = `La ligne MS Project ${formwork.msLine} du coffrage sera retirée : il suivra ses armatures.`;
      }
    }
    elements.warning.textContent = warning;
    elements.warning.hidden = !warning;
    elements.select.value = choice == null ? "" : String(choice);
    applyFilterTo(armatureId);
  }

  function applyFilterTo(armatureId) {
    const elements = rowElements.get(armatureId);
    const armature = model?.armatures.get(armatureId);
    if (!elements || !armature) return;
    elements.row.hidden = Boolean(filter?.checked)
      && armature.linkedFormworkId != null
      && !choices.has(armatureId);
  }

  function applyFilter() {
    rowElements.forEach((_elements, armatureId) => applyFilterTo(armatureId));
    zoneElements.forEach(({ section, key, armatureIds }) => {
      section.hidden = (zoneKey != null && key !== zoneKey)
        || armatureIds.every((id) => rowElements.get(id)?.row.hidden);
    });
  }

  // La liste d'une armature : « aucun coffrage », les coffrages de sa zone, puis ceux des autres
  // zones (choisir l'un d'eux emmène l'armature dans sa zone).
  function buildSelect(zone) {
    const select = createElement(doc, "select", "armature-link-select");
    const none = createElement(doc, "option", "", MESSAGES.none);
    none.value = "";
    select.appendChild(none);
    zone.formworks.forEach((formwork) => {
      const option = createElement(doc, "option", "", formwork.label);
      option.value = String(formwork.id);
      select.appendChild(option);
    });
    model.zones.forEach((other) => {
      if (other === zone || !other.formworks.length) return;
      const group = createElement(doc, "optgroup", "");
      group.label = `Autre zone : ${other.label}`;
      other.formworks.forEach((formwork) => {
        const option = createElement(doc, "option", "", formwork.label);
        option.value = String(formwork.id);
        group.appendChild(option);
      });
      select.appendChild(group);
    });
    return select;
  }

  function render() {
    rowElements = new Map();
    zoneElements = [];
    const sections = [];
    (model?.zones || []).forEach((zone) => {
      if (!zone.armatures.length) return;
      const linkedCount = zone.armatures.filter((armature) => armature.linkedFormworkId != null).length;
      const section = createElement(doc, "section", "armature-link-zone");
      section.appendChild(createElement(
        doc,
        "h4",
        "armature-link-zone-name",
        `${zone.label} · ${plural(zone.armatures.length, "armature")}, ${plural(linkedCount, "liée")}`
      ));
      const table = createElement(doc, "table", "armature-link-table");
      const head = createElement(doc, "thead", "");
      const headRow = createElement(doc, "tr", "");
      ["N°", "Armature", "Coffrage", "État"].forEach((label) => {
        headRow.appendChild(createElement(doc, "th", "", label));
      });
      head.appendChild(headRow);
      table.appendChild(head);
      const tbody = createElement(doc, "tbody", "");
      zone.armatures.forEach((armature) => {
        const row = createElement(doc, "tr", "armature-link-row");
        row.dataset.armatureId = String(armature.id);
        row.appendChild(createElement(doc, "td", "armature-link-number", armature.number));
        row.appendChild(createElement(doc, "td", "armature-link-name", armature.name));
        const choiceCell = createElement(doc, "td", "armature-link-choice");
        const select = buildSelect(zone);
        select.setAttribute("aria-label", `Coffrage de l'armature ${armature.number} ${armature.name}`.trim());
        choiceCell.appendChild(select);
        row.appendChild(choiceCell);
        const stateCell = createElement(doc, "td", "armature-link-state");
        const stateText = createElement(doc, "span", "armature-link-state-text");
        const warning = createElement(doc, "span", "armature-link-warning");
        warning.hidden = true;
        stateCell.appendChild(stateText);
        stateCell.appendChild(warning);
        row.appendChild(stateCell);
        tbody.appendChild(row);
        rowElements.set(armature.id, { row, select, stateText, warning });
      });
      table.appendChild(tbody);
      section.appendChild(table);
      sections.push(section);
      zoneElements.push({ section, key: zone.key, armatureIds: zone.armatures.map((armature) => armature.id) });
    });
    body.replaceChildren(...sections);
    rowElements.forEach((_elements, armatureId) => updateRow(armatureId));
    applyFilter();
    updateControls();
  }

  function clearChoices() {
    choices.clear();
    proposed.clear();
    misses.clear();
  }

  function setChoice(armatureId, formworkId) {
    const armature = model?.armatures.get(armatureId);
    if (!armature) return;
    if (formworkId === armature.linkedFormworkId) choices.delete(armatureId);
    else choices.set(armatureId, formworkId);
    const proposal = proposed.get(armatureId);
    if (proposal && proposal.formworkId !== formworkId) proposed.delete(armatureId);
  }

  // Sélection : surlignage des lignes, et leur nombre dans le pied de la fenêtre.
  function paintSelection() {
    rowElements.forEach(({ row }, armatureId) => {
      if (selection.has(armatureId)) row.classList.add("is-selected");
      else row.classList.remove("is-selected");
    });
    updateSummary();
  }

  function clearSelection() {
    selection.clear();
    dragSelect = null;
    rowElements.forEach(({ row }) => row.classList.remove("is-selected"));
    updateSummary();
  }

  async function load(token) {
    const rows = await loadRows();
    if (token !== loadToken) return false;
    model = buildArmatureLinkModel(Array.isArray(rows) ? rows : [], { projectName: openedProject });
    clearChoices();
    clearSelection();
    if (zoneKey != null && !hasZone(zoneKey)) zoneKey = null;
    fillZoneSelect();
    render();
    return true;
  }

  function idleStatus() {
    if (!model?.armatures.size) return setStatus(MESSAGES.noArmature);
    if (!editable) return setStatus(toText(getEditState()?.message) || MESSAGES.locked);
    return setStatus(MESSAGES.hint);
  }

  async function open() {
    loadToken += 1;
    const token = loadToken;
    openedProject = toText(getProjectName());
    title.textContent = openedProject ? `${TITLE} — ${openedProject}` : TITLE;
    model = null;
    busy = false;
    clearChoices();
    clearSelection();
    rowElements = new Map();
    zoneElements = [];
    body.replaceChildren();
    // La zone du bandeau, si le projet en a une de ce nom ; sinon toutes les zones.
    const initialZone = toText(getInitialZone()).toLocaleLowerCase("fr");
    zoneKey = initialZone || null;
    zoneSelect?.replaceChildren();
    editable = Boolean(getEditState()?.editable);
    if (!dialog.open && typeof dialog.showModal === "function") dialog.showModal();
    updateControls();
    if (!openedProject) {
      setStatus(MESSAGES.noProject);
      return;
    }
    setStatus(MESSAGES.loading);
    try {
      if (!(await load(token))) return;
    } catch (error) {
      if (token !== loadToken) return;
      console.error("Lecture des armatures et des coffrages impossible :", error);
      setStatus(MESSAGES.readFailed, "error");
      return;
    }
    idleStatus();
  }

  function proposeAll() {
    if (!model || !editable || busy) return;
    const result = proposeLinks(model);
    let count = 0;
    result.proposals.forEach((proposal, armatureId) => {
      // Un choix déjà fait à la main n'est pas remplacé ; une autre zone que celle choisie non plus.
      if (choices.has(armatureId) || !inZone(armatureId)) return;
      choices.set(armatureId, proposal.formworkId);
      proposed.set(armatureId, proposal);
      count += 1;
    });
    let left = 0;
    [...misses.keys()].filter(inZone).forEach((armatureId) => misses.delete(armatureId));
    result.misses.forEach((reason, armatureId) => {
      if (choices.has(armatureId) || !inZone(armatureId)) return;
      misses.set(armatureId, reason);
      left += 1;
    });
    rowElements.forEach((_elements, armatureId) => updateRow(armatureId));
    applyFilter();
    updateControls();
    if (!count && !left) setStatus(MESSAGES.nothingToPropose);
    else if (!count) setStatus(MESSAGES.noProposal);
    else {
      const proposedText = `${plural(count, "coffrage")} ${count > 1 ? "proposés" : "proposé"}.`;
      const leftText = left
        ? ` ${plural(left, "armature")} ${left > 1 ? "restent" : "reste"} sans coffrage : la raison est indiquée sur sa ligne.`
        : "";
      setStatus(`${proposedText}${leftText}`);
    }
  }

  // Second clic sur « Lier automatiquement » : les propositions de la zone affichée sont retirées ;
  // un choix fait ensuite à la main (même sur une ligne proposée) est gardé.
  function withdrawProposals() {
    [...proposed].forEach(([armatureId, proposal]) => {
      if (!inZone(armatureId)) return;
      if (choices.get(armatureId) === proposal.formworkId) choices.delete(armatureId);
      proposed.delete(armatureId);
    });
    [...misses.keys()].filter(inZone).forEach((armatureId) => misses.delete(armatureId));
    rowElements.forEach((_elements, armatureId) => updateRow(armatureId));
    applyFilter();
    updateControls();
    setStatus(MESSAGES.withdrawn);
  }

  function toggleAuto() {
    if (!model || !editable || busy) return;
    clearSelection();
    if (autoActive()) withdrawProposals();
    else proposeAll();
  }

  // Annule les choix de la zone choisie (de toutes, sans zone choisie).
  function reset() {
    if (busy) return;
    clearSelection();
    [choices, proposed, misses].forEach((map) => {
      [...map.keys()].filter(inZone).forEach((armatureId) => map.delete(armatureId));
    });
    rowElements.forEach((_elements, armatureId) => updateRow(armatureId));
    applyFilter();
    updateControls();
    idleStatus();
  }

  async function save() {
    if (busy || !model || !choices.size) return;
    if (toText(getProjectName()) !== openedProject) {
      setStatus(MESSAGES.projectChanged, "error");
      return;
    }
    const editState = getEditState();
    editable = Boolean(editState?.editable);
    if (!editable) {
      updateControls();
      setStatus(toText(editState?.message) || MESSAGES.locked, "error");
      return;
    }
    const changes = [...choices].map(([armatureId, formworkId]) => ({ armatureId, formworkId }));
    const token = loadToken;
    busy = true;
    updateControls();
    setStatus(MESSAGES.saving);
    let result;
    try {
      result = await applyLinks(changes);
    } catch (error) {
      console.error("Liens armatures / coffrages impossibles :", error);
      result = { ok: false, error: MESSAGES.writeFailed };
    }
    if (token !== loadToken) return;
    if (!result?.ok) {
      busy = false;
      updateControls();
      setStatus(toText(result?.error) || MESSAGES.writeFailed, "error");
      return;
    }
    // Le planning se recharge de son côté ; la fenêtre relit Grist sans l'attendre.
    Promise.resolve()
      .then(() => onSaved())
      .catch((error) => console.error("Planning non rechargé après les liens armatures :", error));
    try {
      if (!(await load(token))) return;
    } catch (error) {
      if (token !== loadToken) return;
      console.error("Relecture des armatures et des coffrages impossible :", error);
      busy = false;
      updateControls();
      setStatus(MESSAGES.reloadFailed, "error");
      return;
    }
    busy = false;
    updateControls();
    setStatus(`${plural(changes.length, "lien")} ${changes.length > 1 ? "enregistrés" : "enregistré"}.`);
  }

  function forceClose() {
    if (dialog.open) dialog.close();
  }

  // Fermer : une écriture en route garde la fenêtre ; des choix non enregistrés demandent
  // confirmation.
  function close() {
    if (busy) return;
    if (choices.size && !confirmDiscard(choices.size)) return;
    forceClose();
  }

  function closeIfStale() {
    if (dialog.open && toText(getProjectName()) !== openedProject) forceClose();
  }

  // Un coffrage choisi dans la liste d'une ligne sélectionnée vaut pour toute la sélection ;
  // ailleurs, pour cette ligne seulement.
  body.addEventListener("change", (event) => {
    const select = event.target;
    if (!select?.classList?.contains("armature-link-select") || busy || !editable) return;
    const row = closestOf(select, "armature-link-row");
    const armatureId = idOf(row?.dataset?.armatureId);
    if (armatureId == null) return;
    const formworkId = idOf(select.value);
    const targets = selection.has(armatureId) && selection.size > 1 ? [...selection] : [armatureId];
    targets.forEach((id) => setChoice(id, formworkId));
    targets.forEach((id) => updateRow(id));
    applyFilter();
    updateControls();
    if (targets.length > 1) {
      clearSelection();
      const label = model.formworks.get(formworkId)?.label;
      setStatus(label
        ? `Coffrage « ${label} » choisi pour ${targets.length} armatures.`
        : `Lien retiré pour ${targets.length} armatures.`);
    }
  });

  // CTRL (ou Cmd) + clic : ajoute la ligne à la sélection ou l'en retire ; clic simple : cette
  // ligne seule (ou plus rien si elle était seule). La liste d'une ligne garde son clic.
  body.addEventListener("click", (event) => {
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    if (busy || !editable || !model) return;
    if (closestOf(event.target, "armature-link-select")) return;
    const row = closestOf(event.target, "armature-link-row");
    const armatureId = idOf(row?.dataset?.armatureId);
    if (armatureId == null) return;
    if (event.ctrlKey || event.metaKey) {
      if (selection.has(armatureId)) selection.delete(armatureId);
      else selection.add(armatureId);
    } else if (selection.size === 1 && selection.has(armatureId)) {
      selection.clear();
    } else {
      selection.clear();
      selection.add(armatureId);
    }
    paintSelection();
  });

  // La ligne d'armature sous la souris (pas sa liste de coffrages).
  function rowIdUnder(target) {
    if (closestOf(target, "armature-link-select")) return null;
    return idOf(closestOf(target, "armature-link-row")?.dataset?.armatureId);
  }

  function applyDrag(armatureId) {
    if (dragSelect.mode === "add") selection.add(armatureId);
    else selection.delete(armatureId);
    paintSelection();
  }

  // CTRL + clic gauche enfoncé sur une ligne : la ligne bascule tout de suite, puis chaque ligne
  // survolée prend le même sort (ajoutée si la ligne de départ ne l'était pas, retirée sinon).
  body.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return;
    if (busy || !editable || !model) return;
    const armatureId = rowIdUnder(event.target);
    if (armatureId == null) return;
    // Ni sélection de texte ni glisser natif pendant le geste.
    event.preventDefault?.();
    dragSelect = { mode: selection.has(armatureId) ? "remove" : "add" };
    swallowClick = false;
    applyDrag(armatureId);
  });

  // Pendant le geste, toute la ligne compte, sa liste comprise : on descend souvent la souris le
  // long de la colonne des coffrages.
  body.addEventListener("mouseover", (event) => {
    if (!dragSelect) return;
    const armatureId = idOf(closestOf(event.target, "armature-link-row")?.dataset?.armatureId);
    if (armatureId != null) applyDrag(armatureId);
  });

  // Relâché n'importe où (même hors de la fenêtre) : le geste est fini. Le clic qui suit est
  // ignoré ; s'il ne vient pas (relâché ailleurs), l'attente tombe à la tâche suivante.
  doc.addEventListener?.("mouseup", () => {
    if (!dragSelect) return;
    dragSelect = null;
    swallowClick = true;
    setTimeout(() => {
      swallowClick = false;
    }, 0);
  });

  autoButton.addEventListener("click", () => toggleAuto());
  resetButton.addEventListener("click", () => reset());
  saveButton.addEventListener("click", () => {
    void save();
  });
  filter?.addEventListener("change", () => {
    clearSelection();
    applyFilter();
  });
  zoneSelect?.addEventListener("change", () => {
    const value = toText(zoneSelect.value);
    zoneKey = value.startsWith("zone:") ? value.slice("zone:".length) : null;
    clearSelection();
    applyFilter();
    updateControls();
  });
  closeButton?.addEventListener("click", () => close());
  // Échap : même règle que le bouton de fermeture.
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", () => {
    loadToken += 1;
    busy = false;
    model = null;
    clearChoices();
    clearSelection();
  });

  return { open, close, forceClose, closeIfStale, isOpen: () => Boolean(dialog.open) };
}
