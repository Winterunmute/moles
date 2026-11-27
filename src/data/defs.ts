/**
 * Data-driven definitions for materials, units, and weapons.
 * All tuning lives here — gameplay code reads these tables, never hardcodes numbers.
 */

// ---------------------------------------------------------------- Materials

// Runtime-safe enum (esbuild/isolatedModules compatible — no `const enum`).
export const Mat = {
  AIR: 0,
  DIRT: 1,
  STONE: 2,
  MINERAL: 3,
  BEDROCK: 4,
  STEEL: 5,   // player-built fortification — blast-resistant, never hand-diggable
} as const;
export type Mat = (typeof Mat)[keyof typeof Mat];

/** Damage channels future weapons can use against terrain. */
export type DamageKind = 'blast' | 'shot';

export interface MatDef {
  color: number;          // 0xRRGGBB for terrain rendering
  darkColor: number;      // variant for dithering / texture noise
  hardness: number;       // 0 = instant removal; higher = slower dig
  diggable: boolean;
  // Point-blank hits of the given kind needed to remove one texel.
  // 0 = removed instantly; Infinity = immune (bedrock).
  blastResistance: number; // explosives / charges
  shotResistance: number;  // rifles, cannons, railgun — all kinetic/energy shots
  // Yield per texel removed BY A DIGGING UNIT (careful excavation). Blasting yields nothing.
  yield: number;
}

// Array index = material id (Mat). Keep in sync with the Mat const-object above.
export const MATERIALS: MatDef[] = [
  { color: 0x000000, darkColor: 0x000000, hardness: 0,        diggable: false, blastResistance: 0,       shotResistance: 0,        yield: 0 }, // AIR
  { color: 0x6b4a2f, darkColor: 0x5a3d26, hardness: 1.0,       diggable: true,  blastResistance: 0,       shotResistance: 0,        yield: 0 }, // DIRT
  { color: 0x5d6470, darkColor: 0x4c525d, hardness: 2.0,       diggable: true,  blastResistance: 0,       shotResistance: 0.8,      yield: 0 }, // STONE
  { color: 0x3fbf7f, darkColor: 0x2e9663, hardness: 1.6,       diggable: true,  blastResistance: 0,       shotResistance: 0,        yield: 2 }, // MINERAL — glinting spoil vein
  { color: 0x232028, darkColor: 0x1b1920, hardness: Infinity,  diggable: false, blastResistance: Infinity, shotResistance: Infinity, yield: 0 }, // BEDROCK
  { color: 0x8390a8, darkColor: 0x646f85, hardness: Infinity,  diggable: false, blastResistance: 3.5,     shotResistance: 2.5,      yield: 0 }, // STEEL — ~4 charges or ~3 rifle hits per texel
];

// ---------------------------------------------------------------- Units

export type UnitKind = 'digger' | 'sapper' | 'rifle';
export type WeaponKind = 'rifle' | 'cannon';
export type AmmoKind = 'light' | 'shell';
export type Faction = 'player' | 'rival';
export const hostile = (a: Faction, b: Faction): boolean => a !== b;

export interface UnitDef {
  kind: UnitKind;
  name: string;
  hp: number;
  radius: number;          // collision radius in texels
  speed: number;           // texels per second through open ground
  vision: number;           // reveal radius in texels
  cargoCapacity: number;   // minerals carried
  digRate: number;         // texels of DIRT-equivalent excavated per second (scaled by hardness)
  digRadius: number;       // dig blob radius in texels
  charges: number;         // starting explosive charges (sapper)
  weapon?: WeaponKind;     // rifle moles carry a weapon; diggers/sappers do not
  cost: number;             // minerals to recruit
}

export const UNITS: Record<UnitKind, UnitDef> = {
  digger: {
    kind: 'digger', name: 'Digger Mole', hp: 40, radius: 2.2, speed: 22, vision: 16,
    cargoCapacity: 30, digRate: 160, digRadius: 4.5, charges: 0, cost: 20,
  },
  sapper: {
    kind: 'sapper', name: 'Sapper Mole', hp: 30, radius: 2.2, speed: 26, vision: 16,
    cargoCapacity: 0, digRate: 0, digRadius: 0, charges: 3, cost: 35,
  },
  rifle: {
    kind: 'rifle', name: 'Rifle Mole', hp: 35, radius: 2.2, speed: 24, vision: 20,
    cargoCapacity: 0, digRate: 0, digRadius: 0, charges: 0, weapon: 'rifle', cost: 40,
  },
};

// ---------------------------------------------------------------- Weapons

export interface ChargeDef {
  radius: number;       // blast radius in texels
  coreRadius: number;  // inside this radius, even stone is fully removed
  damage: number;      // max unit damage at center
  fuse: number;        // seconds after landing
  throwRange: number;  // texels
  throwSpeed: number;  // texels per second
}

export const CHARGE: ChargeDef = {
  radius: 13, coreRadius: 6, damage: 60, fuse: 1.4, throwRange: 55, throwSpeed: 90,
};

export interface WeaponDef {
  kind: WeaponKind;
  name: string;
  ammo: AmmoKind;
  range: number;            // texels
  interval: number;         // seconds between shots
  speed: number;            // projectile texels per second
  unitDamage: number;       // direct hit damage
  structureDamage: number;  // direct hit damage to HP-bearing structures
  projectileRadius: number; // hit test radius
  // Impact effects. Rifle damage accumulates across repeated hits.
  craterRadius?: number;
  craterCore?: number;
  blastRadius?: number;
  blastDamage?: number;
  terrainShotRadius?: number;
  terrainShotPower?: number;
  recoil: number;           // visual recoil distance in texels
}

export const WEAPONS: Record<WeaponKind, WeaponDef> = {
  rifle: {
    kind: 'rifle', name: 'Rifle', ammo: 'light',
    range: 70, interval: 0.55, speed: 150, unitDamage: 14, structureDamage: 6,
    projectileRadius: 0.8, recoil: 0.9,
    terrainShotRadius: 0.9, terrainShotPower: 0.12, // ~9 hits/texel; tiny hole, not digging
  },
  cannon: {
    kind: 'cannon', name: 'Cannon', ammo: 'shell',
    range: 110, interval: 3.2, speed: 78, unitDamage: 10, structureDamage: 20,
    projectileRadius: 1.4, craterRadius: 15, craterCore: 6, blastRadius: 17,
    blastDamage: 55, recoil: 2.4,
  },
};

// ---------------------------------------------------------------- Structures

export type StructureKind = 'hq' | 'barracks' | 'workshop' | 'steel_wall' | 'cannon';

export interface StructureDef {
  kind: StructureKind;
  name: string;
  length: number;          // texels along the footprint's long axis
  thickness: number;       // texels across
  cost: number;            // minerals — paid on order placement, refunded on cancel
  buildTime: number;       // seconds of builder work to complete
  hp?: number;             // HP-bearing structures persist as entities (cannon)
  weapon?: WeaponKind;     // manned emplacement weapon
}

// A site is only a temporary entity. On completion it stamps Mat.STEEL into
// the world and disappears — finished walls are terrain, with no HP bar and
// no hand digging. Their toughness lives in MATERIALS[Mat.STEEL].
export const STRUCTURES: Record<StructureKind, StructureDef> = {
  hq: { kind: 'hq', name: 'Colony HQ', length: 20, thickness: 15, cost: 0, buildTime: 0, hp: 260 },
  barracks: { kind: 'barracks', name: 'Barracks', length: 15, thickness: 10, cost: 55, buildTime: 7, hp: 115 },
  workshop: { kind: 'workshop', name: 'Ammo Workshop', length: 15, thickness: 10, cost: 45, buildTime: 6, hp: 100 },
  steel_wall: {
    kind: 'steel_wall', name: 'Steel Wall',
    length: 15, thickness: 5, cost: 25, buildTime: 6,
  },
  cannon: {
    kind: 'cannon', name: 'Cannon Emplacement',
    length: 10, thickness: 10, cost: 60, buildTime: 9,
    hp: 120, weapon: 'cannon',
  },
};

export type JobKind = UnitKind | AmmoKind | 'explosive';
export const JOBS: Record<JobKind, { label: string; facility: StructureKind; cost: number; time: number; amount?: number }> = {
  digger: { label: 'Digger Mole', facility: 'hq', cost: UNITS.digger.cost, time: 5 },
  rifle: { label: 'Rifle Mole', facility: 'barracks', cost: UNITS.rifle.cost, time: 8 },
  sapper: { label: 'Sapper Mole', facility: 'barracks', cost: UNITS.sapper.cost, time: 7 },
  light: { label: '36 light rounds', facility: 'workshop', cost: 12, time: 5, amount: 36 },
  shell: { label: '8 shells', facility: 'workshop', cost: 20, time: 7, amount: 8 },
  explosive: { label: '3 charges', facility: 'workshop', cost: 24, time: 6, amount: 3 },
};
export const POPULATION_CAP = 24;
export const PRODUCTION_QUEUE_CAP = 5;

// ---------------------------------------------------------------- Economy

export const ECONOMY = {
  startMinerals: 0,
  objectiveMinerals: 100,    // slice "win" toast
  startLightAmmo: 120,       // shared stockpile — rifle rounds
  startShells: 18,           // shared stockpile — cannon shells
};
