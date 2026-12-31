import path from "node:path";
import { fileURLToPath } from "node:url";
import { SAMPLE_STUDENTS, Simulation } from "../core/simulation.js";
import { createApp } from "./app.js";
import { createClassroom } from "./classroom.js";
import { connectSerial } from "./serial.js";

function open(options) {
  try {
    return createClassroom(options);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

const { SEATRACK_PORT, SEATRACK_BAUD, SEATRACK_DATA, SEATRACK_SILENCE_MS, PORT } = process.env;
const simulated = process.argv.includes("--simulate");
const here = path.dirname(fileURLToPath(import.meta.url));

// Simulated classes stay in memory, so they can never end up among real records.
const classroom = open({
  file: simulated ? null : SEATRACK_DATA ?? path.join(here, "..", "data", "attendance.jsonl"),
  source: simulated ? "simulated" : "hardware",
  silenceMs: Number(SEATRACK_SILENCE_MS) || undefined,
  students: simulated ? SAMPLE_STUDENTS : [],
});
const { server, handleLine } = createApp(classroom);
process.on("exit", () => classroom.close());
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(0));
const webPort = Number(PORT) || 3000;

server.on("error", (error) => {
  console.error(error.code === "EADDRINUSE" ? `Port ${webPort} is already in use. Close the other program, or set PORT.` : error.message);
  process.exit(1);
});
server.listen(webPort, "127.0.0.1", () => {
  console.log(`SeaTrack is running at http://localhost:${webPort}${simulated ? " (simulated classroom, nothing is saved)" : ""}`);
});

if (simulated) {
  // Simulated signals go through the same text format and parser as the Arduino's.
  const emit = (event) => {
    if (event.type === "reading") handleLine(`${event.seat}:${event.value}`);
    else if (event.type === "tap") handleLine(`RFID:${event.card}`);
    else if (event.type === "link") classroom.fromHardware(event);
    else if (event.type !== "sensor-lost") classroom.fromPage(event); // a dead sensor just goes quiet
  };
  const simulation = new Simulation({ emit, now: Date.now(), startAt: Date.now() + 15_000 });
  setInterval(() => simulation.advance(Date.now()), 1000);
} else {
  connectSerial({
    path: SEATRACK_PORT,
    baudRate: Number(SEATRACK_BAUD) || 9600,
    onLine: handleLine,
    onLink: (up) => classroom.fromHardware({ type: "link", up }),
  });
}
