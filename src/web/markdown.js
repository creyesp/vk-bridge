// Markdown → árbol de datos. El tablero lo convierte en nodos del DOM con textContent: nunca HTML.
// Cubre lo que escriben Claude y Codex: títulos, párrafos, listas (con un nivel anidado), código,
// citas, tablas, separadores, negrita, cursiva, tachado, código en línea, links http(s)/mailto y URLs sueltas.

const SAFE_HREF = /^(https?:|mailto:)/i;
const INLINE = [
  { t: "code", re: /`([^`\n]+)`/ },
  { t: "b", re: /\*\*([^\n]+?)\*\*/ },
  { t: "b", re: /__([^\n]+?)__/ },
  { t: "s", re: /~~([^\n]+?)~~/ },
  { t: "i", re: /\*([^*\s][^*\n]*?)\*/ },
  { t: "i", re: /(?<![\w])_([^_\s][^_\n]*?)_(?![\w])/ },
  { t: "a", re: /\[([^\]\n]+)\]\(([^)\s]+)\)/ },
  { t: "url", re: /<(https?:\/\/[^\s<>]+)>/ },
  { t: "url", re: /https?:\/\/[^\s<>()\[\]`"'«»]+/ },
];
// La puntuación que cierra la frase no es parte de la URL.
const URL_TAIL = /[.,;:!?]+$/;

/** @returns {Array<object>} */
export function parseInline(s) {
  const out = [];
  let rest = String(s ?? "");
  const text = (v) => { if (!v) return; const last = out[out.length - 1]; if (last && last.t === "text") last.v += v; else out.push({ t: "text", v }); };
  while (rest) {
    let best = null;
    for (const p of INLINE) {
      const m = p.re.exec(rest);
      if (m && (!best || m.index < best.m.index)) best = { p, m };
    }
    if (!best) { text(rest); break; }
    const { p, m } = best;
    text(rest.slice(0, m.index));
    if (p.t === "url") {
      const href = m[1] ?? m[0].replace(URL_TAIL, "");
      out.push({ t: "a", href, c: [{ t: "text", v: href }] });
      rest = rest.slice(m.index + (m[1] ? m[0].length : href.length));
      continue;
    }
    if (p.t === "code") out.push({ t: "code", v: m[1] });
    else if (p.t === "a") {
      if (SAFE_HREF.test(m[2])) out.push({ t: "a", href: m[2], c: parseInline(m[1]) });
      else out.push(...parseInline(m[1]).map((x) => x));
    } else out.push({ t: p.t, c: parseInline(m[1]) });
    rest = rest.slice(m.index + m[0].length);
  }
  // Unir textos vecinos que quedaron separados (p. ej. por un link inseguro).
  return out.reduce((acc, n) => { const l = acc[acc.length - 1]; if (n.t === "text" && l && l.t === "text") l.v += n.v; else acc.push(n); return acc; }, []);
}

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => parseInline(c.trim()));

/** @returns {Array<object>} */
export function parseMarkdown(src) {
  const lines = String(src ?? "").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  const startsBlock = (l) => /^```/.test(l) || /^#{1,6}\s/.test(l) || /^>\s?/.test(l) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l) || LIST.test(l) || (/^\s*\|/.test(l));
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^```\s*([\w+-]*)/.exec(l))) {
      const body = []; i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push({ t: "code", lang: m[1] || "", text: body.join("\n") });
    } else if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) {
      blocks.push({ t: "h", level: m[1].length, c: parseInline(m[2].replace(/\s#+\s*$/, "")) }); i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) {
      blocks.push({ t: "hr" }); i++;
    } else if (/^>\s?/.test(l)) {
      const body = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push({ t: "quote", blocks: parseMarkdown(body.join("\n")) });
    } else if (/^\s*\|/.test(l) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l); i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]));
      blocks.push({ t: "table", head, rows });
    } else if ((m = LIST.exec(l))) {
      const ordered = /\d/.test(m[2]);
      const base = m[1].length;
      const items = [];
      let sub = [];
      const flush = () => { if (sub.length && items.length) { const b = parseMarkdown(sub.join("\n")); if (b.length) items[items.length - 1].sub = b[0]; } sub = []; };
      while (i < lines.length) {
        const x = lines[i];
        const mm = LIST.exec(x);
        if (mm && mm[1].length <= base + 1 && /\d/.test(mm[2]) === ordered) { flush(); items.push({ c: parseInline(mm[3]) }); i++; continue; }
        if (x.trim() && /^\s+/.test(x) && (x.match(/^\s*/)[0].length > base)) { sub.push(x.replace(new RegExp(`^\\s{0,${base + 4}}`), "")); i++; continue; }
        break;
      }
      flush();
      // Si el sub-bloque no era una lista, es continuación del texto del ítem.
      for (const it of items) if (it.sub && it.sub.t === "p") { it.c = [...it.c, { t: "br" }, ...it.sub.c]; delete it.sub; }
      blocks.push(ordered ? { t: "ol", start: Number(m[2].replace(/\D/g, "")) || 1, items } : { t: "ul", items });
    } else {
      const c = [];
      while (i < lines.length && lines[i].trim() && !(c.length && startsBlock(lines[i]))) {
        if (c.length) c.push({ t: "br" });
        c.push(...parseInline(lines[i++]));
      }
      blocks.push({ t: "p", c });
    }
  }
  return blocks;
}
