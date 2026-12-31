const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { SerialPort } = require("serialport");
const { ReadlineParser } = require("@serialport/parser-readline");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

app.get("/", (req, res) => {
  res.sendFile(__dirname + "/index.html");
});

// Serial Port Configuration
// Verify "COM5" matches your Arduino IDE -> Tools -> Port
const port = new SerialPort(
  {
    path: "COM5",
    baudRate: 9600,
  },
  (err) => {
    if (err) console.log("Serial Port Error: ", err.message);
  },
);

const parser = port.pipe(new ReadlineParser({ delimiter: "\r\n" }));

const SENSOR_THRESHOLD = 50;

parser.on("data", (data) => {
  console.log("Raw Data from Arduino:", data);
  console.log("Parts:", data.split(":")); // ADD THIS
  console.log("Parts length:", data.split(":").length); // AND THIS
  const parts = data.split(":");
  if (parts.length === 2) {
    const nodeId = parts[0].trim();
    let sensorValue = parseInt(parts[1]);

    if (!isNaN(sensorValue)) {
      if (sensorValue < SENSOR_THRESHOLD) {
        sensorValue = 0;
      }

      // FIX: Changed "nodeId" to "id" to match index.html logic
      io.emit("fsr-update", {
        id: nodeId,
        value: sensorValue,
        timestamp: new Date().toLocaleTimeString(),
      });
    }
  }
});

io.on("connection", (socket) => {
  console.log("Client connected to dashboard");
});

server.listen(3000, () => {
  console.log("Server is live at http://localhost:3000");
});
