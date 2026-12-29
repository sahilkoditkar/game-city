// Tiny DOM builder.
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), e = document.createElement(name || 'div');
  if (cls.length) e.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props.nodeType || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const k in props || {}) {
    const v = props[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'class') e.className += (e.className ? ' ' : '') + v;
    else if (k === 'style') e.style.cssText = v;
    else if (k in e && k !== 'list' && k !== 'width' && k !== 'height') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  add(e, kids);
  return e;
}
function add(e, kids) { for (const k of kids) { if (k === null || k === undefined || k === false) continue; if (Array.isArray(k)) add(e, k); else e.append(k.nodeType ? k : String(k)); } }
export const put = (e, ...kids) => { e.replaceChildren(); add(e, kids); return e; };
/** Set text only when it changed, to keep layout quiet. */
export const text = (e, s) => { s = String(s); if (e._t !== s) { e._t = s; e.textContent = s; } };
export const flag = (e, c, on) => { on = !!on; const k = '_f' + c; if (e[k] !== on) { e[k] = on; e.classList.toggle(c, on); } };
export const css = (e, k, v) => { const q = '_c' + k; if (e[q] !== v) { e[q] = v; e.style.setProperty(k, v); } };
