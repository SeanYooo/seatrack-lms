import test from "node:test";
import assert from "node:assert/strict";
import { apply, createState } from "../core/engine.js";
import { toCsv } from "../js/csv.js";

test("exported names cannot run as spreadsheet formulas or break columns", () => {
  const state = createState({ students: [
    { id: "a", name: "=HYPERLINK(1)", seat: 1, card: null }, { id: "b", name: 'Cruz, "Alex"', seat: 2, card: null },
  ] });
  apply(state, { type: "start", subject: "Math", at: 0 });
  apply(state, { type: "end", at: 1000 });
  const [, first, second] = toCsv(state.sessions[0], state.now).split("\r\n");
  assert.ok(first.startsWith("'=HYPERLINK(1),1,"));
  assert.ok(second.startsWith('"Cruz, ""Alex""",2,'));
});
