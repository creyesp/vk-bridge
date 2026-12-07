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
  assert.match(rulesFor(css, ".board .col").join(";"), /flex:\s*0 0 280px/);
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

test("chips: .filter-chip es solo de filtros y los adjuntos usan .file-chip", () => {
  const css = CSS();
  assert.equal(rulesFor(css, ".filter-chip").length, 1);
  assert.equal(rulesFor(css, ".file-chip").length, 1);
  assert.doesNotMatch(BOARD_HTML(), /el\("span", "(fchip|filter-chip)"/);
});

test("panel cerrado: sin sombra ni foco; filtros con barra de scroll visible", () => {
  const css = CSS();
  assert.match(rulesFor(css, ".drawer:not(.open)").join(";"), /box-shadow:\s*none[\s\S]*visibility:\s*hidden|visibility:\s*hidden[\s\S]*box-shadow:\s*none/);
  assert.doesNotMatch(rulesFor(css, ".filters").join(";"), /scrollbar-width:\s*none/);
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
  const colors = Object.keys(light).filter((k) => !/^--(fs|r)-/.test(k)).sort();
  assert.deepEqual(Object.keys(dark).sort(), colors, "cada color de claro tiene su versión oscura");
  assert.ok(mediaBlocks(TOKENS_CSS(), /prefers-color-scheme:\s*dark/).length === 1);
});

test("tokens: no queda ningún nombre viejo ni una variable sin definir", () => {
  const OLD = ["panel", "muted", "faint", "yours", "rail", "chip", "shadow", "accent", "body", "strong", "link", "code-ink", "code-bg", "code-line", "user-bg", "user-line", "quote", "popover"];
  const files = ["../src/web/tokens.css", "../src/web/board.css", "../src/board.html", ...["board", "conversation", "markdown", "tree", "activity-view", "roadmap", "roadmap-ui", "roadmap-edit"].map((n) => `../src/web/${n}.js`)];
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
  // .fchip pasó a .filter-chip; su «+N más» no reusa .more, que es el botón ⋯.
  assert.doesNotMatch(all, /\bfchip\b/);
  assert.doesNotMatch(all, /filter-chip[ .]more|"filter-chip more"/);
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
