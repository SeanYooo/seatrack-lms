// Owns the engine during a real class, and saves every event before it counts.
import { apply, changesAttendance, createState, isSilent, liveSession, refuse, SEAT_COUNT } from "../core/engine.js";
import { openLog } from "./log.js";

// What a browser may ask for, and the only fields kept from it.
// Readings, taps and link changes can only come from the hardware.
const COMMANDS = new Map(Object.entries({
  start: ["subject", "lengthMs"],
  end: [],
  mark: ["sessionId", "studentId", "status", "reason"],
  unmark: ["sessionId", "studentId"],
  report: ["sessionId", "studentId", "message"],
  "resolve-report": ["sessionId", "studentId"],
  student: ["studentId", "name", "seat", "card"],
  "remove-student": ["studentId"],
  settings: ["threshold", "lateAfterMs", "awayMs"],
}));
const HEARTBEAT_MS = 30_000;
const SAME_TAP_MS = 2000; // readers repeat a card for as long as it is held there

export function createClassroom({ file = null, clock = Date.now, source = "hardware", silenceMs = 10_000, students = [] } = {}) {
  const log = file ? openLog(file) : null;
  const events = log?.events ?? [];
  const state = createState({ students, source, at: events[0]?.at ?? clock() });
  state.notSaving = false;
  events.forEach((event, i) => {
    const refusal = apply(state, event);
    if (refusal) throw new Error(`${file}, line ${i + 1}: ${refusal}`);
  });

  const lastSeen = new Array(SEAT_COUNT + 1).fill(0);
  let lastLogged = events.at(-1)?.at ?? 0;
  let lastTap = { card: null, at: 0 };
  let linkUp = false;

  /** Returns a refusal, or null. Nothing changes unless the event was saved first. */
  function record(event) {
    const refusal = refuse(state, event);
    if (refusal) return refusal;
    if (changesAttendance(state, event) && !save(event)) return "This could not be saved to disk, so nothing was changed.";
    return apply(state, event);
  }
  function save(event) {
    if (!log) return true;
    try {
      log.append(event);
      lastLogged = event.at;
      if (state.notSaving) state.revision++;
      state.notSaving = false;
      return true;
    } catch (error) {
      if (!state.notSaving) {
        console.error("Could not save to the attendance log:", error.message);
        state.revision++;
      }
      state.notSaving = true;
      return false;
    }
  }

  // Run before anything moves the clock. If the computer slept, the silence began
  // at the last moment we were watching, not when it woke up.
  function noticeSilence(at) {
    for (let seat = 1; seat <= SEAT_COUNT; seat++) {
      if (!isSilent(state.seats[seat]) && at - lastSeen[seat] > silenceMs) record({ type: "sensor-lost", seat, at: Math.max(lastSeen[seat], state.now) });
    }
  }
  const nowIs = () => {
    const at = Math.max(clock(), state.now);
    noticeSilence(at);
    // The class ends by itself. Log a tick at that point, so a restart ends it at the same time.
    if (liveSession(state)?.endsAt <= at) {
      save({ type: "tick", at });
      apply(state, { type: "tick", at });
    }
    return at;
  };

  // Nobody was watching while the server was off, so every seat is unknown again,
  // starting from the last moment the log can vouch for.
  if (state.link) record({ type: "link", up: false, at: state.now });

  return {
    state,

    /** An event from the serial port. */
    fromHardware(event) {
      const at = nowIs();
      if (event.type === "link") linkUp = event.up;
      if (event.type === "reading") lastSeen[event.seat] = at;
      if (event.type === "tap") {
        const repeated = event.card === lastTap.card && at - lastTap.at < SAME_TAP_MS;
        lastTap = { card: event.card, at };
        if (repeated) return null;
      }
      return record({ ...event, at });
    },

    /** A request from the page. */
    fromPage(request) {
      const fields = request && typeof request === "object" ? COMMANDS.get(request.type) : null;
      if (!fields) return "That request was not understood.";
      const event = { type: request.type, at: nowIs() };
      for (const field of fields) if (request[field] !== undefined) event[field] = request[field];
      if (event.type === "student") { event.seat ??= null; event.card ??= null; }
      return record(event);
    },

    /** Call about once a second. */
    tick() {
      const at = nowIs();
      if (state.link !== linkUp) record({ type: "link", up: linkUp, at }); // an earlier save failed
      // Proof the server was still watching, in case it stops without warning.
      // Also how it finds out that a full disk has space again.
      if (state.notSaving || (liveSession(state) && at - lastLogged >= HEARTBEAT_MS)) save({ type: "tick", at });
      apply(state, { type: "tick", at });
    },
  };
}
