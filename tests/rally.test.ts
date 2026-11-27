import { describe, expect, it } from 'vitest';
import { Mat } from '../src/data/defs.js';
import { NavGrid } from '../src/nav/nav.js';
import { Sim } from '../src/sim/sim.js';
import { World } from '../src/terrain/world.js';

/** Wide revealed cavern with two player producers and a rival HQ. */
function fixture() {
  const world = new World();
  world.carveEllipse(200, 180, 110, 80);
  world.revealAround(200, 180, 180);
  const nav = new NavGrid(world);
  const sim = new Sim(world, nav, { x: 200, y: 180 });
  sim.minerals = 1000;
  sim.colonies.rival.minerals = 1000;
  const hq = sim.headquartersAt('player', 170, 180);
  const barracks = sim.addBuilding('barracks', 230, 180, 'player');
  const rivalHq = sim.headquartersAt('rival', 280, 220);
  return { world, nav, sim, hq, barracks, rivalHq };
}

function runUntil(sim: Sim, done: () => boolean, maxSeconds = 15): boolean {
  for (let i = 0; i < Math.round(maxSeconds * 60); i++) {
    sim.update(1 / 60);
    if (done()) return true;
  }
  return false;
}

function produced(sim: Sim, faction: 'player' | 'rival', kind: 'digger' | 'rifle') {
  return sim.units.find(unit => !unit.dead && unit.faction === faction && unit.def.kind === kind);
}

function digging(unit: { order: { type: string; resumeDig?: unknown } }): boolean {
  return unit.order.type === 'dig' || (unit.order.type === 'move' && !!unit.order.resumeDig);
}

describe('production rally points', () => {
  it('sets, replaces, and clears a rally point with ownership and capability checks', () => {
    const { sim, hq, rivalHq } = fixture();
    const workshop = sim.addBuilding('workshop', 260, 140, 'player');
    const cannon = sim.addBuilding('cannon', 260, 210, 'player');

    expect(sim.rallyReason(hq)).toBe('');
    expect(sim.setRally(hq, 150, 160)).toBe(true);
    expect(hq.rally).toEqual({ x: 150, y: 160 });
    expect(sim.setRally(hq, 155, 165)).toBe(true);
    expect(hq.rally).toEqual({ x: 155, y: 165 });
    expect(sim.clearRally(hq)).toBe(true);
    expect(hq.rally).toBeUndefined();
    expect(sim.clearRally(hq)).toBe(false);

    expect(sim.setRally(hq, -4, 100)).toBe(false);
    expect(sim.setRally(workshop, 200, 150)).toBe(false);
    expect(sim.rallyReason(workshop)).toBe('This building does not recruit units');
    expect(sim.setRally(cannon, 200, 150)).toBe(false);
    expect(sim.setRally(rivalHq, 280, 180)).toBe(false);
    expect(sim.setRally(rivalHq, 280, 180, 'rival')).toBe(true);
    expect(rivalHq.rally).toEqual({ x: 280, y: 180 });
  });

  it('keeps rally points independent per production building', () => {
    const { sim, hq, barracks } = fixture();
    expect(sim.setRally(hq, 140, 180)).toBe(true);
    expect(sim.setRally(barracks, 250, 160)).toBe(true);
    expect(hq.rally).toEqual({ x: 140, y: 180 });
    expect(barracks.rally).toEqual({ x: 250, y: 160 });
    sim.clearRally(hq);
    expect(hq.rally).toBeUndefined();
    expect(barracks.rally).toEqual({ x: 250, y: 160 });
  });

  it('sends newly recruited units to each building rally point', () => {
    const { sim, hq, barracks } = fixture();
    expect(sim.setRally(hq, 200, 140)).toBe(true);
    expect(sim.enqueueProduction(hq, 'digger')).toBe(true);
    expect(runUntil(sim, () => !!produced(sim, 'player', 'digger'))).toBe(true);
    const digger = produced(sim, 'player', 'digger');
    expect(digger?.order.type).toBe('move');
    if (digger?.order.type === 'move') expect(digger.order.tx).toBe(200);

    expect(sim.setRally(barracks, 265, 200)).toBe(true);
    expect(sim.enqueueProduction(barracks, 'rifle')).toBe(true);
    expect(runUntil(sim, () => !!produced(sim, 'player', 'rifle'))).toBe(true);
    const rifle = produced(sim, 'player', 'rifle');
    expect(rifle?.order.type).toBe('move');
    if (rifle?.order.type === 'move') expect(rifle.order.tx).toBe(265);
  });

  it('gives workers contextual dig and deposit orders without making combat units dig', () => {
    const { world, nav, sim, hq, barracks } = fixture();
    const diggers = () => sim.units.filter(unit => unit.faction === 'player' && unit.def.kind === 'digger');
    world.stampRect(249, 178, 251, 182, Mat.MINERAL);
    nav.forceAllDirty();
    nav.refresh();

    expect(sim.setRally(hq, 250, 180)).toBe(true);
    expect(sim.enqueueProduction(hq, 'digger')).toBe(true);
    expect(runUntil(sim, () => diggers().length === 1)).toBe(true);
    expect(digging(diggers()[0])).toBe(true);

    expect(sim.setRally(barracks, 250, 180)).toBe(true);
    const lightBefore = sim.ammo.light;
    expect(sim.enqueueProduction(barracks, 'rifle')).toBe(true);
    expect(runUntil(sim, () => !!produced(sim, 'player', 'rifle'))).toBe(true);
    expect(produced(sim, 'player', 'rifle')?.order.type).toBe('move');
    expect(sim.ammo.light).toBe(lightBefore);

    sim.clearRally(hq);
    expect(sim.setRally(hq, barracks.x, barracks.y)).toBe(true);
    expect(sim.enqueueProduction(hq, 'digger')).toBe(true);
    expect(runUntil(sim, () => diggers().length === 2)).toBe(true);
    expect(diggers()[1].order.type).toBe('move');
  });

  it('revalidates obstructed and inaccessible rallies at spawn time', () => {
    const { world, nav, sim, hq, barracks } = fixture();
    expect(sim.setRally(hq, 270, 180)).toBe(true);
    world.stampRect(268, 178, 272, 182, Mat.STEEL);
    nav.forceAllDirty();
    nav.refresh();
    expect(sim.enqueueProduction(hq, 'digger')).toBe(true);
    expect(runUntil(sim, () => !!produced(sim, 'player', 'digger'))).toBe(true);
    expect(produced(sim, 'player', 'digger')?.order.type).not.toBe('dig');

    expect(sim.setRally(barracks, 290, 180)).toBe(true);
    world.stampRect(250, 140, 330, 220, Mat.BEDROCK);
    nav.forceAllDirty();
    nav.refresh();
    expect(sim.enqueueProduction(barracks, 'rifle')).toBe(true);
    expect(runUntil(sim, () => !!produced(sim, 'player', 'rifle'))).toBe(true);
    expect(produced(sim, 'player', 'rifle')?.order.type).toBe('idle');
  });

  it('preserves default spawn behavior when no rally point is set', () => {
    const { sim, hq } = fixture();
    expect(hq.rally).toBeUndefined();
    expect(sim.enqueueProduction(hq, 'digger')).toBe(true);
    expect(runUntil(sim, () => !!produced(sim, 'player', 'digger'))).toBe(true);
    expect(produced(sim, 'player', 'digger')?.order.type).toBe('idle');
  });

  it('applies rival-owned rallies only to rival recruits', () => {
    const { sim, rivalHq } = fixture();
    expect(sim.setRally(rivalHq, 300, 200, 'rival')).toBe(true);
    expect(sim.enqueueProduction(rivalHq, 'digger', 'rival')).toBe(true);
    expect(runUntil(sim, () => !!produced(sim, 'rival', 'digger'))).toBe(true);
    const rivalDigger = produced(sim, 'rival', 'digger');
    expect(rivalDigger?.order.type).toBe('move');
    expect(produced(sim, 'player', 'digger')).toBeUndefined();
  });
});
