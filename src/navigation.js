import { clamp } from './physics.js';
import { PageTurn } from './turn.js';

export function stateForPage(page, count) {
  if (!Number.isInteger(page) || page < 1 || page > count) throw new RangeError(`Informe uma página entre 1 e ${count}.`);
  return page === 1 ? 0 : Math.floor((page + 1) / 2);
}

export function visiblePages(position, count) {
  if (position === 0) return [1];
  return [position > 1 ? position * 2 - 1 : null, position * 2].filter(page => page !== null && page <= count);
}

export class Navigation {
  constructor(count, reducedMotion = () => false, clock = null) {
    this.count = count;
    this.reducedMotion = reducedMotion;
    this.position = this.target = 0;
    this.turns = new Map();
    this.settled = new Uint8Array(count);
    this.settledLeft = 0;
    this.leftEdge = -1; this.rightEdge = 0;
    this.clock = clock;
    this.time = clock?.() ?? 0;
    this.holding = false;
    this.holdDirection = 0;
    this.holdNext = 0;
    this.revision = 0;
  }

  get animation() { return this.turns.values().next().value ?? null; }
  get animations() { return [...this.turns.values()]; }
  progressFor(index) { return this.turns.get(index)?.progress ?? this.settled[index]; }

  request(direction) {
    this.destination = null;
    // Sample the real event time, rather than waiting for the next frame. This
    // preserves the interval between taps even if rendering runs at a low FPS.
    if (this.clock) this.update(0);
    return this.requestAt(direction, this.clock?.() ?? this.time);
  }

  requestAt(direction, start) {
    if (this.animations.some(turn => turn.dragging)) return false;
    const next = clamp(this.target + direction, 0, this.count);
    if (next === this.target) return false;
    const index = direction > 0 ? this.target : this.target - 1;
    let turn = this.turns.get(index);
    if (turn) turn.retarget(direction);
    else turn = new PageTurn(index, direction, false, this.reducedMotion());
    turn.updatedAt = start;
    this.turns.set(index, turn);
    this.target = next;
    this.revision++;
    return true;
  }

  hold(direction) {
    if (this.animation?.dragging) return;
    if (!this.holding || this.holdDirection !== direction) this.holdNext = this.clock?.() ?? this.time;
    this.holding = true;
    this.holdDirection = direction;
  }

  stopHold() { this.holding = false; }

  stop() { this.stopHold(); this.destination = null; }

  travel(position) {
    this.stopHold();
    this.destination = clamp(position, 0, this.count);
    this.travelNext = this.clock?.() ?? this.time;
  }

  beginDrag(direction) {
    if (this.turns.size) return false;
    const index = direction > 0 ? this.position : this.position - 1;
    if (index < 0 || index >= this.count) return false;
    this.target = this.position;
    this.holding = false;
    const turn = new PageTurn(index, direction, true, this.reducedMotion());
    turn.updatedAt = this.clock?.() ?? this.time;
    this.turns.set(index, turn);
    this.revision++;
    return true;
  }

  release(commit, velocity = 0) {
    if (!this.animation?.dragging) return;
    this.animation.release(commit, velocity);
    this.animation.updatedAt = this.clock?.() ?? this.time;
    this.target = this.position + (this.animation.target === 1 ? this.animation.direction : 0);
  }

  jump(position) {
    this.destination = null;
    this.turns.clear();
    this.position = this.target = clamp(position, 0, this.count);
    this.settled.fill(0); this.settled.fill(1, 0, this.position);
    this.settledLeft = this.position;
    this.leftEdge = this.position - 1; this.rightEdge = this.position;
    this.holding = false;
    this.revision++;
  }

  update(dt) {
    this.time = this.clock?.() ?? this.time + dt;
    const revision = this.revision;
    // Bounded overlapping turns: distant jumps never allocate thousands of meshes.
    if (this.destination != null && this.time >= this.travelNext && this.turns.size < 8) {
      if (this.target === this.destination) this.destination = null;
      else {
        const direction = Math.sign(this.destination - this.target);
        if (this.requestAt(direction, this.time)) {
          const turn = this.turns.get(direction > 0 ? this.target - 1 : this.target);
          turn.duration = this.reducedMotion() ? .18 : .68;
          this.travelNext = this.time + .075;
        }
      }
    }
    // Holding starts a new sheet every 240 ms. Existing sheets keep their own
    // clock and speed; there is no queue waiting for a previous turn to finish.
    while (this.holding && this.holdNext <= this.time) {
      this.requestAt(this.holdDirection, this.holdNext);
      this.holdNext += .24;
    }
    for (const [index, turn] of this.turns) {
      const elapsed = Math.max(0, this.time - turn.updatedAt);
      turn.updatedAt = this.time;
      if (turn.advance(elapsed)) {
        const value = turn.progress >= .5 ? 1 : 0;
        this.settledLeft += value - this.settled[index];
        this.settled[index] = value;
        if (value) this.leftEdge = Math.max(this.leftEdge, index);
        else this.rightEdge = Math.min(this.rightEdge, index);
        this.turns.delete(index);
        this.revision++;
      }
    }
    if (this.revision !== revision) {
      while (this.leftEdge >= 0 && !this.settled[this.leftEdge]) this.leftEdge--;
      while (this.rightEdge < this.count && this.settled[this.rightEdge]) this.rightEdge++;
      this.position = this.rightEdge;
    }
    return this.revision !== revision;
  }

  get restingTops() {
    let left = this.leftEdge, right = this.rightEdge;
    while (left >= 0 && (!this.settled[left] || this.turns.has(left))) left--;
    while (right < this.count && (this.settled[right] || this.turns.has(right))) right++;
    return [left, right];
  }

  get stackCounts() {
    let left = this.settledLeft, right = this.count - left;
    for (const index of this.turns.keys()) { if (this.settled[index]) left--; else right--; }
    return [right, left];
  }
}
