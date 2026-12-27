// SPDX-License-Identifier: GPL-2.0-or-later
// The player: on foot, and getting in and out of cars. This is the model of src/foot.asm, worked out again here so
// that the tests can hold the program to it frame by frame.
//
// On foot the stick walks the player eight ways, slower through water, and buildings, trees and the edge of the city
// stop them an axis at a time, so that they slide along a wall. Fire does all the rest, as there is one button:
// pressed with the stick centred it gets into the nearest car within reach, or out of the one they are in, and any
// other press on foot is a shot, a stab or a punch (people-model.mjs).
//
// Start at Player.step, a pass of the main loop: it walks the player, or has the car take its own step
// (car-model.mjs). Then come getting in (enter) and out (leave), and the picture they are drawn with. A car changes
// hands here: getting in takes it out of the traffic's tables (traffic-model.mjs) and makes it the player's, with
// its driver assistance and its alarm, and getting out puts it back as a car with no driver.
//
// Whoever steps the models sets `heat` (heat-model.mjs), which taking a car adds to, and `jobs` (pickups-model.mjs),
// as the limo may be the car.
import { inARow } from './vice.mjs';
import { MAP_PIXELS, MAP_SIZE, PLAYER_PUNCH, assets } from './game.mjs';
import { direction16 } from './car-model.mjs';
import { TrafficCar } from './traffic-model.mjs';
import { H } from './heat-model.mjs';

/**
 * WALK and WALK_DIAGONAL: a frame's walk on each axis, straight and along a diagonal, in 1/256 pixel, 58 pixels a
 * second; and SWIM, the same swimming, 22 a second. STRIDE: how far a frame takes them through the walk's eight
 * poses, in 1/256 pose. SLOW: a car faster than this on either axis cannot be got out of (0.9 pixels a frame). REACH:
 * a car is within reach if a quarter of the distance squared is less than this (19 pixels). SOUTH: as far south as
 * they go, as further, their sprite would reach the black band under the city.
 */
export const F = {
  WALK: 297, WALK_DIAGONAL: 210, SWIM: 113, SWIM_DIAGONAL: 80, STRIDE: 184, SLOW: 230, REACH: 90,
  SOUTH: MAP_PIXELS - 11, COLOUR: 1 | 0x80, // white, multicolour
};
/** The way the stick points, by its direction bits (up 1, down 2, left 4, right 8): 0 east, clockwise in eighths. */
const WAY_OF = [-1, 6, 2, -1, 4, 5, 3, 4, 0, 7, 1, 0, -1, 6, 2, -1];
const WAY_X = [1, 1, 0, -1, -1, -1, 0, 1], WAY_Y = [0, 1, 1, 1, 0, -1, -1, -1];
/** The walk: the pose for each part of its cycle. */
const CYCLE = [2, 3, 4, 3, 2, 1, 0, 1];
const WALL = 1, WATER = 3; // a tile's kind (tools/assets.mjs)

// ---------- the ground ----------

/** What kind of ground pixel (x, y) of the city is. */
export const kindAt = (x, y) => assets.tiles[1280 + assets.map[(y >> 4) * MAP_SIZE + (x >> 4)]];

/**
 * foot.blocked: the player does not fit with their middle at pixel (x, y): one of the four corners 3 pixels
 * from it is in a wall or off the city, or it is further south than they go.
 */
export function blocked(x, y) {
  if (x - 3 < 0 || x + 3 >= MAP_PIXELS || y - 3 < 0 || y > F.SOUTH) return true;
  for (const cy of [y - 3, y + 3]) for (const cx of [x - 3, x + 3]) if (kindAt(cx, cy) === WALL) return true;
  return false;
}

// ---------- the player ----------

export class Player {
  /** The player starts in `car` (car-model.mjs), with fire counted as held, so that it must be let go of first. */
  constructor(car) {
    // on: 1 on foot, and then where they are, in 1/256 pixel, 24 bits, as the program keeps it, the way they face,
    // of eight, the walk's part and whether they swim. fireWas: fire was held in the last pass; arm: frames left with
    // the arm out (people-model.mjs sets it). The picture (frames.asm): held, the frames the two buffers hold (-1:
    // none); shown, the one shown from last; and drawn, the 63 bytes drawn this pass (null in the car).
    Object.assign(this, { car, on: 0, x: 0, y: 0, face: 0, phase: 0, swim: 0, fireWas: 1, arm: 0 });
    Object.assign(this, { held: [-1, -1], shown: 0, drawn: null });
  }
  /** Where the player is, in pixels: on foot, or their car. */
  get px() {
    return this.on ? this.x >> 8 : this.car.px;
  }
  get py() {
    return this.on ? this.y >> 8 : this.car.py;
  }

  /**
   * One pass of the main loop with the joystick held as given (JOY bits). `busy`: the frame works out colour memory.
   * Fire pressed in one of those counts as pressed in the next, which never is one: getting out there made the
   * frame late (#205). `people` (people-model.mjs) has the blows.
   */
  step(bits, traffic, busy = false, people = null) {
    if (this.arm) this.arm--;
    const fire = bits & 16 ? 1 : 0;
    const pressed = fire && !this.fireWas; // just pressed
    const press = pressed && !busy;
    const use = press && !(bits & 15); // with the stick centred
    this.fireWas = pressed && busy ? 0 : fire;
    if (this.on) {
      this.walk(bits);
      if (use) this.enter(traffic);
      // With no car to get into, fire fights; but nobody fights in the water.
      if (this.on && press && !this.swim) people?.fire(this);
    } else {
      // Out first if they can be, the car left where it is; else its frame.
      if (use) this.leave(traffic);
      if (!this.on) this.car.step(bits, traffic, busy);
    }
  }
  /** A step the way the stick points, an axis at a time; standing still starts the walk's cycle again. */
  walk(bits) {
    this.swim = kindAt(this.px, this.py) === WATER ? 1 : 0;
    const way = WAY_OF[bits & 15];
    if (way < 0) {
      this.phase = 0;
      return;
    }
    this.face = way;
    this.phase = (this.phase + F.STRIDE) & 0xffff;
    const amount = [F.WALK, F.WALK_DIAGONAL, F.SWIM, F.SWIM_DIAGONAL][(way & 1) | (this.swim << 1)];
    const stuck = blocked(this.px, this.py); // inside a wall: free to walk, or they could never leave
    if (WAY_X[way]) {
      const next = (this.x + WAY_X[way] * amount) & 0xffffff;
      if (stuck || !blocked(next >> 8, this.py)) this.x = next;
    }
    if (WAY_Y[way]) {
      const next = (this.y + WAY_Y[way] * amount) & 0xffffff;
      if (stuck || !blocked(this.px, next >> 8)) this.y = next;
    }
  }

  // ---------- getting in ----------

  /** The car within reach that is nearest, as its place in the traffic's tables, or -1. */
  reach(traffic) {
    let best = -1, bestQ = F.REACH;
    for (let i = traffic.n - 1; i >= 0; i--) {
      const c = traffic.cars[i];
      if (!c.on || !c.hp) continue; // nobody can get into a car that flooded or burnt out
      const dx = Math.abs(c.px - this.px), dy = Math.abs(c.py - this.py);
      if (dx >= 20 || dy >= 20) continue;
      const q = ((dx * dx) >> 2) + ((dy * dy) >> 2);
      if (q >= bestQ) continue;
      bestQ = q;
      best = i;
    }
    return best;
  }
  /**
   * Into the car within reach, if there is one. It becomes the player's as it is: the way its picture faces, its
   * speed along its lane, its colour, and on Sleazeburg128 its driver assistance and its alarm (radio.got). It
   * leaves the traffic's tables. Taking it from a driver is a crime (theft).
   */
  enter(traffic) {
    const i = this.reach(traffic);
    if (i < 0) return;
    const c = traffic.cars[i], car = this.car;
    this.jobs?.carTaken(i); // (the limo job's: jobs.car_taken)
    traffic.stolen = c.cop || c.patrol ? 1 : 0; // a police car, chasing or on patrol: a stolen one (police.cruiser)
    traffic.mineOn = (c.lit ?? 0) & 1; // (its switch, the player's now, no longer answering a call: police.take_cop)
    if (c.cruise) this.theft(traffic.stolen);
    const v = (c.dir & 2 ? -c.sp * 2 : c.sp * 2) || 0; // (never -0)
    const along = c.dir & 1 ? { vx: 0, vy: v } : { vx: v, vy: 0 };
    Object.assign(car, { x: c.x, y: c.y, angle: c.face << 12, ...along, colour: c.col, spin: 0, hp: c.hp });
    traffic.cars[i] = new TrafficCar({ on: 0 });
    if (traffic.mine === i) traffic.mine = 0xff;
    car.assist = traffic.assist[i];
    traffic.carCop = traffic.stolen;
    if (traffic.alarmCar === i) traffic.alarmCar = traffic.n;
    this.on = 0;
    if (((car.assist ?? 0) & 0x3f) !== 1) this.heat?.cams?.said(); // (foot.hint's line, unless anti-theft's says no)
    this.jobs?.saidGot(); // (and NICE LIMO after it)
  }
  /**
   * The heat for a car taken from its driver: 4, or 16 for a police car's (`cop`), whose heat goes straight up to
   * level 2 in the one rise if it was below (mselin/gta-c64#126). On Sleazeburg128 it is 16 for a camera to boost,
   * and level 2's start at least, boosted or not (jack_heat).
   */
  theft(cop) {
    const h = this.heat;
    if (!h) return;
    if (!cop) return h.add(2 * 4);
    const toTwo = h.level < 2 ? H.LEVELS[2] - h.points : 0;
    if (!h.cams) return h.add(Math.max(2 * 16, toTwo));
    if (h.level < 2) h.cams.least = toTwo & 255;
    h.add(2 * 16);
  }

  // ---------- getting out ----------

  /** Out of the car, if it is slow enough, the traffic's tables have a place for it, and there is room to stand. */
  leave(traffic) {
    const car = this.car;
    if (Math.abs(car.vx) > F.SLOW || Math.abs(car.vy) > F.SLOW) return;
    const slot = Player.place(traffic);
    if (slot < 0) return;
    const at = this.spot();
    if (!at) return;
    this.out(traffic, slot, at, 0);
  }
  /** A free place in the traffic's tables for a car the player leaves: the last one free, or -1. */
  static place(traffic) {
    for (let i = traffic.n - 1; i >= 0; i--) if (!traffic.cars[i].on) return i;
    return -1;
  }
  /** Where the player would stand getting out of the car: [x, y] in pixels, or null if there is nowhere. */
  spot() {
    const car = this.car, k = direction16(car.angle);
    for (const [turn, away] of [[4, 12], [12, 12], [8, 18], [0, 18]]) { // right, left, behind, in front
      const a = (((k + turn) & 15) * Math.PI) / 8;
      const x = (car.px + Math.round(away * Math.cos(a))) & 0xffff,
        y = (car.py + Math.round(away * Math.sin(a))) & 0xffff;
      if (!blocked(x, y)) return [x, y];
    }
    return null;
  }
  /**
   * foot.out_here: the player out at pixel `at`, facing as the car does, and the car in place `slot` of the
   * traffic's tables, where it is, with no driver, lying along whichever axis is nearer; `sink` 1 if it flooded.
   *
   * A police car the player drove is one still, empty (wreck 2), its switch as the player left it, but off with no
   * heat, and the siren quiet then (police.left_car); and getting out ends its being stolen. On Sleazeburg128 the
   * driver assistance stays with the car, as far as it has counted, and so does its alarm (radio.park).
   */
  out(traffic, slot, at, sink) {
    const car = this.car, k = direction16(car.angle);
    Object.assign(this, { on: 1, x: at[0] << 8, y: at[1] << 8, phase: 0, face: ((k + 1) >> 1) & 7 });
    const cop = traffic.stolen ?? 0, heat = this.heat?.level ?? 0;
    traffic.cars[slot] = new TrafficCar({
      x: car.x, y: car.y, dir: ((k + 2) >> 2) & 3, sp: 0, cruise: 0, face: k, col: car.colour,
      wreck: 1 + cop, sink, cop, lit: cop && heat ? traffic.mineOn : 0, hp: sink ? 0 : car.hp,
    });
    car.hp = 0; // (on foot, no car of theirs: damage.got_out)
    traffic.assist[slot] = car.assist;
    if (traffic.alarmCar === traffic.n) traffic.alarmCar = slot;
    if (cop && !heat) traffic.wail = traffic.tone = 0;
    traffic.stolen = 0;
    traffic.mine = slot;
    this.jobs?.carLeft(slot, sink); // (jobs.car_left: the limo kept)
    car.vx = car.vy = 0;
    this.heat?.cams?.said(); // (foot.hint)
  }

  // ---------- the picture ----------
  // Fifty frames, of which the program file holds sixteen. The rest are those flipped, made when one is wanted.

  /** Which of the 50 frames (tools/assets.mjs) they are drawn with: `tick` is the traffic's, after its step. */
  frame(tick) {
    if (this.swim) return 40 + ((tick >> 4) & 1);
    if (this.arm) return PLAYER_PUNCH + this.face;
    return this.face * 5 + CYCLE[(this.phase >> 8) & 7];
  }
  /** The picture they should be drawn with: its 63 bytes. */
  bitmap(tick) {
    const f = this.frame(tick);
    return assets.player.subarray(f * 64, f * 64 + 63);
  }
  /**
   * foot.show, as frames.point picks the picture (`quiet`: a pass with no colour memory to work out and the
   * screen not moving a character). A frame flipped from one of the sixteen is made into a buffer, which takes
   * time, so only in a quiet pass; in another the picture stays as it was, or after the car is the frame it is
   * made from, as it is.
   */
  draw(tick, quiet) {
    const f = this.frame(tick), before = this.drawn;
    this.drawn = this.bitmap(tick);
    if (!(assets.playerMade[f] & 3)) return;
    let b = this.held.indexOf(f);
    if (b < 0) {
      if (!quiet) {
        if (!before) this.drawn = Player.stored(assets.playerMade[f] >> 2);
        else this.drawn = before;
        return;
      }
      b = this.shown ^ 1;
      this.held[b] = f;
    }
    this.shown = b;
  }
  /** One of the sixteen frames the program file holds. */
  static stored(n) {
    const f = [...assets.playerMade].indexOf(n * 4);
    return assets.player.subarray(f * 64, f * 64 + 63);
  }
  /** Their state as the tests compare it. In a car, where they are on foot means nothing. */
  get state() {
    if (!this.on) return { on: 0, fireWas: this.fireWas };
    return { on: 1, x: this.x, y: this.y, face: this.face, phase: this.phase, swim: this.swim, fireWas: this.fireWas,
      arm: this.arm };
  }
}

/** The same, read from the program. */
export async function readPlayer(vice, L) {
  inARow(L, 'foot.on', 'foot.fire_was', 11, 'readPlayer expects on, pos, face, phase, swim and fire_was');
  const b = await vice.read(L['foot.on'], 12);
  if (!b[0]) return { on: 0, fireWas: b[11] };
  const [arm] = await vice.read(L['foot.arm'], 1);
  return { on: b[0], x: b[1] | (b[2] << 8) | (b[3] << 16), y: b[4] | (b[5] << 8) | (b[6] << 16), face: b[7],
    phase: b[8] | (b[9] << 8), swim: b[10], fireWas: b[11], arm };
}
