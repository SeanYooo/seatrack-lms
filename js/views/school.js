import { day, plural, weekday } from "../format.js";
import { html, icon, nothing, repeat } from "../parts.js";
import { picker } from "./student.js";
import { COURSES, isGrade, SCHEDULE, TAGS, weighted } from "../school.js";

const where = (app) => (app.simulated ? "Sample content. Changes reset when you reload." : "Grades and announcements are saved in this browser only. Subjects and teachers are samples.");

export function classes(app) {
  const now = weekday(app.source.state.now);
  return html`
    <header class="page-head"><div><h1>Classes</h1><p class="lede">STEM weekly schedule and subjects.</p></div></header>
    <div class="week">${Object.entries(SCHEDULE).map(([name, rows]) => html`<section ?data-today=${name === now}><h2>${name}${name === now ? html` <span class="muted">today</span>` : nothing}</h2>
      <ul>${rows.map((c) => html`<li><strong>${c.subject}</strong><span class="muted">${c.time}</span></li>`)}</ul></section>`)}</div>
    <section class="section"><h2>Subjects</h2><dl class="subjects">${COURSES.map((c) => html`<div><dt>${c.name}</dt><dd><span class="muted">${c.teacher}</span> ${c.about}</dd></div>`)}</dl></section>
    <p class="muted">Sample content from the original portal.</p>`;
}

export function gradesTeacher(app) {
  const { school, state } = { school: app.school, state: app.source.state };
  const students = Object.values(state.students).sort((a, b) => a.name.localeCompare(b.name));
  if (!students.length) return html`<header class="page-head"><h1>Grades</h1></header><div class="empty">${icon("chart-column")}<p>Add students first, then their grades appear here.</p><a class="btn primary" href="#/admin/seats">Add students</a></div>`;
  const change = (id, key) => (event) => {
    const input = event.target;
    const value = input.value === "" ? NaN : Number(input.value);
    const row = school.grades.find((g) => g.id === id);
    const before = row?.[key];
    if (!isGrade(value)) {
      input.value = before ?? "";
      return app.toast("Grades go from 0 to 100. The old grade was kept.");
    }
    if (row) row[key] = value; else school.grades.push({ id, midterm: null, final: null, [key]: value });
    app.saveSchool("Grade saved.", () => { school.grades.find((g) => g.id === id)[key] = before ?? null; });
  };
  return html`
    <header class="page-head"><div><h1>Grades</h1><p class="lede">General Mathematics. Midterm counts 40%, final counts 60%, and 75 passes.</p></div></header>
    <div class="table-wrap"><table>
      <thead><tr><th>Student</th><th>Midterm</th><th>Final</th><th>Grade</th><th>Result</th></tr></thead>
      <tbody>${repeat(students, (s) => s.id, (s) => {
        const g = school.grades.find((x) => x.id === s.id) ?? { midterm: null, final: null };
        const total = isGrade(g.midterm ?? NaN) && isGrade(g.final ?? NaN) ? weighted(g) : null;
        const field = (key, label) => html`<input type="number" min="0" max="100" step="0.1" .value=${g[key] ?? ""} aria-label="${label} grade for ${s.name}" @change=${change(s.id, key)} />`;
        return html`<tr><th scope="row">${s.name}</th><td>${field("midterm", "Midterm")}</td><td>${field("final", "Final")}</td><td class="num"><strong>${total?.toFixed(1) ?? "Incomplete"}</strong></td><td>${total === null ? nothing : total >= 75 ? "Passed" : html`<strong class="bad">Below 75</strong>`}</td></tr>`;
      })}</tbody></table></div><p class="muted">${where(app)}</p>`;
}

export function gradesStudent(app) {
  const mine = app.school.grades.find((g) => g.id === app.me()?.id);
  const math = mine && mine.midterm !== null && mine.final !== null ? weighted(mine) : null;
  const rows = COURSES.map((c) => ({ ...c, grade: c.code === "MATH" ? math : app.simulated ? c.grade : null }));
  const graded = rows.filter((r) => r.grade !== null);
  const average = graded.reduce((sum, r) => sum + r.grade, 0) / graded.length;
  return html`
    <header class="page-head"><div><h1>My grades</h1><p class="lede">${graded.length ? html`Your average is <strong>${average.toFixed(1)}</strong> across ${plural(graded.length, "subject")}.` : "No grades have been posted yet."}</p></div>${picker(app, app.me())}</header>
    <div class="table-wrap"><table><thead><tr><th>Subject</th><th>Teacher</th><th>Grade</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr><th scope="row">${r.name}</th><td>${r.teacher}</td><td class="num">${r.grade === null ? "Not posted" : r.grade.toFixed(1)}</td></tr>`)}</tbody></table></div>
    <p class="muted">${where(app)}</p>`;
}

export function announcements(app) {
  const canPost = app.route.role !== "student";
  const { school } = app;
  const post = (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    const item = { id: Date.now(), title: data.get("title").trim(), body: data.get("body").trim(), tag: data.get("tag"), author: app.route.role === "admin" ? "Admin Office" : "Your teacher", at: app.source.state.now };
    if (!item.title || !item.body) return app.toast("Add a title and a message first.");
    school.announcements.unshift(item);
    app.saveSchool("Announcement posted.", () => { school.announcements = school.announcements.filter((a) => a !== item); });
    event.target.reset();
  };
  const remove = (item) => {
    const index = school.announcements.indexOf(item);
    school.announcements.splice(index, 1);
    app.saveSchool("Announcement deleted.", () => school.announcements.splice(index, 0, item));
  };
  return html`
    <header class="page-head"><h1>Announcements</h1></header>
    <div class=${canPost ? "split" : ""}>
      <div>${school.announcements.length ? html`<ul class="news">${repeat(school.announcements, (a) => a.id, (a) => html`<li><article>
          <h2>${a.title}</h2><p>${a.body}</p><p class="muted">${a.tag}, from ${a.author}${a.at ? `, ${day(a.at)}` : ""}</p>
          ${canPost ? html`<button class="btn small quiet" aria-label="Delete ${a.title}" @click=${() => remove(a)}>Delete</button>` : nothing}</article></li>`)}</ul>`
        : html`<div class="empty">${icon("megaphone")}<p>No announcements.</p></div>`}<p class="muted">${where(app)}</p></div>
      ${canPost ? html`<form class="panel stack" @submit=${post}><h2>Post an announcement</h2>
        <label class="field"><span>Title</span><input name="title" maxlength="100" required /></label>
        <label class="field"><span>Message</span><textarea name="body" rows="4" maxlength="1000" required></textarea></label>
        <label class="field"><span>Type</span><select name="tag">${TAGS.map((t) => html`<option>${t}</option>`)}</select></label>
        <button class="btn primary">Post</button></form>` : nothing}
    </div>`;
}
