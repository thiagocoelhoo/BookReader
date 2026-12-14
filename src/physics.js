export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const smooth = (t) => t * t * (3 - 2 * t);

// All resting sheets share the same arch, so they nest instead of intersecting.
// Openness fades the arch away before either rigid cover closes over the stack.
export function restingArch(u, progress, openness, height) {
  return height * .055 * Math.sin(u * Math.PI) * (1 - .35 * u)
    * Math.cos(progress * Math.PI) ** 2 * openness;
}

// A developable cylindrical bend: the tangent rotates monotonically from
// spine to edge, without an S-kink or transverse stretching. Integrating the
// tangent analytically preserves the paper's arc length at every turn angle.
export function sheetPoint(u, v, progress, width, height, rigid = false, direction = 1) {
  const angle = Math.PI * progress;
  const bend = rigid ? 0 : direction * .95 * Math.sin(angle);
  if (Math.abs(bend) < 1e-6) return [width * u * Math.cos(angle), v * height, width * u * Math.sin(angle)];
  const start = angle - bend;
  const end = start + 2 * bend * u;
  const radius = width / (2 * bend);
  return [radius * (Math.sin(end) - Math.sin(start)), v * height, radius * (Math.cos(start) - Math.cos(end))];
}

// Compress the visual thickness of long documents instead of creating a cliff
// between the two halves. Page count still changes the distribution of paper.
export function stackStep(leafCount) { return Math.min(.008, .08 / leafCount); }

export function layerOffset(index, progress, count, step) {
  const layer = (count - 2 * index - 1) * step / 2;
  const angle = Math.PI * progress;
  return [-layer * Math.sin(angle), (count + 1) * step / 2 + layer * Math.cos(angle)];
}
