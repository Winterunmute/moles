import { JOBS, PRODUCTION_QUEUE_CAP, STRUCTURES, type JobKind, type StructureKind } from './data/defs.js';
import type { Mission } from './campaign.js';
import type { CommandPage } from './input.js';
import type { FieldCommand, Sim } from './sim/sim.js';
import { isProductionFacility, isUnitProducer, type ProductionJob, type Structure } from './sim/structure.js';
import type { Unit } from './sim/unit.js';

type TargetOrder = Exclude<FieldCommand, 'context'>;

const FIELD_ORDERS = {
  move: { label: 'Move', hint: 'Choose clear cavern floor.' },
  dig: { label: 'Dig', hint: 'Choose a point to excavate toward.' },
  gather: { label: 'Gather', hint: 'Choose a mineral seam or the HQ.' },
  attack: { label: 'Attack', hint: 'Choose a visible enemy.' },
  ground: { label: 'Attack ground', hint: 'Choose where to fire.' },
  advance: { label: 'Advance', hint: 'Choose where to advance. Rifles will engage along the way.' },
  charge: { label: 'Throw charge', hint: 'Choose a target within throwing range.', shortcut: 'E' },
  rally: { label: 'Set Rally Point', hint: 'Choose where future recruits should go. Esc to cancel.' },
} satisfies Record<TargetOrder, { label: string; hint: string; shortcut?: string }>;

const BUILD_HINTS: Record<StructureKind, string> = {
  hq: 'Stockpile and recruit diggers.',
  barracks: 'Recruits rifle moles and sappers.',
  workshop: 'Manufactures ammunition.',
  steel_wall: 'Stops movement and gunfire.',
  cannon: 'Fires shells to breach steel and rock.',
};

const BUILD_SHORTCUTS: Partial<Record<StructureKind, string>> = { steel_wall: 'F', cannon: 'C' };
const jobKinds = Object.keys(JOBS) as JobKind[];
const ADVANCED_JOBS = new Set<JobKind>(['sapper', 'shell', 'explosive']);

type Action =
  | { type: 'target'; order: TargetOrder }
  | { type: 'stop' | 'cancel-target' }
  | { type: 'page'; page: CommandPage }
  | { type: 'build'; kind: StructureKind }
  | { type: 'produce'; building: Structure; kind: JobKind }
  | { type: 'cancel-job'; building: Structure; job: ProductionJob }
  | { type: 'cancel-site'; building: Structure }
  | { type: 'clear-rally'; building: Structure };

export interface Command {
  id: string;
  label: string;
  icon: string;
  action: Action;
  detail?: string;
  cost?: number;
  shortcut?: string;
  disabledReason?: string;
  pressed?: boolean;
}

interface CommandContext {
  page: CommandPage;
  sim: Sim;
  mission: Mission;
  units: Unit[];
  building?: Structure;
  targeting: FieldCommand | null;
  buildKind?: StructureKind;
}

interface CommandCard {
  title: string;
  status: string;
  commands: Command[];
}

function pageCommand(label: string, icon: string, page: CommandPage): Command {
  return { id: page, label, icon, action: { type: 'page', page } };
}

function rallyCommands(building: Structure | undefined, targeting: FieldCommand | null): Command[] {
  if (!isUnitProducer(building)) return [];
  const commands: Command[] = [{
    id: 'rally',
    label: FIELD_ORDERS.rally.label,
    icon: 'rally',
    detail: FIELD_ORDERS.rally.hint,
    pressed: targeting === 'rally',
    action: { type: 'target', order: 'rally' },
  }];
  if (building.rally) commands.push({
    id: 'clear-rally',
    label: 'Clear Rally Point',
    icon: 'cancel',
    detail: 'Future recruits return to default spawn behavior.',
    action: { type: 'clear-rally', building },
  });
  return commands;
}

export function targetHint(targeting: FieldCommand | null, buildKind?: StructureKind): string {
  if (buildKind) return `Place ${STRUCTURES[buildKind].name} · ${buildKind === 'steel_wall' ? 'R rotate · ' : ''}Esc cancel`;
  return targeting && targeting !== 'context' ? `${FIELD_ORDERS[targeting].hint} Esc to cancel.` : '';
}

export function commandCard({ page, sim, mission, units, building, targeting, buildKind }: CommandContext): CommandCard {
  const cancelTarget: Command = { id: 'cancel-target', label: 'Cancel', icon: 'cancel', shortcut: 'Esc', action: { type: 'cancel-target' } };
  if (page === 'build') {
    const commands: Command[] = mission.unlocks.map(kind => ({
      id: kind,
      label: STRUCTURES[kind].name,
      icon: kind,
      detail: BUILD_HINTS[kind],
      cost: STRUCTURES[kind].cost,
      shortcut: BUILD_SHORTCUTS[kind],
      disabledReason: sim.minerals < STRUCTURES[kind].cost ? 'Insufficient minerals' : '',
      pressed: buildKind === kind,
      action: { type: 'build', kind },
    }));
    if (buildKind) commands.push(cancelTarget);
    commands.push(pageCommand('Back', 'back', 'orders'));
    return { title: 'Construction', status: buildKind ? 'Placing structure' : 'Choose a structure', commands };
  }

  if (building && isProductionFacility(building)) {
    const queue = building.queue;
    if (page === 'queue') {
      const commands: Command[] = queue.map((job, index) => ({
        id: `job-${job.id}`,
        label: `${index + 1}. ${JOBS[job.kind].label}`,
        icon: 'cancel',
        detail: 'Cancel this item and refund its minerals.',
        action: { type: 'cancel-job', building, job },
      }));
      commands.push(pageCommand('Back', 'back', 'production'));
      return { title: 'Cancel queued item', status: queue.length ? `${queue.length} queued` : 'Queue empty', commands };
    }

    const workshop = building.def.kind === 'workshop';
    const rally = rallyCommands(building, targeting);
    if (page === 'orders') {
      return {
        title: 'Structure orders',
        status: building.rally ? 'Rally set' : 'Operational',
        commands: [pageCommand(workshop ? 'Manufacture' : 'Recruit', workshop ? 'shell' : 'digger', 'production'), ...rally],
      };
    }
    const jobs = jobKinds.filter(kind => JOBS[kind].facility === building.def.kind
      && (mission.allTechnology || mission.id === 'offensive' || !ADVANCED_JOBS.has(kind)));
    const commands: Command[] = jobs.map(kind => {
      const job = JOBS[kind];
      return {
        id: kind, label: job.label, icon: kind, cost: job.cost, detail: `${job.time}s production`,
        disabledReason: sim.productionReason(building, kind), action: { type: 'produce', building, kind },
      };
    });
    commands.push(...rally);
    if (queue.length) commands.push(pageCommand('Cancel queued…', 'cancel', 'queue'));
    commands.push(pageCommand('Back', 'back', 'orders'));
    return { title: workshop ? 'Manufacturing' : 'Recruitment', status: `${queue.length} / ${PRODUCTION_QUEUE_CAP} queued`, commands };
  }

  const commands: Command[] = [];
  const target = (order: TargetOrder) => {
    const item = FIELD_ORDERS[order];
    commands.push({
      id: order, label: item.label, icon: order, detail: item.hint,
      shortcut: 'shortcut' in item ? item.shortcut : undefined,
      pressed: targeting === order, action: { type: 'target', order },
    });
  };
  const digger = units.some(unit => unit.def.kind === 'digger');
  const rifle = units.some(unit => unit.def.kind === 'rifle');
  const cannon = building?.built && building.def.weapon === 'cannon';
  if (units.length) target('move');
  if (digger) { target('dig'); target('gather'); }
  if (rifle || cannon) { target('attack'); target('ground'); }
  if (rifle) target('advance');
  if (units.some(unit => unit.def.kind === 'sapper')) target('charge');
  if (units.length || cannon) commands.push({ id: 'stop', label: 'Stop', icon: 'stop', shortcut: 'X', action: { type: 'stop' } });
  if (digger && mission.unlocks.length) commands.push(pageCommand('Build', 'build', 'build'));
  if (building && !building.built) {
    commands.push({ id: 'cancel-site', label: 'Cancel site', icon: 'cancel', action: { type: 'cancel-site', building } });
  }
  if (targeting) commands.push(cancelTarget);
  const status = targeting ? 'Awaiting target' : !units.length && !building ? 'No commands available' : '';
  return { title: building ? 'Structure orders' : 'Orders', status, commands };
}
