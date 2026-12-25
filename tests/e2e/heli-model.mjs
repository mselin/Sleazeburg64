// SPDX-License-Identifier: GPL-2.0-or-later
// The police helicopter, which comes at heat 5. This is the model of src/heli.asm, worked out again here so that the
// tests can hold the program to it frame by frame.
//
// It comes from out of sight, above or below the player, follows them over everything, and drifts a little round
// them. Once it is in view the panel says so, once. While it is over them the heat does not cool. Below heat 5 it
// flies straight off the way it came, lighting nobody up, and is gone once it is out of view.
//
// Where it is, is kept from the player, each axis on its own, so that it keeps up with them by itself and has only
// the gap to close. A frame that moves the colour memory has no time for it: its sprites are then the ones listed
// the frame before, and it closes twice the gap in that frame before, to make up for it (`drift` of the World says
// which frame it is: 0, 16, or 8 as ever).
//
// Start at Heli.update, which play.mjs's World calls once a frame with heat (hook without): arrive, then fly, which
// moves it (each) and lists its rotor, body and searchlight (light).
import { readFileSync } from 'node:fs';

/** heli.FROM, heli.GO, heli.OVER; the ring's colour (YELLOW); the heat it comes at. */
const HELI = { FROM: 120, GO: 4, OVER: 21, COLOUR: 7, HEAT: 5 };

// ---------- its pictures ----------

/** Its five frames, as src/waiting.asm has them (heli_frames): the rotor's two, the body east, west and north. */
const FRAMES = (() => {
  const src = readFileSync(new URL('../../src/waiting.asm', import.meta.url), 'utf8');
  const part = src.slice(src.indexOf('\nheli_frames'), src.indexOf('.cerror * - heli_frames'));
  const byte = (text) => (text.includes('%') ? parseInt(text.trim().replace('%', ''), 2) : parseInt(text.trim(), 10));
  const bytes = [...part.matchAll(/^\s+\.byte (.*)$/gm)].flatMap((m) => m[1].split(',').map(byte));
  if (bytes.length !== 5 * 64) throw new Error(`heli_frames: ${bytes.length} bytes`);
  return [0, 1, 2, 3, 4].map((k) => Uint8Array.from(bytes.slice(k * 64, k * 64 + 63)));
})();
/** The rotor's colour (LIGHT_GREY, over the body: bit 6, sprites.wrap) and the body's (BLUE, multicolour). */
const ROTOR_COLOUR = 15 | 0x40, BODY_COLOUR = 6 | 0x80;
/** The searchlight's ring (heli_ring), 21 rows of 3 bytes. */
const RING = Uint8Array.from([
  0, 0, 0, 0, 0, 0, 0, 0x08, 0, 0, 0x41, 0, 0x02, 0, 0x20, 0, 0, 0, 0, 0, 0, 0x04, 0, 0x10, 0, 0, 0, 0, 0, 0,
  0x08, 0, 0x08, 0, 0, 0, 0, 0, 0, 0x04, 0, 0x10, 0, 0, 0, 0, 0, 0, 0x02, 0, 0x20, 0, 0x41, 0, 0, 0x08, 0, 0, 0, 0,
  0, 0, 0,
]);

const s8 = (v) => ((v & 255) ^ 128) - 128;

export class Heli {
  constructor() {
    this.about = false; // (police.hook a jmp to heli.about)
    // Where it is.
    this.d = [0, 0]; // from the player, across and down: 1/256 pixel, 16 bits
    this.h = null; // in the city, in pixels (unknown until it has flown a frame)
    this.over = false; // within OVER of the player both ways, the last frame it followed (heli.nears)
    this.fs = 0; // how far down (or up, negative) it goes a frame as it leaves, back the way it came
    this.said = 0; // it has been in view, and the panel has said so
    // How it looks.
    this.faces = 0; // 0 east, 1 west, 17 north or south (heli.faces)
    this.last = [0, 0, 0, 0]; // where it was 8 frames before (low bytes), then how far it went since: across, down
    this.ns = Uint8Array.from(FRAMES[4]); // the body's north or south frame, turned over between them (heli.NS)
    this.shown = null; // the rotor, body and ring, as listed this frame (or null)
    this.kept = null; // as listed afresh the last time (heli.kept): where, which way it faced, the rotor, the ring
  }

  // ---------- once a frame ----------

  /** heli.update, with heat (police.sound): heat 5 and not about, it comes; else the hook. */
  update(w) {
    if (w.heat.level >= HELI.HEAT && !this.about) return this.arrive(w);
    this.hook(w);
  }
  /** police.hook: heli.about while it is about. */
  hook(w) {
    if (this.about) this.fly(w);
  }
  /** heli.arrive: from FROM above or below (pickups.rnd), which is also the way it leaves. */
  arrive(w) {
    const x = w.pickups.rnd() & 1;
    this.d = [0, ((x ? HELI.FROM : -HELI.FROM) << 8) & 0xffff];
    this.said = 0;
    this.faces = 0;
    this.last = [0, 0, 0, 0];
    this.fs = x ? HELI.GO : -HELI.GO;
    this.about = true;
  }
  /**
   * heli.about: straight on below heat 5; else each way (heli.drift: in a frame that moves the colour memory,
   * w.drift 0, where it is from the player kept, and nears as it was; the frame before one closes twice as much),
   * then no cooling while over the player; the ring.
   */
  fly(w) {
    if (w.heat.level < HELI.HEAT) this.h[1] = (this.h[1] + this.fs) & 0xffff;
    else {
      this.h ??= [0, 0];
      const by = w.drift ?? 8;
      if (!by) for (const axis of [1, 0]) this.h[axis] = (w.at[axis] + s8(this.d[axis] >> 8)) & 0xffff;
      else {
        const down = this.each(w, 1, by), across = this.each(w, 0, by);
        this.over = down && across; // (heli.nears)
      }
      if (this.over && !w.traffic.around) w.heat.cool = (w.heat.cool + 1) & 0xffff;
    }
    this.light(w);
  }
  /**
   * heli.each: the drift (a triangle, -4 to 4), a thirty-second of the gap closed (by 8, in 1/256 pixel; a
   * sixteenth by 16); whether within OVER.
   */
  each(w, axis, by = 8) {
    const a = ((w.pickups.clock >> 4) + (axis ? 0 : 4)) & 15;
    const t = a < 8 ? a - 4 : 12 - a;
    const gap = s8((this.d[axis] >> 8) - t);
    this.d[axis] = (this.d[axis] - gap * by) & 0xffff;
    const hi = this.d[axis] >> 8;
    this.h[axis] = (w.at[axis] + s8(hi)) & 0xffff;
    return ((hi + HELI.OVER - 1) & 255) < 2 * HELI.OVER - 1;
  }
  /** heli.gone (and police.calm). */
  gone() {
    this.about = false;
  }

  // ---------- how it looks ----------

  /**
   * heli.look, then heli.lit: which way it faces; then what is listed.
   *
   * With heat 5, in a frame that moves the colour memory (w.drift 0), once it has been in view (said), that is what
   * was listed the last time, as it was (but the north or south frame as it is now: the sprite shows the frame's
   * memory). Else, if it is in view (pickups.in_view, from where it is alone), the body, the rotor (listed after it,
   * to be on top) and with heat 5 the ring, 14 pixels lower, and with it the message once. Leaving, out of view, it
   * is gone.
   */
  light(w) {
    this.face(w);
    const heat = w.heat.level >= HELI.HEAT;
    if (heat && w.drift === 0 && this.said) return this.show(this.kept);
    const t = (this.h[1] - (w.cam.y - 10)) & 0xffff, u = (this.h[0] - (w.cam.x - 11)) & 0xffff;
    this.kept = null;
    if (!(t < 160 && u <= 326)) {
      if (!heat) this.gone();
      return;
    }
    this.show(this.kept = { t, u, faces: this.faces, rotor: (w.pickups.clock >> 1) & 1, heat });
    if (heat && !this.said) w.heat.cams?.said(); // (heli.tell: the panel says so the first time)
    if (heat) this.said = 1;
  }
  /**
   * heli.face, every 8 frames: the way it went most since, across or down (u = across + down, v = across - down,
   * 8 bits); not moving, as it was. North or south, the frame's middle bytes of rows 2-17 are turned over if it
   * faced the other way (bit 7 of the first of them set: south).
   */
  face(w) {
    if (w.pickups.clock & 7) return;
    for (const x of [2, 0]) {
      const lo = this.h[x >> 1] & 255;
      this.last[x + 1] = (lo - this.last[x]) & 255;
      this.last[x] = lo;
    }
    const u = (this.last[1] + this.last[3]) & 255, v = (this.last[1] - this.last[3]) & 255;
    if (!(u | v)) return;
    if (!((u ^ v) & 128)) {
      this.faces = u >> 7;
      return;
    }
    this.faces = 17;
    if ((u ^ this.ns[7]) & 128) return;
    const mid = [];
    for (let r = 2; r <= 17; r++) mid.push(this.ns[r * 3 + 1]);
    mid.reverse().forEach((b, k) => { this.ns[(k + 2) * 3 + 1] = b; });
  }
  /** What is listed (sprites.add): kept's body, rotor and ring, or nothing. */
  show(k) {
    if (!k) return;
    const body = k.faces === 17 ? this.ns : FRAMES[2 + k.faces];
    this.shown = [
      { y: k.t + 20, x: k.u + 8, colour: BODY_COLOUR, bitmap: Uint8Array.from(body) },
      { y: k.t + 20, x: k.u + 8, colour: ROTOR_COLOUR, bitmap: FRAMES[k.rotor] },
      ...(k.heat ? [{ y: k.t + 34, x: k.u + 8, colour: HELI.COLOUR, bitmap: RING }] : []),
    ];
  }
  /** As the tests compare it: nothing more while it is not about. */
  get state() {
    if (!this.about) return { about: false };
    return { about: true, d: [...this.d], said: this.said, fs: this.fs, faces: this.faces, last: [...this.last],
      ...(this.h ? { h: [...this.h] } : {}) };
  }
}

/** The same from the program, `h` only as far as the model knows it (`model`). */
export async function readHeli(vice, L, model) {
  const [hook] = await vice.read(L['police.hook'], 1);
  if (hook !== 0x4c) return { about: false };
  const d = await vice.read(L['heli.d'], 4), h = await vice.read(L['heli.h'], 4);
  const [said] = await vice.read(L['heli.said'], 1), [fs] = await vice.read(L['heli.fs'], 1);
  const [faces] = await vice.read(L['heli.faces'], 1), last = await vice.read(L['heli.last'], 4);
  return {
    about: true, d: [d.readUInt16LE(0), d.readUInt16LE(2)], said, fs: s8(fs), faces, last: [...last],
    ...(model.h ? { h: [h.readUInt16LE(0), h.readUInt16LE(2)] } : {}),
  };
}
