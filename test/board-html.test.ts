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
  for (const b of mediaBlocks(css, /max-width:\s*900px/)) assert.doesNotMatch(b, /\.board\s*\{[^}]*grid-template-columns/);
});

test("celular: viewport-fit=cover, campos de 16 px, cerrar de 44 px y el panel se desplaza", () => {
  const html = BOARD_HTML(), css = CSS();
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
  assert.ok(mediaBlocks(css, /max-width:\s*768px/).some((b) => /input,\s*textarea,\s*select\s*\{[^}]*font-size:\s*16px/.test(b)), "los campos bajo 768 px tienen que ser de 16 px");
  assert.ok(mediaBlocks(css, /max-width:\s*900px/).some((b) => /\.dhead \.x[^{]*\{[^}]*width:\s*44px[^}]*height:\s*44px/.test(b)), "la cruz bajo 900 px tiene que medir 44 × 44");
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(rulesFor(css, ".dmain").join(";"), /min-height:\s*0/);
  assert.match(rulesFor(css, ".dbody").join(";"), /min-height:\s*0/);
});

test("chips: .fchip es solo de filtros y los adjuntos usan .file-chip", () => {
  const css = CSS();
  assert.equal(rulesFor(css, ".fchip").length, 1);
  assert.equal(rulesFor(css, ".file-chip").length, 1);
  assert.doesNotMatch(BOARD_HTML(), /el\("span", "fchip"/);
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
