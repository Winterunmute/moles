import { describe, it, expect } from 'vitest';
import { World, TEX_W } from '../src/terrain/world.js';
import { NavGrid, findPath } from '../src/nav/nav.js';
import { Sim } from '../src/sim/sim.js';
import { Mat } from '../src/data/defs.js';
import { Structure, STRUCTURES, checkPlacement, snapWall } from '../src/sim/structure.js';

/** A wide, revealed, empty cavern so wall rules can be tested without worldgen noise. */
function openField() {
  const world = new World();
  world.carveEllipse(200, 180, 100, 70);
  world.revealAround(200, 180, 120);
  const nav = new NavGrid(world);
  const sim = new Sim(world, nav, { x: 200, y: 180 });
  sim.minerals = 300;
  return { world, nav, sim };
}

/** Stamp a finished wall directly (as a completed site would) for combat tests. */
function builtWall(world: World, nav: NavGrid): Structure {
  const p = snapWall(230, 180, true);
  const s = new Structure('steel_wall', p.cx, p.cy, true); // geometry only
  const b = s.bounds();
  world.stampRect(b.x0, b.y0, b.x1, b.y1, Mat.STEEL);
  const r = s.cellRange();
  nav.markCellsDirty(r.cx0, r.cy0, r.cx1, r.cy1);
  nav.refresh();
  return s;
}

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) sim.update(1 / 60);
}

function settleCharges(sim: Sim): void {
  for (let i = 0; i < 60 * 5 && sim.charges.length > 0; i++) sim.update(1 / 60);
}

describe('buildable steel walls', () => {
  it('validates placement, snaps footprints, and rejects building over finished steel', () => {
    const { world, nav, sim } = openField();
    const p = snapWall(230, 180, true);
    expect(p.horizontal).toBe(true);
    expect(p.cx).toBe(232);
    expect(p.cy).toBe(182);

    const ok = checkPlacement(world, sim.depot, [], 'steel_wall', p.cx, p.cy, true, 25, true);
    expect(ok.ok).toBe(true);
    expect(ok.x0).toBe(225);
    expect(ok.x1).toBe(239);
    expect(ok.y0).toBe(180);
    expect(ok.y1).toBe(184);

    expect(checkPlacement(world, sim.depot, [], 'steel_wall', p.cx, p.cy, true, 10, true).ok).toBe(false);
    expect(checkPlacement(world, sim.depot, [], 'steel_wall', 200, 180, true, 25, true).ok).toBe(false); // depot zone
    expect(checkPlacement(world, sim.depot, [], 'steel_wall', 400, 300, true, 25, true).ok).toBe(false); // solid dirt
    expect(checkPlacement(world, sim.depot, [new Structure('steel_wall', p.cx, p.cy, true)], 'steel_wall', p.cx, p.cy, true, 25, true).ok).toBe(false);

    const wall = builtWall(world, nav);
    expect(checkPlacement(world, sim.depot, [], 'steel_wall', p.cx, p.cy, true, 25, true).reason)
      .toBe('Must be placed in excavated cavern air');
    expect(wall.def.name).toBe('Steel Wall');
  });

  it('charges minerals, gets built by a selected mole, then becomes terrain that blocks nav', () => {
    const { world, nav, sim } = openField();
    const p = snapWall(230, 180, true);
    const builder = sim.spawn('digger', 232, 176);

    const s = sim.placeStructure('steel_wall', p.cx, p.cy, true, builder);
    expect(s).not.toBeNull();
    expect(sim.minerals).toBe(300 - STRUCTURES.steel_wall.cost);

    const r = s!.cellRange();
    expect(nav.isPassable(r.cx0 + 1, r.cy0)).toBe(false); // site blocks while under construction

    run(sim, STRUCTURES.steel_wall.buildTime + 2);
    expect(sim.structures.some(str => str.id === s!.id)).toBe(false); // site retired
    expect(builder.order.type).toBe('idle');

    const b = s!.bounds();
    expect(world.matAt(b.x0, b.y0)).toBe(Mat.STEEL);
    expect(world.matAt(s!.x, s!.y)).toBe(Mat.STEEL);
    expect(nav.isPassable(r.cx0 + 1, r.cy0)).toBe(false); // steel texels block now

    const path = findPath(nav, nav.toCell(215, 180), nav.toCell(250, 180));
    expect(path).not.toBeNull();
    expect(path!.cells.some(([cx, cy]) =>
      cx >= r.cx0 && cx <= r.cx1 && cy >= r.cy0 && cy <= r.cy1)).toBe(false);
  });

  it('repaths an active move order when a wall site is placed across it', () => {
    const { nav, sim } = openField();
    const mover = sim.spawn('digger', 215, 180);
    expect(mover.orderMove(nav, 250, 180)).toBe(true);

    const p = snapWall(230, 180, true);
    const s = sim.placeStructure('steel_wall', p.cx, p.cy, true);
    expect(s).not.toBeNull();

    const r = s!.cellRange();
    const crosses = (path: Array<[number, number]>) => path.some(([cx, cy]) =>
      cx >= r.cx0 && cx <= r.cx1 && cy >= r.cy0 && cy <= r.cy1);
    const planned = (mover.order as { path: Array<[number, number]> }).path;
    expect(crosses(planned)).toBe(false);

    run(sim, 5);
    expect(mover.x).toBeGreaterThan(s!.bounds().x1); // walked around, not frozen
  });

  it('steel takes accumulated blast damage: one charge leaves it intact, repeated charges breach it', () => {
    const { world, nav, sim } = openField();
    const s = builtWall(world, nav);
    const sapper = sim.spawn('sapper', 200, 180);
    sapper.charges = 40;
    const cx = Math.round(s.x), cy = Math.round(s.y);
    const idx = cy * TEX_W + cx;

    sim.throwCharge(sapper, cx, cy);
    settleCharges(sim);
    expect(world.matAt(cx, cy)).toBe(Mat.STEEL); // no one-bomb pushover
    expect(world.damage[idx]).toBeGreaterThan(0); // scarring is accumulating

    let shots = 1;
    while (world.matAt(cx, cy) === Mat.STEEL && shots < 30) {
      sim.throwCharge(sapper, cx, cy);
      settleCharges(sim);
      shots++;
    }
    expect(world.matAt(cx, cy)).toBe(Mat.AIR);
    expect(shots).toBeGreaterThanOrEqual(3);
  });

  it('exposes a generic shot-damage path so future rifles/cannons can hole steel', () => {
    const { world, nav } = openField();
    const s = builtWall(world, nav);
    const b = s.bounds();
    const x = b.x0 + 1, y = Math.round(s.y);
    expect(world.matAt(x, y)).toBe(Mat.STEEL);

    // Rifle-scale hit (power 1, tiny radius) dents but does not remove.
    expect(world.damageDisk(x, y, 1.5, 1, 'shot')).toBe(0);
    expect(world.damage[y * TEX_W + x]).toBeGreaterThan(0);
    // Two more rifle hits clear the texel (shotResistance 2.5).
    world.damageDisk(x, y, 1.5, 1, 'shot');
    world.damageDisk(x, y, 1.5, 1, 'shot');
    expect(world.matAt(x, y)).toBe(Mat.AIR);

    // Cannon-scale hit (power 3, wider radius) punches a hole in one shot.
    const cx = b.x0 + 8, cy = Math.round(s.y);
    expect(world.damageDisk(cx, cy, 2.5, 3, 'shot')).toBeGreaterThan(0);
    expect(world.matAt(cx, cy)).toBe(Mat.AIR);

    // Bedrock remains immune to every damage kind.
    world.stampRect(300, 300, 302, 302, Mat.BEDROCK);
    expect(world.damageDisk(301, 301, 2, 10, 'shot')).toBe(0);
    expect(world.matAt(301, 301)).toBe(Mat.BEDROCK);
  });

  it('cannot be dug by hand: claws leave no damage and a digger stops at the plating', () => {
    const { world, nav, sim } = openField();
    const s = builtWall(world, nav);
    const digger = sim.spawn('digger', 215, 182);
    digger.orderDig(255, 182);
    const steelIdx = 182 * TEX_W + s.bounds().x0;

    run(sim, 6); // long enough for the stuck timer to fire
    expect(digger.x).toBeLessThan(s.bounds().x0);
    expect(digger.order.type).toBe('idle');
    expect(world.matAt(s.bounds().x0, 182)).toBe(Mat.STEEL);
    expect(world.damage[steelIdx]).toBe(0); // digging never even scratches steel
  });
});
