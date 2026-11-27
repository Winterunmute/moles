import { describe, it, expect } from 'vitest';
import { World, TEX_W, TEX_H } from '../src/terrain/world.js';
import { generateWorld, START } from '../src/terrain/worldgen.js';
import { Mat } from '../src/data/defs.js';

describe('worldgen', () => {
  it('is deterministic for a given seed', () => {
    const a = new World(), b = new World();
    generateWorld(a, 12345);
    generateWorld(b, 12345);
    expect(Buffer.from(a.tex).equals(Buffer.from(b.tex))).toBe(true);
  });

  it('bedrock border is intact', () => {
    const w = new World();
    generateWorld(w, 777);
    for (let x = 0; x < TEX_W; x++) {
      expect(w.matAt(x, 0)).toBe(Mat.BEDROCK);
      expect(w.matAt(x, TEX_H - 1)).toBe(Mat.BEDROCK);
    }
    for (let y = 0; y < TEX_H; y++) {
      expect(w.matAt(0, y)).toBe(Mat.BEDROCK);
      expect(w.matAt(TEX_W - 1, y)).toBe(Mat.BEDROCK);
    }
  });

  it('starting chamber is carved and revealed', () => {
    const w = new World();
    generateWorld(w, 42);
    for (let dy = -10; dy <= 10; dy++) {
      for (let dx = -16; dx <= 16; dx++) {
        expect(w.matAt(START.x + dx, START.y + dy)).toBe(Mat.AIR);
      }
    }
    expect(w.seen[START.y * TEX_W + START.x]).toBe(1);
    // a shell of visibility around the chamber
    expect(w.seen[(START.y - 20) * TEX_W + START.x]).toBe(0); // beyond reveal radius 30? (-20 within 30 → seen if air-linked) — use far point instead
    expect(w.seen[(START.y - 60) * TEX_W + START.x]).toBe(0);
  });

  it('mineral veins exist somewhere on the map (slice is winnable)', () => {
    const w = new World();
    generateWorld(w, 999);
    let mineralTexels = 0;
    for (let i = 0; i < w.tex.length; i++) if (w.tex[i] === Mat.MINERAL) mineralTexels++;
    expect(mineralTexels).toBeGreaterThan(100);
  });

  it('hidden caves exist before any digging', () => {
    const w = new World();
    generateWorld(w, 31337);
    let airTexels = 0;
    for (let i = 0; i < w.tex.length; i++) if (w.tex[i] === Mat.AIR) airTexels++;
    // chamber (~770) + caves (several hundred)
    expect(airTexels).toBeGreaterThan(1200);
  });

  it('mineral veins are reachable from the start without crossing bedrock (straight-line sanity)', () => {
    const w = new World();
    generateWorld(w, 5);
    // find a mineral texel and walk toward the start; there must be a path of diggable material
    let found = false;
    outer:
    for (let y = 8; y < TEX_H - 8 && !found; y++) {
      for (let x = 8; x < TEX_W - 8 && !found; x++) {
        if (w.matAt(x, y) === Mat.MINERAL) {
          // sample the straight line back to start; all materials must be diggable
          const steps = 50;
          let ok = true;
          for (let s = 0; s <= steps; s++) {
            const sx = Math.round(x + (START.x - x) * (s / steps));
            const sy = Math.round(y + (START.y - y) * (s / steps));
            const m = w.matAt(sx, sy);
            if (m === Mat.BEDROCK) { ok = false; break; }
          }
          if (ok) found = true;
        }
      }
    }
    expect(found).toBe(true);
  });
});
