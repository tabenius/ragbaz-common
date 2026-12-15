// Automatic nesting: place parts on as many sheets as needed.
//
//   nestParts(request, {gap, rotate}) -> {sheets, unplaced, utilization}
//
// The request has the fields of a ragbaz.cut-profile/1, but each part's `at`
// is ignored and a part may carry `quantity` (1 to 500). Parts are packed by
// their bounding boxes with first-fit-decreasing shelves: tallest first, each
// on the lowest shelf it fits on, a new shelf or a new sheet otherwise. With
// `rotate`, a part may turn 90° when that keeps its shelf low or makes it fit.
// It is deterministic and conservative (boxes, not true shapes; no parts in
// other parts' holes), so it wastes some material a person or a true-shape
// nester would use. Every sheet it returns is a valid cut profile in mm.

import { validateCutProfile, PROFILE_MAX_PARTS, PROFILE_VERSION } from './plasma.js';

const MAX_COPIES = 500;
const MAX_SHEETS = 50;

const fail = (m) => { throw new TypeError(m); };
const round = (v) => Math.round(v * 1e4) / 1e4;

/** A part's contours in mm, translated so its bounding box starts at 0,0. */
function normalisePart(request, part) {
  // Validate the part alone, in the middle of a sheet as large as the
  // contract allows, then move its bounding box to 0,0.
  const big = request.units === 'in' ? 787 : 20000;
  const single = validateCutProfile({
    version: PROFILE_VERSION, title: request.title, units: request.units, material: request.material,
    sheet: { width: big, height: big },
    parts: [{ id: part.id, at: [big / 2, big / 2], contours: part.contours }],
  }).parts[0];
  const [x0, y0, x1, y1] = single.bounds;
  const shift = (c) => (c.kind === 'circle'
    ? { circle: [round(c.center[0] - x0), round(c.center[1] - y0), round(c.radius)] }
    : { points: c.points.map(([x, y]) => [round(x - x0), round(y - y0)]) });
  return { id: part.id, contours: [shift(single.outer), ...single.holes.map(shift)], w: x1 - x0, h: y1 - y0 };
}

/** Turn contours 90° counter-clockwise inside a box of height h: (x, y) → (h − y, x). */
function rotateContours(contours, h) {
  return contours.map((c) => (c.circle
    ? { circle: [round(h - c.circle[1]), round(c.circle[0]), c.circle[2]] }
    : { points: c.points.map(([x, y]) => [round(h - y), round(x)]) }));
}

/**
 * Nest the request's parts. `gap` (mm, default 10) is kept between parts and
 * from the sheet's edges; make it larger than the lead-in plus the kerf, or the
 * planner will refuse lead-ins that reach a neighbour.
 */
export function nestParts(request, { gap = 10, rotate = true } = {}) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) fail('Nest request must be an object');
  if (!(typeof gap === 'number' && gap >= 0 && gap <= 200)) fail('Gap is between 0 and 200 mm');
  if (!Array.isArray(request.parts) || !request.parts.length) fail('Nest request needs parts');
  const scale = request.units === 'in' ? 25.4 : request.units === 'mm' ? 1 : fail('Units are mm or in');
  const W = round(request.sheet?.width * scale), H = round(request.sheet?.height * scale);
  if (!(W > 0 && H > 0)) fail('Sheet width and height are required');
  // Expand quantities into copies, each with its own id.
  const copies = [];
  let total = 0;
  for (const part of request.parts) {
    const { quantity = 1, at, ...rest } = part ?? {};
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_COPIES) fail(`Part ${part?.id}: quantity is 1 to ${MAX_COPIES}`);
    if ((total += quantity) > PROFILE_MAX_PARTS * MAX_SHEETS) fail('Too many parts to nest');
    const shape = normalisePart(request, rest);
    for (let k = 1; k <= quantity; k++) copies.push({ ...shape, id: quantity === 1 ? shape.id : `${shape.id}-${k}` });
  }
  // Orientation: lie flat (shorter side up) when that fits the sheet width.
  const usableW = W - 2 * gap, usableH = H - 2 * gap;
  const oriented = copies.map((p) => {
    const fitsAsIs = p.w <= usableW && p.h <= usableH;
    const fitsTurned = rotate && p.h <= usableW && p.w <= usableH;
    const turn = fitsTurned && (!fitsAsIs || p.h > p.w + 1e-9);
    return turn ? { ...p, contours: rotateContours(p.contours, p.h), w: p.h, h: p.w, turned: true } : { ...p, turned: false };
  });
  const unplaced = oriented.filter((p) => !(p.w <= usableW && p.h <= usableH)).map((p) => p.id);
  const queue = oriented.filter((p) => p.w <= usableW && p.h <= usableH)
    .sort((a, b) => b.h - a.h || b.w - a.w || (a.id < b.id ? -1 : 1));
  const sheets = [];
  for (const p of queue) {
    let placed = false;
    for (const sheet of sheets) {
      // A cut profile holds at most PROFILE_MAX_PARTS parts; a full sheet
      // takes no more, however much room it has left.
      if (sheet.parts.length >= PROFILE_MAX_PARTS) continue;
      for (const shelf of sheet.shelves) {
        if (p.h <= shelf.h + 1e-9 && shelf.x + p.w <= W - gap + 1e-9) {
          sheet.parts.push({ id: p.id, at: [round(shelf.x), round(shelf.y)], contours: p.contours, turned: p.turned });
          shelf.x += p.w + gap;
          placed = true;
          break;
        }
      }
      if (placed) break;
      const top = sheet.shelves.length ? sheet.shelves.at(-1).y + sheet.shelves.at(-1).h + gap : gap;
      if (top + p.h <= H - gap + 1e-9) {
        sheet.shelves.push({ y: top, h: p.h, x: gap + p.w + gap });
        sheet.parts.push({ id: p.id, at: [round(gap), round(top)], contours: p.contours, turned: p.turned });
        placed = true;
        break;
      }
    }
    if (!placed) {
      if (sheets.length >= MAX_SHEETS) { unplaced.push(p.id); continue; }
      sheets.push({ shelves: [{ y: gap, h: p.h, x: gap + p.w + gap }], parts: [{ id: p.id, at: [round(gap), round(gap)], contours: p.contours, turned: p.turned }] });
    }
  }
  const out = sheets.map((s, k) => {
    const profile = {
      version: PROFILE_VERSION,
      title: sheets.length === 1 ? request.title : `${request.title}, sheet ${k + 1} of ${sheets.length}`,
      units: 'mm',
      material: { name: request.material?.name, thickness: round(request.material?.thickness * scale) },
      sheet: { width: W, height: H },
      parts: s.parts.map(({ id, at, contours }) => ({ id, at, contours })),
    };
    validateCutProfile(profile);
    return { profile, turned: s.parts.filter((p) => p.turned).map((p) => p.id) };
  });
  const area = (p) => oriented.find((o) => o.id === p.id);
  const utilization = out.map(({ profile }) => Math.round((profile.parts.reduce((a, p) => a + area(p).w * area(p).h, 0) / (W * H)) * 1000) / 1000);
  // utilization: the share of each sheet covered by placed parts' bounding boxes.
  return { sheets: out.map((s) => s.profile), turned: out.flatMap((s) => s.turned), unplaced, utilization };
}
