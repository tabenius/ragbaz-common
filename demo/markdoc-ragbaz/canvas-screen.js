export function canvasScreen(root, button, surface, alwaysHide = false) {
  const doc = root.ownerDocument
  const events = new AbortController()
  let timer, native = false, disposed = false
  const active = () => root.classList.contains('ic-full')
  function reveal() {
    clearTimeout(timer)
    root.classList.remove('ic-idle')
    if (alwaysHide || active()) timer = setTimeout(() => {
      if (!disposed) root.classList.add('ic-idle')
    }, 2400)
  }
  function display(on) {
    if (disposed) return
    root.classList.toggle('ic-full', on)
    button.setAttribute('aria-pressed', String(on))
    button.querySelector('span').textContent = on ? 'Exit' : 'Fullscreen'
    reveal()
    surface()?.focus({preventScroll:true})
  }
  async function toggle() {
    if (active()) {
      if (doc.fullscreenElement === root) {
        try { await doc.exitFullscreen() } catch { return }
      }
      native = false
      display(false)
    } else {
      display(true)
      try {
        if (doc.fullscreenEnabled && root.requestFullscreen) await root.requestFullscreen()
      } catch { /* CSS focus mode remains available in restricted embeds. */ }
    }
  }
  const listen = (target, type, fn) => target.addEventListener(type, fn, {signal:events.signal})
  listen(button, 'click', toggle)
  listen(doc, 'fullscreenchange', () => {
    if (doc.fullscreenElement === root) {
      native = true
      if (!active()) void doc.exitFullscreen().catch(()=>{})
      else surface()?.focus({preventScroll:true})
    } else if (native) {
      native = false
      display(false)
    }
  })
  for (const type of ['pointermove','pointerdown','pointerenter','focusin']) listen(root,type,reveal)
  listen(root,'keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    reveal()
    if (e.target.closest('input,textarea,select,[contenteditable=true]')) return
    if (e.key.toLowerCase() === 'f' || (e.key === 'Escape' && active())) {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) void toggle()
    }
  })
  reveal()
  return () => {
    disposed = true
    clearTimeout(timer)
    events.abort()
    if (doc.fullscreenElement === root) void doc.exitFullscreen().catch(()=>{})
    root.classList.remove('ic-full','ic-idle')
  }
}

export const screenCSS = `.ic-full{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;z-index:2147483646;overflow:hidden;background:var(--background,Canvas);color:var(--foreground,CanvasText)}
.ic-full .ic-surface{width:100%!important;height:100%!important;max-height:none!important;min-height:0!important}
.ic-full>.ic-top,.ic-full>.ic-bottom{position:absolute;inset-inline:0;z-index:2;background:var(--surface,Canvas);max-height:42%;overflow:auto;margin:0;padding:8px 2%}
.ic-full>.ic-top{top:0}
.ic-full>.ic-bottom{bottom:0}
.ic-top,.ic-bottom{transition:opacity .18s ease}
.ic-idle>.ic-top:not(:hover):not(:focus-within),.ic-idle>.ic-bottom:not(:hover):not(:focus-within){opacity:0;pointer-events:none}
@media (hover:none){.ic-idle>.ic-top:not(:focus-within),.ic-idle>.ic-bottom:not(:focus-within){opacity:0;pointer-events:none}}
@media (prefers-reduced-motion:reduce){.ic-top,.ic-bottom{transition:none}}
`
