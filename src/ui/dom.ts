type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, unknown> & { class?: string; style?: string | Partial<CSSStyleDeclaration>; on?: Record<string, (e: any) => void> };

/** Tiny DOM builder: h('button', { class: 'mbtn', on: { click } }, 'Text'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') { if (typeof v === 'string') el.setAttribute('style', v); else Object.assign(el.style, v); }
      else if (k === 'on') for (const [ev, fn] of Object.entries(v as Record<string, (e: Event) => void>)) el.addEventListener(ev, fn);
      else if (k === 'html') el.innerHTML = String(v);
      else if (k in el && typeof v !== 'string') (el as any)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el: Node, c: Child) {
  if (c == null || c === false) return;
  if (Array.isArray(c)) { for (const x of c) append(el, x); return; }
  el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
}

export function clear(el: HTMLElement) { while (el.firstChild) el.removeChild(el.firstChild); }

/** Segmented control. */
export function seg<T extends string | number>(options: { v: T; label: string }[], value: T, onChange: (v: T) => void) {
  const root = h('div', { class: 'seg' });
  const btns = options.map((o) => {
    const b = h('button', { class: o.v === value ? 'on' : '', on: { click: () => { btns.forEach((x) => x.classList.remove('on')); b.classList.add('on'); onChange(o.v); } } }, o.label);
    return b;
  });
  btns.forEach((b) => root.appendChild(b));
  return root;
}

/** Labeled range slider row. */
export function rangeRow(label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, onChange: (v: number) => void) {
  const out = h('span', { class: 'num' }, fmt(value));
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), class: 'range' }) as HTMLInputElement;
  input.addEventListener('input', () => { const v = parseFloat(input.value); out.textContent = fmt(v); onChange(v); });
  return h('div', { class: 'setrow' }, h('span', { class: 'label' }, label), input, out);
}

export function toggleRow(label: string, value: boolean, onChange: (v: boolean) => void, hint?: string) {
  return h('div', { class: 'setrow' }, h('span', { class: 'label' }, label, hint ? h('small', null, ` ${hint}`) : null), seg([{ v: 'off', label: 'Off' }, { v: 'on', label: 'On' }], value ? 'on' : 'off', (v) => onChange(v === 'on')));
}
