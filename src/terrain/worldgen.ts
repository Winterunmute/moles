/**
 * Seeded procedural underground generation.
 *
 * Layout: bedrock border everywhere; interior is dirt; value-noise stone
 * blobs (harder, slower to dig); mineral veins as random-walk deposits;
 * a few hidden AIR caves; a guaranteed clear starting chamber on the left
 * with guaranteed mineral veins placed at ring distances (so the slice is
 * always winnable).
 */

import { Mat } from '../data/defs.js';
import { World, TEX_W, TEX_H } from './world.js';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Simple deterministic 2D value noise (smooth, seeded). */
function valueNoise(seed: number): (x: number, y: number) => number {
  const rnd = mulberry32(seed);
  const G = 64;
  const grid = new Float32Array((G + 1) * (G + 1));
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const at = (x: number, y: number) => grid[Math.min(G, Math.max(0, y)) * (G + 1) + Math.min(G, Math.max(0, x))];
  return (fx: number, fy: number) => {
    const gx = fx * G, gy = fy * G;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    const tx = gx - x0, ty = gy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

export const START = { x: Math.round(TEX_W * 0.14), y: Math.round(TEX_H * 0.5) };

export function generateWorld(world: World, seed: number): void {
  const rnd = mulberry32(seed);
  const noise = valueNoise(seed ^ 0x9e3779b9);

  // 1. Fill: bedrock border, dirt interior
  for (let y = 0; y < TEX_H; y++) {
    for (let x = 0; x < TEX_W; x++) {
      const border = x < 4 || y < 4 || x >= TEX_W - 4 || y >= TEX_H - 4;
      world.tex[y * TEX_W + x] = border ? Mat.BEDROCK : Mat.DIRT;
    }
  }

  // 2. Stone blobs via noise threshold (two octaves for lumpiness)
  for (let y = 4; y < TEX_H - 4; y++) {
    for (let x = 4; x < TEX_W - 4; x++) {
      const n = noise(x / TEX_W, y / TEX_H) * 0.6 + noise(x / TEX_W * 3.1 + 0.37, y / TEX_H * 3.1 + 0.71) * 0.4;
      if (n > 0.62) world.tex[y * TEX_W + x] = Mat.STONE;
    }
  }

  // 3. Hidden caves — random-walk AIR pockets the player can breach into
  const caves = 5 + Math.floor(rnd() * 3);
  for (let c = 0; c < caves; c++) {
    let x = 40 + rnd() * (TEX_W - 80), y = 30 + rnd() * (TEX_H - 60);
    const len = 30 + Math.floor(rnd() * 50);
    let r = 6 + rnd() * 6;
    for (let s = 0; s < len; s++) {
      world.stampBlob(x, y, r, Mat.AIR);
      const ang = rnd() * Math.PI * 2;
      x += Math.cos(ang) * 3; y += Math.sin(ang) * 2;
      r = Math.max(4, Math.min(11, r + (rnd() - 0.5) * 2));
      if (x < 20 || x > TEX_W - 20 || y < 15 || y > TEX_H - 15) break;
    }
  }

  // 4. Guaranteed mineral veins at ring distances from the start chamber
  const veins = 5;
  const placed: Array<[number, number, number]> = [];
  for (let v = 0; v < veins; v++) {
    const ang = (v / veins) * Math.PI * 2 + rnd() * 0.8 - 0.4;
    const dist = v === 0 ? 70 : 90 + rnd() * 90; // first vein reachable early
    const x = START.x + Math.cos(ang) * dist;
    const y = START.y + Math.sin(ang) * dist * 0.6; // squash vertically (map is wide)
    placed.push([x, y, 6 + rnd() * 4]);
  }
  // bonus scattered veins
  for (let v = 0; v < 4; v++) {
    placed.push([60 + rnd() * (TEX_W - 120), 25 + rnd() * (TEX_H - 50), 5 + rnd() * 5]);
  }
  for (const [x, y, r] of placed) {
    let vx = x, vy = y, vr = r;
    const steps = 6 + Math.floor(rnd() * 8);
    for (let s = 0; s < steps; s++) {
      world.stampBlob(vx, vy, vr, Mat.MINERAL);
      const ang = rnd() * Math.PI * 2;
      vx += Math.cos(ang) * vr * 0.8; vy += Math.sin(ang) * vr * 0.6;
      vr = Math.max(3, vr - 0.3);
      if (vx < 12 || vx > TEX_W - 12 || vy < 12 || vy > TEX_H - 12) break;
    }
  }

  // 5. Starting chamber — carved clear, slight ellipse
  world.carveEllipse(START.x, START.y, 24, 16);

  // 6. Reset derived state: everything unseen except a shell around the start chamber
  world.seen.fill(0);
  world.revealAround(START.x, START.y, 30);
  world.chunkDirty.fill(1);
  world.navDirty.fill(1);
  world.editSerial++;
}
