// 文字列は必ずテキストノードにする（HTMLとして解釈させない）
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  // select は選択肢を入れた後でないと値を設定できない
  if (tag === 'select' && props?.value !== undefined) el.value = props.value;
  return el;
}

export const btn = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', cls, onclick, ...extra }, label);
export const link = (label, href, cls = 'btn') => h('a', { href, cls }, label);
export const field = (label, control, hint) => h('label', { cls: 'field' }, h('span', {}, label), hint && h('p', { cls: 'sub' }, hint), control);
export const select = (map, value, onchange) =>
  h('select', { value, onchange: (e) => onchange(e.target.value) }, Object.entries(map).map(([v, t]) => h('option', { value: v }, t)));
export const bullets = (items) => h('ul', {}, items.map((t) => h('li', {}, t)));

let timer;
export function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  // モーダル表示中は、前面に出すためダイアログの中へ移す
  (document.querySelector('dialog[open]') ?? document.body).append(el);
  clearTimeout(timer);
  timer = setTimeout(() => { el.textContent = ''; }, 3500);
}
