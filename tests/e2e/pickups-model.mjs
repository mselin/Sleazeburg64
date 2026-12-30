// SPDX-License-Identifier: GPL-2.0-or-later
// The pickups, and the jobs, which are made of them: the model of src/pickups.asm and src/jobs.asm, worked out again
// here so that the tests can hold the program to it frame by frame.
//
// Twelve pickups lie about the city at once, each in the middle of a tile picked at random: ammo, cash, a donut, a
// bandage or a knife. The player picks one up by being on it, on foot or in the car, and it comes back later
// somewhere else. Someone the player kills may drop cash or a knife, which lies there for 20 seconds.
//
// A job's markers are pickups too: five J's, any of which starts the next job, and then the job's own marker. They
// have the places after the pickups' in the same tables, so the same code finds them, shows them and says when one
// is reached. The rest of a job is which it is, its clock and its pay. Eight jobs come in turn: two deliveries, two
// kill jobs (SKATE OR DIE and GNARLY AUDIT), two for a limo (EXECUTIVE TRANSPORT and ASSET RELOCATION) and one for
// staying wanted (GOING VIRAL).
//
// Three calls a pass, by play.mjs's World: tick, the job's clock; step, which counts and looks at which pickups are
// near the window; and show, which has the player pick up what they are on and lists the rest that is in sight. The
// parts come in this order:
//
//   Once a pass          step, and nearness: a few by turns, as all of them would take too long
//   Where they are       place
//   On them, or in sight show, take, and what the player's victims drop
//   The arrow            to the paint shop with heat, else to a job's marker
//   A job                markerReached, tick, its end, its marker, the limo
//
// Whoever steps the models sets `heat` (heat-model.mjs), `traffic` (traffic-model.mjs, for the limo) and `player`
// (foot-model.mjs, to step out at the chop shop).
import { TrafficCar } from './traffic-model.mjs';
import {
  assets, CENTRE_X, CENTRE_Y, MAP_SIZE, arrowFrame, spriteData, ARROW_SPRITE, SIGN_SPRITE,
} from './game.mjs';

export const K = {
  // ---- the pickups ----
  COUNT: 12, REACH: 11, // how many, and how near their middle the player picks one up, in pixels
  TURN_EACH: 2, NEAR_TILES: 5, // looked at each pass for whether they are within so many tiles of the window
  BACK_MIN: 56, BACK_SPREAD: 42, // the rounds until one taken comes back: 40 to 70 seconds
  CLEAR: 2, START_COL: 18, START_ROW: 13, // none within so many tiles of the player's start (see Pickups)
  SHARES: [87, 159, 205, 241], // a random byte at or above each: cash, donut, bandage, knife (below the first: ammo)
  SPRITE: 0x0c40 / 64, COLOURS: [8, 5, 10, 1, 15], // orange, green, light red, white, light grey
  AWAY: 0xff,
  // What someone the player kills drops: DROPS at once, for LIFE frames, blinking in the last BLINK; a random
  // byte below CASH_ODDS is cash, else below KNIFE_ODDS a knife (if the player has none).
  DROPS: 3, LIFE: 1000, BLINK: 200, CASH_ODDS: 102, KNIFE_ODDS: 123, DROP_KNIFE: 10,
  // The paint shop's marker (show_paint): where (police.PAINT_X, PAINT_Y), its frame, flashing cyan and white.
  PAINT_X: 304, PAINT_Y: 1192, MARKER: 0x0ec0 / 64, FLASH: [1, 3],
  // ---- the arrow (arrow_round, arrow_axes) ----
  // The view's size; r from which the offset along the smaller distance is 255; bounds by place (the arrow's x, the
  // S's x, the arrow's y, the S's y), as sprite positions; from the view to the arrow's sprite, by axis; the colour,
  // cyan. At the bottom, neither sprite lower than 194: all 21 of its lines above the black band under the city, as
  // every sprite.
  VIEW: [304, 161], A_CAP: 53, A_LOW: [36, 31, 59, 54], A_HIGH: [320, 325, 194, 194], A_K: [26, 49], CYAN: 3,
  // ---- the jobs (jobs.asm) ----
  // The five J's after the pickups, then the job's own marker, all looked at as pickups; their kinds (the ! over the
  // limo only shows where to go); and where the J's are.
  ALL: 18, J_FIRST: 12, DROP: 17, KIND_J: 5, KIND_X: 6, KIND_LIMO: 7, KIND_CULT: 8,
  J_COL: [31, 67, 43, 91, 7], J_ROW: [26, 50, 86, 2, 50],
  // Each job: its time (minutes, and seconds in BCD), its pay and half of it (BCD), its title, the odds of a rider
  // among the passers-by who come while it runs (a kill job's half), and how far off its marker or the limo is, in
  // tiles (big + small / 2). steal: the limo is parked there, its ! a tile north of it, and then the X at the chop
  // shop. find: the cult, its sign at CULT. survive: how many seconds of heat 2 or more it takes.
  // wreck: cars that blow up count. A job without a distance has no arrow, and
  // no marker but the cult's sign.
  JOBS: [
    { mins: 1, secs: 0x10, pay: 0x1500, half: 0x750, title: 'PIZZA? SURE.', odds: 36, near: 41, far: 81 },
    { mins: 1, secs: 0x50, pay: 0x2000, half: 0x1000, title: 'SKATE OR DIE        0/3', odds: 128 },
    { mins: 2, secs: 0x40, pay: 0x4000, half: 0x2000, title: 'EXECUTIVE TRANSPORT', odds: 36, near: 31, far: 69,
      steal: 1 },
    { mins: 2, secs: 0x10, pay: 0x3000, half: 0x1500, title: 'PARKING DISPUTE     0/3', odds: 36, wreck: 1 },
    { mins: 2, secs: 0x47, pay: 0x6700, half: 0x3350, title: 'THE CULT OF 6-7      -', odds: 36, find: 1 },
    { mins: 1, secs: 0x00, pay: 0x2500, half: 0x1250, title: 'CONSULTING FEE', odds: 36, near: 41, far: 81 },
    { mins: 2, secs: 0x40, pay: 0x3500, half: 0x1750, title: 'GOING VIRAL          0/30S', odds: 36, survive: 30 },
    { mins: 2, secs: 0x20, pay: 0x3500, half: 0x1750, title: 'GNARLY AUDIT        0/5', odds: 128 },
    { mins: 2, secs: 0x30, pay: 0x4500, half: 0x2250, title: 'ASSET RELOCATION', odds: 36, near: 31, far: 69,
      steal: 1 },
  ],
  RIDER_ODDS: 36, KILL_ODDS: 128, // with no kill job, and with one
  COUNT_AT: 20, // where row 2 counts a kill job's riders or PARKING DISPUTE's cars, or the seconds of GOING VIRAL (two digits), in its title;
  // or the player's crossing, for the cult
  VIRAL_HEAT: 2, // the heat a second of it counts from
  NEAR: 41, FAR: 81, // a delivery's distance
  HALL: [31, 62], CHOP: [79, 74], // city hall, where a marker goes if no place is found, and the chop shop, in tiles
  // The cult's meeting: the middle of the block south-east of avenue 6 and street 7, in tiles; found within so many
  // pixels of it; its members, on the tiles east, south, west and north of it, come while the player is within
  // CULT_NEAR tiles.
  CULT: [67, 79], CULT_REACH: 44, CULT_NEAR: 22,
  LIMO_HEAT: 20, // getting into the limo: a crime of 10 (heat_a's halves)
  FLASH_J: [4 | 0x80, 2 | 0x80, 0 | 0x80, 7 | 0x80], YELLOW: 7, WHITE: 1, // the markers flash yellow and these, by kind
  HALF: 25, // the clock's half second, in frames
  JOB_VARS: 0x0840 + 63, // (jobs.on and the rest: the car's sprite frames' last bytes, 64 apart)
  LIMO_VARS: 0x0c40 + 63, // (jobs.limo, steal, in_limo, end_as, got: the pickups' frames')
};
/** What can be picked up: a pickup's kinds. */
export const AMMO = 0, CASH = 1, DONUT = 2, BANDAGE = 3, KNIFE = 4;
const PAVEMENT = 4, GRASS = 2;
/** The message that ends a job when the limo floods (status.MSG_SUBMARINE), as endAs has it. */
const SUBMARINE = 0x1f;
/** And the one for when it blows up (status.MSG_ART). */
export const ART = 0x26;
const kindOfTile = (col, row) => assets.tiles[1280 + assets.map[row * MAP_SIZE + col]];
const w16 = (v) => v & 0xffff;
/** jobs.cult_sign's distance along an axis (one less the other way), and the two together: big + small / 2. */
const reach = (d) => (d < 0 ? -d - 1 : d);
const longer = (a, b) => Math.max(a, b) + (Math.min(a, b) >> 1);
const bcdAdd = (a, b) => parseInt((parseInt(a.toString(16), 10) + parseInt(b.toString(16), 10)).toString(), 16);

export class Pickups {
  /** `cam`: the window at start (game.mjs's Camera), whose middle is the tile kept clear (START_COL, START_ROW). */
  constructor(cam) {
    // The random numbers, the frames counted, whose turn it is to be looked at, the rounds of them all, and the tile
    // the window was at.
    Object.assign(this, { seed: 0xa7e1, clock: 0, turn: 0, rounds: 0, lastCol: 0, lastRow: 0 });
    this.start = [(cam.x + CENTRE_X) >> 4, (cam.y + CENTRE_Y) >> 4];
    this.list = []; // the near ones, in the order the program keeps them (near_list)
    this.items = Array.from({ length: K.ALL }, () => ({ col: 0, row: 0, kind: 0, back: 0, near: 0 }));
    for (let i = K.COUNT - 1; i >= 0; i--) this.place(i);
    for (let j = 0; j < 5; j++) Object.assign(this.items[K.J_FIRST + j], { col: K.J_COL[j], row: K.J_ROW[j] });
    // jobs.asm's: whether one is on, the job a J starts (next), laps; the time left, frames to the next half second,
    // the half; the arrow's flash, and the odds of a rider. Then the limo job's: limo, its place in the traffic's
    // tables, or 0xff; steal: a limo job runs; inLimo: the player drives it; endAs: the job's end in the next tick,
    // 0xff at the chop shop, else a message; got: NICE LIMO to say.
    this.job = {
      on: 0, next: 0, lap: 0, mins: 0, secs: 0, ticks: 0, half: 0, flip: 0, odds: K.RIDER_ODDS,
      limo: 0xff, steal: 0, inLimo: 0, endAs: 0, got: 0,
    };
    this.traffic = null;
    this.player = null;
    this.people = null;
    this.pCol = 0; // (pickups.p_col, p_row: the player's tile, as show last had it)
    this.pRow = 0;
    this.said = []; // the jobs' messages, in order: 'job', 'done', 'botched', 'limo' (NICE LIMO), 'submarine', 'art'
    this.paid = []; // what the X's paid, in BCD
    this.resetJobs();
    [this.lastCol, this.lastRow] = Pickups.tileOf(cam);
    this.allNear(cam);
    // What picking them up did, for the tests: kinds in the order taken; whether the player has a knife; and the ammo
    // (the gun takes it: people-model.mjs).
    this.taken = [];
    this.knife = 0;
    this.ammo = 0;
    // Dropped: kind 1-9 (cash, that many tens of dollars), DROP_KNIFE, or AWAY; where, in pixels; frames left.
    this.drops = Array.from({ length: K.DROPS }, () => ({ kind: K.AWAY, x: 0, y: 0, life: 0 }));
  }

  // ---------- once a pass: which are near ----------

  /**
   * pickups.update: once a pass, after the window `cam` has moved; nothing more than the counts in a frame that is
   * not `quiet` (one that works out colour memory or moves the screen a character). Two of them, by turns, are looked
   * at for nearness, and one that is away counts, each fourth round, to its coming back. When the window has jumped,
   * all of them are looked at at once. `at` and `onFoot`, where the player is, are for the arrow (goal).
   */
  step(cam, quiet = true, at = null, onFoot = false) {
    Object.assign(this, { at, onFoot }); // (for the arrow, worked out with the nearness: arrowRound)
    this.clock = (this.clock + 1) & 255;
    for (const d of this.drops) if (d.kind !== K.AWAY && --d.life === 0) d.kind = K.AWAY;
    if (!quiet) return;
    const [col, row] = Pickups.tileOf(cam);
    const jumped = (v, last) => ((v - last + 1) & 255) >= 3;
    if (jumped(col, this.lastCol) || jumped(row, this.lastRow)) {
      [this.lastCol, this.lastRow] = [col, row];
      this.allNear(cam);
      return;
    }
    [this.lastCol, this.lastRow] = [col, row];
    for (let n = 0; n < K.TURN_EACH; n++) {
      const p = this.items[this.turn];
      if (p.kind === K.AWAY && this.turn < K.COUNT && (this.rounds & 3) === 0) {
        p.back = (p.back - 1) & 255;
        if (!p.back) this.place(this.turn);
      }
      this.nearOne(this.turn);
      this.turn = (this.turn + 1) % K.ALL;
      if (!this.turn) {
        this.rounds = (this.rounds + 1) & 255;
        this.paintNear(cam);
      }
    }
  }
  allNear(cam) {
    for (const p of this.items) p.near = 0;
    this.list = [];
    for (let i = K.ALL - 1; i >= 0; i--) this.nearOne(i);
    this.paintNear(cam);
  }
  /**
   * Nearness of one, and the list to match: one that comes near goes on its end; one no longer near is taken off, the
   * last in its place.
   */
  nearOne(i) {
    const p = this.items[i], within = (d, span) => ((d + K.NEAR_TILES) & 255) <= span + 2 * K.NEAR_TILES;
    const near = within(p.col - this.lastCol, 19) && within(p.row - this.lastRow, 10) ? 1 : 0;
    if (near && !p.near) this.list.push(i);
    if (!near && p.near) {
      const j = this.list.indexOf(i), last = this.list.pop();
      if (j < this.list.length) this.list[j] = last;
    }
    p.near = near;
  }
  /**
   * pickups.paint_near: whether the paint shop is near the window, as for a pickup; then it is shown. Then the arrow,
   * which is so worked out once a round.
   */
  paintNear(cam) {
    const within = (d, span) => ((d + K.NEAR_TILES) & 255) <= span + 2 * K.NEAR_TILES;
    this.paint = within((K.PAINT_X >> 4) - this.lastCol, 19) && within((K.PAINT_Y >> 4) - this.lastRow, 10);
    this.arrowRound(cam);
  }
  static tileOf(cam) {
    return [(cam.x >> 4) & 255, (cam.y >> 4) & 255];
  }

  // ---------- where they are ----------

  /** Pickup i somewhere new: a pavement, plaza or grass tile, not by the player's start; its kind by the shares. */
  place(i) {
    for (;;) {
      let col, row;
      while ((col = this.rnd()) >= MAP_SIZE);
      while ((row = this.rnd()) >= MAP_SIZE);
      const near = (v, at) => ((v - (at - K.CLEAR)) & 255) <= 2 * K.CLEAR;
      if (near(col, this.start[0]) && near(row, this.start[1])) continue;
      const k = kindOfTile(col, row);
      if (k !== PAVEMENT && k !== GRASS) continue;
      const r = this.rnd();
      Object.assign(this.items[i], { col, row, kind: K.SHARES.filter((t) => r >= t).length });
      return;
    }
  }
  /** A 16-bit shift register (x^16 + x^5 + x^3 + x^2 + 1): its low byte. */
  rnd() {
    let a = this.seed << 1;
    if (a > 0xffff) a = (a & 0xffff) ^ 0x2d;
    this.seed = a;
    return a & 255;
  }
  /** The middle of one's tile, in pixels. */
  static middle(p) {
    return [p.col * 16 + 8, p.row * 16 + 8];
  }

  // ---------- the player on them, or in sight ----------

  /**
   * pickups.show, after the passers-by: each near one is picked up if the player is on it (`at`, in pixels); else
   * listed for the multiplexer for the window `cam` if in sight. Then the dropped ones the same, the paint shop's
   * marker and the arrow. `busy`: in a frame that works out colour memory, nothing is picked up.
   */
  show(cam, at, busy = false) {
    const off = Pickups.middle(this.items[K.DROP]).map((v, i) => reach(v - at[i]));
    this.atCult = !busy && this.items[K.DROP].kind === K.KIND_CULT && longer(...off) <= K.CULT_REACH;
    [this.pCol, this.pRow] = [(at[0] >> 4) & 255, (at[1] >> 4) & 255];
    const within = (d) => w16(d + K.REACH) <= 2 * K.REACH;
    const reached = (x, y) => !busy && within(x - at[0]) && within(y - at[1]);
    return [...this.showNear(cam, reached), ...this.showDrops(cam, reached), ...this.showPaint(cam),
      ...this.showArrow()];
  }
  /** The near ones, the last in the list first. */
  showNear(cam, reached) {
    const list = [];
    for (let k = this.list.length - 1; k >= 0; k--) {
      const i = this.list[k], p = this.items[i];
      if (p.kind === K.AWAY) continue;
      const [x, y] = Pickups.middle(p);
      if (reached(x, y)) {
        this.take(i);
        continue;
      }
      const v = Pickups.inView(cam, x, y);
      if (v && p.kind === K.KIND_CULT && this.atCult) this.done(); // (jobs.cult_sign)
      else if (v) list.push(p.kind >= K.KIND_J ? this.markerSprite(v, p.kind) : this.sprite(v, p.kind));
    }
    return list;
  }
  /** Picked up: what it does, then away for 40 to 70 seconds. */
  take(i) {
    const p = this.items[i];
    if (p.kind >= K.KIND_J) return this.markerReached(p.kind);
    this.taken.push(p.kind);
    const kind = p.kind;
    if (kind === KNIFE) this.knife = 1; // (a spare one is pawned)
    if (kind === AMMO) this.ammo = Math.min(99, this.ammo + 12);
    if (kind === DONUT) this.heat?.donut(); // (heat-model.mjs)
    p.kind = K.AWAY;
    p.back = (this.rnd() % K.BACK_SPREAD) + K.BACK_MIN;
    if (kind === CASH) this.lastCash = 50 * ((this.rnd() % 6) + 1);
  }
  /** Where (x, y) is from the corner that sprites are listed from, a little outside the window `cam`; else null. */
  static inView(cam, x, y) {
    const t = w16(y - (cam.y - 10)), u = w16(x - (cam.x - 11));
    return t < 160 && u <= 326 ? { t, u } : null;
  }
  /** A pickup's sprite, bobbing up and down a pixel. */
  sprite({ t, u }, kind) {
    const bob = (this.clock >> 4) & 1;
    return { y: t + 34 + bob, x: u + 8, pointer: K.SPRITE + kind, colour: K.COLOURS[kind] | 0x80 };
  }
  /** jobs.show_marker: the marker's frame, its letter J, X, or ! flashing; the cult's a 6 or a 7, by half seconds. */
  markerSprite({ t, u }, kind) {
    const letter = kind - K.KIND_J + 1 + (kind === K.KIND_CULT ? this.job.half : 0);
    const colour = this.clock & 8 ? K.FLASH_J[kind - K.KIND_J] : K.YELLOW | 0x80;
    return { y: t + 34, x: u + 8, pointer: K.MARKER, colour, bitmap: markerFrame(letter) };
  }
  /** The paint shop's marker, a P, always shown, heat or not. */
  showPaint(cam) {
    const v = this.paint && Pickups.inView(cam, K.PAINT_X, K.PAINT_Y);
    if (!v) return [];
    return [{ y: v.t + 34, x: v.u + 8, pointer: K.MARKER, colour: K.FLASH[(this.clock >> 4) & 1] | 0x80 }];
  }

  // ---------- what someone the player kills drops ----------

  /**
   * pickups.drop: someone the player kills, at pixel (x, y), drops cash, a knife, or nothing. One more than DROPS is
   * not dropped.
   */
  drop(x, y) {
    const r = this.rnd();
    let kind;
    if (r < K.CASH_ODDS) kind = (this.rnd() % 9) + 1;
    else if (r < K.KNIFE_ODDS && !this.knife) kind = K.DROP_KNIFE;
    else return;
    for (let i = K.DROPS - 1; i >= 0; i--) {
      if (this.drops[i].kind !== K.AWAY) continue;
      Object.assign(this.drops[i], { kind, x, y, life: K.LIFE });
      return;
    }
  }
  /** The dropped ones: picked up as a pickup is, or listed, blinking in the end. */
  showDrops(cam, reached) {
    const list = [];
    for (let i = K.DROPS - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (d.kind === K.AWAY) continue;
      if (reached(d.x, d.y)) {
        this.takeDrop(d);
        continue;
      }
      if (d.life < K.BLINK && this.clock & 8) continue; // blinking off
      const v = Pickups.inView(cam, d.x, d.y);
      if (v) list.push(this.sprite(v, d.kind === K.DROP_KNIFE ? KNIFE : CASH));
    }
    return list;
  }
  takeDrop(d) {
    const kind = d.kind;
    d.kind = K.AWAY;
    if (kind === K.DROP_KNIFE) {
      this.taken.push(KNIFE);
      this.knife = 1;
    } else {
      this.taken.push(CASH);
      this.lastCash = kind * 10;
    }
  }

  // ---------- the arrow ----------
  // At the edge of the view, towards something off it, worked out once a round and shown each frame.

  /**
   * Where the arrow points, its colour, and whether the S is beside it: with heat, at the wheel (`this.at`,
   * `this.onFoot` as step was given them), the paint shop; else what the jobs have (target), or null.
   */
  goal() {
    if (this.heat?.level && !this.onFoot) return [[K.PAINT_X, K.PAINT_Y], K.CYAN, true];
    const t = this.target();
    return t && [...t, false];
  }
  /**
   * pickups.arrow_round and arrow_axes: the arrow's way and where it and the S go, unless what it points to is 12
   * pixels inside the view. It is one of 16 ways, by the ratio of the two distances. Along the bigger distance it
   * goes past the edge, along the smaller 400 pixels that way, and then both are kept inside the view. The S goes 12
   * pixels back towards the player.
   */
  arrowRound(cam) {
    this.arrow = null;
    const goal = this.at && this.goal();
    if (!goal) return;
    const [place, colour, sign] = goal, c = [cam.x, cam.y];
    if ([0, 1].every((x) => w16(place[x] - 13 - c[x]) < K.VIEW[x] - 25)) return;
    const d = [0, 1].map((x) => w16(place[x] - this.at[x])), neg = d.map((v) => v >= 0x8000);
    for (let x = 0; x < 2; x++) if (neg[x]) d[x] = w16(-d[x]);
    while (d[0] > 255 || d[1] > 255) for (let x = 0; x < 2; x++) d[x] >>= 1;
    const big = d[0] >= d[1] ? 0 : 1; // the axis of the bigger distance
    const r = ratio(d[1 - big], d[big]), off = r >= K.A_CAP ? 255 : A_OFF[r], so = A_S[r >> 1], at = [0, 0, 0, 0];
    const clamp = (t, i) => (at[i] = t >= 0x8000 || t < K.A_LOW[i] ? K.A_LOW[i] : Math.min(t, K.A_HIGH[i]));
    for (let x = 1; x >= 0; x--) {
      let t;
      if (x === big) t = clamp(neg[x] ? 0xff00 : 0x0400, 2 * x); // (past the edge, either way)
      else t = clamp(w16(this.at[x] - c[x] + K.A_K[x] + (neg[x] ? -off : off)), 2 * x);
      const s = (x === big ? so >> 4 : so) & 15;
      clamp(w16(t + (neg[x] ? s : -s)), 2 * x + 1); // (the S: back towards the player)
    }
    this.arrow = { way: arrowWay(r, big, neg), at, colour, sign };
  }
  /** show_arrow: the S, then the arrow. */
  showArrow() {
    if (!this.arrow) return [];
    const { way, at, colour, sign } = this.arrow;
    const s = sign ? [{ x: at[1], y: at[3], pointer: SIGN_SPRITE, colour: K.CYAN | 0x80 }] : [];
    return [...s, { x: at[0], y: at[2], pointer: ARROW_SPRITE, colour, bitmap: arrowFrame(way) }];
  }
  /**
   * jobs.target: none with a job that has no marker, or the cult's; the job's marker with another, yellow and white by rounds; else the
   * nearest J (by the bigger distance), white.
   */
  target() {
    const job = this.job;
    if (job.on) {
      if ([K.AWAY, K.KIND_CULT].includes(this.items[K.DROP].kind)) return null;
      job.flip ^= 1;
      return [Pickups.middle(this.items[K.DROP]), job.flip ? K.YELLOW : K.WHITE];
    }
    let best = 0, dist = 255;
    for (let i = K.J_FIRST + 4; i >= K.J_FIRST; i--) {
      const p = this.items[i], d = Math.max(this.apart(p.col, 0), this.apart(p.row, 1));
      if (d < dist) [dist, best] = [d, i];
    }
    return [Pickups.middle(this.items[best]), K.WHITE];
  }
  /** jobs.apart: how far tile `v` is from the player's, across (0) or down (1), as a byte. */
  apart(v, y) {
    return Math.abs(v - (y ? this.pRow : this.pCol));
  }

  // ---------- no job ----------

  /** jobs.reset: a new game, the first job next; then as at a job's end (ended). */
  resetJobs() {
    Object.assign(this.job, { next: 0, lap: 0 });
    this.ended();
  }
  /** jobs.ended: no job, however the last one ended: the J's back, the marker gone, the riders as many as ever, and
   * the cult off, running. */
  ended() {
    this.people?.breakUp();
    Object.assign(this.job, { on: 0, odds: K.RIDER_ODDS, limo: 0xff, steal: 0, inLimo: 0, endAs: 0, got: 0 });
    if (this.traffic) this.traffic.limo = 0xff;
    this.items[K.DROP].kind = K.AWAY;
    for (let j = 0; j < 5; j++) this.items[K.J_FIRST + j].kind = K.KIND_J;
    this.row2 = { text: 'NO JOB. FOLLOW THE ARROW TO A "J".', ink: 'grey' };
  }
  /** jobs.lost: busted or wasted, the job lost, the same one next. */
  lost() {
    this.ended();
  }

  // ---------- a job starts ----------

  /**
   * jobs.marker_reached: a J, and the next job starts: the J's go, a kill job brings out the riders, one with a
   * marker puts it down, and the clock starts. Or the job's own marker (atMarker).
   */
  markerReached(kind) {
    if (kind >= K.KIND_X) return this.atMarker(kind);
    for (let j = 0; j < 5; j++) this.items[K.J_FIRST + j].kind = K.AWAY;
    const job = this.job, j = K.JOBS[job.next];
    job.odds = j.odds;
    if (j.near) this.pickDrop();
    if (j.find) Object.assign(this.items[K.DROP], { col: K.CULT[0], row: K.CULT[1], kind: K.KIND_CULT });
    Object.assign(job, { mins: j.mins, secs: j.secs, on: 1, ticks: 1, half: 0 });
    this.row2 = { text: j.title, ink: 'yellow' };
    this.said.push('job');
  }

  // ---------- its clock ----------

  /** jobs.tick, once a pass after the status panel: with a job, its time, by half seconds; none left, botched. */
  tick() {
    const job = this.job;
    if (!job.on || (job.ticks = (job.ticks - 1) & 255)) return;
    job.ticks = K.HALF;
    if ((job.half ^= 1)) return this.crossing();
    if (job.endAs) return this.chop(job.endAs);
    if (this.hold()) return;
    if (!job.secs && !job.mins) {
      this.said.push('botched');
      return this.ended();
    }
    if (job.secs) job.secs = (job.secs & 15) ? job.secs - 1 : job.secs - 7; // (BCD)
    else [job.mins, job.secs] = [job.mins - 1, 0x59];
    this.crossing();
  }
  /** jobs.crossing: on the cult's job, the avenue and street nearest the player go on row 2, from 1, 12 tiles apart. */
  crossing() {
    if (!K.JOBS[this.job.next].find) return;
    const near = [this.pCol, this.pRow].map((v) => Math.round((v - 0.5) / 12) + 1).join('-');
    this.row2 = { ...this.row2, text: this.row2.text.slice(0, K.COUNT_AT) + near };
  }
  /** For people.gather: null, or while the cult meets, where, and whether the player is near enough for them to come. */
  get cult() {
    if (this.items[K.DROP].kind !== K.KIND_CULT) return null;
    const [x, y] = Pickups.middle(this.items[K.DROP]);
    return { x, y, near: this.apart(K.CULT[0], 0) <= K.CULT_NEAR && this.apart(K.CULT[1], 1) <= K.CULT_NEAR };
  }

  // ---------- its end ----------

  /** jobs.each_second: GOING VIRAL counts a second with the heat at 2 or more on row 2; true if it was the last. */
  hold() {
    const { survive } = K.JOBS[this.job.next];
    if (!survive || this.heat.level < K.VIRAL_HEAT) return false;
    const t = this.row2.text, n = Number(t.slice(K.COUNT_AT, K.COUNT_AT + 2)) + 1;
    this.row2 = { ...this.row2, text: t.slice(0, K.COUNT_AT) + String(n).padStart(2) + t.slice(K.COUNT_AT + 2) };
    if (n < survive) return false;
    this.done();
    return true;
  }
  /**
   * jobs.x_reached: a delivery's X: done. The chop shop's only at the wheel of the limo, and then in the next tick.
   * The ! over the limo is nothing.
   */
  atMarker(kind) {
    if (kind === K.KIND_CULT) return this.done();
    if (kind !== K.KIND_X) return;
    if (!this.job.steal) this.done();
    else if (this.job.inLimo) this.endNextTick(0xff);
  }
  /** pickups.rider: a rider the player kills, counted with a kill job. */
  rider() {
    if (this.job.odds >= 0x80) this.counted();
  }
  /** damage.count_wreck: a car that has blown up, whoever wrecked it, counted on PARKING DISPUTE. */
  wrecked() {
    if (this.job.on && K.JOBS[this.job.next].wreck) this.counted();
  }
  /** pickups.counted: one more on row 2, and the job done at its goal. */
  counted() {
    const t = this.row2.text, n = t.charCodeAt(K.COUNT_AT) + 1;
    this.row2 = { ...this.row2, text: t.slice(0, K.COUNT_AT) + String.fromCharCode(n) + t.slice(K.COUNT_AT + 1) };
    if (n === t.charCodeAt(K.COUNT_AT + 2)) this.done();
  }
  /** jobs.done: paid, by the job and the lap (half as much again each lap, to $9999), and the next job. */
  done() {
    const job = this.job, j = K.JOBS[job.next];
    let pay = j.pay;
    for (let n = 0; n < job.lap && pay < 0x9999; n++) pay = Math.min(bcdAdd(pay, j.half), 0x9999);
    this.paid.push(pay);
    this.said.push('done');
    if (++job.next === K.JOBS.length) [job.next, job.lap] = [0, (job.lap + 1) & 255];
    this.ended();
  }
  /** jobs.end_next_tick: the job ends in the next tick, as `a` says (tick). */
  endNextTick(a) {
    Object.assign(this.job, { endAs: a, ticks: 1, half: 1 });
  }

  // ---------- its marker ----------

  /** jobs.pick_drop and show_drop: a place for the job's marker, and the X there, or the limo and its !. */
  pickDrop() {
    const x = this.items[K.DROP], j = K.JOBS[this.job.next];
    this.job.steal = j.steal ?? 0;
    if (!this.findDrop(x, j)) [x.col, x.row] = K.HALL;
    if (!this.job.steal) {
      x.kind = K.KIND_X;
      return;
    }
    this.limoPut();
    x.row = (x.row - 1) & 255;
    x.kind = K.KIND_LIMO;
  }
  /**
   * Marker `x` on a pavement or plaza tile as far from the player as job `j` wants (big + small / 2, in tiles), out
   * of sight of the paint shop, as the two share a frame. False if there is none in 255 tries.
   */
  findDrop(x, j) {
    for (let tries = 255; tries > 0; tries--) {
      let r = this.rnd();
      if (r >= MAP_SIZE) continue;
      x.col = r;
      r = this.rnd();
      if (r >= MAP_SIZE) continue;
      x.row = r;
      if (kindOfTile(x.col, x.row) !== PAVEMENT) continue;
      if (x.col < (K.PAINT_X >> 4) + 20 && ((x.row - ((K.PAINT_Y >> 4) - 10)) & 255) < 21) continue;
      const a = this.apart(x.col, 0), b = this.apart(x.row, 1), d = Math.max(a, b) + (Math.min(a, b) >> 1);
      if (d >= j.near && d <= j.far) return true;
    }
    return false;
  }

  // ---------- the limo ----------
  // It is one of the traffic's cars, in the place `limo` of its tables, and stays however far away the player is.

  /**
   * jobs.limo_put and park_it: the limo in the middle of the drop's tile, facing east, white, standing, with no
   * driver: in the lowest free place if two are free; else in place of the highest car that is not the player's
   * (traffic.mine) nor a police car; else in the free one, or with none, the player's car left.
   */
  limoPut() {
    const t = this.traffic;
    let best = t.mine, free = 0, slot = -1;
    for (let i = t.n - 1; i >= 0; i--) if (!t.cars[i].on) [free, best] = [free + 1, i];
    if (free < 2) for (let i = t.n - 1; i >= 0 && slot < 0; i--) if (i !== t.mine && t.cars[i].on &&
      !t.cars[i].cop) slot = i;
    if (slot < 0) slot = best;
    const [x, y] = Pickups.middle(this.items[K.DROP]);
    t.cars[slot] = new TrafficCar({ x: x << 8, y: y << 8, col: K.WHITE, wreck: 1 });
    t.assist[slot] = 0;
    this.job.limo = t.limo = slot;
  }
  /** jobs.car_taken: car `i` got into (foot.take_io); the limo the first time is a crime, and the X goes to CHOP. */
  carTaken(i) {
    const job = this.job, x = this.items[K.DROP];
    job.inLimo = 0;
    if (i !== job.limo) return;
    job.limo = this.traffic.limo = 0xff;
    if (x.kind === K.KIND_LIMO) {
      this.heat?.add(K.LIMO_HEAT);
      [x.col, x.row, x.kind, job.got] = [...K.CHOP, K.KIND_X, 1];
    }
    job.inLimo = 1;
  }
  /** jobs.said_got, after the car's hint. */
  saidGot() {
    if (!this.job.got) return;
    this.job.got = 0;
    this.said.push('limo');
  }
  /** jobs.car_left: the car the player left is in place `slot`; the limo is kept, and if it flooded, botched. */
  carLeft(slot, sink) {
    const job = this.job;
    if (!job.inLimo) return;
    job.limo = this.traffic.limo = slot;
    job.inLimo = 0;
    if (sink) this.endNextTick(SUBMARINE);
  }
  /**
   * jobs.chop, the end that endNextTick put off (`a`): the limo sunk, botched; or at the chop shop, the player steps
   * out, if there is room, and it is gone; done.
   */
  chop(a) {
    if (a < 0x80) {
      this.said.push(a === ART ? 'art' : 'submarine');
      return this.ended();
    }
    const car = this.player.car, t = this.traffic;
    car.vx = car.vy = 0;
    this.player.leave(t);
    if (this.player.on) {
      t.cars[this.job.limo].on = 0;
      t.mine = 0xff;
    }
    this.done();
  }

  /** As the tests compare it. */
  get state() {
    return {
      seed: this.seed, clock: this.clock, turn: this.turn, rounds: this.rounds, lastCol: this.lastCol,
        lastRow: this.lastRow, list: [...this.list],
      paint: this.paint, arrow: this.arrow ? { way: this.arrow.way, at: [...this.arrow.at], colour: this.arrow.colour,
        sign: this.arrow.sign } : null,
      job: this.job.on ? { ...this.job } : { on: 0, next: this.job.next, lap: this.job.lap, flip: this.job.flip,
        limo: this.job.limo },
      items: this.items.map((p, i) => ({ ...p, back: p.kind === K.AWAY && i < K.COUNT ? p.back : 0 })),
      drops: this.drops.map((d) => (d.kind === K.AWAY ? { kind: K.AWAY } : { ...d })),
    };
  }
}

// ---------- the markers' frame, and the arrow's sums ----------

/** The marker's letters, P, J, X, !, 6 and 7: 8 lines of a byte each. */
const GLYPHS = [[0xa9, 0x96, 0x96, 0xa9, 0x95, 0x95, 0x95, 0x55], [0x6a, 0x56, 0x56, 0x56, 0x56, 0x96, 0x69, 0x55],
  [0x96, 0x96, 0x69, 0x69, 0x69, 0x96, 0x96, 0x55], [0x69, 0x69, 0x69, 0x69, 0x69, 0x55, 0x69, 0x55],
  [0x69, 0x95, 0x95, 0xa9, 0x96, 0x96, 0x69, 0x55], [0xaa, 0x56, 0x56, 0x59, 0x59, 0x65, 0x65, 0x55]];
/** The marker's frame with letter n (0 P, 1 J, 2 X, 3 !, 4 6, 5 7), as jobs.show_letter writes it in. */
function markerFrame(n) {
  const frame = Uint8Array.from(spriteData(K.MARKER));
  GLYPHS[n].forEach((b, j) => (frame[6 * 3 + 1 + 3 * j] = b));
  return frame;
}

/** 400 r / sqrt(1 + r * r), r = i / 64: how far the arrow goes along the smaller distance. */
const A_OFF = Array.from({ length: K.A_CAP }, (_, i) => Math.round((400 * i) / 64 / Math.sqrt(1 + (i / 64) ** 2)));
/** The S's offsets, 12 / sqrt(1 + r * r) by 16 and 12 r / sqrt(1 + r * r), r = i / 32. */
const A_S = Array.from({ length: 32 }, (_, i) => {
  const root = Math.sqrt(1 + (i / 32) ** 2);
  return Math.round(12 / root) * 16 + Math.round((12 * i) / 32 / root);
});
/** 64 * small / big, less than 64 (63 for the same), a bit at a time, both being bytes. */
function ratio(small, big) {
  let a = small, q = 0;
  for (let n = 0; n < 6; n++) {
    const carry = a >> 7;
    a = (a << 1) & 255;
    const bit = carry || a >= big ? 1 : 0;
    if (bit) a = (a - big) & 255;
    q = (q << 1) | bit;
  }
  return q & 63;
}
/** The way of 16, 0 east, for a ratio (11.25 and 33.75 degrees: 13, 43), the bigger's axis and the signs. */
function arrowWay(r, big, neg) {
  let way = r < 13 ? 0 : r < 43 ? 1 : 2;
  if (big) way = 4 - way;
  if (neg[0]) way = 8 - way;
  if (neg[1]) way = (16 - way) & 15;
  return way;
}

// ---------- the program's pickups ----------

/** The same, read from the program. */
export async function readPickups(vice, L) {
  const get = async (name, n = K.ALL) => [...(await vice.read(L[`pickups.${name}`], n))];
  const [col, row, kind, back, near] = await Promise.all(['col', 'row', 'kind', 'back', 'close'].map((n) => get(n)));
  const [lo, hi] = await get('seed', 2), seed = lo | (hi << 8), [clock] = await get('clock', 1),
    [turn] = await get('turn', 1);
  const [rounds] = await get('rounds', 1), [lastCol] = await get('last_col', 1), [lastRow] = await get('last_row', 1),
    [listed] = await get('listed', 1);
  const list = listed ? await get('near_list', listed) : [];
  const [skip] = await get('paint_skip', 1), paint = skip === 0x2c; // (bit: near; jmp, past the marker: not)
  // (the way shown, a_shown: arrow_round makes it a_way before it writes the JMP; a_way is working, on the car's)
  const [tail] = await get('paint_tail', 1), [way] = await get('a_shown', 1);
  const [lo4, hi4] = [await get('a_at_lo', 4), await get('a_at_hi', 4)];
  const [colour] = await get('a_colour', 1), from = await get('s_from', 2); // (ldx #1: the S too; #0: not)
  // (jmp: shown)
  const arrow = tail === 0x4c ? { way, at: lo4.map((v, i) => v | (hi4[i] << 8)), colour, sign: from[1] === 1 } : null;
  const v = [...(await vice.read(K.JOB_VARS, 15 * 64 + 1))].filter((_, i) => i % 64 === 0);
  const [on, next, lap, mins, secs, ticks, half] = v, flip = v[12], [odds] = await vice.read(L['people.odds'] + 1, 1);
  const [limo, steal, inLimo, endAs, got] = [...(await vice.read(K.LIMO_VARS, 4 * 64 + 1))].filter((_,
    i) => i % 64 === 0);
  const job = on ? { on, next, lap, mins, secs, ticks, half, flip, odds, limo, steal, inLimo, endAs, got }
    : { on, next, lap, flip, limo };
  const [dk, dxl, dxh, dyl, dyh, dll, dlh] = await Promise.all(['dkind', 'dx_lo', 'dx_hi', 'dy_lo', 'dy_hi',
    'dlife_lo', 'dlife_hi'].map((n) => get(n, K.DROPS)));
  const drops = dk.map((kind, i) => (kind === K.AWAY ? { kind }
    : { kind, x: dxl[i] | (dxh[i] << 8), y: dyl[i] | (dyh[i] << 8), life: dll[i] | (dlh[i] << 8) }));
  return {
    drops,
    seed, clock, turn, rounds, lastCol, lastRow, list, paint, arrow, job,
    items: col.map((c, i) => ({ col: c, row: row[i], kind: kind[i], back: kind[i] === K.AWAY && i < K.COUNT ? back[i]
      : 0, near: near[i] })),
  };
}
