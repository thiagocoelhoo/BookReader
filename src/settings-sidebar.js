import { closeColorPicker } from './color-picker.js';
import { storage } from './storage.js';

const KEY = 'entre-paginas:settings-sections:v1';
const fold = text => String(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export class SettingsSidebar {
  constructor(panel) {
    this.panel = panel; this.sections = [...panel.querySelectorAll('[data-settings-section]')];
    this.search = panel.querySelector('#settings-search'); this.status = panel.querySelector('#settings-search-status');
    this.states = {};
    try { const saved = JSON.parse(storage.getItem(KEY)); if (saved && typeof saved === 'object' && !Array.isArray(saved)) this.states = saved; } catch { /* Defaults remain usable. */ }
    for (const section of this.sections) {
      const id = section.dataset.settingsSection;
      if (typeof this.states[id] === 'boolean') section.open = this.states[id];
      section.addEventListener('toggle', () => {
        if (!section.open) closeColorPicker();
        if (!this.search.value.trim()) {
          this.states[id] = section.open;
          try { storage.setItem(KEY, JSON.stringify(this.states)); } catch { /* Session-only expansion. */ }
        }
      });
    }
    this.search.addEventListener('input', () => { closeColorPicker(); this.filter(); });
    panel.querySelector('#settings-expand-all').onclick = () => this.setAll(true);
    panel.querySelector('#settings-collapse-all').onclick = () => this.setAll(false);
  }
  setContext(context) {
    if (this.context && this.context !== context) this.search.value = '';
    this.context = context; this.filter();
  }
  clearSearch() { this.search.value = ''; this.filter(); }
  filter() {
    const words = fold(this.search.value).trim().split(/\s+/).filter(Boolean);
    if (words.length && !this.beforeSearch) this.beforeSearch = new Map(this.sections.map(section => [section, section.open]));
    let count = 0;
    for (const section of this.sections) {
      const inContext = (!section.dataset.settingsScope || section.dataset.settingsScope === this.context) && (!section.hasAttribute('data-settings-desktop') || Boolean(window.desktop)) && (!section.dataset.settingsFormat || section.dataset.settingsFormat === this.format);
      const text = [...section.querySelectorAll('summary, label, button, p, option')].filter(node => {
        const scope = node.closest('[data-settings-scope]')?.dataset.settingsScope;
        return !scope || scope === this.context;
      }).map(node => node.textContent).join(' ');
      const index = fold(`${section.dataset.settingsKeywords ?? ''} ${text}`);
      const match = inContext && words.every(word => index.includes(word));
      section.hidden = !match;
      if (match) { count++; if (words.length) section.open = true; }
      if (!words.length && this.beforeSearch) section.open = this.beforeSearch.get(section);
    }
    if (!words.length) this.beforeSearch = null;
    this.status.hidden = !words.length;
    this.status.textContent = count ? `${count} ${count === 1 ? 'seção encontrada' : 'seções encontradas'}` : 'Nenhuma configuração encontrada nesta tela.';
  }
  setAll(open) {
    closeColorPicker();
    for (const section of this.sections) if (!section.hidden) section.open = open;
  }
}
