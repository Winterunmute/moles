import { Mat, type Faction, type StructureKind, type UnitKind } from './data/defs.js';
import { NavGrid } from './nav/nav.js';
import { ColonyAI, type Point, type RivalPlan } from './sim/colony-ai.js';
import { Sim } from './sim/sim.js';
import { snapStructure } from './sim/structure.js';
import { World, TEX_H, TEX_W } from './terrain/world.js';
import { generateWorld } from './terrain/worldgen.js';

type Cave = readonly [number, number, number, number];
type Spawn = readonly [UnitKind, number, number];
type Building = readonly [StructureKind, number, number];

export type GameMode = 'campaign' | 'skirmish';

export interface Mission {
  id: string;
  name: string;
  sector: string;
  briefing: string;
  debrief: string;
  seed: number;
  mode?: GameMode;                  // defaults to campaign
  allTechnology?: boolean;          // skirmish exposes every implemented job
  boundary: readonly [number, number, number, number];
  hq: Point;
  enemyHq?: Point;                  // omitted in peaceful sandbox
  enemyHealth?: number;
  caves: Cave[];
  tunnels: { points: Point[]; width: number }[];
  plugs: Cave[];
  veins: Cave[];
  player: Spawn[];
  enemy: Spawn[];
  playerBuildings?: Building[];
  enemyBuildings?: Building[];
  walls?: { position: Point; horizontal: boolean }[];
  supply: readonly [number, number, number];
  enemySupply?: readonly [number, number, number];
  explosive?: number;
  enemyExplosive?: number;
  unlocks: StructureKind[];
  hint: Point;
  rival?: RivalPlan;
}

export const MISSIONS: readonly Mission[] = [
  {
    id: 'beneath', name: 'Beneath the Surface', sector: 'The Rootline',
    briefing: 'The Lamplight Colony has struck green ore beneath the old roots. Get a mine working and build a barracks. A Redclaw lookout has been tapping on the far side of the eastern seam.',
    debrief: 'The mine is running, the lookout has fallen, and the first Lamplight recruits are reporting for duty.',
    seed: 3641, boundary: [30, 102, 270, 255], hq: [95, 180], enemyHq: [222, 180], enemyHealth: 135,
    caves: [[98, 180, 49, 37], [214, 180, 32, 28]],
    tunnels: [{ points: [[126, 180], [151, 180]], width: 10 }, { points: [[167, 180], [199, 180]], width: 10 }],
    plugs: [[158, 180, 171, 190], [155, 169, 171, 179]],
    veins: [[149, 171, 6, 7], [129, 148, 7, 8], [103, 220, 10, 9]],
    player: [['digger', 114, 175], ['digger', 110, 194], ['rifle', 125, 189]],
    enemy: [['rifle', 212, 173]],
    supply: [45, 55, 0], enemySupply: [0, 12, 0],
    unlocks: ['barracks', 'steel_wall'], hint: [148, 171],
  },
  {
    id: 'tunnels', name: 'Tunnel Warfare', sector: 'The Silt Narrows',
    briefing: 'Redclaw crews are cutting through the old freight tunnel. Recruit rifles, keep the workshop fed, and decide where to make your stand. Their command post lies to the east.',
    debrief: 'Redclaw has lost the Narrows. The surviving crews have fallen back to their fortified deep colony.',
    seed: 5973, boundary: [20, 64, 520, 306], hq: [95, 180], enemyHq: [432, 180],
    caves: [[103, 180, 57, 42], [246, 180, 34, 27], [425, 180, 57, 46], [197, 113, 31, 24]],
    tunnels: [
      { points: [[138, 180], [249, 180], [391, 180]], width: 11 },
      { points: [[128, 153], [185, 113], [205, 115], [253, 167]], width: 11 },
    ],
    plugs: [[175, 168, 190, 192], [310, 168, 327, 192], [218, 129, 230, 146]],
    veins: [[151, 157, 8, 10], [124, 218, 10, 9], [248, 153, 12, 12], [465, 160, 14, 9], [206, 99, 8, 8]],
    player: [['digger', 113, 178], ['digger', 113, 195], ['rifle', 130, 168], ['rifle', 131, 194]],
    enemy: [['digger', 449, 174], ['digger', 397, 176], ['rifle', 395, 170], ['rifle', 407, 191]],
    playerBuildings: [['barracks', 122, 156]], enemyBuildings: [['barracks', 419, 204]],
    supply: [118, 28, 0], enemySupply: [75, 40, 0],
    unlocks: ['barracks', 'workshop', 'steel_wall'], hint: [153, 157],
    rival: { retaliation: 46, interval: 13, strength: 4, mining: [465, 160], workshop: [457, 201], approach: [[319, 180], [245, 180], [182, 180], [145, 180], [116, 168]] },
  },
  {
    id: 'offensive', name: 'The Deep Offensive', sector: 'The Ironroot Vault',
    briefing: 'Redclaw has plated the central approach and trained a cannon on it. Shell the barricade, tunnel through the north ridge, or work your way around the southern ore fields. Bring down their headquarters.',
    debrief: 'Redclaw’s deep headquarters has fallen. Lamplight’s miners can finally follow the green seams in peace.',
    seed: 6637, boundary: [15, 14, 614, 344], hq: [95, 180], enemyHq: [530, 178],
    caves: [[107, 180, 60, 46], [295, 180, 56, 39], [529, 178, 60, 52], [310, 88, 60, 33],
      [317, 272, 65, 31], [420, 267, 34, 21], [447, 105, 30, 24]],
    tunnels: [
      { points: [[140, 180], [285, 180], [487, 180]], width: 14 },
      { points: [[131, 152], [180, 99], [279, 88], [410, 91], [450, 105], [498, 150]], width: 11 },
      { points: [[137, 206], [198, 253], [279, 272], [420, 267], [496, 203]], width: 12 },
    ],
    plugs: [[205, 165, 227, 195], [397, 165, 416, 195], [197, 86, 216, 108], [453, 106, 467, 132],
      [230, 248, 244, 273], [432, 240, 449, 265]],
    veins: [[156, 152, 11, 11], [130, 225, 12, 10], [295, 143, 15, 12], [332, 252, 18, 10],
      [307, 69, 13, 9], [560, 153, 15, 12], [417, 251, 10, 8]],
    player: [['digger', 118, 180], ['digger', 112, 199], ['digger', 137, 179], ['rifle', 141, 191], ['rifle', 135, 162], ['rifle', 122, 165], ['sapper', 122, 205]],
    enemy: [['digger', 550, 165], ['digger', 510, 205], ['rifle', 505, 167], ['rifle', 493, 194], ['rifle', 516, 193]],
    playerBuildings: [['barracks', 115, 151], ['workshop', 74, 201]],
    enemyBuildings: [['barracks', 516, 146], ['workshop', 563, 194], ['cannon', 469, 180]],
    walls: [{ position: [449, 174], horizontal: false }, { position: [449, 189], horizontal: false }],
    supply: [160, 78, 6], enemySupply: [108, 63, 5],
    unlocks: ['barracks', 'workshop', 'steel_wall', 'cannon'], hint: [156, 152],
    rival: { retaliation: 70, interval: 17, strength: 5, mining: [560, 153], workshop: [563, 194], approach: [[479, 218], [425, 263], [317, 273], [223, 262], [171, 232], [129, 205]] },
  },
];

function tunnel(world: World, points: Point[], radius: number): void {
  for (let segment = 1; segment < points.length; segment++) {
    const [x, y] = points[segment - 1];
    const [tx, ty] = points[segment];
    const n = Math.ceil(Math.hypot(tx - x, ty - y) / 3);
    for (let i = 0; i <= n; i++) world.stampBlob(x + (tx - x) * i / n, y + (ty - y) * i / n, radius, Mat.AIR);
  }
}

export type MissionState = 'playing' | 'victory' | 'defeat';
export interface Objective { label: string; done: boolean; hint: string; }

export class MissionRun {
  readonly sim: Sim;
  readonly world = new World();
  readonly ai?: ColonyAI;
  state: MissionState = 'playing';
  elapsed = 0;
  private evaluation = 0;

  constructor(readonly mission: Mission) {
    const { world } = this;
    generateWorld(world, mission.seed);
    for (const cave of mission.caves) world.carveEllipse(...cave);
    for (const passage of mission.tunnels) tunnel(world, passage.points, passage.width);
    for (const plug of mission.plugs) world.stampRect(...plug, Mat.DIRT);
    for (const [x, y, width, height] of mission.veins) {
      for (let offset = -width; offset <= width; offset += 3) {
        world.stampBlob(x + offset, y + Math.sin(offset * 0.4) * height * 0.35, height * 0.7, Mat.MINERAL);
      }
    }
    const [x0, y0, x1, y1] = mission.boundary;
    world.stampRect(0, 0, TEX_W - 1, y0 - 1, Mat.BEDROCK);
    world.stampRect(0, y1 + 1, TEX_W - 1, TEX_H - 1, Mat.BEDROCK);
    world.stampRect(0, y0, x0 - 1, y1, Mat.BEDROCK);
    world.stampRect(x1 + 1, y0, TEX_W - 1, y1, Mat.BEDROCK);

    world.seen.fill(0);
    const [x, y] = mission.hq;
    world.revealAround(x, y, 64);
    const sim = this.sim = new Sim(world, new NavGrid(world), { x, y });
    for (const faction of ['player', 'rival'] as const) {
      const player = faction === 'player';
      const origin = player ? mission.hq : mission.enemyHq;
      if (!origin) continue;
      const [cx, cy] = origin;
      this.startBuilding(faction, ['hq', cx, cy]);
      for (const building of (player ? mission.playerBuildings : mission.enemyBuildings) ?? []) this.startBuilding(faction, building);
      for (const [kind, ux, uy] of player ? mission.player : mission.enemy) {
        const unit = sim.spawn(kind, ux, uy, faction);
        if (player && mission.mode !== 'skirmish' && mission.id === 'beneath' && kind === 'digger') unit.hold = true;
      }
      const [minerals, light, shell] = player ? mission.supply : mission.enemySupply ?? [0, 0, 0];
      const explosive = player ? mission.explosive ?? 0 : mission.enemyExplosive ?? 0;
      Object.assign(sim.colonies[faction], { minerals, ammo: { light, shell, explosive } });
    }
    for (const wall of mission.walls ?? []) {
      const p = snapStructure(...wall.position, wall.horizontal, 'steel_wall');
      sim.addBuilding('steel_wall', p.cx, p.cy, 'rival', p.horizontal);
    }
    const rivalHq = sim.headquarters.rival;
    if (rivalHq && mission.enemyHealth) rivalHq.hp = rivalHq.maxHp = mission.enemyHealth;
    if (mission.rival) this.ai = new ColonyAI(sim, mission.rival);
  }

  private startBuilding(faction: Faction, [kind, x, y]: Building): void {
    const p = snapStructure(x, y, true, kind);
    if (kind === 'hq') this.sim.headquartersAt(faction, p.cx, p.cy);
    else this.sim.addBuilding(kind, p.cx, p.cy, faction);
  }

  objectives(): Objective[] {
    const { sim, mission } = this;
    const colony = sim.colonies.player;
    const objective: Objective[] = [];
    if (mission.mode === 'skirmish') {
      if (sim.headquarters.rival) objective.push({
        label: 'Destroy the Redclaw headquarters',
        done: !!sim.headquarters.rival.dead,
        hint: 'Build up your colony, then open a route to the rival headquarters.',
      });
      return objective;
    }
    if (mission.id === 'beneath') {
      objective.push(
        { label: `Deposit 30 minerals (${Math.min(30, colony.deposited)}/30)`, done: colony.deposited >= 30,
          hint: 'Select a digger and right-click the marked seam. A full digger returns to HQ automatically.' },
        { label: 'Build a barracks', done: colony.built.has('barracks'),
          hint: 'Keep one digger mining. With the other selected, open Build, choose Barracks, and click clear cavern floor.' },
        { label: 'Recruit a rifle mole', done: colony.produced.has('rifle'),
          hint: 'Select the finished barracks and queue a rifle mole. Mine more ore if you need it.' },
      );
    }
    if (mission.id === 'tunnels') {
      objective.push({ label: 'Produce light ammunition', done: colony.produced.has('light'),
        hint: 'Build an Ammo Workshop with a digger, then select the workshop and queue light rounds.' });
    }
    objective.push({ label: mission.id === 'beneath' ? 'Destroy the Redclaw outpost' : 'Destroy the Redclaw headquarters',
      done: !!sim.headquarters.rival?.dead, hint: mission.id === 'offensive'
        ? 'Keep rifles clear of shell blasts. The north and south tunnels offer ways around the steel barricade.'
        : 'Move rifles up beside your diggers. Excavate eastward, then send the rifles through the opening.' });
    return objective;
  }

  update(dt: number): void {
    if (this.state !== 'playing') return;
    this.elapsed += dt;
    this.ai?.update(this.elapsed);
    this.sim.update(dt);
    if (this.elapsed < this.evaluation) return;
    this.evaluation = this.elapsed + 0.2;
    const objectives = this.objectives();
    if (this.sim.headquarters.player?.dead) this.state = 'defeat';
    else if (objectives.length && objectives.every(objective => objective.done)) this.state = 'victory';
  }
}

const STORAGE_KEY = 'moles-campaign-v1';
export type CampaignStorage = Pick<Storage, 'getItem' | 'setItem'>;

export class CampaignProgress {
  completed = 0;

  constructor(private storage?: CampaignStorage) {
    try {
      const value = Number(this.storage?.getItem(STORAGE_KEY));
      if (Number.isInteger(value) && value >= 0) this.completed = Math.min(value, MISSIONS.length);
    } catch { /* Storage may be unavailable in restricted browser contexts. */ }
  }

  unlocked(index: number): boolean {
    return Number.isInteger(index) && index >= 0 && index < MISSIONS.length && index <= this.completed;
  }

  finish(index: number): void {
    if (!this.unlocked(index) || index < this.completed) return;
    this.completed = index + 1;
    try { this.storage?.setItem(STORAGE_KEY, String(this.completed)); } catch { /* Progress remains available for this visit. */ }
  }
}
