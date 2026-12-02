// SPDX-License-Identifier: GPL-2.0-or-later
// A model of Sleazeburg128's GAGGLE cameras (src/cams.asm, in bank 1): how they look. On modern, a clock a frame
// on each bottom interrupt, round every 100, the light lit for the first 34 of them; on classic, the pavement.
// Each frame bank 1 draws the look into characters 118 and 119 (CAMS_GLYPHS, bank 0) when it is not the one
// already drawn. The look is an offset into build/cams128.bin (tools/cams.mjs's CAM_LOOKS, 16 bytes each).
import { assets128 } from './game.mjs';

export const CAMS = { PERIOD: 100, LIT_FOR: 34, NONE: 0, UNLIT: 16, LIT: 32, NOT_YET: 0xff };

/**
 * The cameras in a game of Sleazeburg128: `F` the labels of the whole program (src/c128.asm), `modern` whether the
 * game is on modern. Where the clock stood when the game began is not modelled (it ran on the title page, which
 * the models do not follow): the first pass() takes it from the program (synced), and the model goes on from there.
 */
export class Cams {
  constructor({ F, modern }) {
    Object.assign(this, { F, modern, clock: 0, shown: CAMS.NOT_YET, synced: false });
  }
  /** cams.frame: one bottom interrupt's. */
  frame() {
    let look = CAMS.NONE;
    if (this.modern) {
      this.clock = this.clock + 1 >= CAMS.PERIOD ? 0 : this.clock + 1;
      look = this.clock < CAMS.LIT_FOR ? CAMS.LIT : CAMS.UNLIT;
    }
    this.shown = look;
  }
  /** Characters 118 and 119 as they are now: as drawn, or the city's own (the pavement) before the first. */
  get glyphs() {
    const look = this.shown === CAMS.NOT_YET ? CAMS.NONE : this.shown;
    return [...assets128.looks.subarray(look, look + 16)];
  }
  /** Sleazeburg128's city with the cameras as they are now, for the picture (game.mjs's expectedPicture). */
  city() {
    const chars = Uint8Array.from(assets128.chars);
    chars.set(this.glyphs, 118 * 8);
    return { ...assets128, chars };
  }
  /** Take the program's clock and look, as the game began. */
  async sync(vice) {
    Object.assign(this, await readBank1(vice, this.F), { synced: true });
  }
  get state() {
    return { shown: this.shown, clock: this.clock, glyphs: this.glyphs };
  }
}

const readBank1 = async (vice, F) => {
  const b = await vice.read(F['cams.shown'], 2, 'ram01');
  return { shown: b[0], clock: b[1] };
};

/** The cameras in the program: bank 1's look and clock, and characters 118 and 119 (L the game's labels). */
export async function readCams(vice, L, F) {
  return { ...(await readBank1(vice, F)), glyphs: [...(await vice.read(L.CAMS_GLYPHS, 16))] };
}
