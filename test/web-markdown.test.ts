import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMarkdown, parseInline } from "../src/web/markdown.js";

test("inline: negrita, cursiva, código, links seguros y tachado", () => {
  assert.deepEqual(parseInline("hola **fuerte** y *suave* con `x<y` ~~no~~"), [
    { t: "text", v: "hola " }, { t: "b", c: [{ t: "text", v: "fuerte" }] }, { t: "text", v: " y " },
    { t: "i", c: [{ t: "text", v: "suave" }] }, { t: "text", v: " con " }, { t: "code", v: "x<y" }, { t: "text", v: " " },
    { t: "s", c: [{ t: "text", v: "no" }] },
  ]);
  assert.deepEqual(parseInline("[doc](https://a.b/c) [mal](javascript:alert(1))"), [
    { t: "a", href: "https://a.b/c", c: [{ t: "text", v: "doc" }] }, { t: "text", v: " mal)" },
  ]);
  assert.deepEqual(parseInline("**sin cerrar"), [{ t: "text", v: "**sin cerrar" }]);
});

test("bloques: títulos, párrafos, listas, código, cita, separador", () => {
  const md = "# Título\n\nUn párrafo\nque sigue.\n\n- uno\n- **dos**\n  - anidado\n\n1. a\n2. b\n\n```ts\nconst x = 1;\n```\n\n> cita\n\n---";
  const b = parseMarkdown(md);
  assert.deepEqual(b.map((x: any) => x.t), ["h", "p", "ul", "ol", "code", "quote", "hr"]);
  assert.equal(b[0].level, 1);
  assert.deepEqual(b[1].c, [{ t: "text", v: "Un párrafo" }, { t: "br" }, { t: "text", v: "que sigue." }]);
  assert.equal(b[2].items.length, 2);
  assert.equal(b[2].items[1].sub.t, "ul");
  assert.equal(b[4].lang, "ts"); assert.equal(b[4].text, "const x = 1;");
  assert.equal(b[5].blocks[0].t, "p");
});

test("tablas con encabezado", () => {
  const b = parseMarkdown("| a | b |\n|---|---|\n| 1 | **2** |");
  assert.equal(b[0].t, "table");
  assert.deepEqual(b[0].head, [[{ t: "text", v: "a" }], [{ t: "text", v: "b" }]]);
  assert.deepEqual(b[0].rows[0][1], [{ t: "b", c: [{ t: "text", v: "2" }] }]);
});

test("un bloque de código sin cerrar se toma hasta el final", () => {
  const b = parseMarkdown("```\nabc\ndef");
  assert.deepEqual(b, [{ t: "code", lang: "", text: "abc\ndef" }]);
});

test("inline: una URL suelta es un link, sin la puntuación que la sigue", () => {
  assert.deepEqual(parseInline("La tarjeta: https://os.wildfi.com/brands/374e/tasks/9463?x=1&y=2. Listo"), [
    { t: "text", v: "La tarjeta: " },
    { t: "a", href: "https://os.wildfi.com/brands/374e/tasks/9463?x=1&y=2", c: [{ t: "text", v: "https://os.wildfi.com/brands/374e/tasks/9463?x=1&y=2" }] },
    { t: "text", v: ". Listo" },
  ]);
  assert.deepEqual(parseInline("(ver http://a.b/c), y «https://d.e/f»"), [
    { t: "text", v: "(ver " }, { t: "a", href: "http://a.b/c", c: [{ t: "text", v: "http://a.b/c" }] },
    { t: "text", v: "), y «" }, { t: "a", href: "https://d.e/f", c: [{ t: "text", v: "https://d.e/f" }] }, { t: "text", v: "»" },
  ]);
  assert.deepEqual(parseInline("<https://g.h/i>"), [{ t: "a", href: "https://g.h/i", c: [{ t: "text", v: "https://g.h/i" }] }]);
});

test("inline: una URL dentro de código o de un link con texto no se vuelve a linkear", () => {
  assert.deepEqual(parseInline("`https://a.b/c`"), [{ t: "code", v: "https://a.b/c" }]);
  assert.deepEqual(parseInline("[PR](https://a.b/pr/1)"), [{ t: "a", href: "https://a.b/pr/1", c: [{ t: "text", v: "PR" }] }]);
  assert.deepEqual(parseInline("**https://a.b**"), [{ t: "b", c: [{ t: "a", href: "https://a.b", c: [{ t: "text", v: "https://a.b" }] }] }]);
  assert.deepEqual(parseInline("javascript:alert(1) y ftp://x"), [{ t: "text", v: "javascript:alert(1) y ftp://x" }]);
});
