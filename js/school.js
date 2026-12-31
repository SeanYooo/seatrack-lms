// Sample school content carried over from the original portal.
export const COURSES = [
  { code: "MATH", name: "General Mathematics", teacher: "Mrs. Reyes", grade: null, about: "Quadratic functions, sequences, and mathematical modeling." },
  { code: "SCI", name: "Earth Science", teacher: "Mr. Santos", grade: 89, about: "Plate tectonics, atmospheric science, and Earth systems." },
  { code: "ENG", name: "English", teacher: "Ms. Cruz", grade: 92, about: "Advanced composition, rhetoric, and literary analysis." },
  { code: "FIL", name: "Filipino", teacher: "Mr. Dela Cruz", grade: 91, about: "Panitikan, retorika, at makabagong Filipino." },
  { code: "PE", name: "Physical Education", teacher: "Coach Ramos", grade: 95, about: "Physical fitness, team sports, and wellness." },
  { code: "RS", name: "Research", teacher: "Dr. Malong", grade: 88, about: "Scientific inquiry, data analysis, and technical writing." },
];

const day = (...rows) => rows.map(([subject, time]) => ({ subject, time }));
export const SCHEDULE = {
  Monday: day(["General Mathematics", "7:30–8:30 AM"], ["Earth Science", "8:30–9:30 AM"], ["Filipino", "10:00–11:00 AM"], ["Physical Education", "1:00–2:00 PM"]),
  Tuesday: day(["English", "7:30–8:30 AM"], ["General Mathematics", "8:30–9:30 AM"], ["Research", "10:00–11:00 AM"], ["Earth Science", "2:00–3:00 PM"]),
  Wednesday: day(["Filipino", "7:30–8:30 AM"], ["Physical Education", "8:30–9:30 AM"], ["General Mathematics", "10:00–11:00 AM"], ["English", "1:00–2:00 PM"]),
  Thursday: day(["Earth Science", "7:30–8:30 AM"], ["Research", "8:30–9:30 AM"], ["English", "10:00–11:00 AM"], ["Filipino", "2:00–3:00 PM"]),
  Friday: day(["General Mathematics", "7:30–8:30 AM"], ["English", "8:30–9:30 AM"], ["Physical Education", "10:00–11:00 AM"], ["Research", "1:00–2:00 PM"]),
};

const ANNOUNCEMENTS = [
  { id: 1, title: "Midterm exam schedule released", body: "Midterms are scheduled for March 3–7. Review materials are posted under each subject.", author: "Admin Office", tag: "Urgent" },
  { id: 2, title: "Earth Science lab moved", body: "The laboratory session has moved from Thursday to next Monday at the same time.", author: "Mr. Santos", tag: "Update" },
  { id: 3, title: "Math quiz on Friday, first period", body: "A short quiz covering Chapter 5, quadratic functions. No calculators for the first 20 minutes.", author: "Mrs. Reyes", tag: "Notice" },
  { id: 4, title: "School Foundation Day, February 28", body: "Classes are suspended. Attendance at the program is encouraged. Wear your school uniform.", author: "Principal", tag: "Event" },
];
const GRADES = [
  ["beatrix", 88, 91], ["caleb", 92, 89], ["diana", 94, 95], ["miguel", 82, 85], ["sofia", 91, 93], ["rico", 78, 82],
  ["hanna", 96, 98], ["joaquin", 84, 87], ["lia", 73, 74], ["paolo", 90, 88], ["therese", 87, 90], ["alexander", 95, 98],
].map(([id, midterm, final]) => ({ id, midterm, final }));

export const TAGS = ["Notice", "Update", "Event", "Urgent"];
export const weighted = ({ midterm, final }) => midterm * 0.4 + final * 0.6;
export const isGrade = (n) => Number.isFinite(n) && n >= 0 && n <= 100;

// Announcements and grades live in this browser. The demo starts fresh every time.
const KEY = "seatrack-school";
export function openSchool(keep) {
  const school = { announcements: structuredClone(ANNOUNCEMENTS), grades: structuredClone(GRADES) };
  if (keep) {
    school.announcements = [];
    school.grades = [];
    try { Object.assign(school, JSON.parse(localStorage.getItem(KEY)) ?? {}); } catch { /* unreadable: start empty */ }
  }
  /** Returns false when the browser could not store the change. */
  const save = () => {
    if (!keep) return true;
    try { localStorage.setItem(KEY, JSON.stringify({ announcements: school.announcements, grades: school.grades })); return true; } catch { return false; }
  };
  return { school, save };
}
