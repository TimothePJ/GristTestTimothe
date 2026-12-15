// T_Avancement filtree sur l'affaire du projet affiche : la table grossit a
// chaque import BaseDRTO et gestion-depenses2 n'en montre qu'une affaire.
// Gestion-globale, qui additionne plusieurs projets, continue de la lire entiere.
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildAvancementProjectFilter } from "../assets/js/utils/avancementBilling.js";

test("le filtre demande l'affaire en texte ET en nombre (type de colonne inconnu)", () => {
  assert.deepEqual(buildAvancementProjectFilter("252035"), {
    avc_ID_Affaire: ["252035", 252035],
  });
  assert.deepEqual(buildAvancementProjectFilter(" 252035 "), {
    avc_ID_Affaire: ["252035", 252035],
  });
  assert.deepEqual(buildAvancementProjectFilter(252035), {
    avc_ID_Affaire: ["252035", 252035],
  });
});

test("le filtre garde l'ecriture de Projets2 a cote de sa forme normalisee", () => {
  assert.deepEqual(buildAvancementProjectFilter("252035.0"), {
    avc_ID_Affaire: ["252035.0", "252035", 252035],
  });
  assert.deepEqual(buildAvancementProjectFilter("ATP-12"), { avc_ID_Affaire: ["ATP-12"] });
});

test("sans numero de projet, aucun filtre : lecture complete", () => {
  assert.equal(buildAvancementProjectFilter(""), null);
  assert.equal(buildAvancementProjectFilter(null), null);
  assert.equal(buildAvancementProjectFilter(undefined), null);
});

function tableFromRows(rows) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return Object.fromEntries(keys.map((key) => [key, rows.map((row) => row[key])]));
}

const AVANCEMENT_ROWS = [
  { avc_ID_Affaire: 252035, avc_Date: 202509, avc_ID_Service: 13, avc_Montant: 100 },
  { avc_ID_Affaire: 242033, avc_Date: 202509, avc_ID_Service: 13, avc_Montant: 900 },
];

async function mountService(testName, { patched = true, failAvancement = false } = {}) {
  const requests = [];
  globalThis.GristServiceContext = { getService: () => "Structure" };
  const docApi = {
    async fetchTable(tableName, options) {
      requests.push({ tableName, options: options ?? null });
      if (tableName === "T_Avancement") {
        if (failAvancement) throw new Error("REST refuse");
        return tableFromRows(AVANCEMENT_ROWS);
      }
      return { id: [] };
    },
  };
  if (patched) Object.defineProperty(docApi, "__serviceContextPatched", { value: true });
  globalThis.window = { grist: { docApi } };
  const url = new URL("../assets/js/services/gristService.js", import.meta.url);
  url.searchParams.set("test", testName);
  const service = await import(url.href);
  return { service, requests };
}

function restoreGlobals(previous) {
  globalThis.window = previous.window;
  globalThis.GristServiceContext = previous.GristServiceContext;
}

test("gestion-depenses2 lit T_Avancement avec le filtre de son projet", async () => {
  const previous = { window: globalThis.window, GristServiceContext: globalThis.GristServiceContext };
  try {
    const { service, requests } = await mountService("avancement-filter");
    const data = await service.fetchProjectDataTables({ avancementProjectNumber: "252035" });

    const avancementRequests = requests.filter((request) => request.tableName === "T_Avancement");
    assert.equal(avancementRequests.length, 1);
    assert.deepEqual(avancementRequests[0].options, {
      restFilter: { avc_ID_Affaire: ["252035", 252035] },
    });
    assert.equal(data.avancementRows.length, 2, "les lignes rendues sont livrees telles quelles");
  } finally {
    restoreGlobals(previous);
  }
});

test("sans numero de projet (Gestion-globale), T_Avancement est lue entiere comme avant", async () => {
  const previous = { window: globalThis.window, GristServiceContext: globalThis.GristServiceContext };
  try {
    const { service, requests } = await mountService("avancement-full");
    await service.fetchExpenseAppTables();
    const avancementRequests = requests.filter((request) => request.tableName === "T_Avancement");
    assert.equal(avancementRequests.length, 1);
    assert.equal(avancementRequests[0].options, null, "aucune option : table complete");
  } finally {
    restoreGlobals(previous);
  }
});

test("une lecture filtree en echec n'empeche pas le chargement (facturation vide)", async () => {
  const previous = { window: globalThis.window, GristServiceContext: globalThis.GristServiceContext };
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { service } = await mountService("avancement-fail", { failAvancement: true });
    const data = await service.fetchProjectDataTables({ avancementProjectNumber: "252035" });
    assert.deepEqual(data.avancementRows, []);
  } finally {
    console.warn = warn;
    restoreGlobals(previous);
  }
});
