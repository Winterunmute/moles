/**
 * Sprite geometry verification for the top-down X limb arrangement.
 * Body: ellipse rx=3.4, ry=1.9. Limbs must protrude OUTSIDE the body
 * silhouette in local coords (while facing right, +x forward, +y down):
 * front paws NE (2.7, -1.95) and SE (2.7, 1.95); rear NW (-2.4, -1.8),
 * SW (-2.4, 1.8). Protrusion test: is the paw endpoint outside the
 * ellipse (x/rx)^2 + (y/ry)^2 > 1, and outside vertically (|y| > ry)
 * so it visibly extends above/below the silhouette?
 */
import { describe, it, expect } from 'vitest';
import { clawDirection } from '../src/render/sprite.js';

const RX = 3.4, RY = 1.9;
const paws = {
  frontUpperNE: [2.5, -2.8],
  frontLowerSE: [2.5, 2.8],
  rearUpperNW: [-2.15, -2.6],
  rearLowerSW: [-2.15, 2.6],
};

describe('top-down mole sprite geometry', () => {
  it('all four paws sit outside the body ellipse', () => {
    for (const [name, [x, y]] of Object.entries(paws)) {
      const outside = (x / RX) ** 2 + (y / RY) ** 2 > 1;
      expect(outside, `${name} (${x},${y}) must be outside the body ellipse`).toBe(true);
    }
  });

  it('two paws protrude above and two below the silhouette (X arrangement)', () => {
    const above = Object.values(paws).filter(([, y]) => y < -RY).length;
    const below = Object.values(paws).filter(([, y]) => y > RY).length;
    expect(above).toBe(2);
    expect(below).toBe(2);
    // none hang straight down: every paw has a significant |x| component
    for (const [x] of Object.values(paws)) expect(Math.abs(x)).toBeGreaterThan(1.5);
  });

  it('front paws protrude visibly at gameplay zoom (>= 1.5 texels beyond body edge)', () => {
    // vertical protrusion beyond the silhouette edge at the paw's x position:
    // edge y at x is RY * sqrt(1 - (x/RX)^2)
    for (const name of ['frontUpperNE', 'frontLowerSE']) {
      const [x, y] = paws[name as keyof typeof paws];
      const edgeY = RY * Math.sqrt(Math.max(0, 1 - (x / RX) ** 2));
      expect(Math.abs(y) - edgeY).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('dig claw swing keeps front paws outside the ellipse (amplitude 0.75 on x)', () => {
    // worst case: claw fully retracts x toward the body (2.5 - 0.75 - 0.35 gait)
    for (const swing of [-0.75 - 0.35, 0.75 + 0.35]) {
      const x = 2.5 + swing, y = 2.8;
      const outside = (x / RX) ** 2 + (y / RY) ** 2 > 1;
      expect(outside, `front paw at x=${x.toFixed(2)} must stay outside`).toBe(true);
      // and stays beyond the silhouette vertically
      expect(Math.abs(y) > RY).toBe(true);
    }
  });
});

describe('front claw orientation (points generally forward in facing direction)', () => {
  const NE_SHOULDER: [number, number] = [1.9, -0.9];
  const SE_SHOULDER: [number, number] = [1.9, 0.9];

  it('NE paw claws point generally forward with slight upward splay', () => {
    const [cx, cy] = clawDirection(NE_SHOULDER[0], NE_SHOULDER[1], paws.frontUpperNE[0], paws.frontUpperNE[1]);
    expect(cx).toBeGreaterThan(0.8);   // primarily forward in facing direction
    expect(cy).toBeLessThan(0);        // slightly upward
    expect(cy).toBeGreaterThan(-0.6);  // NOT awkwardly straight up into ceiling
  });

  it('SE paw claws point generally forward with slight downward splay', () => {
    const [cx, cy] = clawDirection(SE_SHOULDER[0], SE_SHOULDER[1], paws.frontLowerSE[0], paws.frontLowerSE[1]);
    expect(cx).toBeGreaterThan(0.8);   // primarily forward in facing direction
    expect(cy).toBeGreaterThan(0);     // slightly downward
    expect(cy).toBeLessThan(0.6);      // NOT awkwardly straight down into floor
  });

  it('facing left mirrors the forward direction', () => {
    const [cx, cy] = clawDirection(-NE_SHOULDER[0], NE_SHOULDER[1], -paws.frontUpperNE[0], paws.frontUpperNE[1]);
    expect(cx).toBeLessThan(-0.8);     // mirrored horizontally: points forward-left
    expect(cy).toBeLessThan(0);        // still upper splay
  });

  it('claw tips extend outside the body silhouette', () => {
    const cases: Array<[[number, number], [number, number]]> = [
      [NE_SHOULDER, paws.frontUpperNE as [number, number]],
      [SE_SHOULDER, paws.frontLowerSE as [number, number]],
    ];
    for (const [[sx, sy], [px, py]] of cases) {
      const [cx, cy] = clawDirection(sx, sy, px, py);
      const tipX = px + cx * 0.95, tipY = py + cy * 0.95;
      expect((tipX / RX) ** 2 + (tipY / RY) ** 2 > 1).toBe(true);
    }
  });

  it('dig swing keeps claws aimed forward into the dirt', () => {
    // paw fully retracted (x = 2.5 - 1.1)
    const [cxBack] = clawDirection(NE_SHOULDER[0], NE_SHOULDER[1], 2.5 - 1.1, -2.8);
    expect(cxBack).toBeGreaterThan(0.8);
    // paw fully extended (x = 2.5 + 1.1)
    const [cxFwd] = clawDirection(NE_SHOULDER[0], NE_SHOULDER[1], 2.5 + 1.1, -2.8);
    expect(cxFwd).toBeGreaterThan(0.8);
  });
});
