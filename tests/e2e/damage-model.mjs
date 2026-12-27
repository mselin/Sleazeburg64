// SPDX-License-Identifier: GPL-2.0-or-later
// What cars take. This is the model of src/damage.asm's sums, worked out again here from the design (specs/design.md
// in mselin/gta-c64) so that the tests can hold the program to it frame by frame. What an explosion does to what is
// near it is World.blowUp, in play.mjs, as it is about everything at once.
//
// A car's `hp`, the player's (car-model.mjs) and the traffic's (traffic-model.mjs) alike, is its health in hundredths
// of what its kind can take, 1 to 100; more than 100, it is on fire, with the rest the frames left; and 0, it is past
// harming, burnt out or flooded. On foot, the player's own is 0.

export const DAMAGE = {
  WHOLE: 100, BURNS: 130, SMOKES: 45, BLACK_SMOKE: 20, SLOW: 40, WHITE_HOT: 10, BLAST: 28, BLAST_HURTS: 60, WORTH: 5,
};
/** What each kind of car can take in the design's points (js/config.js there), and its weight. The player's is sports. */
export const KINDS = {
  car: { hp: 100, m: 1 }, police: { hp: 140, m: 1.1 }, limo: { hp: 170, m: 1.5 }, own: { hp: 80, m: 0.85 },
};
/** `points` of the design's damage to a car of `kind`, in hundredths of its health. */
const hundredths = (points, kind) => Math.round((100 * points) / KINDS[kind].hp);
/** The player's bullet, an officer's on the player's car, and an explosion near. */
export const shotTakes = (kind) => hundredths(kind === 'own' ? 7 : 20, kind);
export const blastTakes = (kind) => hundredths(55, kind);

/** How far speed v (1/256 pixel a frame) is over `least`, in sixteenths of a pixel a frame (damage.excess). */
const excess = (v, least) => Math.max(0, Math.abs(v) - least) >> 4;
/** Into a wall at v: the design's (speed - 35) * 0.14 (damage.wall_hit). */
export function wallTakes(v) {
  const half = excess(v, 180) >> 1;
  return half + Math.floor(half / 8 + 0.5);
}
/**
 * The player's car and another, closing at v: the design's (closing - 40) * 0.22, the lighter taking more. The
 * player's loses 1 for each 16th; the other's share is in shifts, near the design's (damage.crash).
 */
const SHARE = { car: (q) => (q >> 1) + (q >> 3), police: (q) => (q >> 2) + (q >> 3), limo: (q) => q >> 2, own: (q) => q };
export const crashTakes = (v, kind) => SHARE[kind](excess(v, 205));

/** `car` loses n of its health, and with none left is on fire; true if that has just begun (damage.hurt). */
export function hurt(car, n) {
  if (!car.hp || car.hp > DAMAGE.WHOLE) return false;
  car.hp -= n;
  if (car.hp > 0) return false;
  car.hp = DAMAGE.WHOLE + DAMAGE.BURNS;
  return true;
}
export const isSlow = (car) => car.hp > DAMAGE.WHOLE || car.hp < DAMAGE.SLOW;

/** The colour a car of health `hp` and its `own` colour is shown in, `tick` the traffic's (damage.tint). */
export function tint(hp, own, tick) {
  if (!hp) return 0;
  if (hp > DAMAGE.WHOLE + DAMAGE.WHITE_HOT) return [7, 8, 2, 8][(tick >> 2) & 3]; // yellow, orange, red
  if (hp > DAMAGE.WHOLE) return 1;
  if (hp >= DAMAGE.SMOKES || tick & 12) return own;
  return hp < DAMAGE.BLACK_SMOKE ? 0 : 12; // smoke: black or grey
}
