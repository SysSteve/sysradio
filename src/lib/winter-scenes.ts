/**
 * Drawing of the little winter landscape and its eight short scenes (decorative canvas
 * illustration, own figures). Everything is a pure function of time `t` (seconds since the
 * scene started), so a scene can be drawn at any moment: the component only advances the clock.
 *
 * Coordinates: x runs in px from the left edge, y is negative upwards from the bottom edge
 * (the landscape lives in the lowest 64 units). Colours come from the `--winter-*` tokens.
 */
import type { SceneId } from './winter-schedule';

const TAU = Math.PI * 2;
const FIG = 1;

/** Height of the landscape strip in px; the canvas draws it 2x, so 30 design units. */
export const WINTER_STRIP = 60;
export const UNIT = 2;

export interface Palette {
  snowFar: string;
  snowNear: string;
  drift: string;
  ice: string;
  pine: string;
  wall: string;
  glow: string;
  coat: string;
  coat2: string;
  skin: string;
  carrot: string;
  fur: string;
  ink: string;
}

const TOKENS: Record<keyof Palette, string> = {
  snowFar: '--winter-snow-far',
  snowNear: '--winter-snow-near',
  drift: '--winter-drift',
  ice: '--winter-ice',
  pine: '--winter-pine',
  wall: '--winter-wall',
  glow: '--winter-glow',
  coat: '--winter-coat',
  coat2: '--winter-coat-2',
  skin: '--winter-skin',
  carrot: '--winter-carrot',
  fur: '--winter-fur',
  ink: '--winter-ink',
};

export function readPalette(el: Element): Palette {
  const styles = getComputedStyle(el);
  const palette = {} as Palette;
  for (const key of Object.keys(TOKENS) as (keyof Palette)[])
    palette[key] = styles.getPropertyValue(TOKENS[key]).trim() || '#888888';
  return palette;
}

export interface Env {
  c: CanvasRenderingContext2D;
  /** Width and (full) height of the drawing area in units. */
  W: number;
  H: number;
  p: Palette;
}

/** State of the fixed scenery that scenes may change. */
export interface Bg {
  /** Carrot nose of the snowman, 0 (gone) to 1. */
  nose: number;
  /** Snow layer on the roof, 0–1 (opacity). */
  roofSnow: number;
  roofShake: number;
  /** Head of the snowman: tilt in radians, shift in units, look direction −1…1. */
  headTilt: number;
  headDx: number;
  look: number;
  /** Warm window light, 0–1. */
  glow: number;
}

export const defaultBg = (): Bg => ({
  nose: 1,
  roofSnow: 1,
  roofShake: 0,
  headTilt: 0,
  headDx: 0,
  look: 0,
  glow: 1,
});

/* ---------- helpers ---------- */

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const smooth = (u: number) => u * u * (3 - 2 * u);
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

function limb(
  c: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w: number,
  color: string,
) {
  c.strokeStyle = color;
  c.lineWidth = w;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.stroke();
}

function ell(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: string,
  rot = 0,
) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, TAU);
  c.fill();
}

const dot = (c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) =>
  ell(c, x, y, r, r, color);

function tri(c: CanvasRenderingContext2D, pts: [number, number][], color: string, stroke = 0) {
  c.fillStyle = color;
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
  if (stroke) {
    c.strokeStyle = color;
    c.lineWidth = stroke;
    c.lineJoin = 'round';
    c.stroke();
  }
}

/** A few soft puffs of snow expanding from a point; `u` runs 0–1. */
function puff(env: Env, x: number, y: number, u: number, size = 1) {
  if (u <= 0 || u >= 1) return;
  const { c, p } = env;
  c.save();
  c.globalAlpha *= 1 - u;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.4;
    const d = (3 + 7 * u) * size;
    dot(c, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7 - u * 3, (1.6 + 1.2 * u) * size, p.drift);
  }
  c.restore();
}

/* ---------- landscape ---------- */

export function layout(W: number) {
  return {
    snowmanX: W * 0.52,
    houseX: W * 0.8,
    iceX: W * 0.64,
    iceHW: Math.max(14, W * 0.09),
    /** Walking speed of figures in units per second. */
    speed: Math.max(40, W * 0.27),
  };
}

export const farY = (x: number, W: number) =>
  -17 + 2 * Math.sin((x / W) * 4.2 + 1) + 1 * Math.sin((x / W) * 11);
export const nearY = (x: number, W: number) =>
  -8 - 7 * Math.exp(-(((x + 0.02 * W) / (0.2 * W)) ** 2)) - 0.7 * Math.sin((x / W) * 9);
/** Where feet stand. */
export const ground = (x: number, W: number) => nearY(x, W) + 2.5;

/** Snow ball with a thin lilac outline, so it reads against the light hills. */
function blob(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  p: Palette,
) {
  ell(c, x, y, rx, ry, p.drift);
  c.strokeStyle = p.snowFar;
  c.lineWidth = 0.5;
  c.stroke();
}

function pine(env: Env, x: number, base: number, h: number) {
  const { c, p } = env;
  const w = h * 0.34;
  limb(c, x, base, x, base - h * 0.2, 2, p.fur);
  c.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    const top = base - h * (0.95 - i * 0.26);
    const bottom = base - h * (0.5 - i * 0.2);
    tri(
      env.c,
      [
        [x, top],
        [x - w * (0.55 + i * 0.22), bottom],
        [x + w * (0.55 + i * 0.22), bottom],
      ],
      p.pine,
      1.6,
    );
  }
  tri(
    c,
    [
      [x, base - h * 0.98],
      [x - w * 0.22, base - h * 0.78],
      [x + w * 0.22, base - h * 0.78],
    ],
    p.drift,
  );
}

function roofPath(c: CanvasRenderingContext2D, hx: number, hb: number, inset: number) {
  c.beginPath();
  c.moveTo(hx - 15.5 + inset * 1.9, hb - 12);
  c.lineTo(hx, hb - 25 + inset * 1.1);
  c.lineTo(hx + 15.5 - inset * 1.9, hb - 12);
  c.closePath();
}

export function houseBase(W: number) {
  const hx = layout(W).houseX;
  return { hx, hb: ground(hx, W) + 1.5, k: 0.8 };
}

function house(env: Env, bg: Bg) {
  const { c, p, W } = env;
  const { hx: HX, hb: HB, k } = houseBase(W);
  // Drawn in its own units (origin at the foot of the wall), then scaled into the strip.
  c.save();
  c.translate(HX, HB);
  c.scale(k, k);
  const hx = 0;
  const hb = 0;
  c.save();
  c.translate(bg.roofShake, 0);
  c.fillStyle = p.wall;
  c.fillRect(hx + 5, hb - 25, 4, 9);
  c.beginPath();
  c.roundRect(hx - 11, hb - 13, 22, 13, 1.5);
  c.fill();
  // Roof: dark base, snow as a band along both slopes.
  c.fillStyle = p.ink;
  roofPath(c, hx, hb, 0);
  c.fill();
  if (bg.roofSnow > 0) {
    c.globalAlpha *= bg.roofSnow;
    c.fillStyle = p.drift;
    roofPath(c, hx, hb, 0);
    c.fill();
    c.fillStyle = p.ink;
    roofPath(c, hx, hb, 2.4);
    c.fill();
    c.globalAlpha /= bg.roofSnow;
  }
  c.restore();
  // Warm window and door.
  c.save();
  c.globalAlpha *= 0.82 + 0.18 * bg.glow;
  c.fillStyle = p.glow;
  c.fillRect(hx - 7, hb - 9.5, 5.5, 5.5);
  c.restore();
  c.fillStyle = p.ink;
  c.beginPath();
  c.roundRect(hx + 2.5, hb - 8.5, 5, 8.5, [1.5, 1.5, 0, 0]);
  c.fill();
  c.restore();
}

export const SNOWMAN_K = 0.9;
export const snowmanBase = (W: number) => nearY(layout(W).snowmanX, W) + 3.5;

function snowman(env: Env, bg: Bg) {
  const { c, p, W } = env;
  const SX = layout(W).snowmanX;
  c.save();
  c.translate(SX, snowmanBase(W));
  c.scale(SNOWMAN_K, SNOWMAN_K);
  const sx = 0;
  const yb = 0;
  blob(c, sx, yb - 5, 5.6, 5.2, p);
  blob(c, sx, yb - 12.2, 4.3, 4, p);
  limb(c, sx - 3.6, yb - 12.5, sx - 10, yb - 16.5, 1.1, p.fur);
  limb(c, sx + 3.6, yb - 12.5, sx + 10, yb - 15, 1.1, p.fur);
  dot(c, sx, yb - 11.5, 0.7, p.ink);
  dot(c, sx, yb - 8.5, 0.7, p.ink);
  // Head with scarf, hat, eyes and nose; it tilts around the neck.
  c.save();
  c.translate(sx + bg.headDx, yb - 16.6);
  c.rotate(bg.headTilt);
  blob(c, 0, -3.1, 3.4, 3.2, p);
  limb(c, -3.6, 0.2, 3.6, 0.2, 2, p.coat);
  c.fillStyle = p.ink;
  c.beginPath();
  c.roundRect(-2.6, -9.8, 5.2, 4, 0.8);
  c.fill();
  c.fillRect(-3.8, -6.4, 7.6, 1);
  const lk = bg.look * 0.9;
  dot(c, -1.2 + lk, -3.9, 0.62, p.ink);
  dot(c, 1.2 + lk, -3.9, 0.62, p.ink);
  if (bg.nose > 0.02) {
    const n = bg.nose;
    tri(
      c,
      [
        [lk + 0.3, -2.7],
        [lk + 0.3 + 5.2 * n, -1.9],
        [lk + 0.3, -1.3],
      ],
      p.carrot,
    );
  }
  c.restore();
  c.restore();
}

/** Static scenery with the current state of the movable parts. */
export function drawLandscape(env: Env, bg: Bg) {
  const { c, p, W } = env;
  const step = 8;
  c.fillStyle = p.snowFar;
  c.beginPath();
  c.moveTo(0, 0);
  for (let x = 0; x <= W + step; x += step) c.lineTo(x, farY(x, W));
  c.lineTo(W + step, 0);
  c.closePath();
  c.fill();
  for (const [f, h] of [
    [0.3, 11],
    [0.355, 8],
    [0.67, 10],
    [0.715, 8],
    [0.935, 12],
    [0.975, 8],
  ] as const)
    pine(env, W * f, farY(W * f, W) + 2, h);
  house(env, bg);
  c.fillStyle = p.snowNear;
  c.beginPath();
  c.moveTo(0, 0);
  for (let x = 0; x <= W + step; x += step) c.lineTo(x, nearY(x, W));
  c.lineTo(W + step, 0);
  c.closePath();
  c.fill();
  snowman(env, bg);
}

/* ---------- figures ---------- */

interface PersonOpts {
  x: number;
  y: number;
  dir?: 1 | -1;
  /** Lean around the hip, positive = forward. */
  rot?: number;
  /** Turn around the vertical axis (flattens the figure). */
  yaw?: number;
  lift?: number;
  legs?: [number, number];
  arms?: [number, number];
  tilt?: number;
  hat?: 'phones' | 'beanie' | 'snow' | null;
}

/** Angles: 0 = hanging down, positive = forward, π = straight up. */
function person(env: Env, o: PersonOpts) {
  const { c, p } = env;
  c.save();
  c.translate(o.x, o.y);
  c.scale(FIG, FIG);
  c.translate(0, -6 - (o.lift ?? 0));
  const cos = Math.cos(o.yaw ?? 0);
  c.scale((o.dir ?? 1) * (Math.abs(cos) < 0.22 ? 0.22 * Math.sign(cos || 1) : cos), 1);
  c.rotate(o.rot ?? 0);
  const [la, lb] = o.legs ?? [0, 0];
  const [aa, ab] = o.arms ?? [0.1, -0.1];
  for (const a of [lb, la]) {
    limb(c, 0, 0, Math.sin(a) * 6, Math.cos(a) * 6, 2.3, p.coat2);
    dot(c, Math.sin(a) * 6.2, Math.cos(a) * 6.2, 1.3, p.ink);
  }
  for (const a of [ab, aa]) {
    const ex = Math.sin(a) * 5;
    const ey = -6 + Math.cos(a) * 5;
    limb(c, 0, -6, ex, ey, 2, p.coat);
    dot(c, ex, ey, 1.2, p.skin);
  }
  c.fillStyle = p.coat;
  c.beginPath();
  c.roundRect(-3, -7.8, 6, 8.2, 2.5);
  c.fill();
  c.save();
  c.translate(0, -7.8);
  c.rotate(o.tilt ?? 0);
  dot(c, 0, -3.3, 3.1, p.skin);
  dot(c, 1.4, -3.5, 0.55, p.ink);
  if (o.hat === 'phones') {
    c.strokeStyle = p.ink;
    c.lineWidth = 1;
    c.beginPath();
    c.arc(0, -3.4, 3.6, Math.PI, TAU);
    c.stroke();
    ell(c, -0.2, -3.2, 1.3, 1.9, p.glow);
  } else if (o.hat === 'beanie') {
    c.fillStyle = p.coat2;
    c.beginPath();
    c.arc(0, -4.2, 3.4, Math.PI, TAU);
    c.fill();
    dot(c, 0, -7.8, 1, p.drift);
  } else if (o.hat === 'snow') {
    ell(c, 0, -5.7, 3.9, 2.4, p.drift);
    dot(c, 2.2, -4.2, 0.9, p.drift);
  }
  c.restore();
  c.restore();
}

interface ReindeerOpts {
  x: number;
  y: number;
  dir?: 1 | -1;
  /** Front legs then back legs, angle from vertical. */
  legs: [number, number, number, number];
  dy?: number;
  rot?: number;
  happy?: boolean;
}

function reindeer(env: Env, o: ReindeerOpts) {
  const { c, p } = env;
  c.save();
  c.translate(o.x, o.y + (o.dy ?? 0));
  c.scale(FIG * (o.dir ?? 1), FIG);
  c.rotate(o.rot ?? 0);
  const hips = [4.2, 3.2, -3.2, -4.2];
  o.legs.forEach((a, i) => {
    const hx = hips[i]!;
    limb(c, hx, -8, hx + Math.sin(a) * 6.5, -8 + Math.cos(a) * 6.5, 1.7, p.fur);
  });
  ell(c, 0, -9.5, 6.4, 3.5, p.fur);
  ell(c, -6.3, -11, 1.3, 1.3, p.drift);
  limb(c, 4.4, -10.5, 6.2, -14, 2.6, p.fur);
  ell(c, 7.2, -15, 2.6, 2.3, p.fur);
  ell(c, 9.4, -14.6, 1.3, 1, p.fur);
  dot(c, 10.4, -14.5, 0.9, p.coat);
  if (o.happy) {
    c.strokeStyle = p.ink;
    c.lineWidth = 0.7;
    c.beginPath();
    c.arc(7.2, -15.4, 0.9, 0.2, Math.PI - 0.2);
    c.stroke();
  } else dot(c, 7.6, -15.6, 0.6, p.ink);
  for (const s of [-1, 1]) {
    const bx = 6.6 + s * 0.9;
    limb(c, bx, -17, bx - 1.4 + s * 2.2, -22, 0.9, p.skin);
    limb(c, bx - 0.5 + s * 1.1, -19.6, bx - 3.2 + s * 1.2, -21.4, 0.8, p.skin);
  }
  c.restore();
}

/** Hare: running pose with a stretch, or sitting upright (while it nibbles); `carrot` is its size. */
function hare(
  env: Env,
  x: number,
  y: number,
  dir: 1 | -1,
  stretch: number,
  sitting: boolean,
  munch: number,
  carrot = 0,
) {
  const { c, p } = env;
  c.save();
  c.translate(x, y);
  c.scale(FIG * dir, FIG);
  if (sitting) {
    ell(c, -0.5, -4.2, 3.6, 4.4, p.snowFar);
    ell(c, -3.6, -1.6, 1.6, 1.6, p.drift);
    ell(c, 1.5, -1, 2.6, 1.2, p.snowFar);
    const hy = -9.6 + munch * 0.35;
    ell(c, 1.8, hy, 2.6, 2.4, p.snowFar);
    ell(c, 0.8, hy - 4.6, 0.9, 3, p.snowFar, -0.12);
    ell(c, 2.9, hy - 4.4, 0.9, 3, p.snowFar, 0.2);
    dot(c, 2.9, hy - 0.5, 0.55, p.ink);
    dot(c, 4.3, hy + 0.5, 0.65, p.coat);
    if (carrot > 0)
      tri(
        c,
        [
          [3.2, hy + 1.6],
          [3.2 + 5.5 * carrot, hy + 3.6],
          [3.8, hy + 3.2],
        ],
        p.carrot,
        0.6,
      );
  } else {
    ell(c, 0, -3.8 + stretch * -0.5, 4.4 + stretch, 3, p.snowFar);
    ell(c, -4.6, -4.4, 1.5, 1.5, p.drift);
    const hy = -6.6;
    ell(c, 4.2, hy, 2.3, 2.1, p.snowFar);
    ell(c, 3.4, hy - 4.2, 0.85, 2.7, p.snowFar, -0.15);
    ell(c, 4.9, hy - 4, 0.85, 2.7, p.snowFar, 0.25);
    dot(c, 5, hy - 0.4, 0.5, p.ink);
    dot(c, 6.4, hy + 0.4, 0.6, p.coat);
    if (carrot > 0)
      tri(
        c,
        [
          [6.2, hy + 1.2],
          [6.2 + 6 * carrot, hy + 1.9],
          [6.2, hy + 2.4],
        ],
        p.carrot,
        0.6,
      );
  }
  c.restore();
}

function fox(
  env: Env,
  x: number,
  y: number,
  dir: 1 | -1,
  head: number,
  lookTurn: number,
  phase: number,
) {
  const { c, p } = env;
  c.save();
  c.translate(x, y);
  c.scale(FIG * dir, FIG);
  for (const [lx, a] of [
    [3, 0.6],
    [2, -0.6],
    [-2.5, -0.6],
    [-3.5, 0.6],
  ] as const) {
    const s = Math.sin(phase) * a;
    limb(c, lx, -4, lx + s * 2.5, -0.3, 1.5, p.fur);
  }
  ell(c, -7.5, -6.2, 4.2, 1.9, p.carrot, -0.3);
  ell(c, -11, -7.2, 1.4, 1, p.drift);
  ell(c, 0, -5.4, 5.6, 3, p.carrot);
  c.save();
  c.translate(5.8, -7 + head);
  c.rotate(head * 0.12);
  ell(c, 0, 0, 2.7, 2.4, p.carrot);
  tri(
    c,
    [
      [1.4, 0.2],
      [5.4 + lookTurn * 0.2, 1.5],
      [1.4, 2],
    ],
    p.carrot,
  );
  dot(c, 5.4 + lookTurn * 0.2, 1.4, 0.55, p.ink);
  tri(
    c,
    [
      [-1.4, -1.8],
      [-0.4, -5],
      [0.9, -2],
    ],
    p.carrot,
  );
  tri(
    c,
    [
      [0.4, -2],
      [1.7, -4.8],
      [2.4, -1.4],
    ],
    p.carrot,
  );
  dot(c, 1 + lookTurn * 0.6, -0.4, 0.5, p.ink);
  c.restore();
  c.restore();
}

function cat(
  env: Env,
  x: number,
  y: number,
  o: { phase?: number; squash?: number; rot?: number; wag?: number },
) {
  const { c, p } = env;
  const sq = o.squash ?? 0;
  c.save();
  c.translate(x, y);
  c.scale(FIG, FIG);
  c.rotate(o.rot ?? 0);
  for (const [lx, a] of [
    [3.2, 0.7],
    [2, -0.7],
    [-2.6, -0.7],
    [-3.6, 0.7],
  ] as const) {
    const s = Math.sin(o.phase ?? 0) * a;
    limb(c, lx, -3.5 + sq * 1.4, lx + s * 2.4, -0.3, 1.4, p.glow);
  }
  ell(c, 0, -5 + sq * 1.8, 5.2, 2.9 - sq * 0.8, p.glow);
  const tail = Math.sin(o.wag ?? 0) * 3;
  c.strokeStyle = p.glow;
  c.lineWidth = 1.6;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(-4.8, -5.5 + sq * 1.8);
  c.quadraticCurveTo(-9, -6 + tail, -8 + tail * 0.4, -11);
  c.stroke();
  dot(c, 5.6, -7.2 + sq * 1.5, 2.5, p.glow);
  tri(
    c,
    [
      [4.2, -8.8 + sq * 1.5],
      [4.7, -11.5 + sq * 1.5],
      [6.3, -9.4 + sq * 1.5],
    ],
    p.glow,
  );
  tri(
    c,
    [
      [6, -9.2 + sq * 1.5],
      [7.6, -11.4 + sq * 1.5],
      [8, -8 + sq * 1.5],
    ],
    p.glow,
  );
  dot(c, 6.6, -7.5 + sq * 1.5, 0.5, p.ink);
  c.restore();
}

function present(env: Env, x: number, y: number, rot: number) {
  const { c, p } = env;
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.fillStyle = p.coat;
  c.beginPath();
  c.roundRect(-3.6, -3, 7.2, 6, 1);
  c.fill();
  c.fillStyle = p.glow;
  c.fillRect(-0.6, -3, 1.2, 6);
  c.fillRect(-3.6, -0.6, 7.2, 1.2);
  c.restore();
}

function iceFlat(env: Env, alpha: number) {
  if (alpha <= 0) return;
  const { c, p, W } = env;
  const L = layout(W);
  c.save();
  c.globalAlpha *= alpha;
  ell(c, L.iceX, ground(L.iceX, W) + 1.2, L.iceHW, 2.9, p.ice);
  c.strokeStyle = p.drift;
  c.lineWidth = 0.8;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(L.iceX - L.iceHW * 0.6, ground(L.iceX, W) + 0.8);
  c.lineTo(L.iceX - L.iceHW * 0.2, ground(L.iceX, W) + 0.5);
  c.moveTo(L.iceX + L.iceHW * 0.1, ground(L.iceX, W) + 1.8);
  c.lineTo(L.iceX + L.iceHW * 0.5, ground(L.iceX, W) + 1.5);
  c.stroke();
  c.restore();
}

/** Snow heap that grows in; `grow` 0–1 with a little overshoot. */
function heap(env: Env, x: number, grow: number, rx = 9, ry = 8) {
  if (grow <= 0) return;
  const { c, p, W } = env;
  const k = grow < 1 ? grow * (1 + Math.sin(grow * Math.PI) * 0.18) : 1;
  const y = ground(x, W) + 2;
  c.save();
  c.beginPath();
  c.ellipse(x, y, rx * k, ry * k, 0, Math.PI, TAU);
  c.closePath();
  c.fillStyle = p.drift;
  c.fill();
  c.strokeStyle = p.snowFar;
  c.lineWidth = 0.6;
  c.stroke();
  ell(c, x - rx * 0.55, y - 0.5, rx * 0.5 * k, ry * 0.3 * k, p.drift);
  ell(c, x + rx * 0.6, y - 0.5, rx * 0.45 * k, ry * 0.28 * k, p.drift);
  c.restore();
}

/* ---------- scenes ---------- */

export interface Scene {
  duration: (W: number) => number;
  bg?: (t: number, W: number) => Partial<Bg>;
  draw: (env: Env, t: number) => void;
  /** Funniest moments (seconds), for screenshots in tests. */
  peaks: (W: number) => number[];
}

/** Pirouette dancer with headphones who slips on the ice. */
const dancer: Scene = (() => {
  const plan = (W: number) => {
    const L = layout(W);
    const iceL = L.iceX - L.iceHW;
    const tA = (iceL + 12) / L.speed;
    const tB = tA + 1.6;
    const tC = tB + 0.7;
    const tD = tC + 1;
    const xs = iceL + L.iceHW * 0.8;
    return { L, iceL, tA, tB, tC, tD, xs, tEnd: tD + (W + 14 - xs) / L.speed };
  };
  return {
    duration: (W) => plan(W).tEnd + 0.1,
    peaks: (W) => [plan(W).tA + 0.9],
    draw(env, t) {
      const { W } = env;
      const { L, iceL, tA, tB, tC, tD, xs } = plan(W);
      iceFlat(env, smooth(seg(t, tA - 1.6, tA - 0.8)));
      let x: number;
      const o: PersonOpts = { x: 0, y: 0, hat: 'phones' };
      if (t < tA) {
        x = -12 + L.speed * t;
        const ph = x * 0.8;
        o.legs = [Math.sin(ph) * 0.8, -Math.sin(ph) * 0.8];
        o.arms = [1.1 + Math.sin(t * 9) * 0.5, 1.1 - Math.sin(t * 9) * 0.5];
        o.lift = Math.abs(Math.sin(t * 9)) * 1.1;
        o.tilt = Math.sin(t * 9) * 0.16;
      } else if (t < tB) {
        const u = seg(t, tA, tB);
        x = lerp(iceL + 4, xs, smooth(u));
        const f = Math.sin(t * 15);
        o.legs = [f * 0.9, -f * 0.9];
        o.lift = Math.sin(u * Math.PI) * 2.6;
        if (u < 0.22) {
          o.rot = -0.45 * Math.sin((u / 0.22) * Math.PI);
          o.arms = [2.7 + f * 0.4, 2.3 - f * 0.4];
        } else {
          o.yaw = smooth(seg(u, 0.2, 1)) * 2 * TAU;
          o.arms = [1.6, 1.6];
          o.legs = [0.35 * f, -0.35 * f];
        }
      } else if (t < tC) {
        const u = seg(t, tB, tC);
        x = xs;
        const w = Math.sin(u * 17) * (1 - u);
        o.rot = w * 0.3;
        o.arms = [1.6 + w, 1.6 - w];
        o.legs = [w * 0.4, -w * 0.4];
      } else if (t < tD) {
        const u = seg(t, tC, tD);
        x = xs;
        o.rot = 1.0 * Math.sin(u * Math.PI);
        o.arms = [1.3 * Math.sin(u * Math.PI), -0.2];
      } else {
        x = xs + L.speed * (t - tD);
        const ph = x * 0.8;
        o.legs = [Math.sin(ph) * 0.8, -Math.sin(ph) * 0.8];
        o.arms = [1.1 + Math.sin(t * 9) * 0.5, 1.1 - Math.sin(t * 9) * 0.5];
        o.lift = Math.abs(Math.sin(t * 9)) * 1.1;
        o.tilt = Math.sin(t * 9) * 0.16;
      }
      o.x = x;
      o.y = ground(x, W);
      person(env, o);
    },
  };
})();

/** The snowman sneezes, a hare runs off with the carrot. */
const sneeze: Scene = (() => {
  const plan = (W: number) => {
    const L = layout(W);
    const sx = L.snowmanX;
    const yb = snowmanBase(W);
    const xn = sx + 20;
    const vh = Math.max(75, W * 0.45);
    const tH = 2.3;
    const dist = W + 12 - xn;
    const tA = tH + dist / vh;
    const tL = tA + 1.2;
    const tEnd = tL + dist / vh + 0.3;
    return { sx, yb, xn, vh, tH, dist, tA, tL, tEnd, headY: yb - 19.8 * SNOWMAN_K };
  };
  const harePos = (W: number, t: number) => {
    const { xn, vh, tH, dist, tA, tL } = plan(W);
    const hops = Math.max(3, Math.round(dist / 17));
    if (t < tH) return null;
    if (t < tA) {
      const u = seg(t, tH, tA);
      return {
        x: lerp(W + 12, xn + 5, u),
        hop: Math.abs(Math.sin(u * hops * Math.PI)) * 5,
        dir: -1 as const,
        moving: true,
      };
    }
    if (t < tL) return { x: xn + 5, hop: 0, dir: -1 as const, moving: false };
    const u = seg(t, tL, tL + dist / vh);
    return {
      x: lerp(xn + 5, W + 12, u),
      hop: Math.abs(Math.sin(u * hops * Math.PI)) * 5,
      dir: 1 as const,
      moving: true,
    };
  };
  return {
    duration: (W) => plan(W).tEnd,
    peaks: (W) => [2.5, plan(W).tA + 0.5],
    bg(t, W) {
      const { tEnd, tA } = plan(W);
      const hp = harePos(W, t);
      const shiver = seg(t, 0.2, 1.1) * (1 - seg(t, 1.1, 1.3));
      let tilt = -0.28 * smooth(seg(t, 1.1, 1.85));
      if (t >= 1.9) tilt = 0.4 * Math.exp(-(t - 1.9) * 5) * Math.cos((t - 1.9) * 14);
      return {
        nose: t < 1.9 ? 1 : smooth(seg(t, tEnd - 1.1, tEnd - 0.3)),
        headTilt: tilt,
        headDx: Math.sin(t * 55) * 0.35 * shiver,
        look: hp && t < tA + 1.4 ? -0.9 : 0,
      };
    },
    draw(env, t) {
      const { W } = env;
      const { sx, headY, xn, tA, tL } = plan(W);
      // Carrot in flight, then on the ground until the hare takes it.
      if (t >= 1.9 && t < tA) {
        const u = seg(t, 1.9, 2.9);
        const gy = ground(xn, W) - 0.8;
        const x = lerp(sx + 3.6, xn, u);
        const y = lerp(headY + 1.5, gy, u * u * 0.4 + u * 0.6) - 10 * 4 * u * (1 - u);
        env.c.save();
        env.c.translate(x, y);
        env.c.rotate(u < 1 ? u * 9 : 0.1);
        tri(
          env.c,
          [
            [-3, -0.7],
            [3, 0],
            [-3, 0.7],
          ],
          env.p.carrot,
          0.8,
        );
        env.c.restore();
      }
      const hp = harePos(W, t);
      if (hp) {
        const nibbling = t >= tA && t < tL;
        // Sitting upright, it nibbles the carrot down by a third; then it carries the rest away.
        const carrot = nibbling ? 1 - 0.4 * seg(t, tA + 0.1, tL - 0.1) : t >= tL ? 0.6 : 0;
        hare(
          env,
          hp.x,
          ground(hp.x, W) - hp.hop,
          hp.dir,
          hp.moving ? 0.7 * Math.abs(Math.sin(t * 20)) : 0,
          !hp.moving,
          nibbling ? Math.sin(t * 24) : 0,
          carrot,
        );
      }
    },
  };
})();

/** Sled slides downhill, stops dead at a snow heap; the child dives in head first. */
const sled: Scene = (() => {
  const Ts = 2.3;
  const fly = 0.85;
  const plan = (W: number) => {
    const xs = W * 0.28;
    const xh = xs + 21;
    const tP = Ts + fly + 1.7;
    return { xs, xh, tP, tEnd: tP + 0.5 + 1.5 };
  };
  const slope = (x: number, W: number) => Math.atan2(nearY(x + 1, W) - nearY(x - 1, W), 2);
  return {
    duration: (W) => plan(W).tEnd,
    peaks: (W) => [Ts + fly + 0.9],
    draw(env, t) {
      const { W, c, p } = env;
      const { xs, xh, tP } = plan(W);
      const x = t < Ts ? -16 + (xs + 16) * (t / Ts) ** 2 : xs;
      const surface = nearY(x, W) + 2;
      let ang = slope(x, W);
      if (t >= Ts) ang += -0.3 * Math.exp(-(t - Ts) * 7) * Math.cos((t - Ts) * 16);
      // Sled: runner, plank.
      c.save();
      c.translate(x, surface);
      c.rotate(ang);
      c.strokeStyle = p.fur;
      c.lineWidth = 1.3;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-7, -0.8);
      c.lineTo(6, -0.8);
      c.quadraticCurveTo(9.5, -0.8, 9, -3.6);
      c.stroke();
      c.fillStyle = p.coat;
      c.beginPath();
      c.roundRect(-6.5, -3.6, 13, 2.2, 1);
      c.fill();
      c.restore();
      heap(env, xh, smooth(seg(t, 0.2, 0.9)));
      const sit = (px: number, py: number, rot: number) =>
        person(env, {
          x: px,
          y: py,
          rot,
          legs: [1.45, 1.35],
          arms: [2.6 + Math.sin(t * 13) * 0.35, 2.3 - Math.sin(t * 13) * 0.35],
          hat: 'beanie',
        });
      if (t < Ts) {
        sit(x + Math.sin(ang) * -3, surface - 3.4, ang);
        return;
      }
      const fl = seg(t, Ts, Ts + fly);
      if (fl < 1) {
        // Flight: head over heels towards the heap.
        const hipEnd = ground(xh, W) - 12;
        const px = lerp(xs, xh, fl);
        const hip = lerp(surface - 9.4, hipEnd, fl) - 11 * 4 * fl * (1 - fl);
        person(env, {
          x: px,
          y: hip + 6,
          rot: Math.PI * 1.02 * fl,
          legs: [1.2 - fl * 1.3, 0.9 - fl * 1.1],
          arms: [2.4, 2.8],
          hat: 'beanie',
        });
        return;
      }
      const buried = t < tP;
      if (buried) {
        const w = Math.sin(t * 13);
        person(env, {
          x: xh,
          y: ground(xh, W) - 12 + 6,
          rot: Math.PI,
          legs: [w * 0.55, -w * 0.55],
          arms: [2.6, 2.4],
          hat: 'beanie',
        });
      } else {
        const u = seg(t, tP, tP + 0.5);
        const pop = smooth(u);
        person(env, {
          x: xh,
          y: ground(xh, W) - 12 + 6 + pop * 3,
          rot: Math.PI * (1 - pop),
          lift: pop * 2,
          legs: [0, 0],
          arms: u < 1 ? [2.6, 2.4] : [2.9 + Math.sin(t * 12) * 0.4, 0.4],
          hat: u > 0.6 ? 'snow' : 'beanie',
        });
      }
      heap(env, xh, 1);
      puff(env, xh, ground(xh, W) - 6, seg(t, Ts + fly, Ts + fly + 0.6), 1.1);
      puff(env, xh, ground(xh, W) - 7, seg(t, tP, tP + 0.6), 0.9);
    },
  };
})();

/** Reindeer steps on the ice, all four legs go their own way; it gives up and slides off. */
const reindeerScene: Scene = (() => {
  const plan = (W: number) => {
    const L = layout(W);
    const iceL = L.iceX - L.iceHW;
    const tA = (iceL + 16) / L.speed;
    const tB = tA + 1.8;
    const tC = tB + 0.5;
    const x1 = iceL + L.iceHW * 0.5;
    const vs = L.speed * 0.8;
    return { L, iceL, tA, tB, tC, x1, vs, tEnd: tC + (W + 26 - x1) / vs + 0.1 };
  };
  return {
    duration: (W) => plan(W).tEnd,
    peaks: (W) => [plan(W).tA + 1.3],
    draw(env, t) {
      const { W } = env;
      const { L, iceL, tA, tB, tC, x1, vs } = plan(W);
      iceFlat(env, smooth(seg(t, tA - 1.6, tA - 0.8)));
      let x: number;
      let legs: [number, number, number, number];
      let dy = 0;
      let rot = 0;
      let happy = false;
      if (t < tA) {
        x = -16 + L.speed * t;
        const ph = x * 0.7;
        legs = [Math.sin(ph) * 0.7, -Math.sin(ph) * 0.7, -Math.sin(ph) * 0.7, Math.sin(ph) * 0.7];
      } else if (t < tB) {
        const u = seg(t, tA, tB);
        x = lerp(iceL + 6, x1, smooth(u));
        const k = 0.5 + 0.9 * u;
        legs = [0, 1, 2, 3].map((i) => Math.sin(t * 9 + i * 1.9) * k * (i % 2 ? -1 : 1)) as [
          number,
          number,
          number,
          number,
        ];
        dy = Math.abs(Math.sin(t * 9)) * 0.8 + u * 1.5;
        rot = Math.sin(t * 7) * 0.12 * u;
      } else {
        const u = smooth(seg(t, tB, tC));
        x = t < tC ? x1 : x1 + vs * (t - tC);
        legs = [lerp(0.5, 1.25, u), lerp(-0.4, 0.9, u), lerp(0.4, -1.2, u), lerp(-0.5, -0.9, u)];
        dy = 1.5 + 2.4 * u;
        rot = Math.sin(t * 3) * 0.03;
        happy = true;
      }
      reindeer(env, { x, y: ground(x, W), legs, dy, rot, happy });
    },
  };
})();

/** A snowball misses its target, hits the roof; the roof snow buries the thrower. */
const avalanche: Scene = (() => {
  const plan = (W: number) => {
    const L = layout(W);
    const { hx, hb } = houseBase(W);
    const xt = hx - 26;
    const tA = (xt + 12) / L.speed;
    const tThrow = tA + 0.45;
    const tHit = tThrow + 0.75;
    const tSlide = tHit + 0.55;
    const tFall = tSlide + 0.5;
    const tBury = tFall + 0.45;
    const tEnd = tBury + 2.7;
    return { L, hx, hb, xt, tA, tThrow, tHit, tSlide, tFall, tBury, tEnd };
  };
  return {
    duration: (W) => plan(W).tEnd,
    peaks: (W) => [plan(W).tBury + 1],
    bg(t, W) {
      const { tSlide, tEnd, tHit } = plan(W);
      const shake = t > tHit && t < tSlide ? Math.sin(t * 70) * 0.5 : 0;
      const snow = t < tSlide ? 1 : smooth(seg(t, tEnd - 1.2, tEnd - 0.3));
      return { roofSnow: snow, roofShake: shake };
    },
    draw(env, t) {
      const { W, c, p } = env;
      const { L, hx, hb, xt, tA, tThrow, tHit, tSlide, tFall, tBury, tEnd } = plan(W);
      const k = houseBase(W).k;
      const HX = (dx: number) => hx + k * dx;
      const HY = (dy: number) => hb + k * dy;
      const gy = ground(xt, W);
      if (t < tBury) {
        const x = t < tA ? -12 + L.speed * t : xt;
        const o: PersonOpts = { x, y: ground(x, W), hat: 'beanie' };
        if (t < tA) {
          const ph = x * 0.8;
          o.legs = [Math.sin(ph) * 0.8, -Math.sin(ph) * 0.8];
          o.arms = [0.5, -0.5];
        } else if (t < tThrow) {
          o.arms = [-1.1 * smooth(seg(t, tA, tThrow)) - 0.2, 0.3];
          o.rot = -0.2;
        } else if (t < tHit) {
          o.arms = [2.5 * seg(t, tThrow, tThrow + 0.12) + 0.2, 0.2];
          o.rot = 0.15;
        } else {
          // Oops: arms up, head back to look at the roof.
          o.arms = [2.2, 2.4];
          o.tilt = -0.4;
          o.rot = -0.1 + Math.sin(t * 40) * 0.04 * seg(t, tSlide, tFall);
        }
        person(env, o);
      }
      // The snowball.
      if (t >= tThrow + 0.1 && t < tHit) {
        const u = seg(t, tThrow + 0.1, tHit);
        const x0 = xt + 4;
        const y0 = gy - 16;
        const x1 = HX(-5);
        const y1 = HY(-19);
        dot(c, lerp(x0, x1, u), lerp(y0, y1, u) - 9 * 4 * u * (1 - u), 1.6, p.drift);
      }
      puff(env, HX(-5), HY(-19), seg(t, tHit, tHit + 0.5), 0.8);
      // The slab of roof snow slides off, falls, lands.
      if (t >= tSlide && t < tFall + 0.45) {
        const s = seg(t, tSlide, tFall);
        let x: number;
        let y: number;
        let rot: number;
        if (t < tFall) {
          const e = s * s;
          x = lerp(HX(-7), HX(-17), e);
          y = lerp(HY(-19), HY(-11.5), e);
          rot = -0.9;
        } else {
          const f = seg(t, tFall, tFall + 0.45);
          x = lerp(HX(-17), xt, f);
          y = lerp(HY(-11.5), gy - 15, f * f);
          rot = lerp(-0.9, 0, f);
        }
        c.save();
        c.translate(x, y);
        c.rotate(rot);
        ell(c, 0, 0, 8 - s * 2, 2.4, p.drift);
        c.restore();
      }
      if (t >= tBury) {
        const g = smooth(seg(t, tBury, tBury + 0.25));
        const bounce = 1 + 0.1 * Math.sin(seg(t, tBury, tBury + 0.5) * Math.PI);
        c.save();
        c.translate(xt, gy + 1);
        c.scale(1, bounce);
        c.beginPath();
        c.ellipse(0, 0, 8.4 * g, 10.5 * g, 0, Math.PI, TAU);
        c.fillStyle = p.drift;
        c.fill();
        c.strokeStyle = p.snowFar;
        c.lineWidth = 0.6;
        c.stroke();
        c.restore();
        // Two eyes looking around, one blink.
        const lookX = Math.sin((t - tBury) * 2.2) * 1.2;
        const blink = (t - tBury) % 1.6 > 1.45;
        for (const ex of [-2.2, 2.2]) {
          if (blink)
            limb(c, xt + ex + lookX - 0.9, gy - 6.5, xt + ex + lookX + 0.9, gy - 6.5, 0.8, p.ink);
          else dot(c, xt + ex + lookX, gy - 6.5, 1, p.ink);
        }
        puff(env, xt, gy - 5, seg(t, tBury, tBury + 0.7), 1.2);
      }
      void tEnd;
    },
  };
})();

/** Penguin with a little suitcase studies a map, turns it, gives up and walks back. */
const penguinScene: Scene = (() => {
  const plan = (W: number) => {
    const v = Math.max(35, W * 0.22);
    const xp = W * 0.36;
    const tA = (xp + 14) / v;
    const t1 = tA + 0.8;
    const t2 = t1 + 0.7;
    const t3 = t2 + 0.9;
    const t4 = t3 + 0.7;
    const t5 = t4 + 0.4;
    return { v, xp, tA, t1, t2, t3, t4, t5, tEnd: t5 + (xp + 16) / v };
  };
  return {
    duration: (W) => plan(W).tEnd,
    peaks: (W) => [plan(W).t2 + 0.3],
    draw(env, t) {
      const { W, c, p } = env;
      const { v, xp, tA, t1, t2, t3, t4, t5 } = plan(W);
      let x: number;
      let dir: 1 | -1 = 1;
      let walking = false;
      if (t < tA) {
        x = -14 + v * t;
        walking = true;
      } else if (t < t5) x = xp;
      else {
        x = xp - v * (t - t5);
        dir = -1;
        walking = true;
      }
      if (t >= t4 && t < t5) dir = t < t4 + 0.2 ? 1 : -1;
      const y = ground(x, W);
      const wob = walking ? Math.sin(x * 0.9) : 0;
      let head = 0;
      let mapRot = 0;
      let showMap = false;
      let scratch = false;
      if (t >= tA && t < t5) {
        showMap = t < t3 + 0.05 || t >= t4;
        if (t < t3) {
          showMap = true;
          head = t < t1 ? 0 : t < t2 ? -0.35 : 0.35;
          mapRot = Math.PI * smooth(seg(t, t1 + 0.1, t1 + 0.6));
          if (t < t1) head = -0.35;
        } else if (t < t4) {
          scratch = true;
          head = 0.2;
          mapRot = Math.PI;
        } else {
          showMap = false;
        }
      }
      c.save();
      c.translate(x, y - Math.abs(wob) * 0.6);
      c.scale(FIG * dir, FIG);
      c.rotate(wob * 0.14);
      // Suitcase at the side while walking or waiting.
      if (!showMap || scratch) {
        c.fillStyle = p.fur;
        c.beginPath();
        c.roundRect(-9, -5, 6, 4.6, 0.8);
        c.fill();
        limb(c, -7.7, -5, -7.7, -6.4, 0.7, p.drift);
        limb(c, -7.7, -6.4, -4.8, -6.4, 0.7, p.drift);
      }
      ell(c, 0, -7.6, 4.7, 7.7, p.drift);
      ell(c, 0, -7.6, 4, 7, p.ink);
      dot(c, 0, -14.6, 3.5, p.drift);
      dot(c, 0, -14.6, 2.9, p.ink);
      ell(c, 1.2, -7, 2.5, 4.8, p.drift);
      tri(
        c,
        [
          [2.2, -14.9 + head * 2],
          [5.8, -14 + head * 2],
          [2.2, -13.2 + head * 2],
        ],
        p.carrot,
      );
      dot(c, 1.2 + head, -15.2, 0.7, p.drift);
      dot(c, 1.5 + head, -15.2, 0.35, p.ink);
      ell(c, -1.4, -0.7, 1.8, 0.8, p.carrot);
      ell(c, 2, -0.7, 1.8, 0.8, p.carrot);
      // Flipper(s).
      if (scratch) limb(c, 2.5, -10, 3.6, -15.5 + Math.sin(t * 22) * 0.8, 1.5, p.ink);
      else limb(c, -3.5, -10, -5, -5.6 + (walking ? Math.sin(x * 0.9) * 1.2 : 0), 1.5, p.ink);
      if (showMap) {
        c.save();
        c.translate(4.8, -9.5);
        c.rotate(mapRot);
        c.fillStyle = p.drift;
        c.beginPath();
        c.roundRect(-4, -3, 8, 6, 0.8);
        c.fill();
        c.strokeStyle = p.coat2;
        c.lineWidth = 0.7;
        c.beginPath();
        c.moveTo(-3, 1.5);
        c.lineTo(-1, -1);
        c.lineTo(1, 1);
        c.lineTo(3, -1.6);
        c.stroke();
        dot(c, 3, -1.6, 0.8, p.coat);
        c.restore();
        limb(c, 2, -9.4, 3.8, -9.4, 1.5, p.ink);
      }
      c.restore();
    },
  };
})();

/** A tiny sleigh far above drops a parcel; a fox sniffs at it and carries it off. */
const gift: Scene = (() => {
  const tS = 4.2;
  const plan = (W: number) => {
    const dropX = W * 0.3;
    const tD = ((dropX + 30) / (W + 60)) * tS;
    const tL = tD + 1;
    const xg = dropX + 5;
    const vf = Math.max(65, W * 0.4);
    const tF = 1.3;
    const tA = Math.max(tF + (W + 14 - xg - 9) / vf, tL + 0.3);
    const t1 = tA + 1.1;
    const t2 = t1 + 1;
    const t3 = t2 + 0.35;
    return {
      dropX,
      tD,
      tL,
      xg,
      vf,
      tF,
      tA,
      t1,
      t2,
      t3,
      tEnd: t3 + (W + 24 - xg) / (vf * 0.95) + 0.1,
    };
  };
  return {
    duration: (W) => plan(W).tEnd,
    peaks: (W) => [plan(W).tD + 0.7, plan(W).t1 + 0.5],
    draw(env, t) {
      const { W, H, c, p } = env;
      const { dropX, tD, tL, xg, vf, tF, tA, t1, t2, t3 } = plan(W);
      const lane = -(H - 9);
      // Sleigh: small, hazy, far away (amber at low opacity keeps the title text readable).
      if (t < tS) {
        const sx = -30 + (W + 60) * (t / tS);
        const sy = lane + Math.sin(t * 2.4) * 1.6;
        c.save();
        c.globalAlpha *= 0.5;
        c.translate(sx, sy);
        c.scale(0.6, 0.6);
        c.fillStyle = p.coat;
        c.strokeStyle = p.coat;
        c.lineCap = 'round';
        c.lineWidth = 0.9;
        c.beginPath();
        c.moveTo(-9, -3);
        c.lineTo(3, -3);
        c.lineTo(1, 1);
        c.lineTo(-7.5, 1);
        c.closePath();
        c.fill();
        c.beginPath();
        c.moveTo(-9.5, 3);
        c.lineTo(2.5, 3);
        c.quadraticCurveTo(5, 3, 4.5, 0.5);
        c.stroke();
        ell(c, -4, -4.4, 2.5, 1.7, p.coat);
        for (const [dx, ph] of [
          [10, 0],
          [17, 1.5],
        ] as const) {
          ell(c, dx, -1.2, 3, 1.5, p.coat);
          dot(c, dx + 3, -3.2, 1.1, p.coat);
          limb(c, dx - 1.6, -0.4, dx - 1.6 + Math.sin(t * 9 + ph) * 1.6, 2.4, 0.8, p.coat);
          limb(c, dx + 1.6, -0.4, dx + 1.6 - Math.sin(t * 9 + ph) * 1.6, 2.4, 0.8, p.coat);
        }
        limb(c, 3, -1.4, 9, -1.4, 0.5, p.coat);
        c.restore();
      }
      // The parcel.
      const gy = ground(xg, W) - 1.5;
      if (t >= tD && t < tL) {
        const u = seg(t, tD, tL);
        const y0 = lane + 3;
        present(env, lerp(dropX, xg, u), lerp(y0, gy, u * u), u * 3.2);
      }
      puff(env, xg, gy, seg(t, tL, tL + 0.6), 0.8);
      const carried = t >= t2 + 0.1;
      // Fox.
      const dirIn = t < t3 ? -1 : 1;
      let fx: number;
      if (t < tF) fx = NaN;
      else if (t < tA) fx = lerp(W + 14, xg + 9, seg(t, tF, tA));
      else if (t < t3) fx = xg + 9;
      else fx = xg + 9 + vf * 0.95 * (t - t3);
      if (t >= tL && !carried) present(env, xg, gy + 0.2, 0.1);
      if (!Number.isNaN(fx)) {
        let head = 0;
        let look = 0;
        if (t >= tA && t < t1) head = 2.2 + Math.sin(t * 16) * 1.2;
        else if (t >= t1 && t < t2) look = Math.sin(seg(t, t1, t2) * TAU * 1.3) * 3;
        const moving = t < tA || t >= t3;
        const dir = t >= t1 && t < t2 && look > 0 ? (1 as const) : (dirIn as 1 | -1);
        const fy = ground(fx, W);
        fox(env, fx, fy, t >= t1 && t < t2 ? -1 : dir, head, look, moving ? fx * 1 : 0);
        if (carried) present(env, fx + 7, fy - 5.5, 0);
      }
    },
  };
})();

/** Cat chases a big snowflake, jumps, misses and lands in a heap: only the tail sticks out. */
const catScene: Scene = (() => {
  const tK = 2.6;
  const tJ = 3.2;
  const fly = 0.7;
  const plan = (W: number) => {
    const x0 = W * 0.06;
    const hover = { x: W * 0.34, y: -20 };
    const xh = hover.x + 5;
    return { x0, hover, xh, tEnd: tJ + fly + 2 + 0.4 };
  };
  const flake = (W: number, t: number) => {
    const { x0, hover } = plan(W);
    let x = lerp(x0, hover.x, seg(t, 0, tJ)) + Math.sin(t * 2.3) * 2.5;
    let y = lerp(-27, hover.y, seg(t, 0, tJ)) + Math.sin(t * 3.1) * 1;
    if (t > tJ + 0.2) {
      const u = seg(t, tJ + 0.2, tJ + 2.6);
      x += u * 0.2 * W + 6 * smooth(seg(t, tJ + 0.2, tJ + 0.5));
      y -= 6 * smooth(seg(t, tJ + 0.2, tJ + 0.5)) - u * 7;
      y += Math.sin(t * 5) * 0.6;
    }
    return { x, y };
  };
  return {
    duration: (W) => plan(W).tEnd,
    peaks: () => [tJ + fly + 0.9],
    draw(env, t) {
      const { W, c, p } = env;
      const { xh } = plan(W);
      const f = flake(W, t);
      // Snowflake: a bigger one with six arms, turning slowly.
      c.save();
      c.translate(f.x, f.y);
      c.rotate(t * 1.4);
      c.strokeStyle = p.drift;
      c.lineWidth = 1.1;
      c.lineCap = 'round';
      c.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI;
        c.moveTo(Math.cos(a) * 3, Math.sin(a) * 3);
        c.lineTo(-Math.cos(a) * 3, -Math.sin(a) * 3);
      }
      c.stroke();
      c.restore();
      heap(env, xh, smooth(seg(t, tK - 0.4, tK + 0.2)));
      const wag = t * 9;
      if (t < tJ) {
        const follow = Math.min(-12 + Math.max(40, W * 0.3) * t, f.x - 14);
        const crouch = seg(t, tK, tJ);
        const x = follow;
        cat(env, x, ground(x, W), {
          phase: x * 0.9,
          squash: smooth(seg(t, tK, tK + 0.3)),
          wag: crouch > 0 ? wag * 1.6 : t * 3,
        });
        return;
      }
      const x0 = Math.min(-12 + Math.max(40, W * 0.3) * tJ, flake(W, tJ).x - 14);
      const u = seg(t, tJ, tJ + fly);
      if (u < 1) {
        const x = lerp(x0, xh, u);
        const y = lerp(ground(x0, W), ground(xh, W) - 4, u) - 12 * 4 * u * (1 - u);
        cat(env, x, y, { rot: lerp(-0.5, 0.9, u), squash: -0.6 + u * 0.4, phase: 1, wag });
        return;
      }
      // The cat dives in: first its back, then only the tail is left.
      const d = seg(t, tJ + fly, tJ + fly + 0.35);
      if (d < 1)
        cat(env, xh, lerp(ground(xh, W) - 4, ground(xh, W) - 1, d), { rot: 1.1, squash: 0.3, wag });
      heap(env, xh, 1);
      puff(env, xh, ground(xh, W) - 6, seg(t, tJ + fly, tJ + fly + 0.6));
      const wave = Math.sin(wag * 1.1) * 0.5 * smooth(seg(t, tJ + fly + 0.2, tJ + fly + 0.5));
      c.save();
      c.translate(xh - 1, ground(xh, W) - 5);
      c.strokeStyle = p.glow;
      c.lineWidth = 2;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(Math.sin(wave * 2) * 5, -4, Math.sin(wave * 2 + 1) * 7, -8.5);
      c.stroke();
      c.restore();
    },
  };
})();

export const SCENES: Record<SceneId, Scene> = {
  dancer,
  sneeze,
  sled,
  reindeer: reindeerScene,
  avalanche,
  penguin: penguinScene,
  gift,
  cat: catScene,
};

/** Fade for the whole scene layer: in at the start, out at the end. */
export function envelope(t: number, duration: number) {
  return smooth(seg(t, 0, 0.3)) * (1 - smooth(seg(t, duration - 0.5, duration)));
}
