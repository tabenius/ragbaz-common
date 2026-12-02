import { copyText } from './dom.js';

/** Progressive enhancement for terminal command fields rendered by the product card. */
export function bindProductCopy(root) {
  const buttons = Array.from(root.querySelectorAll('button[data-product-copy]'));
  const listeners = buttons.map(button => {
    button.hidden = false;
    async function copy() {
      const field = button.closest('.ragbaz-terminal-command');
      const command = field?.querySelector('code');
      const status = field?.querySelector('[role="status"]');
      if (!command || !status) return;
      const result = await copyText(command.textContent || '');
      status.textContent = result.ok ? 'Copied' : 'Clipboard unavailable. Select the command to copy it.';
    }
    button.addEventListener('click', copy);
    return () => { button.removeEventListener('click', copy); button.hidden = true; };
  });
  return () => listeners.forEach(unbind => unbind());
}
