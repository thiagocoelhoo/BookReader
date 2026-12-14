import { storage } from './storage.js';

const palette = ['#ffffff', '#f3ead7', '#d8d2c7', '#b6a16a', '#294336', '#242722', '#000000', '#2463ff', '#2983c0', '#3b996d', '#d8ac25', '#d65b83'];
const clamp = (value, max = 1) => Math.max(0, Math.min(max, value));
function normalize(value) {
  let text = String(value ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(text)) text = [...text].map(char => char + char).join('');
  return /^[0-9a-f]{6}$/i.test(text) ? `#${text.toLowerCase()}` : null;
}
function rgb(hex) { return [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16)); }
function toHex(values) { return `#${values.map(value => Math.round(clamp(value, 255)).toString(16).padStart(2, '0')).join('')}`; }
function hsv(hex) {
  const [r, g, b] = rgb(hex).map(value => value / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  let hue = 0;
  if (delta) hue = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { h: (hue * 60 + 360) % 360, s: max ? delta / max : 0, v: max };
}
function fromHSV({ h, s, v }) {
  const sector = h / 60, chroma = v * s, x = chroma * (1 - Math.abs(sector % 2 - 1)), m = v - chroma;
  const values = sector < 1 ? [chroma, x, 0] : sector < 2 ? [x, chroma, 0] : sector < 3 ? [0, chroma, x] : sector < 4 ? [0, x, chroma] : sector < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return toHex(values.map(value => (value + m) * 255));
}

let panel;
class ColorPanel {
  constructor() {
    this.element = document.createElement('section'); this.element.className = 'app-color-panel'; this.element.hidden = true;
    this.element.setAttribute('role', 'dialog'); this.element.setAttribute('aria-label', 'Escolher cor');
    this.element.innerHTML = `<header><span class="app-color-title"></span><button type="button" class="app-color-close" aria-label="Cancelar seleção de cor">×</button></header>
      <div class="app-color-plane" tabindex="0" role="slider" aria-label="Saturação e brilho. Use as setas para ajustar." aria-valuemin="0" aria-valuemax="100"><span class="app-color-dot"></span></div>
      <label class="app-color-hue-label">Matiz<input class="app-color-hue" type="range" min="0" max="359" step="1" aria-label="Matiz" /></label>
      <div class="app-color-fields"><label class="app-color-hex-label">HEX<input class="app-color-hex" type="text" maxlength="7" autocomplete="off" spellcheck="false" aria-label="Cor hexadecimal" /></label><label>R<input class="app-color-rgb" type="number" min="0" max="255" step="1" aria-label="Vermelho" /></label><label>G<input class="app-color-rgb" type="number" min="0" max="255" step="1" aria-label="Verde" /></label><label>B<input class="app-color-rgb" type="number" min="0" max="255" step="1" aria-label="Azul" /></label></div>
      <p class="app-color-error" role="status"></p><div class="app-color-palette" role="group" aria-label="Cores sugeridas"></div><div class="app-color-recent" role="group" aria-label="Cores recentes"></div>
      <footer><button type="button" class="app-color-cancel">Cancelar</button><button type="button" class="app-color-apply">Aplicar</button></footer>`;
    document.body.append(this.element);
    const find = selector => this.element.querySelector(selector);
    this.plane = find('.app-color-plane'); this.dot = find('.app-color-dot'); this.hue = find('.app-color-hue');
    this.hex = find('.app-color-hex'); this.channels = [...this.element.querySelectorAll('.app-color-rgb')]; this.error = find('.app-color-error');
    find('.app-color-close').onclick = find('.app-color-cancel').onclick = () => this.close(false);
    find('.app-color-apply').onclick = () => {
      const valid = normalize(this.hex.value);
      if (!valid) { this.error.textContent = 'Use uma cor no formato #RRGGBB.'; this.hex.focus(); return; }
      if (this.channels.some(input => input.value === '' || !input.validity.valid)) { this.error.textContent = 'Use valores RGB entre 0 e 255.'; return; }
      this.set(valid); this.close(true);
    };
    this.plane.onpointerdown = event => {
      if (event.button !== 0) return;
      event.preventDefault(); this.pointerId = event.pointerId; this.plane.setPointerCapture(event.pointerId); this.point(event); this.plane.focus();
    };
    this.plane.onpointermove = event => { if (event.pointerId === this.pointerId) this.point(event); };
    this.plane.onpointerup = event => { if (event.pointerId === this.pointerId) { this.point(event); this.pointerId = null; if (this.plane.hasPointerCapture(event.pointerId)) this.plane.releasePointerCapture(event.pointerId); } };
    this.plane.onpointercancel = this.plane.onlostpointercapture = () => { this.pointerId = null; };
    this.plane.onkeydown = event => {
      const step = event.shiftKey ? .1 : .01;
      if (event.code === 'ArrowLeft') this.model.s = clamp(this.model.s - step);
      else if (event.code === 'ArrowRight') this.model.s = clamp(this.model.s + step);
      else if (event.code === 'ArrowUp') this.model.v = clamp(this.model.v + step);
      else if (event.code === 'ArrowDown') this.model.v = clamp(this.model.v - step);
      else return;
      event.preventDefault(); event.stopPropagation(); this.publish();
    };
    this.hue.oninput = () => { this.model.h = Number(this.hue.value); this.publish(); };
    this.hex.oninput = () => {
      const value = normalize(this.hex.value); this.hex.setAttribute('aria-invalid', String(!value));
      if (value) { this.model = hsv(value); this.publish(this.hex); } else this.error.textContent = 'Use #RRGGBB ou #RGB.';
    };
    for (const input of this.channels) input.oninput = () => {
      if (this.channels.some(channel => channel.value === '' || !channel.validity.valid)) { this.error.textContent = 'Use valores RGB entre 0 e 255.'; return; }
      this.model = hsv(toHex(this.channels.map(channel => Number(channel.value)))); this.publish(input);
    };
    this.element.addEventListener('keydown', event => {
      if (event.code === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); event.stopPropagation(); find('.app-color-apply').click(); }
      // Picker shortcuts must never turn pages or move the camera underneath.
      event.stopPropagation();
    });
    this.swatches(find('.app-color-palette'), palette);
    document.addEventListener('pointerdown', event => { if (this.owner && !this.element.contains(event.target) && !this.owner.contains(event.target)) this.close(true, false); }, true);
    document.addEventListener('focusin', event => { if (this.owner && !this.element.contains(event.target) && !this.owner.contains(event.target)) this.close(true, false); });
    document.addEventListener('keydown', event => {
      if (this.owner && event.code === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); this.close(false); }
    }, true);
    addEventListener('resize', () => this.position());
    document.addEventListener('scroll', event => { if (!this.element.contains(event.target)) this.position(); }, true);
  }
  swatches(element, colors) {
    element.replaceChildren();
    for (const value of colors) {
      const color = normalize(value); if (!color) continue;
      const button = document.createElement('button'); button.type = 'button'; button.style.setProperty('--color', color);
      button.title = color.toUpperCase(); button.setAttribute('aria-label', `Usar ${color.toUpperCase()}`); button.onclick = () => this.set(color); element.append(button);
    }
    element.hidden = !colors.length;
  }
  open(owner) {
    if (this.owner === owner) { this.close(true); return; }
    this.close(true, false); this.owner = owner; this.initial = owner.value; this.model = hsv(owner.value);
    this.element.querySelector('.app-color-title').textContent = owner.getAttribute('aria-label') || 'Escolher cor';
    this.element.setAttribute('aria-label', `Escolher ${owner.getAttribute('aria-label') || 'cor'}`);
    owner.button.setAttribute('aria-expanded', 'true');
    let recent = [];
    try { const saved = JSON.parse(storage.getItem('livo:recent-colors')); if (Array.isArray(saved)) recent = saved.filter(color => normalize(color)).slice(0, 8); } catch { /* Suggested colors remain available. */ }
    this.swatches(this.element.querySelector('.app-color-recent'), recent);
    this.element.hidden = false; this.sync(); this.position(); this.plane.focus({ preventScroll: true });
  }
  point(event) {
    const bounds = this.plane.getBoundingClientRect();
    this.model.s = clamp((event.clientX - bounds.left) / bounds.width); this.model.v = 1 - clamp((event.clientY - bounds.top) / bounds.height); this.publish();
  }
  set(value) { const color = normalize(value); if (color) { this.model = hsv(color); this.publish(); } }
  publish(keep) {
    if (!this.owner) return;
    this.owner.value = fromHSV(this.model); this.owner.dispatchEvent(new Event('input', { bubbles: true })); this.sync(keep);
  }
  sync(keep) {
    const value = fromHSV(this.model);
    this.plane.style.setProperty('--hue', this.model.h); this.dot.style.left = `${this.model.s * 100}%`; this.dot.style.top = `${(1 - this.model.v) * 100}%`;
    this.plane.setAttribute('aria-valuenow', Math.round(this.model.s * 100)); this.plane.setAttribute('aria-valuetext', `${Math.round(this.model.s * 100)}% saturação, ${Math.round(this.model.v * 100)}% brilho`);
    this.hue.value = Math.round(this.model.h); if (keep !== this.hex) this.hex.value = value.toUpperCase();
    const values = rgb(value); this.channels.forEach((input, index) => { if (keep !== input) input.value = values[index]; });
    this.hex.setAttribute('aria-invalid', 'false'); this.error.textContent = '';
  }
  position() {
    if (!this.owner) return;
    const anchor = this.owner.getBoundingClientRect(), container = (this.owner.closest('.settings-scroll') ?? this.owner.closest('#settings-panel'))?.getBoundingClientRect();
    if (!anchor.width || (container && (anchor.bottom <= container.top || anchor.top >= container.bottom))) { this.close(true, false); return; }
    const bounds = this.element.getBoundingClientRect();
    const top = 12 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--window-titlebar-height')) || 0);
    this.element.style.left = `${Math.max(12, Math.min(innerWidth - bounds.width - 12, anchor.right - bounds.width))}px`;
    this.element.style.top = `${Math.max(top, anchor.bottom + bounds.height + 8 > innerHeight - 12 ? anchor.top - bounds.height - 8 : anchor.bottom + 8)}px`;
  }
  close(commit = true, focus = true) {
    const owner = this.owner; if (!owner) return;
    this.owner = null; this.pointerId = null; this.element.hidden = true; owner.button.setAttribute('aria-expanded', 'false');
    if (!commit && owner.value !== this.initial) { owner.value = this.initial; owner.dispatchEvent(new Event('input', { bubbles: true })); }
    if (commit) {
      owner.dispatchEvent(new Event('change', { bubbles: true }));
      try {
        const saved = JSON.parse(storage.getItem('livo:recent-colors'));
        storage.setItem('livo:recent-colors', JSON.stringify([owner.value, ...(Array.isArray(saved) ? saved : [])].filter((color, index, all) => normalize(color) && all.indexOf(color) === index).slice(0, 8)));
      } catch { /* Color selection does not require storage. */ }
    }
    if (focus) owner.focus({ preventScroll: true });
  }
}

class AppColorPicker extends HTMLElement {
  static formAssociated = true;
  static observedAttributes = ['value'];
  constructor() { super(); this.internals = this.attachInternals(); }
  connectedCallback() {
    if (this.button) return;
    this._value ??= normalize(this.getAttribute('value')) ?? '#ffffff';
    this.innerHTML = '<button type="button" class="app-color-trigger" aria-haspopup="dialog" aria-expanded="false"><span class="app-color-sample" aria-hidden="true"></span><span class="app-color-code"></span></button>';
    this.button = this.querySelector('button'); this.button.setAttribute('aria-label', this.getAttribute('aria-label') || 'Escolher cor');
    this.addEventListener('click', () => { panel ??= new ColorPanel(); panel.open(this); }); this.draw();
  }
  attributeChangedCallback(_name, _old, value) { this.value = value; }
  get value() { return this._value ?? '#ffffff'; }
  set value(value) {
    const color = normalize(value); if (!color) return;
    this._value = color; this.internals?.setFormValue(color); this.draw();
    if (panel?.owner === this && fromHSV(panel.model) !== color) { panel.model = hsv(color); panel.sync(); }
  }
  draw() { if (this.button) { this.button.style.setProperty('--color', this.value); this.querySelector('.app-color-code').textContent = this.value.toUpperCase(); } }
  focus(options) { this.button?.focus(options); }
}

customElements.define('app-color-picker', AppColorPicker);
export function closeColorPicker(commit = true) { panel?.close(commit, false); }
