import { afterEach, describe, expect, it, vi } from 'vitest';
import { MISSIONS, MissionRun } from '../src/campaign.js';
import { JOBS, PRODUCTION_QUEUE_CAP } from '../src/data/defs.js';
import { selectionSummary } from '../src/hud.js';
import { commandCard, targetHint } from '../src/hud-commands.js';
import { InputController } from '../src/input.js';

function fixture(index = 0) {
  const run = new MissionRun(MISSIONS[index]);
  const canvas = Object.assign(new EventTarget(), { dataset: {} });
  vi.stubGlobal('window', new EventTarget());
  const input = new InputController(canvas as unknown as HTMLCanvasElement, run.sim, run.mission.boundary, run.mission.unlocks, () => {}, () => {});
  const card = () => commandCard({
    sim: run.sim, mission: run.mission, page: input.commandPage, units: input.selectedUnits(),
    building: input.building, targeting: input.targeting, buildKind: input.buildMode?.kind,
  });
  const labels = () => card().commands.map(command => command.label);
  const selectUnit = (kind: 'digger' | 'rifle') => {
    input.clearSelection();
    input.selection.add(run.sim.units.find(unit => unit.def.kind === kind && unit.faction === 'player')!.id);
  };
  return { input, sim: run.sim, card, labels, selectUnit };
}

afterEach(() => vi.unstubAllGlobals());

describe('RTS command bar', () => {
  it('shows an empty card and a neutral readout without a selection', () => {
    const { sim, card } = fixture();
    expect(card()).toMatchObject({ title: 'Orders', status: 'No commands available', commands: [] });
    expect(selectionSummary(sim, [])).toMatchObject({ name: 'No selection', picture: 'empty', capacity: 0 });
  });

  it('shows orders and readouts appropriate to diggers, rifles, and cannons', () => {
    const { sim, input, labels, selectUnit } = fixture();
    selectUnit('digger');
    expect(labels()).toEqual(['Move', 'Dig', 'Gather', 'Stop', 'Build']);
    expect(selectionSummary(sim, input.selectedUnits())).toMatchObject({ name: 'Digger Mole', role: 'Excavation and construction' });
    selectUnit('rifle');
    expect(labels()).toEqual(['Move', 'Attack', 'Attack ground', 'Advance', 'Stop']);
    input.target('ground');
    expect(labels()).toContain('Cancel');
    input.clearSelection();
    const cannon = sim.addBuilding('cannon', 70, 170, 'player');
    input.selectedStructure = cannon.id;
    expect(labels()).toEqual(['Attack', 'Attack ground', 'Stop']);
    expect(selectionSummary(sim, [], cannon).status).toBe('Watching for targets');
    input.stop();
    expect(selectionSummary(sim, [], cannon).status).toBe('Holding fire');
  });

  it('replaces orders upon entering Build and unwinds placement before leaving the submenu', () => {
    const { input, card, labels, selectUnit } = fixture();
    selectUnit('digger');
    input.showCommands('build');
    expect(labels()).toEqual(['Barracks', 'Steel Wall', 'Back']);
    expect(card().commands[0].disabledReason).toBe('Insufficient minerals');
    expect(card().commands[1].disabledReason).toBe('');
    input.startBuild('cannon');
    expect(input.buildMode).toBeNull();
    input.startBuild('steel_wall');
    expect(card().commands.find(command => command.id === 'steel_wall')?.pressed).toBe(true);
    expect(labels()).toContain('Cancel');
    input.backFromCommands();
    expect(input.buildMode).toBeNull();
    expect(input.commandPage).toBe('build');
    input.backFromCommands();
    expect(input.commandPage).toBe('orders');
    input.startBuild('steel_wall');
    selectUnit('rifle');
    expect(input.commandPage).toBe('orders');
    expect(input.buildMode).toBeNull();
  });

  it('opens recruitment automatically and follows mission unlocks, resources, and queue limits', () => {
    const early = fixture(1);
    early.input.selectedStructure = early.sim.structures.find(structure => structure.def.kind === 'barracks')!.id;
    expect(early.labels()).toEqual(['Rifle Mole', 'Set Rally Point', 'Back']);
    const { sim, input, card, labels } = fixture(2);
    const barracks = sim.structures.find(structure => structure.def.kind === 'barracks' && structure.faction === 'player')!;
    input.selectedStructure = barracks.id;
    expect(input.commandPage).toBe('production');
    expect(labels()).toEqual(['Rifle Mole', 'Sapper Mole', 'Set Rally Point', 'Back']);
    input.backFromCommands();
    expect(labels()).toEqual(['Recruit', 'Set Rally Point']);
    input.showCommands('production');
    sim.minerals = 0;
    expect(card().commands.find(command => command.id === 'rifle')?.disabledReason).toBe('Insufficient minerals');
    sim.minerals = JOBS.rifle.cost * (PRODUCTION_QUEUE_CAP + 1);
    for (let i = 0; i < PRODUCTION_QUEUE_CAP; i++) expect(sim.enqueueProduction(barracks, 'rifle')).toBe(true);
    expect(card().commands.find(command => command.id === 'rifle')?.disabledReason).toBe('Queue full');
    input.showCommands('queue');
    const first = card().commands[0].action;
    expect(first.type).toBe('cancel-job');
    if (first.type === 'cancel-job') expect(sim.cancelProduction(first.building, first.job)).toBe(true);
    expect(labels()).toHaveLength(PRODUCTION_QUEUE_CAP);
    input.backFromCommands();
    expect(input.commandPage).toBe('production');
    expect(card().commands.find(command => command.id === 'rifle')?.disabledReason).toBe('');
    input.focusHQ();
    expect(labels()).toEqual(['Digger Mole', 'Set Rally Point', 'Back']);
  });

  it('exposes rally commands only on unit producers and routes targeting and clearing', () => {
    const { sim, input, card, labels } = fixture(2);
    const hq = sim.headquarters.player!;
    const barracks = sim.structures.find(structure => structure.def.kind === 'barracks' && structure.faction === 'player')!;
    const workshop = sim.structures.find(structure => structure.def.kind === 'workshop' && structure.faction === 'player')!;

    input.selectedStructure = hq.id;
    expect(labels()).toContain('Set Rally Point');
    const rallyCommand = card().commands.find(command => command.id === 'rally');
    expect(rallyCommand?.action).toEqual({ type: 'target', order: 'rally' });
    input.target('rally');
    expect(input.targeting).toBe('rally');
    expect(targetHint(input.targeting)).toContain('future recruits');
    expect(input.commandPage).toBe('production');

    expect(sim.setRally(hq, 150, 160)).toBe(true);
    expect(labels()).toContain('Clear Rally Point');
    const clear = card().commands.find(command => command.id === 'clear-rally');
    expect(clear?.action).toEqual({ type: 'clear-rally', building: hq });
    input.clearRally();
    expect(hq.rally).toBeUndefined();

    input.selectedStructure = barracks.id;
    expect(sim.setRally(barracks, 200, 150)).toBe(true);
    expect(hq.rally).toBeUndefined();
    expect(labels()).toContain('Clear Rally Point');

    input.selectedStructure = workshop.id;
    expect(labels()).not.toContain('Set Rally Point');
    expect(sim.setRally(workshop, 200, 150)).toBe(false);
  });
});
