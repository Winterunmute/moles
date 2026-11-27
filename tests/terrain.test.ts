import { describe, it, expect, vi } from 'vitest';
import { World, TEX_W, TEX_H, CHUNKS_X } from '../src/terrain/world.js';
import { Mat } from '../src/data/defs.js';

function filledWorld(mat: Mat): World {
  const w = new World();
  w.tex.fill(mat);
  return w;
}

describe('terrain: digging', () => {
  it('removes dirt texels in the disk and marks render chunks + nav cells dirty', () => {
    const w = filledWorld(Mat.DIRT);
    w.chunkDirty.fill(0);
    w.navDirty.fill(0);
    const removed = w.digDisk(100, 100, 4, 100); // effort >> hardness → deterministic full removal
    expect(removed).toBeGreaterThan(20);
    expect(w.matAt(100, 100)).toBe(Mat.AIR);
    expect(w.matAt(104, 100)).toBe(Mat.AIR);
    expect(w.matAt(106, 100)).toBe(Mat.DIRT);   // outside radius
    // chunk dirty
    const ci = ((100 / 32) | 0) + (((100 / 32) | 0) * CHUNKS_X);
    expect(w.chunkDirty[ci]).toBe(1);
    // nav dirty around edit
    expect(w.navDirty.some(v => v === 1)).toBe(true);
  });

  it('bedrock is never diggable', () => {
    const w = filledWorld(Mat.BEDROCK);
    const removed = w.digDisk(100, 100, 4, 100);
    expect(removed).toBe(0);
    expect(w.matAt(100, 100)).toBe(Mat.BEDROCK);
  });

  it('mineral dug carefully yields to the collector callback; dirt yields nothing', () => {
    const w = filledWorld(Mat.MINERAL);
    let total = 0;
    w.onYield = (amt) => { total += amt; };
    w.digDisk(50, 50, 3, 100);
    expect(total).toBeGreaterThan(0);
    const w2 = filledWorld(Mat.DIRT);
    let total2 = 0;
    w2.onYield = (amt) => { total2 += amt; };
    w2.digDisk(50, 50, 3, 100);
    expect(total2).toBe(0);
  });

  it('blasting (explode) pulverizes mineral with zero yield', () => {
    const w = filledWorld(Mat.MINERAL);
    const yieldSpy = vi.fn();
    w.onYield = yieldSpy;
    const removed = w.explode(50, 50, 12, 5);
    expect(removed).toBeGreaterThan(20);
    expect(yieldSpy).not.toHaveBeenCalled();
  });

  it('explosions remove the full core even in stone, respect bedrock', () => {
    const w = filledWorld(Mat.STONE);
    w.explode(200, 200, 13, 6);
    expect(w.matAt(200, 200)).toBe(Mat.AIR);
    expect(w.matAt(204, 200)).toBe(Mat.AIR);   // inside core
    const b = filledWorld(Mat.BEDROCK);
    b.explode(200, 200, 13, 6);
    expect(b.matAt(200, 200)).toBe(Mat.BEDROCK);
  });
});

describe('terrain: fog of war (dirt is the fog)', () => {
  it('reveal does not pass through solid walls into adjacent chambers', () => {
    const w = filledWorld(Mat.AIR);
    // build a vertical dirt wall at x=100..103 splitting two chambers
    for (let x = 100; x <= 103; x++) for (let y = 0; y < TEX_H; y++) w.tex[y * TEX_W + x] = Mat.DIRT;
    w.revealAround(50, 100, 55);
    expect(w.seen[100 * TEX_W + 50]).toBe(1);         // source chamber visible
    expect(w.seen[100 * TEX_W + 100]).toBe(1);        // wall shell (1 texel deep) is revealed
    expect(w.seen[100 * TEX_W + 102]).toBe(0);        // thick wall interior stays hidden
    expect(w.seen[100 * TEX_W + 104]).toBe(0);        // first texel BEHIND the wall not revealed
    expect(w.seen[100 * TEX_W + 110]).toBe(0);        // far chamber NOT revealed through the wall
  });

  it('breaching a wall reveals the connected chamber beyond', () => {
    const w = filledWorld(Mat.AIR);
    for (let x = 100; x <= 103; x++) for (let y = 0; y < TEX_H; y++) w.tex[y * TEX_W + x] = Mat.DIRT;
    w.revealAround(50, 100, 30);
    // breach the wall
    for (let x = 100; x <= 103; x++) w.tex[100 * TEX_W + x] = Mat.AIR;
    w.revealAround(103, 100, 30);
    expect(w.seen[100 * TEX_W + 110]).toBe(1);       // now revealed
    expect(w.seen[100 * TEX_W + 160]).toBe(0);       // still beyond reveal radius
  });
});

describe('terrain: geometry helpers', () => {
  it('isCircleFree matches solidity', () => {
    const w = filledWorld(Mat.AIR);
    expect(w.isCircleFree(50, 50, 5)).toBe(true);
    w.stampBlob(50, 50, 3, Mat.DIRT);
    expect(w.isCircleFree(50, 50, 5)).toBe(false);
    expect(w.solidAt(99999, 99999)).toBe(true); // outside = solid
  });
});
