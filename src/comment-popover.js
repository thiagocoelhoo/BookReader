export class CommentPopover {
  constructor(sceneElement) {
    this.element = document.querySelector('#comment-popover');
    this.content = document.querySelector('#comment-popover-content');
    this.sceneElement = sceneElement;
  }
  hide() {
    this.element.hidden = true; this.key = null;
    this.sceneElement.removeAttribute('aria-describedby');
  }
  show(hit, event, annotations) {
    if (!hit) { this.hide(); return false; }
    const notes = annotations.filter(item => item.page === hit.page && item.comment && item.rects.some(rect => hit.x >= rect.x - .002 && hit.x <= rect.x + rect.width + .002 && hit.y >= rect.y - .003 && hit.y <= rect.y + rect.height + .003));
    if (!notes.length) { this.hide(); return false; }
    const key = JSON.stringify(notes.map(note => [note.id, note.comment]));
    if (this.key !== key) {
      this.key = key; this.content.replaceChildren();
      for (const note of notes) {
        const text = document.createElement('p'); text.textContent = note.comment.length > 1200 ? `${note.comment.slice(0, 1200)}…` : note.comment;
        this.content.append(text);
      }
      this.element.hidden = false;
      const bounds = this.element.getBoundingClientRect(); this.width = bounds.width; this.height = bounds.height;
      this.sceneElement.setAttribute('aria-describedby', 'comment-popover');
    }
    const left = Math.max(12, Math.min(innerWidth - this.width - 12, event.clientX + 16));
    const minimumTop = 12 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--window-titlebar-height')) || 0);
    const top = Math.max(minimumTop, event.clientY + this.height + 24 > innerHeight ? event.clientY - this.height - 12 : event.clientY + 20);
    this.element.style.transform = `translate(${left}px, ${top}px)`;
    return true;
  }
}
