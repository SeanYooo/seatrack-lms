// Reads lines from the Arduino, and keeps trying if it is missing or unplugged.
const RETRY_MS = 5000;

export async function connectSerial({ path, baudRate = 9600, onLine, onLink, log = console.log }) {
  const { SerialPort } = await import("serialport");
  const { ReadlineParser } = await import("@serialport/parser-readline");
  let lastProblem = null;

  const retry = (problem) => {
    if (problem !== lastProblem) log(`Arduino: ${problem} Trying again every ${RETRY_MS / 1000} seconds.`);
    lastProblem = problem;
    setTimeout(open, RETRY_MS);
  };

  async function open() {
    let target = path;
    try {
      target ??= await findArduino(SerialPort);
    } catch (error) {
      return retry(`could not list serial ports (${error.message}).`);
    }
    if (!target) return retry("not found. Plug it in, or set SEATRACK_PORT.");
    const port = new SerialPort({ path: target, baudRate }, (error) => {
      if (error) return retry(`could not open ${target} (${error.message}).`);
      lastProblem = null;
      log(`Arduino: reading from ${target}.`);
      onLink(true);
      port.once("close", () => { onLink(false); retry(`${target} was disconnected.`); });
    });
    port.on("error", (error) => log(`Arduino: ${error.message}`));
    port.pipe(new ReadlineParser({ delimiter: "\n" })).on("data", (line) => onLine(String(line).trim()));
  }
  await open();
}

async function findArduino(SerialPort) {
  const ports = await SerialPort.list();
  const looksRight = (p) => /arduino|wch|usbmodem|usbserial|ttyACM|ttyUSB/i.test(`${p.manufacturer ?? ""} ${p.path}`);
  return ports.find(looksRight)?.path;
}
