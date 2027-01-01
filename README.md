# SeaTrack

Classroom attendance that checks two things before it marks anyone present: the student's RFID card was tapped, **and** there is weight in that student's seat.

SeaTrack began as a Grade 12 STEM capstone at Emiliano Tria Tirona Memorial National Integrated High School (February 2026), using an Arduino Uno and twelve force-sensitive resistors (FSRs). This version is a later rebuild of its software.

**Try it:** `npm install`, then `npm run simulate`, runs a simulated class in your browser, with no hardware and made-up students.

> The [live site](https://seanyooo.github.io/seatrack-lms/) still shows the original 2026 portal. This version is on the `revival/two-signal-attendance` branch and has not been published there yet.

![The teacher's view of a simulated class: a map of twelve seats, with a list of the four that need attention](docs/teacher-view.png)

## The rule

| Card | Weight | Result |
|---|---|---|
| Yes | Yes | Present, or late |
| No | No | Absent, once class ends. If the sensor was silent for a minute or more, the teacher decides |
| One of the two | | The teacher decides, and sees which signal is missing |

A sensor that goes silent is never treated as a student leaving. Someone who steps out has 5 minutes to sit back down before they need to tap again. Teachers can correct any record with a reason, and the sensors' own result stays beside the correction.

## Run it

Needs [Node](https://nodejs.org) 22 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000. Add students, seats and cards under **Admin**, then start a class under **Teacher**.

No Arduino? `npm run simulate` runs the same server with a pretend one, and saves nothing. `npm test` runs the tests.

## What is real and what is not

| Part | Status |
|---|---|
| Reading `seat:value` lines over USB | The original format, kept as it was. This version has only been tested with text, not with an Arduino. |
| Seat threshold of 50 | From the original code. |
| Linking a card to a named student | **New.** The original software did not connect a card to a specific person. |
| Card messages (`RFID:04A1B2C3`) | **Proposed format.** Never tested on hardware. |
| Other timings, such as the 5 minutes | Design choices. Not yet tried on real chairs. |
| The class in the demo | Simulated, and labelled that way. |

The [paper](https://kurt-encarnacion.pages.dev/research/seatrack/) describes the original prototype, which also sent data over Wi-Fi with an ESP8266. Neither that code nor the Arduino's is in this repository, and this version uses USB only. The paper's accuracy figures belong to that prototype, not to this version.

## Connecting an Arduino

Send plain text at 9600 baud, one message per line:

```
12:640           seat 12 reads 640
RFID:04A1B2C3    this card was tapped
```

- Seats are 1 to 12, and readings are whole numbers from 0 to 1023. Send every seat about once a second, even when nothing changes. A seat that is quiet for 10 seconds counts as disconnected.
- Card numbers are 8 to 20 hex digits. Always write two digits per byte: `Serial.print(b, HEX)` drops the leading zero.
- **Admin > Sensors and rules** shows every line received, and marks the ones it did not understand.

If your messages look different, change [`core/protocol.js`](core/protocol.js). How the original wired twelve sensors to one Uno is not documented here.

| Setting | Purpose | Default |
|---|---|---|
| `SEATRACK_PORT` | Serial port, for example `COM5` | Looks for an Arduino |
| `SEATRACK_BAUD` | Serial speed | `9600` |
| `SEATRACK_SILENCE_MS` | How long a seat can be quiet before it counts as disconnected | `10000` |
| `SEATRACK_DATA` | Attendance log | `data/attendance.jsonl` |
| `PORT` | Web port | `3000` |

## Limits

- **It cannot prove who is there.** A card shows which card was tapped, not who held it. A sensor shows weight, not a person. Someone could tap a friend's card and put a bag on the chair. Needing both makes cheating harder, not impossible, which is why the teacher has the last word.
- **One group of twelve.** Each student has one seat, and seats can only change between classes. Every class needs a new tap.
- **Views, not accounts.** Anyone using the computer can open Teacher, Student and Admin, so the server only answers on that computer. It would need real sign-in before other devices could connect.
- **It trusts the clock.** If the computer's clock is moved backwards during a class, times stay frozen until it catches up.

## How it works

```
Arduino -> server/serial.js -> core/protocol.js -> core/engine.js -> browser
                                                        |
                                              data/attendance.jsonl
```

- **`core/engine.js`** holds every attendance rule. It has no timers, files or page code, and it gets the time from the events themselves. The server runs it in class, and the browser runs the same file in the demo.
- **The log is the record.** Each meaningful event is written to disk before it counts. After a crash, the server replays the log. The time it was off shows as a gap, not as students leaving.
- **`js/`** is plain JavaScript modules with no build step. [lit-html](https://lit.dev/docs/libraries/standalone-templates/) draws the page and escapes all text.

## What changed from the capstone version

The original files are in [`legacy/`](legacy), unchanged, for reference rather than for running. Problems found in them, now covered by tests:

- Shifting in a chair created several "Present" records.
- Points were counted twice after each session.
- A dropped connection was recorded as the student leaving, marked Present.
- Any weight on sensor 1 counted as whoever was signed in, including the teacher.
- Refreshing the page erased all attendance.

Removed on purpose: the seats filled at random, the made-up statistics, the "encrypted" chat that sent nothing, and the vault of files that did not exist. The schedule, grades and announcements are still there under **Portal**, with their sample content.

## Credits

Original capstone by Kurt Alvin G. Encarnacion (project leader), Sean Michael S. Caguiwa (code), Jhorge Avan S. Germino, Althea Cassandra I. Delara and Calixe Joe Balbastro, advised by Ceejay P. Isaac.

Bundled: lit-html (BSD-3-Clause), Lucide icons (ISC), and the Syne and DM Sans fonts (OFL). Licences are in `vendor/` and `fonts/`.

## Licence

This rebuild is under the MIT Licence, see [LICENSE](LICENSE). It covers everything here except three things: [`legacy/`](legacy), `vendor/` and `fonts/`.

`vendor/` and `fonts/` are third-party, and keep the licences named above.

[`legacy/`](legacy) is the capstone software this was rebuilt from. I wrote its code, but it was produced as our team's capstone, so relicensing it isn't mine to do alone. Those files are kept for reference. Please ask the team before reusing them.
