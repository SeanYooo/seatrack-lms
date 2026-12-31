// Turns a line of Arduino serial text into an engine event.
//
//   12:640          seat 12 reads 640    ORIGINAL format, taken from the 2026 server.js
//   RFID:04A1B2C3   that card was tapped PROPOSED format, never tested on the hardware
//
// The original firmware is not available. If its messages look different, change
// this file to match.

import { SEAT_COUNT } from "./engine.js";

const SEAT_LINE = /^\s*(\d{1,2})\s*:\s*(\d{1,4})\s*$/;
const CARD_LINE = /^\s*RFID\s*:\s*([0-9A-F][0-9A-F :-]*)$/i;

/** Returns an event, or null for anything malformed. Never passes raw text onward. */
export function parseLine(line) {
  const text = String(line);
  if (text.length > 64) return null;
  const seatLine = SEAT_LINE.exec(text);
  if (seatLine) {
    const seat = Number(seatLine[1]);
    const value = Number(seatLine[2]);
    return seat >= 1 && seat <= SEAT_COUNT && value <= 1023 ? { type: "reading", seat, value } : null;
  }
  const cardLine = CARD_LINE.exec(text);
  const card = cardLine && normaliseCard(cardLine[1]);
  return card && /^[0-9A-F]{8,20}$/.test(card) ? { type: "tap", card } : null;
}

export const normaliseCard = (text) => String(text).toUpperCase().replace(/[\s:-]/g, "");
