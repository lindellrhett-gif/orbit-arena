import { CX, CY, dist2 } from '../base';
import { DEG, TAU, datan2, dcos, dsin, wrapAngle } from '../dmath';
import { collideAllBalls, collideRing, holdEnergy, makeBall, rotateVelocity } from '../physics';
import type { Spec } from '../spec';
import { t } from '../../i18n';
import { ESCAPE_G, EscapeSim } from './escape';

// breakout: several colored (or flag) balls start inside the innermost of a few nested rotating rings. Whichever ball
// gets out of a ring first shatters it for everyone; the ball that breaks the outermost ring wins. Escape's rings,
// with a winner to pick.

/** A ring's opening is at least this many times what a ball needs to pass between its two rounded edges. */
const GAP_ROOM = 1.3;
/** The balls cover at most this share of the inner ring, so they can all start without touching. */
const START_FILL = 0.25;

export class BreakoutSim extends EscapeSim {
  override readonly maxSeconds: number = 120;
  /** Teams in the order they broke a ring (one entry per ring broken). */
  breakers: number[] = [];

  constructor(spec: Spec) {
    super(spec);
    // Escape made one ball and set the rings up; replace the ball with one per contestant.
    this.balls = [];
    const n = this.teams.length;
    const inner = this.rings[0];
    const spacing = this.rings.length > 1 ? this.rings[1].r - inner.r : 70;
    const flags = Boolean(this.spec.countries?.length);
    const wanted = Math.max(12, Math.min(n <= 5 ? 22 : 18, (spacing - inner.w) * 0.32) + (flags ? 2 : 0)) * this.spec.size;
    const r = Math.min(wanted, (inner.r - inner.w) * Math.sqrt(START_FILL / n) - 3);
    // The same angle opens less room on a small ring. Where a ball couldn't get through (five or more rings, a narrow
    // gap or big balls), widen that ring's gap until it can.
    for (const ring of this.rings) {
      const s = Math.min(0.9, (GAP_ROOM * (r + ring.w / 2)) / ring.r);
      ring.gapHalf = Math.max(ring.gapHalf, datan2(s, Math.sqrt(1 - s * s)));
    }
    const room = Math.max(10, inner.r - inner.w - r - 8);
    let placed = true;
    for (let i = 0; i < n; i++) {
      let x = CX, y = CY, free = false;
      for (let tries = 0; tries < 200 && !free; tries++) {
        const a = this.rng.range(0, TAU);
        const d = this.rng.range(0, room);
        x = CX + d * dcos(a);
        y = CY + d * dsin(a);
        free = this.balls.every((o) => dist2(o.x, o.y, x, y) > (o.r + r + 6) * (o.r + r + 6));
      }
      placed &&= free;
      const a = this.rng.range(0, TAU);
      const s = this.rng.range(700, 1000);
      this.balls.push(makeBall(i, i, x, y, s * dcos(a), s * dsin(a), r));
    }
    // Big balls can block each other out: then start them evenly spaced around the ring, where they always fit.
    if (!placed) {
      const turn = this.rng.range(0, TAU);
      for (const b of this.balls) {
        b.x = CX + room * dcos(turn + (TAU * b.id) / n);
        b.y = CY + room * dsin(turn + (TAU * b.id) / n);
      }
    }
  }

  protected override substep(dt: number): void {
    for (const ring of this.rings) {
      if (!ring.alive) continue;
      ring.angle = wrapAngle(ring.angle + ring.omega * dt);
    }
    for (const b of this.balls) {
      b.vy += this.g(ESCAPE_G) * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    if (this.result) return;
    collideAllBalls(this.balls, 1);
    const ring = this.rings[this.current];
    for (const b of this.balls) {
      const hit = collideRing(b, ring, 1, 0.04);
      if (hit > 0) {
        rotateVelocity(b, this.rng.range(-2, 2) * DEG);
        holdEnergy(b, this.energy, this.g(ESCAPE_G), 600);
        this.bounce(b, hit);
      }
    }
    for (const b of this.balls) {
      const dx = b.x - ring.cx;
      const dy = b.y - ring.cy;
      const out = ring.r + ring.w / 2 + b.r;
      if (dx * dx + dy * dy <= out * out) continue;
      ring.alive = false;
      this.breakers.push(b.team);
      this.events.push({ type: 'shatter', ring: this.current });
      this.current++;
      if (this.current >= this.rings.length) {
        this.finish(b.team, t('h.wins', { name: this.teams[b.team].name }), [b.team], { escaped: true, completed: true });
      }
      return;
    }
  }

  protected override timeout(): void {
    // Nobody broke the last ring: the ball farthest from the center wins.
    let best = this.balls[0];
    for (const b of this.balls) if (dist2(b.x, b.y, CX, CY) > dist2(best.x, best.y, CX, CY)) best = b;
    this.finish(best.team, t('h.wins', { name: this.teams[best.team].name }), [best.team], { escaped: false, completed: false });
  }

  override get labels(): boolean {
    return true;
  }

  override status(): string {
    if (this.result) return `${this.result.seconds.toFixed(1)} s`;
    return t('s.ringsLeftOnly', { r: this.rings.length - this.current });
  }
}
