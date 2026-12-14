export function initDesktopChrome() {
  const desktop = window.desktop;
  if (!desktop?.windowAction || !desktop.windowState) return;
  const root = document.documentElement, titlebar = document.querySelector('#window-titlebar');
  root.classList.add('desktop-shell'); titlebar.hidden = false;
  for (const action of ['minimize', 'maximize', 'close', 'menu']) {
    document.querySelector(`#window-${action}`).onclick = () => { void desktop.windowAction(action).catch(() => {}); };
  }
  const apply = state => {
    const changedHeight = root.classList.contains('window-fullscreen') !== state.fullscreen;
    root.classList.toggle('window-expanded', state.maximized || state.fullscreen);
    root.classList.toggle('window-fullscreen', state.fullscreen);
    root.classList.toggle('window-unfocused', !state.focused);
    const maximize = document.querySelector('#window-maximize'), restore = state.maximized || state.fullscreen;
    maximize.title = restore ? 'Restaurar' : 'Maximizar'; maximize.setAttribute('aria-label', `${maximize.title} janela`);
    maximize.querySelector('svg').innerHTML = restore ? '<path d="M5.5 5.5v-3h8v8h-3"/><rect x="2.5" y="5.5" width="8" height="8"/>' : '<rect x="3.5" y="3.5" width="9" height="9"/>';
    if (changedHeight) requestAnimationFrame(() => dispatchEvent(new Event('resize')));
  };
  desktop.onWindowState(apply); void desktop.windowState().then(apply).catch(() => {});
  const updateTitle = () => { document.querySelector('#window-title').textContent = document.title || 'BookReader'; };
  new MutationObserver(updateTitle).observe(document.querySelector('title'), { childList: true, subtree: true, characterData: true });
  updateTitle();
}
