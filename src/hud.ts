import { JOBS, POPULATION_CAP, PRODUCTION_QUEUE_CAP } from './data/defs.js';
import type { MissionRun } from './campaign.js';
import { commandCard, targetHint, type Command } from './hud-commands.js';
import { hudIcon } from './hud-icons.js';
import type { InputController } from './input.js';
import type { Sim } from './sim/sim.js';
import { isProductionFacility, type Structure } from './sim/structure.js';
import type { Unit } from './sim/unit.js';

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function button(label: string, act: () => void, className?: string): HTMLButtonElement {
  const target = element('button', className, label);
  target.type = 'button';
  target.addEventListener('click', act);
  return target;
}

function setText(id: string, value: string | number): void {
  const node = byId(id);
  if (node.textContent !== String(value)) node.textContent = String(value);
}

const ORDER_LABELS = { idle: 'Ready', move: 'Moving', dig: 'Excavating', deposit: 'Returning to HQ', build: 'Constructing', attack: 'Engaging' };
const CANNON_ORDERS = { idle: 'Watching for targets', attack_ground: 'Firing on ground', attack_unit: 'Engaging enemy', attack_structure: 'Firing on structure' };
const ROLES = {
  hq: 'Colony headquarters', barracks: 'Infantry recruitment', workshop: 'Ammunition production',
  steel_wall: 'Field fortification', cannon: 'Defensive artillery',
  digger: 'Excavation and construction', rifle: 'Ranged infantry', sapper: 'Demolitions',
};

export function selectionSummary(sim: Sim, units: Unit[], building?: Structure) {
  if (building) {
    const kind = building.def.kind;
    const active = building.queue[0];
    const status = !building.built ? 'Under construction'
      : kind === 'cannon' ? building.holdFire ? 'Holding fire' : CANNON_ORDERS[building.order.type]
      : active ? 'In production' : 'Operational';
    const detail = !building.built ? `${Math.floor(building.progress * 100)}% complete`
      : kind === 'cannon' ? `${sim.ammo.shell} shells in reserve`
      : active ? JOBS[active.kind].label : '';
    const hint = !building.built ? 'Right-click the site with a digger to resume construction.'
      : kind === 'cannon' ? 'Use Attack ground to breach steel or rock.'
      : kind === 'hq' ? 'Diggers return here to deposit minerals.' : '';
    return { name: building.def.name, picture: kind, role: ROLES[kind], status, detail, hint, hp: building.hp, capacity: building.maxHp };
  }
  if (!units.length) {
    return {
      name: 'No selection', picture: 'empty', role: '', status: '',
      detail: 'Click a unit or structure, or drag to select a squad.', hint: '', hp: 0, capacity: 0,
    };
  }
  const unit = units[0];
  const kind = unit.def.kind;
  const group = units.length > 1;
  const name = group ? `${units.length} moles selected` : unit.def.name;
  const status = group && units.some(other => other.order.type !== unit.order.type) ? 'Mixed orders' : ORDER_LABELS[unit.order.type];
  const detail = group ? (['digger', 'rifle', 'sapper'] as const).map(kind => {
    const count = units.filter(unit => unit.def.kind === kind).length;
    return count ? `${count} ${kind}${count === 1 ? '' : 's'}` : '';
  }).filter(Boolean).join(' · ')
    : kind === 'digger' ? `${unit.cargo} / ${unit.def.cargoCapacity} cargo`
    : kind === 'rifle' ? `${sim.ammo.light} light rounds in reserve`
    : `${unit.charges} charges carried`;
  const hint = group ? '' : kind === 'digger' ? 'Right-click a mineral seam to gather ore.'
    : kind === 'rifle' ? 'Use Advance to engage enemies along the route.' : 'Use Throw charge to breach terrain.';
  return {
    name, picture: kind, role: group ? 'Selected squad' : ROLES[kind], status, detail, hint,
    hp: units.reduce((sum, unit) => sum + unit.hp, 0),
    capacity: units.reduce((sum, unit) => sum + unit.def.hp, 0),
  };
}

export class Hud {
  private signatures = new Map<string, string>();
  private noticeUntil = 0;

  reset(): void {
    this.signatures.clear();
    byId('notice').hidden = true;
  }

  private change(key: string, signature: string): boolean {
    if (this.signatures.get(key) === signature) return false;
    this.signatures.set(key, signature);
    return true;
  }

  notify(text: string, time: number): void {
    this.noticeUntil = time + 2500;
    setText('notice', text);
    byId('notice').hidden = false;
  }

  refresh(run: MissionRun, input: InputController, time: number): void {
    const { sim, mission } = run;
    const units = input.selectedUnits();
    const building = input.building;
    setText('minerals', sim.minerals);
    setText('light', sim.ammo.light);
    setText('shell', sim.ammo.shell);
    setText('charges', sim.ammo.explosive + sim.units.reduce((total, unit) => total + (unit.faction === 'player' ? unit.charges : 0), 0));
    setText('population', `${sim.population('player')}/${POPULATION_CAP}`);
    const advancedAmmo = !!mission.allTechnology || mission.id === 'offensive';
    byId('shell-stat').hidden = !advancedAmmo;
    byId('charge-stat').hidden = !advancedAmmo;
    byId('focus-hq').toggleAttribute('disabled', !!sim.headquarters.player?.dead);
    if (time > this.noticeUntil) byId('notice').hidden = true;

    const objectives = run.objectives();
    if (this.change('objectives', JSON.stringify([mission.id, objectives]))) {
      const current = objectives.find(objective => !objective.done);
      const rows = objectives.length ? objectives.map(objective => {
        const row = element('li', objective.done ? 'done' : objective === current ? 'current' : '', objective.label);
        if (objective === current) row.setAttribute('aria-current', 'step');
        if (objective.done) row.append(element('span', 'sr-only', ' (complete)'));
        return row;
      }) : [element('li', 'current', 'Sandbox — free play')];
      byId('objectives').replaceChildren(...rows);
      setText('objective-count', objectives.length
        ? `${objectives.filter(objective => objective.done).length} / ${objectives.length}` : 'Free play');
      setText('objective-hint', objectives.length
        ? current?.hint ?? 'All objectives completed.'
        : 'Build and experiment. No victory or defeat conditions are active.');
    }

    this.renderSelection(selectionSummary(sim, units, building));
    this.renderQueue(building && isProductionFacility(building) ? building : undefined);

    const card = commandCard({
      page: input.commandPage, sim, mission, units, building, targeting: input.targeting, buildKind: input.buildMode?.kind,
    });
    setText('command-title', card.title);
    setText('command-status', card.status);
    this.renderCommands(card.commands, run, input, building?.id);

    const note = targetHint(input.targeting, input.buildMode?.kind);
    setText('field-note', note);
    byId('field-note').hidden = !note;
  }

  private renderSelection({ name, picture, role, status, detail, hint, hp, capacity }: ReturnType<typeof selectionSummary>): void {
    if (this.change('portrait', picture)) byId('portrait').replaceChildren(hudIcon(picture));

    if (this.change('readout', JSON.stringify([name, status, detail]))) {
      byId('selection').replaceChildren(element('h2', '', name),
        ...(status ? [element('p', 'current-order', status)] : []),
        ...(detail ? [element('p', 'quiet', detail)] : []));
    }

    if (this.change('selection-info', JSON.stringify([name, role, hint, Math.ceil(hp), capacity]))) {
      const info = byId('selection-info');
      if (!capacity) {
        info.replaceChildren(element('p', 'quiet', 'No unit or structure selected.'));
        return;
      }
      const health = element('div', 'health-label');
      health.append(element('span', '', 'Health'), element('strong', '', `${Math.max(0, Math.ceil(hp))} / ${capacity}`));
      const bar = element('progress', 'hp');
      bar.max = capacity;
      bar.value = hp;
      bar.setAttribute('aria-label', 'Selection health');
      info.replaceChildren(element('h3', '', name), element('p', 'quiet', role), health, bar,
        ...(hint ? [element('p', 'selection-hint', hint)] : []));
    }
  }

  private renderQueue(building?: Structure): void {
    byId('production-status').hidden = !building;
    if (!building) return;
    const queue = building.queue;
    setText('queue-count', `${queue.length} / ${PRODUCTION_QUEUE_CAP}`);
    if (this.change('queue', JSON.stringify([building.id, ...queue.map(job => job.id)]))) {
      byId('queue').replaceChildren(...queue.map((job, index) => {
        const row = element('li', 'queue-row');
        row.append(element('span', '', JOBS[job.kind].label));
        if (index === 0) {
          const bar = element('progress');
          bar.setAttribute('aria-label', 'Production progress');
          bar.max = JOBS[job.kind].time;
          row.append(bar);
        }
        return row;
      }));
      if (!queue.length) byId('queue').append(element('li', 'quiet', 'Queue empty'));
    }
    const current = queue[0];
    const progress = byId('queue').querySelector('progress');
    if (current && progress) {
      progress.value = current.elapsed;
      const label = JOBS[current.kind].label + (current.elapsed >= progress.max ? ' · Exit blocked' : '');
      const name = progress.previousElementSibling;
      if (name && name.textContent !== label) name.textContent = label;
    }
  }

  private renderCommands(commands: Command[], run: MissionRun, input: InputController, buildingId: number | undefined): void {
    const grid = byId('actions');
    if (this.change('commands', JSON.stringify([buildingId, commands.map(command => [command.id, command.label])]))) {
      const focused = grid.contains(document.activeElement) && document.activeElement?.matches(':focus-visible')
        ? (document.activeElement as HTMLButtonElement).dataset.command : undefined;
      const controls = commands.map(command => {
        const control = button('', () => {
          this.execute(command.action, run.sim, input);
          this.refresh(run, input, performance.now());
        }, 'command');
        control.dataset.command = command.id;
        const well = element('span', 'command-icon');
        well.append(hudIcon(command.icon));
        const label = element('span', 'command-label', command.label);
        control.append(well, label);
        if (command.cost !== undefined) control.append(element('span', 'command-cost', `◆ ${command.cost}`));
        else if (command.shortcut) control.append(element('kbd', '', command.shortcut));
        return control;
      });
      const slots = Array.from({ length: Math.max(0, 10 - controls.length) }, () => {
        const slot = element('span', 'command-slot');
        slot.setAttribute('aria-hidden', 'true');
        return slot;
      });
      grid.replaceChildren(...controls, ...slots);
      if (focused) {
        const next = controls.find((control, i) => control.dataset.command === focused && !commands[i].disabledReason)
          ?? controls.find((_, i) => !commands[i].disabledReason);
        (next ?? byId('command-title')).focus();
      }
    }
    grid.querySelectorAll('button').forEach((control, i) => {
      const command = commands[i];
      control.disabled = !!command.disabledReason;
      const title = [command.label, command.cost !== undefined && `${command.cost} minerals`, command.shortcut,
        command.disabledReason || command.detail].filter(Boolean).join(' · ');
      if (control.title !== title) control.title = title;
      if (command.disabledReason) control.setAttribute('aria-description', command.disabledReason);
      else control.removeAttribute('aria-description');
      if (command.pressed !== undefined) control.setAttribute('aria-pressed', String(command.pressed));
    });
  }

  private execute(action: Command['action'], sim: Sim, input: InputController): void {
    switch (action.type) {
      case 'target': input.target(action.order); break;
      case 'stop': input.stop(); break;
      case 'cancel-target': input.cancelTargeting(); break;
      case 'page': input.showCommands(action.page); break;
      case 'build': input.startBuild(action.kind); break;
      case 'produce':
        if (input.building === action.building) sim.enqueueProduction(action.building, action.kind);
        break;
      case 'cancel-job':
        if (input.building === action.building) sim.cancelProduction(action.building, action.job);
        break;
      case 'cancel-site':
        if (input.building === action.building) sim.cancelStructure(action.building.id);
        break;
      case 'clear-rally':
        if (input.building === action.building) input.clearRally();
        break;
    }
  }
}
