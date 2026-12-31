import { automaticStatus, currentMark, presentMs, statusOf } from "../core/engine.js";

// Spreadsheets run cells that start with these characters as formulas.
const cell = (value) => {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const stamp = (ms) => (ms === null ? "" : new Date(ms).toLocaleString("sv-SE")); // 2026-02-18 07:29:00

export function toCsv(session, now) {
  const head = ["Student", "Seat", "Status", "Automatic result", "Teacher's reason", "Card tapped", "Weight detected", "Arrived", "Minutes in seat", "Data source"];
  const rows = Object.values(session.records).sort((a, b) => a.seat - b.seat).map((r) => [
    r.name, r.seat, statusOf(session, r), automaticStatus(session, r), currentMark(r)?.reason,
    stamp(r.firstTapAt), stamp(r.firstSeatAt), stamp(r.arrivedAt), Math.round(presentMs(r, session.endedAt ?? now) / 60_000), session.source,
  ]);
  return [head, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
