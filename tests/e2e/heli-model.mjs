// SPDX-License-Identifier: GPL-2.0-or-later
// A model of the police helicopter's searchlight (src/heli.asm), worked out again here so that the tests can hold
// the program to it frame by frame: where it is from the player, each axis on its own, the drift, the ring, the
// message once, no cooling while it is over the player, leaving below heat 5 and gone once out of view.

/** heli.FROM, heli.GO, heli.OVER; the ring's colour (YELLOW). */
export const HELI = { FROM: 120, GO: 4, OVER: 21, COLOUR: 7, HEAT: 5 };

/** The ring's frame (heli_ring), 21 rows of 3 bytes. */
export const RING = Uint8Array.from([
  0, 0, 0, 0, 0, 0, 0, 0x08, 0, 0, 0x41, 0, 0x02, 0, 0x20, 0, 0, 0, 0, 0, 0, 0x04, 0, 0x10, 0, 0, 0, 0, 0, 0,
  0x08, 0, 0x08, 0, 0, 0, 0, 0, 0, 0x04, 0, 0x10, 0, 0, 0, 0, 0, 0, 0x02, 0, 0x20, 0, 0x41, 0, 0, 0x08, 0, 0, 0, 0,
  0, 0, 0,
]);

const s8 = (v) => ((v & 255) ^ 128) - 128;

export class Heli {
  constructor() {
    this.about = false; // (police.hook a jmp to heli.about)
    this.d = [0, 0]; // from the player, across and down: 1/256 pixel, 16 bits
    this.h = null; // where it is in the city (unknown until it has flown a frame)
    this.said = 0;
    this.fs = 0;
    this.shown = null; // the ring, if listed this frame
    this.over = false; // within OVER both ways, the last frame it followed
  }
  /** heli.update, with heat (police.sound): heat 5 and not about, it comes; else the hook. */
  update(w) {
    if (w.heat.level >= HELI.HEAT && !this.about) return this.arrive(w);
    this.hook(w);
  }
  /** police.hook: heli.about while it is about. */
  hook(w) {
    if (this.about) this.fly(w);
  }
  /** heli.arrive: from FROM above or below (pickups.rnd), facing away. */
  arrive(w) {
    const x = w.pickups.rnd() & 1;
    this.d = [0, ((x ? HELI.FROM : -HELI.FROM) << 8) & 0xffff];
    this.said = 0;
    this.fs = x ? HELI.GO : -HELI.GO;
    this.about = true;
  }
  /** heli.about: straight on below heat 5; else each way, then no cooling while over the player; the ring. */
  fly(w) {
    if (w.heat.level < HELI.HEAT) this.h[1] = (this.h[1] + this.fs) & 0xffff;
    else {
      this.h ??= [0, 0];
      const down = this.each(w, 1), across = this.each(w, 0);
      this.over = down && across; // (heli.nears)
      if (this.over && !w.traffic.around) w.heat.cool = (w.heat.cool + 1) & 0xffff;
    }
    this.light(w);
  }
  /** heli.each: the drift (a triangle, -4 to 4), a thirty-second of the gap closed; whether within OVER. */
  each(w, axis) {
    const a = ((w.pickups.clock >> 4) + (axis ? 0 : 4)) & 15;
    const t = a < 8 ? a - 4 : 12 - a;
    const gap = s8((this.d[axis] >> 8) - t);
    this.d[axis] = (this.d[axis] - gap * 8) & 0xffff;
    const hi = this.d[axis] >> 8;
    this.h[axis] = (w.at[axis] + s8(hi)) & 0xffff;
    return ((hi + HELI.OVER - 1) & 255) < 2 * HELI.OVER - 1;
  }
  /** heli.light: the ring if in view (pickups.in_view); with heat 5 the message once; leaving, out of view, gone. */
  light(w) {
    const t = (this.h[1] - (w.cam.y - 10)) & 0xffff, u = (this.h[0] - (w.cam.x - 11)) & 0xffff;
    const seen = t < 160 && u <= 326;
    if (w.heat.level < HELI.HEAT) {
      if (!seen) this.gone();
      return;
    }
    if (!seen) return;
    this.shown = { y: t + 34, x: u + 8, colour: HELI.COLOUR, bitmap: RING };
    this.said = 1; // (heli.tell: the panel says so the first time)
  }
  /** heli.gone (and police.calm). */
  gone() {
    this.about = false;
  }
  /** As the tests compare it: nothing more while it is not about. */
  get state() {
    if (!this.about) return { about: false };
    return { about: true, d: [...this.d], said: this.said, fs: this.fs, ...(this.h ? { h: [...this.h] } : {}) };
  }
}

/** The same from the program, `h` only as far as the model knows it (`model`). */
export async function readHeli(vice, L, model) {
  const [hook] = await vice.read(L['police.hook'], 1);
  if (hook !== 0x4c) return { about: false };
  const d = await vice.read(L['heli.d'], 4), h = await vice.read(L['heli.h'], 4);
  const [said] = await vice.read(L['heli.said'], 1), [fs] = await vice.read(L['heli.fs'], 1);
  return {
    about: true, d: [d.readUInt16LE(0), d.readUInt16LE(2)], said, fs: s8(fs),
    ...(model.h ? { h: [h.readUInt16LE(0), h.readUInt16LE(2)] } : {}),
  };
}
