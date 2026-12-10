// Where each ball's name label goes. Pure geometry, so it can be tested without a canvas.

/** x, y, width, height. */
export type Rect = [number, number, number, number];

/** A label to place: its ball (x, y, r) and the label's measured width and font size. */
export type LabelBox = { id: number; x: number; y: number; r: number; w: number; size: number };

/**
 * Spots a label can take, nearest first: under the ball, above it, then a second and third row under and above.
 * Rows past the first let three or more balls side by side each keep a readable name.
 */
const SLOTS = 6;

export function overlaps(a: Rect, b: Rect): boolean {
  return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Places name labels so they don't overlap. A label sits under its ball unless that spot is taken by a label already
 * placed, then it tries above, then further rows under and above. It keeps its spot until that spot is blocked, and
 * only moves back to a nearer one once there is a margin of room, so balls hovering at the edge don't make labels
 * flicker. If every spot is taken, it takes the one that overlaps least. `slots` remembers each label's spot between
 * frames and is updated. Returns the text baseline position of each label, in the order placed.
 */
export function placeLabels(
  boxes: LabelBox[],
  slots: Map<number, number>,
  frameW: number,
  frameH: number,
): { id: number; x: number; y: number }[] {
  const placed: Rect[] = [];
  const out: { id: number; x: number; y: number }[] = [];
  // Labels already in a near spot go first, so a newcomer moves rather than bumping a label that was there.
  const order = [...boxes].sort((a, b) => (slots.get(a.id) ?? 0) - (slots.get(b.id) ?? 0) || a.id - b.id);
  for (const t of order) {
    const { w, size } = t;
    const x = Math.min(frameW - w / 2 - 8, Math.max(w / 2 + 8, t.x));
    const row = size + 6;
    const yAt = (k: number) =>
      k % 2 === 0 ? t.y + t.r + size + 2 + (k / 2) * row : t.y - t.r - 10 - ((k - 1) / 2) * row;
    const rectAt = (y: number, pad: number): Rect => [x - w / 2 - pad, y - size * 0.82 - pad, w + pad * 2, size * 1.02 + pad * 2];
    const inFrame = (y: number) => y - size >= 4 && y <= frameH - 8;
    const free = (k: number, pad: number) => inFrame(yAt(k)) && !placed.some((p) => overlaps(p, rectAt(yAt(k), pad)));
    const prev = Math.min(slots.get(t.id) ?? 0, SLOTS - 1);
    let slot = -1;
    // A nearer spot with room to spare wins back the label.
    for (let k = 0; k < prev && slot < 0; k++) if (free(k, 12)) slot = k;
    if (slot < 0 && free(prev, 0)) slot = prev;
    for (let k = 0; k < SLOTS && slot < 0; k++) if (free(k, 0)) slot = k;
    if (slot < 0) {
      // Nowhere is clear: take the spot (inside the frame) that covers the least of other labels.
      let best = Infinity;
      for (let k = 0; k < SLOTS; k++) {
        if (!inFrame(yAt(k)) && k > 0) continue;
        const r = rectAt(yAt(k), 0);
        const cost = placed.reduce((s, p) => s + overlapArea(p, r), 0);
        if (cost < best) {
          best = cost;
          slot = k;
        }
      }
    }
    slots.set(t.id, slot);
    const y = Math.min(frameH - 8, Math.max(size + 4, yAt(slot)));
    placed.push(rectAt(y, 3));
    out.push({ id: t.id, x, y });
  }
  return out;
}
