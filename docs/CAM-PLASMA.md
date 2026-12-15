# Plasma CAM

> Guide and live examples: [ragbaz.cc/packages/common/cam](https://ragbaz.cc/packages/common/cam).
> A planning aid: check every program on your own machine, torch and material before cutting.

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
more or fewer than one outer contour, a contour inside a hole of the same part
(make it its own part; see Islands), overlapping parts and parts off the sheet. Limits: 64 parts, 64 contours per part, 2048 points
per polygon, 65 536 points in all, a 20 m sheet, and 50 mm material. Contours
are classified by nesting: the one contour inside no other is the outer
boundary, the rest are holes. Everything is normalised to millimetres.

`ragbaz.toolpath/1`, the output of `planPlasmaCut(profile, process)`: the
ordered parts, each with its contours in cutting order, all in millimetres.
Each contour has its `role`, `direction`, the pierce point `leadFrom`, the
`start` of the cut on the loop, and either a `path` or a `center` and `radius`.
A contour whose rapid passes over a part already cut also has `rapidOver`, the
ids of those parts. The toolpath also carries `warnings` that a person should
read.

`process` (in mm, mm/min and s): `kerf`, `feedRate`, `pierceDelay`,
`pierceHeight`, `cutHeight`, `safeHeight`, `leadIn` and `rapidRate` are
required, each within a fixed range. The cut height may not exceed the pierce
height, which may not exceed the safe height. The optional `clearHeight` (from
the safe height up to 100 mm) is the height for rapids over cut parts. The
optional `routeRapids` (true or false) steers those rapids around the cut
parts where it can, a kerf clear of them, and lets the planner reorder the
parts to shorten the rapids (see Routing).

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
  are the holes within a part. A part's distance is to its lower-left corner,
  plus 250 mm for each cut part the straight rapid there would pass over, so
  the planner travels up to 250 mm further to keep a rapid clear. The next
  part is chosen before the current one's outer contour is planned.
- **Tip-ups.** A part cut free can tilt up and catch the torch, so rapids avoid
  passing over cut parts:
  - An outer contour starts, and so ends, on the longest edge that faces the
    next part (or home, after the last one). The edge must be at least 4
    lead-ins and 10 mm long. The rapid then leaves the part instead of
    crossing it.
  - A rapid that still passes over a cut part gets `rapidOver`. The G-code
    marks it with a comment, and rises to `clearHeight` first when that is
    above the safe height. The SVG draws it in orange, the summary counts it
    (`rapidsOverCut`), and a warning lists the parts.
  - Rapids out of a hole start over its slug, which has dropped or tipped
    already, so slugs are not counted.
  - On the workshop sheet this takes the crossings from 5 to 1, and the rapids
    from 3 558 to 3 438 mm. The one left runs from the last gusset back past
    the middle one.
  - A one-step lookahead was tried and made every sample sheet worse. It
    judges a part by its corner, but the cut now ends on the edge facing the
    next part, so the estimate is wrong.
- **Routing (`routeRapids: true`).** A rapid that would pass over a cut part,
  or come within a kerf of one, goes around the cut parts instead.
  - **Waypoints.** The candidates are the corners of each cut part's convex
    hull grown by a lead-in plus a kerf. A round part is a true circle. The
    hull's edges are moved out by that margin and meet at mitred corners. A
    corner sharper than 90° gets extra tangents, so the corner is bevelled
    rather than mitred far out.
    - Every tangent touches the hull grown round by the margin, so the
      polygon they bound contains it. Outside it, a path keeps the margin.
    - A round part, or a hull with more corners than its budget, gets evenly
      spaced tangents instead. The budget is 16 per part, less when many
      parts are cut, and 256 nodes in all. At 4 tangents it is the part's
      grown bounds, which was the old rule.
    - A waypoint must lie on the sheet and a kerf clear of every cut part.
  - **Shortest way.** Dijkstra runs over the visibility graph of those
    corners, testing each leg only when it is reached. Among polygonal
    obstacles, the shortest path through their vertices is the Euclidean
    shortest path (Lozano-Pérez and Wesley 1979; de Berg et al.,
    *Computational Geometry*, ch. 15). Here the obstacles are the grown
    hulls, an approximation of the part grown round.
  - **Clearance.** Every leg keeps at least one kerf from every cut part's
    outline, not merely off it. Before, a leg only had to not cross an
    outline, so it could run along a cut edge, or leave a round part at a
    tangent, at almost no distance.
    - One exception: the first leg starts on the kerf path of the part just
      cut, half a kerf from its outline. That leg must not cross the part,
      and must be a kerf clear of it once it is a kerf from its start.
    - So it can leave square, one more waypoint lies straight out along that
      part's lead-in, a margin from its start.
  - **Output.** The waypoints are stored in `rapidVia`. The G-code moves
    through them, the SVG draws the route, and the summary counts it in
    `rapidsRouted`. Where no way round exists on the sheet, a rapid over a
    part is lifted as before. A rapid that only comes near a part stays
    direct.
  - **Order.** With routing on, the sheet is planned in full in up to three
    orders, and the one with the least rapid travel is kept (the first, on a
    tie):
    1. nearest-first with the crossing penalty, as without routing;
    2. nearest-first by routed length: the way round cut parts where the
       straight rapid to a part's corner passes over one. Straight distance
       is a lower bound, so a part is routed to only while it could still
       beat the best so far;
    3. the better of those two, improved by a 2-opt pass over the parts'
       centres (Croes 1958; at most 50 rounds). A run holding an island and
       its host is never reversed, so an island is still cut first.

    So routing never chooses an order with more travel than the penalty
    order. Without routing, the plan is byte-identical to before.

Measured with routing on, against `fb60914` (the bounding-box router).
Rapid travel is in mm. "Tight legs" are rapid legs within a kerf of a cut
part (outside the exempt start), checked independently:

| sheet | parts | before | after | tight legs before → after |
| --- | ---: | ---: | ---: | ---: |
| workshop (`examples/cnc-plasma-workshop`) | 12 | 3 483.5 | 3 381.2 | 3 → 0 |
| README figure (nest in holes) | 21 | 4 107.0 | 3 990.4 | 8 → 0 |
| 40 gussets, 1 250 × 1 250 | 40 | 5 751.1 | 4 681.6 | 0 → 0 |
| plates, discs, L-brackets, tabs | 24 | 5 858.1 | 4 476.2 | 8 → 0 |
| rings, washers, bars | 24 | 6 405.0 | 4 283.9 | 14 → 0 |
| frames, keys, triangles | 26 | 3 844.5 | 3 654.9 | 8 → 0 |
| worst case: 64 parts, 16 crossings | 64 | 8 037.7 | 7 458.8 | 18 → 0 |

On the workshop sheet, 2-opt takes the gussets right to left, so the rapid
over gusset-2 is gone. One rapid remains routed, a 5.5 mm step out from a
slat just cut.

Planning time is the median of 21 runs on Node 22. The worst case is mostly
the crossing tests of the penalty order. Those are now made once per
candidate per step, not once per sort comparison, with the same result.

| sheet | without routing, before → after | with routing, before → after |
| --- | ---: | ---: |
| workshop | 1.0 → 0.9 ms | 1.2 → 3.9 ms |
| README figure | 1.7 → 1.2 ms | 2.9 → 15 ms |
| worst case, 64 parts | 128 → 26 ms | 298 → 134 ms |

Tried and rejected, measured on the same sheets:

- **Hulls with the old crossing-only rule** (step 1 alone). It never made a
  sheet worse (rings 6 405 → 6 077 mm, plates 5 858 → 5 658 mm). But legs
  came as close as 0.01 mm to cut parts, so it is kept only together with
  the clearance rule. That rule costs 0 to 59 mm a sheet.
- **Routed length alone as the order cost.** Rings went from 6 136 to
  5 325 mm and frames from 3 874 to 3 655 mm. But the worst case got 24 mm
  worse, so it is one of the orders tried, not the rule.
- **A fixed extra cost per routed rapid**, added to the routed length. Only
  91–109 mm avoided the worst-case regression. A window that narrow is fitted
  to the samples, not a rule.
- **Unpruned routed costs** (routing to every candidate at every step).
  Same plans, but 1.4 s on the worst case instead of 43 ms.
- **2-opt over the parts' lower-left corners** instead of their centres.
  31 927 mm in all with centres against 33 084 mm with corners; corners won
  only on the frames sheet, by 9 mm. Running both costs a further full plan.
- **2-opt judged by full replanning of each move.** Not tried: it would cost
  a full plan per candidate move, thousands per sheet.
- **Limit.** A layered order can avoid a crossing that none of the three
  orders avoids. An example is the strip test: a part below a full-width
  strip, one above, and the part below cut last. That rapid is lifted.

- **Envelope.** Every compensated point and pierce point must stay on the sheet.
- **Neighbours.** A lead-in may not pierce another part's material, nor come
  within the kerf of its outline. Leave more gap between parts than the
  lead-in plus the kerf.
- **Warnings.** A round hole under 1.5× the material thickness is flagged:
  plasma tapers it, so drill it instead.

## Outputs

- `toolpathGcode(tp, { dialect })`: `linuxcnc` (QtPlasmaC-style
  `M3 $0 S1`/`M5 $0`) or `grbl`. G21, G90, absolute XY, a G4 pierce
  dwell, full circles as G2/G3 with I/J, and numbers to 3 decimals. Comments
  are plain ASCII without parentheses or semicolons, so a title cannot inject
  a command. Z never goes below the cut height.
- **Arc fitting.** `toolpathGcode(tp, { arcTolerance })` replaces runs of four
  or more points that lie on one circle with G2/G3 arcs. This covers arcs
  and bulges imported from DXF. `arcTolerance` is in mm, defaults to 0.02,
  and 0 turns fitting off.
  - **Accuracy.** Every point, and every chord's sagitta, must be within the
    tolerance of the circle, so the path never moves by more than that. A
    coarse polygon stays lines.
  - **Shape of a run.** It must turn one way, by at least 5° and less than a
    full turn, with a radius up to 5 m.
  - **Closing exactly.** The centre is put on the perpendicular bisector of
    the arc's end points, so start and end radii agree up to the G-code's
    rounding (0.002 mm). That is well inside LinuxCNC's and Grbl's arc checks.
  - **Example.** A rounded DXF plate drops from 158 to 62 lines with the same
    cut. The simulator chords arcs itself, so it shows no time gain; a real
    controller does slow down on long runs of tiny segments.
- `toolpathSvg(tp)`: the sheet, the cuts (outer contours blue, holes red), lead-ins, dashed
  rapids, pierce points and the cut order. Text is escaped. A pierce-order label that would overlap an
  earlier one, as with two lead-ins a few mm apart, moves down a line.
- `toolpathSummary(tp)`: parts, pierces, cut and rapid length, the rapids over
  cut parts (`rapidsOverCut`), and a time estimate.

## In documents: the `cut-plan` fence

Markdoc documents can show a plan with a ` ```cut-plan ` fence holding
`{"profile": <ragbaz.cut-profile/1>, "process": {…}}`. It is one of the
data-only visualization profiles in `src/content/visualizations.js`, next to
` ```cad-model `.

- **Validation.** The fence is checked like every visualization: JSON only,
  bounded size, no callbacks or URLs, and no fields beyond `profile` and
  `process`.
- **Rendering.** The planner runs, and the document shows:
  - a static, allowlisted SVG of the sheet, with outlines, holes, lead-ins,
    rapids and numbered pierces;
  - a table of the cut order, with each contour's size after the kerf and
    its pierce point;
  - the totals and the planner's warnings;
  - the fence's source, as inert text.
- **What it never does.** It never emits G-code and has no interactive
  adapter. The description comes from the document's
  `visualizations.descriptions`, like any other figure.

The workshop study (`examples/cnc-plasma-workshop/cnc-plasma-workshop.md`)
uses it for the table's own parts.

## DXF in and out

`src/cam/dxf.js` (`@ragbaz/common/cam/dxf`) converts between cut profiles and
DXF, the format job shops cut from and most CAD programs export.

- `profileToDxf(profile)` writes DXF R12 in millimetres with sheet
  coordinates. Outer contours go on layer `CUT_OUTER`, holes on `CUT_HOLE`,
  and the sheet outline on `SHEET` (not to be cut). It writes closed
  polylines and circles only.
- `dxfToProfile(text, {title, material, sheet, units})` reads the file as
  untrusted data, within limits:
  - at most 8 MiB, 1 000 000 records and 20 000 entities;
  - ASCII DXF only.

  It reads only geometry: `LINE`, `ARC`, `CIRCLE`, `LWPOLYLINE` and 2D
  `POLYLINE` with bulges.
  - **Chaining.** Lines and arcs are chained end to end into closed loops.
    Ends join within 0.01 mm.
  - **Arcs.** Arcs and bulges become points within 0.02 mm of the true curve.
  - **Units.** Units come from `$INSUNITS` (mm or inches), or the `units`
    option when the file has none.
  - **Parts.** Loops are grouped by nesting. A loop inside an outline is a
    hole; a loop inside a hole starts a new part.
  - **Ignored.** Text, dimensions and the `SHEET` layer are skipped with a
    warning.
  - **Refused, with the reason.** Open contours, branching ends, block
    inserts (explode them first), splines and ellipses (convert them first),
    3D polylines and binary DXF.

  The result still goes through `validateCutProfile`. Exporting the workshop
  parts and reading them back gives the same plan: 32 pierces and 11 921 mm of
  cut.

## Islands

A part may sit inside another part's hole, nested there to save material.
The validator accepts it when the island's outline neither crosses nor
touches the hole. The planner cuts the island before the part around it, or
the island would drop with the hole's slug. It refuses an island closer to
its hole than one kerf, where the two cuts would merge. Other overlaps are
still refused.

## Checking any program

`src/cam/gcode.js` (`@ragbaz/common/cam/gcode`) checks and simulates a
G-code program on a described machine: `checkGcode(text, machine)`. It reads
any program, not only ours, so G-code written by a person, an AI or another
CAM system faces the same checks before anyone trusts it.

`machine` is `{width, height, zMin, zMax, maxFeed, rapid, accel}`, in mm,
mm/min and mm/s². Unknown fields, such as a serial port, are refused: the
module never talks to a machine.

- **Vocabulary.** G0–G3 (arcs by I/J in the XY plane), G4 P (seconds), G17,
  G20/G21, G40, G49, G64, G90, M3/M5 (with LinuxCNC's `$0`), M2/M30, F, S, N,
  and `( )` or `;` comments. Everything else is an error, not a guess:
  relative mode, offsets (G92, G53), homing (G28), R arcs, helical arcs,
  other M codes, `#` variables, `[ ]` expressions and O-word subroutines.
  Input is capped at 4 MiB, 200 000 lines and 256 characters per line.
- **Rules.** Every move stays inside the envelope, including where an arc bulges
  past its end points. There is no rapid with the torch on, and no program
  ends with the torch on. Units are set before the first move and a feed
  before the first G1–G3. A feed above the machine's maximum is an error.
  Arcs must close within 0.05 mm. A missing pierce dwell, a missing program
  end and a program that never lights the torch are warnings.
- **Simulation.** It uses a constant-acceleration planner, with
  junction-deviation cornering (0.05 mm) and forward and backward passes over
  the moves, stopping at every torch change, dwell and rapid. It reports time,
  cut length (XY travel with the torch on), rapid length (with Z moves),
  bounds and `cutAtFeedFraction`, the share of the cut run at 95 % or more of
  the programmed feed. Plasma leaves dross where it slows down, so a low
  fraction is a quality warning as well as a time one. It is a model; a real
  controller's look-ahead differs in detail.

The workshop's feed study, run on the simulated table with 1500 mm/s²
acceleration, shows the trade-off:

| Feed (mm/min) | Time | Cut at feed |
|---:|---:|---:|
| 1600 | 8 min 30 s | 99.4 % |
| 3000 | 5 min 5 s | 97.1 % |
| 5000 | 3 min 35 s | 91.7 % |
| 8000 | 2 min 48 s | 81.1 % |

## Jobs: what an approval names

`src/cam/job.js` (`@ragbaz/common/cam/job`):

- `createCamJob(toolpath, {machine, dialect})` generates the program and
  checks it on the machine, then returns `{job, gcode}`. It refuses to create a
  job whose program fails the check, so nobody is asked to approve a broken
  program. The `ragbaz.cam-job/1` record carries:
  - the SHA-256 of the exact G-code bytes;
  - the SHA-256 of the canonical toolpath;
  - the machine, the material, and the plan and check summaries.
- `verifyCamJob(job, gcode)` recomputes the hash and reruns the check on the
  job's machine, and returns reasons instead of throwing.

An approval names `job.gcode.sha256`, and the loader verifies before it runs.
So an approval does not carry over to different bytes, to a different
machine, or to a program that would now fail the check. A job carries no
credentials.

## Nesting

`nestParts(request, {gap = 10, rotate = true})` from `./cam/nest` places parts
on as many sheets as needed and returns one valid cut profile (in mm) per sheet:

```js
import { nestParts } from '@ragbaz/common/cam/nest';
const { sheets, turned, unplaced, utilization } = nestParts({
  version: 'ragbaz.cut-profile/1', title: 'Gussets', units: 'mm',
  material: { name: 'S235', thickness: 6 }, sheet: { width: 1250, height: 1250 },
  parts: [{ id: 'gusset', quantity: 40, contours: [/* … */] }],
}, { gap: 12 });
```

- Each part is validated alone first, then moved so its bounding box starts at
  the origin; any `at` in the request is ignored.
- `quantity` (1–500) makes numbered copies (`gusset-1` … `gusset-40`).
- A part turns 90° when it then lies flatter or only fits turned
  (`rotate: false` keeps every part as drawn). `turned` lists them.
- Parts are placed first-fit-decreasing on shelves, by bounding box, at most
  64 parts a sheet (the profile limit) and 50 sheets. A part that fits no
  sheet is listed in `unplaced`, not dropped silently.
- `utilization` is each sheet's share covered by part bounding boxes, a lower
  bound on how well the sheet is used.
- Smaller parts still waiting go into placed parts' holes (`fillHoles: false`
  turns this off), largest first, at the lowest, leftmost spot where their box
  keeps `gap` clear of the hole's edge and of the parts already there, as
  drawn or turned. `inHoles` lists them with their host. The planner cuts them
  before the part around them, so they don't drop with its slug. Parts inside
  holes count toward the 64, but not again toward `utilization`.
- Choose `gap` larger than the lead-in plus the kerf. The planner refuses a
  lead-in that would reach a neighbour, so a gap too small fails at planning,
  never at the torch.

It is deterministic: the same request gives the same sheets. It is not a
true-shape nester: parts do not interlock, a part in a hole is placed by its
bounding box, and nothing goes into the holes of a part that is itself in a
hole.

## Cut charts: bring your own

`src/cam/chart.js` (`@ragbaz/common/cam/chart`) reads process settings from a
`ragbaz.cut-chart/1` the person supplies. It ships no chart. Settings depend on
the torch, its consumables and the gas. A number built into a library would
read as a recommendation for torches it was never measured on.

```js
{
  version: 'ragbaz.cut-chart/1', units: 'mm',
  torch: 'the torch and consumables the rows are for',
  source: 'where the numbers come from: the manual and page, or test cuts and date',
  rows: [
    { material: 'Mild steel', amps: 45, thickness: 6, kerf: 1.5, feedRate: 1600,
      pierceDelay: 0.6, pierceHeight: 3.8, cutHeight: 1.5, arcVoltage: 125 },
  ],
}
```

Each row needs:
- material, thickness, kerf, feedRate, pierceDelay, pierceHeight and
  cutHeight, within the same limits as `validateProcess`.

`amps` and `arcVoltage` are optional. `arcVoltage` is recorded but not used
yet, because torch height control is not covered.

Two rows for the same material, current and thickness are refused. Material
names match case-insensitively, with runs of spaces treated as one.

- `processFromChart(chart, {material, thickness, amps}, base)` returns `{process, source, torch, rows, interpolated}`.
  - The chart supplies kerf, feed, pierce delay and the two heights.
  - `base` supplies the machine-side settings: safeHeight, leadIn, rapidRate and an optional clearHeight. It may not override the chart.
  - Between two rows of the same material and current, the settings are interpolated linearly by thickness.
  - Outside the charted thicknesses the request is refused, never extrapolated.
  - A material charted at several currents needs `amps`.
- `checkProcessAgainstChart(chart, query, process)` returns `{ok, findings, source}`. It names each setting outside the tolerance:
  - kerf ±0.3 mm;
  - feed ±15 %;
  - pierce delay ±50 % or 0.2 s;
  - heights ±0.5 mm (pierce) and ±0.3 mm (cut).

  A cut the chart doesn't cover is a finding, not a pass. This is the review
  step for a process an AI proposes: the person's own chart is the reference,
  and `source` says which one it was.

## Not covered

True-shape nesting, arc-aware kerf offsetting (arcs are offset as short
lines and refitted in the G-code), common-line cutting, torch height
control, bevel cutting, and
built-in cut charts (bring your own; see above). The output is a planning aid. A person checks the G-code against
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
   A process the agent proposes is compared with the person's own cut chart
   (`checkProcessAgainstChart`), and every finding is shown.
4. **Check.** `checkGcode` simulates the program on the machine, and
   `createCamJob` binds the exact bytes by SHA-256. Hand-written or
   AI-written G-code goes through the same check.
5. **Approve (opt-in, flagship).** With Ephor oversight enabled, sending a
   program to a machine becomes a *held action*. A named reviewer decides it
   in Dash (`oversight.decide`). The decision goes through the instance's own
   gateway; Dash never talks to the machine or to Ephor directly. Without the
   opt-in, a person loads the `.ngc` file by hand as usual.

### The hold and the loader's gate

`src/cam/approval.js` (`@ragbaz/common/cam/approval`) is the part of this
that is the same everywhere: what is held, and what the loader checks.

- `camHoldRequest(job)` returns the held action for a `ragbaz.cam-job/1`:
  - `action: 'cam.load'` and `riskLevel: 'high'`;
  - `arguments`, plain strings in a fixed order: the program's SHA-256, the
    toolpath's, the machine's (of its canonical JSON), the dialect, the
    material, the part and pierce counts and the number of warnings;
  - `summary`, one line for the reviewer.

  These fit an Ephor audit entry's `action` and `arguments`. The workshop
  example writes its hold to `cam/hold.json`. A job whose program failed the
  machine check gets no hold.
- `camLoadGate({job, gcode, approval, verifyApproval, isConsumed, now})` runs
  on the machine side before the program starts. It never throws, and
  returns `{ok, reasons}`. It refuses unless all of these hold:
  - `verifyCamJob` passes: the exact bytes, still passing the machine check;
  - the approval's `decision` is `approved` (not `denied` or `timeout`) for
    `cam.load`, with exactly the arguments `camHoldRequest(job)` gives;
  - it has a request id, a reviewer and a reason;
  - it was decided before its deadline, is not dated more than 5 minutes
    ahead, and is used before its deadline and within 24 hours of the
    decision (the same limit as Dash's queued commands);
  - `isConsumed(requestId)` says it has not been used;
  - `verifyApproval(approval)` returns `true`.
- **Fails closed.** Without `verifyApproval` or `isConsumed` the gate refuses,
  and an error in either counts as a refusal. `verifyApproval` belongs to the
  loader. It checks that the approval came from its own instance, for example
  a signature or the Ephor chain entry. It runs last, and only on an approval
  the gate would otherwise accept. After starting the program, the loader
  marks the request id used, so one approval loads one program once.
- **Not here:** raising the hold (the instance does that) and the machine-side
  loader itself. Both are product code, and both call these two functions.

Nothing in these modules calls a model, a network or a machine.
