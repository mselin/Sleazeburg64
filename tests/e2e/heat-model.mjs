// SPDX-License-Identifier: GPL-2.0-or-later
// The heat: how much the police want the player, by the design's "Wanted level". This is the model of
// status.add_heat and status.cooling (src/status.asm), worked out again here so that the tests can hold the program
// to it frame by frame.
//
// Every crime adds points. Enough of them raise the level, 0 to 5, which decides how many police cars come and what
// they dare. Points are kept in halves, as the program keeps them, since a shot is worth one and a half. A level
// never falls by points: it is the time without a crime and out of the police's sight that takes one off, or a
// donut, and the points then go to where the level below starts.
//
// Whoever models a crime adds its points here: people-model.mjs (punches, kills, shots), traffic-model.mjs
// (ramming), foot-model.mjs (taking a car), pickups-model.mjs (the limo) and play.mjs (what the police see). Start
// at Heat.add. On Sleazeburg128, `cams` (cams-model.mjs) makes a crime a GAGGLE camera sees count for more, and
// hears of the line that a rise says.

/** Frames before it cools a level (9 seconds); the most points; where each level starts. All points in halves. */
export const H = { COOL: 9 * 50, MOST: 2 * 230, LEVELS: [0, 8, 25, 60, 110, 180].map((p) => 2 * p) };

export class Heat {
  constructor() {
    Object.assign(this, { points: 0, level: 0, cool: 0, cams: null });
  }
  /**
   * status.add_heat: a crime of `halves`. The points grow, to MOST, the time to cool starts afresh, and the level
   * rises if they reach one, which says so. On Sleazeburg128 a crime goes through the cameras' boost first; `flat`
   * is a top-up to a level's start and not a crime (police.asm's add_flat), which they leave alone.
   */
  add(halves, flat = false) {
    if (this.cams) halves = this.cams.boost(halves, flat);
    this.points = Math.min(H.MOST, this.points + halves);
    this.cool = H.COOL;
    let level = 5;
    while (level > 0 && this.points < H.LEVELS[level]) level--;
    if (level > this.level) {
      this.level = level;
      this.cams?.said();
    }
  }
  /**
   * status.cooling, once a frame (status.update) while there is heat: a level less every COOL frames. With the
   * police near (`around`) the time stands still.
   */
  tick(around = 0) {
    if (!this.level || around) return; // (not with the police near)
    this.cool = (this.cool - 1) & 0xffff;
    if (this.cool) return;
    this.cool = H.COOL;
    this.level--;
    this.points = H.LEVELS[this.level];
  }
  /** A donut (pickups.asm): a level less, and the points at that level's start. */
  donut() {
    if (!this.level) return;
    this.level--;
    this.points = H.LEVELS[this.level];
  }
  /** As the tests compare it: the time to cool means nothing with no heat (the program leaves it as it was). */
  get state() {
    return { points: this.points, level: this.level, cool: this.level ? this.cool : 0 };
  }
}

// ---------- the program's heat ----------

/** The same, read from the program. */
export async function readHeat(vice, L) {
  const [lo, hi] = await vice.read(L['status.points'], 2), [level] = await vice.read(L['status.heat'], 1);
  const [cl, ch] = await vice.read(L['status.cool'], 2);
  return { points: lo | (hi << 8), level, cool: level ? cl | (ch << 8) : 0 };
}

/** Put heat into the program and the model `heat`: { level, points (halves), cool (frames) }. */
export async function putHeat(vice, L, heat, { level, points, cool = H.COOL }) {
  Object.assign(heat, { level, points, cool });
  await vice.write(L['status.heat'], [level]);
  await vice.write(L['status.points'], [points & 255, points >> 8]);
  await vice.write(L['status.cool'], [cool & 255, cool >> 8]);
}
