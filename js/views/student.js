import { automaticStatus, cardCounts, currentMark, pointsFor, presentMs, seatState, statusOf } from "../../core/engine.js";
import { day, duration, evidence, STATUS, time, weekday } from "../format.js";
import { chip, html, icon, nothing, settleHint } from "../parts.js";
import { SCHEDULE } from "../school.js";

/** Views are not accounts, so a student has to say who they are. */
export function picker(app, me) {
  if (!me) return nothing;
  const students = Object.values(app.source.state.students).sort((a, b) => a.name.localeCompare(b.name));
  return html`<label class="field"><span>Viewing as</span><select @change=${(e) => { app.ui.meId = e.target.value; app.render(); }}>
    ${students.map((s) => html`<option value=${s.id} ?selected=${s === me}>${s.name}</option>`)}</select></label>`;
}

/** Works during class and afterwards, so an unsettled record never leaves a student stuck. */
function reportForm(app, session, record) {
  if (record.report && !record.report.resolvedAt) return html`<p class="note">You told your teacher: "${record.report.message}". They'll see it on their screen.</p>`;
  const report = async (event) => {
    event.preventDefault();
    const form = event.target;
    if (await app.send({ type: "report", sessionId: session.id, studentId: record.studentId, message: new FormData(form).get("message") }, "Sent to your teacher.")) form.reset();
  };
  return html`<details class="panel"><summary>Something's wrong with my ${session.subject} attendance</summary>
    <form class="stack" @submit=${report}><label class="field"><span>What happened?</span><input name="message" maxlength="200" required placeholder="For example: I forgot my card" /></label><button class="btn">Send to teacher</button></form></details>`;
}

/** One headline and one next step, from the student's side. */
function answer(state, session, record) {
  const mark = currentMark(record);
  if (mark) return { tone: mark.status, title: `Your teacher marked you ${STATUS[mark.status].toLowerCase()}`, next: `Reason: ${mark.reason}` };
  const seat = seatState(state, record.seat);
  if (seat === "no-signal") return record.arrivedAt !== null
    ? { tone: "present", title: "You're checked in", next: "Your seat's sensor is silent right now. That won't be held against you." }
    : { tone: "review", title: "Your seat's sensor isn't working", next: "Tell your teacher you're here, so they can mark you." };
  if (record.claim === "verified") {
    const late = automaticStatus(session, record) === "late";
    return { tone: late ? "late" : "present", title: late ? "You're checked in, late" : "You're present", next: `Counted from ${time(record.arrivedAt)}. Nothing else to do.` };
  }
  if (record.claim === "away") return { tone: "waiting", title: "You got up", next: `Sit back down by ${time(record.awaySince + state.settings.awayMs)} to keep your place.` };
  if (record.tapPending) return { tone: "waiting", title: "Card read. Now take your seat", next: `Sit in seat ${record.seat}.` };
  if (record.claim === "left" && seat !== "no-card") return { tone: "left", title: "You've been marked as leaving early", next: "Coming back? Sit down and tap your card again." };
  if (seat === "no-card") return { tone: "review", title: "Seat found. Now tap your card", next: `Seat ${record.seat} feels weight, but SeaTrack doesn't know it's you yet.` };
  return { tone: "waiting", title: "You're not checked in", next: `Tap your card and sit in seat ${record.seat}.` };
}

export function today(app) {
  const { state } = app.source;
  const me = app.me();
  if (!me) return html`<header class="page-head"><h1>Today</h1></header><div class="empty">${icon("users")}<p>No students have been added yet.</p><a class="btn primary" href="#/admin/seats">Add students</a></div>`;
  const session = app.live();
  const record = session?.records[me.id];
  const say = record && answer(state, session, record);
  const facts = record && evidence(session, record, state.now);
  const seated = record && state.seats[record.seat].signal === "occupied";
  const carded = record && cardCounts(record);
  const classes = SCHEDULE[weekday(state.now)] ?? [];
  const chair = app.source.simulation?.chairs[me.seat];

  return html`
    <header class="page-head"><div><h1>${session ? session.subject : "No class right now"}</h1>
      <p class="lede">${me.name}${me.seat ? `, seat ${me.seat}` : ", no seat assigned"}</p></div>${picker(app, me)}</header>
    <div class="today">
      <div class="stack">
        ${record ? html`<section class="answer" data-status=${say.tone} aria-live="polite">
          <h2>${say.title}</h2><p>${say.next}</p>
          <ul class="two">
            <li data-on=${carded}>${icon("credit-card")}<span><strong>Card</strong>${facts.card}</span></li>
            <li data-on=${seated}>${icon("armchair")}<span><strong>Seat</strong>${seated ? "Weight detected" : state.seats[record.seat].signal === "unknown" ? "Sensor silent" : "No weight right now"}</span></li>
          </ul>
        </section>` : html`<section class="answer" data-status="waiting"><h2>Nothing to check in to</h2><p>${session ? "You don't have a seat in this class. Ask your teacher." : html`You can sit and tap before your teacher starts the class. <a href="#/student/attendance">See your last class</a>`}</p></section>`}
        ${chair ? html`<fieldset class="simulate"><legend>Simulate being ${me.name.split(" ")[0]}</legend>
          <button class="btn" @click=${() => app.source.act((sim) => sim.tap(me.card))}>Tap my card</button>
          <button class="btn" @click=${() => app.source.act((sim) => sim.setWeight(me.seat, !chair.weight))}>${chair.weight ? "Stand up" : "Sit down"}</button>${settleHint}</fieldset>` : nothing}
        ${record ? reportForm(app, session, record) : nothing}
      </div>
      <section class="panel"><h2>${weekday(state.now)}'s classes</h2>
        ${classes.length ? html`<ul class="rows">${classes.map((c) => html`<li><span>${c.subject}</span><span class="muted">${c.time}</span></li>`)}</ul>` : html`<p class="muted">No classes today.</p>`}${app.simulated ? nothing : html`<p class="muted">Sample timetable from the original portal.</p>`}</section>
    </div>`;
}

export function attendance(app) {
  const { state } = app.source;
  const me = app.me();
  const mine = me ? state.sessions.filter((s) => s.records[me.id]).reverse() : [];
  const done = mine.filter((s) => s.endedAt !== null);
  const status = (s) => statusOf(s, s.records[me.id]);
  const settled = done.filter((s) => !["review", "excused"].includes(status(s)));
  const attended = settled.filter((s) => status(s) !== "absent").length;
  const total = mine.reduce((sum, s) => sum + presentMs(s.records[me.id], s.endedAt ?? state.now), 0);
  return html`
    <header class="page-head"><div><h1>My attendance</h1>
      <p class="lede">${settled.length ? html`You attended <strong>${attended} of ${settled.length}</strong> classes: ${duration(total)} in your seat, ${pointsFor(total).toFixed(1)} points.` : "No finished classes yet."}</p></div>${picker(app, me)}</header>
    ${mine.length ? html`<div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Class</th><th>Status</th><th>Arrived</th><th>In seat</th><th>Points</th></tr></thead>
      <tbody>${mine.map((s) => { const r = s.records[me.id]; const ms = presentMs(r, s.endedAt ?? state.now); return html`<tr><td>${day(s.startedAt)}</td><th scope="row">${s.subject}</th><td>${chip(status(s))}</td><td>${r.arrivedAt === null ? "No check-in" : time(r.arrivedAt)}</td><td class="num">${duration(ms)}</td><td class="num">${currentMark(r) && !ms ? "–" : pointsFor(ms).toFixed(1)}</td></tr>`; })}</tbody>
    </table></div>${done.length ? reportForm(app, done[0], done[0].records[me.id]) : nothing}
    <p class="muted">You earn 1 point for every 10 minutes the seat sensor saw you. Classes your teacher marked by hand may have none.</p>` : nothing}`;
}
