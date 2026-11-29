// Comic-strip script rendered as panels:
//   > Caption box text
//   [Scene direction]
//   Name: spoken line
//   Name: (thought line)
//   ---                      (next panel)
// Speakers alternate sides in order of first appearance. Text only — no
// images are fetched or embedded.
import { el, fail, caption } from './tree.js';

const COLUMNS = { 1: 'one', 2: 'two', 3: 'three', 4: 'four' };

export const plugin = Object.freeze({
  id: 'comic',
  version: '1',
  formats: ['comic'],
  attributes: { comic: ['columns', 'caption'] },
  render(format, body, attrs) {
    const panels = String(body).split(/^\s*---\s*$/m).map((p) => p.trim()).filter(Boolean);
    if (!panels.length) fail('empty comic');
    if (panels.length > 48) fail('more than 48 panels');
    const columns = Number(attrs.columns || Math.min(3, panels.length));
    if (!COLUMNS[columns]) fail('@columns must be 1–4');
    const speakers = [];
    const tree = panels.map((panel, index) => {
      const children = [el('span', { class: 'panel-number' }, [String(index + 1)])];
      for (const raw of panel.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        if (line.length > 600) fail('panel line exceeds 600 characters');
        let m;
        if ((m = /^>\s*(.*)$/.exec(line))) children.push(el('p', { class: 'caption-box' }, [m[1]]));
        else if ((m = /^\[(.*)\]$/.exec(line))) children.push(el('p', { class: 'scene' }, [m[1]]));
        else if ((m = /^([^:]{1,24}):\s*(.*)$/.exec(line))) {
          let who = speakers.indexOf(m[1]);
          if (who < 0) who = speakers.push(m[1]) - 1;
          const thought = /^\(.*\)$/.test(m[2]);
          children.push(el('p', { class: `balloon ${who % 2 ? 'right' : 'left'}${thought ? ' thought' : ''}` }, [
            el('strong', { class: 'speaker' }, [m[1]]), ' ', thought ? m[2].slice(1, -1) : m[2],
          ]));
        } else children.push(el('p', { class: 'scene' }, [line]));
      }
      return el('div', { class: 'panel' }, children);
    });
    return el('figure', {}, [el('div', { class: `comic-strip columns ${COLUMNS[columns]}` }, tree), caption(attrs.caption)]);
  },
});
export default plugin;
