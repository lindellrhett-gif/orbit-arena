import { describe, expect, it } from 'vitest';
import { overlaps, placeLabels, type LabelBox, type Rect } from '../src/render/labels';

const rect = (p: { x: number; y: number }, b: LabelBox): Rect => [p.x - b.w / 2, p.y - b.size * 0.82, b.w, b.size * 1.02];

function noOverlap(boxes: LabelBox[], out: { id: number; x: number; y: number }[]): boolean {
  const rects = out.map((p) => rect(p, boxes.find((b) => b.id === p.id)!));
  return rects.every((a, i) => rects.every((b, j) => i === j || !overlaps(a, b)));
}

describe('name labels', () => {
  it('three marbles side by side get three non-overlapping labels', () => {
    const boxes: LabelBox[] = [0, 1, 2].map((id) => ({ id, x: 500 + id * 40, y: 900, r: 18, w: 180, size: 26 }));
    const slots = new Map<number, number>();
    const out = placeLabels(boxes, slots, 1080, 1920);
    expect(out).toHaveLength(3);
    expect(noOverlap(boxes, out)).toBe(true);
    expect(new Set(slots.values()).size).toBe(3);
  });

  it('five marbles in a row still fit, and the layout holds steady frame to frame', () => {
    const boxes: LabelBox[] = [0, 1, 2, 3, 4].map((id) => ({ id, x: 400 + id * 30, y: 900, r: 18, w: 160, size: 22 }));
    const slots = new Map<number, number>();
    const first = placeLabels(boxes, slots, 1080, 1920);
    expect(noOverlap(boxes, first)).toBe(true);
    const again = placeLabels(boxes.map((b) => ({ ...b, x: b.x + 2 })), slots, 1080, 1920);
    expect(again.map((p) => p.y).sort()).toEqual(first.map((p) => p.y).sort());
  });

  it('a lone marble keeps its label underneath, and labels return under once there is room', () => {
    const slots = new Map<number, number>();
    const near: LabelBox[] = [0, 1].map((id) => ({ id, x: 500 + id * 30, y: 900, r: 18, w: 180, size: 26 }));
    placeLabels(near, slots, 1080, 1920);
    expect(slots.get(1)).toBe(1);
    const apart = near.map((b) => ({ ...b, x: b.id === 1 ? 900 : 200 }));
    const [a, b] = placeLabels(apart, slots, 1080, 1920);
    expect(a.y).toBeGreaterThan(900);
    expect(b.y).toBeGreaterThan(900);
  });

  it('labels stay inside the frame near the bottom edge', () => {
    const boxes: LabelBox[] = [0, 1, 2].map((id) => ({ id, x: 500 + id * 40, y: 1880, r: 18, w: 180, size: 26 }));
    const out = placeLabels(boxes, new Map(), 1080, 1920);
    expect(noOverlap(boxes, out)).toBe(true);
    for (const p of out) expect(p.y).toBeLessThanOrEqual(1912);
  });
});
