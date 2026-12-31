// Web page and live connection. Only this computer can reach it.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { Server } from "socket.io";
import { parseLine } from "../core/protocol.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Blocks other websites from reading attendance through the visitor's own browser. */
export function isLocalRequest({ host, origin }) {
  if (!LOCAL.test(host ?? "")) return false;
  return !origin || origin === `http://${host}`;
}

export function createApp(classroom, server = http.createServer()) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => isLocalRequest(req.headers) ? next() : res.status(403).send("SeaTrack only answers on this computer."));
  for (const folder of ["core", "js", "css", "vendor", "fonts"]) app.use(`/${folder}`, express.static(path.join(ROOT, folder)));
  app.get("/", (_req, res) => {
    const page = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    res.type("html").send(page.replace('data-mode="demo"', 'data-mode="live"'));
  });

  server.on("request", app);
  const io = new Server(server, { allowRequest: (req, done) => done(null, isLocalRequest(req.headers)) });
  const { state } = classroom;
  let sentRevision = -1;

  const publish = () => {
    if (state.revision !== sentRevision) {
      sentRevision = state.revision;
      io.emit("state", state);
    } else {
      io.emit("pulse", { now: state.now, values: Object.values(state.seats).map((s) => s.value) });
    }
  };

  io.on("connection", (socket) => {
    socket.emit("state", state);
    socket.on("command", (request, reply) => {
      const refusal = classroom.fromPage(request);
      if (typeof reply === "function") reply(refusal);
      publish();
    });
  });

  const timers = [setInterval(() => classroom.tick(), 1000), setInterval(publish, 250)];
  server.on("close", () => timers.forEach(clearInterval));

  return {
    server,
    io,
    handleLine(line) {
      const event = parseLine(line);
      if (event) classroom.fromHardware(event);
      io.emit("line", { text: line.slice(0, 64), understood: Boolean(event), at: Date.now() });
    },
  };
}
