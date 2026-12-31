import { attention, currentMark, statusOf, tally } from "../../core/engine.js";
import { toCsv } from "../csv.js";
import { day, duration, evidence, plural, STATUS, time, weekday } from "../format.js";
import { chip, html, icon, nothing, recordPanel, repeat, seatMap } from "../parts.js";
import { COURSES, SCHEDULE } from "../school.js";

const SAY = {
  report: () => "Says their record is wrong.",
  review: (i, session) => {
    const record = session.records[i.studentId];
    if (record.claim === "unsure") return "The seat's sensor went silent, so SeaTrack cannot tell whether they stayed.";
    if (record.firstSeatAt !== null && record.firstTapAt !== null) return "Sat down and tapped, but not together.";
    if (record.firstSeatAt !== null) return "Someone sat here, but no card was tapped.";
    if (record.firstTapAt !== null) return evidence(session, record, session.endedAt).gap ? "The card was tapped, but the seat's sensor was silent." : "The card was tapped, but nobody sat down.";
    return "The sensor was silent, so an absence cannot be confirmed.";
  },
  "no-card": (i) => `Someone is in seat ${i.seat}. Ask them to tap their card.`,
  "no-weight": (i) => `Tapped at ${time(i.at)}. Waiting for them to sit.`,
  "card-only": (i) => `Card tapped at ${time(i.at)}, but seat ${i.seat} is empty.`,
  unsure: () => "The seat was empty after its sensor came back.",
  "no-signal": (i) => `The sensor under seat ${i.seat} is silent. Check its cable.`,
  away: (i) => `Got up at ${time(i.at)}. Their place is being held.`,
  unassigned: (i) => `Someone is in seat ${i.seat}, which has no student.`,
};

// One student can appear twice, for example with a report and a missing card.
const countSeats = (items) => new Set(items.map((i) => i.seat)).size;

function startPanel(app) {
  const { state } = app.source;
  const today = SCHEDULE[weekday(state.now)] ?? [];
  const last = state.sessions.at(-1);
  const hasSeats = Object.values(state.students).some((s) => s.seat);
  if (!hasSeats) return html`<section class="panel"><h2>Set up the room first</h2><p>SeaTrack needs to know who sits where, and which card is theirs.</p><a class="btn primary" href="#/admin/seats">Assign seats and cards</a></section>`;
  const start = async (event) => {
    event.preventDefault();
    const subject = new FormData(event.target).get("subject");
    await app.send({ type: "start", subject }, `${subject} started.`);
  };
  return html`<section class="panel">
    <h2>Start a class</h2>
    <form class="stack" @submit=${start}>
      <label class="field"><span>Subject</span>
        <select name="subject">${COURSES.map((c) => html`<option ?selected=${today[0]?.subject === c.name}>${c.name}</option>`)}</select></label>
      <p class="muted">Students can already sit and tap. Those within the last ${duration(state.settings.earlyMs)} count from the moment you start.</p>
      <button class="btn primary">Start class</button>
    </form>
    ${last ? html`<p class="after">${last.subject} ended at ${time(last.endedAt)}. <a href="#/teacher/records">See the record</a></p>` : nothing}
  </section>`;
}

function simulateSeat(app, n) {
  if (app.source.mode !== "demo") return nothing;
  const { simulation, state } = app.source;
  const chair = simulation.chairs[n];
  const student = Object.values(state.students).find((s) => s.seat === n);
  return html`<fieldset class="simulate"><legend>Simulate this seat</legend>
    <button class="btn small" ?disabled=${!student?.card} @click=${() => app.source.act((sim) => sim.tap(student.card))}>Tap card</button>
    <button class="btn small" @click=${() => app.source.act((sim) => sim.setWeight(n, !chair.weight))}>${chair.weight ? "Stand up" : "Sit down"}</button>
    <button class="btn small" @click=${() => app.source.act((sim) => sim.setSensor(n, !chair.sensor))}>${chair.sensor ? "Unplug sensor" : "Reconnect sensor"}</button>
  </fieldset>`;
}

export function live(app) {
  const { state } = app.source;
  const session = app.live();
  const selected = app.ui.seat;
  const select = (n) => { app.ui.seat = app.ui.seat === n ? null : n; app.render(); if (app.ui.seat) app.focus("detail-title"); };
  const close = () => { app.ui.seat = null; app.render(); };
  const items = attention(state);
  const urgent = countSeats(items.filter((i) => i.kind !== "away" && i.kind !== "no-weight"));
  const counts = session && tally(session);
  const arrived = counts && counts.present + counts.late;
  const record = session && selected && Object.values(session.records).find((r) => r.seat === selected);
  const missing = session ? Object.values(session.records).filter((r) => statusOf(session, r) === "waiting" && !items.some((i) => i.studentId === r.studentId)) : [];

  return html`
    <header class="page-head">
      <div>
        <h1>${session ? session.subject : "No class running"}</h1>
        <p class="lede">${session
          ? html`<strong>${arrived} of ${Object.keys(session.records).length} here.</strong> ${urgent ? `${plural(urgent, "seat needs", "seats need")} your attention.` : "Nothing needs your attention."}`
          : "The seat map is live, but nothing is being recorded."}</p>
      </div>
      ${session ? html`<div class="head-side"><p class="muted">Started ${time(session.startedAt)}. Late after ${time(session.startedAt + session.lateAfterMs)}.</p>
        ${app.ui.confirmEnd
          ? html`<div class="confirm" role="group" aria-label="End class?"><button class="btn primary" @click=${async () => { app.ui.confirmEnd = false; app.ui.seat = null; app.ui.sessionId = null; if (await app.send({ type: "end" }, `${session.subject} ended.`)) app.go("teacher/records"); }}>End and see the record</button><button class="btn quiet" @click=${() => { app.ui.confirmEnd = false; app.render(); }}>Keep going</button></div>`
          : html`<button class="btn" @click=${() => { app.ui.confirmEnd = true; app.render(); }}>End class</button>`}</div>` : nothing}
    </header>
    <div class="live">
      ${seatMap(app, { selected, onSelect: select })}
      <div class="side">
        ${!session ? startPanel(app) : nothing}
        ${record ? recordPanel(app, session, record, { onClose: close, extra: simulateSeat(app, selected) })
          : selected ? html`<section class="panel detail" aria-labelledby="detail-title"><header class="panel-head"><h2 id="detail-title" tabindex="-1">Seat ${selected}</h2><button class="btn quiet" @click=${close}>Close</button></header>
            <p>${session ? "No student is assigned to this seat, so nobody can be marked present here." : "Attendance details appear here once a class is running."}</p>${simulateSeat(app, selected)}</section>` : nothing}
        ${session ? html`<section class="panel"><h2>Needs you</h2>
          ${items.length ? html`<ul class="todo">${repeat(items, (i) => `${i.kind}-${i.seat}`, (i) => html`<li><button data-kind=${i.kind} @click=${() => select(i.seat)}>
              ${icon({ report: "flag", "no-card": "credit-card", "card-only": "armchair", "no-weight": "armchair", "no-signal": "unplug", away: "footprints", unassigned: "user-x", unsure: "circle-help" }[i.kind])}
              <span><strong>${i.name ?? `Seat ${i.seat}`}</strong><span>${SAY[i.kind](i, session)}</span></span></button></li>`)}</ul>`
            : html`<p class="muted">All clear. Seats that send only one signal will show up here.</p>`}
          ${missing.length ? html`<h3>Not here yet</h3><p>${missing.map((r) => r.name).join(", ")}</p>` : nothing}
        </section>` : nothing}
      </div>
    </div>`;
}

export function records(app) {
  const { state } = app.source;
  const sessions = [...state.sessions].reverse();
  if (!sessions.length) return html`<header class="page-head"><h1>Records</h1></header><div class="empty">${icon("clipboard-list")}<p>No classes recorded yet.</p><a class="btn primary" href="#/teacher/live">Go to the live class</a></div>`;
  const session = sessions.find((s) => s.id === app.ui.sessionId) ?? sessions[0];
  const rows = Object.values(session.records).sort((a, b) => a.seat - b.seat);
  const review = countSeats(attention(state, session));
  const counts = tally(session);
  const record = session.records[app.ui.studentId];
  const choose = (id) => { app.ui.studentId = id; app.render(); app.focus("detail-title"); };
  const download = () => {
    const url = URL.createObjectURL(new Blob(["\ufeff", toCsv(session, state.now)], { type: "text/csv" }));
    const date = new Date(session.startedAt).toLocaleDateString("sv-SE");
    Object.assign(document.createElement("a"), { href: url, download: `seatrack-${date}-${session.subject.toLowerCase().replace(/\W+/g, "-")}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return html`
    <header class="page-head"><div><h1>Records</h1><p class="lede">${session.endedAt === null ? "This class is still running." : review ? `${plural(review, "student needs", "students need")} your decision.` : "Every student in this class is settled."}</p></div>
      <button class="btn" @click=${download}>${icon("download")} Export as CSV</button></header>
    <label class="field narrow"><span>Class</span><select @change=${(e) => { app.ui.sessionId = e.target.value; app.ui.studentId = null; app.render(); }}>
      ${sessions.map((s) => html`<option value=${s.id} ?selected=${s === session}>${day(s.startedAt)}, ${time(s.startedAt)}: ${s.subject}${s.endedAt === null ? " (running)" : ""}</option>`)}</select></label>
    <p class="counts">${Object.entries(counts).filter(([, n]) => n).map(([code, n]) => html`<span data-status=${code}><strong>${n}</strong> ${STATUS[code].label.toLowerCase()}</span>`)}</p>
    <div class=${record ? "split" : ""}>
      <div class="table-wrap"><table>
        <thead><tr><th>Seat</th><th>Student</th><th>Status</th><th>Card</th><th>Seat sensor</th><th>In seat</th><th><span class="sr-only">Action</span></th></tr></thead>
        <tbody>${repeat(rows, (r) => r.studentId, (r) => { const e = evidence(session, r, state.now); return html`<tr ?data-selected=${r === record}>
          <td class="num">${r.seat}</td><th scope="row">${r.name}</th><td>${chip(statusOf(session, r))}${currentMark(r) ? html` <span class="muted">corrected</span>` : nothing}</td>
          <td>${e.card}</td><td>${e.seat}</td><td class="num">${duration(e.inSeat)}</td>
          <td><button class="btn small" aria-label="Review ${r.name}" @click=${() => choose(r.studentId)}>Review</button></td></tr>`; })}</tbody>
      </table></div>
      ${record ? recordPanel(app, session, record, { onClose: () => { app.ui.studentId = null; app.render(); } }) : nothing}
    </div>`;
}
