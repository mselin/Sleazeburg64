// SPDX-License-Identifier: GPL-2.0-or-later
// Sleazeburg128's driver assistance on modern (the design's "Cursed driver assistance"), and its sounds. This is the
// model of bank 1's half of it (src/assist.asm, src/brakes.asm, src/alarm.asm), for the end-to-end tests to hold the
// program to.
//
// There are three. Anti-theft stops a car for good some seconds after the player takes it, and sets off its alarm.
// Lane assist now and then takes the wheel, one way and then maybe the other. Emergency braking brakes for what is in
// the way; it has a model of its own, brakes-model.mjs. Which of them a car has is rolled when it appears (roll), and
// stays with the car whoever is in it. A car's assistance is a byte: the low six bits anti-theft's steps left (0
// none, 1 stopped for good), bit 6 emergency braking, bit 7 lane assist.
//
// play.mjs's World runs Assist.step after each pass of the main loop, as the bottom interrupt runs bank 1's after the
// frame the pass made. A pass that was not done in time has its last frame shown again: such a late frame has the
// sounds and the cameras, and nothing else of this.
//
// The game's half is in the other models: in car-model.mjs what the car does with it (assist, hold, flip, fast, and
// emergency braking's bytes; radio.engine and radio.drive), in traffic-model.mjs each place's (assist; radio.fit),
// and in foot-model.mjs what getting in and out does with it (radio.got, radio.park, with the alarm's car).
//
// Start at Assist.step. After Assist comes Sound: the car alarm, lane assist's chime and braking's beeps, and the
// GAGGLE cameras' beep (cams-model.mjs).
import { JOY } from './vice.mjs';
import { Rnd, hazardBitmap } from './traffic-model.mjs';
import { Brakes } from './brakes-model.mjs';
import { direction16 } from './car-model.mjs';

const ASSIST = {
  SEED: [0x28, 0xc1], // assist.seed: its own random numbers, so that the traffic's are as on classic
  STOPPED: 1, // anti-theft's last step: stopped for good
  SWERVING: 40, // the frames lane assist holds the wheel
};

/**
 * What it says (assist.MSG_*), by the name the tests use: the car alarm's six words from 6, the last a police car's,
 * then the GAGGLE cameras' six lines from 12 (cams-model.mjs), their three on being tampered with from 18, and
 * their four as they go dark from 21.
 */
const SAID = [null, 'THEFT', 'NO', 'LANE', 'BRAKE', 'LIFT', 'BWEEP', 'WAILS', 'ANTHEM', 'NO ONE', '1987', 'EXPECT',
  'CAM 3,000', 'CAM COPS', 'CAM SMILE', 'CAM SIDE', 'CAM SOLD', 'CAM 64',
  'CAM HELP', 'CAM LOGGED', 'CAM CLOUD', 'CAM PRIVACY', 'CAM PIGEON', 'CAM 404', 'CAM GEESE'];
const SAY = { STOPPED: 1, NO: 2, LANE: 3, BRAKE: 4, ALARM: 6 }; // the ones this model says, or listens for

// ---------- the driver assistance ----------

export class Assist {
  constructor() {
    this.rnd = new Rnd(...ASSIST.SEED);
    // Lane assist's: 16-frame steps before it takes the wheel, frames it still holds it, and which way it pulls
    // (assist.wait, swerve, pull: negative left, positive right).
    Object.assign(this, { wait: 0, swerve: 0, pull: 0 });
    // Whether the player was on foot at the last look, what it has to say, the tick counted last (was_on, msg,
    // ticked); and what it said last.
    Object.assign(this, { wasOn: 0, msg: 0, ticked: 0, said: null });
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
   * Each new car's (radio.fit marks it 0x7e, or 0x7f for a police car): every police car has anti-theft, one in five
   * else; lane assist one in five not police, and emergency braking one in four.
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
  /**
   * The player's car's, once car.update has run since the last look (fast is not 0x80), in the steps of the tick
   * that had (one before the traffic's now). On foot it lets go of the wheel and starts afresh in the next car.
   */
  count(player, car, tick) {
    if (player.on) {
      Object.assign(this, { wait: 0, swerve: 0, pull: 0, wasOn: 1 });
      car.fast = 0x80;
      return;
    }
    if (this.wasOn) {
      this.wasOn = 0;
      if ((car.assist & 0x3f) === ASSIST.STOPPED) this.msg = SAY.NO; // just got in: the immobiliser says no
    }
    if (car.fast === 0x80) return;
    this.ticked = (tick - 1) & 255;
    if (car.assist & 0x80) this.lane(car);
    if ((car.assist & 0x3f) > ASSIST.STOPPED && !(this.ticked & 31)) { // anti-theft: a step every 32 frames
      car.assist = (car.assist - 1) & 255;
      if ((car.assist & 0x3f) === ASSIST.STOPPED) this.msg = SAY.STOPPED;
    }
    car.fast = 0x80;
  }
  /**
   * Lane assist, driven forward at 256 or more (a pixel a frame): every 16 to 47 steps of 16 frames it takes the
   * wheel for SWERVING frames, one way at random, and every 8 of them, two times in three, the other.
   */
  lane(car) {
    if (this.swerve) {
      if (!--this.swerve) this.pull = 0;
      else if (!(this.swerve & 7) && this.rnd.next() < 171) this.pull ^= 0xfe;
      return;
    }
    if (!car.fast || car.fast & 0x80 || this.ticked & 15) return;
    if (!this.wait) this.wait = 16 + (this.rnd.next() & 31);
    if (--this.wait) return;
    this.swerve = ASSIST.SWERVING;
    this.msg = SAY.LANE;
    this.pull = (this.rnd.next() & 0x80) | 0x40;
  }
  /** Bank 1's bytes, as readAssist reads them. */
  get state() {
    const { rnd, wait, swerve, pull, wasOn, ticked, brakes, sound } = this;
    return { seed: [rnd.lo, rnd.hi], wait, swerve, pull, wasOn, ticked, brakes: brakes.state, sounds: sound.state };
  }
}

// ---------- its sounds: what they are made of ----------

/** The SID's frequency register for `hz` on a PAL machine. */
export const pitch = (hz) => Math.round((hz * 16777216) / 985248);
/** A step of a sound's script: the frames it lasts, then voice 3's registers: pitch, envelope, control. */
const stage = (n, hz, ad, sr, ctrl) => [n, pitch(hz) & 255, pitch(hz) >> 8, ad, sr, ctrl];
const TRI = 0x10, PULSE = 0x40;

/** src/alarm.asm's numbers. */
export const SOUND = {
  FRAMES: 1000, // the alarm's 20 seconds ...
  SAYS_AT: 650, // ... and the frames left when it has its word (7 seconds in)
  // How loud it is, by the distance: the steps of 20 pixels in quarter squares, then as far as it is heard (285); and
  // the attack rate by the steps past, slower being quieter, 0 unheard.
  LIMITS: [...Array.from({ length: 14 }, (_, j) => 100 * (j + 1) ** 2), 20306],
  RATE_BY: [4, 4, 4, 4, 4, 5, 5, 5, 6, 7, 8, 8, 9, 9, 10, 0],
  SAY_NEAR: 22500, // its word nearer than 300 pixels
  RELEASE: 6, // the quickest release rate of a note
  CHANCES: [43, 86, 128, 171, 214], // one of six words: rnd below the first, ... at or past the last
  MSG_ALARM: SAY.ALARM,
  HIGH: pitch(1250),
  LOW: pitch(850),
  // The scripts: the alarm's note (as it is now), lane assist's chime, braking's beeps; a step each 6 bytes.
  CHIME: [stage(2, 988, 0, 0, TRI), stage(1, 988, 0x33, 0xf3, TRI | 1), stage(4, 988, 0x33, 0xf3, TRI),
    stage(1, 784, 0x34, 0xf4, TRI | 1), stage(9, 784, 0x34, 0xf4, TRI)],
  BEEPS: [stage(2, 1760, 0, 0, PULSE), ...[4, 3, 4].flatMap((n) => [
    stage(1, 1760, 0x22, 0x92, PULSE | 1), stage(n, 1760, 0x22, 0x92, PULSE)])],
  // A GAGGLE camera's beep (src/cams.asm), whose pitch and envelope warble writes: low, high.
  WARBLE: [stage(2, 1700, 0, 0, PULSE), stage(1, 1700, 0, 0xf0, PULSE | 1), stage(4, 1700, 0, 0xf0, PULSE)],
  WARBLE_PITCH: [pitch(1300), pitch(1700)],
};
// Where each script starts in the program's bytes, one after another, each with a step of nothing after it.
SOUND.CHIME_AT = 6;
SOUND.BEEPS_AT = SOUND.CHIME_AT + 6 * (SOUND.CHIME.length + 1);
SOUND.WARBLE_AT = SOUND.BEEPS_AT + 6 * (SOUND.BEEPS.length + 1);
const SCRIPTS = [stage(0, 0, 0, 0, PULSE), ...SOUND.CHIME, stage(0, 0, 0, 0, 0), ...SOUND.BEEPS, stage(0, 0, 0, 0, 0),
  ...SOUND.WARBLE, stage(0, 0, 0, 0, 0)].flat();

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

// ---------- its sounds, playing ----------

/**
 * The sounds on modern (src/alarm.asm), on the SID's voice 3, which is the radio's else. The car alarm is two notes
 * in turn, high and low, a quarter of a second each, for 20 seconds, as loud as the player is near the car. Lane
 * assist's chime, braking's beeps and a camera's beep come before it: the alarm counts on, silent, underneath. Big
 * Honk's honk comes before them all.
 */
class Sound {
  constructor() {
    // The alarm: left, the frames of it left (0: none); beat, the frame of its note; hi, whether that is the high
    // one; noteRate, the attack rate of the note, and rate, as the player is now; near, whether they are near enough
    // for its word; owned, whether voice 3 is the note's; cop, whether the car is the police's; due, whether its word
    // is due. The chime, the beeps or a camera's beep: cueAt, where in the scripts it is (0: none), and that step's
    // frames left. busy: the sounds have voice 3, not the radio; mute: Big Honk has; held: he or a chime has it from
    // the alarm.
    const alarm = { left: 0, beat: 0, hi: 0, noteRate: 0, rate: 0, near: 0, owned: 0, cop: 0, due: 0 };
    Object.assign(this, alarm, { cueAt: 0, cueLeft: 0, busy: 0, mute: 0, held: 0 });
    this.scripts = [...SCRIPTS];
    // What they last wrote to voice 3 (frequency low, high, attack and decay, sustain and release, control
    // register), or null when the radio or Big Honk may have written since.
    this.voice = null;
    // The hazard lights: the way HAZARD_FRAME is drawn for ($ff none yet), HAZARD_LIT as bank 1 last wrote it
    // ($ff: not yet), and the frame's byte 63, HAZARD_LIT itself, in bank 0.
    Object.assign(this, { drawn: 0xff, lit: 0xff, frameLit: 0 });
  }

  // ---------- after a pass: what starts, and what the alarm hears ----------

  /**
   * sounds.cue: in assist.frame, before it says what it has to (`a`, assist's msg); `w` the World. What it is to say
   * starts a sound: anti-theft's stop the alarm, from a high note, lane assist the chime, braking the beeps.
   */
  cue(w, a) {
    const t = w.traffic;
    if (a.msg === SAY.STOPPED) {
      Object.assign(this, { left: SOUND.FRAMES, beat: 0, hi: 0, due: 0, cop: t.carCop });
      t.alarmCar = t.n;
    } else if (a.msg === SAY.LANE) Object.assign(this, { cueAt: SOUND.CHIME_AT, cueLeft: 0 });
    else if (a.msg === SAY.BRAKE) Object.assign(this, { cueAt: SOUND.BEEPS_AT, cueLeft: 0 });
    if (this.left) this.listen(w);
    if (!this.left) t.alarmCar = 0xff;
    else if (this.due && !a.msg) this.word(a);
  }
  /**
   * How loud the alarm is to the player: as loud as can be in the car, else by how far they are from it (not at all
   * from 512 pixels across or down). It ends when the car is gone, flooded or another.
   */
  listen(w) {
    const t = w.traffic, x = t.alarmCar;
    if (x === t.n) { // the player in it
      [this.rate, this.near] = [SOUND.RATE_BY[0], 1];
      return;
    }
    const c = t.cars[x];
    if (!c.on || c.sink || (t.assist[x] & 0x3f) !== ASSIST.STOPPED) {
      this.left = 0;
      return;
    }
    const [px, py] = w.playerAt, sum = quarters(c.px - px, c.py - py);
    this.rate = sum === null ? 0 : loudness(sum);
    this.near = sum !== null && sum < SOUND.SAY_NEAR ? 1 : 0;
  }
  /** 7 seconds in: its word, if the player is near, when assist has nothing else to say. A police car has its own. */
  word(a) {
    this.due = 0;
    if (!this.near) return;
    let k = 5;
    if (!this.cop) {
      const r = a.rnd.next();
      k = SOUND.CHANCES.findIndex((c) => r < c);
      if (k < 0) k = 5;
    }
    a.msg = SOUND.MSG_ALARM + k;
  }

  // ---------- every frame ----------

  /**
   * sounds.frame: every frame on modern, after the radio has played (`mute` Big Honk's flag, the radio's HONK): a
   * step of the chime or the beeps, then the alarm's.
   */
  frame(mute = 0) {
    if (!this.busy || mute) this.voice = null; // (the radio, or Big Honk, has had voice 3)
    Object.assign(this, { mute, busy: 0 });
    if (this.cueAt) this.playCue();
    if (this.left) this.playAlarm();
  }
  /** A frame of the chime, or whichever script it is: the next step when the last is over, until one of no frames. */
  playCue() {
    if (!this.cueLeft) {
      this.cueLeft = this.scripts[this.cueAt];
      if (!this.cueLeft) {
        this.cueAt = 0;
        return;
      }
      if (!this.mute) this.put(this.cueAt);
      this.cueAt += 6;
    }
    Object.assign(this, { cueLeft: this.cueLeft - 1, busy: 1, owned: 0 });
  }
  /**
   * A frame of the alarm. A note is a hard restart of two frames, its gate on for one, then its release; 12 frames of
   * the high and 13 of the low. If something else has voice 3 at any time in a note, the rest of it is not heard.
   */
  playAlarm() {
    this.held = this.mute | this.cueAt;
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
  /** The script's step at y to voice 3. */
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
    const k = ['beat', 'hi', 'noteRate', 'rate', 'near', 'owned', 'cueAt', 'cueLeft', 'busy', 'cop', 'due', 'mute',
      'held'];
    const beep = this.scripts.slice(SOUND.WARBLE_AT, SOUND.WARBLE_AT + 6 * SOUND.WARBLE.length);
    return { bytes: [this.left & 255, this.left >> 8, ...k.map((n) => this[n] & 255)], note: this.scripts.slice(0, 6),
      beep, hazard: [this.drawn, this.lit] };
  }
}

// ---------- the program's bytes, and the same from the models ----------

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
    car: { hold: b[0], flip: b[1], fast: b[2], assist: places[n], braking: [...e], alarmCar: alarm[0],
      carCop: alarm[1] },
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
  hazard: { lit: w.assist.sound.frameLit, ...(w.assist.sound.drawn !== 0xff
    ? { frame: [...hazardBitmap(w.assist.sound.drawn)] } : {}) },
  ...(w.assist.sound.voice ? { voice: w.assist.sound.voice } : {}),
});
