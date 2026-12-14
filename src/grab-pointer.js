import { PointerMotion } from './pointer-motion.js';

export class GrabPointer {
  constructor(element, cursor, onMove, onCancel, onUnavailable) {
    this.element = element;
    this.cursor = cursor;
    this.onMove = onMove;
    this.onCancel = onCancel;
    this.onUnavailable = onUnavailable;
    this.motion = null;
    this.pending = this.locked = false;
    this.warned = false;
    document.addEventListener('mousemove', event => {
      if (!this.motion || document.pointerLockElement !== this.element) return;
      this.motion.move(event.movementX, event.movementY, innerWidth, innerHeight);
      this.draw(); this.onMove(this.motion);
    });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.element) {
        this.pending = false;
        if (!this.motion) { document.exitPointerLock(); return; }
        this.locked = true;
        document.documentElement.classList.add('pointer-grabbed');
        this.draw();
      } else {
        const wasLocked = this.locked;
        this.locked = this.pending = false;
        this.hide();
        if (wasLocked && this.motion) this.onCancel();
      }
    });
    document.addEventListener('pointerlockerror', () => this.unavailable(this.motion));
  }

  start(event, totalX = 0, totalY = 0) {
    if (this.motion) return;
    this.motion = new PointerMotion(event.clientX, event.clientY, totalX, totalY);
    this.anchorX = event.clientX - totalX; this.anchorY = event.clientY - totalY;
    if (event.pointerType && event.pointerType !== 'mouse') return;
    const motion = this.motion;
    if (!this.element.requestPointerLock) { this.unavailable(motion); return; }
    this.pending = true;
    try {
      const result = this.element.requestPointerLock();
      result?.then(() => {
        if (this.motion !== motion && document.pointerLockElement === this.element) document.exitPointerLock();
      }).catch(() => this.unavailable(motion));
    } catch { this.unavailable(motion); }
  }

  unavailable(motion) {
    if (!motion || this.motion !== motion || this.locked) return;
    this.pending = false;
    if (!this.warned) { this.warned = true; this.onUnavailable(); }
  }

  moveAbsolute(event) {
    if (!this.motion || this.locked) return;
    const x = event.clientX - this.anchorX, y = event.clientY - this.anchorY;
    this.motion.move(x - this.motion.totalX, y - this.motion.totalY, innerWidth, innerHeight);
    this.onMove(this.motion);
  }

  draw() {
    if (!this.motion) return;
    this.cursor.hidden = false;
    this.cursor.style.left = `${this.motion.x}px`; this.cursor.style.top = `${this.motion.y}px`;
  }

  hide() { this.cursor.hidden = true; document.documentElement.classList.remove('pointer-grabbed'); }

  end() {
    this.motion = null;
    this.pending = this.locked = false;
    this.hide();
    if (document.pointerLockElement === this.element) document.exitPointerLock();
  }
}
