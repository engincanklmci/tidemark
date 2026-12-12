# 🌊 TIDEMARK

**Two currents, one mark, two hands — six original piano pieces in one HTML file. No dependencies, no assets, no network.**

[![Play now](https://img.shields.io/badge/play-live%20demo-e8b04b?style=flat-square)](https://engincanklmci.github.io/tidemark/)
![One file](https://img.shields.io/badge/one%20file-137%20KB-9a7b4f?style=flat-square)
![Dependencies](https://img.shields.io/badge/dependencies-0-7fb069?style=flat-square)
![Requests](https://img.shields.io/badge/requests-after%20load-0-7fb069?style=flat-square)
![License MIT](https://img.shields.io/badge/license-MIT-4a6b8a?style=flat-square)
![Language EN·TR](https://img.shields.io/badge/language-EN%20%C2%B7%20TR-f27d9f?style=flat-square)

A piano score, split open. The **deep hand** runs in from one edge, the **bright hand** from the
other, and both meet on a single mark. Strike the lane where a note reaches the mark — the piano
plays the note you caught, so the music you hear is the music you play.

![Two currents meeting on the mark](docs/05-play-ropewalk.png)

> **Türkçe:** Bir piyano notası ortadan ayrılıyor. Bas el bir kenardan, tiz el diğer kenardan gelir
> ve ikisi tek bir işarette buluşur. Nota işarete dokunduğunda o şeride dokun — duyduğun müzik
> çaldığın müziktir. Oyunun tamamı tek `index.html`, çevrimdışı çalışır, arayüzde **EN / TR** düğmesi var.

---

## ▶ Quick start

There is no `npm install`, no bundler, no framework and no asset folder. The file is the product.

```bash
curl -O https://raw.githubusercontent.com/engincanklmci/tidemark/main/index.html
open index.html
```

Double-clicking the file works. Nothing is fetched, nothing is uploaded, and the whole thing is
140,124 bytes.

## 🎮 How it plays

- **Two hands, six lanes.** Three lanes belong to the deep hand, three to the bright one. A note is
  answered where it touches the mark; early is `grazing`, late is `lost`, and a note that arrives on
  both currents at once needs both hands in the same instant. The windows are ±90 ms perfect,
  ±150 ms good, ±180 ms late — and no two notes share a lane closer than 400 ms, so a tap can never
  belong to two notes at once. The chart builder asserts that gap, not just hopes for it.
- **Every piece eases you in.** The first two bars of any piece run at a 16% longer beat with roughly
  half the melody notes, bars three and four take three quarters, and the notated density arrives
  from bar five. The first thirty seconds of *Harbour Light* are a walk, not a run.
- **Rehearse one hand.** The menu can lock the run to the deep or the bright hand while the other
  plays itself. Those runs are marked `solo` on the board and kept apart from both-hand scores.
- **The tide is the timer.** Water climbs the staff while you hold a streak and drains when you drop
  it. A run that never loses a note finishes with the piece still in flood.
- **Twenty-four lost notes go under, not three.** Every miss costs the streak on the spot, but the
  staff only drains a line on every eighth loss, and an 18-note hold buys that line back and wipes
  the ledger — a slip is a setback, not a verdict. The report measures what you actually struck:
  accuracy, the longest hold, two-hand notes, time at the mark.
- **Eight ranks from a harbour, not an army.** Drifter → Wader → Skiffhand → Boatman → Oarsman →
  Navigator → Tidesworn → Harbourmaster, at 0 / 9 000 / 18 000 / 30 000 / 46 000 / 72 000 /
  115 000 / 160 000. The ladder was measured against real clean runs on this build: a perfect *Low
  Tide* scores ≈ 203 k, a perfect *Harbour Light* ≈ 35 k and lands on Boatman — the gentlest piece
  can still crown a first clean run, and no rung sits above what a human clean run can reach.
- **A nickname, not an account.** You type a name on the report and the run is kept on that device.
  There is no login, no server and no upload anywhere in the game.

## 🎼 The six pieces

Every piece is written at load from a fixed seed plus a scale, a register span, a bar count and a
chord progression — same seed, same piece, every run, so scores stay comparable between players.

| Piece | Türkçe | Feel | BPM | Meter | Bars |
| --- | --- | --- | --- | --- | --- |
| Harbour Light | *Fener* | gentle · pentatonic lullaby | 64 | 4/4 | 20 |
| Brine Waltz | *Tuz Valzi* | turning · major in 3 | 96 | 3/4 | 28 |
| Low Tide | *Sığ Su* | wide · nocturne in minor | 70 | 4/4 | 24 |
| Ropewalk | *Halat* | fast · mixed-mode étude | 124 | 4/4 | 26 |
| Pier Stride | *İskele Stride* | swung · seventh chords | 110 | 4/4 | 26 |
| Salt Chord | *Tuz Akoru* | slow · dorian chorale | 56 | 4/4 | 22 |

## 🎹 What is actually going on inside

- **The instrument is synthesised per note.** Four partials to a string at stretched, slightly
  inharmonic ratios, a felt hammer built from filtered noise, a hall impulse generated at start-up,
  and room air under the rests. No sample is shipped and none is fetched.
- **Mute stops scheduling, not just volume.** With sound off the engine builds zero oscillators and
  zero buffer sources — the harness counts them by patching `AudioContext` before the game boots.
- **The field is drawn, not loaded.** Rails, hulls, rhombi and the tide staff are lines drawn this
  frame. There is no image, no font and no `@font-face` in the file.
- **`prefers-reduced-motion` reaches the canvas.** CSS cannot shorten a canvas animation, so the
  switch is read in JavaScript too: the motes and particles are withheld and the tide stops drifting,
  while the lanes, the judgement and the score keep working.

## ⚙ Settings & saved data

Five themes — `ember`, `brine`, `moon`, `pine`, `chalk` — each a separate palette for the ink, the
currents and the mark. Sound, hands, theme and language are one tap in the HUD. Everything lives in
`localStorage` under `tidemark.save.v1`: nickname, best score, per-piece boards, theme, language,
mute and tutorial position. Clearing site data resets the game completely.

## ♿ Accessibility notes

- Full keyboard play: <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> deep, <kbd>J</kbd> <kbd>K</kbd>
  <kbd>L</kbd> bright, <kbd>Space</kbd> nearest note, <kbd>←</kbd> <kbd>→</kbd> current,
  <kbd>↑</kbd> <kbd>↓</kbd> lane, <kbd>Enter</kbd> strike the aim, <kbd>T</kbd> theme,
  <kbd>M</kbd> mute, <kbd>Esc</kbd> pause.
- The rank pill is a `role="status"` live region, so a screen reader hears the rung change without
  being told every frame.
- Every control clears a 44 × 44 px tap floor on a coarse pointer, verified at 390 × 844,
  844 × 390 and 360 × 740.
- Both languages were written for this game; the colophon has its own EN/TR switch.

## 📱 Screens

| First run | The board on a phone |
| --- | --- |
| ![The first-run tour](docs/01-first-run.png) | ![Leaderboard at 390 px](docs/g-390x844-board.png) |

| Report | Colophon |
| --- | --- |
| ![The run report](docs/06-report.png) | ![The colophon](docs/08-credits.png) |

## 🧪 How it is tested

`tools/test-tidemark.cjs` boots the shipped file in headless Chrome over the DevTools protocol and
runs 25 gates against the real DOM, the real audio graph and the real save:

```
25 PASS / 0 FAIL
```

It asserts the things a screenshot cannot: that a fresh install opens on the tour with an empty
board, that no string in the file contains `http://` or `https://`, that zero network requests
follow the load, that the EN/TR swap changes the HUD and the colophon rather than only the menu,
that progress survives a reload, that every theme is a measurably different palette, that there is
no horizontal overflow at six viewports × five screens, that mute builds no oscillators — and, on
the tuning side, that the late window stays below half the tightest same-lane gap in every piece,
that every piece really opens thinner and slower than its own body, and that a player who drops
twelve early notes can still finish and refund their way to a full staff.

```bash
node tools/test-tidemark.cjs            # the gates
node tools/test-tidemark.cjs --shots    # plus PNGs of every screen at every viewport
```

`tools/deep-tidemark.cjs` and `tools/probe-card.cjs` are the scratch probes the layout was tuned
with; they are kept because they reproduce a claim in one command.

## 🗂 Repo layout

```
index.html      the entire game (140,124 bytes, 2,726 lines)
docs/           screenshots taken by the harness against this file
tools/          the assertion harness and the probes behind it
```

## Related work

- **[KEYRING](https://github.com/engincanklmci/keyring)** — the same idea on one ring instead of two
  currents: <https://engincanklmci.github.io/keyring/>
- **[CAFE RUSH](https://github.com/engincanklmci/cafe-rush)** and
  **[LAMPLIGHT](https://github.com/engincanklmci/lamplight)** — one-button cozy arcade, same house rules.

Play everything in the browser at <https://engincanklmci.itch.io>.

## Built with AI assistance

This game was built with the help of AI coding assistants. Direction, tuning, art and testing were
human. Every number quoted here was measured against the shipped file.

## License

MIT — see [LICENSE](LICENSE). Code and generated audio, © 2026 [engincanklmci](https://github.com/engincanklmci).
