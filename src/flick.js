export function shouldCompleteTurn(amount, velocity = 0) {
  if (velocity > .85 && amount > .06) return true;
  if (velocity < -.85 && amount < .94) return false;
  return amount >= .5;
}

export class FlickTracker {
  constructor(time) { this.samples = [{ amount: 0, time }]; }
  sample(amount, time) {
    this.samples.push({ amount: Math.max(0, Math.min(1, amount)), time });
    while (this.samples.length > 2 && this.samples[1].time < time - 110) this.samples.shift();
  }
  velocity(time) {
    // A mouseup repeats the last position. Measure the last actual movement,
    // not the stationary interval between that movement and the release event.
    let end = this.samples.length - 1;
    while (end > 0 && Math.abs(this.samples[end].amount - this.samples[end - 1].amount) < 1e-6) end--;
    if (end < 1 || time - this.samples[end].time > 110) return 0;
    let start = end - 1;
    const direction = Math.sign(this.samples[end].amount - this.samples[start].amount);
    while (start > 0 && this.samples[start - 1].time >= this.samples[end].time - 110 && (this.samples[start].amount - this.samples[start - 1].amount) * direction >= 0) start--;
    const dt = this.samples[end].time - this.samples[start].time;
    return dt > 8 ? (this.samples[end].amount - this.samples[start].amount) * 1000 / dt : 0;
  }
}
