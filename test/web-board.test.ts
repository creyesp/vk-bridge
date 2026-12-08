import { test } from "node:test";
import assert from "node:assert/strict";
import { dropAction, yoursKind, themeBarColors, boardScroll, restoreBoardScroll } from "../src/web/board.js";

test("dropAction: a «Esperando a otros» o «Terminadas» pone el estado; a «Te toca» lo saca; a «Trabajando» o a la misma columna, nada", () => {
  const c = (col: string, manual?: object) => ({ col, manual });
  assert.deepEqual(dropAction(c("yours"), "waiting"), { state: "waiting" });
  assert.deepEqual(dropAction(c("yours"), "done"), { state: "done" });
  assert.deepEqual(dropAction(c("waiting", { state: "waiting" }), "yours"), { state: null });
  assert.deepEqual(dropAction(c("done", { state: "done" }), "yours"), { state: null });
  assert.equal(dropAction(c("done"), "yours"), null); // se cerró sola: no hay nada que sacar
  assert.equal(dropAction(c("yours"), "working"), null);
  assert.equal(dropAction(c("waiting", { state: "waiting" }), "waiting"), null);
  assert.deepEqual(dropAction(c("waiting", { state: "waiting" }), "done"), { state: "done" });
});

test("yoursKind: un pedido pendiente es acción tuya; si no, terminó de responder", () => {
  assert.equal(yoursKind({ pending: { actionable: true } }), "action");
  assert.equal(yoursKind({ pending: { actionable: false } }), "action"); // pidió en la terminal: igual espera algo tuyo
  assert.equal(yoursKind({}), "replied");
  assert.equal(yoursKind({ asks: true }), "action"); // el cierre de la app dejó una pregunta
});

test("sortCards: por prioridad (alta, media, baja, sin), y dentro de cada una lo más reciente arriba", async () => {
  const { sortCards } = await import("../src/web/board.js");
  const c = (id, priority, updatedAt, project = "p") => ({ sessionId: id, priority, updatedAt, project });
  const cards = [c("a", undefined, "2026-12-01T10:00:00Z"), c("b", "low", "2026-12-01T11:00:00Z"), c("c", "high", "2026-12-01T09:00:00Z"),
    c("d", "high", "2026-12-01T12:00:00Z"), c("e", "medium", "2026-12-01T08:00:00Z", "a")];
  assert.deepEqual(sortCards(cards, "priority").map((x) => x.sessionId), ["d", "c", "e", "b", "a"]);
  assert.deepEqual(sortCards(cards, "recent").map((x) => x.sessionId), ["d", "b", "a", "c", "e"]);
  assert.deepEqual(sortCards(cards, "oldest").map((x) => x.sessionId), ["e", "c", "a", "b", "d"]);
  assert.deepEqual(sortCards(cards, "project").map((x) => x.sessionId), ["e", "d", "c", "b", "a"]); // por proyecto, y adentro por prioridad
  assert.deepEqual(cards.map((x) => x.sessionId), ["a", "b", "c", "d", "e"]); // no toca la lista original
});

test("coordinatorGroups: cada coordinadora con sus descendientes de la misma máquina, repartidas por columna", async () => {
  const { coordinatorGroups } = await import("../src/web/board.js");
  const c = (id, o = {}) => ({ sessionId: id, machine: "mac", col: "working", updatedAt: "2026-12-01T10:00:00Z", project: "p", ...o });
  const all = [
    c("K", { coordinator: true }), c("h1", { parentSessionId: "K", col: "yours" }), c("n1", { parentSessionId: "h1", col: "done" }),
    c("h2", { parentSessionId: "K", col: "waiting", priority: "high" }), c("otra", { parentSessionId: "K", machine: "linux" }),
    c("K2", { coordinator: true, machine: "linux", priority: "high" }), c("suelta"),
  ];
  const g = coordinatorGroups(all, "priority");
  assert.deepEqual(g.map((x) => x.coord.sessionId), ["K2", "K"]);
  const k = g[1];
  assert.equal(k.total, 3);
  assert.deepEqual(Object.fromEntries(Object.entries(k.byCol).map(([col, xs]) => [col, xs.map((x) => x.sessionId)])),
    { working: [], yours: ["h1"], waiting: ["h2"], done: ["n1"] });
  assert.equal(g[0].total, 0); // «otra» dice venir de K, pero K es de mac y ella de linux: no es su hija
});

test("newSessionDefaults: máquina y carpeta de la sesión más reciente del proyecto, prefiriendo una máquina conectada", async () => {
  const { newSessionDefaults } = await import("../src/web/board.js");
  const c = (id, machine, cwd, updatedAt, connected = true, project = "os") => ({ sessionId: id, machine, cwd, updatedAt, machineConnected: connected, project });
  const cards = [
    c("a", "mac", "/Users/x/os", "2026-12-01T10:00:00Z"),
    c("b", "linux", "/home/x/os", "2026-12-02T10:00:00Z", false),
    c("c", "mac", "/Users/x/os/.claude/worktrees/feat-1", "2026-12-01T12:00:00Z"),
    c("d", "mac", "/Users/x/dl", "2026-12-03T10:00:00Z", true, "dl"),
  ];
  assert.deepEqual(newSessionDefaults(cards, "os"), { machine: "mac", cwd: "/Users/x/os" }); // el repo, no el worktree de otra sesión
  assert.deepEqual(newSessionDefaults([cards[1]], "os"), { machine: "linux", cwd: "/home/x/os" }); // sin conectada, igual propone
  assert.deepEqual(newSessionDefaults(cards, "nada"), {});
});

import { draftTitle } from "../src/web/board.js";
test("visibleDrafts: los mismos filtros de proyecto, máquina y búsqueda; los de una coordinadora van con ella", async () => {
  const { visibleDrafts, draftsOf } = await import("../src/web/board.js");
  const d = (id, o = {}) => ({ id, title: "", prompt: "p", project: "os", machine: "mac", updatedAt: "2026-12-02T10:00:00Z", ...o });
  const ds = [d("a", { title: "Historial" }), d("b", { project: "dl", updatedAt: "2026-12-02T11:00:00Z" }), d("c", { machine: "linux", prompt: "revisar horas" }), d("k", { parent: { machine: "mac", sessionId: "K" } })];
  assert.deepEqual(visibleDrafts(ds, {}, "").map((x) => x.id), ["b", "a", "c", "k"]);
  assert.deepEqual(visibleDrafts(ds, { project: "os", machine: "mac" }, "").map((x) => x.id), ["a", "k"]);
  assert.deepEqual(visibleDrafts(ds, {}, "HORAS").map((x) => x.id), ["c"]);
  assert.deepEqual(draftsOf(ds, { machine: "mac", sessionId: "K" }).map((x) => x.id), ["k"]);
  assert.equal(draftTitle(d("x", { prompt: "Una idea larga\nsegunda línea" })), "Una idea larga");
});

test("pendingGroups: lo pendiente en orden de urgencia, cada grupo por prioridad; los vacíos no salen", async () => {
  const { pendingGroups } = await import("../src/web/board.js");
  const c = (id, col, o = {}) => ({ sessionId: id, col, updatedAt: "2026-12-02T10:00:00Z", ...o });
  const cards = [c("w", "working"), c("r", "yours"), c("act", "yours", { pending: { kind: "permission" } }), c("e", "waiting"), c("hi", "yours", { priority: "high", updatedAt: "2026-12-01T00:00:00Z" }), c("ok", "done"), c("q", "yours", { asks: true })];
  const drafts = [{ id: "d", title: "Idea", prompt: "x", updatedAt: "2026-12-02T09:00:00Z" }];
  const g = pendingGroups(cards, drafts);
  assert.deepEqual(g.map((x) => x.label).slice(0, 2), ["Decidir", "Revisar"]);
  assert.deepEqual(g.map((x) => [x.key, x.items.map((i) => i.sessionId ?? i.id)]), [
    ["action", ["act", "q"]], ["replied", ["hi", "r"]], ["waiting", ["e"]], ["working", ["w"]], ["drafts", ["d"]],
  ]);
  assert.deepEqual(pendingGroups([], []), []);
});

test("sortCards: lo fijado va arriba con cualquier orden", async () => {
  const { sortCards } = await import("../src/web/board.js");
  const c = (id, o = {}) => ({ sessionId: id, updatedAt: "2026-12-02T10:00:00Z", project: "p", ...o });
  const cards = [c("a", { updatedAt: "2026-12-02T12:00:00Z" }), c("b", { pinned: true, updatedAt: "2026-12-01T00:00:00Z" }), c("h", { priority: "high" })];
  assert.deepEqual(sortCards(cards, "recent").map((x) => x.sessionId), ["b", "a", "h"]);
  assert.deepEqual(sortCards(cards, "priority").map((x) => x.sessionId), ["b", "h", "a"]);
});

test("parentCandidates: sesiones de la misma máquina, sin ella misma ni sus descendientes; primero coordinadoras y su proyecto", async () => {
  const { parentCandidates } = await import("../src/web/board.js");
  const c = (id, o = {}) => ({ sessionId: id, machine: "mac", project: "os", title: id, updatedAt: "2026-12-02T10:00:00Z", ...o });
  const me = c("me");
  const cards = [me, c("hija", { parentSessionId: "me" }), c("nieta", { parentSessionId: "hija" }), c("otra"), c("K", { coordinator: true, project: "dl" }),
    c("linux", { machine: "linux" }), c("dl", { project: "dl", updatedAt: "2026-12-02T11:00:00Z" })];
  assert.deepEqual(parentCandidates(cards, me).map((x) => x.sessionId), ["K", "otra", "dl"]);
});

test("filtros con selección múltiple: dentro de un filtro es «o», entre filtros es «y»; prender y apagar un chip", async () => {
  const { matchesFilters, toggleFilter, filtersActive, visibleDrafts } = await import("../src/web/board.js");
  const c = (o) => ({ col: "working", project: "os", machine: "mac", agent: "claude", title: "t", branch: "", ...o });
  const f = { status: [], project: ["os", "dl"], machine: ["linux"], agent: [] };
  assert.equal(matchesFilters(c({ machine: "linux" }), f, ""), true);
  assert.equal(matchesFilters(c({ machine: "linux", project: "um" }), f, ""), false);
  assert.equal(matchesFilters(c({}), f, ""), false); // mac
  assert.equal(matchesFilters(c({ title: "Historial" }), { status: [], project: [], machine: [], agent: [] }, "histo"), true);
  assert.equal(matchesFilters(c({}), { status: "", project: "os", machine: "", agent: "" }, ""), true); // un valor suelto también sirve
  const g = toggleFilter(toggleFilter(f, "project", "um"), "project", "os");
  assert.deepEqual(g.project, ["dl", "um"]);
  assert.deepEqual(f.project, ["os", "dl"]); // no toca el original
  assert.equal(filtersActive({ status: [], project: [], machine: [], agent: [] }), false);
  assert.equal(filtersActive(g), true);
  assert.deepEqual(visibleDrafts([{ id: "a", project: "dl", machine: "linux", title: "", prompt: "" }, { id: "b", project: "um", machine: "linux", title: "", prompt: "" }], f, "").map((d) => d.id), ["a"]);
});

test("workspaces: qué está en el elegido, y qué cuentas preguntar (solo si hay más de un workspace)", async () => {
  const { inWorkspace, accountsToAsk } = await import("../src/web/board.js");
  assert.equal(inWorkspace({ workspace: "w2" }, "w2"), true);
  assert.equal(inWorkspace({}, "main"), true); // sin dato: el principal
  assert.equal(inWorkspace({ workspace: "main" }, "w2"), false);
  const accounts = [{ machine: "mac", account: ".claude", workspace: "main" }, { machine: "mac", account: ".claude-personal" }];
  assert.deepEqual(accountsToAsk(accounts, [{ id: "main" }]), []);
  assert.deepEqual(accountsToAsk(accounts, [{ id: "main" }, { id: "w2" }]).map((a) => a.account), [".claude-personal"]);
});

test("sideGroups: las carpetas del workspace primero, con sus sesiones y las hijas de esas; el resto por proyecto", async () => {
  const { sideGroups } = await import("../src/web/board.js");
  const c = (id, o = {}) => ({ sessionId: id, machine: "mac", project: "os", updatedAt: "2026-12-02T10:00:00Z", title: id, ...o });
  const cards = [c("a", { folder: "f1" }), c("hija", { parentSessionId: "a" }), c("b"), c("d", { project: "dl" }), c("x", { folder: "f-otro-ws" })];
  const folders = [{ id: "f1", name: "Clientes", workspace: "main" }, { id: "f2", name: "Vacía", workspace: "main" }, { id: "f-otro-ws", name: "Otra", workspace: "w2" }];
  const g = sideGroups(cards, folders, "main", (x, y) => x.sessionId.localeCompare(y.sessionId));
  assert.deepEqual(g.folders.map((f) => [f.folder.name, f.items.map((i) => [i.card.sessionId, i.depth])]), [["Clientes", [["a", 0], ["hija", 1]]], ["Vacía", []]]);
  assert.deepEqual(g.projects.map((p) => [p.project, p.items.map((i) => i.card.sessionId)]), [["dl", ["d"]], ["os", ["b", "x"]]]); // la carpeta de otro workspace no cuenta
});

// UX etapa 3: el shell. Qué modo, qué barra y dónde va el panel de la sesión según el ancho.
test("shellMode: celular, tablet, laptop o monitor por el ancho de la ventana", async () => {
  const { shellMode } = await import("../src/web/board.js");
  assert.deepEqual([320, 767, 768, 1024, 1279, 1280, 1440, 1919, 1920, 2560].map(shellMode),
    ["phone", "phone", "tablet", "tablet", "tablet", "laptop", "laptop", "laptop", "monitor", "monitor"]);
});

test("sidebarLayout: sin barra en el celular (va en «Más»); plegada a 56 px en tablet; 240 o 264 en laptop y monitor, salvo que se pliegue", async () => {
  const { sidebarLayout } = await import("../src/web/board.js");
  assert.deepEqual(sidebarLayout("phone", false, false), { width: 0, folded: false, overlay: false }, "el riel le comía 56 px al tablero");
  assert.deepEqual(sidebarLayout("phone", true, true), { width: 0, folded: false, overlay: false }, "ni plegar ni asomar: la barra entera va en la hoja «Más»");
  assert.deepEqual(sidebarLayout("tablet", false, false), { width: 56, folded: true, overlay: false });
  assert.deepEqual(sidebarLayout("tablet", false, true), { width: 56, folded: false, overlay: true }, "desplegada en tablet: encima, sin correr la vista");
  assert.deepEqual(sidebarLayout("laptop", false, false), { width: 240, folded: false, overlay: false });
  assert.deepEqual(sidebarLayout("monitor", false, false), { width: 264, folded: false, overlay: false });
  assert.deepEqual(sidebarLayout("laptop", true, false), { width: 56, folded: true, overlay: false });
  assert.deepEqual(sidebarLayout("laptop", true, true), { width: 56, folded: true, overlay: false }, "en laptop no hay «asomar»: se despliega de verdad");
});

test("sessionPanel: tapa en celular y tablet, empuja en laptop, fijo en monitor, y pantalla completa en todos", async () => {
  const { sessionPanel } = await import("../src/web/board.js");
  const p = (mode: string, o: object = {}) => sessionPanel({ mode, viewport: { phone: 390, tablet: 1024, laptop: 1440, monitor: 2560 }[mode], sidebar: { phone: 56, tablet: 56, laptop: 240, monitor: 264 }[mode], ...o });
  assert.deepEqual(p("phone"), { placement: "overlay", width: 390, resizable: false, veil: false, dismissOnOutside: true, alwaysOpen: false });
  assert.deepEqual(p("tablet"), { placement: "overlay", width: 640, resizable: false, veil: true, dismissOnOutside: true, alwaysOpen: false });
  assert.deepEqual(p("laptop"), { placement: "push", width: 600, min: 560, max: 640, resizable: true, veil: false, dismissOnOutside: false, alwaysOpen: false });
  assert.deepEqual(p("monitor"), { placement: "fixed", width: 700, min: 560, max: 900, resizable: true, veil: false, dismissOnOutside: false, alwaysOpen: true });
  for (const mode of ["phone", "tablet", "laptop", "monitor"]) assert.equal(p(mode, { full: true }).placement, "full", mode);
  assert.equal(p("monitor", { full: true }).alwaysOpen, false, "a pantalla completa no hay lugar vacío que llenar");
});

test("sessionPanel: el ancho guardado se respeta dentro del rango y nunca deja la vista sin lugar", async () => {
  const { sessionPanel } = await import("../src/web/board.js");
  const laptop = (stored: number, viewport = 1440) => sessionPanel({ mode: "laptop", viewport, sidebar: 240, stored }).width;
  assert.equal(laptop(580), 580);
  assert.equal(laptop(300), 560, "no más angosto que el mínimo");
  assert.equal(laptop(900), 640, "no más ancho que el máximo");
  assert.equal(laptop(Number.NaN), 600, "un valor roto vuelve al de fábrica");
  assert.equal(laptop(640, 1280), 640, "a 1280 entra entero: le quedan 400 px a la vista");
  assert.equal(sessionPanel({ mode: "monitor", viewport: 2560, sidebar: 264, stored: 880 }).width, 880);
  assert.equal(sessionPanel({ mode: "monitor", viewport: 1920, sidebar: 264, stored: 900 }).width, 900);
  assert.equal(sessionPanel({ mode: "tablet", viewport: 768, sidebar: 56 }).width, 640, "en tablet entra siempre entero");
});

test("sessionPanel: una coordinadora con sus hijas (ancha) tapa en laptop y se ensancha en monitor", async () => {
  const { sessionPanel } = await import("../src/web/board.js");
  const lap = sessionPanel({ mode: "laptop", viewport: 1440, sidebar: 240, wide: true });
  assert.equal(lap.placement, "overlay");
  assert.equal(lap.veil, true);
  assert.equal(lap.width, 1200, "toda la vista, sin tapar la barra");
  const mon = sessionPanel({ mode: "monitor", viewport: 2560, sidebar: 264, wide: true, stored: 700 });
  assert.equal(mon.placement, "fixed");
  assert.equal(mon.width, 1100, "entra la columna de hijas");
  assert.equal(mon.resizable, false, "ancha no se arrastra: no pisa el ancho guardado del panel normal");
  assert.equal(sessionPanel({ mode: "tablet", viewport: 1024, sidebar: 56, wide: true }).width, 968);
});

test("navKey y navCounts: la barra marca Sesiones también en Lista y cuenta lo que pide algo", async () => {
  const { navKey, navCounts } = await import("../src/web/board.js");
  assert.equal(navKey("list"), "board");
  assert.equal(navKey("coord"), "coord");
  const cards = [
    { sessionId: "a", col: "yours", pending: { kind: "permission" } },
    { sessionId: "b", col: "yours" }, { sessionId: "c", col: "yours", asks: true }, { sessionId: "d", col: "yours" },
    { sessionId: "e", col: "working", coordinator: true }, { sessionId: "f", col: "done", coordinator: true },
    { sessionId: "g", col: "done", manual: { state: "done" } },
  ];
  assert.deepEqual(navCounts(cards, [{ id: "x" }, { id: "y" }], 0), { decide: 2, review: 2, coord: 1, ideas: 2, ask: 0 });
  assert.equal(navCounts([], [], 1).ask, 1, "una cuenta nueva sin workspace se avisa en la Bandeja");
});

test("filtro «Tipo»: normales o programadas", async () => {
  const { matchesFilters } = await import("../src/web/board.js");
  const c = (o = {}) => ({ col: "working", project: "os", machine: "mac", agent: "claude", title: "t", ...o });
  assert.equal(matchesFilters(c({ scheduled: "worklog-daily" }), { kind: ["scheduled"] }, ""), true);
  assert.equal(matchesFilters(c(), { kind: ["scheduled"] }, ""), false);
  assert.equal(matchesFilters(c(), { kind: ["normal"] }, ""), true);
});

test("filtro «Tipo»: con loop o cron", async () => {
  const { matchesFilters } = await import("../src/web/board.js");
  const c = (o = {}) => ({ col: "working", project: "os", machine: "mac", agent: "claude", title: "t", ...o });
  assert.equal(matchesFilters(c({ loop: true }), { kind: ["loop"] }, ""), true);
  assert.equal(matchesFilters(c({ loop: true }), { kind: ["normal"] }, ""), false);
  assert.equal(matchesFilters(c(), { kind: ["loop", "normal"] }, ""), true);
});

test("filterProjects: los proyectos con sesiones abiertas (trabajando, te toca, esperando), más los ya elegidos", async () => {
  const { filterProjects } = await import("../src/web/board.js");
  const c = (project, col) => ({ project, col });
  const cards = [c("os", "working"), c("dl", "done"), c("um", "waiting"), c("geo", "done"), c("os", "yours"), c("vk", "yours")];
  assert.deepEqual(filterProjects(cards, []), ["os", "um", "vk"]);
  assert.deepEqual(filterProjects(cards, ["geo"]), ["geo", "os", "um", "vk"]);
});

test("splitChips: los elegidos primero, después los de más sesiones abiertas, hasta el tope; el resto va a «+N más»", async () => {
  const { splitChips } = await import("../src/web/board.js");
  const cards = [["os", "working"], ["os", "yours"], ["dl", "yours"], ["um", "waiting"], ["um", "working"], ["um", "yours"], ["vk", "done"]].map(([project, col]) => ({ project, col }));
  assert.deepEqual(splitChips(["dl", "os", "um", "vk"], ["vk"], cards, 2), { shown: ["vk", "um"], rest: ["dl", "os"] });
  assert.deepEqual(splitChips(["dl", "os"], [], cards, 5), { shown: ["os", "dl"], rest: [] });
});

test("wsForShortcut: ⌥⌘ + número elige el workspace en esa posición (por la tecla física, porque ⌥ cambia el carácter)", async () => {
  const { wsForShortcut } = await import("../src/web/board.js");
  const ws = [{ id: "main" }, { id: "w2" }, { id: "w3" }];
  const k = (o) => ({ altKey: true, metaKey: true, ctrlKey: false, shiftKey: false, code: "Digit2", ...o });
  assert.equal(wsForShortcut(k({}), ws), "w2");
  assert.equal(wsForShortcut(k({ code: "Digit1", key: "¡" }), ws), "main");
  assert.equal(wsForShortcut(k({ code: "Digit4" }), ws), undefined); // no hay cuarto
  assert.equal(wsForShortcut(k({ altKey: false }), ws), undefined);
  assert.equal(wsForShortcut(k({ metaKey: false, ctrlKey: true }), ws), "w2"); // en Linux o Windows, ⌥ + Ctrl
  assert.equal(wsForShortcut(k({ code: "KeyA" }), ws), undefined);
});

test("filterMachines: las máquinas con sesiones en el workspace elegido, más las ya elegidas, en el orden del centro", async () => {
  const { filterMachines } = await import("../src/web/board.js");
  const machines = [{ name: "linux" }, { name: "mac" }, { name: "linux-reyes" }, { name: "linux-ds" }];
  const cards = [{ machine: "mac" }, { machine: "linux" }, { machine: "mac" }];
  assert.deepEqual(filterMachines(cards, machines, []), ["linux", "mac"]);
  assert.deepEqual(filterMachines(cards, machines, ["linux-ds"]), ["linux", "mac", "linux-ds"]);
});

test("homeSections: necesita tu acción, te toca, coordinadoras, ideas y recientes; con tope y sin repetir", async () => {
  const { homeSections } = await import("../src/web/board.js");
  const c = (id, col, o = {}) => ({ sessionId: id, machine: "mac", col, updatedAt: `2026-12-02T1${id.length}:00:00Z`, ...o });
  const cards = [c("a", "yours", { pending: { kind: "permission" } }), c("bb", "yours"), c("k", "working", { coordinator: true }), c("w", "working"), c("d", "done"), c("qqq", "yours", { asks: true })];
  const drafts = [{ id: "i1", updatedAt: "2026-12-02T10:00:00Z" }];
  const s = homeSections(cards, drafts, 3);
  assert.deepEqual(s.map((x) => x.label).slice(0, 2), ["Decidir", "Revisar"]);
  assert.deepEqual(s.map((x) => [x.key, x.items.map((i) => i.sessionId ?? i.id)]), [
    ["action", ["qqq", "a"]], ["replied", ["bb"]], ["coord", ["k"]], ["ideas", ["i1"]], ["recent", ["w", "d"]],
  ]);
});

test("homeFolders: las carpetas recientes de una máquina, una por proyecto, con el repo en lugar del worktree", async () => {
  const { homeFolders } = await import("../src/web/board.js");
  const c = (machine, project, cwd, updatedAt) => ({ machine, project, cwd, updatedAt });
  const cards = [c("mac", "os", "/u/os/.claude/worktrees/w1", "2026-12-02T12:00:00Z"), c("mac", "os", "/u/os", "2026-12-01T10:00:00Z"),
    c("mac", "dl", "/u/dl", "2026-12-02T09:00:00Z"), c("linux", "x", "/h/x", "2026-12-02T13:00:00Z")];
  assert.deepEqual(homeFolders(cards, "mac", 5), [{ project: "os", cwd: "/u/os" }, { project: "dl", cwd: "/u/dl" }]);
});

test("cronText: las formas comunes en palabras, con la zona si la trae; lo demás tal cual", async () => {
  const { cronText } = await import("../src/web/board.js");
  assert.equal(cronText("30 8 * * *"), "Todos los días a las 08:30");
  assert.equal(cronText("0 22 * * 1-5"), "De lunes a viernes a las 22:00");
  assert.equal(cronText("7 12 * * 1"), "Los lunes a las 12:07");
  assert.equal(cronText("CRON_TZ=America/Montevideo 24 9 * * 1"), "Los lunes a las 09:24 (America/Montevideo)");
  assert.equal(cronText("*/15 * * * *"), "*/15 * * * *");
  assert.equal(cronText(""), "Sin frecuencia");
});

test("withoutScheduled: el tablero no muestra las ejecuciones de tareas programadas; findCard las encuentra igual", async () => {
  const { withoutScheduled, findCard } = await import("../src/web/board.js");
  const a = { machine: "mac", sessionId: "A" }, b = { machine: "mac", sessionId: "B", scheduled: "worklog" }, r = { machine: "mac", sessionId: "R", scheduled: "worklog" };
  assert.deepEqual(withoutScheduled([a, b]), [a]);
  const sched = [{ id: "worklog", runs: [r] }];
  assert.equal(findCard([a, b], sched, "mac/B"), b);
  assert.equal(findCard([a, b], sched, "mac/R"), r);
  assert.equal(findCard([a, b], sched, "mac/Z"), undefined);
});

test("scheduledAttention: las tareas con alguna ejecución que te pide algo (te toca o con un pedido pendiente)", async () => {
  const { scheduledAttention } = await import("../src/web/board.js");
  const s = scheduledAttention([
    { machine: "mac", scheduled: "a", col: "yours" },
    { machine: "mac", scheduled: "b", col: "done" },
    { machine: "linux", scheduled: "c", col: "working", pending: { kind: "permission" } },
    { machine: "mac", col: "yours" },
  ]);
  assert.deepEqual([...s].sort(), ["linux/c", "mac/a"]);
});

test("workspacesNeedingYou: los workspaces con alguna sesión que te toca o con un pedido pendiente", async () => {
  const { workspacesNeedingYou } = await import("../src/web/board.js");
  const s = workspacesNeedingYou([
    { workspace: "main", col: "yours" },
    { workspace: "personal", col: "working", pending: { kind: "question" } },
    { workspace: "ds", col: "done" },
    { workspace: "um", col: "yours", manual: { state: "done" } },
    { workspace: "plauz", col: "working" },
  ]);
  assert.deepEqual([...s].sort(), ["main", "personal"]);
});

test("themeBarColors: la barra de la app instalada sigue el tema elegido en el riel, o el del sistema si no se eligió", () => {
  assert.deepEqual(themeBarColors(null), { light: "#ffffff", dark: "#0f0f11" });
  assert.deepEqual(themeBarColors("dark"), { light: "#0f0f11", dark: "#0f0f11" });
  assert.deepEqual(themeBarColors("light"), { light: "#ffffff", dark: "#ffffff" });
});

test("boardScroll/restoreBoardScroll: el redibujo no devuelve el tablero ni las columnas al principio", () => {
  const col = (key: string | undefined, top: number) => ({ dataset: key ? { key } : {}, classList: { contains: (c: string) => c === "drafts" && !key }, querySelector: () => ({ scrollTop: top }) });
  const old = { scrollLeft: 150, querySelectorAll: () => [col(undefined, 12), col("working", 178), col("done", 0)] };
  const snap = boardScroll(old);
  assert.deepEqual(snap, { left: 150, cols: { drafts: 12, working: 178, done: 0 } });
  const bodies: Record<string, { scrollTop: number }> = { drafts: { scrollTop: 0 }, working: { scrollTop: 0 }, done: { scrollTop: 0 } };
  const fresh = { scrollLeft: 0, querySelectorAll: () => [undefined, "working", "done"].map((k) => ({ dataset: k ? { key: k } : {}, classList: { contains: (c: string) => c === "drafts" && !k }, querySelector: () => bodies[k ?? "drafts"] })) };
  restoreBoardScroll(fresh, snap);
  assert.equal(fresh.scrollLeft, 150);
  assert.deepEqual([bodies.drafts.scrollTop, bodies.working.scrollTop, bodies.done.scrollTop], [12, 178, 0]);
  assert.equal(boardScroll(null), null);
  restoreBoardScroll(fresh, null); // sin foto previa no toca nada
  assert.equal(fresh.scrollLeft, 150);
});

test("boardScroll: Decidir y Revisar comparten data-key y se distinguen por data-kind", () => {
  const mk = (key: string, kind: string | undefined, body: { scrollTop: number }) => ({ dataset: { key, ...(kind ? { kind } : {}) }, classList: { contains: () => false }, querySelector: () => body });
  const snap = boardScroll({ scrollLeft: 0, querySelectorAll: () => [mk("yours", "action", { scrollTop: 40 }), mk("yours", "review", { scrollTop: 90 })] });
  assert.deepEqual(snap!.cols, { "yours/action": 40, "yours/review": 90 });
  const a = { scrollTop: 0 }, r = { scrollTop: 0 };
  restoreBoardScroll({ scrollLeft: 0, querySelectorAll: () => [mk("yours", "action", a), mk("yours", "review", r)] }, snap);
  assert.deepEqual([a.scrollTop, r.scrollTop], [40, 90]);
});

test("pickCoordinator: la elegida si está a la vista (si no, la primera), con la anterior y la siguiente en ronda", async () => {
  const { pickCoordinator } = await import("../src/web/board.js");
  assert.deepEqual(pickCoordinator(["a", "b", "c"], "b"), { i: 1, sel: "b", prev: "a", next: "c" });
  assert.deepEqual(pickCoordinator(["a", "b", "c"], "zz"), { i: 0, sel: "a", prev: "c", next: "b" });
  assert.deepEqual(pickCoordinator(["a"], "a"), { i: 0, sel: "a", prev: null, next: null });
  assert.equal(pickCoordinator([], "a"), null);
});

test("homeFolders: no propone la carpeta de una sesión que no está en esa máquina", async () => {
  const { homeFolders } = await import("../src/web/board.js");
  const cards = [{ machine: "mac", project: "pulso", cwd: "/home/x/pulso", updatedAt: "2026-12-02T12:00:00Z", remoteCwd: true },
    { machine: "mac", project: "pulso", cwd: "/Users/x/pulso", updatedAt: "2026-12-01T12:00:00Z" }];
  assert.deepEqual(homeFolders(cards, "mac", 5), [{ project: "pulso", cwd: "/Users/x/pulso" }]);
});

test("appLink: una sesión de Codex se abre en la app con codex://threads/<id>; las demás no tienen link", async () => {
  const { appLink } = await import("../src/web/board.js");
  const id = "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  assert.equal(appLink({ agent: "codex", sessionId: id }), `codex://threads/${id}`);
  assert.equal(appLink({ agent: "claude", sessionId: id }), null);
  assert.equal(appLink({ agent: "codex", sessionId: "../raro" }), null);
});

test("sharedIdea: lo que llega por compartir se vuelve título y pedido de una idea", async () => {
  const { sharedIdea } = await import("../src/web/board.js");
  assert.equal(sharedIdea(""), null);
  assert.equal(sharedIdea("?view=ideas"), null);
  assert.deepEqual(sharedIdea("?title=Nota&text=Mirar%20esto&url=https%3A%2F%2Fej.com%2Fa"), { title: "Nota", prompt: "Mirar esto\n\nhttps://ej.com/a" });
  // Android suele mandar el link dentro de text: no se repite.
  assert.deepEqual(sharedIdea("?text=Mirar%20https%3A%2F%2Fej.com%2Fa&url=https%3A%2F%2Fej.com%2Fa"), { title: "", prompt: "Mirar https://ej.com/a" });
  assert.deepEqual(sharedIdea("?url=https%3A%2F%2Fej.com"), { title: "", prompt: "https://ej.com" });
  assert.equal(sharedIdea("?title=Solo%20t%C3%ADtulo"), null);
  assert.equal(sharedIdea("?text=" + "x".repeat(25000)).prompt.length, 20000);
});
