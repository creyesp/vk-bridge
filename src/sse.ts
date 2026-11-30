import type http from "node:http";

/** Parser incremental de Server-Sent Events: devuelve la función que recibe cada pedazo de texto. */
export function parseSse(onEvent: (e: { event: string; data: string }) => void): (chunk: string) => void {
  let buf = "";
  return (chunk) => {
    buf += chunk.replace(/\r\n/g, "\n");
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      let event = "message"; const data: string[] = [];
      for (const line of block.split("\n")) {
        if (!line || line.startsWith(":")) continue;
        const k = line.indexOf(":"); const field = k < 0 ? line : line.slice(0, k);
        const value = k < 0 ? "" : line.slice(k + 1).replace(/^ /, "");
        if (field === "event") event = value; else if (field === "data") data.push(value);
      }
      if (data.length) onEvent({ event, data: data.join("\n") });
    }
  };
}

export function writeSse(res: http.ServerResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
