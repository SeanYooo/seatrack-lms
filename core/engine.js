// SeaTrack attendance engine.
//
// Rule: a registered card AND weight in that student's seat -> present.
//       Neither signal -> absent. Only one of them -> the teacher decides.
//
// The engine has no timers, no I/O and no DOM. Time comes only from events, and
// every deadline is applied at its own due time, so the result does not depend on
// how often the engine is ticked. Replaying the same events gives the same state.
// It runs in exactly one place at a time: the server in class, the browser in the demo.

export const SEAT_COUNT = 12; // the capstone prototype had twelve sensors
export const STATUSES = ["present", "late", "left", "excused", "absent"];

const SECOND = 1000;
const MINUTE = 60 * SECOND;

// `threshold` is the original project's value. The rest are design choices that
// still need calibrating against the real chairs.
export const DEFAULT_SETTINGS = {
  threshold: 50, //            reading (0-1023) that counts as weight
  settleMs: 2 * SECOND, //     weight must hold this long to count as seated
  leaveMs: 5 * SECOND, //      and be gone this long to count as up
  tapWindowMs: 60 * SECOND, // time to sit down after tapping
  awayMs: 5 * MINUTE, //       time out of the seat before it counts as leaving
  lateAfterMs: 15 * MINUTE,
  earlyMs: 15 * MINUTE, //     how long a card tapped before class stays valid
};

// A sensor silent for longer than this during class cannot prove an absence.
const GAP_NEEDS_REVIEW_MS = MINUTE;
const MAX_NOTICES = 60;

export function createState({ students = [], source = "hardware", at = 0, settings = {} } = {}) {
  const state = {
    now: at,
    revision: 0, // goes up whenever something other than a raw value changed
    source, // "hardware" or "simulated"; stamped on every class it records
    settings: { ...DEFAULT_SETTINGS, ...settings },
    link: false,
    students: {},
    seats: {},
    earlyTaps: {},
    unknownCard: null,
    sessions: [],
    notices: [],
  };
  for (const s of students) state.students[s.id] = { id: s.id, name: s.name, seat: s.seat ?? null, card: s.card ?? null };
  for (let n = 1; n <= SEAT_COUNT; n++) {
    state.seats[n] = { value: null, pressed: false, signal: "unknown", since: at, changeAt: null };
  }
  return state;
}

// ---- Reading the state ---------------------------------------------------

export const liveSession = (state) => {
  const last = state.sessions.at(-1);
  return last && last.endedAt === null ? last : null;
};
export const studentInSeat = (state, seat) => Object.values(state.students).find((s) => s.seat === Number(seat)) ?? null;
export const studentByCard = (state, card) => Object.values(state.students).find((s) => s.card && s.card === card) ?? null;
export const releaseLevel = (settings) => Math.floor(settings.threshold * 0.7);

const recordForSeat = (session, seat) => Object.values(session.records).find((r) => r.seat === Number(seat)) ?? null;

export function gapMs(record, until) {
  return record.gapMs + (record.gapSince === null ? 0 : Math.max(0, until - record.gapSince));
}

/** What the two signals say, ignoring any teacher decision. */
export function automaticStatus(session, record) {
  if (record.arrivedAt !== null) {
    if (record.claim === "left") return "left";
    if (record.claim === "unsure") return "review";
    return record.arrivedAt > session.startedAt + session.lateAfterMs ? "late" : "present";
  }
  if (session.endedAt === null) return "waiting";
  const oneSignal = record.firstTapAt !== null || record.firstSeatAt !== null;
  return oneSignal || gapMs(record, session.endedAt) >= GAP_NEEDS_REVIEW_MS ? "review" : "absent";
}

export const currentMark = (record) => {
  const last = record.marks.at(-1);
  return last && last.status ? last : null;
};
export const statusOf = (session, record) => currentMark(record)?.status ?? automaticStatus(session, record);

/** Verified time in the seat. Always derived from intervals, never accumulated. */
export function presentMs(record, now) {
  return record.intervals.reduce((sum, i) => sum + Math.max(0, (i.to ?? now) - i.from), 0);
}
/** The original project gave 0.1 point per minute in the seat. */
export const pointsFor = (ms) => Math.round(ms / MINUTE) / 10;

/** One plain-language state per seat. This drives the map, so it lives with the rules. */
export function seatState(state, n) {
  const seat = state.seats[n];
  const session = liveSession(state);
  const record = session ? recordForSeat(session, n) : null;
  if (seat.signal === "unknown") return "no-signal";
  const seated = seat.signal === "occupied";
  if (!session) return seated ? "seated" : "empty";
  if (!record) return seated ? "no-card" : "empty";
  if (record.claim === "verified") return automaticStatus(session, record);
  if (record.claim === "away") return "away";
  if (record.tapPending && !seated) return "no-weight";
  if (seated) return "no-card";
  return record.firstTapAt !== null && record.arrivedAt === null ? "card-only" : "empty";
}

/** Is the student's card counted right now? */
export const cardCounts = (record) => record.tapPending || record.claim === "verified" || record.claim === "away";

/** Everything the teacher may need to act on, most urgent first. */
export function attention(state, session = liveSession(state)) {
  if (!session) return [];
  const live = session.endedAt === null;
  const items = [];
  for (const record of Object.values(session.records)) {
    const base = { studentId: record.studentId, name: record.name, seat: record.seat };
    if (record.report && !record.report.resolvedAt) items.push({ ...base, kind: "report", rank: 0, at: record.report.at });
    if (currentMark(record)) continue;
    if (!live) {
      if (automaticStatus(session, record) === "review") items.push({ ...base, kind: "review", rank: 1, at: session.endedAt });
      continue;
    }
    const seat = seatState(state, record.seat);
    if (seat === "no-card") items.push({ ...base, kind: "no-card", rank: 1, at: state.seats[record.seat].since });
    else if (seat === "no-weight") items.push({ ...base, kind: "no-weight", rank: 2, at: record.lastTapAt });
    else if (seat === "card-only")
      items.push({ ...base, kind: "card-only", rank: 1, at: record.lastTapAt });
    else if (record.claim === "unsure") items.push({ ...base, kind: "unsure", rank: 1, at: state.seats[record.seat].since });
    else if (seat === "no-signal") items.push({ ...base, kind: "no-signal", rank: 3, at: state.seats[record.seat].since });
    else if (seat === "away") items.push({ ...base, kind: "away", rank: 4, at: record.awaySince });
  }
  if (live) {
    for (let n = 1; n <= SEAT_COUNT; n++) {
      if (!recordForSeat(session, n) && state.seats[n].signal === "occupied")
        items.push({ studentId: null, name: null, seat: n, kind: "unassigned", rank: 1, at: state.seats[n].since });
    }
  }
  return items.sort((a, b) => a.rank - b.rank || a.at - b.at || a.seat - b.seat);
}

export function tally(session) {
  const counts = { present: 0, late: 0, left: 0, excused: 0, absent: 0, review: 0, waiting: 0 };
  for (const record of Object.values(session.records)) counts[statusOf(session, record)]++;
  return counts;
}

// ---- Checking events -----------------------------------------------------

const isText = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const isSeat = (n) => Number.isInteger(n) && n >= 1 && n <= SEAT_COUNT;
export const isCard = (c) => typeof c === "string" && /^[0-9A-F]{8,20}$/.test(c);

/** Returns a sentence explaining why the event is refused, or null if it is fine. */
export function refuse(state, event) {
  const live = liveSession(state);
  if (!event || typeof event !== "object") return "That request was not understood.";
  if (event.studentId !== undefined && typeof event.studentId !== "string") return "That student ID is not valid.";
  const record = () => {
    const session = state.sessions.find((s) => s.id === event.sessionId);
    return session && Object.hasOwn(session.records, String(event.studentId)) ? session.records[event.studentId] : null;
  };
  switch (event.type) {
    case "tick":
      return null;
    case "reading":
      return isSeat(event.seat) && Number.isInteger(event.value) && event.value >= 0 && event.value <= 1023
        ? null : "That reading is outside the sensor's range.";
    case "sensor-lost":
      return isSeat(event.seat) ? null : "There is no such seat.";
    case "link":
      return typeof event.up === "boolean" ? null : "That request was not understood.";
    case "tap":
      return isCard(event.card) ? null : "That card number could not be read.";
    case "start":
      if (live) return `${live.subject} is still running. End it first.`;
      if (!Object.values(state.students).some((s) => s.seat)) return "Give at least one student a seat first.";
      return isText(event.subject, 60) ? null : "Choose a subject first.";
    case "end":
      return live ? null : "No class is running.";
    case "mark":
      if (!record()) return "That attendance record does not exist.";
      if (!STATUSES.includes(event.status)) return "Choose a status.";
      return isText(event.reason, 200) ? null : "Add a short reason, so the change can be explained later.";
    case "unmark":
      return record() && currentMark(record()) ? null : "There is no change to undo.";
    case "report":
      if (!record()) return "That attendance record does not exist.";
      return isText(event.message, 200) ? null : "Say what is wrong first.";
    case "resolve-report":
      return record()?.report && !record().report.resolvedAt ? null : "That report is already closed.";
    case "student": {
      if (live) return "Seats and cards can only change between classes.";
      if (typeof event.studentId !== "string" || !/^[\w-]{1,20}$/.test(event.studentId) || event.studentId in {}) return "That student ID is not valid.";
      if (!isText(event.name, 60)) return "Enter the student's name.";
      if (event.seat !== null && !isSeat(event.seat)) return "There is no such seat.";
      if (event.card !== null && !isCard(event.card)) return "A card number is 8 to 20 characters, using 0-9 and A-F.";
      const others = Object.values(state.students).filter((s) => s.id !== event.studentId);
      const sameSeat = event.seat !== null && others.find((s) => s.seat === event.seat);
      if (sameSeat) return `Seat ${event.seat} already belongs to ${sameSeat.name}.`;
      const sameCard = event.card !== null && others.find((s) => s.card === event.card);
      return sameCard ? `That card already belongs to ${sameCard.name}.` : null;
    }
    case "remove-student":
      if (live) return "Seats and cards can only change between classes.";
      return Object.hasOwn(state.students, String(event.studentId)) ? null : "That student is not on the list.";
    case "settings": {
      if (live) return "Rules can only change between classes.";
      const inRange = (v, lo, hi) => v === undefined || (Number.isInteger(v) && v >= lo && v <= hi);
      if (!inRange(event.threshold, 10, 1000)) return "The seat threshold must be between 10 and 1000.";
      if (!inRange(event.lateAfterMs, 0, 120 * MINUTE)) return "The late cutoff must be between 0 and 120 minutes.";
      return inRange(event.awayMs, MINUTE, 60 * MINUTE) ? null : "The time-out allowance must be between 1 and 60 minutes.";
    }
    default:
      return "That request was not understood.";
  }
}

// ---- Applying events -----------------------------------------------------

/** Updates `state` in place. Refused events change nothing. Returns the refusal, or null. */
export function apply(state, event) {
  const refusal = refuse(state, event);
  if (refusal) return refusal;
  const at = Math.max(state.now, Number.isFinite(event.at) ? event.at : state.now); // clocks never run backwards
  if (changesAttendance(state, event)) state.revision++;
  runDeadlines(state, at);
  state.now = at;
  handlers[event.type]?.(state, event, at);
  return null;
}

/**
 * Readings arrive constantly but rarely mean anything new. Only these need logging:
 * replaying them alone rebuilds the same attendance.
 */
export function changesAttendance(state, event) {
  if (event.type === "tick") return false;
  if (event.type !== "reading") return true;
  const seat = state.seats[event.seat];
  return !seat || seat.changeAt === null && seat.signal === "unknown" || pressedAfter(state, seat, event.value) !== seat.pressed;
}

// Two levels instead of one, so a reading hovering at the threshold cannot flicker.
function pressedAfter(state, seat, value) {
  if (value >= state.settings.threshold) return true;
  if (value < releaseLevel(state.settings)) return false;
  return seat.pressed;
}

const handlers = {
  link(state, { up }, at) {
    if (state.link === up) return;
    state.link = up;
    if (up) return notice(state, at, "link", "The Arduino is connected.");
    notice(state, at, "trouble", "The Arduino was disconnected. Attendance is on hold, and nobody is marked as leaving.");
    for (let n = 1; n <= SEAT_COUNT; n++) loseSensor(state, n, at);
  },

  "sensor-lost"(state, { seat }, at) {
    if (state.seats[seat].signal === "unknown" && state.seats[seat].changeAt === null) return;
    loseSensor(state, seat, at);
    notice(state, at, "trouble", `The sensor under seat ${seat} stopped reporting.`);
  },

  reading(state, { seat: n, value }, at) {
    const seat = state.seats[n];
    const pressed = pressedAfter(state, seat, value);
    const firstReading = seat.signal === "unknown" && seat.changeAt === null;
    seat.value = value;
    if (!firstReading && pressed === seat.pressed) return;
    seat.pressed = pressed;
    // Start waiting for the new position to settle, or cancel if it went straight back.
    const settled = seat.signal === (pressed ? "occupied" : "empty");
    seat.changeAt = settled ? null : at;
    if (!settled || !pressed) return;
    // Tapped while shifting in the chair: the weight is back, so both signals agree again.
    const session = liveSession(state);
    const record = session && recordForSeat(session, n);
    if (record?.tapPending) verify(state, session, record, at);
  },

  tap(state, { card }, at) {
    const student = studentByCard(state, card);
    if (!student) {
      state.unknownCard = { card, at };
      return notice(state, at, "trouble", `An unregistered card was tapped (${card}).`);
    }
    const session = liveSession(state);
    if (!session) {
      state.earlyTaps[student.id] = at;
      return notice(state, at, "tap", `${student.name} tapped before class.`);
    }
    const record = session.records[student.id];
    if (!record) return notice(state, at, "trouble", `${student.name} tapped, but has no seat.`);
    record.firstTapAt ??= at;
    record.lastTapAt = at;
    if (record.claim === "verified") return notice(state, at, "tap", `${student.name} tapped again. Already checked in.`);
    if (hasWeight(state, record.seat)) return verify(state, session, record, at);
    record.tapPending = true;
    notice(state, at, "tap", `${student.name} tapped. Waiting for weight in seat ${record.seat}.`);
  },

  start(state, { subject }, at) {
    const session = {
      id: `class-${at}-${state.sessions.length + 1}`,
      subject: subject.trim(),
      startedAt: at,
      endedAt: null,
      lateAfterMs: state.settings.lateAfterMs,
      source: state.source,
      records: {},
    };
    // Names and seats are copied, so later changes to the list never rewrite history.
    for (const student of Object.values(state.students)) {
      if (!student.seat) continue;
      const seat = state.seats[student.seat];
      session.records[student.id] = {
        studentId: student.id, name: student.name, seat: student.seat,
        claim: "none", // none | verified | away | left | unsure
        tapPending: false, // card tapped, waiting for weight. Separate from the claim, so it cannot erase one
        arrivedAt: null, firstTapAt: null, lastTapAt: null,
        firstSeatAt: seat.signal === "occupied" ? at : null,
        awaySince: null,
        awayUnseenMs: 0, // sensor silence while away, which never counts against the student
        intervals: [],
        gapMs: 0, gapSince: seat.signal === "unknown" ? at : null,
        marks: [], report: null,
      };
    }
    state.sessions.push(session);
    notice(state, at, "class", `${session.subject} started.`);
    for (const [id, tappedAt] of Object.entries(state.earlyTaps)) {
      const record = session.records[id];
      if (!record || at - tappedAt > state.settings.earlyMs) continue;
      record.firstTapAt = tappedAt;
      record.lastTapAt = at; // still on the way to the seat: the time to sit down starts now
      if (hasWeight(state, record.seat)) verify(state, session, record, at);
      else record.tapPending = true;
    }
    state.earlyTaps = {};
  },

  end(state, _event, at) {
    const session = liveSession(state);
    for (const record of Object.values(session.records)) {
      closeInterval(record, at);
      record.gapMs = gapMs(record, at);
      record.gapSince = null;
    }
    session.endedAt = at;
    notice(state, at, "class", `${session.subject} ended.`);
  },

  mark(state, { sessionId, studentId, status, reason }, at) {
    const record = findRecord(state, sessionId, studentId);
    record.marks.push({ status, reason: reason.trim(), at });
    if (record.report) record.report.resolvedAt ??= at;
    notice(state, at, "mark", `${record.name} was marked ${status} by the teacher.`);
  },

  unmark(state, { sessionId, studentId }, at) {
    const record = findRecord(state, sessionId, studentId);
    record.marks.push({ status: null, reason: "Change undone", at });
    notice(state, at, "mark", `The teacher's change for ${record.name} was undone.`);
  },

  report(state, { sessionId, studentId, message }, at) {
    const record = findRecord(state, sessionId, studentId);
    record.report = { message: message.trim(), at, resolvedAt: null };
    notice(state, at, "report", `${record.name} reported a problem.`);
  },

  "resolve-report"(state, { sessionId, studentId }, at) {
    findRecord(state, sessionId, studentId).report.resolvedAt = at;
  },

  student(state, { studentId, name, seat, card }) {
    state.students[studentId] = { id: studentId, name: name.trim(), seat, card };
    delete state.earlyTaps[studentId];
    if (state.unknownCard?.card === card) state.unknownCard = null;
  },

  "remove-student"(state, { studentId }) {
    delete state.students[studentId];
    delete state.earlyTaps[studentId];
  },

  settings(state, { threshold, lateAfterMs, awayMs }) {
    for (const [key, value] of Object.entries({ threshold, lateAfterMs, awayMs })) {
      if (value !== undefined) state.settings[key] = value;
    }
  },
};

// Not enough that the seat was occupied: someone tapping while standing up has no weight.
const hasWeight = (state, n) => state.seats[n].signal === "occupied" && state.seats[n].pressed;

const findRecord = (state, sessionId, studentId) => state.sessions.find((s) => s.id === sessionId).records[studentId];

function verify(state, session, record, at) {
  const first = record.arrivedAt === null;
  record.claim = "verified";
  record.tapPending = false;
  record.arrivedAt ??= at;
  record.awaySince = null;
  record.intervals.push({ from: at, to: null });
  const late = automaticStatus(session, record) === "late";
  notice(state, at, "present", first ? `${record.name} is ${late ? "here, late" : "present"}.` : `${record.name} is back.`);
}

function closeInterval(record, at) {
  const open = record.intervals.at(-1);
  if (open && open.to === null) open.to = Math.max(open.from, at);
}

// Losing a sensor says nothing about the student, so their claim is left alone.
function loseSensor(state, n, at) {
  const seat = state.seats[n];
  if (seat.signal === "unknown" && seat.changeAt === null) return;
  Object.assign(seat, { value: null, pressed: false, signal: "unknown", since: at, changeAt: null });
  const session = liveSession(state);
  const record = session && recordForSeat(session, n);
  if (!record) return;
  closeInterval(record, at);
  record.gapSince ??= at;
}

function settleSeat(state, n, at) {
  const seat = state.seats[n];
  const since = seat.changeAt;
  seat.signal = seat.pressed ? "occupied" : "empty";
  seat.since = since;
  seat.changeAt = null;

  const session = liveSession(state);
  const record = session && recordForSeat(session, n);
  if (!record) {
    const owner = studentInSeat(state, n);
    if (owner && !seat.pressed) delete state.earlyTaps[owner.id]; // got up again before class
    return;
  }
  const from = Math.max(since, session.startedAt);
  const lostAt = record.gapSince;
  if (record.gapSince !== null) {
    record.gapMs += Math.max(0, from - record.gapSince);
    record.gapSince = null;
  }
  if (seat.pressed) {
    record.firstSeatAt ??= from;
    if (record.tapPending) verify(state, session, record, Math.max(from, record.lastTapAt));
    else if (record.claim === "away") {
      if (outOfSight(state, record, from)) record.claim = "unsure";
      else verify(state, session, record, from);
    }
    else if (record.claim === "verified") record.intervals.push({ from, to: null }); // sensor came back
  } else if (record.claim === "verified") {
    closeInterval(record, from);
    if (lostAt !== null && from - lostAt > state.settings.awayMs) {
      record.claim = "unsure"; // left at some point during a long gap; do not guess when
      return notice(state, at, "trouble", `Seat ${n} is empty after a sensor gap. Check on ${record.name}.`);
    }
    record.claim = "away";
    record.awaySince = from; // the allowance starts when the empty seat was actually seen
    record.awayUnseenMs = 0;
    notice(state, at, "away", `${record.name} got up from seat ${n}.`);
  } else if (record.claim === "away" && lostAt !== null) {
    if (outOfSight(state, record, from)) record.claim = "unsure";
    else record.awayUnseenMs += Math.max(0, from - lostAt);
  }
}

// The time allowed out of the seat ran out while the sensor was silent. They may have been back.
const awayLimit = (state, record) => record.awaySince + record.awayUnseenMs + state.settings.awayMs;
const outOfSight = (state, record, now) => now > awayLimit(state, record);

/** Finds whichever deadline comes first, so several can expire in the right order. */
function nextDeadline(state) {
  const { settings } = state;
  let next = null;
  const consider = (at, run) => { if (!next || at < next.at) next = { at, run }; };

  for (let n = 1; n <= SEAT_COUNT; n++) {
    const seat = state.seats[n];
    if (seat.changeAt === null) continue;
    const at = seat.changeAt + (seat.pressed ? settings.settleMs : settings.leaveMs);
    consider(at, () => settleSeat(state, n, at));
  }

  const session = liveSession(state);
  if (!session) return next;
  for (const record of Object.values(session.records)) {
    const seat = state.seats[record.seat];
    // Someone who sat down in time should not lose out while the seat settles.
    const sittingDown = (limit) => seat.pressed && seat.changeAt !== null && seat.changeAt <= limit;
    if (record.tapPending) {
      const limit = record.lastTapAt + settings.tapWindowMs;
      if (!sittingDown(limit)) consider(limit, () => {
        record.tapPending = false;
        notice(state, limit, "trouble", seat.signal === "unknown"
          ? `${record.name} tapped, but the sensor under seat ${record.seat} is silent.`
          : `${record.name} tapped, but nobody sat in seat ${record.seat}.`);
      });
    }
    if (record.claim === "away" && seat.signal === "empty") {
      const limit = awayLimit(state, record);
      if (!sittingDown(limit)) consider(limit, () => {
        record.claim = "left";
        notice(state, limit, "away", `${record.name} left and has not come back.`);
      });
    }
  }
  return next;
}

function runDeadlines(state, until) {
  for (let due = nextDeadline(state); due && due.at <= until; due = nextDeadline(state)) {
    state.now = Math.max(state.now, due.at);
    due.run();
    state.revision++;
  }
}

function notice(state, at, kind, text) {
  state.notices.push({ at, kind, text });
  if (state.notices.length > MAX_NOTICES) state.notices.shift();
}
