import test from "node:test";
import assert from "node:assert/strict";
import { parseLine } from "../core/protocol.js";

test("reads the original seat format", () => {
  assert.deepEqual(parseLine("12:640"), { type: "reading", seat: 12, value: 640 });
  assert.deepEqual(parseLine(" 1 : 0\r"), { type: "reading", seat: 1, value: 0 });
});

test("reads the proposed card format", () => {
  assert.deepEqual(parseLine("RFID:04 a1 b2 c3"), { type: "tap", card: "04A1B2C3" });
  assert.deepEqual(parseLine("rfid:04:A1:B2:C3"), { type: "tap", card: "04A1B2C3" });
});

test("ignores anything malformed, including the markup the original page would have run", () => {
  for (const line of [
    "", "hello", "1", "1:", ":5", "0:100", "13:100", "1:1024", "1:-5", "1:100abc", "1:2:3",
    "<img src=x onerror=alert(1)>:100", "RFID:", "RFID:12", "RFID:ZZZZZZZZ", `RFID:${"A".repeat(40)}`, "1:1".padEnd(200), null, undefined,
  ]) assert.equal(parseLine(line), null, String(line));
});
