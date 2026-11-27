/**
 * Renderer — Canvas2D.
 *
 * Terrain: an offscreen 640x360 canvas holds the whole world at texel
 * resolution. Dirty 32x32 chunks are redrawn into an ImageData buffer and
 * blitted with putImageData. Fog is baked INTO this bitmap: unseen texels
 * render near-black regardless of material (dirt IS the fog of war), seen
 * air renders as cave interior. The main canvas blits a camera window of
 * the terrain canvas scaled by zoom, then draws units/effects on top in
 * the same world transform, then HUD in screen space.
 */

import { Mat, CHARGE, ECONOMY, WEAPONS } from '../data/defs.js';
import { World, CHUNKS_X, CHUNKS_Y, CHUNK_PX, TEX_W, TEX_H, NAV_X, NAV_Y, NAV_CELL } from '../terrain/world.js';
import { Sim } from '../sim/sim.js';
import { Unit } from '../sim/unit.js';
import { OrderPulse } from '../input.js';
import { clawDirection } from './sprite.js';
import { STRUCTURES, StructureKind, PlacementCheck, Structure, isUnitProducer } from '../sim/structure.js';

export type BuildPreview = PlacementCheck & { cx: number; cy: number; horizontal: boolean; kind: StructureKind };

// Rich subterranean material palettes
const DIRT_PAL: Array<[number, number, number]> = [
  [107, 74, 47],  // base warm earth
  [92, 63, 39],   // dark loam
  [122, 86, 56],  // soft clay highlight
  [78, 54, 34],   // deep sediment
];
const STONE_PAL: Array<[number, number, number]> = [
  [93, 100, 112], // base slate
  [76, 82, 93],   // dark slate
  [112, 120, 134],// light quartz vein
  [135, 144, 160],// sparkling quartz fleck
];
const MINERAL_PAL: Array<[number, number, number]> = [
  [46, 150, 99],  // deep emerald
  [63, 191, 127], // vibrant jade
  [110, 231, 183],// crystalline mint
  [198, 252, 225],// glittering gem glint
];
const BEDROCK_PAL: Array<[number, number, number]> = [
  [35, 32, 40],   // obsidian basalt
  [27, 24, 32],   // dark mantle
  [44, 39, 51],   // purple crust
  [20, 18, 24],   // deep abyss
];
const STEEL_PAL: Array<[number, number, number]> = [
  [131, 144, 168], // plated steel
  [100, 111, 133], // shadowed plate
  [158, 171, 194], // polished rivet row
  [116, 128, 151], // scuffed alloy
];
const FOG_PAL: Array<[number, number, number]> = [
  [11, 10, 16],
  [16, 14, 22],
  [8, 7, 12],
];
const CAVE_PAL: Array<[number, number, number]> = [
  [36, 28, 34],
  [44, 34, 42],
  [30, 23, 28],
];
const CAVE_WALL_SHADOW: [number, number, number] = [22, 17, 21];

function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface Camera { x: number; y: number; zoom: number; }

export class Renderer {
  terrainCanvas: HTMLCanvasElement;
  private tctx: CanvasRenderingContext2D;
  private img: ImageData;
  revealAll = false;   // debug cheat (F3)

  // debug toggles
  showNav = false;
  showColliders = false;
  showFps = false;
  private readonly reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private observations = new Map<number, boolean>();
  fps = 0;

  // visual polish timers & effects
  private lastTime = 0;
  private screenShake = 0;

  constructor(private world: World, private sim: Sim, private canvas: HTMLCanvasElement) {
    this.terrainCanvas = document.createElement('canvas');
    this.terrainCanvas.width = TEX_W; this.terrainCanvas.height = TEX_H;
    const c = this.terrainCanvas.getContext('2d');
    if (!c) throw new Error('no 2d context');
    this.tctx = c;
    this.img = this.tctx.createImageData(TEX_W, TEX_H);
  }

  /** Redraw dirty terrain chunks into the offscreen bitmap with Worms-style rim lighting & depth. */
  refreshTerrain(): void {
    const w = this.world;
    const reveal = this.revealAll;
    const data = this.img.data;
    const terrain = reveal ? w.tex : w.remembered;
    const damage = reveal ? w.damage : w.rememberedDamage;
    for (let cy = 0; cy < CHUNKS_Y; cy++) {
      for (let cx = 0; cx < CHUNKS_X; cx++) {
        const ci = cy * CHUNKS_X + cx;
        if (!w.chunkDirty[ci]) continue;
        w.chunkDirty[ci] = 0;
        for (let y = 0; y < CHUNK_PX; y++) {
          const wy = cy * CHUNK_PX + y;
          if (wy >= TEX_H) break;
          for (let x = 0; x < CHUNK_PX; x++) {
            const wx = cx * CHUNK_PX + x;
            const i = wy * TEX_W + wx;
            const m = terrain[i];
            const seen = reveal || w.seen[i] === 1;
            let col: [number, number, number];
            const h = hash2(wx, wy);

            if (!seen) {
              const fi = (h * FOG_PAL.length) | 0;
              col = FOG_PAL[fi];
            } else if (m === Mat.AIR) {
              // Ambient occlusion along solid cave walls
              const isWallAdjacent =
                (wx > 0 && terrain[i - 1] !== Mat.AIR) ||
                (wx < TEX_W - 1 && terrain[i + 1] !== Mat.AIR) ||
                (wy > 0 && terrain[i - TEX_W] !== Mat.AIR) ||
                (wy < TEX_H - 1 && terrain[i + TEX_W] !== Mat.AIR);
              if (isWallAdjacent && h < 0.72) {
                col = CAVE_WALL_SHADOW;
              } else {
                const ci2 = (h * CAVE_PAL.length) | 0;
                col = CAVE_PAL[ci2];
              }
            } else {
              let pal: Array<[number, number, number]>;
              if (m === Mat.DIRT) pal = DIRT_PAL;
              else if (m === Mat.STONE) pal = STONE_PAL;
              else if (m === Mat.MINERAL) pal = MINERAL_PAL;
              else if (m === Mat.STEEL) pal = STEEL_PAL;
              else pal = BEDROCK_PAL;

              const pi = (h * pal.length) | 0;
              const base = pal[pi];
              col = [base[0], base[1], base[2]];

              // Worms-style rim lighting: top ledge catches light, bottom overhang in shadow
              const isTopEdge = wy > 0 && terrain[i - TEX_W] === Mat.AIR;
              const isBottomEdge = wy < TEX_H - 1 && terrain[i + TEX_W] === Mat.AIR;
              if (isTopEdge) {
                col[0] = Math.min(255, col[0] + 28);
                col[1] = Math.min(255, col[1] + 28);
                col[2] = Math.min(255, col[2] + 28);
              } else if (isBottomEdge) {
                col[0] = Math.max(0, col[0] - 22);
                col[1] = Math.max(0, col[1] - 22);
                col[2] = Math.max(0, col[2] - 22);
              }

              // Steel scorch is baked into the terrain texture — accumulated
              // blast damage darkens the plate without any HP bar overlay.
              if (m === Mat.STEEL && damage[i] > 0) {
                const scorch = Math.min(0.55, damage[i] * 0.5);
                col[0] *= 1 - scorch; col[1] *= 1 - scorch; col[2] *= 1 - scorch;
              }
            }
            const o = i * 4;
            const light = !reveal && seen && w.observedAt[i] !== w.observation ? 0.74 : 1;
            data[o] = col[0] * light; data[o + 1] = col[1] * light; data[o + 2] = col[2] * light; data[o + 3] = 255;
          }
        }
        this.tctx.putImageData(this.img, 0, 0, cx * CHUNK_PX, cy * CHUNK_PX, CHUNK_PX, CHUNK_PX);
      }
    }
  }

  render(
    cam: Camera,
    sel: Set<number>,
    box: { x0: number; y0: number; x1: number; y1: number } | null,
    time: number,
    orderPulses?: OrderPulse[],
    buildPreview?: BuildPreview | null,
    selectedStructure?: number | null,
    marker?: readonly [number, number],
  ): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const W = this.canvas.width, H = this.canvas.height;
    this.observations.clear();

    // Time delta & screen shake decay
    const dt = this.lastTime ? Math.min(0.05, Math.max(0.001, time - this.lastTime)) : 0.016;
    this.lastTime = time;

    // Check for fresh explosions to trigger tactile screen rumble
    for (const r of this.sim.rings) {
      if (!this.reduceMotion && r.maxR >= CHARGE.radius && r.life > r.maxLife - 0.05 &&
        this.observed(r.x, r.y) && r.x >= cam.x && r.x <= cam.x + W / cam.zoom && r.y >= cam.y && r.y <= cam.y + H / cam.zoom) {
        this.screenShake = 3.5;
      }
    }
    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - dt * 12);
    }
    const shakeX = this.screenShake > 0 ? (Math.sin(time * 62) + Math.cos(time * 83)) * this.screenShake * 0.4 : 0;
    const shakeY = this.screenShake > 0 ? (Math.cos(time * 73) + Math.sin(time * 91)) * this.screenShake * 0.4 : 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#07060a';
    ctx.fillRect(0, 0, W, H);

    // ---------- world layer ----------
    const z = cam.zoom;
    ctx.imageSmoothingEnabled = false;
    const effCamX = cam.x + shakeX;
    const effCamY = cam.y + shakeY;
    ctx.setTransform(z, 0, 0, z, -effCamX * z, -effCamY * z);
    ctx.drawImage(this.terrainCanvas, 0, 0);

    // Atmospheric subterranean lighting & cavern motes pass
    this.drawSubterraneanLighting(ctx, time);

    // Waypoint paths and order target markers for selected units
    this.drawTacticalWaypoints(ctx, sel, time);

    if (marker) this.drawOrderPulses(ctx, [{ x: marker[0], y: marker[1], type: 'deposit', life: 0.34 + Math.sin(time * 2) * 0.12, maxLife: 0.55 }], time);
    this.drawStructures(ctx, time, selectedStructure ?? null);
    this.drawRallyPoint(ctx, selectedStructure ?? null, time);
    if (buildPreview) this.drawPlacementGhost(ctx, buildPreview, time);
    for (const u of this.sim.units) {
      if (!u.dead && (u.faction === 'player' || this.observed(u.x, u.y))) this.drawUnit(ctx, u, sel.has(u.id), time);
    }
    this.drawCharges(ctx, time);
    this.drawProjectiles(ctx);
    this.drawMuzzleFlashes(ctx);
    this.drawEffects(ctx);
    if (orderPulses) this.drawOrderPulses(ctx, orderPulses, time);

    if (this.showNav) this.drawNavDebug(ctx);
    if (this.showColliders) this.drawColliderDebug(ctx, sel);

    // ---------- screen layer ----------
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // Selection box with glowing tactical styling
    if (box) {
      const x0 = box.x0, y0 = box.y0;
      const bx = Math.min(x0, box.x1), by = Math.min(y0, box.y1);
      const bw = Math.abs(box.x1 - x0), bh = Math.abs(box.y1 - y0);
      ctx.strokeStyle = '#8ee98e';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = 'rgba(142, 233, 142, 0.08)';
      ctx.fillRect(bx, by, bw, bh);
      // Corner accents on selection box
      const cLen = Math.min(6, Math.min(bw, bh) / 2);
      ctx.strokeStyle = '#bbf7bb';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx, by + cLen); ctx.lineTo(bx, by); ctx.lineTo(bx + cLen, by);
      ctx.moveTo(bx + bw - cLen, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + cLen);
      ctx.moveTo(bx, by + bh - cLen); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + cLen, by + bh);
      ctx.moveTo(bx + bw - cLen, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - cLen);
      ctx.stroke();
    }

    if (this.showFps) {
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.font = '10px monospace';
      ctx.fillText(`${this.fps} fps`, 10, H - 8);
    }
  }

  private observed(x: number, y: number): boolean {
    if (this.revealAll) return true;
    const index = Math.round(y) * TEX_W + Math.round(x);
    let visible = this.observations.get(index);
    if (visible === undefined) {
      visible = this.world.seen[index] === 1 && this.sim.visibleTo('player', x, y);
      this.observations.set(index, visible);
    }
    return visible;
  }

  /** Atmospheric subterranean lighting & cavern air motes. */
  private drawSubterraneanLighting(ctx: CanvasRenderingContext2D, time: number): void {
    ctx.save();
    // Depot beacon glow
    const d = this.sim.headquarters.player ?? this.sim.depot;
    const depGrad = ctx.createRadialGradient(d.x, d.y - 2, 2, d.x, d.y - 2, 38);
    depGrad.addColorStop(0, 'rgba(125, 255, 184, 0.22)');
    depGrad.addColorStop(0.5, 'rgba(63, 191, 127, 0.08)');
    depGrad.addColorStop(1, 'rgba(63, 191, 127, 0)');
    ctx.fillStyle = depGrad;
    ctx.beginPath(); ctx.arc(d.x, d.y - 2, 38, 0, Math.PI * 2); ctx.fill();

    // Mole headlamps & tactical lanterns
    for (const u of this.sim.units) {
      if (u.dead || (u.faction === 'rival' && !this.observed(u.x, u.y))) continue;
      const isDigger = u.def.kind === 'digger';
      if (isDigger) {
        // Warm miner's lantern ambient halo
        const halo = ctx.createRadialGradient(u.x, u.y, 1, u.x, u.y, 16);
        halo.addColorStop(0, 'rgba(255, 225, 150, 0.16)');
        halo.addColorStop(0.6, 'rgba(230, 160, 80, 0.05)');
        halo.addColorStop(1, 'rgba(230, 160, 80, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(u.x, u.y, 16, 0, Math.PI * 2); ctx.fill();

        // Forward flashlight beam in facing direction
        const dx = Math.cos(u.heading), dy = Math.sin(u.heading);
        const beamGrad = ctx.createRadialGradient(u.x + dx * 3, u.y + dy * 3, 2, u.x + dx * 18, u.y + dy * 18, 22);
        beamGrad.addColorStop(0, 'rgba(255, 245, 210, 0.22)');
        beamGrad.addColorStop(0.5, 'rgba(255, 220, 140, 0.08)');
        beamGrad.addColorStop(1, 'rgba(255, 220, 140, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(u.x + dx * 2.6, u.y + dy * 2.6);
        ctx.arc(u.x + dx * 2.6, u.y + dy * 2.6, 22, u.heading - 0.5, u.heading + 0.5);
        ctx.closePath();
        ctx.fill();
      } else {
        // Sapper tactical red lantern
        const halo = ctx.createRadialGradient(u.x, u.y, 1, u.x, u.y, 14);
        halo.addColorStop(0, 'rgba(255, 120, 100, 0.15)');
        halo.addColorStop(0.6, 'rgba(255, 70, 50, 0.05)');
        halo.addColorStop(1, 'rgba(255, 70, 50, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(u.x, u.y, 14, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Ticking charge danger glow
    for (const c of this.sim.charges) {
      if (!c.flying && this.observed(c.x, c.y)) {
        const t = 1 - c.fuse / CHARGE.fuse;
        const pulse = 0.5 + 0.5 * Math.sin(time * (10 + t * 30));
        const grad = ctx.createRadialGradient(c.x, c.y, 1, c.x, c.y, CHARGE.radius);
        grad.addColorStop(0, `rgba(255, 100, 50, ${0.2 + pulse * 0.25})`);
        grad.addColorStop(0.6, `rgba(255, 60, 30, ${0.08 + pulse * 0.1})`);
        grad.addColorStop(1, 'rgba(255, 60, 30, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(c.x, c.y, CHARGE.radius, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Detonation incandescent flash
    for (const r of this.sim.rings) {
      if (r.maxR >= CHARGE.radius && this.observed(r.x, r.y)) {
        const flashAlpha = Math.max(0, r.life / r.maxLife);
        const grad = ctx.createRadialGradient(r.x, r.y, 0, r.x, r.y, CHARGE.radius * 2);
        grad.addColorStop(0, `rgba(255, 255, 240, ${flashAlpha * 0.6})`);
        grad.addColorStop(0.3, `rgba(255, 180, 80, ${flashAlpha * 0.35})`);
        grad.addColorStop(1, 'rgba(255, 80, 30, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(r.x, r.y, CHARGE.radius * 2, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Ambient subterranean cave dust motes drifting in excavated cavern air
    for (let m = 0; m < 20; m++) {
      const mx = ((m * 43.7 + time * 3.5) % (TEX_W - 20)) + 10;
      const my = ((m * 31.3 + Math.sin(time * 0.7 + m * 1.5) * 8 + m * 17) % (TEX_H - 20)) + 10;
      const imx = Math.floor(mx), imy = Math.floor(my);
      if (this.world.matAt(imx, imy) === Mat.AIR && (this.revealAll || this.world.seen[imy * TEX_W + imx])) {
        const moteAlpha = 0.25 + 0.25 * Math.sin(time * 2.2 + m);
        ctx.fillStyle = `rgba(180, 240, 205, ${moteAlpha})`;
        ctx.fillRect(mx - 0.4, my - 0.4, 0.8, 0.8);
      }
    }
    ctx.restore();
  }

  /** Render tactical waypoint paths & target markers for selected units. */
  private drawTacticalWaypoints(ctx: CanvasRenderingContext2D, sel: Set<number>, time: number): void {
    for (const u of this.sim.units) {
      if (!sel.has(u.id)) continue;

      if (u.order.type === 'move' || u.order.type === 'deposit' || u.order.type === 'build') {
        const o = u.order as { path: Array<[number, number]>; wp: number };
        if (o.path && o.path.length > 0 && o.wp < o.path.length) {
          const isDeposit = u.order.type === 'deposit';
          const isBuild = u.order.type === 'build';
          ctx.strokeStyle = isBuild ? 'rgba(255, 209, 102, 0.75)' : isDeposit ? 'rgba(125, 255, 184, 0.75)' : 'rgba(142, 233, 142, 0.75)';
          ctx.lineWidth = 0.6;
          ctx.setLineDash([2, 2]);
          ctx.lineDashOffset = -time * 10;
          ctx.beginPath();
          ctx.moveTo(u.x, u.y);
          for (let p = o.wp; p < o.path.length; p++) {
            const [cx, cy] = o.path[p];
            ctx.lineTo(cx * NAV_CELL + NAV_CELL / 2, cy * NAV_CELL + NAV_CELL / 2);
          }
          ctx.stroke();
          ctx.setLineDash([]);

          // Waypoint destination reticle
          const lastCell = o.path[o.path.length - 1];
          const destX = lastCell[0] * NAV_CELL + NAV_CELL / 2;
          const destY = lastCell[1] * NAV_CELL + NAV_CELL / 2;
          ctx.strokeStyle = isBuild ? '#ffd166' : isDeposit ? '#7dffb8' : '#8ee98e';
          ctx.lineWidth = 0.5;
          ctx.beginPath();
          ctx.arc(destX, destY, 3 + Math.sin(time * 6) * 0.5, 0, Math.PI * 2);
          ctx.stroke();
          // Reticle ticks
          for (let a = 0; a < 4; a++) {
            const ang = a * (Math.PI / 2) + time * 2;
            ctx.beginPath();
            ctx.moveTo(destX + Math.cos(ang) * 2, destY + Math.sin(ang) * 2);
            ctx.lineTo(destX + Math.cos(ang) * 4.5, destY + Math.sin(ang) * 4.5);
            ctx.stroke();
          }
        }
      } else if (u.order.type === 'dig') {
        const o = u.order as { tx: number; ty: number };
        // Mining trajectory line
        ctx.strokeStyle = 'rgba(255, 209, 102, 0.45)';
        ctx.lineWidth = 0.5;
        ctx.setLineDash([1.5, 2]);
        ctx.lineDashOffset = -time * 8;
        ctx.beginPath();
        ctx.moveTo(u.x, u.y);
        ctx.lineTo(o.tx, o.ty);
        ctx.stroke();
        ctx.setLineDash([]);

        // Diamond dig reticle
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 0.6;
        const rad = 3.2 + Math.sin(time * 6) * 0.6;
        ctx.beginPath();
        ctx.moveTo(o.tx, o.ty - rad);
        ctx.lineTo(o.tx + rad, o.ty);
        ctx.lineTo(o.tx, o.ty + rad);
        ctx.lineTo(o.tx - rad, o.ty);
        ctx.closePath();
        ctx.stroke();
      }
    }
  }

  /** Rally markers are shown only for the selected unit-producing building. */
  private drawRallyPoint(ctx: CanvasRenderingContext2D, selectedId: number | null, time: number): void {
    const building = this.sim.structures.find(s => s.id === selectedId && !s.dead && s.faction === 'player'
      && isUnitProducer(s) && s.rally);
    if (!building?.rally) return;
    const { x, y } = building.rally;
    if (!this.world.inBounds(Math.round(x), Math.round(y))) return;
    if (!this.revealAll && this.world.seen[this.world.idx(Math.round(x), Math.round(y))] !== 1) return;

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.7)';
    ctx.lineWidth = 0.65;
    ctx.setLineDash([3, 2]);
    ctx.lineDashOffset = -time * 12;
    ctx.beginPath();
    ctx.moveTo(building.x, building.y);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 9);
    ctx.stroke();
    ctx.fillStyle = '#7dffb8';
    ctx.beginPath();
    ctx.moveTo(x, y - 9);
    ctx.lineTo(x + 7 + Math.sin(time * 4) * 1.1, y - 7);
    ctx.lineTo(x, y - 4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 255, 184, 0.8)';
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.arc(x, y, 3 + Math.sin(time * 5) * 0.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Render tactical order feedback pulses. */
  private drawOrderPulses(ctx: CanvasRenderingContext2D, pulses: OrderPulse[], time: number): void {
    for (const p of pulses) {
      const progress = 1 - p.life / p.maxLife;
      const alpha = Math.max(0, p.life / p.maxLife);
      const rad = 1 + progress * 7;
      let col = '#8ee98e';
      if (p.type === 'dig' || p.type === 'rally') col = '#ffd166';
      else if (p.type === 'deposit') col = '#7dffb8';
      else if (p.type === 'throw' || p.type === 'attack') col = '#ff8d78';

      ctx.save();
      ctx.strokeStyle = col;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      ctx.stroke();

      // Holographic corner ticks
      for (let i = 0; i < 4; i++) {
        const ang = i * (Math.PI / 2) + time * 3;
        ctx.beginPath();
        ctx.moveTo(p.x + Math.cos(ang) * (rad - 1), p.y + Math.sin(ang) * (rad - 1));
        ctx.lineTo(p.x + Math.cos(ang) * (rad + 2), p.y + Math.sin(ang) * (rad + 2));
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawDepot(ctx: CanvasRenderingContext2D, time: number, d: Structure): void {
    const enemy = d.faction === 'rival';
    ctx.save();
    ctx.translate(d.x, d.y);

    // 1. Cargo drop-off docking perimeter (radius 16 texels)
    ctx.strokeStyle = 'rgba(125, 255, 184, 0.35)';
    ctx.lineWidth = 0.45;
    ctx.setLineDash([2, 3]);
    ctx.lineDashOffset = -time * 3;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Docking chevrons pointing inward to hopper
    for (let a = 0; a < 4; a++) {
      const ang = a * (Math.PI / 2) + Math.PI / 4;
      const dist = 14.5;
      const cx = Math.cos(ang) * dist, cy = Math.sin(ang) * dist;
      ctx.fillStyle = 'rgba(125, 255, 184, 0.45)';
      ctx.beginPath();
      ctx.arc(cx, cy, 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Heavy industrial platform base
    ctx.fillStyle = '#2d2734';
    ctx.fillRect(-12, -7, 24, 14);
    // Platform top deck
    ctx.fillStyle = '#443c4e';
    ctx.fillRect(-12, -7, 24, 3.5);
    // Steel corner bolts
    ctx.fillStyle = '#786e84';
    for (const bx of [-10.5, 10.5]) {
      for (const by of [-5.5, 5.5]) {
        ctx.fillRect(bx - 0.5, by - 0.5, 1, 1);
      }
    }

    // 3. Hazard safety warning stripes on lower apron
    ctx.fillStyle = '#c9a227';
    for (let i = -11; i <= 9; i += 3.5) {
      ctx.fillRect(i, 4, 1.8, 2.5);
    }

    // 4. Center ore hopper / refinery crusher pit
    ctx.fillStyle = '#16131a';
    ctx.fillRect(-6, -4, 12, 7);
    ctx.strokeStyle = '#5a5066';
    ctx.lineWidth = 0.4;
    ctx.strokeRect(-6, -4, 12, 7);

    // Dynamic mineral pile inside hopper that visibly fills as minerals are banked!
    const fillRatio = Math.min(1, this.sim.colonies[d.faction].minerals / ECONOMY.objectiveMinerals);
    if (fillRatio > 0) {
      const oreH = 5 * fillRatio;
      ctx.fillStyle = '#3fbf7f';
      ctx.fillRect(-5, 2 - oreH, 10, oreH);
      // Glimmering crystal surface
      ctx.fillStyle = '#7dffb8';
      ctx.fillRect(-4, 2 - oreH, 8, 1);
      for (let g = 0; g < 3; g++) {
        if (fillRatio > g * 0.3) {
          ctx.fillStyle = '#c8ffdb';
          ctx.fillRect(-3 + g * 3, 2 - oreH + 0.4, 1.2, 0.8);
        }
      }
    }

    // 5. Comms & beacon mast
    ctx.strokeStyle = '#5a5066';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(0, -7); ctx.lineTo(0, -14);
    ctx.moveTo(-3, -7); ctx.lineTo(0, -11);
    ctx.moveTo(3, -7); ctx.lineTo(0, -11);
    ctx.stroke();

    // Beacon emitter
    const blink = 0.5 + 0.5 * Math.sin(time * 3);
    ctx.fillStyle = `rgba(125, 255, 184, ${0.4 + blink * 0.6})`;
    ctx.beginPath(); ctx.arc(0, -14, 1.4, 0, Math.PI * 2); ctx.fill();

    // Expanding radio transmission pulse
    const radioR = ((time * 7) % 14) + 2;
    const radioAlpha = Math.max(0, 1 - radioR / 16);
    ctx.strokeStyle = `rgba(125, 255, 184, ${radioAlpha * 0.4})`;
    ctx.lineWidth = 0.4;
    ctx.beginPath(); ctx.arc(0, -14, radioR, 0, Math.PI * 2); ctx.stroke();

    // Backlit depot signage
    ctx.fillStyle = '#7dffb8';
    ctx.font = 'bold 3.2px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = enemy ? '#ff8b81' : '#7dffb8';
    ctx.fillText(enemy ? 'REDCLAW HQ' : 'COLONY HQ', 0, 10.5);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  /**
   * Only scaffolding sites are entities now. A finished wall was stamped into
   * the terrain bitmap as Mat.STEEL, so it gets the same rim lighting, fog,
   * blast scarring and minimap treatment as any other material — no HP bar.
   */
  private drawCannon(ctx: CanvasRenderingContext2D, s: Structure, selected: boolean): void {
    const b = s.bounds();
    const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 8, 14, 0.5)';
    ctx.fillRect(b.x0 + 0.8, b.y0 + 1.2, w, h);
    // Concrete-and-steel emplacement base
    ctx.fillStyle = '#3f4654';
    ctx.fillRect(b.x0, b.y0, w, h);
    ctx.strokeStyle = '#20242d';
    ctx.lineWidth = 0.6;
    ctx.strokeRect(b.x0 + 0.3, b.y0 + 0.3, w - 0.6, h - 0.6);
    ctx.fillStyle = '#596474';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(b.x0 + 1 + i * 2.4, b.y0 + 1, 1, 1);
      ctx.fillRect(b.x0 + 1 + i * 2.4, b.y1 - 2, 1, 1);
    }
    // Turret ring + rotating barrel (recoil slides it back briefly)
    ctx.translate(s.x, s.y);
    ctx.fillStyle = '#232833';
    ctx.beginPath(); ctx.arc(0, 0, 3.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#7f8da5';
    ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.arc(0, 0, 3.6, 0, Math.PI * 2); ctx.stroke();
    ctx.rotate(s.aim);
    const recoil = s.fireCooldown > WEAPONS.cannon.interval - 0.18 ? -1.4 : 0;
    ctx.fillStyle = '#68768d';
    ctx.fillRect(recoil, -1.1, 7.2, 2.2);
    ctx.fillStyle = '#aab8cf';
    ctx.fillRect(recoil + 6.4, -1.3, 1.2, 2.6);
    ctx.fillStyle = '#20242d';
    ctx.fillRect(recoil + 7.4, -0.7, 0.6, 1.4);
    ctx.restore();

    if (selected) {
      ctx.strokeStyle = '#8ee98e';
      ctx.lineWidth = 0.5;
      ctx.setLineDash([1.8, 1.5]);
      ctx.strokeRect(b.x0 - 1, b.y0 - 1, w + 2, h + 2);
      ctx.setLineDash([]);
    }
    if (s.hp < s.maxHp) {
      const hpW = Math.max(w, 12);
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(s.x - hpW / 2, b.y0 - 3.4, hpW, 1.6);
      ctx.fillStyle = s.hp / s.maxHp > 0.4 ? '#7dffb8' : '#ff6b6b';
      ctx.fillRect(s.x - hpW / 2, b.y0 - 3.4, hpW * Math.max(0, s.hp / s.maxHp), 1);
    }
  }

  private drawStructures(ctx: CanvasRenderingContext2D, time: number, selected?: number | null): void {
    for (const s of this.sim.structures) {
      if (s.dead || (s.faction === 'rival' && !this.observed(s.x, s.y))) continue;
      const b = s.bounds();
      const w = b.x1 - b.x0 + 1;
      const h = b.y1 - b.y0 + 1;
      if (s.built) {
        if (s.def.weapon === 'cannon') this.drawCannon(ctx, s, false);
        else if (s.def.kind === 'hq') this.drawDepot(ctx, time, s);
        else this.drawFacility(ctx, s);
        const color = s.faction === 'player' ? '#84dbaa' : '#f27e72';
        ctx.fillStyle = color;
        ctx.fillRect(b.x0, b.y0, 2.5, 0.8);
        if (selected === s.id) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 0.5;
          ctx.strokeRect(b.x0 - 1, b.y0 - 1, w + 2, h + 2);
        }
        if (!s.def.weapon && (s.hp < s.maxHp || selected === s.id)) {
          ctx.fillStyle = '#181919';
          ctx.fillRect(b.x0, b.y1 + 3, w, 1.3);
          ctx.fillStyle = s.hp < s.maxHp * 0.4 ? '#e87d6b' : color;
          ctx.fillRect(b.x0, b.y1 + 3, w * Math.max(0, s.hp / s.maxHp), 1.3);
        }
        continue;
      }

      // Ground shadow
      ctx.fillStyle = 'rgba(10, 8, 14, 0.4)';
      ctx.fillRect(b.x0 + 0.5, b.y0 + 0.8, w, h);

      // Yellow-black hazard scaffolding cage
      ctx.fillStyle = 'rgba(25, 22, 30, 0.85)';
      ctx.fillRect(b.x0, b.y0, w, h);

      // Diagonal struts
      ctx.strokeStyle = '#c9a227';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      if (s.horizontal) {
        for (let seg = 0; seg < w / 5; seg++) {
          const sx0 = b.x0 + seg * 5, sx1 = sx0 + 5;
          ctx.moveTo(sx0, b.y0); ctx.lineTo(sx1, b.y1);
          ctx.moveTo(sx0, b.y1); ctx.lineTo(sx1, b.y0);
        }
      } else {
        for (let seg = 0; seg < h / 5; seg++) {
          const sy0 = b.y0 + seg * 5, sy1 = sy0 + 5;
          ctx.moveTo(b.x0, sy0); ctx.lineTo(b.x1, sy1);
          ctx.moveTo(b.x1, sy0); ctx.lineTo(b.x0, sy1);
        }
      }
      ctx.stroke();

      // Outer border + corner mounting plates
      ctx.strokeStyle = '#5a5266';
      ctx.lineWidth = 0.5;
      ctx.strokeRect(b.x0 + 0.25, b.y0 + 0.25, w - 0.5, h - 0.5);
      ctx.fillStyle = '#8a8296';
      ctx.fillRect(b.x0, b.y0, 1.2, 1.2);
      ctx.fillRect(b.x1 - 0.2, b.y0, 1.2, 1.2);
      ctx.fillRect(b.x0, b.y1 - 0.2, 1.2, 1.2);
      ctx.fillRect(b.x1 - 0.2, b.y1 - 0.2, 1.2, 1.2);

      // Construction progress fill + floating bar
      const prog = Math.min(1, Math.max(0, s.progress));
      if (prog > 0) {
        ctx.fillStyle = 'rgba(125, 255, 184, 0.35)';
        if (s.horizontal) ctx.fillRect(b.x0, b.y0, w * prog, h);
        else ctx.fillRect(b.x0, b.y1 - h * prog, w, h * prog);
      }
      const barW = Math.max(w, 14);
      const barX = s.x - barW / 2;
      const barY = b.y0 - 3.8;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.fillRect(barX - 0.5, barY - 0.5, barW + 1, 2);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(barX, barY, barW * prog, 1);
      ctx.font = 'bold 2.4px monospace';
      ctx.fillStyle = '#fff4ce';
      ctx.textAlign = 'center';
      ctx.fillText(`SITE ${Math.round(prog * 100)}%`, s.x, barY - 1);
      ctx.textAlign = 'left';
    }
  }

  private drawFacility(ctx: CanvasRenderingContext2D, s: Structure): void {
    const { x0, y0, x1, y1 } = s.bounds();
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const workshop = s.def.kind === 'workshop';
    const paint = s.faction === 'rival' ? '#b26455' : '#72ac8c';
    ctx.fillStyle = '#151a1a';
    ctx.fillRect(x0 + 0.8, y0 + 1.2, w, h);
    ctx.fillStyle = '#3b4846';
    ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = '#57645f';
    ctx.fillRect(x0 + 1, y0 + 1, w - 2, h - 3);
    ctx.fillStyle = paint;
    ctx.fillRect(x0 + 1, y0 + 1, w - 2, 1.1);
    ctx.fillStyle = '#293333';
    if (workshop) {
      for (let i = 0; i < 3; i++) {
        ctx.fillRect(x0 + 2 + i * 4, y0 + 3, 3, 4);
        ctx.fillStyle = '#cba36a';
        ctx.fillRect(x0 + 2.5 + i * 4, y0 + 4, 2, 0.8);
        ctx.fillStyle = '#293333';
      }
    } else {
      ctx.fillRect(x0 + 3, y0 + 3, w - 6, 4);
      ctx.fillStyle = '#93917e';
      for (let i = 0; i < 3; i++) ctx.fillRect(x0 + 4, y0 + 3.6 + i, w - 8, 0.35);
    }
    ctx.fillStyle = '#e7dcc6';
    ctx.font = 'bold 2.4px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(workshop ? 'AMMO' : 'BARRACKS', s.x, y1 - 0.1);
    ctx.textAlign = 'left';
  }

  private drawPlacementGhost(ctx: CanvasRenderingContext2D, preview: BuildPreview, time: number): void {
    const b = { x0: preview.x0, y0: preview.y0, x1: preview.x1, y1: preview.y1 };
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;

    ctx.save();
    if (preview.ok) {
      // VALID GHOST: Glowing green holographic preview
      ctx.fillStyle = 'rgba(125, 255, 184, 0.22)';
      ctx.fillRect(b.x0, b.y0, w, h);

      // Animated marching dashed outline
      ctx.strokeStyle = '#7dffb8';
      ctx.lineWidth = 0.55;
      ctx.setLineDash([2, 1.5]);
      ctx.lineDashOffset = -time * 8;
      ctx.strokeRect(b.x0 + 0.25, b.y0 + 0.25, w - 0.5, h - 0.5);
      ctx.setLineDash([]);

      // Section dividers every 5 texels
      ctx.strokeStyle = 'rgba(125, 255, 184, 0.5)';
      ctx.lineWidth = 0.4;
      if (preview.horizontal) {
        for (let p = 1; p < 3; p++) {
          const sx = b.x0 + p * 5;
          ctx.beginPath(); ctx.moveTo(sx, b.y0); ctx.lineTo(sx, b.y1); ctx.stroke();
        }
      } else {
        for (let p = 1; p < 3; p++) {
          const sy = b.y0 + p * 5;
          ctx.beginPath(); ctx.moveTo(b.x0, sy); ctx.lineTo(b.x1, sy); ctx.stroke();
        }
      }

      // Snapped tactical corner brackets
      const bl = 1.6;
      ctx.strokeStyle = '#c8ffdb';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(b.x0 - 0.5, b.y0 + bl); ctx.lineTo(b.x0 - 0.5, b.y0 - 0.5); ctx.lineTo(b.x0 + bl, b.y0 - 0.5);
      ctx.moveTo(b.x1 + 0.5 - bl, b.y0 - 0.5); ctx.lineTo(b.x1 + 0.5, b.y0 - 0.5); ctx.lineTo(b.x1 + 0.5, b.y0 + bl);
      ctx.moveTo(b.x0 - 0.5, b.y1 + 0.5 - bl); ctx.lineTo(b.x0 - 0.5, b.y1 + 0.5); ctx.lineTo(b.x0 + bl, b.y1 + 0.5);
      ctx.moveTo(b.x1 + 0.5 - bl, b.y1 + 0.5); ctx.lineTo(b.x1 + 0.5, b.y1 + 0.5); ctx.lineTo(b.x1 + 0.5, b.y1 + 0.5 - bl);
      ctx.stroke();

      // Floating instruction pill above ghost
      const def = STRUCTURES[preview.kind];
      const tagText = `${def.name.toUpperCase()}  ◆ ${def.cost}`;
      const subText = '[L-CLICK] PLACE · [TAB/R] ROTATE';
      ctx.font = 'bold 2.4px monospace';
      const tw = Math.max(ctx.measureText(subText).width, ctx.measureText(tagText).width) + 4;
      const tagX = preview.cx - tw / 2;
      const tagY = b.y0 - 6.5;

      ctx.fillStyle = 'rgba(10, 14, 12, 0.88)';
      ctx.fillRect(tagX, tagY, tw, 5.2);
      ctx.strokeStyle = '#7dffb8';
      ctx.lineWidth = 0.4;
      ctx.strokeRect(tagX, tagY, tw, 5.2);

      ctx.fillStyle = '#7dffb8';
      ctx.textAlign = 'center';
      ctx.fillText(tagText, preview.cx, tagY + 2.3);
      ctx.font = '2px monospace';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.fillText(subText, preview.cx, tagY + 4.3);
      ctx.textAlign = 'left';
    } else {
      // INVALID GHOST: Pulsing red warning preview
      const warnPulse = 0.5 + 0.5 * Math.sin(time * 8);
      ctx.fillStyle = `rgba(255, 80, 80, ${0.28 + warnPulse * 0.15})`;
      ctx.fillRect(b.x0, b.y0, w, h);

      ctx.strokeStyle = '#ff6b6b';
      ctx.lineWidth = 0.55;
      ctx.setLineDash([2, 1.5]);
      ctx.strokeRect(b.x0 + 0.25, b.y0 + 0.25, w - 0.5, h - 0.5);
      ctx.setLineDash([]);

      // Red diagonal strike-through
      ctx.strokeStyle = 'rgba(255, 107, 107, 0.65)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1);
      ctx.moveTo(b.x0, b.y1); ctx.lineTo(b.x1, b.y0);
      ctx.stroke();

      // Floating warning tooltip above invalid preview
      const reasonText = `⚠ ${preview.reason.toUpperCase()}`;
      ctx.font = 'bold 2.3px monospace';
      const tw = ctx.measureText(reasonText).width + 4;
      const tagX = preview.cx - tw / 2;
      const tagY = b.y0 - 5.2;

      ctx.fillStyle = 'rgba(24, 10, 12, 0.92)';
      ctx.fillRect(tagX, tagY, tw, 4);
      ctx.strokeStyle = '#ff6b6b';
      ctx.lineWidth = 0.4;
      ctx.strokeRect(tagX, tagY, tw, 4);

      ctx.fillStyle = '#ff9999';
      ctx.textAlign = 'center';
      ctx.fillText(reasonText, preview.cx, tagY + 2.8);
      ctx.textAlign = 'left';
    }
    ctx.restore();
  }

  private drawUnit(ctx: CanvasRenderingContext2D, u: Unit, selected: boolean, time: number): void {
    ctx.save();
    ctx.translate(u.x, u.y);
    const bob = Math.sin(time * 6 + u.id) * 0.3;
    ctx.translate(0, bob);
    const isDigger = u.def.kind === 'digger';
    const isRifle = u.def.kind === 'rifle';
    const f = u.facing;
    const rotation = u.heading - (f < 0 ? Math.PI : 0);
    ctx.rotate(rotation);
    const digging = u.order.type === 'dig';
    const building = u.order.type === 'build';
    const isWalking = u.order.type === 'move' || u.order.type === 'deposit' ||
      (building && (u.order as { path: Array<[number, number]>; wp: number }).path &&
       (u.order as { path: Array<[number, number]>; wp: number }).wp < (u.order as { path: Array<[number, number]>; wp: number }).path.length);
    const moving = digging || isWalking;

    // --- ground shadow under mole
    ctx.fillStyle = 'rgba(10, 8, 14, 0.4)';
    ctx.beginPath();
    ctx.ellipse(0, 1.8, 3.6, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // --- tail: short pink stub straight back along the body axis
    const tailWig = moving ? Math.sin(time * 9 + u.id) * 0.35 : 0;
    ctx.strokeStyle = '#d99a94';
    ctx.lineWidth = 0.45;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-f * 3.1, 0);
    ctx.lineTo(-f * 4.35, tailWig);
    ctx.stroke();

    // --- limbs: TOP-DOWN X arrangement
    // Geometry verified by tests/sprite.test.ts: paws at (2.5, ±2.8) and (-2.15, ±2.6)
    const gait = moving ? Math.sin(time * 16 + u.id * 1.7) * 0.35 : 0;
    const claw = digging ? Math.sin(u.digAnim * Math.PI * 2) * 0.75 : 0;
    // front paws (larger, clawed) — NE ↗ and SE ↘
    const fu = { x: 2.5 + claw + gait, y: -2.8 };
    const fl = { x: 2.5 - claw - gait, y: 2.8 };
    // rear paws (smaller, simpler) — NW ↖ and SW ↙
    const ru = { x: -2.15 - gait, y: -2.6 };
    const rl = { x: -2.15 + gait, y: 2.6 };

    // hind legs (under the body)
    ctx.strokeStyle = isDigger ? '#b5794a' : isRifle ? '#a86f48' : '#b55555';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(-f * 1.6, -0.8); ctx.lineTo(f * ru.x, ru.y);    // hip → NW
    ctx.moveTo(-f * 1.6, 0.8); ctx.lineTo(f * rl.x, rl.y);     // hip → SW
    ctx.stroke();

    // --- body: rounded plump mole form (ellipse rx=3.4, ry=1.9 per tests)
    ctx.fillStyle = isDigger ? '#d98a4f' : isRifle ? '#cf9464' : '#d95f5f';
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.4, 1.9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dorsal spine fur sheen (subtle top highlight)
    ctx.fillStyle = isDigger ? 'rgba(255, 200, 150, 0.25)' : 'rgba(255, 170, 170, 0.25)';
    ctx.beginPath();
    ctx.ellipse(0, -0.5, 2.8, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();

    // Underbelly shadow
    ctx.fillStyle = isDigger ? 'rgba(120, 60, 25, 0.22)' : 'rgba(120, 35, 35, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 0.8, 2.9, 0.9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cargo ore rucksack & belly tint (digger)
    if (isDigger) {
      // Rugged brown canvas pack on back
      ctx.fillStyle = '#6e472a';
      ctx.fillRect(-f * 1.2 - 1.2, -1.2, 2.4, 2.4);
      ctx.strokeStyle = '#4e311b';
      ctx.lineWidth = 0.3;
      ctx.strokeRect(-f * 1.2 - 1.2, -1.2, 2.4, 2.4);

      if (u.cargo > 0) {
        const fill = u.cargo / u.def.cargoCapacity;
        // Belly emerald glow
        ctx.fillStyle = `rgba(125, 255, 184, ${0.25 + fill * 0.55})`;
        ctx.beginPath();
        ctx.ellipse(0, 0.6, 2.6 * Math.max(0.2, fill), 1.1, 0, 0, Math.PI * 2);
        ctx.fill();

        // Visible sparkling emerald crystals protruding from the pack
        const gems = Math.min(4, Math.ceil(fill * 4));
        ctx.fillStyle = '#7dffb8';
        for (let g = 0; g < gems; g++) {
          const gx = -f * 1.2 + (g - 1.5) * 0.6;
          const gy = -1.4 - (g % 2) * 0.5;
          ctx.beginPath();
          ctx.moveTo(gx, gy - 0.7);
          ctx.lineTo(gx + 0.4, gy);
          ctx.lineTo(gx, gy + 0.5);
          ctx.lineTo(gx - 0.4, gy);
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (isRifle) {
      // Rifle mole: olive ammo bandolier across the back
      ctx.fillStyle = u.faction === 'rival' ? '#873d31' : '#5b6b3a';
      ctx.fillRect(-f * 1.0 - 1.2, -1.1, 2.4, 2.2);
      ctx.strokeStyle = '#c9a227';
      ctx.lineWidth = 0.25;
      for (let b = -1; b <= 1; b++) {
        ctx.beginPath();
        ctx.moveTo(-f * 1.0 + b * 0.6, -1.1);
        ctx.lineTo(-f * 1.0 + b * 0.6 - f * 0.5, 1.1);
        ctx.stroke();
      }
    } else {
      // Sapper: strapped dynamite bundle on back
      ctx.fillStyle = '#a83226';
      ctx.fillRect(-f * 0.8 - 1.1, -0.9, 2.2, 1.8);
      ctx.fillStyle = '#d4a017'; // brass bands
      ctx.fillRect(-f * 0.8 - 0.7, -0.9, 0.4, 1.8);
      ctx.fillRect(-f * 0.8 + 0.3, -0.9, 0.4, 1.8);
      // Dark fuse stub
      ctx.strokeStyle = '#222';
      ctx.lineWidth = 0.3;
      ctx.beginPath();
      ctx.moveTo(-f * 0.8, -0.9); ctx.lineTo(-f * 0.8 - f * 0.5, -1.5);
      ctx.stroke();
    }

    // --- front legs (drawn on top of body)
    ctx.strokeStyle = isDigger ? '#b5794a' : isRifle ? '#a86f48' : '#b55555';
    ctx.lineWidth = 0.75;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(f * 1.9, -0.9); ctx.lineTo(f * fu.x, fu.y);    // shoulder → NE
    ctx.moveTo(f * 1.9, 0.9); ctx.lineTo(f * fl.x, fl.y);      // shoulder → SE
    ctx.stroke();

    // --- claws: point GENERALLY FORWARD in the mole's facing direction
    // (verified by tests/sprite.test.ts)
    if (isDigger) {
      ctx.strokeStyle = '#e8b0a4';
      ctx.fillStyle = '#b5794a';
      ctx.lineWidth = 0.25;
      ctx.lineCap = 'round';
      const shoulders: Array<[number, number]> = [[f * 1.9, -0.9], [f * 1.9, 0.9]];
      const frontPaws: Array<[number, number]> = [[f * fu.x, fu.y], [f * fl.x, fl.y]];
      for (let i = 0; i < 2; i++) {
        const [sx, sy] = shoulders[i];
        const [px, py] = frontPaws[i];
        // paw pad at the leg tip
        ctx.beginPath();
        ctx.arc(px, py, 0.5, 0, Math.PI * 2);
        ctx.fill();
        // claw fan pointing generally forward in facing direction
        const [cx, cy] = clawDirection(sx, sy, px, py);
        const baseAng = Math.atan2(cy, cx);
        for (let k = -1; k <= 1; k++) {
          const ang = baseAng + k * 0.32;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + Math.cos(ang) * 1.05, py + Math.sin(ang) * 1.05);
          ctx.stroke();
        }
      }
    }

    // --- head
    ctx.fillStyle = '#e8b07f';
    ctx.beginPath();
    ctx.arc(f * 2.6, -0.35, 1.3, 0, Math.PI * 2);
    ctx.fill();

    // pink mole snout (centered at y = -0.35)
    ctx.fillStyle = '#e58b8b';
    ctx.beginPath();
    ctx.moveTo(f * 3.4, -0.75);
    ctx.lineTo(f * 4.5, -0.35);
    ctx.lineTo(f * 3.4, 0.05);
    ctx.closePath();
    ctx.fill();

    // Symmetrical whiskers on both upper and lower snout sides
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 0.12;
    // Upper whiskers (angling up-forward)
    ctx.beginPath();
    ctx.moveTo(f * 3.3, -0.65); ctx.lineTo(f * 4.6, -0.95);
    ctx.moveTo(f * 3.4, -0.45); ctx.lineTo(f * 4.5, -0.65);
    // Lower whiskers (angling down-forward)
    ctx.moveTo(f * 3.3, -0.05); ctx.lineTo(f * 4.6, 0.25);
    ctx.moveTo(f * 3.4, -0.25); ctx.lineTo(f * 4.5, -0.05);
    ctx.stroke();

    // --- TWO VISIBLE EYES: top-down / slightly top-down perspective
    // One small eye on the upper side of the head (above the snout centerline y = -0.35)
    // One small eye on the lower side of the head (below the snout centerline y = -0.35)
    // Tiny, subtle, near-blind mole eyes.
    ctx.fillStyle = '#1a1418';
    // Upper eye
    ctx.beginPath();
    ctx.arc(f * 2.65, -0.75, 0.26, 0, Math.PI * 2);
    ctx.fill();
    // Lower eye
    ctx.beginPath();
    ctx.arc(f * 2.65, 0.05, 0.26, 0, Math.PI * 2);
    ctx.fill();

    // Tiny glint specks on eyes
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.arc(f * 2.65 + f * 0.08, -0.77, 0.08, 0, Math.PI * 2);
    ctx.arc(f * 2.65 + f * 0.08, 0.03, 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Digger miner hardhat with headlamp
    if (isDigger) {
      // Yellow helmet dome
      ctx.fillStyle = '#f5c531';
      ctx.beginPath();
      ctx.arc(f * 2.6, -0.7, 1.1, Math.PI * 1.05, Math.PI * 1.95);
      ctx.fill();
      // Helmet brim
      ctx.strokeStyle = '#d49b17';
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      ctx.moveTo(f * 1.6, -0.65); ctx.lineTo(f * 3.4, -0.65);
      ctx.stroke();
      // Headlamp bracket + bright lens
      ctx.fillStyle = '#e6fff7';
      ctx.beginPath();
      ctx.arc(f * 3.2, -0.65, 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (isRifle) {
      // Infantry helmet: smaller than the miner hardhat, olive drab
      ctx.fillStyle = u.faction === 'rival' ? '#963d34' : '#4c5a36';
      ctx.beginPath();
      ctx.arc(f * 2.6, -0.4, 1.2, Math.PI * 1.05, Math.PI * 1.95);
      ctx.fill();
      ctx.strokeStyle = u.faction === 'rival' ? '#571f1e' : '#374228';
      ctx.lineWidth = 0.3;
      ctx.beginPath();
      ctx.moveTo(f * 1.5, -0.4); ctx.lineTo(f * 3.5, -0.4);
      ctx.stroke();
    } else {
      // Sapper: red commando headband with fluttering fabric tails behind
      ctx.strokeStyle = '#c0392b';
      ctx.lineWidth = 0.45;
      ctx.beginPath();
      ctx.arc(f * 2.6, -0.35, 1.35, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      // Fluttering knot ribbon tails
      const tailFlap = Math.sin(time * 12 + u.id) * 0.4;
      ctx.beginPath();
      ctx.moveTo(f * 1.35, -0.7);
      ctx.lineTo(f * 0.4, -1.1 + tailFlap);
      ctx.moveTo(f * 1.35, -0.7);
      ctx.lineTo(f * 0.6, -0.5 - tailFlap);
      ctx.stroke();
    }

    // Small rifle held in the front paws, aimed independently of body facing.
    if (isRifle) {
      ctx.save();
      ctx.rotate(u.aim - rotation);
      const kick = -u.recoil * WEAPONS.rifle.recoil;
      ctx.translate(kick, 0);
      ctx.fillStyle = '#2f353d';
      ctx.fillRect(2.0, -0.35, 3.2, 0.7);       // barrel
      ctx.fillStyle = '#6b4a2f';
      ctx.fillRect(1.3, -0.5, 1.5, 1.0);        // stock/grip
      ctx.fillStyle = '#1d2129';
      ctx.fillRect(0.9, 0.4, 0.9, 0.9);         // magazine
      ctx.fillStyle = '#aab8cf';
      ctx.fillRect(5.0, -0.45, 0.35, 0.9);      // muzzle
      ctx.restore();
    }

    // Dynamic digging debris spray
    if (digging) {
      const spray = Math.sin(time * 18);
      ctx.fillStyle = '#8a5f3c';
      ctx.fillRect(f * 4.8 + spray * 0.8, -1.2 + Math.cos(time * 14) * 0.6, 0.8, 0.8);
      ctx.fillRect(f * 5.2 - spray * 0.6, 0.4 + Math.sin(time * 16) * 0.6, 0.8, 0.8);
      // Dust puff
      ctx.fillStyle = `rgba(160, 120, 80, ${0.3 + Math.abs(Math.sin(time * 10)) * 0.3})`;
      ctx.beginPath();
      ctx.arc(f * 5 + Math.sin(time * 12) * 0.8, -0.35 + Math.cos(time * 9) * 0.6, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Welding arc flare when actively constructing
    if (building && !isWalking) {
      const weldFlicker = 0.5 + 0.5 * Math.sin(time * 32);
      ctx.fillStyle = `rgba(255, 235, 170, ${0.25 + weldFlicker * 0.4})`;
      ctx.beginPath();
      ctx.arc(f * 3.8, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(f * 3.8, 0, 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // hp bar (only when damaged)
    if (u.hp < u.def.hp) {
      const w = 7;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(u.x - w / 2, u.y - 5.2, w, 1.2);
      ctx.fillStyle = u.hp / u.def.hp > 0.4 ? '#7dffb8' : '#ff6b6b';
      ctx.fillRect(u.x - w / 2, u.y - 5.2, w * Math.max(0, u.hp / u.def.hp), 1.2);
    }

    if (u.faction === 'rival') {
      ctx.fillStyle = '#f88d76';
      ctx.beginPath();
      ctx.moveTo(u.x - 2, u.y - 7);
      ctx.lineTo(u.x + 2, u.y - 7);
      ctx.lineTo(u.x, u.y - 4.7);
      ctx.fill();
    }

    // High-tech tactical RTS selection reticle
    if (selected) {
      ctx.save();
      // Subtle ground contact ellipse
      ctx.strokeStyle = 'rgba(142, 233, 142, 0.35)';
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      ctx.ellipse(u.x, u.y + 1.2, 5.2, 2.8, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating segmented inner circle
      ctx.strokeStyle = '#8ee98e';
      ctx.lineWidth = 0.45;
      ctx.setLineDash([1.8, 1.5]);
      ctx.lineDashOffset = -time * 5;
      ctx.beginPath();
      ctx.arc(u.x, u.y, 5.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // 4 corner tactical bracket markers
      const br = 5.6, bl = 1.6;
      ctx.strokeStyle = '#bbf7bb';
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(u.x - br, u.y - br + bl); ctx.lineTo(u.x - br, u.y - br); ctx.lineTo(u.x - br + bl, u.y - br);
      // Top-right
      ctx.moveTo(u.x + br - bl, u.y - br); ctx.lineTo(u.x + br, u.y - br); ctx.lineTo(u.x + br, u.y - br + bl);
      // Bottom-left
      ctx.moveTo(u.x - br, u.y + br - bl); ctx.lineTo(u.x - br, u.y + br); ctx.lineTo(u.x - br + bl, u.y + br);
      // Bottom-right
      ctx.moveTo(u.x + br - bl, u.y + br); ctx.lineTo(u.x + br, u.y + br); ctx.lineTo(u.x + br, u.y + br - bl);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.sim.projectiles) {
      if (!this.observed(p.x, p.y)) continue;
      const cannon = p.weapon === 'cannon';
      const ang = Math.atan2(p.vy, p.vx);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      if (cannon) {
        ctx.fillStyle = 'rgba(255, 170, 70, 0.35)';
        ctx.beginPath(); ctx.moveTo(-3.5, 0); ctx.lineTo(-1, -1.1); ctx.lineTo(-1, 1.1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2b303b';
        ctx.beginPath(); ctx.arc(0, 0, 1.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffb347';
        ctx.beginPath(); ctx.arc(0.6, 0, 0.7, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(255, 240, 150, 0.75)';
        ctx.lineWidth = 0.45;
        ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(0, 0); ctx.stroke();
        ctx.fillStyle = '#fff3b0';
        ctx.fillRect(-0.6, -0.35, 1.4, 0.7);
      }
      ctx.restore();
    }
  }

  private drawMuzzleFlashes(ctx: CanvasRenderingContext2D): void {
    for (const f of this.sim.muzzleFlashes) {
      if (!this.observed(f.x, f.y)) continue;
      const a = f.life / f.maxLife;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.angle);
      ctx.fillStyle = f.color;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.moveTo(0, -1.6 * a);
      ctx.lineTo(3.6 * a, 0);
      ctx.lineTo(0, 1.6 * a);
      ctx.lineTo(0.9 * a, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawCharges(ctx: CanvasRenderingContext2D, time: number): void {
    for (const c of this.sim.charges) {
      if (c.flying) {
        // Tumbling charge with smoky spark trail
        ctx.strokeStyle = 'rgba(255, 120, 90, 0.6)';
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(c.x - c.vx * 0.1, c.y - c.vy * 0.1);
        ctx.lineTo(c.x, c.y);
        ctx.stroke();

        ctx.fillStyle = '#ff7847';
        ctx.beginPath(); ctx.arc(c.x, c.y, 1.3, 0, Math.PI * 2); ctx.fill();
        // Flying spark
        ctx.fillStyle = '#fff4a3';
        ctx.beginPath(); ctx.arc(c.x + Math.sin(time * 25) * 0.6, c.y - 0.5, 0.4, 0, Math.PI * 2); ctx.fill();
      } else {
        // Landed ticking explosive with blast radius danger envelope preview
        const t = 1 - c.fuse / CHARGE.fuse;
        const blink = Math.sin(time * (8 + t * 40));

        // Danger blast radius preview ring on the ground
        ctx.strokeStyle = `rgba(255, 75, 45, ${0.18 + (blink > 0 ? 0.22 : 0.05)})`;
        ctx.lineWidth = 0.4;
        ctx.setLineDash([2, 2]);
        ctx.lineDashOffset = -time * 6;
        ctx.beginPath(); ctx.arc(c.x, c.y, CHARGE.radius, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);

        // Dynamite canister body
        ctx.fillStyle = blink > 0 ? '#ff7847' : '#ffd166';
        ctx.beginPath(); ctx.arc(c.x, c.y, 1.5, 0, Math.PI * 2); ctx.fill();

        // Pulsing warning ring
        ctx.strokeStyle = `rgba(255, 120, 90, ${0.35 + t * 0.55})`;
        ctx.lineWidth = 0.35;
        ctx.beginPath(); ctx.arc(c.x, c.y, 2.5 + Math.sin(time * 20) * 0.5, 0, Math.PI * 2); ctx.stroke();

        // Violent fuse sparks spitting off the tip
        ctx.fillStyle = '#fffbe0';
        ctx.fillRect(c.x + (Math.random() - 0.5) * 1.5, c.y - 2.2 + (Math.random() - 0.5) * 1.5, 0.6, 0.6);
      }
    }
  }

  private drawEffects(ctx: CanvasRenderingContext2D): void {
    // Multi-stage debris & flash particles
    for (const p of this.sim.particles) {
      if (!this.observed(p.x, p.y)) continue;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // Glowing expanding shockwave rings
    for (const r of this.sim.rings) {
      if (!this.observed(r.x, r.y)) continue;
      const alpha = Math.max(0, r.life / r.maxLife);
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = r.maxR > 10 ? '#ff7847' : '#ffd166';
      ctx.lineWidth = r.maxR > 10 ? 0.8 : 0.5;
      ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(0.1, r.r), 0, Math.PI * 2); ctx.stroke();

      // Fiery inner core for large explosion shockwaves
      if (r.maxR > 10 && r.r > 2) {
        ctx.strokeStyle = 'rgba(255, 230, 160, 0.5)';
        ctx.lineWidth = 0.4;
        ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(0.1, r.r * 0.7), 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Floating text with clean drop shadow
    ctx.font = 'bold 2.8px monospace';
    ctx.textAlign = 'center';
    for (const f of this.sim.floaters) {
      ctx.globalAlpha = Math.min(1, f.life * 2);
      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillText(f.text, f.x + 0.3, f.y + 0.3);
      // Glowing text
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  private drawNavDebug(ctx: CanvasRenderingContext2D): void {
    ctx.globalAlpha = 0.35;
    for (let cy = 0; cy < NAV_Y; cy++) {
      for (let cx = 0; cx < NAV_X; cx++) {
        if (this.sim.nav.passable[cy * NAV_X + cx]) {
          ctx.fillStyle = '#4fc3f7';
          ctx.fillRect(cx * NAV_CELL, cy * NAV_CELL, NAV_CELL, NAV_CELL);
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(79, 195, 247, 0.25)';
    ctx.lineWidth = 0.15;
    for (let cx = 0; cx <= NAV_X; cx += 4) { ctx.beginPath(); ctx.moveTo(cx * NAV_CELL, 0); ctx.lineTo(cx * NAV_CELL, TEX_H); ctx.stroke(); }
    for (let cy = 0; cy <= NAV_Y; cy += 4) { ctx.beginPath(); ctx.moveTo(0, cy * NAV_CELL); ctx.lineTo(TEX_W, cy * NAV_CELL); ctx.stroke(); }
  }

  private drawColliderDebug(ctx: CanvasRenderingContext2D, _sel: Set<number>): void {
    for (const u of this.sim.units) {
      ctx.strokeStyle = 'rgba(255, 102, 102, 0.8)';
      ctx.lineWidth = 0.2;
      ctx.beginPath(); ctx.arc(u.x, u.y, u.def.radius, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(125, 255, 184, 0.25)';
      ctx.beginPath(); ctx.arc(u.x, u.y, u.def.vision, 0, Math.PI * 2); ctx.stroke();
    }
  }

  drawMinimap(canvas: HTMLCanvasElement, cam: Camera, bounds: readonly [number, number, number, number], selected: Set<number>): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const [x0, y0, x1, y1] = bounds;
    const scaleX = canvas.width / (x1 - x0);
    const scaleY = canvas.height / (y1 - y0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.terrainCanvas, x0, y0, x1 - x0, y1 - y0, 0, 0, canvas.width, canvas.height);
    for (const entity of [...this.sim.structures, ...this.sim.units]) {
      if (entity.dead || (entity.faction === 'rival' && !this.observed(entity.x, entity.y))) continue;
      const marked = entity instanceof Unit && selected.has(entity.id);
      const size = entity instanceof Structure ? 6 : marked ? 5 : 3.5;
      ctx.fillStyle = entity.faction === 'rival' ? '#ff8876' : marked ? '#e5fff1' : '#82dcb6';
      ctx.fillRect((entity.x - x0) * scaleX - size / 2, (entity.y - y0) * scaleY - size / 2, size, size);
    }
    ctx.strokeStyle = '#ede8d9';
    ctx.lineWidth = 1;
    const x = Math.max(0.5, (cam.x - x0) * scaleX);
    const y = Math.max(0.5, (cam.y - y0) * scaleY);
    const right = Math.min(canvas.width - 0.5, (cam.x + this.canvas.width / cam.zoom - x0) * scaleX);
    const bottom = Math.min(canvas.height - 0.5, (cam.y + this.canvas.height / cam.zoom - y0) * scaleY);
    ctx.strokeRect(x, y, right - x, bottom - y);
  }
}
