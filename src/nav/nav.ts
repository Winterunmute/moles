/**
 * Navigation grid + A*.
 *
 * - Nav cell = 5x5 texels; a cell is PASSABLE iff every texel in it is AIR.
 *   (Strict rule: a unit that fits inside a cell can always traverse it.)
 * - The world only ever OPENS in this slice (no falling/filling dirt), so
 *   passability is monotonic: blocked → open, never the reverse. Existing
 *   paths can therefore never become invalid; we only refresh dirty cells
 *   before planning a NEW path. This is the key scope-saving invariant.
 * - A* is a plain binary-heap search over the 128x72 grid; cheap enough to
 *   run per order without caching.
 */

import { World, NAV_X, NAV_Y, NAV_CELL, TEX_W } from '../terrain/world.js';
import { Mat } from '../data/defs.js';
import { Structure } from '../sim/structure.js';

export class NavGrid {
  passable: Uint8Array = new Uint8Array(NAV_X * NAV_Y);
  structures: Structure[] = [];

  constructor(private world: World) {
    // initial full compute — NavGrid is self-sufficient even if the world
    // was built without dirty flags set
    for (let i = 0; i < this.passable.length; i++) {
      this.passable[i] = this.computePassable(i % NAV_X, (i / NAV_X) | 0);
    }
  }

  /** Refresh any nav cells the world marked dirty, plus structure collision. */
  refresh(): void {
    const w = this.world;
    for (let i = 0; i < w.navDirty.length; i++) {
      if (!w.navDirty[i]) continue;
      w.navDirty[i] = 0;
      this.passable[i] = this.computePassable(i % NAV_X, (i / NAV_X) | 0);
    }

    // Active structures block navigation
    for (const s of this.structures) {
      if (s.dead) continue;
      const r = s.cellRange();
      for (let cy = r.cy0; cy <= r.cy1; cy++) {
        for (let cx = r.cx0; cx <= r.cx1; cx++) {
          if (cx >= 0 && cx < NAV_X && cy >= 0 && cy < NAV_Y) {
            this.passable[cy * NAV_X + cx] = 0;
          }
        }
      }
    }
  }

  markCellsDirty(cx0: number, cy0: number, cx1: number, cy1: number): void {
    const w = this.world;
    for (let cy = Math.max(0, cy0); cy <= Math.min(NAV_Y - 1, cy1); cy++) {
      for (let cx = Math.max(0, cx0); cx <= Math.min(NAV_X - 1, cx1); cx++) {
        w.navDirty[cy * NAV_X + cx] = 1;
      }
    }
  }

  forceAllDirty(): void { this.world.navDirty.fill(1); }

  private computePassable(cx: number, cy: number): number {
    const x0 = cx * NAV_CELL, y0 = cy * NAV_CELL;
    for (let y = y0; y < y0 + NAV_CELL; y++) {
      for (let x = x0; x < x0 + NAV_CELL; x++) {
        if (this.world.tex[y * TEX_W + x] !== Mat.AIR) return 0;
      }
    }
    return 1;
  }

  cellCenter(cx: number, cy: number): [number, number] {
    return [cx * NAV_CELL + NAV_CELL / 2, cy * NAV_CELL + NAV_CELL / 2];
  }

  toCell(x: number, y: number): [number, number] {
    return [Math.min(NAV_X - 1, Math.max(0, (x / NAV_CELL) | 0)), Math.min(NAV_Y - 1, Math.max(0, (y / NAV_CELL) | 0))];
  }

  /** A unit digging between grid cells must be able to walk to the first waypoint. */
  startCell(x: number, y: number, radius: number): [number, number] | null {
    this.refresh();
    const [cx, cy] = this.toCell(x, y);
    const candidates: { cell: [number, number]; distance: number }[] = [];
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (!this.isPassable(cx + dx, cy + dy)) continue;
        const [tx, ty] = this.cellCenter(cx + dx, cy + dy);
        candidates.push({ cell: [cx + dx, cy + dy], distance: Math.hypot(tx - x, ty - y) });
      }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    for (const { cell, distance } of candidates) {
      const [tx, ty] = this.cellCenter(...cell);
      const steps = Math.ceil(distance);
      let clear = true;
      for (let i = 1; i <= steps && clear; i++) {
        const sx = x + (tx - x) * i / steps, sy = y + (ty - y) * i / steps;
        clear = !this.world.solidAt(Math.round(sx), Math.round(sy)) &&
          !this.structures.some(s => !s.dead && s.containsCircle(sx, sy, radius * 0.75));
      }
      if (clear) return cell;
    }
    return null;
  }

  isPassable(cx: number, cy: number): boolean {
    if (cx < 0 || cy < 0 || cx >= NAV_X || cy >= NAV_Y) return false;
    return this.passable[cy * NAV_X + cx] === 1;
  }
}

/** Binary min-heap keyed by f-score. */
class Heap {
  private items: number[] = [];   // node ids
  private keys: number[] = [];    // f values
  size = 0;
  push(node: number, key: number): void {
    let i = this.size++;
    this.items[i] = node; this.keys[i] = key;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      [this.items[p], this.items[i]] = [this.items[i], this.items[p]];
      [this.keys[p], this.keys[i]] = [this.keys[i], this.keys[p]];
      i = p;
    }
  }
  pop(): number {
    const top = this.items[0];
    this.size--;
    if (this.size > 0) {
      this.items[0] = this.items[this.size]; this.keys[0] = this.keys[this.size];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = 2 * i + 2;
        let m = i;
        if (l < this.size && this.keys[l] < this.keys[m]) m = l;
        if (r < this.size && this.keys[r] < this.keys[m]) m = r;
        if (m === i) break;
        [this.items[m], this.items[i]] = [this.items[i], this.items[m]];
        [this.keys[m], this.keys[i]] = [this.keys[i], this.keys[m]];
        i = m;
      }
    }
    return top;
  }
}

export interface PathResult {
  cells: Array<[number, number]>;  // nav cells from start (exclusive) to goal (inclusive)
  cost: number;
}

/** A* on the nav grid. 8-directional with corner-cutting disallowed. */
export function findPath(nav: NavGrid, start: [number, number], goal: [number, number]): PathResult | null {
  nav.refresh();
  const [sx, sy] = start, [gx, gy] = goal;
  if (!nav.isPassable(sx, sy)) return null;
  // goal blocked → try nearest passable cell within a small ring (unit will walk as close as possible)
  let goalAdj = goal;
  if (!nav.isPassable(gx, gy)) {
    const found = nearestPassable(nav, gx, gy, 6);
    if (!found) return null;
    goalAdj = found;
  }
  const N = NAV_X * NAV_Y;
  const gScore = new Float32Array(N).fill(Infinity);
  const cameFrom = new Int32Array(N).fill(-1);
  const open = new Heap();
  const h = (x: number, y: number) => Math.hypot(x - goalAdj[0], y - goalAdj[1]);
  const sid = sy * NAV_X + sx;
  gScore[sid] = 0;
  open.push(sid, h(sx, sy));
  const closed = new Uint8Array(N);
  while (open.size > 0) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % NAV_X, cy = (cur / NAV_X) | 0;
    if (cx === goalAdj[0] && cy === goalAdj[1]) {
      const cells: Array<[number, number]> = [];
      let n = cur;
      while (n !== -1 && n !== sid) { cells.push([n % NAV_X, (n / NAV_X) | 0]); n = cameFrom[n]; }
      cells.reverse();
      return { cells, cost: gScore[cur] };
    }
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx, ny = cy + dy;
        if (!nav.isPassable(nx, ny)) continue;
        // no corner cutting: diagonal requires both orthogonals open
        if (dx !== 0 && dy !== 0 && (!nav.isPassable(cx + dx, cy) || !nav.isPassable(cx, cy + dy))) continue;
        const ni = ny * NAV_X + nx;
        if (closed[ni]) continue;
        const step = (dx !== 0 && dy !== 0) ? Math.SQRT2 : 1;
        const tentative = gScore[cur] + step;
        if (tentative < gScore[ni]) {
          gScore[ni] = tentative;
          cameFrom[ni] = cur;
          open.push(ni, tentative + h(nx, ny));
        }
      }
    }
  }
  return null;
}

export function nearestPassable(nav: NavGrid, cx: number, cy: number, maxRing: number): [number, number] | null {
  nav.refresh();
  if (nav.isPassable(cx, cy)) return [cx, cy];
  for (let r = 1; r <= maxRing; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (nav.isPassable(cx + dx, cy + dy)) return [cx + dx, cy + dy];
      }
    }
  }
  return null;
}
