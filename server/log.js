// The attendance log: one JSON event per line, only ever added to.
import fs from "node:fs";
import path from "node:path";

export function openLog(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return {
    events: read(file),
    append(event) {
      const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
      try {
        fs.appendFileSync(file, `${JSON.stringify(event)}\n`);
      } catch (error) {
        // A full disk can leave half a line behind. Take it back so the next line stays readable.
        try { if (fs.existsSync(file) && fs.statSync(file).size > size) fs.truncateSync(file, size); } catch { /* reported below */ }
        throw error;
      }
    },
  };
}

function read(file) {
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, "utf8");
  const complete = text.slice(0, text.lastIndexOf("\n") + 1);
  if (complete.length < text.length) {
    // The computer stopped halfway through a line. That event never took effect.
    console.warn(`Ignored an unfinished last line in ${file}.`);
    fs.copyFileSync(file, `${file}.unfinished`);
    fs.writeFileSync(file, complete);
  }
  return complete.split("\n").filter(Boolean).map((line, i) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`${file}, line ${i + 1} is damaged. Fix or move the file; SeaTrack will not guess at attendance.`);
    }
  });
}
