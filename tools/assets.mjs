// SPDX-License-Identifier: GPL-2.0-or-later
// Draws what the game is assembled with: the city (its characters, its tiles and its map) and the sprites. None of
// it is kept as pictures. Everything here is worked out from the browser game's design (specs/design.md in
// mselin/gta-c64), and what the program relies on is checked as it is made.
//
//   node tools/assets.mjs <output directory>
//
// The city:
//
//   chars.bin          the character set: the font, the tiles' characters, Big Honk, the panel's bars
//   tiles.bin          the tables by tile: its four characters, its kind, its colour
//   map.bin            a tile number for each place in the city, row by row
//   chars128.bin, tiles128.bin, map128.bin, cams128.bin, cams128-sight.bin
//                      Sleazeburg128's, with the GAGGLE cameras in it (tools/cams.mjs)
//
// The sprites:
//
//   car.bin            the car, 16 directions
//   bar.bin            a lit police car's light bar, as the table its frames are made from
//   hazard.bin         an alarmed car's hazard lights, 8 directions (Sleazeburg128)
//   player.bin         the player on foot: the frames the program file holds ...
//   player-made.bin    ... how the program makes the others from them ...
//   player-all.bin     ... and what it should end up with, for the tests
//   people.bin         the passers-by, and one knocked down
//   skaters.bin        classic's riders, the default
//   scooters.bin       modern's riders (Sleazeburg128), the same frames in the same places
//   pickups.bin        what can be picked up
//   marker.bin         the paint shop's P on the map, then the S beside its arrow
//   arrows.bin         the arrow to it, by way
//
// There are two kinds of picture to know. A hires pixel is a screen pixel, on or off. A multicolour one is two
// screen pixels wide and has one of four values. In the city, which is in multicolour character mode, they are
//
//   0  the background colour      (dark grey: asphalt)
//   1  shared multicolour 1       (light grey: pavement, highlights)
//   2  shared multicolour 2       (black: outlines)
//   3  the character's own colour (one of the first eight C64 colours, set per tile)
//
// and in a sprite: 0 nothing, 1 black and 3 yellow, which all multicolour sprites share, and 2 the sprite's own.
//
// Start at main, which makes the files in that order. After it come the city, the character set, the hires sprites,
// the multicolour sprites and the arrow, each with what it is drawn from. The city's layout is not decided here:
// tools/city.mjs has the browser game's own generator.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BLD, CITY_CHECKSUM, FOUNT, GRASS, LOT, MW, PB, PLAZA, ROAD, TREE, WALK, WATER, checksum, generate, hash,
} from './city.mjs';
import { FONT } from './font.mjs';
import { cityWithCams } from './cams.mjs';

function main(dir = 'build') {
  mkdirSync(dir, { recursive: true });
  const write = (name, ...parts) => writeFileSync(join(dir, name), Buffer.concat(parts));

  // The city is drawn first: drawing it is what finds out which tiles and characters it takes.
  const { types, map, kinds } = drawCity();
  const tileData = tileTables(kinds), charset = characterSet();
  write('chars.bin', charset);
  write('tiles.bin', tileData);
  write('map.bin', map);

  const c128 = cityWithCams({
    types,
    map,
    tileData,
    charset,
    walk: DESIGN.walk(),
    tileCount: tiles.length,
    room: TILE_ROOM,
    firstFree: FIRST_TILE_CHAR + chars.length,
    radio: RADIO_FIRST_CHAR,
  });
  write('chars128.bin', c128.chars128);
  write('tiles128.bin', c128.tiles128);
  write('map128.bin', c128.map128);
  write('cams128.bin', c128.looks);
  write('cams128-sight.bin', c128.sight);

  write('car.bin', ...carFrames());
  write('bar.bin', lightBar());
  write('hazard.bin', ...hazardFrames());

  const player = playerFrames();
  write('player.bin', ...player.stored);
  write('player-made.bin', Uint8Array.from(player.made));
  write('player-all.bin', ...player.all);
  write('people.bin', ...peopleFrames());
  write('skaters.bin', ...riderFrames(skaterAt, skaterDownPixels()));
  write('scooters.bin', ...riderFrames(scooterAt, scooterDownPixels()));
  write('pickups.bin', ...PICKUPS.map((pickup) => spriteBytes(pickupPixels(pickup))));
  write('marker.bin', spriteBytes(markerPixels()), spriteBytes(signPixels()));
  write('arrows.bin', arrowBytes());
  const size = `map ${MW}x${MW} (${map.length} bytes)`;
  console.log(`assets: ${tiles.length} tiles, ${chars.length} tile characters, ${size}`);
}

// ---------- the city: its map in tile numbers ----------
// The generator says what is at each place: a road, a building, water. Here each place gets a picture, by what it
// is and what is round it, and the map says which. Places that look the same share a tile.

const WHITE = 1, RED = 2, CYAN = 3, PURPLE = 4, GREEN = 5, BLUE = 6, YELLOW = 7;
/** Roof colours of the browser game mapped onto the eight a multicolour character can have. */
const ROOF = {
  1: WHITE, 2: RED, 3: CYAN, 4: PURPLE, 6: BLUE, 8: YELLOW, 9: RED, 10: CYAN, 12: WHITE, 14: BLUE, 15: WHITE,
};

// What each tile is to a car: 0 open, 1 a wall (buildings and trees), 2 grass (less grip), 3 water (the canal and
// the fountain, where cars flood), 4 a pavement or a plaza (open to a car; where people like to walk).
const KIND_OF = { [BLD]: 1, [TREE]: 1, [GRASS]: 2, [WATER]: 3, [FOUNT]: 3, [WALK]: 4, [PLAZA]: 4 };
if (Object.values(KIND_OF).some((kind) => kind > 4))
  throw new Error('car.survey (src/car.asm) keeps a mark for tile kinds 0-4 only');

/** The city: `types`, what each place is (tools/city.mjs); `map`, its tile; and `kinds`, each tile's kind. */
function drawCity() {
  const city = generate(), types = city.map;
  if (checksum(types) !== CITY_CHECKSUM) throw new Error('the city no longer matches the browser game');
  const map = new Uint8Array(MW * MW), kinds = [];
  for (let y = 0; y < MW; y++)
    for (let x = 0; x < MW; x++) {
      const i = y * MW + x, id = designAt(city, x, y), kind = KIND_OF[types[i]] ?? 0;
      map[i] = id;
      // A tile has one kind, so everything that shares its design must agree on it.
      if (kinds[id] !== undefined && kinds[id] !== kind)
        throw new Error(`tile design ${id} is used for two kinds of ground`);
      kinds[id] = kind;
    }
  return { types, map, kinds };
}

/** The tile for (x, y) in the city. */
function designAt(city, x, y) {
  const t = city.map[y * MW + x], h = hash(x, y);
  const mx = x % PB, my = y % PB; // where it is in its block: 0 and 1 are road, 2 and 11 pavement or a crossing
  switch (t) {
    case ROAD: return roadAt(mx, my, h % 5 === 0);
    case WALK: return DESIGN.walk();
    case BLD: return roofAt(city, x, y, h % 7 === 0);
    case GRASS: return DESIGN.grass(h & 1);
    case TREE: return DESIGN.tree();
    case WATER: return DESIGN.water(h & 1);
    case LOT: return DESIGN.lot(my - 3 < 2 || my - 3 > 5);
    case PLAZA: return DESIGN.plaza();
    case FOUNT: {
      const pool = (x1, y1) => (city.map[y1 * MW + x1] === FOUNT ? 1 : 0); // (a fountain is never at the map's edge)
      return DESIGN.fountain(pool(x - 1, y), pool(x, y - 1));
    }
  }
  throw new Error(`no design for what is at ${x},${y} (${t})`);
}

/** A road is two lanes wide: a zebra before and after a crossing, a centre line in its first lane, else plain. */
function roadAt(mx, my, speck) {
  const down = mx < 2, across = my < 2;
  if (down === across) return DESIGN.road(false); // a crossing
  if (down) return my === 2 || my === 11 ? DESIGN.zebraV() : mx === 0 ? DESIGN.laneV() : DESIGN.road(speck);
  return mx === 2 || mx === 11 ? DESIGN.zebraH() : my === 0 ? DESIGN.laneH() : DESIGN.road(speck);
}

/** A building ends where its neighbour is another one. `unit`: something stands on the roof, if it is inside. */
function roofAt({ bid, bcol }, x, y, unit) {
  const i = y * MW + x;
  const ends = (x1, y1) => !(x1 >= 0 && y1 >= 0 && x1 < MW && y1 < MW && bid[y1 * MW + x1] === bid[i]);
  const edge = { n: ends(x, y - 1), s: ends(x, y + 1), w: ends(x - 1, y), e: ends(x + 1, y) };
  const inner = !edge.n && !edge.s && !edge.w && !edge.e;
  return DESIGN.roof(ROOF[bcol[i]] ?? WHITE, edge, inner && unit);
}


// ---------- the tiles' designs ----------
// Each is a function of the pixel: x 0-7 and y 0-15, in the wide pixels of a 16 x 16 tile, to a value 0-3.

const plaza = (x, y) => (x < 4 === y < 8 ? 1 : 0);
const DESIGN = {
  road: (speck) => tile(WHITE, (x, y) => (speck && ((x === 2 && y === 5) || (x === 5 && y === 12)) ? 2 : 0)),
  // Centre-line dashes sit on the edge shared by the two lanes.
  laneV: () => tile(YELLOW, (x, y) => (x === 7 && y % 8 >= 2 && y % 8 < 7 ? 3 : 0)),
  laneH: () => tile(YELLOW, (x, y) => (y === 15 && x % 4 < 3 ? 3 : 0)),
  zebraV: () => tile(WHITE, (x, y) => (x % 2 === 0 && y >= 3 && y <= 12 ? 3 : 0)),
  zebraH: () => tile(WHITE, (x, y) => (x >= 1 && x <= 6 && (y % 4 === 1 || y % 4 === 2) ? 3 : 0)),
  walk: () => tile(WHITE, (x, y) => (x === 0 || y === 0 ? 0 : 1)),
  /** A roof. `edge` says on which sides the building ends: those get an outline, and a highlight top and left. */
  roof: (colour, edge, unit) =>
    tile(colour, (x, y) => {
      if ((edge.w && x === 0) || (edge.e && x === 7) || (edge.n && y === 0) || (edge.s && y === 15)) return 2;
      if ((edge.w && x === 1) || (edge.n && y === 1)) return 1;
      if (unit && x >= 2 && x <= 5 && y >= 5 && y <= 10) return x === 2 || x === 5 || y === 5 || y === 10 ? 2 : 1;
      return 3;
    }),
  grass: (v) => tile(GREEN, (x, y) => ((x === 1 + v * 3 && y === 4) || (x === 6 - v * 2 && y === 11) ? 2 : 3)),
  tree: () =>
    tile(GREEN, (x, y) => {
      const d = Math.hypot((x - 3.5) * 2, y - 7.5);
      if (d > 7.6) return 3;
      if (d > 5.6) return 2;
      return (x + y) % 3 === 0 ? 1 : 3;
    }),
  water: (v) =>
    tile(BLUE, (x, y) => ((y === 3 + v * 4 && x >= 1 && x <= 2) || (y === 11 - v * 3 && x >= 5 && x <= 6) ? 1 : 3)),
  lot: (bay) => tile(WHITE, (x) => (bay && x === 0 ? 1 : 0)),
  plaza: () => tile(WHITE, plaza),
  /** One quarter of the round fountain pool. qx and qy say which: 0 is the left or upper half. */
  fountain: (qx, qy) =>
    tile(CYAN, (x, y) => {
      const d = Math.hypot((x + 0.5 - (qx ? 0 : 8)) * 2, y + 0.5 - (qy ? 0 : 16));
      if (d > 15) return plaza(x, y);
      if (d > 12.5) return 2;
      return d < 3 ? 1 : 3;
    }),
};

// ---------- tiles and their characters ----------
// A tile is drawn with four characters, 8 x 16 wide pixels in all. Both are numbered as the city first needs them,
// and one that is there already is used again. Every tile has one colour, and the program works out colour memory a
// tile at a time from the map, so a character shows in the colour of the tile it is in: tiles share a character
// whenever its pixels are the same.

const tiles = []; // { tl, tr, bl, br, col }
const tileIndex = new Map();
/** The number of the tile in `colour` whose pixels at(x, y) gives. */
function tile(colour, at) {
  const quarter = (x0, y0) =>
    charFor(Array.from({ length: 8 }, (_, y) => Array.from({ length: 4 }, (_, x) => at(x0 + x, y0 + y))));
  const t = { tl: quarter(0, 0), tr: quarter(4, 0), bl: quarter(0, 8), br: quarter(4, 8), col: colour | 8 };
  const key = [t.tl, t.tr, t.bl, t.br, t.col].join(',');
  if (!tileIndex.has(key)) {
    tileIndex.set(key, tiles.length);
    tiles.push(t);
  }
  return tileIndex.get(key);
}

const FIRST_TILE_CHAR = 64; // characters 0-63 are the font
const chars = []; // each an array of 8 bytes
const charIndex = new Map();
/** The number of the character with these pixels: eight rows of four. */
function charFor(rows) {
  const bytes = rows.map((r) => r.reduce((b, v) => (b << 2) | v, 0));
  const key = bytes.join(',');
  if (!charIndex.has(key)) {
    charIndex.set(key, FIRST_TILE_CHAR + chars.length);
    chars.push(bytes);
  }
  return charIndex.get(key);
}

// The program keeps other things in each table by tile after its first TILE_ROOM entries (src/main.asm).
const TILE_ROOM = 80;
/**
 * The tables by tile, a page each: the four tables of its characters, a page left empty (the game keeps its car
 * radio's tune there), its kind, and its colour, which is what goes into colour memory.
 */
function tileTables(kinds) {
  if (tiles.length > TILE_ROOM)
    throw new Error(`${tiles.length} tiles: the tables by tile have room for ${TILE_ROOM}`);
  const tables = new Uint8Array(7 * 256);
  tiles.forEach((t, n) => {
    [t.tl, t.tr, t.bl, t.br].forEach((ch, quarter) => (tables[quarter * 256 + n] = ch));
    tables[5 * 256 + n] = kinds[n];
    tables[6 * 256 + n] = t.col;
  });
  return tables;
}

// ---------- the character set ----------
// 256 characters of 8 bytes, with something in all of them:
//
//   0-63      the font (the game puts code in the characters no text uses: src/main.asm)
//   64-119    the tiles' characters (Sleazeburg128's cameras have 118 and 119)
//   120-183   nothing here: the game keeps its car radio's code there (src/main.asm), $3bc0, 512 bytes
//   184-247   Big Honk's eight frames, $3dc0, where the video chip can see them
//   248-255   the status panel's bars
//
// The idle graphics the video chip shows between the city and the panel come from the last byte of the character
// set. It has to be empty, so those lines show the background colour.
const RADIO_FIRST_CHAR = 120;
const HONK_FIRST_CHAR = 184;
const BAR_FIRST_CHAR = 248;

function characterSet() {
  if (FIRST_TILE_CHAR + chars.length > RADIO_FIRST_CHAR)
    throw new Error('the tile characters run into the car radio');
  const charset = new Uint8Array(2048);
  for (let code = 0; code < FIRST_TILE_CHAR; code++) {
    const ch = String.fromCharCode(code < 32 ? 64 + code : code); // (screen codes: @ and the letters, then as ASCII)
    FONT[ch]?.forEach((row, r) => (charset[code * 8 + r] = row << 2));
  }
  chars.forEach((bytes, n) => charset.set(bytes, (FIRST_TILE_CHAR + n) * 8));
  honkFrames().forEach((bytes, n) => charset.set(bytes, HONK_FIRST_CHAR * 8 + n * 64));
  // The bars (src/status.asm): character 247 + n has the left n pixel columns filled, n from 1 to 8, in its rows
  // 2-5, where the browser game fills its bars. So row 7 of the last is empty, as the video chip needs it.
  for (let n = 1; n <= 8; n++)
    for (let r = 2; r <= 5; r++) charset[(BAR_FIRST_CHAR - 1 + n) * 8 + r] = (0xff00 >> n) & 0xff;
  return charset;
}

// ---------- hires sprites: the car and its lights ----------
// 24 x 21 pixels, three bytes a line, and a 64th byte that is not used. A car's centre is at pixel (12, 10): pixel
// (i, j) is the city pixel (x + i - 12, y + j - 10) for a car at (x, y). Direction k points at k * 22.5 degrees
// clockwise from east, as the program counts angles.

/** The frame in direction `k` of what on(u, v) says is there, u pixels ahead of the centre and v to the right. */
function hiresFrame(k, on) {
  const [c, s] = turn(k / 16), bytes = new Uint8Array(64);
  for (let j = 0; j < 21; j++)
    for (let i = 0; i < 24; i++) {
      const rx = i - 12, ry = j - 10;
      if (on(rx * c + ry * s, -rx * s + ry * c)) setPixel(bytes, i, j);
    }
  return bytes;
}
const setPixel = (bytes, i, j) => (bytes[j * 3 + (i >> 3)] |= 0x80 >> (i & 7));

/**
 * The cosine and sine of a part of a turn. Rounded, so that a quarter turn is exactly one, pixels on an edge fall
 * the same way in every direction, and mirror images come out exactly alike.
 */
function turn(part) {
  return [Math.cos, Math.sin].map((f) => Math.round(f(part * 2 * Math.PI) * 1e9) / 1e9);
}

// The car is 20 pixels long and 11 wide (the design's sedan, the most a sprite holds turned) with rounded corners,
// and the windscreen and rear window are holes through it.
const CAR = { length: 20, width: 11 };
function carAt(u, v) {
  const au = Math.abs(u), av = Math.abs(v);
  const cu = CAR.length / 2 - 2, cv = CAR.width / 2 - 2; // the middle of a corner's circle, of radius 2
  if (au > cu + 2 || av > cv + 2) return false;
  if (au > cu && av > cv && Math.hypot(au - cu, av - cv) > 2) return false;
  const windscreen = u >= 2 && u <= 4.5, rearWindow = u >= -cu && u <= -cu + 1.5;
  return !((windscreen || rearWindow) && av <= cv + 0.5);
}
const carFrames = () => Array.from({ length: 16 }, (_, k) => hiresFrame(k, carAt));

// ---------- a lit police car's light bar ----------
// The design's light bar across the roof, turning with the car (specs/design.md there, "Lights and siren"): a
// strip BAR either side of the car's middle along it, and BAR_LONG either side across it (9 pixels, as the
// browser's). The car's sprite is one colour, so the bar is a sprite of its own, shown over the car's (sprites.plan;
// police.lit_hit).
//
// The program makes its frames itself (police.lit_make), from one small table, as three things are always so:
//   - the bar is the same in direction k and k + 8, so there are eight;
//   - it lies in rows 6-14 of the frame, in their middle bytes but for one pixel at x 16 where the bar reaches x 8
//     (only straight up and down, and the frame is the same mirrored through its centre, so that pixel follows from
//     bit 7 of the middle byte). So the table is the middle byte of row 6 + r of direction k, at r * 8 + k;
//   - mirrored top to bottom (about row 10) the bar in direction k is the one in 8 - k, so entry i is the same as
//     entry 72 - i (row 6 + r and 14 - r; in direction 0, whose rows are all the same, another of its own).
// bar.bin is entries 0-36 only. All three are checked here.
const BAR = 1.25, BAR_LONG = 4;
const BAR_ROW = 6, BAR_ROWS = 9;
const BAR_HALF = 37;

function lightBar() {
  const bar = new Uint8Array(BAR_ROWS * 8);
  for (let k = 0; k < 8; k++) {
    const frame = hiresFrame(k, (u, v) => Math.abs(u) <= BAR && Math.abs(v) <= BAR_LONG);
    frame.forEach((b, n) => {
      const r = Math.floor(n / 3) - BAR_ROW, inside = r >= 0 && r < BAR_ROWS;
      if (inside && n % 3 === 1) bar[r * 8 + k] = b;
      else if (b !== (inside && n % 3 === 2 ? frame[n - 1] & 0x80 : 0))
        throw new Error(`the light bar in direction ${k}: byte ${n} is not what the program draws there`);
    });
  }
  for (let i = 1; i < bar.length; i++)
    if (bar[i] !== bar[bar.length - i]) throw new Error(`the light bar is not the same turned round: entry ${i}`);
  return bar.subarray(0, BAR_HALF);
}

// ---------- an alarmed car's hazard lights (Sleazeburg128's modern) ----------
// The browser game's (specs/design.md there, "Car alarms"): with each high note, a square of 3 x 3 city pixels
// in yellow at each of the car's four corners, centred HAZARD.along along it and HAZARD.across across it from its
// centre (its length / 2 - 2 and width / 2 - 2), turning with it. A sprite of its own over the car's.
//
// A corner falls between pixels across the car: each square's centre is the corner rounded to the nearest pixel, a
// half towards the car's centre, so that the frame in direction k + 8, the car turned round, is the same as in k,
// and the program keeps eight (src/alarm.asm's hazard).
const HAZARD = { along: CAR.length / 2 - 2, across: CAR.width / 2 - 2 };

function hazardFrames() {
  const frames = Array.from({ length: 16 }, (_, k) => hazardFrame(k));
  for (let k = 0; k < 8; k++)
    if (!sameBytes(frames[k], frames[k + 8]))
      throw new Error(`the hazard lights in direction ${k} are not the same turned round`);
  return frames.slice(0, 8);
}

function hazardFrame(k) {
  const [c, s] = turn(k / 16), bytes = new Uint8Array(64);
  const near = (x) => {
    x = Math.round(x * 1e9) / 1e9;
    return Math.sign(x) * Math.ceil(Math.abs(x) - 0.5);
  };
  for (const u of [HAZARD.along, -HAZARD.along])
    for (const v of [HAZARD.across, -HAZARD.across]) {
      const cx = near(u * c - v * s), cy = near(u * s + v * c);
      for (let j = cy + 9; j <= cy + 11; j++) for (let i = cx + 11; i <= cx + 13; i++) setPixel(bytes, i, j);
    }
  return bytes;
}
const sameBytes = (a, b) => a.every((v, i) => v === b[i]);

// ---------- multicolour sprites ----------
// A picture is 12 x 21 pixels here, an array row by row, each pixel two screen pixels wide: 0 nothing, 1 black,
// 2 the sprite's own colour, 3 yellow. It is drawn with what follows, and goes into a frame of 64 bytes last.

const blank = () => new Array(12 * 21).fill(0);

function spriteBytes(px) {
  const bytes = new Uint8Array(64);
  px.forEach((c, i) => (bytes[Math.floor(i / 12) * 3 + ((i % 12) >> 2)] |= c << (6 - 2 * (i & 3))));
  return bytes;
}

/** An outline in colour `c`, a pixel wide and a line tall, round whatever is drawn. */
function ring(px, c) {
  const on = (m, j) => m >= 0 && j >= 0 && m < 12 && j < 21 && px[j * 12 + m] !== 0;
  const add = [];
  for (let j = 0; j < 21; j++)
    for (let m = 0; m < 12; m++)
      if (!on(m, j) && (on(m - 1, j) || on(m + 1, j) || on(m, j - 1) || on(m, j + 1))) add.push(j * 12 + m);
  for (const i of add) px[i] = c;
}

/** Whether the point (x, y) is in a box, in a disc, or within r of the line from (ax, ay) to (bx, by). */
const shapesAt = (x, y) => ({
  box: (x0, x1, y0, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1,
  disc: (cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r,
  nearLine: (ax, ay, bx, by, r) => {
    const vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
    return (x - ax - t * vx) ** 2 + (y - ay - t * vy) ** 2 <= r * r;
  },
});

// ---------- Big Honk: facing four ways, walking or flapping ----------
// The browser game's design (specs/design.md there): a white goose seen from above, in black sunglasses and a
// gold chain, with a black outline. White is the sprite's own colour; his beak is yellow like his chain (the
// browser game's is orange), and his grey tail and folded wings are white.
//
// Pixel (m, j) is sampled at (2m - 11, j - 10) from his centre, which is where a car's centre is in its sprite. He
// is drawn a pixel further back than the browser game draws him, so that his outline fits the sprite facing any way.

/** Frame 2 * dir + flap: dir 0 east, 1 south, 2 west, 3 north, as the traffic counts them; flap 1 is flapping. */
function honkFrames() {
  const frames = [];
  for (let dir = 0; dir < 4; dir++) for (const flap of [0, 1]) frames.push(spriteBytes(honkPixels(dir, flap)));
  return frames;
}
function honkPixels(dir, flap) {
  const [cs, sn] = turn(dir / 4), px = blank();
  for (let j = 0; j < 21; j++)
    for (let m = 0; m < 12; m++) {
      const dx = 2 * m - 11, dy = j - 10;
      px[j * 12 + m] = gooseAt(flap, cs * dx + sn * dy + 1, -sn * dx + cs * dy);
    }
  ring(px, 1);
  return px;
}
/** The goose facing +x: flapping, he has his wings out and his beak open. */
function gooseAt(flap, x, y) {
  const { box } = shapesAt(x, y), ay = Math.abs(y);
  let c = 0;
  if (flap && ay >= 4 && ay <= 9 && x >= -4 && x <= 0) c = 2; // wings out
  if (box(-8, -6, -2, 2)) c = 2; // tail
  if (box(-6, 0, -4, 4) && Math.abs(x + 3) / 3 + ay / 4 <= 1.6) c = 2; // body
  if (box(0, 2, -2, 2)) c = 3; // chain
  if (box(2, 4, -2, 2)) c = 2; // neck
  if (box(4, 6, -4, 4)) c = 1; // shades
  if (box(6, 8, -2, 2)) c = 2; // head
  if (box(8, 10, flap ? -3 : -1.5, flap ? 3 : 1.5)) c = 3; // beak
  return c;
}

// ---------- people: the figure they are all drawn from ----------
// The browser game's person (specs/design.md there, "People on foot"): square shoulders with the corners cut,
// a round head that pokes out in front, a hand each side and two feet, seen from above and facing east, then
// turned and sampled once in the middle of each 2 x 2 block. A block here is one sprite pixel (two screen
// pixels wide) by two lines. The figure's middle is the corner between sprite pixels (5, 9) and (6, 10), which is
// screen pixel (12, 10) of the sprite: where a car's middle is. Line 20 is always empty.
//
// Everyone on foot or riding is drawn 1 / FIGURE of the browser game's size at its zoom 1, so that beside a car
// they look nearer their size (the owner's choice, Sleazeburg64#126): the shapes are sampled FIGURE times as far
// apart. How big a target they are stays the design's.
const FIGURE = 1.2;

/** What at(x, y) draws facing +x, with +y on its right, turned `part` of a turn clockwise. No outline yet. */
function figure(part, at) {
  const [cs, sn] = turn(part), px = blank();
  for (let block = 0; block < 10; block++)
    for (let m = 0; m < 12; m++) {
      const dx = 2 * m + 1 - 12, dy = 2 * block + 1 - 10; // the middle of the block
      const c = at(FIGURE * (cs * dx + sn * dy), FIGURE * (-sn * dx + cs * dy));
      px[2 * block * 12 + m] = px[(2 * block + 1) * 12 + m] = c;
    }
  return px;
}

// Pose p is the browser game's stride p: 0 has the left foot a full stride back, 2 stands, 4 has it a full stride
// forward.
const STRIDES = [-1, -0.75, 0, 0.75, 1];
const POSES = STRIDES.length, STANDING = 2;

/**
 * A person in the player's colours: 0 nothing, 1 black, 2 white, 3 yellow. `punch`: the right arm straight out in
 * front, the design's punch, with a bigger fist about 7 pixels ahead of the middle.
 */
function personAt(pose, x, y, punch = false) {
  const s = STRIDES[pose], { box, disc, nearLine } = shapesAt(x, y);
  let c = 0;
  for (const side of [-1, 1]) {
    const f = -side * s * 3.4, fy = side * 1.9; // feet, stepping out in front and behind
    if (box(Math.min(0, f) - 1, Math.max(0, f) + 1, fy - 1.1, fy + 1.1)) c = 1;
  }
  if (onShoulders(x, y)) c = 3;
  for (const side of [-1, 1]) {
    if (punch && side === 1) {
      if (nearLine(0, 4, 6, 3, 1.1)) c = 3; // the right arm out, the fist at its end
      if (disc(7, 3, 1.7)) c = 2;
      continue;
    }
    const hx = side * s * 2.2, hy = side * 5; // arms: a sleeve and a hand, swinging opposite to the feet
    if (nearLine(0, side * 4, hx * 0.6, hy, 1.1)) c = 3;
    if (disc(hx, hy, 1.3)) c = 2;
  }
  if (disc(0.6, 0, 2.7)) c = x > 0.9 ? 2 : 1; // the head: hair, with the face to the front
  return c;
}
const onShoulders = (x, y) =>
  Math.abs(x) <= 2.4 && Math.abs(y) <= 4.6 && Math.abs(x) / 2.4 + Math.abs(y) / 4.6 <= 1.6;

// ---------- the player on foot: eight ways in five walking poses, swimming, and punching ----------
// White is the sprite's own colour, for black and yellow are shared. So the jacket is yellow all over (the browser
// game shades its back), the hair and the feet are black, and the face and the hands are white where the browser
// game has a skin colour. Round that goes a black outline and then a white one, as thin as a multicolour sprite
// draws them.
//
// The 50 frames are direction * 5 + pose for the forty walking, direction d facing d * 45 degrees clockwise from
// east; then the two swimming; then punching, facing each of the eight ways.
//
// The program file holds sixteen of them, because turning a figure over swaps its left and right, so a pose turns
// into the one with the other foot forward: frame (d, p) flipped left to right is frame (4 - d, 4 - p), and flipped
// top to bottom (within lines 0-19) it is frame (-d, 4 - p). So eleven walking frames are enough, east and south in
// poses 0-2 and south-east in all five, and the program makes the other twenty-nine by flipping them as they are
// shown (src/frames.asm). Punching, a way and the way opposite are the same frame turned over both ways, so four are
// held: east, south-east, south and south-west.
const PLAYER_DIRS = 8;
const PLAYER_SWIM = PLAYER_DIRS * POSES, PLAYER_PUNCH = PLAYER_SWIM + 2;
const PLAYER_STORED = [
  0, 1, 2, // east
  10, 11, 12, // south
  5, 6, 7, 8, 9, // south-east
  PLAYER_SWIM,
  ...[0, 1, 2, 3].map((d) => PLAYER_PUNCH + d),
];

/**
 * All the player's frames (`all`), the sixteen the program file holds (`stored`), and which of those each of the 50
 * is made from and how (`made`): stored * 4, plus 1 if flipped left to right and 2 if top to bottom.
 */
function playerFrames() {
  const all = [];
  for (let d = 0; d < PLAYER_DIRS; d++) for (let p = 0; p < POSES; p++) all.push(playerPixels(d, p));
  for (const f of [0, 1]) all.push(swimmerPixels(f));
  for (let d = 0; d < PLAYER_DIRS; d++) all.push(playerPixels(d, STANDING, true));
  const frames = all.map(spriteBytes);
  for (const frame of frames) if (frame.subarray(60).some((b) => b)) throw new Error("a player's frame uses line 20");

  const stored = PLAYER_STORED.map((n) => frames[n]);
  const made = frames.map((frame, n) => {
    for (let k = 0; k < stored.length; k++)
      for (const flip of [0, 1, 2, 3])
        if (sameBytes(flipSprite(stored[k], flip & 1, flip & 2), frame)) return k * 4 + flip;
    throw new Error(`the player's frame ${n} is no mirror image of a frame the program holds`);
  });
  return { all: frames, stored, made };
}

function playerPixels(d, p, punch = false) {
  const px = figure(d / PLAYER_DIRS, (x, y) => personAt(p, x, y, punch));
  ring(px, 1);
  ring(px, 2);
  return px;
}

/**
 * The player swimming: a head above the water, black hair behind a white face, in its two outlines; one arm
 * reaching out, on one side and then the other; and ripples a little way off, which move between the two frames.
 */
function swimmerPixels(f) {
  const px = blank();
  const set = (m, j, c) => (px[j * 12 + m] = c);
  for (const m of [5, 6]) for (const j of [8, 9, 10, 11]) set(m, j, j < 10 ? 1 : 2);
  ring(px, 1);
  ring(px, 2);
  for (const j of [9, 10]) set(f ? 4 : 7, j, 2); // the arm, across the black outline
  for (const m of [0, 1]) set(m, f ? 11 : 12, 2); // ripples
  for (const m of [10, 11]) set(m, f ? 12 : 11, 2);
  for (const m of [4, 5, 6, 7]) set(m, 15, 2);
  set(f ? 2 : 9, 14, 2);
  return px;
}

/** Sprite data flipped: left to right (h), or top to bottom within lines 0-19 (v). Line 20 stays. */
function flipSprite(bytes, h, v) {
  const out = new Uint8Array(64);
  const pairsBack = (b) => ((b & 3) << 6) | ((b & 12) << 2) | ((b & 48) >> 2) | (b >> 6);
  for (let j = 0; j < 21; j++) {
    const from = v && j < 20 ? 19 - j : j;
    for (let k = 0; k < 3; k++) out[j * 3 + k] = h ? pairsBack(bytes[from * 3 + 2 - k]) : bytes[from * 3 + k];
  }
  return out;
}

// ---------- passers-by: the player's figure in four directions, and one lying ----------
// The design's passers-by wear a shirt in one of eight colours, which is the sprite's own; hair, feet and the
// outline are black, and hands and face yellow. They have no white outline: that is the player's alone.
//
// Frame direction * 5 + pose, the directions east, south, west and north (the player's 0, 2, 4 and 6), then the one
// lying.
const PEOPLE_DIRS = 4;

function peopleFrames() {
  const frames = [];
  for (let d = 0; d < PEOPLE_DIRS; d++) for (let p = 0; p < POSES; p++) frames.push(spriteBytes(personPixels(d, p)));
  return [...frames, spriteBytes(downPixels())];
}

const SHIRT_FOR_JACKET = [0, 1, 3, 2]; // the player's colours to theirs: shirt and skin swap places
const personPixels = (d, p) => outlined(d, (x, y) => SHIRT_FOR_JACKET[personAt(p, x, y)]);

/** at(x, y) facing direction d of the four, with the black outline. */
function outlined(d, at) {
  const px = figure(d / PEOPLE_DIRS, at);
  ring(px, 1);
  return px;
}

/**
 * Someone knocked down, by the design: flat on their back, head to the top, arms flung wide, legs out straight
 * below in the trousers' colour (black, as the outline), face up (yellow) with the hair at the crown. One
 * frame, whichever way they were going.
 */
const downPixels = () =>
  outlined(0, (x, y) => {
    const { disc, nearLine } = shapesAt(x, y);
    let c = 0;
    for (const side of [-1, 1]) if (nearLine(side * 1.2, 2, side * 1.6, 8, 1.0)) c = 1; // legs
    if (Math.abs(x) <= 2.6 && y >= -3.6 && y <= 2.4) c = 2; // the shirt
    for (const side of [-1, 1]) {
      if (nearLine(side * 2.4, -2.6, side * 6, -5, 1.0)) c = 2; // sleeves, flung wide ...
      if (disc(side * 6.6, -5.4, 1.3)) c = 3; // ... and hands
    }
    if (disc(0, -6.4, 2.7)) c = y < -7.6 ? 1 : 3; // the head: face up, hair at the crown
    return c;
  });

// ---------- riders: skaters on classic, scooters on modern ----------
// Five frames: going each of the four ways, not walking, then someone knocked down with what they rode on its side
// beside them, to their right and along them. The design's scooter is grey, and its board cyan with black wheels,
// which a multicolour sprite does not have (its own colour is the shirt or the hoodie): here both are black, as the
// outline, and the board's wheels go with it.

const riderFrames = (at, down) =>
  [0, 1, 2, 3].map((d) => outlined(d, at)).concat([down]).map(spriteBytes);

/**
 * A skater, by the design: side on across the skateboard, the board along the way they go, a foot towards each end,
 * the shoulders along the board and narrower than it, the arms out towards its ends, the face to the right.
 */
function skaterAt(x, y) {
  const { disc } = shapesAt(x, y);
  let c = 0;
  // The board: along x, its ends rounded.
  if ((Math.abs(x) <= 6.5 && Math.abs(y) <= 3.6) || disc(-6.5, 0, 3.6) || disc(6.5, 0, 3.6)) c = 1;
  if (Math.abs(x) <= 4.6 && Math.abs(y) <= 2.2) c = 2; // the shoulders, along it
  for (const side of [-1, 1]) {
    if (Math.abs(y) <= 1 && side * x >= 4.6 && side * x <= 7) c = 2; // the arms, out towards its ends
    if (disc(side * 8, 0, 1.6)) c = 3; // the hands
  }
  if (disc(0, 0, 2.4)) c = y > 0.8 ? 3 : 1; // the head: hair, the face to the right
  return c;
}
const skaterDownPixels = () => downBeside(5, 16, [5, 15]); // the board: a shorter bar, a wheel at each end

/** A scooter rider, by the design: standing on the deck behind the handlebar, hands on it. */
function scooterAt(x, y) {
  const { box, disc, nearLine } = shapesAt(x, y);
  let c = 0;
  if (box(-7, 4, -1.2, 1.2) || disc(-7, 0, 1.4) || disc(4.6, 0, 1.4) || box(3, 4.2, -4.8, 4.8)) c = 1; // the scooter
  if (onShoulders(x, y)) c = 2;
  for (const side of [-1, 1]) {
    if (nearLine(0, side * 4, 3.6 * 0.6, side * 4.6, 1.1)) c = 2; // arms, to the handlebar
    if (disc(3.6, side * 4.6, 1.3)) c = 3;
  }
  if (disc(0.6, 0, 2.7)) c = x > 1.5 ? 3 : 1; // the head: hair, the face to the front
  return c;
}
const scooterDownPixels = () => downBeside(4, 17, [4, 5, 15, 16]);

/** Someone knocked down, and beside them a black bar from line `from` up to `to`, with its wheels at `wheels`. */
function downBeside(from, to, wheels) {
  const px = downPixels();
  for (let j = from; j < to; j++) px[j * 12 + 10] = px[j * 12 + 10] || 1;
  for (const j of wheels) px[j * 12 + 11] = 1;
  return px;
}

// ---------- pickups and the paint shop's marker: a square with a letter ----------
// The design's pickups (specs/design.md there, "Pickups"): the square is the sprite's own colour (set when it is
// listed), the edge black and the letter yellow or black. 12 screen pixels across, 6 pixels here by 12 lines, its
// middle where a car's is (screen pixel 12, line 10), so that a letter of 4 pixels by 8 lines fits inside the edge.

const PICKUPS = [ // ammo, cash, donut, bandage, knife
  { ink: 3, glyph: ['.##.', '#..#', '#..#', '####', '#..#', '#..#', '#..#', '....'] }, // A, yellow on orange
  { ink: 3, glyph: ['.##.', '###.', '#.#.', '.##.', '.#.#', '.###', '.##.', '....'] }, // $, yellow on green
  { ink: 3, glyph: ['.##.', '#..#', '#..#', '#..#', '#..#', '#..#', '.##.', '....'] }, // O, yellow on light red
  { ink: 1, glyph: ['....', '.##.', '.##.', '####', '####', '.##.', '.##.', '....'] }, // +, black on white
  { ink: 1, glyph: ['#..#', '#.#.', '##..', '#...', '##..', '#.#.', '#..#', '....'] }, // K, black on grey
];
const pickupPixels = ({ ink, glyph }) => square(glyph, { edge: 1, ink, inside: 2 });

/** The browser game's `marker` of the paint shop: edge and letter in the sprite's own colour, which flashes. */
const markerPixels = () =>
  square(['###.', '#..#', '#..#', '###.', '#...', '#...', '#...', '....'], { edge: 2, ink: 2, inside: 1 });

function square(glyph, { edge, ink, inside }) {
  const px = blank();
  for (let j = 0; j < 12; j++)
    for (let m = 0; m < 6; m++) {
      const onEdge = j === 0 || j === 11 || m === 0 || m === 5;
      px[(j + 4) * 12 + m + 3] = onEdge ? edge : glyph[j - 2]?.[m - 1] === '#' ? ink : inside;
    }
  return px;
}

/**
 * The S beside the paint shop's arrow (the browser game's, on black so it reads over the city): a black square of
 * 10 x 10 screen pixels (5 across here) with a cyan S (the sprite's own colour), 3 pixels by 7 lines, inside.
 */
function signPixels() {
  const S = ['.##', '#..', '#..', '.#.', '..#', '..#', '##.'];
  const px = blank();
  for (let j = 0; j < 10; j++) for (let m = 0; m < 5; m++) px[j * 12 + m] = S[j - 1]?.[m - 1] === '#' ? 2 : 1;
  return px;
}

// ---------- the arrow to the paint shop ----------
// Hires, 11 x 11: the program copies the lines of the way it points into a sprite's frame (src/pickups.asm).

/** The browser game's arrow (`ARW` in js/sprites.js): seven by seven, pointing east. */
const ARROW = ['...#...', '...##..', '######.', '#######', '######.', '...##..', '...#...'];

/**
 * Ways 0-8's lines for the program (under the I/O area), 22 bytes each: way k is k / 16 of a turn clockwise from
 * east. Ways 9-15 are ways 7-1 upside down, which the program copies them as (refused here if that ever stops being
 * so).
 */
function arrowBytes() {
  const ways = Array.from({ length: 16 }, (_, k) => arrowRows(k));
  for (let k = 9; k < 16; k++)
    if (!sameBytes(ways[k], ways[16 - k].toReversed()))
      throw new Error(`arrow way ${k} is not way ${16 - k} upside down`);
  return Uint8Array.from(ways.slice(0, 9).flat().flatMap((bits) => [bits >> 8, bits & 255]));
}

/**
 * The arrow turned way k, as the browser game's `mkSprite(..., 7, 7, 16, 11)` turns it: 11 lines of 11 pixels, a
 * number each, the first pixel its top bit of 16. (Its sine and cosine are not rounded, as they are not there.)
 */
function arrowRows(k) {
  const an = (k / 16) * Math.PI * 2, cs = Math.cos(an), sn = Math.sin(an), S = 11, rows = [];
  for (let y = 0; y < S; y++) {
    let bits = 0;
    for (let x = 0; x < S; x++) {
      const dx = x + 0.5 - S / 2, dy = y + 0.5 - S / 2;
      const sx = Math.floor(cs * dx + sn * dy + 7 / 2), sy = Math.floor(-sn * dx + cs * dy + 7 / 2);
      if (ARROW[sy]?.[sx] === '#') bits |= 0x8000 >> x;
    }
    rows.push(bits);
  }
  return rows;
}

main(process.argv[2]);
