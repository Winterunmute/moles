/**
 * Units and their order state machines.
 *
 * Movement model: units are circles (radius ~2.2 texels) that navigate by
 * A* over the nav grid through OPEN space, or — for diggers — by chewing
 * straight through terrain toward the target ("digTo"). The dig brush is
 * sized so that any corridor a digger carves fully opens the nav cells its
 * centerline passes through (brush half-width 8.7 >= nav cell diagonal 7.07
 * for 5-texel cells), so carved tunnels are always walkable by other units.
 */

import { UNITS, UnitKind, UnitDef, Mat, Faction } from '../data/defs.js';
import { World, NAV_CELL } from '../terrain/world.js';
import { NavGrid, findPath } from '../nav/nav.js';
import { Structure } from './structure.js';

type Destination = { tx: number; ty: number };
type AttackOrder = { type: 'attack'; tx: number; ty: number; targetId?: number; targetStructureId?: number; resumeMove?: Destination };

export type Order =
  | { type: 'idle' }
  | { type: 'move'; tx: number; ty: number; path: Array<[number, number]>; wp: number; resumeAttack?: AttackOrder; resumeDig?: Destination; engage?: boolean }
  | { type: 'dig'; tx: number; ty: number; resume?: boolean }
  | { type: 'deposit'; path: Array<[number, number]>; wp: number; resumeDig?: { tx: number; ty: number } }
  | { type: 'build'; structureId: number; path: Array<[number, number]>; wp: number }
  | AttackOrder;

let nextId = 1;

export class Unit {
  readonly id = nextId++;
  readonly def: UnitDef;
  x: number; y: number;
  hp: number;
  cargo = 0;
  charges: number;
  order: Order = { type: 'idle' };
  facing = 1;                    // 1 right, -1 left (for drawing)
  heading = 0;
  aim = 0;                       // weapon angle in radians (0 = right)
  fireCooldown = 0;
  recoil = 0;                    // decays to 0 after each shot
  digAnim = 0;                   // 0..1 dig animation phase
  stuckTimer = 0;                // seconds without progress while digging
  dead = false;
  hold = false;
  nextProspect = 0;
  nextAttackPath = 0;

  constructor(kind: UnitKind, x: number, y: number, readonly faction: Faction = 'player') {
    this.def = UNITS[kind];
    this.x = x; this.y = y;
    this.hp = this.def.hp;
    this.charges = this.def.charges;
  }

  distanceTo(x: number, y: number): number { return Math.hypot(x - this.x, y - this.y); }

  face(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    if (dx !== 0) this.facing = dx > 0 ? 1 : -1;
    this.heading = Math.atan2(dy, dx);
  }

  /** Issue a move order through open space; returns false if unreachable (caller may fall back to digging). */
  orderMove(nav: NavGrid, tx: number, ty: number, options?: Pick<Extract<Order, { type: 'move' }>, 'resumeAttack' | 'resumeDig' | 'engage'>): boolean {
    const start = nav.startCell(this.x, this.y, this.def.radius);
    if (!start) return false;
    const [gcx, gcy] = nav.toCell(tx, ty);
    const res = findPath(nav, start, [gcx, gcy]);
    if (!res) return false;
    this.order = { type: 'move', tx, ty, path: [start, ...res.cells], wp: 0, ...options };
    return true;
  }

  orderDig(tx: number, ty: number): void {
    this.order = { type: 'dig', tx, ty };
    this.stuckTimer = 0;
  }

  orderAttack(tx: number, ty: number, targetId?: number, targetStructureId?: number, resumeMove?: Destination): void {
    this.order = { type: 'attack', tx, ty, targetId, targetStructureId, resumeMove };
  }

  orderDeposit(nav: NavGrid, depot: { x: number; y: number }, resumeDig?: { tx: number; ty: number }): boolean {
    const ok = depot instanceof Structure
      ? this.orderBeside(nav, depot, (path) => { this.order = { type: 'deposit', path, wp: 0, resumeDig }; })
      : this.orderMove(nav, depot.x, depot.y);
    if (!ok) return false;
    if (depot instanceof Structure) return true;
    // rewrite as deposit order carrying the move path
    const move = this.order as { type: 'move'; path: Array<[number, number]>; wp: number };
    this.order = { type: 'deposit', path: move.path, wp: move.wp, resumeDig };
    return true;
  }

  orderBuild(nav: NavGrid, structure: Structure): boolean {
    if (this.def.kind !== 'digger' || structure.faction !== this.faction || structure.dead || structure.built) return false;
    return this.orderBeside(nav, structure, (path) => {
      this.order = { type: 'build', structureId: structure.id, path, wp: 0 };
    });
  }

  /** Move to an accessible position adjacent to a structure. */
  orderNear(nav: NavGrid, structure: Structure): boolean {
    return this.orderBeside(nav, structure, path => {
      this.order = { type: 'move', tx: structure.x, ty: structure.y, path, wp: 0 };
    });
  }

  private orderBeside(nav: NavGrid, structure: Structure, assign: (path: Array<[number, number]>) => void): boolean {
    const r = structure.cellRange();
    const start = nav.startCell(this.x, this.y, this.def.radius);
    if (!start) return false;

    const candidates: { cell: [number, number]; distance: number }[] = [];
    for (let cy = r.cy0 - 1; cy <= r.cy1 + 1; cy++) {
      for (let cx = r.cx0 - 1; cx <= r.cx1 + 1; cx++) {
        if (cx >= r.cx0 && cx <= r.cx1 && cy >= r.cy0 && cy <= r.cy1) continue;
        if (!nav.isPassable(cx, cy)) continue;
        const [wx, wy] = nav.cellCenter(cx, cy);
        candidates.push({ cell: [cx, cy], distance: this.distanceTo(wx, wy) });
      }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    for (const { cell } of candidates) {
      const res = findPath(nav, start, cell);
      if (!res) continue;
      assign([start, ...res.cells]);
      return true;
    }
    return false;
  }

  /** Advance along an A* path. Returns true when the final waypoint is reached. */
  followPath(world: World, dt: number, structures?: Structure[]): boolean {
    const o = this.order as { path: Array<[number, number]>; wp: number };
    if (!o.path || o.wp >= o.path.length) return true;
    const speed = this.def.speed;
    let budget = speed * dt;
    while (budget > 0 && o.wp < o.path.length) {
      const [cx, cy] = o.path[o.wp];
      const wx = cx * NAV_CELL + NAV_CELL / 2, wy = cy * NAV_CELL + NAV_CELL / 2;   // nav cell centers
      const dx = wx - this.x, dy = wy - this.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.05) { o.wp++; continue; }
      this.face(dx, dy);
      const step = Math.min(budget, d);
      const nx = this.x + (dx / d) * step, ny = this.y + (dy / d) * step;
      // safety: world only opens, but never step into solid (e.g. spawned oddly)
      if (world.solidAt(Math.round(nx), Math.round(ny))) return false;
      // safety: never step into a solid structure
      if (structures && structures.some(s => !s.dead && s.containsCircle(nx, ny, this.def.radius * 0.75))) {
        return false;
      }
      this.x = nx; this.y = ny;
      budget -= step;
      if (d - step < 0.05) o.wp++;
    }
    return o.wp >= o.path.length;
  }
}

/**
 * Digger dig brush — carves a corridor wide enough to open nav cells.
 * The head brush chews ahead of the unit; the polish brush (same shape,
 * translated behind) tops off partially-damaged edge texels so the trail is
 * fully carved. Combined with the sim's trail-clear advance gate, this
 * GUARANTEES every nav cell the corridor's centerline passes through ends
 * up passable (brush half-width 7.4 >= 5-texel cell diagonal 7.07).
 */
export function digBrush(world: World, x: number, y: number, dirX: number, dirY: number, effortPerDisk: number, digRadius: number, reveal = true): number {
  const lead = 3.2;
  const px = -dirY, py = dirX;   // perpendicular
  const bx = x + dirX * lead, by = y + dirY * lead;
  const tx = x - dirX * 3, ty = y - dirY * 3;   // polish center, behind the head
  let removed = 0;
  // head: chew ahead
  removed += world.digDisk(bx, by, digRadius, effortPerDisk, reveal);
  removed += world.digDisk(bx + px * 4.2, by + py * 4.2, digRadius, effortPerDisk, reveal);
  removed += world.digDisk(bx - px * 4.2, by - py * 4.2, digRadius, effortPerDisk, reveal);
  removed += world.digDisk(x, y, digRadius * 0.8, effortPerDisk, reveal); // keep own space clear
  // polish: finish the trail edge texels the head left partially damaged
  removed += world.digDisk(tx, ty, digRadius, effortPerDisk, reveal);
  removed += world.digDisk(tx + px * 4.2, ty + py * 4.2, digRadius, effortPerDisk, reveal);
  removed += world.digDisk(tx - px * 4.2, ty - py * 4.2, digRadius, effortPerDisk, reveal);
  return removed;
}

/**
 * Trail-clear gate: true when the swept corridor region just behind/below
 * the unit contains no solid texels. The digger only advances when this
 * holds, so every corridor segment completes before the unit moves on.
 * Region: longitudinal [-6, +1] texels around the unit, perpendicular ±7.
 */
export function trailClear(world: World, x: number, y: number, dirX: number, dirY: number): boolean {
  const px = -dirY, py = dirX;
  for (let l = -6; l <= 1; l++) {
    for (let p = -7; p <= 7; p++) {
      const sx = Math.round(x + dirX * l + px * p);
      const sy = Math.round(y + dirY * l + py * p);
      if (world.solidAt(sx, sy)) return false;
    }
  }
  return true;
}

export function matIsMineral(world: World, x: number, y: number): boolean {
  return world.matAt(Math.round(x), Math.round(y)) === Mat.MINERAL;
}
