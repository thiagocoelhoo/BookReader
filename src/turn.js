import { clamp, smooth } from './physics.js';
import { shouldCompleteTurn } from './flick.js';

// One continuous turn, whether driven by the pointer or by an automatic settle.
export class PageTurn {
  constructor(index, direction, dragging = false, reducedMotion = false) {
    this.index = index;
    this.direction = direction;
    this.bendDirection = direction;
    this.dragging = dragging;
    this.reducedMotion = reducedMotion;
    this.amount = 0;
    this.from = 0;
    this.target = 1;
    this.time = 0;
    this.duration = reducedMotion ? .18 : 2.1;
  }

  drag(amount) { if (this.dragging) this.amount = clamp(amount, 0, 1); }

  release(commit, velocity = 0) {
    if (!this.dragging) return;
    this.dragging = false;
    this.from = this.amount;
    this.target = (commit ?? shouldCompleteTurn(this.amount, velocity)) ? 1 : 0;
    this.time = 0;
    this.duration = this.reducedMotion ? .12 : .4 + Math.abs(this.target - this.from) * 1.4;
    const distance = this.target - this.from;
    if (!this.reducedMotion && velocity * distance > 0 && Math.abs(velocity) > .85) this.duration = Math.max(.25, Math.min(this.duration, Math.abs(distance / velocity) * 1.3 + .1));
    this.tangent = velocity * distance > 0 ? Math.sign(distance) * Math.min(Math.abs(velocity * this.duration), 3 * Math.abs(distance)) : 0;
  }

  retarget(direction) {
    const progress = this.progress;
    this.direction = direction;
    this.amount = direction > 0 ? progress : 1 - progress;
    this.from = this.amount;
    this.target = 1;
    this.time = 0;
    this.tangent = 0;
    this.duration = this.reducedMotion ? .18 : Math.max(.35, 2.1 * (1 - this.amount));
  }

  advance(dt) {
    if (this.dragging) return false;
    this.bendDirection += (this.direction - this.bendDirection) * (1 - Math.exp(-12 * dt));
    this.time = Math.min(this.duration, this.time + dt);
    const t = this.time / this.duration;
    this.amount = this.from + (this.target - this.from) * smooth(t) + (this.tangent ?? 0) * (t * t * t - 2 * t * t + t);
    return this.time >= this.duration;
  }

  get progress() { return this.direction > 0 ? this.amount : 1 - this.amount; }
}
