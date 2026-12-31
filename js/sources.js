// Where attendance comes from. Both sources look the same to the views:
//   state, subscribe(fn), send(command) -> refusal or null
import { apply, createState } from "../core/engine.js";
import { SAMPLE_STUDENTS, Simulation, playSampleHistory } from "../core/simulation.js";

import { weekday } from "./format.js";
import { SCHEDULE } from "./school.js";

const MINUTE = 60_000;
const firstSubject = (at) => SCHEDULE[weekday(at)][0].subject;

/** The public demo: engine and pretend classroom both run in this browser tab. */
export function demoSource() {
  const listeners = new Set();
  const changed = () => listeners.forEach((fn) => fn());
  const source = {
    mode: "demo", connected: true, lines: [], speed: 1, playing: true, state: null, simulation: null,
    subscribe: (fn) => listeners.add(fn),

    async send(command) {
      const refusal = apply(source.state, { ...command, at: source.simulation.now });
      changed();
      return refusal;
    },

    restart() {
      const days = schoolMornings(6);
      const startAt = days.pop();
      source.state = createState({ students: SAMPLE_STUDENTS, source: "simulated", at: days[0] - 10 * MINUTE });
      source.lines = [];
      const emit = (event) => apply(source.state, event);
      playSampleHistory(emit, days, firstSubject);
      source.state.notices = [];
      source.simulation = new Simulation({ emit: (event) => { note(event); emit(event); }, startAt, now: startAt - 4 * MINUTE, subject: firstSubject(startAt) });
      for (let t = -4 * MINUTE; t <= 4.5 * MINUTE; t += 5000) source.simulation.advance(startAt + t);
      source.speed = 1;
      source.playing = true;
      changed();
    },
    skip(minutes) {
      const until = source.simulation.now + minutes * MINUTE;
      while (source.simulation.now < until) source.simulation.advance(Math.min(until, source.simulation.now + 5000));
      changed();
    },
    act(fn) { fn(source.simulation); source.playing = true; changed(); }, // a paused seat would never settle
    setPlaying(on) { source.playing = on; changed(); },
    setSpeed(speed) { source.speed = speed; changed(); },
  };

  function note(event) {
    const text = event.type === "reading" ? `${event.seat}:${event.value}` : event.type === "tap" ? `RFID:${event.card}` : null;
    if (text) addLine(source, { text, understood: true, at: event.at });
  }

  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const elapsed = Math.min(now - last, 1000); // a hidden tab should pause, not jump ahead
    last = now;
    if (!source.playing) return;
    source.simulation.advance(source.simulation.now + Math.round(elapsed * source.speed));
    changed();
  }, 500);

  source.restart();
  return source;
}

/** Classroom mode: the server owns attendance and this page shows it. */
export async function liveSource() {
  const { io } = await import("../socket.io/socket.io.esm.min.js");
  const listeners = new Set();
  const changed = () => listeners.forEach((fn) => fn());
  const socket = io();
  const source = {
    mode: "live", connected: false, lines: [], state: null,
    subscribe: (fn) => listeners.add(fn),
    async send(command) {
      if (!socket.connected) return "SeaTrack's server is not running, so this was not saved.";
      try {
        return await socket.timeout(5000).emitWithAck("command", command);
      } catch {
        return "The server did not answer. Check the record before trying again.";
      }
    },
  };
  socket.on("connect", () => { source.connected = true; changed(); });
  socket.on("disconnect", () => { source.connected = false; changed(); });
  socket.on("state", (state) => { source.state = state; changed(); });
  socket.on("pulse", ({ now, values }) => {
    if (!source.state) return;
    source.state.now = now;
    values.forEach((value, i) => { source.state.seats[i + 1].value = value; });
    changed();
  });
  socket.on("line", (line) => addLine(source, line));
  await new Promise((resolve) => socket.once("state", resolve));
  return source;
}

function addLine(source, line) {
  source.lines.unshift(line);
  if (source.lines.length > 60) source.lines.pop();
}

/** 7:30 AM on the last `count` school days, oldest first. */
function schoolMornings(count) {
  const days = [];
  const day = new Date();
  day.setHours(7, 30, 0, 0);
  while (days.length < count) {
    if (day.getDay() % 6 !== 0) days.unshift(day.getTime());
    day.setDate(day.getDate() - 1);
  }
  return days;
}
