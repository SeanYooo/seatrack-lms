import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { presentMs, statusOf } from "../core/engine.js";
import { createApp, isLocalRequest } from "../server/app.js";
import { createClassroom } from "../server/classroom.js";

const S = 1000, M = 60 * S;
const tempLog = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "seatrack-")), "log.jsonl");

function classroom(file, clock) {
  return createClassroom({ file, clock: () => clock.now });
}
function begin(file, clock) {
  const room = classroom(file, clock);
  assert.equal(room.fromPage({ type: "student", studentId: "ana", name: "Ana", seat: 1, card: "04A1B2C3" }), null);
  room.fromHardware({ type: "link", up: true });
  room.fromHardware({ type: "reading", seat: 1, value: 600 });
  clock.now += 3 * S;
  assert.equal(room.fromPage({ type: "start", subject: "Math" }), null);
  room.fromHardware({ type: "tap", card: "04A1B2C3" });
  return room;
}
const record = (room) => room.state.sessions[0].records.ana;

test("attendance survives a crash, and unseen time is a gap rather than a departure", () => {
  const file = tempLog(), clock = { now: 1_000_000 };
  const before = begin(file, clock);
  const arrived = record(before).arrivedAt;
  for (let i = 0; i < 600; i++) { clock.now += S; before.fromHardware({ type: "reading", seat: 1, value: 600 }); before.tick(); }

  const lastSeen = clock.now;
  before.close();
  clock.now += 20 * M; // power cut
  const after = classroom(file, clock);
  assert.equal(record(after).arrivedAt, arrived);
  assert.equal(statusOf(after.state.sessions[0], record(after)), "present");
  assert.ok(lastSeen - record(after).gapSince <= 30 * S, "the heartbeat keeps the time that was observed");

  after.fromHardware({ type: "link", up: true });
  after.fromHardware({ type: "reading", seat: 1, value: 600 });
  clock.now += 5 * S; after.tick();
  assert.equal(record(after).claim, "verified");
});

test("only meaningful readings reach the disk", () => {
  const file = tempLog(), clock = { now: 0 };
  const room = begin(file, clock);
  const lines = () => fs.readFileSync(file, "utf8").split("\n").length;
  const before = lines();
  for (let i = 0; i < 25; i++) { clock.now += S; room.fromHardware({ type: "reading", seat: 1, value: 500 + i }); room.tick(); }
  assert.equal(lines(), before);
});

test("a sensor that goes quiet is reported, not treated as an empty seat", () => {
  const clock = { now: 0 };
  const room = begin(null, clock);
  clock.now += 15 * S; room.tick();
  assert.equal(room.state.seats[1].signal, "unknown");
  assert.equal(record(room).claim, "verified");
});

test("a half-written last line is dropped; damage elsewhere stops the server", () => {
  const file = tempLog(), clock = { now: 0 };
  begin(file, clock).close();
  fs.appendFileSync(file, '{"type":"end","a');
  const again = classroom(file, clock);
  assert.equal(again.state.sessions[0].endedAt, null);
  again.close();
  fs.writeFileSync(file, `oops\n${fs.readFileSync(file, "utf8")}`);
  assert.throws(() => classroom(file, clock), /line 1 is damaged/);
});

test("the page cannot pretend to be the hardware", () => {
  const room = createClassroom({ clock: () => 0 });
  for (const type of ["tap", "reading", "link", "sensor-lost", "tick", "constructor"]) {
    assert.match(room.fromPage({ type, seat: 1, value: 600, card: "04A1B2C3", up: true }), /not understood/);
  }
  for (const junk of [null, 5, "start", []]) assert.match(room.fromPage(junk), /not understood/);
});

test("nothing changes when the disk refuses the write", (t) => {
  const file = tempLog(), clock = { now: 0 };
  const room = begin(file, clock);
  const size = fs.statSync(file).size;
  const append = fs.appendFileSync;
  const broken = t.mock.method(fs, "appendFileSync", (target, line) => { append(target, line.slice(0, 9)); throw new Error("disk full"); });
  t.mock.method(console, "error", () => {});
  assert.match(room.fromPage({ type: "end" }), /nothing was changed/);
  assert.equal(room.state.sessions[0].endedAt, null);
  room.fromHardware({ type: "reading", seat: 1, value: 0 }); // must not crash the server
  clock.now += 40 * S; room.tick();
  assert.equal(room.state.notSaving, true);
  assert.equal(fs.statSync(file).size, size, "no half-written line is left behind");
  broken.mock.restore();
  clock.now += S; room.tick();
  assert.equal(room.state.notSaving, false);
  room.close();
  classroom(file, clock); // still readable
});

test("a second SeaTrack cannot touch the first one's log", () => {
  const file = tempLog(), clock = { now: 0 };
  const room = begin(file, clock);
  const before = fs.readFileSync(file, "utf8");
  assert.throws(() => classroom(file, clock), /already running/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  room.close();
  fs.writeFileSync(`${file}.lock`, "999999999"); // a crash leaves its lock behind
  classroom(file, clock);
});

test("time asleep is a gap, not attendance", () => {
  const clock = { now: 0 };
  const room = begin(null, clock);
  for (let i = 0; i < 60; i++) { clock.now += S; room.fromHardware({ type: "reading", seat: 1, value: 600 }); room.tick(); }
  clock.now += 40 * M; // lid closed
  room.fromHardware({ type: "reading", seat: 1, value: 600 });
  clock.now += 3 * S; room.fromHardware({ type: "reading", seat: 1, value: 600 }); room.tick();
  assert.ok(presentMs(record(room), room.state.now) < 70 * S);
  assert.ok(record(room).gapMs >= 39 * M);
});

test("a card held on the reader counts as one tap", () => {
  const file = tempLog(), clock = { now: 0 };
  const room = begin(file, clock);
  const notices = room.state.notices.length;
  for (let i = 0; i < 50; i++) { clock.now += 100; room.fromHardware({ type: "tap", card: "04A1B2C3" }); }
  assert.equal(room.state.notices.length, notices);
});

test("other websites and other computers are turned away", async () => {
  assert.ok(isLocalRequest({ host: "localhost:3000" }));
  assert.ok(isLocalRequest({ host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" }));
  assert.ok(!isLocalRequest({ host: "localhost:3000", origin: "https://evil.example" }));
  assert.ok(!isLocalRequest({ host: "evil.example" }));
  assert.ok(!isLocalRequest({}));

  const { server, io } = createApp(createClassroom());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /data-mode="live"/);
    const rebound = await new Promise((resolve) => http.get(base, { headers: { host: "evil.example" } }, (r) => { r.resume(); resolve(r.statusCode); }));
    assert.equal(rebound, 403);
    const socket = (headers) => fetch(`${base}/socket.io/?EIO=4&transport=polling`, { headers }).then((r) => r.status);
    assert.equal(await socket({}), 200);
    assert.equal(await socket({ origin: "https://evil.example" }), 403);
    for (const secret of ["/data/attendance.jsonl", "/package.json", "/server/app.js", "/js/..%2fpackage.json"]) {
      assert.notEqual((await fetch(base + secret)).status, 200, secret);
    }
  } finally {
    await io.close();
  }
});

test("no malformed command can stop the server", () => {
  const clock = { now: 0 };
  const room = begin(null, clock);
  const sessionId = room.state.sessions[0].id;
  const odd = [null, 1, NaN, true, "", "constructor", [], ["ana"], {}, { toString: 1 }, Object.create(null)];
  for (const type of ["start", "end", "mark", "unmark", "report", "resolve-report", "student", "remove-student", "settings", "tick", "constructor", ...odd])
    for (const field of ["subject", "sessionId", "studentId", "status", "reason", "message", "name", "seat", "card", "threshold", "awayMs"])
      for (const value of odd)
        assert.doesNotThrow(() => room.fromPage({ type, sessionId, studentId: "ana", status: "present", reason: "x", message: "x", [field]: value }), `${String(field)}`);
  for (const request of odd) assert.doesNotThrow(() => room.fromPage(request));
});

test("a connection change that could not be saved is tried again", (t) => {
  const file = tempLog(), clock = { now: 0 };
  const room = begin(file, clock);
  const broken = t.mock.method(fs, "appendFileSync", () => { throw new Error("disk full"); });
  clock.now += S; room.fromHardware({ type: "link", up: false });
  assert.equal(room.state.link, true);
  broken.mock.restore();
  clock.now += S; room.tick();
  assert.equal(room.state.link, false);
  room.close();
});

test("many starts at once leave exactly one owner, even after a crash", async () => {
  const log = new URL("../server/log.js", import.meta.url).href;
  const script = `import(${JSON.stringify(log)}).then(({ openLog }) => { try { openLog(process.argv[1]); console.log("owner"); setTimeout(() => {}, 1500); } catch { console.log("refused"); } })`;
  const round = async (stale) => {
    const file = tempLog();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (stale !== null) fs.writeFileSync(`${file}.lock`, stale);
    const runs = await Promise.all(Array.from({ length: 4 }, () => new Promise((resolve) => execFile(process.execPath, ["-e", script, file], (_, out) => resolve(out.trim())))));
    assert.equal(runs.filter((r) => r === "owner").length, 1, `${stale}: ${runs}`);
  };
  for (const stale of [null, "999999999", ""]) await Promise.all([round(stale), round(stale), round(stale)]);
});

test("while one process clears a crashed server's lock, others stay out", () => {
  const file = tempLog();
  fs.writeFileSync(`${file}.lock`, "999999999");
  fs.writeFileSync(`${file}.lock.clearing`, "1");
  assert.throws(() => classroom(file, { now: 0 }), /already starting/);
  assert.equal(fs.readFileSync(`${file}.lock`, "utf8"), "999999999");
});
