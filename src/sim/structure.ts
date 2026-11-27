/**
 * Structures — temporary construction sites for steel wall fortifications.
 *
 * A site is an ENTITY only while scaffolding is up: it owns progress,
 * footprint collision, and the cancel/refund path. On completion the site
 * stamps Mat.STEEL into the world and disappears; the finished wall is then
 * ordinary terrain — no HP bar, no separate collision, no hand digging.
 *
 * Footprint rule: walls snap to the navigation grid so the blocked nav
 * cells exactly match the visible footprint (length 15 = 3 cells,
 * thickness 5 = 1 cell). One segment at a time in V1.
 */

import { World, TEX_W, TEX_H, NAV_CELL } from '../terrain/world.js';
import { JOBS, Mat, STRUCTURES } from '../data/defs.js';
import type { Faction, JobKind, StructureDef, StructureKind } from '../data/defs.js';

// Re-exported for the existing sim/input/render imports; tuning lives in defs.ts.
export { STRUCTURES } from '../data/defs.js';
export type { StructureDef, StructureKind } from '../data/defs.js';

export interface PlacementCheck {
  ok: boolean;
  reason: string;
  x0: number; y0: number; x1: number; y1: number;   // inclusive texel bounds
}

let nextId = 1;

export interface ProductionJob {
  id: number;
  kind: JobKind;
  elapsed: number;
}

/** World-space destination for recruits leaving a unit-producing building. */
export interface RallyPoint {
  x: number;
  y: number;
}

const productionFacilities = new Set(Object.values(JOBS).map(job => job.facility));
const unitProducerFacilities = new Set(Object.values(JOBS)
  .filter(job => job.amount === undefined)
  .map(job => job.facility));

export function isProductionFacility(structure: Structure | undefined): boolean {
  return !!structure?.built && productionFacilities.has(structure.def.kind);
}

/** Rally points apply only to buildings that actually recruit units. */
export function isUnitProducer(structure: Structure | undefined): structure is Structure {
  return !!structure?.built && unitProducerFacilities.has(structure.def.kind);
}

export class Structure {
  readonly id = nextId++;
  readonly def: StructureDef;
  /** Footprint center in texels. */
  x: number;
  y: number;
  horizontal: boolean;
  progress = 0;    // 0..1 construction progress
  built = false;
  hp: number;
  maxHp: number;
  dead = false;
  /** Current order for HP-bearing emplacements. */
  order: { type: 'idle' | 'attack_ground' | 'attack_unit' | 'attack_structure'; x: number; y: number; targetId?: number } = { type: 'idle', x: 0, y: 0 };
  queue: ProductionJob[] = [];
  /** Optional, independently owned rally destination for newly produced units. */
  rally?: RallyPoint;
  aim = 0;          // barrel angle in radians (0 = right)
  fireCooldown = 0;
  holdFire = false;

  constructor(kind: StructureKind, cx: number, cy: number, horizontal: boolean, readonly faction: Faction = 'player') {
    this.def = STRUCTURES[kind];
    this.x = cx; this.y = cy; this.horizontal = horizontal;
    this.maxHp = this.def.hp ?? 0;
    this.hp = this.maxHp || 45;
    this.maxHp ||= 45;
  }

  /** Inclusive texel bounds of the footprint. */
  bounds(): { x0: number; y0: number; x1: number; y1: number } {
    const hl = (this.def.length - 1) / 2, ht = (this.def.thickness - 1) / 2;
    return this.horizontal
      ? { x0: Math.round(this.x - hl), y0: Math.round(this.y - ht), x1: Math.round(this.x + hl), y1: Math.round(this.y + ht) }
      : { x0: Math.round(this.x - ht), y0: Math.round(this.y - hl), x1: Math.round(this.x + ht), y1: Math.round(this.y + hl) };
  }

  /** Nav cells this structure blocks (exact: snapped footprint). */
  cellRange(): { cx0: number; cy0: number; cx1: number; cy1: number } {
    const b = this.bounds();
    return {
      cx0: Math.floor(b.x0 / NAV_CELL), cy0: Math.floor(b.y0 / NAV_CELL),
      cx1: Math.floor(b.x1 / NAV_CELL), cy1: Math.floor(b.y1 / NAV_CELL),
    };
  }

  containsPoint(px: number, py: number): boolean {
    const b = this.bounds();
    return px >= b.x0 && px <= b.x1 && py >= b.y0 && py <= b.y1;
  }

  containsCircle(cx: number, cy: number, r: number): boolean {
    const b = this.bounds();
    const nx = Math.max(b.x0, Math.min(b.x1, cx));
    const ny = Math.max(b.y0, Math.min(b.y1, cy));
    return Math.hypot(cx - nx, cy - ny) <= r;
  }

  /** Distance from a point to the nearest point of the footprint. */
  distanceTo(px: number, py: number): number {
    const b = this.bounds();
    const nx = Math.max(b.x0, Math.min(b.x1, px));
    const ny = Math.max(b.y0, Math.min(b.y1, py));
    return Math.hypot(px - nx, py - ny);
  }
}

/**
 * Snap a wall placement (cursor position + orientation) onto the nav grid
 * so blocked cells exactly match the visible footprint. Returns the
 * footprint's center and orientation.
 */
export function snapStructure(wx: number, wy: number, horizontal: boolean, kind: StructureKind): { cx: number; cy: number; horizontal: boolean } {
  const def = STRUCTURES[kind];
  const hl = (def.length - 1) / 2, ht = (def.thickness - 1) / 2;
  if (horizontal) {
    const x0 = Math.round((wx - def.length / 2) / NAV_CELL) * NAV_CELL;
    const y0 = Math.round((wy - def.thickness / 2) / NAV_CELL) * NAV_CELL;
    return { cx: x0 + hl, cy: y0 + ht, horizontal: true };
  }
  const x0 = Math.round((wx - def.thickness / 2) / NAV_CELL) * NAV_CELL;
  const y0 = Math.round((wy - def.length / 2) / NAV_CELL) * NAV_CELL;
  return { cx: x0 + ht, cy: y0 + hl, horizontal: false };
}

export function snapWall(wx: number, wy: number, horizontal: boolean): { cx: number; cy: number; horizontal: boolean } {
  return snapStructure(wx, wy, horizontal, 'steel_wall');
}

/** Rect-overlap test between a footprint and a structure. */
export function boundsOverlapStructure(
  b: { x0: number; y0: number; x1: number; y1: number }, s: Structure,
): boolean {
  const t = s.bounds();
  return b.x0 <= t.x1 && b.x1 >= t.x0 && b.y0 <= t.y1 && b.y1 >= t.y0;
}

/**
 * Validates whether a structure can be placed at (cx, cy).
 * Rules:
 *  1. Within playable world borders.
 *  2. Player has enough minerals (if playerMinerals provided).
 *  3. Does not block the Colony Depot drop-off zone.
 *  4. Does not overlap existing active structures.
 *  5. Entire footprint must be excavated cavern air (Mat.AIR).
 *     Walls cannot be constructed inside solid dirt or rock.
 */
export function checkPlacement(
  world: World,
  depot: { x: number; y: number },
  existing: Structure[],
  kind: StructureKind,
  cx: number,
  cy: number,
  horizontal: boolean,
  playerMinerals?: number,
  requireSeen = false,
): PlacementCheck {
  const def = STRUCTURES[kind];
  const hl = (def.length - 1) / 2, ht = (def.thickness - 1) / 2;
  const b = horizontal
    ? { x0: Math.round(cx - hl), y0: Math.round(cy - ht), x1: Math.round(cx + hl), y1: Math.round(cy + ht) }
    : { x0: Math.round(cx - ht), y0: Math.round(cy - hl), x1: Math.round(cx + ht), y1: Math.round(cy + hl) };

  // 1. Boundary check: must stay within world borders
  if (b.x0 < 4 || b.y0 < 4 || b.x1 >= TEX_W - 4 || b.y1 >= TEX_H - 4) {
    return { ok: false, reason: 'Outside playable map boundary', ...b };
  }

  // 2. Resource check
  if (playerMinerals !== undefined && playerMinerals < def.cost) {
    return { ok: false, reason: `Need ${def.cost} minerals (have ${playerMinerals})`, ...b };
  }

  if (requireSeen) {
    for (let y = b.y0; y <= b.y1; y++) {
      for (let x = b.x0; x <= b.x1; x++) {
        if (world.observedAt[world.idx(x, y)] !== world.observation) {
          return { ok: false, reason: 'Bring a mole close enough to survey the site', ...b };
        }
      }
    }
  }

  // 3. Depot zone check: cannot block the depot platform
  const depotDist = Math.hypot(cx - depot.x, cy - depot.y);
  if (depotDist < 18) {
    return { ok: false, reason: 'Cannot build inside the Depot zone', ...b };
  }

  // 4. Overlap with existing structures
  for (const s of existing) {
    if (!s.dead && boundsOverlapStructure(b, s)) {
      return { ok: false, reason: 'Overlaps an existing structure', ...b };
    }
  }

  // 5. Excavated area check: walls must be constructed in excavated AIR
  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      const i = y * TEX_W + x;
      if (world.tex[i] !== Mat.AIR) {
        return { ok: false, reason: 'Must be placed in excavated cavern air', ...b };
      }
    }
  }

  return { ok: true, reason: 'Ready to build', ...b };
}
