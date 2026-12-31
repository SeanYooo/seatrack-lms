import { liveSession } from "../core/engine.js";
import { render } from "../vendor/lit-html.js";
import { day, exactTime, time } from "./format.js";
import { html, icon, nothing } from "./parts.js";
import { openSchool } from "./school.js";
import { demoSource, liveSource } from "./sources.js";
import * as admin from "./views/admin.js";
import * as school from "./views/school.js";
import * as student from "./views/student.js";
import * as teacher from "./views/teacher.js";

// The rest of the original school portal. Kept, but apart from attendance.
const portal = {
  classes: ["Classes", "book-open", school.classes],
  announcements: ["Announcements", "megaphone", school.announcements],
};
const ROLES = {
  teacher: { label: "Teacher", home: "live", pages: {
    live: ["Live class", "layout-grid", teacher.live], records: ["Records", "clipboard-list", teacher.records],
    classes: portal.classes, grades: ["Grades", "chart-column", school.gradesTeacher], announcements: portal.announcements } },
  student: { label: "Student", home: "today", pages: {
    today: ["Today", "armchair", student.today], attendance: ["My attendance", "clipboard-list", student.attendance],
    classes: portal.classes, grades: ["My grades", "chart-column", school.gradesStudent], announcements: portal.announcements } },
  admin: { label: "Admin", home: "health", pages: {
    health: ["System check", "activity", admin.health], seats: ["Seats and cards", "credit-card", admin.seats],
    sensors: ["Sensors and rules", "settings-2", admin.sensors] } },
};

const root = document.getElementById("app");
const live = document.documentElement.dataset.mode === "live";
const app = {
  source: null, route: { role: null, page: null }, school: null, saveSchoolData: null,
  ui: { seat: null, sessionId: null, studentId: null, confirmEnd: false, threshold: null, toast: null, meId: "alexander", card: true, seat: false },
  get simulated() { return app.source.state.source === "simulated"; },
  live: () => liveSession(app.source.state),
  me: () => app.source.state.students[app.ui.meId] ?? Object.values(app.source.state.students)[0] ?? null,
  go: (path) => { location.hash = `#/${path}`; },
  focus: (id) => requestAnimationFrame(() => document.getElementById(id)?.focus()),
  render: draw,

  /** Sends a change and says what came of it. Success is only claimed once it is true. */
  async send(command, done) {
    const refusal = await app.source.send(command);
    if (refusal) app.toast(refusal);
    else if (done) app.toast(done);
    return !refusal;
  },
  saveSchool(done, undo) {
    const saved = app.saveSchoolData();
    app.toast(saved ? done : "This browser could not save the change. It will be lost when you close the page.", saved && undo ? { label: "Undo", run: () => { undo(); app.saveSchool("Undone."); } } : null);
  },
  toast(text, action = null) {
    clearTimeout(app.toastTimer);
    app.ui.toast = { text, action };
    announce(text);
    app.toastTimer = setTimeout(() => { app.ui.toast = null; draw(); }, action ? 10_000 : 6000);
    draw();
  },
};

function announce(text) {
  document.getElementById("announcer").textContent = text;
}

function readRoute() {
  const [, role, page] = location.hash.split("/");
  const known = Object.hasOwn(ROLES, role ?? "") ? role : null;
  const samePage = app.route.role === known && app.route.page === page;
  app.route = { role: known, page: known && Object.hasOwn(ROLES[known].pages, page ?? "") ? page : known && ROLES[known].home };
  if (!samePage) Object.assign(app.ui, { seat: null, studentId: null, confirmEnd: false, threshold: null });
  document.title = known ? `${ROLES[known].pages[app.route.page][0]} | SeaTrack` : "SeaTrack: attendance that needs two signals";
}

/** The whole idea, small enough to try before choosing a view. */
function tryTheRule() {
  const { card, seat } = app.ui;
  const flip = (key) => () => { app.ui[key] = !app.ui[key]; draw(); };
  const result = card && seat ? ["present", "Present", "Both signals agree."]
    : card || seat ? ["review", "The teacher decides", card ? "A card was tapped, but the seat is empty." : "Someone sat down, but no card was tapped."]
      : ["absent", "Absent", "Once class ends, if the sensor was working."];
  return html`<section class="rule" aria-label="Try the rule">
    <button class="signal-tile" aria-pressed=${card} @click=${flip("card")}>${icon("credit-card")}<span><strong>Card</strong>${card ? "Tapped" : "Not tapped"}</span></button>
    <button class="signal-tile" aria-pressed=${seat} @click=${flip("seat")}>${icon("armchair")}<span><strong>Seat</strong>${seat ? "Weight detected" : "Empty"}</span></button>
    <p class="answer" data-status=${result[0]} aria-live="polite"><strong>${result[1]}</strong><span>${result[2]}</span></p>
  </section>`;
}

function welcome() {
  return html`<main class="welcome" id="main">
    <p class="wordmark">SEATRACK</p>
    <h1>Attendance that checks the card and the seat.</h1>
    <p class="lede">SeaTrack marks a student present only when their RFID card is tapped and there is weight in their own seat. Switch either one to see what happens.</p>
    ${tryTheRule()}
    <nav aria-label="Choose a view" class="doors">
      <a href="#/teacher/live"><strong>Teacher</strong><span>Watch the room fill up and settle the odd ones</span></a>
      <a href="#/student/today"><strong>Student</strong><span>Check in, and see if you were counted</span></a>
      <a href="#/admin/health"><strong>Admin</strong><span>Check sensors, and match cards to students</span></a>
    </nav>
    <p class="muted">${live && !app.simulated
      ? "Running on this computer. These are views, not accounts: anyone using this computer can open all three."
      : "This is a simulated classroom with made-up students. No Arduino is connected, and nothing you do here is saved."}</p>
  </main>`;
}

function status() {
  const { state, connected } = app.source;
  if (!live) return html`<span class="badge" data-tone="sim">Simulated</span>`;
  if (!connected) return html`<span class="badge" data-tone="bad">Server not answering</span>`;
  const tone = state.source === "simulated" ? "sim" : state.link ? "good" : "bad";
  return html`<span class="badge" data-tone=${tone}>${state.source === "simulated" ? "Simulated" : state.link ? "Arduino connected" : "Arduino not connected"}</span>`;
}

function simBar() {
  const s = app.source;
  if (s.mode !== "demo") return nothing;
  return html`<section class="simbar" aria-label="Simulation controls">
    <p><strong>Simulated class</strong> <time>${day(s.state.now)}, ${exactTime(s.state.now)}</time></p>
    <div class="sim-controls">
      <button class="btn small" @click=${() => s.setPlaying(!s.playing)}>${s.playing ? icon("pause") : icon("play")} ${s.playing ? "Pause" : "Play"}</button>
      <span class="speeds" role="group" aria-label="Speed">${[1, 10, 60].map((x) => html`<button class="btn small" aria-pressed=${s.speed === x} @click=${() => s.setSpeed(x)}>${x}×</button>`)}</span>
      <button class="btn small" @click=${() => { s.skip(5); app.toast(`Skipped ahead to ${time(s.state.now)}.`); }}>Skip 5 min</button>
      <button class="btn small" @click=${() => { s.restart(); Object.assign(app.ui, { seat: null, sessionId: null, studentId: null, confirmEnd: false }); app.toast("The class was restarted."); }}>Restart</button>
    </div></section>`;
}

function shell() {
  const { role, page } = app.route;
  const { pages } = ROLES[role];
  return html`
    <a class="skip" href="#main" @click=${(e) => { e.preventDefault(); document.getElementById("main").focus(); }}>Skip to content</a>
    <header class="top">
      <a class="wordmark" href="#/" aria-label="SeaTrack, back to start">SEATRACK</a>
      ${status()}
      <nav class="roles" aria-label="View as">${Object.entries(ROLES).map(([key, r]) => html`<a href="#/${key}/${r.home}" aria-current=${key === role ? "true" : nothing}>${r.label}</a>`)}</nav>
    </header>
    <nav class="pages" aria-label="${ROLES[role].label} pages">${Object.entries(pages).map(([key, [label, symbol]]) => html`${key === "classes" ? html`<p class="group">Portal</p>` : nothing}<a href="#/${role}/${key}" aria-current=${key === page ? "page" : nothing}>${icon(symbol)}<span>${label}</span></a>`)}</nav>
    <main id="main" tabindex="-1">
      ${app.source.state.notSaving ? html`<p class="note" data-tone="bad" role="alert"><strong>Attendance is not being saved.</strong> SeaTrack cannot write to its file. Free some disk space or check the folder, and take attendance on paper until this message goes away.</p>` : nothing}
      ${!app.source.connected ? html`<p class="note" data-tone="warn">SeaTrack's server stopped answering. What you see is from ${exactTime(app.source.state.now)} and may be out of date.</p>`
        : !app.source.state.link && role !== "student" ? html`<p class="note" data-tone="warn">${live
          ? "The Arduino is not connected, so seats and cards cannot be read. You can still mark attendance by hand."
          : html`The simulated Arduino is unplugged, so attendance is on hold and nobody is marked as leaving. <a href="#/admin/health">Plug it back in</a>`}</p>` : nothing}
      ${pages[page][2](app)}
    </main>
    ${simBar()}`;
}

function toast() {
  const t = app.ui.toast;
  if (!t) return nothing;
  return html`<div class="toast"><span>${t.text}</span>${t.action ? html`<button class="btn small" @click=${() => t.action.run()}>${t.action.label}</button>` : nothing}<button class="btn small quiet" @click=${() => { app.ui.toast = null; draw(); }}>Dismiss</button></div>`;
}

function draw() {
  render(html`<div class=${app.route.role ? "shell" : ""}>${app.route.role ? shell() : welcome()}</div>${toast()}`, root);
}

try {
  app.source = live ? await liveSource() : demoSource();
  const { school: data, save } = openSchool(!app.simulated);
  app.school = data;
  app.saveSchoolData = save;
  root.replaceChildren();
  readRoute();
  app.source.subscribe(draw);
  addEventListener("hashchange", () => { readRoute(); draw(); document.getElementById("main")?.focus(); scrollTo(0, 0); });
  draw();
} catch (error) {
  console.error(error);
  root.textContent = "SeaTrack could not open. Reload the page to try again.";
}
