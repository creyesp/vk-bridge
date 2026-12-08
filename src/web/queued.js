// Mensajes por tmux (spec 2026-12-07): qué dice el tablero de cada mensaje que espera en la cola del agente.
// board.html solo lo dibuja; la decisión vive acá para poder probarla sin DOM.

/** Desde cuándo un mensaje sin permiso abierto se da por trabado: la pantalla de la sesión no se reconoce. */
export const STUCK_MS = 10 * 60_000;

/** Cada mensaje en cola con su nota; `stuck` ofrece mandarlo por el socket. */
export function queuedView(card, now) {
  const q = Array.isArray(card?.queued) ? card.queued : [];
  return q.map((m) => {
    if (card.pending) return { id: m.id, text: m.text, note: "Se manda cuando contestes el permiso", stuck: false };
    const stuck = now.getTime() - new Date(m.at).getTime() >= STUCK_MS;
    return { id: m.id, text: m.text, note: stuck ? "No se pudo pegar" : "Esperando que la sesión esté libre", stuck };
  });
}

/** El placeholder del cuadro de texto cuando no es el de siempre: una sesión cerrada que se retoma con el mensaje. */
export function composerPlaceholder(card) {
  return card?.resumable ? "Retoma la sesión con este mensaje" : null;
}

/** La línea debajo del cuadro: cómo le llega el mensaje a la sesión. */
export function deliveryNote(card) {
  if (card?.viaTmux) return `${card.machine} · ${card.resumable ? "la retoma con tu mensaje" : "le llega como si lo escribieras ahí"}`;
  return `${card?.machine} · le llega como de otra sesión`;
}
