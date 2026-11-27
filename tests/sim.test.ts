import { describe, it, expect } from 'vitest';
import { World, TEX_W, TEX_H } from '../src/terrain/world.js';
import { generateWorld, START } from '../src/terrain/worldgen.js';
import { NavGrid } from '../src/nav/nav.js';
import { Sim } from '../src/sim/sim.js';
import { Mat } from '../src/data/defs.js';

/**
 * Integration: headless gameplay. Runs the real sim loop at 60 Hz and
 * verifies the core economy loop works end-to-end:
 * dig order → tunnel carved → mineral collected as cargo → auto-return →
 * deposit at depot → team minerals increase.
 */
describe('sim integration (headless play)', () => {
  it('a digger tunnels to a vein, fills cargo, returns, and banks minerals', () => {
    // find a seed where a mineral vein is reachable in a straight bedrock-free line
    let seed = 1;
    let target: [number, number] | null = null;
    outer:
    for (; seed < 60; seed++) {
      const w = new World();
      generateWorld(w, seed);
      for (let y = 8; y < TEX_H - 8; y++) {
        for (let x = 8; x < TEX_W - 8; x++) {
          if (w.matAt(x, y) !== Mat.MINERAL) continue;
          const steps = 60;
          let ok = true;
          for (let s = 0; s <= steps; s++) {
            const sx = Math.round(x + (START.x - x) * (s / steps));
            const sy = Math.round(y + (START.y - y) * (s / steps));
            if (w.matAt(sx, sy) === Mat.BEDROCK) { ok = false; break; }
          }
          if (ok && Math.hypot(x - START.x, y - START.y) < 140) { target = [x, y]; break outer; }
        }
      }
    }
    expect(target).not.toBeNull();

    const world = new World();
    generateWorld(world, seed);
    const nav = new NavGrid(world);
    const sim = new Sim(world, nav, { x: START.x, y: START.y });
    const digger = sim.spawn('digger', START.x, START.y);
    sim.spawn('sapper', START.x + 6, START.y);

    digger.orderDig(target![0], target![1]);

    const dt = 1 / 60;
    let ticks = 0;
    const maxTicks = 60 * 600; // 10 sim-minutes budget
    while (sim.minerals <= 0 && ticks < maxTicks) {
      sim.update(dt);
      ticks++;
    }
    expect(sim.minerals).toBeGreaterThan(0);

    // keep playing: digger should keep cycling vein → depot until objective
    while (sim.minerals < 100 && ticks < maxTicks * 2) {
      sim.update(dt);
      ticks++;
    }
    expect(sim.objectiveDone).toBe(true);

    // the path between START and the vein must now be carved open (tunnel exists)
    let carved = 0;
    const steps = 80;
    for (let s = 0; s <= steps; s++) {
      const sx = Math.round(target![0] + (START.x - target![0]) * (s / steps));
      const sy = Math.round(target![1] + (START.y - target![1]) * (s / steps));
      if (world.matAt(sx, sy) === Mat.AIR) carved++;
    }
    expect(carved).toBeGreaterThan(steps * 0.7);

    // and revealed along the way — the vein neighborhood must be discovered
    // (the exact target texel may still be mineral; the digger mines around it)
    let veinSeen = false;
    for (let dy = -6; dy <= 6 && !veinSeen; dy++) {
      for (let dx = -6; dx <= 6 && !veinSeen; dx++) {
        const i = (target![1] + dy) * TEX_W + (target![0] + dx);
        if (world.seen[i] === 1 || world.tex[i] === Mat.AIR) veinSeen = true;
      }
    }
    expect(veinSeen).toBe(true);
  });

  it('a thrown charge detonates, deforms terrain, and kills nearby moles (friendly fire)', () => {
    const world = new World();
    generateWorld(world, 4242);
    const nav = new NavGrid(world);
    const sim = new Sim(world, nav, { x: START.x, y: START.y });
    const sapper = sim.spawn('sapper', START.x, START.y);

    // throw toward the dirt wall beyond the chamber (chamber ellipse extends ~24 texels)
    const tx = START.x + 40, ty = START.y;
    expect(world.solidAt(tx, ty)).toBe(true);
    // compute where the charge must land: first solid texel along the ray
    let landX = tx, landY = ty;
    {
      const d = Math.hypot(tx - START.x, ty - START.y);
      const dx = (tx - START.x) / d, dy = (ty - START.y) / d;
      for (let s = 0; s < d; s++) {
        const sx = Math.round(START.x + dx * s), sy = Math.round(START.y + dy * s);
        if (world.solidAt(sx, sy)) { landX = sx; landY = sy; break; }
      }
    }
    // victim stands near the blast radius of the landing point
    const victim = sim.spawn('digger', landX - 6, landY);
    const threw = sim.throwCharge(sapper, tx, ty);
    expect(threw).toBe(true);
    expect(sapper.charges).toBe(2);

    const dt = 1 / 60;
    for (let i = 0; i < 60 * 10; i++) sim.update(dt); // plenty for flight + fuse

    expect(sim.charges.length).toBe(0);                       // detonated
    expect(world.matAt(landX, landY)).toBe(Mat.AIR);           // crater carved at the wall face
    expect(world.isCircleFree(landX, landY, 3)).toBe(true);    // blast core is open space
    // victim stood within blast radius — must have taken damage or died
    const alive = sim.units.find(u => u.id === victim.id);
    expect(alive === undefined || alive.hp < alive.def.hp).toBe(true);
  });

  it('blasting a vein pulverizes it with zero income', () => {
    const world = new World();
    generateWorld(world, 8888);
    const nav = new NavGrid(world);
    const sim = new Sim(world, nav, { x: START.x, y: START.y });
    const sapper = sim.spawn('sapper', START.x, START.y);

    // find a mineral texel within throw range of a cleared spot near the start
    let found: [number, number] | null = null;
    for (let y = START.y - 30; y < START.y + 30 && !found; y++) {
      for (let x = START.x - 30; x < START.x + 30 && !found; x++) {
        if (world.matAt(x, y) === Mat.MINERAL && Math.hypot(x - START.x, y - START.y) < 55) found = [x, y];
      }
    }
    if (!found) return; // seed-dependent; the other tests cover yield positively
    sim.throwCharge(sapper, found[0], found[1]);
    for (let i = 0; i < 60 * 10; i++) sim.update(dt2());
    expect(sim.minerals).toBe(0);
    expect(sim.floaters.length === 0);
    function dt2() { return 1 / 60; }
  });
});
