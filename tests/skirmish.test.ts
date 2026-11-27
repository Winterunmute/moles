import { describe, expect, it } from 'vitest';
import { CampaignProgress, MISSIONS, MissionRun } from '../src/campaign.js';
import { JOBS, Mat, STRUCTURES, type JobKind, type StructureKind } from '../src/data/defs.js';
import { commandCard } from '../src/hud-commands.js';
import { snapStructure, type Structure } from '../src/sim/structure.js';
import type { Unit } from '../src/sim/unit.js';
import { buildSkirmishMission, SKIRMISH_RESOURCES, SKIRMISH_UNLOCKS, type SkirmishOptions } from '../src/skirmish.js';

const options = (overrides: Partial<SkirmishOptions> = {}): SkirmishOptions => ({
  opponent: 'ai', resources: 'standard', seed: 4242, ...overrides,
});

function step(run: MissionRun, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60) && run.state === 'playing'; i++) {
    run.update(1 / 60);
    run.sim.events.length = 0;
  }
}

function fingerprint(run: MissionRun): number {
  let hash = 2166136261;
  for (let i = 0; i < run.world.tex.length; i++) {
    hash ^= run.world.tex[i];
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function footprintClear(run: MissionRun, structure: Structure): boolean {
  const bounds = structure.bounds();
  for (let y = bounds.y0; y <= bounds.y1; y++) {
    for (let x = bounds.x0; x <= bounds.x1; x++) {
      if (run.world.matAt(x, y) !== Mat.AIR) return false;
    }
  }
  return true;
}

function friendly(run: MissionRun, kind: Unit['def']['kind']): Unit[] {
  return run.sim.units.filter(unit => !unit.dead && unit.faction === 'player' && unit.def.kind === kind);
}

function productionLabels(run: MissionRun, building: Structure): string[] {
  return commandCard({
    page: 'production', sim: run.sim, mission: run.mission, units: [], building, targeting: null,
  }).commands.map(command => command.label);
}

describe('skirmish battlefield', () => {
  it('generates a valid cavern with open bases, minerals and several approaches', () => {
    const run = new MissionRun(buildSkirmishMission(options()));
    const { world, sim } = run;
    expect(sim.headquarters.player).toBeDefined();
    expect(sim.headquarters.rival).toBeDefined();
    for (const structure of sim.structures) expect(footprintClear(run, structure), structure.def.name).toBe(true);
    for (const unit of sim.units) {
      expect(world.solidAt(Math.round(unit.x), Math.round(unit.y)), `${unit.def.name} spawned in terrain`).toBe(false);
    }
    const [x0, y0, x1, y1] = run.mission.boundary;
    expect(world.matAt(x0 - 1, 180)).toBe(Mat.BEDROCK);
    expect(world.matAt(x1 + 1, 180)).toBe(Mat.BEDROCK);
    expect(world.matAt(320, y0 - 1)).toBe(Mat.BEDROCK);
    expect(world.matAt(320, y1 + 1)).toBe(Mat.BEDROCK);

    let localOre = 0;
    for (let y = 130; y <= 230; y++) {
      for (let x = 30; x <= 160; x++) if (world.matAt(x, y) === Mat.MINERAL) localOre++;
    }
    expect(localOre).toBeGreaterThan(40);
    for (const [x, y] of [[180, 180], [320, 90], [320, 278], [480, 180]]) {
      expect(world.matAt(x, y), `Route ${x},${y}`).toBe(Mat.AIR);
    }
  });

  it('reproduces the same battlefield for the same seed', () => {
    const first = new MissionRun(buildSkirmishMission(options({ seed: 12345 })));
    const repeat = new MissionRun(buildSkirmishMission(options({ seed: 12345 })));
    const different = new MissionRun(buildSkirmishMission(options({ seed: 12346 })));
    expect(fingerprint(first)).toBe(fingerprint(repeat));
    expect(fingerprint(first)).not.toBe(fingerprint(different));
  });
});

describe('skirmish technology', () => {
  it('applies each starting resource configuration and still charges for technology', () => {
    for (const preset of ['standard', 'generous', 'sandbox'] as const) {
      const run = new MissionRun(buildSkirmishMission(options({ resources: preset })));
      const expected = SKIRMISH_RESOURCES[preset].player;
      expect(run.sim.minerals, preset).toBe(expected[0]);
      expect(run.sim.ammo.light, preset).toBe(expected[1]);
      expect(run.sim.ammo.shell, preset).toBe(expected[2]);
      expect(run.sim.ammo.explosive, preset).toBe(expected[3]);

      const minerals = run.sim.minerals;
      expect(run.sim.enqueueProduction(run.sim.headquarters.player!, 'digger')).toBe(true);
      expect(run.sim.minerals).toBe(minerals - JOBS.digger.cost);
    }
  });

  it('derives build unlocks from structure definitions and exposes every job', () => {
    const run = new MissionRun(buildSkirmishMission(options({ resources: 'generous' })));
    const { sim, mission } = run;
    expect(mission.allTechnology).toBe(true);
    expect(mission.unlocks).toEqual(SKIRMISH_UNLOCKS);
    expect(mission.unlocks).toEqual((Object.keys(STRUCTURES) as StructureKind[]).filter(kind => kind !== 'hq'));

    const hq = sim.headquarters.player!;
    const barracks = sim.structures.find(structure => structure.faction === 'player' && structure.def.kind === 'barracks')!;
    const workshop = sim.structures.find(structure => structure.faction === 'player' && structure.def.kind === 'workshop')!;
    for (const building of [hq, barracks, workshop]) {
      const expected = (Object.keys(JOBS) as JobKind[]).filter(kind => JOBS[kind].facility === building.def.kind);
      expect(productionLabels(run, building)).toEqual(expect.arrayContaining(expected.map(kind => JOBS[kind].label)));
    }

    expect(sim.enqueueProduction(barracks, 'sapper')).toBe(true);
    expect(sim.enqueueProduction(workshop, 'shell')).toBe(true);
    expect(sim.enqueueProduction(workshop, 'explosive')).toBe(true);

    const buildLabels = commandCard({
      page: 'build', sim, mission, units: friendly(run, 'digger'), targeting: null,
    }).commands.map(command => command.label);
    expect(buildLabels).toEqual(expect.arrayContaining(SKIRMISH_UNLOCKS.map(kind => STRUCTURES[kind].name)));

    const [worker] = friendly(run, 'digger');
    const spot = snapStructure(146, 178, true, 'cannon');
    const check = sim.placement('cannon', spot.cx, spot.cy, spot.horizontal);
    expect(check.ok, check.reason).toBe(true);
    const minerals = sim.minerals;
    expect(sim.placeStructure('cannon', spot.cx, spot.cy, spot.horizontal, worker)).toBeTruthy();
    expect(sim.minerals).toBe(minerals - STRUCTURES.cannon.cost);
  });

  it('leaves campaign technology restrictions unchanged', () => {
    expect(MISSIONS.map(mission => mission.unlocks)).toEqual([
      ['barracks', 'steel_wall'],
      ['barracks', 'workshop', 'steel_wall'],
      ['barracks', 'workshop', 'steel_wall', 'cannon'],
    ]);
    const early = new MissionRun(MISSIONS[0]);
    const earlyBarracks = early.sim.addBuilding('barracks', 80, 202, 'player');
    expect(productionLabels(early, earlyBarracks)).not.toContain(JOBS.sapper.label);

    const middle = new MissionRun(MISSIONS[1]);
    const middleWorkshop = middle.sim.structures.find(structure => structure.def.kind === 'workshop' && structure.faction === 'player')!;
    expect(productionLabels(middle, middleWorkshop)).not.toContain(JOBS.shell.label);
    expect(productionLabels(middle, middleWorkshop)).not.toContain(JOBS.explosive.label);

    const late = new MissionRun(MISSIONS[2]);
    const lateBarracks = late.sim.structures.find(structure => structure.def.kind === 'barracks' && structure.faction === 'player')!;
    const lateWorkshop = late.sim.structures.find(structure => structure.def.kind === 'workshop' && structure.faction === 'player')!;
    expect(productionLabels(late, lateBarracks)).toContain(JOBS.sapper.label);
    expect(productionLabels(late, lateWorkshop)).toEqual(expect.arrayContaining([JOBS.shell.label, JOBS.explosive.label]));
  });
});

describe('skirmish lifecycle', () => {
  it('initializes an AI opponent with conventional victory and defeat', () => {
    const mission = buildSkirmishMission(options());
    const run = new MissionRun(mission);
    expect(run.ai).toBeDefined();
    expect(run.mission.rival).toBeDefined();
    expect(run.sim.headquarters.rival).toBeDefined();
    expect(run.sim.units.some(unit => unit.faction === 'rival')).toBe(true);
    expect(run.objectives()).toHaveLength(1);

    run.sim.headquarters.rival!.dead = true;
    step(run, 0.4);
    expect(run.state).toBe('victory');

    const retry = new MissionRun(buildSkirmishMission(options()));
    retry.sim.headquarters.player!.dead = true;
    step(retry, 0.4);
    expect(retry.state).toBe('defeat');
  });

  it('initializes a peaceful sandbox without a rival, objectives or premature victory', () => {
    const run = new MissionRun(buildSkirmishMission(options({ opponent: 'none', resources: 'sandbox' })));
    expect(run.ai).toBeUndefined();
    expect(run.sim.headquarters.rival).toBeUndefined();
    expect(run.sim.units.some(unit => unit.faction === 'rival')).toBe(false);
    expect(run.objectives()).toEqual([]);
    step(run, 3);
    expect(run.state).toBe('playing');
    expect(run.sim.minerals).toBe(SKIRMISH_RESOURCES.sandbox.player[0]);
  });

  it('restarts into a fresh match without touching campaign progress', () => {
    const writes: string[] = [];
    const store = { getItem: () => null, setItem: (key: string, value: string) => { writes.push(`${key}=${value}`); } };
    expect(new CampaignProgress(store).completed).toBe(0);

    const first = new MissionRun(buildSkirmishMission(options({ seed: 777 })));
    first.sim.headquarters.player!.dead = true;
    step(first, 0.4);
    expect(first.state).toBe('defeat');

    const restart = new MissionRun(buildSkirmishMission(options({ seed: 777 })));
    expect(restart.state).toBe('playing');
    expect(restart.elapsed).toBe(0);
    expect(restart.sim.headquarters.player!.dead).toBe(false);
    expect(restart.sim.minerals).toBe(SKIRMISH_RESOURCES.standard.player[0]);
    expect(restart.world).not.toBe(first.world);
    expect(writes).toEqual([]);
  });
});
