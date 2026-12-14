const wrap = (value, size) => ((value % Math.max(1, size)) + Math.max(1, size)) % Math.max(1, size);

export class PointerMotion {
  constructor(x, y, totalX = 0, totalY = 0) {
    this.x = x; this.y = y;
    this.totalX = totalX; this.totalY = totalY;
  }

  move(dx, dy, width, height) {
    this.totalX += dx; this.totalY += dy;
    this.x = wrap(this.x + dx, width);
    this.y = wrap(this.y + dy, height);
  }
}
