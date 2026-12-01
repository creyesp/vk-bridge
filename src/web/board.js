// Decisiones del tablero que no dependen del DOM (las testea node --test).

/** Qué estado manual pone soltar una tarjeta en una columna; null si no cambia nada. «Trabajando» lo decide la sesión. */
export function dropAction(card, to) {
  if (to === card.col || to === "working") return null;
  if (to === "waiting" || to === "done") return card.manual?.state === to ? null : { state: to };
  if (to === "yours") return card.manual ? { state: null } : null;
  return null;
}

/** En «Te toca»: si espera una acción tuya (un permiso o una pregunta) o si terminó de responder. */
export function yoursKind(card) {
  return card.pending ? "action" : "replied";
}
