// Vista «Actividad»: lo que decide qué dibujar. El tablero solo convierte esto en nodos.

/** «2 h 15 min», «45 min», «< 1 min». */
export function fmtDuration(ms) {
  if (!ms) return "0 min";
  if (ms < 60e3) return "< 1 min";
  const min = Math.round(ms / 60e3);
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** Los proyectos con horas en el período, de mayor a menor: es el orden de la leyenda y de los segmentos. */
export function projectTotals(days, key = "byProject") {
  const t = new Map();
  for (const d of days) for (const [p, ms] of Object.entries(d[key] ?? {})) t.set(p, (t.get(p) ?? 0) + ms);
  return [...t].map(([project, ms]) => ({ project, ms })).sort((a, b) => b.ms - a.ms || a.project.localeCompare(b.project));
}

/** Barras apiladas por día: segmentos en el orden de los totales y el máximo para la escala. Sirve para horas y para costo. */
export function stacks(days, key = "byProject", totalKey = "activeMs") {
  const order = projectTotals(days, key).map((x) => x.project);
  return {
    max: Math.max(0, ...days.map((d) => d[totalKey] ?? 0)),
    days: days.map((d) => ({ date: d.date, total: d[totalKey] ?? 0, segments: order.filter((p) => d[key]?.[p]).map((p) => ({ project: p, ms: d[key][p] })) })),
  };
}

const dec = (v, digits) => v.toFixed(digits).replace(".", ",");
/** «950», «12 k», «1,3 M», «2,4 B». */
export function fmtTokens(n) {
  if (n < 1000) return String(Math.round(n));
  if (n < 1e6) return `${Math.round(n / 1e3)} k`;
  if (n < 1e9) return `${dec(n / 1e6, 1)} M`;
  return `${dec(n / 1e9, 1)} B`;
}
/** «US$ 12,35»; desde mil, sin centavos y con punto de miles. */
export function fmtUsd(v) {
  if (!v) return "US$ 0";
  if (v < 0.01) return "< US$ 0,01";
  if (v < 1000) return `US$ ${dec(v, 2)}`;
  return `US$ ${Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/** Etiquetas del eje: el primer día, el último y uno por semana, salvo si queda pegado al último. */
export function axisLabels(dates) {
  const fmt = (d) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
  const last = dates.length - 1;
  return dates.map((d, i) => (i === 0 || i === last || (i % 7 === 0 && last - i >= 3) ? fmt(d) : ""));
}

/* ---------- Colores de Actividad (UX etapa 8) ----------
   Ocho colores categóricos en orden fijo (--cat-1 … --cat-8 en tokens.css); lo que no entra va a «Otros», en gris.
   El color sigue al proyecto, no a su puesto: quien ya tenía uno lo conserva cuando cambia el período o el filtro. */
export const ACT_SLOTS = 8;
/** La clave de «Otros» en segmentos y leyenda (no choca con un nombre de proyecto: los proyectos no empiezan con «_»). */
export const OTHERS = "__others";

/** Los proyectos con color propio: los de más horas del período; si son menos de `max`, completan los de más costo. */
export function shownProjects(days, max = ACT_SLOTS) {
  const out = projectTotals(days).map((x) => x.project).slice(0, max);
  for (const { project } of projectTotals(days, "costByProject")) { if (out.length >= max) break; if (!out.includes(project)) out.push(project); }
  return out;
}

/**
 * El slot (1 a 8) de cada proyecto que se muestra. `prev` es lo asignado antes (se recuerda entre vistas):
 * quien ya tenía un slot libre lo conserva; los nuevos toman el primero libre, en secuencia. Si dos traen
 * el mismo, lo conserva el que va primero en `shown` (el de más horas).
 */
export function assignSlots(shown, prev = {}) {
  const out = {}, used = new Set();
  for (const p of shown) {
    const s = prev[p];
    if (Number.isInteger(s) && s >= 1 && s <= ACT_SLOTS && !used.has(s)) { out[p] = s; used.add(s); }
  }
  for (const p of shown) {
    if (out[p]) continue;
    let s = 1; while (used.has(s)) s++;
    if (s > ACT_SLOTS) break;
    out[p] = s; used.add(s);
  }
  return out;
}

/** Lo que se recuerda después de asignar: lo nuevo, más lo viejo cuyo slot nadie tomó (el dueño viejo de un slot reasignado se olvida). */
export function rememberSlots(prev, slots) {
  const taken = new Set(Object.values(slots));
  return { ...Object.fromEntries(Object.entries(prev).filter(([p, s]) => !(p in slots) && !taken.has(s))), ...slots };
}

/**
 * Barras apiladas con «Otros»: por día, un segmento por proyecto con color (en el orden de los colores, así la pila
 * es la misma todos los días) y arriba «Otros» (slot 0) con la suma del resto. La leyenda va por total, de mayor a
 * menor, con «Otros» al final y los proyectos que junta.
 */
export function foldOthers(days, slots, key = "byProject", totalKey = "activeMs") {
  const order = Object.keys(slots).sort((a, b) => slots[a] - slots[b]);
  const othersOf = (rec) => Object.entries(rec ?? {}).filter(([p, v]) => !slots[p] && v);
  const out = days.map((d) => {
    const segments = order.filter((p) => d[key]?.[p]).map((p) => ({ project: p, ms: d[key][p], slot: slots[p] }));
    const rest = othersOf(d[key]);
    if (rest.length) segments.push({ project: OTHERS, ms: rest.reduce((n, [, v]) => n + v, 0), slot: 0 });
    return { date: d.date, total: d[totalKey] ?? 0, segments, others: rest.map(([project, ms]) => ({ project, ms })).sort((a, b) => b.ms - a.ms) };
  });
  const totals = projectTotals(days, key);
  const legend = totals.filter((t) => slots[t.project]).map((t) => ({ ...t, slot: slots[t.project] }));
  const members = totals.filter((t) => !slots[t.project]);
  if (members.length) legend.push({ project: OTHERS, slot: 0, ms: members.reduce((n, t) => n + t.ms, 0), members });
  return { max: Math.max(0, ...days.map((d) => d[totalKey] ?? 0)), days: out, legend };
}
