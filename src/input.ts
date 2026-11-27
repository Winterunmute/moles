import type { Camera } from './render/renderer.js';
import type { FieldCommand, Sim } from './sim/sim.js';
import { isProductionFacility, isUnitProducer, snapStructure, STRUCTURES, type StructureKind } from './sim/structure.js';
import type { Unit } from './sim/unit.js';

export interface OrderPulse {
  x: number;
  y: number;
  type: 'move' | 'dig' | 'deposit' | 'throw' | 'attack' | 'rally';
  life: number;
  maxLife: number;
}

export type CommandPage = 'orders' | 'build' | 'production' | 'queue';

export class InputController {
  selection = new Set<number>();
  selectedStructure: number | null = null;
  camera: Camera = { x: 0, y: 0, zoom: 4 };
  hover = { x: 0, y: 0 };
  box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  orderPulses: OrderPulse[] = [];
  buildMode: { kind: StructureKind; horizontal: boolean } | null = null;
  targeting: FieldCommand | null = null;
  enabled = false;
  private commandSubmenu: Exclude<CommandPage, 'production'> | null = null;
  private keys = new Set<string>();
  private groups = new Map<string, number[]>();
  private drag: { x: number; y: number } | null = null;
  private pan: { x: number; y: number } | null = null;
  private pointer: { x: number; y: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, public sim: Sim,
    private bounds: readonly [number, number, number, number],
    private availableBuildings: StructureKind[],
    private cue: (sound: 'select' | 'order') => void,
    private showHelp: () => void,
    private debug?: (key: string) => void) {
    this.bind();
  }

  reset(sim: Sim, bounds: typeof this.bounds, availableBuildings: StructureKind[]): void {
    this.sim = sim;
    this.bounds = bounds;
    this.availableBuildings = availableBuildings;
    this.groups.clear();
    this.clearSelection();
    this.orderPulses = [];
    this.camera.zoom = this.canvas.width < 600 ? 3 : 4;
    this.centerOn(sim.depot.x + 18, sim.depot.y);
    this.pointer = null;
    this.clearGestures();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.clearGestures();
  }

  private clearGestures(): void {
    this.keys.clear();
    this.drag = this.pan = this.box = null;
  }

  clearSelection(): void {
    this.selection.clear();
    this.selectedStructure = null;
    this.commandSubmenu = null;
    this.cancelTargeting();
  }

  cancelTargeting(): void {
    this.targeting = this.buildMode = null;
    this.canvas.dataset.cursor = '';
  }

  get commandPage(): CommandPage {
    if (isProductionFacility(this.building)) {
      return this.commandSubmenu === 'orders' || this.commandSubmenu === 'queue' ? this.commandSubmenu : 'production';
    }
    if (this.commandSubmenu === 'build' && this.selectedUnits().some(unit => unit.def.kind === 'digger')) return 'build';
    return 'orders';
  }

  showCommands(page: CommandPage): void {
    this.cancelTargeting();
    this.commandSubmenu = page === 'production' ? null : page;
  }

  backFromCommands(): void {
    if (this.targeting || this.buildMode) {
      this.cancelTargeting();
      return;
    }
    const page = this.commandPage;
    if (page !== 'orders') this.showCommands(page === 'queue' ? 'production' : 'orders');
  }

  startBuild(kind: StructureKind): void {
    if (!this.availableBuildings.includes(kind) || !this.selectedUnits().some(u => u.def.kind === 'digger')) return;
    if (this.sim.minerals < STRUCTURES[kind].cost) return;
    this.showCommands('build');
    this.buildMode = { kind, horizontal: true };
    this.canvas.dataset.cursor = 'target';
  }

  target(command: FieldCommand): void {
    // Rally targeting is launched from the production page; keep that page visible.
    if (command !== 'rally') this.showCommands('orders');
    this.targeting = command;
    this.canvas.dataset.cursor = 'target';
  }

  clearRally(): void {
    const building = this.building;
    if (building && isUnitProducer(building) && this.sim.clearRally(building, building.faction)) {
      this.cancelTargeting();
      this.cue('order');
    }
  }

  rotateBuild(): void {
    if (this.buildMode?.kind === 'steel_wall') this.buildMode.horizontal = !this.buildMode.horizontal;
  }

  getBuildPlacement() {
    if (!this.buildMode || !this.pointer) return null;
    const { kind, horizontal } = this.buildMode;
    const p = snapStructure(this.hover.x, this.hover.y, horizontal, kind);
    return { ...this.sim.placement(kind, p.cx, p.cy, horizontal), ...p, kind };
  }

  selectedUnits(): Unit[] {
    return this.sim.units.filter(u => !u.dead && u.faction === 'player' && this.selection.has(u.id));
  }

  get building() {
    return this.sim.structures.find(s => !s.dead && s.faction === 'player' && s.id === this.selectedStructure);
  }

  focusHQ(): void {
    const hq = this.sim.headquarters.player;
    if (!hq || hq.dead) return;
    this.clearSelection();
    this.selectedStructure = hq.id;
    this.centerOn(hq.x, hq.y);
    this.cue('select');
  }

  stop(): void {
    for (const u of this.selectedUnits()) {
      u.order = { type: 'idle' };
      u.hold = true;
    }
    if (this.building) {
      this.building.order = { type: 'idle', x: 0, y: 0 };
      this.building.holdFire = true;
    }
    this.cancelTargeting();
    this.cue('order');
  }

  private screenToWorld(x: number, y: number): [number, number] {
    return [x / this.camera.zoom + this.camera.x, y / this.camera.zoom + this.camera.y];
  }

  centerOn(x: number, y: number): void {
    this.camera.x = x - this.canvas.width / this.camera.zoom / 2;
    this.camera.y = y - this.canvas.height / this.camera.zoom / 2;
    this.fitCamera();
  }

  fitCamera(): void {
    const [x0, y0, x1, y1] = this.bounds;
    const clamp = (value: number, min: number, max: number, span: number) => max - min < span
      ? (min + max - span) / 2
      : Math.max(min, Math.min(max - span, value));
    this.camera.x = clamp(this.camera.x, x0 - 12, x1 + 12, this.canvas.width / this.camera.zoom);
    this.camera.y = clamp(this.camera.y, y0 - 12, y1 + 12, this.canvas.height / this.camera.zoom);
    if (this.pointer) [this.hover.x, this.hover.y] = this.screenToWorld(this.pointer.x, this.pointer.y);
  }

  zoom(factor: number, x = this.canvas.width / 2, y = this.canvas.height / 2): void {
    const [wx, wy] = this.screenToWorld(x, y);
    this.camera.zoom = Math.max(1.5, Math.min(7, this.camera.zoom * factor));
    this.camera.x = wx - x / this.camera.zoom;
    this.camera.y = wy - y / this.camera.zoom;
    this.fitCamera();
  }

  update(dt: number): void {
    if (!this.enabled) return;
    const speed = 460 / this.camera.zoom * dt;
    const right = this.keys.has('d') || this.keys.has('arrowright');
    const left = this.keys.has('a') || this.keys.has('arrowleft');
    const down = this.keys.has('s') || this.keys.has('arrowdown');
    const up = this.keys.has('w') || this.keys.has('arrowup');
    if (right !== left || down !== up) {
      this.camera.x += (Number(right) - Number(left)) * speed;
      this.camera.y += (Number(down) - Number(up)) * speed;
      this.fitCamera();
    }
    for (const pulse of this.orderPulses) pulse.life -= dt;
    if (this.orderPulses[0]?.life <= 0) this.orderPulses = this.orderPulses.filter(p => p.life > 0);
    const units = this.selectedUnits();
    if (units.length !== this.selection.size) this.selection = new Set(units.map(unit => unit.id));
    if (this.selectedStructure !== null && !this.building) this.clearSelection();
    if (this.commandSubmenu === 'build' && !units.some(unit => unit.def.kind === 'digger')) this.showCommands('orders');
    if (!units.length && !this.building && this.targeting) this.cancelTargeting();
  }

  private issue(x: number, y: number, command: FieldCommand): void {
    const units = this.selectedUnits();
    const structure = this.building;
    if (command === 'rally' && !(structure && isUnitProducer(structure))) return;
    let accepted = false;
    let rally = false;
    if (structure && isUnitProducer(structure) && (command === 'rally' || command === 'context')) {
      accepted = this.sim.setRally(structure, x, y, structure.faction);
      rally = accepted;
    } else if (structure?.def.weapon && command !== 'rally') {
      accepted = this.sim.orderCannonAttack(structure, x, y, command === 'ground' || command === 'attack' ? command : 'context');
    } else {
      accepted = this.sim.issueOrder(units, x, y, command);
    }
    if (!accepted) return;
    const order = units.find(u => u.order.type !== 'idle')?.order.type;
    const type = rally ? 'rally' : structure?.def.weapon || command === 'ground' || order === 'attack' ? 'attack'
      : command === 'charge' ? 'throw' : order === 'dig' ? 'dig' : order === 'deposit' ? 'deposit' : 'move';
    this.orderPulses.push({ x, y, type, life: 0.48, maxLife: 0.48 });
    this.cue('order');
    this.cancelTargeting();
  }

  private pick(x: number, y: number, additive: boolean, box?: NonNullable<InputController['box']>): void {
    this.commandSubmenu = null;
    this.cancelTargeting();
    if (!additive) this.clearSelection();
    const [wx, wy] = this.screenToWorld(x, y);
    if (box) {
      const [x0, y0] = this.screenToWorld(Math.min(box.x0, x), Math.min(box.y0, y));
      const [x1, y1] = this.screenToWorld(Math.max(box.x0, x), Math.max(box.y0, y));
      for (const u of this.sim.units) {
        if (!u.dead && u.faction === 'player' && u.x >= x0 && u.x <= x1 && u.y >= y0 && u.y <= y1) this.selection.add(u.id);
      }
      if (this.selection.size) this.selectedStructure = null;
    } else {
      const u = this.sim.unitAt(wx, wy, undefined, 'player');
      const s = this.sim.structureAt(wx, wy);
      if (s?.faction === 'player' && (!u || u.distanceTo(wx, wy) > 3)) {
        this.selection.clear();
        this.selectedStructure = s.id;
      } else if (u) {
        this.selectedStructure = null;
        if (additive && this.selection.has(u.id)) this.selection.delete(u.id);
        else this.selection.add(u.id);
      }
    }
    if (this.selection.size || this.selectedStructure !== null) this.cue('select');
  }

  private bind(): void {
    const canvas = this.canvas;
    const position = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: (e.clientX - rect.left) * canvas.width / rect.width, y: (e.clientY - rect.top) * canvas.height / rect.height };
    };
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointermove', e => {
      if (!this.enabled) return;
      this.pointer = position(e);
      const { x, y } = this.pointer;
      if (this.pan) {
        this.camera.x -= (x - this.pan.x) / this.camera.zoom;
        this.camera.y -= (y - this.pan.y) / this.camera.zoom;
        this.pan = this.pointer;
        this.fitCamera();
      }
      [this.hover.x, this.hover.y] = this.screenToWorld(x, y);
      if (this.drag) this.box = { x0: this.drag.x, y0: this.drag.y, x1: x, y1: y };
    });
    canvas.addEventListener('pointerleave', () => { if (!this.pan && !this.drag) this.pointer = null; });
    canvas.addEventListener('pointerdown', e => {
      if (!this.enabled) return;
      this.pointer = position(e);
      const { x, y } = this.pointer;
      const [wx, wy] = this.screenToWorld(x, y);
      [this.hover.x, this.hover.y] = [wx, wy];
      if (e.button === 1) {
        this.pan = this.pointer;
        canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
      } else if (e.button === 2) {
        if (this.buildMode || this.targeting) this.cancelTargeting();
        else this.issue(wx, wy, 'context');
      } else if (e.button === 0 && this.buildMode) {
        const p = this.getBuildPlacement();
        const workers = this.selectedUnits().filter(u => u.def.kind === 'digger')
          .sort((a, b) => a.distanceTo(wx, wy) - b.distanceTo(wx, wy));
        if (p && workers[0] && this.sim.placeStructure(p.kind, p.cx, p.cy, p.horizontal, workers[0])) {
          this.cue('order');
          this.cancelTargeting();
        }
      } else if (e.button === 0 && this.targeting) {
        this.issue(wx, wy, this.targeting);
      } else if (e.button === 0) {
        this.drag = this.pointer;
        canvas.setPointerCapture(e.pointerId);
      }
    });
    canvas.addEventListener('pointerup', e => {
      if (!this.enabled) return;
      const { x, y } = position(e);
      if (e.button === 0 && this.drag) {
        const box = Math.hypot(x - this.drag.x, y - this.drag.y) > 6 ? this.box : null;
        this.pick(x, y, e.shiftKey, box ?? undefined);
        this.drag = this.box = null;
      }
      if (e.button === 1) this.pan = null;
    });
    canvas.addEventListener('pointercancel', () => this.clearGestures());
    canvas.addEventListener('wheel', e => {
      if (!this.enabled) return;
      e.preventDefault();
      const { x, y } = position(e);
      this.zoom(e.deltaY < 0 ? 1.14 : 1 / 1.14, x, y);
    }, { passive: false });

    window.addEventListener('keydown', e => {
      if (!this.enabled || (e.target instanceof HTMLElement && e.target.matches('input, select, textarea'))) return;
      const key = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
        this.keys.add(key);
        e.preventDefault();
      }
      if (e.repeat) return;
      if (/^[1-9]$/.test(key)) {
        if (e.ctrlKey) this.groups.set(key, [...this.selection]);
        else if (this.groups.has(key)) {
          this.clearSelection();
          this.selection = new Set(this.groups.get(key));
          this.cue('select');
        }
        e.preventDefault();
      }
      switch (key) {
        case 'escape': this.backFromCommands(); break;
        case 'h': this.showHelp(); break;
        case 'x': this.stop(); break;
        case 'e': if (this.selectedUnits().some(u => u.def.kind === 'sapper')) this.target('charge'); break;
        case 'f': this.startBuild('steel_wall'); break;
        case 'c': this.startBuild('cannon'); break;
        case 'r': this.rotateBuild(); break;
        case '+': case '=': this.zoom(1.2); break;
        case '-': this.zoom(1 / 1.2); break;
        case ' ': {
          if (e.target instanceof HTMLButtonElement) break;
          const unit = this.selectedUnits()[0] ?? this.building ?? this.sim.depot;
          this.centerOn(unit.x, unit.y);
          e.preventDefault();
          break;
        }
        case 'f1': case 'f2': case 'f3':
          if (this.debug) { this.debug(key); e.preventDefault(); }
          break;
      }
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.clearGestures());
  }
}
