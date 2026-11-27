import { describe, expect, it } from 'vitest';
import { CampaignProgress, MISSIONS, MissionRun } from '../src/campaign.js';
import { hostile, JOBS, Mat, POPULATION_CAP, STRUCTURES } from '../src/data/defs.js';
import { snapStructure } from '../src/sim/structure.js';
import type { StructureKind } from '../src/data/defs.js';
import type { Unit } from '../src/sim/unit.js';

const step = 1 / 60;

function runFor(run: MissionRun, seconds: number): void {
  for (let i = 0; i < seconds * 60 && run.state === 'playing'; i++) {
    run.update(step);
    run.sim.events.length = 0;
  }
}

function advanceUntil(run: MissionRun, condition: () => boolean, seconds: number): void {
  for (let i = 0; i < seconds * 60 && run.state === 'playing' && !condition(); i++) {
    run.update(step);
    run.sim.events.length = 0;
  }
}

function friendly(run: MissionRun, kind: Unit['def']['kind']): Unit[] {
  return run.sim.units.filter(u => u.faction === 'player' && !u.dead && u.def.kind === kind);
}

function place(run: MissionRun, kind: StructureKind, x: number, y: number, worker: Unit) {
  const snapped = snapStructure(x, y, true, kind);
  const check = run.sim.placement(kind, snapped.cx, snapped.cy, snapped.horizontal);
  expect(check.ok, check.reason).toBe(true);
  const s = run.sim.placeStructure(kind, snapped.cx, snapped.cy, snapped.horizontal, worker);
  if (!s) throw new Error(`Could not reach ${kind} at ${x},${y}`);
  return s;
}

describe('campaign lifecycle', () => {
  it('unlocks in sequence, persists clears and tolerates blocked storage', () => {
    const values = new Map<string, string>();
    const store = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
    const progress = new CampaignProgress(store);
    expect(progress.unlocked(0)).toBe(true);
    expect(progress.unlocked(1)).toBe(false);
    expect(progress.unlocked(-1)).toBe(false);
    progress.finish(2);
    expect(progress.completed).toBe(0);
    progress.finish(0);
    expect(new CampaignProgress(store).completed).toBe(1);
    progress.finish(1);
    progress.finish(2);
    progress.finish(0);
    expect(new CampaignProgress(store).completed).toBe(MISSIONS.length);
    const restricted = new CampaignProgress({ getItem: () => { throw Error('blocked'); }, setItem: () => { throw Error('blocked'); } });
    restricted.finish(0);
    expect(restricted.unlocked(1)).toBe(true);
  });

  it('evaluates defeat first and constructs a clean run on retry', () => {
    const mission = MISSIONS[1];
    const old = new MissionRun(mission);
    const { sim } = old;
    expect(sim.enqueueProduction(sim.headquarters.player!, 'digger')).toBe(true);
    sim.headquarters.player!.dead = true;
    sim.headquarters.rival!.dead = true;
    old.update(step);
    expect(old.state).toBe('defeat');
    runFor(old, 2);
    expect(old.elapsed).toBe(step);

    const fresh = new MissionRun(mission);
    expect(fresh.state).toBe('playing');
    expect(fresh.elapsed).toBe(0);
    expect(fresh.sim.headquarters.player!.queue).toEqual([]);
    expect(fresh.sim.headquarters.player!.dead).toBe(false);
    expect(fresh.sim.minerals).toBe(mission.supply[0]);
    expect(fresh.sim.ammo.light).toBe(mission.supply[1]);
    expect(fresh.sim.projectiles).toEqual([]);
    expect(fresh.world).not.toBe(old.world);
    expect(fresh.sim.population('player')).toBe(mission.player.length);
  });
});

describe('colony orders and production', () => {
  it('keeps rival activity and resources separate and blocks friendly attack orders', () => {
    const run = new MissionRun(MISSIONS[1]);
    const { sim, world } = run;
    const friendlyRifle = friendly(run, 'rifle')[0];
    const ally = friendly(run, 'rifle')[1];
    const rival = sim.headquarters.rival!;
    expect(hostile('player', 'rival')).toBe(true);
    expect(hostile('player', 'player')).toBe(false);
    expect(sim.visibleTo('player', rival.x, rival.y)).toBe(false);
    expect(sim.issueOrder([friendlyRifle], ally.x, ally.y, 'attack')).toBe(false);
    expect(sim.issueOrder([friendlyRifle], rival.x, rival.y, 'attack')).toBe(false);
    expect(sim.productionReason(rival, 'digger')).toBeTruthy();
    expect(world.seen[world.idx(Math.round(rival.x), rival.y)]).toBe(0);
    const patient = sim.minerals;
    runFor(run, 32);
    expect(sim.colonies.rival.deposited).toBeGreaterThan(0);
    expect(sim.colonies.rival.produced.has('rifle')).toBe(true);
    expect(sim.colonies.rival.built.has('workshop'), JSON.stringify(sim.colonies.rival)).toBe(true);
    expect(sim.minerals).toBeGreaterThanOrEqual(patient);
    expect(world.seen[world.idx(Math.round(rival.x), rival.y)]).toBe(0);
  });

  it('spends and refunds construction once, blocks navigation, and runs a paid ammunition batch', () => {
    const run = new MissionRun(MISSIONS[1]);
    const { sim } = run;
    const [worker] = friendly(run, 'digger');
    const minerals = sim.minerals;
    const site = place(run, 'workshop', 81, 202, worker);
    const { cx0, cy0 } = site.cellRange();
    expect(sim.nav.isPassable(cx0, cy0)).toBe(false);
    expect(sim.minerals).toBe(minerals - STRUCTURES.workshop.cost);
    expect(sim.cancelStructure(site.id, 'rival')).toBe(false);
    expect(sim.cancelStructure(site.id)).toBe(true);
    expect(sim.cancelStructure(site.id)).toBe(false);
    expect(sim.nav.isPassable(cx0, cy0)).toBe(true);
    expect(sim.minerals).toBe(minerals);

    const workshop = place(run, 'workshop', 81, 202, worker);
    expect(sim.enqueueProduction(workshop, 'light')).toBe(false);
    advanceUntil(run, () => workshop.built, 14);
    expect(workshop.built).toBe(true);
    expect(sim.cancelStructure(workshop.id)).toBe(false);
    const light = sim.ammo.light;
    const available = sim.minerals;
    expect(sim.enqueueProduction(workshop, 'light')).toBe(true);
    expect(sim.minerals).toBe(available - JOBS.light.cost);
    const cancelled = workshop.queue[0];
    expect(sim.cancelProduction(workshop, cancelled)).toBe(true);
    expect(sim.minerals).toBe(available);
    expect(sim.enqueueProduction(workshop, 'light')).toBe(true);
    expect(sim.cancelProduction(workshop, cancelled)).toBe(false);
    runFor(run, 6);
    expect(sim.ammo.light).toBe(light + JOBS.light.amount!);
    expect(run.objectives()[0].done).toBe(true);
  });

  it('reserves population for queued recruits and waits for a free exit', () => {
    const run = new MissionRun(MISSIONS[0]);
    const { sim, world } = run;
    const hq = sim.headquarters.player!;
    const start = sim.population('player');
    for (let i = start; i < POPULATION_CAP - 1; i++) sim.spawn('digger', 70, 182);
    const cells = hq.cellRange();
    const [x0, y0] = sim.nav.cellCenter(cells.cx0 - 1, cells.cy0 - 1);
    const [x1, y1] = sim.nav.cellCenter(cells.cx1 + 1, cells.cy1 + 1);
    world.stampRect(x0 - 2.5, y0 - 2.5, x1 + 2.5, y1 + 2.5, Mat.STEEL);
    expect(sim.enqueueProduction(hq, 'digger')).toBe(true);
    expect(sim.enqueueProduction(hq, 'digger')).toBe(false);
    runFor(run, 6);
    expect(hq.queue).toHaveLength(1);
    expect(sim.population('player')).toBe(POPULATION_CAP - 1);
    world.stampRect(x0 - 2.5, y1 - 2.5, x0 + 1.5, y1 + 1.5, Mat.AIR);
    runFor(run, .3);
    expect(hq.queue).toHaveLength(0);
    expect(sim.population('player')).toBe(POPULATION_CAP);
  });

  it('remembers a surveyed wall until observation reaches later edits', () => {
    const run = new MissionRun(MISSIONS[0]);
    const { world } = run;
    const x = 49, y = 180, i = world.idx(x, y);
    world.stampRect(x, y, x, y, Mat.STEEL);
    world.revealAround(x, y, 1);
    expect(world.remembered[i]).toBe(Mat.STEEL);
    world.beginObservation();
    world.stampRect(x, y, x, y, Mat.AIR);
    expect(world.seen[i]).toBe(1);
    expect(world.observedAt[i]).not.toBe(world.observation);
    expect(world.remembered[i]).toBe(Mat.STEEL);
    world.revealAround(x, y, 1);
    expect(world.remembered[i]).toBe(Mat.AIR);
  });

  it('consumes carried charges before calling on the workshop reserve', () => {
    const run = new MissionRun(MISSIONS[2]);
    const { sim } = run;
    const workshop = sim.structures.find(s => s.faction === 'player' && s.def.kind === 'workshop')!;
    const [sapper] = friendly(run, 'sapper');
    expect(sim.enqueueProduction(workshop, 'explosive')).toBe(true);
    runFor(run, 7);
    expect(sim.ammo.explosive).toBe(3);
    expect(sim.throwCharge(sapper, sapper.x, sapper.y)).toBe(false);
    for (let i = 0; i < 4; i++) expect(sim.throwCharge(sapper, sapper.x + 35, sapper.y)).toBe(true);
    expect(sapper.charges).toBe(0);
    expect(sim.ammo.explosive).toBe(2);
    expect(sim.colonies.rival.ammo.explosive).toBe(0);
  });
});

function supplyArmy(run: MissionRun, size: number): void {
  const { sim } = run;
  const barracks = sim.structures.find(s => s.faction === 'player' && s.def.kind === 'barracks' && s.built && !s.dead);
  const workshop = sim.structures.find(s => s.faction === 'player' && s.def.kind === 'workshop' && s.built && !s.dead);
  if (workshop && workshop.queue.length === 0 && sim.ammo.light < 36) sim.enqueueProduction(workshop, 'light');
  if (barracks && barracks.queue.length === 0 && friendly(run, 'rifle').length < size) sim.enqueueProduction(barracks, 'rifle');
}

function advanceEast(run: MissionRun, waypoints: number[], strength: number, worker: Unit): void {
  const { sim } = run;
  let frontline = 132;
  for (const x of waypoints) {
    let reached = false;
    for (let attempts = 0; attempts < 24 && !reached && run.state === 'playing'; attempts++) {
      supplyArmy(run, strength);
      const rifles = friendly(run, 'rifle');
      const builder = worker.dead ? friendly(run, 'digger')[0] : worker;
      const [cx, cy] = sim.nav.toCell(x, 180);
      reached = sim.nav.isPassable(cx, cy) && sim.issueOrder(rifles, x, 180, 'advance');
      if (!reached) {
        const [fx, fy] = sim.nav.toCell(frontline, 180);
        if (sim.nav.isPassable(fx, fy)) sim.issueOrder(rifles.filter(u => u.order.type !== 'attack'), frontline, 180, 'move');
        if (builder && builder.order.type !== 'deposit' && builder.order.type !== 'dig' &&
          !(builder.order.type === 'move' && builder.order.resumeDig)) {
          sim.issueOrder([builder], x, 180, 'dig');
        }
      }
      runFor(run, reached ? 9 : 5);
    }
    frontline = x;
    if (run.state === 'playing') {
      const squad = sim.units.map(u => [u.faction, u.def.kind, Math.round(u.x), Math.round(u.y), u.order.type]);
      expect(reached, `Reach eastward waypoint ${x} at ${Math.round(run.elapsed)}s. Squad ${JSON.stringify(squad)}`).toBe(true);
    }
  }
}

describe('mission playthroughs from stock starting conditions', () => {
  it('mines, establishes recruitment, breaches dirt and destroys the first outpost', () => {
    const run = new MissionRun(MISSIONS[0]);
    const { sim } = run;
    const [miner, builder] = friendly(run, 'digger');
    expect(sim.issueOrder([miner], ...run.mission.hint, 'gather')).toBe(true);
    advanceUntil(run, () => sim.minerals >= 95, 140);
    expect(sim.colonies.player.deposited).toBeGreaterThanOrEqual(50);
    const barracks = place(run, 'barracks', 80, 202, builder);
    advanceUntil(run, () => barracks.built, 16);
    expect(sim.enqueueProduction(barracks, 'rifle')).toBe(true);
    advanceUntil(run, () => friendly(run, 'rifle').length === 2, 12);
    expect(friendly(run, 'rifle')).toHaveLength(2);

    expect(sim.issueOrder(friendly(run, 'rifle'), 143, 181, 'move')).toBe(true);
    expect(sim.issueOrder([builder], 197, 180, 'dig')).toBe(true);
    advanceUntil(run, () => !run.world.solidAt(166, 180), 155);
    expect(run.world.solidAt(166, 180)).toBe(false);
    runFor(run, 18);
    expect(sim.issueOrder(friendly(run, 'rifle'), 196, 180, 'move')).toBe(true);
    advanceUntil(run, () => run.state !== 'playing', 36);
    expect(run.state).toBe('victory');
    expect(run.objectives().every(o => o.done)).toBe(true);
  });

  it('manufactures ammunition, excavates the Narrows and defeats a live rival colony', () => {
    const run = new MissionRun(MISSIONS[1]);
    const { sim } = run;
    const workers = friendly(run, 'digger');
    sim.issueOrder([workers[0]], ...run.mission.hint, 'gather');
    const workshop = place(run, 'workshop', 81, 202, workers[1]);
    advanceUntil(run, () => workshop.built, 16);
    expect(sim.enqueueProduction(workshop, 'light')).toBe(true);
    for (let i = 0; i < 4; i++) { supplyArmy(run, 6); runFor(run, 10); }
    expect(friendly(run, 'rifle').length).toBeGreaterThanOrEqual(4);
    expect(sim.colonies.rival.deposited).toBeGreaterThan(0);
    advanceEast(run, [166, 201, 247, 290, 340, 391, 410], 6, workers[1]);
    for (let i = 0; i < 8 && run.state === 'playing'; i++) {
      supplyArmy(run, 6);
      sim.issueOrder(friendly(run, 'rifle').filter(u => u.order.type === 'idle'), 406, 178, 'move');
      runFor(run, 8);
    }
    expect(run.state, `HQ health ${sim.headquarters.rival?.hp}; ${friendly(run, 'rifle').length} rifles`).toBe('victory');
  }, 15000);

  it('supplies a siege, breaches the vault approach and wins the final mission', () => {
    const run = new MissionRun(MISSIONS[2]);
    const { sim, world } = run;
    expect(world.matAt(447, 180)).toBe(Mat.STEEL);
    const workshop = sim.structures.find(s => s.faction === 'player' && s.def.kind === 'workshop')!;
    expect(sim.enqueueProduction(workshop, 'shell')).toBe(true);
    const worker = friendly(run, 'digger')[2];
    runFor(run, .3);
    expect(sim.issueOrder([worker], 178, 180, 'move')).toBe(true);
    runFor(run, 5);
    const cannon = place(run, 'cannon', 187, 181, worker);
    advanceUntil(run, () => cannon.built, 16);
    expect(sim.colonies.player.produced.has('shell')).toBe(true);
    expect(cannon.built).toBe(true);
    expect(world.solidAt(205, 180)).toBe(true);
    expect(sim.orderCannonAttack(cannon, 215, 180, 'ground')).toBe(true);
    advanceUntil(run, () => !world.solidAt(205, 180), 12);
    expect(world.solidAt(205, 180)).toBe(false);
    expect(sim.ammo.shell).toBeLessThan(run.mission.supply[2] + JOBS.shell.amount!);
    cannon.order = { type: 'idle', x: 0, y: 0 };
    cannon.holdFire = true;

    advanceEast(run, [196, 231, 294, 346, 380], 8, worker);
    const engineer = friendly(run, 'digger').sort((a, b) => b.x - a.x)[0];
    sim.issueOrder(friendly(run, 'rifle'), 345, 180, 'move');
    runFor(run, 4);
    const siege = place(run, 'cannon', 384, 174, engineer);
    advanceUntil(run, () => siege.built, 25);
    expect(siege.built).toBe(true);
    const battery = place(run, 'cannon', 367, 186, engineer);
    advanceUntil(run, () => battery.built, 25);
    expect(battery.built).toBe(true);
    const enemyGun = sim.structures.find(s => s.faction === 'rival' && s.def.kind === 'cannon')!;
    expect(sim.orderCannonAttack(siege, enemyGun.x, enemyGun.y, 'ground')).toBe(true);
    expect(sim.orderCannonAttack(battery, enemyGun.x, enemyGun.y, 'ground')).toBe(true);
    for (let i = 0; i < 13 && !enemyGun.dead && (!siege.dead || !battery.dead) && run.state === 'playing'; i++) {
      if (workshop.queue.length === 0 && sim.ammo.shell < 10) sim.enqueueProduction(workshop, 'shell');
      runFor(run, 8);
    }
    expect(world.matAt(447, 180)).not.toBe(Mat.STEEL);
    expect(enemyGun.dead, `Enemy cannon ${enemyGun.hp}; batteries ${siege.hp}, ${battery.hp}; reserve ${sim.ammo.shell}; time ${run.elapsed}`).toBe(true);
    const guns = [siege, battery].filter(gun => !gun.dead);
    expect(guns.length).toBeGreaterThan(0);
    for (const gun of guns) expect(sim.orderCannonAttack(gun, 454, 182, 'ground')).toBe(true);
    for (let i = 0; i < 9 && !sim.nav.isPassable(89, 36); i++) {
      if (workshop.queue.length === 0 && sim.ammo.shell < 8) sim.enqueueProduction(workshop, 'shell');
      runFor(run, 7);
    }
    expect(sim.nav.isPassable(89, 36)).toBe(true);
    for (const gun of [siege, battery]) {
      gun.order = { type: 'idle', x: 0, y: 0 };
      gun.holdFire = true;
    }

    advanceEast(run, [417, 450, 484, 512], 8, engineer);
    for (let i = 0; i < 10 && run.state === 'playing'; i++) {
      supplyArmy(run, 8);
      sim.issueOrder(friendly(run, 'rifle').filter(u => u.order.type === 'idle'), 508, 180, 'advance');
      runFor(run, 8);
    }
    expect(run.state, `Vault HQ health ${sim.headquarters.rival?.hp}; ${friendly(run, 'rifle').length} rifles`).toBe('victory');
  }, 25000);
});
