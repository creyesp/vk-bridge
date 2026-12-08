import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test("board.html: su script es JavaScript válido (un nombre repetido deja el tablero en blanco)", () => {
  const html = readFileSync(new URL("../src/board.html", import.meta.url), "utf8");
  const m = /<script type="module">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, "no encontré el script del tablero");
  const f = join(mkdtempSync(join(tmpdir(), "bh-")), "board.mjs");
  writeFileSync(f, m[1]);
  const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("roadmap-ui.js: es JavaScript válido y el tablero lo monta", () => {
  const r = spawnSync(process.execPath, ["--check", new URL("../src/web/roadmap-ui.js", import.meta.url).pathname], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(new URL("../src/board.html", import.meta.url), "utf8");
  assert.match(html, /data-v="roadmap"/);
  assert.match(html, /mountRoadmap\(/);
});

test("board.html: enlaza el manifiesto y los íconos para instalarse", () => {
  const html = readFileSync(new URL("../src/board.html", import.meta.url), "utf8");
  const head = html.slice(0, html.indexOf("</head>"));
  assert.match(head, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(head, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png">/);
  assert.match(head, /<link rel="icon" [^>]*href="\/icons\/icon-192\.png">/);
  assert.equal((head.match(/<meta name="theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: (light|dark)\)">/g) ?? []).length, 2);
  assert.match(head, /<meta name="apple-mobile-web-app-capable" content="yes">/);
});

// UX etapa 1: lo roto, arreglado sin cambiar el diseño.
const BOARD_HTML = () => readFileSync(new URL("../src/board.html", import.meta.url), "utf8");
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const noComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const TOKENS_CSS = () => noComments(read("../src/web/tokens.css"));
const BOARD_CSS = () => noComments(read("../src/web/board.css"));
/** Todo el CSS del tablero, en el orden en que lo carga board.html. */
const CSS = () => TOKENS_CSS() + "\n" + BOARD_CSS();
/** Las reglas cuyo selector es exactamente `sel`, también las de adentro de media queries. */
const rulesFor = (css: string, sel: string) => [...css.matchAll(/(?:^|[}\n])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)].filter((m) => m[1].trim() === sel).map((m) => m[2]);
const mediaBlocks = (css: string, q: RegExp) => { const out: string[] = []; for (const m of css.matchAll(/@media\s*([^{]+)\{/g)) { if (!q.test(m[1])) continue; let i = m.index! + m[0].length, depth = 1; const s = i; while (depth && i < css.length) { if (css[i] === "{") depth++; else if (css[i] === "}") depth--; i++; } out.push(css.slice(s, i - 1)); } return out; };

test("tablero: es un carril horizontal, no una grilla de pistas fijas (Terminadas no cae abajo)", () => {
  const css = CSS();
  const board = rulesFor(css, ".board").join(";");
  assert.doesNotMatch(board, /grid-template-columns/);
  assert.match(board, /display:\s*flex/);
  assert.match(board, /overflow-x:\s*auto/);
  // 268 px (Main: «las columnas miden 268 a 300 px»): a 1440 entran las cuatro abiertas y Terminadas plegada.
  assert.match(rulesFor(css, ".board .col").join(";"), /flex:\s*0 0 268px/);
  assert.match(rulesFor(css, ".colbody").join(";"), /overflow-y:\s*auto/);
  assert.doesNotMatch(css, /\.board \.col\s*\{[^}]*min-height:\s*calc/);
});

test("celular: viewport-fit=cover, campos de 16 px, cerrar de 44 px y el panel se desplaza", () => {
  const html = BOARD_HTML(), css = CSS();
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
  assert.ok(mediaBlocks(css, /max-width:\s*768px/).some((b) => /input,\s*textarea,\s*select\s*\{[^}]*font-size:\s*16px/.test(b)), "los campos bajo 768 px tienen que ser de 16 px");
  assert.match(css, /body\[data-shell="phone"\] \.dhead \.x[^{]*\{[^}]*width:\s*44px[^}]*height:\s*44px/, "la cruz en el celular tiene que medir 44 × 44");
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(rulesFor(css, ".dmain").join(";"), /min-height:\s*0/);
  assert.match(rulesFor(css, ".dbody").join(";"), /min-height:\s*0/);
});

test("chips: los adjuntos usan .file-chip y los filtros activos son píldoras .fpill (ya no hay fila de chips)", () => {
  const css = CSS(), html = BOARD_HTML();
  assert.equal(rulesFor(css, ".file-chip").length, 1);
  assert.equal(rulesFor(css, ".fpill").length, 1);
  assert.doesNotMatch(css + html, /filter-chip|\bfchip\b/);
});

test("panel cerrado: sin sombra ni foco; la cabecera de filtros no se desborda", () => {
  const css = CSS();
  assert.match(rulesFor(css, ".drawer:not(.open)").join(";"), /box-shadow:\s*none[\s\S]*visibility:\s*hidden|visibility:\s*hidden[\s\S]*box-shadow:\s*none/);
  assert.equal(rulesFor(css, ".filters").length, 0);
  assert.match(rulesFor(css, ".pills").join(";"), /overflow:\s*hidden/);
  assert.match(rulesFor(css, ".pills").join(";"), /min-width:\s*0/);
});

test("tablero: las tarjetas van en .colbody, boardview se pone y se saca, y el scroll sobrevive al redibujo", () => {
  const html = BOARD_HTML();
  assert.match(html, /el\("div", "colbody"\)/);
  assert.match(html, /classList\.toggle\("boardview"/);
  assert.match(html, /boardScroll\(/);
  assert.match(html, /restoreBoardScroll\(/);
});

test("celular: los 16 px son solo en pantallas táctiles y hay safe-area a los costados y abajo", () => {
  const css = CSS();
  assert.ok(mediaBlocks(css, /max-width:\s*768px\)\s*and\s*\(pointer:\s*coarse/).some((b) => /font-size:\s*16px/.test(b)));
  assert.equal(mediaBlocks(css, /^\s*\(max-width:\s*768px\)\s*$/).length, 0);
  for (const side of ["left", "right", "bottom"]) assert.match(css, new RegExp(`env\\(safe-area-inset-${side}\\)`));
});

// UX etapa 2: el CSS vive aparte, en dos hojas.
test("board.html: enlaza tokens.css y board.css, en ese orden, y no tiene CSS adentro", () => {
  const html = BOARD_HTML(), head = html.slice(0, html.indexOf("</head>"));
  const t = head.indexOf('<link rel="stylesheet" href="/web/tokens.css">'), b = head.indexOf('<link rel="stylesheet" href="/web/board.css">');
  assert.ok(t > 0 && b > t, "faltan los <link> o están al revés");
  assert.doesNotMatch(html, /<style[\s>]/);
  assert.doesNotMatch(read("../src/web/roadmap-ui.js"), /createElement\("style"\)/, "el CSS del roadmap también va en board.css");
});

test("tokens.css: solo variables; board.css: solo componentes", () => {
  const tokens = TOKENS_CSS();
  for (const m of tokens.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const decl of m[2].split(";").map((d) => d.trim()).filter(Boolean)) assert.match(decl, /^(--[a-z0-9-]+|color-scheme)\s*:/, `tokens.css tiene algo que no es variable: ${decl}`);
  }
  const defs = [...BOARD_CSS().matchAll(/(?:^|[;{\s])(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(defs)].filter((d) => d !== "--pc"), [], "board.css define variables que van en tokens.css (salvo el color de proyecto)");
});

// Los tokens de Sistema.txt, en claro y en oscuro. El oscuro se declara dos veces (el del sistema y el elegido a mano).
const LIGHT = { bg: "#ffffff", side: "#f8f8f9", col: "#f3f3f5", surface: "#ffffff", hover: "#ececef", line: "#e4e4e8", line2: "#d2d2d8", ink: "#18181b", ink2: "#4f4f58", ink3: "#686872",
  working: "#2457d6", decide: "#c2410c", waiting: "#6a3fc4", done: "#17793f", error: "#c42b2b" };
const DARK = { bg: "#0f0f11", side: "#131316", col: "#141418", surface: "#1b1b20", hover: "#25252b", line: "#28282e", line2: "#36363e", ink: "#ededf0", ink2: "#a8a8b2", ink3: "#8c8c97",
  working: "#7da3ff", decide: "#ff9452", waiting: "#b9a0ff", done: "#5ccb8b", error: "#ff7b7b" };
/** Las variables de un bloque de tokens.css, por su selector exacto. */
const tokenBlock = (sel: string) => {
  const m = rulesFor(TOKENS_CSS(), sel);
  assert.equal(m.length, 1, `tokens.css: falta o se repite ${sel}`);
  return Object.fromEntries([...m[0].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+)/g)].map((x) => [x[1], x[2].trim()]));
};
const SEL = { light: ":root", sysDark: ':root:not([data-theme="light"])', dark: ':root[data-theme="dark"]' };

test("tokens: la paleta de Sistema.txt en claro y en oscuro, y los dos oscuros son iguales", () => {
  const light = tokenBlock(SEL.light), sysDark = tokenBlock(SEL.sysDark), dark = tokenBlock(SEL.dark);
  for (const [k, v] of Object.entries(LIGHT)) assert.equal(light[`--${k}`], v, `claro --${k}`);
  for (const [k, v] of Object.entries(DARK)) assert.equal(dark[`--${k}`], v, `oscuro --${k}`);
  assert.deepEqual(sysDark, dark, "el oscuro del sistema y el elegido a mano tienen que ser el mismo");
  const colors = Object.keys(light).filter((k) => !/^--(fs|r|page)-|^--tabbar$/.test(k)).sort(); // escalas y medidas no tienen versión oscura
  assert.deepEqual(Object.keys(dark).sort(), colors, "cada color de claro tiene su versión oscura");
  assert.ok(mediaBlocks(TOKENS_CSS(), /prefers-color-scheme:\s*dark/).length === 1);
});

test("tokens: no queda ningún nombre viejo ni una variable sin definir", () => {
  const OLD = ["panel", "muted", "faint", "yours", "rail", "chip", "shadow", "accent", "body", "strong", "link", "code-ink", "code-bg", "code-line", "user-bg", "user-line", "quote", "popover"];
  const files = ["../src/web/tokens.css", "../src/web/board.css", "../src/board.html", ...["board", "phone", "keys", "conversation", "markdown", "tree", "activity-view", "roadmap", "roadmap-ui", "roadmap-edit"].map((n) => `../src/web/${n}.js`)];
  const defined = new Set([...Object.keys(tokenBlock(SEL.light)), "--pc", "--depth", "--pw"]); // --depth y --pw los pone el script
  for (const f of files) {
    const src = read(f);
    for (const o of OLD) assert.doesNotMatch(src, new RegExp(`--${o}\\b(?!-)`), `${f}: queda --${o}`);
    for (const m of src.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(defined.has(m[1]), `${f}: ${m[1]} no está en tokens.css`);
  }
});

test("color de la barra: el theme-color, el manifiesto y themeBarColors salen del --bg de cada tema", async () => {
  const { themeBarColors } = await import("../src/web/board.js");
  const bg = { light: tokenBlock(SEL.light)["--bg"], dark: tokenBlock(SEL.dark)["--bg"] };
  assert.deepEqual(themeBarColors(null), bg);
  const head = BOARD_HTML().slice(0, BOARD_HTML().indexOf("</head>"));
  assert.match(head, new RegExp(`<meta name="theme-color" content="${bg.light}" media="\\(prefers-color-scheme: light\\)">`));
  assert.match(head, new RegExp(`<meta name="theme-color" content="${bg.dark}" media="\\(prefers-color-scheme: dark\\)">`));
  const man = JSON.parse(read("../src/web/manifest.webmanifest"));
  assert.equal(man.theme_color, bg.dark);
  assert.equal(man.background_color, bg.dark);
});

// Escalas: seis tamaños de letra y cuatro radios más la píldora. Todo lo de board.css sale de ellas.
test("tokens: la escala de letra y la de radios, exactas", () => {
  const t = tokenBlock(SEL.light);
  const pick = (pre: string) => Object.entries(t).filter(([k]) => k.startsWith(pre)).map(([, v]) => v).sort((a, b) => parseFloat(b) - parseFloat(a));
  assert.deepEqual(pick("--fs-"), ["28px", "20px", "16px", "14px", "13px", "12px"]);
  assert.deepEqual(pick("--r-"), ["999px", "12px", "8px", "6px", "4px"]);
});

/** Cada declaración de board.css con su selector, también las de adentro de media queries. */
const declarations = (css: string) => {
  const out: { sel: string; prop: string; value: string }[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim();
    for (const d of m[2].split(";")) {
      const i = d.indexOf(":");
      if (i > 0) out.push({ sel, prop: d.slice(0, i).trim(), value: d.slice(i + 1).trim() });
    }
  }
  return out;
};

test("board.css: todo font-size y todo radio usa la escala (sin valores sueltos)", () => {
  const css = BOARD_CSS(), bad: string[] = [];
  const touch = mediaBlocks(css, /max-width:\s*768px\)\s*and\s*\(pointer:\s*coarse/).join("");
  for (const { sel, prop, value } of declarations(css)) {
    const where = `${sel} { ${prop}: ${value} }`;
    if (prop === "font-size") {
      // La única excepción: los campos de 16 px en táctil (etapa 1), que ya está en la escala.
      if (value === "16px !important" && /input,\s*textarea,\s*select/.test(sel) && /font-size:\s*16px/.test(touch)) continue;
      if (!/^var\(--fs-(xl|lg|md|base|sm|xs)\)(\s*!important)?$/.test(value) && value !== "inherit") bad.push(where);
    } else if (prop === "font") {
      if (value === "inherit") continue;
      if (!/var\(--fs-(xl|lg|md|base|sm|xs)\)/.test(value) || /\d(\.\d+)?px/.test(value.replace(/var\([^)]*\)/g, ""))) bad.push(where);
    } else if (/^border(-[a-z]+)*-radius$/.test(prop)) {
      if (!value.split(/\s+/).every((v) => v === "0" || /^var\(--r-(xs|sm|md|lg|pill)\)$/.test(v))) bad.push(where);
    }
  }
  assert.deepEqual(bad, [], `fuera de la escala:\n${bad.join("\n")}`);
});

test("clases: cada una con un solo significado (etapa 2)", () => {
  const css = CSS(), html = BOARD_HTML(), all = css + html;
  // .wsbtn era a la vez el botón del riel y un selector de la barra que ya no existe.
  assert.doesNotMatch(all, /wsbtn|wsic/);
  assert.equal(rulesFor(css, ".sb-ws").length, 1);
  // .fchip pasó a .filter-chip y, en la etapa 4, a las píldoras .fpill.
  assert.doesNotMatch(all, /\bfchip\b|filter-chip/);
  // .sub es el subtítulo; el submenú es .submenu.
  assert.doesNotMatch(all, /\.ctx \.sub\b|"ctx sub"/);
  assert.match(html, /el\("div", "ctx submenu"\)/);
  // .act es la vista Actividad; la tarjeta que pide algo es .to-decide.
  assert.doesNotMatch(all, /card\.act\b|classList\.add\("act"\)/);
  // .sched es la vista Programadas; la etiqueta de lo que se lanza solo es .tag.auto.
  assert.doesNotMatch(all, /tag\.sched\b|"tag sched"/);
  // Reglas de clases que nadie usa.
  for (const dead of [".chip", ".mtoggle", ".rsep", ".side-head", ".subhead", ".hfolders", ".hgrid", ".hsec"]) assert.doesNotMatch(css, new RegExp(`\\${dead}\\b(?!-)`), dead);
});

test("roadmap: los estilos fijos van en clases; en línea solo posiciones, medidas y el color del frente", () => {
  for (const f of ["../src/web/roadmap-ui.js", "../src/web/roadmap-edit.js"]) {
    const src = read(f);
    assert.doesNotMatch(src, /style\s*=\s*["'`]|cssText|setAttribute\(\s*["']style/, `${f}: atributo style`);
    for (const m of src.matchAll(/\.style\.(\w+)\s*=\s*([^;]+)/g)) {
      assert.ok(["left", "top", "width", "height", "color"].includes(m[1]), `${f}: style.${m[1]} va en una clase`);
      assert.doesNotMatch(m[2], /^["']/, `${f}: style.${m[1]} = ${m[2]} es un valor fijo, va en una clase`);
    }
    for (const m of src.matchAll(/\.style\.setProperty\(\s*"([^"]+)"/g)) assert.equal(m[1], "--pc", `${f}: setProperty(${m[1]})`);
  }
});

// UX etapa 3: el shell. Una barra, tres zonas y el modo en <body>.
test("shell: body es una grilla de tres zonas con nombre y no queda nada del riel ni de la barra vieja", () => {
  const css = CSS(), html = BOARD_HTML();
  const body = rulesFor(css, "body").join(";");
  assert.match(body, /display:\s*grid/);
  assert.match(body, /grid-template-areas:\s*"side view panel"/);
  for (const [sel, area] of [[".sidebar", "side"], ["main", "view"], [".drawer", "panel"]]) assert.match(rulesFor(css, sel).join(";"), new RegExp(`grid-area:\\s*${area}`), sel);
  assert.doesNotMatch(css, /\.rail\b|noside|272px|max-width:\s*900px/);
  assert.doesNotMatch(html, /class="rail"|noside|sideVisible|toggleSide|railNew|sideBtn|hideSideBtn|sideTitle|sideCount/);
  // Un solo <aside> de nivel superior: el de las hijas en el panel es otro, y el CSS no lo pisa con «aside {».
  assert.equal(rulesFor(css, "aside").length, 0);
});

test("shell: el modo sale de shellMode y se recalcula al cambiar el tamaño; cada modo tiene sus reglas", () => {
  const css = CSS(), html = BOARD_HTML();
  assert.match(html, /shellMode\(innerWidth\)/);
  assert.match(html, /document\.body\.dataset\.shell\s*=/);
  assert.match(html, /addEventListener\("resize", applyShell/);
  // Laptop es el de base (240 px de barra); los demás modos tienen sus reglas.
  assert.match(rulesFor(css, "body").join(";"), /grid-template-columns:\s*calc\(240px \+ env\(safe-area-inset-left\)\) minmax\(0, 1fr\) auto/);
  for (const mode of ["phone", "tablet", "monitor"]) assert.match(css, new RegExp(`body\\[data-shell="${mode}"\\]`), mode);
  // El panel: encima es lo de base; empujando y fijo tienen sus reglas (lo decide sessionPanel).
  for (const p of ["push", "fixed"]) assert.match(css, new RegExp(`body\\[data-panel="${p}"\\] \\.drawer`), p);
  assert.match(html, /document\.body\.dataset\.panel\s*=/);
});

test("shell: la barra tiene las vistas, Registro, proyectos y máquinas; Lista sigue a mano", () => {
  const html = BOARD_HTML();
  const side = html.slice(html.indexOf('<aside class="sidebar"'), html.indexOf("</aside>"));
  for (const v of ["home", "board", "coord", "ideas", "history", "activity", "sched", "roadmap"]) assert.match(side, new RegExp(`data-v="${v}"`), v);
  assert.match(side, />Registro</);
  for (const id of ["wsBtn", "newBtn", "foldBtn", "side", "mToggle", "themeBtn", "folderBtn", "compactBtn"]) assert.match(side, new RegExp(`id="${id}"`), id);
  assert.match(html, /data-v="list"/, "Lista se elige desde la cabecera de Sesiones");
});

test("shell: el panel se achica arrastrando el borde y el ancho se recuerda", () => {
  const html = BOARD_HTML();
  assert.match(html, /role="separator"/);
  assert.match(html, /localStorage\.setItem\(`vkb:panelw:\$\{/);
  assert.match(html, /sessionPanel\(/);
});

test("aviso de cuenta nueva: solo en la Bandeja, no arriba de todas las vistas", () => {
  const html = BOARD_HTML();
  const calls = [...html.matchAll(/(?<!function )askAccountsEl\(\)/g)];
  assert.equal(calls.length, 1, "se llama una sola vez");
  const home = html.slice(html.indexOf("function renderHome("), html.indexOf("\n}\n", html.indexOf("function renderHome(")));
  assert.match(home, /askAccountsEl\(\)/);
});

// UX etapa 4: tablero, tarjeta y filtros.
const fnBody = (html: string, name: string) => { const i = html.indexOf(`function ${name}(`); assert.ok(i >= 0, name); return html.slice(i, html.indexOf("\n}\n", i)); };

test("tablero: las cinco columnas salen de BOARD_COLUMNS y las ideas no van en el tablero (tienen su vista)", () => {
  const html = BOARD_HTML(), board = fnBody(html, "renderBoard");
  assert.match(board, /BOARD_COLUMNS\.map/);
  assert.doesNotMatch(board, /drafts|draftsNow|Borradores|draftCard/);
  assert.match(fnBody(html, "renderIdeas"), /draftCard/);
});

test("tablero: se pliegan las vacías y Terminadas a 44 px, se abren con un click y siguen recibiendo tarjetas", () => {
  const css = CSS(), html = BOARD_HTML(), board = fnBody(html, "renderBoard");
  assert.match(board, /foldedColumns\(/);
  assert.match(html, /localStorage\.setItem\("vkb:cols"/);
  assert.match(rulesFor(css, ".board .col.folded").join(";"), /flex:\s*0 0 44px/);
  // Las reglas de ancho del celular y del monitor no pisan a la plegada (más específicas que .board .col.folded).
  assert.doesNotMatch(css, /body\[data-shell="(phone|monitor)"\] \.board \.col\s*\{[^}]*flex-basis/);
  assert.match(css, /body\[data-shell="monitor"\] \.board \.col:not\(\.folded\)\s*\{[^}]*flex-basis:\s*300px/);
  // Soltar se arma para toda columna, plegada o no.
  const drop = board.indexOf("col.ondrop"), fold = board.indexOf("folded.has(");
  assert.ok(drop > fold && board.slice(fold, drop).includes("} else {"), "los manejadores de soltar van después del if/else de plegada");
});

test("tarjeta: tres líneas de cardLines, ícono de estado y el color del proyecto en un cuadradito, nunca en el borde", () => {
  const css = CSS(), html = BOARD_HTML();
  assert.match(fnBody(html, "cardEl"), /cardLines\(/);
  for (const part of ['"c1"', '"c3"', "c2 tone-", "stateIcon("]) assert.ok(fnBody(html, "cardShell").includes(part), part);
  for (const st of ["working", "decide", "review", "waiting", "done", "error", "idea"]) assert.match(html, new RegExp(`\\b${st}: '<`), `ícono ${st}`);
  assert.doesNotMatch(css, /\.card\[class\*="pc-"\]|border-left:\s*3px solid var\(--pc\)\s*;\s*\}?\s*$/m);
  assert.equal(rulesFor(css, ".card[class*=\"pc-\"]").length, 0);
  const pd = rulesFor(css, ".pd").join(";");
  assert.match(pd, /width:\s*8px/); assert.match(pd, /height:\s*8px/); assert.match(pd, /border-radius:\s*0/);
  // Ni anillo de coordinadora ni de «Decidir»: el estado lo dice el ícono.
  assert.equal(rulesFor(css, ".card.coord").length, 0);
  assert.doesNotMatch(css + html, /to-decide/);
});

test("cabecera: Filtrar y Mostrar como botones; Tablero | Lista como segmentado; sin la fila de chips ni el buscador viejo", () => {
  const html = BOARD_HTML();
  const top = html.slice(html.indexOf('<div class="top">'), html.indexOf('<div class="content"'));
  for (const id of ["filterBtn", "showBtn", "pills", "sessSeg"]) assert.match(top, new RegExp(`id="${id}"`), id);
  assert.match(top, /class="seg" id="sessSeg"[^>]*>.*data-v="board".*data-v="list"/);
  assert.doesNotMatch(html, /id="filters"|id="q"|\$\("#q"\)|\$\("#filters"\)/);
  assert.match(fnBody(html, "renderHeader"), /filterPills\(state\.f, state\.q/);
  assert.match(fnBody(html, "openFilter"), /filterOptions\(/);
  // Mostrar: orden, Terminadas, densidad y archivadas (la densidad con su propia clave, no la de la barra).
  const show = fnBody(html, "openShow");
  for (const t of ["Ordenar", "Terminadas", "Densidad", "archivadas"]) assert.ok(show.includes(t), t);
  assert.match(show, /vkb:density/);
  assert.doesNotMatch(show, /vkb:compact/);
});

test("popovers de la cabecera: en <body>, con su <form> para que los atajos del ⋯ no se disparen al escribir", () => {
  const html = BOARD_HTML();
  assert.match(fnBody(html, "headerPop"), /placeMenu\(/);
  assert.match(fnBody(html, "openFilter"), /el\("form"/);
  // Los atajos del menú ⋯ solo valen con una tarjeta: abiertos sobre Mostrar no archivan nada.
  // (Desde la etapa 7 lo decide el manejador único: resolveKey da la letra y onKey la busca en el menú de la tarjeta.)
  assert.match(fnBody(html, "onKey"), /ctxEl\?\.card && menuActions\(ctxEl\.card\)/);
  // Un click en Filtrar o Mostrar con el popover abierto lo cierra (no lo cierra y lo vuelve a abrir).
  assert.match(html, /closest\?\.\("\.more, \.tbtn"\)/);
});

test("lista: agrupada por estado, filas en grilla (no una tabla) y dos líneas cuando la vista es angosta", () => {
  const css = CSS(), html = BOARD_HTML();
  assert.match(fnBody(html, "renderList"), /listGroups\(/);
  assert.doesNotMatch(fnBody(html, "renderList"), /el\("table"/);
  assert.equal(rulesFor(css, "table.list").length, 0);
  assert.match(html, /t\.closest\("[^"]*\.lrow[^"]*"\)/);
  // Lo mide la vista (.content), no la ventana: con el panel empujando a 1280 px la vista tiene unos 440.
  const blocks = [...css.matchAll(/@container \(width < (\d+)px\)\s*\{/g)].map((m) => {
    let i = m.index! + m[0].length, depth = 1; const st = i;
    while (depth && i < css.length) { if (css[i] === "{") depth++; else if (css[i] === "}") depth--; i++; }
    return { w: Number(m[1]), body: css.slice(st, i - 1) };
  });
  const narrow = blocks.find((b) => /\.lrow\s*\{[^}]*grid-template-areas/.test(b.body));
  assert.ok(narrow, "una container query para las filas angostas");
  assert.ok(narrow!.w >= 600, "a 1280 con el panel empujando la vista mide unos 440 px");
  assert.match(rulesFor(css, ".content").join(";"), /container-type:\s*inline-size/);
});

test("actividad: una tabla ancha se desplaza adentro de su tarjeta, no la vista (panel empujando a 1280 px)", () => {
  const chart = rulesFor(CSS(), ".chart").join(";");
  assert.match(chart, /overflow-x:\s*auto/);
  assert.match(chart, /min-width:\s*0/);
});

test("etapa 4: la coordinadora recibe el total de hijas, el botón abierto se apaga al cerrar y el punto de sin leer no se recorta", () => {
  const html = BOARD_HTML(), css = CSS();
  assert.match(fnBody(html, "kidsOf"), /total:\s*ds\.length/);
  assert.match(fnBody(html, "cardEl"), /kidsOf\(c\)/);
  assert.match(fnBody(html, "listRow"), /kidsOf\(c\)/); // la fila de la Lista (etapa 6: también la de la Bandeja del celular)
  assert.match(fnBody(html, "closeCtx"), /anchor\?\.classList\?\.remove\("open"\)/);
  assert.match(html, /el\("span", "udot"\)/);
  assert.doesNotMatch(css, /\.ct\.u::after|\.lt\.u::after/);
  // Esc cierra el popover desde cualquier foco, antes de mirar si hay un formulario.
  // Desde la etapa 7 lo decide resolveKey (test en web-keys.test.ts): en el menú, Esc va antes que el formulario.
  const keys = read("../src/web/keys.js");
  assert.ok(keys.indexOf('"menuClose"') > 0 && keys.indexOf('"menuClose"') < keys.indexOf("ctx.menuForm"));
});

// UX etapa 5: la conversación.
test("etapa 5: la cabecera sale de sessionHeader, en dos líneas, con las acciones como íconos y en ⋯", () => {
  const html = BOARD_HTML(), css = CSS();
  const draw = fnBody(html, "drawDrawer");
  assert.match(draw, /sessionHeader\(/);
  assert.match(draw, /el\("div", "dh1"\)/);
  assert.match(draw, /el\("div", "dmeta"\)/);
  // Ya no hay filas de botones de texto debajo del título.
  assert.doesNotMatch(html, /"Prioridad:"|"Marcar:"|function prioSetEl|function manualEl/);
  // Iniciativa: sin select nativo; va en el ⋯.
  assert.doesNotMatch(fnBody(html, "roadmapPick"), /el\("select"\)/);
  // En un panel angosto, los íconos se esconden y queda ⋯ (que los tiene a todos).
  assert.match(css, /@container[^{]*\{[^@]*\.dicon[^{]*\{[^}]*display:\s*none/);
  assert.equal(rulesFor(css, ".dh1 h2").length, 1);
  assert.match(rulesFor(css, ".dh1 h2").join(";"), /text-overflow:\s*ellipsis/);
});

test("etapa 5: el permiso y la pregunta se acoplan arriba del composer, con Y y N", () => {
  const html = BOARD_HTML(), css = CSS();
  const draw = fnBody(html, "drawDrawer");
  assert.match(html, /dockFor\(/);
  assert.match(html + read("../src/web/keys.js"), /dockKey\(/, "desde la etapa 7 Y/N pasa por resolveKey");
  // El dock va entre la conversación y el composer, fuera del scroll, y tiene su propio tope.
  assert.match(draw, /\[head, v\.body, v\.dock/);
  assert.doesNotMatch(draw, /tail\.push\(pendingEl/);
  const dock = rulesFor(css, ".dock").join(";");
  assert.match(dock, /flex:\s*none/);
  assert.match(dock, /max-height/);
  assert.match(dock, /overflow(-y)?:\s*auto/);
  // Aprobar: el color fuerte de Decidir con la letra en --bg (en oscuro --decide es claro).
  assert.match(rulesFor(css, ".btn.approve").join(";"), /background:\s*var\(--decide\)[\s\S]*color:\s*var\(--bg\)/);
});

test("etapa 5: barra en vivo arriba del composer y la conversación en ventana de 60 con «Cargar anteriores»", () => {
  const html = BOARD_HTML(), css = CSS();
  assert.match(html, /liveStatus\(/);
  assert.match(html, /messageWindow\(/);
  assert.match(html, /MESSAGE_WINDOW/);
  assert.match(html, /"Cargar anteriores"/);
  // Lo acoplado se actualiza aunque estés escribiendo: no pasa por renderDrawer.
  assert.match(fnBody(html, "pollConv"), /updateDock\(/);
  assert.match(rulesFor(css, "details.steps").join(";"), /content-visibility:\s*auto/);
  assert.match(rulesFor(css, "details.steps").join(";"), /contain-intrinsic-size:\s*auto \d+px/);
});

// UX etapa 6: el celular.
test("etapa 6: en el celular no hay riel; abajo va la barra inferior con safe-area y toques de 44 px", () => {
  const html = BOARD_HTML(), css = CSS();
  const bar = /<nav class="tabbar" id="tabbar"[^>]*>([\s\S]*?)<\/nav>/.exec(html);
  assert.ok(bar, "falta nav.tabbar");
  assert.deepEqual([...bar[1].matchAll(/data-tab="([a-z]+)"/g)].map((m) => m[1]), ["home", "board", "new", "activity", "more"]);
  assert.match(rulesFor(css, ".tabbar").join(";"), /display:\s*none/, "fuera del celular no se ve");
  const phoneBar = rulesFor(css, 'body[data-shell="phone"] .tabbar').join(";");
  assert.match(phoneBar, /display:\s*flex/);
  assert.match(phoneBar, /env\(safe-area-inset-bottom\)/);
  assert.match(rulesFor(css, ".tabbar button").join(";"), /min-height:\s*44px/);
  // El riel sale del celular (la barra entera va en «Más»), y la vista deja lugar abajo para la barra.
  assert.match(rulesFor(css, 'body[data-shell="phone"] > .sidebar').join(";"), /display:\s*none/);
  assert.match(rulesFor(css, 'body[data-shell="phone"]').join(";"), /grid-template-columns:\s*0 minmax\(0, 1fr\) 0/);
  assert.match(rulesFor(css, 'body[data-shell="phone"] main').join(";"), /padding-bottom:\s*calc\(var\(--tabbar\) \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(fnBody(html, "renderTabbar"), /tabbarState\(/);
});

test("etapa 6: «Más», Filtrar, Mostrar y los menús van en hojas armadas con <dialog> en el celular", () => {
  const html = BOARD_HTML(), css = CSS();
  assert.match(fnBody(html, "openSheet"), /el\("dialog", "sheet/);
  assert.match(fnBody(html, "openSheet"), /\.showModal\(\)/);
  assert.match(fnBody(html, "placeMenu"), /openSheet\(/, "los menús pasan a hoja en el celular");
  assert.match(fnBody(html, "openMore"), /\$\("#sidebar"\)/, "«Más» es la barra lateral entera, no una copia");
  assert.match(rulesFor(css, "dialog.sheet").join(";"), /env\(safe-area-inset-bottom\)/);
  // El teclado o la barra de dirección cambian el alto: eso no cierra el menú.
  assert.doesNotMatch(html, /addEventListener\("resize", closeCtx\)/);
});

test("etapa 6: la sesión es una pantalla en la pila (pushState), y atrás la cierra", () => {
  const html = BOARD_HTML();
  const sel = fnBody(html, "select");
  assert.match(sel, /navOpen\(/);
  assert.doesNotMatch(sel, /history\.replaceState\(null, "", sid \?/, "ya no reemplaza siempre");
  assert.match(html, /addEventListener\("popstate"/);
  assert.match(html, /navPop\(/);
  assert.match(html, /navBoot\(/);
  assert.match(html, /history\.pushState\(/);
});

test("etapa 6: el tablero es un paginador con pestañas; solo las filas se deslizan", () => {
  const html = BOARD_HTML(), css = CSS();
  assert.match(rulesFor(css, 'body[data-shell="phone"] .board').join(";"), /scroll-snap-type:\s*x mandatory/);
  assert.match(rulesFor(css, 'body[data-shell="phone"] .board .col').join(";"), /flex:\s*0 0 100%/);
  assert.match(html, /pagerIndex\(/);
  assert.match(fnBody(html, "pagerTabs"), /PAGER_LABELS/);
  assert.match(fnBody(html, "renderBoard"), /shell\.mode === "phone"/, "en el celular no hay plegadas");
  // Deslizar: las filas (no las tarjetas del paginador, cuyo gesto de costado es pasar de columna).
  const panY = [...css.matchAll(/([^{}]+)\{[^}]*touch-action:\s*pan-y/g)].map((m) => m[1].trim());
  assert.ok(panY.length && panY.every((s) => /\.lrow/.test(s) && !/\.card/.test(s)), panY.join(" | "));
  assert.match(html, /swipeStart\(/);
  assert.match(html, /swipeActions\(/);
  assert.match(html, /undoOf\(/);
});

// UX etapa 7: el teclado.
test("etapa 7: un solo manejador de teclado en el documento, en captura, que le pregunta a resolveKey", () => {
  const html = BOARD_HTML();
  const all = [...html.matchAll(/document\.addEventListener\("keydown"/g)];
  assert.equal(all.length, 1, "los atajos se reparten en varios listeners");
  assert.doesNotMatch(html, /(?:^|[^.\w])addEventListener\("keydown"/m, "ni uno en window");
  assert.match(html, /document\.addEventListener\("keydown", onKey, true\)/);
  assert.match(fnBody(html, "onKey"), /resolveKey\(/);
  assert.match(html, /from "\/web\/keys\.js"/);
  // Y/N sigue pasando por dockKey (adentro de resolveKey) y contesta solo el pedido que estás viendo.
  assert.match(read("../src/web/keys.js"), /dockKey\(/);
  assert.match(fnBody(html, "answerDock"), /dockSig/);
  assert.match(read("../src/hub/server.ts"), /\|keys\|/, "el centro tiene que servir /web/keys.js");
});

test("etapa 7: la paleta y la hoja de atajos son <dialog>; la paleta se abre también con un botón", () => {
  const html = BOARD_HTML(), css = CSS();
  assert.match(html, /<dialog id="palette" aria-label="Paleta de comandos"/);
  assert.match(html, /<dialog id="keysDlg" aria-label="Atajos de teclado"/);
  assert.match(html, /<button class="sb-search" id="paletteBtn" type="button">/, "nada depende solo del teclado");
  assert.match(fnBody(html, "openPalette"), /paletteItems\(/);
  assert.match(fnBody(html, "openPalette"), /\.showModal\(\)/);
  assert.match(fnBody(html, "drawPalette"), /paletteFilter\(/);
  assert.match(fnBody(html, "openHelp"), /helpGroups\(/);
  // La paleta actúa sobre lo que mostraba al abrirse: la sesión del chip y el permiso que se veía (no el que llegó detrás).
  assert.match(fnBody(html, "openPalette"), /pal\.from = \{ sid: [^}]*dockSig/);
  assert.match(fnBody(html, "runPalette"), /runKey\(it\.id, undefined, pal\.from\)/);
  assert.match(fnBody(html, "answerDock"), /seenSig !== undefined && o\.v\.dockSig !== seenSig/);
  assert.match(rulesFor(css, "dialog#palette").join(";"), /box-shadow:\s*var\(--sh2\)/);
  assert.match(rulesFor(css, "dialog#palette::backdrop").join(";"), /var\(--scrim\)/);
  // En el celular la paleta no tapa la hoja: no se apila sobre otro diálogo (resolveKey) y se ajusta al ancho.
  assert.match(rulesFor(css, 'body[data-shell="phone"] dialog#palette').join(";"), /width:\s*calc\(100% - 24px\)/);
});

test("etapa 7: la elegida con J/K se marca en la tarjeta y en la fila", () => {
  const html = BOARD_HTML(), css = CSS();
  assert.match(fnBody(html, "cardEl"), /state\.cursor/);
  assert.match(fnBody(html, "listRow"), /state\.cursor/);
  assert.match(fnBody(html, "listRow"), /dataset\.sid/);
  assert.ok(rulesFor(css, "body.kbdnav .card.cur").length, "falta el estilo de la tarjeta elegida");
  assert.ok(rulesFor(css, "body.kbdnav .lrow.cur").length, "falta el estilo de la fila elegida");
});

// UX etapa 8: las vistas secundarias con el mismo sistema.
const SECONDARY = ["renderActivity", "renderHistory", "renderSchedules", "renderCoordinators", "renderIdeas"];
test("etapa 8: las vistas secundarias van en .page (un solo ancho máximo, centrado) y con la misma barra de vista", () => {
  const html = BOARD_HTML(), css = CSS();
  for (const f of SECONDARY) assert.match(fnBody(html, f), /"page[ "]/, `${f} sin .page`);
  assert.match(read("../src/web/roadmap-ui.js"), /el\("div", "page rm"\)/, "el roadmap sin .page");
  const page = rulesFor(css, ".page").join(";");
  assert.match(page, /max-width:\s*var\(--page-max\)/);
  assert.match(page, /margin-inline:\s*auto/);
  // Ninguna vista trae su propio ancho máximo: lo decide .page.
  for (const sel of [".act", ".hist", ".sched", ".ideas", ".rm"]) assert.doesNotMatch(rulesFor(css, sel).join(";"), /max-width/, `${sel} con max-width propio`);
  // La fila de controles de la vista (período, tabla, ideas) es la misma en todas.
  for (const f of ["renderActivity", "renderHistory", "renderSchedules", "renderCoordinators", "renderIdeas"]) assert.match(fnBody(html, f), /viewBar\(/, `${f} sin viewBar`);
  assert.doesNotMatch(fnBody(html, "renderHistory"), /\.style\./, "estilos en línea en el historial");
});

test("etapa 8: Actividad pinta con ocho colores categóricos y «Otros», no con el color del proyecto", () => {
  const html = BOARD_HTML(), act = fnBody(html, "renderActivity"), css = CSS();
  assert.match(act, /foldOthers\(/);
  assert.match(act, /actSlots\(/);
  assert.match(fnBody(html, "actSlots"), /assignSlots\(/);
  assert.doesNotMatch(act, /d\.colors|pc-\$\{/, "Actividad sigue usando el color del proyecto");
  for (let i = 1; i <= 8; i++) assert.match(rulesFor(css, `.ct-${i}`).join(";"), new RegExp(`--pc:\\s*var\\(--cat-${i}\\)`));
  assert.match(rulesFor(css, ".ct-0").join(";"), /--pc:\s*var\(--cat-other\)/);
  // La identidad no depende solo del color: leyenda con nombre y valor, y la tabla por proyecto.
  assert.match(act, /actLegend\(/);
  assert.match(fnBody(html, "actLegend"), /"legend"/);
  assert.match(act, /Por proyecto/);
});

test("etapa 8: Coordinadoras es la elegida arriba y sus hijas en el tablero de siempre, sin carrusel", () => {
  const html = BOARD_HTML(), co = fnBody(html, "renderCoordinators");
  assert.match(co, /renderBoard\(/);
  assert.doesNotMatch(co, /carousel|ccards|kcols/);
  assert.doesNotMatch(CSS(), /\.carousel|\.kcols/);
  // render() trata como tablero también a una vista que trae el tablero adentro (cabecera + tablero).
  assert.match(fnBody(html, "render"), /boardOf\(view\)/);
});

test("etapa 8: J/K recorre también las filas del historial y de las ejecuciones", () => {
  const html = BOARD_HTML();
  for (const f of ["renderHistory", "renderSchedules"]) {
    assert.match(fnBody(html, f), /dataset\.sid/);
    assert.match(fnBody(html, f), /state\.cursor/, `${f}: la marca de J/K se pierde en el refresco`);
  }
  assert.match(fnBody(html, "actSlots"), /rememberSlots\(/);
  assert.match(CSS(), /\.hrow\.cur/);
});

test("etapa 8: el roadmap no usa <select> nativo", () => {
  for (const f of ["roadmap-edit.js", "roadmap-ui.js"]) assert.doesNotMatch(read(`../src/web/${f}`), /el\("select"\)/, f);
  // Y los módulos del roadmap cargan: un nombre repetido deja la vista (y el tablero) en blanco.
  for (const f of ["roadmap-edit.js", "roadmap-ui.js", "activity-view.js", "board.js"]) {
    const r = spawnSync(process.execPath, ["--check", new URL(`../src/web/${f}`, import.meta.url).pathname], { encoding: "utf8" });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
});

test("manifest: la app instalada aparece al compartir en Android, y lo compartido llega al tablero por GET", () => {
  const man = JSON.parse(read("../src/web/manifest.webmanifest"));
  assert.deepEqual(man.share_target, { action: "/", method: "GET", params: { title: "title", text: "text", url: "url" } });
});

test("el diálogo de compartir usa el mismo formulario que el de nueva sesión (campos uno abajo del otro)", () => {
  const css = readFileSync(new URL("../src/web/board.css", import.meta.url), "utf8");
  const rule = (sel: string) => css.split("}").find((r) => r.split("{")[0].split(",").map((s) => s.trim()).includes(sel));
  assert.ok(rule("dialog#shareDlg"), "el diálogo tiene su caja");
  assert.ok(rule("#shareForm")?.includes("flex-direction: column"), "el form apila");
  assert.ok(rule("#shareForm label")?.includes("flex-direction: column"), "cada campo apila su label");
});
