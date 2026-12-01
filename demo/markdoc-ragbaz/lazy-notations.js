/** Opt-in lazy host for interactive notation adapters (playback, scrubbing).
 * Mirrors lazy-visualizations.js: nothing loads for pages without interactive
 * notation, each adapter module is imported at most once, per format family,
 * and a disposed generation never mounts late. Adapters are host modules;
 * documents cannot name a module or URL — only a fence language the renderer
 * already validated against the host's registry.
 */
const subtitles = () => import('./notation-adapters/subtitles.js');
export const NOTATION_ADAPTERS = Object.freeze({
  drums: () => import('./notation-adapters/drums.js'),
  srt: subtitles,
  vtt: subtitles,
  subtitles: subtitles,
});

export function notationTargets(root, adapters = NOTATION_ADAPTERS) {
  if (!root?.querySelectorAll) return [];
  const out = [];
  for (const marker of root.querySelectorAll('figure.notation div[data-notation]')) {
    const format = marker.dataset?.notation ?? marker.getAttribute?.('data-notation');
    if (!Object.prototype.hasOwnProperty.call(adapters, format)) continue;
    const template = marker.parentElement?.querySelector?.(`template[data-notation-spec="${format}"]`);
    out.push({ format, marker, source: template?.content?.textContent ?? template?.textContent ?? '' });
  }
  return out;
}

export function createLazyNotationHost({ adapters = NOTATION_ADAPTERS } = {}) {
  const modules = new Map(); // loader function -> promise; formats sharing a loader share a module
  const mounted = new Map(); // marker -> dispose()
  let generation = 0;
  const load = (format) => {
    const loader = adapters[format];
    if (!modules.has(loader)) modules.set(loader, Promise.resolve().then(loader).catch((error) => { modules.delete(loader); throw error; }));
    return modules.get(loader);
  };
  return {
    /** Mount adapters under `root`; resolves to the number mounted. */
    async mount(root) {
      const turn = ++generation;
      const targets = notationTargets(root, adapters).filter((t) => !mounted.has(t.marker));
      if (!targets.length) return 0;
      const loaded = await Promise.allSettled(targets.map((t) => load(t.format)));
      if (turn !== generation || !root?.isConnected) return 0;
      let count = 0;
      targets.forEach((t, i) => {
        if (root.contains && !root.contains(t.marker)) return;
        try {
          if (loaded[i].status === 'rejected') throw loaded[i].reason;
          mounted.set(t.marker, loaded[i].value.mount(t.marker, { format: t.format, source: t.source }) || (() => {}));
          count++;
        } catch {
          t.marker.textContent = `Interactive ${t.format} unavailable; static reading remains available.`;
        }
      });
      return count;
    },
    async dispose(root) {
      ++generation;
      for (const [marker, dispose] of mounted) {
        if (!root || root.contains?.(marker)) { try { dispose(); } catch { /* release remaining independent adapters */ } finally { mounted.delete(marker); } }
      }
    },
    loadedCount: () => modules.size,
  };
}
