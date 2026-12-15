// Navigation dans « Previsionnel - Pointage » : ce qui tourne a chaque image d'un
// defilement, et le redessin de la frise quand on atteint le bord des mois
// dessines. Chaque optimisation est comparee a l'ancien calcul.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

import {
  countPlanningTasksOverlappingRange,
  getPlanningTasksOverlappingRange,
} from "../assets/js/services/projectService.js";
import { getMonthBounds } from "../assets/js/utils/monthSegments.js";

const timelineSource = fs.readFileSync(
  new URL("../assets/js/ui/chargeTimeline.js", import.meta.url),
  "utf8"
);
const mainSource = fs.readFileSync(new URL("../assets/js/main.js", import.meta.url), "utf8");

function extractBlock(source, header) {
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

function mountTimeline(names, extra = {}) {
  const context = vm.createContext({ ...extra });
  vm.runInContext(
    [
      "const planningTaskCountsByTasks = new WeakMap();",
      "const openChargePlanOverlays = new Set();",
      ...names.map((header) => extractBlock(timelineSource, header).replace(/^export /, "")),
      `globalThis.__api = { ${names.map((h) => h.match(/function (\w+)/)[1]).join(", ")} };`,
    ].join("\n\n"),
    context
  );
  return context.__api;
}

// Cases demi-journees de 24 mois, comme buildVisibleSlots.
function buildHalfDaySlots() {
  const slots = [];
  for (let day = 0; day < 730; day += 1) {
    const date = new Date(2025, 9, 1 + day);
    [[0, 12], [12, 24]].forEach(([fromHour, toHour]) => {
      slots.push({
        slotIndex: slots.length,
        startAt: new Date(date.getFullYear(), date.getMonth(), date.getDate(), fromHour),
        endAt: new Date(date.getFullYear(), date.getMonth(), date.getDate(), toHour),
      });
    });
  }
  return slots;
}

// L'ancien calcul : parcours de toutes les cases.
function linearSlotRange(startAt, endAt, visibleSlots) {
  let firstSlot = null;
  let lastSlot = null;
  for (const slot of visibleSlots) {
    if (startAt < slot.endAt && endAt > slot.startAt) {
      if (!firstSlot) firstSlot = slot;
      lastSlot = slot;
    }
  }
  return firstSlot && lastSlot ? { firstSlot, lastSlot } : null;
}

test("getVisibleSlotRange (dichotomie) donne les memes cases que le parcours complet", () => {
  const { getVisibleSlotRange } = mountTimeline(["function getVisibleSlotRange(startAt, endAt, visibleSlots) {"]);
  const slots = buildHalfDaySlots();
  const ranges = [];
  // Chaque mois de la frise, plus des mois avant et apres.
  for (let month = -3; month < 28; month += 1) {
    const key = `${2025 + Math.floor((9 + month) / 12)}-${String(((9 + month) % 12 + 12) % 12 + 1).padStart(2, "0")}`;
    const bounds = getMonthBounds(key);
    if (bounds) ranges.push([bounds.startAt, bounds.endAt]);
  }
  // Bords exacts, demi-journees et plages vides.
  ranges.push([slots[0].startAt, slots[0].endAt]);
  ranges.push([slots.at(-1).startAt, slots.at(-1).endAt]);
  ranges.push([slots[10].endAt, slots[10].endAt]);
  ranges.push([new Date(2020, 0, 1), new Date(2030, 0, 1)]);
  ranges.push([slots[40].startAt, slots[40].startAt]);
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 300; i += 1) {
    const a = new Date(2025, 6, 1).getTime() + random() * 900 * 86400000;
    const b = a + random() * 120 * 86400000;
    ranges.push([new Date(a), new Date(b)]);
  }

  ranges.forEach(([startAt, endAt]) => {
    const expected = linearSlotRange(startAt, endAt, slots);
    const actual = getVisibleSlotRange(startAt, endAt, slots);
    assert.equal(actual?.firstSlot ?? null, expected?.firstSlot ?? null, `${startAt} -> ${endAt}`);
    assert.equal(actual?.lastSlot ?? null, expected?.lastSlot ?? null, `${startAt} -> ${endAt}`);
  });
  assert.equal(getVisibleSlotRange(new Date(), new Date(), []), null, "aucune case");
});

function buildTasks(count) {
  const tasks = [];
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i += 1) {
    const start = new Date(2025, 8, 1 + Math.floor(random() * 700), Math.floor(random() * 23));
    const end = new Date(start.getTime() + random() * 40 * 86400000);
    tasks.push({ id: i, startAt: start, endAt: i % 17 === 0 ? null : end, deadlineAt: end });
  }
  return tasks;
}

test("countPlanningTasksOverlappingRange compte comme la liste triee d'avant", () => {
  const tasks = buildTasks(400);
  for (let month = 0; month < 26; month += 1) {
    const startAt = new Date(2025, 8 + month, 1);
    const endAt = new Date(2025, 9 + month, 0, 23, 59, 59);
    assert.equal(
      countPlanningTasksOverlappingRange(tasks, startAt, endAt),
      getPlanningTasksOverlappingRange(tasks, startAt, endAt).length
    );
  }
  assert.equal(countPlanningTasksOverlappingRange(tasks, null, null), 0);
});

test("le compte de taches se fait une fois par mois et par liste de taches", () => {
  let counted = 0;
  const { countPlanningTasksInMonth } = mountTimeline(
    ["function countPlanningTasksInMonth(planningTasks, monthKey, bounds) {"],
    {
      countPlanningTasksOverlappingRange: (tasks, startAt, endAt) => {
        counted += 1;
        return countPlanningTasksOverlappingRange(tasks, startAt, endAt);
      },
    }
  );
  const tasks = buildTasks(300);
  const bounds = getMonthBounds("2026-03");
  const expected = countPlanningTasksOverlappingRange(tasks, bounds.startAt, bounds.endAt);
  // 14 personnes sur le meme mois : un seul comptage.
  for (let worker = 0; worker < 14; worker += 1) {
    assert.equal(countPlanningTasksInMonth(tasks, "2026-03", bounds), expected);
  }
  assert.equal(counted, 1);
  // Donnees rechargees : nouvelle liste, nouveau compte.
  countPlanningTasksInMonth([...tasks], "2026-03", bounds);
  assert.equal(counted, 2);
  assert.equal(countPlanningTasksInMonth([], "2026-03", bounds), 0);
});

test("l'index de surcharge n'est recalcule qu'avec les donnees, pas a chaque redessin", () => {
  let built = 0;
  const context = vm.createContext({
    buildMonthOverloadIndex: (input) => {
      built += 1;
      return { input };
    },
  });
  vm.runInContext(
    [
      "const overloadIndexByProject = new WeakMap();",
      extractBlock(timelineSource, "export function getProjectOverloadIndex(project, timelineOptions) {").replace(/^export /, ""),
      "globalThis.__index = getProjectOverloadIndex;",
    ].join("\n\n"),
    context
  );
  const columns = { name: "Name" };
  const rows = [{ id: 1 }];
  const project = { workers: [{ name: "Alice", segments: [{ monthKey: "2026-03" }] }] };
  const options = { allTimeSegmentRows: rows, timeSegmentColumns: columns, segmentsField: "segments" };

  const first = context.__index(project, options);
  // Zoom, bord des mois dessines, calendrier : memes donnees.
  context.__index(project, { ...options });
  context.__index(project, { ...options });
  assert.equal(built, 1);
  assert.equal(context.__index(project, options), first);
  assert.equal(first.input.entries.length, 1);

  // Mise a jour locale ou rechargement : nouvel objet projet.
  context.__index({ ...project }, options);
  assert.equal(built, 2);
  // Table TimeSegment relue : nouveau tableau.
  context.__index(project, { ...options, allTimeSegmentRows: [...rows] });
  assert.equal(built, 3);
  // Barres reelles au lieu des previsionnelles : autre champ.
  context.__index(project, { ...options, allTimeSegmentRows: [...rows], segmentsField: "realSegments" });
  assert.equal(built, 4);
});

// --- menus de la frise et defilement ------------------------------------------

function fakeOverlay() {
  const writes = [];
  const element = {
    hidden: true,
    isConnected: true,
    dataset: {},
    attributes: {},
    style: new Proxy({}, { set: (target, key, value) => { writes.push(key); target[key] = value; return true; } }),
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ width: 100, height: 50 }),
    setAttribute(name, value) { writes.push(`@${name}`); this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; },
  };
  return { element, writes };
}

function mountOverlays() {
  const menu = fakeOverlay();
  const popover = fakeOverlay();
  const trigger = fakeOverlay();
  trigger.element.attributes["aria-expanded"] = "false";
  class FakeElement {}
  class FakeButton extends FakeElement {}
  Object.setPrototypeOf(menu.element, FakeElement.prototype);
  Object.setPrototypeOf(popover.element, FakeElement.prototype);
  Object.setPrototypeOf(trigger.element, FakeButton.prototype);
  const board = {
    querySelector: (selector) => ({
      ".charge-plan-context-menu": menu.element,
      ".charge-plan-date-popover": popover.element,
      ".charge-plan-date-trigger": trigger.element,
    })[selector] || null,
  };
  const api = mountTimeline(
    [
      "export function hasOpenChargePlanOverlay() {",
      "export function hideChargePlanContextMenu(boardEl) {",
      "export function showChargePlanContextMenu(boardEl, { clientX, clientY, segmentId }) {",
      "export function hideChargePlanDatePicker(boardEl) {",
    ],
    {
      HTMLElement: FakeElement,
      HTMLButtonElement: FakeButton,
      window: { innerWidth: 1000, innerHeight: 800 },
    }
  );
  return { api, board, menu, popover, trigger };
}

test("menu ferme : le refermer ne cherche ni ne reecrit rien", () => {
  const { api, board, menu, popover, trigger } = mountOverlays();
  assert.equal(api.hasOpenChargePlanOverlay(), false);
  api.hideChargePlanContextMenu(board);
  api.hideChargePlanDatePicker(board);
  assert.deepEqual(menu.writes, [], "aucune ecriture de style sur un menu deja ferme");
  assert.deepEqual(popover.writes, []);
  assert.deepEqual(trigger.writes, [], "aria-expanded deja a false : pas reecrit");
});

test("menu ouvert : il est signale, puis bien referme et remis a zero", () => {
  const { api, board, menu } = mountOverlays();
  api.showChargePlanContextMenu(board, { clientX: 10, clientY: 20, segmentId: 5 });
  assert.equal(menu.element.hidden, false);
  assert.equal(api.hasOpenChargePlanOverlay(), true);

  menu.writes.length = 0;
  api.hideChargePlanContextMenu(board);
  assert.equal(menu.element.hidden, true);
  assert.equal(menu.element.dataset.segmentId, undefined);
  assert.ok(menu.writes.includes("left") && menu.writes.includes("top"), "position remise a zero");
  assert.equal(api.hasOpenChargePlanOverlay(), false);
});

test("un menu retire de la page par un redessin ne compte plus comme ouvert", () => {
  const { api, board, menu } = mountOverlays();
  api.showChargePlanContextMenu(board, { clientX: 10, clientY: 20, segmentId: 5 });
  menu.element.isConnected = false;
  assert.equal(api.hasOpenChargePlanOverlay(), false);
});

test("le defilement ne referme les menus que si l'un d'eux est ouvert", () => {
  const listener = mainSource.match(
    /window\.addEventListener\(\s*"scroll",\s*\(\) => \{([\s\S]*?)\},\s*true\s*\)/
  );
  assert.ok(listener, "ecouteur de defilement introuvable");
  const body = listener[1];
  const guard = body.indexOf("if (!hasOpenChargePlanOverlay()) return;");
  assert.ok(guard >= 0, "garde absente");
  assert.ok(guard < body.indexOf("closeChargePlanContextMenu()"), "la garde passe avant la fermeture");
});

test("la date affichee pendant le defilement est formatee comme avant", () => {
  const context = vm.createContext({});
  vm.runInContext(
    [
      extractBlock(mainSource, "const CHARGE_PLAN_DATE_LABEL_FORMAT = new Intl.DateTimeFormat(\"fr-FR\", {").replace(/\}$/, "});"),
      extractBlock(mainSource, "function formatChargePlanDateLabel(dateValue) {"),
      "globalThis.__format = formatChargePlanDateLabel;",
    ].join("\n"),
    context
  );
  ["2026-01-05", "2026-12-31", "2027-02-28"].forEach((value) => {
    const expected = new Date(`${value}T12:00:00`).toLocaleDateString("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    assert.equal(context.__format(value), expected);
  });
  assert.equal(context.__format("pas une date"), "pas une date");
});
