// SPDX-License-Identifier: GPL-2.0-or-later
// The water: how wet the player's car is, and when it floods. This is the model of src/water.asm, worked out again
// here so that the tests can hold the program to it frame by frame.
//
// A car can wade. It is looked at in three points, its middle and 6 pixels ahead and behind, and each of them that
// is in the water makes it slower. With all three in, it floods: the player is out of it and swimming, and the car
// goes down where it is. How much slower it wades is in car-model.mjs (WADE), and how a flooded car sinks in
// traffic-model.mjs (SINK), as it is one of the traffic's cars from then on.
import { AXIS, direction16 } from './car-model.mjs';
import { kindAt } from './foot-model.mjs';

const WATER = 3; // a tile's kind

/**
 * water.update, once a pass, after the traffic has moved. On foot there is no car to look at. In a frame that moves
 * the screen a character it is not looked at either, and stays as wet as it was; `cell` is the character the window
 * was in before it moved. A car floods only if the traffic's tables have a place for it.
 */
export function waterStep(world, cell) {
  const { player, car, traffic, cam } = world;
  player.car = car; // (a test may have put a new car in the world's place)
  if (player.on) {
    car.wet = 0;
    return;
  }
  if (((cam.x >> 3) ^ cell[0]) & 31 || ((cam.y >> 3) ^ cell[1]) & 31) return;
  car.wet = wetness(car);
  if (car.wet < 3) return;
  const slot = player.constructor.place(traffic);
  if (slot < 0) return;
  // Out at its middle, swimming, and the car going down where it is.
  player.swim = 1;
  car.wet = 0;
  player.out(traffic, slot, [car.px, car.py], 1);
}

/** Thirds of the car in the water: its middle and the points 6 pixels ahead of and behind it. */
function wetness(car) {
  const [ox, oy] = AXIS[direction16(car.angle)];
  let n = 0;
  for (const t of [0, 1, -1]) if (kindAt(car.px + t * ox, car.py + t * oy) === WATER) n++;
  return n;
}
