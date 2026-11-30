import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSse } from "../src/sse.ts";

test("parseSse junta un evento partido en dos pedazos e ignora comentarios", () => {
  const got: { event: string; data: string }[] = [];
  const feed = parseSse((e) => got.push(e));
  feed(": ping\n\nevent: command\nda");
  feed('ta: {"a":1}\n\n');
  feed("data: solo\n\n");
  assert.deepEqual(got, [{ event: "command", data: '{"a":1}' }, { event: "message", data: "solo" }]);
});
