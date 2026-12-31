import { gapMs, presentMs } from "../core/engine.js";

const clock = new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit" });
const clockSeconds = new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit", second: "2-digit" });
const date = new Intl.DateTimeFormat("en-PH", { weekday: "short", month: "short", day: "numeric" });

export const time = (ms) => clock.format(ms);
export const exactTime = (ms) => clockSeconds.format(ms);
export const day = (ms) => date.format(ms);
export const weekday = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "long" });

export function duration(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return ms > 0 ? "under 1 min" : "0 min";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const STATUS = {
  present: "Present",
  late: "Late",
  left: "Left early",
  excused: "Excused",
  absent: "Absent",
  review: "Needs a decision",
  waiting: "Not checked in",
};

export const SEAT = {
  present: "Present",
  late: "Late",
  "no-card": "No card",
  "card-only": "Card only",
  away: "Stepped out",
  "no-signal": "No signal",
  seated: "Seated",
  empty: "Empty",
};

/** What the two signals recorded, as sentences a teacher can check. */
export function evidence(session, record, now) {
  const until = session.endedAt ?? now;
  const gap = gapMs(record, until);
  return {
    card: record.firstTapAt === null ? "Not tapped" : `Tapped at ${time(record.firstTapAt)}`,
    seat: record.firstSeatAt === null ? (gap >= 60_000 ? "No reading" : "Nobody sat down") : `Weight from ${time(record.firstSeatAt)}`,
    inSeat: presentMs(record, until),
    gap: gap >= 60_000 ? `The sensor was silent for ${duration(gap)}.` : null,
  };
}
