// SPDX-License-Identifier: GPL-2.0-or-later
// A model of the traffic (src/traffic.asm) and of how the sprite multiplexer (src/sprites.asm) shows it,
// worked out again here so the tests can hold the program to it frame by frame. The rules are the
// program's: see the comments there for why they are what they are.
import { CAR_SPRITE, MAP_PIXELS, assets, barBitmap } from './game.mjs';

export const T = {
  ACCEL: 4, BRAKE: 11, CRUISE_MIN: 120, SLOW: 8, HELD: 175, GHOST: 80, AHEAD_MIN: 4, AHEAD_MAX: 36, SIDE: 8, P_AHEAD: 26, P_SIDE: 9,
  FAR_X: 400, FAR_Y: 320, NEAR: 37, SPAWN_GAP: 16, SHOWN_X: 182, SHOWN_Y: 110,
  HARD: 180, RAM: 205, BOX_LONG: 10, BOX_SHORT: 5, NEAR_BOX: 31,
};
const LANES = [24, 8, 8, 24];
const KOFF = [-1, 0, 1, 0];
const COLOURS = [4, 5, 8, 10, 13, 14, 3, 7]; // purple, green, orange, light red, light green, light blue, cyan, yellow
const div12 = (t) => Math.floor(t / 12);
const road = (k) => k * 192;
const w16 = (v) => v & 0xffff;
/** A car that flooded (water.asm): the last frame it is awash, under the water, and going down at all. */
export const SINK = { AWASH: 60, UNDER: 150, DONE: 200 };
/** The colour a car is shown in: its own, or light blue (14) and then black (0) as it goes down. */
export const shade = (c) => (!c.sink || c.sink <= SINK.AWASH ? c.col : c.sink <= SINK.UNDER ? 14 : 0);
/** A lit police car's bar's colours, and the sprites its three frames of the bar alone are made in (police.lit_pointer). */
export const LIGHT_RED = 10, LIGHT_BLUE = 14;
export const LIT_SPRITES = [0x0800 / 64, 0x0f80 / 64, 0x0fc0 / 64];
/**
 * Sleazeburg128's car alarms on modern: the alarmed car's hazard lights (src/alarm.asm's hazard draws them,
 * src/dial.asm's shade and show list them), the sprite frame HAZARD_FRAME (main.asm) and its pointer, their
 * colour; and the frame for a car facing `face` (0-15: the same for face and face + 8), as tools/assets.mjs draws it.
 */
export const HAZARD = { FRAME: 0x3d80, SPRITE: 246, YELLOW: 7 };
export const hazardBitmap = (face) => assets.hazard.subarray((face & 7) * 64, (face & 7) * 64 + 63);
/** The lowest a car's sprite can be listed (traffic.LOWEST): all of it above the black band under the city. */
export const LOWEST = 160;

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

/** One traffic car. Positions are in 1/256 pixel along both axes; only the axis it moves on has a fraction. */
export class TrafficCar {
  constructor(fields) {
    // sink: 0, or for a car that flooded the frames since, from 1 (water.asm). wreck: 1 a wreck, 2 a police car its
    // officer got out of. lit: a police car's switch for its lights and siren (police.lit_on).
    Object.assign(this, { on: 1, x: 0, y: 0, dir: 0, sp: 0, cruise: 0, face: 0, col: 0, turn: 0xff, ta: 0, held: 0, ghost: 0, blocked: 0, entered: 0, wreck: 0, sink: 0, cop: 0, patrol: 0, lit: 0 }, fields);
  }
  get px() {
    return this.x >> 8;
  }
  get py() {
    return this.y >> 8;
  }
}

export class Traffic {
  /**
   * `cars` is how much traffic there can be (CARS). The tables have one more place than that (n: SLOTS), so
   * that a car the player leaves always has somewhere to go. `mine` is the place of the car the player left
   * last, which stays however far they go, or 0xff.
   */
  constructor({ cars = 5, spawn = true, modern = false } = {}) {
    this.limit = cars;
    this.n = cars + 1;
    this.spawn = spawn;
    this.cars = Array.from({ length: this.n }, () => new TrafficCar({ on: 0 }));
    // Sleazeburg128 on modern: each place's driver assistance (radio.assist, src/dial.asm; assist-model.mjs),
    // which stays as it was when the car in it goes, until a new car or one the player leaves comes there.
    this.modern = modern;
    this.assist = Array(this.n).fill(0);
    this.mine = 0xff;
    this.limo = 0xff; // (jobs.limo: the job's limo, kept as mine is; pickups-model.mjs sets it)
    this.alarmCar = 0xff; // (Sleazeburg128: radio.alarm_car, the car whose alarm sounds: n the player's; and car_cop)
    this.carCop = 0;
    this.rnd = new Rnd();
    this.tick = 0;
    this.turns = 0;
    this.rot = 0;
    this.spawnWait = 0;
    // The police (src/police.asm): frames before another can appear, whether one is near the player this frame,
    // and the heat (heat-model.mjs), set by whoever steps the models (none: no heat).
    Object.assign(this, { chaseWait: 0, around: 0, heat: null, wail: 0, tone: 0, stolen: 0, patrolNear: 0 }); // (wail, tone: the siren's sound)
    // The switch of the police car the player drives (police.mine_on), and Space last time (police.space_down).
    Object.assign(this, { mineOn: 0, spaceDown: 0 });
    // A lit police car's bar's frames (police.make_lit): the way (face & 7) each of the three is for (-1: none made), a way wanted,
    // which the last list showed, the frames with heat (the flashing), and whether show works the colours out.
    this.lit = { dir: [-1, -1, -1], want: -1, used: 0, blink: 0, hooked: false };
  }

  /**
   * police.make_lit, once a frame with heat before show: the flashing, and a frame for a way wanted if this frame
   * has time to spare (spare), into one the last list did not show.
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

  /**
   * police.lit_switch, once a frame with heat before makeLit: each police car's switch. On in a chasing car, and
   * from heat 3 in one on patrol with an officer at the wheel (switching on wins); off for good for one that
   * flooded, and for a wreck; off with the heat below 3 and the player further than NOTICE (150) either way.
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

  /** Whether a car is lit (police.lit_shade): its switch on (litSwitch). */
  isLit(c) {
    return !!c.lit;
  }

  /**
   * One frame, after the player (at pixel px, py: their car, or on foot) and the window (cam) have moved.
   * busy: this frame works out colour memory, so only the moving is done.
   */
  step(px, py, cam, busy) {
    this.tick = (this.tick + 1) & 255;
    this.player = { px, py };
    for (const c of this.cars) if (c.on) this.move(c);
    if (busy) return;
    this.turns = (this.turns + 1) & 255;
    this.cars.forEach((c, i) => {
      if (!c.on) return;
      if (c.entered && !c.wreck) {
        c.entered = 0;
        this.enter(c);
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

  move(c) {
    delete c.d; // (a rammed car's traffic.dlo: play.mjs shove; new_speed sets it again from here)
    if (c.wreck) {
      if (!c.sp) {
        // At rest, as a car the player left is from the start: nothing to do, but for one that flooded to go down.
        if (c.sink && c.sink < SINK.DONE) c.sink++;
        return;
      }
      c.sp = Math.max(0, c.sp - T.BRAKE); // rolls to a stop, and that is all
    } else this.speed(c);
    this.along(c);
  }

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
    if (!(this.tick & 1)) {
      const diff = (c.dir * 4 - c.face) & 15;
      if (diff) c.face = (diff < 8 ? c.face + 1 : c.face - 1) & 15;
    }
  }

  /** Before the player's car moves (traffic.nearby): the cars within NEAR_BOX of it either way. */
  nearby(px, py) {
    this.near = [];
    this.cars.forEach((c, i) => {
      if (c.on && !c.sink && Math.abs(c.px - px) <= T.NEAR_BOX && Math.abs(c.py - py) <= T.NEAR_BOX) this.near.push(i);
    });
  }

  /**
   * traffic.bump: moving the player's car on one axis from mo to mn (pixels; oth across), with its three
   * points at these offsets along and across, does it run into a car? Its index, or -1; and `point`, which of
   * the three ran into it (0 the middle, 1 the back, 2 the front).
   */
  bump(isX, mo, mn, oth, along, across) {
    for (const k of this.near) {
      const c = this.cars[k];
      const long = ((c.dir ^ (isX ? 0 : 1)) & 1) === 0; // lying along the axis moving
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
   * traffic.hit: the player's car ran into car k at velocity v (1/256 pixel a frame) on that axis. A wreck from
   * HARD; from RAM, ramming: 9 for a police car with an officer in it, 2 for one with a driver, 0.5 for none.
   */
  hit(k, v) {
    const c = this.cars[k], halves = c.wreck ? 1 : c.cop ? 2 * 9 : 2 * 2;
    if (Math.abs(v) >= T.HARD) Object.assign(c, { wreck: 1, turn: 0xff, ghost: 0, blocked: 0 });
    if (Math.abs(v) >= T.RAM) this.heat?.add(halves);
  }

  /** Every car the program looks at: the traffic cars that are on, then the player's car. */
  others(c) {
    const list = this.cars.filter((o) => o.on && o !== c).map((o) => ({ px: o.px, py: o.py }));
    list.push(this.player);
    return list;
  }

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

  farAway(c) {
    const { px, py } = this.player;
    if (w16(c.px - px + T.FAR_X) > 2 * T.FAR_X || w16(c.py - py + T.FAR_Y) > 2 * T.FAR_Y) c.on = 0;
  }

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

  /** police.chasing: the way that closes the longer gap to the player, else the other, else straight on, else the first. */
  chase(c, ways) {
    const dx = (this.player.px - c.px) << 16 >> 16, dy = (this.player.py - c.py) << 16 >> 16;
    let first = dx < 0 ? 2 : 0, second = dy < 0 ? 3 : 1;
    if (Math.abs(dx) < Math.abs(dy)) [first, second] = [second, first];
    for (const d of [first, second, c.dir]) if (ways.includes(d)) return d;
    return ways[0];
  }
  /** police.allowed: with heat, a car may appear only as a police car, when one is due. */
  allowed() {
    if (!this.heat?.level) return true;
    return !this.chaseWait && this.cars.filter((c) => c.on && c.cop && !c.wreck).length < this.heat.level; // (an empty one does not chase)
  }
  /** police.watch, once a frame after step(): the wait for the next police car, and whether one is near the player. */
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
  watch() {
    if (this.chaseWait) this.chaseWait--;
    const { px, py } = this.player, within = (d) => w16(d + 150) <= 300;
    this.around = this.heat?.level && this.cars.some((c) => c.on && c.cop && !c.wreck && within(c.px - px) && within(c.py - py)) ? 1 : 0;
  }

  trySpawn(cam) {
    if (!this.allowed()) return;
    // With `limit` cars about there are enough, and a new car never takes the last place.
    if (this.cars.filter((c) => c.on).length >= this.limit) return;
    let slot = -1;
    for (let i = this.limit - 1; i >= 0; i--)
      if (!this.cars[i].on) {
        slot = i;
        break;
      }
    if (slot < 0) return;
    const r1 = this.rnd.next();
    const dir = r1 & 3, vertical = dir & 1;
    const { px, py } = this.player;
    let k = div12(((vertical ? px : py) + 80) >> 4) + KOFF[(r1 >> 2) & 3];
    k = Math.max(0, Math.min(8, k));
    const across = road(k) + LANES[dir];
    const r2 = this.rnd.next();
    const along = w16((vertical ? py : px) + ((r2 << 24) >> 24) * 3);
    const nx = vertical ? across : along, ny = vertical ? along : across;
    if (w16(along - 40) > MAP_PIXELS - 80) return; // inside the city
    if (((((along >> 4) & 255) % 12) - 3 & 255) >= 8) return; // not near a crossing
    if (w16(nx - cam.x + T.SHOWN_X - 1 - 152) < 2 * T.SHOWN_X - 1 && w16(ny - cam.y + T.SHOWN_Y - 1 - 80) < 2 * T.SHOWN_Y - 1) return;
    for (const o of [...this.cars.filter((c) => c.on), this.player]) {
      if (w16(o.px - nx + T.NEAR) <= 2 * T.NEAR && w16(o.py - ny + T.NEAR) <= 2 * T.NEAR) return; // too near
    }
    const r3 = this.rnd.next();
    let cruise = T.CRUISE_MIN + (r3 & 63), col = COLOURS[(r1 >> 4) & 7], cop = 0, patrol = 0;
    if (this.heat?.level) [cruise, col, cop, this.chaseWait] = [255, 1, 1, 110]; // a police car (police.new_car)
    else if (this.rnd.next() < 18) [col, patrol] = [1, 1]; // on patrol: 18 times in 256 (police.ON_PATROL)
    this.cars[slot] = new TrafficCar({ x: nx << 8, y: ny << 8, dir, sp: cruise, cruise, face: dir * 4, col, cop, patrol });
    this.assist[slot] = this.modern ? 0x7e | cop | patrol : 0; // (radio.fit: for bank 1 to roll, 0x7f a police car)
    this.spawnWait = T.SPAWN_GAP;
  }

  /**
   * The sprites listed for the next frame, in the order the program lists them, and the next one to start from.
   * `hazard`: the alarmed car's hazard lights lit (HAZARD_LIT, Sleazeburg128's), listed after it (radio.shade).
   */
  show(cam, hazard = 0) {
    const list = [];
    for (let k = 0; k < this.n; k++) {
      const slot = (this.rot + k) % this.n, c = this.cars[slot];
      if (!c.on) continue;
      const t = w16(c.py - (cam.y - 10)), u = w16(c.px - (cam.x - 11));
      if (t > LOWEST || u > 326) continue;
      const s = { y: t + 34, x: u + 8, pointer: CAR_SPRITE + c.face, colour: shade(c) };
      const l = this.lit;
      if (l.hooked && !this.heat?.level) { // (lit_shade puts water.shade back, and every switch goes off)
        l.hooked = false;
        for (const d of this.cars) d.lit = 0;
      }
      list.push(s);
      if (l.hooked && this.isLit(c)) { // (police.lit_hit: the white car, and its bar listed after it, over it)
        const k = [2, 1, 0].find((k) => l.dir[k] === (c.face & 7));
        if (k === undefined) l.want = c.face & 7;
        else {
          l.used |= 1 << k;
          list.push({ y: s.y, x: s.x, pointer: LIT_SPRITES[k], bitmap: barBitmap(c.face), colour: (l.blink & 8 ? LIGHT_BLUE : LIGHT_RED) | OVER });
        }
      }
      // (Its bitmap is the frame bank 1 has drawn when it is shown: World.sprites.)
      if (hazard && slot === this.alarmCar) list.push({ y: s.y, x: s.x, pointer: HAZARD.SPRITE, colour: HAZARD.YELLOW | OVER });
    }
    this.rot = (this.rot + 1) % this.n;
    return list;
  }
}

export const MUX = { FREE: 22, LATE: 2, LAST_WRITE: 210 };
/** A colour's bit 6, which the video chip does not read: listed to be over the one listed just before it (sprites.wrap). */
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
