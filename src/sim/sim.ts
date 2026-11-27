/**
 * Sim — owns units, orders, explosive charges, economy, and effects.
 * Fixed-timestep (called at 60 Hz). Pure logic; no rendering.
 * Communicates one-shot feedback (toasts, floaters) through an event queue
 * that the HUD/renderer drains each frame.
 */

import { CHARGE, ECONOMY, JOBS, POPULATION_CAP, PRODUCTION_QUEUE_CAP, UNITS, WEAPONS, hostile, UnitKind, WeaponKind, Faction, JobKind, Mat } from '../data/defs.js';
import { World, TEX_W, TEX_H } from '../terrain/world.js';
import { NavGrid, nearestPassable } from '../nav/nav.js';
import { Unit, digBrush, trailClear } from './unit.js';
import { Structure, StructureKind, isUnitProducer, type ProductionJob, checkPlacement } from './structure.js';

type SoundCue = 'deposit' | 'build' | 'rifle' | 'cannon' | 'blast' | 'impact';
type SimEvent = { type: 'message'; text: string; cue?: SoundCue } | { type: 'sound'; cue: SoundCue };

interface Charge {
  x: number; y: number;
  vx: number; vy: number;
  tx: number; ty: number;
  flying: boolean;
  fuse: number;
  faction: Faction;
}

/** Unified ballistic projectile for rifles and cannons. */
export interface Projectile {
  x: number; y: number;
  vx: number; vy: number;
  weapon: WeaponKind;
  ownerId: number;       // unit or structure id that fired it
  ownerKind: 'unit' | 'structure';
  faction: Faction;
  targetDistance?: number;
  travelled: number;
  range: number;
}

export interface MuzzleFlash { x: number; y: number; angle: number; life: number; maxLife: number; color: string; }

export interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; color: string; size: number;
}
export interface Ring { x: number; y: number; r: number; maxR: number; life: number; maxLife: number; }
export interface Floater { x: number; y: number; text: string; color: string; life: number; }

function stockpile() {
  return {
    minerals: ECONOMY.startMinerals,
    ammo: { light: ECONOMY.startLightAmmo, shell: ECONOMY.startShells, explosive: 0 },
    deposited: 0,
    built: new Set<StructureKind>(),
    produced: new Set<JobKind>(),
  };
}

export type FieldCommand = 'context' | 'move' | 'advance' | 'dig' | 'gather' | 'attack' | 'ground' | 'charge' | 'rally';

export class Sim {
  units: Unit[] = [];
  structures: Structure[] = [];
  charges: Charge[] = [];
  projectiles: Projectile[] = [];
  muzzleFlashes: MuzzleFlash[] = [];
  readonly colonies = { player: stockpile(), rival: stockpile() };
  readonly headquarters: Partial<Record<Faction, Structure>> = {};
  get ammo() { return this.colonies.player.ammo; }
  get minerals() { return this.colonies.player.minerals; }
  set minerals(value: number) { this.colonies.player.minerals = value; }
  get colonyMatch() { return !!this.headquarters.player; }
  particles: Particle[] = [];
  rings: Ring[] = [];
  floaters: Floater[] = [];
  events: SimEvent[] = [];
  objectiveDone = false;
  readonly depot: { x: number; y: number };

  private visionTimer = 0;
  private elapsed = 0;
  private nextProductionId = 1;
  private navEditSerial = -1;
  private nextAmmoWarning = { light: 0, shell: 0 };
  private excavator: Unit | null = null;
  private rng = mulberryLocal();

  constructor(readonly world: World, readonly nav: NavGrid, depot: { x: number; y: number }) {
    this.depot = depot;
    this.nav.structures = this.structures;
    this.world.onYield = (amount, x, y) => this.collectYield(amount, x, y);
    this.world.yieldCapacity = () => this.excavator ? this.excavator.def.cargoCapacity - this.excavator.cargo : Infinity;
  }

  headquartersAt(faction: Faction, cx: number, cy: number): Structure {
    return this.headquarters[faction] = this.addBuilding('hq', cx, cy, faction);
  }

  addBuilding(kind: StructureKind, cx: number, cy: number, faction: Faction, horizontal = true): Structure {
    const building = new Structure(kind, cx, cy, horizontal, faction);
    this.structures.push(building);
    this.completeStructure(building, true);
    this.nav.refresh();
    return building;
  }

  private dropOff(faction: Faction) {
    return this.headquarters[faction] ?? this.depot;
  }

  population(faction: Faction, includeQueue = false): number {
    let count = this.units.filter(u => !u.dead && u.faction === faction).length;
    if (includeQueue) {
      for (const structure of this.structures) {
        if (structure.dead || structure.faction !== faction) continue;
        count += structure.queue.filter(job => JOBS[job.kind].amount === undefined).length;
      }
    }
    return count;
  }

  productionReason(s: Structure, kind: JobKind, faction: Faction = 'player'): string {
    const job = JOBS[kind];
    if (!this.structures.includes(s) || s.dead || !s.built || s.faction !== faction || s.def.kind !== job.facility) return 'Requires an operational facility';
    if (s.queue.length >= PRODUCTION_QUEUE_CAP) return 'Queue full';
    if (this.colonies[faction].minerals < job.cost) return 'Insufficient minerals';
    if (job.amount === undefined && this.population(faction, true) >= POPULATION_CAP) return 'Colony population limit reached';
    return '';
  }

  enqueueProduction(s: Structure, kind: JobKind, faction: Faction = 'player'): boolean {
    if (this.productionReason(s, kind, faction)) return false;
    this.colonies[faction].minerals -= JOBS[kind].cost;
    s.queue.push({ id: this.nextProductionId++, kind, elapsed: 0 });
    return true;
  }

  cancelProduction(s: Structure, job: ProductionJob, faction: Faction = 'player'): boolean {
    const index = s.queue.indexOf(job);
    if (!this.structures.includes(s) || s.dead || s.faction !== faction || index < 0) return false;
    this.colonies[faction].minerals += JOBS[job.kind].cost;
    s.queue.splice(index, 1);
    return true;
  }

  rallyReason(s: Structure, faction: Faction = 'player'): string {
    if (!this.structures.includes(s) || s.dead || !s.built || s.faction !== faction) return 'Requires an operational building';
    if (!isUnitProducer(s)) return 'This building does not recruit units';
    return '';
  }

  /** Set or replace a building's rally point. Coordinates are world texels. */
  setRally(s: Structure, x: number, y: number, faction: Faction = 'player'): boolean {
    if (this.rallyReason(s, faction)) return false;
    const tx = Math.round(x), ty = Math.round(y);
    if (!this.world.inBounds(tx, ty)) return false;
    s.rally = { x: tx, y: ty };
    if (faction === 'player') this.toast('Rally point set');
    return true;
  }

  clearRally(s: Structure, faction: Faction = 'player'): boolean {
    if (this.rallyReason(s, faction) || !s.rally) return false;
    s.rally = undefined;
    if (faction === 'player') this.toast('Rally point cleared');
    return true;
  }

  /**
   * Revalidate the rally at spawn time: terrain or construction may have
   * changed since it was set. Workers dig toward soft terrain, everyone else
   * moves to open ground. A failed rally leaves the recruit idle rather than
   * stalling production or ordering combat units to attack rock.
   */
  private applyRally(unit: Unit, building: Structure): void {
    const rally = building.rally;
    if (!rally || building.dead || !isUnitProducer(building) || !this.world.inBounds(rally.x, rally.y)) return;
    const { x, y } = rally;
    const structure = this.structureAt(x, y);
    if (structure && !structure.dead && structure.faction === unit.faction) {
      if (unit.def.kind === 'digger' && structure === this.headquarters[unit.faction]
        && unit.orderDeposit(this.nav, structure)) return;
      if (unit.orderNear(this.nav, structure)) return;
    }
    if (unit.def.kind === 'digger') {
      const material = this.world.matAt(x, y);
      if (material !== Mat.AIR && material !== Mat.STEEL && material !== Mat.BEDROCK) {
        this.startDig(unit, x, y);
        return;
      }
    }
    if (this.moveWithinFormation(unit, x, y, 0)) return;
    const [cx, cy] = this.nav.toCell(x, y);
    const near = nearestPassable(this.nav, cx, cy, 6);
    if (near) {
      const [nx, ny] = this.nav.cellCenter(near[0], near[1]);
      this.moveWithinFormation(unit, nx, ny, 0);
    }
  }

  private updateProduction(s: Structure, dt: number): void {
    const current = s.queue[0];
    if (s.dead || !s.built || !current) return;
    const job = JOBS[current.kind];
    current.elapsed = Math.min(job.time, current.elapsed + dt);
    if (current.elapsed < job.time) return;
    const colony = this.colonies[s.faction];
    if (current.kind === 'light' || current.kind === 'shell' || current.kind === 'explosive') {
      colony.ammo[current.kind] += job.amount ?? 0;
    } else {
      const cells = s.cellRange();
      let exit: [number, number] | undefined;
      for (let cy = cells.cy1 + 1; cy >= cells.cy0 - 1 && !exit; cy--) {
        for (let cx = cells.cx0 - 1; cx <= cells.cx1 + 1; cx++) {
          if (!this.nav.isPassable(cx, cy)) continue;
          const [x, y] = this.nav.cellCenter(cx, cy);
          if (this.units.some(unit => !unit.dead && unit.distanceTo(x, y) < 4.5)) continue;
          exit = [x, y];
          break;
        }
      }
      if (!exit) return;
      const recruit = this.spawn(current.kind, ...exit, s.faction);
      this.applyRally(recruit, s);
    }
    s.queue.shift();
    colony.produced.add(current.kind);
    if (s.faction === 'player') this.toast(`${job.label} ready`, 'build');
  }

  placement(kind: StructureKind, cx: number, cy: number, horizontal: boolean, faction: Faction = 'player') {
    const check = checkPlacement(this.world, this.dropOff(faction), this.structures, kind, cx, cy, horizontal,
      this.colonies[faction].minerals, this.colonyMatch && faction === 'player');
    if (!check.ok) return check;
    if (kind === 'hq') return { ...check, ok: false, reason: 'The Colony HQ is established at mission start' };
    const occupied = this.units.some(u => !u.dead && u.x + u.def.radius >= check.x0 && u.x - u.def.radius <= check.x1 &&
      u.y + u.def.radius >= check.y0 && u.y - u.def.radius <= check.y1);
    return occupied ? { ...check, ok: false, reason: 'A mole is standing in the build zone' } : check;
  }

  placeStructure(kind: StructureKind, cx: number, cy: number, horizontal: boolean, builder?: Unit): Structure | null {
    const faction = builder?.faction ?? 'player';
    if ((builder && (builder.dead || builder.def.kind !== 'digger' || !this.units.includes(builder))) || (this.colonyMatch && !builder)) return null;
    const check = this.placement(kind, cx, cy, horizontal, faction);
    if (!check.ok) {
      if (faction === 'player') this.toast(check.reason);
      return null;
    }
    const s = new Structure(kind, cx, cy, horizontal, faction);
    this.structures.push(s);
    this.nav.refresh();
    if (builder && !builder.orderBuild(this.nav, s)) {
      this.structures.pop();
      const r = s.cellRange();
      this.nav.markCellsDirty(r.cx0, r.cy0, r.cx1, r.cy1);
      this.nav.refresh();
      if (faction === 'player') this.toast('Builder cannot reach site');
      return null;
    }
    this.colonies[faction].minerals -= s.def.cost;
    this.repathUnitsAround(s);
    if (faction === 'player') this.toast(`Placed ${s.def.name} construction site`);
    return s;
  }

  cancelStructure(structureId: number, faction: Faction = 'player'): boolean {
    const s = this.structures.find(str => str.id === structureId);
    if (!s || s.dead || s.built || s.faction !== faction) return false;
    s.dead = true;
    this.colonies[faction].minerals += s.def.cost;
    if (faction === 'player') {
      this.floaters.push({ x: s.x, y: s.y - 4, text: `+${s.def.cost} ◆`, color: '#7dffb8', life: 1 });
      this.toast(`${s.def.name} site cancelled · ${s.def.cost} minerals refunded`);
    }

    for (const u of this.units) {
      if (u.order.type === 'build' && (u.order as { structureId: number }).structureId === s.id) {
        u.order = { type: 'idle' };
      }
    }
    const r = s.cellRange();
    this.nav.markCellsDirty(r.cx0, r.cy0, r.cx1, r.cy1);
    this.nav.refresh();
    return true;
  }

  structureAt(x: number, y: number): Structure | null {
    for (const s of this.structures) {
      if (!s.dead && s.containsPoint(x, y)) return s;
    }
    return null;
  }

  unitAt(x: number, y: number, excludeId?: number, faction?: Faction): Unit | null {
    let best: Unit | null = null, bestD = 5;
    for (const u of this.units) {
      if (u.dead || u.id === excludeId || (faction && u.faction !== faction)) continue;
      const d = u.distanceTo(x, y);
      if (d < bestD) { bestD = d; best = u; }
    }
    return best;
  }

  /** Select a built cannon (used by input click selection). */
  /**
   * Finish a site. Walls become Mat.STEEL terrain and retire; HP-bearing
   * emplacements (cannon) persist as structures with a barrel and cooldown.
   */
  private completeStructure(s: Structure, initial = false): void {
    s.built = true;
    s.progress = 1;
    if (s.maxHp > 0) s.hp = s.maxHp;
    if (!initial) this.colonies[s.faction].built.add(s.def.kind);
    if (s.def.kind === 'steel_wall') {
      const b = s.bounds();
      this.world.stampRect(b.x0, b.y0, b.x1, b.y1, Mat.STEEL);
      const r = s.cellRange();
      this.nav.markCellsDirty(r.cx0, r.cy0, r.cx1, r.cy1);
      s.dead = true; // finished walls are terrain, not entities
    }
    if (initial) return;
    if (s.faction === 'player') this.toast(`${s.def.name} completed`, 'build');
    this.rings.push({ x: s.x, y: s.y, r: 0, maxR: 12, life: 0.4, maxLife: 0.4 });
    for (let i = 0; i < 10; i++) {
      this.particles.push({
        x: s.x + (this.rng() - 0.5) * 12, y: s.y + (this.rng() - 0.5) * 6,
        vx: (this.rng() - 0.5) * 22, vy: -this.rng() * 18,
        life: 0.5, maxLife: 0.5, color: '#c5d1e5', size: 1.2,
      });
    }
  }

  /**
   * A scaffolding site is a temporary blocker: it can invalidate routes
   * planned a moment earlier. Re-plan any order whose remaining path crosses
   * the new footprint instead of letting the unit freeze against it. Once the
   * site completes, steel is ordinary terrain and the monotonic-opening
   * invariant holds again.
   */
  private repathUnitsAround(s: Structure): void {
    const r = s.cellRange();
    const crosses = (path: Array<[number, number]>) => path.some(([cx, cy]) =>
      cx >= r.cx0 && cx <= r.cx1 && cy >= r.cy0 && cy <= r.cy1);

    for (const u of this.units) {
      if (u.dead) continue;
      const o = u.order;
      if (o.type === 'move' && crosses(o.path.slice(o.wp))) {
        if (!u.orderMove(this.nav, o.tx, o.ty, { resumeAttack: o.resumeAttack, resumeDig: o.resumeDig, engage: o.engage })) {
          if (o.resumeDig) this.startDig(u, o.resumeDig.tx, o.resumeDig.ty);
          else u.order = o.resumeAttack ?? { type: 'idle' };
        }
      } else if (o.type === 'deposit' && crosses(o.path)) {
        if (!u.orderDeposit(this.nav, this.dropOff(u.faction), o.resumeDig)) u.order = { type: 'idle' };
      } else if (o.type === 'build' && crosses(o.path)) {
        const target = this.structures.find(str => str.id === o.structureId);
        if (!target || !u.orderBuild(this.nav, target)) u.order = { type: 'idle' };
      }
    }
  }

  spawn(kind: UnitKind, x: number, y: number, faction: Faction = 'player'): Unit {
    const u = new Unit(kind, x, y, faction);
    this.units.push(u);
    if (faction === 'player') this.world.revealAround(x, y, UNITS[kind].vision);
    return u;
  }

  private collectYield(amount: number, x: number, y: number): void {
    const best = this.excavator;
    if (!best) return;
    const before = best.cargo;
    best.cargo = Math.min(best.def.cargoCapacity, best.cargo + amount);
    const gained = best.cargo - before;
    if (gained > 0 && best.faction === 'player') {
      this.floaters.push({ x, y: y - 4, text: `+${gained}`, color: '#7dffb8', life: 0.9 });
      // glint particles
      for (let i = 0; i < 3; i++) {
        this.particles.push({
          x, y, vx: (this.rng() - 0.5) * 8, vy: -this.rng() * 10,
          life: 0.5, maxLife: 0.5, color: '#7dffb8', size: 1.2,
        });
      }
    }
  }

  /** Current observation is local to the observer and blocked by solid terrain. */
  visibleTo(faction: Faction, x: number, y: number): boolean {
    if (this.units.some(u => !u.dead && u.faction === faction && u.distanceTo(x, y) <= 72 &&
      this.clearShot(u.x, u.y, x, y))) return true;
    return this.structures.some(s => !s.dead && s.built && s.faction === faction &&
      Math.hypot(x - s.x, y - s.y) <= 52 && this.clearShot(s.x, s.y, x, y));
  }

  private clearShot(x: number, y: number, tx: number, ty: number): boolean {
    const steps = Math.ceil(Math.hypot(tx - x, ty - y));
    for (let i = 1; i < steps; i++) {
      if (this.world.solidAt(Math.round(x + (tx - x) * i / steps), Math.round(y + (ty - y) * i / steps))) return false;
    }
    return true;
  }

  private firingLaneClear(x: number, y: number, tx: number, ty: number): boolean {
    if (!this.clearShot(x, y, tx, ty)) return false;
    const dx = tx - x, dy = ty - y;
    for (const s of this.structures) {
      if (s.dead || s.containsPoint(x, y) || s.containsPoint(tx, ty)) continue;
      const b = s.bounds();
      if ((!dx && (x < b.x0 || x > b.x1)) || (!dy && (y < b.y0 || y > b.y1))) continue;
      const a = dx ? [(b.x0 - x) / dx, (b.x1 - x) / dx] : [-Infinity, Infinity];
      const c = dy ? [(b.y0 - y) / dy, (b.y1 - y) / dy] : [-Infinity, Infinity];
      if (Math.max(0, Math.min(...a), Math.min(...c)) <= Math.min(1, Math.max(...a), Math.max(...c))) return false;
    }
    return true;
  }

  private nearbyThreat(faction: Faction, x: number, y: number, range: number) {
    let best: Unit | Structure | undefined;
    let score = Infinity;
    for (const candidate of [...this.units, ...this.structures]) {
      if (candidate.dead || !hostile(faction, candidate.faction)) continue;
      const d = Math.hypot(x - candidate.x, y - candidate.y);
      const urgency = candidate.def.weapon ? d : d + range;
      if (d >= range || urgency >= score || !this.firingLaneClear(x, y, candidate.x, candidate.y)) continue;
      best = candidate;
      score = urgency;
    }
    return best;
  }

  moveWithinFormation(unit: Unit, x: number, y: number, slot: number, engage = false): boolean {
    const options = { engage };
    if (slot > 0) {
      const spacing = Math.min(22, 5 * Math.ceil(slot / 6));
      const direction = slot * 2.39996;
      if (unit.orderMove(this.nav, x + Math.cos(direction) * spacing, y + Math.sin(direction) * spacing, options)) return true;
    }
    return unit.orderMove(this.nav, x, y, options);
  }

  startDig(unit: Unit, tx: number, ty: number): void {
    const distance = unit.distanceTo(tx, ty);
    const maxSamples = Math.min(28, Math.ceil(distance / 5));
    let searches = 0;
    for (let i = 1; i < maxSamples && searches < 6 && distance - i * 5 > 12; i++) {
      const [cx, cy] = this.nav.toCell(tx + (unit.x - tx) * i * 5 / distance, ty + (unit.y - ty) * i * 5 / distance);
      if (!this.nav.isPassable(cx, cy)) continue;
      const [x, y] = this.nav.cellCenter(cx, cy);
      if (unit.faction === 'player' && !this.world.seen[this.world.idx(Math.round(x), Math.round(y))]) continue;
      searches++;
      if (unit.orderMove(this.nav, x, y, { resumeDig: { tx, ty } })) return;
    }
    unit.orderDig(tx, ty);
  }

  /** Contextual orders and the explicit command buttons use the same validation. */
  issueOrder(sel: Unit[], wx: number, wy: number, command: FieldCommand = 'context', faction: Faction = 'player'): boolean {
    const x = Math.round(wx), y = Math.round(wy);
    if (!this.world.inBounds(x, y)) return false;
    const enemy = this.visibleTo(faction, wx, wy);
    const clicked = this.structureAt(wx, wy);
    const site = clicked && (clicked.faction === faction || enemy) ? clicked : null;
    const targetUnit = enemy ? this.unitAt(wx, wy, undefined, faction === 'player' ? 'rival' : 'player') : null;
    const targetStructure = enemy && site && hostile(faction, site.faction) ? site : undefined;
    const depot = this.dropOff(faction);
    const onDepot = depot instanceof Structure ? site === depot && !depot.dead : Math.hypot(wx - depot.x, wy - depot.y) < 16;
    const known = !this.colonyMatch || this.world.seen[this.world.idx(x, y)] === 1;
    const solid = known && (this.colonyMatch ? this.world.remembered[this.world.idx(x, y)] !== Mat.AIR : this.world.solidAt(x, y));
    let accepted = false;
    let slot = 0;
    for (const u of sel) {
      if (u.dead || u.faction !== faction) continue;
      let ordered = false;
      if (command === 'charge') {
        ordered = this.throwCharge(u, wx, wy);
      } else if (u.def.kind === 'digger' && (command === 'dig' || command === 'gather' || command === 'context')) {
        if (onDepot) ordered = u.orderDeposit(this.nav, depot);
        else if (command === 'context' && site && !site.built && site.faction === faction) ordered = u.orderBuild(this.nav, site);
        else if (!targetUnit && !targetStructure && !site) {
          if (command !== 'context' || solid || !known || !this.moveWithinFormation(u, wx, wy, slot)) this.startDig(u, wx, wy);
          ordered = true;
        }
      } else if (u.def.weapon && (command === 'attack' || command === 'ground' ||
        (command === 'context' && (targetUnit || targetStructure || solid)))) {
        if (command !== 'attack' || targetUnit || targetStructure) {
          u.orderAttack(wx, wy, command === 'ground' ? undefined : targetUnit?.id,
            command === 'ground' ? undefined : targetStructure?.id);
          ordered = true;
        }
      } else if (command === 'context' || command === 'move' || (command === 'advance' && u.def.weapon)) {
        ordered = !solid && known && this.moveWithinFormation(u, wx, wy, slot, !!u.def.weapon && command !== 'move');
      }
      if (ordered) { u.hold = false; slot++; }
      accepted ||= ordered;
    }
    if (!accepted && sel.length && faction === 'player') this.toast('Order unavailable here');
    return accepted;
  }

  orderCannonAttack(s: Structure, tx: number, ty: number, command: 'context' | 'attack' | 'ground' = 'context'): boolean {
    if (s.dead || !s.built || s.def.weapon !== 'cannon' || !this.world.inBounds(Math.round(tx), Math.round(ty))) return false;
    if (Math.hypot(tx - s.x, ty - s.y) > WEAPONS.cannon.range) {
      if (s.faction === 'player') this.toast('Target is outside cannon range');
      return false;
    }
    const visible = command !== 'ground' && this.visibleTo(s.faction, tx, ty);
    const unit = visible ? this.unitAt(tx, ty, undefined, s.faction === 'player' ? 'rival' : 'player') : null;
    const structure = visible ? this.structureAt(tx, ty) : null;
    if (command === 'attack' && !unit && (!structure || !hostile(s.faction, structure.faction))) {
      if (s.faction === 'player') this.toast('Choose a visible enemy');
      return false;
    }
    s.holdFire = false;
    s.order = unit ? { type: 'attack_unit', x: unit.x, y: unit.y, targetId: unit.id }
      : structure && hostile(s.faction, structure.faction)
        ? { type: 'attack_structure', x: structure.x, y: structure.y, targetId: structure.id }
        : { type: 'attack_ground', x: tx, y: ty };
    return true;
  }

  private spawnProjectile(
    weapon: WeaponKind, x: number, y: number, angle: number,
    ownerId: number, ownerKind: 'unit' | 'structure', faction: Faction, targetDistance?: number,
  ): boolean {
    const def = WEAPONS[weapon];
    const stock = this.colonies[faction].ammo;
    if (stock[def.ammo] <= 0) {
      if (faction === 'player' && this.elapsed >= this.nextAmmoWarning[def.ammo]) {
        this.nextAmmoWarning[def.ammo] = this.elapsed + 2.5;
        this.toast(`No ${def.ammo === 'shell' ? 'shells' : 'light rounds'} remaining`);
      }
      return false;
    }
    stock[def.ammo]--;
    this.projectiles.push({
      x, y, vx: Math.cos(angle) * def.speed, vy: Math.sin(angle) * def.speed,
      weapon, ownerId, ownerKind, faction, travelled: 0, range: def.range, targetDistance,
    });
    const barrel = weapon === 'rifle' ? 5.4 : 7.3;
    this.muzzleFlashes.push({
      x: x + Math.cos(angle) * barrel, y: y + Math.sin(angle) * barrel, angle,
      life: 0.09, maxLife: 0.09, color: weapon === 'rifle' ? '#fff3b0' : '#ffb347',
    });
    this.sound(weapon, x, y, faction);
    return true;
  }

  private approachShot(u: Unit, tx: number, ty: number, range: number): void {
    if (u.order.type !== 'attack') return;
    const order = u.order;
    const direction = Math.atan2(u.y - ty, u.x - tx);
    for (const radius of [range * 0.75, range * 0.4, 12]) {
      for (const offset of [0, 0.65, -0.65, 1.3, -1.3, 2.1, -2.1, Math.PI]) {
        const [cx, cy] = this.nav.toCell(tx + Math.cos(direction + offset) * radius,
          ty + Math.sin(direction + offset) * radius);
        const [x, y] = this.nav.cellCenter(cx, cy);
        if (u.distanceTo(x, y) < 4 || !this.nav.isPassable(cx, cy) || !this.firingLaneClear(x, y, tx, ty)) continue;
        if (u.orderMove(this.nav, x, y, { resumeAttack: order })) return;
      }
    }
  }

  /** Throw an explosive charge from a sapper toward (tx, ty). */
  throwCharge(u: Unit, tx: number, ty: number): boolean {
    if (u.def.kind !== 'sapper' || u.dead) return false;
    const stock = this.colonies[u.faction].ammo;
    if (!u.charges && !stock.explosive) { this.toast('No charges. Queue more at an Ammo Workshop.'); return false; }
    const d = Math.hypot(tx - u.x, ty - u.y);
    if (!Number.isFinite(d) || d < 1 || d > CHARGE.throwRange) { this.toast('Target must be within throwing range'); return false; }
    if (u.charges) u.charges--;
    else stock.explosive--;
    const dirX = (tx - u.x) / d, dirY = (ty - u.y) / d;
    this.charges.push({
      x: u.x, y: u.y, vx: dirX * CHARGE.throwSpeed, vy: dirY * CHARGE.throwSpeed,
      tx, ty, flying: true, fuse: CHARGE.fuse, faction: u.faction,
    });
    return true;
  }

  toast(text: string, cue?: SoundCue): void { this.events.push({ type: 'message', text, cue }); }

  private sound(cue: SoundCue, x: number, y: number, faction: Faction): void {
    if (faction === 'player' || this.visibleTo('player', x, y)) this.events.push({ type: 'sound', cue });
  }

  update(dt: number): void {
    this.elapsed += dt;
    if (this.colonyMatch && this.navEditSerial !== this.world.editSerial) {
      this.nav.refresh();
      this.navEditSerial = this.world.editSerial;
    }
    for (const s of this.structures) this.updateProduction(s, dt);
    this.visionTimer -= dt;
    const doVision = this.visionTimer <= 0;
    if (doVision) {
      this.visionTimer = 0.25;
      if (this.colonyMatch) {
        this.world.beginObservation();
        for (const s of this.structures) {
          if (!s.dead && s.built && s.faction === 'player') this.world.revealAround(s.x, s.y, 34);
        }
      }
    }

    for (const u of this.units) {
      if (u.dead) continue;
      if (doVision && u.faction === 'player') this.world.revealAround(u.x, u.y, this.colonyMatch
        ? (u.def.weapon ? WEAPONS.rifle.range : u.def.vision + 32) : u.def.vision);
      u.fireCooldown = Math.max(0, u.fireCooldown - dt);
      u.recoil = Math.max(0, u.recoil - dt * 5);
      switch (u.order.type) {
        case 'idle':
          // idle diggers with cargo space auto-prospect nearby REVEALED veins
          // (classic harvester autonomy: dig, fill, return, continue)
          if (u.def.kind === 'digger' && !u.hold && u.faction === 'player' &&
            this.elapsed >= u.nextProspect) {
            u.nextProspect = this.elapsed + 0.5;
            if (u.cargo >= u.def.cargoCapacity) u.orderDeposit(this.nav, this.dropOff(u.faction));
            else this.autoProspect(u);
          }
          if (doVision && this.colonyMatch && !u.hold && u.def.weapon && this.colonies[u.faction].ammo.light > 0) {
            const target = this.nearbyThreat(u.faction, u.x, u.y, WEAPONS.rifle.range - 1);
            if (target) u.orderAttack(target.x, target.y, target instanceof Unit ? target.id : undefined,
              target instanceof Structure ? target.id : undefined);
          }
          break;
        case 'move': {
          if (doVision && u.order.engage && this.colonies[u.faction].ammo.light > 0) {
            const target = this.nearbyThreat(u.faction, u.x, u.y, WEAPONS.rifle.range - 1);
            if (target) {
              u.orderAttack(target.x, target.y, target instanceof Unit ? target.id : undefined,
                target instanceof Structure ? target.id : undefined, { tx: u.order.tx, ty: u.order.ty });
              break;
            }
          }
          if (u.followPath(this.world, dt, this.structures)) {
            const move = u.order;
            if (move.resumeAttack) u.order = move.resumeAttack;
            else if (move.resumeDig) u.orderDig(move.resumeDig.tx, move.resumeDig.ty);
            else u.order = { type: 'idle' };
          }
          break;
        }
        case 'deposit': {
          if (u.followPath(this.world, dt, this.structures)) {
            const dumped = u.cargo;
            const depot = this.dropOff(u.faction);
            if (depot instanceof Structure && depot.dead) { u.order = { type: 'idle' }; break; }
            this.colonies[u.faction].minerals += dumped;
            this.colonies[u.faction].deposited += dumped;
            u.cargo = 0;
            if (dumped > 0 && u.faction === 'player') {
              this.sound('deposit', depot.x, depot.y, u.faction);
              this.floaters.push({ x: depot.x, y: depot.y - 10, text: `+${dumped}`, color: '#7dffb8', life: 1.4 });
              for (let i = 0; i < 6; i++) {
                this.particles.push({
                  x: depot.x, y: depot.y, vx: (this.rng() - 0.5) * 16, vy: -this.rng() * 18,
                  life: 0.7, maxLife: 0.7, color: '#7dffb8', size: 1.4,
                });
              }
            }
            const o = u.order as { resumeDig?: { tx: number; ty: number } };
            if (o.resumeDig) this.startDig(u, o.resumeDig.tx, o.resumeDig.ty);
            else u.order = { type: 'idle' };
            if (!this.colonyMatch && !this.objectiveDone && this.minerals >= ECONOMY.objectiveMinerals) {
              this.objectiveDone = true;
              this.toast('OBJECTIVE COMPLETE — 100 minerals banked. The war can begin.');
            }
          }
          break;
        }
        case 'build': {
          const o = u.order as { structureId: number; path: Array<[number, number]>; wp: number };
          const s = this.structures.find(str => str.id === o.structureId);
          if (!s || s.dead || s.built) {
            u.order = { type: 'idle' };
            break;
          }
          const atSite = o.wp >= o.path.length && s.distanceTo(u.x, u.y) <= 8;
          if (!atSite) {
            if (u.followPath(this.world, dt, this.structures)) {
              if (s.distanceTo(u.x, u.y) > 8) {
                if (!u.orderBuild(this.nav, s)) {
                  u.order = { type: 'idle' };
                  if (u.faction === 'player') this.toast('Builder cannot reach site');
                }
              }
            }
          } else {
            // At site: build!
            u.face(s.x - u.x, s.y - u.y);
            s.progress = Math.min(1, s.progress + dt / s.def.buildTime);
            // Welding sparks
            if (this.rng() < 0.35) {
              const b = s.bounds();
              const sparkX = b.x0 + this.rng() * (b.x1 - b.x0);
              const sparkY = b.y0 + this.rng() * (b.y1 - b.y0);
              this.particles.push({
                x: sparkX, y: sparkY,
                vx: (this.rng() - 0.5) * 20, vy: -this.rng() * 20,
                life: 0.25, maxLife: 0.25, color: '#ffd166', size: 0.9,
              });
            }
            if (s.progress >= 1) {
              this.completeStructure(s);
              u.order = { type: 'idle' };
            }
          }
          break;
        }
        case 'attack': {
          const o = u.order;
          let tx = o.tx, ty = o.ty;
          const target = o.targetId ? this.units.find(t => t.id === o.targetId && !t.dead) : undefined;
          const targetStruct = o.targetStructureId
            ? this.structures.find(s => s.id === o.targetStructureId && !s.dead) : undefined;
          const tracked = target ?? targetStruct;
          if (tracked && (!this.colonyMatch || (hostile(u.faction, tracked.faction) &&
            this.visibleTo(u.faction, tracked.x, tracked.y)))) { tx = tracked.x; ty = tracked.y; }
          else if (o.targetId || o.targetStructureId) {
            if (!o.resumeMove || !u.orderMove(this.nav, o.resumeMove.tx, o.resumeMove.ty, { engage: true })) u.order = { type: 'idle' };
            break;
          }

          const dx = tx - u.x, dy = ty - u.y;
          const dist = Math.hypot(dx, dy);
          u.aim = Math.atan2(dy, dx);
          u.face(dx, dy);
          const weapon = u.def.weapon;
          if (!weapon) { u.order = { type: 'idle' }; break; }
          const def = WEAPONS[weapon];
          if (dist > def.range || (tracked && !this.firingLaneClear(u.x, u.y, tx, ty))) {
            if (this.elapsed >= u.nextAttackPath) {
              u.nextAttackPath = this.elapsed + 1;
              this.approachShot(u, tx, ty, def.range);
            }
            break;
          }
          if (u.fireCooldown <= 0 && dist > 1) {
            if (this.spawnProjectile(weapon, u.x, u.y, u.aim, u.id, 'unit', u.faction, dist)) {
              u.fireCooldown = def.interval;
              u.recoil = 1;
            } else u.fireCooldown = 0.5; // throttle "no ammo" toasts
          }
          break;
        }
        case 'dig': {
          const o = u.order as { tx: number; ty: number };
          const dx = o.tx - u.x, dy = o.ty - u.y;
          const dist = Math.hypot(dx, dy);
          if (dist < u.def.digRadius * 0.9) {
            // reached the dig target
            if (u.cargo > 0 && (u.faction === 'rival' || u.cargo >= u.def.cargoCapacity)) {
              if (!u.orderDeposit(this.nav, this.dropOff(u.faction))) u.order = { type: 'idle' };
            } else u.order = { type: 'idle' };
            break;
          }
          const dirX = dx / dist, dirY = dy / dist;
          u.face(dirX, dirY);
          u.digAnim = (u.digAnim + dt * 8) % 1;
          // Steel is a terrain material, so the dig brush simply skips it —
          // no grinding, no HP. A digger facing plating stops (see stuck check).
          // excavation effort split across the 7 brush disks (~420 texels)
          const effortPerDisk = (u.def.digRate * dt) / 420;
          this.excavator = u;
          digBrush(this.world, u.x, u.y, dirX, dirY, effortPerDisk, u.def.digRadius, u.faction === 'player' && !this.colonyMatch);
          this.excavator = null;
          // auto-return when cargo fills up mid-dig
          if (u.cargo >= u.def.cargoCapacity) {
            const res = { tx: o.tx, ty: o.ty };
            if (!u.orderDeposit(this.nav, this.dropOff(u.faction), res)) u.order = { type: 'idle' };
            break;
          }
          // advance only when the step is clear AND the trail corridor segment
          // is fully carved (guarantees nav cells along the corridor open)
          const stepX = u.x + dirX * u.def.speed * dt, stepY = u.y + dirY * u.def.speed * dt;
          if (this.circleFree(stepX, stepY, u.def.radius) && trailClear(this.world, u.x, u.y, dirX, dirY)) {
            u.x = stepX; u.y = stepY;
            u.stuckTimer = 0;
          } else if (this.structures.some(s => !s.dead && s.containsCircle(stepX, stepY, u.def.radius)) || !this.digProgressPossible(u, dirX, dirY)) {
            // true stuck: nothing chewable ahead, or bedrock blocking the trail
            u.stuckTimer += dt;
            if (u.stuckTimer > 3) {
              u.order = { type: 'idle' };
              if (u.faction === 'player') this.toast('Digger stopped. Steel, bedrock or a building blocks the tunnel.');
              u.stuckTimer = 0;
            }
          } else u.stuckTimer = 0;
          break;
        }
      }
    }
    this.units = this.units.filter(u => !u.dead);

    // Built emplacements track their target and fire on their own cooldown.
    for (const s of this.structures) {
      if (s.dead || !s.built || !s.def.weapon) continue;
      s.fireCooldown = Math.max(0, s.fireCooldown - dt);
      const def = WEAPONS[s.def.weapon];
      let target: Unit | Structure | undefined;
      if (s.order.type === 'idle' && doVision && this.colonyMatch && !s.holdFire && this.colonies[s.faction].ammo.shell > 0) {
        target = this.nearbyThreat(s.faction, s.x, s.y, def.range - 1);
        if (target) s.order = { type: target instanceof Unit ? 'attack_unit' : 'attack_structure',
          x: target.x, y: target.y, targetId: target.id };
      }
      if (s.order.type === 'idle') continue;
      if (s.order.type === 'attack_unit') target ??= this.units.find(u => u.id === s.order.targetId);
      if (s.order.type === 'attack_structure') target ??= this.structures.find(t => t.id === s.order.targetId);
      if (s.order.type !== 'attack_ground' && (!target || target.dead ||
        !this.firingLaneClear(s.x, s.y, target.x, target.y))) {
        s.order = { type: 'idle', x: 0, y: 0 };
        continue;
      }
      const dx = (target?.x ?? s.order.x) - s.x, dy = (target?.y ?? s.order.y) - s.y;
      const dist = Math.hypot(dx, dy);
      s.aim = Math.atan2(dy, dx);
      if (dist > def.range || dist < 2 || s.fireCooldown > 0) continue;
      if (this.spawnProjectile(s.def.weapon, s.x, s.y, s.aim, s.id, 'structure', s.faction, dist)) {
        s.fireCooldown = def.interval;
      } else s.fireCooldown = 1;
    }

    // Clean up dead structures and unblock nav cells
    let anyStructureDied = false;
    for (const s of this.structures) {
      if (s.dead) {
        anyStructureDied = true;
        const r = s.cellRange();
        this.nav.markCellsDirty(r.cx0, r.cy0, r.cx1, r.cy1);
      }
    }
    if (anyStructureDied) {
      this.structures = this.structures.filter(s => !s.dead);
      this.nav.structures = this.structures;
      this.nav.refresh();
    }

    // charges: fly → land → fuse → boom
    for (let i = this.charges.length - 1; i >= 0; i--) {
      const c = this.charges[i];
      if (c.flying) {
        const step = CHARGE.throwSpeed * dt;
        const steps = Math.max(1, Math.ceil(step));
        for (let i = 0; i < steps && c.flying; i++) {
          const distance = Math.hypot(c.tx - c.x, c.ty - c.y);
          const advance = Math.min(distance, step / steps);
          const nx = c.x + c.vx * advance / CHARGE.throwSpeed;
          const ny = c.y + c.vy * advance / CHARGE.throwSpeed;
          const blocked = this.world.solidAt(Math.round(nx), Math.round(ny)) ||
            this.structures.some(s => !s.dead && s.containsCircle(nx, ny, 1.2));
          if (blocked) c.flying = false;
          else {
            c.x = nx; c.y = ny;
            if (advance >= distance) c.flying = false;
          }
        }
      } else {
        c.fuse -= dt;
        if (c.fuse <= 0) {
          this.charges.splice(i, 1);
          this.detonate(c.x, c.y, c.faction);
        }
      }
    }

    // projectiles: bullets and shells share stepping/collision handling
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const def = WEAPONS[p.weapon];
      const step = def.speed * dt;
      const steps = Math.max(1, Math.ceil(step));
      let impacted = false;
      for (let s = 0; s < steps && !impacted; s++) {
        const end = Math.min(p.targetDistance ?? p.range, p.range);
        const advance = Math.min(step / steps, end - p.travelled);
        const nx = p.x + p.vx * advance / def.speed, ny = p.y + p.vy * advance / def.speed;
        p.travelled += advance;
        const hitTerrain = this.world.solidAt(Math.round(nx), Math.round(ny));
        const hitStruct = hitTerrain ? undefined : this.structures.find(st =>
          !st.dead && !(p.ownerKind === 'structure' && st.id === p.ownerId) &&
          st.containsCircle(nx, ny, def.projectileRadius));
        const hitUnit = hitTerrain || hitStruct ? undefined : this.units.find(u =>
          !u.dead && !(p.ownerKind === 'unit' && u.id === p.ownerId) &&
          (!this.colonyMatch || p.weapon === 'cannon' || hostile(p.faction, u.faction)) &&
          u.distanceTo(nx, ny) <= def.projectileRadius + u.def.radius);
        if (hitUnit || hitStruct || hitTerrain || p.travelled >= end - 0.001) {
          this.impactProjectile(p, nx, ny, hitUnit ?? null, hitStruct ?? null);
          impacted = true;
        } else {
          p.x = nx; p.y = ny;
        }
      }
      if (impacted) this.projectiles.splice(i, 1);
    }

    // muzzle flashes
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      this.muzzleFlashes[i].life -= dt;
      if (this.muzzleFlashes[i].life <= 0) this.muzzleFlashes.splice(i, 1);
    }

    // effects
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 40 * dt; // gravity-ish drift
      if (this.world.solidAt(Math.round(p.x), Math.round(p.y))) { p.vx *= -0.4; p.vy *= -0.4; p.x += p.vx * dt; p.y += p.vy * dt; }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) { this.rings.splice(i, 1); continue; }
      r.r = r.maxR * (1 - r.life / r.maxLife);
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= dt; f.y -= 6 * dt;
      if (f.life <= 0) this.floaters.splice(i, 1);
    }
  }

  private impactProjectile(
    p: Projectile, x: number, y: number, hitUnit: Unit | null, hitStruct: Structure | null,
  ): void {
    const def = WEAPONS[p.weapon];
    if (p.weapon === 'cannon') {
      this.detonate(x, y, p.faction, def.craterRadius, def.craterCore, def.blastDamage, def.blastRadius);
      return;
    }
    // Rifle: direct damage only. Terrain is not excavated — bullets simply
    // stop at solid texels. Steel can still be chipped by its shotResistance
    // via this tiny terrain-damage call (negligible for dirt).
    if (def.terrainShotRadius && def.terrainShotPower) {
      this.world.damageDisk(Math.round(x), Math.round(y), def.terrainShotRadius, def.terrainShotPower, 'shot', !this.colonyMatch || p.faction === 'player');
    }
    if (hitUnit) this.damageUnit(hitUnit, def.unitDamage);
    if (hitStruct && (!this.colonyMatch || hostile(p.faction, hitStruct.faction))) this.damageStructureHp(hitStruct, def.structureDamage);
    if (hitUnit || hitStruct) this.sound('impact', x, y, p.faction);
    for (let i = 0; i < 4; i++) {
      this.particles.push({
        x, y, vx: (this.rng() - 0.5) * 22, vy: (this.rng() - 0.5) * 22,
        life: 0.2, maxLife: 0.2, color: hitStruct ? '#c5d1e5' : '#ffd166', size: 0.6,
      });
    }
  }

  private damageUnit(u: Unit, dmg: number): void {
    if (u.dead || dmg <= 0) return;
    u.hp -= dmg;
    if (u.hp <= 0) u.dead = true;
  }

  /** Damage HP-bearing structures (cannon emplacements). Walls are terrain. */
  private damageStructureHp(s: Structure, dmg: number): void {
    if (s.dead || s.maxHp <= 0 || dmg <= 0) return;
    s.hp -= dmg;
    if (s.hp <= 0) {
      s.dead = true;
      if (s.faction === 'player' || this.visibleTo('player', s.x, s.y)) {
        const name = s.faction === 'rival' ? `Redclaw ${s.def.kind === 'hq' ? 'headquarters' : s.def.name.toLowerCase()}` : s.def.name;
        this.toast(`${name} destroyed`);
      }
      const b = s.bounds();
      for (let i = 0; i < 14; i++) {
        this.particles.push({
          x: s.x + (this.rng() - 0.5) * (b.x1 - b.x0), y: s.y + (this.rng() - 0.5) * (b.y1 - b.y0),
          vx: (this.rng() - 0.5) * 45, vy: (this.rng() - 0.5) * 45,
          life: 0.6, maxLife: 0.6, color: '#687282', size: 1.6,
        });
      }
    }
  }

  private detonate(
    x: number, y: number, faction: Faction,
    radius = CHARGE.radius, coreRadius = CHARGE.coreRadius, damage = CHARGE.damage, blastRadius = radius,
  ): void {
    const observed = faction === 'player' || this.visibleTo('player', x, y);
    const removed = this.world.explode(x, y, radius, coreRadius, faction === 'player', this.rng);
    if (observed) this.sound('blast', x, y, faction);
    this.rings.push({ x, y, r: 0, maxR: radius * 1.6, life: 0.5, maxLife: 0.5 });
    // debris + flash particles
    for (let i = 0; i < 26; i++) {
      const a = this.rng() * Math.PI * 2, sp = 20 + this.rng() * 60;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.4 + this.rng() * 0.5, maxLife: 0.9,
        color: this.rng() < 0.5 ? '#c9a26b' : '#8a5f3c', size: 1 + this.rng() * 2,
      });
    }
    // damage with falloff (friendly fire ON — explosives don't check badges)
    let killed = 0;
    for (const u of this.units) {
      const d = u.distanceTo(x, y);
      if (d < blastRadius && !u.dead) {
        this.damageUnit(u, damage * (1 - d / blastRadius));
        if (u.dead && u.faction === 'player') killed++;
      }
    }
    if (killed > 0) this.toast(`${killed} mole${killed > 1 ? 's' : ''} lost in the blast`);

    for (const s of this.structures) {
      if (s.dead || s.maxHp <= 0) continue;
      const d = s.distanceTo(x, y);
      if (d < blastRadius) this.damageStructureHp(s, damage * (1 - d / blastRadius));
    }

    // Finished walls are terrain: World.explode() accumulates blast damage on
    // steel texels directly. There is no HP pool or entity left to damage.
    if (removed === 0 && observed && !this.colonyMatch) {
      let steelX = -1, steelY = -1;
      const R = radius;
      outer:
      for (let sy = Math.max(0, Math.floor(y - R)); sy <= Math.min(TEX_H - 1, Math.ceil(y + R)); sy++) {
        for (let sx = Math.max(0, Math.floor(x - R)); sx <= Math.min(TEX_W - 1, Math.ceil(x + R)); sx++) {
          if (Math.hypot(sx - x, sy - y) <= R && this.world.matAt(sx, sy) === Mat.STEEL) {
            steelX = sx; steelY = sy; break outer;
          }
        }
      }
      if (steelX >= 0) {
        this.toast('Steel plating absorbed the blast');
        for (let i = 0; i < 6; i++) {
          this.particles.push({
            x: steelX, y: steelY,
            vx: (this.rng() - 0.5) * 30, vy: -this.rng() * 20,
            life: 0.35, maxLife: 0.35, color: '#c5d1e5', size: 0.9,
          });
        }
      } else {
        this.toast('The ground held — try a weaker spot');
      }
    }
  }

  /**
   * Auto-prospect: order an idle digger to the nearest seen mineral texel
   * within a short radius. Diggers mine what they can see — they never dig
   * blindly toward unrevealed ground.
   */
  private autoProspect(u: Unit): void {
    const R = 25;
    const x0 = Math.max(0, Math.floor(u.x - R)), x1 = Math.min(TEX_W - 1, Math.ceil(u.x + R));
    const y0 = Math.max(0, Math.floor(u.y - R)), y1 = Math.min(TEX_H - 1, Math.ceil(u.y + R));
    let bestX = -1, bestY = -1, bestD = R;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * TEX_W + x;
        if (this.world.tex[i] !== Mat.MINERAL || this.world.seen[i] !== 1) continue;
        const d = Math.hypot(x - u.x, y - u.y);
        if (d < bestD) { bestD = d; bestX = x; bestY = y; }
      }
    }
    if (bestX >= 0) {
      const dx = bestX - u.x, dy = bestY - u.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      this.startDig(u, bestX + dx / distance * 5, bestY + dy / distance * 5);
    } else if (u.cargo > 0) {
      u.orderDeposit(this.nav, this.dropOff(u.faction));
    }
  }

  /** Solid terrain and scaffolding sites both stop a digger's advance. */
  private circleFree(cx: number, cy: number, r: number): boolean {
    if (this.structures.some(s => !s.dead && s.containsCircle(cx, cy, r))) return false;
    const x0 = Math.floor(cx - r), x1 = Math.ceil(cx + r);
    const y0 = Math.floor(cy - r), y1 = Math.ceil(cy + r);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r && this.world.solidAt(x, y)) return false;
    }
    return true;
  }

  /**
   * Can the digger make ANY progress toward its target?
   * True when the head brush region still contains chewable (non-bedrock)
   * solid, or the trail merely has finishable solids. False only when the
   * head faces only bedrock/steel or those block the trail corridor — the
   * real stuck case. (Slow stone chewing is progress, not stuckness.)
   */
  private digProgressPossible(u: Unit, dirX: number, dirY: number): boolean {
    const w = this.world;
    const hx = u.x + dirX * 3.2, hy = u.y + dirY * 3.2;
    let chewable = false;
    const R = 6;
    const x0 = Math.floor(hx - R), x1 = Math.ceil(hx + R);
    const y0 = Math.floor(hy - R), y1 = Math.ceil(hy + R);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - hx, dy = y - hy;
        if (dx * dx + dy * dy > R * R) continue;
        const m = w.matAt(x, y);
        if (m !== Mat.AIR && m !== Mat.BEDROCK && m !== Mat.STEEL) { chewable = true; break; }
      }
      if (chewable) break;
    }
    if (chewable) return true;
    // head has nothing chewable: still progressing if the trail has finishable
    // solids being polished (removals happen) — otherwise truly stuck
    const px = -dirY, py = dirX;
    for (let l = -6; l <= 1; l++) {
      for (let p = -7; p <= 7; p++) {
        const sx = Math.round(u.x + dirX * l + px * p);
        const sy = Math.round(u.y + dirY * l + py * p);
        if (!w.inBounds(sx, sy)) continue;
        const m = w.matAt(sx, sy);
        if (m !== Mat.AIR && m !== Mat.BEDROCK && m !== Mat.STEEL) return true;
      }
    }
    return false;
  }
}

function mulberryLocal(): () => number {
  let a = 0x1234567;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
