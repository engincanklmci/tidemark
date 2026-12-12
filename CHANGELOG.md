# Changelog

All notable changes to **TIDEMARK** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] — 2026-12-12

The owner's verdict on the launch tuning was blunt: the games play far too hard. This is the same
easing pass KEYRING and CAFE RUSH got — wider judgements, a chart that cannot ask an impossible
question, a miss budget that forgives, and openings that thin and slow down — measured with bots in
the harness rather than guessed.

### Changed

- **Judgement windows widened** from 52 / 104 / 166 ms to **90 / 150 / 180 ms** (perfect / good /
  late). A first-time tap lands somewhere instead of vanishing into `lost`.
- **Miss budget softened.** A staff line now drains on **every eighth** loss instead of every sixth,
  so three pips afford **24 lost notes** rather than 18, and the refund hold dropped from 22 clean
  notes to **18**. Twelve dropped opening notes cost one line — and one clean 18-note stretch buys
  it back and wipes the ledger (`lostRun` resets on refund).
- **Every piece opens thinner and slower than its own body.** The first two bars run at a 16 %
  longer beat with roughly half the melody notes, bars three and four at 6 % longer with three
  quarters; notated density and tempo arrive from bar five. Low Tide's bass ostinato is thinned to
  quarters in the first two bars too, so the gentlest opening is genuinely gentle. Two-hand seam
  chords no longer fire before bar five.
- **Rank ladder remeasured against this build.** 0 / 9 000 / 18 000 / 30 000 / 46 000 / 72 000 /
  115 000 / 160 000 (was 0 → 210 000). Perfect clean runs score ≈ 35 k (Harbour Light) to ≈ 203 k
  (Low Tide); a top-20 % human run lands mid-ladder. A perfect Harbour Light crowns at **Boatman**,
  rung 4 of 8 — the tutorial piece cannot jump a player to a high rank, and no rung sits above what
  a measured clean run reaches.

### Fixed

- **A tap could answer two notes at once.** The 1.0.0 chart guarded same-hand spacing at 100 ms
  while the late window was 166 ms — Ropewalk shipped same-lane gaps as small as **121 ms**, inside
  its own judgement window. The builder now enforces a **400 ms floor per hand-and-lane** (the later
  note of a pair too close simply leaves a rest), and the harness gate asserts the widest late window
  stays under half the tightest gap on every shipped piece: measured floor **418 ms** on Pier Stride,
  2.3× the late window.

### Added

- **Three harness gates for the easing pass** (22 → **25**, all passing): the window-vs-gap
  invariant above; a per-piece ramp audit that reads the chart's own bar table and asserts every
  piece opens slower and at ≤ 85 % density; and a scripted sloppy bot that drops the twelve
  earliest notes of Harbour Light, proves the run still finishes, and drowns Ropewalk to count the
  true budget — exactly 24 losses, then report.

## [1.0.0] — 2026-12-12

First public release. The entire game — markup, styling, two-current renderer, piano synthesis,
piece generation, leaderboard — lives in one `index.html` (137,305 bytes) and makes no network
request after the file loads.

### Added

- **Two-current input model.** Six lanes, three per hand, converging on one mark. A note is answered
  where it touches the staff; a note that arrives on both currents needs both hands in one instant.
- **Six generated piano pieces.** `Harbour Light`, `Brine Waltz`, `Low Tide`, `Ropewalk`,
  `Pier Stride`, `Salt Chord` — each composed at load from a fixed seed plus scale, register span,
  bar count and progression, so scores are comparable between players.
- **Runtime piano synthesis.** Four partials per wire at stretched, slightly inharmonic ratios, a
  felt hammer from filtered noise, a hall impulse generated at start-up. Muting stops scheduling new
  voices entirely rather than turning the gain down.
- **The tide.** Water climbs while a streak is held and drains when it breaks; it is the timer, the
  heat readout and the end-of-piece condition in one element.
- **Nickname leaderboard with solo separation.** Eight harbour ranks (0 → 210 000). One-hand
  rehearsals are marked `solo` and stored apart from both-hand runs.
- **EN / TR throughout**, written for this game, including the colophon's own language switch.
- **Five themes** (`ember`, `brine`, `moon`, `pine`, `chalk`) that change the ink, the currents, the
  mark and the canvas, not just an accent colour.
- **`tools/test-tidemark.cjs`** — 22 assertion gates over the DOM, the audio graph and the save file,
  plus screenshots of every screen at six viewports.

### Fixed

Findings from the harness on the day of release, each reproduced before it was changed:

- **`<html lang>` was stale after a reload with a saved Turkish preference.** The boot sequence
  restored `save.lang` but never applied it, so the document announced `en` until the language button
  was pressed once.
- **The leaderboard overflowed a portrait phone.** Eight columns cannot sit side by side at 360 px:
  the table ran 106 px past the right edge and forced the card into a sideways scroll. Below 560 px in
  portrait a rank is now two lines — name and score carrying the row, the remaining columns reading
  as a caption — with the rank number kept as a counter so no data is hidden.
- **The pill row swallowed the top lane on a landscape phone.** Lanes run the long side, so the bright
  hand's top band covers x 422–844 × y 0–106 at 844×390 and the control row parked itself on top of it:
  32.1% of that band's hit area, and a tap at its centre hit `#handsBtn` instead of the canvas — mid-run
  the strike became a hand-mode switch. The row now owns the top-left corner, which lies inside the deep
  hand's innermost band (the one region wide enough to spare it), and the score takes the top-right: it is
  text on a click-through strip, so it costs the field nothing. The gaps between pills fall through to the
  canvas too. Every pill stays 44×44 and clickable; portrait is untouched.
