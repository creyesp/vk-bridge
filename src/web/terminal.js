// La terminal de una sesión en el tablero: lo que decide qué dibujar y qué tecla mandar (board.html solo dibuja).

const LEVELS = [0, 95, 135, 175, 215, 255];
const hex = (n) => n.toString(16).padStart(2, "0");
/** Un color de la paleta de 256: 0-15 son los del tema (clase ansi-N); el resto, su valor. */
function color256(n) {
  if (n < 16) return `ansi-${n}`;
  if (n >= 232) { const v = 8 + (n - 232) * 10; return `#${hex(v)}${hex(v)}${hex(v)}`; }
  const i = n - 16;
  return `#${hex(LEVELS[Math.floor(i / 36)])}${hex(LEVELS[Math.floor(i / 6) % 6])}${hex(LEVELS[i % 6])}`;
}

/** Aplica un SGR (`ESC[...m`) al estilo actual. */
function sgr(style, params) {
  const p = params.length ? params : [0];
  for (let i = 0; i < p.length; i++) {
    const n = p[i];
    if (n === 0) { for (const k of Object.keys(style)) delete style[k]; }
    else if (n === 1) style.bold = true;
    else if (n === 2) style.dim = true;
    else if (n === 3) style.italic = true;
    else if (n === 4) style.underline = true;
    else if (n === 7) style.inverse = true;
    else if (n === 22) { delete style.bold; delete style.dim; }
    else if (n === 23) delete style.italic;
    else if (n === 24) delete style.underline;
    else if (n === 27) delete style.inverse;
    else if (n >= 30 && n <= 37) style.fg = `ansi-${n - 30}`;
    else if (n >= 90 && n <= 97) style.fg = `ansi-${n - 90 + 8}`;
    else if (n === 39) delete style.fg;
    else if (n >= 40 && n <= 47) style.bg = `ansi-${n - 40}`;
    else if (n >= 100 && n <= 107) style.bg = `ansi-${n - 100 + 8}`;
    else if (n === 49) delete style.bg;
    else if (n === 38 || n === 48) {
      const key = n === 38 ? "fg" : "bg";
      if (p[i + 1] === 5 && p[i + 2] !== undefined) { style[key] = color256(p[i + 2]); i += 2; }
      else if (p[i + 1] === 2 && p[i + 4] !== undefined) { style[key] = `rgb(${p[i + 2]},${p[i + 3]},${p[i + 4]})`; i += 4; }
    }
  }
}

/**
 * La pantalla de `tmux capture-pane -p -e` en líneas de segmentos con su estilo. Solo se interpretan los colores;
 * cualquier otra secuencia de escape se descarta.
 */
export function ansiLines(screen) {
  const style = {};
  return String(screen ?? "").replace(/\n$/, "").split("\n").map((line) => {
    const segs = [];
    let text = "";
    const flush = () => { if (text) { segs.push({ text, ...style }); text = ""; } };
    // CSI, OSC (hasta BEL o ST) y los de dos caracteres (como ESC ( B).
    const re = /\u001b\[([0-9;?]*)([A-Za-z])|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[()][A-Za-z0-9]|\u001b./g;
    let last = 0, m;
    while ((m = re.exec(line))) {
      text += line.slice(last, m.index); last = re.lastIndex;
      if (m[2] === "m" && !m[1].includes("?")) { flush(); sgr(style, m[1] ? m[1].split(";").map((x) => Number(x) || 0) : []); }
    }
    text += line.slice(last);
    flush();
    return segs;
  });
}

const NAMED = { Enter: "Enter", Escape: "Escape", Tab: "Tab", Backspace: "BSpace", Delete: "DC", ArrowUp: "Up", ArrowDown: "Down",
  ArrowLeft: "Left", ArrowRight: "Right", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown" };
const CTRL = new Set(["a", "c", "d", "e", "l", "o", "r", "t", "u", "w"]);

/** Qué mandar por una tecla apretada en la terminal: `{key}` (nombre de tmux), `{text}`, o null si no se manda. */
export function keyToTmux(e) {
  if (e.metaKey) return null; // ⌘C, ⌘V y demás son del navegador
  if (e.key === "Enter" && e.altKey) return { key: "M-Enter" };
  if (e.key === "Tab" && e.shiftKey) return { key: "BTab" };
  if (NAMED[e.key]) return { key: NAMED[e.key] };
  if (e.ctrlKey) return CTRL.has(e.key.toLowerCase()) ? { key: `C-${e.key.toLowerCase()}` } : null;
  return e.key.length === 1 && !e.altKey ? { text: e.key } : null;
}
