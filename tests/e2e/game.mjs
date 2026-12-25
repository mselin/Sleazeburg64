// SPDX-License-Identifier: GPL-2.0-or-later
// What the end-to-end tests share: assembling a build to test, and a model of what the screen ought to show,
// worked out from the asset files independently of the 6502 code that draws it.
//
// A test assembles the program (assemble), often with -D options that leave part of it out, and plays with it in the
// emulator (withProgram). Then it compares what is on the screen with what the maps and the drawings say should be
// there: the characters in memory (screenMismatches), or every pixel the video chip has drawn (pictureMismatches).
// Neither asks how the program got it there. The parts, in order:
//
//   The city and the window     sizes, places in memory
//   The assets                  what tools/assets.mjs made, as the tests' models use it
//   The sprites' pictures       by pointer, as the video chip finds them
//   Assembling and running
//   The screen in memory        characters, colours and the panel's text
//   The picture                 pixel by pixel
//   How the window moves        Camera
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, Vice, readLabels } from './vice.mjs';
import { pack, region } from '../../tools/pack.mjs';
import { bitpack } from '../../tools/bitpack.mjs';

// ---------- the city and the window ----------

export const MAP_SIZE = 98; // the city's side in tiles of 16 pixels
export const MAP_PIXELS = MAP_SIZE * 16;
export const VIEW_W = 304;
export const VIEW_H = 161;
export const MAX_X = MAP_PIXELS - VIEW_W;
export const MAX_Y = MAP_PIXELS - VIEW_H;
/** From the window's top left corner to what it follows. */
export const CENTRE_X = VIEW_W >> 1;
export const CENTRE_Y = VIEW_H >> 1;
/** The window's paces, in pixels a pass: by the joystick, by the joystick with fire, and at most after the player. */
export const SPEED = 2;
export const FAST = 4;
const FOLLOW = 4;

// The city has two screens, one shown while the other is made; and the panel has one.
export const SCREEN_A = 0x3000;
export const SCREEN_B = 0x3400;
export const PANEL_SCREEN = 0x0400; // only its rows 21-23 are shown, under the city
export const COLOUR_RAM = 0xd800;
export const ROWS = 21; // rows of city in a screen; the panel is rows 21-23
const CHARSET = 0x3800;

const BLACK = 0, DARK_GREY = 11, LIGHT_GREY = 15, YELLOW = 7;
/** The colours every multicolour sprite shares for pixel pairs 01 and 11 (honk.init sets them). */
const SPRITE_MULTI = [BLACK, YELLOW];

// ---------- the assets ----------

/** The assets are built if one of these is not there. */
const NEEDED = ['player-all.bin', 'hazard.bin', 'cams128.bin'];
if (!NEEDED.every((f) => existsSync(join(ROOT, 'build', f))))
  execFileSync(process.execPath, ['tools/assets.mjs', 'build'], { cwd: ROOT });
const built = (file) => readFileSync(join(ROOT, 'build', file));
const marker = built('marker.bin');

/** What tools/assets.mjs makes: the city, and the sprites' frames, 64 bytes each unless it says otherwise. */
export const assets = {
  chars: built('chars.bin'),
  tiles: built('tiles.bin'), // 256 bytes a table, by tile: its four characters, its kind at 1280, its colour at 1536
  map: built('map.bin'),
  car: built('car.bin'),
  bar: built('bar.bin'), // a lit police car's light bar: by row 6-14, by way 0-7, half of it
  hazard: built('hazard.bin'), // modern's hazard lights on an alarmed car (Sleazeburg128): 8 ways
  player: built('player-all.bin'), // all 50 frames, as the program should show them
  playerMade: built('player-made.bin'), // for each, the stored frame * 4 + how it is flipped
  people: built('people.bin'), // the passers-by's 20 frames
  pickups: built('pickups.bin'), // the five pickups
  skaters: built('skaters.bin'), // the riders, skaters: four ways, then lying
  scooters: built('scooters.bin'), // modern's, scooter riders (Sleazeburg128)
  marker: marker.subarray(0, 64), // the paint shop's marker, a P
  sign: marker.subarray(64, 128), // the S beside the arrow to it
  arrows: built('arrows.bin'), // the arrow's ways 0-8: 11 lines of 2 bytes each
  bullet: new Uint8Array(63), // a 2 x 2 square at pixels 12-13 of lines 10-11
};
assets.bullet[10 * 3 + 1] = assets.bullet[11 * 3 + 1] = 0x0c;
assets.riders = assets.skaters; // the riders' frames as the program has them (people-model.mjs, setRiders)

/**
 * Sleazeburg128's city: the C64's with the GAGGLE cameras' tiles and characters (tools/cams.mjs), which on classic
 * look as the C64's does; `looks`, how bank 1 draws the cameras' characters (cams-model.mjs).
 */
export const assets128 = {
  chars: built('chars128.bin'), tiles: built('tiles128.bin'), map: built('map128.bin'), looks: built('cams128.bin'),
};

// ---------- the sprites' pictures ----------
// A sprite's pointer is the address of its frame over 64.

export const CAR_SPRITE = 0x0840 / 64;
export const PICKUP_SPRITE = 0x0c40 / 64;
export const RIDER_SPRITE = 0x0d80 / 64; // the riders, skaters or scooter riders: four ways, then lying
const MARKER_SPRITE = 0x0ec0 / 64; // the paint shop's marker
export const SIGN_SPRITE = 0x0f00 / 64; // the S beside the arrow
export const ARROW_SPRITE = 0x0f40 / 64; // the arrow, its way copied in (after the S)
export const PEOPLE_SPRITE = 0x2000 / 64;
export const BULLET_SPRITE = (0x2540 + 2 * 64) / 64; // (src/gun.asm)
export const HONK_SPRITE = (CHARSET + 184 * 8) / 64; // Big Honk's frames, in the character set's last characters
/** The sixteen frames of the player on foot that the program file holds; the rest are made from them. */
export const PLAYER_FRAMES = 0x2600;
export const PLAYER_FRAME_COUNT = 50;
export const PLAYER_PUNCH = 42; // the frames punching, by direction (src/frames.asm)

/** Frame `n` of a file of them. */
const frame = (frames, n) => frames.subarray(n * 64, n * 64 + 63);

/** The 63 bytes of the sprite a pointer names, but for the arrow's and the player's, which the program makes. */
export function spriteData(pointer) {
  if (pointer === MARKER_SPRITE) return frame(assets.marker, 0);
  if (pointer === SIGN_SPRITE) return frame(assets.sign, 0);
  if (pointer >= RIDER_SPRITE && pointer < RIDER_SPRITE + 5) return frame(assets.riders, pointer - RIDER_SPRITE);
  if (pointer === BULLET_SPRITE) return assets.bullet;
  if (pointer >= HONK_SPRITE) return frame(assets.chars, pointer - CHARSET / 64);
  if (pointer >= PEOPLE_SPRITE) return frame(assets.people, pointer - PEOPLE_SPRITE);
  if (pointer >= PICKUP_SPRITE) return frame(assets.pickups, pointer - PICKUP_SPRITE);
  if (pointer >= CAR_SPRITE) return frame(assets.car, pointer - CAR_SPRITE);
  throw new Error(`no sprite data known at pointer ${pointer}`);
}

/**
 * A lit police car's bar facing `face`, as police.lit_make makes its frame: empty but for rows 6-14, whose
 * middle byte is the table's entry 8 * (row - 6) + (face & 7) (past the half kept, the one 72 minus it: the bar
 * the same turned round) and whose last byte is its bit 7. Shown over the white car (police.lit_hit).
 */
export function barBitmap(face) {
  const f = new Uint8Array(63);
  for (let r = 0; r < 9; r++) {
    const i = 8 * r + (face & 7), b = assets.bar[i < assets.bar.length ? i : 72 - i];
    f[(6 + r) * 3 + 1] = b;
    f[(6 + r) * 3 + 2] = b & 0x80;
  }
  return f;
}
/**
 * The arrow's way k, as the program copies it into its sprite (at $2500): 11 lines of two bytes; ways 9-15
 * are ways 7-1 upside down (tools/assets.mjs checks that they are, drawn as the browser game turns it).
 */
export function arrowFrame(k) {
  const f = new Uint8Array(63), w = k > 8 ? 16 - k : k;
  for (let y = 0; y < 11; y++)
    for (let b = 0; b < 2; b++) f[(k > 8 ? 10 - y : y) * 3 + b] = assets.arrows[w * 22 + 2 * y + b];
  return f;
}

/**
 * A sprite as the multiplexer's plan puts it on the screen (traffic-model.mjs), for the picture model: bit 7 of
 * its colour makes it a multicolour sprite (sprites.put).
 */
export const planned = (s) => ({
  x: s.x, y: s.y, colour: s.colour & 15, multicolour: s.colour >= 0x80, bitmap: s.bitmap ?? spriteData(s.pointer),
});

// ---------- assembling and running ----------

export const OUT = 'build/e2e';
const ASMFLAGS = ['--cbm-prg', '--ascii', '--quiet', '-Wall', '-Wno-implied-reg'];

/**
 * The two programs built twice, as the Makefile builds them: once with a part of them where it runs, and then again
 * carrying that part packed. For each, what may not be there if it is not built so; the second build's options and
 * its packed file; the part, packed, from the first; and the labels that may move between the two.
 */
const PACKED_BUILDS = {
  // The game: what waits after the tiles (tools/build-game.sh).
  'src/main.asm': {
    applies: (labels, defs) => labels.high_image !== undefined && !('PACKED' in defs),
    flag: 'PACKED', fileFlag: 'PACK_FILE', suffix: 'packed',
    pack: (bytes, labels) => pack(region(bytes, labels.city_map, labels.program_end)),
    mayMove: /^(packed_|PACK|file_end)/,
  },
  // Sleazeburg128's program file: RAM bank 1's part, BANK1_AT to bank1_top, packed by tools/bitpack.mjs
  // (tools/build-c128.sh).
  'src/c128.asm': {
    applies: (labels, defs) => !('BANK1_PACKED' in defs),
    flag: 'BANK1_PACKED', fileFlag: 'BANK1_PACK_FILE', suffix: 'bank1',
    pack: (bytes, labels) => bitpack(region(bytes, labels.BANK1_AT, labels.bank1_top)),
    mayMove: /^(bank1_end|BANK1_PA|PACK_BANK1)/,
  },
};

/**
 * Assemble a program for a test. `defs` become -D options and `include` directories are searched before
 * src/ and build/. Returns its path (relative to the repository), its labels and its bytes; and `unpacked`, for a
 * program of PACKED_BUILDS the first build's bytes, for tests of the unpacking, else null.
 */
export function assemble(name, { source = 'src/main.asm', defs = {}, include = [] } = {}) {
  const prg = `${OUT}/${name}.prg`;
  mkdirSync(dirname(join(ROOT, prg)), { recursive: true });
  const labelFile = `${OUT}/${name}.labels.txt`; // 64tass's own format, which other sources can include
  const viceLabelFile = `${OUT}/${name}.vice-labels.txt`; // with the labels inside blocks too
  const args = [...ASMFLAGS];
  for (const dir of [...include, 'src', 'build']) args.push('-I', dir);
  for (const [key, value] of Object.entries(defs)) args.push('-D', `${key}=${value}`);
  args.push('-l', labelFile, '--vice-labels', '-l', viceLabelFile, '-o', prg, source);
  const build = (extra = []) => {
    execFileSync('64tass', [...extra, ...args], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] });
    return { ...readLabels(join(ROOT, labelFile)), ...readLabels(join(ROOT, viceLabelFile)) };
  };
  let labels = build(), unpacked = null;
  const twice = PACKED_BUILDS[source];
  if (twice?.applies(labels, defs)) {
    unpacked = readFileSync(join(ROOT, prg));
    const dir = join(OUT, dirname(name)), packFile = `${name.split('/').pop()}.${twice.suffix}.bin`;
    writeFileSync(join(ROOT, dir, packFile), twice.pack(unpacked, labels));
    const before = labels;
    labels = build(['-I', dir, '-D', `${twice.flag}=1`, '-D', `${twice.fileFlag}="${packFile}"`]);
    for (const [key, value] of Object.entries(before))
      if (!twice.mayMove.test(key) && labels[key] !== value) throw new Error(`${name}: ${key} moved when packed`);
  }
  return { prg, labelFile, labels, bytes: readFileSync(join(ROOT, prg)), unpacked };
}

/** Run `body(vice)` against a freshly started program, and always shut VICE down afterwards. */
export async function withProgram(prg, body, options = {}) {
  const vice = await Vice.start(prg, options);
  try {
    return await body(vice);
  } finally {
    await vice.quit();
  }
}

// ---------- the screen in memory ----------

/**
 * The character the city has at a character position (each tile is two by two characters); `city` the C64's
 * (assets) or Sleazeburg128's.
 */
function cityChar(col, row, city = assets) {
  const tile = city.map[(row >> 1) * MAP_SIZE + (col >> 1)];
  return city.tiles[((row & 1) * 2 + (col & 1)) * 256 + tile];
}

/** What colour memory should hold at a character position: the colour of the tile it is part of. */
function cityColour(col, row, city = assets) {
  return city.tiles[1536 + city.map[(row >> 1) * MAP_SIZE + (col >> 1)]];
}

/**
 * What a screen's city rows should hold with the window's top left corner at pixel (x, y): characters, and
 * the colours colour memory should have for them. Columns that are off the east edge of the city are never
 * visible, so they are left out (null) and not compared.
 */
function expectedScreen(x, y, city = assets) {
  const col0 = x >> 3, row0 = y >> 3;
  const chars = [], colours = [];
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < 40; c++) {
      const inside = col0 + c < MAP_SIZE * 2;
      const ch = inside ? cityChar(col0 + c, row0 + r, city) : null;
      chars.push(ch);
      colours.push(inside ? cityColour(col0 + c, row0 + r, city) : null);
    }
  return { chars, colours };
}

/**
 * The city's screen in front, from what the bottom interrupt last gave the video chip (the chip's own
 * register points at the panel's screen from line 222 to the bottom of the frame).
 */
export async function frontScreen(vice, labels) {
  return ((await vice.read(labels['frame.cur_d018'], 1))[0] >> 4) * 0x400;
}

/**
 * Compare a screen's city rows and colour memory with what they should be for a window position (`city` the
 * C64's, assets, or Sleazeburg128's).
 */
export async function screenMismatches(vice, x, y, labels, city = assets) {
  const wanted = expectedScreen(x, y, city);
  const chars = await vice.read(await frontScreen(vice, labels), ROWS * 40);
  const colours = await vice.read(COLOUR_RAM, ROWS * 40);
  const wrong = [];
  for (let i = 0; i < ROWS * 40; i++) {
    if (wanted.chars[i] === null) continue;
    const at = `at row ${Math.floor(i / 40)} column ${i % 40}`;
    if (chars[i] !== wanted.chars[i]) wrong.push(`character ${at}`);
    else if ((colours[i] & 15) !== wanted.colours[i]) wrong.push(`colour ${at}`);
  }
  return wrong;
}

/**
 * From a stop at frame.publish, run on until the copy to the other screen is done (video.ahead, or the top of
 * the loop in the viewer). A frame may be published before its copy, which may then go on past the bottom
 * interrupt: but it must be done before the city's first row is fetched (line 48 at the earliest) in the
 * frame that shows it. Passes how many lines the copy took after the publish to note(lines).
 */
export async function copyInTime(vice, labels, note = () => {}) {
  const count = async () => (await vice.read(labels['frame.count'], 2)).readUInt16LE(0);
  const [from, start] = [(await vice.registers()).LIN, await count()];
  await vice.runTo(labels['video.ahead'] ?? labels.main_loop);
  const [to, taken] = [(await vice.registers()).LIN, (await count() - start) & 0xffff];
  note((to - from + 312) % 312);
  if (taken) assert.ok(taken === 1 && to < 48,
    `the copy was done at line ${to}, ${taken} bottom interrupts after its frame was published at line ${from}`);
}

/** Screen codes to text, for the font's range: @, letters, then the same as ASCII. */
export function screenText(codes) {
  const char = (c) => {
    if (c === 0) return '@';
    if (c <= 26) return String.fromCharCode(64 + c);
    return c >= 32 && c < 64 ? String.fromCharCode(c) : '?';
  };
  return [...codes].map(char).join('');
}

/** The three rows of the status panel, as text without trailing spaces. */
export async function readPanel(vice) {
  const a = await vice.read(PANEL_SCREEN + ROWS * 40, 120);
  return [0, 40, 80].map((at) => screenText(a.subarray(at, at + 40)).trimEnd());
}

/** The city viewer's second panel row for a window position. */
export function expectedReadout(x, y) {
  const two = (n) => String(n).padStart(2, '0');
  const crossing = (pixel) => Math.floor(((pixel >> 4) + 5) / 12) + 1;
  return `TILE ${two(x >> 4)},${two(y >> 4)}    CROSSING ${crossing(x + CENTRE_X)}-${crossing(y + CENTRE_Y)}`;
}

// ---------- the picture ----------
// Every pixel inside the borders, x 24-343 and lines 51-249, in the video chip's own coordinates. The city is drawn
// from the map and the character set, pixel by pixel. The panel is drawn from what is in its rows of screen and
// colour memory, so this checks where and how it is shown; what it says is checked separately.

/**
 * The colour a sprite { x, y, colour, bitmap, multicolour } gives the pixel at (px, line), or null where it is clear.
 */
function spriteColour(sprite, px, line) {
  const i = px - sprite.x, j = line - sprite.y - 1;
  if (i < 0 || i >= 24 || j < 0 || j >= 21) return null;
  const byte = sprite.bitmap[j * 3 + (i >> 3)];
  if (!sprite.multicolour) return (byte >> (7 - (i & 7))) & 1 ? sprite.colour : null;
  const pair = (byte >> (6 - 2 * ((i & 7) >> 1))) & 3; // pixel pairs from the sprite's left edge
  return pair ? [0, SPRITE_MULTI[0], sprite.colour, SPRITE_MULTI[1]][pair] : null;
}

/**
 * The colour every pixel should have for a window position, as a function of the pixel. `sprites` is one sprite or a
 * list, the one in front first (spriteColour); null is none. `city` is the C64's (assets) or Sleazeburg128's, its
 * character set as the program has it (cams-model.mjs's city()).
 */
function expectedPicture(x, y, panelCodes, panelColours, sprites = [], city = assets) {
  const { chars } = city;
  const list = sprites === null ? [] : Array.isArray(sprites) ? sprites : [sprites];
  const cityPixel = (px, line) => {
    const wx = x + px - 31, wy = y + line - 55;
    const ch = cityChar(wx >> 3, wy >> 3, city);
    const pair = (chars[ch * 8 + (wy & 7)] >> (6 - 2 * ((wx & 7) >> 1))) & 3;
    return [DARK_GREY, LIGHT_GREY, BLACK, cityColour(wx >> 3, wy >> 3, city) & 7][pair];
  };
  const panelPixel = (px, line) => {
    const at = ((line - 223) >> 3) * 40 + ((px - 24) >> 3);
    const bit = (chars[panelCodes[at] * 8 + ((line - 223) & 7)] >> (7 - ((px - 24) & 7))) & 1;
    return bit ? panelColours[at] & 15 : BLACK;
  };
  return (px, line) => {
    if (line < 55 || line > 246 || (line > 215 && line < 223)) return BLACK; // borders, and the black band
    if (line > 215) return panelPixel(px, line);
    if (px < 31 || px > 334) return BLACK; // 38-column mode
    // The sprites are in front of the city, and only over it: the borders hide them, and they are off below.
    for (const sprite of list) {
      const colour = spriteColour(sprite, px, line);
      if (colour !== null) return colour;
    }
    return cityPixel(px, line);
  };
}

/**
 * The pixels that differ between what VICE drew and the model, as up to five descriptions and a count (`sprites` and
 * `city` as expectedPicture's). With `or`, another list of sprites, a pixel may be as either has it.
 */
export async function pictureMismatches(vice, x, y, sprites = [], city = assets, or = null) {
  const panelCodes = await vice.read(PANEL_SCREEN + ROWS * 40, 120);
  const panelColours = await vice.read(COLOUR_RAM + ROWS * 40, 120);
  const wanted = expectedPicture(x, y, panelCodes, panelColours, sprites, city);
  const other = or && expectedPicture(x, y, panelCodes, panelColours, or, city);
  const shown = await vice.display();
  const wrong = [];
  let count = 0;
  for (let line = 51; line <= 249; line++) // line 250 is still being drawn when the bottom interrupt starts
    for (let px = 24; px <= 343; px++) {
      const got = shown.at(px, line);
      if (got === wanted(px, line)) continue;
      const want = (other ?? wanted)(px, line);
      if (got !== want && count++ < 5) wrong.push(`x ${px} line ${line}: colour ${got}, not ${want}`);
    }
  return count ? [`${count} pixels wrong`, ...wrong] : [];
}

// ---------- how the window moves ----------

/**
 * A model of how the window moves, the same rules as move_camera in src/main.asm, kept here as a second
 * opinion. step(bits) is one pass of the main loop with the joystick held as given (the city viewer), and follow one
 * that follows the player.
 *
 * Each time the window comes to another character the screens are swapped, and the next pass is `busy`: it goes on
 * colour memory. In that pass the window stays in the character it is in, and stops at its edge.
 */
export class Camera {
  constructor(x, y) {
    this.pos = [x, y];
    this.cell = [x >> 3, y >> 3];
    this.busy = false; // the pass after a swap goes on colour memory
  }
  get x() {
    return this.pos[0];
  }
  get y() {
    return this.pos[1];
  }
  /** One pass moved by the joystick, faster with fire; two opposite directions cancel out. */
  step(bits) {
    const pace = bits & 16 ? FAST : SPEED;
    const way = (minus, plus) => (bits & plus && !(bits & minus) ? pace : bits & minus && !(bits & plus) ? -pace : 0);
    this.move([way(4, 8), way(1, 2)]);
  }
  /** One pass of the main loop following the car at pixel (x, y), as follow_car in src/main.asm does. */
  follow(x, y) {
    const target = [Math.min(MAX_X, Math.max(0, x - CENTRE_X)), Math.min(MAX_Y, Math.max(0, y - CENTRE_Y))];
    this.move([0, 1].map((a) => Math.max(-FOLLOW, Math.min(FOLLOW, target[a] - this.pos[a]))));
  }
  /** Moved by `steps` across and down, no further than the city's edges. */
  move(steps) {
    const max = [MAX_X, MAX_Y];
    let swapped = false;
    for (const a of [0, 1]) {
      let v = Math.min(max[a], Math.max(0, this.pos[a] + steps[a]));
      if (this.busy && v >> 3 !== this.cell[a]) v = v >> 3 > this.cell[a] ? this.cell[a] * 8 + 7 : this.cell[a] * 8;
      this.pos[a] = v;
    }
    for (const a of [0, 1]) {
      if (this.pos[a] >> 3 !== this.cell[a]) swapped = true;
      this.cell[a] = this.pos[a] >> 3;
    }
    this.busy = swapped;
  }
}


/** Where the program's window is, from its variables. */
export async function camera(vice, labels) {
  const lo = await vice.read(labels.cam_lo, 2);
  const hi = await vice.read(labels.cam_hi, 2);
  return [lo[0] + 256 * hi[0], lo[1] + 256 * hi[1]];
}
