# Plasma CAM

`src/cam/plasma.js` (`@ragbaz/common/cam/plasma`) turns a data-only 2D cut
profile into a planned plasma toolpath, G-code and an SVG preview. It is the
CAM half of the CNC plasma workshop: the CAD study models the workshop and the
table (`ragbaz.geometry/1`, OpenSCAD export), and this module plans the cutting of
the table's own steel parts (`examples/cnc-plasma-workshop/cam/`).

It is pure and deterministic: no I/O, no randomness, nothing from the input is
evaluated, and the same input gives byte-identical G-code.

## Contracts

`ragbaz.cut-profile/1`, the input. Units are `mm` or `in`; the sheet's lower-left
corner is 0,0 and each part is placed by `at`.

```json
{
  "version": "ragbaz.cut-profile/1",
  "title": "Gantry bracket",
  "units": "mm",
  "material": { "name": "S235 steel", "thickness": 6 },
  "sheet": { "width": 600, "height": 400 },
  "parts": [{
    "id": "bracket", "at": [20, 20],
    "contours": [
      { "points": [[0, 0], [120, 0], [120, 80], [0, 80]] },
      { "circle": [30, 40, 6] }
    ]
  }]
}
```

`validateCutProfile` rejects unknown fields, non-finite numbers, control or
bidi characters in text, self-crossing polygons, crossing contours, parts with
more or fewer than one outer contour, islands inside holes, overlapping parts
and parts off the sheet. Limits: 64 parts, 64 contours per part, 2048 points
per polygon, 65 536 points in all, a 20 m sheet, and 50 mm material. Contours
are classified by nesting: the one contour inside no other is the outer
boundary, the rest are holes. Everything is normalised to millimetres.

`ragbaz.toolpath/1`, the output of `planPlasmaCut(profile, process)`: the
ordered parts, each with its contours in cutting order, all in millimetres.
Each contour has its `role`, `direction`, the pierce point `leadFrom`, the
`start` of the cut on the loop, and either a `path` or a `center` and `radius`.
It also carries `warnings` that a person should read.

`process` (all required, in mm, mm/min and s): `kerf`, `feedRate`,
`pierceDelay`, `pierceHeight`, `cutHeight`, `safeHeight`, `leadIn` and
`rapidRate`, each within a fixed range. The cut height may not exceed the
pierce height, which may not exceed the safe height.

## Planning rules

- **Kerf compensation.** Outer contours grow and holes shrink by half the kerf
  (mitred corners, bevelled past 4× the offset). A contour that collapses or
  self-crosses at that offset is refused, not silently cut wrong.
- **Holes first, then the outer contour**, so the part does not drop or tilt
  before its holes are cut.
- **Direction.** Outer contours are cut clockwise and holes counter-clockwise,
  which keeps the better edge on the part for a standard
  clockwise-swirl torch.
- **Lead-ins** pierce on the scrap side: outside an outer contour, inside a hole.
  The cut starts at the middle of the longest edge, away from corners. The
  lead-in shrinks for small holes and is refused below 0.5 mm.
- **Order.** Parts are cut nearest-first from the origin (ties by id), and so
  are the holes within a part.
- **Envelope.** Every compensated point and pierce point must stay on the sheet.
- **Warnings.** A round hole under 1.5× the material thickness is flagged:
  plasma tapers it, so drill it instead.

## Outputs

- `toolpathGcode(tp, { dialect })`: `linuxcnc` (QtPlasmaC-style
  `M3 $0 S1`/`M5 $0`) or `grbl`. G21, G90, absolute XY, a G4 pierce
  dwell, full circles as G2/G3 with I/J, and numbers to 3 decimals. Comments
  are plain ASCII without parentheses or semicolons, so a title cannot inject
  a command. Z never goes below the cut height.
- `toolpathSvg(tp)`: the sheet, the cuts (outer contours blue, holes red), lead-ins, dashed
  rapids, pierce points and the cut order. Text is escaped.
- `toolpathSummary(tp)`: parts, pierces, cut and rapid length, and a time estimate.

## Not covered

Nesting, arcs other than full circles, common-line cutting, torch height
control, tip-up avoidance on rapids, bevel cutting, and material-specific cut
charts. The output is a planning aid. A person checks the G-code against
their own machine, torch and material before cutting. Plasma cutting needs
fume extraction, eye protection and a fire watch, and nothing here replaces those.

## AI assistance, with Ephor as an opt-in

The contracts are deliberately data-only, so an AI may help without being
trusted:

1. **Propose.** An agent drafts a `ragbaz.cut-profile/1` from a sketch, a CAD
   study or a parts list. It can only emit data; `validateCutProfile` is the
   gate, and its errors go back to the agent as plain text.
2. **Plan.** `planPlasmaCut` is deterministic. The agent cannot change kerf
   rules, the cut order or the envelope checks, only the inputs.
3. **Review.** A person reads the SVG preview, the summary and the warnings.
4. **Approve (opt-in, flagship; designed, not yet wired).** With Ephor oversight
   enabled, sending a
   program to a machine becomes a *held action*. The hold carries the toolpath
   hash, the summary and the warnings, and a named reviewer decides it in Dash
   (`oversight.decide`). The decision goes through the instance's own gateway;
   Dash never talks to the machine or to Ephor directly. Without the opt-in, a
   person loads the `.ngc` file by hand as usual.

Nothing in this module calls a model, a network or a machine.
