// SPDX-License-Identifier: GPL-2.0-or-later
// A model of Sleazeburg128's driver assistance on modern (the design's "Cursed driver assistance"), bank 1's half
// (src/assist.asm, and src/brakes.asm's emergency braking: brakes-model.mjs), for the end-to-end tests to hold the
// program to, and its sounds (src/alarm.asm: Sound). The game's half is in the other models: the car's
// (car-model.mjs: assist, hold, flip, fast, and emergency braking's bytes; radio.engine and radio.drive), each
// traffic place's (traffic-model.mjs: assist; radio.fit) and what getting in and out does with it (foot-model.mjs:
// radio.got, radio.park, with the alarm's car). play.mjs's World runs it after each pass, as the bottom interrupt
// runs bank 1's after the frame the pass made, on modern only; and the sounds every frame, the late ones too.
import { JOY } from './vice.mjs';
import { Rnd, hazardBitmap } from './traffic-model.mjs';
import { Brakes } from './brakes-model.mjs';
import { direction16 } from './car-model.mjs';

export const ASSIST = {
  SEED: [0x28, 0xc1], // assist.seed: its own random numbers, so that the traffic's are as on classic
  STOPPED: 1, // anti-theft's last step: stopped for good
  SWERVING: 40, // the frames lane assist holds the wheel
};

/**
 * What it says (assist.MSG_*), by the name the tests use: the car alarm's six words from 6, the last a police car's,
 * then the GAGGLE cameras' six lines from 12 (cams-model.mjs), their three on being tampered with from 18, and
 * their four as they go dark from 21.
 */
export const SAID = [null, 'THEFT', 'NO', 'LANE', 'BRAKE', 'LIFT', 'BWEEP', 'WAILS', 'ANTHEM', 'NO ONE', '1987', 'EXPECT',
  'CAM 3,000', 'CAM COPS', 'CAM SMILE', 'CAM SIDE', 'CAM SOLD', 'CAM 64',
  'CAM HELP', 'CAM LOGGED', 'CAM CLOUD', 'CAM PRIVACY', 'CAM PIGEON', 'CAM 404', 'CAM GEESE'];

/** The SID's frequency register for `hz` on a PAL machine. */
export const pitch = (hz) => Math.round((hz * 16777216) / 985248);
const stage = (n, hz, ad, sr, ctrl) => [n, pitch(hz) & 255, pitch(hz) >> 8, ad, sr, ctrl];
const TRI = 0x10, PULSE = 0x40;

/** src/alarm.asm's numbers. */
export const SOUND = {
  FRAMES: 1000, // the alarm's 20 seconds ...
  SAYS_AT: 650, // ... and the frames left when it has its word (7 seconds in)
  LIMITS: [...Array.from({ length: 14 }, (_, j) => 100 * (j + 1) ** 2), 20306], // steps of 20 pixels in quarter squares, then hearing (285)
  RATE_BY: [4, 4, 4, 4, 4, 5, 5, 5, 6, 7, 8, 8, 9, 9, 10, 0], // the attack rate, by the steps past
  SAY_NEAR: 22500, // its word nearer than 300 pixels
  RELEASE: 6,
  CHANCES: [43, 86, 128, 171, 214], // one of six words: rnd below the first, ... at or past the last
  MSG_ALARM: 6,
  HIGH: pitch(1250),
  LOW: pitch(850),
  // the scripts: the alarm's note (as it is now), lane assist's chime, braking's beeps; a step each 6 bytes
  CHIME: [stage(2, 988, 0, 0, TRI), stage(1, 988, 0x33, 0xf3, TRI | 1), stage(4, 988, 0x33, 0xf3, TRI), stage(1, 784, 0x34, 0xf4, TRI | 1), stage(9, 784, 0x34, 0xf4, TRI)],
  BEEPS: [stage(2, 1760, 0, 0, PULSE), ...[4, 3, 4].flatMap((n) => [stage(1, 1760, 0x22, 0x92, PULSE | 1), stage(n, 1760, 0x22, 0x92, PULSE)])],
  // a GAGGLE camera's beep (src/cams.asm), whose pitch and envelope warble writes: low, high
  WARBLE: [stage(2, 1700, 0, 0, PULSE), stage(1, 1700, 0, 0xf0, PULSE | 1), stage(4, 1700, 0, 0xf0, PULSE)],
  WARBLE_PITCH: [pitch(1300), pitch(1700)],
};
SOUND.CHIME_AT = 6;
SOUND.BEEPS_AT = SOUND.CHIME_AT + 6 * (SOUND.CHIME.length + 1);
SOUND.WARBLE_AT = SOUND.BEEPS_AT + 6 * (SOUND.BEEPS.length + 1);
const SCRIPTS = [stage(0, 0, 0, 0, PULSE), ...SOUND.CHIME, stage(0, 0, 0, 0, 0), ...SOUND.BEEPS, stage(0, 0, 0, 0, 0), ...SOUND.WARBLE, stage(0, 0, 0, 0, 0)].flat();

/**
 * A quarter of dx squared plus a quarter of dy squared, rounded down each (sounds.add_q's, by quarter squares), or
 * null when either is 512 or more, or the sum past 65535.
 */
export function quarters(dx, dy) {
  const q = (d) => {
    const m = d & 0x8000 ? 0x10000 - (d & 0xffff) : d & 0xffff;
    return m >= 512 ? null : (m * m) >> 2;
  };
  const qx = q(dx), qy = q(dy);
  return qx === null || qy === null || qx + qy > 0xffff ? null : qx + qy;
}
/** sounds.loudness: the attack rate for `sum` (quarters'), by how many steps of 20 pixels it is past; 0 unheard. */
export const loudness = (sum) => SOUND.RATE_BY[SOUND.LIMITS.filter((l) => sum >= l).length];

/**
 * The sounds on modern (src/alarm.asm), on the SID's voice 3: the car alarm anti-theft sets off, lane assist's
 * chime and braking's beeps. `voice` is what they last wrote there (frequency low, high, attack and decay, sustain
 * and release, control register), or null when the radio or Big Honk may have written since.
 */
export class Sound {
  constructor() {
    Object.assign(this, { left: 0, beat: 0, hi: 0, noteRate: 0, rate: 0, near: 0, owned: 0, cueAt: 0, cueLeft: 0, busy: 0, cop: 0, due: 0, mute: 0, held: 0 });
    this.scripts = [...SCRIPTS];
    this.voice = null;
    // The hazard lights: the way HAZARD_FRAME is drawn for ($ff none yet), HAZARD_LIT as bank 1 last wrote it
    // ($ff: not yet), and the frame's byte 63, HAZARD_LIT itself, in bank 0.
    Object.assign(this, { drawn: 0xff, lit: 0xff, frameLit: 0 });
  }
  /** sounds.cue: in assist.frame, before it says what it has to (`a`, assist's msg); `w` the World. */
  cue(w, a) {
    const t = w.traffic, SLOTS = t.n;
    if (a.msg === 1) { // anti-theft has stopped the player's car: its alarm, from a high note
      Object.assign(this, { left: SOUND.FRAMES, beat: 0, hi: 0, due: 0, cop: t.carCop });
      t.alarmCar = SLOTS;
    } else if (a.msg === 3 || a.msg === 4) Object.assign(this, { cueAt: a.msg === 3 ? SOUND.CHIME_AT : SOUND.BEEPS_AT, cueLeft: 0 });
    if (!this.left) {
      t.alarmCar = 0xff;
      return;
    }
    const x = t.alarmCar;
    if (x === SLOTS) [this.rate, this.near] = [SOUND.RATE_BY[0], 1]; // the player in it
    else {
      const c = t.cars[x];
      if (!c.on || c.sink || (t.assist[x] & 0x3f) !== ASSIST.STOPPED) { // gone, flooded or another car: it ends
        this.left = 0;
        t.alarmCar = 0xff;
        return;
      }
      const [px, py] = w.playerAt, sum = quarters(c.px - px, c.py - py);
      if (sum === null) [this.rate, this.near] = [0, 0]; // 512 pixels or more across or down
      else {
        this.rate = loudness(sum);
        this.near = sum < SOUND.SAY_NEAR ? 1 : 0;
      }
    }
    if (this.due && !a.msg) { // 7 seconds in: its word, when assist has nothing else to say
      this.due = 0;
      if (this.near) {
        let k = 5;
        if (!this.cop) {
          const r = a.rnd.next();
          k = SOUND.CHANCES.findIndex((c) => r < c);
          if (k < 0) k = 5;
        }
        a.msg = SOUND.MSG_ALARM + k;
      }
    }
  }
  /** sounds.frame: every frame on modern, after the radio has played (`mute` Big Honk's flag, the radio's HONK). */
  frame(mute = 0) {
    if (!this.busy || mute) this.voice = null; // (the radio, or Big Honk, has had voice 3)
    Object.assign(this, { mute, busy: 0 });
    if (this.cueAt) { // a chime or beeps: a step of them
      let on = true;
      if (!this.cueLeft) {
        const n = this.scripts[this.cueAt];
        if (!n) [this.cueAt, on] = [0, false];
        else {
          this.cueLeft = n;
          if (!mute) this.put(this.cueAt);
          this.cueAt += 6;
        }
      }
      if (on) Object.assign(this, { cueLeft: this.cueLeft - 1, busy: 1, owned: 0 });
    }
    if (!this.left) return;
    this.held = mute | this.cueAt;
    if (this.held) this.owned = 0;
    const note = this.scripts;
    if (!this.beat) { // a new note, high and low in turn: the hard restart first
      this.hi ^= 1;
      const p = this.hi ? SOUND.HIGH : SOUND.LOW;
      note.splice(1, 5, p & 255, p >> 8, 0, 0, 0x40);
      this.owned = 0;
      this.noteRate = this.rate;
      if (this.noteRate && !this.held) {
        this.put(0);
        this.owned = 1;
      }
    } else if (this.owned && this.beat === 2) { // its gate on
      note.splice(3, 3, (this.noteRate << 4) & 255, 0xf0 | Math.max(this.noteRate, SOUND.RELEASE), 0x41);
      this.put(0);
    } else if (this.owned && this.beat === 3) { // and off after a frame
      note[5] = 0x40;
      this.put(0);
    }
    if (this.noteRate) this.busy = 1;
    if (++this.beat === (this.hi ^ 13)) this.beat = 0;
    if (--this.left === SOUND.SAYS_AT) this.due = 1;
  }
  put(y) {
    this.voice = this.scripts.slice(y + 1, y + 6);
  }
  /**
   * sounds.warble, for a GAGGLE camera's alarm (cams-model.mjs): its beep, high (`hi` 1, 1700 Hz) or low (1300),
   * the attack `rate` (loudness's, not 0) and the release no quicker than RELEASE, from the next frame on; not over
   * a chime or the beeps.
   */
  warble(rate, hi) {
    if (this.cueAt && this.cueAt < SOUND.WARBLE_AT) return;
    const s = this.scripts, at = SOUND.WARBLE_AT, p = SOUND.WARBLE_PITCH[hi];
    for (const o of [1, 7, 13]) [s[at + o], s[at + o + 1]] = [p & 255, p >> 8];
    for (const o of [9, 15]) [s[at + o], s[at + o + 1]] = [(rate << 4) & 255, 0xf0 | Math.max(rate, SOUND.RELEASE)];
    Object.assign(this, { cueAt: at, cueLeft: 0 });
  }
  /**
   * sounds.hazard, after each frame of the sounds: the alarmed car's hazard lights lit with each high note of its
   * alarm (HAZARD_LIT 1), and HAZARD_FRAME drawn for the way that car faces if it is lit and drawn for another.
   * The next pass lists them (src/dial.asm).
   */
  hazard(w) {
    const t = w.traffic, x = t.alarmCar;
    let lit = 0;
    if (this.left && x <= t.n && this.hi) {
      lit = 1;
      this.drawn = (x === t.n ? direction16(w.car.angle) : t.cars[x].face) & 7;
    }
    this.lit = this.frameLit = lit;
  }
  /** Bank 1's bytes, as readAssist reads them (sounds.left to held, the alarm's note and the cameras' beep). */
  get state() {
    const k = ['beat', 'hi', 'noteRate', 'rate', 'near', 'owned', 'cueAt', 'cueLeft', 'busy', 'cop', 'due', 'mute', 'held'];
    const beep = this.scripts.slice(SOUND.WARBLE_AT, SOUND.WARBLE_AT + 6 * SOUND.WARBLE.length);
    return { bytes: [this.left & 255, this.left >> 8, ...k.map((n) => this[n] & 255)], note: this.scripts.slice(0, 6), beep, hazard: [this.drawn, this.lit] };
  }
}

export class Assist {
  constructor() {
    this.rnd = new Rnd(...ASSIST.SEED);
    // assist.wait, swerve, pull (negative left, positive right), was_on, msg, ticked; and what it said last.
    Object.assign(this, { wait: 0, swerve: 0, pull: 0, wasOn: 0, msg: 0, ticked: 0, said: null });
    this.brakes = new Brakes();
    this.sound = new Sound();
  }
  /**
   * The bottom interrupts after a pass of World `w`'s: `late` frames shown again (the pass was not done in time:
   * only the sounds' frame and the cameras'), then the fresh one: assist.frame, then the sounds' (the World then
   * has the cameras' frame).
   */
  step(w, late = 0) {
    const mute = w.honk?.flap ? 8 : 0; // (the radio's HONK)
    for (let i = 0; i < late; i++) {
      this.sound.frame(mute);
      this.sound.hazard(w);
      w.cams?.frame(w); // (a camera's beep from the next frame on)
    }
    if (w.fresh) this.afresh(w);
    this.roll(w.traffic);
    this.brakes.frame(w, this);
    w.cams?.watch(w, this); // (the GAGGLE cameras', before count too)
    this.count(w.player, w.car, w.traffic.tick);
    const pull = this.pull;
    w.car.hold = pull ? JOY.LEFT | JOY.RIGHT : 0; // (steer: both held, then the one let go)
    w.car.flip = !pull ? 0 : pull & 0x80 ? JOY.RIGHT : JOY.LEFT;
    this.sound.cue(w, this);
    if (this.msg) [this.said, this.msg] = [SAID[this.msg], 0]; // (say)
    this.sound.frame(mute);
    this.sound.hazard(w);
  }
  /**
   * Each new car's: every police car has anti-theft, one in five else; lane assist one in five not police, and
   * emergency braking one in four.
   */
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
      if (!(a & 1) && this.rnd.next() < 64) steps |= 0x40;
      t.assist[x] = steps;
    }
  }
  /** assist.afoot: on foot, lane assist lets go, and starts afresh in the next car. */
  afoot(car) {
    Object.assign(this, { wait: 0, swerve: 0, pull: 0, wasOn: 1 });
    car.fast = 0x80;
  }
  /**
   * src/bank1.asm's afresh, in the pass of a new game after jail (play.mjs's newGame; the cameras' renew is
   * freshCity's): the player's car as the start's: lane assist and emergency braking as after getting out (afresh
   * in the next car), its alarm silent (sounds.gone), no driver assistance and not a police car.
   */
  afresh(w) {
    const { car, traffic } = w;
    this.sound.left = 0;
    traffic.alarmCar = 0xff;
    this.afoot(car);
    this.brakes.afoot(car);
    car.assist = traffic.carCop = 0;
  }
  /** The player's car's, in the steps of the tick car.update had (one before the traffic's now). */
  count(player, car, tick) {
    if (player.on) return this.afoot(car);
    if (this.wasOn) {
      this.wasOn = 0;
      if ((car.assist & 0x3f) === ASSIST.STOPPED) this.msg = 2; // just got in: the immobiliser says no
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
    if ((car.assist & 0x3f) > ASSIST.STOPPED && !(this.ticked & 31)) {
      car.assist = (car.assist - 1) & 255;
      if ((car.assist & 0x3f) === ASSIST.STOPPED) this.msg = 1;
    }
    car.fast = 0x80;
  }
  /** Bank 1's bytes, as readAssist reads them. */
  get state() {
    const { rnd, wait, swerve, pull, wasOn, ticked, brakes, sound } = this;
    return { seed: [rnd.lo, rnd.hi], wait, swerve, pull, wasOn, ticked, brakes: brakes.state, sounds: sound.state };
  }
}

/**
 * The driver assistance's bytes in the program: the game's in the common RAM (radio.hold to car_assist, and
 * radio.way_on to look_dir, and alarm_car and car_cop, src/dial.asm; L the game's labels) and bank 1's (F the
 * labels of the whole program, src/c128.asm), emergency braking's from brakes.way to reach, and the sounds' (the
 * hazard lights' drawn and lit too). And the hazard lights' frame in bank 0: HAZARD_LIT, and the frame once bank 1
 * has drawn it. With `voice`, the SID's voice 3 too: its frequency, attack and decay, sustain and release, and
 * control register.
 */
export async function readAssist(vice, L, F, n, voice = false) {
  const b = await vice.read(L['radio.hold'], 3), places = await vice.read(L['radio.assist'], n + 1);
  const seed = await vice.read(F['assist.seed'], 2, 'ram01'), v = await vice.read(F['assist.wait'], 6, 'ram01');
  const brakes = await vice.read(F['brakes.way'], 18, 'ram01'), e = await vice.read(L['radio.way_on'], 7);
  const alarm = await vice.read(L['radio.alarm_car'], 2);
  const sounds = await vice.read(F['sounds.left'], 15, 'ram01'), note = await vice.read(F['sounds.note'], 6, 'ram01');
  const beep = await vice.read(F['sounds.note'] + SOUND.WARBLE_AT, 6 * SOUND.WARBLE.length, 'ram01');
  const hazard = await vice.read(F['sounds.drawn'], 2, 'ram01'), frame = await vice.read(L.HAZARD_FRAME, 64);
  const sid = voice ? await vice.read(0xd400 + 14, 7) : null;
  return {
    car: { hold: b[0], flip: b[1], fast: b[2], assist: places[n], braking: [...e], alarmCar: alarm[0], carCop: alarm[1] },
    places: [...places.subarray(0, n)],
    bank1: {
      seed: [...seed], wait: v[0], swerve: v[1], pull: v[2], wasOn: v[3], ticked: v[5], brakes: [...brakes],
      sounds: { bytes: [...sounds], note: [...note], beep: [...beep], hazard: [...hazard] },
    },
    hazard: { lit: frame[63], ...(hazard[0] !== 0xff ? { frame: [...frame.subarray(0, 63)] } : {}) },
    ...(voice ? { voice: [sid[0], sid[1], sid[5], sid[6], sid[4]] } : {}),
  };
}

/** The same from the models. */
export const assistState = (w) => ({
  car: {
    hold: w.car.hold, flip: w.car.flip, fast: w.car.fast, assist: w.car.assist,
    braking: ['wayOn', 'brakeBy', 'latch', 'released', 'tell', 'speedLo', 'lookDir'].map((k) => w.car[k]),
    alarmCar: w.traffic.alarmCar, carCop: w.traffic.carCop,
  },
  places: [...w.traffic.assist],
  bank1: w.assist.state,
  hazard: { lit: w.assist.sound.frameLit, ...(w.assist.sound.drawn !== 0xff ? { frame: [...hazardBitmap(w.assist.sound.drawn)] } : {}) },
  ...(w.assist.sound.voice ? { voice: w.assist.sound.voice } : {}),
});
