// A pretend classroom: twelve students, their cards, and the weight on each chair.
// It produces the same events the Arduino would, and nothing here touches attendance
// directly. Everything it creates is labelled as simulated.
import { SEAT_COUNT } from "./engine.js";

const S = 1000, M = 60 * S;

export const SAMPLE_STUDENTS = [
  ["beatrix", "Beatrix Lim"], ["caleb", "Caleb Mendoza"], ["diana", "Diana Ramos"], ["miguel", "Miguel Torres"],
  ["sofia", "Sofia Garcia"], ["rico", "Rico Bautista"], ["hanna", "Hanna Ocampo"], ["joaquin", "Joaquin Reyes"],
  ["lia", "Lia Navarro"], ["paolo", "Paolo Aquino"], ["therese", "Therese Villanueva"], ["alexander", "Alexander Cruz"],
].map(([id, name], i) => ({ id, name, seat: i + 1, card: `04A1B2${(0xc0 + i).toString(16).toUpperCase()}` }));

const cardAt = (seat) => SAMPLE_STUDENTS[seat - 1].card;
const sit = (t, seat) => ({ t, seat, weight: true });
const stand = (t, seat) => ({ t, seat, weight: false });
const tap = (t, seat) => ({ t, card: cardAt(seat) });
const arrive = (t, seat) => [sit(t, seat), tap(t + 6 * S, seat)];

// One class, chosen so every situation the system has to handle turns up.
export const TODAY = [
  ...arrive(-150 * S, 1), ...arrive(-120 * S, 7), ...arrive(-95 * S, 2), ...arrive(-60 * S, 9), ...arrive(-40 * S, 3),
  { t: 0, start: true },
  tap(20 * S, 4), sit(29 * S, 4),
  ...arrive(50 * S, 8),
  sit(65 * S, 6), //                    Rico sits but does not tap
  tap(90 * S, 5), //                    Sofia's card is tapped, nobody sits
  sit(110 * S, 12), //                  Alexander sits; tapping is left to whoever plays the student
  ...arrive(130 * S, 10),
  { t: 4 * M, seat: 8, sensor: false }, // a cable comes loose
  stand(5 * M, 3), sit(8 * M, 3), //    Diana steps out and returns
  { t: 11 * M, seat: 8, sensor: true },
  ...arrive(17 * M, 11), //             Therese is late
  stand(25 * M, 9), //                  Lia leaves early
  { t: 60 * M, end: true },
].sort((a, b) => a.t - b.t);

export class Simulation {
  /** `emit` receives engine events. `startAt` is when the scripted class begins. */
  constructor({ emit, startAt, now, script = TODAY, subject = "General Mathematics" }) {
    this.emit = emit;
    this.startAt = startAt;
    this.now = now;
    this.script = script;
    this.subject = subject;
    this.next = 0;
    this.linked = true;
    this.chairs = Array.from({ length: SEAT_COUNT + 1 }, () => ({ weight: false, sensor: true }));
    this.emit({ type: "link", up: true, at: now });
    this.sample(now);
  }

  advance(to) {
    while (this.next < this.script.length && this.startAt + this.script[this.next].t <= to) {
      const step = this.script[this.next++];
      this.play(step, Math.max(this.now, this.startAt + step.t));
    }
    this.now = Math.max(this.now, to);
    this.sample(this.now);
  }

  play(step, at) {
    this.now = at;
    if (step.start) this.emit({ type: "start", subject: this.subject, at });
    if (step.end) this.emit({ type: "end", at });
    if (step.card) this.tap(step.card);
    if ("weight" in step) this.setWeight(step.seat, step.weight);
    if ("sensor" in step) this.setSensor(step.seat, step.sensor);
  }

  tap(card) {
    if (this.linked) this.emit({ type: "tap", card, at: this.now });
  }
  setWeight(seat, weight) {
    this.chairs[seat].weight = weight;
    this.read(seat, this.now);
  }
  setSensor(seat, working) {
    this.chairs[seat].sensor = working;
    if (working) this.read(seat, this.now);
    else this.emit({ type: "sensor-lost", seat, at: this.now });
  }
  setLink(up) {
    this.linked = up;
    this.emit({ type: "link", up, at: this.now });
    if (up) this.sample(this.now);
  }

  read(seat, at) {
    const chair = this.chairs[seat];
    if (!this.linked || !chair.sensor) return;
    // Made-up but plausible values: people shift, and an empty chair is never quite zero.
    const wobble = Math.random();
    this.emit({ type: "reading", seat, value: Math.round(chair.weight ? 420 + seat * 17 + wobble * 90 : wobble * 9), at });
  }
  sample(at) {
    for (let seat = 1; seat <= SEAT_COUNT; seat++) this.read(seat, at);
  }
}

/** Earlier sample classes, produced by running the real engine rather than typed in. */
export function playSampleHistory(emit, days, subjectOn) {
  days.forEach((startAt, day) => {
    const script = [{ t: 0, start: true }, { t: 60 * M, end: true }];
    for (let seat = 1; seat <= SEAT_COUNT; seat++) {
      const roll = (seat * 7 + day * 5) % 23;
      if (roll === 3) continue; //                                 absent
      const at = roll === 11 ? 18 * M : (seat * 11 + day * 7) % 80 * S; // one late arrival
      script.push(...arrive(at, seat));
      if (roll === 17) script.push(stand(41 * M, seat)); //        left early
      script.push(stand(60 * M + seat * S, seat));
    }
    script.sort((a, b) => a.t - b.t);
    new Simulation({ emit, startAt, now: startAt - 5 * M, script, subject: subjectOn(startAt) }).advance(startAt + 62 * M);
  });
}
