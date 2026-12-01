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
export function projectTotals(days) {
  const t = new Map();
  for (const d of days) for (const [p, ms] of Object.entries(d.byProject ?? {})) t.set(p, (t.get(p) ?? 0) + ms);
  return [...t].map(([project, ms]) => ({ project, ms })).sort((a, b) => b.ms - a.ms || a.project.localeCompare(b.project));
}

/** Barras apiladas por día: segmentos en el orden de los totales y el máximo para la escala. */
export function stacks(days) {
  const order = projectTotals(days).map((x) => x.project);
  return {
    max: Math.max(0, ...days.map((d) => d.activeMs)),
    days: days.map((d) => ({ date: d.date, total: d.activeMs, segments: order.filter((p) => d.byProject?.[p]).map((p) => ({ project: p, ms: d.byProject[p] })) })),
  };
}

/** Etiquetas del eje: el primer día, el último y uno por semana, salvo si queda pegado al último. */
export function axisLabels(dates) {
  const fmt = (d) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
  const last = dates.length - 1;
  return dates.map((d, i) => (i === 0 || i === last || (i % 7 === 0 && last - i >= 3) ? fmt(d) : ""));
}
