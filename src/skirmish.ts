import type { Mission } from './campaign.js';
import type { Point } from './sim/colony-ai.js';
import { STRUCTURES, type StructureKind, type UnitKind } from './data/defs.js';

type Cave = readonly [number, number, number, number];
type Spawn = readonly [UnitKind, number, number];
type Building = readonly [StructureKind, number, number];

export type SkirmishOpponent = 'none' | 'ai';
export type SkirmishResources = 'standard' | 'generous' | 'sandbox';

export interface SkirmishOptions {
  opponent: SkirmishOpponent;
  resources: SkirmishResources;
  seed?: number;
}

/** Derived from the structure definitions; HQ is always granted by the mission. */
export const SKIRMISH_UNLOCKS = (Object.keys(STRUCTURES) as StructureKind[])
  .filter(kind => kind !== 'hq');

type ResourcePreset = {
  player: readonly [number, number, number, number];
  rival: readonly [number, number, number, number];
};

/** minerals, light rounds, shells, explosive charges */
export const SKIRMISH_RESOURCES: Record<SkirmishResources, ResourcePreset> = {
  standard: { player: [260, 90, 8, 3], rival: [220, 70, 6, 0] },
  generous: { player: [600, 180, 24, 10], rival: [360, 110, 12, 0] },
  sandbox: { player: [3000, 500, 100, 60], rival: [360, 110, 12, 0] },
};

export function resolveSkirmishSeed(seed?: number): number {
  return Number.isFinite(seed) ? Math.trunc(seed as number) >>> 0 : Math.floor(Math.random() * 0xffffffff) >>> 0;
}

const BOUNDARY = [24, 24, 616, 336] as const;
const PLAYER_HQ: Point = [94, 180];
const RIVAL_HQ: Point = [546, 180];

const CAVES: Cave[] = [
  [94, 180, 64, 50], [546, 180, 64, 50], [320, 180, 48, 34],
  [210, 94, 32, 25], [320, 82, 42, 27], [430, 94, 32, 25],
  [210, 266, 32, 25], [320, 278, 44, 29], [430, 266, 32, 25],
];

const TUNNELS = [
  { points: [[150, 180], [320, 180], [590, 180]] as Point[], width: 16 },
  { points: [[140, 165], [210, 94], [320, 82], [430, 94], [510, 140]] as Point[], width: 12 },
  { points: [[140, 195], [210, 266], [320, 278], [430, 266], [510, 215]] as Point[], width: 12 },
];

const PLUGS: Cave[] = [
  [236, 168, 254, 192], [388, 168, 406, 192],
  [276, 72, 294, 94], [276, 266, 294, 290],
];

const VEINS: Cave[] = [
  [165, 145, 8, 8], [165, 215, 8, 8], [250, 150, 12, 10], [250, 225, 12, 10],
  [330, 155, 14, 12], [330, 230, 14, 12], [430, 150, 12, 10], [430, 225, 12, 10],
  [570, 145, 8, 8], [570, 215, 8, 8], [310, 68, 12, 8], [310, 292, 12, 8],
];

const PLAYER_UNITS: Spawn[] = [
  ['digger', 110, 175], ['digger', 110, 195], ['digger', 122, 185],
  ['rifle', 132, 165], ['rifle', 132, 195], ['sapper', 122, 205],
];

const RIVAL_UNITS: Spawn[] = [
  ['digger', 530, 175], ['digger', 530, 195],
  ['rifle', 510, 165], ['rifle', 510, 195], ['rifle', 522, 210],
];

const PLAYER_BUILDINGS: Building[] = [['barracks', 128, 150], ['workshop', 128, 210]];
const RIVAL_BUILDINGS: Building[] = [
  ['barracks', 512, 150], ['workshop', 512, 210], ['cannon', 484, 180],
];

/**
 * Build a standalone match as an ordinary Mission. Campaign missions keep
 * their own IDs, unlock lists and objective rules; skirmish derives its tech
 * set from STRUCTURES/JOBS instead of a second hand-maintained unlock list.
 */
export function buildSkirmishMission(options: SkirmishOptions): Mission {
  const seed = resolveSkirmishSeed(options.seed);
  const ai = options.opponent === 'ai';
  const [minerals, light, shells, charges] = SKIRMISH_RESOURCES[options.resources].player;
  const [rivalMinerals, rivalLight, rivalShells, rivalCharges] = SKIRMISH_RESOURCES[options.resources].rival;
  return {
    id: `skirmish-${seed}-${options.opponent}`,
    name: ai ? 'Skirmish' : 'Sandbox',
    sector: `Seed ${seed} · ${ai ? 'AI opponent' : 'Peaceful'}`,
    briefing: ai
      ? 'A full Lamplight colony faces Redclaw across three underground approaches. Every implemented unit, structure and weapon is available. Destroy their headquarters.'
      : 'A private cavern for experimentation. Every implemented unit, structure and weapon is available, with no rival colony and no objectives.',
    debrief: 'Redclaw has been driven from the cavern.',
    seed,
    mode: 'skirmish',
    allTechnology: true,
    boundary: BOUNDARY,
    hq: PLAYER_HQ,
    enemyHq: ai ? RIVAL_HQ : undefined,
    caves: [...CAVES],
    tunnels: TUNNELS.map(tunnel => ({ points: [...tunnel.points], width: tunnel.width })),
    plugs: [...PLUGS],
    veins: [...VEINS],
    player: [...PLAYER_UNITS],
    enemy: ai ? [...RIVAL_UNITS] : [],
    playerBuildings: [...PLAYER_BUILDINGS],
    enemyBuildings: ai ? [...RIVAL_BUILDINGS] : undefined,
    supply: [minerals, light, shells],
    explosive: charges,
    enemySupply: [rivalMinerals, rivalLight, rivalShells],
    enemyExplosive: rivalCharges,
    unlocks: [...SKIRMISH_UNLOCKS],
    hint: [0, 0],
    rival: ai ? {
      retaliation: 45,
      interval: 12,
      strength: 6,
      mining: [570, 145],
      workshop: [512, 210],
      approach: [[480, 180], [420, 180], [340, 180], [260, 180], [190, 180], [130, 180]],
    } : undefined,
  };
}
