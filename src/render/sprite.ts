/**
 * Pure sprite-math helpers for the mole's front paws.
 *
 * Claw orientation rule: paws and claws point GENERALLY FORWARD in the
 * mole's facing direction (+x when facing right, -x when facing left),
 * with a slight natural outward splay (upper paw slants slightly up-forward,
 * lower paw slightly down-forward).
 * During digging strokes, the claws rake forward into the dirt.
 */

/** Unit direction for a front paw's claw fan. Points generally forward in the facing direction. */
export function clawDirection(shoulderX: number, _shoulderY: number, pawX: number, pawY: number): [number, number] {
  // Mole facing: +1 right, -1 left
  const f = Math.sign(shoulderX || pawX) || 1;
  const isUpper = pawY < 0;

  // Claws point primarily forward in the mole's facing direction.
  // Upper paw splays slightly up-forward (-y in screen space);
  // Lower paw splays slightly down-forward (+y in screen space).
  const reach = (pawX * f) - 2.5; // ~0 at rest, -0.75..+0.75 during dig
  const splayAngle = isUpper ? -0.32 : 0.32; // ~18 degrees from horizontal
  const strokeMod = reach * (isUpper ? 0.12 : -0.12);
  const ang = splayAngle + strokeMod;

  const cx = f * Math.cos(ang);
  const cy = Math.sin(ang);
  return [cx, cy];
}
