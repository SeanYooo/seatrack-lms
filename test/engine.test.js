import test from "node:test";
import assert from "node:assert/strict";
import {
  apply, attention, automaticStatus, changesAttendance, createState, liveSession,
  pointsFor, presentMs, refuse, seatState, statusOf,
} from "../core/engine.js";

const S = 1000, M = 60 * S;
const ANA = "04A1B2C3", BEN = "04D4E5F6";

function room({ start = true } = {}) {
  const state = createState({
    students: [{ id: "ana", name: "Ana", seat: 1, card: ANA }, { id: "ben", name: "Ben", seat: 2, card: BEN }],
  });
  const log = [];
  const send = (at, type, extra = {}) => { const e = { type, at, ...extra }; log.push(e); return apply(state, e); };
  const at = (t) => send(t, "tick");
  const sit = (t, seat = 1) => send(t, "reading", { seat, value: 600 });
  const stand = (t, seat = 1) => send(t, "reading", { seat, value: 0 });
  const tap = (t, card = ANA) => send(t, "tap", { card });
  send(-20 * S, "link", { up: true });
  state.now = -20 * S;
  for (let n = 1; n <= 12; n++) stand(-20 * S, n);
  if (start) send(0, "start", { subject: "Math" });
  const ana = () => state.sessions[0].records.ana;
  const status = (id = "ana") => statusOf(state.sessions[0], state.sessions[0].records[id]);
  return { state, log, send, at, sit, stand, tap, ana, status };
}

test("card and weight together mean present, in either order", () => {
  const a = room();
  a.sit(10 * S); a.tap(20 * S);
  assert.equal(a.status(), "present");
  assert.equal(a.ana().arrivedAt, 20 * S);

  const b = room();
  b.tap(10 * S); b.sit(30 * S); b.at(33 * S);
  assert.equal(b.status(), "present");
  assert.equal(b.ana().arrivedAt, 30 * S);
});

test("neither signal alone is attendance", () => {
  const { state, sit, tap, at, send, status } = room();
  sit(10 * S); // Ana's seat, no card
  tap(10 * S, BEN); // Ben's card, empty seat
  at(15 * S);
  assert.equal(seatState(state, 1), "no-card");
  assert.equal(seatState(state, 2), "card-only");
  assert.equal(status("ana"), "waiting");
  at(5 * M);
  assert.deepEqual(attention(state).map((i) => i.kind).sort(), ["card-only", "no-card"]);
  send(60 * M, "end");
  assert.equal(status("ana"), "review");
  assert.equal(status("ben"), "review");
});

test("no signal at all is absent, but only once class ends", () => {
  const { at, send, status } = room();
  at(59 * M);
  assert.equal(status(), "waiting");
  send(60 * M, "end");
  assert.equal(status(), "absent");
});

test("ORIGINAL BUG: shifting in the chair no longer creates extra records", () => {
  const { state, sit, tap, send, ana, status } = room();
  sit(0); tap(5 * S);
  [49, 51, 48, 52, 0, 50, 0, 600].forEach((value, i) => send((6 + i) * S, "reading", { seat: 1, value }));
  assert.equal(state.sessions.length, 1);
  assert.equal(ana().intervals.length, 1);
  assert.equal(status(), "present");
});

test("ORIGINAL BUG: points never count twice", () => {
  const { sit, stand, tap, at, ana } = room();
  sit(0); tap(3 * S); stand(10 * M);
  tap(20 * M); sit(20 * M); stand(30 * M);
  tap(40 * M); sit(40 * M); stand(50 * M);
  at(60 * M);
  assert.equal(pointsFor(presentMs(ana(), 60 * M)), 3); // 30 minutes, not a growing total
});

test("ORIGINAL BUG: losing the Arduino never records a departure", () => {
  const { state, sit, tap, send, at, status } = room();
  sit(0); tap(5 * S);
  send(10 * M, "link", { up: false });
  at(40 * M);
  assert.equal(status(), "present");
  assert.equal(seatState(state, 1), "no-signal");
});

test("time during a sensor gap is not credited", () => {
  const { sit, tap, send, at, ana, status } = room();
  sit(0); tap(5 * S);
  send(10 * M, "sensor-lost", { seat: 1 });
  sit(30 * M); at(40 * M);
  assert.equal(status(), "present");
  assert.equal(presentMs(ana(), 40 * M), 20 * M - 5 * S);
});

test("an empty chair after a long gap is the teacher's call", () => {
  const { sit, tap, stand, send, at, status } = room();
  sit(0); tap(5 * S);
  send(20 * M, "link", { up: false });
  stand(50 * M); at(51 * M);
  assert.equal(status(), "review");
});

test("an absence needs a working sensor", () => {
  const state = createState({ students: [{ id: "ana", name: "Ana", seat: 1, card: ANA }] });
  apply(state, { type: "start", subject: "Math", at: 0 });
  apply(state, { type: "end", at: 60 * M });
  assert.equal(statusOf(state.sessions[0], state.sessions[0].records.ana), "review");
});

test("a short trip keeps the place; a long one needs a new tap", () => {
  const a = room();
  a.sit(0); a.tap(5 * S); a.stand(10 * M); a.at(11 * M);
  assert.equal(seatState(a.state, 1), "away");
  a.sit(14 * M); a.at(15 * M);
  assert.equal(a.status(), "present");

  const b = room();
  b.sit(0); b.tap(5 * S); b.stand(10 * M); b.at(20 * M);
  assert.equal(b.status(), "left");
  assert.equal(b.ana().intervals[0].to, 10 * M, "leaving is dated to when the weight dropped");
  b.sit(21 * M); b.at(22 * M);
  assert.equal(b.status(), "review");
  assert.equal(seatState(b.state, 1), "no-card");
  b.tap(23 * M);
  assert.equal(b.status(), "present");
});

test("sitting down just inside the time limit counts", () => {
  const { tap, sit, at, status } = room();
  tap(0); sit(59 * S); at(65 * S);
  assert.equal(status(), "present");
});

test("tapping while standing up does not count as seated", () => {
  const a = room();
  a.sit(0); a.stand(10 * S); a.tap(12 * S); a.at(20 * S);
  assert.equal(a.status(), "waiting");

  const b = room(); // only shifted
  b.sit(0); b.stand(10 * S); b.tap(12 * S); b.sit(13 * S); b.at(20 * S);
  assert.equal(b.status(), "present");
});

test("arriving and tapping before the bell counts from the bell", () => {
  const { state, sit, tap, send, ana, status } = room({ start: false });
  sit(0); tap(5 * S);
  tap(5 * S, BEN);
  send(2 * M, "start", { subject: "Math" });
  assert.equal(ana().arrivedAt, 2 * M);
  assert.equal(status(), "present");
  assert.equal(state.sessions[0].records.ben.tapPending, true);
});

test("getting up again before the bell cancels an early tap", () => {
  const { sit, tap, stand, send, status } = room({ start: false });
  sit(0); tap(5 * S); stand(60 * S);
  send(2 * M, "start", { subject: "Math" });
  assert.equal(status(), "waiting");
});

test("late is measured from the start of class", () => {
  const { sit, tap, status } = room();
  sit(16 * M); tap(16 * M + 5 * S);
  assert.equal(status(), "late");
});

test("a teacher's decision needs a reason, keeps the evidence, and can be undone", () => {
  const { state, send, ana, status } = room();
  send(60 * M, "end");
  const target = { sessionId: state.sessions[0].id, studentId: "ana" };
  assert.match(send(61 * M, "mark", { ...target, status: "excused", reason: " " }), /reason/);
  assert.equal(send(61 * M, "mark", { ...target, status: "excused", reason: "School event" }), null);
  assert.equal(status(), "excused");
  assert.equal(automaticStatus(state.sessions[0], ana()), "absent");
  assert.equal(send(62 * M, "unmark", target), null);
  assert.equal(status(), "absent");
  assert.equal(ana().marks.length, 2, "both changes stay on record");
});

test("a student's report reaches the teacher, and a decision closes it", () => {
  const { state, send } = room();
  const target = { sessionId: state.sessions[0].id, studentId: "ana" };
  send(1 * M, "report", { ...target, message: "My card is not working" });
  assert.equal(attention(state)[0].kind, "report");
  send(2 * M, "mark", { ...target, status: "present", reason: "Seen in class" });
  assert.equal(attention(state).length, 0);
});

test("a tap on an empty seat never undoes leaving early", () => {
  const { state, sit, tap, stand, send, at, status } = room();
  sit(0); tap(5 * S); stand(10 * M); at(20 * M);
  tap(30 * M);
  assert.equal(status(), "left");
  assert.equal(seatState(state, 1), "card-only");
  at(32 * M); send(60 * M, "end");
  assert.equal(status(), "left");
});

test("a tap on an empty seat never settles an unclear gap", () => {
  const { state, sit, tap, stand, send, at, status } = room();
  sit(0); tap(5 * S); send(10 * M, "sensor-lost", { seat: 1 });
  stand(20 * M); at(21 * M); tap(22 * M); at(24 * M); send(60 * M, "end");
  assert.equal(status(), "review");
  assert.equal(attention(state, state.sessions[0])[0].kind, "review");
});

test("sensor silence never uses up the time allowed out of the seat", () => {
  const a = room(); // silent, then seen empty: the five minutes start when it is seen
  a.sit(0); a.tap(5 * S); a.send(10 * M, "sensor-lost", { seat: 1 });
  a.stand(14 * M + 50 * S); a.at(15 * M + 30 * S);
  assert.equal(seatState(a.state, 1), "away");
  a.at(20 * M);
  assert.equal(a.status(), "left");

  const b = room(); // stepped out, silent, then seen seated: may have been back all along
  b.sit(0); b.tap(5 * S); b.stand(10 * M); b.at(10 * M + 30 * S);
  b.send(11 * M, "sensor-lost", { seat: 1 }); b.sit(16 * M); b.at(17 * M);
  assert.equal(b.status(), "review");
  assert.equal(attention(b.state)[0].kind, "no-card");
});

test("the class ends by itself, so leaving after the bell is not leaving early", () => {
  const { state, sit, tap, stand, at, send, status } = room();
  sit(0); tap(5 * S); stand(60 * M + 20 * S); at(90 * M);
  assert.equal(state.sessions[0].endedAt, 60 * M);
  assert.equal(status(), "present");
  assert.match(send(90 * M, "end"), /No class is running/);

  const late = room(); // the teacher presses End at the very moment it ends, or long after
  assert.match(late.send(60 * M, "end"), /No class is running/);
  assert.equal(late.send(61 * M, "start", { subject: "English", lengthMs: 90 * M }), null);
  assert.equal(late.state.sessions[1].endsAt, 151 * M);
  assert.match(room({ start: false }).send(0, "start", { subject: "English", lengthMs: 1 }), /between 5 minutes/);
  assert.match(room({ start: false }).send(0, "start", { subject: "English", lengthMs: 301 * M }), /between 5 minutes/);
});

test("back in the seat without a new tap is for the teacher to settle", () => {
  const { state, sit, tap, stand, at, status } = room();
  sit(0); tap(5 * S); stand(10 * M); sit(16 * M); at(17 * M);
  assert.equal(seatState(state, 1), "no-card");
  at(61 * M);
  assert.equal(status(), "review");

  const packed = room(); // packs up ten seconds before the bell
  packed.sit(0); packed.tap(5 * S); packed.stand(10 * M); packed.sit(16 * M); packed.stand(60 * M - 10 * S); packed.at(61 * M);
  assert.equal(packed.status(), "review");

  const justInTime = room(); // sits at 4:59, settles after the five minutes are up
  justInTime.sit(0); justInTime.tap(5 * S); justInTime.stand(10 * M); justInTime.sit(15 * M - S); justInTime.at(16 * M);
  assert.equal(justInTime.status(), "present");
});

test("a tap waits for the student to sit, however long that takes", () => {
  const { sit, tap, at, status, ana } = room();
  tap(1 * M); at(9 * M); sit(10 * M); at(11 * M);
  assert.equal(status(), "present");
  assert.equal(ana().arrivedAt, 10 * M);
});

test("a student who came early and stayed does not have to tap again", () => {
  const early = (steps) => { const r = room({ start: false }); steps(r); r.send(40 * M, "start", { subject: "Math" }); r.at(41 * M); return r.status(); };
  assert.equal(early((r) => { r.sit(0); r.tap(5 * S); }), "present");
  assert.equal(early((r) => { r.tap(0); r.sit(30 * S); }), "present");
  assert.equal(early((r) => { r.sit(0); r.tap(5 * S); r.stand(10 * M); r.sit(12 * M); }), "waiting", "got up in between");
  assert.equal(early((r) => { r.tap(0); r.sit(30 * M); }), "waiting", "an old tap says nothing about who sat down later");
  assert.equal(early((r) => { r.sit(30 * M); r.stand(31 * M); r.tap(31 * M + 3 * S); r.sit(31 * M + 10 * S); }), "present", "tapped after getting up");
  assert.equal(early((r) => { r.sit(0); r.tap(5 * S); r.stand(40 * M - S); }), "waiting", "left just before the start");
  assert.equal(early((r) => { r.sit(0); r.tap(5 * S); r.stand(40 * M - S); r.sit(40 * M - S / 2); }), "present");

  const shifting = room({ start: false }); // off the seat for a moment, exactly at the start
  shifting.sit(0); shifting.tap(5 * S); shifting.stand(40 * M - S); shifting.send(40 * M, "start", { subject: "Math" }); shifting.sit(40 * M + S); shifting.at(41 * M);
  assert.equal(shifting.status(), "present");

  const gone = room({ start: false }); // got up just before the start, and someone sits there much later
  gone.sit(30 * M); gone.tap(31 * M); gone.stand(40 * M - 3 * S); gone.send(40 * M, "start", { subject: "Math" }); gone.sit(70 * M); gone.at(71 * M);
  assert.equal(gone.status(), "waiting");
});

test("every class needs a new tap", () => {
  const { state, sit, tap, send, at } = room({ start: false });
  sit(0); tap(5 * S);
  send(1 * M, "start", { subject: "Math", lengthMs: 5 * M }); at(7 * M);
  send(7 * M, "start", { subject: "English" }); at(8 * M);
  assert.equal(statusOf(state.sessions[0], state.sessions[0].records.ana), "present");
  assert.equal(statusOf(state.sessions[1], state.sessions[1].records.ana), "waiting");
});

test("a tap while out of the seat counts once the student sits", () => {
  const { sit, tap, stand, at, status, ana } = room();
  sit(0); tap(5 * S); stand(10 * M); tap(14 * M + 55 * S); sit(15 * M + 5 * S); at(16 * M);
  assert.equal(status(), "present");
  assert.equal(ana().intervals.at(-1).from, 15 * M + 5 * S);

  const b = room(); // the tap alone still changes nothing
  b.sit(0); b.tap(5 * S); b.stand(10 * M); b.tap(14 * M + 55 * S); b.at(20 * M);
  assert.equal(b.status(), "left");
});

test("the limits are where the settings say", () => {
  const seated = (value, wait) => { const r = room(); r.send(0, "reading", { seat: 1, value }); r.at(wait); return r.state.seats[1].signal; };
  assert.equal(seated(49, 5 * S), "empty");
  assert.equal(seated(50, 5 * S), "occupied");
  assert.equal(seated(600, 1999), "empty", "weight must hold for two seconds");
  assert.equal(seated(600, 2000), "occupied");

  const held = room(); // between 35 and 50, an occupied seat stays occupied
  held.sit(0); held.at(3 * S); held.send(4 * S, "reading", { seat: 1, value: 36 }); held.at(5 * M);
  assert.equal(held.state.seats[1].signal, "occupied");
  held.send(5 * M, "reading", { seat: 1, value: 34 }); held.at(5 * M + 5 * S);
  assert.equal(held.state.seats[1].signal, "empty");

  for (const [arrive, expected] of [[15 * M, "present"], [15 * M + 1, "late"]]) {
    const r = room(); r.sit(14 * M); r.tap(arrive);
    assert.equal(r.status(), expected);
  }
  for (const [start, expected] of [[15 * M, "present"], [15 * M + 1, "waiting"]]) { // tapped early, sits after the start
    const r = room({ start: false }); r.tap(0); r.send(start, "start", { subject: "Math" }); r.sit(20 * M); r.at(21 * M);
    assert.equal(r.status(), expected);
  }
});

test("time never runs backwards", () => {
  const { state, sit, tap, at, ana } = room();
  sit(0); tap(5 * S); at(10 * M); at(2 * M);
  assert.equal(state.now, 10 * M);
  assert.equal(presentMs(ana(), state.now), 10 * M - 5 * S);
});

test("one seat and one card per student, unchanged during class", () => {
  const { state, send } = room({ start: false });
  const student = (extra) => ({ type: "student", studentId: "cy", name: "Cy", seat: 3, card: null, ...extra });
  assert.match(refuse(state, student({ seat: 1 })), /Ana/);
  assert.match(refuse(state, student({ card: BEN })), /Ben/);
  for (const studentId of ["__proto__", "constructor", "toString"]) assert.match(refuse(state, student({ studentId })), /not valid/);
  assert.equal(refuse(state, student()), null);
  send(0, "start", { subject: "Math" });
  assert.match(refuse(state, student()), /between classes/);
});

test("history keeps the names and seats it was recorded with", () => {
  const { send, ana } = room();
  send(60 * M, "end");
  send(61 * M, "student", { studentId: "ana", name: "Ana Reyes", seat: 9, card: ANA });
  assert.equal(ana().name, "Ana");
  assert.equal(ana().seat, 1);
});

// Small seeded generator so failures can be reproduced.
function random(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}
const attendanceOf = (state) => JSON.stringify([
  state.sessions, state.notices, state.students,
  Object.values(state.seats).map(({ pressed, signal, since, changeAt }) => ({ pressed, signal, since, changeAt })),
]);

test("replaying only the logged events rebuilds identical attendance (200 random classes)", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const next = random(seed);
    const make = () => createState({ students: [{ id: "ana", name: "Ana", seat: 1, card: ANA }, { id: "ben", name: "Ben", seat: 2, card: BEN }] });
    const live = make(), log = [];
    let at = 0;
    const summary = () => {
      const session = liveSession(live);
      return session ? { id: session.id, ...Object.fromEntries(Object.values(session.records).map((r) => [r.studentId, automaticStatus(session, r)])) } : {};
    };
    const send = (event) => {
      const keep = changesAttendance(live, event);
      const before = summary();
      if (apply(live, event) === null && keep) log.push(event);
      const after = summary();
      if (before.id && before.id === after.id) for (const id of ["ana", "ben"]) {
        if (["left", "review"].includes(before[id]) && ["present", "late"].includes(after[id]))
          assert.ok(["verified", "away"].includes(liveSession(live).records[id].claim), `seed ${seed}: present again without both signals`);
      }
    };
    send({ type: "link", up: true, at });
    for (let i = 0; i < 300; i++) {
      at += Math.floor(next() * 40 * S);
      const roll = next(), seat = 1 + Math.floor(next() * 2);
      if (roll < 0.6) send({ type: "reading", seat, value: [0, 30, 40, 55, 600][Math.floor(next() * 5)], at });
      else if (roll < 0.75) send({ type: "tap", card: next() < 0.5 ? ANA : BEN, at });
      else if (roll < 0.8) send({ type: "start", subject: "Math", at });
      else if (roll < 0.82) send({ type: "end", at });
      else if (roll < 0.86) send({ type: "link", up: next() < 0.6, at });
      else if (roll < 0.88) send({ type: "sensor-lost", seat, at });
      else send({ type: "tick", at });
    }
    send({ type: "end", at });
    apply(live, { type: "tick", at });

    const replayed = make();
    for (const event of log) assert.equal(apply(replayed, event), null);
    apply(replayed, { type: "tick", at });
    assert.equal(attendanceOf(replayed), attendanceOf(live), `seed ${seed}`);

    for (const session of live.sessions) for (const record of Object.values(session.records)) {
      const total = presentMs(record, session.endedAt);
      assert.ok(total >= 0 && total <= session.endedAt - session.startedAt, `seed ${seed}: impossible duration`);
      if (record.arrivedAt !== null) assert.ok(record.firstTapAt !== null && record.firstSeatAt !== null, `seed ${seed}: present without both signals`);
      record.intervals.reduce((end, i) => { assert.ok(i.from >= end && i.to >= i.from, `seed ${seed}: overlapping time`); return i.to; }, 0);
    }
  }
});
