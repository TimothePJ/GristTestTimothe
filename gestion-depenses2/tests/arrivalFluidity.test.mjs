// Arrivee sur le widget : alerte des retards seulement a l'arrivee et au
// changement de projet, animation des graphiques gardee, absences lues dans le lot
// parallele, bibliotheques CDN figees.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const mainSource = fs.readFileSync(new URL("../assets/js/main.js", import.meta.url), "utf8");
const indexSource = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");

function extractFunction(name) {
  const start = mainSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} introuvable dans main.js`);
  let depth = 0;
  for (let index = mainSource.indexOf(") {", start) + 2; index < mainSource.length; index += 1) {
    if (mainSource[index] === "{") depth += 1;
    else if (mainSource[index] === "}" && --depth === 0) return mainSource.slice(start, index + 1);
  }
  throw new Error(`fin de ${name} introuvable`);
}

// Texte complet de chaque appel `addEventListener("<evenement>", ...)`.
function extractListenerCalls(source, eventName) {
  const calls = [];
  const marker = `addEventListener("${eventName}"`;
  let start = source.indexOf(marker);
  while (start !== -1) {
    let depth = 0;
    let index = source.indexOf("(", start);
    for (; index < source.length; index += 1) {
      if (source[index] === "(") depth += 1;
      else if (source[index] === ")" && --depth === 0) break;
    }
    calls.push(source.slice(start, index + 1));
    start = source.indexOf(marker, index);
  }
  return calls;
}

// --- 1. Alerte des retards ---------------------------------------------------

test("revenir sur le widget depuis une autre fenetre ne rouvre pas l'alerte", () => {
  const focusCalls = extractListenerCalls(mainSource, "focus");
  const pageshowCalls = extractListenerCalls(mainSource, "pageshow");
  assert.ok(focusCalls.length > 0, "le focus reste ecoute (reconciliation du projet)");
  [...focusCalls, ...pageshowCalls].forEach((call) => {
    assert.doesNotMatch(call, /PlanningAlerts/, call);
    assert.match(call, /reconcileProjectOnWidgetActivation\(\)/, "le projet reste reconcilie");
  });
  assert.doesNotMatch(mainSource, /schedulePlanningAlertsPopupOnWidgetActivation/);
  assert.doesNotMatch(mainSource, /PLANNING_ALERTS_ACTIVATION_COOLDOWN_MS/);
});

test("seule l'attente de la premiere visibilite ecoute visibilitychange pour l'alerte", () => {
  const visibilityCalls = extractListenerCalls(mainSource, "visibilitychange");
  const helper = extractFunction("schedulePlanningAlertsPopupOnFirstVisibility");
  visibilityCalls.forEach((call) => {
    assert.ok(helper.includes(call), `ecoute hors de l'attente d'arrivee : ${call}`);
  });
});

function mountFirstVisibility(initialState) {
  const listeners = new Set();
  const fakeDocument = {
    visibilityState: initialState,
    addEventListener(type, listener) {
      if (type === "visibilitychange") listeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === "visibilitychange") listeners.delete(listener);
    },
  };
  const calls = { arrival: 0 };
  const fn = new Function(
    "document",
    "schedulePlanningAlertsPopupOnArrival",
    `${extractFunction("schedulePlanningAlertsPopupOnFirstVisibility")}
     return schedulePlanningAlertsPopupOnFirstVisibility;`
  )(fakeDocument, () => {
    calls.arrival += 1;
  });
  return {
    calls,
    listeners,
    run: fn,
    setVisibility(state) {
      fakeDocument.visibilityState = state;
      [...listeners].forEach((listener) => listener());
    },
  };
}

test("arrivee sur un widget visible : l'alerte est programmee tout de suite, une fois", () => {
  const h = mountFirstVisibility("visible");
  h.run();
  assert.equal(h.calls.arrival, 1);
  assert.equal(h.listeners.size, 0, "aucune ecoute laissee derriere");
});

test("arrivee dans un onglet cache : l'alerte attend que le widget soit montre, une seule fois", () => {
  const h = mountFirstVisibility("hidden");
  h.run();
  assert.equal(h.calls.arrival, 0, "rien tant que le widget est cache");
  h.setVisibility("hidden");
  assert.equal(h.calls.arrival, 0);
  h.setVisibility("visible");
  assert.equal(h.calls.arrival, 1, "affichee quand le widget devient visible");
  h.setVisibility("hidden");
  h.setVisibility("visible");
  assert.equal(h.calls.arrival, 1, "pas a chaque retour : l'ecoute est retiree");
  assert.equal(h.listeners.size, 0);
});

test("bootstrap programme l'alerte d'arrivee apres le premier chargement", () => {
  const bootstrap = extractFunction("bootstrap");
  const loadIndex = bootstrap.indexOf("await initProjectDropdown();");
  const alertIndex = bootstrap.indexOf("schedulePlanningAlertsPopupOnFirstVisibility();");
  assert.notEqual(loadIndex, -1);
  assert.ok(alertIndex > loadIndex, "l'alerte suit le chargement des donnees");
});

test("un changement de projet rouvre toujours l'alerte", () => {
  assert.match(
    extractFunction("handleProjectSelectionChange"),
    /schedulePlanningAlertsPopupOnArrival\(\);/
  );
});

// --- 2. Animation des graphiques gardee --------------------------------------

// Demande de l'utilisateur (2026-12-14) : l'animation de Chart.js rend le site
// propre et interactif, elle reste. Le rendu cible (targetedRefresh) evite de
// la rejouer sur un graphique dont les donnees n'ont pas change.
test("les graphiques gardent l'animation de Chart.js", () => {
  assert.doesNotMatch(mainSource, /disableChartAnimations/);
  assert.doesNotMatch(mainSource, /defaults\.animation\s*=\s*false/);
  assert.doesNotMatch(mainSource, /animation\s*:\s*false/);
});

// --- 4. Absences lues avec les autres tables --------------------------------

function tableFromRows(rows) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return Object.fromEntries(keys.map((key) => [key, rows.map((row) => row[key])]));
}

test("la table d'absences ne retarde plus les autres lectures", async () => {
  const previousWindow = globalThis.window;
  const previousServiceContext = globalThis.GristServiceContext;
  const requested = [];
  let releaseTimeOut;
  const timeOutReady = new Promise((resolve) => {
    releaseTimeOut = resolve;
  });
  const timeOutTable = tableFromRows([
    { id: 1, Owner: "Alice Martin", Start_Date: 1767225600, Type: "RTT" },
  ]);
  globalThis.GristServiceContext = { getService: () => "Structure" };
  globalThis.window = {
    grist: {
      docApi: {
        async fetchTable(tableName) {
          requested.push(tableName);
          if (tableName === "Time-Out") {
            await timeOutReady;
            return timeOutTable;
          }
          return { id: [] };
        },
      },
    },
  };

  try {
    const url = new URL("../assets/js/services/gristService.js", import.meta.url);
    url.searchParams.set("test", "time-out-parallel");
    const service = await import(url.href);
    const loading = service.fetchProjectDataTables();
    for (let turn = 0; turn < 5; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    ["Budget", "ProjectTeam", "TimeSegment", "TimeReal", "Team", "T_Avancement", "Service"]
      .forEach((tableName) => {
        assert.ok(
          requested.includes(tableName),
          `${tableName} lue sans attendre Time-Out (lues : ${requested.join(", ")})`
        );
      });

    releaseTimeOut();
    const data = await loading;
    assert.equal(data.timeOutRows.length, 1, "les absences arrivent quand meme");
    assert.equal(data.timeOutRows[0].Owner, "Alice Martin");
  } finally {
    releaseTimeOut();
    globalThis.window = previousWindow;
    globalThis.GristServiceContext = previousServiceContext;
  }
});

// --- 5. Bibliotheques CDN figees --------------------------------------------

test("Chart.js et son extension sont figees a une version, avec empreinte d'integrite", () => {
  const scripts = [...indexSource.matchAll(/<script\b[^>]*\bsrc="https:\/\/cdn\.jsdelivr\.net\/[^"]*"[^>]*>/g)]
    .map((match) => match[0]);
  const chartTag = scripts.find((tag) => /\/npm\/chart\.js@/.test(tag));
  const labelsTag = scripts.find((tag) => /\/npm\/chartjs-plugin-datalabels@/.test(tag));

  [chartTag, labelsTag].forEach((tag) => {
    assert.ok(tag, "script CDN introuvable ou sans version");
    assert.match(tag, /@\d+\.\d+\.\d+\//, `version exacte attendue : ${tag}`);
    assert.match(tag, /integrity="sha384-[A-Za-z0-9+/=]{64}"/, `empreinte attendue : ${tag}`);
    assert.match(tag, /crossorigin="anonymous"/, `crossorigin attendu : ${tag}`);
  });
  assert.equal(scripts.length, 2, "aucun autre script jsDelivr non fige");
});
