// SPDX-License-Identifier: GPL-2.0-or-later
// A model of Sleazeburg128's driver assistance on modern (the design's "Cursed driver assistance"), bank 1's half
// (src/assist.asm), for the end-to-end tests to hold the program to. The game's half is in the other models: the
// car's (car-model.mjs: assist, hold, flip, fast; radio.engine and radio.drive), each traffic place's
// (traffic-model.mjs: assist; radio.fit) and what getting in and out does with it (foot-model.mjs: radio.got,
// radio.park). play.mjs's World runs it after each pass, as the bottom interrupt runs bank 1's after the frame
// the pass made, on modern only.
import { JOY } from './vice.mjs';
import { Rnd } from './traffic-model.mjs';

export const ASSIST = {
  SEED: [0x28, 0xc1], // assist.seed: its own random numbers, so that the traffic's are as on classic
  STOPPED: 1, // anti-theft's last step: stopped for good
  SWERVING: 40, // the frames lane assist holds the wheel
};

/** What it says (assist.MSG_*), by the name the tests use. */
export const SAID = [null, 'THEFT', 'NO', 'LANE'];

export class Assist {
  constructor() {
    this.rnd = new Rnd(...ASSIST.SEED);
    // assist.wait, swerve, pull (negative left, positive right), was_on, msg, ticked; and what it said last.
    Object.assign(this, { wait: 0, swerve: 0, pull: 0, wasOn: 0, msg: 0, ticked: 0, said: null });
  }
  /** assist.frame: after a pass of World `w`'s. */
  step(w) {
    this.roll(w.traffic);
    this.count(w.player, w.car, w.traffic.tick);
    const pull = this.pull;
    w.car.hold = pull ? JOY.LEFT | JOY.RIGHT : 0; // (steer: both held, then the one let go)
    w.car.flip = !pull ? 0 : pull & 0x80 ? JOY.RIGHT : JOY.LEFT;
    if (this.msg) [this.said, this.msg] = [SAID[this.msg], 0]; // (say)
  }
  /** Each new car's: every police car has anti-theft, one in five else; lane assist one in five not police. */
  roll(t) {
    for (let x = t.n - 1; x >= 0; x--) {
      const a = t.assist[x];
      if ((a & 0xfe) !== 0x7e) continue;
      let steps = 0;
      if (a & 1 || this.rnd.next() < 51) {
        const r = this.rnd.next() >> 4;
        steps = 17 + r + (r >> 1); // 17 to 39 steps of 32 frames
      }
      if (!(a & 1) && this.rnd.next() < 51) steps |= 0x80;
      t.assist[x] = steps;
    }
  }
  /** The player's car's, in the steps of the tick car.update had (one before the traffic's now). */
  count(player, car, tick) {
    if (player.on) {
      Object.assign(this, { wait: 0, swerve: 0, pull: 0, wasOn: 1 });
      car.fast = 0x80;
      return;
    }
    if (this.wasOn) {
      this.wasOn = 0;
      if ((car.assist & 0x7f) === ASSIST.STOPPED) this.msg = 2; // just got in: the immobiliser says no
    }
    if (car.fast === 0x80) return; // car.update has not run since the last look
    this.ticked = (tick - 1) & 255;
    if (car.assist & 0x80) {
      if (this.swerve) {
        if (!--this.swerve) this.pull = 0;
        else if (!(this.swerve & 7) && this.rnd.next() < 171) this.pull ^= 0xfe; // every 8 frames, two in three
      } else if (car.fast && !(car.fast & 0x80) && !(this.ticked & 15)) { // forward at 256 or more, every 16 frames
        if (!this.wait) this.wait = 16 + (this.rnd.next() & 31);
        if (!--this.wait) {
          this.swerve = ASSIST.SWERVING;
          this.msg = 3;
          this.pull = (this.rnd.next() & 0x80) | 0x40;
        }
      }
    }
    if ((car.assist & 0x7f) > ASSIST.STOPPED && !(this.ticked & 31)) {
      car.assist = (car.assist - 1) & 255;
      if ((car.assist & 0x7f) === ASSIST.STOPPED) this.msg = 1;
    }
    car.fast = 0x80;
  }
  /** Bank 1's bytes, as readAssist reads them. */
  get state() {
    return { seed: [this.rnd.lo, this.rnd.hi], wait: this.wait, swerve: this.swerve, pull: this.pull, wasOn: this.wasOn, ticked: this.ticked };
  }
}

/**
 * The driver assistance's bytes in the program: the game's in the common bottom 4K (radio.hold to car_assist, src/
 * dial.asm; L the game's labels) and bank 1's (F the labels of the whole program, src/c128.asm).
 */
export async function readAssist(vice, L, F, n) {
  const b = await vice.read(L['radio.hold'], 3), places = await vice.read(L['radio.assist'], n + 1);
  const seed = await vice.read(F['assist.seed'], 2, 'ram01'), v = await vice.read(F['assist.wait'], 6, 'ram01');
  return {
    car: { hold: b[0], flip: b[1], fast: b[2], assist: places[n] },
    places: [...places.subarray(0, n)],
    bank1: { seed: [...seed], wait: v[0], swerve: v[1], pull: v[2], wasOn: v[3], ticked: v[5] },
  };
}

/** The same from the models. */
export const assistState = (w) => ({
  car: { hold: w.car.hold, flip: w.car.flip, fast: w.car.fast, assist: w.car.assist },
  places: [...w.traffic.assist],
  bank1: w.assist.state,
});
