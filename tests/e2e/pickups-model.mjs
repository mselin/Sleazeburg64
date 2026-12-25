// SPDX-License-Identifier: GPL-2.0-or-later
// A model of the pickups (src/pickups.asm), worked out again here so the tests can hold the program to it frame
// by frame: where they are, which kind, which are away and for how long, and what is shown. The rules are the
// program's: see the comments there for why they are what they are.
import { TrafficCar } from './traffic-model.mjs';
import { assets, CENTRE_X, CENTRE_Y, MAP_SIZE, arrowFrame, spriteData, ARROW_SPRITE, SIGN_SPRITE } from './game.mjs';

export const K = {
  COUNT: 12, REACH: 11, TURN_EACH: 2, NEAR_TILES: 5, BACK_MIN: 83, BACK_SPREAD: 63, CLEAR: 2,
  START_COL: 18, START_ROW: 13, SPRITE: 0x0c40 / 64, AWAY: 0xff, // (the start tile at START: see Pickups)
  SHARES: [87, 159, 205, 241], // a random byte at or above each: cash, donut, bandage, knife (below the first: ammo)
  COLOURS: [8, 5, 10, 1, 15], // orange, green, light red, white, light grey
  // What someone the player kills drops: DROPS at once, for LIFE frames, blinking in the last BLINK; a random
  // byte below CASH_ODDS is cash, else below KNIFE_ODDS a knife (if the player has none).
  DROPS: 3, LIFE: 1000, BLINK: 200, CASH_ODDS: 102, KNIFE_ODDS: 123, DROP_KNIFE: 10,
  // The paint shop's marker (show_paint): where (police.PAINT_X, PAINT_Y), its frame, flashing cyan and white.
  PAINT_X: 304, PAINT_Y: 1192, MARKER: 0x0ec0 / 64, FLASH: [1, 3],
  // The arrow to it (arrow_round, arrow_axes): the view's size; r from which the offset along the smaller
  // distance is 255; bounds by place (the arrow's x, the S's x, the arrow's y, the S's y), as sprite positions;
  // from the view to the arrow's sprite, by axis; the colour, cyan. At the bottom, neither sprite lower than 194:
  // all 21 of its lines above the black band under the city, as every sprite.
  VIEW: [304, 161], A_CAP: 53, A_LOW: [36, 31, 59, 54], A_HIGH: [320, 325, 194, 194], A_K: [26, 49], CYAN: 3,
  // The jobs (jobs.asm): the five J's after the pickups, then the X, all looked at as pickups; their kinds; where
  // the J's are; the jobs' times (minutes, seconds in BCD), pay and half of it (BCD), titles, and the odds of a
  // skater among the passers-by who come while each runs (a kill job's half, people.odds); the X's distance in
  // tiles (big + small / 2) and city hall, where it goes if none is found; the marker's colours; where row 2
  // counts a kill job's skaters. EXECUTIVE TRANSPORT (steal): the limo parked NEAR to FAR tiles away, its ! a
  // tile north of it (KIND_LIMO), then the X at the chop shop (CHOP), and getting in a crime of 10 (heat_a's halves).
  ALL: 18, J_FIRST: 12, DROP: 17, KIND_J: 5, KIND_X: 6, KIND_LIMO: 7,
  J_COL: [31, 67, 43, 91, 7], J_ROW: [26, 50, 86, 2, 50],
  JOBS: [
    { mins: 1, secs: 0x10, pay: 0x1500, half: 0x750, title: 'PIZZA? SURE.', odds: 36, near: 41, far: 81 },
    { mins: 1, secs: 0x50, pay: 0x2000, half: 0x1000, title: 'SKATE OR DIE   0/3', odds: 128 },
    { mins: 2, secs: 0x40, pay: 0x4000, half: 0x2000, title: 'EXECUTIVE TRANSPORT', odds: 36, near: 31, far: 69, steal: 1 },
    { mins: 1, secs: 0x00, pay: 0x2500, half: 0x1250, title: 'CONSULTING FEE', odds: 36, near: 41, far: 81 },
  ],
  RIDER_ODDS: 36, KILL_ODDS: 128, COUNT_AT: 15,
  NEAR: 41, FAR: 81, HALL: [31, 62], FLASH_J: [4 | 0x80, 2 | 0x80, 0 | 0x80], CHOP: [79, 74], LIMO_HEAT: 20, YELLOW: 7, WHITE: 1, HALF: 25,
  JOB_VARS: 0x0840 + 63, // (jobs.on and the rest: the car's sprite frames' last bytes, 64 apart)
  LIMO_VARS: 0x0c40 + 63, // (jobs.limo, steal, in_limo, end_as, got: the pickups' frames')
};
// 400 r / sqrt(1 + r * r), r = i / 64; and the S's offsets, 12 / sqrt(1 + r * r) by 16 and 12 r / sqrt(1 + r * r), r = i / 32.
const A_OFF = Array.from({ length: K.A_CAP }, (_, i) => Math.round((400 * i) / 64 / Math.sqrt(1 + (i / 64) ** 2)));
const A_S = Array.from({ length: 32 }, (_, i) => Math.round(12 / Math.sqrt(1 + (i / 32) ** 2)) * 16 + Math.round((12 * i) / 32 / Math.sqrt(1 + (i / 32) ** 2)));
export const AMMO = 0, CASH = 1, DONUT = 2, BANDAGE = 3, KNIFE = 4;
const PAVEMENT = 4, GRASS = 2;
const kindOfTile = (col, row) => assets.tiles[1280 + assets.map[row * MAP_SIZE + col]];
const w16 = (v) => v & 0xffff;
/** The marker's frame with letter n (0 P, 1 J, 2 X), as jobs.show_letter writes it in: 8 lines of a byte each. */
const GLYPHS = [[0xa9, 0x96, 0x96, 0xa9, 0x95, 0x95, 0x95, 0x55], [0x6a, 0x56, 0x56, 0x56, 0x56, 0x96, 0x69, 0x55], [0x96, 0x96, 0x69, 0x69, 0x69, 0x96, 0x96, 0x55], [0x69, 0x69, 0x69, 0x69, 0x69, 0x55, 0x69, 0x55]];
export function markerFrame(n) {
  const frame = Uint8Array.from(spriteData(K.MARKER));
  GLYPHS[n].forEach((b, j) => (frame[6 * 3 + 1 + 3 * j] = b));
  return frame;
}
const bcdAdd = (a, b) => parseInt((parseInt(a.toString(16), 10) + parseInt(b.toString(16), 10)).toString(), 16);

export class Pickups {
  /** `cam`: the window as it is at start (game.mjs's Camera), whose middle is the tile kept clear (START_COL, ROW). */
  constructor(cam) {
    Object.assign(this, { seed: 0xa7e1, clock: 0, turn: 0, rounds: 0, lastCol: 0, lastRow: 0 });
    this.start = [(cam.x + CENTRE_X) >> 4, (cam.y + CENTRE_Y) >> 4];
    this.list = []; // the near ones, in the order the program keeps them (near_list)
    this.items = Array.from({ length: K.ALL }, () => ({ col: 0, row: 0, kind: 0, back: 0, near: 0 }));
    for (let i = K.COUNT - 1; i >= 0; i--) this.place(i);
    for (let j = 0; j < 5; j++) Object.assign(this.items[K.J_FIRST + j], { col: K.J_COL[j], row: K.J_ROW[j] });
    /** jobs.asm's: on, the job a J starts (next), laps; the time left, frames to the next half second, the half. */
    // The limo job's (limo: its place in the traffic's tables, or 0xff; steal: a limo job runs; inLimo: the player
    // drives it; endAs: the job's end in the next tick, 0xff at the chop shop, else a message; got: NICE LIMO to say).
    this.job = { on: 0, next: 0, lap: 0, mins: 0, secs: 0, ticks: 0, half: 0, flip: 0, odds: K.RIDER_ODDS, limo: 0xff, steal: 0, inLimo: 0, endAs: 0, got: 0 };
    this.traffic = null; // (the world's, for the limo: traffic-model.mjs; and the player, to step out at the chop shop)
    this.player = null;
    this.pCol = 0; // (pickups.p_col, p_row: the player's tile, as show last had it)
    this.pRow = 0;
    this.said = []; // the jobs' messages, in order: 'job', 'done', 'botched', 'limo' (NICE LIMO), 'submarine'
    this.paid = []; // what the X's paid, in BCD
    this.resetJobs();
    [this.lastCol, this.lastRow] = Pickups.tileOf(cam);
    this.allNear(cam);
    /** What picking them up did, for the tests: kinds in the order taken; and whether the player has a knife. */
    this.taken = [];
    this.knife = 0;
    this.ammo = 0; // (the gun takes it: people-model.mjs)
    /** Dropped: kind 1-9 (cash, that many tens of dollars), DROP_KNIFE, or AWAY; where, in pixels; frames left. */
    this.drops = Array.from({ length: K.DROPS }, () => ({ kind: K.AWAY, x: 0, y: 0, life: 0 }));
  }
  /** pickups.drop: someone the player kills, at pixel (x, y), drops cash, a knife, or nothing. */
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
  /** A 16-bit shift register (x^16 + x^5 + x^3 + x^2 + 1): its low byte. */
  rnd() {
    let a = this.seed << 1;
    if (a > 0xffff) a = (a & 0xffff) ^ 0x2d;
    this.seed = a;
    return a & 255;
  }
  static tileOf(cam) {
    return [(cam.x >> 4) & 255, (cam.y >> 4) & 255];
  }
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
  /** Nearness, and the list to match: one that comes near goes on its end; one no longer near is taken off, the last in its place. */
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
  allNear(cam) {
    for (const p of this.items) p.near = 0;
    this.list = [];
    for (let i = K.ALL - 1; i >= 0; i--) this.nearOne(i);
    this.paintNear(cam);
  }
  /** pickups.paint_near: whether the paint shop is near the window, as for a pickup; then it is shown. Then the arrow. */
  paintNear(cam) {
    const within = (d, span) => ((d + K.NEAR_TILES) & 255) <= span + 2 * K.NEAR_TILES;
    this.paint = within((K.PAINT_X >> 4) - this.lastCol, 19) && within((K.PAINT_Y >> 4) - this.lastRow, 10);
    this.arrowRound(cam);
  }
  /**
   * pickups.arrow_round and arrow_axes: with heat, at the wheel (`this.at`, `this.onFoot` as step was given
   * them), and the shop not 12 pixels inside the view, the arrow's way and where it and the S go; else none.
   */
  arrowRound(cam) {
    this.arrow = null;
    if (!this.at) return;
    let shop = [K.PAINT_X, K.PAINT_Y], colour = K.CYAN, sign = true;
    if (!this.heat?.level || this.onFoot) {
      const t = this.target();
      if (!t) return; // (a kill job: no arrow)
      [shop, colour, sign] = [...t, false];
    }
    const c = [cam.x, cam.y];
    if ([0, 1].every((x) => w16(shop[x] - 13 - c[x]) < K.VIEW[x] - 25)) return;
    const d = [0, 1].map((x) => w16(shop[x] - this.at[x])), neg = d.map((v) => v >= 0x8000);
    for (let x = 0; x < 2; x++) if (neg[x]) d[x] = w16(-d[x]);
    while (d[0] > 255 || d[1] > 255) for (let x = 0; x < 2; x++) d[x] >>= 1;
    const swap = d[0] >= d[1] ? 0 : 1, big = d[swap];
    let a = d[1 - swap], q = 0;
    for (let n = 0; n < 6; n++) {
      const carry = a >> 7;
      a = (a << 1) & 255;
      const bit = carry || a >= big ? 1 : 0;
      if (bit) a = (a - big) & 255;
      q = (q << 1) | bit;
    }
    const r = q & 63;
    let way = r < 13 ? 0 : r < 43 ? 1 : 2;
    if (swap) way = 4 - way;
    if (neg[0]) way = 8 - way;
    if (neg[1]) way = (16 - way) & 15;
    const off = r >= K.A_CAP ? 255 : A_OFF[r], so = A_S[r >> 1], at = [0, 0, 0, 0];
    const clamp = (t, i) => {
      const lo = K.A_LOW[i], hi = K.A_HIGH[i];
      return (at[i] = t >= 0x8000 || t < lo ? lo : t > hi ? hi : t);
    };
    for (let x = 1; x >= 0; x--) {
      let t;
      if (x === swap) t = clamp(neg[x] ? 0xff00 : 0x0400, 2 * x); // (past the edge, either way)
      else t = clamp(w16(this.at[x] - c[x] + K.A_K[x] + (neg[x] ? -off : off)), 2 * x);
      const s = (x === swap ? so >> 4 : so) & 15;
      clamp(w16(t + (neg[x] ? s : -s)), 2 * x + 1); // (the S: back towards the player)
    }
    this.arrow = { way, at, colour, sign };
  }
  /** jobs.target: none with a kill job; the X with a delivery, yellow and white by rounds; else the nearest J (the bigger distance), white. */
  target() {
    const job = this.job;
    if (job.odds >= 0x80) return null;
    if (job.on) {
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
  static middle(p) {
    return [p.col * 16 + 8, p.row * 16 + 8];
  }
  /**
   * pickups.update: once a pass, after the window `cam` has moved; nothing more in a frame that is not `quiet`
   * (one that works out colour memory or moves the screen a character).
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
  /**
   * pickups.show, after the passers-by: each near one is picked up if the player is on it (`at`, in pixels);
   * else listed for the multiplexer for the window `cam` if in sight.
   */
  show(cam, at, busy = false) {
    const list = [];
    [this.pCol, this.pRow] = [(at[0] >> 4) & 255, (at[1] >> 4) & 255];
    const within = (d) => w16(d + K.REACH) <= 2 * K.REACH;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const i = this.list[k], p = this.items[i];
      if (p.kind === K.AWAY) continue;
      const [x, y] = Pickups.middle(p);
      if (!busy && within(x - at[0]) && within(y - at[1])) {
        this.take(i);
        continue;
      }
      const t = w16(y - (cam.y - 10)), u = w16(x - (cam.x - 11));
      if (t >= 160 || u > 326) continue;
      if (p.kind >= K.KIND_J) { // (jobs.show_marker: the marker's frame, its letter J or X, flashing)
        const colour = this.clock & 8 ? K.FLASH_J[p.kind - K.KIND_J] : K.YELLOW | 0x80;
        list.push({ y: t + 34, x: u + 8, pointer: K.MARKER, colour, bitmap: markerFrame(p.kind - K.KIND_J + 1) });
      } else list.push(this.sprite(t, u, p.kind));
    }
    for (let i = K.DROPS - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (d.kind === K.AWAY) continue;
      if (!busy && within(d.x - at[0]) && within(d.y - at[1])) {
        this.takeDrop(d);
        continue;
      }
      if (d.life < K.BLINK && this.clock & 8) continue; // blinking off
      const t = w16(d.y - (cam.y - 10)), u = w16(d.x - (cam.x - 11));
      if (t >= 160 || u > 326) continue;
      list.push(this.sprite(t, u, d.kind === K.DROP_KNIFE ? KNIFE : CASH));
    }
    if (this.paint) {
      const t = w16(K.PAINT_Y - (cam.y - 10)), u = w16(K.PAINT_X - (cam.x - 11));
      if (t < 160 && u <= 326) list.push({ y: t + 34, x: u + 8, pointer: K.MARKER, colour: K.FLASH[(this.clock >> 4) & 1] | 0x80 });
    }
    if (this.arrow) { // (show_arrow: the S, then the arrow)
      const a = this.arrow.at;
      if (this.arrow.sign) list.push({ x: a[1], y: a[3], pointer: SIGN_SPRITE, colour: K.CYAN | 0x80 });
      list.push({ x: a[0], y: a[2], pointer: ARROW_SPRITE, colour: this.arrow.colour, bitmap: arrowFrame(this.arrow.way) });
    }
    return list;
  }
  /** jobs.reset: a new game, the first job next; then as at a job's end (ended): the J's back, the X gone. */
  resetJobs() {
    Object.assign(this.job, { next: 0, lap: 0 });
    this.ended();
  }
  ended() {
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
  /**
   * jobs.marker_reached: a J (the job starts: the J's go, and a delivery's X is put down, or the limo and its !) or the X
   * (at_x: done; the chop shop's only at the wheel of the limo, and then in the next tick); the ! is nothing.
   */
  markerReached(kind) {
    const job = this.job;
    if (kind >= K.KIND_X) {
      if (kind !== K.KIND_X) return;
      if (!job.steal) return this.done();
      if (job.inLimo) this.endNextTick(0xff);
      return;
    }
    for (let j = 0; j < 5; j++) this.items[K.J_FIRST + j].kind = K.AWAY;
    const j = K.JOBS[job.next];
    job.odds = j.odds;
    if (j.odds < 0x80) this.pickDrop();
    Object.assign(job, { mins: j.mins, secs: j.secs, on: 1, ticks: 1, half: 0 });
    this.row2 = { text: j.title, ink: 'yellow' };
    this.said.push('job');
  }
  /** pickups.rider: a skater the player kills; with a kill job, one more counted on row 2, and done at its goal. */
  rider() {
    if (this.job.odds < 0x80) return;
    const t = this.row2.text, n = t.charCodeAt(K.COUNT_AT) + 1;
    this.row2 = { ...this.row2, text: t.slice(0, K.COUNT_AT) + String.fromCharCode(n) + t.slice(K.COUNT_AT + 1) };
    if (n === t.charCodeAt(K.COUNT_AT + 2)) this.done();
  }
  /** jobs.done: paid, by the job and the lap (half as much again each lap), and the next job. */
  done() {
    const job = this.job, j = K.JOBS[job.next];
    let pay = j.pay;
    for (let n = 0; n < job.lap && pay <= 0xffff; n++) pay = bcdAdd(pay, j.half); // (to $9999, then no more)
    pay &= 0xffff;
    this.paid.push(pay);
    this.said.push('done');
    if (++job.next === K.JOBS.length) [job.next, job.lap] = [0, (job.lap + 1) & 255];
    this.ended();
  }

  /** jobs.pick_drop: the X on a pavement or plaza tile NEAR to FAR tiles (big + small / 2) away, out of sight of the paint shop; city hall if none in 255 tries. */
  pickDrop() {
    const x = this.items[K.DROP], j = K.JOBS[this.job.next];
    this.job.steal = j.steal ?? 0;
    const placed = () => {
      if (!this.job.steal) return void (x.kind = K.KIND_X);
      this.limoPut();
      x.row = (x.row - 1) & 255;
      x.kind = K.KIND_LIMO;
    };
    for (let tries = 255; tries > 0; tries--) {
      let r = this.rnd();
      if (r >= MAP_SIZE) continue;
      x.col = r;
      r = this.rnd();
      if (r >= MAP_SIZE) continue;
      x.row = r;
      if (kindOfTile(x.col, x.row) !== PAVEMENT) continue;
      if (x.col < (K.PAINT_X >> 4) + 20 && ((x.row - ((K.PAINT_Y >> 4) - 10)) & 255) < 21) continue; // (in sight with the P: they share a frame)
      const a = this.apart(x.col, 0), b = this.apart(x.row, 1), d = Math.max(a, b) + (Math.min(a, b) >> 1);
      if (d >= j.near && d <= j.far) return placed();
    }
    [x.col, x.row] = K.HALL;
    placed();
  }
  /**
   * jobs.limo_put and park_it: the limo in the middle of the drop's tile, facing east, white, standing, with no
   * driver: in the lowest free place if two are free; else in place of the highest car that is not the player's
   * (traffic.mine) nor a police car; else in the free one, or with none, the player's car left.
   */
  limoPut() {
    const t = this.traffic;
    let best = t.mine, free = 0, slot = -1;
    for (let i = t.n - 1; i >= 0; i--) if (!t.cars[i].on) [free, best] = [free + 1, i];
    if (free < 2) for (let i = t.n - 1; i >= 0 && slot < 0; i--) if (i !== t.mine && t.cars[i].on && !t.cars[i].cop) slot = i;
    if (slot < 0) slot = best;
    const [x, y] = Pickups.middle(this.items[K.DROP]);
    t.cars[slot] = new TrafficCar({ x: x << 8, y: y << 8, col: K.WHITE, wreck: 1 });
    t.assist[slot] = 0;
    this.job.limo = t.limo = slot;
  }
  /** jobs.car_taken: car `i` got into (foot.take_io); the limo the first time, a crime of 10 and the X at the chop shop. */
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
  /** jobs.car_left: the car the player left is in place `slot`; the limo kept, and botched in the next tick if it flooded. */
  carLeft(slot, sink) {
    const job = this.job;
    if (!job.inLimo) return;
    job.limo = this.traffic.limo = slot;
    job.inLimo = 0;
    if (sink) this.endNextTick(0x1f); // (status.MSG_SUBMARINE)
  }
  /** jobs.end_next_tick: the job ends in the next tick, as `a` says (tick). */
  endNextTick(a) {
    Object.assign(this.job, { endAs: a, ticks: 1, half: 1 });
  }
  /** jobs.chop: the limo sunk, botched; or at the chop shop, the player steps out, if there is room, and it is gone; done. */
  chop(a) {
    if (a < 0x80) {
      this.said.push('submarine');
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
  /** jobs.tick, once a pass after the status panel: with a job, its time, half a second at a time; none left, botched. */
  tick() {
    const job = this.job;
    if (!job.on || (job.ticks = (job.ticks - 1) & 255)) return;
    job.ticks = K.HALF;
    if ((job.half ^= 1)) return;
    if (job.endAs) return this.chop(job.endAs);
    if (!job.secs && !job.mins) {
      this.said.push('botched');
      return this.ended();
    }
    if (job.secs) job.secs = (job.secs & 15) ? job.secs - 1 : job.secs - 7; // (BCD)
    else [job.mins, job.secs] = [job.mins - 1, 0x59];
  }
  sprite(t, u, kind) {
    return { y: t + 34 + ((this.clock >> 4) & 1), x: u + 8, pointer: K.SPRITE + kind, colour: K.COLOURS[kind] | 0x80 };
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
  get state() {
    return {
      seed: this.seed, clock: this.clock, turn: this.turn, rounds: this.rounds, lastCol: this.lastCol, lastRow: this.lastRow, list: [...this.list],
      paint: this.paint, arrow: this.arrow ? { way: this.arrow.way, at: [...this.arrow.at], colour: this.arrow.colour, sign: this.arrow.sign } : null,
      job: this.job.on ? { ...this.job } : { on: 0, next: this.job.next, lap: this.job.lap, flip: this.job.flip, limo: this.job.limo },
      items: this.items.map((p, i) => ({ ...p, back: p.kind === K.AWAY && i < K.COUNT ? p.back : 0 })),
      drops: this.drops.map((d) => (d.kind === K.AWAY ? { kind: K.AWAY } : { ...d })),
    };
  }
}

/** The same, read from the program. */
export async function readPickups(vice, L) {
  const get = async (name, n = K.ALL) => [...(await vice.read(L[`pickups.${name}`], n))];
  const [col, row, kind, back, near] = await Promise.all(['col', 'row', 'kind', 'back', 'close'].map((n) => get(n)));
  const [lo, hi] = await get('seed', 2), seed = lo | (hi << 8), [clock] = await get('clock', 1), [turn] = await get('turn', 1);
  const [rounds] = await get('rounds', 1), [lastCol] = await get('last_col', 1), [lastRow] = await get('last_row', 1), [listed] = await get('listed', 1);
  const list = listed ? await get('near_list', listed) : [];
  const [skip] = await get('paint_skip', 1), paint = skip === 0x2c; // (bit: near; jmp, past the marker: not)
  // (the way shown, a_shown: arrow_round makes it a_way before it writes the JMP; a_way is working, on the car's)
  const [tail] = await get('paint_tail', 1), [way] = await get('a_shown', 1);
  const [lo4, hi4] = [await get('a_at_lo', 4), await get('a_at_hi', 4)];
  const [colour] = await get('a_colour', 1), from = await get('s_from', 2); // (ldx #1: the S too; #0: not)
  const arrow = tail === 0x4c ? { way, at: lo4.map((v, i) => v | (hi4[i] << 8)), colour, sign: from[1] === 1 } : null; // (jmp: shown)
  const v = [...(await vice.read(K.JOB_VARS, 15 * 64 + 1))].filter((_, i) => i % 64 === 0);
  const [on, next, lap, mins, secs, ticks, half] = v, flip = v[12], [odds] = await vice.read(L['people.odds'] + 1, 1);
  const [limo, steal, inLimo, endAs, got] = [...(await vice.read(K.LIMO_VARS, 4 * 64 + 1))].filter((_, i) => i % 64 === 0);
  const job = on ? { on, next, lap, mins, secs, ticks, half, flip, odds, limo, steal, inLimo, endAs, got } : { on, next, lap, flip, limo };
  const [dk, dxl, dxh, dyl, dyh, dll, dlh] = await Promise.all(['dkind', 'dx_lo', 'dx_hi', 'dy_lo', 'dy_hi', 'dlife_lo', 'dlife_hi'].map((n) => get(n, K.DROPS)));
  const drops = dk.map((kind, i) => (kind === K.AWAY ? { kind } : { kind, x: dxl[i] | (dxh[i] << 8), y: dyl[i] | (dyh[i] << 8), life: dll[i] | (dlh[i] << 8) }));
  return {
    drops,
    seed, clock, turn, rounds, lastCol, lastRow, list, paint, arrow, job,
    items: col.map((c, i) => ({ col: c, row: row[i], kind: kind[i], back: kind[i] === K.AWAY && i < K.COUNT ? back[i] : 0, near: near[i] })),
  };
}
