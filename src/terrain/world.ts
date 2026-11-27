/**
 * World — the terrain system. Central technical challenge of the game.
 *
 * Design:
 *  - One flat Uint8Array of material ids ("texels"). World is 640x360 texels.
 *  - Terrain edits go through World methods which:
 *      1. mutate the texel array,
 *      2. mark render chunks dirty (32x32 texels each),
 *      3. mark nav cells dirty (5x5 texels each),
 *      4. support fog reveal from the edit point or from observers,
 *      5. report mineral yields via a callback (digging only).
 *  - Excavation and blasts only open terrain. Construction adds collision
 *    through the structure footprint before finished steel enters the grid.
 */

import { Mat, MATERIALS, DamageKind } from '../data/defs.js';

export const TEX_W = 640;
export const TEX_H = 360;

export const CHUNK_PX = 32;                       // render chunk (texels)
export const CHUNKS_X = TEX_W / CHUNK_PX;
export const CHUNKS_Y = Math.ceil(TEX_H / CHUNK_PX);

export const NAV_CELL = 5;                        // nav cell (texels) — must divide TEX_W and TEX_H
export const NAV_X = TEX_W / NAV_CELL;
export const NAV_Y = TEX_H / NAV_CELL;

export type YieldReport = (amount: number, x: number, y: number) => void;

export class World {
  readonly tex: Uint8Array = new Uint8Array(TEX_W * TEX_H);   // Mat ids
  readonly seen: Uint8Array = new Uint8Array(TEX_W * TEX_H);   // 1 = revealed to player
  readonly remembered = new Uint8Array(TEX_W * TEX_H);
  readonly rememberedDamage = new Float32Array(TEX_W * TEX_H);
  readonly observedAt = new Uint32Array(TEX_W * TEX_H);
  observation = 1;
  private observedChunks = new Set<number>();
  /**
   * Per-texel excavation damage (0..1). Careful digging accumulates
   * effort/hardness per brush tick; a texel is removed at 1.0. This models
   * "slow chewing" with predictable aggregate rates instead of Bernoulli
   * coin-flips, which stall badly on hard materials (coupon collector).
   */
  readonly damage: Float32Array = new Float32Array(TEX_W * TEX_H);
  readonly chunkDirty: Uint8Array = new Uint8Array(CHUNKS_X * CHUNKS_Y); // render dirty flags
  readonly navDirty: Uint8Array = new Uint8Array(NAV_X * NAV_Y);         // nav dirty flags
  /** Bumped on every edit; renderers/nav check it to know when to refresh. */
  editSerial = 0;

  onYield: YieldReport | null = null;   // careful-dig mineral income
  yieldCapacity: (() => number) | null = null;
  private readonly revealVisited = new Uint32Array(TEX_W * TEX_H);
  private readonly revealQueue = new Int32Array(TEX_W * TEX_H);
  private revealSerial = 0;

  beginObservation(): void {
    this.observation++;
    for (const chunk of this.observedChunks) this.chunkDirty[chunk] = 1;
    this.observedChunks.clear();
  }

  idx(x: number, y: number): number { return y * TEX_W + x; }
  inBounds(x: number, y: number): boolean { return x >= 0 && y >= 0 && x < TEX_W && y < TEX_H; }
  matAt(x: number, y: number): number { return this.inBounds(x, y) ? this.tex[y * TEX_W + x] : Mat.BEDROCK; }
  solidAt(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= TEX_W || y >= TEX_H) return true; // outside = solid
    return this.tex[y * TEX_W + x] !== Mat.AIR;
  }

  private markDirty(x: number, y: number): void {
    const cx = Math.min(CHUNKS_X - 1, Math.max(0, (x / CHUNK_PX) | 0));
    const cy = Math.min(CHUNKS_Y - 1, Math.max(0, (y / CHUNK_PX) | 0));
    this.chunkDirty[cy * CHUNKS_X + cx] = 1;
    // mark every nav cell touching the texel
    const x0 = Math.max(0, ((x - 1) / NAV_CELL) | 0), x1 = Math.min(NAV_X - 1, (x / NAV_CELL) | 0);
    const y0 = Math.max(0, ((y - 1) / NAV_CELL) | 0), y1 = Math.min(NAV_Y - 1, (y / NAV_CELL) | 0);
    for (let ny = y0; ny <= y1; ny++) for (let nx = x0; nx <= x1; nx++) this.navDirty[ny * NAV_X + nx] = 1;
  }

  /**
   * Apply one weapon hit to a texel. Resistance is data-driven per damage
   * kind, so the same path serves charges, rifles, cannons and future
   * railguns. Returns true when the texel was removed.
   */
  private applyWeaponDamage(i: number, m: number, amount: number, kind: DamageKind): boolean {
    const resistance = kind === 'blast' ? MATERIALS[m].blastResistance : MATERIALS[m].shotResistance;
    if (resistance === Infinity || amount <= 0) return false;
    const x = i % TEX_W, y = (i / TEX_W) | 0;
    if (resistance > 0) {
      this.damage[i] += amount / resistance;
    } else {
      // Even ordinary dirt accumulates shot damage now. A rifle hit is tiny
      // (0.12), so a huge volume of fire can theoretically bore a 1-texel
      // hole, but it is never a practical excavation tool.
      this.damage[i] += amount;
    }
    this.markDirty(x, y); // partial scorch/denting is baked into the terrain bitmap
    if (this.damage[i] < 1) return false;
    this.tex[i] = Mat.AIR;
    this.damage[i] = 0;
    this.markDirty(x, y);
    return true;
  }

  /**
   * Careful excavation by a digging unit at (cx, cy) with radius r.
   * Returns number of texels removed. Mineral texels removed here generate
   * yield through onYield (blasting calls explode() instead and gets nothing).
   */
  digDisk(cx: number, cy: number, r: number, effort = 1, reveal = true): number {
    let removed = 0;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(TEX_W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(TEX_H - 1, Math.ceil(cy + r));
    let yielded = 0;
    const capacity = this.yieldCapacity?.() ?? Infinity;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy > r * r) continue;
        const i = y * TEX_W + x;
        const m = this.tex[i];
        // Bedrock and player-built steel are never hand-diggable.
        if (m === Mat.AIR || m === Mat.BEDROCK || m === Mat.STEEL) continue;
        if (m === Mat.MINERAL && yielded + MATERIALS[m].yield > capacity) continue;
        // damage accumulation: effort per brush tick scaled by material hardness
        this.damage[i] += effort / MATERIALS[m].hardness;
        if (this.damage[i] < 1) continue;
        this.tex[i] = Mat.AIR;
        this.damage[i] = 0;
        this.markDirty(x, y);
        removed++;
        if (m === Mat.MINERAL) yielded += MATERIALS[Mat.MINERAL].yield;
      }
    }
    if (yielded > 0 && this.onYield) this.onYield(yielded, cx, cy);
    if (removed > 0) { this.editSerial++; if (reveal) this.revealAround(cx, cy, 15); }
    return removed;
  }

  /**
   * Generic weapon damage — the hook for future rifles, cannons and railguns.
   * Unlike digDisk(), this works on steel: resistance comes from the material
   * table and the damage kind. A rifle uses a small radius and power ~1; a
   * cannon uses a larger radius and higher power to punch a bigger hole.
   * Returns the number of texels removed.
   */
  damageDisk(cx: number, cy: number, radius: number, power: number, kind: DamageKind = 'shot', reveal = true): number {
    let removed = 0;
    const x0 = Math.max(0, Math.floor(cx - radius)), x1 = Math.min(TEX_W - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius)), y1 = Math.min(TEX_H - 1, Math.ceil(cy + radius));
    const r = Math.max(0.001, radius);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > radius) continue;
        const i = y * TEX_W + x;
        const m = this.tex[i];
        if (m === Mat.AIR) continue;
        if (this.applyWeaponDamage(i, m, power * (1 - d / r), kind)) removed++;
      }
    }
    if (removed > 0) { this.editSerial++; if (reveal) this.revealAround(cx, cy, radius + 1); }
    return removed;
  }

  /**
   * Explosion at (cx, cy). Full removal inside coreRadius (even stone);
   * ragged probabilistic removal out to radius based on hardness.
   * Bedrock is always immune. Steel ignores the core and instead accumulates
   * blast damage over several shots. No mineral yield — blasting pulverizes spoil.
   * Returns number of texels removed.
   */
  explode(cx: number, cy: number, radius: number, coreRadius: number, reveal = true, random = Math.random): number {
    let removed = 0;
    const x0 = Math.max(0, Math.floor(cx - radius)), x1 = Math.min(TEX_W - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius)), y1 = Math.min(TEX_H - 1, Math.ceil(cy + radius));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > radius) continue;
        const i = y * TEX_W + x;
        const m = this.tex[i];
        if (m === Mat.STEEL) {
          // Steel ignores the blast core: damage accumulates per texel via the
          // shared weapon-damage path, so future guns use the same mechanism.
          if (this.applyWeaponDamage(i, m, 1 - d / radius, 'blast')) removed++;
          continue;
        }
        if (m === Mat.AIR || m === Mat.BEDROCK) continue;
        if (d <= coreRadius) {
          this.tex[i] = Mat.AIR; this.markDirty(x, y); removed++;
        } else {
          // edge: resistance by material hardness and distance falloff
          const resist = MATERIALS[m].hardness * (d - coreRadius) / (radius - coreRadius);
          if (random() > Math.min(1, resist * 0.55)) {
            this.tex[i] = Mat.AIR; this.markDirty(x, y); removed++;
          }
        }
      }
    }
    if (removed > 0) this.editSerial++;
    if (reveal) this.revealAround(cx, cy, radius + 2);
    return removed;
  }

  /**
   * Fog reveal: BFS from (cx, cy) through AIR texels within `radius`.
   * Reveals air pockets connected to the edit point (breaching a hidden cave
   * lights up the whole chamber) plus a 1-texel shell of the surrounding
   * solid — you see the walls of your tunnel, including mineral veins in them.
   * Unexcavated interior stays hidden: dirt IS the fog of war.
   */
  revealAround(cx: number, cy: number, radius: number): void {
    const r2 = radius * radius;
    const startX = Math.round(cx), startY = Math.round(cy);
    const serial = ++this.revealSerial;
    const queue = this.revealQueue;
    let tail = 0;
    const push = (x: number, y: number) => {
      if (!this.inBounds(x, y)) return;
      const i = y * TEX_W + x;
      if (this.revealVisited[i] === serial) return;
      this.revealVisited[i] = serial;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy > r2) return;
      if (this.tex[i] === Mat.AIR) queue[tail++] = i;
      const chunk = ((y / CHUNK_PX) | 0) * CHUNKS_X + ((x / CHUNK_PX) | 0);
      if (!this.seen[i] || this.observedAt[i] !== this.observation ||
          this.remembered[i] !== this.tex[i] || this.rememberedDamage[i] !== this.damage[i]) this.chunkDirty[chunk] = 1;
      this.observedChunks.add(chunk);
      this.seen[i] = 1;
      this.observedAt[i] = this.observation;
      this.remembered[i] = this.tex[i];
      this.rememberedDamage[i] = this.damage[i];
    };
    push(startX, startY);
    let head = 0;
    while (head < tail) {
      const i = queue[head++];
      const x = i % TEX_W, y = (i / TEX_W) | 0;
      // expand through air, revealing solid neighbors as shell
      push(x + 1, y);
      push(x - 1, y);
      push(x, y + 1);
      push(x, y - 1);
    }
  }

  /** Circle free of solid texels? (used for spawn placement) */
  isCircleFree(cx: number, cy: number, r: number): boolean {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(TEX_W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(TEX_H - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r && this.tex[y * TEX_W + x] !== Mat.AIR) return false;
    }
    return true;
  }

  /** Carve an ellipse of AIR (worldgen / starting chamber). No yields, no reveal. */
  carveEllipse(cx: number, cy: number, rx: number, ry: number): void {
    const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(TEX_W - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(TEX_H - 1, Math.ceil(cy + ry));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1 && this.inBounds(x, y)) {
        const i = y * TEX_W + x;
        if (this.tex[i] !== Mat.BEDROCK) { this.tex[i] = Mat.AIR; this.markDirty(x, y); }
      }
    }
    this.editSerial++;
  }

  /** Stamp an axis-aligned material rectangle (completed wall footprints). */
  stampRect(x0: number, y0: number, x1: number, y1: number, mat: Mat): void {
    for (let y = Math.max(0, y0); y <= Math.min(TEX_H - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(TEX_W - 1, x1); x++) {
        const i = y * TEX_W + x;
        if (this.tex[i] === Mat.BEDROCK) continue;
        this.tex[i] = mat;
        this.damage[i] = 0;
        this.markDirty(x, y); // also flags the overlapping nav cells
      }
    }
    this.editSerial++;
  }

  /** Stamp a material blob (worldgen). Ignores bedrock. */
  stampBlob(cx: number, cy: number, r: number, mat: Mat): void {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(TEX_W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(TEX_H - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) {
        const i = y * TEX_W + x;
        if (this.tex[i] !== Mat.BEDROCK) this.tex[i] = mat;
      }
    }
  }
}
