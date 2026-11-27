import { Mat, JOBS, STRUCTURES } from '../data/defs.js';
import type { Sim } from './sim.js';
import { snapStructure } from './structure.js';

export type Point = readonly [number, number];

export interface RivalPlan {
  retaliation: number;
  interval: number;
  strength: number;
  mining: Point;
  workshop: Point;
  approach: Point[];
}

export class ColonyAI {
  private nextDecision = 0;
  private nextRaid: number;
  private routeIndex = 0;

  constructor(private sim: Sim, private plan: RivalPlan) {
    this.nextRaid = plan.retaliation;
  }

  update(elapsed: number): void {
    const { sim, plan } = this;
    const hq = sim.headquarters.rival;
    if (elapsed < this.nextDecision || !hq || hq.dead) return;
    this.nextDecision = elapsed + 2.5;
    const units = sim.units.filter(u => u.faction === 'rival' && !u.dead);
    const buildings = sim.structures.filter(s => s.faction === 'rival' && !s.dead);
    const diggers = units.filter(u => u.def.kind === 'digger');
    const rifles = units.filter(u => u.def.kind === 'rifle');
    const workshop = buildings.find(s => s.def.kind === 'workshop');
    const barracks = buildings.find(s => s.def.kind === 'barracks');
    const supply = sim.colonies.rival;

    if (diggers.length < 2 && !hq.queue.length) sim.enqueueProduction(hq, 'digger', 'rival');
    if (workshop && !workshop.queue.length) {
      if (supply.ammo.light < 22) sim.enqueueProduction(workshop, 'light', 'rival');
      else if (buildings.some(s => s.def.kind === 'cannon') && supply.ammo.shell < 3) {
        sim.enqueueProduction(workshop, 'shell', 'rival');
      }
    }
    const reserve = workshop ? 0 : STRUCTURES.workshop.cost;
    if (barracks && !barracks.queue.length && rifles.length < plan.strength && supply.ammo.light > 12 &&
        supply.minerals >= reserve + JOBS.rifle.cost) {
      sim.enqueueProduction(barracks, 'rifle', 'rival');
    }

    const miner = diggers[0];
    const excavator = diggers[1];
    if (miner?.order.type === 'idle') {
      if (miner.cargo) miner.orderDeposit(sim.nav, hq);
      else if (!workshop) {
        const p = snapStructure(...plan.workshop, true, 'workshop');
        sim.placeStructure('workshop', p.cx, p.cy, p.horizontal, miner);
      }
      if (miner.order.type === 'idle') {
        const [mx, my] = plan.mining;
        for (let i = 0; i < 33; i += 3) {
          if (sim.world.matAt(mx + i, my) === Mat.MINERAL) {
            const x = mx + i + 3;
            sim.startDig(miner, x, my);
            break;
          }
        }
      }
    }

    if (elapsed < plan.retaliation) return;
    const waypoint = plan.approach[this.routeIndex];
    const last = plan.approach[plan.approach.length - 1];
    if (excavator?.order.type === 'idle' && waypoint) {
      if (excavator.distanceTo(...waypoint) < 9) this.routeIndex++;
      else if (!excavator.orderMove(sim.nav, ...waypoint)) sim.startDig(excavator, ...waypoint);
    }

    if (elapsed < this.nextRaid) return;
    this.nextRaid = elapsed + plan.interval;
    for (const [slot, rifle] of rifles.slice(0, plan.strength).entries()) {
      if (rifle.order.type === 'attack') continue;
      for (let i = Math.min(this.routeIndex, plan.approach.length); i >= 0; i--) {
        const destination = plan.approach[i] ?? last;
        if (rifle.distanceTo(...destination) < 10) break;
        if (sim.moveWithinFormation(rifle, ...destination, slot, true)) break;
      }
    }
  }
}
