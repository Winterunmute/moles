import { describe, it, expect } from 'vitest';
import { World, TEX_W, TEX_H, NAV_CELL } from '../src/terrain/world.js';
import { NavGrid, findPath, nearestPassable } from '../src/nav/nav.js';
import { Mat } from '../src/data/defs.js';

function dirtWorld(): World {
  const w = new World();
  w.tex.fill(Mat.DIRT);
  return w;
}

describe('nav grid', () => {
  it('fully-open world is passable everywhere after refresh', () => {
    const w = new World();
    w.tex.fill(Mat.AIR);
    const nav = new NavGrid(w);
    nav.refresh();
    expect(nav.isPassable(10, 10)).toBe(true);
    expect(nav.isPassable(0, 0)).toBe(true);
  });

  it('digging a corridor opens exactly the nav cells along it', () => {
    const w = dirtWorld();
    const nav = new NavGrid(w);
    nav.refresh();
    expect(nav.isPassable(60, 90)).toBe(false);
    // carve a horizontal corridor through the middle (height 16 → 3+ nav cells)
    for (let y = 172; y < 188; y++) {
      for (let x = 40; x < 260; x++) w.tex[y * TEX_W + x] = Mat.AIR;
    }
    w.navDirty.fill(1);
    nav.refresh();
    expect(nav.isPassable(60, 90)).toBe(false);                                  // above corridor
    expect(nav.isPassable(30, Math.round(180 / NAV_CELL))).toBe(true);           // on corridor (x texel 150..154)
    const path = findPath(nav, [Math.round(50 / NAV_CELL), Math.round(180 / NAV_CELL)], [Math.round(250 / NAV_CELL), Math.round(180 / NAV_CELL)]);
    expect(path).not.toBeNull();
    expect(path!.cost).toBeGreaterThan(0);
  });

  it('A* routes around a stone wall with a gap', () => {
    const w = new World();
    w.tex.fill(Mat.AIR);
    // vertical wall with a single 16-texel gap in the middle
    for (let y = 0; y < TEX_H; y++) {
      if (y >= 172 && y < 188) continue;
      for (let x = 300; x < 304; x++) w.tex[y * TEX_W + x] = Mat.STONE;
    }
    w.navDirty.fill(1);
    const nav = new NavGrid(w);
    nav.refresh();
    const start: [number, number] = [Math.round(200 / NAV_CELL), Math.round(180 / NAV_CELL)];
    const goal: [number, number] = [Math.round(400 / NAV_CELL), Math.round(180 / NAV_CELL)];
    const path = findPath(nav, start, goal);
    expect(path).not.toBeNull();
    // every waypoint must be passable
    for (const [cx, cy] of path!.cells) expect(nav.isPassable(cx, cy)).toBe(true);
    // path must pass through the gap (nav y 172..187)
    const crossedGap = path!.cells.some(([, cy]) => cy * NAV_CELL >= 172 && cy * NAV_CELL < 188);
    expect(crossedGap).toBe(true);
  });

  it('digging mid-game keeps previously-passable cells passable (monotonic opening)', () => {
    const w = dirtWorld();
    // open a room
    for (let y = 100; y < 120; y++) for (let x = 100; x < 140; x++) w.tex[y * TEX_W + x] = Mat.AIR;
    w.navDirty.fill(1);   // direct tex writes bypass markDirty — flag everything like worldgen does
    const nav = new NavGrid(w);
    nav.refresh();
    expect(nav.isPassable(24, 22)).toBe(true);
    // dig somewhere else (far away), refresh again
    w.digDisk(400, 300, 6, 100);
    nav.refresh();
    expect(nav.isPassable(24, 22)).toBe(true);
  });

  it('nearestPassable finds a nearby open cell when goal is blocked', () => {
    const w = dirtWorld();
    for (let y = 100; y < 120; y++) for (let x = 100; x < 140; x++) w.tex[y * TEX_W + x] = Mat.AIR;
    w.navDirty.fill(1);
    const nav = new NavGrid(w);
    nav.refresh();
    const near = nearestPassable(nav, Math.round(150 / NAV_CELL), Math.round(110 / NAV_CELL), 4);
    expect(near).not.toBeNull();
    expect(nav.isPassable(near![0], near![1])).toBe(true);
  });
});
