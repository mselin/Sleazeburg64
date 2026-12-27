// SPDX-License-Identifier: GPL-2.0-or-later
// The traffic: the cars that drive the streets, the police's among them, and the list of sprites that shows them.
// This is the model of src/traffic.asm, of the parts of src/police.asm that are about its cars, and of the sprite
// multiplexer (src/sprites.asm), worked out again here so that the tests can hold the program to it frame by frame.
//
// The streets are a grid: every twelfth pair of tile rows and of tile columns is road, so a road is 32 pixels wide,
// and a crossing, where two meet, comes every 192. Cars keep to the right, each way in its own lane. A car drives
// straight along its lane, decides where to go as it drives into a crossing, and turns as it reaches the lane it is
// turning into. It stops for what is in front of it in its lane, a car or someone on foot. Traffic cars do not
// collide with each other; the player's car bounces off them, and one it hits hard becomes a wreck, knocked the way
// it was hit.
//
// Units: a position is in 1/256 pixel, a speed in 1/128 pixel a frame. Directions are 0 east, 1 south, 2 west,
// 3 north, so bit 0 is the axis (0 x, 1 y) and bit 1 the sign.
//
// Start at Traffic.step, a frame of it all. The parts then come in this order:
//
//   Driving                     move, speed, along, and a wreck's stop (slide)
//   At a crossing               enter, chase
//   What is in the way          look
//   Coming and going            farAway, trySpawn
//   The player's car hits one   nearby, bump, hit, push
//   The police's cars           patrols, watch, and their lights: litSwitch, ownSwitch, makeLit
//   What is seen                show
//   The random numbers          Rnd
//   The multiplexer             plan
//
// Whoever steps the models sets `heat` (heat-model.mjs) and `people` (people-model.mjs); play.mjs's World has the
// rest of the police.
import { DAMAGE, crashTakes, hurt, tint } from './damage-model.mjs';
import { CAR_SPRITE, MAP_PIXELS, assets, barBitmap } from './game.mjs';

/**
 * How the cars drive: what they gain and lose a frame (ACCEL, BRAKE), and CRUISE_MIN, the least one cruises at (120
 * to 183, 47 to 71 pixels a second). Slower than SLOW for HELD frames, a car has been held up long enough, and drives
 * on without looking for GHOST frames, so that cars waiting for each other at a crossing cannot wait for ever. How
 * far ahead a car looks for a car (AHEAD_MIN to AHEAD_MAX), and how far to the side (SIDE); and P_AHEAD and P_SIDE,
 * the same for someone on foot.
 *
 * How they come and go: a car further from the player than FAR_X or FAR_Y goes. A new one comes with none within NEAR
 * of it both ways, no other for SPAWN_GAP frames, and not where it would be on the screen, with 30 pixels to spare
 * (SHOWN_X, SHOWN_Y).
 *
 * Hit by the player's car at HARD (1/256 pixel a frame) one is a wreck, and at RAM it is ramming. BOX_LONG and
 * BOX_SHORT are half a car's length and width, and NEAR_BOX how near the player's car one must be to be looked at.
 */
export const T = {
  ACCEL: 4, BRAKE: 11, CRUISE_MIN: 120, SLOW: 8, HELD: 175, GHOST: 80,
  AHEAD_MIN: 4, AHEAD_MAX: 36, SIDE: 8, P_AHEAD: 26, P_SIDE: 9,
  FAR_X: 400, FAR_Y: 320, NEAR: 37, SPAWN_GAP: 16, SHOWN_X: 182, SHOWN_Y: 110,
  HARD: 180, RAM: 205, BOX_LONG: 10, BOX_SHORT: 5, NEAR_BOX: 31,
};
/** Where each way's lane is, in pixels from the road's west or north edge. */
const LANES = [24, 8, 8, 24];
/** Which road a new car comes on, from the player's: as likely this one as one of the two beside it. */
const KOFF = [-1, 0, 1, 0];
// purple, green, orange, light red, light green, light blue, cyan, yellow
const COLOURS = [4, 5, 8, 10, 13, 14, 3, 7];
/** The crossing a tile's row or column belongs to, and where road k starts, in pixels. */
const div12 = (t) => Math.floor(t / 12);
const road = (k) => k * 192;
/** The kinds of tile (tools/assets.mjs) a wreck does not slide onto: walls and water. */
const STOPS = [1, 3];
const w16 = (v) => v & 0xffff;

/** A car that flooded (water.asm): the last frame it is awash, under the water, and going down at all. */
export const SINK = { AWASH: 60, UNDER: 150, DONE: 200 };

/** A car's kind by its mass, against the player's, which is a sports car: `share` of the push is what it takes. */
const PLAYER_MASS = 0.85;
const share = (mass) => (1.3 * PLAYER_MASS) / (PLAYER_MASS + mass);
/** What the C64 takes of |v| for a car's sp, which is half its pixels a frame, in shifts: near half the share. */
export const PUSH = {
  car: { by: (q) => q + (q >> 2), half: share(1) / 2 },
  police: { by: (q) => q + (q >> 3), half: share(1.1) / 2 },
  limo: { by: (q) => q, half: share(1.5) / 2 },
};

// ---------- the traffic ----------

/** One traffic car. Positions are in 1/256 pixel along both axes; only the axis it moves on has a fraction. */
export class TrafficCar {
  constructor(fields) {
    // dir: the way it drives; sp: its speed, and cruise the speed it wants (0: no driver); face: the way its picture
    // faces, of sixteen. turn: the turn it has decided on (0xff: none), and ta where on its lane it turns; entered:
    // it is in another tile. blocked: something is in its way; held: how long it has been held up; ghost: the frames
    // it goes without looking. wreck: 1 a wreck, or any car with no driver; 2 a police car its officer got out of.
    // sink: 0, or for a car that flooded the frames since, from 1 (water.asm). The police's: cop, chasing; patrol;
    // and lit, the switch for its lights and siren (police.lit_on). hp: how it is (damage-model.mjs).
    const drive = { on: 1, x: 0, y: 0, dir: 0, sp: 0, cruise: 0, face: 0, col: 0, turn: 0xff, ta: 0, entered: 0 };
    const state = { blocked: 0, held: 0, ghost: 0, wreck: 0, sink: 0, cop: 0, patrol: 0, lit: 0, hp: 100 };
    Object.assign(this, drive, state, fields);
  }
  get px() {
    return this.x >> 8;
  }
  get py() {
    return this.y >> 8;
  }
  /** Whether it lies nearer north to south than east to west, as its picture does: a wreck may slide sideways. */
  get lies() {
    return ((this.face + 2) & 4) !== 0;
  }
}

export class Traffic {
  /**
   * `cars` is how much traffic there can be (CARS). The tables have one more place than that (n: SLOTS), so
   * that a car the player leaves always has somewhere to go. `spawn` false: no new cars appear. `modern`:
   * Sleazeburg128 on modern, whose cars have driver assistance.
   */
  constructor({ cars = 5, spawn = true, modern = false } = {}) {
    this.limit = cars;
    this.n = cars + 1;
    this.spawn = spawn;
    this.cars = Array.from({ length: this.n }, () => new TrafficCar({ on: 0 }));
    // The places of two cars that stay however far the player goes, or 0xff: the car the player left last, and the
    // job's limo (jobs.limo; pickups-model.mjs sets it).
    this.mine = 0xff;
    this.limo = 0xff;
    // The counts: frames, the frames that looked around (turns), the car the next list starts from, and the frames
    // before a new car may be tried for.
    this.rnd = new Rnd();
    Object.assign(this, { tick: 0, turns: 0, rot: 0, spawnWait: 0 });
    // since: the frames the fires have to count (damage.since). Whoever steps the models sets own, the player's car,
    // and blowUp, what becomes of the car in place k (n the player's), true if the player is down (play.mjs).
    Object.assign(this, { since: 1, own: null, blowUp: null });
    // The police (src/police.asm): the heat (none: no heat), the frames before another can appear, whether one is
    // near the player this frame, and whether a patrol car is; the siren's sound (wail, tone).
    Object.assign(this, { heat: null, chaseWait: 0, around: 0, patrolNear: 0, wail: 0, tone: 0 });
    // The police car the player drives: whether they do, its switch (police.mine_on), and Space last time
    // (police.space_down).
    Object.assign(this, { stolen: 0, mineOn: 0, spaceDown: 0 });
    // A lit police car's bar's frames (police.make_lit): the way (face & 7) each of the three is for (-1: none
    // made), a way wanted, which the last list showed, the frames with heat (the flashing), and whether show works
    // the colours out.
    this.lit = { dir: [-1, -1, -1], want: -1, used: 0, blink: 0, hooked: false };
    // Sleazeburg128 on modern: each place's driver assistance (radio.assist, src/dial.asm; assist-model.mjs), which
    // stays as it was when the car in it goes, until a new car or one the player leaves comes there; and the car
    // whose alarm sounds (radio.alarm_car: n the player's, 0xff none), and whether that is a police car (car_cop).
    this.modern = modern;
    this.assist = Array(this.n).fill(0);
    Object.assign(this, { alarmCar: 0xff, carCop: 0 });
  }

  /**
   * One frame, after the player (at pixel px, py: their car, or on foot) and the window (cam) have moved. Every car
   * moves. The rest is for a frame with time to spare, so not a busy one, which works out colour memory: deciding at
   * a crossing, for each fourth car by turns looking ahead and going if it is far away, and one try in four at a new
   * car.
   */
  step(px, py, cam, busy) {
    this.tick = (this.tick + 1) & 255;
    this.player = { px, py };
    for (const c of this.cars) if (c.on) this.move(c);
    if (busy) {
      this.since++;
      return;
    }
    this.fires();
    this.turns = (this.turns + 1) & 255;
    this.cars.forEach((c, i) => {
      if (!c.on) return;
      if (c.entered) {
        c.entered = 0;
        if (c.wreck) this.slide(c);
        else this.enter(c);
      }
      if (((i + this.turns) & 3) === 0) {
        if (!c.ghost && !c.wreck) this.look(c);
        if (i !== this.mine && i !== this.limo) this.farAway(c);
      }
    });
    if (!this.spawn) return;
    if (this.spawnWait) {
      this.spawnWait--;
      return;
    }
    if ((this.turns & 3) === 2) this.trySpawn(cam);
  }

  /** damage.fires: each fire has `since` frames less to go, and at none the car blows up. */
  fires() {
    for (let k = this.n; k >= 0; k--) {
      const c = k === this.n ? this.own?.() : this.cars[k];
      if (!c || c.on === 0 || c.hp <= DAMAGE.WHOLE) continue;
      c.hp -= this.since;
      if (c.hp <= DAMAGE.WHOLE && this.blowUp?.(k)) break;
    }
    this.since = 1;
  }

  // ---------- driving ----------

  /**
   * A frame of car `c`. One with no driver rolls to a stop, and that is all. At rest, as a car the player left is
   * from the start, there is nothing to do, but for one that flooded to go down.
   */
  move(c) {
    delete c.d; // (a rammed car's traffic.dlo: play.mjs shove; new_speed sets it again from here)
    if (c.wreck) {
      if (!c.sp) {
        if (c.sink && c.sink < SINK.DONE) c.sink++;
        return;
      }
      c.sp = Math.max(0, c.sp - T.BRAKE);
    } else this.speed(c);
    this.along(c);
  }
  /** Its speed: down to a stop if something is in the way, else up or down to its own. */
  speed(c) {
    if (c.ghost) c.ghost--;
    let want = null;
    if (c.blocked && !c.ghost) want = 0;
    else if (c.sp !== c.cruise) want = c.cruise;
    if (want !== null) {
      if (c.sp < want) {
        const n = c.sp + T.ACCEL;
        c.sp = n > 255 || n >= want ? want : n;
      } else if (c.sp > want) {
        const n = c.sp - T.BRAKE;
        c.sp = n < 0 || n < want ? want : n;
      }
      if (c.sp < T.SLOW) {
        c.held = (c.held + 1) & 255;
        if (c.held >= T.HELD) {
          c.ghost = T.GHOST;
          c.held = 0;
        }
      } else c.held = 0;
    }
  }
  /**
   * Along its lane, and round the corner if it is turning: all at once as it reaches the lane, and the picture turns
   * after it, a step every other frame. Reaching another tile (entered) is what makes it look for a crossing.
   */
  along(c) {
    const axis = c.dir & 1 ? 'y' : 'x';
    const back = c.dir & 2;
    const old = (c[axis] >> 8) & 255;
    c[axis] = (c[axis] + (back ? -1 : 1) * c.sp * 2) & 0xffffff;
    const pixel = c[axis] >> 8;
    if (c.turn !== 0xff) {
      if (back ? c.ta >= pixel : pixel >= c.ta) {
        c[axis] = c.ta << 8;
        c.dir = c.turn;
        c.turn = 0xff;
      }
    } else if (((pixel & 255) ^ old) & 0xf0) c.entered = 1;
    if (!(this.tick & 1) && !c.wreck) {
      const diff = (c.dir * 4 - c.face) & 15;
      if (diff) c.face = (diff < 8 ? c.face + 1 : c.face - 1) & 15;
    }
  }

  /** A wreck in another tile, or just hit: it stops there if the next tile on is a wall, water or off the city. */
  slide(c) {
    const [dx, dy] = [[1, 0], [0, 1], [-1, 0], [0, -1]][c.dir];
    const tx = (c.px >> 4) + dx, ty = (c.py >> 4) + dy;
    const size = MAP_PIXELS >> 4, off = tx < 0 || ty < 0 || tx >= size || ty >= size;
    if (off || STOPS.includes(assets.tiles[5 * 256 + assets.map[ty * size + tx]])) c.sp = 0;
  }

  // ---------- at a crossing ----------

  /**
   * In another tile: if that is the first of a crossing, where to go, on, left or right, never back and never off
   * the city. Straight on half the time if it can, else any way it can go, straight on included. A police car with
   * heat on goes after the player.
   */
  enter(c) {
    const vertical = c.dir & 1, back = c.dir & 2;
    const tile = (vertical ? c.py : c.px) >> 4;
    if (tile % 12 !== (back ? 1 : 0)) return;
    const ka = div12(tile), kc = div12((vertical ? c.px : c.py) >> 4);
    const ix = vertical ? kc : ka, iy = vertical ? ka : kc;
    const ways = [];
    for (let d = 0; d < 4; d++) {
      if (d === (c.dir ^ 2)) continue;
      const k = d & 1 ? iy : ix;
      if (d < 2 ? k >= 8 : k === 0) continue;
      ways.push(d);
    }
    let nd;
    if (c.cop && this.heat?.level) nd = this.chase(c, ways);
    else {
      if (ways.includes(c.dir) && this.rnd.next() < 128) return; // straight on
      nd = ways[(this.rnd.next() * ways.length) >> 8];
    }
    if (nd === c.dir) return;
    c.turn = nd;
    c.ta = road(ka) + LANES[nd];
  }
  /**
   * police.chasing: the way that closes the longer gap to the player, else the other, else straight on, else the
   * first.
   */
  chase(c, ways) {
    const dx = (this.player.px - c.px) << 16 >> 16, dy = (this.player.py - c.py) << 16 >> 16;
    let first = dx < 0 ? 2 : 0, second = dy < 0 ? 3 : 1;
    if (Math.abs(dx) < Math.abs(dy)) [first, second] = [second, first];
    for (const d of [first, second, c.dir]) if (ways.includes(d)) return d;
    return ways[0];
  }

  // ---------- what is in the way ----------

  /** Whether something is in front of car `c` in its lane: a car, the player (their car, or on foot), or a person. */
  look(c) {
    const along = c.dir & 1 ? 'py' : 'px', across = c.dir & 1 ? 'px' : 'py', back = c.dir & 2;
    c.blocked = 0;
    for (const o of this.others(c)) {
      const f = w16(back ? c[along] - o[along] : o[along] - c[along]);
      if (f < T.AHEAD_MIN || f > T.AHEAD_MAX) continue;
      if (w16(o[across] - c[across] + T.SIDE) > 2 * T.SIDE) continue;
      c.blocked = 1;
      return;
    }
    // And the passers-by (people-model.mjs, set by whoever steps the models), nearer.
    for (const p of this.people?.crossing ? this.people.people : []) {
      if (!p.on) continue;
      const f = w16(back ? c[along] - p[along] : p[along] - c[along]);
      if (f < 1 || f > T.P_AHEAD) continue;
      if (w16(p[across] - c[across] + T.P_SIDE) > 2 * T.P_SIDE) continue;
      c.blocked = 1;
      return;
    }
  }
  /** Every car the program looks at: the traffic cars that are on, then the player's car. */
  others(c) {
    const list = this.cars.filter((o) => o.on && o !== c).map((o) => ({ px: o.px, py: o.py }));
    list.push(this.player);
    return list;
  }

  // ---------- coming and going ----------

  /** A car far from the player goes. */
  farAway(c) {
    const { px, py } = this.player;
    if (w16(c.px - px + T.FAR_X) > 2 * T.FAR_X || w16(c.py - py + T.FAR_Y) > 2 * T.FAR_Y) c.on = 0;
  }
  /**
   * A new car, if one may appear and the place picked at random will do. With `limit` cars about there are enough,
   * and a new car never takes the last place in the tables. With heat it is a police car (police.new_car), else 18
   * times in 256 one on patrol (police.ON_PATROL).
   */
  trySpawn(cam) {
    if (!this.allowed()) return;
    if (this.cars.filter((c) => c.on).length >= this.limit) return;
    const slot = this.cars.slice(0, this.limit).map((c) => c.on).lastIndexOf(0);
    if (slot < 0) return;
    const r = this.rnd.next(), dir = r & 3;
    const at = this.newPlace(dir, (r >> 2) & 3, cam);
    if (!at) return;
    const own = this.rnd.next();
    let cruise = T.CRUISE_MIN + (own & 63), col = COLOURS[(r >> 4) & 7], cop = 0, patrol = 0;
    if (this.heat?.level) [cruise, col, cop, this.chaseWait] = [255, 1, 1, 110];
    else if (this.rnd.next() < 18) [col, patrol] = [1, 1];
    this.cars[slot] = new TrafficCar({
      x: at[0] << 8, y: at[1] << 8, dir, sp: cruise, cruise, face: dir * 4, col, cop, patrol,
    });
    this.assist[slot] = this.modern ? 0x7e | cop | patrol : 0; // (radio.fit: for bank 1 to roll, 0x7f a police car)
    this.spawnWait = T.SPAWN_GAP;
  }
  /**
   * Where a car driving `dir` would appear: in its lane, on the road nearest the player or one beside it (`which`),
   * at random along it. Null if that will not do: off the city, near a crossing, on the screen, or too near a car or
   * the player.
   */
  newPlace(dir, which, cam) {
    const vertical = dir & 1, { px, py } = this.player;
    const k = Math.max(0, Math.min(8, div12(((vertical ? px : py) + 80) >> 4) + KOFF[which]));
    const across = road(k) + LANES[dir];
    const r = this.rnd.next();
    const along = w16((vertical ? py : px) + ((r << 24) >> 24) * 3);
    const nx = vertical ? across : along, ny = vertical ? along : across;
    if (w16(along - 40) > MAP_PIXELS - 80) return null; // outside the city
    if (((((along >> 4) & 255) % 12) - 3 & 255) >= 8) return null; // near a crossing
    const shown = (d, middle, reach) => w16(d + reach - 1 - middle) < 2 * reach - 1;
    if (shown(nx - cam.x, 152, T.SHOWN_X) && shown(ny - cam.y, 80, T.SHOWN_Y)) return null;
    const tooNear = (o) => w16(o.px - nx + T.NEAR) <= 2 * T.NEAR && w16(o.py - ny + T.NEAR) <= 2 * T.NEAR;
    return this.others(null).some(tooNear) ? null : [nx, ny];
  }
  /** police.allowed: with heat, a car may appear only as a police car, when one is due. (Empty ones do not chase.) */
  allowed() {
    if (!this.heat?.level) return true;
    return !this.chaseWait && this.cars.filter((c) => c.on && c.cop && !c.wreck).length < this.heat.level;
  }

  // ---------- the player's car runs into one ----------
  // car-model.mjs calls these as it moves: first which cars are near, once, then each axis against those.

  /** Before the player's car moves (traffic.nearby): the cars within NEAR_BOX of it either way. */
  nearby(px, py) {
    this.near = [];
    this.cars.forEach((c, i) => {
      if (c.on && !c.sink && Math.abs(c.px - px) <= T.NEAR_BOX &&
        Math.abs(c.py - py) <= T.NEAR_BOX) this.near.push(i);
    });
  }
  /**
   * traffic.bump: moving the player's car on one axis from mo to mn (pixels; oth across), with its three
   * points at these offsets along and across, does it run into a car? Its index, or -1; and `point`, which of
   * the three ran into it (0 the middle, 1 the back, 2 the front). Only a move that takes it nearer runs into one,
   * so a car it is in already lets it out.
   */
  bump(isX, mo, mn, oth, along, across) {
    for (const k of this.near) {
      const c = this.cars[k];
      const long = c.lies !== isX; // lying along the axis moving
      const reachA = 4 + (long ? T.BOX_LONG : T.BOX_SHORT), reachC = 4 + (long ? T.BOX_SHORT : T.BOX_LONG);
      const ka = isX ? c.px : c.py, kc = isX ? c.py : c.px;
      const dn = ka - mn, dc = kc - oth;
      if (!(Math.abs(ka - mo) > Math.abs(dn))) continue; // only a move that takes it nearer
      for (const y of [2, 1, 0]) {
        if (Math.abs(dn - along[y]) <= reachA && Math.abs(dc - across[y]) <= reachC) {
          this.point = y; // (Y: which of its points, for car.spin_hit)
          return k;
        }
      }
    }
    return -1;
  }
  /**
   * traffic.hit: the player's car ran into car k at velocity v (1/256 pixel a frame) on an axis (x if `isX`). From
   * HARD it is a wreck, pushed the way it was hit, and this gives back true; from RAM, ramming: 9 for a police car
   * with an officer in it, 2 for one with a driver, 0.5 for none.
   */
  hit(k, v, isX, own) {
    const c = this.cars[k], halves = c.wreck ? 1 : c.cop ? 2 * 9 : 2 * 2, speed = Math.abs(v);
    if (speed < T.HARD) return false;
    const kind = this.kind(k);
    const dir = (isX ? 0 : 1) + (v < 0 ? 2 : 0), sp = Math.min(255, PUSH[kind].by(speed >> 2));
    Object.assign(c, { wreck: 1, turn: 0xff, ghost: 0, blocked: 0, dir, sp });
    if (speed >= T.RAM) this.crash(k, v, own);
    this.slide(c);
    if (speed >= T.RAM) this.heat?.add(halves);
    return true;
  }
  /** What the car in place k is: an ordinary car, a police car or the job's limo (damage.kind). */
  kind(k) {
    return k === this.limo ? 'limo' : this.cars[k].cop || this.cars[k].patrol ? 'police' : 'car';
  }
  /** damage.crash: the player's car `own` and the one in place k, closing at v, are both the worse for it. */
  crash(k, v, own) {
    hurt(this.cars[k], crashTakes(v, this.kind(k)));
    if (hurt(own, crashTakes(v, 'own'))) own.onFire?.();
  }

  // ---------- the police's cars ----------
  // What play.mjs's World calls after step, as it does the rest of the police: src/police.asm.

  /**
   * police.patrols, with heat or a stolen police car: a patrol car (not a wreck) within PATROL of the player
   * either way notices them (patrolNear); with heat it joins the chase, at the police's cruising speed.
   */
  patrols() {
    const { px, py } = this.player, within = (d) => w16(d + 127) <= 254;
    this.patrolNear = 0;
    for (let k = this.n - 1; k >= 0; k--) {
      const c = this.cars[k];
      if (!c.on || !c.patrol || c.wreck || !within(c.px - px) || !within(c.py - py)) continue;
      this.patrolNear = 1;
      if (this.heat?.level) Object.assign(c, { cop: 1, patrol: 0, cruise: 255 });
    }
  }
  /** police.watch, once a frame after step: the wait for the next police car, and whether one is near the player. */
  watch() {
    if (this.chaseWait) this.chaseWait--;
    const { px, py } = this.player, within = (d) => w16(d + 150) <= 300;
    this.around = this.heat?.level && this.cars.some((c) => c.on && c.cop && !c.wreck && within(c.px - px) &&
      within(c.py - py)) ? 1 : 0;
  }

  /**
   * police.lit_switch, once a frame with heat before makeLit: each police car's switch. On in a chasing car, and
   * from heat 3 in one on patrol with an officer at the wheel (switching on wins); off for good for one that
   * flooded, and for a wreck; off with the heat below 3 and the player further than NOTICE (150) either way.
   *
   * litNear: one switched on is within NOTICE of the player, the player's own included (ownSwitch: `space`); one
   * answering a radio call (lit bit 7: play.mjs respond) from twice as far, its difference halved first, rounding
   * down (police.hear: -300 to 301 pixels).
   */
  litSwitch(space = 0) {
    const level = this.heat?.level ?? 0, { px, py } = this.player, within = (d) => w16(d + 150) <= 300;
    const hear = (c, d) => within(c.lit & 0x80 ? (d << 16) >> 17 : d);
    this.litNear = this.stolen ? (this.ownSwitch(space), this.mineOn) : 0;
    for (const c of this.cars) {
      if (!c.on) continue;
      if (c.sink || c.wreck === 1) {
        c.lit = 0;
        continue;
      }
      const set = c.cop || (c.patrol && !c.wreck && level >= 3);
      if (set) c.lit |= 1; // (keeping the mark)
      if (!c.lit) continue;
      if (hear(c, c.px - px) && hear(c, c.py - py)) this.litNear = 1;
      else if (!set && level < 3) c.lit = 0;
    }
  }
  /**
   * police.own_switch, at the wheel of a police car: Space pressed (down now, not last time) turns its switch over
   * (and the panel says so: status.MSG_SIREN_ON, MSG_SIREN_OFF).
   */
  ownSwitch(space) {
    const down = space ? 1 : 0, was = this.spaceDown;
    this.spaceDown = down;
    if (down && !was) {
      this.mineOn ^= 1;
      this.heat?.cams?.said(); // (MSG_SIREN_ON or OFF)
    }
  }
  /**
   * police.make_lit, once a frame with heat before show: the flashing, and a frame for a way wanted if this frame
   * has time to spare (spare), into one the last list did not show. There are three frames for the light bars, and
   * a bar needs one for each way its car faces, so show asks for one it has not got (want) and goes without.
   */
  makeLit(spare) {
    const l = this.lit;
    l.blink = (l.blink + 1) & 255;
    l.hooked = true;
    if (l.want >= 0 && spare) {
      for (let k = 2; k >= 0; k--)
        if (!(l.used & (1 << k))) {
          l.dir[k] = l.want;
          break;
        }
      l.want = -1;
    }
    l.used = 0;
  }
  /** Whether a car is lit (police.lit_shade): its switch on (litSwitch). */
  isLit(c) {
    return !!c.lit;
  }

  // ---------- what is seen ----------

  /**
   * The sprites listed for the next frame, in the order the program lists them, and the next one to start from.
   * `hazard`: the alarmed car's hazard lights lit (HAZARD_LIT, Sleazeburg128's), listed after it (radio.shade);
   * their bitmap is the frame bank 1 has drawn when it is shown (World.sprites).
   */
  show(cam, hazard = 0) {
    const list = [];
    for (let k = 0; k < this.n; k++) {
      const slot = (this.rot + k) % this.n, c = this.cars[slot];
      if (!c.on) continue;
      const t = w16(c.py - (cam.y - 10)), u = w16(c.px - (cam.x - 11));
      if (t > LOWEST || u > 326) continue;
      const at = { y: t + 34, x: u + 8 }, bar = this.bar(c);
      list.push({ ...at, pointer: CAR_SPRITE + c.face, colour: shade(c, this.tick) });
      if (bar) list.push({ ...at, ...bar });
      if (hazard && slot === this.alarmCar) {
        list.push({ ...at, pointer: HAZARD.SPRITE, colour: HAZARD.YELLOW | OVER });
      }
    }
    this.rot = (this.rot + 1) % this.n;
    return list;
  }
  /**
   * police.lit_hit: the light bar of police car `c`, a sprite listed after the white car to be over it, or null if it
   * is not lit, or none of the three frames is for the way it faces: then that way is wanted (makeLit). The first
   * car shown with no heat ends it all: lit_shade puts water.shade back, and every switch goes off.
   */
  bar(c) {
    const l = this.lit, way = c.face & 7;
    if (l.hooked && !this.heat?.level) {
      l.hooked = false;
      for (const d of this.cars) d.lit = 0;
    }
    if (!l.hooked || !this.isLit(c)) return null;
    const k = l.dir.lastIndexOf(way);
    if (k < 0) {
      l.want = way;
      return null;
    }
    l.used |= 1 << k;
    const colour = (l.blink & 8 ? LIGHT_BLUE : LIGHT_RED) | OVER;
    return { pointer: LIT_SPRITES[k], bitmap: barBitmap(c.face), colour };
  }
}

/** The lowest a car's sprite can be listed (traffic.LOWEST): all of it above the black band under the city. */
export const LOWEST = 160;
/**
 * The colour a car is shown in: its own, unless it is hurt (damage-model.mjs's tint), or light blue (14) and then
 * black (0) as it goes down.
 */
export function shade(c, tick = 0) {
  if (!c.sink) return tint(c.hp, c.col, tick);
  return c.sink <= SINK.AWASH ? c.col : c.sink <= SINK.UNDER ? 14 : 0;
}
/** The colours of a lit police car's bar, and the sprites the bar's three frames are made in (police.lit_pointer). */
export const LIGHT_RED = 10, LIGHT_BLUE = 14;
export const LIT_SPRITES = [0x0800 / 64, 0x0f80 / 64, 0x0fc0 / 64];
/**
 * Sleazeburg128's car alarms on modern: the alarmed car's hazard lights (src/alarm.asm's hazard draws them,
 * src/dial.asm's shade and show list them), the sprite frame HAZARD_FRAME (main.asm) and its pointer, their
 * colour; and the frame for a car facing `face` (0-15: the same for face and face + 8), as tools/assets.mjs draws it.
 */
export const HAZARD = { FRAME: 0x3d80, SPRITE: 246, YELLOW: 7 };
export const hazardBitmap = (face) => assets.hazard.subarray((face & 7) * 64, (face & 7) * 64 + 63);

// ---------- the random numbers ----------

/** The 16-bit xorshift (7, 9, 8) of traffic.rnd, step by step as the 6502 does it. */
export class Rnd {
  constructor(lo = 0xa5, hi = 0x3c) {
    this.lo = lo;
    this.hi = hi;
  }
  next() {
    let c = this.hi & 1; // lda seed + 1 : lsr
    let a = this.lo; //     lda seed
    let c2 = a & 1;
    a = (a >> 1) | (c << 7); // ror
    c = c2;
    a ^= this.hi; //        eor seed + 1
    this.hi = a; //         sta seed + 1
    c2 = a & 1;
    a = (a >> 1) | (c << 7); // ror
    a ^= this.lo; //        eor seed
    this.lo = a; //         sta seed
    a ^= this.hi; //        eor seed + 1
    this.hi = a; //         sta seed + 1
    return a;
  }
}

// ---------- the multiplexer ----------
// Seven of the chip's sprites show up to sixteen, by moving one that is done further down the screen. The raster
// lines after a sprite's top before it is free, the lines that writing it takes, and the last line to write on.

const MUX = { FREE: 22, LATE: 2, LAST_WRITE: 210 };
/** A colour's bit 6, which the chip does not read: listed to be over the one listed just before it (sprites.wrap). */
export const OVER = 0x40;

/**
 * What the multiplexer makes of a list (sprites.plan): sorted by y, keeping the listed order among equals,
 * the first seven on sprites 7-1 counting down (so of two on the same line the one listed later is in front: a
 * lower sprite is), and each later one on the sprite of the one seven before it if its writes can be done in
 * time; the rest left out. Where the count goes round, from 1 to 7, one listed to be over the one before it
 * (OVER) swaps with it. Returns the ones shown, each with its hardware sprite.
 */
export function plan(list) {
  const listed = list.map((s, i) => ({ ...s, i }));
  const order = [...listed].sort((a, b) => a.y - b.y || a.i - b.i);
  const kept = [];
  let w = 0;
  for (const s of order) {
    const k = kept.length;
    if (k < 7) {
      kept.push({ ...s, hw: 7 - k });
      continue;
    }
    const free = kept[k - 7].y + MUX.FREE;
    const done = Math.max(free, w) + MUX.LATE;
    if (done > MUX.LAST_WRITE || done >= s.y) continue;
    w = done;
    const hw = kept[k - 7].hw;
    if (hw === 7 && s.colour & OVER) { // (wrap: the one before shows this one's frame and colour, this one that one)
      const before = kept[k - 1];
      Object.assign(before, { pointer: s.pointer, bitmap: s.bitmap, colour: s.colour });
      const { i, ...was } = listed[s.i - 1];
      kept.push({ ...was, i: s.i, hw });
    } else kept.push({ ...s, hw });
  }
  return kept;
}
