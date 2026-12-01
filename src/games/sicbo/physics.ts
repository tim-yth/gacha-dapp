// Decorative rigid-body dice for the sic bo shaker. Units: die edge = 1;
// x right, y toward the viewer, z up (the same axes as the CSS floor plane).
// The tray is a felt disc with a low wall, closed by a glass dome. Dice hit the
// floor, wall and dome at their corners and each other as spheres.
//
// The server decides the faces. The final roll is simulated to rest first;
// each die's labels are then rotated (a proper die rotation, so opposite faces
// still add up to 7) so the face that lands up shows the server's number.
import { uiRandom, uiRandomInt } from '../roulette/g3/util';

export type V3 = [number, number, number];
export type Quat = [number, number, number, number]; // w, x, y, z

/** Felt radius, rim height and dome size in die units. */
export const TRAY_R = 2.35;
export const RIM_H = 0.42;
export const DOME_H = 1.95;

export const SIM_DT = 1 / 240;
const G = 50;
const INV_I = 6; // unit cube of unit mass: I = 1/6 about any axis
const SPHERE = 0.72; // die-die contact radius (keeps resting dice apart)
const E_FLOOR = 0.4;
const E_WALL = 0.42;
const E_DIE = 0.5;
const MU_FLOOR = 0.42;
const MU_DIE = 0.12;

export interface Die {
  p: V3;
  v: V3;
  q: Quat;
  w: V3;
  rest: boolean;
}

export type HitKind = 'floor' | 'wall' | 'die';
export interface Hit {
  t: number;
  die: number;
  kind: HitKind;
  j: number;
}

const CORNERS: V3[] = [];
for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) CORNERS.push([x, y, z]);
const UP: V3 = [0, 0, 1];
const M = new Float64Array(9);

/** Row-major rotation matrix of q (written into out). */
export function mat(q: Quat, out: Float64Array | number[] = new Float64Array(9)) {
  const [w, x, y, z] = q;
  out[0] = 1 - 2 * (y * y + z * z);
  out[1] = 2 * (x * y - w * z);
  out[2] = 2 * (x * z + w * y);
  out[3] = 2 * (x * y + w * z);
  out[4] = 1 - 2 * (x * x + z * z);
  out[5] = 2 * (y * z - w * x);
  out[6] = 2 * (x * z - w * y);
  out[7] = 2 * (y * z + w * x);
  out[8] = 1 - 2 * (x * x + y * y);
  return out;
}

/* ---------------- quaternion helpers ---------------- */

export function rot(q: Quat, v: V3): V3 {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

export function qmul(a: Quat, b: Quat): Quat {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}

export function qnorm(q: Quat): Quat {
  const n = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1;
  q[0] /= n;
  q[1] /= n;
  q[2] /= n;
  q[3] /= n;
  return q;
}

export function qaxis(ax: V3, angle: number): Quat {
  const n = Math.hypot(ax[0], ax[1], ax[2]) || 1;
  const s = Math.sin(angle / 2) / n;
  return [Math.cos(angle / 2), ax[0] * s, ax[1] * s, ax[2] * s];
}

/** Normalised lerp, good enough between close samples. */
export function qlerp(a: Quat, b: Quat, t: number): Quat {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  return qnorm([a[0] + (s * b[0] - a[0]) * t, a[1] + (s * b[1] - a[1]) * t, a[2] + (s * b[2] - a[2]) * t, a[3] + (s * b[3] - a[3]) * t]);
}

function integrateQ(q: Quat, w: V3, dt: number) {
  const [qw, qx, qy, qz] = q;
  const h = 0.5 * dt;
  q[0] = qw + h * (-w[0] * qx - w[1] * qy - w[2] * qz);
  q[1] = qx + h * (w[0] * qw + w[1] * qz - w[2] * qy);
  q[2] = qy + h * (w[1] * qw + w[2] * qx - w[0] * qz);
  q[3] = qz + h * (w[2] * qw + w[0] * qy - w[1] * qx);
  qnorm(q);
}

/** Rotation that brings world vector `up` onto +z. */
function alignUp(up: V3): Quat {
  const c = Math.max(-1, Math.min(1, up[2]));
  const ax: V3 = [up[1], -up[0], 0];
  if (Math.hypot(ax[0], ax[1]) < 1e-9) return c > 0 ? [1, 0, 0, 0] : [0, 1, 0, 0];
  return qaxis(ax, Math.acos(c));
}

/** World direction of the body axis that points most upward (signed). */
export function upAxis(q: Quat): { face: number; dir: V3 } {
  let best = 0;
  let face = 4;
  let dir: V3 = [0, 0, 1];
  for (let a = 0; a < 3; a++) {
    const e: V3 = [0, 0, 0];
    e[a] = 1;
    const wv = rot(q, e);
    if (Math.abs(wv[2]) > Math.abs(best)) {
      best = wv[2];
      face = a * 2 + (wv[2] > 0 ? 0 : 1);
      dir = wv[2] > 0 ? wv : [-wv[0], -wv[1], -wv[2]];
    }
  }
  return { face, dir };
}

/* ---------------- die labels ---------------- */
// Face index: 0 +x · 1 −x · 2 +y (front) · 3 −y · 4 +z (top) · 5 −z.
const STD = [2, 5, 3, 4, 1, 6];

function closePerms(): number[][] {
  const rx = [0, 1, 4, 5, 3, 2]; // +y→+z, +z→−y, −y→−z, −z→+y
  const rz = [2, 3, 1, 0, 4, 5]; // +x→+y, +y→−x, −x→−y, −y→+x
  const key = (p: number[]) => p.join('');
  const seen = new Map<string, number[]>();
  const queue = [[0, 1, 2, 3, 4, 5]];
  while (queue.length) {
    const p = queue.pop()!;
    if (seen.has(key(p))) continue;
    seen.set(key(p), p);
    for (const g of [rx, rz]) queue.push(p.map((f) => g[f]));
  }
  return [...seen.values()];
}

/** All 24 labelings of a proper die (value per face index). */
export const LABELINGS: number[][] = closePerms().map((perm) => {
  const out = new Array<number>(6);
  for (let f = 0; f < 6; f++) out[perm[f]] = STD[f];
  return out;
});

/** A labeling with `value` on face `face` (random among the four). */
export function labelingFor(face: number, value: number): number[] {
  const ok = LABELINGS.filter((l) => l[face] === value);
  return ok[uiRandomInt(ok.length)] ?? LABELINGS[0];
}

/* ---------------- world ---------------- */

export class DiceWorld {
  dice: Die[];
  t = 0;
  /** Extra acceleration from the shaking tray (tray frame). */
  shake: V3 = [0, 0, 0];
  /** Final roll: pull slow dice flat onto a face and gather them gently. */
  assist = false;
  onHit: ((h: Hit) => void) | null = null;
  private hitAcc: number[][] = [];

  constructor(dice: Die[]) {
    this.dice = dice;
  }

  clone(): DiceWorld {
    const w = new DiceWorld(this.dice.map(cloneDie));
    w.t = this.t;
    return w;
  }

  step(dt = SIM_DT) {
    this.t += dt;
    const n = this.dice.length;
    this.hitAcc = this.dice.map(() => [0, 0, 0]);
    for (let i = 0; i < n; i++) this.integrate(this.dice[i], dt);
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) this.container(i);
    this.pairs();
    if (this.assist) for (let i = 0; i < n; i++) this.settle(this.dice[i], dt);
    if (this.onHit) {
      for (let i = 0; i < n; i++) {
        const a = this.hitAcc[i];
        const kinds: HitKind[] = ['floor', 'wall', 'die'];
        for (let k = 0; k < 3; k++) if (a[k] > 0.6) this.onHit({ t: this.t, die: i, kind: kinds[k], j: a[k] });
      }
    }
  }

  get resting() {
    return this.dice.every((d) => d.rest);
  }

  private integrate(d: Die, dt: number) {
    if (d.rest) return;
    d.v[0] += this.shake[0] * dt;
    d.v[1] += this.shake[1] * dt;
    d.v[2] += (this.shake[2] - G) * dt;
    if (this.assist && d.p[2] < 0.62) {
      // a shallow bowl gathers the dice toward the middle
      d.v[0] -= d.p[0] * 3.2 * dt;
      d.v[1] -= d.p[1] * 3.2 * dt;
    }
    d.p[0] += d.v[0] * dt;
    d.p[1] += d.v[1] * dt;
    d.p[2] += d.v[2] * dt;
    integrateQ(d.q, d.w, dt);
    const lin = Math.exp(-0.15 * dt);
    const ang = Math.exp(-0.55 * dt);
    for (let k = 0; k < 3; k++) {
      d.v[k] *= lin;
      d.w[k] *= ang;
    }
  }

  private contact(i: number, r: V3, n: V3, e: number, mu: number, kind: number) {
    const d = this.dice[i];
    const ux = d.v[0] + d.w[1] * r[2] - d.w[2] * r[1];
    const uy = d.v[1] + d.w[2] * r[0] - d.w[0] * r[2];
    const uz = d.v[2] + d.w[0] * r[1] - d.w[1] * r[0];
    const un = ux * n[0] + uy * n[1] + uz * n[2];
    if (un >= 0) return;
    const cx = r[1] * n[2] - r[2] * n[1];
    const cy = r[2] * n[0] - r[0] * n[2];
    const cz = r[0] * n[1] - r[1] * n[0];
    const k = 1 + INV_I * (cx * cx + cy * cy + cz * cz);
    const ee = un > -1.4 ? 0 : e;
    const j = (-(1 + ee) * un) / k;
    d.v[0] += j * n[0];
    d.v[1] += j * n[1];
    d.v[2] += j * n[2];
    d.w[0] += INV_I * j * cx;
    d.w[1] += INV_I * j * cy;
    d.w[2] += INV_I * j * cz;
    let tx = ux - un * n[0];
    let ty = uy - un * n[1];
    let tz = uz - un * n[2];
    const s = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (s > 1e-6) {
      tx /= s;
      ty /= s;
      tz /= s;
      const rx = r[1] * tz - r[2] * ty;
      const ry = r[2] * tx - r[0] * tz;
      const rz = r[0] * ty - r[1] * tx;
      const kt = 1 + INV_I * (rx * rx + ry * ry + rz * rz);
      const jt = Math.min(mu * j, s / kt);
      d.v[0] -= jt * tx;
      d.v[1] -= jt * ty;
      d.v[2] -= jt * tz;
      d.w[0] -= INV_I * jt * rx;
      d.w[1] -= INV_I * jt * ry;
      d.w[2] -= INV_I * jt * rz;
    }
    this.hitAcc[i][kind] += j;
  }

  private container(i: number) {
    const d = this.dice[i];
    if (d.rest) return;
    let floorPen = 0;
    let wallPen = 0;
    let wallN: V3 | null = null;
    const m = mat(d.q, M);
    for (const c of CORNERS) {
      // only the lowest / outermost corners can touch; cheap reject first
      const r: V3 = [m[0] * c[0] + m[1] * c[1] + m[2] * c[2], m[3] * c[0] + m[4] * c[1] + m[5] * c[2], m[6] * c[0] + m[7] * c[1] + m[8] * c[2]];
      const x = d.p[0] + r[0];
      const y = d.p[1] + r[1];
      const z = d.p[2] + r[2];
      if (z < 0) {
        this.contact(i, r, UP, E_FLOOR, MU_FLOOR, 0);
        if (-z > floorPen) floorPen = -z;
      }
      const r2 = x * x + y * y;
      if (z <= RIM_H) {
        if (r2 > TRAY_R * TRAY_R) {
          const rr = Math.sqrt(r2);
          const n: V3 = [-x / rr, -y / rr, 0];
          this.contact(i, r, n, E_WALL, MU_FLOOR, 1);
          if (rr - TRAY_R > wallPen) {
            wallPen = rr - TRAY_R;
            wallN = n;
          }
        }
      } else {
        const zz = z - RIM_H;
        const f = r2 / (TRAY_R * TRAY_R) + (zz * zz) / (DOME_H * DOME_H);
        if (f > 1) {
          const gx = (2 * x) / (TRAY_R * TRAY_R);
          const gy = (2 * y) / (TRAY_R * TRAY_R);
          const gz = (2 * zz) / (DOME_H * DOME_H);
          const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
          const n: V3 = [-gx / gl, -gy / gl, -gz / gl];
          this.contact(i, r, n, E_WALL, MU_FLOOR, 1);
          const pen = (f - 1) / gl;
          if (pen > wallPen) {
            wallPen = pen;
            wallN = n;
          }
        }
      }
    }
    d.p[2] += floorPen;
    if (wallN) {
      d.p[0] += wallN[0] * wallPen;
      d.p[1] += wallN[1] * wallPen;
      d.p[2] += wallN[2] * wallPen;
    }
  }

  private pairs() {
    const ds = this.dice;
    for (let a = 0; a < ds.length; a++) {
      for (let b = a + 1; b < ds.length; b++) {
        const A = ds[a];
        const B = ds[b];
        const dx = B.p[0] - A.p[0];
        const dy = B.p[1] - A.p[1];
        const dz = B.p[2] - A.p[2];
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const min = SPHERE * 2;
        if (dist >= min || dist < 1e-6) continue;
        if (A.rest && B.rest) continue;
        const n: V3 = [dx / dist, dy / dist, dz / dist];
        const ra: V3 = [n[0] * SPHERE, n[1] * SPHERE, n[2] * SPHERE];
        const rb: V3 = [-ra[0], -ra[1], -ra[2]];
        const ua: V3 = [A.v[0] + A.w[1] * ra[2] - A.w[2] * ra[1], A.v[1] + A.w[2] * ra[0] - A.w[0] * ra[2], A.v[2] + A.w[0] * ra[1] - A.w[1] * ra[0]];
        const ub: V3 = [B.v[0] + B.w[1] * rb[2] - B.w[2] * rb[1], B.v[1] + B.w[2] * rb[0] - B.w[0] * rb[2], B.v[2] + B.w[0] * rb[1] - B.w[1] * rb[0]];
        const u: V3 = [ub[0] - ua[0], ub[1] - ua[1], ub[2] - ua[2]];
        const un = u[0] * n[0] + u[1] * n[1] + u[2] * n[2];
        // a resting die only wakes up for a real knock; otherwise it acts as a wall
        if (un < -1.2) {
          A.rest = false;
          B.rest = false;
        }
        const ima = A.rest ? 0 : 1;
        const imb = B.rest ? 0 : 1;
        if (un < 0) {
          const j = (-(1 + E_DIE) * un) / (ima + imb);
          for (let k = 0; k < 3; k++) {
            A.v[k] -= j * n[k] * ima;
            B.v[k] += j * n[k] * imb;
          }
          let t: V3 = [u[0] - un * n[0], u[1] - un * n[1], u[2] - un * n[2]];
          const s = Math.hypot(t[0], t[1], t[2]);
          if (s > 1e-6) {
            t = [t[0] / s, t[1] / s, t[2] / s];
            const kt = (ima + imb) * (1 + INV_I * SPHERE * SPHERE);
            const jt = Math.min(MU_DIE * j, s / kt);
            // friction on B opposes its sliding; A gets the opposite impulse
            const iA: V3 = [t[0] * jt, t[1] * jt, t[2] * jt];
            const ca: V3 = [ra[1] * iA[2] - ra[2] * iA[1], ra[2] * iA[0] - ra[0] * iA[2], ra[0] * iA[1] - ra[1] * iA[0]];
            const cb: V3 = [-(rb[1] * iA[2] - rb[2] * iA[1]), -(rb[2] * iA[0] - rb[0] * iA[2]), -(rb[0] * iA[1] - rb[1] * iA[0])];
            for (let k = 0; k < 3; k++) {
              A.v[k] += iA[k] * ima;
              B.v[k] -= iA[k] * imb;
              A.w[k] += INV_I * ca[k] * ima;
              B.w[k] += INV_I * cb[k] * imb;
            }
          }
          this.hitAcc[a][2] += j;
          this.hitAcc[b][2] += j;
        }
        const corr = (min - dist) / (ima + imb);
        for (let k = 0; k < 3; k++) {
          A.p[k] -= n[k] * corr * ima;
          B.p[k] += n[k] * corr * imb;
        }
      }
    }
  }

  private settle(d: Die, dt: number) {
    if (d.rest) return;
    const m = mat(d.q, M);
    let minZ = Infinity;
    for (const c of CORNERS) {
      const z = d.p[2] + m[6] * c[0] + m[7] * c[1] + m[8] * c[2];
      if (z < minZ) minZ = z;
    }
    const speed = Math.sqrt(d.v[0] * d.v[0] + d.v[1] * d.v[1] + d.v[2] * d.v[2]);
    const spin = Math.sqrt(d.w[0] * d.w[0] + d.w[1] * d.w[1] + d.w[2] * d.w[2]);
    if (minZ > 0.03 || speed > 1.4 || spin > 6) return;
    const { dir } = upAxis(d.q);
    // spring the up face flat, damp the rest
    d.w[0] += dir[1] * 240 * dt;
    d.w[1] += -dir[0] * 240 * dt;
    const damp = Math.exp(-14 * dt);
    d.w[0] *= damp;
    d.w[1] *= damp;
    d.w[2] *= Math.exp(-9 * dt);
    d.v[0] *= Math.exp(-5 * dt);
    d.v[1] *= Math.exp(-5 * dt);
    const ang = Math.acos(Math.max(-1, Math.min(1, dir[2])));
    if (ang < 0.015 && speed < 0.3 && spin < 0.7) restFlat(d);
  }
}

function restFlat(d: Die) {
  const { dir } = upAxis(d.q);
  d.q = qnorm(qmul(alignUp(dir), d.q));
  d.p[2] = 0.5;
  d.v = [0, 0, 0];
  d.w = [0, 0, 0];
  d.rest = true;
}

export function cloneDie(d: Die): Die {
  return { p: [...d.p], v: [...d.v], q: [...d.q], w: [...d.w], rest: d.rest };
}

/** A die resting flat at (x, y) with face `face` up and a yaw (radians). */
export function restingDie(x: number, y: number, yaw: number, face = 4): Die {
  // bring the chosen body face to +z, then turn about z
  const toUp: Record<number, Quat> = {
    0: qaxis([0, 1, 0], -Math.PI / 2),
    1: qaxis([0, 1, 0], Math.PI / 2),
    2: qaxis([1, 0, 0], Math.PI / 2),
    3: qaxis([1, 0, 0], -Math.PI / 2),
    4: [1, 0, 0, 0],
    5: qaxis([1, 0, 0], Math.PI),
  };
  const q = qnorm(qmul(qaxis([0, 0, 1], yaw), toUp[face]));
  return { p: [x, y, 0.5], v: [0, 0, 0], q, w: [0, 0, 0], rest: true };
}

/** Tidy resting spots (triangle) used for the first frame and reduced motion. */
export const TIDY: { x: number; y: number; yaw: number }[] = [
  { x: -0.95, y: 0.55, yaw: -0.21 },
  { x: 0.98, y: 0.5, yaw: 0.14 },
  { x: 0.02, y: -0.78, yaw: 0.35 },
];

/* ---------------- shaking and the final roll ---------------- */

/** Random kick while the shaker is being shaken (dice on or near the floor hop and spin). */
export function kick(world: DiceWorld, strength = 1) {
  for (const d of world.dice) {
    d.rest = false;
    if (d.p[2] > 1.3) continue;
    const a = uiRandom() * Math.PI * 2;
    const h = (2.5 + uiRandom() * 3.5) * strength;
    d.v[0] += Math.cos(a) * h;
    d.v[1] += Math.sin(a) * h;
    d.v[2] += (4 + uiRandom() * 5) * strength;
    for (let k = 0; k < 3; k++) d.w[k] += (uiRandom() * 2 - 1) * 22 * strength;
  }
}

export interface Track {
  /** Samples every SIM_DT: per die p(3) + q(4). */
  frames: Float32Array;
  count: number;
  hits: Hit[];
  /** Body face index that ends up on top, per die. */
  up: number[];
  duration: number;
}

const STRIDE = 7;

function record(world: DiceWorld, frames: number[]) {
  for (const d of world.dice) frames.push(d.p[0], d.p[1], d.p[2], d.q[0], d.q[1], d.q[2], d.q[3]);
}

/** Pose of die `i` at time `t` (seconds) on a track. */
export function sample(track: Track, i: number, t: number): { p: V3; q: Quat } {
  const f = Math.max(0, Math.min(track.count - 1, t / SIM_DT));
  const a = Math.floor(f);
  const b = Math.min(track.count - 1, a + 1);
  const k = f - a;
  const n = track.frames.length / track.count / STRIDE;
  const A = (a * n + i) * STRIDE;
  const B = (b * n + i) * STRIDE;
  const F = track.frames;
  const p: V3 = [F[A] + (F[B] - F[A]) * k, F[A + 1] + (F[B + 1] - F[A + 1]) * k, F[A + 2] + (F[B + 2] - F[A + 2]) * k];
  const q = qlerp([F[A + 3], F[A + 4], F[A + 5], F[A + 6]], [F[B + 3], F[B + 4], F[B + 5], F[B + 6]], k);
  return { p, q };
}

function tidy(world: DiceWorld): boolean {
  const ds = world.dice;
  for (const d of ds) {
    if (!d.rest || d.p[2] > 0.52) return false;
    if (Math.hypot(d.p[0], d.p[1]) > TRAY_R - 0.78) return false;
  }
  for (let a = 0; a < ds.length; a++)
    for (let b = a + 1; b < ds.length; b++) if (Math.hypot(ds[a].p[0] - ds[b].p[0], ds[a].p[1] - ds[b].p[1]) < 1.32) return false;
  return true;
}

/**
 * From the current (shaking) state, toss the dice once more and simulate until
 * they rest. Tries a few tosses and keeps one that ends tidy within the time
 * window, so every roll looks good and takes about as long.
 */
export function finalRoll(world: DiceWorld, minT = 0.75, maxT = 1.7): Track {
  let best: { track: Track; score: number } | null = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const w = world.clone();
    w.shake = [0, 0, 0];
    w.assist = false;
    kick(w, 1.05 + uiRandom() * 0.3);
    const hits: Hit[] = [];
    w.t = 0;
    w.onHit = (h) => hits.push(h);
    const frames: number[] = [];
    record(w, frames);
    // the first try always runs to the end (fallback); later tries stop once they are too slow
    const limit = Math.ceil((best ? maxT + 0.02 : 2.4) / SIM_DT);
    let steps = 0;
    while (steps < limit) {
      // let the dice fly a moment before the settling help kicks in
      w.assist = w.t > 0.55;
      w.step();
      record(w, frames);
      steps++;
      if (w.resting) break;
    }
    if (!w.resting) {
      if (best) continue;
      for (const d of w.dice) restFlat(d);
    }
    // hold the final pose for a beat so playback ends exactly flat
    record(w, frames);
    const count = frames.length / (w.dice.length * STRIDE);
    const track: Track = {
      frames: Float32Array.from(frames),
      count,
      hits,
      up: w.dice.map((d) => upAxis(d.q).face),
      duration: (count - 1) * SIM_DT,
    };
    const score = (tidy(w) ? 0 : 10) + Math.max(0, minT - track.duration) + Math.max(0, track.duration - maxT);
    if (score === 0) return track;
    if (!best || score < best.score) best = { track, score };
  }
  return best!.track;
}
