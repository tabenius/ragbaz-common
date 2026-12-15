// The CAM playground on ragbaz.cc/packages/common/cam: edit a cut profile and
// a process, and see the planned cut, its summary, warnings and G-code. It
// runs the same modules as the library, in the browser; nothing is sent.
//
// Keyboard: presets are tabs (←/→ or h/l, Home/End); typing in a text field
// never triggers them, and Escape leaves a text field for the preset tabs.
import { planPlasmaCut, toolpathSvg, toolpathSummary, toolpathGcode } from '../src/cam/plasma.js';
import { nestParts } from '../src/cam/nest.js';
import { profile as tableParts, process as tableProcess } from '../examples/cnc-plasma-workshop/cam/parts.mjs';

const rect = (w, h) => ({ points: [[0, 0], [w, 0], [w, h], [0, h]] });
const baseProcess = { kerf: 1.5, feedRate: 1600, pierceDelay: 0.6, pierceHeight: 3.8, cutHeight: 1.5, safeHeight: 25, leadIn: 4, rapidRate: 12000 };

const nested = () => {
  const { sheets } = nestParts({
    version: 'ragbaz.cut-profile/1', title: 'Frames, a ring and tabs', units: 'mm',
    material: { name: 'S235 steel', thickness: 4 }, sheet: { width: 1000, height: 420 },
    parts: [
      { id: 'frame', quantity: 2, contours: [rect(300, 220), { points: [[40, 40], [260, 40], [260, 180], [40, 180]] }] },
      { id: 'ring', contours: [{ circle: [130, 130, 130] }, { circle: [130, 130, 100] }] },
      { id: 'tab', quantity: 10, contours: [rect(90, 50), { circle: [45, 25, 6] }] },
    ],
  }, { gap: 12 });
  return sheets[0];
};

const PRESETS = [
  {
    id: 'bracket', label: 'Bracket',
    profile: () => ({
      version: 'ragbaz.cut-profile/1', title: 'Bracket', units: 'mm',
      material: { name: 'S235 steel', thickness: 6 }, sheet: { width: 300, height: 200 },
      parts: [{ id: 'bracket', at: [20, 20], contours: [
        { points: [[0, 0], [160, 0], [160, 40], [40, 120], [0, 120]] },
        { circle: [20, 20, 6] }, { circle: [140, 20, 6] },
        { points: [[20, 50], [50, 50], [50, 90], [20, 90]] },
      ] }],
    }),
    process: () => baseProcess,
  },
  { id: 'table', label: 'Plasma table parts', profile: () => tableParts, process: () => tableProcess },
  { id: 'nested', label: 'Nested in holes', profile: nested, process: () => ({ ...baseProcess, kerf: 1.4, feedRate: 2600, pierceDelay: 0.4, safeHeight: 20, clearHeight: 40 }) },
];

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') node.textContent = v;
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false && v != null) node.setAttribute(k, String(v));
  }
  for (const c of [].concat(children)) node.append(c);
  return node;
}

function mount(root) {
  const tabs = PRESETS.map((p, i) => el('button', { type: 'button', role: 'tab', id: `preset-${p.id}`, 'aria-selected': i === 0 ? 'true' : 'false', tabindex: i === 0 ? 0 : -1, text: p.label }));
  const tablist = el('div', { role: 'tablist', 'aria-label': 'Examples' }, tabs);
  const profileBox = el('textarea', { id: 'pg-profile', spellcheck: 'false', 'aria-describedby': 'pg-errors' });
  const processBox = el('textarea', { id: 'pg-process', class: 'process', spellcheck: 'false', 'aria-describedby': 'pg-errors' });
  const route = el('input', { type: 'checkbox', id: 'pg-route' });
  const controls = el('div', { class: 'controls' }, [
    tablist,
    el('label', { for: 'pg-profile', text: 'Cut profile (ragbaz.cut-profile/1)' }), profileBox,
    el('label', { for: 'pg-process', text: 'Process (mm, mm/min, s)' }), processBox,
    el('p', { class: 'check' }, [route, el('label', { for: 'pg-route', text: 'Route rapids around cut parts (routeRapids)' })]),
  ]);
  const figure = el('figure', { class: 'figure', 'aria-live': 'polite' });
  const errors = el('p', { id: 'pg-errors', class: 'errors', role: 'alert' });
  const facts = el('dl');
  const warnings = el('ul', { class: 'warnings' });
  const gcode = el('pre', { class: 'gcode' }, [el('code')]);
  const download = el('button', { type: 'button', class: 'download', text: 'Download G-code (.ngc)' });
  const result = el('div', { class: 'result' }, [figure, errors, facts, warnings, el('h3', { text: 'G-code (LinuxCNC)' }), gcode, download]);
  root.replaceChildren(controls, result);
  root.dataset.ready = 'true';

  let program = '', title = 'program';
  const update = () => {
    errors.textContent = '';
    try {
      const profile = JSON.parse(profileBox.value);
      const process = { ...JSON.parse(processBox.value) };
      if (route.checked) process.routeRapids = true; else delete process.routeRapids;
      const tp = planPlasmaCut(profile, process);
      const svg = new DOMParser().parseFromString(toolpathSvg(tp), 'image/svg+xml').documentElement;
      figure.replaceChildren(document.importNode(svg, true));
      const s = toolpathSummary(tp);
      const rows = [['parts', s.parts], ['pierces', s.pierces], ['cut', `${s.cutLengthMm} mm`], ['rapids', `${s.rapidLengthMm} mm`], ['rapids over cut parts', s.rapidsOverCut], ['rapids routed around', s.rapidsRouted ?? 0], ['estimated time', `${Math.floor(s.estimatedSeconds / 60)} min ${s.estimatedSeconds % 60} s`]];
      facts.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: String(v) })]));
      warnings.replaceChildren(...s.warnings.map((w) => el('li', { text: w })));
      program = toolpathGcode(tp, { dialect: 'linuxcnc' });
      title = String(profile.title || 'program');
      const lines = program.split('\n');
      gcode.firstChild.textContent = lines.slice(0, 40).join('\n') + (lines.length > 40 ? `\n… ${lines.length - 40} more lines` : '');
      download.disabled = false;
    } catch (e) {
      errors.textContent = e instanceof SyntaxError ? `Not valid JSON: ${e.message}` : e.message;
      download.disabled = true;
    }
  };
  let timer = 0;
  const soon = () => { clearTimeout(timer); timer = setTimeout(update, 250); };

  const select = (i, focus) => {
    tabs.forEach((t, k) => { t.setAttribute('aria-selected', k === i ? 'true' : 'false'); t.tabIndex = k === i ? 0 : -1; });
    if (focus) tabs[i].focus();
    const p = PRESETS[i];
    profileBox.value = JSON.stringify(p.profile(), null, 2);
    const proc = { ...p.process() };
    route.checked = Boolean(proc.routeRapids);
    delete proc.routeRapids;
    processBox.value = JSON.stringify(proc, null, 2);
    update();
  };
  tabs.forEach((t, i) => t.addEventListener('click', () => select(i, false)));
  tablist.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const n = tabs.length;
    const to = { ArrowRight: (i + 1) % n, l: (i + 1) % n, ArrowLeft: (i + n - 1) % n, h: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    select(to, true);
  });
  for (const box of [profileBox, processBox]) {
    box.addEventListener('input', soon);
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); tabs.find((t) => t.tabIndex === 0).focus(); } });
  }
  route.addEventListener('change', update);
  download.addEventListener('click', () => {
    const href = URL.createObjectURL(new Blob([program], { type: 'text/plain' }));
    const a = el('a', { href, download: `${title.replace(/[^\w.-]+/g, '-').slice(0, 60) || 'program'}.ngc` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  });
  select(0, false);
}

const root = document.getElementById('playground-root');
if (root) mount(root);
