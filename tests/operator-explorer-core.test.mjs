import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BUILTINS } from '../src/skins.js';

// TH-3 / D6: explorer's look is derived from the shared model. The operator-views
// widget theme (src/widgets/operator-theme.css) and the ragbaz.skin.v1 built-in
// `explorer` (src/skins.js) must agree on the six core colours, so there is one
// source of truth for them. The operator theme keeps its own richer semantic
// tokens (raised, good, danger, grid, …) — those are not part of the six-key
// skin palette (D5), so they are deliberately not asserted here.
test('operator-theme explorer core colours match the shared skin built-in', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/widgets/operator-theme.css', import.meta.url)), 'utf8');
  const block = css.match(/\[data-ragbaz-theme="explorer"\]\s*\{([^}]*)\}/);
  assert.ok(block, 'the explorer block is present');
  const read = (name) => {
    const m = block[1].match(new RegExp(`--ragbaz-theme-${name}:\\s*(#[0-9a-fA-F]{3,8})`));
    assert.ok(m, `--ragbaz-theme-${name} is set`);
    return m[1].toLowerCase();
  };
  const explorer = BUILTINS.find((s) => s.id === 'explorer');
  assert.ok(explorer, 'the shared catalogue has an explorer built-in');
  // operator token -> skin palette key (ink is the skin's fg).
  assert.equal(read('bg'), explorer.palette.bg);
  assert.equal(read('surface'), explorer.palette.surface);
  assert.equal(read('ink'), explorer.palette.fg);
  assert.equal(read('muted'), explorer.palette.muted);
  assert.equal(read('edge'), explorer.palette.edge);
  assert.equal(read('accent'), explorer.palette.accent);
});
