// SPDX-License-Identifier: GPL-2.0-or-later
// The passers-by, the riders and officers among them, and the player's fists, knife and gun. This is the model of
// src/people.asm and src/gun.asm, worked out again here so that the tests can hold the program to it frame by frame.
//
// A few people at a time walk the pavements, the plazas and the grass. They come out of sight and go when they are
// far off. One time in seven or so it is a rider: a skater, or on Sleazeburg128's modern a scooter rider. They
// cross a road only when they are ready to, and step round a car that is in their way. The player's car runs them
// over, or slowly pushes them aside, and the player can knock them down, stab or shoot them; then others near run.
// Police officers on foot (play.mjs puts them here) are of them too: with heat they walk at the player.
//
// Three calls a pass, by play.mjs's World, and the parts here after what a person is come in that order:
//
//   step    they come and walk, in a frame with time to spare only, and by turns, two frames' worth at once
//   shoot   the bullets fly
//   tick    those lying count down, and the player's car runs into them, every frame, so that a fast car never
//           crosses someone unseen
//
// Between them fire has its say when the player presses it (foot-model.mjs). What to list for the multiplexer is
// show's and shown's.
//
// Whoever steps the models sets `heat` (heat-model.mjs), `items` (pickups-model.mjs, which has the ammo), `knife`,
// `odds` (of a rider) and what is to happen when someone is killed (onKill, onOfficerDown), when the player is shot
// (onShot), and where they are (playerAt).
//
// The numbers in P are the passers-by's, CROWD at once.
//
// Walking: what is REACH pixels ahead decides whether they like the way, TREAD ahead whether they can step; the odds,
// of 256, that they will not turn back (BACK_ODDS), and that they are ready to cross a road (JAY_ODDS). A try at
// someone new comes each ARRIVE_GAP frames; further than FAR from the player, they go. With a car in the way they
// stand for HALT turns, then step round it, and turn another way after TURN_AFTER. CAR_LONG and CAR_SHORT are half a
// car's length and width to them, and CAR_SQUARE of the player's car, which may point any way.
//
// The player's car on them: run over at RUN_OVER (1/256 pixel a frame) with their middle in its body and their
// shoulders, half its length and width in 64ths of a pixel (BODY_LONG, BODY_SHORT); else, if it moves at all
// (MOVING), pushed out to PUSH_OUT pixels from its middle (PUSH_LONG: along it, how far that goes). They lie for
// DOWN_TIME frames.
//
// A punch and a stab: the frames before another (WAIT), how far ahead (REACH), how near someone must be to that point
// (PUNCH_LIM), and the frames the arm stays out. Those within SCARE of the one hit run for FLEE_TURNS turns.
//
// Their frames are at SPRITE, way * 5 + pose, and DOWN_FRAME is the one lying down.
import { hurt, shotTakes } from './damage-model.mjs';
import { MAP_PIXELS, VIEW_H, VIEW_W, assets, MAP_SIZE } from './game.mjs';
import { direction16 } from './car-model.mjs';
import { LOWEST } from './traffic-model.mjs';

export const P = {
  CROWD: 4, REACH: 9, TREAD: 4, ARRIVE_GAP: 16, FAR: 0x180, BACK_ODDS: 205, SPRITE: 0x2000 / 64, DOWN_FRAME: 20,
  RUN_OVER: 154, BODY_LONG: 64 * 25 / 2, BODY_SHORT: 64 * 8, MOVING: 5, PUSH_LONG: 64 * 23 / 2, PUSH_OUT: 8,
  HALT: 10, TURN_AFTER: 75, CAR_LONG: 13, CAR_SHORT: 8, CAR_SQUARE: 10,
  JAY_ODDS: 26, DOWN_TIME: 200, PUNCH_WAIT: 18, STAB_WAIT: 14, PUNCH_REACH: 7, STAB_REACH: 10, PUNCH_LIM: 7,
  ARM_OUT: 10, SCARE: 60, FLEE_TURNS: 50,
  SHIRTS: [4, 8, 3, 2, 10, 9, 5, 1], // purple, orange, cyan, red, light red, brown, green, white
  // Riders, one time in seven or so: skaters in a light grey hoodie at 46 pixels a second; on modern (Sleazeburg128
  // only: setRiders), scooter riders in light green at about 50. No passer-by's shirt is either colour. Their
  // frames are at RIDER_SPRITE.
  SKATER: 15, SKATE_SPEED: 235, SCOOTER: 13, SCOOT_SPEED: 255, RIDER_ODDS: 36, RIDER_SPRITE: 0x0d80 / 64,
  /** The riders' colour and speed: classic's, or on modern (`on`) the scooter riders'. */
  riders: (on) => (on ? [P.SCOOTER, P.SCOOT_SPEED] : [P.SKATER, P.SKATE_SPEED]),
  // Police officers on foot (police.get_out): light blue, at 47 pixels a second.
  OFFICER: 14, COP_PACE: 241,
  // The speed that marks a member of the cult, who stands still; and what they get as it breaks up.
  CULTIST: 1, BREAK_UP: { spd: 92, flee: 37 },
};
const GRASS = 2, PURPLE = 4;
export const ROADWAY = 0, WALL = 1, PAVEMENT = 4; // a tile's kind (tools/assets.mjs)
/** The gun (src/gun.asm). */
export const G = {
  BULLETS: 3, WAIT: 11, // at most so many fly at once, and the frames between two shots
  LIFE: 27, STRAIGHT: 1229, DIAGONAL: 869, // a bullet's frames, and its speed along an axis and on each of two
  HIT_PERSON: 3, HIT_CAR: 8, // how near it must be to hit
  SCARE: 110, FLEE: 100, // a shot: those within SCARE of the player run for FLEE turns
  SPRITE: (0x2540 + 2 * 64) / 64, COLOUR: 7,
  FROM: [[5, 0], [4, 4], [0, 5], [-4, 4], [-5, 0], [-4, -4], [0, -5], [4, -4]], // where it starts, by the way faced
};
G.VELOCITY = ((s, d) => [[s, 0], [d, d], [0, s], [-d, d], [-s, 0], [-d, -d], [0, -s], [d, -d]])(G.STRAIGHT,
  G.DIAGONAL);
/** The walk: the pose for each part of its cycle. */
const CYCLE = [2, 3, 4, 3, 2, 1, 0, 1];
/** cos((k - 4) pi / 8) in 64ths, k = 0-23 (people.turns): sin k is TURNS[k], cos k TURNS[k + 4], -sin k [k + 8]. */
const TURNS = Array.from({ length: 24 }, (_, k) => Math.round(64 * Math.cos(((k - 4) * Math.PI) / 8)));
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
const w16 = (v) => v & 0xffff;
/** Whether two differences, across and down, are both within `lim` either way. */
const isNear = (dx, dy, lim) => w16(dx + lim) <= 2 * lim && w16(dy + lim) <= 2 * lim;
/** A 16-bit difference, signed. */
const signed = (d) => ((w16(d) ^ 0x8000) - 0x8000);
const kindAt = (x, y) => assets.tiles[1280 + assets.map[(y >> 4) * MAP_SIZE + (x >> 4)]];

let modern = false;
/** The difficulty as Sleazeburg128's title page left it (`modern`): the riders, and their frames (assets.riders). */
export function setRiders(on) {
  modern = on;
  assets.riders = on ? assets.scooters : assets.skaters;
}

// ---------- someone ----------

class Person {
  constructor(fields = {}) {
    // x, y: where they are, in 1/256 pixel, 24 bits, as the program keeps it; way: 0 east, 1 south, 2 west, 3 north;
    // ph: the walk's phase. wait: turns before they pick a way again; jay: 1 when ready to cross a road; road: on one
    // as of their last step. A car in the way: stuck, frames left before they turn another way; stall, frames left
    // standing; aside, the way they step round it + 1. down: frames left lying (0: walking); ko: only knocked down,
    // so they get up; flee: turns left running away.
    Object.assign(this, {
      on: 0, x: 0, y: 0, way: 0, spd: 0, col: 0, ph: 0, wait: 0, jay: 0, road: 0,
      stuck: 0, stall: 0, aside: 0, down: 0, ko: 0, flee: 0, officer: 0,
    }, fields);
  }
  get px() {
    return (this.x >> 8) & 0xffff;
  }
  get py() {
    return (this.y >> 8) & 0xffff;
  }
  /** A rider (a skater, or on modern a scooter rider, in their colour). */
  get rider() {
    return this.col === P.riders(modern)[0];
  }
  get pointer() {
    if (this.rider) return P.RIDER_SPRITE + (this.down ? 4 : this.way);
    if (this.down) return P.SPRITE + P.DOWN_FRAME;
    return P.SPRITE + this.way * 5 + CYCLE[(this.ph >> 8) & 7];
  }
}

// ---------- the passers-by ----------

export class People {
  /** `arrive` false: nobody appears by themselves (a build with SPAWN=0). */
  constructor({ arrive = true, crowd = P.CROWD } = {}) {
    this.arrive = arrive;
    this.people = Array.from({ length: crowd }, () => new Person());
    // The random numbers, the frames to the next try at someone new, which half walks, whose turn it is to go if far
    // off, how many are on a road, and whose turn of the cult's it is (gather).
    Object.assign(this, { seed: 0x5d, lull: 1, half: 0, byTurns: 0, crossing: 0, member: 0 });
    // The frames before another punch, stab or shot; knife: 1 when the player has one (pickups-model.mjs's).
    Object.assign(this, { punchLeft: 0, knife: 0 });
    // The gun's bullets (ticks: frames left, 0 none; positions and speeds in 1/256 pixel; own: 1 an officer's), and
    // the pickups model, which keeps the ammo (none: no ammo).
    this.bullets = Array.from({ length: G.BULLETS }, () => ({ ticks: 0, x: 0, y: 0, vx: 0, vy: 0, own: 0 }));
    this.items = null;
  }

  // ---------- they come and walk ----------

  /**
   * One pass of the main loop, after the window `cam` has moved: `quiet` if the frame neither moves the screen
   * nor works out colour memory; `at` is where the player is, in pixels; `traffic` and the player's car `car`
   * (null when they are on foot, and it is in the traffic's tables) are what can be in their way. `moves`: the frame
   * moves the screen but not colour memory; then one of them, by turns, goes if far off, as in walk.
   */
  step(quiet, at, cam, traffic = null, car = null, moves = false) {
    if (!quiet) {
      if (!moves) return;
      this.byTurns = (this.byTurns - 1) & 255;
      if (this.byTurns & 0x80) this.byTurns = this.people.length - 1;
      const p = this.people[this.byTurns];
      if (p?.on && !p.down && People.farOff(p, at)) p.on = 0;
      return;
    }
    if (this.arrive && --this.lull === 0) {
      this.lull = P.ARRIVE_GAP;
      this.arriveOne(at, cam);
    }
    this.gather(cam);
    // Half of them in each such frame, by turns, two frames' worth at once.
    this.half ^= 1;
    for (let i = this.people.length - 1; i >= 0; i--) {
      if (this.people[i].on && (i & 1) === this.half) this.walk(this.people[i], at, traffic, car);
    }
    // How many are on a road as of their last step, for the traffic (traffic-model.mjs), which looks for them only
    // then.
    this.crossing = this.people.filter((p) => p.on && p.road).length;
  }
  /**
   * people.gather: while the cult meets (pickups-model.mjs's cult), one of its members by turns comes, if the player is
   * near enough, in place of nobody or of a passer-by out of sight, no officer; their own place out of sight too. They
   * stand (CULTIST) on the tile east, south, west or north of the middle, facing in, in purple.
   */
  gather(cam) {
    const cult = this.items?.cult;
    if (!cult) return;
    this.member = (this.member + 3) & 3;
    const k = this.member, p = this.people[k];
    const seen = (x, y) => inSight(w16(x - cam.x), false) && inSight(w16(y - cam.y), true);
    if (p.on && (p.spd === P.CULTIST || p.officer || seen(p.px, p.py))) return;
    const x = cult.x + 16 * DX[k], y = cult.y + 16 * DY[k];
    if (!cult.near || seen(x, y)) return;
    Object.assign(this.setUp(k, x, y), { spd: P.CULTIST, col: PURPLE, way: k ^ 2 });
  }
  /** jobs.break_up: the job over, its members are passers-by, running at first. */
  breakUp() {
    for (const p of this.people) if (p.spd === P.CULTIST) Object.assign(p, P.BREAK_UP);
  }
  /** people.arrive: someone new in the highest free place, if the point picked is out of sight on a pavement. */
  arriveOne(at, cam) {
    if (this.heat?.level) return; // (with heat, nobody new: the places are kept for the police)
    const i = this.people.map((p) => p.on).lastIndexOf(0);
    if (i < 0) return;
    const nx = w16(at[0] + 2 * (this.rnd() - 128)), ny = w16(at[1] + 2 * (this.rnd() - 128));
    if (inSight(w16(nx - cam.x), false) && inSight(w16(ny - cam.y), true)) return;
    if (People.kind(nx, ny) !== PAVEMENT) return;
    this.setUp(i, nx, ny);
  }
  /** people.set_up: someone new in place `i`, in the middle of the tile at (nx, ny), walking. */
  setUp(i, nx, ny) {
    let spd = 77 + (this.rnd() & 31), col = P.SHIRTS[this.rnd() & 7];
    const way = this.rnd() & 3;
    if (this.rnd() < (this.odds?.() ?? P.RIDER_ODDS)) [col, spd] = P.riders(modern); // (more with a kill job: odds)
    return (this.people[i] = new Person({ on: 1, x: ((nx & 0xfff0) | 8) << 8, y: ((ny & 0xfff0) | 8) << 8, spd, col,
      way, wait: 1, ph: 0, jay: 0 }));
  }
  /** Whether they are too far from the player at `at` to stay. */
  static farOff(p, at) {
    return tooFar(w16(p.px - at[0])) || tooFar(w16(p.py - at[1]));
  }
  /** Someone's turn: gone if far off; else their way, and a step along it, unless a wall or a car is there. */
  walk(p, at, traffic, car) {
    if (p.down) return; // lying: no more walking
    if (People.farOff(p, at)) {
      p.on = 0;
      return;
    }
    if (p.spd === P.CULTIST) return; // at the cult's meeting: nothing moves them
    if (p.officer && this.heat?.level) People.chaseWay(p, at);
    else if (p.flee) People.fleeWay(p, at);
    else {
      p.wait = (p.wait - 1) & 255;
      if (p.wait === 0 || !People.likes(People.ahead(p, p.way, P.REACH), p)) this.pick(p);
    }
    if (People.ahead(p, p.way, P.TREAD) !== WALL) {
      const b = People.carInWay(People.point(p, p.way, P.TREAD), p, traffic, car);
      if (!b) {
        p.stuck = p.stall = p.aside = 0;
        People.steps(p, p.way);
      } else if (this.heldUp(p, b, traffic, car)) return;
    }
    const v = (p.spd - ((p.spd >> 3) + (p.spd >> 2))) & 255;
    p.ph = (p.ph + (p.flee ? 4 : 2) * v) & 0xffff;
  }
  static stride(p, way) {
    const d = way < 2 ? p.spd : -p.spd;
    if (way & 1) p.y = (p.y + d) & 0xffffff;
    else p.x = (p.x + d) & 0xffffff;
  }
  /** people.steps: two frames' worth, and whether that leaves them on a road. */
  static steps(p, way) {
    for (let n = p.flee ? 4 : 2; n; n--) People.stride(p, way); // running: twice as far
    p.road = People.kind(p.px, p.py) === ROADWAY ? 1 : 0;
  }

  // ---------- which way ----------

  /**
   * Another way: the four in turn from a random one, the way back usually left out, the first that leads somewhere
   * they like; if none does, any way that is not into a wall.
   */
  pick(p) {
    // Ready to cross a road: on one already, or one time in ten.
    p.jay = People.ahead(p, p.way, 0) === ROADWAY || this.rnd() < P.JAY_ODDS ? 1 : 0;
    let t = this.rnd(), chosen = null;
    for (let n = 0; n < 4 && chosen === null; n++, t++) {
      t &= 3;
      if ((t ^ 2) === p.way && this.rnd() < P.BACK_ODDS) continue;
      if (People.likes(People.ahead(p, t, P.REACH), p)) chosen = t;
    }
    for (let n = 0; n < 4 && chosen === null; n++, t++) {
      t &= 3;
      if (People.ahead(p, t, P.REACH) !== WALL) chosen = t;
    }
    if (chosen !== null) p.way = chosen;
    p.wait = (this.rnd() >> 1) | 16;
    p.stuck = p.stall = p.aside = 0;
  }
  /** The ground they like: pavement, plaza and grass, and a road if they are ready to cross one. */
  static likes(k, p) {
    return k === PAVEMENT || k === GRASS || (k === ROADWAY && p.jay === 1);
  }
  /**
   * people.flee_way: a turn of running away from the player at `at`, along the axis they are further from
   * them on (across if neither; the other if that way is a wall), ready to cross roads, without stopping
   * before a car. `turned` 2 turns it round: towards the player (chaseWay).
   */
  static fleeWay(p, at, turned = 0) {
    if (!turned) p.flee--;
    p.jay = 1;
    p.stall = 0;
    const dx = w16(p.px - at[0]), dy = w16(p.py - at[1]);
    const fx = (dx & 0x8000 ? 2 : 0) ^ turned, fy = (dy & 0x8000 ? 3 : 1) ^ turned;
    const ax = dx & 0x8000 ? w16(-dx) : dx, ay = dy & 0x8000 ? w16(-dy) : dy;
    const [first, other] = ax >= ay ? [fx, fy] : [fy, fx];
    p.way = first;
    if (People.ahead(p, first, P.TREAD) === WALL && People.ahead(p, other, P.TREAD) !== WALL) p.way = other;
  }
  /** people.chase_way: a police officer's turn with heat, the same towards the player, at their own pace. */
  static chaseWay(p, at) {
    p.flee = 0;
    People.fleeWay(p, at, 2);
  }

  // ---------- what is there ----------

  /** The kind of ground at pixel (x, y), or WALL off the city. */
  static kind(x, y) {
    return x >= MAP_PIXELS || y >= MAP_PIXELS ? WALL : kindAt(x, y);
  }
  /** The point d pixels from them the way given, and the ground there. */
  static point(p, way, d) {
    return [w16(p.px + DX[way] * d), w16(p.py + DY[way] * d)];
  }
  static ahead(p, way, d) {
    return People.kind(...People.point(p, way, d));
  }
  /**
   * people.car_in_way: the middle of a car whose body takes in the point, unless p is under that car already
   * (then they can walk out), or null. The traffic's cars (traffic-model.mjs) from the last place down, then
   * the player's car `car` while they drive it. A car that flooded is out of the way.
   */
  static carInWay(pt, p, traffic, car) {
    const bodies = [];
    for (let i = (traffic?.cars.length ?? 0) - 1; i >= 0; i--) {
      const c = traffic.cars[i];
      if (!c.on || c.sink) continue;
      bodies.push([c.px, c.py, ...(c.lies ? [P.CAR_SHORT, P.CAR_LONG] : [P.CAR_LONG, P.CAR_SHORT])]);
    }
    if (car) bodies.push([car.px, car.py, P.CAR_SQUARE, P.CAR_SQUARE]);
    for (const [bx, by, lx, ly] of bodies)
      if (People.inBody(pt, bx, by, lx, ly) && !People.inBody([p.px, p.py], bx, by, lx, ly)) return { x: bx, y: by };
    return null;
  }
  /** Whether (x, y) is within lx across and ly down of (bx, by). */
  static inBody([x, y], bx, by, lx, ly) {
    return w16(x - bx + lx) <= 2 * lx && w16(y - by + ly) <= 2 * ly;
  }
  /**
   * A car in the way, its middle b: they stand for a while, then step round its nearer end, away from its middle,
   * which is decided once, and after a longer while turn another way. True if they stand (or turn) this frame, with
   * no step.
   */
  heldUp(p, b, traffic, car) {
    if (!p.stuck) [p.stuck, p.stall] = [P.TURN_AFTER, P.HALT];
    if (--p.stuck === 0) {
      this.pick(p);
      return true;
    }
    if (p.stall) {
      p.stall--;
      return true;
    }
    if (!p.aside) p.aside = (p.way & 1 ? (p.px >= b.x ? 0 : 2) : (p.py >= b.y ? 1 : 3)) + 1;
    const s = p.aside - 1;
    if (People.ahead(p, s, P.TREAD) === WALL || People.carInWay(People.point(p, s, P.TREAD), p, traffic, car)) {
      this.pick(p);
      return true;
    }
    People.steps(p, s);
    return false;
  }

  // ---------- the player's fists, knife and gun ----------

  /**
   * gun.fire: fire on foot out of the water, from the player `player` (foot-model.mjs). With ammo left, a shot,
   * unless the last was under WAIT frames ago or officers' bullets have all the places: a round less, a bullet from just ahead of the player the way they
   * face, and anyone within SCARE of them runs. With none, punch().
   */
  fire(player) {
    if (!this.items?.ammo) return this.punch(player);
    const i = this.bullets.map((b) => b.ticks).lastIndexOf(0);
    if (this.punchLeft || i < 0) return;
    this.punchLeft = G.WAIT;
    player.arm = P.ARM_OUT;
    this.items.ammo--;
    const [fx, fy] = G.FROM[player.face], [vx, vy] = G.VELOCITY[player.face];
    const x = (w16(player.px + fx) << 8) | 0x80, y = (w16(player.py + fy) << 8) | 0x80;
    this.bullets[i] = { ticks: G.LIFE, x, y, vx, vy, own: 0 };
    this.scare(player, G.SCARE, G.FLEE);
    this.heat?.add(3); // 1.5, for a shot
  }
  /**
   * people.punch: unless the last punch was under PUNCH_WAIT frames ago, the first passer-by within PUNCH_LIM of the
   * point PUNCH_REACH ahead of the player is knocked down, and anyone within SCARE of them runs. With the knife it is
   * a stab, from STAB_REACH ahead, which kills, even someone knocked down already.
   */
  punch(player) {
    if (this.punchLeft) return;
    const knife = this.knife;
    this.punchLeft = knife ? P.STAB_WAIT : P.PUNCH_WAIT;
    player.arm = P.ARM_OUT; // the arm goes out, whether it lands or not
    const [rx, ry] = knife
      ? [[10, 0], [7, 7], [0, 10], [-7, 7], [-10, 0], [-7, -7], [0, -10], [7, -7]][player.face]
      : [[7, 0], [5, 5], [0, 7], [-5, 5], [-7, 0], [-5, -5], [0, -7], [5, -5]][player.face];
    const x = w16(player.px + rx), y = w16(player.py + ry);
    const can = (p) => p.on && (!p.down || (knife && p.ko)) && isNear(p.px - x, p.py - y, P.PUNCH_LIM);
    const p = this.people.findLast(can);
    if (!p) return;
    p.down = P.DOWN_TIME;
    p.ko = knife ? 0 : 1;
    if (knife) this.onKill?.(p); // killed: what they drop (pickups-model.mjs)
    this.crime(p, knife); // a kill, or half of one (heat-model.mjs)
    this.scare(p, P.SCARE, P.FLEE_TURNS);
  }
  /** Anyone walking within `lim` of `from` (someone, or the player) runs for so many turns. */
  scare(from, lim, turns) {
    for (const q of this.people) {
      if (q.on && !q.down && isNear(q.px - from.px, q.py - from.py, lim)) q.flee = turns;
    }
  }
  /** people.crime: heat for what was done to `p`, a kill (`kill`) or half of one; more for a police officer. */
  crime(p, kill) {
    this.heat?.add(p.officer ? (kill ? 2 * 28 : 2 * 14) : kill ? 2 * 6 : 2 * 3);
    if (p.officer && kill) this.onOfficerDown?.(p); // (police.officer_down: play.mjs)
  }

  /**
   * gun.update: once a frame, after step(): each bullet flies on, and is spent on a wall, a passer-by or a car. An
   * officer's hits only the player (police.cop_bullet).
   */
  shoot(traffic) {
    for (let i = G.BULLETS - 1; i >= 0; i--) {
      const b = this.bullets[i];
      if (!b.ticks || --b.ticks === 0) continue;
      b.x = (b.x + b.vx) & 0xffffff;
      b.y = (b.y + b.vy) & 0xffffff;
      const x = (b.x >> 8) & 0xffff, y = (b.y >> 8) & 0xffff;
      if (People.kind(x, y) === WALL) b.ticks = 0;
      else if (b.own) this.shootPlayer(b, x, y);
      else if (this.shootPerson(x, y) || this.shootCar(traffic, x, y)) b.ticks = 0;
    }
  }
  shootPlayer(b, x, y) {
    const [px, py] = this.playerAt();
    if (!isNear(px - x, py - y, G.HIT_PERSON)) return;
    b.ticks = 0;
    this.onShot();
  }
  /** Someone walking, or only knocked down, at (x, y) is killed: true if there was someone. */
  shootPerson(x, y) {
    const p = this.people.findLast((q) => q.on && (!q.down || q.ko) && isNear(q.px - x, q.py - y, G.HIT_PERSON));
    if (!p) return false;
    p.down = P.DOWN_TIME;
    p.ko = 0;
    this.crime(p, true);
    this.onKill?.(p);
    return true;
  }
  /** A car at (x, y) is hit: 1 heat, or 5 for a police car. True if there was one. */
  shootCar(traffic, x, y) {
    const hit = (o) => o.on && o.hp && isNear(o.px - x, o.py - y, G.HIT_CAR); // (one past harming stops no bullet)
    const k = traffic?.cars.findLastIndex(hit) ?? -1;
    if (k < 0) return false;
    const c = traffic.cars[k];
    hurt(c, shotTakes(traffic.kind(k)));
    this.heat?.add(c.cop ? 2 * 5 : 2 * 1);
    return true;
  }

  // ---------- the player's car on them ----------

  /**
   * What people.show does besides listing, every frame: those lying count down and go, or get up and run if they were
   * only knocked down; anyone walking is run over by the player's car `car` (car-model.mjs) if it is going fast
   * enough and on them, or pushed aside by it if it is going slower but MOVING or more (push), clear of the walls
   * and the cars of `traffic`.
   */
  tick(cam, car, traffic = null) {
    if (this.punchLeft) this.punchLeft--;
    const goes = (v) => Math.abs(car.vx) >= v || Math.abs(car.vy) >= v;
    const fast = goes(P.RUN_OVER), creeps = !fast && goes(P.MOVING);
    for (let i = this.people.length - 1; i >= 0; i--) {
      const p = this.people[i];
      if (!p.on) continue;
      if (p.down) {
        if (--p.down === 0) {
          if (p.ko) [p.ko, p.flee] = [0, P.FLEE_TURNS]; // knocked down by a punch: up, and running
          else p.on = 0; // run over: gone
        }
      } else if (isNear(p.px - car.px, p.py - car.py, 15)) { // (anyone the car can run over is in sight)
        if (creeps) this.push(p, car, traffic);
        else if (fast && People.under(p, car)) {
          p.down = P.DOWN_TIME;
          this.crime(p, true);
          this.onKill?.(p); // run over by the player: what they drop
        }
      }
    }
  }
  /**
   * Where p is from the car's middle, along it and across it by its picture's way, in 64ths of a pixel (the cosines
   * rounded to 64ths, as people.turns has them).
   */
  static fromCar(p, car) {
    const k = direction16(car.angle), dx = signed(p.px - car.px), dy = signed(p.py - car.py);
    return [dx * TURNS[k + 4] + dy * TURNS[k], dx * TURNS[k + 8] + dy * TURNS[k + 4]];
  }
  /** On them: their middle within the car's body and their shoulders. */
  static under(p, car) {
    const [along, across] = People.fromCar(p, car);
    return Math.abs(along) <= P.BODY_LONG && Math.abs(across) <= P.BODY_SHORT;
  }
  /**
   * people.push_io: `p`, within 15 of the slow car `car` both ways. If its body takes in their footprint (along it
   * within PUSH_LONG, across it within 7 pixels, rounded), they are moved across it to PUSH_OUT out, to the nearer
   * side, or if a wall or a car of `traffic` is there (not the player's car, which pushes them), to the other. With
   * neither, they are knocked down, as by a punch.
   */
  push(p, car, traffic) {
    const k = direction16(car.angle), [along, side] = People.fromCar(p, car);
    if (Math.abs(along) > P.PUSH_LONG) return;
    const across = Math.floor((32 + side) / 64);
    if (Math.abs(across) >= P.PUSH_OUT) return;
    const nearer = across >= 0 ? P.PUSH_OUT : -P.PUSH_OUT;
    for (const to of [nearer, -nearer]) {
      const m = to - across;
      const x = w16(p.px + Math.floor((32 + m * TURNS[k + 8]) / 64));
      const y = w16(p.py + Math.floor((32 + m * TURNS[k + 4]) / 64));
      if (People.kind(x, y) === WALL || People.carInWay([x, y], p, traffic, null)) continue;
      p.x = (x << 8) | (p.x & 255);
      p.y = (y << 8) | (p.y & 255);
      return;
    }
    p.down = P.DOWN_TIME;
    p.ko = 1;
    this.crime(p, false);
    this.scare(p, P.SCARE, P.FLEE_TURNS);
  }

  // ---------- what is seen ----------

  /** What they list for the multiplexer for the window `cam`, after the traffic and Big Honk (after tick). */
  show(cam) {
    const list = [];
    for (let i = this.people.length - 1; i >= 0; i--) {
      const p = this.people[i];
      if (!p.on || !People.inSight(p, cam)) continue;
      const t = w16(p.py - (cam.y - 10)), u = w16(p.px - (cam.x - 11));
      list.push({ y: t + 34, x: u + 8, pointer: p.pointer, colour: p.col | 0x80 });
    }
    return list;
  }
  /** Whether someone is in sight in the window `cam`, as show lists them. */
  static inSight(p, cam) {
    return w16(p.py - (cam.y - 10)) < LOWEST && w16(p.px - (cam.x - 11)) <= 326;
  }
  /** gun.show: the bullets in sight of the window `cam`, for the multiplexer, after the pickups. */
  shown(cam) {
    const list = [];
    for (let i = G.BULLETS - 1; i >= 0; i--) {
      const b = this.bullets[i];
      if (!b.ticks) continue;
      const t = w16(((b.y >> 8) & 0xffff) - (cam.y - 10)), u = w16(((b.x >> 8) & 0xffff) - (cam.x - 11));
      if (t >= LOWEST || u > 326) continue;
      list.push({ y: t + 34, x: u + 8, pointer: G.SPRITE, colour: G.COLOUR });
    }
    return list;
  }

  /** Their random numbers: an 8-bit linear feedback shift register. */
  rnd() {
    let a = this.seed << 1;
    if (a > 255) a = (a & 255) ^ 0x1d;
    return (this.seed = a);
  }
  /** Everyone's state as the tests compare it. */
  get state() {
    return {
      seed: this.seed, lull: this.lull, half: this.half, punchLeft: this.punchLeft,
      bullets: this.bullets.map((b) => (b.ticks ? { ...b } : { ticks: 0 })),
      people: this.people.map((p) => (p.on ? { on: 1, x: p.x, y: p.y, way: p.way, spd: p.spd, col: p.col,
        wait: p.wait, ph: p.ph, down: p.down, jay: p.jay, stuck: p.stuck, stall: p.stall, aside: p.aside,
          road: p.road, ko: p.ko, flee: p.flee, officer: p.officer } : { on: 0 })),
    };
  }
}

/** people.too_far: a 16-bit difference FAR or more either way (a negative one taken as -d - 1, as the program). */
function tooFar(d) {
  let hi = (d >> 8) & 255, lo = d & 255;
  if (hi & 0x80) [hi, lo] = [hi ^ 0xff, lo ^ 0xff];
  return hi >= 2 || (hi === 1 && lo >= (P.FAR & 255));
}

/** people.in_sight: a 16-bit difference from the window's corner within 12 pixels of it, across or down. */
export function inSight(d, down) {
  const v = w16(d + 12), hi = v >> 8, lo = v & 255;
  if (hi === 0) return down ? lo < VIEW_H + 24 : true;
  return hi === 1 && !down && lo < ((VIEW_W + 24) & 255);
}

// ---------- the program's passers-by ----------

/** The same, read from the program. */
export async function readPeople(vice, L, crowd = P.CROWD) {
  const get = async (name, n = crowd) => [...(await vice.read(L[`people.${name}`], n))];
  const [on, xf, xl, xh, yf, yl, yh, way, spd, col, wait, phl, phh, down, jay, stuck, stall, aside, road, ko, flee,
    officer] = await Promise.all(
    ['on', 'xf', 'xl', 'xh', 'yf', 'yl', 'yh', 'way', 'spd', 'col', 'wait', 'phl', 'phh', 'down', 'jay', 'stuck',
      'stall', 'aside', 'road', 'ko', 'flee', 'officer'].map((n) => get(n)));
  const [seed] = await get('seed', 1), [lull] = await get('lull', 1), [half] = await get('half', 1),
    [punchLeft] = await get('punch_left', 1);
  const gun = async (name) => [...(await vice.read(L[`gun.${name}`], G.BULLETS))];
  const [ticks, bxf, bxl, bxh, byf, byl, byh, vxl, vxh, vyl, vyh,
    own] = await Promise.all(['ticks', 'xf', 'xl', 'xh', 'yf', 'yl', 'yh', 'vxl', 'vxh', 'vyl', 'vyh',
      'own'].map(gun));
  const s16 = (lo, hi) => ((lo | (hi << 8)) << 16) >> 16;
  return {
    seed, lull, half, punchLeft,
    bullets: ticks.map((t, i) => (t ? { ticks: t, x: bxf[i] | (bxl[i] << 8) | (bxh[i] << 16),
      y: byf[i] | (byl[i] << 8) | (byh[i] << 16), vx: s16(vxl[i], vxh[i]), vy: s16(vyl[i], vyh[i]), own: own[i] }
        : { ticks: 0 })),
    people: on.map((o, i) => (o ? {
      on: 1, x: xf[i] | (xl[i] << 8) | (xh[i] << 16), y: yf[i] | (yl[i] << 8) | (yh[i] << 16), way: way[i],
        spd: spd[i], col: col[i], wait: wait[i], ph: phl[i] | (phh[i] << 8), down: down[i], jay: jay[i],
          stuck: stuck[i], stall: stall[i], aside: aside[i], road: road[i], ko: ko[i], flee: flee[i],
            officer: officer[i],
    } : { on: 0 })),
  };
}

/** Put someone into place `i`, in the program and the model: { x, y } in pixels, the rest as given or new. */
export async function putPerson(vice, L, people, i, { x, y, way = 0, spd = 90, col = 2, wait = 100, ph = 0, jay = 0,
  officer = 0 }) {
  const p = new Person({ on: 1, x: x << 8, y: y << 8, way, spd, col, wait, ph, jay, officer });
  people.people[i] = p;
  for (const [name, value] of Object.entries({ on: 1, xf: 0, xl: x & 255, xh: x >> 8, yf: 0, yl: y & 255, yh: y >> 8,
    way, spd, col, wait, phl: ph & 255, phh: ph >> 8, down: 0, jay, stuck: 0, stall: 0, aside: 0, road: 0, ko: 0,
      flee: 0, officer }))
    await vice.write(L[`people.${name}`] + i, [value]);
  return p;
}
