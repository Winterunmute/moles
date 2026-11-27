import './style.css';
import { GameAudio } from './audio.js';
import { CampaignProgress, MISSIONS, MissionRun, type CampaignStorage, type Mission } from './campaign.js';
import { Hud, byId, button, element } from './hud.js';
import { InputController } from './input.js';
import { paintCover } from './render/cover.js';
import { Renderer } from './render/renderer.js';
import { buildSkirmishMission, type SkirmishOpponent, type SkirmishOptions, type SkirmishResources } from './skirmish.js';

const menu = byId('menu');
const game = byId('game');
const canvas = byId<HTMLCanvasElement>('app');
const minimap = byId<HTMLCanvasElement>('minimap');
const dialog = byId<HTMLDialogElement>('modal');
const audio = new GameAudio();
const hud = new Hud();
const debug = new URLSearchParams(location.search).has('debug');
let storage: CampaignStorage | undefined;
try { storage = localStorage; } catch { /* Browser storage can be disabled. */ }
const progression = new CampaignProgress(storage);

let run: MissionRun | undefined;
let renderer: Renderer | undefined;
let input: InputController | undefined;
let missionIndex = 0;
let modalKind = '';
let accumulator = 0;
let lastTime = performance.now();
let hudTime = -Infinity;
let digTime = 0;
let fpsTime = 0;
let frames = 0;
const tick = 1 / 60;

function modal(kind: string, tag: string, title: string, content: HTMLElement[], actions: HTMLButtonElement[]): void {
  modalKind = kind;
  input?.setEnabled(false);
  const heading = element('h2', '', title);
  heading.id = 'modal-title';
  const controls = element('div', 'buttons');
  controls.append(...actions);
  dialog.replaceChildren(element('div', 'eyebrow', tag), heading, ...content, controls);
  if (!dialog.open) dialog.showModal();
  actions[0]?.focus();
}

function dismiss(): void {
  modalKind = '';
  if (dialog.open) dialog.close();
  input?.setEnabled(!game.hidden && run?.state === 'playing');
}

function refreshMenu(): void {
  byId('campaign-status').textContent = `${progression.completed} of ${MISSIONS.length} cleared`;
  byId('play').textContent = progression.completed === 0 ? 'Start campaign'
    : progression.completed === MISSIONS.length ? 'Replay campaign' : 'Continue campaign';
  byId('missions').replaceChildren(...MISSIONS.map((mission, index) => {
    const card = button('', () => briefing(index), 'mission-card');
    const cleared = index < progression.completed, locked = !progression.unlocked(index);
    card.disabled = locked;
    card.dataset.state = cleared ? 'cleared' : locked ? 'locked' : 'next';
    card.append(element('span', '', `0${index + 1}`), element('strong', '', mission.name),
      element('small', '', cleared ? 'Mission cleared' : locked ? 'Locked' : mission.sector));
    return card;
  }));
}

function showMenu(): void {
  run = undefined;
  renderer = undefined;
  missionIndex = -1;
  game.hidden = true;
  menu.hidden = false;
  dismiss();
  refreshMenu();
  byId('play').focus();
}

function briefing(index: number): void {
  if (!progression.unlocked(index)) return;
  const mission = MISSIONS[index];
  const body = element('p', '', mission.briefing);
  modal('briefing', `Mission 0${index + 1} / ${mission.sector}`, mission.name, [body], [
    button('Enter the tunnels', () => startMission(index), 'primary'),
    button('Campaign menu', showMenu),
  ]);
}

function setupSelect(id: string, labelText: string, options: readonly (readonly [string, string])[]): { rows: HTMLElement[]; control: HTMLSelectElement } {
  const label = element('label', undefined, labelText);
  label.htmlFor = id;
  const control = element('select');
  control.id = id;
  for (const [value, text] of options) {
    const option = element('option', undefined, text);
    option.value = value;
    control.append(option);
  }
  return { rows: [label, control], control };
}

function skirmishSetup(): void {
  const opponent = setupSelect('skirmish-opponent', 'Opponent', [['none', 'None · peaceful sandbox'], ['ai', 'One AI colony']]);
  const resources = setupSelect('skirmish-resources', 'Starting resources', [
    ['standard', 'Standard'], ['generous', 'Generous'], ['sandbox', 'Sandbox'],
  ]);
  const seedLabel = element('label', undefined, 'Map seed');
  seedLabel.htmlFor = 'skirmish-seed';
  const seedInput = element('input');
  seedInput.id = 'skirmish-seed';
  seedInput.type = 'text';
  seedInput.inputMode = 'numeric';
  seedInput.placeholder = 'Random';
  const setup = element('div', 'setup');
  setup.append(...opponent.rows, ...resources.rows, seedLabel, seedInput);
  modal('setup', 'Skirmish', 'Set up a skirmish', [
    setup,
    element('p', '', 'All implemented technology is unlocked. Costs, production times and ammunition use still apply. Reuse a seed to reproduce the same cavern.'),
  ], [
    button('Deploy', () => {
      const value = seedInput.value.trim();
      const parsed = value ? Number(value) : undefined;
      startSkirmish({
        opponent: opponent.control.value as SkirmishOpponent,
        resources: resources.control.value as SkirmishResources,
        seed: parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined,
      });
    }, 'primary'),
    button('Back', showMenu),
  ]);
}

function resize(): void {
  if (game.hidden) return;
  const field = byId('field');
  const width = field.clientWidth, height = field.clientHeight;
  if (width > 0 && height > 0 && (canvas.width !== width || canvas.height !== height)) {
    canvas.width = width;
    canvas.height = height;
    input?.fitCamera();
  }
}

function launch(mission: Mission): void {
  run = new MissionRun(mission);
  renderer = new Renderer(run.world, run.sim, canvas);
  const nextRenderer = renderer;
  if (debug) nextRenderer.showFps = true;
  menu.hidden = true;
  game.hidden = false;
  resize();
  input ??= new InputController(canvas, run.sim, mission.boundary, mission.unlocks,
    sound => audio.play(sound), help, debug ? key => {
      if (!renderer || !run) return;
      if (key === 'f1') renderer.showNav = !renderer.showNav;
      if (key === 'f2') renderer.showColliders = !renderer.showColliders;
      if (key === 'f3') { renderer.revealAll = !renderer.revealAll; run.world.chunkDirty.fill(1); }
    } : undefined);
  input.reset(run.sim, mission.boundary, mission.unlocks);
  const [x0, y0, x1, y1] = mission.boundary;
  minimap.height = Math.round(minimap.width * (y1 - y0) / (x1 - x0));
  byId('sector').textContent = mission.sector;
  byId('mission-name').textContent = mission.name;
  accumulator = 0;
  hudTime = -Infinity;
  digTime = 0;
  hud.reset();
  dismiss();
  hud.refresh(run, input, performance.now());
}

function startMission(index: number): void {
  if (!progression.unlocked(index)) return;
  missionIndex = index;
  launch(MISSIONS[index]);
}

function startSkirmish(options: SkirmishOptions): void {
  missionIndex = -1;
  launch(buildSkirmishMission(options));
}

function isCampaignRun(): boolean {
  return !!run && run.mission.mode !== 'skirmish';
}

function menuLabel(): string {
  return isCampaignRun() ? 'Campaign menu' : 'Main menu';
}

function pause(): void {
  if (!run || run.state !== 'playing') return;
  modal('pause', run.mission.sector, 'Game paused', [], [
    button('Resume', dismiss, 'primary'),
    button(isCampaignRun() ? 'Restart mission' : 'Restart skirmish', () => { if (run) launch(run.mission); }),
    button(menuLabel(), showMenu),
  ]);
}

function leaveGame(): void {
  if (!run || run.state !== 'playing') return;
  modal('leave', run.mission.sector, `Return to the ${menuLabel().toLowerCase()}?`, [
    element('p', '', 'Your progress in this match will be lost.'),
  ], [button('Keep playing', dismiss, 'primary'), button('Leave game', showMenu)]);
}

function help(): void {
  const controls = element('dl', 'controls');
  const rows = [
    ['Left-click / drag', 'Select a unit, building or group'],
    ['Shift + select', 'Add or remove units from selection'],
    ['Right-click', 'Move, advance, dig, return cargo, attack, or set a rally point in context'],
    ['Rally point', 'Select a Colony HQ or Barracks, then right-click or use Set Rally Point.'],
    ['WASD / arrows', 'Pan the camera. Middle-drag also works.'],
    ['Wheel / + / −', 'Zoom. Click the survey map to pan.'],
    ['Space', 'Center on the selection or headquarters'],
    ['Ctrl + 1–9 / 1–9', 'Save and recall a control group'],
    ['X / Esc', 'Stop current orders / cancel targeting, cancel placement or go back'],
    ['F / R / C / E', 'Steel wall / rotate wall / cannon / throw charge'],
  ];
  for (const [key, action] of rows) controls.append(element('dt', '', key), element('dd', '', action));
  const sound = element('div', 'sound-settings');
  const mute = element('input');
  mute.type = 'checkbox'; mute.checked = audio.muted;
  mute.addEventListener('change', () => audio.setMuted(mute.checked));
  const muteLabel = element('label');
  muteLabel.append(mute, 'Mute sound');
  sound.append(muteLabel);
  for (const [label, key] of [['Game effects', 'gameVolume'], ['Interface sounds', 'interfaceVolume']] as const) {
    const slider = element('input');
    slider.type = 'range'; slider.min = '0'; slider.max = '1'; slider.step = '.05';
    slider.value = String(audio[key]);
    slider.addEventListener('input', () => { audio[key] = Number(slider.value); audio.play(key === 'gameVolume' ? 'deposit' : 'select'); });
    const row = element('label', '', label);
    row.append(slider);
    sound.append(row);
  }
  modal('help', 'Field manual', 'Controls and sound', [controls, sound], [button('Back', dismiss, 'primary')]);
}

function result(): void {
  if (!run) return;
  const { state, mission } = run;
  const won = state === 'victory';
  const campaign = mission.mode !== 'skirmish';
  if (won && campaign) progression.finish(missionIndex);
  const final = campaign && won && missionIndex === MISSIONS.length - 1;
  const content = element('p', '', won
    ? campaign ? mission.debrief : 'The Redclaw headquarters has fallen. The cavern is yours.'
    : 'The Lamplight headquarters was destroyed. Keep your diggers producing ore and position rifles where they can fire down open tunnels.');
  const replayLabel = campaign ? won ? 'Replay mission' : 'Retry mission' : 'Play again';
  const actions = [button(replayLabel, () => { if (run) launch(run.mission); }, won ? undefined : 'primary')];
  if (won && campaign && !final) actions.unshift(button('Next mission', () => briefing(missionIndex + 1), 'primary'));
  if (won && !campaign) actions.unshift(button('New skirmish', skirmishSetup, 'primary'));
  actions.push(button(campaign ? 'Campaign menu' : 'Main menu', showMenu, final || (!campaign && won) ? 'primary' : undefined));
  const title = campaign
    ? final ? 'Campaign complete' : won ? 'Mission accomplished' : 'Mission failed'
    : won ? 'Skirmish victory' : 'Skirmish defeated';
  modal('result', mission.sector, title, [content], actions);
  audio.play(won ? 'victory' : 'defeat');
}

dialog.addEventListener('cancel', e => {
  e.preventDefault();
  if (modalKind === 'help' || modalKind === 'pause' || modalKind === 'leave') dismiss();
  else if (modalKind === 'briefing' || modalKind === 'setup' || modalKind === 'result') showMenu();
});
document.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
document.addEventListener('keydown', () => audio.unlock(), { capture: true });
byId('play').addEventListener('click', () => briefing(progression.completed === MISSIONS.length ? 0 : progression.completed));
byId('skirmish').addEventListener('click', skirmishSetup);
byId('menu-help').addEventListener('click', help);
byId('game-help').addEventListener('click', help);
byId('pause').addEventListener('click', pause);
byId('game-menu').addEventListener('click', leaveGame);
byId('focus-hq').addEventListener('click', () => input?.focusHQ());
byId('zoom-in').addEventListener('click', () => input?.zoom(1.2));
byId('zoom-out').addEventListener('click', () => input?.zoom(1 / 1.2));
function useMinimap(e: PointerEvent): void {
  if (!run || !input?.enabled) return;
  const rect = minimap.getBoundingClientRect();
  const [x0, y0, x1, y1] = run.mission.boundary;
  input.centerOn(x0 + (e.clientX - rect.left) / rect.width * (x1 - x0), y0 + (e.clientY - rect.top) / rect.height * (y1 - y0));
}
minimap.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  minimap.setPointerCapture(e.pointerId);
  useMinimap(e);
});
minimap.addEventListener('pointermove', e => { if (minimap.hasPointerCapture(e.pointerId)) useMinimap(e); });
minimap.addEventListener('contextmenu', e => e.preventDefault());
new ResizeObserver(resize).observe(byId('field'));
paintCover(byId<HTMLCanvasElement>('cover'));
refreshMenu();

function frame(now: number): void {
  const elapsed = Math.min(.1, (now - lastTime) / 1000);
  lastTime = now;
  if (run && renderer && input && !game.hidden) {
    if (!dialog.open && run.state === 'playing') {
      accumulator = Math.min(tick * 5, accumulator + elapsed);
      while (accumulator >= tick) {
        run.update(tick);
        accumulator -= tick;
      }
      input.update(elapsed);
      for (const event of run.sim.events) {
        if (event.type === 'message') hud.notify(event.text, now);
        if (event.cue) audio.play(event.cue);
      }
      run.sim.events.length = 0;
      if (run.elapsed >= digTime) {
        if (input.selectedUnits().some(unit => unit.order.type === 'dig')) audio.play('dig');
        digTime = run.elapsed + .55;
      }
      if (run.state !== 'playing') result();
    } else accumulator = 0;

    if (debug) {
      frames++;
      fpsTime += elapsed;
      if (fpsTime >= .5) { renderer.fps = Math.round(frames / fpsTime); fpsTime = frames = 0; }
    }
    const marker = run.mission.mode !== 'skirmish' && run.sim.colonies.player.deposited < 30
      ? run.mission.hint : undefined;
    renderer.refreshTerrain();
    renderer.render(input.camera, input.selection, input.box, now / 1000, input.orderPulses, input.getBuildPlacement(), input.selectedStructure, marker);
    if (now - hudTime >= 65) {
      hud.refresh(run, input, now);
      renderer.drawMinimap(minimap, input.camera, run.mission.boundary, input.selection);
      hudTime = now;
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

