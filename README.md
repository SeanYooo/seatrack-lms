# SeaTrack

Classroom attendance that checks two things before it marks anyone present: the student's RFID card was tapped, **and** there is weight in that student's seat.

SeaTrack began as a Grade 12 STEM capstone at Emiliano Tria Tirona Memorial National Integrated High School (February 2026), using an Arduino Uno and twelve force-sensitive resistors (FSRs). This version is a later rebuild of its software.

**[Open the demo](https://seanyooo.github.io/seatrack-lms/)**: a simulated class running in your browser, with no hardware and made-up students.

## The rule

| Card | Weight | Result |
|---|---|---|
| Yes | Yes | Present, or late |
| No | No | Absent, once class ends and only if the sensor was working |
| One of the two | | The teacher decides, and sees which signal is missing |

A sensor that goes silent is never treated as a student leaving. Teachers can correct any record with a reason, and the sensors' own result stays beside the correction.

## What is real and what is not

| Part | Status |
|---|---|
| Reading `seat:value` lines over USB | The original prototype's format, kept as it was. Tested here with text only, not with an Arduino. |
| Linking a card to a named student | **New.** The 2026 prototype did not connect a card to a specific person. |
| Card messages (`RFID:04A1B2C3`) | **Proposed format.** Never tested on hardware. |
| Seat threshold of 50 | From the original code. |
| All other timings, such as the 5 minutes a place is held | Design choices. Not yet calibrated on real chairs. |
| Classroom shown in the demo | Simulated, and labelled that way on every page. |

The original Arduino code is not in this repository. If its card messages differ, [`core/protocol.js`](core/protocol.js) is the only file that should need to change.

### What it cannot prove

A card shows which card was tapped, not who held it. A seat sensor shows weight, not a person. Someone could still tap a friend's card and sit in that friend's seat. Needing both makes cheating harder, not impossible, which is why the teacher has the last word.

## Run it

Needs Node 22 or newer.

```bash
npm install
```

```bash
npm start
```

Then open http://localhost:3000. Add students, seats and cards under **Admin**, and start a class under **Teacher**.

To try the server without an Arduino, use `npm run simulate`. Nothing from it is saved. To run the tests, use `npm test`.

| Setting | Purpose | Default |
|---|---|---|
| `SEATRACK_PORT` | Serial port, for example `COM5` | Looks for an Arduino |
| `SEATRACK_BAUD` | Serial speed | `9600` |
| `SEATRACK_SILENCE_MS` | How long a sensor can be quiet before it counts as lost | `10000` |
| `SEATRACK_DATA` | Attendance log | `data/attendance.jsonl` |
| `PORT` | Web port | `3000` |

If the computer's clock is moved backwards during a class, times stay frozen until it catches up. Correct them by hand.

The silence limit assumes the Arduino sends every seat's reading continuously. If it only sends changes, raise this value.

## How it works

```
Arduino -> server/serial.js -> core/protocol.js -> core/engine.js -> browser
                                                        |
                                              data/attendance.jsonl
```

- **`core/engine.js`** holds every attendance rule. It has no timers, files or page code, and it gets the time from the events themselves. The server runs it in class, and the browser runs the same file in the demo.
- **The log is the record.** Each meaningful event is written to disk before it counts. After a crash, the server replays the log. The time it was off shows as a gap, not as students leaving.
- **`js/`** is plain JavaScript modules with no build step. [lit-html](https://lit.dev) draws the page and escapes all text.

**Privacy.** The server only answers on the computer it runs on and refuses requests from other websites. Teacher, Student and Admin are views, not accounts: anyone using that computer can open all three. Real sign-in would be needed before letting other devices connect.

## What changed from the capstone version

The original files are in [`legacy/`](legacy). Problems found in them, now covered by tests:

- Shifting in a chair created several "Present" records.
- Points were counted twice after each session.
- A dropped connection was recorded as the student leaving, marked Present.
- Any weight on sensor 1 counted as whoever was signed in, including the teacher.
- Refreshing the page erased all attendance.

Removed on purpose: the seats filled at random, the made-up statistics, the "encrypted" chat that sent nothing, and the vault of files that did not exist.

## Credits

Original capstone by Kurt Alvin G. Encarnacion (project leader), Sean Michael S. Caguiwa (code), Jhorge Avan S. Germino, Althea Cassandra I. Delara and Calixe Joe Balbastro, advised by Ceejay P. Isaac. [Read the paper](https://kurt-encarnacion.pages.dev/research/seatrack/).

Bundled: lit-html (BSD-3-Clause), Lucide icons (ISC), and the Syne and DM Sans fonts (OFL). Licences are in `vendor/` and `fonts/`.
