// Agent chess clock demo host. All rules, timing and PGN logic live in
// src/chess; this file only owns the DOM, input sources and transports.
import { createChessClock, TIME_CONTROLS } from '../../src/chess/clock.js';
import { randomAgent, greedyAgent } from '../../src/chess/agents.js';
import { tokenizePGN } from '../../src/chess/pgn.js';
import { legalMoves, toSAN, squareName, isWhite, colorOf, FILES } from '../../src/chess/engine.js';
import { createNotationRegistry } from '../../src/content/notation/index.js';
import { figurineTree } from '../../src/content/notation/chess.js';
import { createLazyNotationHost } from '../markdoc-ragbaz/lazy-notations.js';
import { connectBridge, newMatchId, PROTOCOL } from './bridge.js';
import { SAMPLE } from './sample.js';

const $ = (id) => document.getElementById(id);
const SOURCES = [['human', 'Human'], ['random', 'Random agent'], ['greedy', 'Greedy agent'], ['feed', 'Feed'], ['bridge', 'Bridge (external)']];
const GLYPH = { K: '♚︎', Q: '♛︎', R: '♜︎', B: '♝︎', N: '♞︎', P: '♟︎' };
const NAMES = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
const RITUAL_IDS = ['handshake', 'touchMove', 'seal', 'claims'];

const clock = createChessClock();
const ui = { selected: -1, cursor: 12, flip: false, feed: [], timer: null, agents: { random: randomAgent(), greedy: greedyAgent() } };
const controller = (side) => $(`ctrl-${side}`).value;
const name = (side) => $(`name-${side}`).value.trim() || (side === 'w' ? 'White' : 'Black');
const say = (text) => { $('status').textContent = text; };

// ---- setup ---------------------------------------------------------------
$('tc').innerHTML = Object.entries(TIME_CONTROLS).map(([id, t]) => `<option value="${id}">${t.base / 60000}+${t.increment / 1000} ${id.split('-')[0]}</option>`).join('') + '<option value="custom">Custom…</option>';
$('tc').value = 'blitz-5+3';
for (const side of ['w', 'b']) $(`ctrl-${side}`).innerHTML = SOURCES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
$('ctrl-w').value = 'random';
$('ctrl-b').value = 'greedy';

function configure() {
  const tc = $('tc').value === 'custom'
    ? { base: Math.max(0.25, Number($('custom-min').value) || 5) * 60000, increment: Math.max(0, Number($('custom-inc').value) || 0) * 1000 }
    : TIME_CONTROLS[$('tc').value];
  clock.configure({ ...tc, mode: $('mode').value, record: $('record').checked, players: { w: name('w'), b: name('b') }, rituals: Object.fromEntries(RITUAL_IDS.map((id) => [id, $(`r-${id}`).checked])) });
  ui.selected = -1; ui.feed = [];
  lock(false);
  say(clock.snapshot().config.record ? 'Ready. Press Start.' : 'Plain clock. Tap Black\'s face or press Space to start White\'s clock.');
  render();
}
function lock(on) {
  for (const id of ['tc', 'custom-min', 'custom-inc', 'mode', 'record', ...RITUAL_IDS.map((r) => `r-${r}`)]) $(id).disabled = on;
  $('start').disabled = on; $('pause').disabled = !on;
}

// ---- clock actions -------------------------------------------------------
function start() {
  const r = clock.start();
  if (!r.ok) return say(r.error === 'handshake: both sides must be ready' ? 'Handshake: both sides press Ready first.' : r.error);
  if (['w', 'b'].some((s) => controller(s) === 'feed')) ui.feed = tokenizePGN($('feed').value).filter((t) => t.kind === 'move').map((t) => t.value);
  lock(true); say(`${name(clock.snapshot().running)} to move.`); schedule();
}
function play(text, source) {
  const r = clock.move(text, source);
  if (!r.ok) { say(r.error); return r; }
  const s = clock.snapshot();
  say(s.over ? `Game over: ${s.over.reason}. ${s.over.result}` : `${r.san} (${source}) · ${name(s.position.turn)} to move.`);
  schedule();
  return r;
}
function schedule() {
  clearTimeout(ui.timer);
  const s = clock.snapshot();
  if (!s.started || s.paused || s.over || !s.config.record) return;
  const side = s.position.turn, kind = controller(side), pace = Math.max(0, Number($('pace').value) || 0);
  if (kind === 'random' || kind === 'greedy') {
    const think = Math.min(pace * (0.5 + Math.random()), s.remaining[side] / 12);
    ui.timer = setTimeout(() => { const now = clock.snapshot(); if (now.position.turn === side && !now.over && !now.paused) { const san = ui.agents[kind].choose(now.position); if (san) play(san, `agent:${kind}`); } }, think);
  } else if (kind === 'feed') {
    ui.timer = setTimeout(() => {
      if (clock.snapshot().position.turn !== side) return;
      const next = ui.feed.shift();
      if (!next) return say(`Feed ran out for ${name(side)}. Switch that side to another source.`);
      const r = play(next, 'feed');
      if (!r.ok) say(`Feed stopped: ${r.error}`);
    }, pace);
  } else if (kind === 'bridge') say(`${name(side)} to move — waiting for a bridge message.`);
}
function facePress(side) {
  const s = clock.snapshot();
  if (!s.config.record) {
    const r = clock.press(side, 'human');
    if (r.ok && !s.started) lock(true);
    if (!r.ok && r.error !== 'not your clock') say(r.error);
    return;
  }
  if (!s.started) return say('Press Start to begin.');
  if (s.running === side) say(controller(side) === 'human' ? 'The move log is on: make a move and the clock presses itself.' : `${name(side)} is played by ${controller(side)}.`);
}
function humanBlock() {
  const s = clock.snapshot();
  if (!s.config.record) return 'Turn on Record moves to play on the board.';
  if (!s.started) return 'Press Start first.';
  if (s.paused) return 'Paused.';
  if (s.over) return 'The game is over.';
  if (controller(s.position.turn) !== 'human') return `${name(s.position.turn)} is played by ${controller(s.position.turn)}, not by hand.`;
  return '';
}
function choose(square) {
  const why = humanBlock();
  if (why) return say(why);
  const s = clock.snapshot(), pos = s.position, piece = pos.board[square], moves = legalMoves(pos);
  const touched = s.config.rituals.touchMove && ui.selected >= 0 && moves.some((m) => m.from === ui.selected);
  if (ui.selected >= 0) {
    const m = moves.find((x) => x.from === ui.selected && x.to === square && (!x.promotion || x.promotion === $('promotion').value));
    if (m) { ui.selected = -1; play(toSAN(pos, m, moves), 'board'); return; }
    if (touched && square !== ui.selected) { say(`Touch-move: the piece on ${squareName(ui.selected)} was touched and must move.`); return; }
  }
  if (piece && colorOf(piece) === pos.turn) ui.selected = ui.selected === square && !touched ? -1 : square;
  else if (!touched) ui.selected = -1;
  renderBoard();
}

// ---- rendering -----------------------------------------------------------
const fmt = (ms) => {
  const s = Math.max(0, ms) / 1000;
  if (s < 20) return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  const t = Math.ceil(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(x).padStart(2, '0')}`;
};
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const treeHTML = (node) => (typeof node === 'string' ? esc(node) : `<${node.name}${node.attributes.class ? ` class="${esc(node.attributes.class)}"` : ''}>${node.children.map(treeHTML).join('')}</${node.name}>`);

function renderFaces(s = clock.tick()) {
  for (const side of ['w', 'b']) {
    const face = $(`face-${side}`), t = s.remaining[side];
    $(`time-${side}`).textContent = fmt(t);
    face.classList.toggle('running', s.running === side && !s.paused);
    face.classList.toggle('waiting', s.started && s.running !== side && !s.over);
    face.classList.toggle('low', s.started && t < 10000);
    face.classList.toggle('fallen', t <= 0);
  }
}
function renderMeta(s) {
  for (const side of ['w', 'b']) {
    const meta = $(`meta-${side}`);
    if (s.config.rituals.handshake && !s.started) meta.innerHTML = `<button type="button" class="ready${s.ready[side] ? ' on' : ''}" data-ready="${side}">${s.ready[side] ? 'Ready ✓' : 'Ready?'}</button>`;
    else meta.textContent = `${side === 'w' ? 'White' : 'Black'} · ${s.config.record ? SOURCES.find(([v]) => v === controller(side))[1] : 'plain clock'}`;
  }
  for (const id of ['ctrl-w', 'ctrl-b']) for (const o of $(id).options) o.disabled = !s.config.record && !['human', 'bridge'].includes(o.value);
}
function renderBoard(s = clock.snapshot()) {
  const pos = s.position, last = s.moves.at(-1);
  const moves = ui.selected >= 0 ? legalMoves(pos).filter((m) => m.from === ui.selected) : [];
  let html = '';
  for (let i = 0; i < 64; i++) {
    const row = i >> 3, col = i & 7, rank = ui.flip ? row : 7 - row, file = ui.flip ? 7 - col : col, sq = rank * 8 + file, p = pos.board[sq];
    const cls = ['square', (rank + file) % 2 ? 'light' : 'dark'];
    if (last && (last.from === sq || last.to === sq)) cls.push('last');
    if (ui.selected === sq) cls.push('selected');
    if (ui.cursor === sq) cls.push('cursor');
    if (moves.some((m) => m.to === sq)) cls.push(p ? 'capture' : 'target');
    const label = `${squareName(sq)}${p ? ` ${isWhite(p) ? 'white' : 'black'} ${NAMES[p.toUpperCase()]}` : ''}`;
    html += `<div class="${cls.join(' ')}" role="gridcell" data-square="${sq}" aria-label="${label}"${ui.cursor === sq ? ' aria-current="true"' : ''}>${p ? `<span class="piece ${isWhite(p) ? 'white' : 'black'}">${GLYPH[p.toUpperCase()]}</span>` : ''}${row === 7 ? `<span class="file">${FILES[file]}</span>` : ''}${col === 0 ? `<span class="rank">${rank + 1}</span>` : ''}</div>`;
  }
  $('board').innerHTML = html;
  $('board').style.opacity = s.config.record ? '1' : '.45';
}
function renderSheet(s = clock.snapshot()) {
  if (!s.config.record) {
    $('sheet-note').textContent = 'Move log is off: a plain clock. Each press records only the time used.';
    $('sheet').innerHTML = s.presses.length ? `<table><thead><tr><th>#</th><th>Side</th><th>Used</th><th>Left</th></tr></thead><tbody>${s.presses.map((p, i) => `<tr><td class="n">${i + 1}</td><td>${p.side === 'w' ? 'White' : 'Black'}</td><td class="clock">${fmt(p.elapsedMs)}</td><td class="clock">${fmt(p.clockMs)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">No presses yet.</p>';
    $('export').textContent = ''; $('seal').textContent = '';
    return;
  }
  $('sheet-note').textContent = 'Every move is checked against the rules before it counts.';
  const rows = [];
  for (const m of s.moves) { if (m.side === 'w' || !rows.length) rows.push({ n: m.number }); rows.at(-1)[m.side] = m; }
  const cell = (m) => (m ? `<td>${treeHTML(figurineTree(m.san))}<span class="source">${esc(m.source)}</span></td><td class="clock">${fmt(m.elapsedMs)} · ${fmt(m.clockMs)}</td>` : '<td></td><td></td>');
  $('sheet').innerHTML = rows.length
    ? `<table><thead><tr><th>#</th><th>White</th><th>used · left</th><th>Black</th><th>used · left</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="n">${r.n}</td>${cell(r.w)}${cell(r.b)}</tr>`).join('')}</tbody></table>`
    : '<p class="empty">No moves yet. By default a random agent plays White against a greedy one: press Start.</p>';
  $('sheet').scrollTop = $('sheet').scrollHeight;
  $('export').textContent = markdoc();
  $('seal').textContent = s.seal ? `sealed sha256:${s.seal.slice(0, 16)}…` : '';
  $('undo').disabled = !s.moves.length;
}
const markdoc = () => '```pgn\n' + clock.pgn() + '\n```';
function render() { const s = clock.snapshot(); renderFaces(s); renderMeta(s); renderBoard(s); renderSheet(s); }

let sealedFor = null;
clock.subscribe((s) => {
  renderMeta(s); renderBoard(s); renderSheet(s);
  if (s.over) {
    $('pause').disabled = true;
    say(`Game over: ${s.over.reason}. ${s.over.result}`);
    if (s.config.rituals.seal && s.config.record && !s.seal && sealedFor !== s.moves.length) { sealedFor = s.moves.length; clock.seal().catch(() => say('Seal unavailable in this browser.')); }
  }
});
(function frame() { renderFaces(); requestAnimationFrame(frame); })();

// ---- events --------------------------------------------------------------
$('start').addEventListener('click', start);
$('pause').addEventListener('click', () => { const r = clock.pause(); if (r.ok) { const p = clock.snapshot().paused; $('pause').textContent = p ? 'Resume' : 'Pause'; say(p ? 'Paused.' : 'Resumed.'); schedule(); } });
$('reset').addEventListener('click', () => { clearTimeout(ui.timer); $('pause').textContent = 'Pause'; clock.reset(); configure(); });
$('tc').addEventListener('change', () => { $('custom').hidden = $('tc').value !== 'custom'; configure(); });
for (const id of ['custom-min', 'custom-inc', 'mode', 'record', ...RITUAL_IDS.map((r) => `r-${r}`)]) $(id).addEventListener('change', configure);
for (const side of ['w', 'b']) {
  $(`ctrl-${side}`).addEventListener('change', () => { render(); schedule(); });
  $(`name-${side}`).addEventListener('change', () => { if (!clock.snapshot().started) configure(); });
  const face = $(`face-${side}`);
  face.addEventListener('click', (e) => {
    if (e.target.closest('input')) return;
    const ready = e.target.closest('[data-ready]');
    if (ready) { clock.ready(ready.dataset.ready); return; }
    facePress(side);
  });
  face.addEventListener('keydown', (e) => { if (!e.target.closest('input') && e.key === 'Enter') { e.preventDefault(); facePress(side); } });
}
document.addEventListener('keydown', (e) => {
  if (e.key !== ' ' || e.target.closest('input, textarea, select, button, [role=button], #board')) return;
  e.preventDefault();
  const s = clock.snapshot();
  if (!s.config.record) facePress(s.running || 'b');
});
$('board').addEventListener('click', (e) => { const sq = e.target.closest('[data-square]'); if (sq) { ui.cursor = Number(sq.dataset.square); choose(ui.cursor); } });
// Arrow keys and hjkl move the cursor (visual directions); Enter/Space select.
$('board').addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const step = { ArrowUp: [0, 1], k: [0, 1], ArrowDown: [0, -1], j: [0, -1], ArrowLeft: [-1, 0], h: [-1, 0], ArrowRight: [1, 0], l: [1, 0] }[e.key];
  if (step) {
    e.preventDefault();
    const dir = ui.flip ? -1 : 1, f = Math.min(7, Math.max(0, (ui.cursor & 7) + step[0] * dir)), r = Math.min(7, Math.max(0, (ui.cursor >> 3) + step[1] * dir));
    ui.cursor = r * 8 + f; renderBoard();
  } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(ui.cursor); }
  else if (e.key === 'Escape' && ui.selected >= 0 && !clock.snapshot().config.rituals.touchMove) { ui.selected = -1; renderBoard(); }
});
$('move-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const why = humanBlock();
  if (why) return say(why);
  const text = $('move-input').value.trim();
  if (text && play(text, 'keyboard').ok) $('move-input').value = '';
});
$('move-input').addEventListener('keydown', (e) => { if (e.key === 'Escape') e.currentTarget.blur(); });
$('flip').addEventListener('click', () => { ui.flip = !ui.flip; renderBoard(); });
$('undo').addEventListener('click', () => { const r = clock.takeBack(); say(r.ok ? `Took back ${r.san}. Resume when ready.` : r.error); if (r.ok) { $('pause').disabled = false; $('pause').textContent = 'Resume'; } });
$('resign').addEventListener('click', () => { const s = clock.snapshot(); clock.resign(s.config.record ? s.position.turn : s.running || 'w'); });
$('draw').addEventListener('click', () => clock.agreeDraw());
async function copy(text, button) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = 'Copy failed: select by hand'; }
  setTimeout(() => { button.textContent = label; }, 1400);
}
$('copy').addEventListener('click', (e) => copy(markdoc(), e.currentTarget));
$('send').addEventListener('click', () => {
  if (!clock.snapshot().moves.length) return say('There are no moves to send yet.');
  $('source').value = `# ${name('w')} vs ${name('b')}\n\n${markdoc()}\n\n${$('source').value}`;
  typeset(); $('source').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ---- bridge (opt-in demo transport; see bridge.js) -------------------------
// An embedding page is trusted only at this host-configured origin; null means
// snapshots are never posted to a parent window.
const EMBED_ORIGIN = null;
let disconnect = null;
function setBridge(on) {
  disconnect?.(); disconnect = null;
  if (!on) { $('bridge-info').textContent = 'Bridge off. No messages are sent or accepted.'; return; }
  const match = newMatchId(), channels = [];
  try { channels.push(new BroadcastChannel(`ragbaz-chess:${match}`)); } catch { /* unavailable */ }
  if (EMBED_ORIGIN && window.parent !== window) {
    let listener;
    channels.push({
      postMessage: (m) => window.parent.postMessage(m, EMBED_ORIGIN),
      addEventListener: (type, fn) => window.addEventListener(type, (listener = (e) => { if (e.source === window.parent && e.origin === EMBED_ORIGIN) fn(e); })),
      removeEventListener: (type) => window.removeEventListener(type, listener),
    });
  }
  disconnect = connectBridge(clock, { controllerOf: controller, match, channels });
  $('bridge-info').textContent = `Channel ragbaz-chess:${match} · protocol ${PROTOCOL} · match ${match}. Agents on this origin need this id.`;
}
$('bridge').addEventListener('change', (e) => setBridge(e.currentTarget.checked));
setBridge(false);

// ---- typesetter: Markdoc runtime and plugins load on first use ------------
const registry = createNotationRegistry();
const adapters = createLazyNotationHost();
let renderer = null, pending = null, generation = 0;
async function typeset() {
  const turn = ++generation;
  const paper = $('paper');
  try { localStorage.setItem('ragbaz-chess-clock-source', $('source').value); } catch { /* storage unavailable */ }
  renderer ||= import('../../src/content/markdoc-ragbaz.js');
  const { renderDocument } = await renderer;
  let result;
  try { result = await renderDocument($('source').value, { notations: registry }); }
  catch (error) { if (turn === generation) paper.textContent = `Document refused: ${error.message}`; return; }
  if (turn !== generation) return;
  await adapters.dispose(paper);
  paper.innerHTML = result.html; // renderer output: allowlisted elements and attributes only
  await adapters.mount(paper);
  $('loaded').textContent = `Markdoc runtime, plugins: ${registry.loaded().join(', ') || 'none'}; adapters: ${adapters.loadedCount()}`;
}
let saved = null;
try { saved = localStorage.getItem('ragbaz-chess-clock-source'); } catch { /* storage unavailable */ }
$('source').value = saved || SAMPLE;
$('source').addEventListener('input', () => { clearTimeout(pending); pending = setTimeout(typeset, 180); });
$('copy-source').addEventListener('click', (e) => copy($('source').value, e.currentTarget));
$('restore').addEventListener('click', () => { $('source').value = SAMPLE; typeset(); });
// Defer the renderer until the typesetter is near the viewport.
new IntersectionObserver((entries, observer) => { if (entries.some((e) => e.isIntersecting)) { observer.disconnect(); typeset(); } }, { rootMargin: '600px' }).observe($('paper'));

configure();
