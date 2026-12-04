// Largeur réglable des colonnes du tableau : le réglage de Planning Projet (poignée sur le bord
// droit de chaque titre, double-clic = largeur par défaut), branché sur les colonnes de MS Project.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const widgetDir = path.join(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(widgetDir, ...parts), "utf8");
const moduleDir = path.join(widgetDir, "assets", "js", "ui");
const moduleUrl = pathToFileURL(path.join(moduleDir, "columnWidths.js")).href;
const fakeDomUrl = pathToFileURL(
  path.join(widgetDir, "..", "Planning Projet", "tests", "helpers", "fakeDom.mjs")
).href;

const STORAGE_KEY = "ms-project.column-widths";
// Largeurs de la feuille de style (styles.css, :root).
const DEFAULTS = { id: 56, task: 280, start: 116, end: 116, duration: 64, team: 84, "planning-link": 140 };
const PAD_X = 4;

function fakeStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

// `headerLeft` : bord gauche du tableau dans la fenêtre (la page peut le décaler).
async function setup({ storage = fakeStorage(), viewportWidth = 1600, headerLeft = 0 } = {}) {
  const [{ bindMsProjectColumnWidths, MS_PROJECT_COLUMNS }, { FakeElement, createFakeEnvironment, dispatch }] =
    await Promise.all([import(moduleUrl), import(fakeDomUrl)]);
  const env = createFakeEnvironment();
  const root = env.doc.documentElement;
  const inline = new Map();
  root.style = {
    setProperty: (name, value) => inline.set(name, String(value)),
    removeProperty: (name) => inline.delete(name),
    getPropertyValue: (name) => inline.get(name) || "",
  };
  const width = (key) => Number.parseFloat(inline.get(`--col-${key}`)) || DEFAULTS[key];
  const header = new FakeElement("div", "ms-project-header-left");
  const cells = new Map();
  MS_PROJECT_COLUMNS.forEach(({ key }) => {
    cells.set(key, header.appendChild(new FakeElement("div", `hcol c-${key}`)));
  });
  // Titres posés de gauche à droite comme dans la page, aux largeurs affichées.
  function layOut() {
    let left = headerLeft + PAD_X;
    cells.forEach((cell, key) => {
      cell.rect = { left, top: 0, width: width(key), height: 40 };
      left += width(key);
    });
    header.rect = { left: headerLeft, top: 0, width: left + PAD_X - headerLeft, height: 40 };
  }
  layOut();
  const windowListeners = new Map();
  const win = {
    ...env.win,
    innerWidth: viewportWidth,
    getComputedStyle: () => ({
      getPropertyValue: (name) => {
        if (inline.has(name)) return inline.get(name);
        if (name === "--left-pad-x") return `${PAD_X}px`;
        const key = name.replace(/^--col-/, "");
        return key in DEFAULTS ? `${DEFAULTS[key]}px` : "";
      },
    }),
    addEventListener: (type, listener) => {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(listener);
    },
  };
  const layoutChanges = [];
  const api = bindMsProjectColumnWidths({
    header,
    root,
    doc: env.doc,
    win,
    storage,
    onLayoutChange: () => layoutChanges.push(MS_PROJECT_COLUMNS.map(({ key }) => width(key))),
  });
  const handleOf = (key) => cells.get(key).children.find((child) => child.classList.contains("planning-col-resize"));
  const stored = () => {
    const raw = storage.getItem(STORAGE_KEY);
    return raw == null ? null : JSON.parse(raw);
  };
  const resizeWindow = (nextWidth) => {
    win.innerWidth = nextWidth;
    (windowListeners.get("resize") || []).forEach((listener) => listener({ type: "resize" }));
  };
  return { api, env, win, inline, cells, handleOf, layoutChanges, layOut, stored, resizeWindow, dispatch, MS_PROJECT_COLUMNS };
}

function drag({ dispatch }, handle, fromX, toX) {
  dispatch(handle, "pointerdown", { button: 0, clientX: fromX, pointerId: 3 });
  dispatch(handle, "pointermove", { clientX: toX, pointerId: 3, buttons: 1 });
  dispatch(handle, "pointerup", { clientX: toX, pointerId: 3 });
}

test("les colonnes réglables sont celles de l'en-tête, dans le même ordre et avec le même titre", async () => {
  const { MS_PROJECT_COLUMNS } = await import(moduleUrl);
  const html = read("Index.html");
  const left = html.slice(
    html.indexOf('<div class="ms-project-header-left">'),
    html.indexOf('<div class="ms-project-header-right"')
  );
  const header = [...left.matchAll(/class="hcol c-([a-z-]+)">([^<]+)</g)].map((match) => ({
    key: match[1],
    label: match[2],
  }));
  assert.equal(header.length, 7);
  assert.deepEqual(MS_PROJECT_COLUMNS.map(({ key, label }) => ({ key, label })), header);
});

test("chaque colonne a sa variable de largeur, sur grand écran comme sur écran étroit, et toutes les grilles la suivent", async () => {
  const { MS_PROJECT_COLUMNS } = await import(moduleUrl);
  const css = read("assets", "css", "styles.css");
  const service = read("assets", "js", "services", "msProjectService.js");
  const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
  const narrowStart = css.indexOf("@media (max-width: 1320px)");
  const narrowBlock = css.slice(narrowStart, css.indexOf("}", narrowStart));
  const columnsVars = MS_PROJECT_COLUMNS.map(({ key }) => `var(--col-${key})`);

  MS_PROJECT_COLUMNS.forEach(({ key }) => {
    assert.match(rootBlock, new RegExp(`--col-${key}: \\d+px;`), `--col-${key} absente de :root`);
    assert.match(narrowBlock, new RegExp(`--col-${key}: \\d+px;`), `--col-${key} absente de l'écran étroit`);
  });
  const grids = [...css.matchAll(/grid-template-columns:\s*var\(--col-id\)[^;]*;/g)].map((match) => match[0]);
  assert.equal(grids.length, 3);
  grids.forEach((grid) => assert.ok(grid.includes(columnsVars.join(" ")), grid));
  assert.ok(service.includes(`grid-template-columns:${columnsVars.join(" ")};`), "grille des lignes");
  assert.ok(css.includes(`--left-grid-width: calc(${columnsVars.join(" + ")});`), "largeur du tableau");
});

// Planning Projet a déjà ce réglage : MS Project s'en sert au lieu d'en tenir une copie.
test("le réglage est celui de Planning Projet, importé à une adresse qui existe", () => {
  const source = read("assets", "js", "ui", "columnWidths.js");
  const specifiers = [...source.matchAll(/from\s+"(\.{1,2}\/[^"]+)"/g)].map((match) => match[1]);
  assert.ok(specifiers.includes("../../../../Planning Projet/assets/js/ui/planningColumnResize.js"));
  assert.ok(specifiers.includes("../../../../Planning Projet/assets/js/services/planningColumnWidths.js"));
  specifiers.forEach((specifier) => {
    assert.ok(fs.existsSync(path.resolve(moduleDir, specifier)), `module introuvable : ${specifier}`);
  });
});

test("chaque titre de colonne reçoit une poignée qui nomme sa colonne", async () => {
  const { handleOf, MS_PROJECT_COLUMNS } = await setup();
  MS_PROJECT_COLUMNS.forEach(({ key, label }) => {
    const handle = handleOf(key);
    assert.ok(handle, `pas de poignée pour ${key}`);
    assert.ok(handle.title.includes(`« ${label} »`), handle.title);
  });
});

test("glisser une poignée règle la colonne et la mémorise à part de Planning Projet", async () => {
  const storage = fakeStorage({ "planning-projet.structure.column-widths": JSON.stringify({ task: 400 }) });
  const ctx = await setup({ storage });
  drag(ctx, ctx.handleOf("task"), 340, 400);
  assert.equal(ctx.inline.get("--col-task"), "340px");
  assert.deepEqual(ctx.stored(), { task: 340 });
  assert.equal(storage.getItem("planning-projet.structure.column-widths"), JSON.stringify({ task: 400 }));
});

test("la timeline est remesurée à la fin d'un glisser qui a bougé, pas pour un simple clic", async () => {
  const ctx = await setup();
  const handle = ctx.handleOf("planning-link");
  ctx.dispatch(handle, "pointerdown", { button: 0, clientX: 820, pointerId: 3 });
  ctx.dispatch(handle, "pointerup", { clientX: 820, pointerId: 3 });
  assert.deepEqual(ctx.layoutChanges, []);

  ctx.dispatch(handle, "pointerdown", { button: 0, clientX: 820, pointerId: 3 });
  ctx.dispatch(handle, "pointermove", { clientX: 880, pointerId: 3, buttons: 1 });
  assert.deepEqual(ctx.layoutChanges, [], "rien n'est redessiné pendant le glisser");
  ctx.dispatch(handle, "pointerup", { clientX: 880, pointerId: 3 });
  assert.equal(ctx.layoutChanges.length, 1);
  assert.equal(ctx.layoutChanges[0].at(-1), 200);
});

test("un double-clic rend sa largeur à la colonne et remesure la timeline", async () => {
  const ctx = await setup({ storage: fakeStorage({ [STORAGE_KEY]: JSON.stringify({ team: 150 }) }) });
  assert.equal(ctx.inline.get("--col-team"), "150px");
  ctx.dispatch(ctx.handleOf("team"), "dblclick", {});
  assert.equal(ctx.inline.has("--col-team"), false);
  assert.equal(ctx.stored(), null);
  assert.equal(ctx.layoutChanges.length, 1);
});

// Toutes les colonnes restent affichées (pas de séparateur qui en cache, comme dans Planning
// Projet) : c'est le tableau entier qui doit laisser 320 px à la timeline, pas seulement le bord de
// la colonne réglée. Fenêtre de 1200 px : le tableau (864 px) peut aller jusqu'à 880 px.
test("une colonne ne s'élargit pas au point de pousser la timeline hors de la fenêtre", async () => {
  const ctx = await setup({ viewportWidth: 1200, headerLeft: 30 });
  drag(ctx, ctx.handleOf("task"), 370, 1500);
  assert.equal(ctx.inline.get("--col-task"), "296px");
});

test("le tableau ne grandit pas au-delà de la fenêtre moins 320 px, ou de ce qu'il occupe déjà", async () => {
  const { maxTableColumnWidth } = await import(moduleUrl);
  assert.equal(maxTableColumnWidth({ width: 280, paneWidth: 864, viewportWidth: 1200 }), 296);
  assert.equal(maxTableColumnWidth({ width: 280, paneWidth: 864, viewportWidth: 1700 }), 796);
  // Fenêtre étroite où le tableau prend déjà plus que sa place : il ne grandit plus, mais ne
  // force pas la colonne à rétrécir.
  assert.equal(maxTableColumnWidth({ width: 280, paneWidth: 864, viewportWidth: 1000 }), 280);
});

// Colonne élargie sur un grand écran, widget rouvert dans une fenêtre de 1200 px : elle est
// affichée à ce qui tient, la largeur mémorisée reste celle de l'utilisateur.
test("à l'ouverture, une colonne mémorisée trop large est ramenée à ce qui tient", async () => {
  const ctx = await setup({ viewportWidth: 1200, storage: fakeStorage({ [STORAGE_KEY]: JSON.stringify({ task: 1540 }) }) });
  assert.equal(ctx.inline.get("--col-task"), "296px");
  assert.deepEqual(ctx.stored(), { task: 1540 });
});

test("ajustées à la fenêtre, les colonnes élargies tiennent toutes, les premières servies d'abord", async () => {
  const { fitTableColumnWidths } = await import(moduleUrl);
  const fit = (custom, viewportWidth) => fitTableColumnWidths({ custom, defaults: DEFAULTS, viewportWidth, padX: PAD_X });
  // Tableau d'au plus 880 px : « Tache » prend ce qui reste, « Planning Projet » garde sa largeur
  // d'origine.
  assert.deepEqual(fit({ task: 400, "planning-link": 300 }, 1200), { task: 296, "planning-link": 140 });
  // Une colonne rétrécie le reste et laisse sa place aux autres.
  assert.deepEqual(fit({ id: 40, task: 400 }, 1200), { id: 40, task: 312 });
  // Fenêtre plus étroite que le tableau d'origine : les colonnes élargies reviennent à leur largeur
  // d'origine, sans descendre en dessous ; une colonne rétrécie reste rétrécie.
  assert.deepEqual(fit({ task: 400, team: 50 }, 900), { task: 280, team: 50 });
  // Assez de place : les largeurs de l'utilisateur telles quelles.
  assert.deepEqual(fit({ task: 400, "planning-link": 300 }, 1900), { task: 400, "planning-link": 300 });
  // Cadre encore masqué, fenêtre sans largeur : rien à quoi ajuster.
  assert.deepEqual(fit({ task: 1540 }, 0), { task: 1540 });
});

test("la fenêtre change de largeur : les colonnes réglées sont réajustées et la timeline remesurée, une fois par image", async () => {
  const ctx = await setup({ viewportWidth: 1200, storage: fakeStorage({ [STORAGE_KEY]: JSON.stringify({ task: 1540 }) }) });
  ctx.resizeWindow(1900);
  ctx.resizeWindow(2600);
  assert.equal(ctx.inline.get("--col-task"), "296px", "réajusté à l'image suivante");
  ctx.env.runFrames();
  assert.equal(ctx.inline.get("--col-task"), "1540px");
  assert.equal(ctx.layoutChanges.length, 1);
});

test("une fenêtre qui change sans toucher aux colonnes ne redessine rien", async () => {
  const unset = await setup();
  unset.resizeWindow(1200);
  unset.env.runFrames();
  assert.deepEqual(unset.layoutChanges, []);

  const fitting = await setup({ storage: fakeStorage({ [STORAGE_KEY]: JSON.stringify({ task: 300 }) }) });
  fitting.resizeWindow(1700);
  fitting.env.runFrames();
  assert.equal(fitting.inline.get("--col-task"), "300px");
  assert.deepEqual(fitting.layoutChanges, []);
});

test("sans titre de colonnes dans la page, rien n'est branché", async () => {
  const { bindMsProjectColumnWidths } = await import(moduleUrl);
  assert.equal(bindMsProjectColumnWidths({ header: null, root: null, win: {}, storage: null }), null);
});

test("la page règle les colonnes dès le démarrage et remesure la timeline après un réglage", () => {
  const main = read("assets", "js", "main.js");
  const timeline = read("assets", "js", "ui", "timeline.js");
  assert.match(main, /import \{ bindMsProjectColumnWidths \} from "\.\/ui\/columnWidths\.js";/);
  const bootstrap = main.slice(main.indexOf("async function bootstrap() {"));
  const call = bootstrap.indexOf("bindMsProjectColumnWidths({");
  assert.ok(call >= 0, "appel absent du démarrage");
  assert.ok(call < bootstrap.indexOf("await refreshMsProject();"), "les largeurs doivent être posées avant le chargement");
  assert.match(bootstrap, /onLayoutChange: refreshMsProjectTimelineLayout/);
  assert.match(bootstrap, /storage: getBrowserStorage\(\)/);

  const start = timeline.indexOf("export function refreshMsProjectTimelineLayout() {");
  assert.ok(start >= 0, "refreshMsProjectTimelineLayout absente de timeline.js");
  const body = timeline.slice(start, timeline.indexOf("\n}", start));
  assert.match(body, /timelineInstance\.redraw\(\)/);
  assert.match(body, /requestChromeSync\(\)/);
});

// Même poignée que dans Planning Projet : mêmes règles, recopiées telles quelles.
test("styles : la poignée et le curseur de glisser sont ceux de Planning Projet", () => {
  const planningCss = fs.readFileSync(path.join(widgetDir, "..", "Planning Projet", "assets", "css", "styles.css"), "utf8");
  const css = read("assets", "css", "timeline.css");
  const rule = (source, selector) => {
    const start = source.indexOf(`\n${selector} {`);
    assert.ok(start >= 0, `règle absente : ${selector}`);
    return source.slice(start, source.indexOf("}", start) + 1).replace(/\r/g, "");
  };
  [
    ".planning-col-resize",
    ".planning-col-resize::after",
    ".planning-col-resize:hover::after,\nhtml.is-planning-col-resizing .planning-col-resize:active::after",
  ].forEach((selector) => assert.equal(rule(css, selector), rule(planningCss, selector)));
  assert.match(css, /\.ms-project-header-left \.hcol \{\s*position: relative;\s*\}/);
  assert.match(
    css,
    /html\.is-planning-col-resizing,\s*\nhtml\.is-planning-col-resizing \* \{\s*cursor: col-resize !important;\s*user-select: none !important;\s*\}/
  );
});
