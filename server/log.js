// The attendance log: one JSON event per line, only ever added to.
import fs from "node:fs";
import path from "node:path";

/** Opens the log for this process alone. Two servers writing one log would corrupt it. */
export function openLog(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const unlock = lock(`${file}.lock`);
  let events;
  try {
    events = read(file);
  } catch (error) {
    unlock();
    throw error;
  }
  return {
    events,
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
    close: unlock,
  };
}

function lock(file) {
  if (!create(file)) {
    refuseIfOwned(file);
    // Left behind by a crash. Only one process at a time may clear it, and it looks again
    // first, so it can never delete the lock of a server that has just started.
    const clearing = `${file}.clearing`;
    if (!create(clearing)) throw new Error(`SeaTrack is already starting in another window. If you are sure it is not, remove ${clearing}.`);
    try {
      refuseIfOwned(file);
      fs.rmSync(file, { force: true });
      if (!create(file)) throw new Error("SeaTrack is already starting in another window.");
    } finally {
      fs.rmSync(clearing, { force: true });
    }
  }
  return () => fs.rmSync(file, { force: true });
}

/** Creates the file only if it does not exist yet. */
function create(file) {
  try {
    fs.writeFileSync(file, String(process.pid), { flag: "wx" });
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
}

function refuseIfOwned(file) {
  const owner = () => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "");
  let pid = owner();
  if (!pid) {
    // Another process may have created it a moment ago and not written its number yet.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    pid = owner();
  }
  if (isRunning(Number(pid))) throw new Error(`SeaTrack is already running (process ${pid}). Use the window that is already open. If you are sure it is not running, remove ${file}.`);
}

function isRunning(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0); // signal 0 only asks whether it exists
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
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
