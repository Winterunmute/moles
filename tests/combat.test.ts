import { describe, it, expect } from 'vitest';
import { World, TEX_W, TEX_H } from '../src/terrain/world.js';
import { NavGrid } from '../src/nav/nav.js';
import { Sim } from '../src/sim/sim.js';
import { Mat, WEAPONS } from '../src/data/defs.js';
import { snapStructure, Structure } from '../src/sim/structure.js';

function openField() {
  const world = new World();
  world.stampRect(0, 0, TEX_W - 1, TEX_H - 1, Mat.DIRT);
  world.carveEllipse(200, 180, 100, 70);
  world.revealAround(200, 180, 130);
  const nav = new NavGrid(world);
  const sim = new Sim(world, nav, { x: 200, y: 180 });
  sim.minerals = 500;
  return { world, nav, sim };
}

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) sim.update(1 / 60);
}

describe('rifle combat', () => {
  it('consumes light ammo, damages units, and stops firing at zero ammo', () => {
    const { sim } = openField();
    const rifle = sim.spawn('rifle', 200, 180);
    const target = sim.spawn('digger', 240, 180);
    sim.ammo.light = 3;

    rifle.orderAttack(target.x, target.y, target.id);
    run(sim, 1.2);
    expect(sim.ammo.light).toBeLessThan(3);
    expect(target.hp).toBeLessThan(target.def.hp);

    run(sim, 1); // let already-fired bullets land before emptying the stockpile
    sim.ammo.light = 0;
    rifle.orderAttack(target.x, target.y, target.id);
    const hp = target.hp;
    run(sim, 2);
    expect(sim.ammo.light).toBe(0);
    expect(sim.projectiles.length).toBe(0);
    expect(target.hp).toBe(hp);
  });

  it('stops bullets at solid terrain without excavating a tunnel', () => {
    const { world, sim } = openField();
    const rifle = sim.spawn('rifle', 200, 180);
    world.stampRect(228, 176, 232, 184, Mat.DIRT);
    const countDirt = () => {
      let n = 0;
      for (let y = 176; y <= 184; y++) for (let x = 228; x <= 232; x++) if (world.matAt(x, y) === Mat.DIRT) n++;
      return n;
    };
    const before = countDirt();

    rifle.orderAttack(240, 180);
    run(sim, 2);
    expect(sim.projectiles.length).toBe(0);
    expect(countDirt()).toBe(before);
  });

  it('stops bullets at steel plating and only scratches it', () => {
    const { world, sim } = openField();
    const rifle = sim.spawn('rifle', 200, 180);
    world.stampRect(224, 178, 238, 182, Mat.STEEL);
    rifle.orderAttack(250, 180);
    run(sim, 2);
    expect(world.matAt(224, 180)).toBe(Mat.STEEL);
    expect(world.damage[180 * TEX_W + 224]).toBeGreaterThan(0);
    expect(sim.projectiles.every(p => p.x < 224)).toBe(true);
  });

  it('sustained rifle fire can bore a tiny hole in dirt, but not a tunnel', () => {
    const { world, sim } = openField();
    const rifle = sim.spawn('rifle', 200, 180);
    world.stampRect(228, 176, 232, 184, Mat.DIRT);
    const countDirt = () => {
      let n = 0;
      for (let y = 176; y <= 184; y++) for (let x = 228; x <= 232; x++) if (world.matAt(x, y) === Mat.DIRT) n++;
      return n;
    };
    const before = countDirt();
    sim.ammo.light = 100;

    rifle.orderAttack(240, 180);
    run(sim, 12);
    expect(countDirt()).toBeLessThan(before);                 // eventually penetrates
    expect(before - countDirt()).toBeLessThan(6);              // but only a pinpoint hole
    expect(world.damage[180 * TEX_W + 228]).toBeGreaterThanOrEqual(0);
  });
});

function buildCannon(sim: Sim, nav: NavGrid): Structure {
  const p = snapStructure(230, 180, true, 'cannon');
  const builder = sim.spawn('digger', p.cx, p.cy - 12);
  const s = sim.placeStructure('cannon', p.cx, p.cy, true, builder);
  if (!s) throw new Error('cannon placement failed');
  run(sim, 12); // buildTime 9s plus pathing slack
  nav.refresh();
  return s;
}

describe('cannon combat', () => {
  it('can be constructed, persists with HP, blocks nav, and consumes shells', () => {
    const { nav, sim } = openField();
    const s = buildCannon(sim, nav);
    expect(s.built).toBe(true);
    expect(s.hp).toBe(s.maxHp);
    expect(sim.structures.includes(s)).toBe(true);
    const r = s.cellRange();
    expect(nav.isPassable(r.cx0, r.cy0)).toBe(false);

    const shells = sim.ammo.shell;
    expect(sim.orderCannonAttack(s, 302, 180)).toBe(true);
    run(sim, 2);
    expect(sim.ammo.shell).toBe(shells - 1);
  });

  it('shells deform terrain and open navigable passages', () => {
    const { world, nav, sim } = openField();
    const s = buildCannon(sim, nav);
    sim.ammo.shell = 10;
    expect(world.solidAt(302, 180)).toBe(true);

    sim.orderCannonAttack(s, 302, 180);
    run(sim, 3);
    expect(world.matAt(302, 180)).toBe(Mat.AIR);
    // crater spans several texels, so the terrain edit is real, not cosmetic
    let opened = 0;
    for (let y = 174; y <= 186; y++) for (let x = 296; x <= 308; x++) {
      if (world.matAt(x, y) === Mat.AIR) opened++;
    }
    expect(opened).toBeGreaterThan(20);
    expect(world.navDirty.some(v => v === 1)).toBe(true);
  });

  it('shell explosions damage HP structures and remove their collision on death', () => {
    const { nav, sim } = openField();
    const target = buildCannon(sim, nav);
    const attacker = snapStructure(260, 180, true, 'cannon');
    const attackerBuilder = sim.spawn('digger', attacker.cx, attacker.cy - 12);
    const attackerStruct = sim.placeStructure('cannon', attacker.cx, attacker.cy, true, attackerBuilder);
    if (!attackerStruct) throw new Error('attacker placement failed');
    run(sim, 12);
    sim.ammo.shell = 10;

    target.hp = 10; // one shell should finish it
    sim.orderCannonAttack(attackerStruct, target.x, target.y);
    run(sim, 4);
    expect(target.dead).toBe(true);
    run(sim, 0.1); // cleanup pass
    const r = target.cellRange();
    expect(sim.structures.some(st => st.id === target.id)).toBe(false);
    expect(nav.isPassable(r.cx0, r.cy0)).toBe(true);
  });

  it('cannon shells can eventually destroy a steel wall', () => {
    const { world, nav, sim } = openField();
    const s = buildCannon(sim, nav);
    world.stampRect(270, 176, 284, 184, Mat.STEEL);
    sim.ammo.shell = 40;

    for (let i = 0; i < 12 && world.matAt(277, 180) === Mat.STEEL; i++) {
      sim.orderCannonAttack(s, 277, 180);
      run(sim, WEAPONS.cannon.interval + 0.5);
    }
    expect(world.matAt(277, 180)).toBe(Mat.AIR);
  });
});
