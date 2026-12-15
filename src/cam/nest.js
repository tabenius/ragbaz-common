// Automatic nesting: place parts on as many sheets as needed.
//
//   nestParts(request, {gap, rotate, fillHoles}) -> {sheets, turned, unplaced, utilization, inHoles}
//
// The request has the fields of a ragbaz.cut-profile/1, but each part's `at`
// is ignored and a part may carry `quantity` (1 to 500). Parts are packed by
// their bounding boxes with first-fit-decreasing shelves: tallest first, each
// on the lowest shelf it fits on, a new shelf or a new sheet otherwise. With
// `rotate`, a part may turn 90° when that keeps its shelf low or makes it fit.
// With `fillHoles` (the default), smaller parts still waiting go into each
// placed part's holes, their boxes `gap` clear of the hole's edge and of each
// other; the planner cuts them before the part around them. It is
// deterministic and conservative (boxes, not true shapes; no parts in the
// holes of parts that are themselves in holes), so it wastes some material a
// person or a true-shape nester would use. Every sheet it returns is a valid
// cut profile in mm.
//
// Guide and examples: https://ragbaz.cc/packages/common/cam/nest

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

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function segmentsCross(p1, p2, p3, p4) {
  const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)) && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0;
}
function insidePolygon([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Whether a box (x0, y0, x1, y1) lies inside a hole contour, with no edge of the hole crossing it. */
function boxInHole([x0, y0, x1, y1], hole) {
  // A box may touch the hole's edge: test its corners a hair inside.
  const e = 1e-6;
  const corners = [[x0 + e, y0 + e], [x1 - e, y0 + e], [x1 - e, y1 - e], [x0 + e, y1 - e]];
  if (hole.circle) {
    const [cx, cy, r] = hole.circle;
    return corners.every(([x, y]) => Math.hypot(x - cx, y - cy) <= r); // a circle is convex
  }
  const poly = hole.points;
  if (!corners.every((c) => insidePolygon(c, poly))) return false;
  for (let i = 0; i < poly.length; i++) {
    const [a, b] = [poly[i], poly[(i + 1) % poly.length]];
    for (let k = 0; k < 4; k++) if (segmentsCross(a, b, corners[k], corners[(k + 1) % 4])) return false;
  }
  return true;
}

const HOLE_SPOTS = 4000; // positions tried per part and hole, to bound the search

/**
 * The first spot, scanning the hole's box bottom-up and left to right in
 * steps of half the gap (at least 1 mm), where a part (as drawn, or turned)
 * fits with `gap` all round and clear of the islands already there.
 */
function holeSpot(hole, forms, islands, gap) {
  const pts = hole.circle
    ? [[hole.circle[0] - hole.circle[2], hole.circle[1] - hole.circle[2]], [hole.circle[0] + hole.circle[2], hole.circle[1] + hole.circle[2]]]
    : hole.points;
  const hx0 = Math.min(...pts.map((p) => p[0])), hy0 = Math.min(...pts.map((p) => p[1]));
  const hx1 = Math.max(...pts.map((p) => p[0])), hy1 = Math.max(...pts.map((p) => p[1]));
  const step = Math.max(1, gap / 2);
  const fits = (form, x, y) => {
    const grown = [x - gap, y - gap, x + form.w + gap, y + form.h + gap];
    return boxInHole(grown, hole) && !islands.some(([a0, b0, a1, b1]) => grown[0] < a1 && a0 < grown[2] && grown[1] < b1 && b0 < grown[3]);
  };
  for (const form of forms) {
    if (form.w + 2 * gap > hx1 - hx0 || form.h + 2 * gap > hy1 - hy0) continue;
    let tries = 0;
    for (let y = hy0 + gap; y + form.h + gap <= hy1 + 1e-9 && tries < HOLE_SPOTS; y += step) {
      for (let x = hx0 + gap; x + form.w + gap <= hx1 + 1e-9 && tries < HOLE_SPOTS; x += step, tries++) {
        if (fits(form, x, y)) return { form, x: round(x), y: round(y) };
      }
    }
    // The grid can step over the one spot that fits, as in a round hole only
    // just large enough: try the middle of the hole too.
    const x = (hx0 + hx1 - form.w) / 2, y = (hy0 + hy1 - form.h) / 2;
    if (fits(form, x, y)) return { form, x: round(x), y: round(y) };
  }
  return null;
}

/**
 * Nest the request's parts. `gap` (mm, default 10) is kept between parts and
 * from the sheet's edges; make it larger than the lead-in plus the kerf, or the
 * planner will refuse lead-ins that reach a neighbour.
 */
export function nestParts(request, { gap = 10, rotate = true, fillHoles = true } = {}) {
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
    const drawn = { contours: p.contours, w: p.w, h: p.h, turned: false };
    const turned = { contours: rotateContours(p.contours, p.h), w: p.h, h: p.w, turned: true };
    const forms = rotate ? [drawn, turned] : [drawn];
    return turn ? { ...p, ...turned, forms } : { ...p, ...drawn, forms };
  });
  const unplaced = oriented.filter((p) => !(p.w <= usableW && p.h <= usableH)).map((p) => p.id);
  const queue = oriented.filter((p) => p.w <= usableW && p.h <= usableH)
    .sort((a, b) => b.h - a.h || b.w - a.w || (a.id < b.id ? -1 : 1));
  const sheets = [];
  const inHoles = [];
  const done = new Set();
  const put = (sheet, p, at) => {
    sheet.parts.push({ id: p.id, at: [round(at[0]), round(at[1])], contours: p.contours, turned: p.turned });
    done.add(p.id);
    if (fillHoles) fillHolesOf(sheet, p, at);
  };
  // Smaller parts that wait in the queue may go into a placed part's holes:
  // the planner cuts such an island before the hole around it.
  const fillHolesOf = (sheet, host, at) => {
    for (const hole of host.contours.slice(1)) {
      const islands = [];
      const candidates = queue.filter((q) => !done.has(q.id) && q !== host)
        .sort((a, b) => b.w * b.h - a.w * a.h || (a.id < b.id ? -1 : 1));
      for (const q of candidates) {
        if (sheet.parts.length >= PROFILE_MAX_PARTS) return;
        const spot = holeSpot(hole, q.forms, islands, gap);
        if (!spot) continue;
        const { form, x, y } = spot;
        islands.push([x, y, x + form.w, y + form.h]);
        sheet.parts.push({ id: q.id, at: [round(at[0] + x), round(at[1] + y)], contours: form.contours, turned: form.turned });
        done.add(q.id);
        inHoles.push({ id: q.id, host: host.id });
      }
    }
  };
  for (const p of queue) {
    if (done.has(p.id)) continue;
    let placed = false;
    for (const sheet of sheets) {
      // A cut profile holds at most PROFILE_MAX_PARTS parts; a full sheet
      // takes no more, however much room it has left.
      if (sheet.parts.length >= PROFILE_MAX_PARTS) continue;
      for (const shelf of sheet.shelves) {
        if (p.h <= shelf.h + 1e-9 && shelf.x + p.w <= W - gap + 1e-9) {
          const x = shelf.x;
          shelf.x += p.w + gap;
          put(sheet, p, [x, shelf.y]);
          placed = true;
          break;
        }
      }
      if (placed) break;
      const top = sheet.shelves.length ? sheet.shelves.at(-1).y + sheet.shelves.at(-1).h + gap : gap;
      if (top + p.h <= H - gap + 1e-9) {
        sheet.shelves.push({ y: top, h: p.h, x: gap + p.w + gap });
        put(sheet, p, [gap, top]);
        placed = true;
        break;
      }
    }
    if (!placed) {
      if (sheets.length >= MAX_SHEETS) { unplaced.push(p.id); continue; }
      const sheet = { shelves: [{ y: gap, h: p.h, x: gap + p.w + gap }], parts: [] };
      sheets.push(sheet);
      put(sheet, p, [gap, gap]);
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
  // utilization: the share of each sheet covered by placed parts' bounding
  // boxes. Parts in holes sit inside their host's box and are not counted twice.
  const island = new Set(inHoles.map((h) => h.id));
  const area = (p) => { const o = oriented.find((q) => q.id === p.id); return o.w * o.h; };
  const utilization = out.map(({ profile }) => Math.round((profile.parts.reduce((a, p) => a + (island.has(p.id) ? 0 : area(p)), 0) / (W * H)) * 1000) / 1000);
  inHoles.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { sheets: out.map((s) => s.profile), turned: out.flatMap((s) => s.turned), unplaced, utilization, inHoles };
}
