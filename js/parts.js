// Small pieces shared by the views.
import { html, nothing } from "../vendor/lit-html.js";
import { repeat } from "../vendor/directives/repeat.js";
import { automaticStatus, cardCounts, currentMark, SEAT_COUNT, seatState, statusOf, STATUSES, studentInSeat } from "../core/engine.js";
import { ICONS } from "./icon-paths.js";
import { evidence, exactTime, duration, SEAT, STATUS, time } from "./format.js";

export { html, nothing, repeat };

const strings = new Map();
/** A Lucide icon. Decorative, so the text beside it always carries the meaning. */
export function icon(name) {
  // lit-html templates are identified by their strings array; one per icon keeps the node stable.
  if (!strings.has(name)) {
    const text = [`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`];
    strings.set(name, Object.assign(text, { raw: text }));
  }
  return html(strings.get(name));
}
export const chip = (code) => html`<span class="chip" data-status=${code}>${STATUS[code].label}</span>`;

const signalWord = (on, unknown) => (unknown ? "unknown" : on ? "on" : "off");

export function seatMap(app, { selected = null, onSelect }) {
  const { state } = app.source;
  const session = app.live();
  return html`
    <div class="room">
      <div class="board">Board</div>
      <ul class="seats">
        ${Array.from({ length: SEAT_COUNT }, (_, i) => i + 1).map((n) => {
          const code = seatState(state, n);
          const record = session && Object.values(session.records).find((r) => r.seat === n);
          const student = record ?? studentInSeat(state, n);
          const mark = record && currentMark(record);
          const seat = state.seats[n];
          const card = record ? cardCounts(record) : false;
          const label = mark ? STATUS[mark.status].label : SEAT[code].label;
          return html`<li>
            <button class="seat" data-state=${mark ? mark.status : code} aria-pressed=${selected === n} @click=${() => onSelect(n)}>
              <span class="seat-no">Seat ${n}</span>
              <span class="seat-name">${student?.name ?? "Unassigned"}</span>
              <span class="seat-foot">
                <span class="seat-label">${label}</span>
                <span class="signals">
                  <span class="signal" data-on=${signalWord(card)}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect width="20" height="14" x="2" y="5" rx="2" /><path d="M2 10h20" /></svg><span class="sr-only">Card ${card ? "tapped" : "not tapped"}.</span></span>
                  <span class="signal" data-on=${signalWord(seat.signal === "occupied", seat.signal === "unknown")}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v9h10V3M5 12h14v4H5zM7 16v5M17 16v5" /></svg><span class="sr-only">${seat.signal === "unknown" ? "Seat sensor silent" : seat.signal === "occupied" ? "Weight on the seat" : "No weight on the seat"}.</span></span>
                </span>
              </span>
            </button>
          </li>`;
        })}
      </ul>
      <p class="legend">
        <span><span class="signal" data-on="on"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect width="20" height="14" x="2" y="5" rx="2" /><path d="M2 10h20" /></svg></span> card tapped</span>
        <span><span class="signal" data-on="on"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v9h10V3M5 12h14v4H5zM7 16v5M17 16v5" /></svg></span> weight on seat</span>
        <span>Both together mean present.</span>
      </p>
    </div>`;
}

const REASONS = ["Forgot card", "Card not working", "Sensor problem", "Seen in class", "Not in class", "School event"];

/** Evidence, and the teacher's decision beside it. Used during class and afterwards. */
export function recordPanel(app, session, record, options) {
  // Keyed, so a half-written correction can never carry over to another student.
  return repeat([record], () => `${session.id} ${record.studentId}`, () => panel(app, session, record, options));
}

function panel(app, session, record, { onClose, extra = nothing }) {
  const { state } = app.source;
  const facts = evidence(session, record, state.now);
  const auto = automaticStatus(session, record);
  const mark = currentMark(record);
  const target = { sessionId: session.id, studentId: record.studentId };
  const report = record.report && !record.report.resolvedAt ? record.report : null;

  const submit = async (event) => {
    event.preventDefault();
    const form = event.target;
    const data = new FormData(form);
    const ok = await app.send({ type: "mark", ...target, status: data.get("status"), reason: data.get("reason") }, `${record.name} is now marked ${STATUS[data.get("status")]?.label.toLowerCase()}.`);
    if (ok) form.reset();
  };

  return html`
    <section class="panel detail" aria-labelledby="detail-title">
      <header class="panel-head">
        <div><h2 id="detail-title" tabindex="-1">${record.name}</h2><p class="muted">Seat ${record.seat}</p></div>
        <button class="btn quiet" @click=${onClose}>Close</button>
      </header>
      ${chip(statusOf(session, record))}
      ${report ? html`<div class="note" data-tone="warn"><p><strong>${record.name} says:</strong> ${report.message}</p>
        <button class="btn small" @click=${() => app.send({ type: "resolve-report", ...target }, "Report closed. Nothing was changed.")}>Keep the record as it is</button></div>` : nothing}
      <dl class="facts">
        <div><dt>Card</dt><dd>${facts.card}</dd></div>
        <div><dt>Seat</dt><dd>${facts.seat}</dd></div>
        <div><dt>Counted from</dt><dd>${record.arrivedAt === null ? "Not yet: needs both signals" : exactTime(record.arrivedAt)}</dd></div>
        <div><dt>Time in seat</dt><dd>${duration(facts.inSeat)}</dd></div>
      </dl>
      ${facts.gap ? html`<p class="muted">${facts.gap} That time is not counted, and is not held against the student.</p>` : nothing}
      ${mark ? html`<div class="note"><p>You marked this <strong>${STATUS[mark.status].label.toLowerCase()}</strong> at ${time(mark.at)}: ${mark.reason}. The sensors said <strong>${STATUS[auto].label.toLowerCase()}</strong>.</p>
        <button class="btn small" @click=${() => app.send({ type: "unmark", ...target }, "Change undone.")}>Undo change</button></div>` : nothing}
      ${extra}
      <form class="decide" @submit=${submit}>
        <fieldset><legend>${mark ? "Change your decision" : "Correct this record"}</legend>
          <div class="choices">${STATUSES.map((s) => html`<label><input type="radio" name="status" value=${s} required /><span>${STATUS[s].label}</span></label>`)}</div>
        </fieldset>
        <label class="field"><span>Reason</span><input name="reason" list="reasons" maxlength="200" required autocomplete="off" /></label>
        <datalist id="reasons">${REASONS.map((r) => html`<option value=${r}></option>`)}</datalist>
        <button class="btn primary">Save correction</button>
      </form>
    </section>`;
}
