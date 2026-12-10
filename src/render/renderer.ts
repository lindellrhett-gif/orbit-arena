// Draws a sim in the Orbit Arena look: navy background with a soft glow, neon rings drawn in three passes, white
// rimmed balls with fading trails, labels under the balls, particle bursts, the title, the ORBIT ARENA mark, a
// status line and the result pill. Drawing never feeds back into the physics.

import {
  BattleSim, BlocksSim, CX, CY, EscapeSim, FINISH_Y, FLOOR_Y, GrowSim, H, HOLE_R, MultiplySim, OrbitSim, R0, RACE_LEFT,
  RACE_RIGHT, RaceSim, W, type Sim, type SimEvent,
} from '../sim/sim';
import { paddleEnds, ringEdgeAngles, type Ring } from '../sim/physics';
import { flagSprite } from './flags';
import { CLASSIC, type Look } from './looks';

export const FONT = '"Saira Semi Condensed", "Bahnschrift", "Barlow", system-ui, sans-serif';
const BG = '#07080e';

type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number };

export type View = {
  title: string;
  /** Hide marbles before the pick, so the start slots can't give the answer away. */
  hideContestants: boolean;
  showResult: boolean;
  /** Real time in seconds, for hue cycling. */
  time: number;
  /** Small line along the bottom of free exported videos and pictures. */
  watermark?: string;
  /** Closing card of free exported videos, telling viewers where to get the app. alpha fades it in (0 to 1). */
  endCard?: EndCard;
};

export type EndCard = { alpha: number; tagline: string; stores: string; search: string };

type LabelTag = { id: number; text: string; x: number; y: number; r: number; color: string };
/** x, y, width, height. */
type Rect = [number, number, number, number];
/** Widest a name label may be before its font shrinks (canvas is 1080 wide). */
const LABEL_MAX_W = 300;

function overlaps(a: Rect, b: Rect): boolean {
  return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scale = 1;
  private bg: HTMLCanvasElement | null = null;
  private glow: HTMLCanvasElement | null = null;
  private shine: HTMLCanvasElement | null = null;
  private band: [HTMLCanvasElement, HTMLCanvasElement] | null = null;
  private trails = new Map<number, number[]>();
  private particles: Particle[] = [];
  /** Which side of its ball each name label last sat on, so labels don't flip back and forth. */
  private labelSides = new Map<number, 'below' | 'above'>();
  reducedMotion = false;
  /** Ball skin and trail effect (classic unless Skins & Trails is owned). */
  look: Look = CLASSIC;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  /** Sizes the backing store to the element's CSS size times the device pixel ratio (capped at 2). */
  resize(cssWidth: number, dpr: number): void {
    const ratio = Math.min(dpr, 2);
    const w = Math.max(1, Math.round(cssWidth * ratio));
    const h = Math.round((w * H) / W);
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.scale = w / W;
    this.bg = null;
  }

  reset(): void {
    this.trails.clear();
    this.labelSides.clear();
    this.particles = [];
  }

  /** Records trail points and spawns particles for a frame's events. Call once per sim frame. */
  track(sim: Sim, events: SimEvent[]): void {
    const len = this.reducedMotion ? Math.min(5, sim.trail) : sim.trail;
    for (const b of sim.balls) {
      if (b.gone) continue;
      let t = this.trails.get(b.id);
      if (!t) this.trails.set(b.id, (t = []));
      t.push(b.x, b.y);
      if (t.length > len * 2) t.splice(0, t.length - len * 2);
    }
    for (const e of events) {
      if (e.type === 'shatter' && sim instanceof EscapeSim) this.shatter(sim.rings[e.ring], sim);
      else if (e.type === 'out') this.burst(e.x, e.y, sim.teams[e.team].color, 26);
      else if (e.type === 'break') this.burst(e.x, e.y, e.color, 7);
      else if (e.type === 'spawn') this.burst(e.x, e.y, '#ffffff', 5);
      else if (e.type === 'finish' && e.place === 1) {
        const b = sim.balls.find((x) => x.team === e.team);
        if (b) this.burst(b.x, FINISH_Y, '#ffffff', 40);
      }
    }
    for (const p of this.particles) {
      p.x += p.vx / 60;
      p.y += p.vy / 60;
      p.vy += 500 / 60;
      p.vx *= 0.985;
      p.life -= 1 / 60;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  private shatter(ring: Ring, sim: Sim): void {
    const count = this.reducedMotion ? 30 : 110;
    const color = ringColor(0, sim.frame / 60);
    const [a0, a1] = ringEdgeAngles(ring);
    const span = Math.PI * 2 - (a1 - a0);
    for (let i = 0; i < count; i++) {
      const a = a1 + (span * i) / count;
      const sp = 150 + Math.random() * 420;
      this.particles.push({
        x: ring.cx + Math.cos(a) * ring.r, y: ring.cy + Math.sin(a) * ring.r,
        vx: Math.cos(a) * sp + (Math.random() - 0.5) * 120, vy: Math.sin(a) * sp + (Math.random() - 0.5) * 120,
        life: 0.9 + Math.random() * 0.6, max: 1.5, color, size: 4 + Math.random() * 5,
      });
    }
  }

  private burst(x: number, y: number, color: string, n: number): void {
    const count = this.reducedMotion ? Math.ceil(n / 3) : n;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 380;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, life: 0.6 + Math.random() * 0.6, max: 1.2, color,
        size: 3 + Math.random() * 4,
      });
    }
  }

  draw(sim: Sim, view: View): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!this.bg) this.bg = this.makeBackground(sim.spec.kind === 'race');
    ctx.drawImage(this.bg, 0, 0);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    this.drawTitle(view.title, sim.spec.kind === 'race');

    if (sim instanceof EscapeSim) this.drawEscape(sim, view.time);
    else if (sim instanceof RaceSim) this.drawTrack(sim, view.time);
    else if (sim instanceof OrbitSim) {
      this.drawRing(sim.ring, 2, view.time);
      this.drawHole(sim.pull, view.time);
    } else if (sim instanceof BattleSim || sim instanceof GrowSim || sim instanceof MultiplySim) {
      this.drawRing(sim.ring, 0, view.time);
    } else if (sim instanceof BlocksSim) {
      this.drawRing(sim.ring, 0, view.time);
      this.drawBlocks(sim);
    }

    if (!view.hideContestants) this.drawBalls(sim, view.time);
    else if (sim instanceof RaceSim) this.drawStartGate();
    this.drawParticles();

    const statusY = sim.spec.kind === 'race' ? 1858 : CY + R0 + 150;
    if (!view.hideContestants) this.text(sim.status(), CX, statusY, `600 40px ${FONT}`, 'rgba(255,255,255,0.78)');
    if (view.showResult && sim.result) this.drawPill(sim);
    // In a race the status line sits low (1858), so the watermark drops below it.
    const markY = sim.spec.kind === 'race' ? H - 14 : H - 40;
    if (view.watermark) this.text(view.watermark, CX, markY, `600 28px ${FONT}`, 'rgba(255,255,255,0.55)');
    if (view.endCard && view.endCard.alpha > 0) this.drawEndCard(view.endCard);
  }

  /**
   * Darkens the finished run and puts the app's name and where to get it in the middle of the frame. Everything
   * stays in the middle 880 x 560 px (y 680 to 1220), clear of the captions and buttons that TikTok, Reels and
   * Shorts lay on top.
   */
  private drawEndCard(card: EndCard): void {
    const ctx = this.ctx;
    const a = Math.min(1, Math.max(0, card.alpha));
    ctx.globalAlpha = a * 0.86;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = a;
    this.drawMark(760, 2.4);
    this.fitText(card.tagline, 880, 54, '#ffffff', 700);
    // The stores line sits in a pill with the logo ring's gradient as its rim.
    ctx.font = `700 46px ${FONT}`;
    const tw = Math.min(800, ctx.measureText(card.stores).width + 100);
    const grad = ctx.createLinearGradient(CX - tw / 2, 0, CX + tw / 2, 0);
    grad.addColorStop(0, '#ff4fd8');
    grad.addColorStop(0.5, '#8b5cff');
    grad.addColorStop(1, '#38bdf8');
    ctx.fillStyle = 'rgba(16,14,34,0.95)';
    roundRect(ctx, CX - tw / 2, 1010, tw, 104, 52);
    ctx.fill();
    ctx.strokeStyle = grad;
    ctx.lineWidth = 5;
    ctx.stroke();
    this.fitText(card.stores, 1078, 46, '#ffffff', 700, 700);
    this.fitText(card.search, 1210, 40, 'rgba(255,255,255,0.72)', 600);
    ctx.globalAlpha = 1;
  }

  /** Centered text that shrinks to fit within maxW (default 800). */
  private fitText(s: string, y: number, size: number, color: string, weight: number, maxW = 800): void {
    const ctx = this.ctx;
    ctx.font = `${weight} ${size}px ${FONT}`;
    const w = ctx.measureText(s).width;
    const fitted = w > maxW ? Math.floor((size * maxW) / w) : size;
    this.text(s, CX, y, `${weight} ${fitted}px ${FONT}`, color);
  }

  private makeBackground(race: boolean): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    g.scale(this.scale, this.scale);
    g.fillStyle = BG;
    g.fillRect(0, 0, W, H);
    const cy = race ? 1100 : CY;
    const grad = g.createRadialGradient(CX, cy, 40, CX, cy, race ? 900 : 640);
    grad.addColorStop(0, 'rgba(14,12,30,1)');
    grad.addColorStop(0.6, 'rgba(12,11,26,0.7)');
    grad.addColorStop(1, 'rgba(7,8,14,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    return c;
  }

  private drawTitle(title: string, race: boolean): void {
    const ctx = this.ctx;
    const lines = title.split('\n').slice(0, 2);
    const size = lines.some((l) => l.length > 22) ? 60 : 74;
    const top = race ? 150 : 210;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    lines.forEach((l, i) => ctx.fillText(l, CX, top + i * (size + 8)));
    const markY = top + (lines.length - 1) * (size + 8) + 62;
    this.drawMark(markY);
  }

  /** The ORBIT ARENA wordmark, letter-spaced, magenta to blue like the logo ring. */
  private drawMark(y: number, scale = 1): void {
    const ctx = this.ctx;
    const text = 'ORBIT ARENA';
    ctx.font = `600 ${34 * scale}px ${FONT}`;
    const spacing = 9 * scale;
    let width = 0;
    const widths = [...text].map((ch) => ctx.measureText(ch).width);
    for (const w of widths) width += w + spacing;
    width -= spacing;
    const grad = ctx.createLinearGradient(CX - width / 2, 0, CX + width / 2, 0);
    grad.addColorStop(0, '#ff4fd8');
    grad.addColorStop(0.5, '#8b5cff');
    grad.addColorStop(1, '#38bdf8');
    ctx.fillStyle = grad;
    ctx.textAlign = 'left';
    let x = CX - width / 2;
    [...text].forEach((ch, i) => {
      ctx.fillText(ch, x, y);
      x += widths[i] + spacing;
    });
    ctx.textAlign = 'center';
  }

  private drawEscape(sim: EscapeSim, time: number): void {
    sim.rings.forEach((ring, i) => {
      if (ring.alive) this.drawRing(ring, i, time);
    });
  }

  private drawRing(ring: Ring, index: number, time: number): void {
    const ctx = this.ctx;
    const [a0, a1] = ring.closed ? [0, 0] : ringEdgeAngles(ring);
    const start = ring.closed ? 0 : a1;
    const end = ring.closed ? Math.PI * 2 : a0 + Math.PI * 2;
    const color = ringColor(index, time);
    ctx.lineCap = 'round';
    const passes: [number, number][] = [[3.4, 0.12], [1.9, 0.3], [1, 1]];
    for (const [k, alpha] of passes) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = ring.w * k;
      ctx.beginPath();
      ctx.arc(ring.cx, ring.cy, ring.r, start, end);
      ctx.stroke();
    }
    // Bright core.
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = ring.w * 0.35;
    ctx.beginPath();
    ctx.arc(ring.cx, ring.cy, ring.r, start, end);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /** Black hole: a dark core with a hot, slowly turning accretion glow that swells as the pull grows. */
  private drawHole(pull: number, time: number): void {
    const ctx = this.ctx;
    const r = HOLE_R * (0.9 + 0.1 * pull);
    const glow = ctx.createRadialGradient(CX, CY, r * 0.6, CX, CY, r * 3.2);
    glow.addColorStop(0, 'rgba(255,140,60,0.55)');
    glow.addColorStop(0.35, 'rgba(255,79,216,0.22)');
    glow.addColorStop(1, 'rgba(139,92,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(CX, CY, r * 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 5;
    for (let i = 0; i < 3; i++) {
      const a = time * (1.4 + i * 0.5) + i * 2;
      ctx.strokeStyle = i === 1 ? 'rgba(255,79,216,0.8)' : 'rgba(255,170,80,0.85)';
      ctx.beginPath();
      ctx.arc(CX, CY, r * (1.12 + i * 0.12), a, a + Math.PI * 1.2);
      ctx.stroke();
    }
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(CX, CY, r, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawBlocks(sim: BlocksSim): void {
    const ctx = this.ctx;
    for (const k of sim.blocks) {
      if (!k.alive) continue;
      ctx.fillStyle = k.color;
      ctx.fillRect(k.x - k.half, k.y - k.half, k.half * 2, k.half * 2);
    }
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#ffffff';
    for (const k of sim.blocks) {
      if (k.alive) ctx.fillRect(k.x - k.half, k.y - k.half, k.half * 2, 4);
    }
    ctx.globalAlpha = 1;
  }

  private drawTrack(sim: RaceSim, time: number): void {
    const ctx = this.ctx;
    ctx.lineCap = 'round';
    const glowLine = (ax: number, ay: number, bx: number, by: number, w: number, color: string) => {
      for (const [k, alpha] of [[3.2, 0.12], [1.8, 0.3], [1, 1]] as const) {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = w * k;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };
    for (const s of sim.walls.slice(0, 2)) glowLine(s.ax, s.ay, s.bx, s.by, 4, 'rgba(120,110,200,0.6)');
    sim.ramps.forEach((s, i) => glowLine(s.ax, s.ay, s.bx, s.by, 10, ringColor(i, time)));
    for (const p of sim.pegs) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e9e6ff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    sim.paddles.forEach((p, i) => {
      const [ax, ay, bx, by] = paddleEnds(p);
      glowLine(ax, ay, bx, by, p.hw * 2, ringColor(i + 3, time + 2));
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.px, p.py, 7, 0, Math.PI * 2);
      ctx.fill();
    });
    // Checkered finish line.
    const sq = 20;
    for (let x = RACE_LEFT, i = 0; x < RACE_RIGHT; x += sq, i++) {
      for (let row = 0; row < 2; row++) {
        ctx.fillStyle = (i + row) % 2 === 0 ? 'rgba(255,255,255,0.9)' : 'rgba(20,20,30,0.9)';
        ctx.fillRect(x, FINISH_Y - sq + row * sq, Math.min(sq, RACE_RIGHT - x), sq);
      }
    }
    const floor = sim.walls[2];
    glowLine(floor.ax, FLOOR_Y, floor.bx, FLOOR_Y, 6, 'rgba(120,110,200,0.8)');
  }

  private drawStartGate(): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    roundRect(ctx, CX - 230, 342, 460, 70, 24);
    ctx.fill();
    ctx.stroke();
    this.text('START ORDER HIDDEN', CX, 390, `600 30px ${FONT}`, 'rgba(255,255,255,0.75)');
  }

  private drawBalls(sim: Sim, time: number): void {
    const ctx = this.ctx;
    const solo = sim instanceof EscapeSim || sim instanceof GrowSim;
    const crowd = sim.balls.length > 40;
    // Trails first so every ball sits on top of every trail.
    for (const b of sim.balls) {
      if (b.gone) continue;
      const t = this.trails.get(b.id);
      if (t) this.drawTrail(t, b.r, b.id, sim.ballColor(b), b.live ? 1 : 0.38, time, crowd);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (solo) {
      const b = sim.balls[0];
      const k = Math.min(2.6, 1.3 + 30 / b.r);
      ctx.drawImage(this.glowSprite(), b.x - b.r * k, b.y - b.r * k, b.r * 2 * k, b.r * 2 * k);
    }
    const skin = this.look.skin;
    const tags: LabelTag[] = [];
    for (const b of sim.balls) {
      if (b.gone) continue;
      const team = sim.teams[b.team];
      const color = sim.ballColor(b);
      const alpha = b.live ? 1 : 0.4;
      ctx.globalAlpha = alpha;
      // Big crowds (multiply) get lighter versions of the fancier skins and trails to hold 60 fps.
      if (skin === 'planet' && !crowd) this.planetBand(b.x, b.y, b.r, false);
      const flag = team.flag ? flagSprite(team.flag) : null;
      if (flag) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(flag.img, flag.sx, flag.sy, flag.size, flag.size, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
        ctx.restore();
      } else {
        ctx.fillStyle = skin === 'neon' ? '#0b0c16' : color;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (skin === 'neon') {
        // A glowing ring in the team color around a dark core (or around the flag).
        ctx.strokeStyle = color;
        if (!crowd) {
          ctx.globalAlpha = alpha * 0.3;
          ctx.lineWidth = b.r * 0.5;
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.r * 1.02, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = alpha;
        }
        ctx.lineWidth = Math.max(2, b.r * (flag ? 0.16 : 0.3));
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * (flag ? 0.94 : 0.84), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        if (skin === 'glossy') ctx.drawImage(this.shineSprite(), b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = crowd ? 2 : Math.min(8, Math.max(2.5, b.r * (skin === 'glossy' ? 0.08 : 0.13)));
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (skin === 'planet') this.planetBand(b.x, b.y, b.r, true);
      if (sim.labels && b.live) {
        tags.push({ id: b.id, text: team.name, x: b.x, y: b.y, r: b.r, color: team.flag ? '#ffffff' : team.color });
      }
    }
    ctx.globalAlpha = 1;
    if (tags.length) this.drawLabels(tags, sim.spec.kind === 'race' ? 22 : 26);
  }

  /**
   * Name labels, drawn after every ball so no ball covers one. A label sits under its ball unless that spot overlaps a
   * label already placed, then it moves above the ball. It keeps its side until that side is blocked, and only comes
   * back under once there is a margin of room, so two balls hovering at the edge don't make labels flicker. Long names
   * get a smaller font, and labels stay inside the frame.
   */
  private drawLabels(tags: LabelTag[], baseSize: number): void {
    const ctx = this.ctx;
    const placed: Rect[] = [];
    // Labels already under their balls go first, so a newcomer moves rather than bumping a label that was there.
    const rank = (t: LabelTag) => (this.labelSides.get(t.id) === 'above' ? 1 : 0);
    for (const t of tags.sort((a, b) => rank(a) - rank(b) || a.id - b.id)) {
      let size = baseSize;
      ctx.font = `700 ${size}px ${FONT}`;
      let w = ctx.measureText(t.text).width;
      if (w > LABEL_MAX_W) {
        size = Math.max(14, Math.floor((size * LABEL_MAX_W) / w));
        ctx.font = `700 ${size}px ${FONT}`;
        w = ctx.measureText(t.text).width;
      }
      const x = Math.min(W - w / 2 - 8, Math.max(w / 2 + 8, t.x));
      const below = t.y + t.r + size + 2;
      const above = t.y - t.r - 10;
      const rectAt = (y: number, pad: number): Rect => [x - w / 2 - pad, y - size * 0.82 - pad, w + pad * 2, size * 1.02 + pad * 2];
      const inFrame = (y: number) => y - size >= 4 && y <= H - 8;
      const free = (y: number, pad: number) => inFrame(y) && !placed.some((p) => overlaps(p, rectAt(y, pad)));
      let side = this.labelSides.get(t.id) ?? 'below';
      if (side === 'below') {
        if (!free(below, 0) && free(above, 0)) side = 'above';
      } else if (free(below, 12) || (!free(above, 0) && free(below, 0))) {
        side = 'below';
      }
      this.labelSides.set(t.id, side);
      const y = Math.min(H - 8, Math.max(size + 4, side === 'below' ? below : above));
      placed.push(rectAt(y, 3));
      this.label(t.text, x, y, size, t.color);
    }
  }

  /** One ball's trail: points oldest first as x, y pairs. `fade` dims trails of balls that are out. */
  private drawTrail(t: number[], r: number, id: number, color: string, fade: number, time: number, crowd: boolean): void {
    const ctx = this.ctx;
    const n = t.length / 2;
    const style = this.look.trail;
    if (style === 'comet') {
      // A tapered streak, brightest at the ball, added on top of the background like light.
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = color;
      ctx.lineCap = 'round';
      for (let i = 1; i < n; i++) {
        const k = i / n;
        ctx.globalAlpha = 0.5 * k * fade;
        ctx.lineWidth = r * 2 * (0.12 + 0.8 * k);
        ctx.beginPath();
        ctx.moveTo(t[i * 2 - 2], t[i * 2 - 1]);
        ctx.lineTo(t[i * 2], t[i * 2 + 1]);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
      return;
    }
    if (style === 'sparkle') {
      // Faint dots, then twinkling white glints every few points (plain rectangles: the cheapest thing to draw).
      ctx.fillStyle = color;
      for (let i = 0; i < n - 1; i++) {
        const k = (i + 1) / n;
        ctx.globalAlpha = 0.16 * k * fade;
        ctx.beginPath();
        ctx.arc(t[i * 2], t[i * 2 + 1], r * (0.3 + 0.4 * k), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < n - 1; i++) {
        if (crowd ? i !== n - 2 : (i + id) % 3 !== 0) continue;
        const k = (i + 1) / n;
        const s = r * (0.3 + 0.5 * k);
        const w = Math.max(1.5, s * 0.22);
        ctx.globalAlpha = k * fade * (0.55 + 0.45 * Math.sin(time * 14 + i * 1.7 + id));
        ctx.fillRect(t[i * 2] - s, t[i * 2 + 1] - w / 2, s * 2, w);
        ctx.fillRect(t[i * 2] - w / 2, t[i * 2 + 1] - s, w, s * 2);
      }
      return;
    }
    for (let i = 0; i < n - 1; i++) {
      const k = (i + 1) / n;
      const x = t[i * 2];
      const y = t[i * 2 + 1];
      // Rainbow cycles along the trail; in crowds each ball takes one cycling color (fewer color changes).
      const step = crowd ? 0 : i * 2.4;
      ctx.fillStyle = style === 'rainbow' ? RAINBOW[Math.floor(time * 14 + step + id * 4.7) % RAINBOW.length] : color;
      ctx.globalAlpha = (style === 'rainbow' ? 0.45 : 0.32) * k * fade;
      ctx.beginPath();
      ctx.arc(x, y, r * (0.35 + 0.6 * k), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** The planet skin's tilted ring: the back half goes behind the ball, the front half over it. */
  private planetBand(x: number, y: number, r: number, front: boolean): void {
    const [back, fore] = this.bandSprites();
    // The sprites are 4r x 2r around a ball of radius 64 at their center.
    this.ctx.drawImage(front ? fore : back, x - r * 2, y - r, r * 4, r * 2);
  }

  private bandSprites(): [HTMLCanvasElement, HTMLCanvasElement] {
    if (this.band) return this.band;
    const make = (front: boolean) => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const g = c.getContext('2d')!;
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 9;
      g.beginPath();
      if (front) g.ellipse(128, 64, 102, 27, -0.38, 0, Math.PI);
      else g.ellipse(128, 64, 102, 27, -0.38, Math.PI, Math.PI * 2);
      g.stroke();
      return c;
    };
    this.band = [make(false), make(true)];
    return this.band;
  }

  /** Glossy skin: a soft highlight up and to the left and a darker rim, drawn over any color or flag. */
  private shineSprite(): HTMLCanvasElement {
    if (this.shine) return this.shine;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const shade = g.createRadialGradient(64, 64, 30, 64, 64, 64);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,10,0.45)');
    g.fillStyle = shade;
    g.beginPath();
    g.arc(64, 64, 64, 0, Math.PI * 2);
    g.fill();
    const hi = g.createRadialGradient(44, 40, 2, 48, 46, 46);
    hi.addColorStop(0, 'rgba(255,255,255,0.9)');
    hi.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    hi.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hi;
    g.beginPath();
    g.arc(64, 64, 64, 0, Math.PI * 2);
    g.fill();
    this.shine = c;
    return c;
  }

  private label(text: string, x: number, y: number, size: number, color: string): void {
    const ctx = this.ctx;
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(7,8,14,0.85)';
    ctx.lineWidth = 6;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  private glowSprite(): HTMLCanvasElement {
    if (this.glow) return this.glow;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.4, 'rgba(200,190,255,0.18)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    this.glow = c;
    return c;
  }

  private drawParticles(): void {
    const ctx = this.ctx;
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / (p.max * 0.6)));
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawPill(sim: Sim): void {
    const ctx = this.ctx;
    const r = sim.result!;
    const color = r.winner >= 0 ? sim.teams[r.winner].color : '#8b5cff';
    ctx.font = `700 70px ${FONT}`;
    const w = Math.max(420, ctx.measureText(r.headline).width + 110);
    const h = 128;
    const y = sim.spec.kind === 'race' ? 1000 : CY;
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = 'rgba(10,10,22,0.92)';
    roundRect(ctx, CX - w / 2, y - h / 2, w, h, h / 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.fillStyle = r.winner >= 0 ? color : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(r.headline, CX, y + 4);
    ctx.textBaseline = 'alphabetic';
  }

  private text(s: string, x: number, y: number, font: string, color: string): void {
    const ctx = this.ctx;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  }
}

/** The rainbow trail's colors, made once (building an hsl() string per dot is slow with 250 balls). */
const RAINBOW = Array.from({ length: 36 }, (_, i) => `hsl(${i * 10}, 100%, 62%)`);

/** Neon hue that slowly cycles; rings are offset from each other. */
export function ringColor(index: number, time: number): string {
  const hue = (300 - index * 38 + time * 22) % 360;
  return `hsl(${hue < 0 ? hue + 360 : hue}, 100%, 62%)`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
