import { installInPlaceGroupOrdering } from "./groupOrder.js";
import { buildRowWindow, indexItemsByGroup, planRowBand, visibleRowRange } from "./rowWindow.js";
import { createSerialSync, syncRowsAndBars } from "./dataSetSync.js";
import { buildPlanningLinkTooltipHtml } from "../services/planningLinks.js";

let timelineInstance = null;
let groupsDataSet = null;
let itemsDataSet = null;
let toolbarListenersBound = false;
let dataAnchorDate = null;
let dataDateRange = null;
let hoverTooltipEl = null;
let hoverTooltipBound = false;
let itemElementsObserver = null;
let debugEventsBound = false;
let dateCellEditHandler = null;
let dateCellEditBound = false;
let activeDateEditor = null;
let outlineToggleHandler = null;
let outlineToggleBound = false;
// Numéro de la section dont la flèche vient d'être cliquée, le temps de la redessiner.
let justToggledOutlineId = null;
// Vrai tant que le dernier appui de souris a commencé sur une flèche de section.
let rowPressStartedOnToggle = false;
let rowDragBound = false;
let activeDraggedRowEl = null;
let activeNativeDragImageEl = null;
let activeInlineDragPreviewEl = null;
let rowDragGlobalListenersBound = false;
let rowDragContainerEl = null;
let dragDebugCounter = 0;
let pendingInlineRowEl = null;
let persistentHeaderBound = false;
let persistentHeaderFrame = 0;
let headerAxisWheelBound = false;
let lastChromeSignature = "";
let chromeHeaderGridLineEls = [];
let chromeHeaderLabelEls = [];
let chromeOverlayLineEls = [];
let chromeSyncRafPending = false;
let hoverTooltipRafPending = false;
let pendingHoverTooltipEvent = null;
let groupRecordFingerprints = new Map();
let itemRecordFingerprints = new Map();
// Planning complet, tel que main.js le donne. vis-timeline n'en reçoit que les lignes proches
// de l'écran (la « bande », voir rowWindow.js).
let allGroups = [];
let allItemsByGroup = new Map();
let rowBand = null;
let rowHeight = 40;
let rowWindowBound = false;
let rowSpacerHeights = { top: -1, bottom: -1 };
// Vrai le temps d'une impression : la page doit alors contenir toutes les lignes.
let printingAllRows = false;

const DRAG_DEBUG = true;
const ENABLE_INLINE_PREVIEW = false;
const USE_CUSTOM_DRAG_IMAGE = true;
const ROW_DRAG_HANDLED_FLAG = "__msProjectRowDragHandled";
const PROJECT_START_PADDING_DAYS = 28;
const PROJECT_END_PADDING_DAYS = 7;
const TIMELINE_WHEEL_ZOOM_SENSITIVITY = 520;
const TIMELINE_MIN_ZOOM_MS = 1000 * 60 * 60 * 24;
const TIMELINE_MAX_ZOOM_MS = 1000 * 60 * 60 * 24 * 366 * 20;
const WHEEL_DELTA_LINE = 1;
const WHEEL_DELTA_PAGE = 2;

function dragDebug(step, data = null) {
  if (!DRAG_DEBUG) return;
  const id = ++dragDebugCounter;
  if (data == null) {
    console.log(`[MS DRAG #${id}] ${step}`);
    return;
  }
  console.log(`[MS DRAG #${id}] ${step}`, data);
}

function debugLog(message, payload) {
  // if (payload === undefined) {
  //   console.log(`[MS Project tooltip] ${message}`);
  //   return;
  // }
  // console.log(`[MS Project tooltip] ${message}`, payload);
}

function clampNumber(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function parseIsoDateText(value) {
  const text = String(value ?? "").trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function parseFrDateTextToIso(value) {
  const text = String(value ?? "").trim();
  const match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return "";
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function normalizeDateInputToIso(value) {
  const iso = parseIsoDateText(value);
  if (iso) return iso;
  return parseFrDateTextToIso(value);
}

function formatIsoDateForCell(value) {
  const iso = parseIsoDateText(value);
  if (!iso) return "";
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function updateCurrentTimeLineBounds() {
  const container = document.getElementById("msProjectTimeline");
  if (!container) return;

  const currentLines = container.querySelectorAll(".vis-current-time");
  if (!currentLines.length) return;

  const contentHeight = getTimelineContentHeight(container);

  currentLines.forEach((line) => {
    const parentPanel = line.closest(".vis-panel");
    const isBodyPanelLine = parentPanel?.classList?.contains("vis-center");
    line.style.top = "0px";
    line.style.height = isBodyPanelLine ? `${contentHeight}px` : "0px";
  });
}

function updatePersistentHeaderPosition() {
  const header = document.querySelector(".ms-project-header-row");
  if (!(header instanceof HTMLElement)) return;

  const toolbar = document.getElementById("toolbar");
  const wrapper = document.getElementById("timelineWrapper");
  const threshold = toolbar instanceof HTMLElement ? toolbar.offsetHeight : header.offsetTop;
  const wasFixed = header.classList.contains("is-fixed");
  const shouldFix = window.scrollY >= threshold;
  header.classList.toggle("is-fixed", shouldFix);

  if (shouldFix && wrapper instanceof HTMLElement) {
    const wrapperRect = wrapper.getBoundingClientRect();
    header.style.left = `${wrapperRect.left}px`;
    header.style.width = `${wrapperRect.width}px`;
    header.style.right = "auto";
  } else {
    header.style.left = "";
    header.style.width = "";
    header.style.right = "";
  }

  if (wasFixed !== shouldFix) {
    scheduleTimelineChromeSync();
  }
}

function schedulePersistentHeaderUpdate() {
  if (persistentHeaderFrame) return;
  persistentHeaderFrame = requestAnimationFrame(() => {
    persistentHeaderFrame = 0;
    updatePersistentHeaderPosition();
  });
}

function bindPersistentHeader() {
  if (persistentHeaderBound) return;
  persistentHeaderBound = true;
  window.addEventListener("scroll", schedulePersistentHeaderUpdate, { passive: true });
  window.addEventListener("resize", () => {
    schedulePersistentHeaderUpdate();
    scheduleTimelineChromeSync();
  });
  schedulePersistentHeaderUpdate();
}

function updateTimelineAxisHeight(containerEl = getTimelineContainer()) {
  const topPanel = containerEl.querySelector(".vis-panel.vis-top");
  const measuredHeight = Math.ceil(
    topPanel?.scrollHeight || topPanel?.getBoundingClientRect?.().height || 0
  );
  const fallbackHeight = 40;
  const axisHeight = measuredHeight > 0 ? measuredHeight : fallbackHeight;
  document.documentElement.style.setProperty("--ms-timeline-axis-height", `${axisHeight}px`);
}

function getTimelineContentHeight(container = getTimelineContainer()) {
  const centerPanel = container.querySelector(".vis-panel.vis-center");
  const leftPanel = container.querySelector(".vis-panel.vis-left");
  const labelSet = container.querySelector(".vis-labelset");
  const centerContent = centerPanel?.querySelector(".vis-content");
  const foreground = centerPanel?.querySelector(".vis-foreground");
  const background = centerPanel?.querySelector(".vis-background");
  const totalHeight = container.getBoundingClientRect().height;

  return Math.max(
    Math.max(0, totalHeight),
    centerPanel?.scrollHeight || 0,
    leftPanel?.scrollHeight || 0,
    labelSet?.scrollHeight || 0,
    centerContent?.scrollHeight || 0,
    foreground?.scrollHeight || 0,
    background?.scrollHeight || 0
  );
}

function parseTranslate(styleText) {
  const text = String(styleText || "");
  const match =
    text.match(/translate3d\(\s*(-?\d+(?:\.\d+)?)px\s*,\s*(-?\d+(?:\.\d+)?)px/i) ||
    text.match(/translate\(\s*(-?\d+(?:\.\d+)?)px\s*,\s*(-?\d+(?:\.\d+)?)px/i);

  if (match) {
    const x = Number(match[1]);
    const y = Number(match[2]);
    return {
      x: Number.isFinite(x) ? x : 0,
      y: Number.isFinite(y) ? y : 0,
    };
  }

  const xMatch = text.match(/translateX\(\s*(-?\d+(?:\.\d+)?)px/i);
  if (!xMatch) return { x: 0, y: 0 };

  const x = Number(xMatch[1]);
  return {
    x: Number.isFinite(x) ? x : 0,
    y: 0,
  };
}

function parseStylePixel(styleText, propertyName) {
  const pattern = new RegExp(`${propertyName}\\s*:\\s*(-?\\d+(?:\\.\\d+)?)px`, "i");
  const match = String(styleText || "").match(pattern);
  if (!match) return 0;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : 0;
}

function getElementAxisBox(element, axisRect) {
  const rect = element.getBoundingClientRect();
  const styleText = element.getAttribute("style") || "";
  const fallback = parseTranslate(styleText);
  const hasMeasuredRect = rect.width > 0 || rect.height > 0;
  const width = rect.width || parseStylePixel(styleText, "width");
  const height = rect.height || parseStylePixel(styleText, "height");

  return {
    x: hasMeasuredRect ? rect.left - axisRect.left : fallback.x,
    y: hasMeasuredRect ? rect.top - axisRect.top : fallback.y,
    width,
    height,
  };
}

function addTimelineGridLine(lineMap, x, kind = "minor") {
  if (!Number.isFinite(x)) return;
  const roundedX = Math.round(x * 100) / 100;
  const key = String(roundedX);
  const existing = lineMap.get(key);
  if (!existing || kind === "major") {
    lineMap.set(key, { x: roundedX, kind });
  }
}

function readTimelineChrome(containerEl = getTimelineContainer()) {
  const topPanel = containerEl.querySelector(".vis-panel.vis-top");
  const sourceAxis = topPanel?.querySelector(".vis-time-axis");
  if (!topPanel || !sourceAxis) return null;

  updateTimelineAxisHeight(containerEl);

  const topRect = topPanel.getBoundingClientRect();
  const axisRect = sourceAxis.getBoundingClientRect();
  const axisHeight = Math.max(topRect.height, axisRect.height, sourceAxis.scrollHeight, 40);
  const axisWidth = Math.max(axisRect.width, topRect.width, sourceAxis.scrollWidth, 0);
  const labels = [];
  const lineMap = new Map();

  sourceAxis.querySelectorAll(".vis-grid").forEach((grid) => {
    const box = getElementAxisBox(grid, axisRect);
    const kind = grid.classList.contains("vis-major") ? "major" : "minor";
    addTimelineGridLine(lineMap, box.x, kind);
  });

  sourceAxis.querySelectorAll(".vis-text:not(.vis-measure)").forEach((sourceLabel) => {
    const box = getElementAxisBox(sourceLabel, axisRect);
    const isMajor = sourceLabel.classList.contains("vis-major");
    const isMinor = sourceLabel.classList.contains("vis-minor");

    labels.push({
      sourceLabel,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      kind: isMajor ? "major" : "minor",
    });

    if (isMajor || isMinor) {
      addTimelineGridLine(lineMap, box.x, isMajor ? "major" : "minor");
    }
  });

  if (!labels.length && !lineMap.size) return null;

  return {
    height: axisHeight,
    width: axisWidth,
    labels,
    lines: Array.from(lineMap.values()).sort((a, b) => a.x - b.x),
  };
}

function createTimelineGridLine(line, className) {
  const element = document.createElement("div");
  element.className = `${className} ${className}--${line.kind}`;
  element.style.transform = `translate(${line.x}px, 0px)`;
  return element;
}

function renderTimelineHeaderAxis(chrome) {
  const target = document.getElementById("msProjectHeaderAxis");
  if (!target) return;

  if (!chrome) {
    target.replaceChildren();
    chromeHeaderGridLineEls = [];
    chromeHeaderLabelEls = [];
    return;
  }

  const gridLayer = document.createElement("div");
  gridLayer.className = "ms-project-header-axis-grid";
  chromeHeaderGridLineEls = chrome.lines.map((line) => {
    const lineEl = createTimelineGridLine(line, "ms-project-header-axis-grid-line");
    gridLayer.appendChild(lineEl);
    return lineEl;
  });

  const labelLayer = document.createElement("div");
  labelLayer.className = "ms-project-header-axis-labels";
  chromeHeaderLabelEls = chrome.labels.map((label) => {
    const clone = label.sourceLabel.cloneNode(true);
    clone.classList.add("ms-project-header-axis-label");
    clone.removeAttribute("id");
    clone.removeAttribute("style");
    clone.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
    clone.style.transform = `translate(${label.x}px, ${label.y}px)`;
    if (label.width > 0) clone.style.width = `${label.width}px`;
    if (label.height > 0) clone.style.height = `${label.height}px`;
    labelLayer.appendChild(clone);
    return clone;
  });

  target.replaceChildren(gridLayer, labelLayer);
}

function getOrCreateTimelineGridOverlay(containerEl = getTimelineContainer()) {
  const centerPanel = containerEl.querySelector(".vis-panel.vis-center");
  if (!centerPanel) return null;

  const parent = centerPanel.querySelector(".vis-background") || centerPanel;
  let overlay = Array.from(parent.children).find((child) =>
    child.classList?.contains("ms-project-grid-overlay")
  );

  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "ms-project-grid-overlay";
    const foreground = parent.querySelector?.(".vis-foreground");
    if (foreground) {
      parent.insertBefore(overlay, foreground);
    } else {
      parent.appendChild(overlay);
    }
  }

  return overlay;
}

function renderTimelineGridOverlay(containerEl, chrome) {
  const overlay = getOrCreateTimelineGridOverlay(containerEl);
  if (!overlay) return;

  if (!chrome) {
    overlay.replaceChildren();
    chromeOverlayLineEls = [];
    return;
  }

  overlay.style.height = `${getTimelineContentHeight(containerEl)}px`;
  overlay.style.width = chrome.width > 0 ? `${chrome.width}px` : "100%";
  overlay.replaceChildren();

  chromeOverlayLineEls = chrome.lines.map((line) => {
    const lineEl = createTimelineGridLine(line, "ms-project-grid-overlay-line");
    overlay.appendChild(lineEl);
    return lineEl;
  });
}

function getOrCreateCurrentTimeOverlay(containerEl = getTimelineContainer()) {
  const centerPanel = containerEl.querySelector(".vis-panel.vis-center");
  if (!centerPanel) return null;

  let overlay = Array.from(centerPanel.children).find((child) =>
    child.classList?.contains("ms-project-current-time-overlay")
  );

  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "ms-project-current-time-overlay";
    centerPanel.appendChild(overlay);
  }

  return overlay;
}

function renderCurrentTimeOverlay(containerEl = getTimelineContainer()) {
  const overlay = getOrCreateCurrentTimeOverlay(containerEl);
  if (!overlay || !timelineInstance) return;

  const centerPanel = containerEl.querySelector(".vis-panel.vis-center");
  const centerWidth = centerPanel?.getBoundingClientRect?.().width || 0;
  const windowRange = timelineInstance.getWindow();
  const startMs = windowRange.start.valueOf();
  const endMs = windowRange.end.valueOf();
  const todayMs = Date.now();
  const durationMs = endMs - startMs;

  if (!centerWidth || !Number.isFinite(durationMs) || durationMs <= 0 || todayMs < startMs || todayMs > endMs) {
    overlay.hidden = true;
    overlay.replaceChildren();
    return;
  }

  const x = ((todayMs - startMs) / durationMs) * centerWidth;
  const line = document.createElement("div");
  line.className = "ms-project-current-time-line";
  line.style.transform = `translate(${x}px, 0px)`;
  line.style.height = `${getTimelineContentHeight(containerEl)}px`;

  overlay.hidden = false;
  overlay.replaceChildren(line);
}

function computeChromeSignature(chrome) {
  if (!chrome) return "";
  const linesSig = chrome.lines.map((line) => line.kind).join(",");
  const labelsSig = chrome.labels
    .map((label) => `${label.kind}:${(label.sourceLabel.textContent || "").trim()}`)
    .join("|");
  return `${chrome.lines.length}#${linesSig}::${chrome.labels.length}#${labelsSig}`;
}

// Repositionne les lignes/labels déjà rendus sans reconstruire le DOM, tant que
// l'ensemble des lignes de grille et labels (signature) n'a pas changé.
function repositionChromeElements(chrome, containerEl = getTimelineContainer()) {
  chrome.lines.forEach((line, index) => {
    const headerLineEl = chromeHeaderGridLineEls[index];
    if (headerLineEl) {
      headerLineEl.style.transform = `translate(${line.x}px, 0px)`;
    }
    const overlayLineEl = chromeOverlayLineEls[index];
    if (overlayLineEl) {
      overlayLineEl.style.transform = `translate(${line.x}px, 0px)`;
    }
  });

  chrome.labels.forEach((label, index) => {
    const labelEl = chromeHeaderLabelEls[index];
    if (!labelEl) return;
    labelEl.style.transform = `translate(${label.x}px, ${label.y}px)`;
    if (label.width > 0) labelEl.style.width = `${label.width}px`;
    if (label.height > 0) labelEl.style.height = `${label.height}px`;
  });

  const overlay = getOrCreateTimelineGridOverlay();
  if (overlay) {
    overlay.style.width = chrome.width > 0 ? `${chrome.width}px` : "100%";
    overlay.style.height = `${getTimelineContentHeight(containerEl)}px`;
  }
}

function syncTimelineChrome(containerEl = getTimelineContainer()) {
  const chrome = readTimelineChrome(containerEl);
  const signature = computeChromeSignature(chrome);

  if (!chrome) {
    if (lastChromeSignature !== "") {
      renderTimelineHeaderAxis(null);
      renderTimelineGridOverlay(containerEl, null);
      lastChromeSignature = "";
    }
  } else if (signature !== lastChromeSignature) {
    renderTimelineHeaderAxis(chrome);
    renderTimelineGridOverlay(containerEl, chrome);
    lastChromeSignature = signature;
  } else {
    repositionChromeElements(chrome, containerEl);
  }

  renderCurrentTimeOverlay(containerEl);
  updateCurrentTimeLineBounds();
}

// Coalesce les synchronisations de chrome (axe sticky, grille, overlay temps
// courant) à une exécution maximum par frame, quel que soit le nombre
// d'évènements rangechange déclenchés entre deux frames.
function requestChromeSync(containerEl = getTimelineContainer()) {
  if (chromeSyncRafPending) return;
  chromeSyncRafPending = true;
  requestAnimationFrame(() => {
    chromeSyncRafPending = false;
    syncTimelineChrome(containerEl);
  });
}

function scheduleTimelineChromeSync(containerEl = getTimelineContainer()) {
  requestChromeSync(containerEl);
}

function getNormalizedWheelDelta(event) {
  if (!event) return 0;
  if (event.deltaMode === WHEEL_DELTA_LINE) return event.deltaY * 16;
  if (event.deltaMode === WHEEL_DELTA_PAGE) return event.deltaY * 120;
  return event.deltaY;
}

function zoomTimelineFromHeaderWheel(event) {
  if (!timelineInstance) return;

  const axis = document.getElementById("msProjectHeaderAxis");
  if (!(axis instanceof HTMLElement)) return;

  event.preventDefault();
  event.stopPropagation();

  const rect = axis.getBoundingClientRect();
  if (!rect.width) return;

  const range = timelineInstance.getWindow();
  const startMs = range.start.valueOf();
  const endMs = range.end.valueOf();
  const durationMs = endMs - startMs;
  if (!Number.isFinite(durationMs) || durationMs <= 0) return;

  const pointerRatio = clampNumber((event.clientX - rect.left) / rect.width, 0, 1);
  const anchorMs = startMs + durationMs * pointerRatio;
  const wheelDelta = clampNumber(getNormalizedWheelDelta(event), -240, 240);
  const rawFactor = Math.exp(wheelDelta / TIMELINE_WHEEL_ZOOM_SENSITIVITY);
  const targetDurationMs = clampNumber(
    durationMs * rawFactor,
    TIMELINE_MIN_ZOOM_MS,
    TIMELINE_MAX_ZOOM_MS
  );
  const factor = targetDurationMs / durationMs;
  const nextStart = anchorMs - (anchorMs - startMs) * factor;
  const nextEnd = anchorMs + (endMs - anchorMs) * factor;

  timelineInstance.setWindow(new Date(nextStart), new Date(nextEnd), { animation: false });
  scheduleTimelineChromeSync();
  updateDateRangeDisplay();
  updateNavCenterButtonLabel();
  updateCurrentTimeLineBounds();
}

function bindTimelineHeaderWheelZoom() {
  if (headerAxisWheelBound) return;
  const axis = document.getElementById("msProjectHeaderAxis");
  if (!(axis instanceof HTMLElement)) return;

  headerAxisWheelBound = true;
  axis.addEventListener("wheel", zoomTimelineFromHeaderWheel, { passive: false });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function ensureHoverTooltip() {
  if (hoverTooltipEl) return hoverTooltipEl;

  const el = document.createElement("div");
  el.id = "ms-project-hover-tooltip";
  el.style.position = "fixed";
  el.style.zIndex = "99999";
  el.style.pointerEvents = "none";
  el.style.display = "none";
  el.style.background = "rgba(15, 23, 42, 0.96)";
  el.style.color = "#fff";
  el.style.border = "1px solid rgba(255, 255, 255, 0.14)";
  el.style.borderRadius = "8px";
  el.style.padding = "8px 10px";
  el.style.fontSize = "12px";
  el.style.lineHeight = "1.4";
  el.style.boxShadow = "0 10px 24px rgba(2, 6, 23, 0.35)";
  document.body.appendChild(el);

  hoverTooltipEl = el;
  debugLog("Tooltip DOM element created.");
  return hoverTooltipEl;
}

function getPointerClientPos(eventLike) {
  const source = eventLike?.srcEvent || eventLike;
  if (!source) return null;

  if (typeof source.clientX === "number" && typeof source.clientY === "number") {
    return { x: source.clientX, y: source.clientY };
  }

  if (source.center && typeof source.center.x === "number" && typeof source.center.y === "number") {
    return { x: source.center.x, y: source.center.y };
  }

  return null;
}

function placeHoverTooltip(eventLike) {
  if (!hoverTooltipEl || hoverTooltipEl.style.display === "none") return;

  const pos = getPointerClientPos(eventLike);
  if (!pos) return;

  const offset = 14;
  const rect = hoverTooltipEl.getBoundingClientRect();
  const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
  const maxTop = Math.max(8, window.innerHeight - rect.height - 8);

  let left = pos.x + offset;
  let top = pos.y + offset;

  if (left > maxLeft) {
    left = Math.max(8, pos.x - rect.width - offset);
  }

  if (top > maxTop) {
    top = Math.max(8, pos.y - rect.height - offset);
  }

  hoverTooltipEl.style.left = `${left}px`;
  hoverTooltipEl.style.top = `${top}px`;
}

function hideHoverTooltip() {
  if (!hoverTooltipEl) return;
  hoverTooltipEl.style.display = "none";
  hoverTooltipEl.innerHTML = "";
  debugLog("Tooltip hidden.");
}

function showHoverTooltip(html, eventLike) {
  ensureHoverTooltip();
  hoverTooltipEl.innerHTML = html;
  hoverTooltipEl.style.display = "block";
  placeHoverTooltip(eventLike);
  debugLog("Tooltip displayed.");
}

function getTimelineItemFromElement(itemEl) {
  if (!itemEl || !itemsDataSet) return null;

  const decoratedItemEl = itemEl.closest?.("[data-ms-item-id]");
  const decoratedItemId = decoratedItemEl?.getAttribute("data-ms-item-id");
  if (decoratedItemId) {
    const decoratedItem =
      itemsDataSet.get(decoratedItemId) ||
      itemsDataSet.get(String(decoratedItemId)) ||
      itemsDataSet.get(Number(decoratedItemId)) ||
      null;
    if (decoratedItem) return decoratedItem;
    debugLog("No dataset item resolved from decorated element.", {
      decoratedItemId,
    });
  }

  const rawId =
    itemEl.getAttribute("data-id") ||
    itemEl.getAttribute("data-item-id") ||
    itemEl.dataset?.id ||
    "";

  if (!rawId) return null;
  const item = itemsDataSet.get(rawId) || itemsDataSet.get(Number(rawId)) || null;
  if (!item) {
    debugLog("No dataset item resolved from DOM element.", { rawId });
  }
  return item;
}

function getRenderedTimelineItemEntries() {
  const renderedItems = timelineInstance?.itemSet?.items;
  if (!renderedItems || typeof renderedItems !== "object") {
    return [];
  }

  return Object.values(renderedItems);
}

function decorateRenderedTimelineItems(containerEl) {
  if (!containerEl || !timelineInstance) return;

  const entries = getRenderedTimelineItemEntries();
  debugLog("Decorate rendered timeline items.", { count: entries.length });

  entries.forEach((entry) => {
    const itemId = entry?.data?.id ?? entry?.id;
    if (itemId == null) return;

    const item =
      itemsDataSet?.get(itemId) ||
      itemsDataSet?.get(String(itemId)) ||
      itemsDataSet?.get(Number(itemId)) ||
      null;
    if (!item) return;

    const group = groupsDataSet ? groupsDataSet.get(item.group) : null;
    const title = getNativeItemTitle(item, group);

    const domNodes = [
      entry?.dom?.box,
      entry?.dom?.point,
      entry?.dom?.range,
      entry?.dom?.line,
      entry?.dom?.dot,
      entry?.dom?.content,
    ].filter(Boolean);

    domNodes.forEach((node) => {
      if (!(node instanceof HTMLElement)) return;
      node.setAttribute("data-ms-item-id", String(itemId));
      if (title) {
        node.setAttribute("title", title);
        node.setAttribute("aria-label", title);
      }
    });
  });
}

function getTimelineItemFromEvent(event, containerEl) {
  if (timelineInstance && typeof timelineInstance.getEventProperties === "function" && itemsDataSet) {
    const props = timelineInstance.getEventProperties(event);
    debugLog("getEventProperties result", props);
    const itemId = props?.item;
    if (itemId != null) {
      const item = itemsDataSet.get(itemId) || itemsDataSet.get(String(itemId)) || itemsDataSet.get(Number(itemId));
      if (item) return item;
      debugLog("No dataset item resolved from getEventProperties.", { itemId });
    }
  }

  const itemEl = event?.target?.closest?.(".vis-item");
  if (!itemEl || (containerEl && !containerEl.contains(itemEl))) return null;
  return getTimelineItemFromElement(itemEl);
}

function getHoverElementFromPoint(event, containerEl) {
  const directHoverEl = event.target?.closest?.("[data-ms-item-id], .vis-item");
  if (directHoverEl && (!containerEl || containerEl.contains(directHoverEl))) {
    return directHoverEl;
  }

  if (
    typeof document.elementsFromPoint === "function" &&
    typeof event?.clientX === "number" &&
    typeof event?.clientY === "number"
  ) {
    const stack = document.elementsFromPoint(event.clientX, event.clientY);
    const hoveredFromStack = stack.find((el) => {
      if (!(el instanceof HTMLElement)) return false;
      const candidate = el.closest?.("[data-ms-item-id], .vis-item");
      return candidate && (!containerEl || containerEl.contains(candidate));
    });

    if (hoveredFromStack instanceof HTMLElement) {
      return hoveredFromStack.closest?.("[data-ms-item-id], .vis-item") || hoveredFromStack;
    }

    debugLog("elementsFromPoint found no timeline item.", {
      stack: stack.slice(0, 6).map((el) => {
        if (!(el instanceof HTMLElement)) return String(el);
        return {
          tag: el.tagName,
          id: el.id || "",
          className: el.className || "",
          dataMsItemId: el.getAttribute("data-ms-item-id") || "",
        };
      }),
    });
  }

  return null;
}

function showTooltipForItem(item, eventLike) {
  if (!item) {
    debugLog("showTooltipForItem called without item.");
    hideHoverTooltip();
    return;
  }

  const group = groupsDataSet ? groupsDataSet.get(item.group) : null;
  const html = buildTaskTooltipHtml(item, group);
  if (!html) {
    debugLog("No tooltip HTML generated for item.", item);
    hideHoverTooltip();
    return;
  }

  debugLog("Tooltip candidate resolved.", {
    itemId: item.id,
    groupId: item.group,
    task: group?.taskLabel || "",
  });

  if (hoverTooltipEl?.innerHTML !== html || hoverTooltipEl?.style.display === "none") {
    showHoverTooltip(html, eventLike);
  } else {
    placeHoverTooltip(eventLike);
  }
}

function buildTaskTooltipHtml(item, group) {
  const start = toDate(item?.start);
  const end = toDate(item?.end);

  return `
    <div class="tooltip-task-name">${escapeHtml(group?.taskLabel || "Tache")}</div>
    <div class="tooltip-meta-row">Numero : <strong>${escapeHtml(group?.idLabel || "Non renseigne")}</strong></div>
    <div class="tooltip-meta-row">Debut : <strong>${escapeHtml(start ? start.toLocaleDateString("fr-FR") : "Non renseigne")}</strong></div>
    <div class="tooltip-meta-row">Fin : <strong>${escapeHtml(end ? end.toLocaleDateString("fr-FR") : "Non renseigne")}</strong></div>
    <div class="tooltip-meta-row">Duree : <strong>${escapeHtml(group?.durationLabel || "Non renseignee")}</strong></div>
    <div class="tooltip-meta-row">Equipe : <strong>${escapeHtml(group?.teamLabel || "Non renseignee")}</strong></div>
    <div class="tooltip-meta-row">Style : <strong>${escapeHtml(group?.styleLabel || "Non renseigne")}</strong></div>
  `;
}

function getNativeItemTitle(item, group) {
  const start = toDate(item?.start);
  const end = toDate(item?.end);
  const lines = [
    String(group?.taskLabel || "Tache"),
    `Debut : ${start ? start.toLocaleDateString("fr-FR") : "Non renseigne"}`,
    `Fin : ${end ? end.toLocaleDateString("fr-FR") : "Non renseigne"}`,
  ];
  return lines.join("\n");
}

function syncNativeItemTitles(containerEl) {
  if (!containerEl || !itemsDataSet) return;

  const itemElements = containerEl.querySelectorAll(".vis-item");
  debugLog("Sync native titles on rendered items.", { count: itemElements.length });
  itemElements.forEach((itemEl) => {
    const item = getTimelineItemFromElement(itemEl);
    if (!item) return;

    const group = groupsDataSet ? groupsDataSet.get(item.group) : null;
    const title = getNativeItemTitle(item, group);
    if (!title) return;

    itemEl.setAttribute("title", title);
    itemEl.setAttribute("aria-label", title);

    const contentEl = itemEl.querySelector(".vis-item-content");
    if (contentEl) {
      contentEl.setAttribute("title", title);
      contentEl.setAttribute("aria-label", title);
    }
  });
}

function bindItemHoverInteractions(_containerEl) {
  // Le tooltip est géré par délégation sur le container via pointermove +
  // mouseleave (cf. bindHoverTooltip). Ajouter mouseenter/mousemove/mouseleave
  // sur chaque .vis-item accumulait des listeners à chaque re-render de
  // vis-timeline (les noeuds DOM sont recréés à chaque mise à jour).
}

function bindDebugTimelineEvents() {
  if (!timelineInstance || debugEventsBound) return;
  debugEventsBound = true;

  timelineInstance.on("itemover", (props) => {
    debugLog("vis itemover", props);
  });

  timelineInstance.on("itemout", (props) => {
    debugLog("vis itemout", props);
  });

  timelineInstance.on("click", (props) => {
    if (props?.item != null) {
      debugLog("vis click on item", props);
    }
  });

  timelineInstance.on("mouseMove", (props) => {
    if (props?.item != null) {
      debugLog("vis mouseMove on item", props);
    }
  });
}

// Infobulle de la colonne « Planning » sous le pointeur : la liste des éléments de Planning
// Projet reliés à la tâche ; "" hors d'une cellule reliée.
function getPlanningLinkTooltipHtml(target) {
  const cellEl = target?.closest?.(".cell-planning-link.has-planning-links");
  const rowEl = cellEl?.closest?.(".group-row-grid");
  const groupId = rowEl?.dataset?.msGroupId;
  if (!groupId || !groupsDataSet) return "";
  return buildPlanningLinkTooltipHtml(groupsDataSet.get(groupId)?.planningLink);
}

function bindHoverTooltip(containerEl) {
  if (!timelineInstance || hoverTooltipBound || !containerEl) return;
  hoverTooltipBound = true;

  ensureHoverTooltip();

  containerEl.addEventListener("pointermove", (event) => {
    pendingHoverTooltipEvent = event;
    if (hoverTooltipRafPending) return;
    hoverTooltipRafPending = true;
    requestAnimationFrame(() => {
      hoverTooltipRafPending = false;
      const pointerEvent = pendingHoverTooltipEvent;
      pendingHoverTooltipEvent = null;
      if (!pointerEvent) return;

      const planningLinkHtml = getPlanningLinkTooltipHtml(pointerEvent.target);
      if (planningLinkHtml) {
        if (hoverTooltipEl?.innerHTML !== planningLinkHtml || hoverTooltipEl?.style.display === "none") {
          showHoverTooltip(planningLinkHtml, pointerEvent);
        } else {
          placeHoverTooltip(pointerEvent);
        }
        return;
      }

      const hoverEl = getHoverElementFromPoint(pointerEvent, containerEl);
      if (!hoverEl || !containerEl.contains(hoverEl)) {
        hideHoverTooltip();
        return;
      }

      const item =
        getTimelineItemFromElement(hoverEl) ||
        getTimelineItemFromEvent(pointerEvent, containerEl);
      if (!item) {
        debugLog("pointermove found no item.", {
          targetClass: pointerEvent.target?.className || "",
        });
        hideHoverTooltip();
        return;
      }

      debugLog("pointermove resolved item.", {
        itemId: item.id,
      });
      showTooltipForItem(item, pointerEvent);
    });
  });

  containerEl.addEventListener("mouseleave", () => {
    hideHoverTooltip();
  });

  const syncInteractiveElements = () => {
    debugLog("Sync interactive elements triggered.");
    decorateRenderedTimelineItems(containerEl);
    syncNativeItemTitles(containerEl);
    bindItemHoverInteractions(containerEl);
  };

  syncInteractiveElements();

  if (!itemElementsObserver && typeof MutationObserver !== "undefined") {
    let itemElementsSyncRafPending = false;
    itemElementsObserver = new MutationObserver((mutationsList) => {
      const hasAddedNodes = mutationsList.some(
        (mutation) => mutation.addedNodes && mutation.addedNodes.length > 0
      );
      if (!hasAddedNodes) return;
      if (itemElementsSyncRafPending) return;
      itemElementsSyncRafPending = true;
      requestAnimationFrame(() => {
        itemElementsSyncRafPending = false;
        debugLog("MutationObserver detected timeline DOM changes.");
        syncInteractiveElements();
      });
    });
    itemElementsObserver.observe(containerEl, {
      childList: true,
      subtree: true,
    });
  }
}

function resetDateCellView(cellEl, displayText, isoDate = "") {
  if (!(cellEl instanceof HTMLElement)) return;
  cellEl.classList.remove("is-editing-date", "is-saving-date");
  cellEl.dataset.msDateEditing = "0";
  cellEl.dataset.isoDate = isoDate || "";
  cellEl.textContent = displayText;
}

function startDateCellEditing(cellEl) {
  if (!(cellEl instanceof HTMLElement) || !dateCellEditHandler) return;

  if (activeDateEditor && activeDateEditor.cellEl !== cellEl) {
    activeDateEditor.cancel();
    activeDateEditor = null;
  } else if (activeDateEditor?.cellEl === cellEl) {
    return;
  }

  const recordId = Number(cellEl.dataset.rowId);
  const field = cellEl.dataset.dateField === "end" ? "end" : "start";
  if (!Number.isInteger(recordId) || recordId <= 0) return;

  const initialIso = normalizeDateInputToIso(cellEl.dataset.isoDate || cellEl.textContent || "");
  const initialDisplay = formatIsoDateForCell(initialIso) || String(cellEl.textContent || "");

  cellEl.classList.add("is-editing-date");
  cellEl.dataset.msDateEditing = "1";
  cellEl.textContent = "";

  const inputEl = document.createElement("input");
  inputEl.type = "date";
  inputEl.className = "editable-date-input";
  inputEl.value = initialIso || "";
  cellEl.appendChild(inputEl);

  let finalized = false;
  const finalize = () => {
    if (activeDateEditor?.cellEl === cellEl) {
      activeDateEditor = null;
    }
  };

  const cancel = () => {
    if (finalized) return;
    finalized = true;
    resetDateCellView(cellEl, initialDisplay, initialIso);
    finalize();
  };

  const commit = async () => {
    if (finalized) return;

    const nextIso = normalizeDateInputToIso(inputEl.value);
    if (!nextIso) {
      cancel();
      return;
    }

    if (nextIso === initialIso) {
      finalized = true;
      resetDateCellView(cellEl, formatIsoDateForCell(nextIso), nextIso);
      finalize();
      return;
    }

    finalized = true;
    cellEl.classList.add("is-saving-date");
    inputEl.disabled = true;

    try {
      await dateCellEditHandler({
        rowId: recordId,
        field,
        isoDate: nextIso,
      });

      if (cellEl.isConnected) {
        resetDateCellView(cellEl, formatIsoDateForCell(nextIso), nextIso);
      }
    } catch (error) {
      console.error("Erreur edition date MS Project :", error);
      if (cellEl.isConnected) {
        resetDateCellView(cellEl, initialDisplay, initialIso);
      }
    } finally {
      finalize();
    }
  };

  activeDateEditor = {
    cellEl,
    cancel,
    commit,
  };

  inputEl.addEventListener("click", (event) => {
    event.stopPropagation();
  });

  inputEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  });

  inputEl.addEventListener("blur", () => {
    commit();
  });

  inputEl.focus();
  inputEl.select?.();
}

function bindDateCellEditing(containerEl) {
  if (!containerEl || dateCellEditBound) return;
  dateCellEditBound = true;

  containerEl.addEventListener("click", (event) => {
    const targetEl = event.target;
    if (!(targetEl instanceof Element)) return;

    const cellEl = targetEl.closest(
      ".group-row-grid .cell-start.editable-date-cell, .group-row-grid .cell-end.editable-date-cell"
    );
    if (!(cellEl instanceof HTMLElement) || !containerEl.contains(cellEl)) return;

    event.preventDefault();
    event.stopPropagation();
    startDateCellEditing(cellEl);
  });
}

// Clic sur la flèche d'une section : le repli est décidé par l'appelant, qui redessine.
function bindOutlineToggle(containerEl) {
  if (!containerEl || outlineToggleBound) return;
  outlineToggleBound = true;

  containerEl.addEventListener("click", (event) => {
    const targetEl = event.target;
    if (!(targetEl instanceof Element)) return;

    const toggleEl = targetEl.closest(".group-row-grid .outline-toggle");
    if (!(toggleEl instanceof HTMLElement) || !containerEl.contains(toggleEl)) return;

    event.preventDefault();
    event.stopPropagation();
    if (typeof outlineToggleHandler === "function") {
      // La ligne cliquée est redessinée pendant l'appel : sa flèche jouera sa rotation.
      justToggledOutlineId = toggleEl.dataset.outlineId || "";
      try {
        outlineToggleHandler(justToggledOutlineId);
      } finally {
        justToggledOutlineId = null;
      }
    }
  });
}

// Cellule « Tâche » d'un planning hiérarchisé : retrait selon la profondeur, flèche pour
// replier ou déplier une section, emplacement vide de même largeur pour une tâche simple.
function fillOutlineTaskCell(cellEl, group) {
  const taskLabel = String(group.taskLabel ?? "");
  cellEl.classList.add("has-outline");
  cellEl.style.setProperty("--outline-depth", String(group.outlineDepth));

  let markerEl;
  if (group.isExpandable) {
    markerEl = document.createElement("button");
    markerEl.type = "button";
    markerEl.className = "outline-toggle";
    markerEl.dataset.outlineId = String(group.idLabel ?? "");
    markerEl.setAttribute("aria-expanded", group.isCollapsed ? "false" : "true");
    markerEl.title = group.isCollapsed ? "Déplier" : "Replier";
    markerEl.setAttribute("aria-label", `${markerEl.title} ${taskLabel}`.trim());
    if (justToggledOutlineId && markerEl.dataset.outlineId === justToggledOutlineId) {
      // Rotation jouée une seule fois : sans ce retrait, elle reprendrait à chaque fois que
      // la ligne est replacée dans la page.
      markerEl.classList.add("is-just-toggled");
      markerEl.addEventListener(
        "animationend",
        () => markerEl.classList.remove("is-just-toggled"),
        { once: true }
      );
    }
  } else {
    markerEl = document.createElement("span");
    markerEl.className = "outline-spacer";
  }

  // Le retrait laisse moins de place au nom : il reste lisible en entier au survol.
  const labelEl = document.createElement("span");
  labelEl.className = "outline-label";
  labelEl.textContent = taskLabel;
  labelEl.title = taskLabel;

  cellEl.append(markerEl, labelEl);
}

function buildMsProjectRowDragPayload(rowEl) {
  if (!(rowEl instanceof HTMLElement)) return null;

  const rowId = Number(rowEl.dataset.msRowId);
  const uniqueNumber = String(rowEl.dataset.msUniqueNumber ?? "").trim();
  if (!uniqueNumber && (!Number.isInteger(rowId) || rowId <= 0)) {
    return null;
  }

  return {
    type: "ms-project-row",
    rowId: Number.isInteger(rowId) && rowId > 0 ? rowId : null,
    uniqueNumber,
    task: String(rowEl.dataset.msTask ?? "").trim(),
    xmlName: String(rowEl.dataset.msXmlName ?? "").trim(),
    startIso: String(rowEl.dataset.msStartIso ?? "").trim(),
    endIso: String(rowEl.dataset.msEndIso ?? "").trim(),
  };
}

function setMsProjectRowDragData(dataTransfer, payload) {
  if (!dataTransfer || !payload) return;
  const jsonPayload = JSON.stringify(payload);

  dataTransfer.effectAllowed = "copy";
  dataTransfer.setData("application/x-ms-project-row", jsonPayload);
  dataTransfer.setData("application/json", jsonPayload);
  dataTransfer.setData("text/plain", payload.uniqueNumber || String(payload.rowId || ""));
}

function setRowDraggingClass(active) {
  document.body?.classList.toggle("ms-row-dragging", Boolean(active));
  document.documentElement?.classList.toggle("ms-row-dragging", Boolean(active));
}

function createCanvasNativeDragImage(payload, rowEl) {
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const sourceWidth = rowEl instanceof HTMLElement ? Math.round(rowEl.getBoundingClientRect().width) : 0;
  const width = Math.max(420, Math.min(920, sourceWidth || 680));
  const height = 46;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.style.position = "fixed";
  canvas.style.top = "-10000px";
  canvas.style.left = "-10000px";
  canvas.style.pointerEvents = "none";
  canvas.style.zIndex = "-1";

  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.scale(dpr, dpr);

  // Card background
  ctx.fillStyle = "#eff6ff";
  ctx.strokeStyle = "#93c5fd";
  ctx.lineWidth = 1;
  const radius = 8;
  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.lineTo(width - radius, 0);
  ctx.quadraticCurveTo(width, 0, width, radius);
  ctx.lineTo(width, height - radius);
  ctx.quadraticCurveTo(width, height, width - radius, height);
  ctx.lineTo(radius, height);
  ctx.quadraticCurveTo(0, height, 0, height - radius);
  ctx.lineTo(0, radius);
  ctx.quadraticCurveTo(0, 0, radius, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // ID pill
  const idText = payload?.uniqueNumber || String(payload?.rowId || "");
  const idLabel = idText || "ID";
  ctx.font = "700 12px 'Segoe UI', Tahoma, sans-serif";
  const idWidth = Math.min(160, Math.max(54, Math.ceil(ctx.measureText(idLabel).width) + 18));
  const pillX = 10;
  const pillY = 10;
  const pillH = 26;
  const pillR = 13;
  ctx.fillStyle = "#1d4ed8";
  ctx.beginPath();
  ctx.moveTo(pillX + pillR, pillY);
  ctx.lineTo(pillX + idWidth - pillR, pillY);
  ctx.quadraticCurveTo(pillX + idWidth, pillY, pillX + idWidth, pillY + pillR);
  ctx.lineTo(pillX + idWidth, pillY + pillH - pillR);
  ctx.quadraticCurveTo(
    pillX + idWidth,
    pillY + pillH,
    pillX + idWidth - pillR,
    pillY + pillH
  );
  ctx.lineTo(pillX + pillR, pillY + pillH);
  ctx.quadraticCurveTo(pillX, pillY + pillH, pillX, pillY + pillH - pillR);
  ctx.lineTo(pillX, pillY + pillR);
  ctx.quadraticCurveTo(pillX, pillY, pillX + pillR, pillY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.fillText(idLabel, pillX + 9, pillY + pillH / 2 + 0.5);

  // Task + dates
  const task = String(payload?.task || "").trim() || "Tache";
  const datePart =
    payload?.startIso && payload?.endIso
      ? `(${payload.startIso} -> ${payload.endIso})`
      : payload?.startIso || payload?.endIso || "";
  const rightText = datePart ? `${task} ${datePart}` : task;
  const textX = pillX + idWidth + 12;
  const textY = height / 2 + 0.5;
  const maxTextWidth = width - textX - 12;

  ctx.fillStyle = "#0f172a";
  ctx.font = "600 12px 'Segoe UI', Tahoma, sans-serif";
  let finalText = rightText;
  if (ctx.measureText(finalText).width > maxTextWidth) {
    while (finalText.length > 0 && ctx.measureText(`${finalText}...`).width > maxTextWidth) {
      finalText = finalText.slice(0, -1);
    }
    finalText = `${finalText}...`;
  }
  ctx.fillText(finalText, textX, textY);

  document.body.appendChild(canvas);
  return canvas;
}

function getEventTargetElement(event) {
  const directTarget = event?.target;
  if (directTarget instanceof Element) {
    return directTarget;
  }

  if (typeof event?.composedPath === "function") {
    const elementFromPath = event.composedPath().find((node) => node instanceof Element);
    if (elementFromPath instanceof Element) {
      return elementFromPath;
    }
  }

  return null;
}

function clearNativeDragImage() {
  dragDebug("clearNativeDragImage", {
    hasNativeImage: Boolean(activeNativeDragImageEl),
  });
  if (activeNativeDragImageEl && activeNativeDragImageEl.isConnected) {
    activeNativeDragImageEl.remove();
  }
  activeNativeDragImageEl = null;
}

function clearInlineDragPreview() {
  dragDebug("clearInlineDragPreview", {
    hasInlinePreview: Boolean(activeInlineDragPreviewEl),
  });
  if (activeInlineDragPreviewEl && activeInlineDragPreviewEl.isConnected) {
    activeInlineDragPreviewEl.remove();
  }
  activeInlineDragPreviewEl = null;
}

function cloneRowForDragPreview(rowEl, payload, mode = "native") {
  if (!(rowEl instanceof HTMLElement)) return null;

  const preview = rowEl.cloneNode(true);
  if (!(preview instanceof HTMLElement)) return null;

  const rowRect = rowEl.getBoundingClientRect();
  preview.className = "group-row-grid ms-native-drag-row";
  if (rowEl.classList.contains("row-is-title")) {
    preview.classList.add("row-is-title");
  }
  preview.style.width = `${Math.max(320, Math.round(rowRect.width))}px`;
  preview.style.pointerEvents = "none";
  preview.style.position = "fixed";
  preview.style.top = "0";
  preview.style.left = "0";
  preview.style.zIndex = "999999";
  if (mode === "inline") {
    preview.classList.add("ms-inline-drag-preview");
    preview.style.transform = "translate(-10000px, -10000px)";
  } else {
    // Keep native drag image in render tree for consistent browser ghost rendering.
    preview.style.transform = "translate(0, 0)";
  }

  preview.querySelectorAll(".editable-date-cell").forEach((cell) => {
    if (!(cell instanceof HTMLElement)) return;
    cell.classList.remove("editable-date-cell", "is-editing-date", "is-saving-date");
    cell.removeAttribute("title");
  });

  if (!preview.childElementCount) {
    preview.textContent = payload?.task || payload?.uniqueNumber || "Ligne";
  }

  document.body.appendChild(preview);
  dragDebug(`cloneRowForDragPreview:${mode}`, {
    width: preview.style.width,
    rowId: payload?.rowId ?? null,
    uniqueNumber: payload?.uniqueNumber ?? "",
  });
  return preview;
}

function createNativeDragImageFromRow(rowEl, payload) {
  return createCanvasNativeDragImage(payload, rowEl);
}

function createInlineDragPreviewFromRow(rowEl, payload) {
  return cloneRowForDragPreview(rowEl, payload, "inline");
}

function positionInlineDragPreview(eventLike) {
  if (!(activeInlineDragPreviewEl instanceof HTMLElement)) return;
  const x = Number(eventLike?.clientX);
  const y = Number(eventLike?.clientY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  activeInlineDragPreviewEl.style.transform = `translate(${x + 18}px, ${y + 14}px)`;
}

function clearRowDraggingState(containerEl = null, reason = "unknown") {
  dragDebug("clearRowDraggingState", {
    reason,
    hasActiveDraggedRow: Boolean(activeDraggedRowEl),
    hasPendingInline: Boolean(pendingInlineRowEl),
  });
  setRowDraggingClass(false);

  if (activeDraggedRowEl && activeDraggedRowEl.isConnected) {
    activeDraggedRowEl.classList.remove("is-dragging-row");
  }
  activeDraggedRowEl = null;
  if (ENABLE_INLINE_PREVIEW) {
    pendingInlineRowEl = null;
  }
  clearNativeDragImage();
  if (ENABLE_INLINE_PREVIEW) {
    clearInlineDragPreview();
  }

  const effectiveContainer =
    containerEl instanceof HTMLElement
      ? containerEl
      : (rowDragContainerEl instanceof HTMLElement ? rowDragContainerEl : document);
  const scopeEl = effectiveContainer;
  const draggingRows = scopeEl.querySelectorAll(
    ".group-row-grid.ms-draggable-row.is-dragging-row"
  );
  draggingRows.forEach((rowEl) => rowEl.classList.remove("is-dragging-row"));
}

function resolveMsProjectDragRowElement(event, forcedRowEl = null) {
  if (forcedRowEl instanceof HTMLElement) {
    return forcedRowEl;
  }

  const targetEl = getEventTargetElement(event);
  if (!(targetEl instanceof Element)) return null;

  const rowEl = targetEl.closest(".group-row-grid.ms-draggable-row");
  if (!(rowEl instanceof HTMLElement)) return null;

  return rowEl;
}

function handleMsProjectNativeDragStart(event, forcedRowEl = null) {
  if (!event) return;
  if (event[ROW_DRAG_HANDLED_FLAG]) return;

  const rowEl = resolveMsProjectDragRowElement(event, forcedRowEl);
  if (!(rowEl instanceof HTMLElement)) return;
  if (
    rowDragContainerEl instanceof HTMLElement &&
    !rowDragContainerEl.contains(rowEl)
  ) {
    return;
  }

  event[ROW_DRAG_HANDLED_FLAG] = true;

  // Pendant un clic la main bouge souvent de quelques pixels : parti d'une flèche de section,
  // ce mouvement ferait glisser la ligne et le clic serait perdu.
  if (rowPressStartedOnToggle) {
    event.preventDefault();
    return;
  }

  const payload = buildMsProjectRowDragPayload(rowEl);
  if (!payload) {
    dragDebug("dragstart:ignored-no-payload");
    event.preventDefault();
    return;
  }

  dragDebug("dragstart:active", {
    rowId: payload.rowId,
    uniqueNumber: payload.uniqueNumber,
    x: event.clientX,
    y: event.clientY,
  });

  setMsProjectRowDragData(event.dataTransfer, payload);
  if (USE_CUSTOM_DRAG_IMAGE) {
    clearNativeDragImage();
    const nativeImage = createNativeDragImageFromRow(rowEl, payload);
    if (nativeImage) {
      activeNativeDragImageEl = nativeImage;
      if (event.dataTransfer?.setDragImage) {
        event.dataTransfer.setDragImage(nativeImage, 22, 16);
        dragDebug("dragstart:setDragImage-custom");
      } else {
        clearNativeDragImage();
        dragDebug("dragstart:setDragImage-unavailable");
      }
    }
  } else {
    dragDebug("dragstart:using-browser-default-ghost");
  }

  rowEl.classList.add("is-dragging-row");
  setRowDraggingClass(true);
  activeDraggedRowEl = rowEl;
  if (ENABLE_INLINE_PREVIEW) {
    clearInlineDragPreview();
    pendingInlineRowEl = null;
    dragDebug("dragstart:inline-preview-cleared");
  }
}

function bindGlobalRowDragging() {
  if (rowDragGlobalListenersBound) return;
  rowDragGlobalListenersBound = true;
  dragDebug("bindGlobalRowDragging:bound");

  // Retient où commence chaque appui : un glisser parti d'une flèche de section est refusé.
  window.addEventListener(
    "pointerdown",
    (event) => {
      const targetEl = getEventTargetElement(event);
      rowPressStartedOnToggle =
        targetEl instanceof Element &&
        Boolean(targetEl.closest(".group-row-grid .outline-toggle"));
    },
    true
  );

  window.addEventListener(
    "pointerdown",
    (event) => {
      if (!ENABLE_INLINE_PREVIEW) return;
      if (event.button !== 0) return;
      const targetEl = getEventTargetElement(event);
      if (!(targetEl instanceof Element)) return;

      const rowEl = targetEl.closest(".group-row-grid.ms-draggable-row");
      if (!(rowEl instanceof HTMLElement)) return;
      if (
        rowDragContainerEl instanceof HTMLElement &&
        !rowDragContainerEl.contains(rowEl)
      ) {
        return;
      }

      const payload = buildMsProjectRowDragPayload(rowEl);
      if (!payload) return;

      pendingInlineRowEl = rowEl;
      clearInlineDragPreview();
      activeInlineDragPreviewEl = createInlineDragPreviewFromRow(rowEl, payload);
      positionInlineDragPreview(event);
      setRowDraggingClass(true);
      dragDebug("pointerdown:inline-preview-start", {
        rowId: payload.rowId,
        uniqueNumber: payload.uniqueNumber,
        x: event.clientX,
        y: event.clientY,
      });
    },
    true
  );

  window.addEventListener(
    "pointermove",
    (event) => {
      if (!ENABLE_INLINE_PREVIEW) return;
      if (activeDraggedRowEl) return;
      if (!pendingInlineRowEl) return;
      if ((event.buttons & 1) !== 1) {
        clearInlineDragPreview();
        pendingInlineRowEl = null;
        setRowDraggingClass(false);
        return;
      }
      positionInlineDragPreview(event);
    },
    true
  );

  window.addEventListener(
    "pointerup",
    () => {
      if (!ENABLE_INLINE_PREVIEW) return;
      if (activeDraggedRowEl) return;
      if (!pendingInlineRowEl) return;
      clearInlineDragPreview();
      pendingInlineRowEl = null;
      setRowDraggingClass(false);
    },
    true
  );

  window.addEventListener(
    "dragstart",
    (event) => {
      handleMsProjectNativeDragStart(event);
    },
    true
  );

  window.addEventListener(
    "dragover",
    (event) => {
      if (!ENABLE_INLINE_PREVIEW) return;
      if (!activeDraggedRowEl) return;
      positionInlineDragPreview(event);
    },
    true
  );

  window.addEventListener(
    "dragend",
    (event) => {
      dragDebug("dragend", {
        x: event?.clientX,
        y: event?.clientY,
      });
      clearRowDraggingState(null, "dragend");
      // La bande n'a pas suivi le défilement pendant le glisser : elle se recale.
      followViewportRows();
    },
    true
  );

  window.addEventListener(
    "blur",
    () => {
      if (!activeDraggedRowEl) return;
      dragDebug("window:blur-during-drag", {
        note: "state kept until dragend",
      });
    },
    true
  );
}

function bindRowDragging(containerEl) {
  if (!containerEl || rowDragBound) return;
  rowDragBound = true;
  rowDragContainerEl = containerEl;
  dragDebug("bindRowDragging:bound");
  bindGlobalRowDragging();
}

function buildGroupLabelElement(group) {
  const row = document.createElement("div");
  row.className = "group-row-grid";
  row.classList.add("ms-draggable-row");
  row.draggable = true;
  row.setAttribute("draggable", "true");
  row.dataset.msRowId = String(group?.rowId ?? "");
  row.dataset.msGroupId = String(group?.id ?? "");
  row.dataset.msUniqueNumber = String(group?.idLabel ?? "");
  row.dataset.msTask = String(group?.taskLabel ?? "");
  row.dataset.msXmlName = String(group?.xmlNameLabel ?? "");
  row.dataset.msStartIso = String(group?.startIso ?? "");
  row.dataset.msEndIso = String(group?.endIso ?? "");
  if (group?.isTitleRow) {
    row.classList.add("row-is-title");
  }
  // Couleur de fond reprise du planning MS Project (nuancier : services/rowStyle.js).
  // Absente : la ligne garde son aspect habituel.
  if (group?.rowStyle) {
    row.classList.add("has-row-fill");
    row.style.setProperty("--row-fill", group.rowStyle.fill);
    row.classList.toggle("row-text-white", Boolean(group.rowStyle.whiteText));
    row.classList.toggle("row-text-bold", Boolean(group.rowStyle.bold));
  }

  const id = document.createElement("div");
  id.className = "cell-id";
  id.textContent = String(group?.idLabel ?? "");

  const task = document.createElement("div");
  task.className = "cell-task";
  // `outlineDepth` absent : planning sans arborescence, cellule inchangée.
  if (group?.outlineDepth == null) {
    task.textContent = String(group?.taskLabel ?? "");
  } else {
    fillOutlineTaskCell(task, group);
  }

  const start = document.createElement("div");
  start.className = "cell-start";
  start.textContent = String(group?.startLabel ?? "");
  start.dataset.rowId = String(group?.rowId ?? "");
  start.dataset.dateField = "start";
  start.dataset.isoDate = String(group?.startIso ?? "");
  start.classList.add("editable-date-cell");
  start.title = "Cliquer pour modifier la date";

  const end = document.createElement("div");
  end.className = "cell-end";
  end.textContent = String(group?.endLabel ?? "");
  end.dataset.rowId = String(group?.rowId ?? "");
  end.dataset.dateField = "end";
  end.dataset.isoDate = String(group?.endIso ?? "");
  end.classList.add("editable-date-cell");
  end.title = "Cliquer pour modifier la date";

  const progress = document.createElement("div");
  progress.className = "cell-duration";
  progress.textContent = String(group?.durationLabel ?? "");

  const status = document.createElement("div");
  status.className = "cell-team";
  status.textContent = String(group?.teamLabel ?? "");

  // Éléments de Planning Projet reliés à la tâche : le seul nommé, « … » s'il y en a
  // plusieurs ; la liste s'affiche au survol (getPlanningLinkTooltipHtml).
  const planningLink = document.createElement("div");
  planningLink.className = "cell-planning-link";
  planningLink.textContent = String(group?.planningLink?.text ?? "");
  const linkCount = Number(group?.planningLink?.count) || 0;
  planningLink.classList.toggle("has-planning-links", linkCount > 0);
  planningLink.classList.toggle("has-several-planning-links", linkCount > 1);

  [id, task, start, end, progress, status, planningLink].forEach((cellEl) => {
    cellEl.setAttribute("draggable", "true");
  });

  row.addEventListener("dragstart", (event) => {
    dragDebug("row:dragstart", {
      rowId: row.dataset.msRowId || "",
      uniqueNumber: row.dataset.msUniqueNumber || "",
      x: event.clientX,
      y: event.clientY,
    });
    handleMsProjectNativeDragStart(event, row);
  });

  row.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    // Prevent vis-timeline from hijacking row drag gesture.
    event.stopPropagation();
  });

  row.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.stopPropagation();
  });

  row.append(id, task, start, end, progress, status, planningLink);
  return row;
}

function getTimelineContainer() {
  const el = document.getElementById("msProjectTimeline");
  if (!el) throw new Error("Conteneur #msProjectTimeline introuvable.");
  return el;
}

function computeRange(items) {
  if (!items || !items.length) return null;

  let min = null;
  let max = null;

  for (const item of items) {
    const start = toDate(item.start);
    if (!start) continue;
    const end = toDate(item.end) || start;

    if (!min || start < min) min = start;
    if (!max || end > max) max = end;
  }

  if (!min || !max) return null;

  const start = new Date(min);
  start.setHours(0, 0, 0, 0);

  const end = new Date(max);
  end.setHours(23, 59, 59, 999);

  return { start, end };
}

function startOfWeek(date) {
  const result = new Date(date);
  const day = result.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  result.setDate(result.getDate() + diffToMonday);
  result.setHours(0, 0, 0, 0);
  return result;
}

function endOfWeek(date) {
  const result = startOfWeek(date);
  result.setDate(result.getDate() + 6);
  result.setHours(23, 59, 59, 999);
  return result;
}

function computeDisplayRangeForMode(range, mode = "week") {
  if (!range?.start || !range?.end) return null;

  const paddedStart = new Date(range.start);
  paddedStart.setDate(paddedStart.getDate() - PROJECT_START_PADDING_DAYS);
  paddedStart.setHours(0, 0, 0, 0);

  const paddedEnd = new Date(range.end);
  paddedEnd.setDate(paddedEnd.getDate() + PROJECT_END_PADDING_DAYS);
  paddedEnd.setHours(23, 59, 59, 999);

  if (mode === "year") {
    return {
      start: new Date(paddedStart.getFullYear(), 0, 1),
      end: new Date(paddedEnd.getFullYear(), 11, 31, 23, 59, 59, 999),
    };
  }

  if (mode === "month") {
    return {
      start: new Date(paddedStart.getFullYear(), paddedStart.getMonth(), 1),
      end: new Date(paddedEnd.getFullYear(), paddedEnd.getMonth() + 1, 0, 23, 59, 59, 999),
    };
  }

  return {
    start: startOfWeek(paddedStart),
    end: endOfWeek(paddedEnd),
  };
}

function computeRangeCenter(range) {
  if (!range?.start || !range?.end) return null;
  return new Date((range.start.valueOf() + range.end.valueOf()) / 2);
}

function updateDateRangeDisplay() {
  if (!timelineInstance) return;

  const el = document.getElementById("current-date-range");
  if (!el) return;

  const range = timelineInstance.getWindow();
  const options = { year: "numeric", month: "long", day: "numeric" };
  el.textContent =
    `${range.start.toLocaleDateString("fr-FR", options)} - ` +
    `${range.end.toLocaleDateString("fr-FR", options)}`;
}

function getCurrentZoomMode() {
  const activeBtn = document.querySelector(".zoom-buttons button.active");
  return activeBtn?.dataset.zoom || "week";
}

function getWindowCenterDate() {
  if (!timelineInstance) return new Date();
  const windowRange = timelineInstance.getWindow();
  return new Date((windowRange.start.valueOf() + windowRange.end.valueOf()) / 2);
}

function getDynamicNavLabel(mode, anchorDate = new Date()) {
  if (mode === "week") {
    const weekStart = startOfWeek(anchorDate);
    const weekEnd = endOfWeek(anchorDate);
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    if (today >= weekStart && today <= weekEnd) {
      return "Aujourd'hui";
    }
    return weekStart.toLocaleDateString("fr-FR");
  }

  if (mode === "month") {
    const label = anchorDate.toLocaleDateString("fr-FR", {
      month: "long",
      year: "numeric",
    });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  if (mode === "year") return String(anchorDate.getFullYear());
  return "Periode";
}

function updateNavCenterButtonLabel() {
  const todayBtn = document.getElementById("btn-today");
  if (!todayBtn) return;
  todayBtn.textContent = getDynamicNavLabel(getCurrentZoomMode(), getWindowCenterDate());
}

function setActiveZoomButton(mode) {
  const buttons = document.querySelectorAll(".zoom-buttons button");
  buttons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.zoom === mode);
  });
  updateNavCenterButtonLabel();
}

function setActiveSortButton(mode) {
  const buttons = document.querySelectorAll(".sort-buttons button");
  buttons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.sort === mode);
  });
}

function fitDataWindowForMode(mode = getCurrentZoomMode()) {
  if (!timelineInstance || !dataDateRange) return false;
  const displayRange = computeDisplayRangeForMode(dataDateRange, mode);
  if (!displayRange) return false;

  timelineInstance.setWindow(displayRange.start, displayRange.end, { animation: false });
  scheduleTimelineChromeSync();
  updateDateRangeDisplay();
  updateNavCenterButtonLabel();
  updateCurrentTimeLineBounds();
  return true;
}

function setWindowForMode(mode, anchorDate = new Date()) {
  if (!timelineInstance) return;

  let start;
  let end;

  if (mode === "week") {
    const day = anchorDate.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    start = new Date(anchorDate);
    start.setDate(anchorDate.getDate() + diffToMonday);
    start.setHours(0, 0, 0, 0);

    end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
  } else if (mode === "month") {
    start = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    end = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0, 23, 59, 59, 999);
  } else if (mode === "year") {
    start = new Date(anchorDate.getFullYear(), 0, 1);
    end = new Date(anchorDate.getFullYear(), 11, 31, 23, 59, 59, 999);
  } else {
    return;
  }

  timelineInstance.setWindow(start, end, { animation: false });
  scheduleTimelineChromeSync();
  updateDateRangeDisplay();
}

function moveWindowByMode(direction) {
  if (!timelineInstance) return;

  const mode = getCurrentZoomMode();
  const anchor = getWindowCenterDate();

  if (mode === "week") {
    anchor.setDate(anchor.getDate() + direction * 7);
  } else if (mode === "month") {
    anchor.setMonth(anchor.getMonth() + direction);
  } else if (mode === "year") {
    anchor.setFullYear(anchor.getFullYear() + direction);
  }

  setWindowForMode(mode, anchor);
}

export function setMsProjectDateEditHandler(handler) {
  dateCellEditHandler = typeof handler === "function" ? handler : null;
}

// `handler(numeroUnique)` : appelé au clic sur la flèche d'une section.
export function setMsProjectOutlineToggleHandler(handler) {
  outlineToggleHandler = typeof handler === "function" ? handler : null;
}

function readRowHeight() {
  const value = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--row-height")
  );
  return value > 0 ? value : 40;
}

// Lignes du planning qui touchent l'écran. Le tableau commence en haut de la zone des lignes
// de vis-timeline ; avant le premier dessin, en haut du conteneur.
function readVisibleRows(container) {
  const rowsEl = container.querySelector(".vis-labelset") || container;
  return visibleRowRange({
    rowsTop: rowsEl.getBoundingClientRect().top,
    viewportHeight: window.innerHeight,
    rowHeight,
    rowCount: allGroups.length,
  });
}

// Redessine vis-timeline tout de suite. De lui-même il attend l'image suivante après un
// changement de lignes : pendant cette image les lignes arrivées seraient encore en bas du
// tableau et les lignes vides à leur ancienne hauteur. Une version de vis-timeline bâtie
// autrement garde simplement ce délai.
function redrawTimelineNow() {
  if (typeof timelineInstance?._origRedraw === "function") {
    timelineInstance._origRedraw();
  }
}

// Hauteur des deux lignes vides : celle des lignes qu'elles remplacent (timeline.css).
function applyRowSpacerHeights(container, top, bottom) {
  if (rowSpacerHeights.top === top && rowSpacerHeights.bottom === bottom) return;
  rowSpacerHeights = { top, bottom };
  container.style.setProperty("--ms-row-spacer-top", `${top}px`);
  container.style.setProperty("--ms-row-spacer-bottom", `${bottom}px`);
}

// Bande de lignes voulue pour ce que l'écran montre : la bande en place (le même objet) tant
// qu'elle convient.
function planCurrentRowBand(container) {
  return planRowBand({
    visible: readVisibleRows(container),
    rowCount: allGroups.length,
    current: rowBand,
    windowFrom: printingAllRows ? Infinity : undefined,
  });
}

// Une passe : la bande voulue pour ce que l'écran montre, donnée à vis-timeline. Lit le
// planning du moment (`allGroups`) : rejouée après un nouvel affichage, elle le prend en compte.
function applyRowWindow() {
  const container = getTimelineContainer();
  rowBand = planCurrentRowBand(container);
  const view = buildRowWindow({
    groups: allGroups,
    itemsByGroup: allItemsByGroup,
    band: rowBand,
    rowHeight,
  });
  applyRowSpacerHeights(container, view.topSpacerHeight, view.bottomSpacerHeight);

  return syncRowsAndBars({
    groupsDataSet,
    itemsDataSet,
    groups: view.groups,
    items: view.items,
    groupFingerprints: groupRecordFingerprints,
    itemFingerprints: itemRecordFingerprints,
  });
}

// Une synchronisation demandée pendant qu'une autre s'applique attend son tour (dataSetSync.js).
const runRowWindowSync = createSerialSync(applyRowWindow);

// Donne à vis-timeline les lignes proches de l'écran et leurs barres ; seul ce qui a changé
// depuis la dernière fois lui est renvoyé. Renvoie vrai si quelque chose a changé.
function syncRowWindow() {
  if (!groupsDataSet || !itemsDataSet) return false;

  let changed = false;
  try {
    changed = runRowWindowSync();
  } catch (error) {
    // vis-timeline n'a pas tout reçu : la bande est à refaire au prochain défilement, même
    // si les lignes visibles n'ont pas bougé.
    rowBand = null;
    throw error;
  }
  if (changed) redrawTimelineNow();
  return changed;
}

// La page a défilé ou la fenêtre a changé de taille : si les lignes visibles approchent du
// bord de la bande, vis-timeline reçoit les lignes suivantes. Rien d'autre ne bouge : la page
// garde sa hauteur, la période affichée aussi.
function followViewportRows() {
  if (!timelineInstance || !allGroups.length) return;
  // Une ligne en cours de glisser reste dans la page jusqu'au lâcher : sortie de la page,
  // elle ne ferait plus remonter la fin du glisser et la page resterait en mode « glisser ».
  // La bande se recale au lâcher.
  if (activeDraggedRowEl?.isConnected) return;

  const container = getTimelineContainer();
  if (planCurrentRowBand(container) === rowBand) return;

  const editorCell = activeDateEditor?.cellEl || null;
  const editorWasInPage = Boolean(editorCell?.isConnected);
  syncRowWindow();
  // Une date en cours de saisie sur une ligne que ce défilement vient de sortir de la page
  // est enregistrée, comme si l'on avait cliqué ailleurs. (Chrome le fait de lui-même quand
  // le champ quitte la page ; les autres navigateurs non.)
  if (editorWasInPage && activeDateEditor?.cellEl === editorCell && !editorCell.isConnected) {
    activeDateEditor.commit();
  }
}

function bindRowWindow() {
  if (rowWindowBound) return;
  rowWindowBound = true;
  window.addEventListener("scroll", followViewportRows, { passive: true });
  window.addEventListener("resize", followViewportRows);
  // Une impression prend toute la page, pas seulement ce que l'écran montre : toutes les
  // lignes y reviennent le temps d'imprimer.
  window.addEventListener("beforeprint", () => {
    printingAllRows = true;
    followViewportRows();
  });
  window.addEventListener("afterprint", () => {
    printingAllRows = false;
    followViewportRows();
  });
}

// Ligne vide de la fenêtre de lignes : pas de cellules, sa hauteur vient de la feuille de style.
function buildRowSpacerElement() {
  const spacer = document.createElement("div");
  spacer.className = "ms-row-spacer-fill";
  return spacer;
}

// `keepWindow` : garde la période affichée telle quelle (repli ou dépli d'une section), au
// lieu de la recaler sur l'étendue des tâches.
export function renderMsProjectTimeline({ groups, items }, { keepWindow = false } = {}) {
  const container = getTimelineContainer();
  bindPersistentHeader();
  bindTimelineHeaderWheelZoom();
  debugLog("Render timeline called.", {
    groups: groups?.length || 0,
    items: items?.length || 0,
  });

  if (!window.vis || !window.vis.DataSet || !window.vis.Timeline) {
    throw new Error("vis-timeline non charge.");
  }

  if (!timelineInstance) {
    groupsDataSet = new window.vis.DataSet([]);
    itemsDataSet = new window.vis.DataSet([]);

    timelineInstance = new window.vis.Timeline(container, itemsDataSet, groupsDataSet, {
      locale: "fr",
      orientation: {
        axis: "top",
        item: "top",
      },
      stack: false,
      multiselect: false,
      selectable: true,
      editable: {
        add: false,
        remove: false,
        updateGroup: false,
        updateTime: false,
      },
      groupHeightMode: "fixed",
      margin: {
        item: { horizontal: 2, vertical: 4 },
        axis: 8,
      },
      showCurrentTime: true,
      zoomable: false,
      moveable: true,
      verticalScroll: true,
      // Tooltips natifs vis-timeline désactivés : un seul système de tooltip
      // délégué (bindHoverTooltip) gère l'affichage au survol.
      showTooltips: false,
      groupTemplate: (group) => (
        group?.isRowSpacer ? buildRowSpacerElement() : buildGroupLabelElement(group)
      ),
      groupOrder: (a, b) => a.sortIndex - b.sortIndex,
    });
    debugLog("vis Timeline instance created.");
    // Quand des lignes arrivent ou partent (repli, dépli), seules celles-là sont déplacées
    // dans la page, au lieu de toutes (voir groupOrder.js).
    installInPlaceGroupOrdering(timelineInstance);
    bindDebugTimelineEvents();
    bindHoverTooltip(container);
    bindDateCellEditing(container);
    bindOutlineToggle(container);
    bindRowDragging(container);
  }

  // vis-timeline ne reçoit que les lignes proches de l'écran, et seulement ce qui a changé :
  // le reste du planning attend ici que la page défile jusqu'à lui.
  allGroups = groups || [];
  allItemsByGroup = indexItemsByGroup(items || []);
  rowHeight = readRowHeight();
  bindRowWindow();
  syncRowWindow();
  debugLog("Datasets updated.", {
    groupCount: groupsDataSet.length,
    itemCount: itemsDataSet.length,
  });

  requestAnimationFrame(() => {
    // Un repli ne change le contenu d'aucune barre et vis-timeline s'est déjà redessiné à
    // la mise à jour des lignes : lui faire remesurer toutes les barres et rattacher toutes
    // les lignes une seconde fois doublerait le temps du clic.
    if (!keepWindow) timelineInstance.redraw();
    syncTimelineChrome(container);
    decorateRenderedTimelineItems(container);
    syncNativeItemTitles(container);
    bindItemHoverInteractions(container);
    debugLog("Timeline redraw completed.");

    // Replier une section masque des lignes sans changer les tâches : rien à recaler.
    if (!keepWindow) {
      const range = computeRange(items || []);
      if (range) {
        dataDateRange = range;
        dataAnchorDate = computeRangeCenter(range);
        fitDataWindowForMode(getCurrentZoomMode());
      } else if ((groups || []).length) {
        dataDateRange = null;
        dataAnchorDate = new Date();
        setWindowForMode(getCurrentZoomMode(), dataAnchorDate);
      } else {
        dataDateRange = null;
        dataAnchorDate = null;
      }
    }

    updateDateRangeDisplay();
    updateNavCenterButtonLabel();
    updateCurrentTimeLineBounds();
  });
}

export function bindTimelineToolbar({ onSortChange = null } = {}) {
  if (toolbarListenersBound) return;
  toolbarListenersBound = true;

  const prevBtn = document.getElementById("btn-prev");
  const todayBtn = document.getElementById("btn-today");
  const nextBtn = document.getElementById("btn-next");
  const zoomButtons = document.querySelectorAll(".zoom-buttons button");
  const sortButtons = document.querySelectorAll(".sort-buttons button");

  prevBtn?.addEventListener("click", () => {
    moveWindowByMode(-1);
  });

  nextBtn?.addEventListener("click", () => {
    moveWindowByMode(1);
  });

  todayBtn?.addEventListener("click", () => {
    if (!fitDataWindowForMode(getCurrentZoomMode())) {
      setWindowForMode(getCurrentZoomMode(), dataAnchorDate || getWindowCenterDate());
    }
  });

  zoomButtons.forEach((btn) => {
    btn.addEventListener("click", (event) => {
      const mode = event.currentTarget?.dataset?.zoom;
      if (!mode) return;
      setActiveZoomButton(mode);
      if (!fitDataWindowForMode(mode)) {
        setWindowForMode(mode, dataAnchorDate || new Date());
      }
    });
  });

  sortButtons.forEach((btn) => {
    btn.addEventListener("click", (event) => {
      const mode = event.currentTarget?.dataset?.sort;
      if (!mode) return;
      setActiveSortButton(mode);
      if (typeof onSortChange === "function") {
        onSortChange(mode);
      }
    });
  });

  if (timelineInstance) {
    timelineInstance.on("rangechange", () => {
      requestChromeSync();
      updateDateRangeDisplay();
      updateNavCenterButtonLabel();
    });

    timelineInstance.on("rangechanged", () => {
      requestChromeSync();
      updateDateRangeDisplay();
      updateNavCenterButtonLabel();
    });
  }

  updateNavCenterButtonLabel();
  updateDateRangeDisplay();
  setActiveSortButton("xml-order");
}

// Des colonnes du tableau ont changé de largeur : le volet gauche a suivi (sa largeur est la
// somme des --col-*), vis-timeline remesure la place du planning et l'axe du haut se recale.
export function refreshMsProjectTimelineLayout() {
  if (!timelineInstance) return;
  timelineInstance.redraw();
  requestChromeSync();
}

export function clearMsProjectTimeline() {
  if (groupsDataSet) groupsDataSet.clear();
  if (itemsDataSet) itemsDataSet.clear();
  groupRecordFingerprints.clear();
  itemRecordFingerprints.clear();
  allGroups = [];
  allItemsByGroup = new Map();
  rowBand = null;

  const rangeEl = document.getElementById("current-date-range");
  if (rangeEl) rangeEl.textContent = "";

  hideHoverTooltip();
}
