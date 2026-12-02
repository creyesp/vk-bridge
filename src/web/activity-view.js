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
