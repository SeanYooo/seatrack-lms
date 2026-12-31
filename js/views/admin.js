import { liveSession, releaseLevel, SEAT_COUNT, studentInSeat } from "../../core/engine.js";
import { normaliseCard } from "../../core/protocol.js";
import { exactTime, plural } from "../format.js";
import { html, icon, nothing, repeat } from "../parts.js";

export function health(app) {
  const { state, mode, connected } = app.source;
  const demo = mode === "demo";
  const pretend = app.simulated;
  const seats = Object.entries(state.seats);
  const silent = seats.filter(([, s]) => s.signal === "unknown").map(([n]) => n);
  const students = Object.values(state.students);
  const noCard = students.filter((s) => !s.card);
  const noSeat = students.filter((s) => !s.seat);
  const checks = [
    { ok: connected, title: demo ? "Attendance engine" : "SeaTrack server", good: demo ? "Running in this browser tab." : "Running on this computer.", bad: "Not answering. Start it again with npm start." },
    { ok: state.link, title: pretend ? "Simulated Arduino" : "Arduino", good: pretend ? "Connected. This is not real hardware." : "Connected and sending.", bad: pretend ? "Unplugged in the simulation." : "Not connected. Check the USB cable." },
    { ok: !silent.length, title: "Seat sensors", good: `All ${SEAT_COUNT} are reporting.`, bad: silent.length === SEAT_COUNT ? "None are reporting." : `Silent: seat ${silent.join(", ")}. Check the cable under each one.` },
    { ok: students.length > 0 && !noCard.length && !noSeat.length, title: "Seats and cards", good: `${plural(students.length, "student")}, each with a seat and a card.`, bad: !students.length ? "No students added yet." : [noCard.length && `${plural(noCard.length, "student")} without a card`, noSeat.length && `${plural(noSeat.length, "student")} without a seat`].filter(Boolean).join(", ") + "." },
  ];
  const bad = checks.filter((c) => !c.ok).length;
  return html`
    <header class="page-head"><div><h1>System check</h1><p class="lede">${bad ? `${plural(bad, "thing needs", "things need")} fixing before you can rely on today's attendance.` : "Everything attendance depends on is working."}</p></div></header>
    <ul class="checks">${checks.map((c) => html`<li data-ok=${c.ok}>${c.ok ? icon("check") : icon("triangle-alert")}<div><h2>${c.title}</h2><p>${c.ok ? c.good : c.bad}</p></div></li>`)}</ul>
    ${demo ? html`<fieldset class="simulate"><legend>Simulate a fault</legend><button class="btn" @click=${() => app.source.act((sim) => sim.setLink(!sim.linked))}>${app.source.simulation.linked ? "Unplug the Arduino" : "Plug the Arduino back in"}</button></fieldset>` : nothing}
    <section class="section"><h2>What happened recently</h2>
      ${state.notices.length ? html`<ol class="feed">${[...state.notices].reverse().slice(0, 15).map((n) => html`<li><time>${exactTime(n.at)}</time><span>${n.text}</span></li>`)}</ol>` : html`<p class="muted">Nothing yet.</p>`}</section>`;
}

export function seats(app) {
  const { state } = app.source;
  const locked = Boolean(liveSession(state));
  const unknown = state.unknownCard;
  const students = Object.values(state.students).sort((a, b) => (a.seat ?? 99) - (b.seat ?? 99) || a.name.localeCompare(b.name));
  const save = (id) => async (event) => {
    event.preventDefault();
    const form = event.target;
    const data = new FormData(form);
    const name = data.get("name").trim();
    const card = normaliseCard(data.get("card"));
    const ok = await app.send({ type: "student", studentId: id ?? `s${Date.now().toString(36)}`, name, seat: Number(data.get("seat")) || null, card: card || null }, `${name} saved.`);
    if (ok && !id) { form.reset(); app.focus("new-name"); }
  };
  const seatOptions = (own) => html`<option value="">No seat</option>${Array.from({ length: SEAT_COUNT }, (_, i) => i + 1).map((n) => { const holder = studentInSeat(state, n); const taken = holder && n !== own; return html`<option value=${n} ?selected=${n === own} ?disabled=${taken}>Seat ${n}${taken ? ` (${holder.name})` : ""}</option>`; })}`;
  const remove = async (s) => {
    if (await app.send({ type: "remove-student", studentId: s.id }))
      app.toast(`${s.name} removed. Past records are kept.`, { label: "Undo", run: () => app.send({ type: "student", studentId: s.id, name: s.name, seat: s.seat, card: s.card }, `${s.name} is back.`) });
  };
  return html`
    <header class="page-head"><div><h1>Seats and cards</h1><p class="lede">Each card belongs to one student, and each student to one seat. Save each row you change.</p></div></header>
    ${locked ? html`<p class="note" data-tone="warn">A class is running, so this list is locked. You can change it when the class ends. <a href="#/teacher/live">Go to the live class</a></p>` : nothing}
    ${!locked && unknown ? html`<p class="note"><strong>New card tapped: ${unknown.card}.</strong> Type or paste it beside the student it belongs to, then save.</p>` : nothing}
    <fieldset class="roster" ?disabled=${locked}><legend class="sr-only">Students</legend>
      <div class="roster-head" aria-hidden="true"><span>Name</span><span>Seat</span><span>Card number</span><span></span></div>
      ${repeat(students, (s) => s.id, (s) => html`<form class="roster-row" @submit=${save(s.id)}>
        <input name="name" .defaultValue=${s.name} aria-label="Name" maxlength="60" required />
        <select name="seat" aria-label="Seat for ${s.name}">${seatOptions(s.seat)}</select>
        <input name="card" class="code" .defaultValue=${s.card ?? ""} aria-label="Card number for ${s.name}" placeholder="No card" autocomplete="off" />
        <span class="row-actions"><button class="btn small">Save</button><button type="button" class="btn small quiet" aria-label="Remove ${s.name}" @click=${() => remove(s)}>Remove</button></span></form>`)}
      <form class="roster-row new" @submit=${save(null)}>
        <input id="new-name" name="name" aria-label="New student's name" placeholder="Add a student" maxlength="60" required />
        <select name="seat" aria-label="Seat for the new student">${seatOptions(null)}</select>
        <input name="card" class="code" aria-label="Card number for the new student" placeholder="Card number" autocomplete="off" />
        <span class="row-actions"><button class="btn small primary">Add</button></span></form>
    </fieldset>`;
}

export function sensors(app) {
  const { state, lines } = app.source;
  const { settings } = state;
  const locked = Boolean(liveSession(state));
  const threshold = app.ui.threshold ?? settings.threshold;
  const save = async (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    if (await app.send({ type: "settings", threshold: Number(data.get("threshold")), lateAfterMs: Number(data.get("late")) * 60_000, awayMs: Number(data.get("away")) * 60_000 }, "Rules saved. They apply to the next class.")) app.ui.threshold = null;
  };
  return html`
    <header class="page-head"><div><h1>Sensors and rules</h1><p class="lede">Readings from every seat, on the Arduino's scale of 0 to 1023.</p></div></header>
    <div class="live">
      <section class="section"><h2>Live readings</h2>
        <ul class="readings">${Object.entries(state.seats).map(([n, seat]) => html`<li data-over=${seat.value !== null && seat.value >= threshold}>
          <span>Seat ${n}</span><svg class="bar" viewBox="0 0 1023 1" preserveAspectRatio="none" aria-hidden="true"><rect width=${seat.value ?? 0} height="1" /></svg>
          <span class="num">${seat.value ?? "Silent"}</span><span class="muted">${seat.value === null ? "" : seat.value >= threshold ? "Weight" : "Empty"}</span></li>`)}</ul>
        <h2>Messages received</h2>
        <ol class="lines" tabindex="0" aria-label="Messages received, newest first">${lines.slice(0, 30).map((l) => html`<li data-ok=${l.understood}><time>${exactTime(l.at)}</time><code>${l.text}</code>${l.understood ? nothing : html`<span>not understood</span>`}</li>`)}</ol>
        ${lines.length ? nothing : html`<p class="muted">Nothing received yet.</p>`}
      </section>
      <form class="panel stack" @submit=${save}>
        <h2>Attendance rules</h2>
        ${locked ? html`<p class="note" data-tone="warn">Rules are locked while a class is running.</p>` : nothing}
        <fieldset class="stack" ?disabled=${locked}><legend class="sr-only">Rules</legend>
          <label class="field"><span>Weight counts from</span><input type="range" name="threshold" min="10" max="1000" step="5" .value=${String(threshold)} @input=${(e) => { app.ui.threshold = Number(e.target.value); app.render(); }} />
            <small><strong>${threshold}</strong> or more counts as someone sitting. Below ${releaseLevel({ threshold })} counts as empty. In between, nothing changes, so a wobbling reading can't flicker.</small></label>
          <label class="field"><span>Late after (minutes)</span><input type="number" name="late" min="0" max="120" required .defaultValue=${String(settings.lateAfterMs / 60_000)} /></label>
          <label class="field"><span>Hold a place for (minutes)</span><input type="number" name="away" min="1" max="60" required .defaultValue=${String(settings.awayMs / 60_000)} /><small>How long someone can step out before it counts as leaving.</small></label>
          <button class="btn primary">Save rules</button>
        </fieldset>
        <p class="muted">The threshold of 50 comes from the original prototype. The other limits still need checking against the real chairs.</p>
      </form>
    </div>`;
}
